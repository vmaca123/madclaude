// Pages 함수: '트렌드' 탭(/trend). KV "trend"(PC 예약 작업 morning-trend가 쓴 다이제스트·주간 정리·꼬리표 모음을 PC가 올린 것),
// "trend_saved"(저장해 둔 항목), 메모로 그린다. /trend?tag=포렌식 은 그 꼬리표가 붙은 줄만 모아 보여 준다.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { CSP, renderTrend } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env, request }) {
  const [trend, memos, saved] = await Promise.all([load(env, "trend", null), load(env, "memos", null), load(env, "trend_saved", null)]);
  const tag = new URL(request.url).searchParams.get("tag") || "";
  const html = renderTrend(trend, new Date(), { memos, saved, tag: Object.hasOwn(trend?.tags || {}, tag) ? tag : "" });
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
