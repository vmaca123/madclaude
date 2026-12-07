"""여러 모듈이 같이 쓰는 경로·시간·HTTP·JSON 저장 함수."""
import html
import json
import os
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
KST = timezone(timedelta(hours=9))  # 한국은 서머타임이 없어서 고정 오프셋으로 충분하다.
USER_AGENT = "jbu-hub/0.1 (personal schedule sync)"


def now():
    return datetime.now(KST)


def load_dotenv(path=ROOT / ".env"):
    """루트의 .env를 환경변수로 읽는다. 이미 설정된 값은 덮어쓰지 않는다."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # 따라가지 않고 3xx를 HTTPError로 끝낸다.


_NO_REDIRECT = urllib.request.build_opener(_NoRedirect)
_DEFAULT = urllib.request.build_opener()


def fetch(url, headers=None, timeout=20, retries=2):
    """GET 요청을 보내고 (본문 bytes, 응답 헤더)를 돌려준다. 네트워크 오류만 재시도한다.

    Authorization 헤더가 있으면 리다이렉트를 따라가지 않는다. urllib은 리다이렉트할 때
    Authorization을 다른 호스트로도 그대로 넘기기 때문에, 따라가면 토큰이 샐 수 있다.
    """
    headers = headers or {}
    opener = _NO_REDIRECT if "Authorization" in headers else _DEFAULT
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **headers})
    for attempt in range(retries + 1):
        try:
            with opener.open(req, timeout=timeout) as resp:
                return resp.read(), resp.headers
        except urllib.error.HTTPError:
            raise  # 401·404 같은 응답은 다시 보내도 같다.
        except (urllib.error.URLError, TimeoutError):
            if attempt == retries:
                raise
            time.sleep(2 * (attempt + 1))


def post_json(url, payload, timeout=20):
    """JSON을 POST한다. 웹훅 주소 자체가 비밀이라 리다이렉트는 따라가지 않는다."""
    req = urllib.request.Request(
        url, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT})
    with _NO_REDIRECT.open(req, timeout=timeout) as resp:
        return resp.read()


def summarize_html(raw, limit=200):
    """HTML 본문을 한 줄 요약으로 만든다. 길면 limit 글자에서 자른다."""
    raw = re.sub(r"<(script|style)\b.*?</\1>", " ", raw or "", flags=re.S | re.I)
    # 문단 태그는 띄우고, <span>처럼 글자 중간에 끼는 서식 태그는 그냥 지운다("2026<span>학년도").
    raw = re.sub(r"</?(?:p|br|div|li|ul|ol|tr|td|th|table|h\d)\b[^>]*>", " ", raw, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", raw)).replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


def load_json(name, default):
    path = DATA / name
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(name, obj):
    """내용이 바뀌었을 때만 파일을 쓴다. 바뀌었으면 True."""
    return write_text(DATA / name, json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


def write_text(path, text):
    """내용이 바뀌었을 때만 쓴다. 바뀌었으면 True.

    바이트 그대로 쓴다. 텍스트 모드로 쓰면 Windows에서 \\n이 \\r\\n으로 바뀌어
    .ics의 \\r\\n이 \\r\\r\\n이 되고, GitHub(리눅스)과 결과가 달라진다.
    """
    data = text.encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() == data:
        return False
    path.write_bytes(data)
    return True
