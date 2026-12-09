// 모은 데이터로 대시보드 한 장을 만든다. Python hub/page.py와 hub/digest.py의 마감 계산을 옮겼다.
// 자바스크립트 없는 정적 HTML이고, 모든 글자는 escapeHtml을 거친다. 누가 볼 수 있는지는 Cloudflare Access가 정한다.
// '읽음 표시·완료로 표시' 버튼은 같은 사이트의 /mark로 보내는 폼이다(표시는 대시보드에만 남고 LMS는 안 바뀐다).
import { addDays, dayLabel, dday, daysBetween, escapeHtml as esc, kstDate, kstIso } from "./util.js";

export const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const SKIP_TITLES = ["수업 일수"]; // 대시보드에 띄울 필요 없는 학사일정
const ACTION_WORDS = ["신청", "등록", "정정", "고사", "평가", "마감", "제출", "휴학", "복학", "전과"];
const ICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>📌</text></svg>";
const STYLE = `
:root{color-scheme:light dark;--bg:#f3f1ec;--fg:#191d27;--muted:#646b78;--card:#fff;--line:#e3dfd6;--grid:#eeebe4;--link:#3a4bd6;
--accent:#4b44e0;--accent-bg:#ecebff;--ai1:#5b54f0;--ai2:#0ea5a4;--shadow:0 1px 2px rgba(25,29,39,.04),0 4px 14px rgba(25,29,39,.05);
--cls:#3451d1;--cls-bg:#e6eaff;--work:#9a5b0b;--work-bg:#fbecd2;--club:#23704a;--club-bg:#dff2e6;
--warn:#9a5b0b;--warn-bg:#fbecd2;--bad:#c53030;--bad-bg:#fde5e5;--c1:#3451d1;--c2:#b5700f;--c3:#1b8a70}
@media (prefers-color-scheme:dark){:root{--bg:#0b0f15;--fg:#e7eaf0;--muted:#939cab;--card:#131922;--line:#232b37;--grid:#19202b;--link:#a3afff;
--accent:#9b96ff;--accent-bg:#1b1d3a;--ai1:#8b85ff;--ai2:#2dd4bf;--shadow:none;
--cls:#a9b8ff;--cls-bg:#1d2746;--work:#e8b04b;--work-bg:#35280f;--club:#6bcb8f;--club-bg:#14301f;
--warn:#e8b04b;--warn-bg:#35280f;--bad:#f08a8a;--bad-bg:#3a1717;--c1:#6478f0;--c2:#b57d1c;--c3:#2f9c80}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 "Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
header,main{max-width:720px;margin:0 auto;padding:0 16px}
main{padding-bottom:48px}
.status{color:var(--muted);font-size:13px;margin:14px 0 20px}
.now p{margin:0}.label{color:var(--muted);font-size:13px}
.task{margin-top:4px!important;font-size:22px;line-height:1.35;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}
.task a{color:var(--fg);text-decoration:underline;text-decoration-color:var(--line);text-decoration-thickness:2px;text-underline-offset:5px}
h2{font-size:17px;letter-spacing:-.01em;margin:36px 0 10px}
ul{list-style:none;margin:0;padding:0}
li{padding:9px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.d{font-weight:700;font-variant-numeric:tabular-nums;margin-right:8px}
.warn{color:var(--warn)}.meta{color:var(--muted);font-size:13px}
.foot{max-width:720px;margin:8px auto 0;padding:14px 16px 24px;border-top:1px solid var(--grid);color:var(--muted);font-size:13px}.foot a{color:var(--muted);text-decoration:underline}
a{color:var(--link);text-decoration:none}
summary{cursor:pointer;color:var(--muted);font-size:14px;padding:8px 0}
.conv>summary{color:var(--fg);font-size:15px;padding:0}
.new{display:inline-block;margin-left:6px;padding:0 6px;border-radius:6px;background:var(--warn-bg);color:var(--warn);font-size:12px;font-weight:700}
.thread{margin:10px 0 2px;padding-left:12px;border-left:2px solid var(--line)}
.msg{margin:0 0 12px;white-space:pre-wrap;font-size:14px;line-height:1.65}
.chip{display:inline-block;font-size:12px;line-height:20px;padding:0 8px;border-radius:6px;background:var(--grid);color:var(--muted);white-space:nowrap}
.chip.x{background:var(--bad-bg);color:var(--bad)}.chip.w{background:var(--warn-bg);color:var(--warn)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.past,.past a,.past .chip{color:var(--muted)}
.act{display:inline;margin:0 0 0 6px}
.act button{font:inherit;font-size:12px;line-height:20px;padding:0 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--muted);cursor:pointer}
.k-cls{background:var(--cls-bg);color:var(--cls)}.k-work{background:var(--work-bg);color:var(--work)}
.k-club{background:var(--club-bg);color:var(--club)}.k-online{background:transparent;color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
.strip{position:relative;height:46px;margin:12px 0 2px;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;
background-image:repeating-linear-gradient(to right,transparent 0,transparent calc(100%/24*6 - 1px),var(--grid) calc(100%/24*6 - 1px),var(--grid) calc(100%/24*6))}
.strip .blk{position:absolute;top:7px;bottom:7px;border-radius:4px;font-size:12px;font-weight:600;line-height:32px;padding:0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.strip .blk.past{opacity:.45}
.nowline{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--bad);z-index:1}
.ticks{position:relative;height:18px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.ticks span{position:absolute;white-space:nowrap;transform:translateX(-50%)}.ticks span:first-child{transform:none}.ticks span:last-child{transform:translateX(-100%)}
.today li{display:grid;grid-template-columns:7.5em minmax(0,1fr);column-gap:10px;align-items:baseline}
.tt{display:grid;grid-template-columns:30px repeat(7,minmax(0,1fr));background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:11px}
.tt .hd{text-align:center;padding:7px 0;color:var(--muted);font-size:12px;border-bottom:1px solid var(--line)}
.tt .hd.on{color:var(--fg);font-weight:700}
.tt .hrs,.tt .col{position:relative}
.tt .col{border-left:1px solid var(--line);background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 17px,var(--grid) 17px,var(--grid) 18px)}
.tt .col.on{background-color:var(--grid)}
.tt .hrs span{position:absolute;right:5px;margin-top:-7px;color:var(--muted);font-variant-numeric:tabular-nums}
.tt .blk{position:absolute;left:2px;right:2px;border-radius:4px;padding:2px 4px;line-height:1.25;overflow:hidden;word-break:break-all}
.tt .blk b{display:block;font-weight:700}
.courses{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.course+.course{border-top:1px solid var(--line)}
.course>summary{list-style:none;display:grid;grid-template-columns:4px minmax(0,1fr);column-gap:14px;padding:14px 16px;color:var(--fg)}
.course>summary::-webkit-details-marker{display:none}
.course>summary::before{content:"";grid-row:1/span 3;border-radius:2px;background:var(--line)}
.course.x>summary::before{background:var(--bad)}.course.w>summary::before{background:var(--warn)}
.course>summary>*{grid-column:2}
.name{font-weight:700;font-size:16px;overflow-wrap:anywhere}
.next{margin:2px 0 0;font-size:14px;color:var(--muted);overflow-wrap:anywhere}
.cbody{padding:0 16px 10px 34px}
.cbody h3{font-size:13px;color:var(--muted);font-weight:600;margin:14px 0 2px}
.cbody li:last-child{border-bottom:0}
.alert{margin:0 0 18px;padding:10px 12px;border-radius:8px;background:var(--warn-bg);color:var(--warn);font-size:14px}
.memo{margin:8px 0 6px}
.memo textarea{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:14px;line-height:1.5;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);resize:vertical}
.memo button{margin-top:6px;font:inherit;font-size:13px;padding:4px 12px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg);cursor:pointer}
.sub{font-size:13px;color:var(--muted);font-weight:600;margin:14px 0 2px}
.tabs{max-width:720px;margin:0 auto;padding:10px 16px 0;display:flex;gap:18px;border-bottom:1px solid var(--line)}
.tabs a{color:var(--muted);font-weight:700;font-size:15px;padding:8px 0;margin-bottom:-1px;border-bottom:2px solid transparent}
.tabs a.on{color:var(--fg);border-bottom-color:var(--fg)}
.kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 18px;margin:0}
.kv dt{color:var(--muted);font-size:14px}.kv dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.me{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.fbs li{border:0;border-left:3px solid var(--line);padding:6px 0 6px 12px;margin:8px 0;font-size:15px}
.fbs li.x{border-left-color:var(--bad)}.fbs li.w{border-left-color:var(--warn)}
.tbl{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}
.tbl table{width:100%;border-collapse:collapse;font-size:14px}
.tbl th,.tbl td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.tbl th{color:var(--muted);font-weight:600;font-size:13px}.tbl tr:last-child td{border-bottom:0}
.tbl td.wrap{white-space:normal;min-width:12em}
.tbl td.wrap .chip{white-space:normal;line-height:1.5}.tbl td.num{text-align:right;font-variant-numeric:tabular-nums}
.s0{background:var(--line)}.s1{background:var(--c1)}.s2{background:var(--c2)}.s3{background:var(--c3)}
.flow{display:flex;gap:2px;height:30px;margin:10px 0 12px}.flow i{display:block;min-width:4px;border-radius:4px}
.legend{margin:0}.legend li{display:flex;align-items:center;gap:8px;padding:5px 0;border:0;font-size:15px}.legend li b{margin-left:auto;font-variant-numeric:tabular-nums}
.legend.row{display:flex;flex-wrap:wrap;gap:4px 16px;margin:6px 0}.legend.row li{padding:0;font-size:13px;color:var(--muted)}
.key{width:12px;height:12px;border-radius:3px;flex:none}
.bars{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px;align-items:end;height:190px;padding-top:18px;border-bottom:1px solid var(--line)}
.bar{position:relative;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;height:100%}
.bar i{display:block;min-height:2px}.bar i:first-of-type{border-radius:4px 4px 0 0}
.bar em{position:absolute;left:50%;transform:translateX(-50%);top:-16px;font-style:normal;font-size:11px;white-space:nowrap;color:var(--fg)}
.bar span{position:absolute;left:0;right:0;bottom:-20px;text-align:center;font-size:11px;color:var(--muted)}
.bars+.legend{margin-top:28px}
.hline{position:absolute;left:0;right:0;height:2px;margin-top:-1px;background:var(--bad);z-index:1}
.md{font-size:15px;line-height:1.65;overflow-wrap:anywhere}.md h3,.md h4{margin:18px 0 6px;font-size:16px}.md h4{font-size:15px}
.md p{margin:6px 0}.md ul,.md ol{margin:6px 0;padding-left:20px}.md ul{list-style:disc}.md ol{list-style:decimal}.md li{border:0;padding:2px 0;margin:0}
.md code{font-family:ui-monospace,Consolas,monospace;font-size:13px;background:var(--grid);padding:1px 4px;border-radius:4px}
.md pre{background:var(--grid);padding:10px 12px;border-radius:8px;overflow-x:auto;margin:8px 0}.md pre code{background:none;padding:0}
.md blockquote{margin:8px 0;padding-left:12px;border-left:3px solid var(--line);color:var(--muted)}
.md .tw{overflow-x:auto;margin:8px 0}.md table{border-collapse:collapse;font-size:13.5px}.md th,.md td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}.md th{background:var(--grid)}
details.old{border-top:1px solid var(--line);padding:8px 0}details.old>summary{cursor:pointer}
.prog{height:8px;border-radius:4px;background:var(--line);overflow:hidden;margin:6px 0 10px}.prog i{display:block;height:100%;background:var(--c3)}
.box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:10px 0}.box p{margin:0}
.box .big{font-size:18px;font-weight:700;margin:2px 0;overflow-wrap:anywhere}.box .md li{padding:3px 0}
.ls li{display:grid;grid-template-columns:1.4em minmax(0,1fr);column-gap:4px}.ls .ok{color:var(--c3);font-weight:700}.ls .dot{color:var(--link);font-size:10px;line-height:26px}
.lt{font-size:22px;line-height:1.35;font-weight:700;letter-spacing:-.01em;margin:0 0 4px;overflow-wrap:anywhere}
.qa{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:10px 0}.qa p{margin:6px 0;overflow-wrap:anywhere}.qa .q{font-weight:600}
.btn{margin:0 8px 0 0}.btn button{font-size:14px;line-height:1.4;padding:7px 14px;border-radius:8px;background:var(--card);color:var(--fg)}
.btn.ok button{border-color:var(--c3)}.btn.no button{border-color:var(--bad)}
.btn.on button{background:var(--grid);font-weight:700}
a.chip{line-height:24px}.chip.cur{background:var(--fg);color:var(--bg)}.act.on button{color:var(--fg);font-weight:700}.chips{margin:0 0 4px}
.ans{display:flex;gap:8px;margin:8px 0}.ans input{flex:1;min-width:0;font:inherit;font-size:15px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}
.ans button{font:inherit;font-size:14px;padding:7px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg);cursor:pointer}
.good{color:var(--c3);font-weight:700}.bad{color:var(--bad)}.dl{margin:12px 0}.dl a{display:inline-block;padding:8px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card);font-weight:700}
.box.ans{display:block;margin:-6px 0 12px}.ls li>span>br+.meta{margin-left:0}
details.sec{border-top:1px solid var(--line)}details.sec>summary{color:var(--fg);font-weight:700;font-size:15px;padding:11px 0}
/* ── 2026-12 디자인 다듬기: 따뜻한 바탕, 카드 목록, 고정 탭, AI 조언 카드 ── */
body{background:radial-gradient(900px 340px at 50% -160px,var(--accent-bg),transparent 72%) no-repeat,var(--bg)}
.tabs{position:sticky;top:0;z-index:5;gap:4px;padding:10px 16px;border-bottom:0;overflow-x:auto;scrollbar-width:none;
background:color-mix(in srgb,var(--bg) 82%,transparent);box-shadow:0 0 0 100vmax color-mix(in srgb,var(--bg) 82%,transparent);clip-path:inset(0 -100vmax);-webkit-backdrop-filter:saturate(1.4) blur(12px);backdrop-filter:saturate(1.4) blur(12px)}
.tabs::-webkit-scrollbar{display:none}
.tabs a{flex:none;padding:6px 13px;margin:0;border:0;border-radius:999px;font-size:14px;transition:background .15s,color .15s}
.tabs a:hover{background:var(--grid);color:var(--fg)}
.tabs a.on{background:var(--fg);color:var(--bg)}
.status{margin:10px 0 16px}
h2{font-size:13px;font-weight:700;color:var(--muted);letter-spacing:.02em;margin:30px 2px 8px}
:is(main,.blk)>ul,:is(main,.blk)>details>ul{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:2px 16px;box-shadow:var(--shadow)}
:is(main,.blk)>ul>li:last-child,:is(main,.blk)>details>ul>li:last-child{border-bottom:0}
:is(main,.blk)>details>summary{padding:8px 2px}
.courses,.me,.tbl,.box,.qa,.strip,.tt{border-radius:14px;box-shadow:var(--shadow)}
.chip{border-radius:999px}
.now{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px 20px 20px;box-shadow:var(--shadow);position:relative;overflow:hidden}
.now::before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:linear-gradient(var(--ai1),var(--ai2))}
.now .label{font-weight:700;letter-spacing:.02em}
.ai{margin:14px 0 0;padding:1px;border-radius:18px;background:linear-gradient(135deg,var(--ai1),var(--ai2));box-shadow:var(--shadow)}
.ai>div{background:var(--card);border-radius:17px;padding:16px 18px}
.ai-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 6px}
.ai-badge{font-size:12px;font-weight:800;letter-spacing:.02em;padding:2px 10px;border-radius:999px;color:#fff;background:linear-gradient(135deg,var(--ai1),var(--ai2))}
.ai-now{margin:2px 0 4px!important;font-size:18px;font-weight:700;line-height:1.45;overflow-wrap:anywhere}
.ai details{border-top:1px solid var(--line);margin-top:8px}
.ai details>summary{padding:9px 0 7px}
.shield-row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
.shield{background:var(--accent-bg);color:var(--accent);font-weight:700}
.sent{white-space:pre-wrap;font:12.5px/1.6 ui-monospace,Consolas,monospace;background:var(--grid);border-radius:10px;padding:10px 12px;margin:6px 0 8px;max-height:340px;overflow:auto}
.sent mark{background:var(--accent-bg);color:var(--accent);border-radius:4px;padding:0 2px;font-weight:700}
.ev{display:inline-block;margin-left:3px;padding:0 6px;border-radius:999px;font-size:11px;font-weight:700;line-height:18px;vertical-align:1px;background:var(--accent-bg);color:var(--accent)}
.ev.bad{background:var(--bad-bg);color:var(--bad)}
.pf h3{font-size:19px;color:var(--fg);margin:28px 0 8px;padding-top:14px;border-top:1px solid var(--line);letter-spacing:-.01em}.pf h3:first-child{border-top:0;padding-top:0}
.pf h4{font-size:14px;color:var(--accent);margin:16px 0 4px}
.pf{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:6px 18px 14px;box-shadow:var(--shadow)}
.evs li{scroll-margin-top:64px}.evs li:target{background:var(--accent-bg);border-radius:8px}
/* ── 2026-12 UIBowl 컴포넌트 분류 참고: 하단 네비게이션·위젯·배지·타임라인·상태점·빈 화면 ── */
.tabs svg{display:none;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.hello{margin:6px 2px 12px}.hello p{margin:0}.hello .date{font-size:26px;font-weight:800;letter-spacing:-.02em;line-height:1.25}
.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 14px}
.tile{display:flex;flex-direction:column;gap:2px;padding:12px 12px 10px;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow);color:var(--fg);transition:transform .12s}
.tile:hover{transform:translateY(-1px)}.tile b{font-size:24px;line-height:1.1;font-variant-numeric:tabular-nums}.tile span{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile.x{background:var(--bad-bg);border-color:transparent}.tile.x b{color:var(--bad)}.tile.w{background:var(--warn-bg);border-color:transparent}.tile.w b{color:var(--warn)}
.dd{display:inline-block;min-width:3.4em;text-align:center;padding:1px 8px;margin-right:8px;border-radius:999px;font-size:13px;line-height:20px}
.dd0{background:var(--bad);color:#fff}.dd1{background:var(--warn-bg);color:var(--warn)}.dd2{background:var(--grid);color:var(--muted)}
ul.today li{position:relative;padding-left:18px}
ul.today li::before{content:"";position:absolute;left:2px;top:17px;width:8px;height:8px;border-radius:50%;background:var(--line)}
ul.today li::after{content:"";position:absolute;left:5px;top:28px;bottom:-12px;width:2px;background:var(--line)}
ul.today li:last-child::after{display:none}
ul.today li:has(.chip.x)::before{background:var(--bad);box-shadow:0 0 0 4px var(--bad-bg)}
ul.today li.past::before{background:var(--muted);opacity:.5}
li.meta{text-align:center;padding:18px 0}
@media (max-width:640px){
  body{padding-bottom:calc(72px + env(safe-area-inset-bottom))}
  .tabs{position:fixed;top:auto;bottom:0;left:0;right:0;max-width:none;z-index:9;justify-content:space-around;gap:0;
    padding:6px 4px calc(6px + env(safe-area-inset-bottom));overflow:visible;clip-path:none;box-shadow:0 -1px 0 var(--line)}
  .tabs a{display:flex;flex-direction:column;align-items:center;gap:2px;flex:1 1 0;min-width:0;padding:4px 0;border-radius:10px;font-size:11px;font-weight:600}
  .tabs a.on{background:transparent;color:var(--accent)}.tabs a:hover{background:transparent}
  .tabs svg{display:block}
  .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:480px){.task{font-size:20px}.now{padding:16px}.ai>div{padding:14px}}
/* ── 2026-12 'D-day 티켓' 디자인(Mobbin 레퍼런스: Trainline 티켓, Binance·Atoms 날짜 줄, Structured 타임라인, Apple Health 위젯) ──
   종이빛 회색 바탕 + 잉크 남색 글자 + 코발트 한 가지 강조색 + 형광펜 노랑(급한 D-day에만).
   카드는 테두리·그림자 없이 바탕 대비로만 나누고, 눈에 띄는 건 맨 위 티켓 하나. 글자 12·13·15·17·20·28·46. */
:root{--bg:#f1f3f7;--fg:#121826;--muted:#687083;--card:#fff;--card2:#f5f6f9;--line:#e5e8ee;--grid:#eef0f4;--link:#2d5bff;
--accent:#2d5bff;--accent-bg:#e8eeff;--hl:#ffe14d;--hl-ink:#3b2f00;--ticket:#2d5bff;--ticket2:#1f43d6;
--bad:#e0344d;--bad-bg:#ffe9ec;--warn:#b86400;--warn-bg:#fff1dc;--ok:#0e9f7a;--ai1:#5a5cf6;--ai2:#12b3a4;
--cls:#2d5bff;--cls-bg:#e8eeff;--work:#c26a00;--work-bg:#fff0d9;--club:#0e9f7a;--club-bg:#dcf6ee;
--num:ui-rounded,"SF Pro Rounded","Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif;--r1:24px;--r2:18px;--r3:12px;--sec:36px;--shadow:none;--bar:0 14px 36px -14px rgba(18,24,38,.35)}
@media (prefers-color-scheme:dark){:root{--bg:#0b0f17;--fg:#edf0f6;--muted:#8d96a9;--card:#151b26;--card2:#1c2331;--line:#262f40;--grid:#1a2130;--link:#8ea4ff;
--accent:#8ea4ff;--accent-bg:#1d2648;--ticket:#3557f5;--ticket2:#2440c9;--bad:#ff6b80;--bad-bg:#3a1621;--warn:#ffb648;--warn-bg:#382810;--ok:#3dd6a8;
--cls:#8ea4ff;--cls-bg:#1d2648;--work:#ffb648;--work-bg:#382810;--club:#3dd6a8;--club-bg:#102f27;--bar:0 14px 36px -10px rgba(0,0,0,.75)}}
body{background:var(--bg)}
.i{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.i.f{fill:currentColor;stroke:none}
.status{font-size:12px;margin:14px 4px 6px;opacity:.85}
h2{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;font-size:20px;font-weight:800;color:var(--fg);letter-spacing:-.025em;margin:var(--sec) 4px 12px}
h2 .meta{font-size:13px;font-weight:600;letter-spacing:0}
h2 .cnt{display:inline-grid;place-items:center;min-width:22px;height:22px;padding:0 6px;box-sizing:border-box;border-radius:999px;background:var(--fg);color:var(--bg);font-size:12px;font-weight:800;letter-spacing:0}
h2 .more{margin-left:auto;font-size:13px;font-weight:600;color:var(--muted);letter-spacing:0}
.sub{font-size:13px;margin:var(--sec) 4px 8px}
/* 날짜 인사 */
.hello{margin:6px 4px 14px}.hello p{margin:0}
.hello .date{font-size:28px;font-weight:800;letter-spacing:-.04em;line-height:1.2}
.hello .hi{margin-top:2px!important;font-size:14px;font-weight:600;color:var(--muted)}
/* 7일 날짜 줄 */
.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin:0 0 14px}
.wd{display:flex;flex-direction:column;align-items:center;gap:1px;padding:8px 0 7px;border-radius:16px;color:var(--fg)}
.wd small{font-size:11.5px;font-weight:600;color:var(--muted)}
.wd b{font-size:18px;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.3}
.wd.on{background:var(--fg);color:var(--bg)}.wd.on small{color:inherit;opacity:.7}
.dots{display:flex;gap:3px;height:5px}.dots i{width:5px;height:5px;border-radius:50%;background:var(--muted)}
.dots i.u0{background:var(--bad)}.dots i.u1{background:#f5b400}
.wd.on .dots i.u0{background:#ff7a8c}
/* 오늘의 티켓 */
.ticket{position:relative;overflow:hidden;border-radius:var(--r1);color:#fff;
background:radial-gradient(120% 90% at 100% 0%,rgba(255,255,255,.18),transparent 55%),
linear-gradient(rgba(255,255,255,.07) 1px,transparent 1px) 0 0/18px 18px,
linear-gradient(90deg,rgba(255,255,255,.07) 1px,transparent 1px) 0 0/18px 18px,
linear-gradient(160deg,var(--ticket),var(--ticket2))}
.ticket.calm{--ticket:#16a085;--ticket2:#0e7c68}
.tk-top{padding:18px 20px 20px}
.tk-label{display:flex;align-items:center;gap:6px;margin:0;font-size:13px;font-weight:700;color:rgba(255,255,255,.78)}
.tk-label .i{width:16px;height:16px}
.ticket .task{margin:8px 0 0!important;font-size:22px;line-height:1.38;font-weight:800;letter-spacing:-.03em;color:#fff}
.ticket .task a{color:#fff;text-decoration:none}
.tk-stub{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px 16px;
border-top:2px dashed rgba(255,255,255,.4);background:rgba(0,0,0,.1)}
.tk-stub::before,.tk-stub::after{content:"";position:absolute;top:-12px;width:22px;height:22px;border-radius:50%;background:var(--bg)}
.tk-stub::before{left:-11px}.tk-stub::after{right:-11px}
.tk-d{font-family:var(--num);font-weight:800;font-size:46px;line-height:1;letter-spacing:-.04em;color:var(--hl);font-variant-numeric:tabular-nums}
.tk-when{display:flex;flex-direction:column;align-items:flex-end;text-align:right;font-size:15px;font-weight:700}
.tk-when small{font-size:12.5px;font-weight:600;color:rgba(255,255,255,.72)}
/* 숫자 줄 */
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:12px 0 0;padding:14px 0;background:var(--card);border-radius:var(--r2)}
.st{display:flex;flex-direction:column;align-items:center;gap:2px;color:var(--fg);min-width:0}
.st+.st{border-left:1px solid var(--line)}
.st b{font-family:var(--num);font-weight:800;font-size:24px;line-height:1.2;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.st span{font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap}
.st.x b{color:var(--bad)}.st.w b{color:var(--warn)}
.st:not(.x):not(.w) b{color:var(--muted);opacity:.6}
/* Claude 아침 조언 */
.ai{margin:12px 0 0;padding:0;border:0;border-radius:var(--r1);overflow:hidden;
background:radial-gradient(110% 70% at 0% 0%,color-mix(in srgb,var(--ai1) 16%,transparent),transparent 60%),
radial-gradient(90% 60% at 100% 0%,color-mix(in srgb,var(--ai2) 14%,transparent),transparent 60%),var(--card)}
.ai::before{content:none}
.ai>div{background:none;border-radius:0;padding:18px 20px 14px}
.ai-head{margin:0 0 8px}
.ai-badge{display:inline-flex;align-items:center;gap:6px;padding:0;background:none;color:var(--ai1);font-size:13px;letter-spacing:0}
.ai-badge .i{width:17px;height:17px}
.ai-now{font-size:18px;line-height:1.5;font-weight:750;letter-spacing:-.025em;margin:0 0 10px!important}
.ai details{border-top:1px solid var(--line)}
.ai details>summary{font-weight:600;color:var(--muted)}
.ai .md h3{font-size:15px;font-weight:800;margin:18px 0 6px}
.ai .md ul{list-style:none;padding:0;margin:4px 0}
.ai .md ul li{position:relative;padding:6px 0 6px 16px;font-size:15px}
.ai .md ul li::before{content:"";position:absolute;left:3px;top:15px;width:6px;height:6px;border-radius:50%;background:var(--ai1)}
/* 오늘 시간표 표(Amie 색 블록 + Outlook 지금 선 + Structured 빈 시간). 종류마다 글자색 --k, 바탕 --kb 한 쌍. */
:root{--k-focus:#6941e8;--kb-focus:#f1edff;--k-rest:#0a87a8;--kb-rest:#e2f4f9;--k-move:#5b6478;--kb-move:#eceff4;--k-sleep:#3b4868;--kb-sleep:#e4e8f1;--k-meal:#c93d72;--kb-meal:#fde9f0;--k-sport:#4a8a00;--kb-sport:#ebf6d8}
@media (prefers-color-scheme:dark){:root{--k-focus:#b9a6ff;--kb-focus:#241d46;--k-rest:#62cdea;--kb-rest:#0f2a34;--k-move:#a3acbf;--kb-move:#1f2634;--k-sleep:#aab6d6;--kb-sleep:#1c2437;--k-meal:#ff8fb5;--kb-meal:#3a1828;--k-sport:#a5df5a;--kb-sport:#1e2e0c}}
.c-focus{--k:var(--k-focus);--kb:var(--kb-focus)}.c-cls{--k:var(--cls);--kb:var(--cls-bg)}.c-work{--k:var(--work);--kb:var(--work-bg)}
.c-meal{--k:var(--k-meal);--kb:var(--kb-meal)}.c-sport{--k:var(--k-sport);--kb:var(--kb-sport)}.c-mind{--k:var(--k-rest);--kb:var(--kb-rest)}.c-money{--k:var(--club);--kb:var(--club-bg)}.c-rest{--k:var(--k-rest);--kb:var(--kb-rest)}.c-move{--k:var(--k-move);--kb:var(--kb-move)}.c-sleep{--k:var(--k-sleep);--kb:var(--kb-sleep)}
.pt{background:var(--card);border-radius:var(--r1);padding:6px 14px 8px}
.pt-sum{display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;margin:8px 2px 10px!important;padding-bottom:12px;border-bottom:1px solid var(--grid)}
.pt-sum span{min-width:0;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.pt-sum small{display:block;font-size:12px;font-weight:600;color:var(--muted)}
.pt-sum b{font-family:var(--num);font-size:20px;font-weight:800;letter-spacing:-.03em;font-variant-numeric:tabular-nums;margin-right:4px}
.pt-sum span+span{padding-left:16px;border-left:1px solid var(--grid)}
ol.pt-rows{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.pt-rows li{display:grid;grid-template-columns:3.1em minmax(0,1fr);column-gap:10px;padding:0;border:0}
.r-tm{display:flex;flex-direction:column;align-items:flex-end;padding-top:9px;font-variant-numeric:tabular-nums;line-height:1.2}
.r-tm b{font-size:14px;font-weight:800}.r-tm small{font-size:11.5px;color:var(--muted)}
.r-bk{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:center;column-gap:10px;row-gap:3px;
  min-height:clamp(44px,calc(var(--m) * .6px),88px);box-sizing:border-box;padding:8px 12px 8px 14px;border-radius:12px;background:var(--kb);overflow:hidden}
.r-bk::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--k)}
.r-ti{grid-column:1;font-size:15px;font-weight:700;line-height:1.38;letter-spacing:-.01em;overflow-wrap:anywhere}
.r-mt{grid-column:1;display:flex;flex-wrap:wrap;gap:4px;font-size:12px;font-weight:700;color:var(--k)}
.r-fx{color:var(--muted);font-weight:600}.r-fx::before{content:"· "}
.r-d{grid-column:2;grid-row:1/span 2;align-self:center;font-size:12.5px;font-weight:600;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.r-now{display:inline-block;margin-right:6px;padding:0 7px;border-radius:999px;background:var(--bad);color:#fff;font-style:normal;font-size:11.5px;font-weight:800;line-height:19px;vertical-align:1.5px}
li.r.cur .r-bk{background:linear-gradient(90deg,color-mix(in srgb,var(--k) 22%,var(--kb)) var(--p),var(--kb) var(--p));box-shadow:inset 0 0 0 2px var(--k)}
li.r.cur .r-d{color:var(--fg)}li.r.cur .r-d b{font-family:var(--num);font-size:16px;font-weight:800}
li.r.cur .r-tm b{color:var(--bad)}
li.r.past{opacity:.5}li.r.past .r-bk{min-height:0;padding-top:6px;padding-bottom:6px}li.r.past .r-mt{display:none}
li.r.fx:not(.cur) .r-bk{background:repeating-linear-gradient(135deg,var(--kb) 0 8px,color-mix(in srgb,var(--kb) 70%,var(--card)) 8px 16px)}
li.nl{align-items:center;padding:2px 0}li.nl .r-tm{padding-top:0}li.nl .r-tm b{color:var(--bad)}
.nl-x{position:relative;display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;color:var(--bad)}
.nl-x::after{content:"";flex:1;height:2px;border-radius:1px;background:var(--bad)}
.nl-x::before{content:"";width:9px;height:9px;margin-left:-4px;border-radius:50%;background:var(--bad);box-shadow:0 0 0 3px var(--bad-bg)}
li.gp .gp-x{font-size:12.5px;color:var(--muted);padding:2px 0 2px 14px;border-left:2px dashed var(--line);margin-left:1px}
.pt-past{border-bottom:1px solid var(--grid);margin:0 0 8px;padding-bottom:4px}
.pt-past>summary{font-size:13px;font-weight:600;padding:2px 2px 8px}.pt-past ol.pt-rows{margin-bottom:6px}
.pt .tmr{margin:8px -14px 0;padding:10px 16px 6px;border-top:1px solid var(--grid);font-size:13px}
.pt-hab{margin:0 2px 10px;padding-bottom:10px;border-bottom:1px solid var(--grid)}
.pt-hab p{margin:0 0 6px!important;font-size:12.5px;color:var(--muted)}.pt-hab p b{color:var(--fg);font-weight:800}
.pt-hab ul{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0}
li.hc{display:flex;align-items:center;gap:6px;padding:3px 10px 3px 3px;border:0;border-radius:999px;background:var(--card2);font-size:13px;font-weight:700}
li.hc.on{background:color-mix(in srgb,var(--ok) 16%,var(--card));color:var(--muted)}li.hc.on span{text-decoration:line-through}
li.hc.op{font-weight:600;color:var(--muted)}
.pt-solo{margin-top:12px;padding-top:12px}.pt-solo .pt-hab{border:0;margin-bottom:0;padding-bottom:0}
form.ck{margin:0;display:flex}
form.ck button{display:grid;place-items:center;width:26px;height:26px;padding:0;border-radius:50%;border:2px solid color-mix(in srgb,var(--k,var(--muted)) 55%,transparent);
  background:var(--card);color:#fff;font:800 14px/1 system-ui,sans-serif;cursor:pointer}
li.hc form.ck button{width:22px;height:22px;font-size:12px;border-color:var(--line)}
li.hc.on form.ck button,li.dn form.ck button{background:var(--ok);border-color:var(--ok)}
.r-bk:has(> form.ck){grid-template-columns:minmax(0,1fr) auto auto}
.r-bk > form.ck{grid-column:3;grid-row:1/span 2;align-self:center}
li.r.dn .r-bk{opacity:.55}li.r.dn .r-ti{text-decoration:line-through;text-decoration-thickness:1.5px}
li.r.dn .r-bk::before{background:var(--ok)}
h2 .more .i{width:14px;height:14px;vertical-align:-2px;margin-right:3px}
.shield-row{gap:6px;margin:12px 0 2px}.shield-row .chip{font-size:11.5px}
.chip{background:var(--card2)}
/* 오늘 일정 타임라인 */
.day{background:var(--card);border-radius:var(--r1);padding:10px 16px 6px}
ul.today{position:relative;margin:0}
ul.today::before{content:"";position:absolute;left:calc(3em + 12px + 15px);top:24px;bottom:40px;border-left:2px dashed var(--line)}
ul.today li::before,ul.today li::after{content:none}
ul.today li.tl,ul.today li.gap{display:grid;grid-template-columns:3em 32px minmax(0,1fr);column-gap:12px;align-items:start;padding:8px 0;border:0;position:relative}
.tm{display:flex;flex-direction:column;align-items:flex-end;padding-top:4px;font-variant-numeric:tabular-nums;line-height:1.3}
.tm b{font-size:15px;font-weight:800}.tm small{font-size:12px;color:var(--muted)}
.node{position:relative;z-index:1;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;box-shadow:0 0 0 4px var(--card)}
.node .i{width:16px;height:16px}
li.tl.now .node{background:var(--accent);color:#fff;box-shadow:0 0 0 4px var(--card),0 0 0 7px var(--accent-bg)}
li.tl.past{opacity:.45}
.tx{padding-top:5px}
.tx .ti{font-size:16px;font-weight:700;line-height:1.35}
.tx .tsub{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:4px;font-size:13px}
.tx>.chip.x{vertical-align:2px;font-weight:800}
li.gap .node{width:32px;height:16px;box-shadow:none;background:none}
li.gap .node::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--card);box-shadow:0 0 0 2px var(--line)}
li.gap .gx{padding-top:0;font-size:13px;color:var(--muted);line-height:16px}
li.gap .tm{padding-top:0;line-height:16px}
ul.today li.gap{padding:4px 0}
li.gap.now .gx,li.gap.now .tm b{color:var(--bad);font-weight:800}
li.gap.now .node::before{background:var(--bad);box-shadow:0 0 0 4px var(--bad-bg)}
.day .tmr{margin:4px -16px 0;padding:10px 16px 10px;border-top:1px solid var(--line);font-size:13px}
/* 목록 카드 */
:is(main,.blk)>ul,:is(main,.blk)>details>ul,.fbs{padding:0 18px;border:0;border-radius:var(--r2);box-shadow:none;background:var(--card)}
:is(main,.blk)>ul>li,:is(main,.blk)>details>ul>li{padding:13px 0}
li.meta{padding:24px 0;font-size:14px}
/* 마감 = 작은 티켓 */
:is(main,.blk)>ul:has(>li>.due),:is(main,.blk)>details>ul:has(>li>.due){display:grid;gap:10px;padding:0;background:none}
:is(main,.blk)>ul:has(>li>.due)>li,:is(main,.blk)>details>ul:has(>li>.due)>li{padding:0;border:0}
.due{position:relative;display:grid;grid-template-columns:76px minmax(0,1fr);min-height:66px;background:var(--card);border-radius:var(--r2)}
.due::before,.due::after{content:"";position:absolute;left:69px;width:14px;height:14px;border-radius:50%;background:var(--bg)}
.due::before{top:-7px}.due::after{bottom:-7px}
.stub{display:grid;place-items:center;border-radius:var(--r2) 0 0 var(--r2);border-right:2px dashed var(--bg);
font-family:var(--num);font-weight:800;font-size:17px;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.due.u0 .stub{background:var(--bad);color:#fff}
.due.u1 .stub{background:var(--hl);color:var(--hl-ink)}
.due.u2 .stub{background:var(--card2);color:var(--muted)}
.due-main{display:flex;flex-direction:column;justify-content:center;gap:3px;min-width:0;padding:12px 16px}
.due-t{font-size:15.5px;font-weight:700;line-height:1.4;letter-spacing:-.01em}.due-t a{color:var(--fg)}
.due-m{font-size:13px;color:var(--muted)}.due-m .bad,.due-m .warn{font-weight:700}
.due+.act{display:inline-block;margin:8px 0 2px 84px}
.cbody .due{background:var(--card2)}.cbody .due::before,.cbody .due::after{background:var(--card)}.cbody .stub{border-right-color:var(--card)}
.cbody li:has(>.due){border:0;padding:6px 0}
.act button{border-radius:999px;padding:0 12px;line-height:24px;background:var(--card)}
/* 학교 */
.courses{display:grid;gap:10px;background:none;border:0;border-radius:0;box-shadow:none;overflow:visible}
.course,.course+.course{background:var(--card);border:0;border-radius:var(--r2);overflow:hidden}
.course>summary{padding:16px 16px 16px 14px}
.name{font-size:17px;font-weight:800;letter-spacing:-.02em}
.cbody{padding:0 16px 14px 32px}.cbody h3{font-size:12.5px;font-weight:800;margin:16px 0 4px}
.tt{border:0;border-radius:var(--r2)}.tt .col{border-left-color:var(--grid)}.tt .hd{border-bottom-color:var(--grid)}
/* 나·돈·이력 */
.me,.pf,.box,.qa,.tbl{border:0;border-radius:var(--r2);box-shadow:none}
.me{padding:20px}
.tbl th{padding:11px 14px;background:var(--card2);font-size:12px;font-weight:700;border-bottom:0}
.tbl td{padding:12px 14px;border-bottom-color:var(--grid)}.tbl td:first-child{font-weight:600}
.fbs li,.fbs li.x,.fbs li.w{position:relative;margin:0;padding:14px 0 14px 22px;border:0;border-bottom:1px solid var(--grid);font-size:15px}
.fbs li:last-child{border-bottom:0}
.fbs li::before{content:"";position:absolute;left:2px;top:22px;width:8px;height:8px;border-radius:50%;background:var(--muted)}
.fbs li.x::before{background:var(--bad);box-shadow:0 0 0 4px var(--bad-bg)}.fbs li.w::before{background:var(--warn);box-shadow:0 0 0 4px var(--warn-bg)}
.money-hero .label{font-size:13px;font-weight:700}
.hero-num{margin:6px 0 4px!important;font-family:var(--num);font-weight:800;font-size:40px;line-height:1.1;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.hero-num.bad{color:var(--bad)}
.money-hero .flow{height:12px;gap:3px;margin:18px 0 10px}.money-hero .flow i{border-radius:999px}
.money-hero .legend li{padding:11px 0;font-size:14.5px}.money-hero .legend li+li{border-top:1px solid var(--grid)}
.money-hero .key{width:10px;height:10px;border-radius:50%}
.money-hero .key.s0{background:none;box-shadow:inset 0 0 0 2px var(--muted)}
:is(main,.blk)>ul.legend.row{padding:0;background:none;margin:10px 4px}
.shield-row+.pf{margin-top:12px}.pf{padding:6px 20px 16px}.pf h3:first-child{margin-top:14px}
/* 메모 입력 */
.memo textarea{padding:12px 14px;border:0;border-radius:var(--r3);background:var(--card)}
.memo button{padding:8px 18px;border:0;border-radius:999px;background:var(--fg);color:var(--bg);font-weight:700}
/* 넓은 화면: 위쪽 알약 탭 */
.tabs a.on{background:var(--fg);color:var(--bg)}
.tabs .t-s{display:none}
/* 프로젝트 후보 카드 */
.proj{background:var(--card);border-radius:var(--r2);padding:18px 20px;margin:12px 0}
.proj-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.proj-head h3{margin:0;font-size:18px;font-weight:800;letter-spacing:-.02em;line-height:1.35}
.proj .chips{margin:10px 0 0}
.proj-sum{margin:12px 0 0;font-size:15px;line-height:1.6}
.proj-why{margin:8px 0 0;font-size:13.5px;line-height:1.6;color:var(--muted)}
.proj h4{margin:16px 0 6px;font-size:13px;font-weight:800;color:var(--muted);letter-spacing:.01em}
.proj ul{margin:0;padding-left:18px;list-style:disc;background:none;border:0;border-radius:0;box-shadow:none}
.proj li{border:0;padding:3px 0;font-size:14.5px;line-height:1.55}
/* 폰: 떠 있는 둥근 하단 탭 바, 현재 탭은 잉크색 알약 */
@media (max-width:640px){
  body{padding-bottom:calc(104px + env(safe-area-inset-bottom))}
  .tabs{left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));padding:6px;border:1px solid var(--line);border-radius:26px;
    background:color-mix(in srgb,var(--card) 86%,transparent);box-shadow:var(--bar)}
  .tabs a{gap:1px;padding:7px 0 5px;border-radius:20px;font-size:10.5px;font-weight:700;color:var(--muted)}
  .tabs a.on{background:var(--fg);color:var(--bg)}
  .tabs svg{width:22px;height:22px}
  .tabs .t-f{display:none}.tabs .t-s{display:inline}
}
@media (max-width:380px){.ticket .task{font-size:20px}.tk-d{font-size:40px}.st span{font-size:11px}.hello .date{font-size:26px}}
@media (prefers-reduced-motion:no-preference){.ticket{animation:tk-in .5s cubic-bezier(.2,.8,.2,1) both}@keyframes tk-in{from{opacity:0;transform:translateY(8px) scale(.985)}}}
/* ── 허브 챗봇: 모든 탭 구석의 💬 버튼과 /chat 대화 화면(자바스크립트 없이 폼으로 보냄) ── */
.chat-fab{position:fixed;right:16px;bottom:20px;z-index:10;width:52px;height:52px;border-radius:50%;display:grid;place-items:center;
  background:var(--accent);color:#fff;font-size:24px;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.18)}
@media (max-width:640px){.chat-fab{bottom:calc(84px + env(safe-area-inset-bottom))}}
/* 떠 있는 대화창(모든 탭) */
.chat-pop{display:none;position:fixed;z-index:20;right:16px;bottom:16px;width:min(420px,calc(100vw - 32px));height:min(640px,calc(100vh - 32px));
  flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:20px;box-shadow:0 24px 60px -16px rgba(0,0,0,.5);overflow:hidden}
.chat-pop:target{display:flex}.chat-pop:target~.chat-fab{display:none}
.cp-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 10px 18px;border-bottom:1px solid var(--line)}
.cp-head b{font-size:15px}.cp-head span{display:flex;gap:4px}
.cp-head a{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;color:var(--muted);font-size:16px}.cp-head a:hover{background:var(--card2);color:var(--fg)}
.chat-pop iframe{flex:1;width:100%;border:0;background:var(--bg)}
@media (max-width:640px){.chat-pop{left:8px;right:8px;top:8px;bottom:calc(8px + env(safe-area-inset-bottom));width:auto;height:auto;z-index:30}}
/* 대화창 안(iframe) */
body.emb{display:flex;flex-direction:column;height:100vh;margin:0;padding:0}
.emb-log{flex:1;overflow:auto;padding:10px 14px 4px}.emb-log .bubble{font-size:14.5px;max-width:92%}
.emb-log .empty{color:var(--muted);font-size:14px;line-height:1.7;padding:8px 2px}
.emb-apply{display:block;margin:4px 12px;padding:9px 12px;border-radius:12px;background:var(--accent-bg);color:var(--accent);font-size:13.5px;font-weight:700;text-align:center}
.emb-form{padding:8px 12px 10px;border-top:1px solid var(--line);background:var(--bg)}
.emb-q{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding-bottom:6px}
.emb-q button{flex:none;font:inherit;font-size:12.5px;padding:6px 11px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
.emb-in{display:flex;gap:8px;align-items:flex-end}
.emb-in textarea{flex:1;min-width:0;box-sizing:border-box;padding:9px 12px;border-radius:14px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;font-size:16px;line-height:1.4;resize:none}
.emb-in .send{font:inherit;font-size:14px;font-weight:700;padding:10px 16px;border-radius:999px;border:0;background:var(--accent);color:#fff;cursor:pointer}
.emb-tip{margin:6px 2px 0;font-size:11.5px;color:var(--muted)}
.chat{max-width:720px;margin:0 auto;padding:8px 16px 24px}
.chat h1{font-size:20px;margin:12px 0 4px}.chat .sub{color:var(--muted);font-size:13px;margin:0 0 14px}
.bubble{max-width:88%;padding:10px 13px;border-radius:16px;margin:8px 0;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}
.bubble.me{margin-left:auto;background:var(--accent);color:#fff;border-bottom-right-radius:6px}
.bubble.bot{background:var(--card);border:1px solid var(--line);border-bottom-left-radius:6px}
.bubble.bot.wait{color:var(--muted);border-style:dashed}.bubble.bot.wait small{font-size:12px}
.bubble .when{display:block;font-size:11.5px;opacity:.7;margin-top:4px}
.chg{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 10px}.chg span{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--accent-bg);color:var(--accent)}
.chat form{position:sticky;bottom:0;background:var(--bg);padding:10px 0 6px;display:grid;gap:8px}
@media (max-width:640px){.chat form{bottom:calc(64px + env(safe-area-inset-bottom))}}
.chat textarea{width:100%;box-sizing:border-box;min-height:64px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--fg);font:inherit;font-size:16px;resize:vertical}
.chat .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.chat button{font:inherit;font-size:14px;padding:8px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer}
.chat button.send{background:var(--accent);color:#fff;border-color:var(--accent);font-weight:700;margin-left:auto}
.chat .empty{color:var(--muted);font-size:14px;padding:12px 0}
/* 하루 돌아보기 */
form.diary{background:var(--card);border-radius:var(--r1);padding:14px 14px 12px}
.mood{display:flex;gap:6px;margin:0 0 10px}
.mood label{flex:1;cursor:pointer}.mood input{position:absolute;opacity:0;pointer-events:none}
.mood span{display:grid;place-items:center;height:40px;border-radius:12px;background:var(--card2);font-size:22px;filter:grayscale(1);opacity:.55;transition:all .12s}
.mood input:checked+span{filter:none;opacity:1;background:var(--accent-bg);box-shadow:inset 0 0 0 2px var(--accent)}
.mood input:focus-visible+span{outline:2px solid var(--accent)}
form.diary textarea{display:block;width:100%;box-sizing:border-box;min-height:132px;padding:12px 14px;border:0;border-radius:var(--r3);background:var(--card2);color:var(--fg);font:inherit;font-size:15px;line-height:1.6;resize:vertical}
.drow{display:flex;align-items:center;gap:10px;margin-top:8px}.drow .meta{flex:1;font-size:12px}
.drow button{font:inherit;font-size:14px;font-weight:700;padding:8px 20px;border:0;border-radius:999px;background:var(--fg);color:var(--bg);cursor:pointer}
.pdays{margin-top:8px}.pdays>summary{font-size:13px;font-weight:600;padding:6px 4px}
.pdays ul{background:var(--card);border-radius:var(--r2);padding:2px 14px}
.pdays li{display:grid;grid-template-columns:5.2em 1.6em minmax(0,1fr);column-gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid var(--grid)}
.pdays li:last-child{border-bottom:0}
.pd-d{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}.pd-m{font-size:18px;text-align:center}
.pd-x b{display:block;font-size:13px}.pd-x small{display:block;font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 오늘 탭 '하루 전체 보기' 링크 */
.pt-more{display:block;margin:8px -14px -8px;padding:11px 16px;border-top:1px solid var(--grid);font-size:13px;font-weight:700;color:var(--accent)}
/* 플래너 탭: 날짜 줄, 하루 띠, 한 줄 표 */
.pdns{display:flex;gap:6px;margin:8px 0 4px;overflow-x:auto;scrollbar-width:none}
.pdn{display:flex;flex-direction:column;align-items:center;min-width:48px;padding:6px 0;border-radius:14px;color:var(--fg)}
.pdn small{font-size:11.5px;font-weight:600;color:var(--muted)}.pdn b{font-size:17px;font-weight:800}
.pdn.on{background:var(--fg);color:var(--bg)}.pdn.on small{color:inherit;opacity:.7}
.pl-h{margin-top:14px}
.rib{position:relative;height:30px;margin:6px 0 0;border-radius:8px;background:var(--card2);overflow:hidden}
.rib i{position:absolute;top:0;bottom:0;background:var(--k);border-right:1px solid var(--card)}
.rib i.past{opacity:.35}.rib i.past.dn{opacity:.75}
.rib-now{position:absolute;top:-2px;bottom:-2px;width:3px;margin-left:-1px;background:var(--bad);border-radius:2px;box-shadow:0 0 0 2px var(--card)}
.rib-t{position:relative;height:16px;margin:3px 0 4px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.rib-t span{position:absolute;transform:translateX(-50%)}
.pl-sum{display:flex;gap:18px;margin:6px 2px 8px;padding:8px 0 10px;border-bottom:1px solid var(--grid)}
.pl-sum small{display:block;font-size:12px;color:var(--muted);font-weight:600}
.pl-sum b{font-family:var(--num);font-size:18px;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
ol.pl-rows{list-style:none;margin:0;padding:0}
li.pl{position:relative;display:grid;grid-template-columns:4.6em minmax(0,1fr) auto 26px;column-gap:10px;align-items:center;padding:8px 6px 8px 12px;border:0;border-bottom:1px solid var(--grid)}
li.pl:last-child{border-bottom:0}
li.pl::before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:4px;border-radius:2px;background:var(--k)}
.pl-t{font-size:14px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.25}.pl-t small{display:block;font-size:11.5px;font-weight:600;color:var(--muted)}
.pl-ti{display:block;font-size:14.5px;font-weight:700;line-height:1.4}
.pl-k{display:block;font-size:11.5px;font-weight:700;color:var(--k)}.pl-k em{font-style:normal;color:var(--bad)}
.pl-d{font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.pl-res{display:grid;place-items:center;width:26px;height:26px;font-weight:800;color:var(--ok)}
li.pl.past{opacity:.6}li.pl.past.dn{opacity:.8}
li.pl.dn .pl-ti{text-decoration:line-through;text-decoration-thickness:1.5px;color:var(--muted)}
li.pl.cur{background:var(--kb);border-radius:12px;border-bottom-color:transparent}
li.pl.fx .pl-ti{color:var(--muted)}
li.pl form.ck button{width:24px;height:24px}
.pl-side{margin-top:14px;padding-top:12px}.pl-side .pt-hab{border:0;margin-bottom:0;padding-bottom:0}
.pl-diary{white-space:pre-wrap;margin:10px 4px!important;line-height:1.65}
.pl-empty{padding:20px 4px}
@media (min-width:1100px){.planner .col-b .pl-side{margin-top:54px}}
/* ── 넓은 화면 두 칸(오늘 탭) ── */
main.dash{display:flex;flex-direction:column}
.dash .col-a,.dash .col-b{display:contents}
.o1{order:1}.o2{order:2}.o3{order:3}.o4{order:4}.o5{order:5}.o6{order:6}
.blk>.hello:first-child{margin-top:6px}
@media (min-width:1100px){
  body.wide header,body.wide .tabs,body.wide main{max-width:1320px}
  main.dash{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);column-gap:28px;align-items:start}
  main.dash>:not(.col-a):not(.col-b){grid-column:1/-1}
  .dash .col-a,.dash .col-b{display:block;min-width:0}
  .dash .col-b{position:sticky;top:60px;max-height:calc(100vh - 72px);overflow:auto;scrollbar-width:thin;padding-bottom:16px;border-radius:var(--r1)}
  .dash .col-b .blk>h2:first-child{margin-top:8px}
  .dash .ai-now{font-size:17px}
}
@media (min-width:1500px){body.wide header,body.wide .tabs,body.wide main{max-width:1440px}}`.trim();

