// '학습' 탭(/learn): 포렌식 성장 경로(단계·목표 체크)·오늘 1시간·레슨 한 장·오늘 복습·실습 문제. 자바스크립트 없이 폼과 <details>만 쓴다.
// 원본은 PC의 data/private/trend(예약 작업 morning-trend가 씀)이고, PC가 KV "learn"(로드맵·레슨 목록·문제 카드),
// "lesson:<id>"(본문·요약·질문의 답), "labs"(실습 문제, 정답은 해시)로 올린다.
// 읽음·맞음/틀림·난이도·실습 풀이는 KV "learn_state"에 적고, PC가 내려받아 예약 작업이 다음 레슨을 만들 때 본다.
import { doc, md, mdInline } from "./render.js";
import { addDays, escapeHtml as esc, kstDate, kstIso } from "./util.js";

export const LESSON_RE = /^[a-z]\d{1,4}$/;
export const CARD_RE = /^([a-z]\d{1,4})\.(\d{1,2})$/;
export const LAB_RE = /^lab\d{1,3}$/;
export const GOAL_RE = /^g(\d{1,2})\.(\d{1,2})$/; // 단계 목표 체크(g<단계>.<몇 번째 목표>)
export const FEEDBACK = { hard: "어려웠어요", ok: "딱 좋았어요", easy: "쉬웠어요", long: "너무 길어요" };
const STEPS = [1, 3, 7, 14, 30]; // 맞힐 때마다 다음 복습까지의 날 수. 틀리면 처음(내일)으로 돌아간다.

const allLessons = (index) => (index?.tracks || []).flatMap((t) => (t.lessons || []).map((l) => ({ ...l, track: t })));
export const findLesson = (index, id) => allLessons(index).find((l) => l.id === id) || null;
export const findLab = (labs, id) => (labs?.labs || []).find((l) => l.id === id) || null;
const cmpId = (a, b) => a.localeCompare(b, "en", { numeric: true });
const mmdd = (d) => String(d || "").slice(5, 10).replace("-", "/");

// 실습 답 채점: scripts/make_labs.py의 norm·lab_hash와 같은 식이어야 한다.
export const normAnswer = (s) => String(s).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
export async function labHash(id, q, answer) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hub-lab:${id}:${q}:${normAnswer(answer)}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 오늘까지 복습할 차례가 된 카드(오래 밀린 것부터).
export function dueCards(index, state, today) {
  const rows = [];
  for (const l of allLessons(index)) {
    (l.cards || []).forEach((card, i) => {
      const id = `${l.id}.${i + 1}`;
      const s = state?.cards?.[id];
      if (s && s.due <= today) rows.push({ id, lesson: l, card, s });
    });
  }
  return rows.sort((a, b) => a.s.due.localeCompare(b.s.due) || cmpId(a.id, b.id));
}

// 버튼 하나를 state에 반영한다. 모르는 id면 false.
export function applyMark(index, state, act, id, now, value = "") {
  const today = kstDate(now);
  state.read ||= {};
  state.cards ||= {};
  if (act === "read" || act === "unread" || act === "fb") {
    const l = findLesson(index, id);
    if (!l) return false;
    if (act === "fb") {
      if (!(value in FEEDBACK)) return false;
      (state.fb ||= {})[id] = { v: value, at: now.toISOString() };
      return true;
    }
    if (act === "unread") { delete state.read[id]; return true; }
    state.read[id] = now.toISOString();
    // 아직 안 푼 문제는 내일부터 복습에 나오게 한다.
    (l.cards || []).forEach((_, i) => { state.cards[`${id}.${i + 1}`] ||= { box: 0, due: addDays(today, 1) }; });
    return true;
  }
  if (act === "can" || act === "uncan") {
    const g = GOAL_RE.exec(id);
    const st = g && (index?.tracks?.[0]?.stages || [])[Number(g[1]) - 1];
    if (!st || !(st.goals || [])[Number(g[2]) - 1]) return false;
    state.can ||= {};
    if (act === "can") state.can[id] = now.toISOString();
    else delete state.can[id];
    return true;
  }
  const m = CARD_RE.exec(id);
  const l = m && findLesson(index, m[1]);
  if (!l || Number(m[2]) < 1 || Number(m[2]) > (l.cards || []).length) return false;
  const s = state.cards[id] || {};
  if (act === "try") { // 적은 답을 맞음/틀림 누르기 전까지 잡아 둔다
    state.cards[id] = { ...s, pending: { a: String(value).slice(0, 500), at: now.toISOString() } };
    return true;
  }
  const box = act === "ok" ? Math.min((s.box || 0) + 1, STEPS.length) : 0;
  const log = [...(s.log || [])];
  if (s.pending) log.push({ ...s.pending, v: act });
  state.cards[id] = {
    box, due: addDays(today, box ? STEPS[box - 1] : 1), at: now.toISOString(),
    ok: (s.ok || 0) + (act === "ok" ? 1 : 0), no: (s.no || 0) + (act === "no" ? 1 : 0),
    ...(log.length ? { log: log.slice(-CARD_LOG_KEEP) } : {}),
  };
  return true;
}

// 실습 답 하나를 채점해 state에 적는다 → "ok" | "no" | null(없는 문제).
export async function applyLabAnswer(labs, state, id, q, answer, now) {
  const lab = findLab(labs, id);
  const question = lab?.questions?.[q - 1];
  if (!question) return null;
  const s = ((state.labs ||= {})[id] ||= { ok: {}, tries: 0 });
  if (s.ok[q]) return "ok"; // 이미 맞힌 문제는 다시 세지 않는다
  s.tries += 1;
  if ((await labHash(id, q, answer)) !== question.hash) return "no";
  s.ok[q] = now.toISOString();
  if (lab.questions.every((_, i) => s.ok[i + 1])) s.done = now.toISOString();
  return "ok";
}

const labScore = (labs, state) => {
  const all = labs?.labs || [];
  const done = all.filter((l) => state?.labs?.[l.id]?.done);
  return { total: all.length, done: done.length, points: done.reduce((n, l) => n + (l.points || 0), 0), max: all.reduce((n, l) => n + (l.points || 0), 0) };
};

