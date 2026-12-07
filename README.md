# madclaude: 대학생 개인 허브

학교 LMS·학사일정·공지를 매시간 모아 **"오늘 지금 할 1개"** 를 알려 주는 개인 자기관리 시스템이다.
Claude가 아침마다 시간표를 짜 주고, Claude로 나가는 모든 글은 **PC 안의 PII 가드레일**을 지나며 이름·전화·학번 같은 개인정보가 가명으로 바뀐다.

> 이 저장소는 실제로 매일 쓰는 개인 허브에서 **코드만** 떼어 낸 공유본이다.
> 수집된 데이터(성적·출결·메시지·일정)와 비밀값은 전부 빠져 있고, `data.example/`에 **가짜 예시 데이터**만 들어 있다.
> 중부대(Canvas LMS) 기준으로 만들었지만, 수집기만 바꾸면 다른 학교에서도 쓸 수 있다.

---

## 무엇을 하나

| 기능 | 설명 |
|---|---|
| **학교 데이터 수집** | 학사일정, 학교·학과 공지, 학칙·규정 원문, LMS(Canvas) 과제 마감·제출 여부·과목 공지·메시지 본문 |
| **브리핑·캘린더** | `digest/today.md`(오늘의 브리핑), `out/jbu.ics`(학사일정 + 마감을 합친 캘린더 파일) |
| **알림** | Discord 웹훅(새 공지·새 과제·마감 변경·D-7/3/1/당일), ntfy 폰 푸시(기상·출발·잘 시간·시간표 칸 알람) |
| **대시보드** | Cloudflare Pages + Access(본인 이메일만 로그인). 자바스크립트 없는 정적 HTML, 탭 9개 |
| **Claude 아침 조언** | 마감·일정·출결·메모를 보고 "지금 할 1개" + 오늘 시간표를 짜 준다 |
| **플래너** | 시간표 칸 알람, 칸 체크 = 과제 완료, 하루 돌아보기 기록, 다음 날 피드백. [아래](#플래너-하루가-도는-방식) |
| **잔소리 훅** | Claude Code에서 일하는 중에 출발·잘 시간·마감을 첫 줄에 짚어 준다 |
| **허브 챗봇** | 대시보드에서 "내일 운영체제 휴강", "오늘 7시 약속"이라고 말하면 Claude가 일정·할 일·시간표를 고친다 |
| **PII 가드레일** | LiteLLM 게이트웨이 커스텀 가드레일. 보내기 전에 가명표로 바꾸고, 답이 돌아오면 PC 안에서만 되돌린다 |
| **나만 보는 이력서** | 프로필·GitHub 커밋·프로젝트 근거(E1, E2 …)로 이력서 초안과 "목표 대비 빈 칸"을 뽑는다. 근거가 없는 줄은 `⚠근거 없음` 표시 |
| **받을 수 있는 지원** | 보조금24·온통청년 API에서 내 나이·지역·대학생 조건에 맞는 정부·지자체 지원만 거른다 |
| **학습 탭** | 레슨·복습 카드·포렌식 실습 문제(정답은 해시로만 저장) |

### 대시보드 탭

`오늘` (지금 할 1개·오늘 띠·이번 주 마감) · `플래너` (하루 시간표·습관·돌아보기) · `학교` (과목 카드·출결·공지·LMS 메시지) ·
`트렌드` · `학습` · `나` (학업·졸업요건·자격증) · `이력` · `프로젝트 후보` · `돈` (월 흐름·정기 결제·지원 사업). 챗봇은 모든 탭 아래에 붙어 있다.

---

## 구조

```mermaid
flowchart LR
  subgraph PC["내 PC (Windows 작업 스케줄러)"]
    S["python -m hub sync<br/>매시 17분"] --> D[("data/<br/>JSON·마크다운")]
    A["python -m hub advice<br/>매일 07:10"] --> GW["LiteLLM 게이트웨이<br/>+ PII 가드레일"]
    D --> A
  end
  subgraph CF["Cloudflare (무료 플랜)"]
    W["Worker 수집기<br/>매시 47분"] --> KV[("KV: HUB")]
    P["Pages 함수<br/>대시보드"] --> KV
    ACC["Access<br/>(본인 이메일만)"] --> P
  end
  LMS["학교 LMS·홈페이지"] --> S
  LMS --> W
  D -- "hub/cloudsync.py" --> KV
  GW -- "가린 글만" --> CL["Claude API"]
  P -- "챗봇" --> CL
  W -- "ntfy" --> PHONE["폰 푸시"]
  S -- "웹훅" --> DC["Discord"]
```

- **PC와 클라우드가 같은 수집기를 따로 갖는다.** Python(`hub/`)과 JS(`cloud/src/`)가 같은 결과(같은 id)를 내도록 맞춰 두었다.
  PC가 꺼져 있어도 Worker가 돌고, 학교 LMS가 Cloudflare IP를 막는 날(HTTP 520)에는 PC가 모은 것을 `cloudsync`가 KV에 올린다.
- **대시보드는 화면일 뿐이다.** 원본은 `data/`의 파일이고, Claude도 그 파일을 읽는다.

---

## 플래너: 하루가 도는 방식

대시보드의 `오늘`·`플래너` 탭과 폰 알람, Claude Code 훅이 같은 시간표를 보고 움직인다.

```mermaid
flowchart LR
  R["routine.json<br/>schedule.json"] --> M["07:10 아침 조언<br/>(시간표 짜기)"]
  M --> T["오늘 시간표<br/>KV advice"]
  T --> AL["칸 시작 알람<br/>(ntfy ▶ 시작)"]
  T --> CK["칸 체크<br/>/plan"]
  CK -- "link.js" --> DONE["과제도 '완료'"]
  T --> DI["하루 돌아보기<br/>/diary"]
  CK --> DAY[("day:날짜<br/>하루 기록")]
  DI --> DAY
  DAY --> M
  CH["챗봇<br/>'오늘 7시 약속'"] --> T
```

1. **고정 칸 계산** (`cloud/src/routine.js`, `hub/advice.py`): `schedule.json`(수업·동아리·알바)과 `routine.json`(기상·취침·준비·이동 시간)으로
   그날 옮길 수 없는 칸을 먼저 만든다. 기상 → 준비 → 출발 → 수업 → 귀가 → 잠. 밤샘 근무처럼 자정을 넘기는 일정, 그날만 빠지는 수업(`skip`), 그날만 있는 약속(`events`)도 반영한다.
2. **아침에 시간표 짜기** (`python -m hub advice`, 매일 07:10): 고정 칸 사이 빈 시간에 마감 가까운 과제부터 넣는다.
   같은 과목 과제는 한 덩어리로 붙이고, 습관(러닝·독서 등)은 덩어리 앞뒤에 넣는다. 시간이 모자라면 습관의 '최소' 버전이라도 넣는다. 전날 밤에 미리 짠 시간표(`keep`)는 덮어쓰지 않는다.
3. **칸 알람** (`cloud/src/alarm.js`, 1분 크론): 칸이 시작되면 폰에 '▶ 시작' 버튼이 달린 알림이 온다. 누를 때까지 3분마다 최대 5번 다시 울린다.
   대시보드는 Access 뒤에 있어서 폰 알림이 바로 부를 수 없다. 그래서 ntfy 토픽(`<토픽>-ack`)을 우편함처럼 쓴다.
4. **체크하면 과제도 완료** (`cloud/src/link.js`): 칸 제목에 '운영체제 3_1'처럼 과목과 과제 번호가 있으면, 칸을 체크할 때 그 과제도 대시보드에서 완료로 표시된다. 반대 방향도 이어진다.
   틀리게 잇는 것보다 못 잇는 게 낫다고 보고 보수적으로 비교한다. '준비·시작·초안'이 붙은 칸은 이어지지 않는다.
5. **챗봇으로 바꾸기**: "내일 운영체제 휴강", "오늘 7시 친구 약속, 가는 데 1시간"이라고 말하면 Claude가 `skip_fixed`·`add_event` 도구로 일정을 고치고, 오늘 시간표를 다시 짠다.
6. **하루 돌아보기와 기록** (`/diary`, `cloud/src/days.js`): 기분(1~5)과 한 줄 글. 그날의 칸·체크·습관·돌아보기가 `day:YYYY-MM-DD`로 매일 쌓인다(06시 전은 전날로 친다).
   다음 날 아침 조언은 '어제 결과'를 보고, 자주 못 한 칸은 시간대를 바꾸거나 짧게 넣는다. 챗봇에 "요즘 어때"라고 물으면 기록만 근거로 잘한 것 1개, 반복 패턴 1개, 내일 바꿀 것 1개를 답한다.
7. **폰 푸시** (`cloud/src/push.js`, 5분 크론): 기상·준비·출발·약속·잘 시간 알림. 같은 시각 알림은 하나로 합친다.

### Claude Code 잔소리 훅 (`hooks/`)

하루 대부분을 Claude Code 앞에서 보낸다면 폰 알림보다 여기서 말을 거는 게 잘 들린다. 둘 다 `UserPromptSubmit` 훅이고,
아무 프로젝트에서 일하든 답의 첫 줄에 한 마디를 끼워 넣는다. 요청한 작업을 막지는 않는다.

| 훅 | 말하는 때 | 예 |
|---|---|---|
| `routine-nudge.py` | 준비 시작·출발·지각 예상, 잘 시간 30분 전부터(지나면 20분마다), 21시 이후 남은 습관 | `🔔 08:10 출발(운영체제 09:00). 지금 저장하고 정리.` |
| `deadline-nudge.py` | 48시간 안 미제출 마감이 있거나 세션이 2시간을 넘겼을 때(45분에 한 번, 6시간 안으로 들어오면 한 번 더) | `⏰ 4시간 남음 [웹] XSS 실습 보고서 (12/08 04:49)` |

`~/.claude/settings.json`에 등록한다(경로는 본인 위치로):

```json
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "python -X utf8 -I -S C:/path/to/madclaude/hooks/routine-nudge.py", "timeout": 5 }] },
      { "hooks": [{ "type": "command", "command": "python -X utf8 -I -S C:/path/to/madclaude/hooks/deadline-nudge.py", "timeout": 5 }] }
    ]
  }
}
```

- 전역 설정에 넣어야 어느 프로젝트에서든 들린다. 프로젝트 설정에 넣으면 그 폴더에서만 울린다.
- 허브 데이터는 훅 파일의 한 단계 위 폴더에서 찾는다. 다른 곳에 두면 `HUB_DIR` 환경변수로 바꾼다.
- 표준 라이브러리만 쓰고 밖으로 아무것도 보내지 않는다. 기록(`data/private/nudge_log.jsonl`)에는 시각·종류·작업 폴더 이름만 남는다.
- 잠깐 끄기: `routine.json`에 `"off": true`. 시각을 바꿔 시험: `NUDGE_NOW=2026-09-07T07:50 python hooks/routine-nudge.py < /dev/null`

---

## PII 가드레일 (`hub/guard/`)

이 프로젝트에서 가장 공들인 부분이다. Claude로 나가는 요청은 전부 PC의 LiteLLM 프록시를 지나간다.

```
보내는 글:     박서연 · 010-2345-6789로 과제 질문하기
Claude가 받는 글: [사람1] · [전화1]로 과제 질문하기
돌아온 답:     [사람1]에게 [전화1]로 연락하기 전에 …
내가 보는 답:   박서연에게 010-2345-6789로 연락하기 전에 …   ← 되돌리기는 PC 안에서만
```

- **탐지 4겹**: ① 사전(LMS 메시지 보낸 사람 이름 + `guard.json`의 names·secrets) ② 정규식(전화·이메일·계좌·카드·주민번호·학번, "OOO 교수님" 같은 호칭 앞 이름)
  ③ 외부 한국어 PII 탐지기(Layer 0, 선택) ④ **우회 표기 정규화**(`mapped_norm.py`): 전각 문자, 자모 분해(`ㅈㅜㅁㅣㄴ`), 한글 숫자(`공일공`), 제로폭 문자, 글자 사이 공백 등을 풀어서 탐지하되, **원문 위치를 그대로 기억**해서 원문만 정확히 가린다.
- **출력 유출 검사**: 답에 가명표가 아닌 진짜 식별자가 섞여 오면 감사 로그에 `leak`로 남긴다.
- **감사 로그**: `logs/guard/audit.jsonl`에는 종류·개수·HMAC만 남고 원문은 없다. `logs/guard/last_sent.json`에서 Claude가 실제로 받은 글을 확인할 수 있다.
- 게이트웨이는 실행할 때마다 127.0.0.1의 빈 포트에 새로 띄우고 임시 마스터 키를 쓴다.

```bash
python scripts/guard_demo.py        # Claude를 부르지 않고 가리기 → 되돌리기를 보여 준다(돈 안 듦)
python -m hub advice --dry-run      # 실제 데이터로 무엇이 가려져 나갈지만 보기
python scripts/guard_eval.py        # 가짜 데이터로 탐지율 평가
python -m pytest tests -q           # 가드레일 테스트
```

---

## 빠른 시작 (PC에서 수집만)

Python 3.11 이상이면 되고, 기본 수집은 **외부 라이브러리가 필요 없다.**

```bash
git clone https://github.com/vmaca123/madclaude.git
cd madclaude
cp .env.example .env               # 값 채우기 (아래 '환경 변수' 참고)
cp -r data.example data            # 예시 데이터로 시작(가짜 값이니 본인 것으로 고친다)
python -m hub check-lms            # LMS 토큰 확인
python -m hub sync                 # 수집 → digest/today.md, out/jbu.ics, data/*.json
```

- 알림 없이 모으기만: `python -m hub sync --quiet`
- 처음 실행할 때는 기존 공지를 '이미 본 것'으로 표시만 하고 알림은 보내지 않는다.
- 매시간 자동 실행(Windows): `powershell -ExecutionPolicy Bypass -File scripts\register-task.ps1`
  (로그 `logs/sync.log`, 끄기 `Disable-ScheduledTask jbu-hub-sync`)

### 선택 기능

```bash
pip install -r requirements-optional.txt
python -m hub advice               # Claude 아침 조언 (HUB_CLAUDE_KEY 필요, 가드레일 경유)
python -m hub portfolio            # 나만 보는 이력서·빈 칸 분석 (1회 약 $0.25)
python -m hub activity             # Claude Code 대화 기록(시각·폴더만)으로 시간 쓴 곳 보기
```

---

## 환경 변수 (`.env`)

전체 형식은 [`.env.example`](.env.example)에 주석과 함께 있다. 값은 전부 가짜 모양이다.

| 이름 | 필수 | 용도 |
|---|---|---|
| `CANVAS_TOKEN` | 둘 중 하나 | LMS 액세스 토큰. 마감·제출 여부·과목 공지·메시지 |
| `CANVAS_ICS_URL` | 둘 중 하나 | LMS 캘린더 피드 주소. 마감 일정만 |
| `CANVAS_BASE` | | 다른 학교 Canvas 주소(기본: 중부대) |
| `DISCORD_WEBHOOK_URL` | | Discord 알림 |
| `NTFY_TOPIC` | | 폰 푸시(ntfy) 토픽. 토픽 이름이 곧 비밀번호 |
| `HUB_CLAUDE_KEY` | | Claude API 키. 일부러 `ANTHROPIC_API_KEY` 이름을 피한다(Claude Code와 섞이지 않게) |
| `HUB_GITHUB_USER` | | 이력서 기능에서 커밋 수를 셀 GitHub 아이디 |
| `CLOUDFLARE_API_TOKEN` | | 대시보드 배포·KV 동기화 |
| `CLOUDFLARE_ACCOUNT_ID` | | 〃 |
| `CLOUDFLARE_PAGES_PROJECT` | | Pages 프로젝트 이름(기본 `mylife-hub`) |
| `CLOUDFLARE_KV_NAMESPACE_ID` | | `cloud/pc/relay.mjs`(노트북 챗봇 중계)만 |
| `DATA_GO_KR_KEY` | | 공공데이터포털 보조금24 키 |
| `YOUTHCENTER_KEY` | | 온통청년 오픈 API 키 |
| `HUB_LAYER0_DIR` / `HUB_FUZZER_DIR` | | 외부 PII 탐지기·퍼저 폴더(없으면 사전 + 정규식만) |

Worker·Pages 쪽 비밀값은 `.env`가 아니라 wrangler로 넣는다:

```bash
cd cloud
npx wrangler secret put CANVAS_TOKEN
npx wrangler secret put HUB_CLAUDE_KEY
npx wrangler secret put NTFY_TOPIC
```

---

## 클라우드 대시보드 올리기 (`cloud/`)

1. KV 만들기: `cd cloud && npx wrangler kv namespace create HUB` → 나온 id를 `cloud/wrangler.toml`과 `cloud/site/wrangler.toml`의 `<YOUR_KV_NAMESPACE_ID>`에 넣는다.
2. 수집기 Worker 배포: `npm install && npx wrangler deploy` (매시 47분 수집, 5분마다 푸시, 1분마다 시간표 알람. `workers.dev` 주소는 꺼 둔다)
3. 대시보드 배포: `cd site && npx wrangler pages deploy --branch main`
4. **Cloudflare Zero Trust → Access에서 앱 두 개를 만든다.** 기본 주소(`<프로젝트>.pages.dev`)용 하나, 배포별 주소(`*.<프로젝트>.pages.dev`)용 하나. 허용 정책은 본인 이메일만.
   Access 없이 열면 내 일정·과제가 인터넷에 그대로 보이니 **꼭 먼저** 한다.
5. (선택) 폰 알림의 '플래너' 버튼: `cloud/wrangler.toml`의 `[vars] SITE_URL`에 대시보드 주소.

손으로 채우는 파일(`schedule.json`, `routine.json`, `attendance.json` 등)은 PC 수집 때 `hub/cloudsync.py`가 KV에 올린다. 바로 올리려면:
`npx wrangler kv key put schedule --path ../data/private/schedule.json --binding HUB --remote`

무료 플랜은 실행당 CPU 10ms, 외부 요청 50개 제한이 있어서 메시지 본문 같은 무거운 수집은 여러 번에 나눠 돈다.

---

## 폴더

```
hub/                 PC용 Python 허브
  collectors/        학사일정·공지·규정·LMS·정부 지원 수집기
  guard/             PII 가드레일 (pii.py 탐지·가명, mapped_norm.py 우회 표기 정규화, hub_guardrail.py LiteLLM 연결)
  advice.py          Claude 아침 조언       portfolio.py  이력서·빈 칸 분석
  cloudsync.py       PC ↔ KV 동기화          gitsync.py    데이터를 '비공개' 저장소에만 커밋
cloud/
  src/               Worker 수집기 + 대시보드 렌더링(render.js) + 챗봇(chat.js) + 푸시(push.js, alarm.js)
  site/functions/    Pages 함수(탭마다 하나). /mark, /memo, /plan 같은 폼 처리
  pc/relay.mjs       노트북이 켜져 있으면 챗봇 답을 API 대신 Claude Code 구독으로 만드는 중계
data.example/        가짜 예시 데이터. data/로 복사해서 쓴다
hooks/               Claude Code 잔소리 훅(생활 리듬·마감)
scripts/             작업 스케줄러 등록, 가드레일 평가·레드팀·데모, 실습 문제 생성, Play 결제 요약
tests/               가드레일 테스트
```

### 직접 채우는 파일 (`data/private/`)

| 파일 | 내용 |
|---|---|
| `schedule.json` | 실제 주간 일정(수업·동아리·알바). 시간표와 다르면 이쪽이 맞다 |
| `routine.json` | 기상·취침·이동 시간·습관. 아침 조언·푸시·챗봇이 '옮길 수 없는 칸'을 계산하는 기준 |
| `guard.json` | 가드레일이 꼭 가릴 이름·문자열, 가리지 말 말(오탐) |
| `tasks.json` | LMS 밖 과제 |
| `attendance.json` | 출결(학교 앱 전용이라 손으로). 결석 한도 1/3, 지각 3회 = 결석 1교시 |
| `profile.json` | '나' 탭 원본(학업·졸업요건·자격증·프로젝트·진로) |
| `money.json` | '돈' 탭 원본. 원본 통장 내역은 두지 말고 요약만 |

---

## 보안·개인정보 원칙

- **비밀값은 `.env`와 wrangler secret에만.** `.env`는 `.gitignore`에 있다.
- **수집 데이터는 공개 저장소에 올라가지 않게 막혀 있다.** `data/`, `digest/`, `out/`, `logs/`는 `.gitignore`에 있고,
  `hub/gitsync.py`는 `gh repo view`로 저장소가 `PRIVATE`일 때만 커밋한다. GitHub Actions(`.github/workflows/sync.yml`)도 비공개 저장소에서만 돈다.
  데이터를 클라우드에 백업하고 싶으면 이 저장소를 **비공개로 복제**해서 쓴다.
- LMS 요청은 **GET만** 보낸다. 메시지를 열 때 `auto_mark_as_read=false`로 LMS의 '읽음' 상태를 바꾸지 않는다.
  토큰이 들어간 요청은 리다이렉트를 따라가지 않는다(urllib가 Authorization 헤더를 다른 호스트로 넘기는 문제).
- 대시보드는 자바스크립트 없는 정적 HTML이고 모든 글자를 escape한다. CSP로 스크립트·외부 리소스를 막고, 폼은 같은 사이트에서 온 것만 받는다(Origin·Sec-Fetch-Site 확인).
- ntfy.sh는 공개 서버라서 푸시 글에는 이름·돈 같은 개인정보를 넣지 않는다.
- LMS 토큰은 내 권한으로 과제 제출까지 할 수 있다. 비밀번호처럼 다루고 학기가 끝나면 폐기한다.

---

## 한계

- 수집기는 중부대 홈페이지·LMS 구조에 맞춰져 있다. 다른 학교는 `hub/collectors/`와 `cloud/src/`의 해당 수집기를 고쳐야 한다(Canvas LMS라면 `CANVAS_BASE`만 바꿔도 마감 수집은 된다).
- LMS '강의자료실'(LearningX)은 토큰으로 읽을 수 없다(401). 원래 허브에서는 Claude 예약 작업이 브라우저로 목록만 읽는데, 그 부분은 이 저장소에 없다.
- `트렌드`·`학습` 탭의 내용은 PC의 Claude 예약 작업이 매일 만든다. 그 프롬프트는 이 저장소에 없고, 화면과 동기화 코드만 있다.
- 출결은 학교 앱 전용이라 손으로 적는다.

---

## 라이선스

[MIT](LICENSE). 자유롭게 가져다 고쳐 써도 된다. 단, 본인 데이터로 돌릴 때는 대시보드 앞에 Access를 꼭 붙이고, 수집 데이터는 비공개 저장소에만 둔다.
