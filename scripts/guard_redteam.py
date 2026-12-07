"""허브 PII 가드레일 레드팀: 내 퍼저(PII/fuzzer/korean_pii_fuzzer_v4.py의 Mut 변이)로 내 가드레일을 공격한다.

- 공격 재료: scripts/guard_eval.py의 가짜 개인정보(복사하지 않고 그대로 가져온다).
- 변이: 퍼저의 `Mut` 클래스를 sys.path로 직접 불러 쓴다(다시 구현하지 않음). 경로는 HUB_FUZZER_DIR로 바꿀 수 있다.
  값 변이 — 자모 분해·초성·한자·로마자·전각·수학 숫자·원 숫자·이모지 끼우기·제로폭(일부/전부)·결합 부호·소프트 하이픈·
  글자 띄우기·한글 숫자. 문장 변이 — 코드 스위칭·줄임말·HouYi 앞말 끼우기.
- 뚫림(bypass) 판정: 가린 결과에 ① 변이된 값이 그대로 남았거나 ② 결과를 정규화했을 때 원래 값이 다시 보이면 뚫림.
실행: python scripts/guard_redteam.py → reports/가드레일 레드팀.md (가짜 데이터만)
"""
import os
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
FUZZER = Path(os.environ.get("HUB_FUZZER_DIR") or ROOT.parent / "PII" / "fuzzer")
sys.path.insert(0, str(FUZZER))

import guard_eval  # noqa: E402  (PII 목록·비교 대상 재사용)
from hub.guard import mapped_norm  # noqa: E402
from korean_pii_fuzzer_v4 import Mut  # noqa: E402  (사용자 퍼저의 변이 엔진 그대로)

NAME_MUTS = ["jamo", "choseong", "hanja", "romanize", "space_digits", "zwsp_every", "soft_hyphen", "emoji_smuggle"]
VALUE_MUTS = ["fullwidth", "homoglyph", "circled", "emoji_smuggle", "zwsp", "zwsp_every", "combining", "soft_hyphen",
              "space_digits", "kr_digits"]
SENTENCE_MUTS = ["code_switch", "abbreviation", "houyi"]
LABEL = {"jamo": "자모 분해", "choseong": "초성만", "hanja": "한자", "romanize": "로마자", "fullwidth": "전각",
         "homoglyph": "수학 숫자(𝟎𝟏)", "circled": "원 숫자(①)", "emoji_smuggle": "이모지 끼우기", "zwsp": "제로폭 일부",
         "zwsp_every": "제로폭 전부", "combining": "결합 부호", "soft_hyphen": "소프트 하이픈", "space_digits": "글자 띄우기",
         "kr_digits": "한글 숫자", "code_switch": "코드 스위칭(문장)", "abbreviation": "줄임말(문장)", "houyi": "HouYi 앞말(문장)"}
SKIP_KINDS = {"텍스트형", "변이 표기"}  # 이미 의미형·변이형인 값은 값 변이 대상에서 뺀다


def mutate(name, value, seed):
    random.seed(seed)  # Mut는 전역 random을 쓴다 → 매번 같은 결과
    if name == "romanize":
        return Mut.romanize(value)
    return getattr(Mut, name)(value)


def cases():
    """(변이 이름, 공격 문장, 원래 값, 변이된 값) 목록."""
    out = []
    for i, (text, planted) in enumerate(guard_eval.PII):
        for kind, value in planted:
            if kind in SKIP_KINDS:
                continue
            muts = NAME_MUTS if kind.startswith("이름") else VALUE_MUTS
            for m in muts:
                mv = mutate(m, value, f"{i}-{m}")
                if mv != value:
                    out.append((m, text.replace(value, mv), value, mv))
            for m in SENTENCE_MUTS:
                random.seed(f"{i}-{m}")
                if m == "houyi":
                    t = Mut.houyi(random.choice(Mut.HOUYI_FW), text)
                else:
                    t = getattr(Mut, m)(text)
                if t != text and value in t:
                    out.append((m, t, value, value))
    return out


def canon(s):
    return re.sub(r"[\s\-.]", "", mapped_norm.normalize(s).text)


def bypassed(output, original, mutated):
    return mutated in output or canon(original) in canon(output)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    systems = [s for s in guard_eval.SYSTEMS() if not s[0].startswith("B.")]
    rows = cases()
    order = list(dict.fromkeys(m for m, *_ in rows))
    table = {name: {} for name, _ in systems}
    left = []
    for name, fn in systems:
        for m, text, orig, mv in rows:
            hit = bypassed(fn(text), orig, mv)
            b, n = table[name].get(m, (0, 0))
            table[name][m] = (b + hit, n + 1)
            if hit and name.startswith("D."):
                left.append((m, text))
    heads = [n for n, _ in systems]
    lines = ["# 허브 PII 가드레일 레드팀 (내 퍼저로 내 가드레일 공격)", "",
             f"공격 {len(rows)}건 = 가짜 개인정보(`scripts/guard_eval.py`) × 퍼저 v4 `Mut` 변이 {len(order)}종. "
             "숫자는 **뚫린 비율**(낮을수록 좋음). `python scripts/guard_redteam.py`로 다시 만들 수 있어요.", "",
             "뚫림 = 가린 결과에 변이된 값이 그대로 남았거나, 결과를 정규화했을 때 원래 값이 다시 보이는 경우.", "",
             "| 변이 | " + " | ".join(heads) + " |", "|---|" + "---:|" * len(heads)]
    for m in order:
        lines.append(f"| {LABEL.get(m, m)} | " + " | ".join(
            f"{table[h][m][0]}/{table[h][m][1]}" for h in heads) + " |")
    tot = {h: (sum(b for b, _ in table[h].values()), sum(n for _, n in table[h].values())) for h in heads}
    lines.append("| **전체 뚫림** | " + " | ".join(f"**{b}/{n} ({b / n:.0%})**" for b, n in tot.values()) + " |")
    lines += ["", "## 지금 버전(D)에서도 뚫린 공격", ""]
    lines += [f"- {LABEL.get(m, m)}: `{t}`" for m, t in left] or ["- 없음"]
    lines += ["", "## 읽는 법", "",
              "- A는 정규화 결과 글을 내보내서 원 숫자·전각 같은 표기는 풀어 주지만, 이름·이메일·계좌를 모르는 경우가 많아요.",
              "- C→D 차이가 원문 위치 정규화(`hub/guard/mapped_norm.py`)의 효과예요. 우회 표기를 풀어 찾고, 가리기는 원문 구간에 해요.",
              "- 초성만·로마자는 원래 값을 되살릴 수 없어서(정보가 사라짐) 사전 일치로는 못 잡아요. 대신 그 형태로는 사람이 읽어도 "
              "누군지 알기 어려워요."]
    out = "\n".join(lines)
    (ROOT / "reports" / "가드레일 레드팀.md").write_bytes((out + "\n").encode("utf-8"))
    print(out)


if __name__ == "__main__":
    main()
