"""Claude로 가는 허브의 유일한 길: PC의 LiteLLM 게이트웨이(hub/guard/litellm.yaml)를 잠깐 띄우고 거기로 보낸다.

게이트웨이의 가드레일(hub/guard/hub_guardrail.py)이 보내기 전에 개인정보를 가명표로 바꾸고, 답에서 되돌리고,
감사 로그(logs/guard/audit.jsonl, 원문 없음)를 남긴다. ask()는 답과 함께 그 요약(guard)을 돌려준다.
쓰는 곳: hub/advice.py(아침 조언), hub/portfolio.py(이력서·포트폴리오).
"""
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import time
import urllib.request

from .common import ROOT

GUARD_DIR = ROOT / "hub" / "guard"
GUARD_LOG = ROOT / "logs" / "guard"
MODEL = "hub-advisor"  # litellm.yaml의 별칭 → anthropic/claude-opus-5-5
UPSTREAM = "claude-opus-5-5"  # 대시보드에 보여 줄 실제 모델(litellm.yaml과 맞출 것)


class GatewayError(RuntimeError):
    pass


def _free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sk:
        sk.bind(("127.0.0.1", 0))
        return sk.getsockname()[1]


def _ours(port, key):
    """그 포트의 서버가 우리 프록시인지: 이번 실행용 임시 키로 모델 목록을 물어 별칭이 나오면 우리 것."""
    req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/models", headers={"Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=2) as r:
            return MODEL in r.read().decode("utf-8", "replace")
    except OSError:
        return False


def start(key):
    """빈 포트를 골라 이번 실행만 쓰는 LiteLLM 프록시를 띄운다 → (프로세스, 포트).

    이미 떠 있는 서버는 절대 다시 쓰지 않는다. 예전에는 4141에 무언가 떠 있으면 그대로 믿고 원문을 보냈는데,
    PC의 다른 프로그램이 그 포트를 먼저 차지하면 원문이 가로채일 수 있었다(위협 모델 문서, 2026-12-01).
    """
    port = _free_port()
    exe = shutil.which("litellm")
    cmd = [exe] if exe else [sys.executable, "-c", "from litellm.proxy.proxy_cli import run_server; run_server()"]
    cmd += ["--config", str(GUARD_DIR / "litellm.yaml"), "--host", "127.0.0.1", "--port", str(port)]
    # PYTHONUTF8: LiteLLM이 설정 파일을 기본 인코딩(Windows는 cp949)으로 열어서 한글 주석에서 멈춘다.
    env = {**os.environ, "HUB_PROXY_KEY": key, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "LITELLM_LOG": "ERROR",
           "PYTHONPATH": os.pathsep.join([str(GUARD_DIR), str(ROOT)])}
    GUARD_LOG.mkdir(parents=True, exist_ok=True)
    log = open(GUARD_LOG / "proxy.log", "w", encoding="utf-8")
    proc = subprocess.Popen(cmd, cwd=GUARD_DIR, env=env, stdout=log, stderr=subprocess.STDOUT,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    for _ in range(120):
        if proc.poll() is not None:
            raise GatewayError(f"게이트웨이가 바로 꺼졌어요. {GUARD_LOG / 'proxy.log'}를 보세요.")
        if _ours(port, key):
            return proc, port
        time.sleep(1)
    proc.kill()
    raise GatewayError("게이트웨이가 2분 안에 안 떴어요.")


def last_audit():
    """감사 로그 마지막 in/out 한 쌍(원문 없음)."""
    rows = []
    path = GUARD_LOG / "audit.jsonl"
    if path.exists():
        rows = [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines()[-10:] if l.strip()]
    inn = next((r for r in reversed(rows) if r.get("dir") == "in"), {})
    out = next((r for r in reversed(rows) if r.get("dir") == "out"), {})
    return inn, out


def ask(system, user, max_tokens=16000, timeout=600):
    """게이트웨이를 거쳐 Claude에게 묻는다 → {text, guard, sent_preview, usage, model}. 거절·실패는 GatewayError."""
    import anthropic  # 공식 SDK. base_url만 게이트웨이로 돌린다.

    if not os.environ.get("HUB_CLAUDE_KEY"):
        raise GatewayError("HUB_CLAUDE_KEY가 .env에 없어요.")
    key = "sk-hub-" + secrets.token_hex(16)  # 이번 실행만 쓰는 임시 키
    proc, port = start(key)
    try:
        client = anthropic.Anthropic(base_url=f"http://127.0.0.1:{port}", api_key=key, max_retries=2, timeout=timeout)
        resp = client.messages.create(model=MODEL, max_tokens=max_tokens, system=system,
                                      messages=[{"role": "user", "content": user}])
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
    if resp.stop_reason == "refusal":
        raise GatewayError("Claude가 이번 요청을 거절했어요(stop_reason=refusal).")
    text = "\n".join(b.text for b in resp.content if b.type == "text").strip()
    if resp.stop_reason == "max_tokens":
        print("[경고] 답이 max_tokens에서 잘렸어요.", file=sys.stderr)
    inn, out = last_audit()
    try:
        sent = json.loads((GUARD_LOG / "last_sent.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        sent = {}
    sent_text = next((m["content"] for m in sent.get("messages") or [] if isinstance(m.get("content"), str)), "")
    usage = getattr(resp, "usage", None)
    return {
        "text": text,
        "model": UPSTREAM,
        "guard": {
            "gateway": "LiteLLM",
            "masked": inn.get("by_kind") or {},
            "masked_total": inn.get("total", 0),
            "by_source": inn.get("by_source") or {},
            "layer0": bool(inn.get("layer0")),
            "restored": out.get("restored", 0),
            "leaks": out.get("total", 0),
        },
        "sent_preview": sent_text,  # Claude가 실제로 받은 글(가린 글)
        "usage": {"input": getattr(usage, "input_tokens", None), "output": getattr(usage, "output_tokens", None)},
    }