const form = (act, id, back, label, cls = "", extra = "") =>
  `<form class="act btn${cls ? " " + cls : ""}" method="post" action="/learn/mark"><input type="hidden" name="act" value="${act}">` +
  `<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="back" value="${back}">${extra}<button>${esc(label)}</button></form>`;

// 문제 카드: 답을 직접 적어 제출(act=try) → 내 답과 정답을 나란히 보고 맞음/틀림을 누른다.
// 적은 답은 state.cards[id].pending에 있다가, 맞음/틀림을 누르면 log에 판정과 함께 쌓인다(무엇을 헷갈렸는지 남기려고).
const CARD_LOG_KEEP = 10;
const mineText = (a) => (a && a.trim() ? esc(a) : '<span class="meta">(모름 — 비워서 냄)</span>');

function cardBlock(id, card, s, back, n) {
  const when = n && s?.due ? `<p><span class="meta">${s.at ? `맞음 ${s.ok || 0} · 틀림 ${s.no || 0} · ` : ""}다음 복습 ${mmdd(s.due)}</span></p>` : "";
  const head = `<div class="qa" id="c${n}"><p class="q">${n ? `<span class="meta">문제 ${n}</span> ` : ""}${mdInline(card.q)}</p>`;
  const p = s?.pending;
  if (!p) {
    return head +
      `<form class="try" method="post" action="/learn/mark"><input type="hidden" name="act" value="try">` +
      `<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="back" value="${back}">` +
      `<textarea name="v" rows="2" maxlength="500" placeholder="내 답을 적어요. 모르면 비워 두고 내도 돼요" aria-label="내 답"></textarea>` +
      `<button>제출하고 정답 보기</button></form>${when}</div>`;
  }
  const lastNo = [...(s.log || [])].reverse().find((x) => x.v === "no");
  return head +
    `<div class="cmp"><p><span class="meta">내 답</span><br>${mineText(p.a)}</p>` +
    `<p><span class="meta">정답</span><br>${mdInline(card.a)}</p></div>` +
    (lastNo ? `<p class="meta">지난번 틀린 답(${mmdd(kstDate(new Date(lastNo.at)))}): ${lastNo.a ? esc(lastNo.a) : "(모름)"}</p>` : "") +
    `<p class="meta">정답과 비교해서 눌러요. 핵심이 맞으면 맞음이에요.</p>` +
    `<p>${form("ok", id, back, "맞았어요", "ok")}${form("no", id, back, "틀렸어요", "no")}</p>${when}</div>`;
}

const lessonLabel = (l) => `#${l.n} ${l.title}`;
const lessonMeta = (l) => [l.kind, mmdd(l.date), l.summary ? "5분 요약" : "", (l.cards || []).length ? `문제 ${l.cards.length}개` : ""].filter(Boolean).join(" · ");
const stars = (n) => "★".repeat(n || 1);

// 성장 경로: 커리큘럼의 단계를 적힌 순서대로 이은 주제 줄. 주제는 그 주제의 레슨을 읽음으로 표시하면 끝난 것으로 본다.
const lessonOfTopic = (t) => new Map((t.lessons || []).filter((l) => l.topic).map((l) => [l.topic, l]));
const isOptional = (st) => /선택/.test(st.name);
const stageNo = (st) => (/^(\d+)단계/.exec(st.name) || [])[1] || "";
const stageTitle = (st) => st.name.replace(/^\d+단계\s*·\s*/, "");

export function pathOf(t, state) {
  const read = state?.read || {};
  const byTopic = lessonOfTopic(t);
  const stages = (t.stages || []).map((st, si) => {
    const topics = st.topics.map((tp) => {
      const l = byTopic.get(tp.no) || null;
      return { ...tp, lesson: l, done: !!(l && read[l.id]) };
    });
    return { ...st, si, topics, done: topics.length > 0 && topics.every((x) => x.done) };
  });
  const flat = stages.flatMap((st) => st.topics.map((tp) => ({ ...tp, st })));
  const posIdx = flat.findIndex((x) => !x.done);
  const pos = posIdx < 0 ? null : flat[posIdx];
  const cur = pos ? pos.st : stages.at(-1) || null;
  // 오늘 읽을 레슨: 현재 위치부터 앞으로 가며 레슨이 있고 안 읽은 첫 주제.
  const next = posIdx < 0 ? null : flat.slice(posIdx).find((x) => x.lesson && !x.done) || null;
  return { stages, flat, pos, cur, next };
}

// 공부한 날: 읽음·문제·실습·목표 체크를 누른 날(한국 날짜).
function studyDays(state) {
  const at = [
    ...Object.values(state?.read || {}),
    ...Object.values(state?.cards || {}).map((c) => c.at),
    ...Object.values(state?.labs || {}).flatMap((l) => Object.values(l.ok || {})),
    ...Object.values(state?.can || {}),
  ].filter(Boolean);
  return new Set(at.map((x) => kstDate(new Date(x))));
}

// 2급 일정은 해마다 forensickorea.org 공고로 바뀐다. 공고가 나오면 여기를 고친다.
const MILESTONE = {
  name: "디지털포렌식전문가 2급",
  note: "2026년은 필기 9/12 · 실기 11/21이었어요. 2027년 일정은 아직 공고 전이에요.",
  url: "https://www.forensickorea.org/",
};

// 레벨: [이름, 단계 번호들, 한 줄]. 커리큘럼 '주제 순서' 머리말의 레벨 설명과 같아야 한다.
const LEVELS = [
  ["레벨 1 기초", [1, 2, 3, 4, 5, 6], "2급 필기 범위를 내 말로 설명"],
  ["레벨 2 분석가", [7, 8, 9], "공개 사건을 혼자 끝까지, 보고서까지"],
  ["레벨 3 전문가", [10], "아티팩트를 바이트 단위로, 파서를 직접"],
  ["레벨 4 연구자", [11], "새 아티팩트를 밝히고 공개"],
];