const skip = (title) => SKIP_TITLES.some((t) => title.startsWith(t));
const byKey = (key, desc = false) => (a, b) => {
  const x = key(a), y = key(b);
  return x < y ? (desc ? 1 : -1) : x > y ? (desc ? -1 : 1) : 0;
};

// 아직 안 지난 미제출 마감을 [마감 ISO, 남은 날, 항목]으로, 가까운 것부터.
export function upcomingDeadlines(lms, now, horizon = 14) {
  const today = kstDate(now);
  return (lms?.items || [])
    .filter((it) => it.due && !it.submitted)
    .map((it) => [it.due, daysBetween(today, it.due.slice(0, 10)), it])
    .filter(([due, days]) => new Date(due) >= now && days <= horizon)
    .sort(byKey((r) => new Date(r[0]).getTime()));
}

// 마감이 지났는데 안 낸 것 전부(수집 범위인 한 학기 안). 최근 것부터. 제출 여부를 아는 항목만 본다.
export function overdue(lms, now) {
  const today = kstDate(now);
  return (lms?.items || [])
    .filter((it) => it.due && it.submitted === false && new Date(it.due) < now)
    .map((it) => [it.due, daysBetween(today, it.due.slice(0, 10)), it])
    .sort(byKey((r) => new Date(r[0]).getTime(), true));
}

