"""새 공지·LMS 변경·다가오는 마감을 Discord 웹훅으로 보낸다. DISCORD_WEBHOOK_URL이 없으면 아무것도 안 한다."""
import hashlib
import os
import re
from datetime import date, datetime

from .common import post_json
from .digest import SKIP_TITLES, day_label, dday

LMS_THRESHOLDS = (7, 3, 1, 0)  # 마감 며칠 전에 알릴지
EVENT_THRESHOLDS = (3, 0)
ACTION_WORDS = ("신청", "등록", "정정", "고사", "평가", "마감", "제출", "휴학", "복학", "전과")
WEBHOOK_RE = re.compile(r"https://(?:(?:ptb|canary)\.)?discord(?:app)?\.com/api/webhooks/\d+/[\w-]+")


def enabled():
    return bool(os.environ.get("DISCORD_WEBHOOK_URL", "").strip())


def _when(iso):
    due = datetime.fromisoformat(iso)
    return f"{day_label(due.date())} {due:%H:%M}"


def _short_hash(text):
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()[:16]


def lms_snapshot(lms):
    """변경 감지용 지문. 제목·본문은 해시로, 마감 시각은 '언제에서 언제로'를 말하려고 그대로 둔다."""
    snap = {}
    for item in (lms or {}).get("items", []):
        snap[item["id"]] = {"title": _short_hash(item["title"]), "due": item.get("due")}
    for a in (lms or {}).get("announcements", []):
        snap[a["id"]] = {"body": _short_hash(a["title"] + "\n" + (a.get("body") or ""))}
    for m in (lms or {}).get("messages", []):
        snap[m["id"]] = {"at": m.get("at")}
    return snap


def lms_changes(lms, previous, now):
    """이전 지문과 비교해 새 과제, 마감 변경, 새 공지·수정된 공지를 알림 줄로 만든다."""
    lines = []
    for item in (lms or {}).get("items", []):
        old = previous.get(item["id"])
        course = f"[{item['course']}] " if item.get("course") else ""
        link = f" <{item['url']}>" if item.get("url") else ""
        if old is None:
            if item.get("due") and datetime.fromisoformat(item["due"]) < now:
                continue  # 이미 지난 과제는 '새 과제'로 알리지 않는다.
            due = f" (마감 {_when(item['due'])})" if item.get("due") else ""
            lines.append(f"· {course}새 과제: {item['title']}{due}{link}")
        elif old.get("due") != item.get("due"):
            before = _when(old["due"]) if old.get("due") else "없음"
            after = _when(item["due"]) if item.get("due") else "없음"
            lines.append(f"· {course}**마감 변경**: {item['title']} {before} → {after}{link}")
        elif old.get("title") != _short_hash(item["title"]):
            lines.append(f"· {course}제목 수정: {item['title']}{link}")
    for a in (lms or {}).get("announcements", []):
        old = previous.get(a["id"])
        if old is not None and old.get("body") == _short_hash(a["title"] + "\n" + (a.get("body") or "")):
            continue
        tag = "공지 수정" if old is not None else "공지"
        lines.append(f"· [{a['course']}] {tag}: {a['title']} <{a['url']}>")
        if a.get("body"):
            lines.append(f"  ↳ {a['body'][:200]}")
    # 메시지를 처음 모은 날은 기준선만 잡는다(예전 메시지 수십 개를 '새 메시지'로 보내지 않게).
    known = any(k.startswith("conversation:") for k in previous)
    for m in (lms or {}).get("messages", []) if known else []:
        old = previous.get(m["id"])
        # 내가 보낸 답장은 안 읽음이 되지 않으므로 unread만 보면 내 메시지는 걸러진다.
        if m["unread"] and (old is None or old.get("at") != m["at"]):
            course = f"[{m['course']}] " if m.get("course") else ""
            lines.append(f"· {course}메시지: {m['from']} — {m['subject']} <{m['url']}>")
    return lines


def lms_reminders(lms, now, reminded):
    """마감 D-7·3·1·당일 알림. 키에 마감 시각이 들어가서, 마감이 바뀌면 단계가 처음부터 다시 시작된다."""
    lines, keys = [], []
    for item in (lms or {}).get("items", []):
        if not item.get("due") or item.get("submitted"):
            continue
        due = datetime.fromisoformat(item["due"])
        if due < now:
            continue
        days = (due.date() - now.date()).days
        step = _nearest(days, LMS_THRESHOLDS)
        base = f"{item['id']}@{item['due']}"
        if step is None or f"{base}:{step}" in reminded:
            continue
        course = f"{item['course']} · " if item.get("course") else ""
        lines.append(f"· **{dday(days)}** {_when(item['due'])} · {course}{item['title']}")
        # 이번 단계와 그보다 먼 단계는 다시 안 보낸다(처음 본 과제가 D-1이면 D-7·D-3은 건너뜀).
        keys += [f"{base}:{t}" for t in LMS_THRESHOLDS if t >= step]
    return lines, keys


def event_reminders(calendar, today, reminded):
    lines, keys = [], []
    for e in calendar:
        if e["title"].startswith(SKIP_TITLES) or not any(w in e["title"] for w in ACTION_WORDS):
            continue
        start = date.fromisoformat(e["start"])
        days = (start - today).days
        step = _nearest(days, EVENT_THRESHOLDS)
        if step is None or f"cal:{e['id']}:{step}" in reminded:
            continue
        lines.append(f"· **{dday(days)}** {day_label(start)} {e['title']}")
        keys += [f"cal:{e['id']}:{t}" for t in EVENT_THRESHOLDS if t >= step]
    return lines, keys


def reminder_bases(lms, calendar):
    """지금 데이터에 살아 있는 알림 키 앞부분. 상태 파일 정리용."""
    return ({f"{i['id']}@{i['due']}" for i in (lms or {}).get("items", []) if i.get("due")}
            | {f"cal:{e['id']}" for e in calendar})


def _nearest(days, thresholds):
    """남은 날이 들어간 가장 가까운 알림 단계. 없으면 None."""
    hits = [t for t in thresholds if 0 <= days <= t]
    return min(hits) if hits else None


def send(sections):
    """sections: [(제목, [줄...])]. 비어 있는 섹션은 뺀다."""
    url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    if not WEBHOOK_RE.fullmatch(url):
        raise RuntimeError("DISCORD_WEBHOOK_URL이 Discord 웹훅 주소 형식이 아님")
    body = []
    for title, lines in sections:
        if lines:
            body += [title, *lines, ""]
    chunk = ""
    for line in body:  # Discord 메시지는 2000자 제한
        if len(chunk) + len(line) + 1 > 1900:
            _post(url, chunk)
            chunk = ""
        chunk += line + "\n"
    if chunk.strip():
        _post(url, chunk)


def _post(url, content):
    # 공지 본문에 @everyone 같은 게 있어도 아무도 멘션되지 않게 막는다.
    post_json(url, {"content": content, "allowed_mentions": {"parse": []}})
