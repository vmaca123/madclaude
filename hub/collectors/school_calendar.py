"""중부대 학사일정 페이지(로그인 불필요)에서 이번 학기와 다음 학기 일정을 가져온다."""
import hashlib
import html
import re
from datetime import date

from ..common import fetch, now

URL = ("https://www.joongbu.ac.kr/scheduleList.es"
       "?mid=a10304030800&code_cd=SCHE001&year={year}&semester={semester}")
SOURCE_URL = "https://www.joongbu.ac.kr/scheduleList.es?mid=a10304030800&code_cd=SCHE001"
ROW_RE = re.compile(r"<tr>(.*?)</tr>", re.S)
TD_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.S)
DATE_RE = re.compile(r"(\d{1,2})/(\d{1,2})")


def semesters_around(today):
    """오늘 기준 이번 학기와 다음 학기의 (연도, 학기)."""
    if 3 <= today.month <= 8:
        return [(today.year, 1), (today.year, 2)]
    if today.month >= 9:
        return [(today.year, 2), (today.year + 1, 1)]
    return [(today.year - 1, 2), (today.year, 1)]


def _year_for(month, year, semester):
    # 2학기 페이지에 나오는 1~2월 일정은 다음 해다.
    return year + 1 if semester == 2 and month <= 2 else year


def _text(cell):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", cell))).strip()


def parse(page, year, semester):
    events = []
    for row in ROW_RE.findall(page):
        cells = [_text(c) for c in TD_RE.findall(row)]
        if len(cells) != 2 or not cells[1]:
            continue
        dates = DATE_RE.findall(cells[0])
        if not dates:
            continue
        (sm, sd), (em, ed) = [(int(m), int(d)) for m, d in (dates[0], dates[-1])]
        try:
            start = date(_year_for(sm, year, semester), sm, sd)
            end = date(_year_for(em, year, semester), em, ed)
        except ValueError:
            continue
        if end < start:  # 1학기 페이지에서 해를 넘기는 기간
            end = end.replace(year=end.year + 1)
        title = cells[1]
        uid = hashlib.sha1(f"{start}|{title}".encode()).hexdigest()[:12]
        events.append({"id": uid, "title": title, "start": start.isoformat(),
                       "end": end.isoformat(), "semester": f"{year}-{semester}"})
    return events


def collect():
    events = {}
    for year, semester in semesters_around(now().date()):
        body, _ = fetch(URL.format(year=year, semester=semester))
        for event in parse(body.decode("utf-8", "replace"), year, semester):
            events[event["id"]] = event  # 학기 경계 일정은 두 페이지에 다 나올 수 있다.
    return sorted(events.values(), key=lambda e: (e["start"], e["title"]))
