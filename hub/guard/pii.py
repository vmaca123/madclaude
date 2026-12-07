"""허브 PII 가드: 글에서 개인정보를 찾아 가명표([사람1], [계좌1] …)로 바꾸고, 돌아온 답에서 다시 원래 값으로 되돌린다.

찾는 방법 네 가지를 겹쳐 쓴다(겹치면 사전 > 정규식 > Layer 0, 같으면 긴 것이 이긴다).
  1. 사전(dict) — 허브가 이미 아는 값: LMS 메시지 보낸 사람, data/private/guard.json의 이름·비밀값. 놓치지 않는다.
  2. 정규식(regex) — 이메일·휴대폰·주민번호·카드·계좌·학번 꼴, "OOO 교수님" 같은 호칭 앞 이름.
  3. Layer 0(layer0) — 별도 프로젝트인 한국어 PII 탐지기(HUB_LAYER0_DIR 폴더)(42종 정규식 + 키워드 사전).
     Layer 0의 정규화기는 원문 글자를 바꿔서(예: "12/1 23:59" → "12/123:59") 원문 위치가 어긋나므로 쓰지 않고,
     탐지기만 원문에 돌린다. 경로는 환경변수 HUB_LAYER0_DIR로 바꿀 수 있고, 없으면 1·2만 쓴다.
  4. 정규화(norm-*) — hub/guard/mapped_norm.py가 우회 표기(전각·제로폭·자모 분해·한글 숫자·띄어 쓴 숫자·한자/로마자 성 등)를
     푼 글에서 1~3을 다시 돌리고, 찾은 구간을 원문 위치로 되짚는다. 멀쩡한 글은 안 바뀐다.

가명표는 같은 값이면 늘 같은 이름이 된다(Vault). Vault는 이 PC 메모리에만 있고 밖으로 나가지 않는다.
감사 로그에는 원문을 남기지 않는다: 종류·개수·출처·길이와 HMAC 해시만(Korean PII Guardrail v0.2의 로그 원칙).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sys
from dataclasses import dataclass
from pathlib import Path

from . import mapped_norm

ROOT = Path(__file__).resolve().parents[2]
PRIVATE = ROOT / "data" / "private"
CONFIG = PRIVATE / "guard.json"  # 사람이 고치는 설정: names(가릴 이름), secrets(가릴 문자열), allow(가리지 말 말)
KEY_FILE = ROOT / "logs" / "guard" / "hmac.key"  # 감사 로그 해시용 키(저장소에 안 올라감)
DEFAULT_LAYER0 = ROOT.parent / "PII" / "layer_0"  # 없으면 Layer 0 없이 사전 + 정규식만 쓴다. HUB_LAYER0_DIR로 바꾼다

# 가명표 이름(사람이 읽기 쉬운 한국어). 키는 탐지 종류.
LABEL = {
    "person": "사람", "email": "이메일", "phone": "전화", "rrn": "주민번호", "card": "카드", "account": "계좌",
    "student_id": "학번", "secret": "비밀값", "address": "주소",
}
# Layer 0 종류 → 허브 종류. 표에 없는 Layer 0 종류는 "민감정보"로 묶는다.
LAYER0_MAP = {"phone_kr": "phone", "student_id": "student_id", "rrn_pattern": "rrn", "email": "email",
              "card": "card", "account": "account", "bank_account": "account", "address": "address"}
# Layer 0가 잡아도 허브 조언에선 가리지 않는 종류(오탐이 많고 식별자가 아님). 예: "카카오"→company.
LAYER0_SKIP = {"company"}
IDENTIFIERS = {"person", "email", "phone", "rrn", "card", "account", "student_id", "secret", "address"}  # 출력 유출 검사 대상

SURNAMES = "김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용"
TITLES = r"(?:교수님|교수|선생님|선생|조교님|조교|님|씨|학생|선배|후배|팀장|과장|대리|주임)"
REGEXES = [
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")),
    ("rrn", re.compile(r"(?<!\d)\d{6}\s?-\s?[1-8]\d{6}(?!\d)")),
    ("card", re.compile(r"(?<!\d)\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}(?!\d)")),
    ("phone", re.compile(r"(?<!\d)01[016789][- .]?\d{3,4}[- .]?\d{4}(?!\d)")),
    ("phone", re.compile(r"(?<!\d)0(?:2|[3-6][1-5])[- .]\d{3,4}[- .]\d{4}(?!\d)")),
    ("account", re.compile(r"(?<![\d-])\d{2,6}-\d{2,6}-\d{2,7}(?:-\d{1,3})?(?![\d-])")),
    ("student_id", re.compile(r"(?<=학번)[\s:：은는이가]*(\d{8,10})(?!\d)")),
    ("person", re.compile(rf"(?<![가-힣])([{SURNAMES}][가-힣]{{1,3}})\s?(?={TITLES})")),
]
DATE_LIKE = re.compile(r"^(?:19|20)\d{2}-\d{1,2}-\d{1,2}$")
# 호칭 앞 이름 정규식의 오탐 거르기: 호칭·흔한 낱말로 시작하는 후보는 이름이 아니다.
# 실제 오탐: "조교나 교수님께"의 "조교나"(2026-12-01 조언 답에서 잡힘).
NOT_NAME = re.compile(r"^(?:조교|교수|선생|학생|선배|후배|팀장|과장|대리|주임|담당|학과|학교|이번|지난|다음|오늘|내일|정도|한도|전체|"
                      r"이제|이미|이후|이전|우리|모든|각자|주로|방금|최근|기말|중간|과제|수업|공지|안내|문의|연락|강의|오전|오후|정말|진짜)")


@dataclass
class Finding:
    kind: str
    start: int
    end: int
    value: str
    source: str  # dict | regex | layer0 | norm-<그중 하나>(우회 표기를 푼 글에서 찾음)


def _load_layer0():
    folder = Path(os.environ.get("HUB_LAYER0_DIR") or DEFAULT_LAYER0)
    if not (folder / "korean_pii_detector.py").exists():
        return None
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))
    try:
        from korean_pii_detector import KoreanPIIDetector  # noqa: E402 (사용자 PII 프로젝트)
        return KoreanPIIDetector()
    except Exception as e:  # 탐지기가 깨져도 사전·정규식은 돈다. 대신 로그에 남긴다.
        print(f"[가드] Layer 0 불러오기 실패, 사전·정규식만 씀: {e}", file=sys.stderr)
        return None


def _hub_names():
    """허브가 이미 아는 사람 이름: LMS 메시지 보낸 사람(data/private/messages/*.json, data/lms.json)."""
    names = set()
    for p in (PRIVATE / "messages").glob("*.json"):
        try:
            r = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        names.update(m.get("from") or "" for m in r.get("messages") or [])
    lms = ROOT / "data" / "lms.json"
    if lms.exists():
        names.update(m.get("from") or "" for m in json.loads(lms.read_text(encoding="utf-8")).get("messages") or [])
    # "학생상담센터" 같은 기관명은 사람이 아니다. 한글 2~4자 이름만 남긴다.
    return {n.strip() for n in names if re.fullmatch(r"[가-힣]{2,4}", (n or "").strip())}


class Vault:
    """값 ↔ 가명표. 같은 값은 같은 가명표. 이 객체는 PC 메모리에만 있다."""

    def __init__(self):
        self.by_value: dict[tuple[str, str], str] = {}
        self.by_tag: dict[str, str] = {}
        self.count: dict[str, int] = {}

    def tag(self, kind: str, value: str) -> str:
        key = (kind, value)
        if key not in self.by_value:
            label = LABEL.get(kind, "민감정보")
            self.count[label] = self.count.get(label, 0) + 1
            t = f"[{label}{self.count[label]}]"
            self.by_value[key] = t
            self.by_tag[t] = value
        return self.by_value[key]

    def restore(self, text: str) -> str:
        if not self.by_tag:
            return text
        pat = re.compile("|".join(re.escape(t) for t in sorted(self.by_tag, key=len, reverse=True)))
        return pat.sub(lambda m: self.by_tag[m.group(0)], text)


class HubGuard:
    def __init__(self, names=(), secret_values=(), allow=(), use_layer0=True, normalize=True):
        self.normalize = normalize  # 우회 표기를 푼 글에서도 찾고 원문 위치로 되짚는다(mapped_norm)
        self.names = sorted({n for n in names if n}, key=len, reverse=True)
        self.secret_values = sorted({s for s in secret_values if s}, key=len, reverse=True)
        self.allow = sorted({a for a in allow if a}, key=len, reverse=True)
        self.layer0 = _load_layer0() if use_layer0 else None
        self._key = None

    @classmethod
    def from_hub(cls, use_layer0=True, normalize=True):
        cfg = json.loads(CONFIG.read_text(encoding="utf-8")) if CONFIG.exists() else {}
        return cls(names=_hub_names() | set(cfg.get("names") or []), secret_values=cfg.get("secrets") or [],
                   allow=cfg.get("allow") or [], use_layer0=use_layer0, normalize=normalize)

    # ── 탐지 ─────────────────────────────────────────────
    def scan(self, text: str) -> list[Finding]:
        found = self._detect(text)
        if self.normalize:
            m = mapped_norm.normalize(text)
            if m.text != text:  # 우회 표기가 있을 때만: 푼 글에서 찾은 것을 원문 구간으로 되짚는다
                for f in self._detect(m.text):
                    start, end = m.raw_span(f.start, f.end)
                    found.append(Finding(f.kind, start, end, text[start:end], "norm-" + f.source))
        return self._resolve(text, found)

    def _detect(self, text: str) -> list[Finding]:
        found: list[Finding] = []
        for kind, values in (("secret", self.secret_values), ("person", self.names)):
            for v in values:
                for m in re.finditer(re.escape(v), text):
                    found.append(Finding(kind, m.start(), m.end(), v, "dict"))
        for kind, rx in REGEXES:
            for m in rx.finditer(text):
                g = 1 if m.groups() else 0
                v = m.group(g)
                if kind == "account" and (DATE_LIKE.match(v) or sum(c.isdigit() for c in v) < 10):
                    continue  # 2026-11-03 같은 날짜, 짧은 번호는 계좌가 아니다
                if kind == "person" and (NOT_NAME.match(v) or v[-1] in "에을를의로과와"):
                    continue  # "오전에 교수님"의 "오전에"처럼 조사로 끝나는 건 이름이 아니다
                found.append(Finding(kind, m.start(g), m.end(g), v, "regex"))
        if self.layer0 is not None:
            for f in self.layer0.detect(text):
                if f.pii_type in LAYER0_SKIP or f.start < 0 or f.end <= f.start:
                    continue
                found.append(Finding(LAYER0_MAP.get(f.pii_type, f.pii_type), f.start, f.end, text[f.start:f.end], "layer0"))
        return found

    def _resolve(self, text, found):
        """겹치는 것 정리: 허용어(allow) 안에 있는 건 버리고, 사전 > 정규식 > Layer 0, 같으면 긴 것(정규화로 찾은 것 포함)."""
        protected = [(m.start(), m.end()) for a in self.allow for m in re.finditer(re.escape(a), text)]
        rank = {"dict": 0, "regex": 1, "layer0": 2}  # 정규화로 찾은 것(norm-*)은 원래 탐지기 순위를 따른다
        keep: list[Finding] = []
        for f in sorted(found, key=lambda f: (rank[f.source.removeprefix("norm-")], -(f.end - f.start), f.start)):
            if any(s <= f.start and f.end <= e for s, e in protected):
                continue
            if any(f.start < k.end and k.start < f.end for k in keep):
                continue
            keep.append(f)
        return sorted(keep, key=lambda f: f.start)

    # ── 가리기 / 되돌리기 ───────────────────────────────
    def mask(self, text: str, vault: Vault) -> tuple[str, list[Finding]]:
        findings = self.scan(text)
        out, last = [], 0
        for f in findings:
            out.append(text[last:f.start])
            out.append(vault.tag(f.kind, f.value))
            last = f.end
        out.append(text[last:])
        return "".join(out), findings

    def leaks(self, text: str, vault: Vault) -> list[Finding]:
        """모델 답에 가명표가 아닌 진짜 식별자가 들어 있는지(가린 값이 새어 나왔거나 모델이 지어낸 것).

        식별자(IDENTIFIERS)만 본다. 텍스트형 탐지(성적·연봉 등)는 답 글에서 오탐이 많다
        — 실제로 "한 번만 더 빠져도 F 위험" 같은 문장을 Layer 0가 성적(course_grade)으로 잡았다(2026-12-01).
        이름은 사전에 있는 것만 센다. 호칭 앞 이름 정규식은 모델이 쓴 문장에서 "조교나 교수님", "오전에 교수님"을
        이름으로 잡았다(2026-12-01). 입력 쪽에서는 그대로 써서 놓치지 않게 하고(가리는 쪽 오탐은 해가 작다),
        출력 경보에서만 뺀다.
        """
        return [f for f in self.scan(text) if f.kind in IDENTIFIERS and f.value not in vault.by_tag
                and not (f.kind == "person" and f.source not in ("dict", "norm-dict"))]

    # ── 감사 로그(원문 없이) ─────────────────────────────
    def digest(self, value: str) -> str:
        if self._key is None:
            KEY_FILE.parent.mkdir(parents=True, exist_ok=True)
            if not KEY_FILE.exists():
                KEY_FILE.write_text(secrets.token_hex(32), encoding="utf-8")
            self._key = bytes.fromhex(KEY_FILE.read_text(encoding="utf-8").strip())
        return hmac.new(self._key, value.encode("utf-8"), hashlib.sha256).hexdigest()[:16]

    def audit(self, findings: list[Finding]) -> dict:
        by_kind: dict[str, int] = {}
        by_source: dict[str, int] = {}
        for f in findings:
            label = LABEL.get(f.kind, "민감정보")
            by_kind[label] = by_kind.get(label, 0) + 1
            by_source[f.source] = by_source.get(f.source, 0) + 1
        return {"total": len(findings), "by_kind": by_kind, "by_source": by_source,
                "items": [{"kind": f.kind, "source": f.source, "len": len(f.value), "hmac": self.digest(f.value)}
                          for f in findings]}