export function upcomingEvents(calendar, today, horizon = 30) {
  const last = addDays(today, horizon);
  return calendar.filter((e) => !skip(e.title) && e.end >= today && e.start <= last);
}

function a(url, text) {
  if (!/^https?:\/\//.test(String(url || ""))) return esc(text); // javascript: 같은 주소는 링크로 만들지 않는다.
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
}

// more: [글자, 주소] — 제목 오른쪽 끝의 '더 보기' 링크. count: 제목 옆 개수.
function section(title, rows, { keep = 3, empty = null, extra = "", id = "", more = null, count = false } = {}) {
  if (!rows.length && empty === null) return "";
  const head = `${esc(title)}${count && rows.length ? ` <span class="cnt">${rows.length}</span>` : ""}` +
    (more ? `<a class="more" href="${esc(more[1])}">${esc(more[0])}</a>` : "");
  const out = [`<h2${id ? ` id="${id}"` : ""}>${head}</h2>`, extra, "<ul>"];
  out.push(...(rows.length ? rows.slice(0, keep).map((r) => `<li>${r}</li>`) : [`<li class="meta">${esc(empty)}</li>`]));
  out.push("</ul>");
  if (rows.length > keep) {
    out.push(`<details><summary>+${rows.length - keep}개 더</summary><ul>`, ...rows.slice(keep).map((r) => `<li>${r}</li>`), "</ul></details>");
  }
  return out.join("\n");
}

// 출결 스냅샷(KV "attendance", 앱에서 손으로 옮긴 값)으로 과목별 결석 한도를 계산한다.
// 한도 = 총 교시의 1/3, 지각 3회 = 결석 1교시(「시험과 성적평가에 관한 규정」).
function nextClass(classes, now) {
  const today = kstDate(now);
  const hhmm = kstIso(now).slice(11, 16);
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let best = null;
  for (const c of classes || []) {
    let k = (c.dow - dow + 7) % 7;
    if (k === 0 && hhmm >= c.time) k = 7; // 오늘 수업이 이미 시작했으면 다음 주
    if (!best || k < best.days || (k === best.days && c.time < best.time)) best = { date: addDays(today, k), time: c.time, days: k };
  }
  return best;
}

// 주간 일정(KV "schedule", 사용자가 알려 준 실제 일정)에서 그 과목의 대면 수업 시각만 뽑는다.
const classesFor = (schedule, name) => (schedule?.weekly || [])
  .filter((e) => e.kind === "수업" && (e.courses || []).some((c) => sameCourse(c, name)))
  .map((e) => ({ dow: e.dow, time: e.start }));

export function attendanceStatus(attendance, now, schedule = null) {
  return (attendance?.courses || []).map((c) => {
    const limit = Math.floor(c.total / 3);
    const used = c.absent + Math.floor(c.late / 3);
    const left = limit - used;
    const next = nextClass(classesFor(schedule, c.course), now);
    return { ...c, limit, used, left, next, level: left <= 2 ? "x" : used * 2 >= limit ? "w" : "" };
  });
}

// '오늘' 칸: 0~24시 띠(일정 블록과 지금 위치) 아래에 오늘 일정 목록과 내일 한 줄.
// 나중에 하루 계획을 자동으로 짤 때 이 일정 사이의 빈 시간을 쓴다.
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const KIND = { 수업: "cls", 알바: "work", 동아리: "club", 온라인: "online" };
const KIND_ICON = { 수업: "book", 알바: "bag", 동아리: "people", 온라인: "monitor" };
const dowOf = (date) => { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const kindClass = (e) => `k-${KIND[e.kind] || "online"}`;
const short = (e) => e.short || e.title;

// 타임라인 한 칸: 제목(굵게) 한 줄 + 종류 칩·장소·메모를 작은 둘째 줄로.
function entryText(e) {
  const kind = e.kind && e.kind !== "수업" ? `<span class="chip ${kindClass(e)}">${esc(e.kind)}</span>` : "";
  const sub = [e.place, e.night ? `${e.night} 밤` : "", e.note].filter(Boolean).map(esc).join(" · ");
  return `<span class="ti">${esc(e.title)}</span>` +
    (kind || sub ? `<span class="tsub">${kind}${sub ? `<span class="meta">${sub}</span>` : ""}</span>` : "");
}

function todayBlock(schedule, now) {
  const weekly = schedule?.weekly || [];
  if (!weekly.length) return "";
  const today = kstDate(now);
  const hhmm = kstIso(now).slice(11, 16);
  const on = (d) => weekly.filter((e) => e.dow === d).sort(byKey((e) => e.start));
  const items = on(dowOf(today));
  const state = (e) => (e.end <= hhmm ? "past" : e.start <= hhmm ? "now" : "");
  // 세로 타임라인: 왼쪽 시각, 가운데 종류 아이콘 동그라미와 점선, 오른쪽 제목.
  // 일정 사이 30분 넘는 빈 시간도 한 줄로 보여 주고, 지금이 빈 시간이면 '다음 일정까지 얼마'를 빨갛게 표시한다.
  const nowM = mins(hhmm);
  const len = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`);
  const gap = (text, isNow) => `<li class="gap${isNow ? " now" : ""}"><span class="tm">${isNow ? `<b>${hhmm}</b>` : ""}</span>` +
    `<span class="node"></span><span class="gx">${esc(text)}</span></li>`;
  const rows = [];
  if (items.length && nowM < mins(items[0].start)) rows.push(gap(`지금 · 첫 일정까지 ${len(mins(items[0].start) - nowM)}`, true));
  items.forEach((e, i) => {
    const s = state(e);
    rows.push(`<li class="tl${s ? " " + s : ""}"><span class="tm"><b>${e.start}</b><small>${e.end}</small></span>` +
      `<span class="node ${kindClass(e)}">${ico(KIND_ICON[e.kind] || "monitor")}</span>` +
      `<span class="tx">${s === "now" ? chip("지금", "x") + " " : ""}${entryText(e)}</span></li>`);
    const nx = items[i + 1];
    if (!nx) return;
    const free = mins(nx.start) - mins(e.end);
    const inGap = nowM >= mins(e.end) && nowM < mins(nx.start);
    if (inGap) rows.push(gap(`지금 · 다음 일정까지 ${len(mins(nx.start) - nowM)}`, true));
    else if (free >= 30) rows.push(gap(`빈 시간 ${len(free)}`, false));
  });
  if (items.length && nowM >= mins(items[items.length - 1].end)) rows.push(gap("지금 · 오늘 고정 일정은 끝났어요", true));
  const tomorrow = on((dowOf(today) + 1) % 7).map((e) => `${e.start} ${esc(short(e))}`);
  return [
    `<h2>오늘 일정 <span class="meta">${dayLabel(today)}</span></h2>`,
    '<div class="day">',
    `<ul class="today">${rows.length ? rows.join("") : '<li class="meta">고정 일정이 없는 날이에요</li>'}</ul>`,
    tomorrow.length ? `<p class="meta tmr">내일 ${tomorrow.join(", ")}</p>` : "",
    "</div>",
  ].join("\n");
}

// 이번 주 시간표: 요일 열 × 시간 행 격자(에브리타임처럼). 오늘 열은 바탕을 칠하고 지금 시각에 빨간 선을 긋는다.
const HOUR_PX = 18;
function weekGrid(schedule, now) {
  const weekly = schedule?.weekly || [];
  if (!weekly.length) return "";
  const hhmm = kstIso(now).slice(11, 16);
  const todayDow = dowOf(kstDate(now));
  const h0 = Math.floor(Math.min(...weekly.map((e) => mins(e.start))) / 60);
  const h1 = Math.ceil(Math.max(...weekly.map((e) => mins(e.end))) / 60);
  const y = (m) => (((m - h0 * 60) / 60) * HOUR_PX).toFixed(1);
  const tall = (m) => ((m / 60) * HOUR_PX).toFixed(1);
  const height = (h1 - h0) * HOUR_PX;
  const head = ['<div class="hd"></div>', ...WEEK_ORDER.map((d) => `<div class="hd${d === todayDow ? " on" : ""}">${DAYS[d]}</div>`)];
  const hours = [];
  for (let h = h0 + 1; h < h1; h++) if (h % 3 === 0) hours.push(`<span style="top:${(h - h0) * HOUR_PX}px">${h}</span>`);
  const cols = WEEK_ORDER.map((d) => {
    const blocks = weekly.filter((e) => e.dow === d).map((e) =>
      `<div class="blk ${kindClass(e)}" style="top:${y(mins(e.start))}px;height:${tall(mins(e.end) - mins(e.start))}px" ` +
      `title="${esc(`${e.title} ${e.start}–${e.end}`)}"><b>${esc(short(e))}</b>${e.start}</div>`);
    const m = mins(hhmm);
    const line = d === todayDow && m >= h0 * 60 && m <= h1 * 60 ? `<div class="hline" style="top:${y(m)}px"></div>` : "";
    return `<div class="col${d === todayDow ? " on" : ""}" style="height:${height}px">${blocks.join("")}${line}</div>`;
  });
  return [
    "<h2>이번 주 시간표</h2>",
    `<div class="tt">${head.join("")}<div class="hrs" style="height:${height}px">${hours.join("")}</div>${cols.join("")}</div>`,
    `<p class="meta">${esc(schedule.updated || "")}에 알려 준 실제 일정이에요. 자정을 넘기는 일정은 다음 날 새벽 칸에 칠해요.</p>`,
  ].join("\n");
}

// '지금 할 1개'를 규칙으로 고른다. [고른 이유, 할 일, 링크]. 나중에 Claude 조언이 이 자리를 채운다.
export function pickNow(calendar, lms, now, attendance = []) {
  for (const c of attendance) {
    if (c.level === "x" && c.next && c.next.days <= 1) {
      return ["결석 한도 직전", `${dayLabel(c.next.date)} ${c.next.time} ${c.course} 꼭 출석 (여유 ${c.left}교시)`, null];
    }
  }
  const soon = upcomingDeadlines(lms, now, 2);
  if (soon.length) { const [, d, it] = soon[0]; return ["2일 안에 마감", `${it.title.trim()} ${it.type === "task" && !it.course ? "하기" : "내기"} (${dday(d)})`, it.url]; }
  const notice = undatedTasks(lms)[0]; // 순찰이 강의자료실에서 찾은 새 과제 안내(마감 모름)
  if (notice) return ["새 과제 안내", `${shortName(notice.course)} 「${notice.title.trim()}」 열어서 마감 확인`, notice.url];
  const late = overdue(lms, now).filter((r) => r[2].missing);
  if (late.length) { const [, , it] = late[0]; return ["놓친 과제 중 가장 최근 것", `${it.title.trim()} — 지연 제출 되는지 확인`, it.url]; }
  const week = upcomingDeadlines(lms, now, 7);
  if (week.length) { const [, d, it] = week[0]; return ["7일 안에 마감", `${it.title.trim()} 시작하기 (${dday(d)})`, it.url]; }
  for (const e of upcomingEvents(calendar, kstDate(now), 14)) {
    if (ACTION_WORDS.some((w) => e.title.includes(w))) return ["14일 안 학사일정", `${e.title} (${dayLabel(e.start)}부터)`, null];
  }
  const unread = (lms?.messages || []).filter((m) => m.unread);
  if (unread.length) return ["안 읽은 메시지", `${unread[0].from} · ${unread[0].subject} 읽기`, unread[0].url];
  return ["", "지금 급한 건 없어요", null];
}

// LMS(Canvas)에 안 잡히는 과제(KV "tasks": 강의자료실 PDF·수업 공지 등에서 찾은 것)를 LMS 항목처럼 끼워 넣는다.
// 제출 여부를 LMS가 모르니 마감 전엔 '마감', 지나면 '미제출'로 뜨고, 대시보드의 '완료로 표시'로 지운다.
export function withTasks(lms, tasks) {
  const extra = (tasks?.tasks || []).map((t) => ({
    id: t.id, course: t.course, type: "task", title: t.title, due: t.due, submitted: false, missing: true, url: t.url || "",
  }));
  if (!lms || !extra.length) return lms;
  return { ...lms, items: [...(lms.items || []), ...extra] };
}

// 마감을 아직 모르는 LMS 밖 과제(순찰이 '과제·제출 안내' 같은 새 자료를 보고 넣은 것). '완료로 표시'하면 빠진다.
const undatedTasks = (lms) => (lms?.items || []).filter((it) => it.type === "task" && !it.due && !it.submitted);

// 대시보드에서 누른 표시(KV "marks")를 LMS 데이터 위에 덮는다. LMS 원본과 LMS 쪽 상태는 그대로 둔다.
// 읽음: 누를 때의 마지막 메시지 시각을 기억해서, 새 메시지가 오면 다시 '안 읽음'이 된다.
// 완료로 표시: 제출한 것처럼 마감·놓친 과제 목록에서 뺀다(카드 아래 '완료로 표시한 것'에서 되돌릴 수 있다).
// 버튼 글자는 상태('했음')가 아니라 동작('완료로 표시')으로 쓴다. 상태로 읽히면 안 한 과제가 끝난 것처럼 보인다.
export function applyMarks(lms, marks = {}) {
  if (!lms) return { lms, done: [] };
  const done = [];
  const items = (lms.items || []).map((it) => {
    if (!marks[it.id]?.done || it.submitted) return it;
    done.push(it);
    return { ...it, submitted: true, missing: false };
  });
  const messages = (lms.messages || []).map((m) => (m.unread && marks[m.id]?.read === m.at ? { ...m, unread: false } : m));
  return { lms: { ...lms, items, messages }, done };
}

// 버튼 하나 = 작은 폼(자바스크립트 없이 동작). back은 누른 뒤 펼친 채로 돌아올 카드.
const button = (id, act, label, back) =>
  `<form class="act" method="post" action="/mark"><input type="hidden" name="id" value="${esc(id)}">` +
  `<input type="hidden" name="act" value="${act}"><input type="hidden" name="back" value="${esc(back)}">` +
  `<button>${esc(label)}</button></form>`;

// 대화 한 건: 누르면 펼쳐지는 <details>. 본문이 아직 없으면(처음 몇 시간) 제목만 보인다.
function conversation(m, full, showCourse = true, back = "") {
  const sameAsCourse = !showCourse || !m.course || m.subject.replace(/\s/g, "").includes(m.course.replace(/\s/g, ""));
  const meta = `${esc((m.at || "").slice(5, 10).replace("-", "/"))}${sameAsCourse ? "" : " · " + esc(m.course)}`;
  const head = `<span class="meta">${meta}</span><br>${esc(m.from)} · ${esc(m.subject)}${m.unread ? '<span class="new">안 읽음</span>' : ""}`;
  const msgs = (full?.messages || []).map((x) => {
    const files = x.files?.length ? `\n(첨부: ${x.files.join(", ")})` : "";
    return `<p class="msg"><span class="meta">${esc((x.at || "").slice(5, 16).replace("-", "/").replace("T", " "))} · ${esc(x.from)}</span>\n${esc(x.body + files)}</p>`;
  });
  const body = (msgs.length ? msgs.join("") : `<p class="msg meta">본문은 다음 수집 때 채워져요. ${a(m.url, "LMS에서 보기")}</p>`) +
    (m.unread ? `<div>${button(m.id, "read", "읽음 표시", back)}</div>` : "");
  return `<details class="conv"><summary>${head}</summary><div class="thread">${body}</div></details>`;
}

const shortName = (name) => name.replace(/\s*\d+분반$/, "").replace(/\s*\([^)]*\)$/, "").trim();
const sameCourse = (x, y) => shortName(x).replace(/\s/g, "") === shortName(y).replace(/\s/g, "");
const chip = (text, level = "") => `<span class="chip${level ? " " + level : ""}">${esc(text)}</span>`;
const list = (rows) => `<ul>${rows.map((r) => `<li>${r}</li>`).join("")}</ul>`;
// LearningX 동영상([C])의 LMS 마감은 '출석 인정' 마감이다. 넘기면 7일 동안 '지각'으로만 인정된다.
// D-day 쪽 색: 오늘·지남은 빨강, 3일 안은 노랑(형광펜), 그 뒤는 회색(긴급도를 글자 대신 색으로).
// 마감 한 줄 = 작은 티켓: 왼쪽 D-day 쪽(긴급도 색, 점선으로 뜯는 자리) + 오른쪽 제목과 날짜·과목.
const due = ([d, days, item], flag = "", sub = "") =>
  `<div class="due u${days <= 0 ? 0 : days <= 3 ? 1 : 2}"><span class="stub">${dday(days)}</span>` +
  `<div class="due-main"><span class="due-t">${a(item.url, item.title.trim())}</span>` +
  `<span class="due-m"><span class="${days <= 0 ? "bad" : days <= 3 ? "warn" : ""}">${dayLabel(d.slice(0, 10))} ${d.slice(11, 16)}</span>${sub}` +
  `${item.title.trim().startsWith("[C]") ? " · 출석 인정 마감, 넘기면 지각" : ""}${flag}</span></div></div>`;
const lateFlag = (it) => (it.missing ? ' <span class="warn">(미제출)</span>' : ' <span class="meta">(제출 방식 확인)</span>');

// 메모(KV "memos"): 사용자가 과목·학교 생활에 대해 적어 둔 말("이런 것도 있다", "이걸 봐 줘").
// PC 수집이 data/private/memos.json으로 내려받아 비공개 저장소에 올리고, Claude가 피드백·하루 계획 때 읽는다.
const memoDel = (id, back) =>
  `<form class="act" method="post" action="/memo"><input type="hidden" name="act" value="del">` +
  `<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="back" value="${esc(back)}"><button>지우기</button></form>`;

function memoBlock(memos, course, back, hint) {
  const rows = memos.filter((m) => m.course === course).map((m) =>
    // <p> 안에 <form>(지우기 버튼)을 넣으면 브라우저가 문단을 끊어서 <div>로 둔다.
    `<div class="msg"><span class="meta">${esc(kstIso(m.at).slice(5, 16).replace("-", "/").replace("T", " "))}</span>${memoDel(m.id, back)}\n${esc(m.text)}</div>`);
  return rows.join("") +
    `<form class="memo" method="post" action="/memo"><input type="hidden" name="act" value="add">` +
    `<input type="hidden" name="course" value="${esc(course)}"><input type="hidden" name="back" value="${esc(back)}">` +
    `<textarea name="text" rows="3" maxlength="2000" placeholder="${esc(hint)}"></textarea><button>메모 저장</button></form>`;
}

// 과목 카드 하나. 접힌 상태에서는 다음 할 일 한 줄과 위험 표시(칩), 펼치면 마감·놓친 과제·출결·공지·메시지.
// 나중에 과목별 GitHub 진행 상황도 이 카드에 붙인다.
function courseCard(name, id, open, { upcoming, late, messages, announcements, attendance, bodies, checked, done, nextFor, undated, memos }) {
  const dl = upcoming.filter((r) => r[2].course === name);
  const notes = undated.filter((it) => it.course === name);
  const doneHere = done.filter((it) => it.course === name);
  const miss = late.filter((r) => r[2].course === name);
  const missing = miss.filter((r) => r[2].missing).length;
  const msgs = messages.filter((m) => m.course === name);
  const unread = msgs.filter((m) => m.unread).length;
  const anns = announcements.filter((x) => x.course === name);
  const att = attendance.find((c) => sameCourse(c.course, name));

  const chips = [];
  if (att) chips.push(chip(`결석 ${att.used}/${att.limit}교시`, att.level));
  if (dl.length) chips.push(chip(`${dday(dl[0][1])} 마감 ${dl.length}`, dl[0][1] <= 2 ? "x" : dl[0][1] <= 7 ? "w" : ""));
  if (notes.length) chips.push(chip(`과제 안내 ${notes.length}`, "w"));
  if (missing) chips.push(chip(`미제출 ${missing}`, "w"));
  if (miss.length > missing) chips.push(chip(`제출 확인 ${miss.length - missing}`));
  if (unread) chips.push(chip(`안 읽음 ${unread}`));
  if (anns.length) chips.push(chip(`새 공지 ${anns.length}`));

  const nc = att?.next || nextFor(name);
  let next = "급한 것 없음";
  if (att?.level === "x" && nc) next = `다음 수업 ${dayLabel(nc.date)} ${nc.time} — 빠지면 한도 초과`;
  else if (notes.length) next = `새 과제 안내 · ${notes[0].title.trim()} — 마감 확인`;
  else if (dl.length) next = `${dday(dl[0][1])} · ${dl[0][2].title.trim()}`;
  else if (missing) next = `놓친 과제 · ${miss.find((r) => r[2].missing)[2].title.trim()}`;
  else if (nc) next = `다음 수업 ${dayLabel(nc.date)} ${nc.time}`;

  const level = att?.level === "x" || (dl.length && dl[0][1] <= 2) ? "x"
    : att?.level === "w" || missing || notes.length || (dl.length && dl[0][1] <= 7) ? "w" : "";
  const score = { x: 300, w: 200, "": 100 }[level] + missing * 10 + unread * 2 + dl.length;

  const parts = [];
  if (notes.length) parts.push("<h3>새 과제 안내 (강의자료실에서 열어 마감 확인)</h3>", list(notes.map((it) =>
    `${a(it.url, it.title.trim())}${button(it.id, "done", "완료로 표시", id)}`)));
  if (dl.length) parts.push("<h3>마감 (14일)</h3>", list(dl.map((r) => due(r) + button(r[2].id, "done", "완료로 표시", id))));
  if (miss.length) parts.push("<h3>놓친 과제</h3>", list(miss.map((r) => due(r, lateFlag(r[2])) + button(r[2].id, "done", "완료로 표시", id))));
  if (att) {
    const lines = [`결석 ${att.absent}교시 · 지각 ${att.late}회(결석 ${Math.floor(att.late / 3)}교시로 셈) → ${att.used}/${att.limit}교시, 여유 ${att.left}교시`];
    if (nc) lines.push(`다음 수업 ${dayLabel(nc.date)} ${nc.time}`);
    if (att.note) lines.push(att.note);
    parts.push(`<h3>출결 <span class="meta">(${esc(checked)} 앱 기준)</span></h3>`, list(lines.map(esc)));
  }
  if (anns.length) parts.push("<h3>새 공지 (7일)</h3>", list(anns.map((x) =>
    `<span class="meta">${esc((x.posted || "").slice(5, 10).replace("-", "/"))}</span> ${a(x.url, x.title.trim())}`)));
  if (msgs.length) parts.push("<h3>메시지</h3>", list(msgs.map((m) => conversation(m, bodies[m.id], false, id))));
  if (!parts.length) parts.push('<p class="meta">모아 둔 마감·공지·메시지가 없어요.</p>');
  parts.push('<h3>내 메모 <span class="meta">(Claude가 피드백할 때 읽어요)</span></h3>',
    memoBlock(memos, name, id, "이 과목에 대해 적어 둘 것, 봐 줬으면 하는 것"));
  if (doneHere.length) parts.push(`<details><summary>완료로 표시한 것 ${doneHere.length}개</summary>`,
    list(doneHere.map((it) => `${esc(it.title.trim())}${button(it.id, "undo", "되돌리기", id)}`)), "</details>");

  const html = `<details id="${id}" class="course${level ? " " + level : ""}"${open === id ? " open" : ""}><summary><div class="name">${esc(shortName(name))}</div>` +
    `<p class="next">${esc(next)}</p>${chips.length ? `<div class="chips">${chips.join("")}</div>` : ""}</summary>` +
    `<div class="cbody">${parts.join("")}</div></details>`;
  return { score, html };
}

// 클라우드 수집(매시 47분, 1분 안에 끝남) 직후인 50분까지 남은 초. 열어 둔 창이 한 시간에 한 번만 새로 고친다.
const REFRESH_MINUTE = 50;
function refreshSeconds(now) {
  const secs = ((REFRESH_MINUTE - now.getUTCMinutes() + 60) % 60) * 60 - now.getUTCSeconds();
  return secs < 60 ? secs + 3600 : secs;
}

// 탭(오늘·학교·나·돈 등)이 같이 쓰는 문서 틀. 위쪽 탭 줄은 그냥 링크다(자바스크립트 없음).
const TABS = [["오늘", "/"], ["플래너", "/planner"], ["학교", "/school"], ["트렌드", "/trend"], ["학습", "/learn"], ["나", "/me"], ["이력", "/portfolio"], ["프로젝트 후보", "/projects"], ["돈", "/money"]];
const TAB_SHORT = { "프로젝트 후보": "후보" }; // 폰 하단 탭 바에서만 짧게 보여 준다
// 탭 아이콘(24×24 선 아이콘, currentColor). 넓은 화면에선 숨기고 폰의 하단 탭 바에서만 보인다.
const TAB_ICON = {
  플래너: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8 14h3M8 17h6"/>',
  오늘: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>',
  학교: '<path d="M3 9.5 12 5l9 4.5-9 4.5z"/><path d="M7 11.5V16c1.5 1.3 3.2 2 5 2s3.5-.7 5-2v-4.5"/>',
  트렌드: '<path d="M4 17l5-5 3.5 3.5L20 8"/><path d="M15 8h5v5"/>',
  학습: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
  나: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5"/>',
  이력: '<rect x="4" y="7" width="16" height="12" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12h16"/>',
  "프로젝트 후보": '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.7.5 1 1.2 1 2.1h5c0-.9.3-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  돈: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M16 12.5h2M3 10h18"/>',
};
// 본문 아이콘(같은 24×24 선 아이콘). f가 붙은 것은 채운 모양.
const ICONS = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cal: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  alert: '<path d="M10.3 5.2a2 2 0 0 1 3.4 0l7 12A2 2 0 0 1 19 20H5a2 2 0 0 1-1.7-2.8z"/><path d="M12 10v3.5M12 16.5h.01"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
  bag: '<rect x="4" y="7" width="16" height="12" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12h16"/>',
  people: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="16.5" cy="8" r="2.5"/><path d="M16 13.5c2.4 0 4 1.4 4.5 4"/>',
  monitor: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
  spark: '<path d="M11 3.5c.7 4.6 2.9 6.8 7.5 7.5-4.6.7-6.8 2.9-7.5 7.5-.7-4.6-2.9-6.8-7.5-7.5 4.6-.7 6.8-2.9 7.5-7.5z"/><path d="M18.5 15c.3 1.7 1 2.4 2.5 2.6-1.5.3-2.2 1-2.5 2.6-.3-1.6-1-2.3-2.5-2.6 1.5-.2 2.2-.9 2.5-2.6z"/>',
};
const ico = (name, filled = false) => `<svg class="i${filled ? " f" : ""}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

function doc(tab, body, now, refresh) {
  const label = (t) => (TAB_SHORT[t] ? `<span class="t-f">${t}</span><span class="t-s">${TAB_SHORT[t]}</span>` : `<span>${t}</span>`);
  const nav = `<nav class="tabs" aria-label="탭">${TABS.map(([t, href]) =>
    `<a href="${href}"${t === tab ? ' class="on" aria-current="page"' : ""}>` +
    `<svg viewBox="0 0 24 24" aria-hidden="true">${TAB_ICON[t] || ""}</svg>${label(t)}</a>`).join("")}</nav>`;
  const head = [
    "<!doctype html>", '<html lang="ko">', "<head>", '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    // same-origin: 바깥 링크에는 주소를 안 보내고(링크마다 noreferrer도 붙임), 내 버튼·메모 폼에는 출처가 붙게 한다.
    // no-referrer로 두면 브라우저가 폼의 Origin을 null로 보내 /mark·/memo가 막힌다.
    '<meta name="referrer" content="same-origin">',
    '<meta name="robots" content="noindex, nofollow">',
    refresh ? `<meta http-equiv="refresh" content="${refreshSeconds(now)}">` : "", // 창을 열어 둬도 새 수집 직후 한 번 새로 그린다
    `<link rel="icon" href="${esc(ICON)}">`,
    `<title>${tab} · 허브</title>`, `<style>${STYLE}</style>`, "</head>", tab === "오늘" || tab === "플래너" ? '<body class="wide">' : "<body>", nav,
  ].filter(Boolean);
  // 모든 탭 구석의 💬: 허브 챗봇(/chat)으로. 어느 탭에서 왔는지 같이 넘긴다.
  // 모든 탭 구석의 💬: 누르면 이 페이지 위에 대화창이 뜬다(:target, 자바스크립트 없음). 안은 /chat?embed=1 iframe이라
  // 보내고 답 받는 동안 보던 페이지를 떠나지 않는다. 처음 열 때만 불러온다(loading=lazy + 닫혀 있으면 display:none).
  const fab = tab === "대화" ? "" :
    `<div id="chat" class="chat-pop" role="dialog" aria-label="허브에게 말하기"><div class="cp-head"><b>허브에게 말하기</b>` +
    `<span><a href="/chat?from=${encodeURIComponent(tab)}" title="크게 보기">⤢</a><a href="#c" aria-label="닫기">✕</a></span></div>` +
    `<iframe src="/chat?embed=1&amp;from=${encodeURIComponent(tab)}#last" loading="lazy" title="허브 챗봇"></iframe></div>` +
    `<a class="chat-fab" href="#chat" aria-label="허브에게 말하기" title="허브에게 말하기">💬</a>`;
  // 로그아웃: Cloudflare Access 세션을 끝낸다(모든 Access 앱 공통). 다른 이메일로 다시 들어갈 때 쓴다.
  // 같은 사이트의 /cdn-cgi/access/logout은 Access가 처리하고 Pages 함수까지 오지 않는다.
  const foot = tab === "대화" ? "" : '<footer class="foot"><a href="/cdn-cgi/access/logout">로그아웃</a> <span>· 다른 이메일로 들어가려면 로그아웃 후 다시 열기</span></footer>';
  return [...head, ...body, foot, fab, "</body>", "</html>"].join("\n") + "\n";
}

// 허브 챗봇 화면(/chat). 자바스크립트 없이 폼으로 보내고, 답이 오면 이 화면으로 돌아온다(대화 기록은 KV chat_log).
const QUICK = ["오늘 시간표 다시 짜줘", "오늘 남은 할 일 뭐야?", "이번 주 기록 보고 피드백 해줘"];
// pending: 노트북(구독)이 답을 만드는 중이면 {text, sec}. 보낸 말과 '만드는 중' 말풍선을 맨 끝에 붙인다(화면은 3초마다 새로 고침).
const viaTag = (t) => (t.via === "구독" ? " · 노트북" : "");
const pendingHtml = (p) => p
  ? `<div class="bubble me">${esc(p.text)}<span class="when">방금</span></div><div class="bubble bot wait" id="last">노트북(구독)으로 답 만드는 중… ${p.sec}초<br><small>보통 15~40초 걸려요. 이 화면은 저절로 새로 고쳐져요.</small></div>`
  : "";
export function renderChat(log, from, now, { embed = false, pending = null } = {}) {
  const turns = (log?.turns || []).slice(-20);
  const back = TABS.find(([t]) => t === from)?.[1] || "/";
  if (embed) return renderChatEmbed(turns, from, back, now, pending);
  const items = turns.map((t, i) => [
    `<div class="bubble me">${esc(t.user)}<span class="when">${esc(t.at.slice(5, 16).replace("T", " "))} · ${esc(t.from || "")}${viaTag(t)}</span></div>`,
    `<div class="bubble bot"${i === turns.length - 1 && !pending ? ' id="last"' : ""}>${esc(t.reply)}</div>`,
    t.notes?.length ? `<div class="chg">${t.notes.map((n) => `<span>✓ ${esc(n)}</span>`).join("")}</div>` : "",
  ].join("")).join("\n") + pendingHtml(pending);
  const body = [
    '<main class="chat">',
    `<h1>허브에게 말하기</h1><p class="sub">일정이 바뀌면 그냥 말하세요. 일정·할 일·오늘 시간표·폰 알림이 같이 바뀌어요. 답은 10~20초 걸려요. · <a href="${back}">← ${esc(from)} 탭으로</a></p>`,
    items || '<p class="empty">예: "오늘 저녁 7시 친구 약속, 가는 데 1시간", "내일 운영체제 휴강", "웹 보안 발표 목요일 2시로 넣어줘"</p>',
    '<form method="post" action="/chat">',
    `<input type="hidden" name="from" value="${esc(from)}">`,
    '<textarea name="text" maxlength="600" placeholder="예: 오늘 7시에 친구 약속 생겼어" aria-label="할 말"></textarea>',
    `<div class="row">${QUICK.map((q) => `<button type="submit" name="quick" value="${esc(q)}">${esc(q)}</button>`).join("")}` +
      '<button class="send" type="submit">보내기</button></div>',
    "</form>",
    "</main>",
  ];
  return doc("대화", body, now, false);
}

// 떠 있는 대화창 안(iframe)에 들어가는 작은 대화 화면. 탭·💬 없이 대화와 입력 칸만.
// 방금 대화로 바뀐 게 있으면 '반영해서 새로 보기'(target=_top)로 보던 탭을 새로 연다.
function renderChatEmbed(turns, from, back, now, pending = null) {
  const last = turns[turns.length - 1];
  const fresh = !pending && last?.notes?.length && now - Date.parse(last.at) < 5 * 60 * 1000;
  const items = turns.slice(-12).map((t, i, arr) => [
    `<div class="bubble me">${esc(t.user)}<span class="when">${esc(t.at.slice(5, 16).replace("T", " "))}${t.from === "자동" ? " · 자동" : ""}${viaTag(t)}</span></div>`,
    `<div class="bubble bot"${i === arr.length - 1 && !pending ? ' id="last"' : ""}>${esc(t.reply)}</div>`,
    t.notes?.length ? `<div class="chg">${t.notes.map((n) => `<span>✓ ${esc(n)}</span>`).join("")}</div>` : "",
  ].join("")).join("\n") + pendingHtml(pending);
  return [
    "<!doctype html>", '<html lang="ko">', "<head>", '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'")}">`,
    '<meta name="referrer" content="same-origin">', '<meta name="robots" content="noindex, nofollow">',
    `<style>${STYLE}</style>`, "</head>", '<body class="emb">',
    `<div class="emb-log">${items || '<p class="empty">일정이 바뀌면 그냥 말하세요. 일정·할 일·시간표·폰 알림이 같이 바뀌어요.<br>예: "내일 운영체제 휴강", "오늘 7시 친구 약속, 가는 데 1시간", "러닝 했어"</p>'}</div>`,
    fresh ? `<a class="emb-apply" href="${back}" target="_top">↻ 바뀐 것 반영해서 ${esc(from)} 탭 새로 보기</a>` : "",
    '<form class="emb-form" method="post" action="/chat">',
    `<input type="hidden" name="from" value="${esc(from)}"><input type="hidden" name="embed" value="1">`,
    `<div class="emb-q">${QUICK.map((q) => `<button type="submit" name="quick" value="${esc(q)}">${esc(q)}</button>`).join("")}</div>`,
    '<div class="emb-in"><textarea name="text" maxlength="600" rows="2" placeholder="예: 오늘 7시에 친구 약속 생겼어" aria-label="할 말"></textarea><button class="send" type="submit">보내기</button></div>',
    '<p class="emb-tip">노트북이 켜져 있으면 구독으로, 꺼져 있으면 API로 답해요. 10~40초 걸려요.</p>',
    "</form>", "</body>", "</html>",
  ].join("\n");
}

// '나' 탭의 진로 칸: 시험 정보와 준비 체크리스트. 공고가 바뀌면 profile.json만 고치면 된다.
function career(c, kv, table) {
  if (!c) return [];
  const rows = (c.checklist || []).map(([item, state, level]) => `<tr><td>${esc(item)}</td><td class="wrap">${level ? chip(state, level) : esc(state)}</td></tr>`);
  const sources = (c.sources || []).map(([name, url]) => a(url, name)).join(", ");
  return [
    `<h2>${esc(c.title)}</h2>`, kv(c.facts || []),
    '<h3 class="sub">준비 체크리스트</h3>', table(["항목", "상태"], rows),
    `<p class="meta">${esc(c.note || "")}${sources ? ` 출처: ${sources}` : ""}</p>`,
  ];
}

// '나' 탭: 학업·졸업요건·장학·자격증·프로젝트·활동·생활과 Claude의 '부족한 점·채울 점'.
// 원본은 data/private/profile.json(KV "profile"). 남에게 보여 주기용이 아니라 나를 파악하는 기록이다.
export function renderMe(profile, now, { memos = null } = {}) {
  const p = profile || {};
  const kv = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
  const table = (head, rows) => `<div class="tbl"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows.join("")}</tbody></table></div>`;
  const sems = (p.semesters || []).map(([term, tried, got, gpa, rank, note]) =>
    `<tr><td>${esc(term)}</td><td>${got ?? "–"} / ${tried}</td><td>${esc(gpa)}</td><td>${esc(rank)}</td><td class="wrap meta">${esc(note)}</td></tr>`);
  const grad = (p.graduation || []).map(([item, cur, state, level]) =>
    `<tr><td>${esc(item)}</td><td>${esc(cur)}</td><td>${chip(state, level)}</td></tr>`);
  const money = (p.scholarships || []).map(([term, name, won]) => `<tr><td>${esc(term)}</td><td>${esc(name)}</td><td class="num">${esc(won)}</td></tr>`);
  const projects = (p.projects || []).map((x) =>
    `<b>${x.link ? a(x.link, x.name) : esc(x.name)}</b> <span class="meta">${esc(x.period)}</span><br>${esc(x.what)}` +
    `<br><span class="meta">${esc(x.where)} · ${esc(x.role)}</span>`);
  const certs = (p.certificates || []).map((c) => `${esc(c.name)} <span class="meta">${esc(c.date || "")} ${esc(c.note || "")}</span>`);
  const body = [
    `<header><p class="status">${esc(p.updated || "")} 기준 · 남에게 보여 주기용이 아니라 나를 파악하고 채우기 위한 기록</p></header>`,
    "<main>",
    `<section class="me">${kv(p.summary || [])}</section>`,
    "<h2>부족한 점·채울 점 <span class=\"meta\">(Claude 피드백)</span></h2>",
    `<ul class="fbs">${(p.feedback || []).map((f) => `<li class="${esc(f.level || "")}">${esc(f.text)}</li>`).join("")}</ul>`,
    "<h2>학업</h2>", table(["학기", "취득 / 신청", "평점", "등수", "메모"], sems),
    '<h3 class="sub">졸업요건</h3>', table(["항목", "현재", "상태"], grad),
    ...career(p.career, kv, table),
    "<h2>자격증</h2>", certs.length ? list(certs) : '<p class="meta">아직 기록이 없어요. 가진 게 있으면 아래 메모로 알려 주세요.</p>',
    "<h2>프로젝트</h2>", list(projects),
    "<h2>활동</h2>", list((p.activities || []).map(([n, when, note]) => `<b>${esc(n)}</b> <span class="meta">${esc(when)}</span><br>${esc(note)}`)),
    "<h2>장학금 기록</h2>", table(["학기", "장학금", "금액(원)"], money),
    "<h2>일·생활</h2>", kv(p.life || []),
    "<h2>알려 주면 채울 것</h2>", list((p.ask || []).map(esc)),
    '<h2 id="me">나에 대한 메모</h2>',
    memoBlock(memos?.memos || [], "나", "me", "자격증·대회 결과·진로·하고 싶은 것 등 나에 대해 적어 둘 것"),
    "</main>",
  ];
  return doc("나", body, now, false);
}

const won = (n) => `${(Math.round(n / 1000) / 10).toLocaleString("en-US")}만원`;

// '돈' 탭. 수입·고정 지출은 data/private/money.json(손으로 채움), 앱 결제는 spending.json(Play 주문 요약).
// 한 달 흐름 막대(수입을 어디에 쓰는지)가 이 탭의 중심이고, 나머지는 그 뒷받침이다.
export function renderMoney(money, spending, now, { memos = null, benefits = null } = {}) {
  const m = money || {};
  const sp = spending || {};
  const table = (head, rows) => `<div class="tbl"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows.join("")}</tbody></table></div>`;
  const sum = (rows) => rows.reduce((t, r) => t + r[2], 0);
  const income = sum(m.income || []);
  const fixed = sum(m.fixed || []);
  const dating = "앱 결제"; // spending.json(scripts/play_summary.py)의 분류 이름. app_names.json에서 정한다
  const appMonthly = Math.round((sp.by_category?.[dating] || 0) / 12);
  const left = income - fixed - appMonthly;

  // 한 달 흐름: 수입을 100%로 둔 막대 하나. 색 말고 옆 글자로도 읽히게 항목마다 금액을 적는다.
  const parts = [...(m.fixed || []).map((x, i) => [x[0], x[2], i ? "s3" : "s1"]), ["앱 결제(1년 평균)", appMonthly, "s2"], ["남는 돈(식비 쓰기 전)", Math.max(left, 0), "s0"]];
  const flow = `<div class="flow" role="img" aria-label="한 달 수입 ${won(income)}의 쓰임">${parts.filter((x) => x[1] > 0).map(([n, v, c]) =>
    `<i class="${c}" style="flex:${v} 0 0" title="${esc(n)} ${won(v)}"></i>`).join("")}</div>`;
  const flowRows = parts.map(([n, v, c]) => `<li><span class="key ${c}"></span>${esc(n)}<b>${won(v)}</b></li>`).join("");

  // 월별 막대: AI·도구와 앱 결제를 쌓는다. 축은 하나, 값 글자는 가장 큰 달만 붙이고 나머지는 표로 본다.
  const months = Object.entries(sp.months || {});
  const totals = months.map(([, v]) => (v[dating] || 0) + (v["AI·도구"] || 0) + (v["기타"] || 0));
  const max = Math.max(...totals, 1);
  const bars = months.map(([k, v], i) => {
    const tool = v["AI·도구"] || 0;
    const app = (v[dating] || 0) + (v["기타"] || 0);
    const tip = `${k} 합계 ${won(tool + app)} (도구 ${won(tool)}, 앱 결제 ${won(app)})`;
    return `<div class="bar" title="${esc(tip)}">${totals[i] === max ? `<em>${won(totals[i])}</em>` : ""}` +
      `<i class="s2" style="height:${((app / max) * 100).toFixed(1)}%"></i><i class="s1" style="height:${((tool / max) * 100).toFixed(1)}%"></i>` +
      `<span>${Number(k.slice(5))}월</span></div>`;
  });
  const monthRows = months.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${won(v["AI·도구"] || 0)}</td><td class="num">${won((v[dating] || 0) + (v["기타"] || 0))}</td></tr>`);
  const apps = (sp.apps || []).filter((a) => a.year > 0).slice(0, 8).map((a) =>
    `<tr><td class="wrap">${esc(a.name)}</td><td class="num">${a.year.toLocaleString("en-US")}</td><td class="num">${a.total.toLocaleString("en-US")}</td><td class="num">${a.count}</td><td>${esc(a.last)}</td></tr>`);
  const body = [
    `<header><p class="status">${esc(m.updated || "")} 기준 · ${esc(m.basis || "")}</p></header>`,
    "<main>",
    // 맨 위 요약 카드: 라벨 → 큰 숫자(식비 쓰기 전 남는 돈) → 수입 대비 쓰임 막대 → 항목별 금액.
    '<section class="me money-hero">',
    '<p class="label">식비 쓰기 전 남는 돈 <span class="meta">· 한 달</span></p>',
    `<p class="hero-num${left < 0 ? " bad" : ""}">${won(left)}</p>`,
    `<p class="meta">수입 ${won(income)} 중 고정 지출 ${won(fixed)}, 앱 결제 ${won(appMonthly)}</p>`,
    flow, `<ul class="legend">${flowRows}</ul>`,
    "</section>",
    "<h2>봐야 할 점</h2>",
    `<ul class="fbs">${(m.feedback || []).map((f) => `<li class="${esc(f.level || "")}">${esc(f.text)}</li>`).join("")}</ul>`,
    ...benefitsBlock(benefits, now),
    ...(m.loans?.length ? ["<h2>대출 한눈에</h2>", table(["대출", "금액", "근거", "확인할 것"], m.loans.map(([n, v, src, note]) =>
      `<tr><td class="wrap">${esc(n)}</td><td class="wrap">${esc(v)}</td><td>${esc(src)}</td><td class="wrap meta">${esc(note)}</td></tr>`))] : []),
    "<h2>앱 스토어 월별 결제 <span class=\"meta\">(최근 1년)</span></h2>",
    `<div class="bars">${bars.join("")}</div>`,
    '<ul class="legend row"><li><span class="key s1"></span>AI·도구</li><li><span class="key s2"></span>앱 결제</li></ul>',
    `<details><summary>월별 금액 표</summary>${table(["월", "AI·도구", "앱 결제"], monthRows)}</details>`,
    "<h2>앱 순위 <span class=\"meta\">(최근 1년 기준)</span></h2>",
    table(["앱", "최근 1년(원)", "전체(원)", "건수", "마지막"], apps),
    `<p class="meta">최근 1년 합계 ${(sp.year_won || 0).toLocaleString("en-US")}원, 기록 전체 ${(sp.total_won || 0).toLocaleString("en-US")}원(${esc((sp.range || []).join(" ~ "))}). 취소·0원 제외, 앱 이름은 아이콘을 보고 붙였어요.</p>`,
    "<h2>지금 나가는 정기 결제</h2>",
    table(["이름", "금액", "상태"], (m.subscriptions || []).map(([n, price, state, level]) =>
      `<tr><td>${esc(n)}</td><td>${esc(price)}</td><td>${level ? chip(state, level) : esc(state)}</td></tr>`)),
    ...(m.big?.length ? ["<h2>확인할 큰 지출 <span class=\"meta\">(최근 1년)</span></h2>",
      table(["항목", "금액", "메모"], m.big.map(([n, v, note, level]) =>
        `<tr><td class="wrap">${esc(n)}</td><td class="wrap">${esc(v)}</td><td class="wrap">${chip(note, level)}</td></tr>`))] : []),
    "<h2>아직 없는 것</h2>", list((m.missing || []).map(esc)),
    '<h2 id="memo">돈 메모</h2>',
    memoBlock(memos?.memos || [], "돈", "money", "쓴 곳, 줄이고 싶은 것, 계획 등 돈에 대해 적어 둘 것"),
    "</main>",
  ];
  return doc("돈", body, now, false);
}

// '받을 수 있는 지원'(KV benefits, PC의 hub/collectors/benefits.py가 보조금24에서 하루 한 번 거른 것).
// 나이·지역(profile.json의 사는 곳)·대학생 조건으로 걸렀고, "<내 시> 제외" 사업은 이미 빠져 있다. 7일 안에 처음 본 것은 '새' 표시.
function benefitsBlock(b, now) {
  if (!b?.items?.length) return [];
  const fresh = (d) => d && now - Date.parse(`${d}T00:00:00+09:00`) < 7 * 86400000;
  const safe = (u) => (/^https:\/\//.test(u || "") ? u : "");
  const rows = b.items.slice(0, 20).map((i) => {
    const link = safe(i.url);
    const name = link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(i.name)}</a>` : esc(i.name);
    const tags = [...(i.why || []).map((w) => chip(w, "")), ...(i.check || []).map((w) => chip(w, "w"))].join(" ");
    return `<li>${fresh(i.first_seen) ? '<i class="r-now">새</i> ' : ""}<b>${name}</b> <span class="meta">${esc(i.org)}${i.deadline ? ` · ${esc(i.deadline)}` : ""}${i.source === "온통청년" ? " · 온통청년" : ""}</span>` +
      `${tags ? `<br>${tags}` : ""}<details><summary>${esc(i.summary || "내용 보기")}</summary>` +
      `<p class="meta">대상: ${esc(i.target)}</p><p class="meta">지원: ${esc(i.support)}</p><p class="meta">신청: ${esc(i.how)}</p></details></li>`;
  });
  return [
    `<h2>받을 수 있는 지원 <span class="meta">(${esc(b.source || "보조금24")} · ${esc(b.checked || "")} 확인 · ${b.total || 0}건 중 ${b.matched || 0}건)</span></h2>`,
    `<p class="meta">만 ${esc(String(b.me?.age ?? "?"))}세 · ${esc(b.me?.province || "")} ${esc(b.me?.city || "")}시 · 대학생 기준으로 거른 목록이에요. "${esc(b.me?.city || "")} 제외" 사업은 뺐어요. 최종 자격은 각 링크에서 확인해요.</p>`,
    `<ul class="fbs benefits">${rows.join("")}</ul>`,
  ];
}

// 예약 작업이 쓴 마크다운(다이제스트·레슨)을 HTML로. 제목·목록·굵게·코드·링크·인용만 알고, 나머지는 글자 그대로 보여 준다.
const mdInline = (s) => esc(s)
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
// opts.li(내용, 번호): 목록 줄마다 뒤에 붙일 HTML(트렌드 탭의 저장 버튼). 번호는 그 글에서 몇 번째 목록 줄인지(listItems와 같은 순서).
function md(text, opts = {}) {
  const out = [];
  let listTag = "", code = null, para = [], table = [], li = 0;
  const cells = (l) => l.replace(/^\||\|$/g, "").split(/(?<!\x5c)\|/).map((c) => mdInline(c.trim().replace(/\x5c\|/g, "|")));
  const flush = () => {
    if (para.length) out.push(`<p>${para.join("<br>")}</p>`);
    para = [];
    if (table.length) {
      const sep = (l) => /^\|[\s:|-]+\|$/.test(l);
      const head = table.length > 1 && sep(table[1]) ? table[0] : null;
      const row = (l, tag) => `<tr>${cells(l).map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;
      out.push(`<div class="tw"><table>${head ? row(head, "th") : ""}${table.slice(head ? 2 : 0).filter((l) => !sep(l)).map((l) => row(l, "td")).join("")}</table></div>`);
      table = [];
    }
    if (listTag) out.push(`</${listTag}>`);
    listTag = "";
  };
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    if (code !== null) {
      if (raw.trim().startsWith("```")) { out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`); code = null; } else code.push(raw);
      continue;
    }
    const line = raw.trim();
    let m;
    if (line.startsWith("```")) { flush(); code = []; }
    else if (!line || /^-{3,}$/.test(line)) flush();
    else if (/^\|.*\|$/.test(line)) { if (!table.length) flush(); table.push(line); }
    else if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flush(); out.push(`<${m[1].length <= 2 ? "h3" : "h4"}>${mdInline(m[2])}</${m[1].length <= 2 ? "h3" : "h4"}>`); }
    else if ((m = /^(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line))) {
      const tag = m[1] ? "ol" : "ul";
      if (para.length || table.length || (listTag && listTag !== tag)) flush();
      if (!listTag) { out.push(`<${tag}>`); listTag = tag; }
      out.push(`<li>${mdInline(m[2])}${opts.li ? opts.li(m[2], li) : ""}</li>`);
      li++;
    }
    else if (line.startsWith(">")) { flush(); out.push(`<blockquote>${mdInline(line.replace(/^>\s?/, ""))}</blockquote>`); }
    else { if (listTag || table.length) flush(); para.push(mdInline(line)); }
  }
  if (code !== null) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
  flush();
  return `<div class="md">${out.join("\n")}</div>`;
}

// 마크다운에서 목록 줄(코드 블록 밖)의 내용을 순서대로. md()의 opts.li 번호, PC(hub/cloudsync.py의 _list_items)와 같은 규칙이다.
export function listItems(text) {
  const items = [];
  let inCode = false;
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) { inCode = !inCode; continue; }
    const m = !inCode && /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (m) items.push(m[1]);
  }
  return items;
}

