"""받을 수 있는 정부·지자체 지원 찾기: 보조금24(행정안전부 '대한민국 공공서비스(혜택) 정보', 공공데이터포털 15113968).

하루 한 번 전체 목록(약 1만 건)과 지원조건을 받아, '나'(profile.json의 생일·사는 곳)에 맞는 것만 남긴다.
- 지역: 중앙부처·공공기관 것 + 지자체 것 중 내 도(도 본청)·내 시 것만. "<내 시> 제외" 같은 문구가 있으면 뺀다.
- 지원조건: 나이 범위에 지금 나이가 안 들면 빼고, 대상이 임산부·농어업인·사업자처럼 나와 상관없는 것만이면 뺀다.
- 그다음 청년·대학생·교통·장학·취업 같은 말로 점수를 매겨 관련 있는 것만 남긴다(전 국민 대상 일반 서비스는 뺀다).
결과: data/private/benefits.json(대시보드 '돈' 탭이 KV benefits로 받아 보여 준다). 처음 보는 항목은 새 지원으로 알린다.
인증키: .env의 DATA_GO_KR_KEY(공공데이터포털 일반 인증키, Decoding). URL이 아니라 Authorization 헤더로 보낸다(로그에 안 남게).
"""
import json
import os
import re
import sys
import urllib.parse
from datetime import date

from ..common import DATA, fetch, now, write_text

API = "https://api.odcloud.kr/api/gov24/v3"
OUT = DATA / "private" / "benefits.json"
NOTES = DATA / "private" / "benefits_notes.json"  # 직접 확인한 예외(API 글에 없는 "<내 시> 제외" 등). {서비스ID: {"hide": bool, "note": 글}}
PROFILE = DATA / "private" / "profile.json"
PER_PAGE = 1000
MAX_PAGES = 40  # 안전장치(약 1만 1천 건이면 12쪽)
KEEP = 80  # 대시보드에 남길 최대 개수

# 지원조건 코드(supportConditions). 값이 "Y"면 그 조건의 사람이 대상.
MINE_PERSON = {"JA0320", "JA0326", "JA0322"}  # 대학생/대학원생, 근로자/직장인, 해당사항없음
OTHER_PERSON = {"JA0301", "JA0302", "JA0303", "JA0313", "JA0314", "JA0315", "JA0316", "JA0317", "JA0318",
                "JA0319", "JA0327", "JA0328", "JA0329", "JA0330"}
MINE_HOUSE = {"JA0410"}  # 해당사항없음(가족과 삶)
UNKNOWN_HOUSE = {"JA0412", "JA0413", "JA0414"}  # 무주택세대·신규전입·확대가족: 내가 해당하는지 모름 → 남기되 '확인 필요'
OTHER_HOUSE = {"JA0401", "JA0402", "JA0403", "JA0404", "JA0411"}
BUSINESS = {"JA1101", "JA1102", "JA1103", "JA1201", "JA1202", "JA1299", "JA2101", "JA2102", "JA2103",
            "JA2201", "JA2202", "JA2203", "JA2299"}
INCOME = {"JA0201": "중위소득 50% 이하", "JA0202": "51~75%", "JA0203": "76~100%", "JA0204": "101~200%", "JA0205": "200% 초과"}

# 점수: 제목·요약·대상에 있으면 더한다. 합이 0이면 나와 관련 없다고 보고 뺀다.
WORDS = [(r"청년", 3), (r"대학생|대학원생|재학생", 3), (r"장학|학자금", 3), (r"대중교통|교통비|K-?패스", 3),
         (r"월세|주거|전세", 1), (r"취업|구직|일자리|면접|자격증|시험 응시", 2), (r"국가근로|근로장학", 3),
         (r"마음건강|심리|상담", 1), (r"문화|체육|여행", 1), (r"채무|신용회복|대출 이자|이자 지원", 2)]
