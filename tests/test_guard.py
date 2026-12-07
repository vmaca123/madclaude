"""허브 PII 가드 테스트(가짜 데이터). 실행: python -m pytest tests -q"""
import asyncio

import pytest

from hub.guard.pii import HubGuard, Vault


@pytest.fixture
def guard():
    return HubGuard(names=["박서연"], secret_values=["SECRET-XYZ"], allow=["카카오뱅크"], use_layer0=False)


def test_masks_identifiers_and_restores(guard):
    v = Vault()
    text = "박서연 · 010-2345-6789 · a.b@example.com · 3333-01-2345678 · SECRET-XYZ"
    masked, found = guard.mask(text, v)
    for raw in ("박서연", "010-2345-6789", "a.b@example.com", "3333-01-2345678", "SECRET-XYZ"):
        assert raw not in masked
    assert len(found) == 5
    assert v.restore(masked) == text


def test_same_value_same_tag(guard):
    v = Vault()
    masked, _ = guard.mask("박서연, 박서연", v)
    assert masked == "[사람1], [사람1]"


def test_benign_hub_text_untouched(guard):
    for text in ("12/1(화) 23:59 최종 과제", "2026-01-05에 이자 납부", "카카오뱅크에 3만원 넣기", "결석 환산 2/10 교시",
                 "한도를 넘었는지 조교나 교수님께 문의", "내일 오전에 교수님이나 조교께 확인"):
        assert guard.mask(text, Vault())[0] == text


def test_leak_detection(guard):
    v = Vault()
    guard.mask("박서연", v)
    assert guard.leaks("[사람1]에게 연락", v) == []
    assert [f.value for f in guard.leaks("010-9999-8888로 연락", v)] == ["010-9999-8888"]


def test_audit_has_no_raw_values(guard):
    _, found = guard.mask("박서연 010-2345-6789", Vault())
    audit = guard.audit(found)
    assert "박서연" not in str(audit) and "010-2345-6789" not in str(audit)
    assert audit["by_kind"] == {"사람": 1, "전화": 1}


def test_litellm_hooks_roundtrip(monkeypatch, tmp_path):
    pytest.importorskip("litellm")
    from hub.guard import hub_guardrail

    monkeypatch.setattr(hub_guardrail, "LOG_DIR", tmp_path)
    g = hub_guardrail.HubPIIGuard(guardrail_name="test")
    g.guard = HubGuard(names=["박서연"], use_layer0=False)
    data = {"litellm_call_id": "t1", "system": "코치예요",
            "messages": [{"role": "user", "content": [{"type": "text", "text": "박서연 010-2345-6789"}]}]}
    asyncio.run(g.async_pre_call_hook(user_api_key_dict=None, cache=None, data=data, call_type="anthropic_messages"))
    sent = data["messages"][0]["content"][0]["text"]
    assert sent == "[사람1] [전화1]"
    resp = {"content": [{"type": "text", "text": "[사람1]님, [전화1]로 연락하세요"}]}
    asyncio.run(g.async_post_call_success_hook(data=data, user_api_key_dict=None, response=resp))
    assert resp["content"][0]["text"] == "박서연님, 010-2345-6789로 연락하세요"


# ── 원문 위치 정규화(mapped_norm) ──────────────────────────
@pytest.mark.parametrize("attack", [
    "전화 공일공-이삼사오-육칠팔구",          # 한글 숫자
    "전화 ０１０－２３４５－６７８９",          # 전각
    "전화 0\u200b1\u200b0-2345-6789",        # 제로폭
    "전화 0 1 0 - 2 3 4 5 - 6 7 8 9 로",     # 글자 띄우기
    "전화 ⓪①⓪-②③④⑤-⑥⑦⑧⑨",                  # 원 숫자
    "전화 0\u03011\u03000-2345-6789",        # 결합 부호
])
def test_normalized_attacks_masked_on_raw_span(guard, attack):
    masked, found = guard.mask(attack, Vault())
    assert "[전화1]" in masked
    assert any(f.source.startswith("norm-") for f in found)
    assert not any(ch.isdigit() for ch in masked.replace("[전화1]", ""))


def test_normalized_names(guard):
    for attack in ("ㅂㅏㄱㅅㅓㅇㅕㄴ 님", "朴서연 님", "Park 서연 님", "박 서 연 님", "박\u00ad서\u00ad연 님"):
        assert guard.mask(attack, Vault())[0] == "[사람1] 님", attack


def test_normalization_never_rewrites_benign_text(guard):
    for text in ("12/06 23:59 (D-5) [C] 3_1 20252", "장학금 2027-1 1차 신청", "모의해킹 실습 3학점",
                 "Song 듣고 일 이 삼 사 정리"):
        assert guard.mask(text, Vault())[0] == text


def test_mapped_spans_point_to_raw_text():
    from hub.guard import mapped_norm
    raw = "x ０１０－２３４５－６７８９ y"
    m = mapped_norm.normalize(raw)
    i = m.text.index("010")
    s, e = m.raw_span(i, i + len("010-2345-6789"))
    assert raw[s:e] == "０１０－２３４５－６７８９"
