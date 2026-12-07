// Pages 함수 '오늘'(/)과 '학교'(/school)가 같이 쓰는 부분: 수집기가 KV에 모아 둔 데이터로 화면을 열 때마다 그린다
// (읽음·했음 표시가 바로 보이게). 데이터가 없거나 그리다 실패하면 '오늘'은 수집기가 매시간 만들어 두는 화면(page:index)을 보여 준다.
// 이 사이트 앞에는 Cloudflare Access가 있어서 허용한 이메일로 로그인해야 여기까지 온다.
import { recentDays } from "./days.js";
import { CSP, render } from "./render.js";
import { kstIso } from "./util.js";

const OPEN_RE = /^(course-\d{1,2}|school|todo)$/;
// 강의자료실 순찰(본인 크롬 로그인으로 읽음)의 결과가 KV "lms_login"에 있다.
// needed: 로그인 화면을 만남. ok_at: 마지막으로 제대로 읽은 시각(크롬이 꺼져 못 읽으면 이 값이 멈춘다).
const LOGIN_ALERT = "크롬의 LMS 로그인이 풀려서 강의자료실 순찰이 멈췄어요. 크롬에서 LMS에 한 번 로그인해 주세요.";
const STALE_HOURS = 36;

function patrolAlert(login, now) {
  if (login.needed) return LOGIN_ALERT;
  if (!login.ok_at) return "";
  const hours = (now - new Date(login.ok_at)) / 3600000;
  if (hours < STALE_HOURS) return "";
  return `강의자료실을 ${Math.floor(hours / 24) || 1}일째 못 읽었어요(순찰 때 크롬에 연결이 안 됨). PC와 Claude 앱을 켜 두면 다음 순찰이 다시 읽어요.`;
}

async function load(env, key, fallback) {
  const v = await env.HUB.get(key);
  return v === null ? fallback : JSON.parse(v);
}

// view: "today"(오늘 탭) 또는 "school"(학교 탭)
export async function hubPage(env, request, view) {
  let html = null;
  try {
    const [calendar, notices, lms, bodies, attendance, marks, schedule, status, pc, tasks, login, memos, advice, routine, habits, planDone, days] = await Promise.all([
      load(env, "calendar", []), load(env, "notices", []), load(env, "lms", null), load(env, "messages_full", {}),
      load(env, "attendance", null), load(env, "marks", {}), load(env, "schedule", null), load(env, "status", {}),
      load(env, "pc_sync", {}), load(env, "tasks", null), load(env, "lms_login", {}), load(env, "memos", null), load(env, "advice", null),
      load(env, "routine", {}), load(env, "habits_log", {}), load(env, "plan_done", {}), view === "today" ? recentDays(env, Date.now(), 8) : [],
    ]);
    if (lms) {
      const now = new Date();
      const open = new URL(request.url).searchParams.get("open") || "";
      // 클라우드가 LMS를 못 받아도 PC가 2시간 안에 올렸으면 멈춘 게 아니다(학교가 Cloudflare 요청을 거부할 때가 있음).
      let problems = status.problems || [];
      let origin = "클라우드";
      if (pc.at && now - new Date(pc.at) < 2 * 3600 * 1000) {
        problems = problems.filter((p) => p !== "LMS");
        origin = `클라우드, LMS는 PC가 ${kstIso(pc.at).slice(11, 16)}에 올림`;
      }
      html = render(calendar, notices, lms, now, problems, origin, {
        bodies, attendance, marks, schedule, tasks, memos, view, advice, routine, habits, planDone, days,
        alert: patrolAlert(login, now), collectedAt: status.at || null, open: OPEN_RE.test(open) ? open : "",
      });
    }
  } catch (e) {
    console.log(`[경고] 화면 그리기 실패(${view}): ${e.message}`);
  }
  if (!html && view === "today") html = await env.HUB.get("page:index");
  const headers = {
    "content-type": html ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": CSP,
    "referrer-policy": "same-origin", // 폼의 Origin이 null이 되지 않게(render.js 참고)
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
  };
  return new Response(html || "아직 첫 수집 전이에요. 1시간 안에 다시 열어 보세요.", { status: html ? 200 : 503, headers });
}
