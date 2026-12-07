"""PC에서 모은 데이터를 비공개 GitHub 저장소에 올린다. 클라우드에서도 Claude가 최신 데이터를 읽게 하려는 것이다.

data·digest·out/jbu.ics만 커밋하고, 코드나 다른 파일은 건드리지 않는다. 너무 잦은 커밋을 막으려고
마지막 푸시 뒤 3시간이 지났을 때만 올린다(학교 규정이 바뀐 날은 바로). pythonw로 돌 때 git 창이 뜨지 않게 한다.
저장소가 공개(public)로 바뀌어 있으면 올리지 않는다.
"""
import json
import subprocess
import sys
import time

from .common import ROOT, write_text

PATHS = ["data", "digest", "out/jbu.ics"]
STAMP = ROOT / "logs" / "gitsync.json"
INTERVAL = 3 * 3600
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=120, creationflags=FLAGS)


def _repo_is_private():
    r = subprocess.run(["gh", "repo", "view", "--json", "visibility", "--jq", ".visibility"], cwd=ROOT,
                       capture_output=True, text=True, timeout=60, creationflags=FLAGS)
    return r.returncode == 0 and r.stdout.strip() == "PRIVATE"


def sync(force=False):
    """데이터가 바뀌었고 때가 됐으면 커밋하고 푸시한다. 올렸으면 True. 실패는 로그만 남긴다."""
    last = json.loads(STAMP.read_text(encoding="utf-8")) if STAMP.exists() else {}
    if not force and time.time() - last.get("at", 0) < INTERVAL:
        return False
    try:
        _git("add", "-A", "--", *PATHS)
        if _git("diff", "--cached", "--quiet", "--", *PATHS).returncode == 0:
            return False  # 바뀐 데이터가 없다.
        if not _repo_is_private():
            print("[경고] 저장소가 비공개가 아니라서 데이터를 올리지 않음", file=sys.stderr)
            return False
        stamp = time.strftime("%Y-%m-%d %H:%M")
        r = _git("commit", "-m", f"data: 자동 수집 {stamp}", "--", *PATHS)
        if r.returncode != 0:
            raise RuntimeError(r.stderr.strip() or r.stdout.strip())
        r = _git("push", "-q", "origin", "HEAD")
        if r.returncode != 0:  # 원격이 앞서 있으면 받아서 다시 올린다. 충돌하면 되돌리고 다음에 다시 한다.
            pull = _git("pull", "-q", "--rebase", "--autostash", "origin", "main")
            if pull.returncode != 0:
                _git("rebase", "--abort")
                raise RuntimeError(pull.stderr.strip())
            r = _git("push", "-q", "origin", "HEAD")
            if r.returncode != 0:
                raise RuntimeError(r.stderr.strip())
    except Exception as e:
        print(f"[경고] 데이터 올리기 실패, 다음에 다시 시도: {e}", file=sys.stderr)
        return False
    write_text(STAMP, json.dumps({"at": int(time.time())}) + "\n")
    return True
