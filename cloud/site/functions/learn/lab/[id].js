// Pages 함수: 실습 문제 한 장(/learn/lab/lab1). 답은 /learn/mark가 채점하고 ?r=ok2 같은 결과를 달아 돌려보낸다.
import { LAB_RE, findLab, renderLab } from "../../../../src/learn.js";
import { load, page, text } from "../../../../src/learnhttp.js";

export async function onRequestGet({ env, params, request }) {
  const id = String(params.id || "");
  if (!LAB_RE.test(id)) return text("없는 실습이에요.", 404);
  const [index, labs, state] = await Promise.all([load(env, "learn", null), load(env, "labs", null), load(env, "learn_state", {})]);
  const lab = findLab(labs, id);
  if (!lab) return text("없는 실습이에요. 학습 탭을 새로 열어 보세요.", 404);
  const r = new URL(request.url).searchParams.get("r") || "";
  return page(renderLab(index, labs, lab, state, new Date(), /^(ok|no)\d{1,2}$/.test(r) ? r : ""));
}
