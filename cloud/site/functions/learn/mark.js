// Pages 함수: 학습 화면의 버튼을 받아 KV("learn_state")에 적는다.
//   read·unread(레슨 읽음), try(문제 카드에 적은 답) → ok·no(맞음/틀림, 적은 답이 판정과 함께 log로), fb(레슨 난이도·길이), answer(실습 답 채점), can·uncan(단계 목표 '할 수 있어요')
// PC 수집이 data/private/learn_state.json으로 내려받고, 아침 예약 작업이 "안 읽은 레슨 수"와 난이도 피드백을 보고 다음 레슨을 만든다.
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
import { CARD_RE, GOAL_RE, LAB_RE, LESSON_RE, applyLabAnswer, applyMark } from "../../../src/learn.js";
import { load, text } from "../../../src/learnhttp.js";

const ID_FOR = { read: LESSON_RE, unread: LESSON_RE, fb: LESSON_RE, ok: CARD_RE, no: CARD_RE, try: CARD_RE, answer: LAB_RE, can: GOAL_RE, uncan: GOAL_RE };

const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

const go = (location) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) return text("다른 사이트에서 온 요청이라 막았어요. 학습 탭을 새로 열고 다시 눌러 주세요.", 403);
  const form = await request.formData();
  const act = String(form.get("act") || "");
  const id = String(form.get("id") || "");
  const back = String(form.get("back") || "");
  if (!ID_FOR[act]?.test(id)) return text("잘못된 요청이에요.", 400);
  const now = new Date();
  const state = await load(env, "learn_state", {});

  if (act === "answer") {
    const q = Number(form.get("q"));
    const answer = String(form.get("answer") || "").slice(0, 200);
    if (!Number.isInteger(q) || !answer.trim()) return text("답이 비어 있어요. 뒤로 가서 적어 주세요.", 400);
    const result = await applyLabAnswer(await load(env, "labs", null), state, id, q, answer, now);
    if (!result) return text("지금 목록에 없는 문제예요. 학습 탭을 새로 열어 보세요.", 404);
    state.updated = now.toISOString();
    await env.HUB.put("learn_state", JSON.stringify(state));
    return go(`/learn/lab/${id}?r=${result}${q}#${state.labs[id].done ? "solution" : `q${q}`}`);
  }

  const index = await load(env, "learn", null);
  if (!applyMark(index, state, act, id, now, String(form.get("v") || ""))) return text("지금 목록에 없는 항목이에요. 학습 탭을 새로 열어 보세요.", 404);
  state.updated = now.toISOString();
  await env.HUB.put("learn_state", JSON.stringify(state));

  const card = CARD_RE.exec(id);
  if (back === "review") return go("/learn/review");
  if (back === "lesson") return go(card ? `/learn/${card[1]}#c${card[2]}` : `/learn/${id}#${act === "fb" ? "fb" : "done"}`);
  if (act === "can" || act === "uncan") return go(`/learn#s${GOAL_RE.exec(id)[1]}`);
  return go("/learn");
}
