"""학교 홈페이지의 학사 규정·생활 안내 페이지(로그인 불필요)를 본문만 떼어 data/rules에 보관한다.

하루에 한 번만 다시 읽고, 본문이 바뀐 페이지는 index.json에 바뀐 날짜를 남긴다.
"""
import hashlib
import html
import json
import re
import sys

from ..common import DATA, fetch, now, write_text

BASE = "https://www.joongbu.ac.kr/menu.es?mid="
DIR = DATA / "rules"
PAGES = {  # 파일 이름: (mid, 제목)
    "입학에서졸업까지": ("a10305010000", "입학에서 졸업까지(출석·시험·성적 요약)"),
    "등록": ("a10305020000", "등록"),
    "수강신청": ("a10305030100", "수강신청(재수강·학점 제한)"),
    "시험": ("a10305040100", "시험(응시 자격·부정행위)"),
    "성적": ("a10305040200", "성적(평가·학사경고)"),
    "학적변동": ("a10305050000", "학적변동(휴학·복학·자퇴)"),
    "복수부전공전과": ("a10305060100", "복수(부)전공·전과"),
    "교육과정": ("a10305070000", "교육과정"),
    "졸업": ("a10305080100", "졸업"),
    "특별프로그램": ("a10305090100", "특별프로그램"),
    "장학제도": ("a10305110100", "장학제도"),
    "학자금대출": ("a10305120000", "인터넷 학자금대출"),
    "자격증": ("a10305140100", "각종 자격증 안내"),
    "학생증": ("a10305150100", "학생증 발급"),
    "강의평가": ("a10305160000", "강의평가 및 공개제도"),
    "학사FAQ": ("a10309000000", "학사 FAQ"),
    "교환학생": ("a10306000000", "교환학생·단기 해외연수"),
    "증명서발급": ("a10307010000", "증명서 발급"),
    "예비군": ("a10311010100", "예비군 안내"),
    "병무행정": ("a10311020100", "병무행정 안내"),
    "대학생활안내": ("a10411000000", "2026 대학생활안내"),
    "학생생활관": ("a10403010000", "학생생활관·편의시설(충청)"),
    "보건진료소": ("a10403060000", "보건진료소"),
    "2차인증OTP": ("a10409100000", "통합로그인 2차 인증(OTP)"),
}
START_RE = re.compile(r'<section[^>]+id="content_detail"[^>]*>')  # 메뉴·공유 버튼을 뺀 본문 영역
END_MARKS = ("콘텐츠 정보책임자", "이 페이지에서 제공하는 정보에 대하여")


def page_text(raw):
    """페이지에서 본문만 떼어 줄바꿈을 살린 글로 만든다. 표는 칸을 ' | '로 잇는다."""
    m = START_RE.search(raw)
    body = raw[m.end():] if m else raw
    body = re.sub(r"<(script|style)\b.*?</\1>", " ", body, flags=re.S | re.I)
    body = re.sub(r"</t[dh]>", " | ", body, flags=re.I)
    body = re.sub(r"<br\s*/?>|</(?:p|li|tr|h\d|div|dt|dd)>", "\n", body, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", body)).replace("\xa0", " ")
    for mark in END_MARKS:
        if mark in text:
            text = text[:text.index(mark)]
    lines = [re.sub(r"[ \t]+", " ", line).strip(" |") for line in text.splitlines()]
    return "\n".join(line for line in lines if line).strip()


def collect(force=False):
    """하루 한 번 모든 페이지를 확인한다. 이번에 바뀐 페이지 제목 목록을 돌려준다(첫 수집은 제외)."""
    index_path = DIR / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    today = now().date().isoformat()
    if not force and index.get("_checked") == today:
        return []
    changed = []
    for slug, (mid, title) in PAGES.items():
        try:
            raw, _ = fetch(BASE + mid)
        except Exception as e:
            print(f"[경고] 학교 안내 '{title}'를 못 가져옴: {e}", file=sys.stderr)
            continue
        text = page_text(raw.decode("utf-8", "replace"))
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
        old = index.get(slug, {})
        if old.get("hash") != digest:
            if old:
                changed.append(title)
            index[slug] = {"title": title, "url": BASE + mid, "hash": digest,
                           "changed": today if old else old.get("changed", today)}
            write_text(DIR / f"{slug}.md", f"# {title}\n\n출처: {BASE + mid}\n\n{text}\n")
    index["_checked"] = today
    write_text(index_path, json.dumps(index, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    return changed
