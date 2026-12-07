"""나만 보는 이력서·포트폴리오: 허브에 있는 근거(E1, E2 …)로 초안을 만들고, 목표 대비 빈 칸과 방학 계획을 뽑는다.

흐름
  1. 근거 모으기 — profile.json(프로젝트·자격증·활동·성적·진로 요건), GitHub(gh로 저장소별 내 커밋 수·언어),
                   이 허브 저장소(커밋·코드), PII 가드레일 연구(Layer 0 README의 평가 표), 가드레일 평가(reports/).
  2. Claude(게이트웨이 경유, 이름 등은 가명표로 나감)가 근거 번호를 단 이력서·포트폴리오·빈 칸 분석·방학 계획을 쓴다.
  3. 검사 — 근거 번호가 없는 줄은 "⚠근거 없음", 없는 번호를 단 줄은 "⚠없는 근거"로 표시하고 개수를 센다.
  4. 저장 — data/private/portfolio.json → KV "portfolio" → 대시보드 '이력' 탭(/portfolio). 남에게 보여 주는 용도가 아니다.

사용법
  python -m hub portfolio            만들기(1회 약 수천~1만 토큰, 필요할 때만)
  python -m hub portfolio --dry-run  Claude를 부르지 않고 모은 근거와 가려질 개수만 보기
"""
import json
import os
import re
import subprocess
import sys

from pathlib import Path

from . import gateway
from .common import DATA, ROOT, now, write_text
from .guard.pii import DEFAULT_LAYER0

PRIVATE = DATA / "private"
PROFILE = PRIVATE / "profile.json"
OUT = PRIVATE / "portfolio.json"
GUARD_EVAL = ROOT / "reports" / "가드레일 평가.md"
def _me():
    """GitHub 계정(커밋 수를 셀 작성자). .env의 HUB_GITHUB_USER."""
    return os.environ.get("HUB_GITHUB_USER", "")

SYSTEM = """당신은 대학생의 커리어 코치예요. 학생 본인만 보는 이력서·포트폴리오 초안과 목표 대비 빈 칸 분석을 써요.
받은 '근거 목록'(E1, E2 …)에 있는 사실만 쓰세요.

규칙
- 이력서·포트폴리오·빈 칸 표의 모든 줄 끝에 근거 번호를 [E3]처럼 붙이세요. 여러 개면 [E3, E7].
- 근거에 없는 내용(수상, 역할, 수치)은 쓰지 말고 '## 확인 필요'에 질문으로 적으세요. 부풀리지 마세요.
  근거에 '확인 필요'라고 적힌 역할·결과는 그대로 '확인 필요'로 두세요.
- 숫자는 근거의 숫자를 그대로 쓰세요. 서로 다른 숫자가 있으면(예: 커밋 수) 둘 다 쓰고 차이를 '확인 필요'에 적으세요.
- [사람1] 같은 대괄호 표시는 가려진 개인정보예요. 그대로 쓰세요.
- 해요체 대신 이력서 문체(명사형 끝맺음, 예: "~ 설계·구현")로 쓰되, 빈 칸 분석·계획·확인 필요는 해요체로 쓰세요.
- 표는 4칸 이하로. 아래 제목을 그대로, 이 순서로 쓰세요.

## 한 줄 소개
## 이력서
### 학력
### 자격증
### 프로젝트
### 활동
### 기술
## 포트폴리오
(프로젝트마다 ### 제목, 그 아래 - 문제 / - 내가 한 일 / - 결과 / - 다음에 보완할 것)
## 목표 대비 빈 칸
(| 요건 | 지금 | 상태 | 근거 | 표. 상태는 충족·진행 중·부족·확인 필요 중 하나)
## 방학 계획
(다음 방학 기간, 주 단위 5~8줄. 빈 칸 표에서 '부족'인 것부터)
## 확인 필요"""

CITE = re.compile(r"\[(E\d+(?:\s*,\s*E\d+)*)\]")
CHECKED = ("## 이력서", "## 포트폴리오", "## 목표 대비 빈 칸")  # 근거 검사를 하는 큰 제목


