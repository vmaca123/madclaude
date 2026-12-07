"""Claude Code 대화 기록 = 내 시간 기록.

~/.claude/projects/*/*.jsonl에는 Claude Code와 나눈 모든 대화가 시각·작업 폴더와 함께 남아 있다
(settings의 cleanupPeriodDays가 길어 몇 달 치가 그대로 있음). 따로 화면 기록 앱을 깔지 않고
이 기록으로 '언제, 어느 프로젝트에 빠져 있었나'를 본다.

- 읽는 것: 각 줄의 timestamp와 cwd(작업 폴더)뿐. 대화 내용은 읽지도 저장하지도 않는다.
- 10분 칸 단위로 '그 칸에 주고받은 기록이 있으면 활동'으로 센다(추정치: 생각만 하던 시간은 빠지고,
  Claude가 혼자 오래 돈 시간은 들어간다).
- 파일별 결과를 data/private/activity_cache.json에 남겨 다음 실행은 바뀐 파일만 다시 읽는다.
- 결과: data/private/activity.json (프로젝트별 시간, 요일×시각 지도, 긴 몰입, 놓친 과제 직전 24시간).

사용: python -m hub activity
"""
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

from .common import KST, ROOT, load_json, now

PROJECTS = Path(os.path.expanduser("~")) / ".claude" / "projects"
PRIVATE = ROOT / "data" / "private"
CACHE = PRIVATE / "activity_cache.json"
OUT = PRIVATE / "activity.json"
SLOT_MIN = 10
STREAK_GAP_MIN = 30  # 이보다 오래 끊기면 다른 몰입으로 본다.

_TS = re.compile(r'"timestamp":"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)')
_CWD = re.compile(r'"cwd":"((?:[^"\\]|\\.)*)"')
_HOME = str(Path.home()).lower()
_STRIP = [  # 폴더 이름만 남기려고 떼는 앞부분
    _HOME + r"\onedrive\문서\github", _HOME + r"\onedrive\문서", _HOME + r"\downloads",
    _HOME + r"\desktop", _HOME + r"\documents", _HOME,
]


def label(cwd):
    """작업 폴더 → 프로젝트 이름(맨 위 폴더). 임시·세션 폴더는 한데 묶는다."""
    p = cwd.replace("\\\\", "\\").replace("/", "\\").rstrip("\\")
    if re.match(r"^\\[a-zA-Z]\\", p):  # Git Bash 표기 /c/foo → C:\foo
        p = p[1].upper() + ":" + p[2:]
    low = p.lower()
    if any(k in low for k in ("\\temp\\", "scratch", "\\appdata\\")) or low.startswith("c:\\tmp"):
        return "(임시 작업 폴더)"
    if low.startswith(_HOME + r"\.claude"):
        return "(Claude 설정·메모리)"
    for pre in _STRIP:
        if low.startswith(pre):
            rest = p[len(pre):].strip("\\/")
            return rest.split("\\")[0] if rest else "(홈 폴더)"
    rest = p[3:] if re.match(r"^[a-zA-Z]:", p) else p
    return rest.strip("\\/").split("\\")[0] or p


