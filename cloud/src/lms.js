// 중부대 LMS(Canvas, ccanvas.joongbu.ac.kr)에서 마감·과목 공지·받은 메시지를 가져온다.
// GET 요청만 보낸다. 토큰은 로그에 남기지 않는다. Python hub/collectors/lms.py와 같은 결과를 낸다.
import { addDays, fetchText, kstDate, kstIso, summarizeHtml } from "./util.js";

const BASE = "https://ccanvas.joongbu.ac.kr";
const LOOKBACK_DAYS = 120; // 한 학기(약 16주)를 덮어서, 학기 초에 놓친 과제까지 가져온다.

function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const one of [].concat(v)) q.append(k, one);
  return q.toString();
}

async function api(path, params, token) {
  let url = `${BASE}/api/v1/${path}?${query(params)}`;
  const results = [];
  while (url) {
    if (!url.startsWith(BASE + "/")) throw new Error("Canvas가 다른 호스트로 페이지를 넘김: 토큰을 보내지 않고 중단");
    const { text, headers } = await fetchText(url, { Authorization: `Bearer ${token}` });
    results.push(...JSON.parse(text));
    const next = (headers.get("Link") || "").match(/<([^>]+)>;\s*rel="next"/);
    url = next ? next[1] : null;
  }
  return results;
}

const absolute = (u) => (u && u.startsWith("/") ? BASE + u : u || "");

export async function collect(token, now = new Date()) {
  const today = kstDate(now);
  const courses = await api("courses", { enrollment_state: "active", per_page: 50 }, token);
  const names = new Map(courses.filter((c) => c && "id" in c).map((c) => [c.id, c.name || ""]));

  const planner = await api("planner/items", {
    start_date: addDays(today, -LOOKBACK_DAYS), end_date: addDays(today, 120), per_page: 100,
  }, token);
  const items = [];
  for (const p of planner) {
    const kind = p.plannable_type || "";
    if (kind === "announcement") continue; // 공지는 아래 announcements API로 따로 가져온다.
    const pl = p.plannable || {};
    const sub = p.submissions && typeof p.submissions === "object" ? p.submissions : null;
    items.push({
      id: `${kind}:${p.plannable_id}`,
      course: names.get(p.course_id) ?? p.context_name ?? "",
      type: kind,
      title: pl.title || pl.name || "",
      due: kstIso(pl.due_at || p.plannable_date),
      // LearningX 동영상([C] 항목)은 보면 제출 없이 바로 채점된다. 채점·면제도 끝난 것으로 본다.
      submitted: sub ? Boolean(sub.submitted || sub.graded || sub.excused) : null,
      missing: sub ? Boolean(sub.missing) : null,
      url: absolute(p.html_url),
    });
  }

  const announcements = [];
  if (names.size) {
    const raw = await api("announcements", {
      "context_codes[]": [...names.keys()].map((id) => `course_${id}`),
      start_date: addDays(today, -30), end_date: addDays(today, 1), per_page: 50,
    }, token);
    for (const a of raw) {
      const cid = Number(String(a.context_code || "course_0").split("_").pop());
      announcements.push({
        id: `announcement:${a.id}`,
        course: names.get(cid) ?? "",
        title: a.title || "",
        body: summarizeHtml(a.message, 300),
        posted: kstIso(a.posted_at),
        url: absolute(a.html_url),
      });
    }
  }

  // 받은 메시지: 최근 50개의 상대·제목·읽음 여부. 본문은 messages.js가 바뀐 대화만 따로 모은다.
  const { text } = await fetchText(`${BASE}/api/v1/conversations?per_page=50`, { Authorization: `Bearer ${token}` });
  const messages = JSON.parse(text).map((c) => {
    const audience = new Set(c.audience || []);
    return {
      id: `conversation:${c.id}`,
      course: c.context_name || "",
      from: (c.participants || []).filter((p) => audience.has(p.id)).map((p) => p.name || "").join(", "),
      subject: c.subject || "(제목 없음)",
      at: kstIso(c.last_message_at),
      unread: c.workflow_state === "unread",
      url: `${BASE}/conversations`,
    };
  });

  return { mode: "api", courses: [...names.values()].sort(), items, announcements, messages };
}
