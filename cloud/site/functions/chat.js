import { applyRelay, chatTurn } from "../../src/chat.js";
import { CSP, renderChat } from "../../src/render.js";

// Pages 함수: 허브 챗봇(/chat). GET은 대화 화면, POST는 한 마디 보내기(→ Claude가 일정·할 일·시간표를 고침 → 303으로 화면에 돌아옴).
// 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다. POST는 같은 사이트에서 보낸 폼만 받는다(mark.js와 같은 검사).
//
// 두 길(사용자 2026-12-05):
// 1) 노트북이 켜져 있으면 구독(Claude Code)으로 답한다. 보낸 말을 KV chat_req:<id>에 두고 ntfy 초인종(<NTFY_TOPIC>-pc)에 "req <id>"만 올린다.
//    노트북(cloud/pc/relay.mjs)이 5초 안에 "ack <id>"로 대답하면 '답 만드는 중' 화면(?wait=<id>, 3초마다 새로 고침)으로 보낸다.
//    노트북이 답과 도구 목록을 KV chat_res:<id>에 두고 "done <id>"를 올리면, 그 화면을 새로 고칠 때 여기서 적용한다(applyRelay).
//    초인종에는 id만 오가고, 말한 내용·답은 KV에만 있다(ntfy.sh는 공개 서버).
// 2) 노트북이 대답이 없거나(꺼짐·절전), 실패하거나, 150초가 넘으면 지금까지처럼 API로 답한다(chatTurn).
const TABS = new Set(["오늘", "플래너", "학교", "트렌드", "학습", "나", "이력", "돈"]);
const ID_RE = /^[a-f0-9]{16}$/;
const ACK_WAIT_MS = 5000;
const GIVE_UP_MS = 150000;

const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": CSP,
  "referrer-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
};

// embed=1: 모든 탭의 떠 있는 대화창(iframe) 안에 들어가는 작은 화면. 같은 사이트 안에서만 틀에 넣을 수 있게 frame-ancestors 'self'.
const embedHeaders = { ...headers, "content-security-policy": CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'") };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bell = (env) => `https://ntfy.sh/${env.NTFY_TOPIC}-pc`;

async function ring(env, msg) {
  await fetch(bell(env), { method: "POST", body: msg });
}
// 초인종 주제에서 since(초) 이후 메시지 글만.
async function heard(env, since) {
  const r = await fetch(`${bell(env)}/json?poll=1&since=${since}`);
  if (!r.ok) return [];
  return (await r.text()).split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((m) => m?.event === "message").map((m) => String(m.message || "").trim());
}

// 노트북에 보내 본다. 5초 안에 ack가 오면 id, 아니면 null.
async function tryLaptop(env, text, from) {
  if (!env.NTFY_TOPIC) return null;
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const at = Date.now();
  await env.HUB.put(`chat_req:${id}`, JSON.stringify({ text, from, at }), { expirationTtl: 900 });
  await ring(env, `req ${id}`);
  for (let waited = 0; waited < ACK_WAIT_MS; waited += 1000) {
    await sleep(1000);
    if ((await heard(env, Math.floor(at / 1000) - 1)).includes(`ack ${id}`)) return id;
  }
  await env.HUB.put(`chat_done:${id}`, "api", { expirationTtl: 900 }); // 늦게 온 노트북 답은 버린다
  return null;
}

// ?wait=<id> 화면: 노트북 답이 왔으면 적용하고 null, 아직이면 {text, sec}.
async function settle(env, id) {
  if (await env.HUB.get(`chat_done:${id}`)) return null;
  const req = JSON.parse((await env.HUB.get(`chat_req:${id}`)) || "null");
  if (!req) return null;
  const said = await heard(env, Math.floor(req.at / 1000) - 1);
  const age = Date.now() - req.at;
  if (said.includes(`done ${id}`)) {
    const res = JSON.parse((await env.HUB.get(`chat_res:${id}`)) || "null");
    if (res) {
      await env.HUB.put(`chat_done:${id}`, "pc", { expirationTtl: 900 }); // 먼저 표시(새로 고침이 겹쳐도 한 번만 적용)
      await applyRelay(env, { text: req.text, from: req.from, nowMs: req.at, reply: res.reply, calls: res.calls, model: res.model });
      return null;
    }
  }
  if (said.includes(`fail ${id}`) || age > GIVE_UP_MS) {
    await env.HUB.put(`chat_done:${id}`, "api", { expirationTtl: 900 });
    await chatTurn(env, { text: req.text, from: req.from });
    return null;
  }
  return { text: req.text, sec: Math.round(age / 1000) };
}

const pageFor = (form) => (form.get("embed") === "1" ? "embed=1&" : "");

export async function onRequestGet({ env, request }) {
  const q = new URL(request.url).searchParams;
  const from = TABS.has(q.get("from")) ? q.get("from") : "오늘";
  const embed = q.get("embed") === "1";
  const wait = q.get("wait") || "";
  let pending = null;
  if (ID_RE.test(wait)) pending = await settle(env, wait);
  const log = JSON.parse((await env.HUB.get("chat_log")) || "{}");
  let html = renderChat(log, from, new Date(), { embed, pending });
  if (pending) { // 3초마다 새로 고쳐 노트북 답을 확인(자바스크립트 없이)
    const url = `/chat?${embed ? "embed=1&" : ""}from=${encodeURIComponent(from)}&wait=${wait}#last`;
    html = html.replace("</head>", `<meta http-equiv="refresh" content="3;url=${url}">\n</head>`);
  }
  return new Response(html, { headers: embed ? embedHeaders : headers });
}

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) {
    return new Response("다른 사이트에서 온 요청이라 막았어요. 대시보드를 새로 열고 다시 보내 주세요.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const form = await request.formData();
  const fromRaw = String(form.get("from") || "오늘");
  const from = TABS.has(fromRaw) ? fromRaw : "오늘";
  const text = String(form.get("quick") || form.get("text") || "").trim().slice(0, 600);
  const page = pageFor(form);
  const go = (extra) => new Response(null, { status: 303, headers: { location: `/chat?${page}from=${encodeURIComponent(from)}${extra}#last`, "cache-control": "no-store" } });
  if (!text) return go("");
  let id = null;
  try { id = await tryLaptop(env, text, from); } catch (e) { console.log(`[경고] 노트북 길 실패: ${e.message}`); }
  if (id) return go(`&wait=${id}`);
  await chatTurn(env, { text, from });
  return go("");
}
