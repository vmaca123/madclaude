"""발표 시연용: 가짜 문장을 허브 가드레일에 넣어 '보내는 글 → Claude가 받는 글 → 되돌린 답'을 보여 준다.
실행: python scripts/guard_demo.py   (Claude를 부르지 않는다. 돈 안 듦)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hub.guard.pii import HubGuard, Vault  # noqa: E402

B, R, G, Y, D, X = "\033[1m", "\033[31m", "\033[32m", "\033[33m", "\033[2m", "\033[0m"
TEXT = """[안 읽은 학교 메시지]
- 박서연 · 필수 예방교육 이수 안내
[최근 메모]
- 오태준 선배한테 010-2345-6789로 포렌식 질문하기
- 장학금 서류는 minsu.kim@example.com, 환급 계좌 3333-01-2345678
- 가족 연봉 5100만원이라 소득분위 확인"""
REPLY = "[사람2] 선배에게 [전화1]로 연락하기 전에, [사람1] 님의 예방교육 안내부터 읽어요."


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    g = HubGuard(names=["박서연"])  # 박서연 = LMS 메시지 보낸 사람(허브가 사전에 자동으로 넣는 이름)
    v = Vault()
    masked, found = g.mask(TEXT, v)
    print(f"{B}① 허브가 보내려는 글(원문){X}\n{R}{TEXT}{X}\n")
    print(f"{B}② 게이트웨이를 지나 Claude가 받는 글{X}\n{G}{masked}{X}\n")
    audit = g.audit(found)
    print(f"{B}③ 감사 로그(원문 없음){X} {Y}{audit['by_kind']}  출처 {audit['by_source']}{X}")
    print(f"{D}   예: {audit['items'][0]}{X}\n")
    print(f"{B}④ Claude 답(가명표){X}\n{G}{REPLY}{X}")
    print(f"{B}⑤ PC에서 되돌린 답{X}\n{REPLY and v.restore(REPLY)}")
    print(f"{B}⑥ 답에 새어 나온 식별자{X} {len(g.leaks(REPLY, v))}개")


if __name__ == "__main__":
    main()
