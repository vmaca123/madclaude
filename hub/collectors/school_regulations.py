"""학교 규정집(rule.joongbu.ac.kr, 로그인 불필요)에서 학생에게 필요한 규정 원문을 data/rules/규정에 보관한다.

목록에는 규정마다 개정 이력 번호(SEQ_HISTORY)가 붙어 있어서, 번호가 바뀐 규정(개정된 규정)만 본문을 다시 받는다.
하루에 한 번만 목록을 확인한다.
"""
import http.cookiejar
import html
import json
import re
import sys
import urllib.request

from ..common import DATA, USER_AGENT, now, write_text
from .school_rules import page_text

BASE = "https://rule.joongbu.ac.kr/lmxsrv/"
DIR = DATA / "rules" / "규정"
# (규정 묶음, 분류 번호): (분류 이름, 담을 규정을 고르는 함수). 묶음 1은 규정, 2는 지침이다.
NOT_STUDENT = r"전문상담교사|평생교육|외국인|대학원|교원|교수-자녀|발전기금|사업비|한국어|JA|명예박사|위원회"
CATEGORIES = {
    (1, 4): ("학칙", lambda t: t == "중부대학교 학칙"),
    (1, 8): ("교무·학사", lambda t: not re.search(NOT_STUDENT, t)),
    (1, 9): ("학생", lambda t: True),
    (1, 13): ("부속기관", lambda t: re.search(r"학생생활관|학생상담|교수학습|도서관|전산정보", t)),
    (2, 2): ("지침", lambda t: not re.search(NOT_STUDENT, t)),  # 공결 기준은 '성적평가 운영 및 관리에 관한 지침'에 있다.
}
ITEM_RE = re.compile(r"onClickLawListItem\(\s*'0'\s*,\s*'(\d+)'\s*,\s*'(\d+)'.*?title=\"([^\"]*)\"", re.S)


def _opener():
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    op.addheaders = [("User-Agent", USER_AGENT), ("X-Requested-With", "XMLHttpRequest")]
    return op


def _get(op, path):
    with op.open(BASE + path, timeout=30) as resp:
        return resp.read().decode("utf-8", "replace")


def listing(op):
    """[(규정 번호, 이력 번호, 제목, 분류)]. 목록은 한 쪽에 10개씩이라 빈 쪽이 나올 때까지 넘긴다."""
    found = []
    for (group, seq), (category, wanted) in CATEGORIES.items():
        seen = set()
        for page in range(1, 30):
            body = _get(op, f"law/lawListManager_areaC.do?SEQ={seq}&PAGE_MODE=1&LAWGROUP={group}&TREE_MODE=0&PAGE={page}")
            new = [(s, h, html.unescape(t).strip()) for s, h, t in ITEM_RE.findall(body) if s not in seen]
            if not new:
                break
            for s, h, t in new:
                seen.add(s)
                if wanted(t):
                    found.append((s, h, t, category))
    return found


def collect(force=False):
    """하루 한 번 목록을 확인하고 새로 생기거나 개정된 규정의 본문을 받는다. 이번에 바뀐 규정 제목 목록."""
    index_path = DIR / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    today = now().date().isoformat()
    if not force and index.get("_checked") == today:
        return []
    op = _opener()
    _get(op, "main/main.do")  # 세션 쿠키를 받아 둔다.
    changed = []
    for seq, history, title, category in listing(op):
        old = index.get(seq, {})
        if old.get("history") == history and (DIR / old.get("file", "-")).exists():
            continue
        try:
            text = page_text(_get(op, f"law/lawFullContent.do?SEQ={seq}&SEQ_HISTORY={history}"))
        except Exception as e:
            print(f"[경고] 규정 '{title}'을 못 가져옴: {e}", file=sys.stderr)
            continue
        name = re.sub(r'[\\/:*?"<>|]', "_", title) + ".md"
        url = f"{BASE}law/lawDetail_areaC.do?SEQ={seq}&SEQ_HISTORY={history}&PAGE_MODE=1&LAWGROUP=1&TREE_MODE=0"
        write_text(DIR / name, f"# {title}\n\n분류: {category} · 출처: {url}\n\n{text}\n")
        if old:
            changed.append(title)
        index[seq] = {"title": title, "category": category, "history": history, "file": name,
                      "changed": today if old else old.get("changed", today)}
    index["_checked"] = today
    write_text(index_path, json.dumps(index, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    return changed
