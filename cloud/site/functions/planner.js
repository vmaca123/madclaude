// Pages 함수: '플래너' 탭(/planner, /planner?d=YYYY-MM-DD). 하루 전부(지난 칸 포함)를 한눈에 보는 시간표 + 습관 + 하루 돌아보기.
// 지난 날은 KV day:<날짜>(하루 기록)를 그대로 보여 준다. 이 사이트 앞에는 Cloudflare Access가 있어서 본인만 여기까지 온다.
import { recentDays } from "../../src/days.js";
import { CSP, renderPlanner } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env, request }) {
  const d = new URL(request.url).searchParams.get("d") || "";
  const nowMs = Date.now();
  const [advice, routine, habits, planDone, schedule, days] = await Promise.all([
    load(env, "advice", null), load(env, "routine", {}), load(env, "habits_log", {}), load(env, "plan_done", {}),
    load(env, "schedule", null), recentDays(env, nowMs, 14),
  ]);
  const html = renderPlanner({ advice, routine, habits, planDone, days, schedule, d, now: new Date(nowMs) });
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": CSP,
      "referrer-policy": "same-origin",
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
    },
  });
}