SKIP_USER = re.compile(r"법인|시설|단체|소상공인")
# 이름·요약에 이런 말이 있으면 다른 처지의 사람 대상이라 뺀다(지원조건 코드에 안 잡히는 것들).
NOT_ME = re.compile(r"건설근로자|건설노동자|농어촌|농업|농촌|농식품|농림|어업|어촌|산림|스마트팜|귀농|귀어|장병|군 복무|군복무|제대군인|"
                    r"사망|장애|고졸|후학습|특기|체육|스포츠|대학원|두뇌한국|학점은행|해외취업|해외인턴|푸드트럭|창업|다문화|"
                    r"북한이탈|한부모|보훈|임산부|출산|난임|중소기업 재직|재직자|외국인|노인|어르신|청소년|아동|급식|텃밭|사회복무|화재|돌봄|"
                    r"상수도|하수도|해양|안전체험|선원|발전소|교직원|폭력피해|전기안전|특허")
# 학자금 대출을 이미 연체·상환 중인 사람용 관리 제도. 우선순위는 낮게.
LOAN_ADMIN = re.compile(r"상환|채무|연체|신용도|기한이익|손해금|지연배상|이자면제|포인트 상환|정상화")


def _key():
    return os.environ.get("DATA_GO_KR_KEY", "").strip()


def _me():
    """profile.json의 '생일'·'사는 곳' 줄에서 나이·지역을 읽는다."""
    rows = dict((r[0], r[1]) for r in json.loads(PROFILE.read_text(encoding="utf-8")).get("summary", []))
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", rows.get("생일", ""))
    birth = date(int(m[1]), int(m[2]), int(m[3])) if m else None
    today = now().date()
    age = (today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))) if birth else None
    home = rows.get("사는 곳", "")
    prov = re.search(r"([가-힣]+(?:특별자치도|특별자치시|특별시|광역시|도))", home)
    city = re.search(r"([가-힣]+시|[가-힣]+군)", home.replace(prov[1], "") if prov else home)
    return {"age": age, "province": prov[1] if prov else "", "city": (city[1][:-1] if city else "")}


def _get(path, page):
    url = f"{API}/{path}?" + urllib.parse.urlencode({"page": page, "perPage": PER_PAGE, "returnType": "JSON"})
    body, _ = fetch(url, headers={"Authorization": f"Infuser {_key()}"}, timeout=60)
    return json.loads(body)


def _all(path):
    rows = []
    for page in range(1, MAX_PAGES + 1):
        r = _get(path, page)
        rows += r.get("data") or []
        if len(rows) >= (r.get("totalCount") or 0) or not r.get("data"):
            break
    return rows


CENTRAL = {"중앙행정기관", "공공기관"}  # 소관기관유형. 나머지(시군구·광역시도·지방공기업·지방출자_출연기관·교육청)는 지역 것


def _region_ok(s, me):
    """중앙부처·공공기관 것은 통과. 지역 것은 내 시(예: 'OO도 OO시') 것과 도 본청·도 산하(OO도, OO도교육청, OO○○재단) 것만.
    'OO도 △△시'처럼 다른 시군 이름이 붙은 것은 뺀다."""
    org, kind = (s.get("소관기관명") or "").strip(), s.get("소관기관유형") or ""
    if kind in CENTRAL:
        return True
    if me["city"] and me["city"] in org:
        return True
    prov = me["province"]  # 예: OO도
    if not prov:
        return False
    short = prov[:-1] if prov.endswith("도") else prov  # OO
    if not org.startswith(short):
        return False
    return not re.match(rf"{prov}\s*\S+[시군구]$|{prov}\s+\S+[시군구]\s", org)


def _stale(s):
    """신청기한에 적힌 연도가 모두 올해보다 앞이면 지난 사업으로 본다(상시·연도 없는 것은 그대로 둔다)."""
    years = [int(y) for y in re.findall(r"(20\d\d)", s.get("신청기한") or "")]
    years += [2000 + int(y) for y in re.findall(r"'(\d\d)\.", s.get("신청기한") or "")]
    return bool(years) and max(years) < now().year


