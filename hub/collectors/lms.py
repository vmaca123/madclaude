"""중부대 LMS(Canvas 기반, ccanvas.joongbu.ac.kr)에서 마감과 과목 공지를 가져온다.

CANVAS_TOKEN(개인 액세스 토큰)이 있으면 API로 제출 여부와 과목 공지까지 가져오고,
없고 CANVAS_ICS_URL(캘린더 피드 주소)만 있으면 마감 일정만 가져온다.
어느 쪽이든 GET 요청만 보낸다. 토큰과 피드 주소는 로그나 파일에 남기지 않는다.
"""
import json
import os
import re
import urllib.parse
from datetime import datetime, timedelta

from .. import ics
from ..common import KST, fetch, now, summarize_html

BASE = os.environ.get("CANVAS_BASE", "https://ccanvas.joongbu.ac.kr").rstrip("/")
LOOKBACK_DAYS = 120  # 한 학기(약 16주)를 덮어서, 학기 초에 놓친 과제까지 가져온다.


def _next_link(link_header):
    m = re.search(r'<([^>]+)>;\s*rel="next"', link_header or "")
    return m.group(1) if m else None


def _api(path, params, token):
    url = f"{BASE}/api/v1/{path}?{urllib.parse.urlencode(params, doseq=True)}"
    results = []
    while url:
        if not url.startswith(BASE + "/"):
            raise RuntimeError("Canvas가 다른 호스트로 페이지를 넘김: 토큰을 보내지 않고 중단")
        body, headers = fetch(url, {"Authorization": f"Bearer {token}"})
        results += json.loads(body)
        url = _next_link(headers.get("Link"))
    return results


def _kst(value):
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(KST).isoformat()


def _absolute(url):
    return BASE + url if url and url.startswith("/") else (url or "")


def _from_api(token):
    today = now()
    courses = _api("courses", {"enrollment_state": "active", "per_page": 50}, token)
    names = {c["id"]: c.get("name", "") for c in courses if isinstance(c, dict) and "id" in c}

    planner = _api("planner/items", {
        "start_date": (today - timedelta(days=LOOKBACK_DAYS)).date().isoformat(),
        "end_date": (today + timedelta(days=120)).date().isoformat(),
        "per_page": 100,
    }, token)
    items = []
    for p in planner:
        kind = p.get("plannable_type", "")
        if kind == "announcement":
            continue  # 공지는 아래 announcements API로 따로 가져온다.
        plannable = p.get("plannable") or {}
        sub = p.get("submissions") if isinstance(p.get("submissions"), dict) else {}
        items.append({
            "id": f"{kind}:{p.get('plannable_id')}",
            "course": names.get(p.get("course_id"), p.get("context_name", "")),
            "type": kind,
            "title": plannable.get("title") or plannable.get("name", ""),
            "due": _kst(plannable.get("due_at") or p.get("plannable_date")),
            # LearningX 동영상([C] 항목)은 보면 제출 없이 바로 채점된다. 채점·면제도 끝난 것으로 본다.
            "submitted": bool(sub.get("submitted") or sub.get("graded") or sub.get("excused")) if sub else None,
            "missing": bool(sub.get("missing")) if sub else None,
            "url": _absolute(p.get("html_url")),
        })

    announcements = []
    if names:
        raw = _api("announcements", {
            "context_codes[]": [f"course_{cid}" for cid in names],
            "start_date": (today - timedelta(days=30)).date().isoformat(),
            "end_date": (today + timedelta(days=1)).date().isoformat(),
            "per_page": 50,
        }, token)
        for a in raw:
            cid = int(str(a.get("context_code", "course_0")).split("_")[-1])
            announcements.append({
                "id": f"announcement:{a.get('id')}",
                "course": names.get(cid, ""),
                "title": a.get("title", ""),
                "body": summarize_html(a.get("message"), limit=300),
                "posted": _kst(a.get("posted_at")),
                "url": _absolute(a.get("html_url")),
            })
    # 받은 메시지: 최근 50개만. 다른 사람이 쓴 글이라 본문은 두지 않고 상대·제목·읽음 여부만 둔다.
    body, _ = fetch(f"{BASE}/api/v1/conversations?per_page=50", {"Authorization": f"Bearer {token}"})
    messages = []
    for c in json.loads(body):
        audience = set(c.get("audience") or [])
        messages.append({
            "id": f"conversation:{c.get('id')}",
            "course": c.get("context_name", ""),
            "from": ", ".join(p.get("name", "") for p in c.get("participants") or [] if p.get("id") in audience),
            "subject": c.get("subject") or "(제목 없음)",
            "at": _kst(c.get("last_message_at")),
            "unread": c.get("workflow_state") == "unread",
            "url": f"{BASE}/conversations",
        })
    return {"mode": "api", "courses": sorted(names.values()), "items": items,
            "announcements": announcements, "messages": messages}


def _from_ics(feed_url):
    body, _ = fetch(feed_url)
    items = []
    for ev in ics.parse(body.decode("utf-8", "replace")):
        uid = ev.get("UID", "")
        summary = ev.get("SUMMARY", "")
        m = re.match(r"(.*\S)\s*\[([^\]]+)\]$", summary)  # Canvas 피드 제목은 "제목 [과목명]"
        title, course = (m.group(1), m.group(2)) if m else (summary, "")
        items.append({
            "id": uid,
            "course": course,
            "type": "assignment" if "assignment" in uid else "event",
            "title": title,
            "due": ev.get("DTSTART"),
            "submitted": None,  # 피드에는 제출 여부가 없다.
            "missing": None,
            "url": ev.get("URL", ""),
        })
    return {"mode": "ics", "courses": sorted({i["course"] for i in items if i["course"]}),
            "items": items, "announcements": [], "messages": []}


def collect():
    """설정이 없으면 None."""
    token = os.environ.get("CANVAS_TOKEN", "").strip()
    feed = os.environ.get("CANVAS_ICS_URL", "").strip()
    if token:
        return _from_api(token)
    if feed:
        return _from_ics(feed)
    return None


def check():
    """토큰이 맞는지 확인용: 본인 이름과 수강 과목 수만 출력한다."""
    token = os.environ.get("CANVAS_TOKEN", "").strip()
    if not token:
        return "CANVAS_TOKEN이 없어요. .env에 넣었는지 확인하세요."
    body, _ = fetch(f"{BASE}/api/v1/users/self", {"Authorization": f"Bearer {token}"})
    me = json.loads(body)
    courses = _api("courses", {"enrollment_state": "active", "per_page": 50}, token)
    return f"연결 OK: {me.get('name', '?')} · 수강 중인 과목 {len(courses)}개"
