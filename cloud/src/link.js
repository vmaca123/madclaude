// 시간표 칸 ↔ 과제(LMS 과제·할 일) 잇기.
// 플래너에서 칸을 완료하면 그 칸이 가리키는 과제도 '완료로 표시'(KV marks)되고, 학교 탭·오늘 탭에서 과제를 완료하면 그 과제만 담긴 칸도 체크된다(KV plan_done).
// 칸 제목엔 과제 id가 없어서 제목끼리 비교한다. 틀리게 잇는 것보다 못 잇는 게 낫게, 아래처럼 보수적으로 본다.
// - 과제 제목에 번호(14_1, 03 같은)가 있으면: 그 번호가 칸 제목에 전부 있고, 과목 이름이나 과제 제목 글자(2글자씩)가 2개 이상 겹칠 때만
// - 번호가 없으면: 과제 제목 글자(2글자씩)가 3개 이상이면서 60% 이상 겹칠 때만
// - '준비·연습·시작·초안' 같은 칸은 과제를 끝낸 게 아니라서 잇지 않는다. 고정 칸·습관 칸도 잇지 않는다(호출하는 쪽에서 거른다).
import { snapshotDay } from "./days.js";
import { habitTitle, planKey, splitPlan } from "./render.js";
import { habitDay } from "./routine.js";

const PARTIAL = /준비|연습|시작|일부|절반|초안|복습|확인|조사|찾기|읽기|계획|물어|문의/;
// 괄호 안(마감 시각·메모), 학기 코드(20252), '복사본'은 비교에서 뺀다.
const clean = (s) => String(s || "").toLowerCase()
  .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
  .replace(/(^|[\s_])2\d{4}(?=$|[\s_])/g, " ")
  .replace(/복사본/g, " ");
const nums = (s) => new Set(s.match(/\d+(?:_\d+)*/g) || []);
const grams = (s) => {
  const g = new Set();
  for (const w of s.split(/[^0-9a-z가-힣]+/)) for (let i = 0; i + 1 < w.length; i++) {
    const b = w.slice(i, i + 2);
    if (!/\d/.test(b)) g.add(b);
  }
  return g;
};

// 칸 제목이 가리키는 과제 id들(한 칸에 같은 과목 과제를 묶어 둔 경우 여러 개).
export function linkedItems(title, items) {
  const t = clean(title);
  if (PARTIAL.test(t)) return [];
  const tn = nums(t), tg = grams(t);
  const share = (set) => { let n = 0; for (const x of set) if (tg.has(x)) n++; return n; };
  const out = [];
  for (const it of items) {
    const c = clean(it.title);
    const n = nums(c), cg = grams(c);
    if (n.size) {
      const course = grams(clean(it.course).replace(/\d+분반/g, " "));
      if ([...n].every((x) => tn.has(x)) && (share(course) >= 2 || share(cg) >= 2)) out.push(it.id);
    } else if (cg.size >= 3 && share(cg) >= Math.max(3, Math.ceil(cg.size * 0.6))) {
      out.push(it.id);
    }
  }
  return out;
}

// 이을 후보: 아직 안 낸 LMS 과제 + 할 일, 마감이 앞뒤 30일 안(할 일은 날짜 없어도).
export function linkCandidates(lms, tasks, nowMs) {
  const win = 30 * 86400000;
  const ok = (it) => !it.submitted && (!it.due || Math.abs(Date.parse(it.due) - nowMs) <= win);
  return [...(lms?.items || []), ...(tasks?.tasks || [])].filter(ok);
}

// 그날 시간표에서 잇기 대상 칸(고정·습관 아님)과 그 칸의 과제 id들.
export function planLinks(advice, day, items, isHabit) {
  if (advice?.date !== day || !advice.text) return [];
  return splitPlan(advice.text).plan
    .filter((p) => !p.fixed && !isHabit(p.title))
    .map((p) => ({ key: planKey(p.s, p.title), title: p.title, ids: linkedItems(p.title, items) }))
    .filter((r) => r.ids.length);
}

// 과제 id 하나를 완료/되돌렸을 때 그 과제와 이어진 칸의 체크를 맞춘다(planDone = KV plan_done을 그대로 고친다).
// 한 칸에 과제 여러 개를 묶어 뒀으면 전부 완료일 때만 체크. 바뀐 게 있으면 true.
export function syncPlanToMark({ advice, day, items, marks, planDone, id, nowMs, isHabit }) {
  const rows = planLinks(advice, day, items, isHabit).filter((r) => r.ids.includes(id));
  if (!rows.length) return false;
  const d = { ...(planDone[day] || {}) };
  for (const r of rows) {
    if (r.ids.every((x) => marks[x]?.done)) d[r.key] = d[r.key] || new Date(nowMs).toISOString();
    else delete d[r.key];
  }
  planDone[day] = d;
  return true;
}

// LMS에 '제출됨'으로 잡힌 과제는 오늘 시간표의 그 칸도 자동 체크(KV plan_done).
// 푸시 크론(5분마다)과 LMS 수집 직후에 부른다. LMS는 매시간 47분(그리고 PC가 올릴 때) 새로 받아서, 제출하고 체크되기까지 최대 1시간쯤 걸린다(추정).
// 한 칸에 과제가 여럿이면 전부 제출(또는 대시보드에서 완료)일 때만. 자동으로 한 번 체크한 칸은 plan_auto:<날짜>에 적어 두고,
// 학생이 그 체크를 풀면 다시 체크하지 않는다.
export async function syncSubmitted(env, nowMs) {
  const day = habitDay(nowMs);
  const get = async (k, f) => { const v = await env.HUB.get(k); return v === null ? f : JSON.parse(v); };
  const advice = await get("advice", null);
  if (advice?.date !== day || !advice.text) return;
  const [lms, tasks, marks, planDone, auto] = await Promise.all([
    get("lms", null), get("tasks", null), get("marks", {}), get("plan_done", {}), get(`plan_auto:${day}`, {})]);
  const win = 30 * 86400000;
  const items = [...(lms?.items || []), ...(tasks?.tasks || [])].filter((it) => !it.due || Math.abs(Date.parse(it.due) - nowMs) <= win);
  const byId = new Map(items.map((it) => [it.id, it]));
  const d = { ...(planDone[day] || {}) };
  let changed = false;
  for (const r of planLinks(advice, day, items, habitTitle)) {
    if (d[r.key] || auto[r.key]) continue;
    const sub = r.ids.filter((id) => byId.get(id)?.submitted);
    if (sub.length && r.ids.every((id) => byId.get(id)?.submitted || marks[id]?.done)) {
      d[r.key] = new Date(nowMs).toISOString();
      auto[r.key] = sub.join(",");
      changed = true;
    }
  }
  if (!changed) return;
  planDone[day] = d;
  await env.HUB.put("plan_done", JSON.stringify(planDone));
  await env.HUB.put(`plan_auto:${day}`, JSON.stringify(auto), { expirationTtl: 3 * 86400 });
  await snapshotDay(env, day);
}
