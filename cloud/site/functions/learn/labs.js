// Pages 함수: 실습 문제 목록(/learn/labs).
import { renderLabs } from "../../../src/learn.js";
import { load, page } from "../../../src/learnhttp.js";

export async function onRequestGet({ env }) {
  const [index, labs, state] = await Promise.all([load(env, "learn", null), load(env, "labs", null), load(env, "learn_state", {})]);
  return page(renderLabs(index, labs, state, new Date()));
}
