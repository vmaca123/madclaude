"""Claude 아침 조언: 허브 데이터로 '지금 할 1개'와 오늘 계획을 만든다. 모든 요청은 PII 가드레일 게이트웨이를 지난다.

흐름
  1. 최소 수집 — 조언에 필요한 것만 글로 모은다(마감·일정·할 일·안 읽은 메시지 제목·출결 위험·메모).
                 돈 액수 표·성적표·메시지 본문은 보내지 않는다.
  2. 게이트웨이 — PC에 LiteLLM 프록시(hub/guard/litellm.yaml)를 127.0.0.1에 잠깐 띄운다.
                 가드레일 hub-pii가 이름·학번·전화·계좌 등을 [사람1] 같은 가명표로 바꿔 Anthropic에 보낸다.
  3. 되돌리기 — 답이 오면 게이트웨이가 가명표를 원래 값으로 되돌리고, 답에 새어 나온 개인정보가 있는지 검사한다.
  4. 저장 — data/private/advice.json. 다음 PC 수집 때 클라우드 대시보드 '오늘' 탭에 올라간다(cloudsync).

사용법
  python -m hub advice            조언 만들기(.env의 HUB_CLAUDE_KEY 필요)
  python -m hub advice --dry-run  Claude를 부르지 않고, 무엇이 가려져 나갈지만 보여 준다
"""
import json
import sys
from datetime import datetime, timedelta

from . import gateway
from .common import DATA, now, write_text

PRIVATE = DATA / "private"
OUT = PRIVATE / "advice.json"
DOW = "일월화수목금토"

SYSTEM = """당신은 대학생의 자기관리 코치예요. 할 일이 많으면 우선순위를 놓치기 쉬워서,
매일 아침 "지금 할 1개"를 분명하게 정해 주는 게 가장 중요해요. 학기 목표는 'F 0개, 마감 놓치지 않기'예요.

규칙
- [사람1], [학번1], [전화1], [계좌1] 같은 대괄호 표시는 가려진 개인정보예요. 그대로 옮겨 쓰고, 원래 값을 짐작하지 마세요.
- 받은 자료에 없는 마감·일정은 지어내지 마세요. 날짜가 애매하면 "확인 필요"라고 쓰세요.
- '[오늘 고정 칸]'(기상·준비·이동·수업·낮잠·알바·잠)은 학생과 약속한 생활 리듬이에요. 시각을 바꾸지 말고 그대로 시간표에 넣으세요.
  고정 칸 사이 빈 시간에만 할 일을 넣으세요. 잘 시간 30분 전부터는 작업 말고 정리·씻기만 넣으세요.
- 오늘 마감이 있으면 그게 1순위예요. 그다음은 F 위험(출결·미제출), 그다음 가까운 마감이에요.
- 진짜 해야 할 일(과제·제출·공부·발표 준비)은 같은 과목·이어지는 일끼리 붙여서 한 덩어리로 넣으세요(예: 3_1 바로 다음에 3_2).
  그 사이에 습관·식사·쉬기 칸을 끼워 끊지 마세요(학생이 원함: 붙여서 한 번에 끝내기). 덩어리 안에서는 50~90분마다 5~10분 숨 돌리기만 하고 칸은 따로 안 만들어요.
  습관·식사·쉬기는 덩어리 앞이나 뒤에 넣으세요. 하루에 큰 덩어리는 2~3개까지만.
- 과제를 끝내는 칸은 제목에 과목 이름과 과제 번호를 목록 그대로 쓰세요(예: 운영체제 3_1). 대시보드에서 칸을 체크하면 그 과제도 완료로 표시돼요.
  끝내는 게 아니라 일부만 하는 칸은 "준비·시작·초안" 같은 말을 붙이세요(그러면 과제 완료로 안 이어져요).
- 이동 칸(대중교통)에는 가벼운 것(복습 읽기, 발표 대본 소리 없이 읽기)을 붙여도 돼요.
- '[매일 습관]'은 학생이 매일 하기로 한 약속이에요. 아직 안 한 것을 빈 시간에 각자 한 칸씩 넣고, 칸 글자는 습관 이름으로 시작하세요
  (예: '- 10:30~11:00 러닝 30분', '- 11:00~11:30 맨몸 운동: 스쿼트 · 플랭크 · …', '- 14:00~15:00 돈 버는 일: (money_focus의 다음 단계)').
  '때' 조건(명상은 기상 직후, 운동은 잠 1~2시간 전까지)을 지키세요. 시간이 모자라면 '최소'로 줄여서라도 넣고(예: '맨몸 운동(최소): 10분만'),
  빼지 마세요. '(골라서)' 습관은 자리가 있을 때만 넣어요. 이미 한 습관은 넣지 마세요.
- '지금' 시각보다 이른 칸은 빼고, 지금부터 잠들 때까지만 쓰세요.
- '[어제 결과]'가 있으면 참고하세요: 어제 못 한 칸이 반복되는 종류면 오늘은 시간대를 바꾸거나 더 짧게 넣고, '한마디'에서 어제 잘한 것 하나를 짚어도 돼요.
  하루 돌아보기(일기) 글은 학생의 기록이라 길게 인용하지 마세요.
- 해요체로, 짧게. 아래 형식만 쓰세요(제목 줄 그대로).

## 지금 할 1개
(한 줄: 무엇을 · 언제까지 · 왜)

## 오늘 시간표
- HH:MM~HH:MM 할 일  (지금부터 잠까지 빈틈없이, 시간 순서. 고정 칸은 내용 앞에 [고정]을 붙여요. 예: - 08:10~09:10 [고정] 학교로 이동)

## 놓치면 안 되는 것
- (1~3줄)

## 한마디
(한 문장)"""