def _check(s, cond, me):
    """(남길지, 이유 목록, 확인할 것 목록)."""
    why, warn = [], []
    text = " ".join(str(s.get(k) or "") for k in ("서비스명", "서비스목적요약", "지원대상", "선정기준"))
    if SKIP_USER.search(s.get("사용자구분") or "") and "개인" not in (s.get("사용자구분") or ""):
        return False, [], []
    # 도·중앙 사업인데 "<내 시> 제외"라고 적힌 것(예: 도 청년기본소득). 내 시 자체 사업은 '제외' 문구가 다른 뜻일 수 있어 안 본다.
    city = me["city"]
    if city and city not in (s.get("소관기관명") or "") and re.search(f"{city}[^\n]{{0,15}}제외|제외[^\n]{{0,20}}{city}", text):
        return False, [], []
    c = cond or {}
    y = {k for k, v in c.items() if str(v).upper() == "Y"}
    lo, hi = c.get("JA0110"), c.get("JA0111")
    if me["age"] is not None and (lo or hi):
        lo, hi = int(lo or 0), int(hi or 200)
        if not lo <= me["age"] <= hi:
            return False, [], []
        if hi < 120:
            why.append(f"만 {lo}~{hi}세 대상(나: 만 {me['age']}세)")
    if y & BUSINESS:
        return False, [], []
    person = y & (MINE_PERSON | OTHER_PERSON)
    if person and not person & MINE_PERSON:
        return False, [], []
    if "JA0320" in y:
        why.append("대학생 대상")
    house = y & (MINE_HOUSE | UNKNOWN_HOUSE | OTHER_HOUSE)
    if house and not house & (MINE_HOUSE | UNKNOWN_HOUSE):
        return False, [], []
    if house & UNKNOWN_HOUSE and not house & MINE_HOUSE:
        warn.append("가구 조건 확인(무주택·전입 등)")
    inc = [INCOME[k] for k in INCOME if k in y]
    if inc and len(inc) < len(INCOME):
        warn.append("소득 기준: " + ", ".join(inc))
    head = " ".join(str(s.get(k) or "") for k in ("서비스명", "서비스목적요약"))
    if NOT_ME.search(head):
        return False, [], []
    score = sum(w for pat, w in WORDS if re.search(pat, text))
    youth_age = any(w.startswith("만 ") for w in why) and int(c.get("JA0111") or 200) <= 39
    if score < 3 and not youth_age:  # 청년·대학생·장학·교통 같은 말이 없고 청년 나이 제한도 없으면 일반 서비스로 보고 뺀다
        return False, [], []
    local = 3 if (me["city"] and me["city"] in (s.get("소관기관명") or "")) or (me["province"] and (s.get("소관기관명") or "").startswith(me["province"][:2])) else 0
    if local:
        why.append(f"{s.get('소관기관명')} 사업")
    s["_score"] = score + (2 if why else 0) + local - (4 if LOAN_ADMIN.search(head) else 0)
    if not _region_ok(s, me) or _stale(s):
        return False, [], []
    return True, why, warn


# ── 온통청년(한국고용정보원 청년정책 API) ──
# 키: .env의 YOUTHCENTER_KEY(온통청년 마이페이지 > 오픈API에서 신청, 담당자 심사 뒤 발급). 공공데이터포털 키와 다르다.
# 규격(2026-10 바뀐 것): GET /go/ythip/getPlcy?apiKeyNm&pageNum&pageSize&rtnType=json → result.pagging.totCount, result.youthPolicyList
YOUTH_API = "https://www.youthcenter.go.kr/go/ythip/getPlcy"
YOUTH_PAGE = 100
YOUTH_OK_SCHOOL = {"0049005", "0049006", "0049010"}  # 대학 재학·졸업예정·제한없음
YOUTH_OK_JOB = {"0013001", "0013003", "0013005", "0013007", "0013009", "0013010"}  # 재직·미취업·일용·단기근로·기타·제한없음
YOUTH_OK_SPECIAL = {"0014009", "0014010"}  # 특화 조건 기타·제한없음
CITY_ZIP = {}  # 시 이름 → 법정시군구 코드 앞자리. 예: {"수원": ("4111",)}(수원시 41110, 장안구 41111 …). 비우면 지역으로 거르지 않는다


