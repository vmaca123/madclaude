// 폰 푸시(ntfy). 5분마다 불려서, 지금 보낼 생활 리듬 알림(기상·낮잠·준비·출발·약속·잘 시간·알바)이 있으면 보낸다.
// 일정 계산은 routine.js(챗봇과 공통). 말투: 짧고 단호하게, 사실과 다음 행동 하나만.
// 이름·돈 같은 개인정보는 넣지 않는다(ntfy.sh는 공개 서버, 주제 이름이 곧 열쇠).
import { addMin, albaMorning, albaTonight, at, dayItems, dow, fmt, habitsLeft, hm, kst, outings, ymd } from "./routine.js";

const WINDOW_MS = 10 * 60 * 1000; // 예정 시각부터 10분 안에 돌면 보낸다(크론이 조금 늦어도 놓치지 않게)

// 날짜 D(KST)에 속한 알림 목록. 잘 시간은 자정을 넘겨도 D의 밤으로 친다.
// left: 그날 아직 안 한 꼭 습관 목록(없으면 null). 있으면 저녁에 한 번 짚는다.
export function plan(D, routine, weekly, left = null) {
  const out = [];
  const add = (id, t, title, body, priority = 3) => out.push({ id: `${ymd(D)}:${id}`, t, title, body, priority });
  const prep = routine.prep_min ?? 40, commute = routine.commute_min ?? 60, walk = routine.alba_walk_min ?? 10;
  const bed = routine.bed || "00:00", wake = routine.wake || "07:30";

  const meditate = (routine.habits || []).some((h) => h.id === "meditate") ? " 명상 10분부터." : "";
  if (!albaMorning(D, routine, weekly)) add("wake", at(D, wake), "기상", `${wake}. 일어나서 물 한 잔, 커튼 열기.${meditate}`, 4);
  for (const n of routine.naps || []) {
    if (n.dow === dow(D)) add(`nap-${n.start}`, at(D, n.start), "낮잠", `지금 눕기. ${n.end}에 일어남.`);
  }

  // 그날 첫 외출만 집에서 출발한다. 뒤 일정은 이미 밖에 있으니 15분 전 알림만.
  const outs = outings(D, routine, weekly);
  outs.forEach((w, i) => {
    const start = at(D, w.start), leave = start - (w.commute_min ?? commute) * 60000, ready = leave - prep * 60000;
    const name = w.short || w.title;
    if (i > 0) return add(`soon-${w.start}`, start - 15 * 60000, `${name} 15분 전`, `${name} ${w.start} 시작.`, 4);
    add(`ready-${w.start}`, ready, `${name} 준비`, `${name} ${w.start}. 지금 준비 시작, ${fmt(leave)} 출발.`, 4);
    add(`leave-${w.start}`, leave - 10 * 60000, `${name} 출발 10분 전`, `${fmt(leave)}에 나가야 ${w.start} 도착.`, 5);
  });
  // 집에서 하는(나가지 않는) 그날만의 일정은 30분 전에 알린다.
  for (const w of dayItems(D, routine, weekly)) {
    if (w.once && !w.go_out) add(`once-${w.start}`, at(D, w.start) - 30 * 60000, `${w.short} 30분 전`, `${w.start} ${w.short}.`, 4);
  }

  const journal = (left || []).some((h) => h.id === "journal"); // 아직 돌아보기를 안 썼으면 잘 시간 알림에 붙인다
  const tonight = albaTonight(D, routine, weekly);
  if (tonight) {
    const s = at(D, tonight.start, 1), leave = s - (walk + 3) * 60000;
    add("alba", leave - 10 * 60000, "알바", `${tonight.start} 시작. ${fmt(leave)} 출발.${journal ? " 나가기 전 돌아보기 한 줄." : ""}`, 4);
  } else {
    const bedAt = hm(bed)[0] < 12 ? at(D, bed, 1) : at(D, bed);
    add("bed-soon", bedAt - 30 * 60000, "30분 뒤 잘 시간", `${bed} 취침. 새로 시작하지 말고 마무리만.${journal ? " 하루 돌아보기 몇 줄." : ""}`);
    add("bed", bedAt, "잘 시간", `${bed}. 폰 내려놓고 불 끄기. 기상 ${wake}.`, 4);
  }
  // 저녁 습관 점검: 21:00(그 시각에 걸친 일정이 있으면 그 30분 전). 남은 꼭 습관과 최소 버전을 한 줄로.
  if (left?.length) {
    let t = "21:00";
    const busy = dayItems(D, routine, weekly).find((w) => w.start <= t && t < w.end);
    if (busy) t = addMin(busy.start, -30);
    add("habits", at(D, t), `습관 ${left.length}개 남음`,
      left.map((h) => `${h.name}${h.min_version ? `(최소: ${h.min_version})` : ""}`).join(", ") + ". 하나만 지금 시작.");
  }
  // 같은 시각 알림은 하나로 합친다(예: 기상 07:30 = 첫 수업 준비 07:30).
  const merged = new Map();
  for (const a of out) {
    const m = merged.get(a.t);
    if (m) { m.body += ` / ${a.body}`; m.priority = Math.max(m.priority, a.priority); m.ids.push(a.id); }
    else merged.set(a.t, { ...a, ids: [a.id] });
  }
  return [...merged.values()];
}

export async function push(env, nowMs = Date.now()) {
  if (!env.NTFY_TOPIC) return;
  const routine = JSON.parse((await env.HUB.get("routine")) || "{}");
  if (routine.off) return;
  const weekly = (JSON.parse((await env.HUB.get("schedule")) || "{}").weekly) || [];
  const log = JSON.parse((await env.HUB.get("habits_log")) || "{}");
  const left = (D) => habitsLeft(routine, log, ymd(D));
  const y = kst(nowMs - 86400000), d = kst(nowMs);
  const due = [...plan(y, routine, weekly, left(y)), ...plan(d, routine, weekly, left(d))]
    .filter((a) => a.t <= nowMs && nowMs < a.t + WINDOW_MS);
  for (const a of due) {
    const key = `push:${a.ids[0]}`;
    if (await env.HUB.get(key)) continue;
    // JSON으로 보내야 한글 제목이 깨지지 않는다(헤더는 ASCII만).
    const r = await fetch("https://ntfy.sh/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: env.NTFY_TOPIC, title: a.title, message: a.body, priority: a.priority }),
    });
    // 보낸 것만 표시(실패하면 다음 5분 크론이 다시 시도).
    if (r.ok) await env.HUB.put(key, "1", { expirationTtl: 3 * 86400 });
    else console.log(`[경고] 푸시 실패 ${r.status}: ${a.title}`);
  }
}
