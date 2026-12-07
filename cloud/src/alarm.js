// 시간표 칸 알람: 칸이 시작되면 폰(ntfy)에 '▶ 시작' 버튼 달린 알림을 보내고, 누르거나 칸을 완료할 때까지 3분마다 다시 보낸다(최대 5번 = 12분). 1분 크론(ALARM_CRON)에서 부른다.
// - '▶ 시작'은 ntfy의 http 버튼이다. 누르면 폰이 ntfy.sh/<NTFY_TOPIC>-ack 에 "start <날짜> <칸 키>"를 올리고 알림을 지운다.
//   (대시보드는 Cloudflare Access 뒤라 폰 알림에서 바로 부를 수 없어서, ntfy 주제를 우편함처럼 쓴다.)
// - 울리는 칸이 있을 때만 크론이 그 주제를 읽어(poll) KV plan_start {날짜: {칸 키: 누른 시각}}에 적는다.
// - Claude API는 안 쓴다(ntfy와 KV만). 울리는 칸: 할 일·운동·명상/독서·돈. 고정 칸·식사·쉬기·이동·잠·알바·수업은 안 울린다.
// 알림에는 칸 제목만 넣고 괄호 안 메모는 뺀다(ntfy.sh는 공개 서버, 주제 이름이 곧 열쇠).
import { habitIdOf, planKey, planKind, splitPlan } from "./render.js";
import { habitDay } from "./routine.js";

const RING = new Set(["focus", "sport", "mind", "money"]);
const GAP = 3 * 60000;
const TIMES = 5; // 3분 간격 5번 = 12분 동안
const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// 폰에서 누른 '시작'을 읽어 plan_start에 적는다. 바뀐 게 있으면 true.
async function readAcks(env, starts) {
  const r = await fetch(`https://ntfy.sh/${env.NTFY_TOPIC}-ack/json?poll=1&since=3h`);
  if (!r.ok) { console.log(`[경고] 알람 응답 읽기 실패 ${r.status}`); return false; }
  let changed = false;
  for (const line of (await r.text()).split("\n")) {
    if (!line.trim()) continue;
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    const a = /^start (\d{4}-\d{2}-\d{2}) ([a-z0-9]{1,13})$/.exec(String(m.message || "").trim());
    if (m.event !== "message" || !a) continue;
    const d = (starts[a[1]] ||= {});
    if (!d[a[2]]) { d[a[2]] = new Date(m.time * 1000).toISOString(); changed = true; }
  }
  return changed;
}

export async function alarms(env, nowMs) {
  if (!env.NTFY_TOPIC) return;
  const get = async (k, f) => { const v = await env.HUB.get(k); return v === null ? f : JSON.parse(v); };
  const day = habitDay(nowMs);
  // 1분마다 불리므로, 지금 울릴 수 있는 칸이 없으면 시간표 하나만 읽고 끝낸다(ntfy·KV 아끼기).
  const advice = await get("advice", null);
  if (advice?.date !== day || !advice.text) return;
  const base = Date.parse(`${day}T00:00:00+09:00`);
  const live = splitPlan(advice.text).plan.filter((p) => {
    if (p.fixed || !RING.has(planKind(p.title)[0])) return false;
    const t0 = base + p.s * 60000, end = base + p.e * 60000;
    return nowMs >= t0 && nowMs < Math.min(end, t0 + TIMES * GAP);
  });
  if (!live.length) return;
  const [planDone, habits, starts] = await Promise.all([get("plan_done", {}), get("habits_log", {}), get("plan_start", {})]);
  if (await readAcks(env, starts)) {
    const cut = new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
    for (const k of Object.keys(starts)) if (k < cut) delete starts[k]; // 7일만 둔다
    await env.HUB.put("plan_start", JSON.stringify(starts));
  }

  for (const p of live) {
    const t0 = base + p.s * 60000;
    const key = planKey(p.s, p.title);
    const h = habitIdOf(p.title);
    if (starts[day]?.[key] || planDone[day]?.[key] || (h && habits[day]?.[h])) continue;
    const n = Math.floor((nowMs - t0) / GAP); // 몇 번째 울림(0부터)
    const flag = `ring:${day}:${key}:${n}`;
    if (await env.HUB.get(flag)) continue;
    const title = p.title.replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
    const r = await fetch("https://ntfy.sh/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: env.NTFY_TOPIC,
        title: `${n ? "아직이에요 · " : ""}${hm(p.s)} ${title}`,
        message: `${hm(p.s)}~${hm(p.e)} · 시작하면 아래 '▶ 시작'을 눌러요. 안 누르면 3분 뒤 다시 울려요 (${n + 1}/${TIMES})`,
        priority: 5,
        tags: ["alarm_clock"],
        actions: [
          { action: "http", label: "▶ 시작", url: `https://ntfy.sh/${env.NTFY_TOPIC}-ack`, method: "POST", body: `start ${day} ${key}`, clear: true },
          // 대시보드 주소는 wrangler.toml [vars] SITE_URL(예: https://my-hub.pages.dev). 없으면 버튼을 뺀다.
          ...(env.SITE_URL ? [{ action: "view", label: "플래너", url: `${env.SITE_URL}/planner` }] : []),
        ],
      }),
    });
    if (r.ok) await env.HUB.put(flag, "1", { expirationTtl: 86400 });
    else console.log(`[경고] 알람 푸시 실패 ${r.status}`);
  }
}
