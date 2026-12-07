"""Claude Code UserPromptSubmit 훅: 생활 리듬 잔소리(잘 시간·준비·출발).

하루 대부분을 Claude Code에서 보낸다면, 여기서 말을 거는 게 폰 알림보다 잘 들린다. 말투 규칙: 짧고 단호하게, 사실과 다음 행동 하나만. 사람을 탓하지 않는다.

- 등록: ~/.claude/settings.json의 hooks.UserPromptSubmit (README '플래너' 참고)
- 데이터: 허브의 data/private/routine.json(잠·기상·준비·이동 시간), schedule.json(주간 고정 일정)
- 잘 시간: 30분 전부터 '마무리만', 지나면 20분마다 다시(세션마다). 알바 가는 밤은 말하지 않는다.
- 수업 가는 날: 준비 시작 시각, 출발 시각, 출발 늦음(지각 예상)을 짚는다.
- 기록: data/private/nudge_log.jsonl 에 시각·종류·작업 폴더만 남긴다(나중에 '약속 지킨 날' 계산용).
- 끄기: routine.json에 "off": true
- 테스트: 환경변수 NUDGE_NOW=2026-12-07T00:40 로 시각을 바꿔 볼 수 있다.
"""
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

# 허브 저장소 위치. 기본은 이 파일의 한 단계 위(저장소 루트). 다른 곳에 두면 HUB_DIR 환경변수로 바꾼다.
HUB = os.environ.get("HUB_DIR") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KST = timezone(timedelta(hours=9))
BED_REPEAT_MIN = 20


def _load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _hm(s):
    h, m = s.split(":")
    return int(h), int(m)


def _at(day, hm):
    h, m = _hm(hm)
    return datetime(day.year, day.month, day.day, h, m, tzinfo=KST)


def _dow(d):
    """schedule.json 기준 요일(0=일 … 6=토)."""
    return (d.weekday() + 1) % 7


SKIPS = set()  # routine.json의 skip: (날짜, 일정 short) — 그날만 빠지는 일정


def _active(item, day):
    """until(YYYY-MM-DD)이 있으면 그 날까지만 유효(종강 처리). skip에 적힌 날은 빠짐."""
    until = item.get("until")
    if (day.isoformat(), item.get("short")) in SKIPS:
        return False
    return not until or day.isoformat() <= until


