// 클라우드 수집기(Cloudflare Worker). 매시간 학사일정·공지·LMS를 모아 KV에 두고, 대시보드 HTML까지 만들어 둔다.
// 바깥 주소(workers.dev)는 꺼 두어서 인터넷에서 직접 부를 수 없다. 화면은 Pages(Access로 보호)가 KV를 읽어 보여 준다.
// PC용 Python 허브(hub/__main__.py의 sync)와 같은 순서·규칙으로 돈다.
import { collect as collectCalendar } from "./calendar.js";
import { collect as collectLms } from "./lms.js";
import { syncBodies } from "./messages.js";
import { collect as collectNotices, fetchSummary } from "./notices.js";
import { render } from "./render.js";
import { kstDate, kstIso } from "./util.js";
import { push } from "./push.js";
import { finalizeYesterday } from "./days.js";
import { autoPlan } from "./chat.js";
import { syncSubmitted } from "./link.js";
import { alarms } from "./alarm.js";

const PUSH_CRON = "*/5 * * * *"; // wrangler.toml의 crons와 글자까지 같아야 한다
const ALARM_CRON = "* * * * *"; // 칸 알람(1분마다). 이것도 wrangler.toml과 같아야 한다

const MAX_NOTICES = 400;
const MAX_SUMMARIES = 10; // 한 번에 본문을 새로 읽어 올 공지 수(학교 서버에 부담 안 주게)

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

// 바뀌었을 때만 쓴다(KV 무료 쓰기 횟수를 아끼려고).
async function save(env, key, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if ((await env.HUB.get(key)) !== text) await env.HUB.put(key, text);
}

export async function sync(env, now = new Date()) {
  const problems = []; // 이번에 수집이 실패해 이전 데이터를 쓴 소스. 대시보드 상태줄에 '멈춤'으로 뜬다.
  const errors = []; // 실패 이유(KV status에 남겨 원인을 볼 수 있게). 토큰은 오류 문구에 들어가지 않는다.

  let calendar;
  try {
    calendar = await collectCalendar(now);
    await save(env, "calendar", calendar);
  } catch (e) {
    console.log(`[경고] 학사일정 수집 실패, 이전 데이터를 씀: ${e.message}`);
    errors.push(`학사일정: ${e.message}`);
    problems.push("학사일정");
    calendar = await load(env, "calendar", []);
  }

  const previous = await load(env, "notices", null);
  const firstRun = previous === null; // 처음엔 기존 공지의 본문 요약을 한꺼번에 읽지 않는다.
  const stored = new Map((previous || []).map((n) => [n.id, n]));
  const { notices: fresh, failed } = await collectNotices();
  if (failed.length) problems.push(`공지(${failed.join(", ")})`);
  let fetched = 0;
  for (const n of fresh) {
    const old = stored.get(n.id) || {};
    n.first_seen = old.first_seen || kstDate(now);
    if (old.summary) n.summary = old.summary;
    else if (!stored.has(n.id) && !firstRun && fetched < MAX_SUMMARIES) {
      n.summary = await fetchSummary(n);
      fetched++;
    }
    stored.set(n.id, n);
  }
  const notices = [...stored.values()]
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, MAX_NOTICES);
  await save(env, "notices", notices);

  let lms = null;
  if (env.CANVAS_TOKEN) {
    try {
      lms = await collectLms(env.CANVAS_TOKEN, now);
      await save(env, "lms", lms);
      await syncSubmitted(env, Date.now()).catch((e) => console.log(`[경고] 제출 → 시간표 체크 실패: ${e.message}`));
    } catch (e) { // 토큰 만료·학교 차단 등. 대시보드는 이전 데이터로 계속 만든다.
      console.log(`[경고] LMS 수집 실패, 이전 데이터를 씀: ${e.message}`);
      errors.push(`LMS: ${e.message}`);
      problems.push("LMS");
      lms = await load(env, "lms", null);
    }
  }

  // 대화 본문은 대시보드에서 펼쳐 읽는 용도. 실패해도 지난번에 모은 본문으로 그린다.
  let bodies = {};
  if (env.CANVAS_TOKEN && lms?.messages?.length && !problems.includes("LMS")) {
    try {
      ({ stored: bodies } = await syncBodies(env, env.CANVAS_TOKEN, lms.messages));
    } catch (e) {
      console.log(`[경고] 메시지 본문 수집 실패, 이전 본문을 씀: ${e.message}`);
      errors.push(`메시지 본문: ${e.message}`);
      bodies = await load(env, "messages_full", {});
    }
  } else {
    bodies = await load(env, "messages_full", {});
  }

  // 출결(앱 전용)과 실제 주간 일정은 학교 웹으로 못 읽어서 PC에서 data/private/의 json을 손으로 올린다.
  const attendance = await load(env, "attendance", null);
  const marks = await load(env, "marks", {}); // 대시보드에서 누른 읽음·했음 표시
  const schedule = await load(env, "schedule", null);
  const tasks = await load(env, "tasks", null); // LMS 밖에서 찾은 과제
  const memos = await load(env, "memos", null); // 대시보드에서 적은 메모
  await env.HUB.put("page:index", render(calendar, notices, lms, now, problems, "클라우드", { bodies, attendance, marks, schedule, tasks, memos }));
  await env.HUB.put("status", JSON.stringify({ at: kstIso(now), problems, errors: errors.map((e) => e.slice(0, 300)) }));
  console.log(`학사일정 ${calendar.length}건 · 공지 ${notices.length}건 · LMS ${lms ? `항목 ${lms.items.length}개` : "없음"}` +
    (problems.length ? ` · 멈춤: ${problems.join(", ")}` : ""));
}

export default {
  async scheduled(event, env, ctx) {
    // 크론이 둘: 매시 47분은 수집, 5분마다는 폰 푸시(src/push.js). 섞이면 LMS를 5분마다 부르게 되니 꼭 나눈다.
    // 5분 크론: 폰 푸시 + 06시대에 어제 하루 기록(day:<날짜>) 닫기 + 07:30까지 시간표가 없으면 클라우드가 대신 짜기
    if (event.cron === ALARM_CRON) { // 1분마다: 시간표 칸 알람(src/alarm.js)만
      ctx.waitUntil(alarms(env, event.scheduledTime).catch((e) => console.log(`[경고] 칸 알람 실패: ${e.message}`)));
      return;
    }
    if (event.cron === PUSH_CRON) {
      ctx.waitUntil(Promise.all([push(env, event.scheduledTime), finalizeYesterday(env, event.scheduledTime),
        syncSubmitted(env, event.scheduledTime).catch((e) => console.log(`[경고] 제출 → 시간표 체크 실패: ${e.message}`)),
        autoPlan(env, event.scheduledTime).catch((e) => console.log(`[경고] 자동 시간표 실패: ${e.message}`))]));
    }
    else ctx.waitUntil(sync(env));
  },
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
