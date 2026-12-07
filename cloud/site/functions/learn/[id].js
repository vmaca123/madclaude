// Pages 함수: 레슨 한 장(/learn/f22). 목록(KV "learn")에 있는 id만 받고, 본문은 KV "lesson:<id>"에서 읽는다.
import { LESSON_RE, findLesson, renderLesson } from "../../../src/learn.js";
import { load, page, text } from "../../../src/learnhttp.js";

export async function onRequestGet({ env, params }) {
  const id = String(params.id || "");
  if (!LESSON_RE.test(id)) return text("없는 레슨이에요.", 404);
  const [index, state, memos, labs] = await Promise.all([
    load(env, "learn", null), load(env, "learn_state", {}), load(env, "memos", null), load(env, "labs", null)]);
  if (!findLesson(index, id)) return text("없는 레슨이에요. 학습 탭을 새로 열어 보세요.", 404);
  const lesson = await load(env, `lesson:${id}`, null);
  if (!lesson) return text("이 레슨 본문이 아직 안 올라왔어요. 1시간 안에 다시 열어 보세요.", 404);
  return page(renderLesson(index, { ...lesson, id }, state, new Date(), { memos, labs }));
}
