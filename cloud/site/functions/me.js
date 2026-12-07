// Pages 함수: '나' 탭(/me). KV "profile"(data/private/profile.json을 PC가 올린 것)과 메모로 화면을 그린다.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { CSP, renderMe } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env }) {
  const [profile, memos] = await Promise.all([load(env, "profile", null), load(env, "memos", null)]);
  const html = renderMe(profile, new Date(), { memos });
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