// 학습 화면 전용 모양. 레퍼런스(Mobbin): 경로 노드는 Mimo·Imprint·Noom, '이어서 하기' 카드는 Babbel·Coursera 'Up Next',
// 오늘 할 일 목록은 Headway 'Daily mission', 요일 점은 Apple Books 'Today's Reading', 레벨 칸은 GoHenry, 복습 진행 막대는 Speak.
// 색은 render.js의 테마 변수만 써서 밝은/어두운 모드를 그대로 따른다. CSP가 style-src 'unsafe-inline'이라 본문 안 <style>도 된다.
const LX = `<style>
.qa form.try{display:block;margin:8px 0 4px}
.qa form.try textarea{display:block;width:100%;box-sizing:border-box;min-height:58px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);font:inherit;font-size:16px;line-height:1.5;resize:vertical}
.qa form.try button{margin-top:8px;font:inherit;font-size:14px;font-weight:700;padding:8px 14px;border:0;border-radius:10px;background:var(--accent);color:var(--bg);cursor:pointer}
.qa .cmp{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0}
.qa .cmp p{margin:0;padding:10px 12px;border-radius:10px;background:var(--bg);white-space:pre-wrap;overflow-wrap:anywhere}
@media (max-width:560px){.qa .cmp{grid-template-columns:1fr}}
.lx-hero{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px;margin:12px 0 6px;box-shadow:var(--shadow)}
.lx-kick{margin:0;font-size:12px;font-weight:800;letter-spacing:.03em;color:var(--accent)}
.lx-title{margin:6px 0 10px;font-size:21px;font-weight:800;line-height:1.3;overflow-wrap:anywhere}
.lx-tags{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.lx-tag{font-size:12px;line-height:22px;padding:0 9px;border-radius:999px;background:var(--grid);color:var(--muted)}
a.lx-go,.lx-big button{display:block;width:100%;box-sizing:border-box;text-align:center;background:var(--accent);color:var(--bg);font-weight:800;font-size:15px;border:0;border-radius:12px;padding:13px;text-decoration:none;cursor:pointer}
.lx-big{display:block;margin:0}
.lx-note{margin:10px 0 0;font-size:13px;color:var(--muted)}
.lx-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:4px 16px;margin:10px 0;box-shadow:var(--shadow);overflow:hidden}
.lx-row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--line)}
.lx-row:first-child{border-top:0}
.lx-ic{flex:none;width:36px;height:36px;border-radius:11px;display:grid;place-items:center;background:var(--accent-bg);font-size:17px}
.lx-row .t{flex:1;min-width:0}.lx-row .t b,.lx-row .t a{display:block;font-size:15px;font-weight:700}.lx-row .t span{font-size:12.5px;color:var(--muted)}
.lx-chk{flex:none;width:24px;height:24px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-size:13px;font-weight:800;color:transparent}
.lx-chk.on{background:var(--c3);border-color:var(--c3);color:#fff}
.lx-bar{margin:0 -16px;padding:7px 16px;background:var(--grid);font-size:12px;font-weight:800;color:var(--muted);text-align:center;letter-spacing:.02em}
.lx-bar.on{background:var(--c3);color:#fff}
.lx-week{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;padding:12px 0 4px}
.lx-day{text-align:center;font-size:11px;color:var(--muted)}
.lx-day i{display:block;margin:4px auto 0;width:30px;height:30px;border-radius:50%;border:2px solid var(--line);box-sizing:border-box;font-style:normal;line-height:26px;font-size:12px;font-weight:700}
.lx-day.on i{background:var(--c3);border-color:var(--c3);color:#fff}
.lx-day.today i{border-color:var(--accent)}
.lx-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:10px 0 12px;border-top:1px solid var(--line)}
.lx-stat b{display:block;font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}.lx-stat span{font-size:12px;color:var(--muted)}
.lx-levels{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:8px 0 4px}
.lx-lv{border:1px solid var(--line);border-radius:12px;padding:8px 4px;text-align:center;font-size:11.5px;color:var(--muted);background:var(--card);line-height:1.35}
.lx-lv b{display:block;font-size:13px;color:var(--fg)}
.lx-lv.on{border-color:var(--accent);background:var(--accent-bg);color:var(--accent)}.lx-lv.on b{color:var(--accent)}
.lx-lv.ok b{color:var(--c3)}
details.lx-stage{margin:12px 0}
.lx-banner{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;border-radius:14px;padding:12px 14px;background:var(--card);border:1px solid var(--line)}
.lx-banner::-webkit-details-marker{display:none}
.lx-banner .n{flex:none;font-size:11px;font-weight:800;letter-spacing:.04em;color:var(--muted)}
.lx-banner .nm{flex:1;min-width:0;font-weight:800;font-size:15px}
.lx-banner .c{flex:none;font-size:12px;font-weight:800;color:var(--muted)}
.lx-stage.cur>.lx-banner{background:var(--accent);border-color:var(--accent);color:var(--bg)}
.lx-stage.cur>.lx-banner .n,.lx-stage.cur>.lx-banner .c{color:var(--bg);opacity:.85}
.lx-stage.done>.lx-banner .c{color:var(--c3)}
.lx-sub{margin:10px 2px 0;font-size:12.5px;color:var(--muted)}
.lx-path{list-style:none;margin:8px 0 0;padding:0}
.lx-node{display:flex;gap:12px;position:relative;padding:7px 0}
.lx-node::before{content:"";position:absolute;left:17px;top:0;bottom:0;width:3px;background:var(--line)}
.lx-node:first-child::before{top:50%}.lx-node:last-child::before{bottom:50%}.lx-node:only-child::before{display:none}
.lx-node.done::before{background:var(--c3)}
.lx-dot{position:relative;z-index:1;flex:none;width:37px;height:37px;box-sizing:border-box;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:13px;background:var(--card);border:3px solid var(--line);color:var(--muted)}
.lx-node.done .lx-dot{background:var(--c3);border-color:var(--c3);color:#fff}
.lx-node.ready .lx-dot{border-color:var(--accent);color:var(--accent)}
.lx-node.wait .lx-dot{border-style:dashed}
.lx-node.cur .lx-dot{background:var(--accent);border-color:var(--accent);color:var(--bg);box-shadow:0 0 0 5px var(--accent-bg)}
.lx-node .t{flex:1;min-width:0;padding-top:7px}
.lx-node .t>a,.lx-node .t>b{font-weight:700;font-size:15px;overflow-wrap:anywhere}
.lx-node.wait .t>b{font-weight:600;color:var(--muted)}
.lx-node .t small{display:block;color:var(--muted);font-size:12.5px;margin-top:2px;line-height:1.45}
.lx-now{display:inline-block;margin-left:6px;font-size:11px;font-weight:800;color:var(--accent);background:var(--accent-bg);border-radius:999px;padding:0 8px;line-height:19px;vertical-align:2px}
.lx-goals{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:6px 14px;margin:10px 0}
.lx-goals .h{margin:6px 0 2px;font-size:12px;font-weight:800;color:var(--muted)}
.lx-goal{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px dashed var(--line);font-size:14px}
.lx-goal:nth-child(2){border-top:0}
.lx-goal .g{flex:1;min-width:0}.lx-goal.on .g{color:var(--muted)}
.lx-goal .act{flex:none;margin:0}
.lx-foot{margin:8px 2px 0;font-size:12.5px;color:var(--muted);line-height:1.6}
.lx-foot b{color:var(--fg)}
.lx-toc{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 4px}
.lx-toc a{font-size:12.5px;line-height:26px;padding:0 10px;border-radius:999px;background:var(--card);border:1px solid var(--line);text-decoration:none;color:var(--fg)}
.box.lx-sum{border-left:4px solid var(--accent)}
.lx-seg{display:flex;gap:4px;margin:12px 0 6px}.lx-seg i{flex:1;height:6px;border-radius:3px;background:var(--line)}.lx-seg i.on{background:var(--c3)}
</style>`;

