// Pages 함수: '학습' 탭(/learn). 오늘 복습, 이어서 읽기, 실습 점수, 트랙별 로드맵.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { renderLearn } from "../../../src/learn.js";
import { load, page } from "../../../src/learnhttp.js";

export async function onRequestGet({ env }) {
  const [index, state, memos, labs] = await Promise.all([
    load(env, "learn", null), load(env, "learn_state", {}), load(env, "memos", null), load(env, "labs", null)]);
  return page(renderLearn(index, state, new Date(), { memos, labs }));
}
