// Pages 함수: '프로젝트 후보' 탭(/projects). KV "projects"(data/private/projects.json을 PC가 올린 것)와 메모로 그린다.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { CSP, renderProjects } from "../../src/render.js";

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

export async function onRequestGet({ env }) {
  const [projects, memos] = await Promise.all([load(env, "projects", null), load(env, "memos", null)]);
  return new Response(renderProjects(projects, new Date(), { memos }), {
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
