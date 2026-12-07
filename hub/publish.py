"""out/site를 Cloudflare Pages에 올린다. 사이트는 Cloudflare Access로 본인만 볼 수 있게 막혀 있다.

.env에 CLOUDFLARE_API_TOKEN(권한: Cloudflare Pages 편집 하나)과 CLOUDFLARE_ACCOUNT_ID가 있을 때만 돈다.
상태줄의 수집 시각만 바뀐 경우는 3시간에 한 번만 올려 배포 횟수를 아낀다.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time

from .common import ROOT, write_text

SITE = ROOT / "out" / "site"
STAMP = ROOT / "out" / "publish.json"  # 마지막 배포 기록(git에는 안 올림)
WRANGLER = "wrangler@4.156.0"  # 버전을 고정해 두어야 매시간 같은 동작을 한다.
REFRESH = 3 * 3600  # 내용이 그대로여도 이 간격마다 한 번은 올려 수집 시각을 갱신한다.


def enabled():
    return bool(os.environ.get("CLOUDFLARE_API_TOKEN", "").strip() and
                os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip())


def _fingerprint():
    page = (SITE / "index.html").read_text(encoding="utf-8")
    return hashlib.sha256(re.sub(r'<p class="status">.*?</p>', "", page).encode("utf-8")).hexdigest()


def publish(force=False):
    """바뀐 게 있으면 배포한다. 배포했으면 True. 실패는 로그에만 남기고 수집은 계속한다."""
    if not enabled():
        return False
    last = json.loads(STAMP.read_text(encoding="utf-8")) if STAMP.exists() else {}
    digest = _fingerprint()
    if not force and last.get("hash") == digest and time.time() - last.get("at", 0) < REFRESH:
        return False
    project = os.environ.get("CLOUDFLARE_PAGES_PROJECT", "mylife-hub")
    cmd = ["npx.cmd" if os.name == "nt" else "npx", "--yes", WRANGLER, "pages", "deploy", str(SITE),
           "--project-name", project, "--branch", "main", "--commit-dirty=true"]
    env = {**os.environ, "CI": "1", "WRANGLER_SEND_METRICS": "false", "NO_COLOR": "1"}
    try:
        # pythonw로 돌 때 npx·node가 콘솔 창을 띄우지 않게 한다.
        r = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=300, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired) as e:
        print(f"[경고] 대시보드 배포 실패: {e}", file=sys.stderr)
        return False
    if r.returncode != 0:
        tail = (r.stdout + r.stderr).replace(os.environ["CLOUDFLARE_API_TOKEN"], "***").strip().splitlines()[-5:]
        print("[경고] 대시보드 배포 실패:\n  " + "\n  ".join(tail), file=sys.stderr)
        return False
    write_text(STAMP, json.dumps({"hash": digest, "at": int(time.time())}) + "\n")
    return True
