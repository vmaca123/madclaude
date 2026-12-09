"""모은 데이터로 폰·PC에서 볼 대시보드 한 장(out/site/index.html)을 만든다.

외부 라이브러리와 자바스크립트 없이 정적 HTML만 쓴다. 모든 글자는 html.escape를 거치고,
CSP로 스크립트와 외부 리소스를 막는다. 누가 볼 수 있는지는 Cloudflare Access가 정한다.
첫 화면은 5초 안에 '지금 할 1개'를 보여 주고, 나머지는 칸마다 3개만 펼친 채 접어 둔다.
"""
from datetime import timedelta
from html import escape

from .digest import SKIP_TITLES, day_label, dday, overdue, upcoming_deadlines, upcoming_events
from .notify import ACTION_WORDS

CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:"
ICON = ("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>"
        "<text y='.9em' font-size='90'>📌</text></svg>")
STYLE = """
:root{color-scheme:light dark;--bg:#fafaf9;--fg:#1c1917;--muted:#78716c;--card:#fff;--line:#e7e5e4;--link:#1d4ed8;--warn:#b45309}
@media (prefers-color-scheme:dark){:root{--bg:#1c1917;--fg:#f5f5f4;--muted:#a8a29e;--card:#292524;--line:#44403c;--link:#93c5fd;--warn:#fbbf24}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif}
header,main{max-width:640px;margin:0 auto;padding:0 16px}
main{padding-bottom:40px}
.status{color:var(--muted);font-size:13px;margin:12px 0}
.now{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.now p{margin:0}.label{color:var(--muted);font-size:13px}
.task{margin-top:6px!important;font-size:20px;font-weight:700;overflow-wrap:anywhere}
h2{font-size:15px;margin:24px 0 4px}
ul{list-style:none;margin:0;padding:0}
li{padding:8px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.d{font-weight:700;font-variant-numeric:tabular-nums;margin-right:6px}
.warn{color:var(--warn)}.meta{color:var(--muted);font-size:13px}
a{color:var(--link);text-decoration:none}
summary{cursor:pointer;color:var(--muted);font-size:14px;padding:8px 0}
""".strip()


def _a(url, text):
    if not str(url or "").startswith(("https://", "http://")):
        return escape(text)  # javascript: 같은 주소는 링크로 만들지 않는다.
    return f'<a href="{escape(url)}" target="_blank" rel="noopener noreferrer">{escape(text)}</a>'


def _section(title, rows, keep=3, empty=None, extra=""):
    if not rows and empty is None:
        return ""
    out = [f"<h2>{escape(title)}</h2>", extra, "<ul>"]
    out += [f"<li>{r}</li>" for r in rows[:keep]] or [f'<li class="meta">{escape(empty)}</li>']
    out.append("</ul>")
    if len(rows) > keep:
        out += [f"<details><summary>+{len(rows) - keep}개 더</summary><ul>",
                *(f"<li>{r}</li>" for r in rows[keep:]), "</ul></details>"]
    return "\n".join(out)


def _deadline(due, days, item, flag=""):
    course = f'<span class="meta">{escape(item.get("course", ""))}</span><br>' if item.get("course") else ""
    return (f'{course}<span class="d">{dday(days)}</span>{day_label(due.date())} {due:%H:%M} · '
            f'{_a(item.get("url"), item["title"].strip())}{flag}')


def pick_now(calendar, lms, now):
    """'지금 할 1개'를 규칙으로 고른다. (고른 이유, 할 일, 링크). 나중에 Claude 조언이 이 자리를 채운다."""
    soon = upcoming_deadlines(lms, now, horizon=2)
    if soon:
        _, days, item = soon[0]
        return "2일 안에 마감", f"{item['title'].strip()} 내기 ({dday(days)})", item.get("url")
    late = [r for r in overdue(lms, now) if r[2].get("missing")]
    if late:
        _, days, item = late[0]
        return "놓친 과제 중 가장 최근 것", f"{item['title'].strip()} — 지연 제출 되는지 확인", item.get("url")
    week = upcoming_deadlines(lms, now, horizon=7)
    if week:
        _, days, item = week[0]
        return "7일 안에 마감", f"{item['title'].strip()} 시작하기 ({dday(days)})", item.get("url")
    for start, _, e in upcoming_events(calendar, now.date(), horizon=14):
        if not e["title"].startswith(SKIP_TITLES) and any(w in e["title"] for w in ACTION_WORDS):
            return "14일 안 학사일정", f"{e['title']} ({day_label(start)}부터)", None
    unread = [m for m in (lms or {}).get("messages", []) if m["unread"]]
    if unread:
        return "안 읽은 메시지", f"{unread[0]['from']} · {unread[0]['subject']} 읽기", unread[0]["url"]
    return "", "지금 급한 건 없어요", None


