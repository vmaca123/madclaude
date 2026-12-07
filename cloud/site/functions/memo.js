import { backLocation } from "../../src/util.js";

// Pages 함수: 대시보드 과목 카드의 '메모 저장·지우기'를 받아 KV("memos")에 적는다.
// 메모는 "이런 것도 있다, 이걸 봐 줬으면 한다" 같은 사용자의 말이다. PC 수집이 data/private/memos.json으로 내려받아
// 비공개 저장소에 올리므로, Claude가 피드백·하루 계획을 짤 때 과목 파일과 함께 읽는다.
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
const MAX_TEXT = 2000;
const MAX_MEMOS = 300;
const ID_RE = /^memo:\d{1,20}$/;
const TABS = new Set(["나", "돈", "트렌드", "이력", "프로젝트 후보"]); // 과목이 아니라 탭에 다는 메모의 과목 자리 값
const LESSON_COURSE = /^학습:[a-z]\d{1,4}$/; // 학습 탭의 레슨에 다는 메모·질문(과목 자리 값이 "학습:<레슨 id>")
const LESSON_BACK = /^lesson-([a-z]\d{1,4})$/;
const BACK_TAB = { me: "/me#me", money: "/money#memo", trend: "/trend#memo", learn: "/learn#memo", portfolio: "/portfolio#memo", projects: "/projects#memo" };

// 같은 사이트에서 보낸 폼인지. 브라우저가 붙이는 Sec-Fetch-Site(페이지 스크립트로 못 바꿈)를 먼저 보고, 없으면 Origin을 본다.
const fromThisSite = (request) => {
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  return request.headers.get("Origin") === new URL(request.url).origin;
};

const reply = (text, status) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestPost({ env, request }) {
  if (!fromThisSite(request)) return reply("다른 사이트에서 온 요청이라 막았어요. 대시보드를 새로 열고 다시 눌러 주세요.", 403);
  const form = await request.formData();
  const act = String(form.get("act") || "");
  const back = String(form.get("back") || "");
  const store = JSON.parse((await env.HUB.get("memos")) || '{"memos":[]}');

  if (act === "add") {
    const text = String(form.get("text") || "").replace(/\r\n/g, "\n").trim();
    const course = String(form.get("course") || "");
    if (!text) return reply("메모가 비어 있어요. 뒤로 가서 적어 주세요.", 400);
    if (text.length > MAX_TEXT) return reply(`메모는 ${MAX_TEXT}자까지예요.`, 400);
    // 과목 이름은 지금 LMS 과목 목록에 있는 것만 받는다(빈 값은 '학교 생활 전체', "나"·"돈"은 그 탭).
    const lms = JSON.parse((await env.HUB.get("lms")) || "null");
    if (course && !TABS.has(course) && !LESSON_COURSE.test(course) && !(lms?.courses || []).includes(course)) return reply("모르는 과목이에요. 대시보드를 새로 열어 보세요.", 400);
    store.memos.unshift({ id: `memo:${Date.now()}`, course, text, at: new Date().toISOString() });
    store.memos = store.memos.slice(0, MAX_MEMOS);
  } else if (act === "del") {
    const id = String(form.get("id") || "");
    if (!ID_RE.test(id)) return reply("잘못된 요청이에요.", 400);
    store.memos = store.memos.filter((m) => m.id !== id);
  } else {
    return reply("잘못된 요청이에요.", 400);
  }
  await env.HUB.put("memos", JSON.stringify(store));
  const lesson = LESSON_BACK.exec(back);
  const location = lesson ? `/learn/${lesson[1]}#memo` : BACK_TAB[back] || backLocation(back);
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}
