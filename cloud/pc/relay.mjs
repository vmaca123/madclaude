// 노트북 챗봇 중계(사용자 2026-12-05): 노트북이 켜져 있으면 대시보드 챗봇 답을 API 대신 Claude Code(구독)로 만든다.
// 흐름: 대시보드가 ntfy 초인종(<NTFY_TOPIC>-pc)에 "req <id>" → 여기서 바로 "ack <id>" → KV chat_req:<id>(보낸 말)를 읽고
//       챗봇과 같은 자료(context)·규칙(SYSTEM)·도구 설명으로 `claude -p`에 답과 도구 목록(JSON)을 받는다
//       → KV chat_res:<id>에 두고 "done <id>". 도구(시간표·완료 등)는 대시보드가 적용한다(src/chat.js applyRelay).
// 읽기 도구(review_days)만 여기서 돌려 결과를 다시 Claude에게 준다(최대 2번).
// 초인종에는 id만 오간다. KV는 Cloudflare API(.env의 CLOUDFLARE_API_TOKEN·ACCOUNT_ID)로 읽고 쓴다.
// claude -p는 빈 임시 폴더에서 도구 없이(--tools ""), 훅·설정 없이(--setting-sources project) 돈다. 구독 로그인 그대로 쓴다(--bare는 API 키만 써서 안 씀).
// 실행: node cloud/pc/relay.mjs  (작업 스케줄러 jbu-hub-relay가 로그인할 때 숨겨서 켠다)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { context, loadState, READ_TOOLS, runTool, SYSTEM, TOOLS } from "../src/chat.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOG = path.join(ROOT, "data", "private", "relay.log");
const WORK = path.join(os.tmpdir(), "hub-relay");
const CLAUDE_TIMEOUT_MS = 120000;

const env0 = Object.fromEntries(fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)
  .map((l) => /^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"|"$/g, "")]));
const { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, NTFY_TOPIC: TOPIC, CLOUDFLARE_KV_NAMESPACE_ID: NS } = env0;
if (!TOKEN || !ACCOUNT || !TOPIC || !NS) throw new Error(".env에 CLOUDFLARE_API_TOKEN·CLOUDFLARE_ACCOUNT_ID·NTFY_TOPIC·CLOUDFLARE_KV_NAMESPACE_ID가 있어야 해요");
const BELL = `https://ntfy.sh/${TOPIC}-pc`;

const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG, line + "\n"); } catch {}
};

// Cloudflare KV(REST)로 만든 env.HUB — src/chat.js가 Worker에서 쓰는 것과 같은 모양.
const KV = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/storage/kv/namespaces/${NS}/values/`;
const auth = { Authorization: `Bearer ${TOKEN}` };
const env = {
  HUB: {
    async get(key) {
      const r = await fetch(KV + encodeURIComponent(key), { headers: auth });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`KV 읽기 ${key} ${r.status}`);
      return await r.text();
    },
    async put(key, value, opts = {}) {
      const q = opts.expirationTtl ? `?expiration_ttl=${opts.expirationTtl}` : "";
      const r = await fetch(KV + encodeURIComponent(key) + q, { method: "PUT", headers: auth, body: value });
      if (!r.ok) throw new Error(`KV 쓰기 ${key} ${r.status}`);
    },
  },
};

const ring = (msg) => fetch(BELL, { method: "POST", body: msg });

// Claude에게 줄 규칙: 챗봇 SYSTEM + 이 길에서의 도구 쓰는 법(직접 부르지 않고 JSON calls에 적는다).
const TOOL_DOC = TOOLS.map((t) => `- ${t.name}: ${t.description}\n  입력(필수 ${t.input_schema.required.join(", ")}): ${JSON.stringify(t.input_schema.properties)}`).join("\n");
const RELAY_SYSTEM = `${SYSTEM}

도구 쓰는 법(이 환경)
- 도구를 직접 부를 수 없어요. 답 JSON의 calls 배열에 {"name": 도구 이름, "input": {...}}로 적으면, 답을 보낸 뒤 그 순서대로 적용돼요.
- 적용 결과는 볼 수 없으니, reply는 적용된다고 보고 짧게 써요. 입력은 아래 형식을 정확히 지켜요(필수 키는 다 넣고, 모르면 null).
- review_days는 읽기 도구예요. 기록을 봐야 답할 수 있으면 calls에 review_days만 넣고 reply는 ""로 두세요. 결과를 받은 뒤 다시 답해요.

