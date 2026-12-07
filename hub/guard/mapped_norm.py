"""원문 위치를 지키는 정규화(offset map).

우회 표기(전각·수학 숫자·원 숫자·제로폭 문자·결합 부호·자모 분해·한글 숫자·글자 사이 공백·한자 성씨)를
탐지용으로만 풀어 쓴 글(normalized)을 만들고, 그 글의 글자마다 원문의 어느 구간에서 왔는지(src)를 기록한다.
탐지기는 normalized에서 찾고, 가리기는 src로 되짚은 **원문 구간**에 한다. 그래서 멀쩡한 글은 한 글자도 안 바뀐다.

Layer 0 정규화기(korean_normalizer)는 결과 글만 돌려줘서 위치를 되짚을 수 없고, 공백·구분자를 고쳐
"12/06 23:59"를 "12/0623:59"로 바꾸는 일이 있었다(2026-12-01 평가). 이 모듈은 그 문제를 피하려고 따로 만들었다.
"""
from __future__ import annotations

import re
import unicodedata

# 지우는 글자: 제로폭·방향 제어·BOM·소프트 하이픈·변형 선택자
INVISIBLE = set("​‌‍‎‏⁠⁡⁢⁣⁤﻿­᠎︎️")
# 숫자처럼 쓰이는 글자 중 NFKC가 안 바꾸는 것
EXTRA_DIGITS = {"⓪": "0", "⓿": "0"}
KR_DIGIT = {"공": "0", "영": "0", "일": "1", "이": "2", "삼": "3", "사": "4", "오": "5", "육": "6", "륙": "6",
            "칠": "7", "팔": "8", "구": "9"}
# 흔한 성씨 한자(방어 쪽 표. 퍼저 표를 베끼지 않고 성씨 상위권을 따로 적음)
HANJA_SURNAME = {"金": "김", "李": "이", "朴": "박", "崔": "최", "鄭": "정", "姜": "강", "趙": "조", "尹": "윤", "張": "장",
                 "林": "임", "韓": "한", "吳": "오", "徐": "서", "申": "신", "權": "권", "黃": "황", "安": "안", "宋": "송",
                 "柳": "류", "全": "전", "洪": "홍", "高": "고", "文": "문", "梁": "양", "孫": "손", "裵": "배", "白": "백",
                 "許": "허", "劉": "유", "南": "남", "沈": "심", "盧": "노", "河": "하", "郭": "곽", "成": "성", "車": "차",
                 "具": "구", "禹": "우", "朱": "주", "任": "임", "羅": "나", "辛": "신", "閔": "민", "陳": "진", "池": "지"}

# 흔한 성씨 로마자(여권·명함 표기). "Park 서연"처럼 로마자 성 + 한글 이름일 때만 바꾼다.
ROMAN_SURNAME = {"Kim": "김", "Gim": "김", "Lee": "이", "Yi": "이", "Rhee": "이", "Park": "박", "Pak": "박", "Bak": "박",
                 "Choi": "최", "Choe": "최", "Jung": "정", "Jeong": "정", "Chung": "정", "Kang": "강", "Cho": "조", "Jo": "조",
                 "Yoon": "윤", "Yun": "윤", "Jang": "장", "Chang": "장", "Lim": "임", "Im": "임", "Han": "한", "Oh": "오",
                 "Seo": "서", "Suh": "서", "Shin": "신", "Sin": "신", "Kwon": "권", "Hwang": "황", "Ahn": "안", "An": "안",
                 "Song": "송", "Ryu": "류", "Yoo": "유", "Yu": "유", "Jeon": "전", "Hong": "홍", "Ko": "고", "Koh": "고",
                 "Moon": "문", "Mun": "문", "Yang": "양", "Son": "손", "Bae": "배", "Baek": "백", "Paik": "백", "Heo": "허",
                 "Nam": "남", "Shim": "심", "Noh": "노", "Roh": "노", "Ha": "하", "Kwak": "곽", "Sung": "성", "Seong": "성",
                 "Cha": "차", "Joo": "주", "Ju": "주", "Woo": "우", "Koo": "구", "Gu": "구", "Min": "민", "Jin": "진"}
ROMAN_RX = re.compile(r"(?<![A-Za-z])(" + "|".join(sorted(ROMAN_SURNAME, key=len, reverse=True)) + r")[ .]?(?=[가-힣])")

CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"
JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ",
        "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"]
JONG_IDX = {j: i for i, j in enumerate(JONG) if j}


class Mapped:
    """normalized 글과, 글자마다 원문 구간 [start, end)."""

    def __init__(self):
        self.chars: list[str] = []
        self.src: list[tuple[int, int]] = []

    def add(self, ch: str, start: int, end: int):
        for c in ch:
            self.chars.append(c)
            self.src.append((start, end))

    @property
    def text(self) -> str:
        return "".join(self.chars)

    def raw_span(self, start: int, end: int) -> tuple[int, int]:
        return self.src[start][0], self.src[end - 1][1]


def _rebuild(m: Mapped, keep: list[bool]) -> Mapped:
    out = Mapped()
    for c, s, k in zip(m.chars, m.src, keep):
        if k:
            out.chars.append(c)
            out.src.append(s)
    return out