export const TREND_ITEM_RE = /^(\d{4}-\d{2}-\d{2})\.(\d{1,3})$/; // 다이제스트 항목 id: "<날짜>.<몇 번째 목록 줄>"
const mmdd = (d) => String(d || "").slice(5, 10).replace("-", "/");

// 다이제스트 항목 옆의 저장 버튼(/trendsave). 누른 뒤 그 줄로 돌아오도록 닻(id)을 같이 둔다.
const saveButton = (id, on, back) =>
  ` <span id="i${id}"></span><form class="act${on ? " on" : ""}" method="post" action="/trendsave"><input type="hidden" name="act" value="${on ? "del" : "add"}">` +
  `<input type="hidden" name="id" value="${id}"><input type="hidden" name="back" value="${esc(back)}"><button>${on ? "★ 저장됨" : "☆ 저장"}</button></form>`;

// '트렌드' 탭(/trend): PC 예약 작업 morning-trend가 data/private/trend에 쓴 다이제스트·주간 정리(KV "trend")와 저장해 둔 항목(KV "trend_saved").
// tag가 있으면 그 꼬리표가 붙은 줄만 모아 보여 준다(/trend?tag=포렌식).
export function renderTrend(trend, now, { memos = null, saved = null, tag = "" } = {}) {
  const t = trend || {};
  const digests = t.digests || [], weekly = t.weekly || [], tags = t.tags || {};
  const kept = saved?.items || [];
  const on = new Set(kept.map((s) => s.id));
  const digest = (r, back) => md(r.text, { li: (_, n) => saveButton(`${r.date}.${n}`, on.has(`${r.date}.${n}`), back) });
  const older = (rows, draw) => rows.slice(1).map((r) =>
    `<details class="old"><summary><span class="meta">${esc(mmdd(r.date))}</span> ${esc(r.title || "")}</summary>${draw(r)}</details>`).join("");
  const chips = Object.keys(tags).length || kept.length
    ? `<p class="chips"><a class="chip${tag ? "" : " cur"}" href="/trend">전체</a>` +
      Object.entries(tags).map(([k, rows]) => `<a class="chip${k === tag ? " cur" : ""}" href="/trend?tag=${encodeURIComponent(k)}">[${esc(k)}] ${rows.length}</a>`).join("") +
      (kept.length ? `<a class="chip" href="/trend#saved">★ 저장 ${kept.length}</a>` : "") + "</p>"
    : "";
  const head = [
    `<header><p class="status">${esc(t.updated || "아직 없음")} 갱신 · 매일 아침 PC의 Claude 예약 작업이 만들어요(PC와 Claude 앱이 켜져 있을 때)</p></header>`,
    "<main>", chips,
  ];
  if (tag && tags[tag]) {
    const rows = [...tags[tag]].sort((a, b) => b.date.localeCompare(a.date));
    return doc("트렌드", [...head,
      `<h2>[${esc(tag)}] 모아 보기 <span class="meta">${rows.length}개 · 최근 60일</span></h2>`,
      `<div class="md"><ul>${rows.map((r) => `<li><span class="meta">${esc(mmdd(r.date))}</span> ${mdInline(r.text)}${saveButton(r.id, on.has(r.id), `tag:${tag}`)}</li>`).join("")}</ul></div>`,
      "</main>"].filter(Boolean), now, false);
  }
  const body = [
    ...head,
    weekly[0] ? `<h2 id="weekly">주간 정리 <span class="meta">(${esc(mmdd(weekly[0].date))})</span></h2>\n<details class="sec"><summary>${esc(weekly[0].title || "이번 주 정리")}</summary>${md(weekly[0].text)}</details>${older(weekly, (r) => md(r.text))}` : "",
    `<h2 id="digest">트렌드 다이제스트${digests[0] ? ` <span class="meta">(${esc(digests[0].date)})</span>` : ""}</h2>`,
    digests[0] ? digest(digests[0], "trend") : '<p class="meta">아직 다이제스트가 없어요. 다음 실행 뒤에 채워져요.</p>',
    digests.length > 1 ? `<h3 class="sub">지난 다이제스트</h3>${older(digests, (r) => digest(r, "trend"))}` : "",
    `<h2 id="saved">저장한 것 <span class="meta">${kept.length}개</span></h2>`,
    kept.length
      ? `<div class="md"><ul>${kept.map((s) => `<li><span class="meta">${esc(mmdd(s.date))}</span> ${mdInline(s.text)}${saveButton(s.id, true, "saved")}</li>`).join("")}</ul></div>`
      : '<p class="meta">항목 옆의 ☆ 저장을 누르면 여기에 모여요. 다이제스트가 지나가도 남아요.</p>',
    weekly[0] ? "" : '<p class="meta">주간 정리는 일요일 아침 실행 때 생겨요.</p>',
    '<h2 id="memo">요청·메모</h2>',
    memoBlock(memos?.memos || [], "트렌드", "trend", "다음엔 이 주제 해 줘, 이 소스는 빼 줘, 이건 어려웠어 같은 요청(다음 실행이 읽고 반영해요)"),
    "</main>",
  ].filter(Boolean);
  return doc("트렌드", body, now, false);
}

