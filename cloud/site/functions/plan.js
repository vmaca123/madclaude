import { snapshotDay } from "../../src/days.js";
import { linkCandidates, planLinks } from "../../src/link.js";
import { habitTitle } from "../../src/render.js";
import { habitDay, kst, setHabit, ymd } from "../../src/routine.js";

// Pages 함수: '오늘 시간표'의 완료 체크(플래너처럼 칸마다)와 습관 줄 체크를 받는다.
// - h(습관 id)가 있으면 KV habits_log(푸시·잔소리 훅·연속 일수와 같은 기록)
// - 없으면 KV plan_done {날짜: {칸 키: 체크한 시각}}(칸 키 = render.js planKey, 시작 시각 + 글자 해시)
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
const KEEP_DAYS = 14;

const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

const reply = (text, status) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) return reply("다른 사이트에서 온 요청이라 막았어요. 대시보드를 새로 열고 다시 눌러 주세요.", 403);
  const form = await request.formData();
  const day = String(form.get("day") || "");
  const key = String(form.get("k") || "");
  const habit = String(form.get("h") || "");
  const act = String(form.get("act") || "");
  const nowMs = Date.now();
  // 시간표 날짜는 오늘 기준일(06시 전은 전날) 앞뒤 하루까지만.
  const near = [-1, 0, 1].map((n) => ymd(kst(Date.parse(`${habitDay(nowMs)}T00:00:00Z`) - 9 * 3600000 + n * 86400000)));
  if (!["done", "undo"].includes(act) || !near.includes(day)) return reply("잘못된 요청이에요.", 400);

  if (habit) {
    if (!/^[a-z_]{1,20}$/.test(habit)) return reply("잘못된 요청이에요.", 400);
    const routine = JSON.parse((await env.HUB.get("routine")) || "{}");
    if (!(routine.habits || []).some((h) => h.id === habit)) return reply("지금 습관 목록에 없는 항목이에요.", 404);
    const log = JSON.parse((await env.HUB.get("habits_log")) || "{}");
    setHabit(log, day, habit, act === "done", nowMs);
    await env.HUB.put("habits_log", JSON.stringify(log));
  } else {
    if (!/^[a-z0-9]{1,13}$/.test(key)) return reply("잘못된 요청이에요.", 400);
    const log = JSON.parse((await env.HUB.get("plan_done")) || "{}");
    const d = { ...(log[day] || {}) };
    if (act === "done") d[key] = new Date(nowMs).toISOString();
    else delete d[key];
    log[day] = d;
    const cut = ymd(kst(nowMs - KEEP_DAYS * 86400000));
    for (const k of Object.keys(log)) if (k < cut) delete log[k];
    await env.HUB.put("plan_done", JSON.stringify(log));
    await markLinked(env, day, key, act === "done", nowMs);
  }
  await snapshotDay(env, day); // 하루 기록(day:<날짜>)에 바로 반영
  const back = String(form.get("back") || "") === "planner" ? "/planner#plan" : "/#plan";
  return new Response(null, { status: 303, headers: { location: back, "cache-control": "no-store" } });
}

// 칸이 가리키는 과제(LMS 과제·할 일)도 같이 완료/되돌리기 → 학교 탭·오늘 탭 마감·챗봇 할 일 목록에 그대로 보인다(KV marks).
async function markLinked(env, day, key, on, nowMs) {
  const [advice, lms, tasks] = await Promise.all(["advice", "lms", "tasks"].map(async (k) => JSON.parse((await env.HUB.get(k)) || "null")));
  const row = planLinks(advice, day, linkCandidates(lms, tasks, nowMs), habitTitle).find((r) => r.key === key);
  if (!row) return;
  const marks = JSON.parse((await env.HUB.get("marks")) || "{}");
  for (const id of row.ids) {
    if (on) marks[id] = { ...marks[id], done: new Date(nowMs).toISOString() };
    else if (marks[id]) {
      delete marks[id].done;
      if (!Object.keys(marks[id]).length) delete marks[id];
    }
  }
  await env.HUB.put("marks", JSON.stringify(marks));
}