def _pass_chars(text: str) -> Mapped:
    """글자 하나씩: 안 보이는 글자·결합 부호·그림 글자 지우기, NFKC(전각·수학 숫자·원 숫자), 한자 성씨."""
    m = Mapped()
    for i, c in enumerate(text):
        if c in INVISIBLE or unicodedata.combining(c):
            continue
        if unicodedata.category(c) == "So" and c not in EXTRA_DIGITS:  # 🔒📞 같은 그림 글자 끼워 넣기
            continue
        if 0xD800 <= ord(c) <= 0xDFFF:
            continue
        if c in EXTRA_DIGITS:
            m.add(EXTRA_DIGITS[c], i, i + 1)
        elif c in HANJA_SURNAME:
            m.add(HANJA_SURNAME[c], i, i + 1)
        elif "ㄱ" <= c <= "ㆎ" or "가" <= c <= "힣":
            m.add(c, i, i + 1)  # 한글은 NFKC에 맡기지 않는다(자모 합치기는 따로)
        else:
            n = unicodedata.normalize("NFKC", c)
            m.add(n if n.strip() or c.isspace() else c, i, i + 1)
    return m


def _pass_jamo(m: Mapped) -> Mapped:
    """호환 자모 줄(ㅂㅏㄱㅅㅓ...)을 음절로 합친다. 초성+중성(+종성) 순서만 합친다."""
    out = Mapped()
    cs, i, n = m.chars, 0, len(m.chars)
    while i < n:
        c = cs[i]
        if c in CHO and i + 1 < n and cs[i + 1] in JUNG:
            code = 0xAC00 + (CHO.index(c) * 21 + JUNG.index(cs[i + 1])) * 28
            end = i + 2
            # 종성: 다음 글자가 종성이 될 수 있고, 그 다음이 중성이 아니면(다음 음절의 초성이 아니면)
            if end < n and cs[end] in JONG_IDX and not (end + 1 < n and cs[end + 1] in JUNG):
                code += JONG_IDX[cs[end]]
                end += 1
            out.add(chr(code), m.src[i][0], m.src[end - 1][1])
            i = end
        else:
            out.chars.append(c)
            out.src.append(m.src[i])
            i += 1
    return out


SPACED = re.compile(r"(?:(?<=^)|(?<=\s))([0-9A-Za-z@._-](?: {1,3}[0-9A-Za-z@._-]){5,})(?=\s|$)")
SPACED_HANGUL = re.compile(r"(?:(?<=^)|(?<=\s))([가-힣](?: [가-힣]){2,})(?=\s|$|[,.·])")
KR_RUN = re.compile(r"[공영일이삼사오육륙칠팔구](?:[\s.\-]?[공영일이삼사오육륙칠팔구]){6,}")


def _pass_spaces(m: Mapped) -> Mapped:
    """한 글자씩 띄어 쓴 줄(0 1 0 - 2 3 ..., 박 서 연)에서 사이 공백을 지운다.
    여러 칸 공백은 한 칸만 남긴다(5 3 6 5   1 2 3 4 → 5365 1234: 묶음 경계를 지켜야 카드 꼴로 잡힌다)."""
    keep = [True] * len(m.chars)
    t = m.text
    for rx in (SPACED, SPACED_HANGUL):
        for mt in rx.finditer(t):
            for k in range(mt.start(1), mt.end(1)):
                if t[k] == " ":
                    multi = t[k - 1] != " " and k + 1 < len(t) and t[k + 1] == " "
                    keep[k] = multi  # 여러 칸 공백의 첫 칸만 남긴다
    return _rebuild(m, keep)


def _pass_roman(m: Mapped) -> Mapped:
    """로마자 성 + 한글 이름(Park 서연, Oh 태준)의 성을 한글로. 성과 뒤 공백을 한글 성 한 글자로 바꾼다."""
    t = m.text
    out = Mapped()
    last = 0
    for mt in ROMAN_RX.finditer(t):
        for k in range(last, mt.start()):
            out.chars.append(t[k])
            out.src.append(m.src[k])
        out.add(ROMAN_SURNAME[mt.group(1)], m.src[mt.start()][0], m.src[mt.end() - 1][1])
        last = mt.end()
    for k in range(last, len(t)):
        out.chars.append(t[k])
        out.src.append(m.src[k])
    return out


def _pass_kr_digits(m: Mapped) -> Mapped:
    """한글 숫자가 7자 이상 이어진 줄(공일공-이삼사오-...)만 아라비아 숫자로. 짧은 건 일반 낱말일 수 있어 안 건드린다."""
    t = m.text
    out = Mapped()
    last = 0
    for mt in KR_RUN.finditer(t):
        for k in range(last, mt.start()):
            out.chars.append(t[k])
            out.src.append(m.src[k])
        for k in range(mt.start(), mt.end()):
            out.chars.append(KR_DIGIT.get(t[k], t[k]))
            out.src.append(m.src[k])
        last = mt.end()
    for k in range(last, len(t)):
        out.chars.append(t[k])
        out.src.append(m.src[k])
    return out


def normalize(text: str) -> Mapped:
    m = _pass_chars(text)
    m = _pass_jamo(m)
    m = _pass_spaces(m)
    m = _pass_roman(m)
    m = _pass_kr_digits(m)
    return m
