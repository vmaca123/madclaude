// LMS 대화 본문을 KV("messages_full")에 모은다. 대시보드에서 대화를 펼쳐 읽게 하려는 것이다.
// 마지막 메시지 시각이 바뀐 대화만 다시 받고, 한 번에 최대 MAX_PER_RUN개까지만 받는다
// (무료 플랜은 실행 한 번에 바깥 요청 50개 제한이 있어서, 처음엔 몇 시간에 걸쳐 채워진다).
// 대화를 열 때 auto_mark_as_read=false를 넘겨 LMS의 '읽음' 상태를 바꾸지 않는다.
import { fetchText, kstIso } from "./util.js";

const BASE = "https://ccanvas.joongbu.ac.kr";
const MAX_PER_RUN = 15;

export async function syncBodies(env, token, conversations) {
  const auth = { Authorization: `Bearer ${token}` };
  const stored = JSON.parse((await env.HUB.get("messages_full")) || "{}");
  let me = await env.HUB.get("lms_me");
  if (!me) {
    me = String(JSON.parse((await fetchText(`${BASE}/api/v1/users/self`, auth)).text).id);
    await env.HUB.put("lms_me", me);
  }
  let fetched = 0;
  for (const c of conversations) {
    const old = stored[c.id];
    if (old && old.at === c.at) continue;
    if (fetched >= MAX_PER_RUN) break;
    const cid = c.id.split(":")[1];
    const d = JSON.parse((await fetchText(`${BASE}/api/v1/conversations/${cid}?auto_mark_as_read=false`, auth)).text);
    const names = Object.fromEntries((d.participants || []).map((p) => [String(p.id), p.name || ""]));
    stored[c.id] = {
      at: c.at,
      messages: (d.messages || [])
        .slice()
        .sort((a, b) => ((a.created_at || "") < (b.created_at || "") ? -1 : 1))
        .map((m) => ({
          at: kstIso(m.created_at),
          from: String(m.author_id) === me ? "나" : names[String(m.author_id)] || "?",
          body: String(m.body || "").replace(/\r\n/g, "\n").trim(),
          files: (m.attachments || []).map((a) => a.display_name || "").filter(Boolean),
        })),
    };
    fetched++;
  }
  // 최근 목록에서 빠진 오래된 대화는 버린다(KV 값이 계속 커지지 않게).
  const keep = new Set(conversations.map((c) => c.id));
  for (const id of Object.keys(stored)) if (!keep.has(id)) delete stored[id];
  if (fetched) await env.HUB.put("messages_full", JSON.stringify(stored));
  return { stored, fetched };
}
