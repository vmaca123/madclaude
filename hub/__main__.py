"""사용법:
  python -m hub sync        학사일정·공지·LMS를 모으고 브리핑·캘린더 파일을 만든다(알림 포함)
  python -m hub sync --quiet  알림 없이 모으기만
  python -m hub check-lms   LMS 토큰이 맞는지 확인
  python -m hub advice      Claude 아침 조언(PII 가드레일 게이트웨이 경유) → data/private/advice.json
  python -m hub advice --dry-run  Claude를 부르지 않고 무엇이 가려져 나갈지만 보기
  python -m hub activity    Claude Code 대화 기록(시각·폴더만)으로 언제 무엇에 빠져 있었나 → data/private/activity.json
"""
import argparse
import sys

from . import archive, cloudsync, digest, gitsync, ics, notify, page, publish
from .collectors import benefits, lms, school_calendar, school_notices, school_regulations, school_rules
from .common import ROOT, load_dotenv, load_json, now, save_json, write_text

MAX_NOTICES = 400
MAX_SUMMARIES = 10  # 한 번에 본문을 새로 읽어 올 공지 수(학교 서버에 부담 안 주게)
LOG = ROOT / "logs" / "sync.log"
MAX_LOG = 1_000_000  # 넘으면 sync.old.log로 넘기고 새로 쓴다.


def _warn(what, err):
    print(f"[경고] {what} 수집 실패, 이전 데이터를 씀: {err}", file=sys.stderr)


def sync(quiet=False):
    current = now()
    state = load_json("state.json", {})
    first_run = "seen" not in state  # 처음엔 기존 공지를 '이미 본 것'으로만 표시하고 알리지 않는다.
    problems = []  # 이번에 수집이 실패해 이전 데이터를 쓴 소스. 대시보드 상태줄에 '멈춤'으로 뜬다.

    try:
        calendar = school_calendar.collect()
        save_json("school_calendar.json", calendar)
    except Exception as e:
        _warn("학사일정", e)
        problems.append("학사일정")
        calendar = load_json("school_calendar.json", [])

    stored = {n["id"]: n for n in load_json("notices.json", [])}
    fetched = 0
    for n in school_notices.collect():
        old = stored.get(n["id"], {})
        n["first_seen"] = old.get("first_seen") or current.date().isoformat()
        if old.get("summary"):
            n["summary"] = old["summary"]
        elif not old and not first_run and fetched < MAX_SUMMARIES:
            n["summary"] = school_notices.fetch_summary(n)
            fetched += 1
        stored[n["id"]] = n
    notices = sorted(stored.values(), key=lambda n: (n["date"], n["id"]), reverse=True)[:MAX_NOTICES]
    save_json("notices.json", notices)

    try:
        lms_data = lms.collect()
        if lms_data is not None:
            save_json("lms.json", lms_data)
    except Exception as e:  # 토큰 만료·학교 차단 등. 브리핑은 이전 데이터로 계속 만든다.
        _warn("LMS", e)
        problems.append("LMS")
        lms_data = load_json("lms.json", None)

    try:
        archive.update()  # 메시지 본문은 PC(data/private)에만 보관한다.
    except Exception as e:
        print(f"[경고] 메시지 보관 실패: {e}", file=sys.stderr)

    rule_changes = []  # 학교 안내·규정은 하루 한 번만 확인한다(각 모듈이 날짜로 막는다).
    for name, collector in (("학교 안내", school_rules), ("규정집", school_regulations)):
        try:
            rule_changes += collector.collect()
        except Exception as e:
            print(f"[경고] {name} 확인 실패: {e}", file=sys.stderr)
    try:  # 받을 수 있는 정부·지자체 지원(보조금24). 하루 한 번, 키(DATA_GO_KR_KEY)가 있을 때만.
        new_benefits = benefits.collect()
    except Exception as e:
        print(f"[경고] 지원(보조금24) 확인 실패: {e}", file=sys.stderr)
        new_benefits = []

    write_text(ROOT / "digest" / "today.md", digest.build(calendar, notices, lms_data, current, rule_changes))
    write_text(ROOT / "out" / "site" / "index.html", page.build(calendar, notices, lms_data, current, problems))
    write_text(ROOT / "out" / "jbu.ics", ics.build(calendar, (lms_data or {}).get("items", [])))
    site = " · 대시보드 배포" if publish.publish() else ""
    # 학교 LMS가 클라우드(Cloudflare) 요청을 거부할 때가 있어서, PC가 받은 LMS·메시지 본문을 클라우드 대시보드에 올린다.
    if "LMS" not in problems and cloudsync.push(lms_data):
        site += " · 클라우드에 LMS 올림"
    memos_changed = cloudsync.pull_memos()  # 대시보드에서 적은 메모 → data/private/memos.json
    if memos_changed:
        site += " · 메모 받음"
    if cloudsync.pull_learn_state():  # '학습' 탭의 읽음·문제 기록 → data/private/learn_state.json
        site += " · 학습 기록 받음"
    cloudsync.pull_trend_saved()  # '트렌드' 탭에서 저장해 둔 항목 → data/private/trend_saved.json
    if gitsync.sync(force=bool(rule_changes) or memos_changed):  # 비공개 저장소(클라우드 사본)에 데이터를 올린다.
        site += " · 데이터 푸시"

    lms_status = "연결 안 됨" if lms_data is None else f"{lms_data['mode']} 모드, 항목 {len(lms_data['items'])}개"
    if quiet:  # 상태를 건드리지 않아서, 다음 일반 실행 때 알림이 나간다.
        print(f"학사일정 {len(calendar)}건 · 공지 {len(notices)}건 · LMS {lms_status} · 알림 생략(--quiet){site}")
        return

    seen = set(state.get("seen", []))
    reminded = set(state.get("reminded", []))
    new_notices = [] if first_run else [n for n in notices if n["id"] not in seen]
    notice_lines = []
    for n in new_notices[:15]:
        notice_lines.append(f"· [{n['board']}] {n['title']} <{n['url']}>")
        if n.get("summary"):
            notice_lines.append(f"  ↳ {n['summary']}")
    # LMS를 처음 연결한 날에는 기존 과제·공지를 '새것'으로 알리지 않는다.
    lms_lines = (notify.lms_changes(lms_data, state["lms"], current)
                 if lms_data is not None and "lms" in state else [])
    due_lines, due_keys = notify.lms_reminders(lms_data, current, reminded)
    cal_lines, cal_keys = notify.event_reminders(calendar, current.date(), reminded)
    sections = [
        (f"📌 **새 공지 {len(new_notices)}건**", notice_lines),
        ("📚 **LMS 변경**", lms_lines),
        ("⏰ **마감 알림**", due_lines),
        ("🗓 **학사일정**", cal_lines),
        (f"💸 **새로 찾은 지원 {len(new_benefits)}건**",
         [f"· {b['name']} ({b['org']}) — {b['deadline'] or '기한 확인'} <{b['url']}>" for b in new_benefits[:10]]),
    ]

    sent = False
    if notify.enabled() and any(lines for _, lines in sections):
        try:
            notify.send(sections)
            sent = True
        except Exception as e:
            # 상태를 저장하지 않고 끝내서 다음 실행 때 같은 알림을 다시 보낸다.
            print(f"[경고] Discord 전송 실패, 다음 실행 때 다시 보냄: {e}", file=sys.stderr)
            return

    # 여기까지 왔으면 보냈거나, 보낼 게 없거나, 알림이 꺼져 있다.
    if sent:
        reminded |= set(due_keys) | set(cal_keys)
    alive = notify.reminder_bases(lms_data, calendar)
    new_state = {
        "seen": sorted({n["id"] for n in notices}),
        "reminded": sorted(k for k in reminded if k.rsplit(":", 1)[0] in alive),
    }
    if lms_data is not None:
        new_state["lms"] = notify.lms_snapshot(lms_data)
    elif "lms" in state:
        new_state["lms"] = state["lms"]
    save_json("state.json", new_state)

    print(f"학사일정 {len(calendar)}건 · 공지 {len(notices)}건(새 {len(new_notices)}) · LMS {lms_status}"
          f" · 알림 {'보냄' if sent else '없음'}{site}")


