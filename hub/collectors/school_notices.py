"""학교·학과 공지 게시판(로그인 불필요)의 첫 페이지를 가져온다."""
import html
import re
import sys

from ..common import fetch, summarize_html

BASE = "https://www.joongbu.ac.kr"
BOARDS = {
    "학사공지": "/board.es?mid=a10301000000&bid=0007",
    "장학공지": "/board.es?mid=a10302000000&bid=0008",
    "비교과공지": "/board.es?mid=a10303000000&bid=0009",
    "정보보호학전공": "/board.es?mid=f50501000000&bid=0180",
}
LINK_RE = re.compile(
    r'<a href="([^"]*act=view[^"]*list_no=(\d+)[^"]*)"\s+onclick="goView[^"]*"\s+title="([^"]*)"')
WRITER_RE = re.compile(r'aria-title="(?:작성부서|작성자)">([^<]*)<')
DATE_RE = re.compile(r">\s*(20\d\d)/(\d\d)/(\d\d)\s*<")
BODY_RE = re.compile(r'<div class="tb_contents">(.*?)</div>\s*</div>\s*<p class="BtnArea"', re.S)


def parse(page, board):
    matches = list(LINK_RE.finditer(page))
    notices = []
    for i, m in enumerate(matches):
        # 제목 링크 뒤, 다음 글 링크 전까지가 한 줄(작성부서·등록일)이다.
        row = page[m.end(): matches[i + 1].start() if i + 1 < len(matches) else m.end() + 3000]
        writer = WRITER_RE.search(row)
        posted = DATE_RE.search(row)
        path = re.sub(r"&(tag|nPage)=[^&]*", "", html.unescape(m.group(1)))
        notices.append({
            "id": f"{board}:{m.group(2)}",
            "board": board,
            "title": html.unescape(m.group(3)).strip(),
            "writer": writer.group(1).strip() if writer else "",
            "date": "-".join(posted.groups()) if posted else "",
            "url": BASE + path,
        })
    return notices


def fetch_summary(notice, limit=200):
    """공지 본문 앞부분 요약. 가져오지 못하면 빈 문자열."""
    try:
        body, _ = fetch(notice["url"])
    except Exception:
        return ""
    m = BODY_RE.search(body.decode("utf-8", "replace"))
    text = summarize_html(m.group(1) if m else "", limit=limit + len(notice["title"]))
    if text.startswith(notice["title"]):  # 본문 첫 줄에 제목을 다시 쓰는 글이 많다.
        text = text[len(notice["title"]):].lstrip()
    # 본문 없이 첨부파일만 있는 글: "파일.pdf (240KB / 다운로드:39회 / 미리보기:22회) 다운로드 미리보기"
    text = re.sub(r"\s*\([\d.]+\s*[KMG]?B / 다운로드:\d+회 / 미리보기:\d+회\)\s*다운로드\s*미리보기", "", text)
    return text[:limit].rstrip() + ("…" if len(text) > limit else "")


def collect():
    notices = []
    for board, path in BOARDS.items():
        try:
            body, _ = fetch(BASE + path)
        except Exception as e:  # 게시판 하나가 죽어도 나머지는 가져온다.
            print(f"[경고] {board} 게시판을 못 가져옴: {e}", file=sys.stderr)
            continue
        notices += parse(body.decode("utf-8", "replace"), board)
    return notices
