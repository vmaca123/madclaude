import { snapshotDay } from "../../src/days.js";
import { linkCandidates, syncPlanToMark } from "../../src/link.js";
import { habitTitle } from "../../src/render.js";
import { habitDay } from "../../src/routine.js";
import { backLocation } from "../../src/util.js";

// Pages 함수: 대시보드의 '읽음 표시·했음·되돌리기' 버튼을 받아 KV("marks")에 적는다.
// 표시는 대시보드에만 남는다. LMS에는 아무것도 보내지 않아서 토큰은 계속 읽기 전용이다.
// 같은 사이트에서 보낸 폼만 받는다(Sec-Fetch-Site·Origin 확인). 사이트 앞의 Cloudflare Access가 본인만 여기까지 오게 한다.
const ACTS = new Set(["read", "done", "undo"]);
const ID_RE = /^[a-z_]{1,40}:\d{1,20}$/;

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
  const id = String(form.get("id") || "");
  const act = String(form.get("act") || "");
  const back = String(form.get("back") || "");
  if (!ACTS.has(act) || !ID_RE.test(id)) return reply("잘못된 요청이에요.", 400);

  const lms = JSON.parse((await env.HUB.get("lms")) || "null");
  const tasks = JSON.parse((await env.HUB.get("tasks")) || "null")?.tasks || []; // LMS 밖에서 찾은 과제도 '했음' 대상
  const conv = lms?.messages?.find((x) => x.id === id);
  const item = [...(lms?.items || []), ...tasks].find((x) => x.id === id);
  if (act === "read" ? !conv : !item) return reply("지금 목록에 없는 항목이에요. 대시보드를 새로 열어 보세요.", 404);

  const marks = JSON.parse((await env.HUB.get("marks")) || "{}");
  if (act === "read") marks[id] = { ...marks[id], read: conv.at }; // 새 메시지가 오면 at이 바뀌어 다시 '안 읽음'
  if (act === "done") marks[id] = { ...marks[id], done: new Date().toISOString() };
  if (act === "undo" && marks[id]) {
    delete marks[id].done;
    if (!Object.keys(marks[id]).length) delete marks[id];
  }
  // 지금 LMS 목록에 없는 항목의 표시는 버린다(값이 계속 커지지 않게).
  const known = new Set([...(lms?.items || []), ...(lms?.messages || []), ...tasks].map((x) => x.id));
  for (const k of Object.keys(marks)) if (!known.has(k)) delete marks[k];
  await env.HUB.put("marks", JSON.stringify(marks));
  if (act !== "read") await checkLinkedPlan(env, id, lms, tasks, marks);

  const location = backLocation(back); // 할 일은 오늘 탭, 과목 카드·학교 메시지는 학교 탭으로
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

// 과제를 완료/되돌리면 오늘 시간표에서 그 과제를 가리키는 칸도 같이 체크/해제(KV plan_done). 규칙은 src/link.js.
async function checkLinkedPlan(env, id, lms, tasks, marks) {
  const nowMs = Date.now();
  const day = habitDay(nowMs);
  const [advice, planDone] = await Promise.all([
    env.HUB.get("advice").then((v) => JSON.parse(v || "null")), env.HUB.get("plan_done").then((v) => JSON.parse(v || "{}"))]);
  const items = linkCandidates(lms, { tasks }, nowMs);
  if (!syncPlanToMark({ advice, day, items, marks, planDone, id, nowMs, isHabit: habitTitle })) return;
  await env.HUB.put("plan_done", JSON.stringify(planDone));
  await snapshotDay(env, day);
}
