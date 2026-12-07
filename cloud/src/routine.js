// 생활 리듬 약속(KV routine)과 주간 고정 일정(KV schedule)으로 '그날 옮길 수 없는 칸'을 계산한다.
// 폰 푸시(push.js)·허브 챗봇(site/functions/chat.js)이 같이 쓴다. PC 쪽 같은 규칙: hub/advice.py skeleton(),
// hooks/routine-nudge.py(PC 잔소리 훅). 셋 중 하나를 고치면 나머지도 맞출 것.
//
// routine.skip   [{date, short, why}]                그날만 빠지는 고정 일정(예: 오늘 동아리 안 감)
// routine.events [{date, start, end, title, place, go_out, commute_min}]  그날만 있는 일정(약속 등). go_out이면 집에서 나가야 함,
//                commute_min은 그 장소까지 이동 시간(없으면 학교 기준 routine.commute_min)

export const KST_MS = 9 * 3600 * 1000;
export const kst = (ms) => new Date(ms + KST_MS); // UTC 필드를 KST 벽시계로 쓰는 날짜 객체
export const ymd = (d) => d.toISOString().slice(0, 10);
export const dow = (d) => d.getUTCDay(); // 0=일 … 6=토, schedule.json과 같음
export const hm = (s) => s.split(":").map(Number);
export const at = (day, s, plusDays = 0) => { // day: KST 날짜 객체 → 실제 UTC ms
  const [h, m] = hm(s);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + plusDays, h, m) - KST_MS;
};
export const fmt = (ms) => kst(ms).toISOString().slice(11, 16);
export const addMin = (s, min) => { const [h, m] = hm(s); const t = (((h * 60 + m + min) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

const skipped = (routine, day, w) => (routine.skip || []).some((s) => s.date === ymd(day) && s.short === w.short);
const live = (routine, day, w) => !skipped(routine, day, w) && (!w.until || ymd(day) <= w.until);

// 그날의 일정 칸(주간 고정 + 그날만 있는 일정). 알바는 'night' 계산 때문에 따로 본다.
export function dayItems(D, routine, weekly) {
  const fixed = weekly.filter((w) => w.dow === dow(D) && live(routine, D, w));
  const extra = (routine.events || []).filter((e) => e.date === ymd(D))
    .map((e) => ({ kind: "약속", short: e.title, title: e.title, start: e.start, end: e.end || addMin(e.start, 60), place: e.place || "", go_out: !!e.go_out, commute_min: e.commute_min ?? null, once: true }));
  return [...fixed, ...extra].sort((a, b) => (a.start < b.start ? -1 : 1));
}

export function albaMorning(D, routine, weekly) {
  return dayItems(D, routine, weekly).find((w) => w.kind === "알바" && hm(w.start)[0] < 12) || null;
}
export function albaTonight(D, routine, weekly) {
  const next = new Date(D.getTime() + 86400000);
  return albaMorning(next, routine, weekly);
}

// 집에서 나가는 일정: 수업, 그리고 go_out인 약속. 첫 번째만 집에서 출발하고 뒤는 이미 밖에 있다고 본다.
export function outings(D, routine, weekly) {
  return dayItems(D, routine, weekly).filter((w) => w.kind === "수업" || (w.kind === "약속" && w.go_out));
}

// 사람이 읽는 고정 칸 목록(챗봇·시간표용).
export function skeleton(D, routine, weekly) {
  const rows = [];
  const add = (key, text) => rows.push([key, text]);
  const k = (s) => hm(s)[0] * 60 + hm(s)[1];
  const prep = routine.prep_min ?? 40, commute = routine.commute_min ?? 60, walk = routine.alba_walk_min ?? 10;
  const wake = routine.wake || "07:30", bed = routine.bed || "00:00";

  const am = albaMorning(D, routine, weekly);
  if (am) {
    add(k(am.start), `${am.start}~${am.end} 알바(전날 밤부터)`);
    for (const s of routine.alba_sleep || []) if (s.dow === dow(D)) add(k(s.start), `${s.start}~${s.end} 수면(알바 뒤)`);
  } else add(k(wake), `${wake} 기상`);
  for (const n of routine.naps || []) if (n.dow === dow(D)) add(k(n.start), `${n.start}~${n.end} 낮잠`);

  const outs = outings(D, routine, weekly);
  if (outs.length) {
    const first = outs[0], last = outs[outs.length - 1];
    const c = first.commute_min ?? commute; // 약속 장소마다 이동 시간이 다를 수 있음
    const leave = addMin(first.start, -c);
    add(k(leave) - prep, `${addMin(leave, -prep)}~${leave} 준비`);
    add(k(leave), `${leave}~${first.start} 이동`);
    add(k(last.end) + 1, `${last.end}~${addMin(last.end, last.commute_min ?? commute)} 집으로 이동`);
  }
  for (const w of dayItems(D, routine, weekly)) {
    if (w.kind === "알바") continue;
    const where = w.place ? `, ${w.place}` : "";
    add(k(w.start), `${w.start}~${w.end} ${w.short}(${w.kind}${where})`);
  }
  const at2 = albaTonight(D, routine, weekly);
  if (at2) add(1440 + k(at2.start) - walk - 3, `${addMin(at2.start, -walk - 3)} 알바 출발(도보 ${walk}분) → ${at2.start}~${at2.end} 알바`);
  else {
    const b = k(bed) + (k(bed) < 720 ? 1440 : 0);
    add(b - 30, `${addMin(bed, -30)}~${bed} 정리·씻기`);
    add(b, `${bed} 취침`);
  }
  return rows.sort((a, b) => a[0] - b[0]).map((r) => r[1]);
}

// ── 매일 습관(routine.habits: [{id, name, min, when, detail, min_version, optional}]) ──
// 체크 기록은 KV habits_log: {"YYYY-MM-DD": {습관id: 체크한 ISO 시각}}. 대시보드 /habit 버튼·챗봇 mark_habit·푸시가 같이 쓴다.
// 06시 전은 전날로 친다(밤늦은 일정·늦게 한 운동도 그날 것).
export const habitDay = (nowMs) => ymd(kst(nowMs - 6 * 3600 * 1000));
export const HABIT_KEEP_DAYS = 60;

export function setHabit(log, day, id, done, nowMs) {
  const d = { ...(log[day] || {}) };
  if (done) d[id] = new Date(nowMs).toISOString();
  else delete d[id];
  log[day] = d;
  const cut = ymd(kst(nowMs - HABIT_KEEP_DAYS * 86400000));
  for (const k of Object.keys(log)) if (k < cut) delete log[k];
  return log;
}

// 그날 아직 안 한 '꼭' 습관(골라서 하는 것 제외).
export const habitsLeft = (routine, log, day) =>
  (routine.habits || []).filter((h) => !h.optional && !(log[day] || {})[h.id]);
