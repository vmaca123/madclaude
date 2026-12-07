"""Claude Code UserPromptSubmit 훅: 어느 프로젝트에서 일하든 가까운 마감을 끼워 넣는다.

한 작업에 빠져 마감을 놓치지 않으려고 만든 것. 하루 종일 쓰는 도구(Claude Code)가
"내일 마감 과제가 있는데 이거 끝내고 갈까요?"라고 먼저 말하게 한다.

- 등록: ~/.claude/settings.json의 hooks.UserPromptSubmit (README '플래너' 참고)
- 데이터: 자기관리 허브의 data/lms.json, data/private/tasks.json, marks.json
- 조건: 48시간 안 미제출 마감이 있거나, 이 세션이 2시간을 넘겼을 때만 말한다.
- 같은 세션에서는 45분에 한 번만(더 급해지면 다시). 아무 일 없으면 아무것도 안 찍는다.
- 내용은 과목·제목·마감 시각뿐이고 밖으로 보내지 않는다(이 PC의 Claude Code 문맥에만 들어감).
"""
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

# 허브 저장소 위치. 기본은 이 파일의 한 단계 위(저장소 루트). 다른 곳에 두면 HUB_DIR 환경변수로 바꾼다.
HUB = os.environ.get("HUB_DIR") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KST = timezone(timedelta(hours=9))
WINDOW_H = 48
SESSION_LONG_MIN = 120
COOLDOWN_MIN = 45


def _load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _parse(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(KST)
    except Exception:
        return None


def upcoming(now):
    marks = _load(f"{HUB}/data/private/marks.json", {}) or {}
    done = {k for k, v in marks.items() if isinstance(v, dict) and v.get("done")}
    out = []
    lms = _load(f"{HUB}/data/lms.json", {}) or {}
    for it in lms.get("items", []):
        if it.get("submitted") or it.get("id") in done:
            continue
        due = _parse(it.get("due") or "")
        if due and now < due <= now + timedelta(hours=WINDOW_H):
            out.append((due, it.get("course", "").split(" ")[0], it.get("title", "")))
    tasks = (_load(f"{HUB}/data/private/tasks.json", {}) or {}).get("tasks", [])
    for t in tasks:
        if t.get("id") in done:
            continue
        due = _parse(t.get("due") or "")
        if due and now < due <= now + timedelta(hours=WINDOW_H):
            out.append((due, (t.get("course") or "할 일").split(" ")[0], t.get("title", "")))
    out.sort()
    return out


def session_minutes(transcript, now):
    try:
        with open(transcript, encoding="utf-8") as f:
            for _, line in zip(range(40), f):
                i = line.find('"timestamp":"')
                if i >= 0:
                    start = _parse(line[i + 13:line.index('"', i + 13)])
                    if start:
                        return int((now - start).total_seconds() // 60)
    except Exception:
        pass
    return 0


def left(due, now):
    h = (due - now).total_seconds() / 3600
    if h < 1:
        return f"{int(h * 60)}분 남음"
    if h < 24:
        return f"{int(h)}시간 남음"
    return f"D-{(due.date() - now.date()).days}"


def main():
    try:
        hook = json.load(sys.stdin)
    except Exception:
        hook = {}
    now = datetime.now(KST)
    items = upcoming(now)
    mins = session_minutes(hook.get("transcript_path", ""), now)
    if not items and mins < SESSION_LONG_MIN:
        return

    # 같은 세션에선 45분에 한 번. 단, 가장 급한 마감이 6시간 안으로 들어오면 그 단계는 한 번 더 말한다.
    urgent = bool(items) and (items[0][0] - now) <= timedelta(hours=6)
    stamp = os.path.join(tempfile.gettempdir(), f"deadline-nudge-{hook.get('session_id', 'x')}.json")
    last = _load(stamp, {})
    last_at = _parse(last.get("at", "")) if last.get("at") else None
    if last_at and now - last_at < timedelta(minutes=COOLDOWN_MIN) and not (urgent and not last.get("urgent")):
        return
    try:
        with open(stamp, "w", encoding="utf-8") as f:
            json.dump({"at": now.isoformat(), "urgent": urgent}, f)
    except Exception:
        pass

    parts = [f"{left(d, now)} [{c}] {t[:40]} ({d:%m/%d %H:%M})" for d, c, t in items[:3]]
    if mins >= SESSION_LONG_MIN:
        parts.append(f"이 세션 {mins // 60}시간 {mins % 60}분째")
    user_line = "⏰ " + " · ".join(parts)

    project = os.path.basename((hook.get("cwd") or "").rstrip("\\/")) or "?"
    ctx = (
        "[마감 알림 훅 · 자기관리 허브]\n"
        f"지금 시각 {now:%m/%d %H:%M}, 작업 폴더 '{project}'.\n" + "\n".join(f"- {p}" for p in parts) + "\n"
        "사용자는 마감을 놓치지 않으려고 이 훅을 직접 켰다. "
        "답의 맨 처음에 한 줄로 이 마감(또는 긴 세션)을 짚어라. 요청한 작업은 거절하지 말고 그대로 한다. "
        "지금 작업이 그 마감과 무관해 보이면 끝에 '이거 마무리하고 <과제>로 넘어갈까요?'처럼 한 번만 물어라. "
        "이미 제출했다고 하면 대시보드에서 '했음'을 누르라고만 알려라."
    )
    print(json.dumps({
        "systemMessage": user_line,
        "hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": ctx},
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