const goalId = (st, k) => `g${st.si + 1}.${k + 1}`;
function goalBox(st, state) {
  if (!st.goals?.length) return "";
  return `<div class="lx-goals"><p class="h">이 단계를 마치면 할 수 있는 것 · 되면 스스로 체크</p>${st.goals.map((g, k) => {
    const id = goalId(st, k), on = state?.can?.[id];
    return `<div class="lx-goal${on ? " on" : ""}"><span class="lx-chk${on ? " on" : ""}">✓</span><span class="g">${mdInline(g)}</span>` +
      (on ? form("uncan", id, "learn", "취소") : form("can", id, "learn", "할 수 있어요", "ok")) + "</div>";
  }).join("")}</div>`;
}

// 단계 하나: 배너(누르면 펼침) + 세로 경로 노드 + 목표 체크 + 남길 것·기준 자료.
function stageBlock(st, state, labs, t, p) {
  const d = st.topics.filter((x) => x.done).length;
  const isCur = st === p.cur;
  const cls = isCur ? "cur" : st.done ? "done" : "";
  const labsOf = (no) => (labs?.labs || []).filter((x) => x.track === t.id && x.topic === no);
  const nodes = st.topics.map((tp, k) => {
    const here = p.pos && p.pos.no === tp.no;
    const l = tp.lesson;
    const state2 = tp.done ? "done" : here ? "cur" : l ? "ready" : "wait";
    const lab = labsOf(tp.no).map((x) => `실습 <a href="/learn/lab/${x.id}">${esc(x.title)}</a>${state?.labs?.[x.id]?.done ? " ✓" : ""}`).join(" · ");
    const sub = [l ? `#${l.n}` : "", (l?.cards || []).length ? `문제 ${l.cards.length}` : "", lab].filter(Boolean).join(" · ");
    const name = l ? `<a href="/learn/${l.id}">${esc(tp.name)}</a>` : `<b>${esc(tp.name)}</b>`;
    const desc = !l && tp.desc ? `${esc(tp.desc)} · 차례가 오면 레슨이 생겨요` : "";
    return `<li class="lx-node ${state2}"><span class="lx-dot">${tp.done ? "✓" : k + 1}</span><span class="t">${name}${here ? '<span class="lx-now">지금</span>' : ""}` +
      `${sub || desc ? `<small>${[sub, desc].filter(Boolean).join("<br>")}</small>` : ""}</span></li>`;
  }).join("");
  const foot = [st.output ? `<b>남길 것</b> ${mdInline(st.output)}` : "", st.refs ? `<b>기준 자료</b> ${mdInline(st.refs)}` : ""].filter(Boolean).join("<br>");
  return `<details class="lx-stage ${cls}" id="s${st.si + 1}"${isCur ? " open" : ""}><summary class="lx-banner"><span class="n">${esc(stageNo(st))}단계</span>` +
    `<span class="nm">${esc(stageTitle(st))}</span><span class="c">${st.done ? "✓ " : ""}${d}/${st.topics.length}</span></summary>` +
    (st.subject ? `<p class="lx-sub">${esc(st.subject)}</p>` : "") +
    `<ol class="lx-path">${nodes}</ol>` + goalBox(st, state) + (foot ? `<p class="lx-foot">${foot}</p>` : "") + "</details>";
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export function renderLearn(index, state, now, { memos = null, labs = null } = {}) {
  const today = kstDate(now);
  const t = (index?.tracks || [])[0];
  if (!t) return doc("학습", ['<header><p class="status">아직 레슨이 없어요.</p></header>', "<main></main>"], now, false);
  const p = pathOf(t, state);
  const due = dueCards(index, state, today);
  const days = studyDays(state);
  const cur = p.cur;
  const main = p.stages.filter((s) => !isOptional(s));
  const topicsAll = main.flatMap((s) => s.topics);
  const doneAll = topicsAll.filter((x) => x.done).length;
  const goalsAll = p.stages.flatMap((st) => (st.goals || []).map((g, k) => ({ st, g, id: goalId(st, k) })));
  const canNow = goalsAll.filter((x) => state?.can?.[x.id]);
  const onDay = (iso) => iso && kstDate(new Date(iso)) === today;
  const level = LEVELS.find(([, range]) => range.includes(Number(stageNo(cur))));
  const body = [LX, `<header><p class="status">포렌식 성장 경로 · 하루 1시간 · ${esc(index?.updated || "")} 갱신</p></header>`, "<main>"];

  // 1. 이어서 하기(Babbel·Coursera 'Up Next')
  const nx = p.next;
  body.push(`<div class="lx-hero"><p class="lx-kick">${esc(level ? level[0] : "")} · ${esc(stageNo(cur))}단계 ${esc(stageTitle(cur))}</p>` +
    (nx
      ? `<p class="lx-title">${esc(nx.name)}</p><div class="lx-tags"><span class="lx-tag">#${nx.lesson.n}</span><span class="lx-tag">약 30분</span>` +
        `${(nx.lesson.cards || []).length ? `<span class="lx-tag">문제 ${nx.lesson.cards.length}개</span>` : ""}${nx.lesson.summary ? '<span class="lx-tag">5분 요약 있음</span>' : ""}</div>` +
        `<a class="lx-go" href="/learn/${nx.lesson.id}">이어서 공부하기 →</a>`
      : `<p class="lx-title">다음 레슨을 준비하고 있어요</p>`) +
    (p.pos && !p.pos.lesson ? `<p class="lx-note">경로 순서상 다음은 '${esc(p.pos.name)}'인데 레슨이 아직 없어요. 다음 아침에 생겨요${nx ? " — 그동안 위 레슨부터" : ""}.</p>` : "") +
    "</div>");

  // 2. 오늘 1시간(Headway 'Daily mission')
  const reviewedToday = Object.values(state?.cards || {}).some((c) => onDay(c.at));
  const readToday = Object.values(state?.read || {}).some(onDay);
  const labToday = Object.values(state?.labs || {}).some((l) => Object.values(l.ok || {}).some(onDay));
  const lab = (labs?.labs || []).find((x) => x.track === t.id && cur?.topics.some((tp) => tp.no === x.topic && tp.done) && !state?.labs?.[x.id]?.done);
  const missions = [
    { ic: "🔁", done: !due.length && reviewedToday, skip: !due.length && !reviewedToday,
      title: due.length ? `<a href="/learn/review">복습 문제 ${due.length}개</a>` : "<b>복습</b>",
      sub: due.length ? "10분 · 한 문제씩, 맞히면 간격이 늘어나요" : reviewedToday ? "오늘 차례 다 풀었어요" : "오늘은 차례인 문제가 없어요" },
    { ic: "📖", done: readToday, title: nx ? `<a href="/learn/${nx.lesson.id}">레슨 읽기</a>` : "<b>레슨 읽기</b>",
      sub: readToday ? "오늘 한 레슨 끝" : "30분 · 다 읽으면 맨 아래 '읽음으로 표시'" },
    { ic: "🧪", done: labToday,
      title: lab ? `<a href="/learn/lab/${lab.id}">실습: ${esc(lab.title)}</a>` : nx ? `<a href="/learn/${nx.lesson.id}#try">직접 해 보기</a>` : "<b>직접 해 보기</b>",
      sub: lab ? "20분 · 파일 받아 노트북에서, 답 넣으면 채점" : "20분 · 레슨의 '직접 해 보기'를 노트북에서" },
  ];
  const doneN = missions.filter((m) => m.done || m.skip).length;
  body.push("<h2>오늘 1시간</h2>", `<div class="lx-card">${missions.map((m) =>
    `<div class="lx-row"><span class="lx-ic">${m.ic}</span><span class="t">${m.title}<span>${m.sub}</span></span><span class="lx-chk${m.done || m.skip ? " on" : ""}">✓</span></div>`).join("")}` +
    `<div class="lx-bar${doneN === 3 ? " on" : ""}">${doneN === 3 ? "오늘 공부 끝 · 플래너의 '포렌식 공부'도 체크해요" : `오늘 ${doneN}/3`}</div></div>`);

  // 3. 이번 주(Apple Books 요일 점 + Headway 'Weekly growth')
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const weekN = week.filter((d) => days.has(d)).length;
  const readN = Object.keys(state?.read || {}).filter((id) => id.startsWith(t.id)).length;
  const okN = Object.values(state?.cards || {}).reduce((n, c) => n + (c.ok || 0), 0);
  body.push(`<h2>이번 주 <span class="meta">${weekN}일 공부 · 누적 ${days.size}일</span></h2>`,
    `<div class="lx-card"><div class="lx-week">${week.map((d) =>
      `<span class="lx-day${days.has(d) ? " on" : ""}${d === today ? " today" : ""}">${DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]}<i>${Number(d.slice(8))}</i></span>`).join("")}</div>` +
    `<div class="lx-stats"><span class="lx-stat"><b>${doneAll}/${topicsAll.length}</b><span>경로 주제</span></span><span class="lx-stat"><b>${okN}</b><span>맞힌 문제</span></span>` +
    `<span class="lx-stat"><b>${canNow.length}/${goalsAll.length}</b><span>할 수 있게 된 것</span></span></div></div>`);

  // 4. 레벨(GoHenry) + 경로(Mimo·Imprint·Noom)
  body.push("<h2>성장 경로</h2>", `<div class="lx-levels">${LEVELS.map(([name, range, what]) => {
    const sts = p.stages.filter((s) => range.includes(Number(stageNo(s))));
    const ok = sts.length && sts.every((s) => s.done), here = sts.includes(cur);
    return `<span class="lx-lv${here ? " on" : ""}${ok ? " ok" : ""}" title="${esc(what)}"><b>${ok ? "✓ " : ""}${esc(name.replace(/^레벨 \d+ /, ""))}</b>${range[0]}${range.length > 1 ? `~${range.at(-1)}` : ""}단계</span>`;
  }).join("")}</div>`, `<p class="meta">${LEVELS.map(([n, , w]) => `${esc(n)}: ${esc(w)}`).join(" · ")}</p>`);
  for (const st of p.stages) body.push(stageBlock(st, state, labs, t, p));

  // 5. 목표·할 수 있게 된 것·읽을거리
  body.push("<h2>목표까지</h2>",
    `<div class="box"><p class="label">${esc(MILESTONE.name)}</p><p>필기 5과목 = 1~5단계, 실기 = 6~7단계</p><p class="meta">${esc(MILESTONE.note)} <a href="${MILESTONE.url}">공고 보기</a></p></div>`);
  if (canNow.length) {
    body.push(`<h2>할 수 있게 된 것 <span class="meta">${canNow.length}개</span></h2>`,
      `<ul class="ls">${canNow.map((x) => `<li><span class="ok">✓</span><span>${mdInline(x.g)} <span class="meta">${esc(stageNo(x.st))}단계 · ${esc(mmdd(kstDate(new Date(state.can[x.id]))))}</span></span></li>`).join("")}</ul>`);
  }
  const extra = (t.lessons || []).filter((l) => !l.topic);
  if (extra.length) {
    const read = state?.read || {};
    body.push(`<details class="sec"><summary>읽을거리 · 지난 트렌드·복습 레슨 <span class="meta">${extra.filter((l) => read[l.id]).length}/${extra.length}</span></summary><ul class="ls">${extra.map((l) =>
      `<li>${read[l.id] ? '<span class="ok">✓</span>' : '<span class="meta">·</span>'}<span><a href="/learn/${l.id}">${esc(lessonLabel(l))}</a> <span class="meta">${esc(lessonMeta(l))}</span></span></li>`).join("")}</ul></details>`);
  }
  const score = labScore(labs, state);
  if (score.total) body.push(`<p class="meta"><a href="/learn/labs">실습 문제 전체 ${score.done}/${score.total}개 · ${score.points}점</a></p>`);
  const mine = (memos?.memos || []).filter((m) => m.course === "트렌드");
  body.push(
    '<h2 id="memo">요청·메모</h2>',
    mine.map((m) => memoRow(m, "learn")).join(""),
    memoForm("트렌드", "learn", "다음엔 이 주제 해 줘, 이런 실습 만들어 줘 같은 요청(다음 아침 실행이 읽고 반영해요)"),
    "</main>",
  );
  return doc("학습", body.filter(Boolean), now, false);
}

