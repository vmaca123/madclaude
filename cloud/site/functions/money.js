// Pages 함수: '돈' 탭(/money). KV "money"(손으로 채운 수입·지출)와 "spending"(Play 결제 요약)으로 화면을 그린다.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { CSP, renderMoney } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env }) {
  const [money, spending, memos, benefits] = await Promise.all([load(env, "money", null), load(env, "spending", null), load(env, "memos", null), load(env, "benefits", null)]);
  const html = renderMoney(money, spending, new Date(), { memos, benefits });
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