// 'Claude 아침 조언' 카드(KV "advice", PC의 python -m hub advice가 만든다). 조언은 PII 가드레일 게이트웨이를 지나 만들어지고,
// 카드 아래에서 'Claude가 실제로 받은 글'(가명표로 가린 글)과 가린 개수를 보여 준다. 오늘 것이 아니면 날짜를 붙여 흐리게 보여 준다.
function aiCard(advice, now) {
  if (!advice?.text) return "";
  const today = kstDate(now);
  const night = Number(kstIso(now).slice(11, 13)) < 6 && advice.date === addDays(today, -1); // 새벽은 어젯밤 조언 그대로
  const stale = advice.date !== today && !night;
  const at = kstIso(advice.generated_at || now);
  const g = advice.guard || {};
  const kinds = Object.entries(g.masked || {}).map(([k, n]) => `${k} ${n}`).join(" · ");
  // 맨 위 '지금 할 1개'는 카드 제목으로, '오늘 시간표'는 카드 밖의 표(planBlock)로 따로 보여 준다.
  const rest = splitPlan(advice.text).rest.replace(/^##\s*지금 할 1개[^\n]*\n+[^\n]*\n?/, "").trim();
  const sent = esc(advice.sent_preview || "").replace(/\[([가-힣]+\d+)\]/g, "<mark>[$1]</mark>");
  return [
    `<section class="ai"${stale ? ' style="opacity:.7"' : ""}><div>`,
    `<p class="ai-head"><span class="ai-badge">${ico("spark", true)}Claude 아침 조언</span><span class="meta">${stale ? `${at.slice(5, 7)}/${at.slice(8, 10)} ` : ""}${at.slice(11, 16)} · ${esc(advice.model || "")}</span></p>`,
    `<p class="ai-now">${mdInline(advice.now_one || "")}</p>`,
    rest ? `<details${stale ? "" : " open"}><summary>놓치면 안 되는 것 · 한마디</summary><div class="md">${md(rest)}</div></details>` : "",
    `<p class="shield-row"><span class="chip shield">🛡 개인정보 ${g.masked_total ?? 0}개 가리고 보냄</span>` +
      (kinds ? `<span class="chip">${esc(kinds)}</span>` : "") +
      `<span class="chip">되돌림 ${g.restored ?? 0}</span><span class="chip${g.leaks ? " x" : ""}">새어 나옴 ${g.leaks ?? 0}</span>` +
      `<span class="chip">${esc(g.gateway || "게이트웨이")}${g.layer0 ? " + Layer 0" : ""}</span></p>`,
    sent ? `<details><summary>Claude가 실제로 받은 글 보기 (가린 글)</summary><pre class="sent">${sent}</pre></details>` : "",
    "</div></section>",
  ].filter(Boolean).join("\n");
}

// 조언 글에서 '## 오늘 시간표' 부분을 떼어 칸 목록으로 만든다. 줄 모양: '- HH:MM~HH:MM [고정] 내용'.
// 새벽(06시 전) 시각은 전날 밤의 연속으로 보고 1440분을 더해 순서를 맞춘다.
export function splitPlan(text) {
  const m = /^##\s*오늘 시간표[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(text || "");
  if (!m) return { plan: [], rest: text || "" };
  const plan = [];
  for (const line of m[1].split("\n")) {
    const r = /^\s*[-*]\s*(\d{1,2}):(\d{2})\s*[~–-]\s*(\d{1,2}):(\d{2})\s*(\[고정\])?\s*(.*)$/.exec(line);
    if (!r) continue;
    let s = Number(r[1]) * 60 + Number(r[2]);
    let e = Number(r[3]) * 60 + Number(r[4]);
    if (plan.length && s < 360 && plan[0].s >= 360) s += 1440;
    while (e <= s) e += 1440; // 자정 넘는 칸(23:50~00:20)
    plan.push({ s, e, fixed: !!r[5], title: r[6].trim() });
  }
  return { plan, rest: text.slice(0, m.index) + text.slice(m.index + m[0].length) };
}

// 칸 종류(글자에서 짐작). 순서가 중요: '알바 출발'은 이동, '야식·씻기·알바 준비'는 식사로 먼저 잡힌다.
const PLAN_KIND = [
  ["move", "이동", /출발|이동|귀가|등교|하교|도보|가는 길|외출 준비|나갈 준비/],
  ["sport", "운동", /러닝|달리기|푸시업|턱걸이|니레이즈|니업|롤아웃|맨몸 운동|운동|빠르게 걷기/],
  ["mind", "명상·독서", /명상|독서|책 읽|돌아보기|일기/],
  ["money", "돈", /돈 버는|부업|외주|수입/],
  ["meal", "식사", /식사|밥|점심|저녁|아침|야식|간식/],
  ["rest", "쉬기", /휴식|쉬기|쉬고|쉬는|샤워|씻|산책|스트레칭/],
  ["sleep", "잠", /취침|수면|낮잠|잠(?!깐|시)|기상/],
  ["work", "알바", /알바|근무/],
  ["cls", "수업", /수업|강의|보고회|발표회/],
];
export const planKind = (t) => PLAN_KIND.find(([, , re]) => re.test(t)) || ["focus", "할 일"];
const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`);

// ── 오늘 시간표 / 플래너 ──
// 시간표 글(조언 '## 오늘 시간표')을 칸 목록으로 바꾸고, 완료 표시를 붙인다.
// 체크: 습관 칸 → KV habits_log(푸시·잔소리 훅·연속 일수와 같은 기록), 그 밖의 칸 → KV plan_done {날짜: {칸 키: 시각}}. 폼은 /plan.
// 화면 둘: '오늘' 탭에는 지금 칸 + 다음 2칸만(planBlock), '플래너' 탭(/planner)에는 지난 칸까지 하루 전부(renderPlanner).
const HABIT_RE = [["meditate", /명상/], ["run", /러닝|달리기|빠르게 걷기/], ["strength", /맨몸 운동|푸시업|턱걸이|니레이즈|롤아웃/], ["money", /돈 버는/], ["read", /독서|책 읽/], ["journal", /돌아보기|일기/], ["forensics", /포렌식/]];
export const habitIdOf = (t) => (HABIT_RE.find(([, re]) => re.test(t)) || [""])[0]; // 습관 칸이면 그 습관 id
export const habitTitle = (t) => HABIT_RE.some(([, re]) => re.test(t)); // 습관 칸인지(시간표 ↔ 과제 잇기에서 뺀다)
export const planKey = (s, title) => { // 칸 키: 시작 시각 + 글자의 짧은 해시(챗봇이 다시 짜면 바뀐 칸은 새 칸)
  let h = 5381;
  for (const ch of `${hm(s)}|${title}`) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return h.toString(36);
};
function checkForm(day, key, habit, on, label, back = "") {
  return `<form class="ck" method="post" action="/plan"><input type="hidden" name="day" value="${day}">` +
    `<input type="hidden" name="k" value="${key}"><input type="hidden" name="h" value="${habit}">` +
    (back ? `<input type="hidden" name="back" value="${back}">` : "") +
    `<input type="hidden" name="act" value="${on ? "undo" : "done"}">` +
    `<button aria-label="${esc(label)} ${on ? "체크 풀기" : "완료"}">${on ? "✓" : ""}</button></form>`;
}
const planDayOf = (now) => kstDate(new Date(now.getTime() - 6 * 3600 * 1000)); // 06시 전은 전날

// 칸 목록 + 지금 시각(분, 그날이 아니면 null). rec(하루 기록)가 오면 저장된 칸을 쓴다(지난 날 플래너).
function planRows({ advice, day, routine, habitLog, planDone, rec, now }) {
  const habits = routine?.habits || [];
  const hDid = (habitLog || {})[day] || {};
  const pDid = (planDone || {})[day] || {};
  let plan;
  if (advice?.date === day && advice.text) plan = splitPlan(advice.text).plan;
  else plan = (rec?.plan || []).filter((p) => /^\d\d:\d\d~\d\d:\d\d$/.test(p.time || "")).map((p) => {
    const [a, b] = p.time.split("~").map((x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)));
    return { s: a, e: b <= a ? b + 1440 : b, fixed: p.fixed, title: p.title, saved: p.done };
  }).map((p, i, arr) => (i && p.s < 360 && arr[0].s >= 360 ? { ...p, s: p.s + 1440, e: p.e + (p.e < p.s + 1440 ? 1440 : 0) } : p));
  const habitOf = (t) => { const m = HABIT_RE.find(([id, re]) => re.test(t) && habits.some((h) => h.id === id)); return m ? m[0] : ""; };
  let cur = null;
  if (day === planDayOf(now)) {
    const n = kstIso(now);
    cur = Number(n.slice(11, 13)) * 60 + Number(n.slice(14, 16));
    if (cur < 360 && plan.length && plan[0].s >= 360) cur += 1440;
  }
  const rows = plan.map((p) => {
    const [kind, label] = planKind(p.title);
    const habit = habitOf(p.title);
    const key = planKey(p.s, p.title);
    const done = p.fixed ? false : habit ? (hDid[habit] ?? p.saved ?? false) && true : !!(pDid[key] || p.saved);
    const state = cur === null ? (day < planDayOf(now) ? "past" : "") : cur >= p.e ? "past" : cur >= p.s ? "cur" : "";
    return { ...p, kind, label, habit, key, done: !!done, state };
  });
  return { rows, cur, habits, hDid };
}

function habitChips(day, habits, hDid, habitLog, back = "") {
  if (!habits.length) return "";
  const must = habits.filter((h) => !h.optional);
  const full = (d) => must.every((h) => ((habitLog || {})[d] || {})[h.id]);
  let streak = 0;
  for (let d = full(day) ? day : addDays(day, -1); full(d); d = addDays(d, -1)) streak++;
  const chips = habits.map((h) => {
    const on = !!hDid[h.id];
    return `<li class="hc${on ? " on" : ""}${h.optional ? " op" : ""}" title="${esc(h.detail || "")}">${checkForm(day, "", h.id, on, h.name, back)}<span>${esc(h.name)}</span></li>`;
  });
  return `<div class="pt-hab"><p><b>습관 ${must.filter((h) => hDid[h.id]).length}/${must.length}</b>${streak ? ` · 연속 ${streak}일` : ""}</p><ul>${chips.join("")}</ul></div>`;
}

// 한 칸(카드형, 오늘 탭) — 시각 열 + 종류 색 블록 + 완료 동그라미.
function planCard(r, day, cur) {
  const len = r.e - r.s;
  const live = r.state === "cur" && !r.done;
  const ck = r.fixed ? "" : checkForm(day, r.key, r.habit, r.done, r.title);
  return `<li class="r c-${r.kind}${r.state ? " " + r.state : ""}${r.fixed ? " fx" : ""}${r.done ? " dn" : ""}" style="--m:${Math.min(len, 240)}${live ? `;--p:${Math.round(((cur - r.s) / len) * 100)}%` : ""}">` +
    `<span class="r-tm"><b>${hm(r.s)}</b><small>${hm(r.e)}</small></span>` +
    `<span class="r-bk"><span class="r-ti">${live ? '<i class="r-now">지금</i>' : ""}${mdInline(r.title)}</span>` +
    `<span class="r-mt"><span class="r-k">${r.label}</span>${r.fixed ? '<span class="r-fx">고정</span>' : ""}${r.done ? '<span class="r-fx">완료</span>' : ""}</span>` +
    `<span class="r-d">${live ? `<b>${dur(r.e - cur)}</b> 남음` : dur(len)}</span>${ck}</span></li>`;
}

// '오늘' 탭: 요약 + 습관 줄 + 지금 칸과 다음 2칸. 하루 전부는 플래너 탭으로.
function planBlock(advice, schedule, now, day, routine = null, habitLog = null, planDone = null) {
  const { rows, cur, habits, hDid } = planRows({ advice, day, routine, habitLog, planDone, now });
  if (!rows.length) return "";
  const nowLine = (text) => `<li class="nl"><span class="r-tm"><b>${kstIso(now).slice(11, 16)}</b></span><span class="nl-x">${esc(text)}</span></li>`;
  const ahead = rows.filter((r) => r.state !== "past");
  const shown = [];
  const first = ahead[0];
  if (!first) shown.push(nowLine("오늘 시간표는 끝났어요"));
  else if (first.state !== "cur") shown.push(nowLine(`지금 · 다음 칸까지 ${dur(first.s - cur)}`));
  ahead.slice(0, 3).forEach((r) => {
    shown.push(planCard(r, day, cur));
    if (r.state === "cur" && r.done) {
      const nx = ahead.find((q) => q !== r && !q.done);
      shown.push(nowLine(nx ? (nx.fixed ? `일찍 끝냄 · 다음 고정 ${hm(nx.s)}까지 ${dur(nx.s - cur)} 여유` : `일찍 끝냄 · '${nx.title.split(/[:(]/)[0].trim()}' 당겨서 시작`) : "오늘 칸을 다 끝냈어요"));
    }
  });
  const pastN = rows.filter((r) => r.state === "past" && !r.fixed);
  const restN = Math.max(0, ahead.length - 3);
  const focusLeft = rows.filter((r) => r.kind === "focus" && r.state !== "past" && !r.done).reduce((t, r) => t + r.e - Math.max(r.s, cur ?? r.s), 0);
  const nextFixed = rows.find((r) => r.fixed && cur !== null && r.s > cur);
  return [
    `<h2 id="plan">오늘 시간표 <span class="meta">${dayLabel(day)} · ${esc(kstIso(advice.generated_at || now).slice(11, 16))} 짬</span>` +
      `<a class="more" href="/planner">전체 플래너</a></h2>`,
    '<div class="pt">',
    `<div class="pt-sum"><span><small>남은 할 일</small><b>${focusLeft ? dur(focusLeft) : "없음"}</b></span>` +
      (nextFixed ? `<span><small>다음 고정</small><b>${hm(nextFixed.s)}</b> ${mdInline(nextFixed.title)}</span>` : "") + "</div>",
    habitChips(day, habits, hDid, habitLog),
    `<ol class="pt-rows">${shown.join("")}</ol>`,
    `<a class="pt-more" href="/planner">하루 전체 보기 · 지난 칸 ${pastN.length}개(완료 ${pastN.filter((r) => r.done).length})${restN ? ` · 뒤로 ${restN}칸 더` : ""} →</a>`,
    "</div>",
  ].join("\n");
}

// 시간표가 없는 날(조언 전·다른 날 조언)에도 습관 체크는 할 수 있게 습관 줄만 따로.
function habitOnly(routine, habitLog, now) {
  const habits = routine?.habits || [];
  if (!habits.length) return "";
  const day = planDayOf(now);
  return `<div class="pt pt-solo">${habitChips(day, habits, (habitLog || {})[day] || {}, habitLog)}</div>`;
}

// '플래너' 탭(/planner?d=YYYY-MM-DD): 하루 전부를 한눈에 — 위에 하루 띠(칸 길이만큼 색 막대 + 지금 선),
// 아래에 칸마다 한 줄(지난 칸도 그대로, 완료 ✓ / 못 함). 오른쪽(폰은 아래)에 습관·하루 돌아보기·지난 날.
// 지난 날은 KV day:<날짜>에 저장된 칸·완료·일기를 그대로 보여 준다(읽기만).
export function renderPlanner({ advice, routine, habits: habitLog, planDone, days = [], schedule, d = "", now }) {
  const today = planDayOf(now);
  // 미리 짠 다음 날 시간표(알바 짬 등에 짬, advice.date가 오늘 뒤)는 '내일' 칸으로 미리 본다. 체크는 그날이 되면(06시 뒤).
  const ahead = advice?.text && advice.date > today ? advice.date : "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(d) && (d <= today || d === ahead) ? d : today;
  const rec = days.find((x) => x.date === day) || null;
  const { rows, cur, habits, hDid } = planRows({ advice, day, routine, habitLog, planDone, rec, now });
  const isToday = day === today;
  const isAhead = !!ahead && day === ahead;
  const back = isToday ? "planner" : "";

  // 날짜 줄: 최근 기록이 있는 날 + 오늘
  const dates = [...new Set([today, ...days.map((x) => x.date)])].sort().slice(-7).concat(ahead ? [ahead] : []);
  const nav = dates.map((x) => `<a class="pdn${x === day ? " on" : ""}" href="/planner${x === today ? "" : `?d=${x}`}"><small>${x === today ? "오늘" : x === ahead ? "내일" : DAYS[dowOf(x)]}</small><b>${Number(x.slice(8))}</b></a>`).join("");

  let main = "";
  if (!rows.length) {
    main = `<p class="meta pl-empty">${isToday ? "오늘 시간표가 아직 없어요. 아침 07:10에 자동으로 짜요. 지금 짜려면 💬에 '오늘 시간표 짜줘'." : "이 날은 저장된 시간표가 없어요."}</p>`;
  } else {
    const t0 = rows[0].s, t1 = Math.max(...rows.map((r) => r.e)), T = t1 - t0;
    const pct = (m) => `${(((m - t0) / T) * 100).toFixed(2)}%`;
    const ticks = [];
    for (let h = Math.ceil(t0 / 60); h * 60 <= t1; h++) if (h % 3 === 0) ticks.push(`<span style="left:${pct(h * 60)}">${String(h % 24).padStart(2, "0")}</span>`);
    const ribbon = `<div class="rib">${rows.map((r) => `<i class="c-${r.kind}${r.state === "past" ? " past" : ""}${r.done ? " dn" : ""}" style="left:${pct(r.s)};width:${pct(t0 + (r.e - r.s))}" title="${hm(r.s)}~${hm(r.e)} ${esc(r.title)}"></i>`).join("")}` +
      (cur !== null && cur >= t0 && cur <= t1 ? `<b class="rib-now" style="left:${pct(cur)}"></b>` : "") + `</div><div class="rib-t">${ticks.join("")}</div>`;
    const lines = rows.map((r) => {
      const ck = r.fixed || isAhead ? "" : isToday ? checkForm(day, r.key, r.habit, r.done, r.title, back) : `<span class="pl-res">${r.done ? "✓" : "–"}</span>`;
      const miss = !r.fixed && !r.done && r.state === "past";
      return `<li class="pl c-${r.kind}${r.state ? " " + r.state : ""}${r.done ? " dn" : ""}${r.fixed ? " fx" : ""}">` +
        `<span class="pl-t">${hm(r.s)}<small>~${hm(r.e)}</small></span>` +
        `<span class="pl-x"><span class="pl-ti">${r.state === "cur" && !r.done ? '<i class="r-now">지금</i>' : ""}${mdInline(r.title)}</span>` +
        `<span class="pl-k">${r.label}${r.fixed ? " · 고정" : ""}${miss ? ' · <em>못 함</em>' : ""}</span></span>` +
        `<span class="pl-d">${dur(r.e - r.s)}</span>${ck}</li>`;
    });
    const open = rows.filter((r) => !r.fixed);
    const doneN = open.filter((r) => r.done).length;
    const focusLeft = rows.filter((r) => r.kind === "focus" && r.state !== "past" && !r.done).reduce((t, r) => t + r.e - Math.max(r.s, cur ?? r.s), 0);
    main = [
      ribbon,
      `<div class="pl-sum"><span><small>완료</small><b>${doneN}/${open.length}</b></span>` +
        (isToday || isAhead ? `<span><small>남은 할 일</small><b>${focusLeft ? dur(focusLeft) : "없음"}</b></span>` : "") +
        `<span><small>하루</small><b>${hm(t0)}~${hm(t1)}</b></span></div>`,
      `<ol class="pl-rows">${lines.join("")}</ol>`,
    ].join("\n");
  }
  const who = advice?.keep ? "미리" : String(advice?.model || "").includes("챗봇") ? "챗봇이" : "아침 조언이";
  const made = (isToday || isAhead) && advice?.date === day ? `${esc(kstIso(advice.generated_at || now).slice(5, 16).replace("-", "/").replace("T", " "))} ${who} 짬` : rec?.plan_by ? "저장된 기록" : "";
  const side = isAhead ? `<h2>미리 보기</h2><div class="pt"><p class="meta">내일 시간표예요. 06시가 지나면 '오늘'로 바뀌고, 그때부터 칸 체크와 칸 알람이 돼요. 고치려면 💬에 말하세요.</p></div>` : [
    isToday ? `<div class="pt pl-side">${habitChips(day, habits, hDid, habitLog, back)}</div>` :
      (rec?.habits ? `<div class="pt pl-side"><div class="pt-hab"><p><b>습관 ${Object.values(rec.habits).filter(Boolean).length}/${Object.keys(rec.habits).length}</b></p><ul>${(routine?.habits || []).filter((h) => h.id in rec.habits).map((h) => `<li class="hc${rec.habits[h.id] ? " on" : ""}"><span>${rec.habits[h.id] ? "✓ " : ""}${esc(h.name)}</span></li>`).join("")}</ul></div></div>` : ""),
    isToday ? diaryBlock(days, now, "planner") :
      `<h2>하루 돌아보기</h2><div class="pt"><p class="pl-diary">${rec?.diary ? `${MOODS[rec.diary.mood || 0] || ""} ${esc(rec.diary.text || "")}` : '<span class="meta">이 날은 돌아보기를 안 썼어요.</span>'}</p></div>`,
  ].join("\n");
  const body = [
    `<header><p class="status">${made}${made ? " · " : ""}<a href="/chat?from=플래너">💬 바꾸기·피드백</a></p></header>`,
    '<main class="dash planner">',
    `<nav class="pdns" aria-label="날짜">${nav}</nav>`,
    '<div class="col-a">',
    `<div class="blk o1"><h2 class="pl-h">${dayLabel(day)} 플래너${isToday ? "" : isAhead ? ' <span class="meta">미리 보기</span>' : ' <span class="meta">지난 날</span>'}</h2><div class="pt">${main}</div></div>`,
    '</div><div class="col-b">',
    `<div class="blk o2">${side}</div>`,
    "</div>", "</main>",
  ];
  return doc("플래너", body, now, isToday);
}

// '하루 돌아보기': 기분 1~5 + 몇 줄. 오늘 기준일(06시 전은 전날) 기록 day:<날짜>에 저장(/diary).
// 아래 '지난 기록'은 최근 7일의 시간표 완료·습관·기분·첫 줄. 피드백은 💬 챗봇이 이 기록을 읽어서 해 준다.
const MOODS = ["", "😣", "😕", "😐", "🙂", "😄"];
function diaryBlock(days, now, back = "") {
  const day = kstDate(new Date(now.getTime() - 6 * 3600 * 1000));
  const rec = (days || []).find((d) => d.date === day) || { date: day };
  const di = rec.diary || {};
  const stat = (r) => {
    const plan = (r.plan || []).filter((p) => !p.fixed);
    const hs = Object.values(r.habits || {});
    return [plan.length ? `시간표 ${plan.filter((p) => p.done).length}/${plan.length}` : "", hs.length ? `습관 ${hs.filter(Boolean).length}/${hs.length}` : ""].filter(Boolean).join(" · ");
  };
  const moods = [1, 2, 3, 4, 5].map((m) => `<label><input type="radio" name="mood" value="${m}"${di.mood === m ? " checked" : ""}><span>${MOODS[m]}</span></label>`).join("");
  const past = (days || []).filter((d) => d.date !== day).map((d) =>
    `<li><span class="pd-d">${dayLabel(d.date)}</span><span class="pd-m">${MOODS[d.diary?.mood || 0] || "·"}</span>` +
    `<span class="pd-x"><b>${esc(stat(d) || "기록 없음")}</b><small>${esc(String(d.diary?.text || "돌아보기 안 씀").split("\n")[0].slice(0, 80))}</small></span></li>`);
  return [
    `<h2 id="diary">하루 돌아보기 <span class="meta">${dayLabel(day)}${stat(rec) ? ` · ${esc(stat(rec))}` : ""}</span>` +
      `<a class="more" href="/chat?from=오늘">${ico("spark")}피드백 받기</a></h2>`,
    `<form class="diary" method="post" action="/diary">${back ? `<input type="hidden" name="back" value="${back}">` : ""}`,
    `<div class="mood" role="radiogroup" aria-label="오늘 기분">${moods}</div>`,
    `<textarea name="text" rows="5" maxlength="4000" placeholder="거창하지 않아도 돼요. 예)&#10;오늘 한 것: &#10;잘 된 것 하나: &#10;피했거나 막힌 것: &#10;내일 하나: ">${esc(di.text || "")}</textarea>`,
    `<div class="drow"><span class="meta">${di.at ? `${kstIso(di.at).slice(11, 16)}에 저장됨 · 시간표 결과와 같이 날짜별로 남아요` : "자기 전에 몇 줄. 시간표 결과와 같이 날짜별로 남아요"}</span><button>저장</button></div>`,
    "</form>",
    past.length ? `<details class="pdays"><summary>지난 기록 ${past.length}일</summary><ul>${past.join("")}</ul></details>` : "",
  ].join("\n");
}

// '이력' 탭(/portfolio): python -m hub portfolio가 만든 KV "portfolio". 나만 보는 이력서·포트폴리오·빈 칸 분석.
// 글 안의 [E3]은 아래 근거 목록으로 가는 작은 링크가 되고, 근거 없는 줄(⚠)은 눈에 띄게 칠한다.
export function renderPortfolio(pf, now, { memos = null } = {}) {
  if (!pf?.text) {
    return doc("이력", ["<main>", '<p class="status">아직 없어요. PC에서 <code>python -m hub portfolio</code>를 돌리면 생겨요.</p>', "</main>"], now, false);
  }
  const at = kstIso(pf.generated_at || now);
  const c = pf.checks || {};
  const g = pf.guard || {};
  const ids = new Set((pf.evidence || []).map((e) => e.id));
  const cite = (html) => html
    .replace(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g, (_, list) => list.split(/\s*,\s*/)
      .map((id) => ids.has(id) ? `<a class="ev" href="#${id}">${id}</a>` : `<span class="ev bad">${id}?</span>`).join(""))
    .replace(/⚠(근거 없음|없는 근거)/g, '<span class="chip x">⚠$1</span>');
  const evidence = (pf.evidence || []).map((e) =>
    `<li id="${esc(e.id)}"><span class="ev">${esc(e.id)}</span> <span class="chip">${esc(e.kind)}</span> <b>${esc(e.label)}</b>` +
    `${e.url ? ` · ${a(e.url, "열기")}` : ""}<br><span class="meta">${esc(e.text)}</span></li>`);
  const body = [
    `<header><p class="status">${at.slice(5, 7)}/${at.slice(8, 10)} ${at.slice(11, 16)} 생성 · ${esc(pf.model || "")} · 나만 보는 초안</p></header>`,
    "<main>",
    `<p class="shield-row"><span class="chip">근거 ${c.evidence ?? 0}개</span>` +
      `<span class="chip${c.unsupported ? " x" : ""}">근거 없는 줄 ${c.unsupported ?? 0}</span>` +
      `<span class="chip${c.unknown_ref ? " x" : ""}">없는 근거 ${c.unknown_ref ?? 0}</span>` +
      `<span class="chip shield">🛡 개인정보 ${g.masked_total ?? 0}개 가리고 보냄 · 새어 나옴 ${g.leaks ?? 0}</span></p>`,
    `<div class="md pf">${cite(md(pf.text))}</div>`,
    `<details class="sec"><summary>근거 목록 (${evidence.length}개)</summary><ul class="evs">${evidence.join("")}</ul></details>`,
    `<h2 id="memo">답하기 · 메모</h2><p class="meta">'확인 필요'에 대한 답(역할, 결과, 점수 등)을 적어 두면 다음에 만들 때 근거로 들어가요.</p>`,
    memoBlock(memos?.memos || [], "이력", "portfolio", "예: OO 프로젝트에서 내가 맡은 건 로그인 기능 PR #12"),
    "</main>",
  ];
  return doc("이력", body, now, false);
}

// '프로젝트 후보' 탭(/projects): KV "projects"(data/private/projects.json을 PC가 올림)와 메모로 그린다.
// 아직 사전조사 전인 초기 아이디어도 부담 없이 쌓아 두고, 나중에 꺼내어 검토하는 후보함.
export function renderProjects(data, now, { memos = null } = {}) {
  const p = data || {};
  const items = p.items || [];
  const cards = items.map((it) => {
    const tags = (it.tags || []).map((t) => chip(t, "")).join("");
    const ideas = (it.ideas || []).length
      ? `<h4>구상 아이디어</h4><ul>${it.ideas.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
    const todo = (it.todo || []).length
      ? `<h4>사전조사 · 앞으로 확인할 것</h4><ul>${it.todo.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
    return [
      `<article class="proj"${it.id ? ` id="${esc(it.id)}"` : ""}>`,
      `<div class="proj-head"><h3>${esc(it.title || "")}</h3>` +
        `<span>${it.status ? chip(it.status, it.level || "") : ""}${it.date ? ` <span class="meta">${esc(it.date)}</span>` : ""}</span></div>`,
      tags ? `<div class="chips">${tags}</div>` : "",
      it.summary ? `<p class="proj-sum">${esc(it.summary)}</p>` : "",
      it.why ? `<p class="proj-why">${esc(it.why)}</p>` : "",
      ideas,
      todo,
      "</article>",
    ].filter(Boolean).join("\n");
  });
  const body = [
    `<header><p class="status">${esc(p.updated || "아직 없음")} 갱신 · 후보 ${items.length}개 · 사전조사 전 아이디어 보관함</p></header>`,
    "<main>",
    p.note ? `<p class="meta">${esc(p.note)}</p>` : "",
    `<h2>프로젝트 후보 <span class="cnt">${items.length}</span></h2>`,
    cards.length ? cards.join("\n") : '<div class="proj"><p class="meta">아직 등록된 프로젝트 후보가 없어요. 아래 메모에 떠오른 아이디어를 적어 두세요.</p></div>',
    '<h2 id="memo">아이디어 · 사전조사 메모</h2>',
    memoBlock(memos?.memos || [], "프로젝트 후보", "projects", "새 프로젝트 후보, 참고 링크, 사전조사 메모 등을 자유롭게 적어 두세요"),
    "</main>",
  ].filter(Boolean);
  return doc("프로젝트 후보", body, now, false);
}

// collectedAt: 수집 시각(상태줄). 화면을 여는 시각(now)과 다를 수 있다. open: 펼친 채로 보여 줄 카드 id.
export function render(calendar, notices, rawLms, now, problems = [], origin = "",
  { bodies = {}, attendance = null, marks = {}, schedule = null, tasks = null, memos = null, collectedAt = null, open = "", alert = "", view = "today", advice = null, routine = null, habits = null, planDone = null, days = [] } = {}) {
  const { lms, done } = applyMarks(withTasks(rawLms, tasks), marks);
  const today = kstDate(now);
  const stamp = kstIso(collectedAt || now);
  const lmsState = lms ? `과목 ${(lms.courses || []).length}개` : "LMS 미연결";
  const stop = problems.length ? ` · <span class="warn">멈춤: ${esc(problems.join(", "))}</span>` : "";
  const att = attendanceStatus(attendance, now, schedule);
  const [reason, task, url] = pickNow(calendar, lms, now, att);
  const since = addDays(today, -7);

  const names = lms?.courses || [];
  const messages = lms?.messages || [];
  const ctx = {
    upcoming: upcomingDeadlines(lms, now),
    late: overdue(lms, now),
    messages: [...messages.filter((m) => m.unread), ...messages.filter((m) => !m.unread)],
    announcements: (lms?.announcements || []).filter((x) => (x.posted || "") >= since),
    attendance: att, bodies, checked: attendance?.checked || "", done,
    nextFor: (name) => nextClass(classesFor(schedule, name), now),
    undated: undatedTasks(lms),
    memos: memos?.memos || [],
  };
  // 과목이 아닌 곳(학생상담센터·인권센터 등)에서 온 메시지.
  const school = ctx.messages.filter((m) => !names.includes(m.course));
  const schoolUnread = school.filter((m) => m.unread).length;
  const header = `<header><p class="status">${stamp.slice(5, 7)}/${stamp.slice(8, 10)} ${stamp.slice(11, 16)} 수집 · ${lmsState}${origin ? " · " + esc(origin) : ""}${stop}</p></header>`;
  const top = alert ? `<p class="alert">${esc(alert)}</p>` : "";

  // '학교' 탭(/school): 과목 카드, 주간 시간표, 학교·센터 메시지, 학교 공지, 학사일정.
  if (view === "school") {
    const cards = names.map((n, i) => courseCard(n, `course-${i}`, open, ctx)).sort((x, y) => y.score - x.score).map((c) => c.html);
    const news = notices.filter((n) => (n.date || "") >= since).sort(byKey((n) => n.date, true)).map((n) =>
      `<span class="meta">${n.date.slice(5).replace("-", "/")} · ${esc(n.board)}</span><br>${a(n.url, n.title)}`);
    const events = upcomingEvents(calendar, today).map((e) =>
      `${dayLabel(e.start)}${e.start === e.end ? "" : " ~ " + dayLabel(e.end)} · ${esc(e.title)}`);
    const body = [
      header, "<main>", top,
      cards.length ? `<h2>과목</h2>\n<div class="courses">${cards.join("\n")}</div>` : "",
      weekGrid(schedule, now),
      section(`학교·센터 메시지 · 안 읽음 ${schoolUnread}개`, school.map((m) => conversation(m, bodies[m.id], true, "school")),
        { keep: Math.max(3, schoolUnread), id: "school" }),
      section("학교 공지 (7일)", news, { empty: "7일 안에 올라온 공지가 없어요" }),
      section("학사일정 (30일)", events, { keep: 2 }),
      "</main>",
    ].filter(Boolean);
    return doc("학교", body, now, true);
  }

  // '오늘' 탭(/): 지금 할 1개, 오늘 띠, 이번 주 과목 마감, 할 일, 생활 메모. 과목별 자세한 건 학교 탭.
  // 할 일 = 과목에 안 묶인 것(장학금 신청·법정 교육·돈 낼 날 등, KV "tasks"의 course가 빈 것). 마감 가까운 것부터.
  const todos = (lms?.items || []).filter((it) => it.type === "task" && !names.includes(it.course) && !it.submitted)
    .sort(byKey((it) => it.due || "9999"))
    .map((it) => (it.due ? due([it.due, daysBetween(today, it.due.slice(0, 10)), it]) : a(it.url, it.title.trim())) +
      button(it.id, "done", "완료로 표시", "todo"));
  const soon = ctx.upcoming.filter(([, days, it]) => days <= 7 && names.includes(it.course))
    .map((r) => due(r, "", ` · ${esc(shortName(r[2].course))}`));
  const unread = schoolUnread + ctx.messages.filter((m) => m.unread && names.includes(m.course)).length;
  const dueToday = ctx.upcoming.filter(([, days]) => days === 0).length;
  const dueWeek = ctx.upcoming.filter(([, days]) => days <= 7).length;
  const hour = Number(kstIso(now).slice(11, 13));
  const hello = hour < 6 ? "늦은 밤이에요" : hour < 12 ? "좋은 아침이에요" : hour < 18 ? "좋은 오후예요" : "좋은 저녁이에요";
  const [, mo, dd] = today.split("-").map(Number);

  // 7일 날짜 줄: 오늘부터 일주일, 날짜 아래 점 = 그날 마감(빨강 오늘·노랑 3일 안·회색 그 뒤).
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const n = ctx.upcoming.filter(([, days]) => days === i).length;
    const dots = Array.from({ length: Math.min(n, 3) }, () => `<i class="u${i === 0 ? 0 : i <= 3 ? 1 : 2}"></i>`).join("");
    return `<a class="wd${i === 0 ? " on" : ""}" href="#soon"${n ? ` title="마감 ${n}개"` : ""}><small>${i === 0 ? "오늘" : DAYS[dowOf(date)]}</small>` +
      `<b>${Number(date.slice(8, 10))}</b><span class="dots">${dots}</span></a>`;
  }).join("");

  // 오늘의 티켓(이 화면의 주인공): 위쪽에 할 일, 점선으로 뜯는 아래쪽에 D-day와 마감 시각.
  const ddMatch = /\s*\((D-day|D[-+]\d+)\)$/.exec(task);
  const taskText = ddMatch ? task.slice(0, ddMatch.index) : task;
  const hit = ctx.upcoming.find(([, , it]) => taskText.startsWith(it.title.trim()));
  const when = hit ? `${hit[1] === 0 ? "오늘" : dayLabel(hit[0].slice(0, 10))} ${hit[0].slice(11, 16)}까지` : "";
  const ticket = [
    `<section class="ticket${ddMatch ? "" : " calm"}">`,
    `<div class="tk-top"><p class="tk-label">${ico("target")}지금 할 1개</p><p class="task">${url ? a(url, taskText) : esc(taskText)}</p></div>`,
    `<div class="tk-stub"><b class="tk-d">${ddMatch ? ddMatch[1] : "여유"}</b>` +
      `<span class="tk-when">${esc(when || reason || "급한 일이 없어요")}${hit ? `<small>${esc(shortName(hit[2].course || ""))}</small>` : ""}</span></div>`,
    "</section>",
  ].join("\n");

  // 숫자 줄: 한 장 안에 네 칸. 0이 아닌 급한 숫자만 색을 입힌다.
  const stat = (n, label, href, level) => `<a class="st${n ? " " + level : ""}" href="${href}"><b>${n}</b><span>${label}</span></a>`;
  const hero = [
    `<section class="hello"><p class="date">${mo}월 ${dd}일 ${DAYS[dowOf(today)]}요일</p><p class="hi">${esc(hello)}</p></section>`,
    `<nav class="week" aria-label="7일 마감">${week}</nav>`,
    ticket,
    '<nav class="stats" aria-label="요약">',
    stat(dueToday, "오늘 마감", "#soon", "x"), stat(dueWeek, "7일 안", "#soon", "w"),
    stat(ctx.late.length, "놓친 과제", "/school", "x"), stat(unread, "안 읽음", "/school#school", "w"),
    "</nav>",
  ].join("\n");
  const hr = Number(kstIso(now).slice(11, 13));
  const planDay = hr < 6 ? addDays(today, -1) : today;
  const planHtml = advice?.date === today || advice?.date === planDay ? planBlock(advice, schedule, now, advice.date, routine, habits, planDone) : "";
  const body = [
    // 넓은 화면(1100px 이상)은 두 칸: 왼쪽 티켓·숫자·조언·마감·할 일, 오른쪽 오늘 시간표(따라 내려옴).
    // 폰은 한 줄이고 o1~o6 순서(티켓 → 조언 → 시간표 → 마감 → 할 일 → 메모)로 보인다(사용자 2026-12-04: 양옆 빈 곳이 너무 큼).
    header, '<main class="dash">', top, '<div class="col-a">',
    `<div class="blk o1">${hero}</div>`,
    `<div class="blk o2">${aiCard(advice, now)}</div>`,
    // 맨 앞(가장 급한) 하나만 보이고 나머지는 '+N개 더'로 접는다(사용자 2026-12-04).
    `<div class="blk o4">${section("이번 주 마감", soon, { keep: 1, empty: "7일 안에 마감인 과제가 없어요", id: "soon", count: true, more: ["과목별 보기", "/school"] })}</div>`,
    `<div class="blk o5">${section("할 일", todos, { keep: 1, id: "todo", count: true })}</div>`,
    // '오늘 트렌드 3줄'·'오늘 학습'은 오늘 탭에서 뺐다(사용자 2026-12-04: 오늘 탭은 일정·마감·할 일만). 트렌드·학습 탭에 그대로 있다.
    // 하루 돌아보기(일기)는 플래너 탭에만 둔다(사용자 2026-12-04).
    '</div><div class="col-b">',
    // 오늘 조언의 시간표가 있으면 그 표가 '오늘 일정'을 대신한다(고정 일정도 [고정] 칸으로 다 들어 있다). 06시 전은 어젯밤 계획.
    `<div class="blk o3">${planHtml || todayBlock(schedule, now) + habitOnly(routine, habits, now)}</div>`,
    "</div>", "</main>",
  ].filter(Boolean);
  return doc("오늘", body, now, true);
}

// '학습' 탭(learn.js)이 같은 틀·마크다운·메모 칸을 쓴다.
export { doc, md, mdInline, memoBlock };