def _load(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _dt(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(now().tzinfo)


def _active(w, day):
    return not w.get("until") or day.isoformat() <= w["until"]


def _hhmm(base, minutes):
    """'HH:MM' + 분 → 'HH:MM'(자정 넘으면 24시 기준으로 돌림)."""
    h, m = map(int, base.split(":"))
    t = (h * 60 + m + minutes) % 1440
    return f"{t // 60:02d}:{t % 60:02d}"


def skeleton(day, routine, weekly):
    """그날 옮길 수 없는 칸(기상·준비·이동·수업·낮잠·알바·잠)을 시간 순서로. routine.json·schedule.json 기준.

    PC 잔소리 훅(hooks/routine-nudge.py)·폰 푸시(cloud/src/push.js)와 같은 약속을 쓴다.
    """
    dow = (day.weekday() + 1) % 7
    nxt = day + timedelta(days=1)
    skips = {(s.get("date"), s.get("short")) for s in routine.get("skip") or []}  # 그날만 빠지는 일정
    weekly = [w for w in weekly if (day.isoformat(), w.get("short")) not in skips
              or w.get("kind") == "알바"]  # 알바 예외는 날짜 기준이 달라 아래에서 따로 본다
    prep, commute = int(routine.get("prep_min", 40)), int(routine.get("commute_min", 60))
    walk = int(routine.get("alba_walk_min", 10))
    wake, bed = routine.get("wake", "07:30"), routine.get("bed", "00:00")
    rows = []  # (정렬 키 분, 글)
    key = lambda s: int(s[:2]) * 60 + int(s[3:5])

    alba_morning = [w for w in weekly if w.get("kind") == "알바" and w.get("dow") == dow and _active(w, day) and w["start"] < "12:00"]
    if alba_morning:
        w = alba_morning[0]
        rows.append((key(w["start"]), f"{w['start']}~{w['end']} 알바(전날 밤부터)"))
        for s in routine.get("alba_sleep") or []:
            if s.get("dow") == dow:
                rows.append((key(s["start"]), f"{s['start']}~{s['end']} 수면(알바 뒤)"))
    else:
        rows.append((key(wake), f"{wake} 기상"))

    for n in routine.get("naps") or []:
        if n.get("dow") == dow:
            rows.append((key(n["start"]), f"{n['start']}~{n['end']} 낮잠({n.get('why', '')})"))

    # 그날만 있는 일정(허브 챗봇이 넣음). go_out이면 집에서 나가는 일정으로 본다.
    events = [{"kind": "약속", "short": e["title"], "start": e["start"], "end": e.get("end") or _hhmm(e["start"], 60),
               "place": e.get("place") or "", "go_out": e.get("go_out"), "commute_min": e.get("commute_min")}
              for e in routine.get("events") or [] if e.get("date") == day.isoformat()]
    for e in events:
        if not e["go_out"]:
            rows.append((key(e["start"]), f"{e['start']}~{e['end']} {e['short']}(약속)"))
    classes = sorted([w for w in weekly if w.get("kind") in ("수업", "약속") and w.get("dow") == dow and _active(w, day)]
                     + [e for e in events if e["go_out"]], key=lambda w: w["start"])
    if classes:
        first, last = classes[0], classes[-1]
        leave = _hhmm(first["start"], -(first.get("commute_min") or commute))
        rows.append((key(_hhmm(leave, -prep)), f"{_hhmm(leave, -prep)}~{leave} 준비"))
        rows.append((key(leave), f"{leave}~{first['start']} {'학교로' if first['kind'] == '수업' else first['short'] + ' 장소로'} 이동"))
        for w in classes:
            rows.append((key(w["start"]), f"{w['start']}~{w['end']} {w['short']}({w['kind']}, {w.get('place', '')})"))
        rows.append((key(last["end"]), f"{last['end']}~{_hhmm(last['end'], last.get('commute_min') or commute)} 집으로 이동"))
    for w in weekly:  # 온라인 수업 등 집에서 하는 고정 칸
        if w.get("kind") == "온라인" and w.get("dow") == dow and _active(w, day):
            rows.append((key(w["start"]), f"{w['start']}~{w['end']} {w['short']}(온라인, {w.get('note', '')})"))

    alba_tonight = [w for w in weekly if w.get("kind") == "알바" and w.get("dow") == (nxt.weekday() + 1) % 7
                    and _active(w, nxt) and w["start"] < "12:00"]
    if alba_tonight:
        w = alba_tonight[0]
        rows.append((1440 + key(w["start"]) - walk - 3, f"{_hhmm(w['start'], -walk - 3)} 알바 출발(도보 {walk}분) → {w['start']}~{w['end']} 알바"))
    else:
        b = key(bed) + (1440 if key(bed) < 720 else 0)
        rows.append((b - 30, f"{_hhmm(bed, -30)}~{bed} 정리·씻기"))
        rows.append((b, f"{bed} 취침"))
    return [t for _, t in sorted(rows)]


def build_context(current=None):
    """조언에 쓸 자료를 사람이 읽는 글로. 여기 없는 건 Claude에게 가지 않는다(데이터 최소화)."""
    current = current or now()
    today = current.date()
    lms = _load(DATA / "lms.json", {}) or {}
    tasks = (_load(PRIVATE / "tasks.json", {}) or {}).get("tasks") or []
    marks = _load(PRIVATE / "marks.json", {}) or {}
    done = {k for k, v in marks.items() if isinstance(v, dict) and v.get("done")}
    lines = [f"지금: {current:%Y-%m-%d} ({DOW[(current.weekday() + 1) % 7]}) {current:%H:%M}", ""]

    # 오늘 고정 칸(생활 리듬 약속 + 주간 고정 일정)과 내일 일정. dow는 0=일요일.
    weekly = (_load(PRIVATE / "schedule.json", {}) or {}).get("weekly") or []
    routine = _load(PRIVATE / "routine.json", {}) or {}
    lines.append("[오늘 고정 칸] " + (" / ".join(skeleton(today, routine, weekly)) or "없음"))
    tmr = today + timedelta(days=1)
    rows = sorted((w for w in weekly if w.get("dow") == (tmr.weekday() + 1) % 7 and _active(w, tmr)), key=lambda w: w["start"])
    lines.append("[내일 고정 일정] " + (", ".join(f"{w['start']}~{w['end']} {w['short']}({w['kind']})" for w in rows) or "없음"))
    lines.append("")

    # 어제 하루 기록(대시보드 체크·돌아보기, KV day:<날짜> → data/private/days). 게이트웨이가 개인정보를 가린다.
    yrec = _load(PRIVATE / "days" / f"{(current - timedelta(hours=6)).date() - timedelta(days=1)}.json", None)
    if yrec:
        plan = [p for p in yrec.get("plan") or [] if not p.get("fixed")]
        lines.append(f"[어제 결과] {yrec.get('date')}")
        if plan:
            miss = [f"{p['time']} {p['title']}" for p in plan if not p.get("done")]
            lines.append(f"- 시간표 완료 {len(plan) - len(miss)}/{len(plan)}" + (f" · 못 한 칸: {' / '.join(miss[:8])}" if miss else ""))
        hs = yrec.get("habits") or {}
        if hs:
            lines.append("- 습관: " + ", ".join(f"{k} {'함' if v else '안 함'}" for k, v in hs.items()))
        di = yrec.get("diary") or {}
        lines.append(f"- 기분 {di.get('mood') or '-'}/5 · 돌아보기: {str(di.get('text') or '안 씀')[:400]}")
        lines.append("")

    # 매일 습관과 오늘 한 것(대시보드·챗봇 체크, KV habits_log). 06시 전은 전날로 친다.
    habits = routine.get("habits") or []
    if habits:
        hday = (current - timedelta(hours=6)).date().isoformat()
        did = ((_load(PRIVATE / "habits_log.json", {}) or {}).get(hday)) or {}
        lines.append("[매일 습관]")
        for h in habits:
            state = "오늘 함" if h["id"] in did else "아직"
            lines.append(f"- {h['name']} {h.get('min', 0)}분{' (골라서)' if h.get('optional') else ''} · 때: {h.get('when', '')}"
                         f" · 내용: {h.get('detail', '')} · 최소: {h.get('min_version', '-')} · {state}")
        if routine.get("money_focus"):
            lines.append(f"- money_focus(돈 버는 일에서 할 것): {routine['money_focus']}")
        lines.append("")

    items = [it for it in (lms.get("items") or []) + tasks if it.get("due") and it.get("id") not in done]
    upcoming, late = [], []
    for it in items:
        if lms and it in (lms.get("items") or []) and it.get("submitted"):
            continue
        due = _dt(it["due"])
        days = (due.date() - today).days
        row = f"- {due:%m/%d} {due:%H:%M} (D{'-' if days >= 0 else '+'}{abs(days)}) {it.get('course') or '학교 밖'} · {it['title'].strip()}"
        if due >= current and days <= 14:
            upcoming.append((due, row))
        elif due < current and days >= -14 and it.get("source") is None:
            late.append((due, row))
    lines.append("[앞으로 14일 마감, 아직 안 냄]")
    lines += [r for _, r in sorted(upcoming)] or ["- 없음"]
    lines.append("[최근 2주에 놓친 것(늦게라도 낼 수 있는지 확인 필요)]")
    lines += [r for _, r in sorted(late, reverse=True)[:8]] or ["- 없음"]
    undated = [t for t in tasks if not t.get("due") and t.get("id") not in done]
    if undated:
        lines.append("[날짜 없는 할 일]")
        lines += [f"- {t.get('course') or '학교 밖'} · {t['title'].strip()}" for t in undated[:8]]
    lines.append("")

    # 출결: F 위험 계산에 필요한 숫자만.
    att = _load(PRIVATE / "attendance.json", {}) or {}
    rows = []
    for c in att.get("courses") or []:
        total, absent, late_n = c.get("total") or 0, c.get("absent") or 0, c.get("late") or 0
        if total:
            used = absent + late_n // 3
            rows.append(f"- {c['course']}: 결석 환산 {used}/{total // 3} 교시(한도 1/3)")
    if rows:
        lines.append("[출결 위험]")
        lines += rows
        lines.append("")

    # 안 읽은 LMS 메시지는 제목과 보낸 사람만(본문은 안 보냄). 보낸 사람 이름은 게이트웨이가 가린다.
    unread = [m for m in lms.get("messages") or [] if m.get("unread")][:5]
    if unread:
        lines.append("[안 읽은 학교 메시지]")
        lines += [f"- {m.get('at', '')[:10]} {m.get('from', '')} · {m.get('subject', '')}" for m in unread]
        lines.append("")

    memos = (_load(PRIVATE / "memos.json", {}) or {}).get("memos") or []
    if memos:
        lines.append("[최근 메모]")
        lines += [f"- {m.get('course') or '생활'}: {str(m.get('text', ''))[:120]}" for m in memos[-5:]]
    return "\n".join(lines).strip()


def _now_one(text):
    """'## 지금 할 1개' 아래 첫 줄."""
    lines = text.splitlines()
    for i, l in enumerate(lines):
        if l.strip().startswith("## 지금 할 1개"):
            return next((x.strip().lstrip("-• ").strip() for x in lines[i + 1:] if x.strip()), "")
    return ""


def run(dry_run=False):
    try:  # 대시보드에서 '완료로 표시'한 것은 빼고 조언하도록 표시 기록을 받아 둔다(실패해도 계속).
        from . import cloudsync
        cloudsync._pull("marks", PRIVATE / "marks.json")
        # 습관 체크(habits_log)·어제 결과(days/)는 아래 pull_chat_changes가 같이 받는다.
        cloudsync.pull_chat_changes()  # 허브 챗봇이 고친 일정·할 일을 먼저 받아 와서 시간표에 넣는다
    except Exception as e:
        print(f"[경고] 완료 표시 내려받기 실패: {e}", file=sys.stderr)

    # 전날 밤에 미리 짜 둔 오늘 시간표("keep": true)는 아침 조언이 덮어쓰지 않는다.
    # 챗봇으로 다시 짜면 keep 없이 새로 써지므로 그다음부터는 평소대로 돈다.
    prev = _load(OUT, {}) or {}
    if not dry_run and prev.get("keep") and prev.get("date") == now().date().isoformat():
        print(f"미리 짠 오늘 시간표({prev.get('generated_at', '')})가 있어 아침 조언을 건너뛰어요.")
        return 0

    context = build_context()
    if dry_run:
        from .guard.pii import HubGuard, Vault
        g = HubGuard.from_hub()
        masked, found = g.mask(context, Vault())
        print(masked)
        print("\n가린 것:", g.audit(found)["by_kind"], "| Layer 0:", "켜짐" if g.layer0 else "없음")
        return 0
    try:
        r = gateway.ask(SYSTEM, "오늘 자료예요. 형식대로 조언해 주세요.\n\n" + context, timeout=300)
    except gateway.GatewayError as e:
        print(f"{e} 이전 조언을 그대로 둬요.", file=sys.stderr)
        return 1
    text = r["text"]
    result = {
        "date": now().date().isoformat(),
        "generated_at": now().isoformat(timespec="seconds"),
        "model": r["model"],
        "now_one": _now_one(text),
        "text": text,
        "guard": r["guard"],
        "sent_preview": r["sent_preview"],  # Claude가 실제로 받은 글(가린 글). 대시보드에서 '무엇이 나갔나'로 보여 준다.
        "usage": r["usage"],
    }
    write_text(OUT, json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    try:  # 바로 클라우드 대시보드에 올린다(안 되면 다음 매시 수집 때 올라간다).
        from . import cloudsync
        if cloudsync.push(_load(DATA / "lms.json")):
            print("[클라우드] 대시보드에 올림")
    except Exception as e:
        print(f"[경고] 클라우드에 조언 올리기 실패, 다음 수집 때 올라가요: {e}", file=sys.stderr)
    print(text)
    g = result["guard"]
    print(f"\n[가드] 가림 {g['masked_total']}개 {g['masked']} · 되돌림 {g['restored']} · 새어 나옴 {g['leaks']}")
    return 0
