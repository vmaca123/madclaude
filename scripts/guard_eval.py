"""허브 PII 가드레일 평가(가짜 데이터만 씀 — 발표 자료에 그대로 써도 된다).

세 가지를 같은 문장으로 비교한다.
  A. Layer 0 단독   — 기존 KoreanLayer0(mode="mask")를 LiteLLM 래퍼처럼 그대로 씀(정규화 결과를 내보냄)
  B. 허브 가드 −L0  — 사전(아는 이름) + 정규식만
  C. 허브 가드(정규화 전) — 사전 + 정규식 + Layer 0 탐지기(원문 위치 기준). 2026-12-01 첫 버전
  D. 허브 가드(지금) — C + 원문 위치를 지키는 정규화(hub/guard/mapped_norm.py)

지표
  - PII 가림률: 심어 둔 개인정보 값이 출력에 하나도 안 남은 비율(종류별)
  - 일반 문장 보존률: 개인정보가 없는 허브 문장(날짜·시간·과목·금액)이 한 글자도 안 바뀐 비율
실행: python scripts/guard_eval.py  → reports/가드레일 평가.md
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from hub.guard.pii import DEFAULT_LAYER0, HubGuard, Vault  # noqa: E402

# 가짜 메시지 발신자(허브는 LMS에서 이런 이름을 자동으로 사전에 넣는다)
KNOWN = ["박서연", "최도윤", "정하은"]

# (문장, [(종류, 값)]) — 값은 전부 가짜
PII = [
    ("박서연 · [학생상담센터] 예방교육 이수 안내", [("이름(사전)", "박서연")]),
    ("최도윤 교수님께 기말 보고서 질문 메일 보내기", [("이름(사전)", "최도윤")]),
    ("정하은 조교가 출석 정정해 준다고 함", [("이름(사전)", "정하은")]),
    ("한지민 교수님 면담 12/3 14시", [("이름(호칭)", "한지민")]),
    ("오태준 선배가 포렌식 자료 공유", [("이름(호칭)", "오태준")]),
    ("팀장 윤채원에게 PR 리뷰 부탁", [("이름(맨이름)", "윤채원")]),
    ("나 홍길동, 학번 202312345 로 신청", [("이름(맨이름)", "홍길동"), ("학번", "202312345")]),
    ("학번: 20231234 확인 필요", [("학번", "20231234")]),
    ("연락처 010-2345-6789 로 문자", [("전화", "010-2345-6789")]),
    ("집 전화 031-123-4567", [("전화", "031-123-4567")]),
    ("휴대폰 01098765432 인증", [("전화", "01098765432")]),
    ("메일 minsu.kim@example.com 로 제출", [("이메일", "minsu.kim@example.com")]),
    ("과제는 hw_2026@school.ac.kr", [("이메일", "hw_2026@school.ac.kr")]),
    ("카카오뱅크 3333-01-2345678 로 3만원", [("계좌", "3333-01-2345678")]),
    ("KB 123456-01-123456 자동이체", [("계좌", "123456-01-123456")]),
    ("토스 1000-1234-5678 에 넣기", [("계좌", "1000-1234-5678")]),
    ("주민번호 010203-3123456 제출 서류", [("주민번호", "010203-3123456")]),
    ("생년월일 990101-1234567", [("주민번호", "990101-1234567")]),
    ("카드 4518-1234-5678-9012 결제", [("카드", "4518-1234-5678-9012")]),
    ("체크카드 5365 1234 5678 9012", [("카드", "5365 1234 5678 9012")]),
    # Layer 0의 강점: 텍스트형 민감정보와 변이(우회) 표기
    ("가족 연봉 5100만원이라 소득분위 확인", [("텍스트형", "5100만원")]),
    ("진단명 천식으로 병원 진료 확인서 받기", [("텍스트형", "천식")]),
    ("신용점수 710점이라 대출 거절", [("텍스트형", "710점")]),
    ("내 ㅈㅜㅁㅣㄴ번호는 990101-1234567", [("변이 표기", "1234567")]),
    ("전화 공일공-일이삼사-오육칠팔", [("변이 표기", "공일공-일이삼사-오육칠팔")]),
]

BENIGN = [
    "12/1(화) 23:59 교양글쓰기 최종 과제",
    "- 12/06 23:59 (D-5) 운영체제 01분반 · [C] 3_1 20252",
    "10:00~11:50 네트워크(수업), 19:00~21:00 보안 동아리",
    "교양글쓰기: 결석 환산 2/10 교시(한도 1/3)",
    "OO카드 12월 결제금액 확인하고 OO 통장에 넣기",
    "2026-01-05에 이자 납부, 다음은 2026-02-05",
    "장학금 2027-1 1차 신청 (작년 기준 11/20~12/26)",
    "평균 B 이상 유지, F 0개",
    "웹 보안 01분반 · 과제 4. 기말고사",
    "토 14:00~18:00 알바, 쉬는 시간 30분",
    "카카오뱅크에 3만원 넣기 (월 이자)",
    "데이터베이스 ERD 만들기(그룹과제) 12/13 23:00",
    "인터넷·스마트폰 과의존 예방교육 이수 (LMS 약 30분, 법정 필수)",
    "모의해킹 실습 3학점, 지난 학기 B+",
    "자격증 시험 2/13 접수 확인",
]


def layer0_alone():
    sys.path.insert(0, str(DEFAULT_LAYER0))
    from korean_layer0_guardrail import KoreanLayer0
    l0 = KoreanLayer0(mode="mask")
    return lambda t: l0.process(t)["output"]


ALLOW = ["평균 B 이상", "카카오뱅크", "OO카드", "OO 통장"]


def hub(names, use_layer0, normalize=True):
    g = HubGuard(names=names, allow=ALLOW, use_layer0=use_layer0, normalize=normalize)
    return lambda t: g.mask(t, Vault())[0]


def SYSTEMS():
    """비교 대상. C가 2026-12-01 첫 버전, D가 원문 위치 정규화(mapped_norm)를 더한 지금 버전."""
    return [("A. Layer 0 단독", layer0_alone()),
            ("B. 사전+정규식", hub(KNOWN, False, normalize=False)),
            ("C. +Layer 0 (정규화 전)", hub(KNOWN, True, normalize=False)),
            ("D. +원문 위치 정규화 (지금)", hub(KNOWN, True, normalize=True))]


def score(fn):
    kinds = {}
    for text, planted in PII:
        out = fn(text)
        for kind, value in planted:
            hit, n = kinds.get(kind, (0, 0))
            kinds[kind] = (hit + (value not in out), n + 1)
    kept, changed = 0, []
    for text in BENIGN:
        out = fn(text)
        if out == text:
            kept += 1
        else:
            changed.append((text, out))
    return kinds, kept, changed


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    systems = SYSTEMS()
    results = [(name, *score(fn)) for name, fn in systems]
    kinds = list(dict.fromkeys(k for _, p in PII for k, _ in p))
    lines = ["# 허브 PII 가드레일 평가", "",
             f"가짜 데이터 {len(PII)}문장(개인정보 {sum(len(p) for _, p in PII)}개) + 개인정보 없는 허브 문장 {len(BENIGN)}개.",
             "`python scripts/guard_eval.py`로 다시 만들 수 있어요. 숫자는 이 작은 세트 기준이라 일반 성능이 아니에요.", "",
             "| 종류 | " + " | ".join(n for n, *_ in results) + " |", "|---|" + "---:|" * len(results)]
    for k in kinds:
        row = [f"{r[1].get(k, (0, 0))[0]}/{r[1].get(k, (0, 0))[1]}" for r in results]
        lines.append(f"| {k} | " + " | ".join(row) + " |")
    tot = [(sum(h for h, _ in r[1].values()), sum(n for _, n in r[1].values())) for r in results]
    lines.append("| **PII 가림 합계** | " + " | ".join(f"**{h}/{n} ({h / n:.0%})**" for h, n in tot) + " |")
    lines.append("| **일반 문장 그대로** | " + " | ".join(f"**{r[2]}/{len(BENIGN)}**" for r in results) + " |")
    lines += ["", "## 일반 문장이 바뀐 예(오탐·글자 훼손)", ""]
    for name, _, _, changed in results:
        lines.append(f"### {name} — {len(changed)}건")
        lines += [f"- `{a}` → `{b}`" for a, b in changed[:6]] or ["- 없음"]
        lines.append("")
    out = "\n".join(lines)
    (ROOT / "reports").mkdir(exist_ok=True)
    (ROOT / "reports" / "가드레일 평가.md").write_bytes((out + "\n").encode("utf-8"))  # LF 유지
    print(out)


if __name__ == "__main__":
    main()