// 메모 한 줄과 입력 칸. 폼은 /memo(functions/memo.js)가 받는다.
const memoRow = (m, back, answer = "") =>
  `<div class="msg"><span class="meta">${esc(kstIso(m.at).slice(5, 16).replace("-", "/").replace("T", " "))}</span>` +
  `<form class="act" method="post" action="/memo"><input type="hidden" name="act" value="del"><input type="hidden" name="id" value="${esc(m.id)}">` +
  `<input type="hidden" name="back" value="${esc(back)}"><button>지우기</button></form>\n${esc(m.text)}</div>` +
  (answer ? `<div class="box ans"><p class="label">답</p>${md(answer)}</div>` : "");
const memoForm = (course, back, hint) =>
  `<form class="memo" method="post" action="/memo"><input type="hidden" name="act" value="add"><input type="hidden" name="course" value="${esc(course)}">` +
  `<input type="hidden" name="back" value="${esc(back)}"><textarea name="text" rows="3" maxlength="2000" placeholder="${esc(hint)}"></textarea><button>저장</button></form>`;

// 본문을 "1. 왜 알아야 하나" 같은 큰 제목 단위로 나눈다(줄 전체가 `## N. 제목` 또는 `**N. 제목**`인 줄). 코드 블록 안은 건드리지 않는다.
const SEC_RE = /^(?:#{1,3}\s+(\d+\.\s+.+)|\*\*(\d+\.\s+[^*]+)\*\*)$/;
const ANS_RE = /^(?:\*\*|#{1,3}\s+)?(?:정답|A1[.)])/; // "**정답·해설**", "## 정답", 제목 없이 바로 "A1."로 시작하는 옛 레슨
function sections(text) {
  const out = [{ title: "", lines: [] }];
  let inCode = false;
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) inCode = !inCode;
    const m = !inCode && SEC_RE.exec(line);
    if (m) out.push({ title: m[1] || m[2], lines: [] });
    else out.at(-1).lines.push(raw);
  }
  return out.filter((s) => s.title || s.lines.join("").trim());
}