도구
${TOOL_DOC}`;
const SCHEMA = JSON.stringify({
  type: "object", additionalProperties: false, required: ["reply", "calls"],
  properties: {
    reply: { type: "string" },
    calls: { type: "array", items: { type: "object", required: ["name", "input"], properties: { name: { type: "string", enum: TOOLS.map((t) => t.name) }, input: { type: "object" } } } },
  },
});

function claude(prompt) {
  fs.mkdirSync(WORK, { recursive: true });
  const sysFile = path.join(WORK, "system.txt");
  fs.writeFileSync(sysFile, RELAY_SYSTEM);
  const args = ["-p", "--model", "opus", "--output-format", "json", "--tools", "", "--setting-sources", "project",
    "--strict-mcp-config", "--no-session-persistence", "--system-prompt-file", sysFile, "--json-schema", SCHEMA];
  return new Promise((resolve, reject) => {
    const p = spawn("claude", args, { cwd: WORK, windowsHide: true });
    let out = "", err = "";
    const timer = setTimeout(() => { p.kill(); reject(new Error("claude 시간 초과")); }, CLAUDE_TIMEOUT_MS);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      try {
        const d = JSON.parse(out);
        if (d.is_error) return reject(new Error(`claude 오류: ${String(d.result).slice(0, 200)}`));
        const so = d.structured_output || JSON.parse(d.result);
        resolve({ reply: String(so.reply || ""), calls: Array.isArray(so.calls) ? so.calls : [], model: Object.keys(d.modelUsage || {}).find((m) => m.includes("opus")) || "opus" });
      } catch (e) { reject(new Error(`claude 출력 해석 실패(code ${code}): ${(err || out).slice(0, 300)}`)); }
    });
    p.stdin.end(prompt);
  });
}

async function answer(id) {
  let req = null;
  for (let i = 0; i < 5 && !req; i++) { // 대시보드가 막 쓴 값이 아직 안 보일 수 있어 몇 번 더 본다
    req = JSON.parse((await env.HUB.get(`chat_req:${id}`)) || "null");
    if (!req) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!req) throw new Error("보낸 말(chat_req)이 없어요");
  const { state, log: chatLog } = await loadState(env);
  const history = (chatLog.turns || []).slice(-6).map((t) => `학생: ${t.user}\n비서: ${t.reply}`).join("\n\n");
  let prompt = `${history ? `[최근 대화]\n${history}\n\n` : ""}${context(state, req.at, req.from)}\n\n[학생이 한 말]\n${req.text}`;
  let res;
  for (let round = 0; round < 3; round++) {
    res = await claude(prompt);
    const reads = res.calls.filter((c) => READ_TOOLS.has(c.name));
    if (!reads.length || round === 2) break;
    const outs = [];
    for (const c of reads) outs.push(`[${c.name} 결과]\n${await runTool(env, c.name, c.input || {}, state, new Set(), [], req.at, res.model)}`);
    prompt += `\n\n${outs.join("\n\n")}\n\n위 결과를 보고 이제 답해요(필요하면 다른 도구도 calls에).`;
  }
  res.calls = res.calls.filter((c) => !READ_TOOLS.has(c.name));
  await env.HUB.put(`chat_res:${id}`, JSON.stringify(res), { expirationTtl: 900 });
  return res;
}

// 한 번에 하나씩 처리.
let chain = Promise.resolve();
function onReq(id) {
  ring(`ack ${id}`).catch(() => {});
  chain = chain.then(async () => {
    const t0 = Date.now();
    try {
      const res = await answer(id);
      await ring(`done ${id}`);
      log(`답함 ${id} ${((Date.now() - t0) / 1000).toFixed(0)}초 · 도구 ${res.calls.map((c) => c.name).join(",") || "없음"}`);
    } catch (e) {
      log(`실패 ${id}: ${e.message}`);
      await ring(`fail ${id}`).catch(() => {});
    }
  });
}

// ntfy 초인종을 계속 듣는다(끊기면 5초 뒤 다시).
async function listen() {
  for (;;) {
    try {
      const r = await fetch(`${BELL}/json`);
      if (!r.ok) throw new Error(`ntfy ${r.status}`);
      log("초인종 연결됨");
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let m; try { m = JSON.parse(line); } catch { continue; }
          const a = m.event === "message" && /^req ([a-f0-9]{16})$/.exec(String(m.message || "").trim());
          if (a) onReq(a[1]);
        }
      }
      log("초인종 끊김");
    } catch (e) { log(`초인종 오류: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

// 하나만 돈다(둘이 돌면 같은 말에 두 번 답함). 이미 도는 게 있으면 조용히 끝낸다.
const PID = path.join(os.tmpdir(), "hub-relay.pid");
try {
  const old = Number(fs.readFileSync(PID, "utf8"));
  if (old && old !== process.pid) { process.kill(old, 0); log(`이미 도는 중(pid ${old}) — 끝냄`); process.exit(0); }
} catch {} // 파일이 없거나 그 프로세스가 없으면 계속
fs.writeFileSync(PID, String(process.pid));

listen();