def bed_nag(now, routine, weekly):
    bed = routine.get("bed", "00:00")
    # 밤의 기준 날짜: 정오 전이면 전날 밤으로 본다.
    night = (now - timedelta(hours=12)).date()
    bh, _ = _hm(bed)
    bed_dt = _at(night + timedelta(days=1), bed) if bh < 12 else _at(night, bed)
    if not (bed_dt - timedelta(minutes=30) <= now < bed_dt + timedelta(hours=5)):
        return None
    # 그날 밤(자정 넘어) 알바가 있으면 잘 시간 잔소리 대신 알바 안내.
    nxt = night + timedelta(days=1)
    for w in weekly:
        if w.get("kind") == "알바" and w.get("dow") == _dow(nxt) and _active(w, nxt) and _hm(w["start"])[0] < 12:
            start = _at(nxt, w["start"])
            walk = int(routine.get("alba_walk_min", 10))
            leave = start - timedelta(minutes=walk + 3)
            if leave - timedelta(minutes=40) <= now < start:
                return ("alba", f"알바 {w['start']} 시작. {leave:%H:%M}에 출발.", False)
            return None
    late = int((now - bed_dt).total_seconds() // 60)
    if late < 0:
        return ("bed-soon", f"{now:%H:%M}. {-late}분 뒤 잘 시간({bed}). 새 작업 시작 말고 마무리만.", False)
    wake = routine.get("wake", "07:30")
    return ("bed", f"{now:%H:%M}. 잘 시간 {late}분 지났음. 지금 저장하고 끄기. 기상 {wake}.", True)


def go_nag(now, routine, weekly):
    prep = int(routine.get("prep_min", 40))
    commute = int(routine.get("commute_min", 60))
    today = now.date()
    best = None
    # 그날만 있는 일정(허브 챗봇이 넣음, routine.events). go_out이면 집에서 나가는 일정.
    events = [{"kind": "약속", "short": e["title"], "start": e["start"], "go_out": e.get("go_out"),
               "commute_min": e.get("commute_min")} for e in routine.get("events") or [] if e.get("date") == today.isoformat()]
    for e in events:  # 집에서 하는 일정은 30분 전에만 짚는다
        start = _at(today, e["start"])
        if not e["go_out"] and start - timedelta(minutes=30) <= now < start:
            best = (start, ("once", f"{e['start']} {e['short']}. 30분 안에 시작.", False))
    classes = sorted([w for w in weekly if w.get("kind") in ("수업", "동아리", "약속")
                      and w.get("dow") == _dow(today) and _active(w, today)] + [e for e in events if e["go_out"]],
                     key=lambda w: w["start"])
    # 그날 첫 외출만 집에서 출발한다. 뒤 일정은 이미 밖에 있으니 출발 잔소리를 하지 않는다.
    for w in classes[:1]:
        start = _at(today, w["start"])
        leave = start - timedelta(minutes=w.get("commute_min") or commute)
        ready = leave - timedelta(minutes=prep)
        name = w.get("short") or w.get("title", "")
        if ready - timedelta(minutes=15) <= now < leave - timedelta(minutes=20):
            msg = ("ready", f"{name} {w['start']}. {ready:%H:%M}부터 준비, {leave:%H:%M} 출발.", False)
        elif leave - timedelta(minutes=20) <= now < leave + timedelta(minutes=5):
            msg = ("leave", f"{leave:%H:%M} 출발({name} {w['start']}). 지금 저장하고 정리.", True)
        elif leave + timedelta(minutes=5) <= now < start:
            lateby = int((now + timedelta(minutes=commute) - start).total_seconds() // 60)
            msg = ("late", f"출발 시간 {leave:%H:%M} 지남. 지금 나가도 {name} 약 {lateby}분 지각.", True)
        else:
            continue
        if best is None or start < best[0]:
            best = (start, msg)
    return best[1] if best else None


def habit_nag(now, routine):
    """21시부터 잘 시간 1시간 전까지: 오늘 아직 안 한 꼭 습관(routine.habits, 체크 기록 habits_log.json).
    06시 전은 전날로 친다. 체크 기록은 PC 수집이 매시 KV에서 내려받는다(대시보드·챗봇에서 체크)."""
    habits = [h for h in routine.get("habits") or [] if not h.get("optional")]
    if not habits:
        return None
    day = (now - timedelta(hours=6)).date()
    bed = routine.get("bed", "00:00")
    bh, _ = _hm(bed)
    bed_dt = _at(day + timedelta(days=1), bed) if bh < 12 else _at(day, bed)
    if not (_at(day, "21:00") <= now < bed_dt - timedelta(hours=1)):
        return None
    did = (_load(f"{HUB}/data/private/habits_log.json", {}) or {}).get(day.isoformat()) or {}
    left = [h for h in habits if h["id"] not in did]
    if not left:
        return None
    names = ", ".join(f"{h['name']}(최소: {h['min_version']})" if h.get("min_version") else h["name"] for h in left)
    return ("habits", f"오늘 습관 {len(left)}개 남음: {names}. 하나만 지금.", False)


def main():
    try:
        hook = json.load(sys.stdin)
    except Exception:
        hook = {}
    fake = os.environ.get("NUDGE_NOW")
    now = datetime.fromisoformat(fake).replace(tzinfo=KST) if fake else datetime.now(KST)

    routine = _load(f"{HUB}/data/private/routine.json", {}) or {}
    if routine.get("off"):
        return
    SKIPS.update((s.get("date"), s.get("short")) for s in routine.get("skip") or [])
    weekly = (_load(f"{HUB}/data/private/schedule.json", {}) or {}).get("weekly") or []

    nag = go_nag(now, routine, weekly) or bed_nag(now, routine, weekly) or habit_nag(now, routine)
    if not nag:
        return
    kind, text, strong = nag

    # 세션마다: 같은 종류는 한 번(잘 시간 지남만 20분마다 다시).
    stamp = os.path.join(tempfile.gettempdir(), f"routine-nudge-{hook.get('session_id', 'x')}.json")
    last = _load(stamp, {})
    prev = last.get(kind)
    if prev:
        gap = now - datetime.fromisoformat(prev)
        if kind != "bed" and gap < timedelta(hours=3):
            return
        if kind == "bed" and gap < timedelta(minutes=BED_REPEAT_MIN):
            return
    last[kind] = now.isoformat()
    project = os.path.basename((hook.get("cwd") or "").rstrip("\\/")) or "?"
    try:
        with open(stamp, "w", encoding="utf-8") as f:
            json.dump(last, f)
        if not fake:
            with open(f"{HUB}/data/private/nudge_log.jsonl", "a", encoding="utf-8") as f:
                f.write(json.dumps({"at": now.isoformat(timespec="minutes"), "kind": kind, "project": project},
                                   ensure_ascii=False) + "\n")
    except Exception:
        pass

    rule = (
        "답의 맨 처음 한 줄에 이 잔소리를 그대로 전하라(짧고 단호하게, 사실과 다음 행동 하나만, 사람을 탓하지 말 것). "
        "요청한 작업은 거절하지 말라. "
    )
    if strong:
        rule += (
            "다만 지금 요청이 새로 크게 벌리는 작업이면, 하기 전에 '내일로 넘길까요? 이어서 할 것을 한 줄로 적어 둘게요'를 "
            "한 번 제안하라. 작은 마무리·저장·정리는 바로 해 줘라."
        )
    ctx = (
        "[생활 리듬 훅 · 자기관리 허브]\n"
        f"지금 {now:%m/%d %H:%M}, 작업 폴더 '{project}'.\n- {text}\n"
        "사용자는 생활 리듬(잠·기상·출발)을 고치려고 이 잔소리를 직접 켰다. " + rule
    )
    print(json.dumps({
        "systemMessage": "🔔 " + text,
        "hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": ctx},
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
