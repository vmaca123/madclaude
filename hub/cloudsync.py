"""PC와 클라우드 대시보드(KV "HUB") 사이를 잇는다: LMS 데이터·메시지 본문을 올리고, 대시보드 메모를 내려받는다.

학교 LMS가 Cloudflare 데이터센터에서 오는 요청을 거부할 때가 있어(HTTP 520) 클라우드 수집기만으로는 LMS가 멈춘다.
PC(한국 IP)는 잘 받아 오므로, 수집이 성공할 때마다 PC가 같은 형식으로 KV에 올려 대시보드를 최신으로 둔다.
.env에 CLOUDFLARE_API_TOKEN(Workers KV 편집 권한 포함)과 CLOUDFLARE_ACCOUNT_ID가 있을 때만 돈다.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile

from . import publish
from .common import DATA, ROOT, now, write_text

STAMP = ROOT / "out" / "kvsync.json"  # 마지막으로 올린 내용의 지문(git에는 안 올림)
MESSAGES = DATA / "private" / "messages"
TASKS = DATA / "private" / "tasks.json"
LOGIN = DATA / "private" / "lms_login.json"
MEMOS = DATA / "private" / "memos.json"
PROFILE = DATA / "private" / "profile.json"  # '나' 탭 원본
MONEY = DATA / "private" / "money.json"  # '돈' 탭 원본(손으로 채움)
SPENDING = DATA / "private" / "spending.json"  # Play 결제 요약(scripts/play_summary.py)
PORTFOLIO = DATA / "private" / "portfolio.json"  # 나만 보는 이력서·포트폴리오(python -m hub portfolio)
PROJECTS = DATA / "private" / "projects.json"  # '프로젝트 후보' 탭 원본(아이디어·사전조사 전 후보함)
BENEFITS = DATA / "private" / "benefits.json"  # 받을 수 있는 지원(hub/collectors/benefits.py, 보조금24)
ADVICE = DATA / "private" / "advice.json"  # Claude 아침 조언(python -m hub advice, PII 가드레일 경유)
ROUTINE = DATA / "private" / "routine.json"  # 생활 리듬 약속. 허브 챗봇이 KV에서 고치면 내려받는다(pull_chat_changes)
TREND = DATA / "private" / "trend"  # 예약 작업 morning-trend가 쓰는 다이제스트·레슨('트렌드' 탭 원본)
TREND_KEEP = 7  # 대시보드에 올리는 최근 개수
LEARN_STATE = DATA / "private" / "learn_state.json"  # 대시보드 '학습' 탭에서 누른 읽음·맞음/틀림(내려받은 사본)
TREND_SAVED = DATA / "private" / "trend_saved.json"  # '트렌드' 탭에서 저장해 둔 항목(내려받은 사본)
LABS = TREND / "labs.json"  # 실습 문제 정의(scripts/make_labs.py가 만든다. 정답은 해시로만 들어 있다)
TAG_RE = re.compile(r"\[(포렌식|공채|웹앱|CTF)\]")  # 다이제스트의 꼬리표(config.md의 '받는 사람')
TAG_DAYS = 60  # 꼬리표로 모아 보는 기간
LIST_RE = re.compile(r"^(?:[-*•]|\d+[.)])\s+(.*)$")  # cloud/src/render.js의 md()가 목록으로 보는 줄과 같은 규칙
# '학습' 탭의 트랙: (id 머리글자, 이름, 레슨 폴더, 로그 파일, 커리큘럼 파일). 예약 작업 morning-trend가 이 폴더들에 쓴다.
# 2026-12-05부터 포렌식 하나만 올린다(개발 활용 트랙은 접음 — dev-lessons/는 PC에 그대로 둔다).
LEARN_TRACKS = (("f", "포렌식", "lessons", "forensics-log.md", "forensics-curriculum.md"),)
LESSON_TITLE = re.compile(r"#\d+\s+—\s+(.*?)(?:\s+\(\d+/\d+\s*\S\))?\s*$")  # "🔍 포렌식 데일리 #22 — 주제 (11/11 수)" → 주제


def _bodies():
    """보관해 둔 대화를 클라우드 형식({"conversation:<id>": {at, messages}})으로."""
    out = {}
    for p in MESSAGES.glob("*.json"):
        if p.name == "index.json":
            continue
        r = json.loads(p.read_text(encoding="utf-8"))
        out[f"conversation:{r['id']}"] = {
            "at": r.get("last_message_at") or "",
            "messages": [{"at": m["at"], "from": m["from"], "body": m["body"], "files": m.get("attachments") or []}
                         for m in r.get("messages") or []],
        }
    return out


def _trend():
    """'트렌드' 탭 값: 최근 다이제스트의 전문. 파일 이름이 날짜로 시작해서 이름순이 곧 날짜순이다. (레슨은 '학습' 탭 — _learn)"""
    def docs(paths):
        rows = []
        for p in paths:
            text = p.read_text(encoding="utf-8").strip()
            rows.append({"date": p.stem[:10], "title": text.splitlines()[0].lstrip("# ").strip() if text else "", "text": text})
        return rows
    files = sorted((TREND / "digests").glob("20*.md"), reverse=True)
    rows = docs(files[:TREND_KEEP])
    if not rows:
        return None
    # 꼬리표가 붙은 줄을 최근 TAG_DAYS일 치에서 모은다. id는 "<날짜>.<그 다이제스트에서 몇 번째 목록 줄인지>"(render.js의 listItems와 같은 번호).
    tags = {}
    for p in files[:TAG_DAYS]:
        for n, item in enumerate(_list_items(p.read_text(encoding="utf-8"))):
            for tag in dict.fromkeys(TAG_RE.findall(item)):
                tags.setdefault(tag, []).append({"id": f"{p.stem[:10]}.{n}", "date": p.stem[:10], "text": item})
    weekly = docs(sorted((TREND / "weekly").glob("20*.md"), reverse=True)[:4])  # 일요일마다 예약 작업이 쓰는 주간 정리
    return {"updated": rows[0]["date"], "digests": rows, "tags": tags, "weekly": weekly}


def _list_items(text):
    """마크다운에서 목록 줄(코드 블록 밖)의 내용을 순서대로. 저장 버튼의 번호가 대시보드와 같아야 해서 render.js의 listItems와 같은 규칙이다."""
    items, in_code = [], False
    for raw in text.replace("\r", "").split("\n"):
        line = raw.strip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        m = None if in_code else LIST_RE.match(line)
        if m:
            items.append(m.group(1))
    return items


def _curriculum(path):
    """커리큘럼의 '주제 순서'(성장 경로)를 단계로 나눠 읽는다.

    → [{name, subject, output, goals: [..], refs: 마크다운 한 줄, topics: [{no, name, desc}]}]. 단계 제목은 `### 1단계 · 이름` 줄,
    그 아래 `- 과목:` `- 산출물:` `- 목표:`(여러 줄) `- 참고:` 줄, 그다음 `N. 주제 — 설명` 줄. 적힌 순서가 곧 공부 순서다.
    """
    stages, on = [], False
    if not path.exists():
        return stages
    for line in path.read_text(encoding="utf-8").split("\n"):
        s = line.strip()
        if s.startswith("## "):
            on = "주제 순서" in s
        elif on and s.startswith("### "):
            stages.append({"name": s[4:].strip(), "subject": "", "goals": [], "refs": "", "topics": []})
        elif on and stages and (m := re.match(r"-\s+(과목|목표|참고|산출물):\s*(.+)$", s)):
            key, val = m.group(1), m.group(2).strip()
            if key == "목표":
                stages[-1]["goals"].append(val)
            else:
                stages[-1][{"과목": "subject", "참고": "refs", "산출물": "output"}[key]] = val
        elif on and (m := re.match(r"(\d+)\.\s+(.*)$", s)):
            name, _, desc = m.group(2).partition(" — ")
            if not stages:
                stages.append({"name": "주제", "subject": "", "goals": [], "refs": "", "topics": []})
            stages[-1]["topics"].append({"no": int(m.group(1)), "name": name.strip(), "desc": desc.strip()})
    return stages


def _topic_of(title, stages):
    """레슨 제목이 어느 커리큘럼 주제인지: 제목이 주제 이름으로 시작하는 것 중 이름이 가장 긴 것(없으면 None — 트렌드·복습 레슨)."""
    squash = lambda s: "".join(s.lower().split())
    t = squash(title)
    hits = [(len(squash(tp["name"])), tp["no"]) for st in stages for tp in st["topics"] if t.startswith(squash(tp["name"]))]
    return max(hits)[1] if hits else None


def _answers(lid):
    """레슨에 단 질문의 답(answers/<레슨 id>.md, 예약 작업이 씀). `## memo:<번호>` 줄 아래가 그 메모의 답이다 → {메모 id: 답}."""
    path = TREND / "answers" / f"{lid}.md"
    out, key = {}, None
    if path.exists():
        for line in path.read_text(encoding="utf-8").split("\n"):
            if m := re.match(r"##\s+(memo:\d+)\s*$", line.strip()):
                key = m.group(1)
                out[key] = []
            elif key:
                out[key].append(line)
    return {k: "\n".join(v).strip() for k, v in out.items() if "".join(v).strip()}


def _split_lesson(text):
    """레슨(또는 extras 파일)에서 '## 5분 요약'과 '## 카드' 부분을 떼어 낸다 → (남은 본문, 요약, [{q, a}])."""
    body, summary, cards, mode, in_code = [], [], [], "body", False
    for line in text.replace("\r", "").split("\n"):
        s = line.strip()
        if s.startswith("```"):
            in_code = not in_code
        if not in_code and s.startswith("#"):
            head = s.lstrip("#").strip()
            if head.startswith("5분 요약"):
                mode = "summary"
                continue
            if head.startswith("카드"):
                mode = "cards"
                continue
            mode = "body"
        if mode == "summary":
            summary.append(line)
        elif mode == "cards":
            if s.startswith("Q:"):
                cards.append({"q": s[2:].strip(), "a": ""})
            elif s.startswith("A:") and cards:
                cards[-1]["a"] = s[2:].strip()
        else:
            body.append(line)
    return "\n".join(body).strip(), "\n".join(summary).strip(), [c for c in cards if c["q"] and c["a"]]


def _clean_title(title):
    """레슨 제목에서 날짜 "(10/23 금)"와 끝의 트랙 표시("· 트렌드 트랙", "[복습]")를 뗀다(목록에 따로 보여 준다)."""
    title = re.sub(r"\s*\(\d+/\d+\s*\S[^)]*\)", "", title)
    return re.sub(r"\s*(?:·\s*(?:기초|트렌드)\s*트랙|\[(?:기초|트렌드|복습)\])\s*$", "", title).strip()


def _learn():
    """'학습' 탭 값: (목록, {레슨 id: 본문}). 목록에는 트랙별 레슨의 번호·제목·문제 카드가, 본문에는 요약과 글이 들어간다.

    레슨 파일은 <날짜>-<번호>.md. 요약·카드는 레슨 안의 '## 5분 요약'·'## 카드'에서, 없으면(옛 레슨) extras/<같은 이름>에서 읽는다.
    """
    tracks, bodies, updated = [], {}, ""
    for tid, name, folder, log_name, curriculum in LEARN_TRACKS:
        log = TREND / log_name
        kinds = dict(re.findall(r"#(\d+) — .*\[(기초|트렌드|복습)\]", log.read_text(encoding="utf-8"))) if log.exists() else {}
        stages = _curriculum(TREND / curriculum)
        lessons = []
        for p in sorted((TREND / folder).glob("20*-*.md")):
            n = p.stem.rsplit("-", 1)[-1]
            if not n.isdigit():
                continue
            raw = p.read_text(encoding="utf-8").strip()
            first, _, rest = raw.partition("\n")
            m = LESSON_TITLE.search(first)
            rest = "\n".join(l for l in rest.split("\n") if not l.startswith("다음 레슨은 내일"))
            text, summary, cards = _split_lesson(rest)
            extra = TREND / "extras" / p.name
            if tid == "f" and extra.exists() and not (summary and cards):
                _, s2, c2 = _split_lesson(extra.read_text(encoding="utf-8"))
                summary, cards = summary or s2, cards or c2
            lid = f"{tid}{int(n)}"
            title = _clean_title(m.group(1) if m else first.lstrip("# "))
            kind = kinds.get(str(int(n)), "")
            lessons.append({"id": lid, "n": int(n), "date": p.stem[:10], "title": title, "kind": kind,
                            "topic": None if kind in ("트렌드", "복습") else _topic_of(title, stages),
                            "summary": bool(summary), "cards": cards})
            bodies[lid] = {"summary": summary, "text": text, "answers": _answers(lid)}
            updated = max(updated, p.stem[:10])
        lessons.sort(key=lambda l: l["n"])
        tracks.append({"id": tid, "name": name, "stages": stages, "lessons": lessons})
    return ({"updated": updated, "tracks": tracks}, bodies) if bodies else (None, {})


def _wrangler(*args):
    """cloud/(KV 바인딩 HUB가 있는 곳)에서 wrangler를 창 없이 돌린다."""
    cmd = ["npx.cmd" if os.name == "nt" else "npx", "--yes", publish.WRANGLER, *args]
    env = {**os.environ, "CI": "1", "WRANGLER_SEND_METRICS": "false", "NO_COLOR": "1"}
    return subprocess.run(cmd, cwd=ROOT / "cloud", env=env, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=300, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _pull(key, path):
    """KV의 key(JSON 객체)를 path로 내려받는다. 바뀌었으면 True. 키가 아직 없으면 False."""
    if not publish.enabled():
        return False
    try:
        r = _wrangler("kv", "key", "get", key, "--binding", "HUB", "--remote", "--text")
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"[경고] {key} 내려받기 실패: {e}", file=sys.stderr)
        return False
    out = r.stdout
    if r.returncode != 0 or "{" not in out:
        return False
    value = json.loads(out[out.index("{"):out.rindex("}") + 1])
    text = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    write_text(path, text)
    return True


def pull_memos():
    """대시보드에서 적은 메모(KV "memos")를 data/private/memos.json으로 내려받는다. 바뀌었으면 True.

    비공개 저장소에 같이 올라가서, Claude가 피드백·하루 계획을 짤 때 과목 파일과 함께 읽는다.
    """
    return _pull("memos", MEMOS)


def pull_learn_state():
    """'학습' 탭의 읽음·맞음/틀림(KV "learn_state")을 data/private/learn_state.json으로 내려받는다. 바뀌었으면 True.

    아침 예약 작업이 이 파일로 "트랙마다 안 읽은 레슨이 몇 개인지" 보고 새 레슨을 만들지 정한다.
    """
    return _pull("learn_state", LEARN_STATE)


def pull_trend_saved():
    """'트렌드' 탭에서 저장해 둔 항목(KV "trend_saved")을 data/private/trend_saved.json으로 내려받는다. 바뀌었으면 True.

    일요일 주간 정리를 쓸 때 예약 작업이 "저장해 두고 아직 안 본 것"으로 참고한다.
    """
    return _pull("trend_saved", TREND_SAVED)


def _get(key):
    """KV의 key(JSON 객체)를 읽는다. 없거나 실패하면 None."""
    try:
        r = _wrangler("kv", "key", "get", key, "--binding", "HUB", "--remote", "--text")
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"[경고] {key} 읽기 실패: {e}", file=sys.stderr)
        return None
    out = r.stdout
    if r.returncode != 0 or "{" not in out:
        return None
    return json.loads(out[out.index("{"):out.rindex("}") + 1])


def pull_chat_changes():
    """허브 챗봇(cloud/src/chat.js)이 클라우드에서 고친 것을 로컬 파일과 맞춘다. 올리기(push) 전에 부른다.

    - routine: 챗봇이 일정(events·skip)을 고치므로 KV가 원본 → 그대로 내려받는다(PC 잔소리 훅이 이 파일을 읽음).
      손으로 routine.json을 고칠 때는 고친 뒤 바로 `kv key put routine`으로 올릴 것(안 그러면 다음 수집 때 덮임).
    - tasks: 챗봇이 넣은 할 일(로컬에 없는 id)만 로컬에 더한다. 그다음 push가 합친 목록을 올린다.
    - advice: 챗봇이 다시 짠 시간표가 로컬 것보다 새로우면 내려받는다(아침 조언이 덮어쓰지 않게).
    """
    if not publish.enabled():
        return
    _pull("routine", ROUTINE)
    _pull("habits_log", ROUTINE.parent / "habits_log.json")  # 습관 체크(대시보드·챗봇). PC 잔소리 훅이 읽는다.
    pull_days()
    kv = _get("tasks")
    if kv and TASKS.exists():
        local = json.loads(TASKS.read_text(encoding="utf-8"))
        have = {t["id"] for t in local.get("tasks", [])}
        new = [t for t in kv.get("tasks", []) if t.get("id") not in have and str(t.get("source", "")).startswith("허브 챗봇")]
        if new:
            local["tasks"] = new + local.get("tasks", [])
            write_text(TASKS, json.dumps(local, ensure_ascii=False, indent=2) + "\n")
            print(f"[클라우드] 챗봇이 넣은 할 일 {len(new)}개를 로컬에 합침")
    kv = _get("advice")
    if kv and ADVICE.exists():
        local = json.loads(ADVICE.read_text(encoding="utf-8"))
        if str(kv.get("generated_at", "")) > str(local.get("generated_at", "")):
            write_text(ADVICE, json.dumps(kv, ensure_ascii=False, indent=2) + "\n")


def pull_days(n=3):
    """하루 기록(KV day:<날짜>: 시간표 완료·습관·기분·돌아보기)을 data/private/days/<날짜>.json으로 백업. 최근 n일만(06시 전은 전날 기준)."""
    from datetime import timedelta
    from .common import now
    days_dir = ROUTINE.parent / "days"
    days_dir.mkdir(exist_ok=True)
    base = (now() - timedelta(hours=6)).date()
    for i in range(n):
        d = (base - timedelta(days=i)).isoformat()
        _pull(f"day:{d}", days_dir / f"{d}.json")


def push(lms_data):
    """바뀐 것만 올린다. PC가 올린 시각(pc_sync)은 대시보드가 'PC가 올림'을 표시하도록 매번 올린다."""
    if not publish.enabled() or not lms_data:
        return False
    try:  # 챗봇이 클라우드에서 고친 일정·할 일·시간표를 먼저 받아 와야 덮어쓰지 않는다.
        pull_chat_changes()
    except Exception as e:
        print(f"[경고] 챗봇 변경 내려받기 실패: {e}", file=sys.stderr)
    values = {"lms": json.dumps(lms_data, ensure_ascii=False), "messages_full": json.dumps(_bodies(), ensure_ascii=False)}
    # 손이나 순찰이 고치는 파일: LMS 밖 과제(tasks), 크롬 LMS 로그인 상태(lms_login), '나' 탭(profile). 바뀌면 같이 올린다.
    for key, path in (("tasks", TASKS), ("lms_login", LOGIN), ("profile", PROFILE),
                      ("money", MONEY), ("spending", SPENDING), ("advice", ADVICE), ("portfolio", PORTFOLIO),
                      ("projects", PROJECTS), ("benefits", BENEFITS)):
        if path.exists():
            values[key] = json.dumps(json.loads(path.read_text(encoding="utf-8")), ensure_ascii=False)
    trend = _trend() if TREND.exists() else None
    if trend:
        values["trend"] = json.dumps(trend, ensure_ascii=False)
    learn, lessons = _learn() if TREND.exists() else (None, {})
    if learn:
        values["learn"] = json.dumps(learn, ensure_ascii=False)
        values.update({f"lesson:{lid}": json.dumps(body, ensure_ascii=False) for lid, body in lessons.items()})
    if LABS.exists():
        values["labs"] = json.dumps(json.loads(LABS.read_text(encoding="utf-8")), ensure_ascii=False)
    digests = {k: hashlib.sha256(v.encode("utf-8")).hexdigest() for k, v in values.items()}
    last = json.loads(STAMP.read_text(encoding="utf-8")) if STAMP.exists() else {}
    entries = [{"key": k, "value": v} for k, v in values.items() if last.get(k) != digests[k]]
    entries.append({"key": "pc_sync", "value": json.dumps({"at": now().isoformat(timespec="seconds")})})

    # 메시지 본문이 든 임시 파일이라 올리고 나면 바로 지운다.
    fd, tmp = tempfile.mkstemp(suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False)
        r = _wrangler("kv", "bulk", "put", tmp, "--binding", "HUB", "--remote")
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"[경고] 클라우드에 LMS 올리기 실패: {e}", file=sys.stderr)
        return False
    finally:
        os.unlink(tmp)
    if r.returncode != 0:
        tail = (r.stdout + r.stderr).replace(os.environ["CLOUDFLARE_API_TOKEN"], "***").strip().splitlines()[-5:]
        print("[경고] 클라우드에 LMS 올리기 실패:\n  " + "\n  ".join(tail), file=sys.stderr)
        return False
    write_text(STAMP, json.dumps(digests) + "\n")
    return True
