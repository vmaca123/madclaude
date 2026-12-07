"""LiteLLM 프록시용 커스텀 가드레일. litellm.yaml이 `hub_guardrail.HubPIIGuard`로 불러온다(같은 폴더라 이 이름).

pre_call  : 보내기 전에 system·messages의 글을 가명표로 바꾼다(hub/guard/pii.py). Claude는 가린 글만 본다.
post_call : 답에서 가명표를 원래 값으로 되돌리고, 가명표가 아닌 개인정보가 섞여 있으면 감사 로그에 'leak'로 남긴다.
기록      : logs/guard/audit.jsonl(원문 없이 종류·개수·해시), logs/guard/last_sent.json(Claude가 실제로 받은 글 = 가린 글).
           logs/는 저장소에 안 올라간다.
"""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from litellm.integrations.custom_guardrail import CustomGuardrail  # noqa: E402

from hub.guard.pii import HubGuard, Vault  # noqa: E402

LOG_DIR = ROOT / "logs" / "guard"
_VAULTS: dict = {}  # 요청 id → Vault (pre_call에서 만들고 post_call에서 꺼냄). 프로세스 메모리에만.


def _texts(data):
    """(읽기 함수, 쓰기 함수) 목록: system과 messages 안의 모든 글 조각."""
    slots = []
    system = data.get("system")
    if isinstance(system, str):
        slots.append((lambda: data["system"], lambda v: data.__setitem__("system", v)))
    elif isinstance(system, list):
        for b in system:
            if isinstance(b, dict) and b.get("type") == "text":
                slots.append((lambda b=b: b["text"], lambda v, b=b: b.__setitem__("text", v)))
    for m in data.get("messages") or []:
        c = m.get("content")
        if isinstance(c, str):
            slots.append((lambda m=m: m["content"], lambda v, m=m: m.__setitem__("content", v)))
        elif isinstance(c, list):
            for b in c:
                if isinstance(b, dict) and b.get("type") == "text":
                    slots.append((lambda b=b: b["text"], lambda v, b=b: b.__setitem__("text", v)))
    return slots


def _write(name, obj, append=False):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with open(LOG_DIR / name, "a" if append else "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + ("\n" if append else ""))


class HubPIIGuard(CustomGuardrail):
    def __init__(self, **kwargs):
        self.guard = HubGuard.from_hub()
        super().__init__(**kwargs)

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        vault = Vault()
        found = []
        for get, put in _texts(data):
            masked, f = self.guard.mask(get(), vault)
            put(masked)
            found += f
        key = data.get("litellm_call_id") or "last"
        _VAULTS[key] = vault
        _VAULTS["last"] = vault
        audit = self.guard.audit(found)
        _write("audit.jsonl", {"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "dir": "in", "call_type": str(call_type),
                               "layer0": self.guard.layer0 is not None, **audit}, append=True)
        _write("last_sent.json", {"system": data.get("system"), "messages": data.get("messages"),
                                  "masked": audit["by_kind"]})
        return data

    async def async_post_call_success_hook(self, data, user_api_key_dict, response):
        vault = _VAULTS.pop(data.get("litellm_call_id") or "last", None) or _VAULTS.get("last") or Vault()
        blocks = response.get("content") if isinstance(response, dict) else getattr(response, "content", None)
        leaks = []
        for b in blocks or []:
            is_dict = isinstance(b, dict)
            kind = b.get("type") if is_dict else getattr(b, "type", None)
            if kind != "text":
                continue
            text = b["text"] if is_dict else b.text
            leaks += self.guard.leaks(text, vault)  # 되돌리기 전에 검사: 가명표 말고 진짜 값이 있으면 새어 나온 것
            restored = vault.restore(text)
            if is_dict:
                b["text"] = restored
            else:
                b.text = restored
        _write("audit.jsonl", {"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "dir": "out", "restored": len(vault.by_tag),
                               **self.guard.audit(leaks)}, append=True)
        return response
