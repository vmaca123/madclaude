// Pages 함수: 오늘 복습(/learn/review). 차례가 된 문제를 한 번에 하나씩 보여 준다.
import { renderReview } from "../../../src/learn.js";
import { load, page } from "../../../src/learnhttp.js";

export async function onRequestGet({ env }) {
  const [index, state] = await Promise.all([load(env, "learn", null), load(env, "learn_state", {})]);
  return page(renderReview(index, state, new Date()));
}