def _gh(*args):
    try:
        r = subprocess.run(["gh", *args], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return r.stdout if r.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def repo_stats(url):
    """GitHub 저장소에서 내 커밋 수·마지막 커밋 날짜·주 언어(gh 로그인 필요). 못 읽으면 None."""
    m = re.match(r"https://github\.com/([^/]+/[^/#?]+)", url or "")
    if not m:
        return None
    repo = m.group(1).removesuffix(".git")
    head = _gh("api", "-i", f"repos/{repo}/commits?author={_me()}&per_page=1")
    if not head:
        return None
    last = re.search(r'page=(\d+)>; rel="last"', head)
    body = head[head.find("["):] if "[" in head else "[]"
    try:
        first = json.loads(body)
    except ValueError:
        first = []
    count = int(last.group(1)) if last else len(first)
    date = first[0]["commit"]["author"]["date"][:10] if first else ""
    langs = _gh("api", f"repos/{repo}/languages")
    try:
        top = [k for k, _ in sorted(json.loads(langs or "{}").items(), key=lambda kv: -kv[1])[:4]]
    except ValueError:
        top = []
    return {"repo": repo, "commits": count, "last": date, "langs": top}


def _git(*args):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.stdout.strip()


def collect():
    """근거 목록 [{id, kind, label, text, url}]. 여기 있는 것만 Claude에게 간다(그다음 게이트웨이가 이름 등을 가린다)."""
    p = json.loads(PROFILE.read_text(encoding="utf-8"))
    ev = []

    def add(kind, label, text, url=""):
        ev.append({"id": f"E{len(ev) + 1}", "kind": kind, "label": label, "text": text.strip(), "url": url})

    for k, v in p.get("summary") or []:
        add("나", k, v)
    for s in p.get("semesters") or []:
        add("성적", f"{s[0]} 학기", " · ".join(str(x) for x in s[1:]) + " (학기, 신청학점, 이수과목, 평점, 백분위·석차 등 profile.json 열 순서)")
    for c in p.get("certificates") or []:
        add("자격증", c.get("name", ""), f"{c.get('date', '')} · {c.get('note', '')}")
    for pr in p.get("projects") or []:
        text = f"{pr.get('what', '')} | 어디: {pr.get('where', '')} | 기간: {pr.get('period', '')} | 역할(프로필 기록): {pr.get('role', '')}"
        st = repo_stats(pr.get("link"))
        if st and st["commits"]:
            text += f" | GitHub 집계(오늘, 작성자 {_me()}): 내 커밋 {st['commits']}개, 마지막 {st['last']}, 언어 {', '.join(st['langs']) or '없음'}"
        elif st:
            text += (f" | GitHub 집계(오늘): 작성자 {_me()}로 잡힌 커밋 없음(다른 계정·이메일로 커밋했으면 안 잡힘), "
                     f"저장소 언어 {', '.join(st['langs']) or '없음'}")
        add("프로젝트", pr.get("name", ""), text, pr.get("link") or "")
    for a in p.get("activities") or []:
        add("활동", a[0], " · ".join(a[1:]))
    manual = [l for l in _git("log", "--format=%s").splitlines() if "자동 수집" not in l]
    add("프로젝트", "개인 허브(이 저장소)",
        f"2026-10-29 시작. 커밋 {len(_git('log', '--format=%h').splitlines())}개(직접 {len(manual)}개, 나머지는 매시간 자동 수집). "
        "Python 수집기(LMS·학사일정·규정) + Cloudflare Workers/Pages 대시보드(Access 로그인) + Claude 아침 조언. "
        "AI로 나가는 요청은 LiteLLM 게이트웨이 커스텀 가드레일이 개인정보를 가명표로 바꾸고 되돌림(사전+정규식+Layer 0).")
    if GUARD_EVAL.exists():
        rows = [l for l in GUARD_EVAL.read_text(encoding="utf-8").splitlines() if l.startswith("| **")]
        add("성과", "허브 PII 가드레일 평가(가짜 데이터 소규모)", " / ".join(rows), "reports/가드레일 평가.md")
    LAYER0_README = Path(os.environ.get("HUB_LAYER0_DIR") or DEFAULT_LAYER0) / "README.md"
    if LAYER0_README.exists():
        t = LAYER0_README.read_text(encoding="utf-8")
        sec = t.split("## 핵심 결과", 1)[-1].split("##", 1)[0]
        rows = [l for l in sec.splitlines() if l.startswith("|") and "---" not in l]
        add("성과", "한국어 PII 가드레일 Layer 0 평가(README 기준, 10,000건 stratified)", " / ".join(rows))
    c = p.get("career") or {}
    if c:
        add("목표", c.get("title", "진로"), c.get("note", ""))
        for k, v in c.get("facts") or []:
            add("목표 요건", k, v)
        for row in c.get("checklist") or []:
            add("준비 상태", row[0], " · ".join(str(x) for x in row[1:] if x))
    for f in p.get("feedback") or []:
        add("지난 피드백", "Claude 피드백(profile.json)", f.get("text", ""))
    for q in p.get("ask") or []:
        add("모르는 것", "아직 확인 안 된 것", q)
    # '이력' 탭 메모 칸에 내가 직접 적은 답(역할·결과 등). '확인 필요'를 채우는 길이다. 프로필 기록보다 새 정보일 수 있다.
    try:
        memos = json.loads((PRIVATE / "memos.json").read_text(encoding="utf-8")).get("memos") or []
    except (OSError, ValueError):
        memos = []
    for m in memos:
        if m.get("course") == "이력":
            add("내가 답함", f"이력 메모 {str(m.get('at', ''))[:10]}", str(m.get("text", ""))[:600])
    return ev


def evidence_text(ev):
    return "\n".join(f"[{e['id']}] ({e['kind']}) {e['label']}: {e['text']}" for e in ev)


def check(text, ids):
    """근거 검사: CHECKED 제목 아래의 목록 줄·표 줄에 근거 번호가 없거나 없는 번호면 표시를 붙인다 → (고친 글, 없음 수, 없는 번호 수)."""
    out, section, missing, bad = [], "", 0, 0
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("## "):
            section = s
        is_row = s.startswith(("- ", "* ")) or (s.startswith("|") and not re.fullmatch(r"\|[\s:|-]+\|?", s))
        if section in CHECKED and is_row and not s.startswith("| 요건"):
            cites = [x.strip() for m in CITE.finditer(s) for x in m.group(1).split(",")]
            if not cites:
                line += " ⚠근거 없음"
                missing += 1
            elif any(c not in ids for c in cites):
                line += " ⚠없는 근거"
                bad += 1
        out.append(line)
    return "\n".join(out), missing, bad


def run(dry_run=False):
    ev = collect()
    body = "근거 목록이에요. 이것만 써서 형식대로 써 주세요.\n\n" + evidence_text(ev)
    if dry_run:
        from .guard.pii import HubGuard, Vault
        g = HubGuard.from_hub()
        masked, found = g.mask(body, Vault())
        print(masked)
        print(f"\n근거 {len(ev)}개 · 가린 것: {g.audit(found)['by_kind']}")
        return 0
    try:
        r = gateway.ask(SYSTEM, body, max_tokens=16000, timeout=600)
    except gateway.GatewayError as e:
        print(e, file=sys.stderr)
        return 1
    text, missing, bad = check(r["text"], {e["id"] for e in ev})
    result = {
        "generated_at": now().isoformat(timespec="seconds"),
        "model": r["model"],
        "text": text,
        "evidence": ev,
        "checks": {"unsupported": missing, "unknown_ref": bad, "evidence": len(ev)},
        "guard": r["guard"],
        "usage": r["usage"],
    }
    write_text(OUT, json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    try:
        from . import cloudsync
        if cloudsync.push(json.loads((DATA / "lms.json").read_text(encoding="utf-8"))):
            print("[클라우드] 대시보드에 올림")
    except Exception as e:
        print(f"[경고] 클라우드에 올리기 실패, 다음 수집 때 올라가요: {e}", file=sys.stderr)
    print(text)
    g = r["guard"]
    print(f"\n[검사] 근거 {len(ev)}개 · 근거 없는 줄 {missing} · 없는 근거 {bad}")
    print(f"[가드] 가림 {g['masked_total']}개 {g['masked']} · 되돌림 {g['restored']} · 새어 나옴 {g['leaks']} · 토큰 {r['usage']}")
    return 0
