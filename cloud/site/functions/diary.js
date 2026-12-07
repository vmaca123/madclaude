import { snapshotDay } from "../../src/days.js";
import { habitDay, setHabit } from "../../src/routine.js";

// Pages 함수: 오늘 탭 '하루 돌아보기' 폼(기분 1~5 + 글). KV day:<날짜>.diary에 적고, 글이 있으면 습관 journal도 체크.
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) {
    return new Response("다른 사이트에서 온 요청이라 막았어요. 대시보드를 새로 열고 다시 눌러 주세요.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const form = await request.formData();
  const text = String(form.get("text") || "").replace(/\r\n/g, "\n").trim().slice(0, 4000);
  const mood = Number(form.get("mood") || 0);
  const nowMs = Date.now();
  const day = habitDay(nowMs);
  await snapshotDay(env, day, { diary: { mood: mood >= 1 && mood <= 5 ? mood : null, text, at: new Date(nowMs).toISOString() } });
  const routine = JSON.parse((await env.HUB.get("routine")) || "{}");
  if (text && (routine.habits || []).some((h) => h.id === "journal")) {
    const log = JSON.parse((await env.HUB.get("habits_log")) || "{}");
    setHabit(log, day, "journal", true, nowMs);
    await env.HUB.put("habits_log", JSON.stringify(log));
    await snapshotDay(env, day); // 습관 체크까지 기록에 반영
  }
  const back = String(form.get("back") || "") === "planner" ? "/planner#diary" : "/#diary";
  return new Response(null, { status: 303, headers: { location: back, "cache-control": "no-store" } });
}