def _log_to_file():
    """pythonw(작업 스케줄러)로 돌면 콘솔이 없어 sys.stdout이 None이다. 출력과 오류를 로그 파일로 보낸다."""
    LOG.parent.mkdir(exist_ok=True)
    if LOG.exists() and LOG.stat().st_size > MAX_LOG:
        LOG.replace(LOG.with_name("sync.old.log"))
    sys.stdout = sys.stderr = open(LOG, "a", encoding="utf-8")
    print(f"\n[{now():%Y-%m-%d %H:%M}]")


def main():
    if sys.stdout is None:
        _log_to_file()
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    load_dotenv()
    parser = argparse.ArgumentParser(prog="python -m hub")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_sync = sub.add_parser("sync")
    p_sync.add_argument("--quiet", action="store_true", help="알림을 보내지 않는다")
    sub.add_parser("check-lms")
    sub.add_parser("activity")
    p_adv = sub.add_parser("advice")
    p_adv.add_argument("--dry-run", action="store_true", help="Claude를 부르지 않고 가린 결과만 보여 준다")
    p_pf = sub.add_parser("portfolio")
    p_pf.add_argument("--dry-run", action="store_true", help="Claude를 부르지 않고 근거와 가려질 개수만 보여 준다")
    args = parser.parse_args()
    if args.cmd == "activity":
        from . import activity
        sys.exit(activity.run())
    if args.cmd == "portfolio":
        from . import portfolio
        sys.exit(portfolio.run(dry_run=args.dry_run))
    if args.cmd == "sync":
        sync(quiet=args.quiet)
    elif args.cmd == "advice":
        from . import advice
        sys.exit(advice.run(dry_run=args.dry_run))
    else:
        print(lms.check())


if __name__ == "__main__":
    main()
