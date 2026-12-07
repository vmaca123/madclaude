"""inbox의 Google Play 주문 CSV를 앱별·월별로 요약해 data/private/spending.json을 쓴다.

입력: inbox/google_play_account*.csv(크롬에서 뽑은 원본, 저장소에 안 올림),
      data/private/app_names.json(아이콘 주소 → 앱 이름·분류. 주문 내역에 앱 이름이 없어서 사람이 붙인다).
취소·환불 표시가 있는 주문과 0원 주문은 뺀다. 대시보드 '돈' 탭이 이 요약을 보여 준다.
"""
import csv
import json
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = "AI·도구"


def load_rows():
    rows = []
    for path in sorted((ROOT / "inbox").glob("google_play_account*.csv")):
        with open(path, encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                won = r["실제결제"] or "0"
                if not r["상태"] and won.isdigit() and int(won) > 0:
                    r["won"] = int(won)
                    rows.append(r)
    return rows


def main():
    names = json.loads((ROOT / "data/private/app_names.json").read_text(encoding="utf-8"))
    rows = load_rows()
    today = date.today()
    cut = (today - timedelta(days=365)).isoformat()
    for r in rows:
        app = names.get(r["아이콘"], {})
        r["app"] = app.get("name", "이름 모름")
        r["cat"] = app.get("category", "기타")

    recent = [r for r in rows if r["날짜"] >= cut]
    months = defaultdict(lambda: defaultdict(int))
    for r in recent:
        months[r["날짜"][:7]][r["cat"]] += r["won"]
    cats = defaultdict(int)
    for r in recent:
        cats[r["cat"]] += r["won"]
    by_year = defaultdict(int)
    for r in rows:
        by_year[r["날짜"][:4]] += r["won"]
    apps = defaultdict(lambda: {"year": 0, "total": 0, "count": 0, "last": "", "category": ""})
    for r in rows:
        a = apps[r["app"]]
        a["total"] += r["won"]
        a["count"] += 1
        a["last"] = max(a["last"], r["날짜"])
        a["category"] = r["cat"]
        if r["날짜"] >= cut:
            a["year"] += r["won"]
    data = {
        "updated": today.isoformat(),
        "note": "Google Play 주문 합계(취소·0원 제외). 원본 CSV는 PC inbox에만 있다.",
        "range": [min(r["날짜"] for r in rows), max(r["날짜"] for r in rows)],
        "total_won": sum(r["won"] for r in rows),
        "year_won": sum(r["won"] for r in recent),
        "by_category": dict(sorted(cats.items(), key=lambda x: -x[1])),
        "by_year": dict(sorted(by_year.items())),
        "months": {m: dict(v) for m, v in sorted(months.items())},
        "apps": [{"name": k, **v} for k, v in sorted(apps.items(), key=lambda x: (-x[1]["year"], -x[1]["total"]))],
    }
    out = ROOT / "data/private/spending.json"
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"주문 {len(rows)}건, 최근 1년 {data['year_won']:,}원 → {out}")


if __name__ == "__main__":
    main()