// 한 구역을 그린다. '정답·해설'부터는 눌러야 보이게 접는다(문제를 풀기 전에 답이 보이지 않게).
function sectionHtml(lines) {
  let inCode = false, at = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("```")) inCode = !inCode;
    if (!inCode && ANS_RE.test(line)) { at = i; break; }
  }
  if (at < 0) return md(lines.join("\n"));
  const from = lines[at].includes("정답") ? at + 1 : at; // '정답' 제목 줄은 빼고, 바로 "A1."이면 그 줄부터 접는다
  return md(lines.slice(0, at).join("\n")) + `<details class="old"><summary>정답·해설 보기</summary>${md(lines.slice(from).join("\n"))}</details>`;
}

const stageOfTopic = (t, no) => (no ? (t.stages || []).find((s) => s.topics.some((tp) => tp.no === no)) : null) || null;
// 읽는 시간 짐작: 한국어 기술 글을 분당 500자 안팎으로 읽는다고 보고(코드·표 포함이라 대략), 5분 단위로 올린다.
const readMin = (text) => Math.max(5, Math.ceil(String(text || "").replace(/\s+/g, "").length / 500 / 5) * 5);

export function renderLesson(index, lesson, state, now, { memos = null, labs = null } = {}) {
  const meta = findLesson(index, lesson.id);
  const read = state?.read?.[meta.id];
  const st = stageOfTopic(meta.track, meta.topic);
  // 앞뒤 레슨: 성장 경로 순서(레슨이 있는 주제만). 경로 밖 레슨(트렌드·복습)은 번호 순서.
  const p = pathOf(meta.track, state);
  const onPath = p.flat.filter((x) => x.lesson);
  const k = onPath.findIndex((x) => x.lesson.id === meta.id);
  const sib = meta.track.lessons || [], j = sib.findIndex((l) => l.id === meta.id);
  const prev = k >= 0 ? onPath[k - 1]?.lesson : sib[j - 1];
  const next = k >= 0 ? onPath[k + 1]?.lesson : sib[j + 1];
  const secs = sections(lesson.text);
  let opened = false, n = 0;
  const toc = [];
  const bodyHtml = secs.map((s) => {
    if (!s.title) return sectionHtml(s.lines);
    const open = !opened;
    opened = true;
    const id = /직접 해 보기/.test(s.title) ? "try" : `sec${++n}`;
    toc.push(`<a href="#${id}">${mdInline(s.title.replace(/^\d+\.\s*/, ""))}</a>`);
    return `<details class="sec" id="${id}"${open ? " open" : ""}><summary>${mdInline(s.title)}</summary>${sectionHtml(s.lines)}</details>`;
  }).join("\n");
  const cards = meta.cards || [];
  const related = meta.topic ? (labs?.labs || []).filter((x) => x.track === meta.track.id && x.topic === meta.topic) : [];
  const fb = state?.fb?.[meta.id]?.v;
  const course = `학습:${meta.id}`, back = `lesson-${meta.id}`;
  const mine = (memos?.memos || []).filter((m) => m.course === course);
  const tags = [`#${meta.n}`, `약 ${readMin(lesson.text)}분`, cards.length ? `문제 ${cards.length}개` : "", related.length ? `실습 ${related.length}개` : "", read ? "✓ 읽음" : ""].filter(Boolean);
  const body = [
    LX,
    `<header><p class="status"><a href="/learn${st ? `#s${(meta.track.stages || []).indexOf(st) + 1}` : ""}">← 학습</a>${st ? ` · ${esc(st.name)}` : meta.kind ? ` · ${esc(meta.kind)}` : ""}</p>`,
    `<p class="lt">${esc(meta.title)}</p><div class="lx-tags">${tags.map((x) => `<span class="lx-tag">${esc(x)}</span>`).join("")}</div></header>`,
    "<main>",
    lesson.summary ? `<h2>5분 요약 <span class="meta">바쁘면 여기까지만</span></h2>\n<div class="box lx-sum">${md(lesson.summary)}</div>` : "",
    toc.length ? `<h2>본문 <span class="meta">제목을 누르면 펼쳐져요</span></h2><nav class="lx-toc">${toc.join("")}</nav>` : "",
    bodyHtml,
    cards.length ? `<h2 id="cards">문제 ${cards.length}개</h2>\n<p class="meta">답을 직접 적어 내면 정답이 나와요. 비교해서 맞았는지 눌러요. 적은 답은 남아서 무엇을 헷갈렸는지 볼 수 있어요. 틀린 건 내일 복습에 다시 나와요.</p>` : "",
    ...cards.map((c, i) => cardBlock(`${meta.id}.${i + 1}`, c, state?.cards?.[`${meta.id}.${i + 1}`], "lesson", i + 1)),
    related.length ? `<h2>이 주제의 실습</h2>\n<ul>${related.map((x) =>
      `<li><a href="/learn/lab/${x.id}">${esc(x.title)}</a> <span class="meta">${stars(x.level)} · ${x.points}점${state?.labs?.[x.id]?.done ? " · ✓ 풀었어요" : ""}</span></li>`).join("")}</ul>` : "",
    `<h2 id="done">다 봤으면</h2>`,
    read
      ? `<p>✓ ${esc(mmdd(kstDate(new Date(read))))}에 읽음으로 표시했어요. ${form("unread", meta.id, "lesson", "안 읽음으로")}</p>` +
        (next ? `<a class="lx-go" href="/learn/${next.id}">다음: ${esc(next.title)} →</a>` : "")
      : `${form("read", meta.id, "learn", "읽음으로 표시하고 학습으로", "lx-big")}<p class="meta">요약만 읽어도 괜찮아요. 문제는 내일부터 복습에 나와요.</p>`,
    `<p id="fb"><span class="meta">이 레슨 어땠어요? 다음 레슨을 만들 때 반영해요.</span><br>${Object.entries(FEEDBACK).map(([v, label]) =>
      form("fb", meta.id, "lesson", (fb === v ? "✓ " : "") + label, fb === v ? "on" : "", `<input type="hidden" name="v" value="${v}">`)).join("")}</p>`,
    `<h2 id="memo">내 메모·질문</h2>`,
    mine.map((m) => memoRow(m, back, lesson.answers?.[m.id] || "")).join(""),
    memoForm(course, back, "이 레슨에 남길 메모. 물음표로 끝나는 질문을 적으면 다음 아침 실행 때 답이 여기에 붙어요"),
    `<p class="meta">${prev ? `<a href="/learn/${prev.id}">← ${esc(lessonLabel(prev))}</a>` : ""}${prev && next ? " · " : ""}${next ? `<a href="/learn/${next.id}">${esc(lessonLabel(next))} →</a>` : ""}</p>`,
    "</main>",
  ];
  return doc("학습", body.filter(Boolean), now, false);
}

