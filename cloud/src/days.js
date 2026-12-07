// 하루 기록(KV "day:YYYY-MM-DD"): 그날 시간표 칸과 완료 표시, 습관 체크, 하루 돌아보기(기분·글)를 한 덩어리로 남긴다.
// 언제든 피드백(챗봇 review_days, 아침 조언의 '어제 결과')을 받을 수 있게 매일 쌓는다. 지우지 않는다(하루 2~4KB).
// - 대시보드에서 칸을 체크하거나(/plan) 돌아보기를 쓰면(/diary) 그 자리에서 다시 찍는다.
// - 다음 날 06시대에 푸시 크론이 한 번 더 찍고 final로 닫는다(07:10 아침 조언이 시간표를 덮어쓰기 전에).
// 날짜 기준: 06시 전은 전날(routine.js habitDay).
import { planKey, planKind, splitPlan } from "./render.js";
import { habitDay, kst, ymd } from "./routine.js";

const get = async (env, key, fallback) => { const v = await env.HUB.get(key); return v === null ? fallback : JSON.parse(v); };
const t = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export async function snapshotDay(env, day, { diary, final = false } = {}) {
  const [rec, advice, planDone, habitsLog, routine] = await Promise.all([
    get(env, `day:${day}`, { date: day }), get(env, "advice", null), get(env, "plan_done", {}),
    get(env, "habits_log", {}), get(env, "routine", {}),
  ]);
  if (rec.final && !diary) return rec; // 닫힌 날은 돌아보기 고칠 때만 바꾼다
  if (advice?.date === day && advice.text) {
    const did = planDone[day] || {};
    const hDid = habitsLog[day] || {};
    const habitRe = { meditate: /명상/, run: /러닝|달리기|빠르게 걷기/, strength: /맨몸 운동|푸시업|턱걸이/, money: /돈 버는/, read: /독서|책 읽/, journal: /돌아보기|일기/, forensics: /포렌식/ };
    const hOf = (title) => Object.keys(habitRe).find((id) => habitRe[id].test(title) && (routine.habits || []).some((h) => h.id === id)) || "";
    rec.plan = splitPlan(advice.text).plan.map((p) => {
      const h = hOf(p.title);
      return { time: `${t(p.s)}~${t(p.e)}`, title: p.title, kind: planKind(p.title)[1], fixed: p.fixed,
        done: p.fixed ? null : h ? !!hDid[h] : !!did[planKey(p.s, p.title)] };
    });
    rec.plan_by = advice.model || "";
  }
  const hDid = habitsLog[day] || {};
  rec.habits = Object.fromEntries((routine.habits || []).map((h) => [h.id, !!hDid[h.id]]));
  if (diary) rec.diary = diary;
  rec.updated = new Date().toISOString();
  if (final) rec.final = true;
  await env.HUB.put(`day:${day}`, JSON.stringify(rec));
  return rec;
}

// 푸시 크론(5분마다)에서 부른다: 06:00~06:59에 어제 기록을 닫는다.
export async function finalizeYesterday(env, nowMs) {
  const h = kst(nowMs).getUTCHours();
  if (h !== 6) return;
  const day = ymd(kst(nowMs - 24 * 3600 * 1000));
  const rec = await get(env, `day:${day}`, null);
  if (rec?.final) return;
  await snapshotDay(env, day, { final: true });
}

// 최근 n일 기록(오늘 포함, 없는 날은 빼고).
export async function recentDays(env, nowMs, n) {
  const today = habitDay(nowMs);
  const base = Date.parse(`${today}T00:00:00Z`);
  const days = Array.from({ length: n }, (_, i) => new Date(base - i * 86400000).toISOString().slice(0, 10));
  const recs = await Promise.all(days.map((d) => get(env, `day:${d}`, null)));
  return recs.filter(Boolean);
}

// 피드백용 짧은 글(챗봇이 읽는다).
export function dayText(rec) {
  const L = [`## ${rec.date}`];
  const plan = (rec.plan || []).filter((p) => !p.fixed);
  if (plan.length) {
    const done = plan.filter((p) => p.done);
    L.push(`시간표 완료 ${done.length}/${plan.length}` + (plan.length > done.length ? ` · 못 한 칸: ${plan.filter((p) => !p.done).map((p) => `${p.time} ${p.title}`).join(" / ")}` : ""));
  } else L.push("시간표 기록 없음");
  const hs = Object.entries(rec.habits || {});
  if (hs.length) L.push(`습관: ${hs.map(([id, v]) => `${id}${v ? "✓" : "✗"}`).join(" ")}`);
  if (rec.diary) L.push(`기분 ${rec.diary.mood || "-"}/5 · 돌아보기: ${String(rec.diary.text || "").slice(0, 600)}`);
  else L.push("돌아보기 안 씀");
  return L.join("\n");
}
