"""모은 데이터로 오늘의 학교 브리핑(마크다운)을 만든다. 사람과 Claude가 같이 읽는 파일이다."""
from datetime import date, datetime, timedelta

WEEKDAYS = "월화수목금토일"
SKIP_TITLES = ("수업 일수",)  # 브리핑에 띄울 필요 없는 학사일정


def _link_text(text):
    # 제목에 [ ]가 있으면 마크다운 링크가 깨진다.
    return text.replace("[", "\\[").replace("]", "\\]")


def day_label(d):
    return f"{d.month}/{d.day}({WEEKDAYS[d.weekday()]})"


def dday(days):
    if days == 0:
        return "D-day"
    return f"D-{days}" if days > 0 else f"D+{-days}"


def upcoming_deadlines(lms, now, horizon=14):
    """아직 안 지난 미제출 마감을 (마감시각, 남은 날, 항목)으로, 가까운 것부터."""
    rows = []
    for item in (lms or {}).get("items", []):
        if not item.get("due") or item.get("submitted"):
            continue
        due = datetime.fromisoformat(item["due"])
        days = (due.date() - now.date()).days
        if due >= now and days <= horizon:
            rows.append((due, days, item))
    return sorted(rows, key=lambda r: r[0])


def overdue(lms, now):
    """마감이 지났는데 안 낸 것 전부(수집 범위인 한 학기 안). 최근 것부터.

    제출 여부를 아는 API 모드만 본다(submitted가 False). 피드 모드는 None이라 빠진다.
    """
    rows = []
    for item in (lms or {}).get("items", []):
        if not item.get("due") or item.get("submitted") is not False:
            continue
        due = datetime.fromisoformat(item["due"])
        if due < now:
            rows.append((due, (due.date() - now.date()).days, item))
    return sorted(rows, key=lambda r: r[0], reverse=True)


def _deadline_line(due, days, item, flag=""):
    course = f"{item['course']} · " if item.get("course") else ""
    link = f" [열기]({item['url']})" if item.get("url") else ""
    return f"- **{dday(days)}** {day_label(due.date())} {due:%H:%M} · {course}{item['title']}{flag}{link}"


def upcoming_events(calendar, today, horizon=30):
    rows = []
    for e in calendar:
        if e["title"].startswith(SKIP_TITLES):
            continue
        start, end = date.fromisoformat(e["start"]), date.fromisoformat(e["end"])
        if end >= today and start <= today + timedelta(days=horizon):
            rows.append((start, end, e))
    return rows


def build(calendar, notices, lms, now, rule_changes=()):
    today = now.date()
    out = [f"# 학교 브리핑 · {today.isoformat()} ({WEEKDAYS[today.weekday()]})", ""]
    if rule_changes:
        out += ["## 학교 규정·안내가 바뀌었어요", "", *(f"- {t} (data/rules)" for t in rule_changes), ""]

    out += ["## 마감 (앞으로 14일, 미제출)", ""]
    if lms is None:
        out.append("- LMS가 아직 연결되지 않았어요. README의 'LMS 연결'을 보고 토큰이나 피드 주소를 넣으세요.")
    else:
        rows = upcoming_deadlines(lms, now)
        out += [_deadline_line(*row) for row in rows]
        if not rows:
            out.append("- 14일 안에 남은 마감이 없어요.")
        if lms.get("mode") == "ics":
            out.append("- (피드 모드라 제출 여부는 몰라요. 이미 낸 것도 보일 수 있어요.)")
    out.append("")

    late = overdue(lms, now)
    if late:
        out += ["## 놓친 것 (마감 지남, 아직 안 냄 · 최근 것부터)", ""]
        out.append("- 늦게라도 낼 수 있는지 과제 화면이나 과목 공지에서 확인하세요.")
        for due, days, item in late:
            # LMS가 missing으로 표시한 것만 '미제출'로 단정한다. 나머지는 출석·현장 제출일 수 있다.
            flag = " **(미제출)**" if item.get("missing") else " (제출 방식 확인)"
            out.append(_deadline_line(due, days, item, flag))
        out.append("")

    week_ago = (now - timedelta(days=7)).isoformat()
    msgs = [m for m in (lms or {}).get("messages", []) if m["unread"] or (m.get("at") or "") >= week_ago]
    if msgs:
        unread = sum(m["unread"] for m in msgs)
        out += [f"## LMS 메시지 (안 읽음 {unread}개, 최근 7일)", "", f"- [받은 메시지함 열기]({msgs[0]['url']})"]
        for m in msgs:
            flag = " **(안 읽음)**" if m["unread"] else ""
            course = f"[{m['course']}] " if m.get("course") else ""
            out.append(f"- {(m.get('at') or '')[5:10].replace('-', '/')} {course}{m['from']} · {m['subject']}{flag}")
        out.append("")

    out += ["## 학사일정 (앞으로 30일)", ""]
    rows = upcoming_events(calendar, today)
    for start, end, e in rows:
        span = day_label(start) if start == end else f"{day_label(start)} ~ {day_label(end)}"
        note = " (진행 중)" if start <= today <= end and start != end else ""
        out.append(f"- {span} · {e['title']}{note}")
    if not rows:
        out.append("- 30일 안에 학사일정이 없어요.")
    out.append("")

    out += ["## 최근 공지 (7일)", ""]
    since = (today - timedelta(days=7)).isoformat()
    recent = [n for n in notices if n.get("date", "") >= since]
    for board in dict.fromkeys(n["board"] for n in recent):
        out.append(f"### {board}")
        for n in (n for n in recent if n["board"] == board):
            writer = f"[{n['writer']}] " if n.get("writer") else ""
            out.append(f"- {n['date'][5:].replace('-', '/')} {writer}[{_link_text(n['title'])}]({n['url']})")
        out.append("")
    lms_recent = [a for a in (lms or {}).get("announcements", []) if (a.get("posted") or "") >= since]
    if lms_recent:
        out.append("### LMS 과목 공지")
        for a in sorted(lms_recent, key=lambda a: a["posted"], reverse=True):
            out.append(f"- {a['posted'][5:10].replace('-', '/')} [{a['course']}] [{_link_text(a['title'])}]({a['url']})")
        out.append("")
    if not recent and not lms_recent:
        out += ["- 7일 안에 올라온 공지가 없어요.", ""]

    return "\n".join(out).rstrip() + "\n"