// 오늘 복습: 한 번에 한 문제씩(Speak처럼 위에 진행 막대). 누르면 저장하고 다음 문제로 넘어온다.
export function renderReview(index, state, now) {
  const today = kstDate(now);
  const due = dueCards(index, state, today);
  const doneToday = Object.values(state?.cards || {}).filter((c) => c.at && kstDate(new Date(c.at)) === today).length;
  const total = due.length + doneToday;
  const seg = total ? `<div class="lx-seg">${Array.from({ length: Math.min(total, 30) }, (_, i) => `<i${i < Math.round((doneToday / total) * Math.min(total, 30)) ? ' class="on"' : ""}></i>`).join("")}</div>` : "";
  const body = [LX, '<header><p class="status"><a href="/learn">← 학습</a> · 오늘 복습</p></header>', "<main>", seg];
  if (!due.length) {
    body.push('<h2>오늘 복습 끝</h2>', `<p>${doneToday ? `오늘 ${doneToday}문제 풀었어요. ` : ""}오늘 차례인 문제를 다 풀었어요.</p>`, '<a class="lx-go" href="/learn">학습으로 돌아가기</a>');
  } else {
    const d = due[0];
    body.push(
      `<h2>${doneToday + 1} / ${total}</h2>`,
      `<p class="meta"><a href="/learn/${d.lesson.id}">${esc(lessonLabel(d.lesson))}</a>${d.s.no ? ` · 전에 ${d.s.no}번 틀림` : ""}</p>`,
      cardBlock(d.id, d.card, d.s, "review", 0),
      '<p class="meta">답을 적어 내고 정답과 비교해요. 맞히면 1·3·7·14·30일 뒤에, 틀리면 내일 다시 나와요.</p>',
    );
  }
  body.push("</main>");
  return doc("학습", body, now, false);
}

