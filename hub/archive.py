"""LMS 메시지를 본문까지 보관한다(data/private/messages). 비공개 저장소와 클라우드 대시보드(cloudsync)에도 올라간다.

대화마다 마지막 메시지 시각이 바뀐 것만 다시 받아 온다. 받은편지함·보낸편지함·보관함을 모두 본다.
대화를 열 때 auto_mark_as_read=false를 넘겨서, 보관 때문에 LMS에서 '읽음'으로 바뀌지 않게 한다.
사람이 읽기 쉽게 data/private/messages.md도 함께 쓴다.
"""
import html
import json
import os
import re

from .collectors.lms import BASE, _api, _kst
from .common import DATA, fetch, write_text

DIR = DATA / "private" / "messages"


def _text(body):
    """메시지 HTML을 줄바꿈을 살린 글로."""
    s = re.sub(r"<(script|style)\b.*?</\1>", "", body or "", flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>|</p>|</div>|</li>", "\n", s, flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s)).replace("\xa0", " ")
    return re.sub(r"\n{3,}", "\n\n", "\n".join(line.rstrip() for line in s.splitlines())).strip()


def update():
    """바뀐 대화만 받아 와 보관한다. (전체 대화 수, 새로 받은 수). 토큰이 없으면 None."""
    token = os.environ.get("CANVAS_TOKEN", "").strip()
    if not token:
        return None
    headers = {"Authorization": f"Bearer {token}"}
    me = json.loads(fetch(f"{BASE}/api/v1/users/self", headers)[0])["id"]
    convs = {}
    for scope in ("inbox", "sent", "archived"):
        for c in _api("conversations", {"scope": scope, "per_page": 50}, token):
            convs[c["id"]] = c

    DIR.mkdir(parents=True, exist_ok=True)
    index_path = DIR / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    fetched = 0
    for cid, c in convs.items():
        if index.get(str(cid)) == c.get("last_message_at") and (DIR / f"{cid}.json").exists():
            continue
        body, _ = fetch(f"{BASE}/api/v1/conversations/{cid}?auto_mark_as_read=false", headers)
        d = json.loads(body)
        names = {p["id"]: p.get("name", "") for p in d.get("participants") or []}
        record = {
            "id": cid,
            "subject": d.get("subject") or "(제목 없음)",
            "course": d.get("context_name") or "",
            "participants": [n for pid, n in names.items() if pid != me],
            "last_message_at": _kst(d.get("last_message_at")),
            "messages": [{
                "at": _kst(m.get("created_at")),
                "from": "나" if m.get("author_id") == me else names.get(m.get("author_id"), "?"),
                "body": _text(m.get("body")),
                "attachments": [a.get("display_name", "") for a in m.get("attachments") or []],
            } for m in sorted(d.get("messages") or [], key=lambda m: m.get("created_at") or "")],
        }
        write_text(DIR / f"{cid}.json", json.dumps(record, ensure_ascii=False, indent=2) + "\n")
        index[str(cid)] = c.get("last_message_at")
        fetched += 1
    write_text(index_path, json.dumps(index, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    _write_markdown()
    return len(convs), fetched


def _write_markdown():
    records = [json.loads(p.read_text(encoding="utf-8")) for p in DIR.glob("*.json") if p.name != "index.json"]
    out = ["# LMS 메시지 보관함", "", "PC에만 있는 파일. 최근 대화부터.", ""]
    for r in sorted(records, key=lambda r: r.get("last_message_at") or "", reverse=True):
        who = ", ".join(r["participants"]) or "-"
        out += [f"## {r['subject']}", f"{r['course'] or '과목 없음'} · 상대: {who}", ""]
        for m in r["messages"]:
            files = f" (첨부: {', '.join(m['attachments'])})" if m["attachments"] else ""
            body = m["body"].replace("\n", "\n  ")
            out.append(f"- **{(m['at'] or '')[:16].replace('T', ' ')} {m['from']}**{files}: {body}")
        out.append("")
    write_text(DATA / "private" / "messages.md", "\n".join(out).rstrip() + "\n")
