// 시간(KST)·HTML·HTTP 공용 함수. Python hub/common.py와 hub/digest.py의 같은 이름 함수를 옮겼다.

export const UA = "campus-hub/0.2 (personal schedule sync)";
const KST_MS = 9 * 3600 * 1000; // 한국은 서머타임이 없어 고정 오프셋으로 충분하다.
const WEEKDAYS = "일월화수목금토"; // getUTCDay() 순서(일요일=0)

const pad = (n) => String(n).padStart(2, "0");

// KST 날짜 문자열 "YYYY-MM-DD"
// 대시보드 버튼·메모를 누른 뒤 돌아갈 곳. 할 일(todo)은 오늘 탭, 과목 카드·학교 메시지는 학교 탭.
export function backLocation(back) {
  if (back === "todo") return "/?open=todo#todo";
  if (/^(course-\d{1,2}|school)$/.test(back)) return `/school?open=${back}#${back}`;
  return "/";
}

export function kstDate(date = new Date()) {
  const s = new Date(date.getTime() + KST_MS);
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

// UTC ISO 문자열이나 Date를 "YYYY-MM-DDTHH:MM:SS+09:00"으로. 비어 있으면 null.
export function kstIso(value) {
  if (!value) return null;
  const s = new Date(new Date(value).getTime() + KST_MS);
  return `${kstDate(new Date(value))}T${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}:${pad(s.getUTCSeconds())}+09:00`;
}

export function kstTime(value) {
  const s = new Date(new Date(value).getTime() + KST_MS);
  return `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysBetween(fromStr, toStr) {
  const t = (s) => Date.UTC(...s.split("-").map((v, i) => Number(v) - (i === 1 ? 1 : 0)));
  return Math.round((t(toStr) - t(fromStr)) / 86400000);
}

export function dayLabel(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${m}/${d}(${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

export function dday(days) {
  if (days === 0) return "D-day";
  return days > 0 ? `D-${days}` : `D+${-days}`;
}

const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", bull: "•", times: "×",
  copy: "©", reg: "®",
};

export function unescapeHtml(s) {
  return String(s ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ent) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return NAMED[ent.toLowerCase()] ?? all;
  });
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" })[c]);
}

// 글자 수는 Python처럼 유니코드 문자 단위로 센다(이모지를 2글자로 세지 않게).
export const charLen = (s) => [...s].length;
export const charSlice = (s, n) => [...s].slice(0, n).join("");

// HTML 본문을 한 줄 요약으로. 길면 limit 글자에서 자른다.
export function summarizeHtml(raw, limit = 200) {
  let s = String(raw ?? "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
  // 문단 태그는 띄우고, <span>처럼 글자 중간에 끼는 서식 태그는 그냥 지운다("2026<span>학년도").
  s = s.replace(/<\/?(?:p|br|div|li|ul|ol|tr|td|th|table|h\d)\b[^>]*>/gi, " ");
  s = unescapeHtml(s.replace(/<[^>]+>/g, "")).replace(/ /g, " ").replace(/\s+/g, " ").trim();
  return charLen(s) <= limit ? s : charSlice(s, limit).trimEnd() + "…";
}

// GET 요청. Authorization 헤더가 있으면 리다이렉트를 따라가지 않는다(토큰이 다른 호스트로 새지 않게).
export async function fetchText(url, headers = {}, retries = 1) {
  const auth = "Authorization" in headers;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": UA, ...headers }, redirect: auth ? "manual" : "follow" });
    } catch (e) {
      if (attempt >= retries) throw e; // 네트워크 오류만 다시 시도한다.
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${new URL(url).host}${new URL(url).pathname}`);
    return { text: await res.text(), headers: res.headers };
  }
}

export async function sha1Hex(text) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
