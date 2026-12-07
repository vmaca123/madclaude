// 중부대 학사일정 페이지(로그인 불필요)에서 이번 학기와 다음 학기 일정을 가져온다.
// Python hub/collectors/school_calendar.py와 같은 결과(같은 id)를 낸다.
import { fetchText, kstDate, sha1Hex, unescapeHtml } from "./util.js";

const URL_TMPL = "https://www.joongbu.ac.kr/scheduleList.es?mid=a10304030800&code_cd=SCHE001&year={y}&semester={s}";

export function semestersAround(todayStr) {
  const [y, m] = todayStr.split("-").map(Number);
  if (m >= 3 && m <= 8) return [[y, 1], [y, 2]];
  if (m >= 9) return [[y, 2], [y + 1, 1]];
  return [[y - 1, 2], [y, 1]];
}

// 2학기 페이지에 나오는 1~2월 일정은 다음 해다.
const yearFor = (month, year, semester) => (semester === 2 && month <= 2 ? year + 1 : year);
const text = (cell) => unescapeHtml(cell.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const valid = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

export async function parse(page, year, semester) {
  const events = [];
  for (const [, row] of page.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1]));
    if (cells.length !== 2 || !cells[1]) continue;
    const dates = [...cells[0].matchAll(/(\d{1,2})\/(\d{1,2})/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (!dates.length) continue;
    const [sm, sd] = dates[0];
    const [em, ed] = dates[dates.length - 1];
    let sy = yearFor(sm, year, semester);
    let ey = yearFor(em, year, semester);
    if (!valid(sy, sm, sd) || !valid(ey, em, ed)) continue;
    const start = iso(sy, sm, sd);
    let end = iso(ey, em, ed);
    if (end < start) end = iso(ey + 1, em, ed); // 1학기 페이지에서 해를 넘기는 기간
    const title = cells[1];
    const id = (await sha1Hex(`${start}|${title}`)).slice(0, 12);
    events.push({ id, title, start, end, semester: `${year}-${semester}` });
  }
  return events;
}

export async function collect(now = new Date()) {
  const events = new Map();
  for (const [y, s] of semestersAround(kstDate(now))) {
    const { text: page } = await fetchText(URL_TMPL.replace("{y}", y).replace("{s}", s));
    for (const e of await parse(page, y, s)) events.set(e.id, e); // 학기 경계 일정은 두 페이지에 다 나올 수 있다.
  }
  return [...events.values()].sort((a, b) => (a.start + a.title < b.start + b.title ? -1 : a.start + a.title > b.start + b.title ? 1 : 0));
}