def _youth_key():
    return os.environ.get("YOUTHCENTER_KEY", "").strip()


def _youth_all():
    import time
    rows, total, page = [], None, 1
    while total is None or len(rows) < total:
        url = YOUTH_API + "?" + urllib.parse.urlencode({"apiKeyNm": _youth_key(), "pageNum": page, "pageSize": YOUTH_PAGE, "rtnType": "json"})
        for attempt in range(4):  # 가끔 500 HTML이나 e002를 준다는 보고가 있어 몇 번 다시 해 본다
            try:
                r = json.loads(fetch(url, timeout=60)[0])
                break
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(attempt + 1)
        res = r.get("result") or {}
        got = res.get("youthPolicyList") or []
        total = int((res.get("pagging") or {}).get("totCount") or 0)
        rows += got
        if not got or page > 100:
            break
        page += 1
        time.sleep(0.2)
    return rows


def _codes(v):
    return {x.strip() for x in str(v or "").split(",") if x.strip()}


def _ymd_end(text):
    """'20260101 ~ 20261231' 같은 글에서 마지막 날짜. 없으면 None."""
    ds = re.findall(r"(20\d{6})", str(text or ""))
    return ds[-1] if ds else None


def _youth_check(p, me):
    why, warn = [], []
    text = " ".join(str(p.get(k) or "") for k in ("plcyNm", "plcyKywdNm", "plcyExplnCn", "plcySprtCn", "addAplyQlfcCndCn"))
    head = " ".join(str(p.get(k) or "") for k in ("plcyNm", "plcyExplnCn"))
    if p.get("aplyPrdSeCd") == "0057003" or NOT_ME.search(head):  # 마감
        return None
    end = _ymd_end(p.get("aplyYmd")) or (p.get("bizPrdEndYmd") or None)
    if end and re.fullmatch(r"20\d{6}", str(end)) and str(end) < now().strftime("%Y%m%d"):
        return None
    zips = _codes(p.get("zipCd"))
    mine = CITY_ZIP.get(me["city"], ())
    local = any(z.startswith(m) for z in zips for m in mine)
    if p.get("pvsnInstGroupCd") == "0054002" and zips and not local and len(zips) < 200:  # 다른 지역 지자체 정책
        return None
    lo, hi = int(p.get("sprtTrgtMinAge") or 0), int(p.get("sprtTrgtMaxAge") or 0)
    if me["age"] is not None and hi > 0:
        if not lo <= me["age"] <= hi:
            return None
        why.append(f"만 {lo}~{hi}세 대상(나: 만 {me['age']}세)")
    for field, ok in (("schoolCd", YOUTH_OK_SCHOOL), ("jobCd", YOUTH_OK_JOB), ("sbizCd", YOUTH_OK_SPECIAL)):
        cs = _codes(p.get(field))
        if cs and not cs & ok:
            return None
    if p.get("mrgSttsCd") == "0055001":  # 기혼만
        return None
    if p.get("earnCndSeCd") == "0043002":
        warn.append("소득 기준 있음" + (f"({p.get('earnMinAmt')}~{p.get('earnMaxAmt')}만원)" if p.get("earnMaxAmt") else ""))
    if local and len(zips) < 200:
        why.append(f"{me['city']}시 대상")
    score = sum(w for pat, w in WORDS if re.search(pat, text)) + (3 if local and len(zips) < 200 else 0) + (2 if hi and hi <= 39 else 0)
    score -= 4 if LOAN_ADMIN.search(head) else 0
    if score < 3:
        return None
    url = next((u for u in (p.get("aplyUrlAddr"), p.get("refUrlAddr1"), p.get("refUrlAddr2")) if str(u or "").startswith("https://")), "")
    return {
        "id": f"y:{p.get('plcyNo')}", "name": (p.get("plcyNm") or "").strip(), "org": p.get("sprvsnInstCdNm") or p.get("operInstCdNm") or "",
        "summary": (p.get("plcyExplnCn") or "").strip()[:200], "target": (p.get("addAplyQlfcCndCn") or "").strip()[:300],
        "support": (p.get("plcySprtCn") or "").strip()[:300], "how": (p.get("plcyAplyMthdCn") or "").strip()[:150],
        "deadline": ("상시" if p.get("aplyPrdSeCd") == "0057002" else (p.get("aplyYmd") or "").strip())[:80], "url": url,
        "field": " > ".join(x for x in (p.get("lclsfNm"), p.get("mclsfNm")) if x), "why": why, "check": warn, "score": score,
        "updated": p.get("lastMdfcnDt") or "", "source": "온통청년",
    }


