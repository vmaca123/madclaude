"""iCalendar(.ics) 읽기·쓰기. Canvas 캘린더 피드를 읽고, 모은 일정을 하나의 .ics로 내보낸다."""
import re
from datetime import date, datetime, timedelta, timezone

from .common import KST


def _unescape(value):
    return (value.replace("\\n", "\n").replace("\\N", "\n")
            .replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\"))


def _escape(value):
    return (value.replace("\\", "\\\\").replace(";", "\\;")
            .replace(",", "\\,").replace("\n", "\\n"))


def _to_iso(params, value):
    """DTSTART 값 → KST ISO 문자열. 날짜만 있으면 그날 23:59로 본다."""
    if "VALUE=DATE" in params or re.fullmatch(r"\d{8}", value):
        d = datetime.strptime(value[:8], "%Y%m%d")
        return d.replace(hour=23, minute=59, tzinfo=KST).isoformat()
    dt = datetime.strptime(value[:15], "%Y%m%dT%H%M%S")
    if value.endswith("Z"):
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.replace(tzinfo=KST)  # TZID가 붙어도 이 학교 피드는 서울 시간이다.
    return dt.astimezone(KST).isoformat()


def parse(text):
    """VEVENT 목록을 {키: 값} dict로 돌려준다. DTSTART/DTEND는 KST ISO로 바꾼다."""
    unfolded = re.sub(r"\r?\n[ \t]", "", text)
    events, current = [], None
    for line in unfolded.splitlines():
        if line == "BEGIN:VEVENT":
            current = {}
        elif line == "END:VEVENT" and current is not None:
            events.append(current)
            current = None
        elif current is not None and ":" in line:
            head, value = line.split(":", 1)
            key, _, params = head.partition(";")
            if key in ("DTSTART", "DTEND"):
                current[key] = _to_iso(params, value)
            else:
                current[key] = _unescape(value)
    return events


def build(calendar_events, lms_items):
    """학사일정(종일)과 LMS 마감(시각)을 하나의 캘린더로 만든다.

    DTSTAMP를 실행 시각 대신 일정 날짜로 고정해서, 내용이 같으면 파일도 같게 한다
    (GitHub Actions가 매시간 의미 없는 커밋을 만들지 않도록).
    """
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//personal-hub//jbu-hub//KO",
             "CALSCALE:GREGORIAN", "X-WR-CALNAME:중부대 학교 일정", "X-WR-TIMEZONE:Asia/Seoul"]
    for e in calendar_events:
        end = date.fromisoformat(e["end"]) + timedelta(days=1)  # 종일 일정의 DTEND는 다음 날
        stamp = e["start"].replace("-", "") + "T000000Z"
        lines += ["BEGIN:VEVENT", f"UID:jbu-cal-{e['id']}@hub", f"DTSTAMP:{stamp}",
                  f"DTSTART;VALUE=DATE:{e['start'].replace('-', '')}",
                  f"DTEND;VALUE=DATE:{end.strftime('%Y%m%d')}",
                  f"SUMMARY:{_escape('[학사] ' + e['title'])}", "END:VEVENT"]
    for item in lms_items:
        if not item.get("due"):
            continue
        due = datetime.fromisoformat(item["due"]).astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        title = f"[마감] {item['course']} · {item['title']}" if item.get("course") else f"[마감] {item['title']}"
        lines += ["BEGIN:VEVENT", f"UID:jbu-lms-{re.sub(r'[^A-Za-z0-9_-]', '-', item['id'])}@hub",
                  f"DTSTAMP:{due}", f"DTSTART:{due}", f"DTEND:{due}",
                  f"SUMMARY:{_escape(title)}"]
        if item.get("url"):
            lines.append(f"URL:{item['url']}")
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