def build(calendar, notices, lms, now, problems=()):
    today = now.date()
    lms_state = "LMS 미연결" if lms is None else f"과목 {len(lms.get('courses', []))}개"
    stop = f' · <span class="warn">멈춤: {escape(", ".join(problems))}</span>' if problems else ""
    reason, task, url = pick_now(calendar, lms, now)

    deadlines = [_deadline(*r) for r in upcoming_deadlines(lms, now)]
    late = [_deadline(due, days, item, ' <span class="warn">(미제출)</span>' if item.get("missing")
                      else ' <span class="meta">(제출 방식 확인)</span>') for due, days, item in overdue(lms, now)]
    messages = (lms or {}).get("messages", [])
    unread = [f'<span class="meta">{escape((m.get("at") or "")[5:10].replace("-", "/"))} · {escape(m["course"])}</span><br>'
              f'{escape(m["from"])} · {escape(m["subject"])}' for m in messages if m["unread"]]
    inbox = f'<p class="meta">{_a(messages[0]["url"], "받은 메시지함 열기")}</p>' if messages else ""
    since = (today - timedelta(days=7)).isoformat()
    news = [(n["date"], f'<span class="meta">{n["date"][5:].replace("-", "/")} · {escape(n["board"])}</span><br>'
                        f'{_a(n["url"], n["title"])}') for n in notices if n.get("date", "") >= since]
    news += [((a.get("posted") or "")[:10],
              f'<span class="meta">{escape((a.get("posted") or "")[5:10].replace("-", "/"))} · {escape(a["course"])}</span><br>'
              f'{_a(a["url"], a["title"].strip())}')
             for a in (lms or {}).get("announcements", []) if (a.get("posted") or "") >= since]
    events = [f'{day_label(s)}{"" if s == e else " ~ " + day_label(e)} · {escape(ev["title"])}'
              for s, e, ev in upcoming_events(calendar, today) if not ev["title"].startswith(SKIP_TITLES)]

    body = [
        f'<header><p class="status">{now:%m/%d %H:%M} 수집 · {lms_state}{stop}</p></header>',
        "<main>",
        '<section class="now">',
        f'<p class="label">지금 할 1개{" · " + escape(reason) if reason else ""}</p>',
        f'<p class="task">{_a(url, task) if url else escape(task)}</p>',
        "</section>",
        _section("마감 (14일)", deadlines, empty="14일 안에 남은 마감이 없어요"),
        _section("놓친 과제 (마감 지남)", late),
        _section(f"안 읽은 메시지 {len(unread)}개", unread, extra=inbox),
        _section("새 공지 (7일)", [h for _, h in sorted(news, key=lambda x: x[0], reverse=True)],
                 empty="7일 안에 올라온 공지가 없어요"),
        _section("학사일정 (30일)", events, keep=2),
        "</main>",
        # Cloudflare Access 로그아웃(다른 이메일로 다시 들어갈 때). cloud/src/render.js의 foot과 같다.
        '<footer class="meta" style="max-width:720px;margin:0 auto;padding:14px 16px 24px">'
        '<a href="/cdn-cgi/access/logout">로그아웃</a> · 다른 이메일로 들어가려면 로그아웃 후 다시 열기</footer>',
    ]
    head = [
        "<!doctype html>", '<html lang="ko">', "<head>", '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f'<meta http-equiv="Content-Security-Policy" content="{CSP}">',
        '<meta name="referrer" content="no-referrer">',  # 링크를 눌러도 대시보드 주소가 학교 쪽에 남지 않게
        '<meta name="robots" content="noindex, nofollow">',
        f'<link rel="icon" href="{escape(ICON)}">',
        "<title>오늘 · 허브</title>", f"<style>{STYLE}</style>", "</head>", "<body>",
    ]
    return "\n".join(head + [b for b in body if b] + ["</body>", "</html>"]) + "\n"