def _norm(name):
    return re.sub(r"[\s()\[\]·ㆍ\-]|지원사업|지원", "", name or "")


def collect(force=False):
    """하루 한 번. 보조금24(DATA_GO_KR_KEY)와 온통청년(YOUTHCENTER_KEY) 중 키가 있는 것만 돈다.
    새로 찾은 지원 목록을 돌려준다(알림용). 어떤 출처를 처음 붙인 날은 그 출처 것을 '새것'으로 알리지 않는다."""
    if not _key() and not _youth_key():
        return []
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    today = now().date().isoformat()
    if not force and old.get("checked") == today:
        return []
    me = _me()
    notes = json.loads(NOTES.read_text(encoding="utf-8")) if NOTES.exists() else {}
    seen_before = {i["id"]: i for i in old.get("items", [])}
    had = {i.get("source", "보조금24") for i in old.get("items", [])}
    items, totals = [], {}
    if _key():
        services = _all("serviceList")
        conds = {c.get("서비스ID"): c for c in _all("supportConditions")}
        totals["보조금24"] = len(services)
        for s in services:
            ok, why, warn = _check(s, conds.get(s.get("서비스ID")), me)
            if not ok:
                continue
            items.append({
                "id": s.get("서비스ID"), "name": (s.get("서비스명") or "").strip(), "org": s.get("소관기관명") or "",
                "summary": (s.get("서비스목적요약") or "").strip()[:200], "target": (s.get("지원대상") or "").strip()[:300],
                "support": (s.get("지원내용") or "").strip()[:300], "how": (s.get("신청방법") or "").strip()[:150],
                "deadline": (s.get("신청기한") or "").strip()[:80], "url": s.get("상세조회URL") or "",
                "field": s.get("서비스분야") or "", "why": why, "check": warn, "score": s["_score"],
                "updated": s.get("수정일시") or "", "source": "보조금24",
            })
    if _youth_key():
        try:
            pols = _youth_all()
            totals["온통청년"] = len(pols)
            names = {_norm(i["name"]) for i in items}
            for p in pols:
                it = _youth_check(p, me)
                if it and _norm(it["name"]) not in names:  # 보조금24에 같은 이름이 있으면 그쪽 하나만
                    items.append(it)
                    names.add(_norm(it["name"]))
        except Exception as e:  # 온통청년이 죽어도 보조금24 결과는 살린다
            print(f"[경고] 온통청년 확인 실패: {e}", file=sys.stderr)
    for it in items:
        note = notes.get(it["id"]) or {}
        it["hide"] = bool(note.get("hide"))
        if note.get("note"):
            it["check"] = ["⚠ " + note["note"]] + it["check"]
            it["score"] -= 5  # 지금은 못 받는 것은 아래로
        it["first_seen"] = (seen_before.get(it["id"]) or {}).get("first_seen") or today
    items = sorted((i for i in items if not i.pop("hide")), key=lambda i: (-i["score"], i["name"]))[:KEEP]
    new = [i for i in items if i["id"] not in seen_before and i["source"] in had]
    out = {"checked": today, "source": " + ".join(totals) or "없음", "me": me,
           "total": sum(totals.values()), "totals": totals, "matched": len(items), "items": items}
    write_text(OUT, json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(f"[지원] {', '.join(f'{k} {v}건' for k, v in totals.items())} 중 {len(items)}건 맞음(새 {len(new)})", file=sys.stderr)
    return new