const kb = (n) => (n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);
const trackName = (index, id) => (index?.tracks || []).find((t) => t.id === id)?.name || "";

// 실습 문제 목록(/learn/labs).
export function renderLabs(index, labs, state, now) {
  const score = labScore(labs, state);
  const body = [
    '<header><p class="status"><a href="/learn">← 학습</a> · 실습 문제</p></header>', "<main>",
    `<h2>실습 문제 <span class="meta">${score.done}/${score.total}개 · ${score.points}/${score.max}점</span></h2>`,
    `<div class="prog"><i style="width:${score.max ? Math.round((score.points / score.max) * 100) : 0}%"></i></div>`,
    '<p class="meta">파일을 내려받아 내 PC에서 분석하고, 찾은 값을 넣으면 서버가 채점해요. 모두 연습용으로 만든 파일이에요.</p>',
    `<ul class="ls">${(labs?.labs || []).map((x) => {
      const s = state?.labs?.[x.id];
      const got = Object.keys(s?.ok || {}).length;
      return `<li><span class="ok">${s?.done ? "✓" : ""}</span><span><a href="/learn/lab/${x.id}">${esc(x.title)}</a> ` +
        `<span class="meta">${esc(trackName(index, x.track))} · ${stars(x.level)} · ${x.points}점 · ${s?.done ? "풀었어요" : `${got}/${x.questions.length}`}</span></span></li>`;
    }).join("")}</ul>`,
    "</main>",
  ];
  return doc("학습", body, now, false);
}

// 실습 문제 한 장(/learn/lab/lab1). result: 방금 낸 답의 결과 "ok3"·"no3"(문제 번호가 붙는다).
export function renderLab(index, labs, lab, state, now, result = "") {
  const s = state?.labs?.[lab.id] || { ok: {}, tries: 0 };
  const track = (index?.tracks || []).find((t) => t.id === lab.track);
  const lesson = (track?.lessons || []).find((l) => l.topic === lab.topic);
  const r = /^(ok|no)(\d{1,2})$/.exec(result);
  const body = [
    `<header><p class="status"><a href="/learn/labs">← 실습 문제</a> · ${esc(track?.name || "")} · ${stars(lab.level)} · ${lab.points}점${s.done ? " · ✓ 풀었어요" : ""}</p>`,
    `<p class="lt">${esc(lab.title)}</p></header>`,
    "<main>",
    md(lab.intro),
    lab.file ? `<p class="dl"><a href="/labs/${esc(lab.file)}" download>⬇ ${esc(lab.file)}</a> <span class="meta">${kb(lab.size)}</span></p>` : "",
    lesson ? `<p class="meta">먼저 읽으면 좋은 레슨: <a href="/learn/${lesson.id}">${esc(lessonLabel(lesson))}</a></p>` : "",
    lab.tools ? `<details class="sec"><summary>쓸 도구</summary>${md(lab.tools)}</details>` : "",
    `<h2>문제 ${lab.questions.length}개 <span class="meta">낸 답 ${s.tries || 0}번</span></h2>`,
    ...lab.questions.map((q, k) => {
      const n = k + 1, solved = s.ok?.[n];
      const note = r && Number(r[2]) === n ? `<p class="${r[1] === "ok" ? "good" : "bad"}">${r[1] === "ok" ? "맞았어요." : "아니에요. 형식(대소문자·공백은 상관없어요)과 값을 다시 확인해 보세요."}</p>` : "";
      return `<div class="qa" id="q${n}"><p class="q"><span class="meta">문제 ${n}</span> ${mdInline(q.q)}</p>${note}` +
        (solved ? '<p class="good">✓ 맞혔어요</p>'
          : `<form class="ans" method="post" action="/learn/mark"><input type="hidden" name="act" value="answer"><input type="hidden" name="id" value="${esc(lab.id)}">` +
            `<input type="hidden" name="q" value="${n}"><input name="answer" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="답"><button>제출</button></form>` +
            (q.hint ? `<details><summary>힌트</summary><p>${mdInline(q.hint)}</p></details>` : "")) + "</div>";
    }),
    s.done ? `<h2 id="solution">풀이</h2>\n<div class="box">${md(lab.solution || "")}</div>` : '<p class="meta">문제를 다 맞히면 풀이가 열려요.</p>',
    "</main>",
  ];
  return doc("학습", body.filter(Boolean), now, false);
}

// 오늘 탭에 띄우는 줄: 복습할 문제 수와 다음에 읽을 레슨.
export function learnBrief(index, state, now) {
  if (!index?.tracks?.length) return "";
  const due = dueCards(index, state, kstDate(now)).length;
  const rows = [];
  if (due) rows.push(`<li><a href="/learn/review">복습 문제 ${due}개</a> <span class="meta">한 문제씩, 2~3분</span></li>`);
  const next = pathOf(index.tracks[0], state).next;
  if (next) rows.push(`<li><a href="/learn/${next.lesson.id}">${esc(next.name)}</a>${next.lesson.summary ? ' <span class="meta">5분 요약</span>' : ""}</li>`);
  return rows.length ? `<h2>오늘 학습</h2>\n<ul>${rows.join("")}</ul>` : "";
}