def scan_file(path):
    """파일 하나 → {프로젝트: [10분 칸 번호, ...]}, 사람 메시지 수. 칸 번호 = epoch 분 // 10 (UTC 기준)."""
    slots = defaultdict(set)
    prompts = Counter()
    cur = "?"
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            head = line[:4000] if len(line) > 8000 else line  # 큰 도구 결과 줄은 앞뒤만 본다
            tail = line[-4000:] if len(line) > 8000 else ""
            m = _CWD.search(head) or (tail and _CWD.search(tail))
            if m:
                cur = label(m.group(1))
            if '"type":"user"' not in head and '"type":"assistant"' not in head and \
               '"type":"user"' not in tail and '"type":"assistant"' not in tail:
                continue
            t = _TS.search(head) or (tail and _TS.search(tail))
            if not t:
                continue
            ts = datetime.fromisoformat(t.group(1) + "+00:00")
            slots[cur].add(int(ts.timestamp() // 60) // SLOT_MIN)
            if '"role":"user","content":"' in head and '"isMeta":true' not in head:
                prompts[cur] += 1
    return {k: sorted(v) for k, v in slots.items()}, dict(prompts)


def collect():
    cache = load_json(CACHE, {}) if CACHE.exists() else {}
    fresh, changed = {}, 0
    for path in PROJECTS.glob("*/*.jsonl"):
        st = path.stat()
        key = str(path)
        sig = f"{st.st_size}:{int(st.st_mtime)}"
        if cache.get(key, {}).get("sig") == sig:
            fresh[key] = cache[key]
            continue
        try:
            slots, prompts = scan_file(path)
        except OSError:
            continue
        fresh[key] = {"sig": sig, "slots": slots, "prompts": prompts}
        changed += 1
    CACHE.write_text(json.dumps(fresh, ensure_ascii=False), encoding="utf-8")
    return fresh, changed


def _kst(slot):
    return datetime.fromtimestamp(slot * SLOT_MIN * 60, KST)


def analyze(files, current):
    by_proj = defaultdict(set)
    prompts = Counter()
    for rec in files.values():
        for p, ss in rec["slots"].items():
            by_proj[p].update(ss)
        prompts.update(rec.get("prompts", {}))
    all_slots = defaultdict(set)  # 칸 → 그 칸에 활동한 프로젝트들
    for p, ss in by_proj.items():
        for s in ss:
            all_slots[s].add(p)
    if not all_slots:
        return {}

    hours = lambda n: round(n * SLOT_MIN / 60, 1)
    cut30 = int((current - timedelta(days=30)).timestamp() // 60) // SLOT_MIN
    total = {p: hours(len(ss)) for p, ss in by_proj.items()}
    last30 = {p: hours(sum(1 for s in ss if s >= cut30)) for p, ss in by_proj.items()}

    # 요일×시각 지도(최근 30일, 분). 요일 0=월.
    grid = [[0] * 24 for _ in range(7)]
    for s in all_slots:
        if s >= cut30:
            t = _kst(s)
            grid[t.weekday()][t.hour] += SLOT_MIN
    night = sum(SLOT_MIN for s in all_slots if s >= cut30 and _kst(s).hour < 6)
    active30 = sum(SLOT_MIN for s in all_slots if s >= cut30)

    # 하루별 시간(최근 60일)
    daily = Counter(_kst(s).date().isoformat() for s in all_slots)
    start60 = (current - timedelta(days=59)).date()
    days = [(start60 + timedelta(days=i)).isoformat() for i in range(60)]

    # 프로젝트별 가장 긴 몰입(끊김 30분 이하)
    streaks = []
    for p, ss in by_proj.items():
        ss = sorted(ss)
        a = prev = ss[0]
        for s in ss[1:] + [None]:
            if s is not None and s - prev <= STREAK_GAP_MIN // SLOT_MIN:
                prev = s
                continue
            streaks.append((prev - a + 1, p, a))
            if s is not None:
                a = prev = s
    streaks.sort(reverse=True)
    top_streaks = [{"project": p, "start": _kst(a).isoformat(timespec="minutes"), "hours": hours(n)}
                   for n, p, a in streaks[:8]]

    # 놓친 과제: 마감 전 24시간 동안 무엇을 하고 있었나
    missed = []
    lms = load_json("lms.json", {}) or {}
    for it in lms.get("items", []):
        if not it.get("missing") or not it.get("due"):
            continue
        due = datetime.fromisoformat(it["due"])
        hi = int(due.timestamp() // 60) // SLOT_MIN
        lo = hi - 24 * 60 // SLOT_MIN
        c = Counter()
        for s in range(lo, hi + 1):
            for p in all_slots.get(s, ()):
                c[p] += SLOT_MIN
        missed.append({
            "course": it.get("course", "").split(" ")[0], "title": it.get("title", ""),
            "due": it["due"], "busy_minutes": sum(c.values()),
            "doing": [{"project": p, "minutes": m} for p, m in c.most_common(4)],
        })
    missed.sort(key=lambda x: x["due"])

    first = _kst(min(all_slots)).date().isoformat()
    return {
        "generated": current.isoformat(timespec="minutes"),
        "method": f"Claude Code 기록의 시각·작업 폴더만 사용, {SLOT_MIN}분 칸에 기록이 있으면 활동(추정치). 대화 내용은 안 읽음.",
        "since": first,
        "sessions": len(files),
        "prompts": sum(prompts.values()),
        "hours_total": hours(len(all_slots)),
        "hours_30d": round(active30 / 60, 1),
        "night_share_30d": round(night / active30, 3) if active30 else 0,
        "projects_total": dict(sorted(total.items(), key=lambda x: -x[1])),
        "projects_30d": dict(sorted(((k, v) for k, v in last30.items() if v), key=lambda x: -x[1])),
        "grid_30d": grid,
        "daily_60d": [{"date": d, "hours": round(daily.get(d, 0) * SLOT_MIN / 60, 1)} for d in days],
        "top_streaks": top_streaks,
        "missed": missed,
    }


def run():
    current = now()
    files, changed = collect()
    result = analyze(files, current)
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"기록 {len(files)}개(새로 읽음 {changed}) → {OUT.relative_to(ROOT)}")
    if result:
        print(f"{result['since']}부터 활동 약 {result['hours_total']}시간, 최근 30일 {result['hours_30d']}시간,"
              f" 새벽(0~6시) 비중 {result['night_share_30d']:.0%}")
        for m in result["missed"]:
            doing = ", ".join(f"{d['project']} {d['minutes'] // 60}시간{d['minutes'] % 60:02d}분" for d in m["doing"]) or "기록 없음"
            print(f"  놓침 {m['due'][:10]} [{m['course']}] {m['title'][:24]} ← 직전 24시간: {doing}")
    return 0
