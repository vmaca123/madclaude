// /learn 아래 Pages 함수들이 같이 쓰는 것: KV 읽기와 응답 헤더.
import { CSP } from "./render.js";

export async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export const page = (html, status = 200) => new Response(html, {
  status,
  headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": CSP,
    "referrer-policy": "same-origin", // 폼의 Origin이 null이 되지 않게(render.js 참고)
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
  },
});

export const text = (body, status) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
