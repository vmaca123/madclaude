// Pages 함수: '이력' 탭(/portfolio). KV "portfolio"(PC의 python -m hub portfolio가 올림)와 메모로 그린다. 나만 보는 초안.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { CSP, renderPortfolio } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env }) {
  const [pf, memos] = await Promise.all([load(env, "portfolio", null), load(env, "memos", null)]);
  return new Response(renderPortfolio(pf, new Date(), { memos }), {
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
