# 개발자 가이드

코드를 고치거나 새 챌린지를 추가하는 사람용 문서예요.
사이트를 올리기만 하려면 [`README.md`](../README.md) 의 호스팅 방법만 따라 하면 돼요.

## 플랫폼 개요

강사가 **주제별 클릭스루 핸즈온**을 열어 주고, 수강생이 **실제 화면 캡처 위에서 모든 클릭을 직접 눌러** 진행하며, 강사가 **실시간으로 진도**를 확인하는 사이트입니다.

- 수강생은 캡처한 실제 화면 위에서 **눌러야 할 곳을 정확히 눌러야만** 다음 단계로 넘어가요. 틀리면 오답으로 기록되고, 건너뛸 수 없어요. 파일/폴더 업로드도 **실제 OS 대화상자 캡처** 위에서 직접 골라요.
- 강사는 주제별 클래스를 만들고, 참여를 열고, **섹션을 하나씩 열어 주며** 수강생의 진도·오답·힌트를 실시간 명단으로 봐요.
- 디자인은 토스처럼 **동글동글한 카드 UI**에 Copilot/Microsoft를 떠올리는 색감이에요. ([디자인 시스템](design-system.html))

## 주요 기능

| 대상 | 기능 |
| --- | --- |
| 수강생 | 닉네임만으로 참여(20자) · 엄격한 클릭스루(오답 집계, 힌트는 필요할 때만, 건너뛰기 불가) · 섹션이 끝나면 **대기 화면** → 강사가 다음 섹션을 열면 이어서 · 새로고침/재접속해도 서버 진도에서 이어하기 · 라이트/다크 · **캡처 화면이 창을 꽉 채움**(가이드 접기 · 전체 화면 · 폰 확대 1×/2×/3×, 설정은 브라우저에 기억) · **이전 단계로 되돌아가 복습**(읽기 전용, 현재 지점까지만 · `[` 키) · 섹션 시작 전 **소개 화면**(비교 카드 · 흐름 도식) · 특정 클릭 직후 뜨는 **설명 팝업**(닫아야 진행, 다시 보기 버튼) · 막히면 **도움 요청(손들기)** 버튼 |
| 강사 | 주제별 클래스 생성 · 참여 열기/닫기 · **섹션 게이트**(열기/다시 닫기) · 실시간 명단(진행률·현재 위치·상태·접속 중·도움 필요 · **손 든 학생**: 맨 위 고정 + 섹션·스텝·경과 시간 + `해결` 버튼 · 새 손들기 알림과 탭 제목 배지) · 진도 초기화 · 내보내기 · 클래스 종료/다시 열기 |
| 계정 · 챌린지 | 이메일 로그인(**Microsoft Entra External ID**) → **챌린지 허브**(`/challenges/`)에서 혼자 도전 · 완주하면 **포인트를 한 번만**(다시 해도 0점, 너무 빨리 끝내면 인정 안 됨 · 서버가 순서/속도를 검증) · 닉네임 · 강사 `admin` 의 **챌린지 모드**(통계 · 사용자 검색 · 진행 초기화/포인트 회수 · 사용자 삭제 · 챌린지 공개 스위치 · **상품 수령 체크 + 메모**) · 스크롤되는 긴 캡처. 서버에 `AUTH_MODE` 를 켜지 않으면 이 기능만 꺼지고 클래스 모드는 그대로예요. [`challenges.md`](challenges.md) |
| 콘텐츠 | 주제 하나 = `labs/<id>/` 폴더 하나. 플레이어/강사 화면은 **하나**이고 데이터만 바뀌어요 |
| 운영 | 서버 없이도(브라우저 mock) 전체를 체험 · 실제 수업은 Azure Functions + Table Storage · 비밀 값은 저장소에 없음 |

## 수록 랩

> 이 표에는 처음 만든 랩 몇 개만 적혀 있어요. 지금 게시된 전체 목록(챌린지 20개 · 슈퍼앱 1개 · 예시 1개)은 `labs/index.json` 이 기준이에요.

| 랩 | 내용 | 구성 | 상태 |
| --- | --- | --- | --- |
| `copilot-superapp` | **Copilot 슈퍼앱: HR 팀 업무 시나리오** (가상 회사 Contoso 인사팀) — 신입 온보딩 작업 영역(체크리스트 올리기 · 안내문과 30-60-90일 계획 · Word 검토 · 메모) · HR 현황 대시보드(코드: 인원·채용·교육 CSV 3개를 올려 만들고 부서 필터를 말로 추가) · 하반기 성과평가 운영 프로젝트(지침 · 가이드 파일 · **채팅** 질문 · **Cowork** 로 문서 2개 만들기 → 출력 탭 · 주간 자동화). 각 섹션 시작에 **소개 화면**(왜 편한지 · 앱은 어디서 도는지), 1-3-05 의 `채팅` 을 누르면 바로 **채팅 vs Cowork 비교 팝업** | 3섹션 · 43스텝 · 76액션 (클릭 58 · 입력 13 · 파일 선택 5) · 약 46분 · 캡처 화면 87장 (1600×1000) | 게시 |
| `_example` | 랩 계약 확인용 샘플 | 2섹션 · 5스텝 · 8액션 (폴더 선택 포함) | 포털의 "예시 주제" |
| `ch-workspace-doc` | **챌린지: 작업 영역에서 공용 문서 만들기** — 작업 영역을 만들고 자료를 올려 신규 입사자 안내 문서를 만들고 검토해요 | 1섹션 · 16스텝 · 22액션 (클릭 15 · 입력 6 · 파일 선택 1) · 약 5분 · **100점** · 캡처 25장 | 게시 (챌린지 허브) |
| `ch-code-managed-app` | **챌린지: 코드로 Managed App 만들기** — 데이터를 올리고 말로 요청해 HR 대시보드를 만들고, 앱이 어디서 어떻게 운영되는지 알아봐요. 클래스 랩 1-2 의 프레임 24장을 재사용하고 긴 화면은 **스크롤 캡처** | 1섹션 · 14스텝 · 22액션 (클릭 15 · 파일 선택 3 · 입력 2 · 스크롤 2) · 약 5분 · **100점** · 캡처 29장 | 게시 (챌린지 허브) |
| `ch-automation-daily` | **챌린지: 자동화로 매일 반복 업무 맡기기** — 매일 오전 9시 메일 요약을 자동화로 등록하고 일정과 상태를 확인해요 (자동화 목록은 스크롤 캡처) | 1섹션 · 13스텝 · 13액션 (클릭 11 · 스크롤 1 · 입력 1) · 약 5분(다소 낙관적일 수 있어요) · **100점** · 캡처 15장 | 게시 (챌린지 허브) |

챌린지(`kind: "challenge"`)는 클래스로 만들 수 없고 포털의 주제 목록/강사 홈의 클래스 만들기에도 나오지 않아요. 챌린지 허브(`/challenges/`)에서 로그인한 사용자가 혼자 도전하고, 포인트(100점)는 **한 번만** 받아요(서버가 순서와 속도를 검증). 세 챌린지 모두 1600×1000 으로 실제 Edge 에서 캡처했어요(캡처 도구: [`tools/capture/README.md`](../tools/capture/README.md) 의 챌린지/스크롤 캡처).

`copilot-superapp` 은 2026-11-24 Microsoft 365 데모 테넌트에서 **진짜 Edge 와 진짜 파일 선택 창**으로 캡처했어요. 웹 Code 에는 폴더 연결이 없어서 폴더 대신 CSV 3개를 파일 대화상자로 하나씩 첨부해요. 프로젝트의 "지침 저장"과 "컨텍스트 파일 목록"은 그 Microsoft 365 데모 테넌트의 서버 오류로 **저장 결과를 확인하지 못했어요**(화면 흐름은 그대로 캡처, 오류 화면은 랩에 없고, 학습자 화면에도 데모 환경 오류 안내 상자는 없어요 — 1-3-03 · 1-3-04 에서는 뺐어요). 한 장(`1-1-031`, 함께 편집하는 사람 아이콘)만 **합성한 화면**이고 스텝 안내문과 `meta.synthesized` 에 밝혀 두었어요. 자세한 내용은 [`labs/copilot-superapp/EXPLORATION.md`](../labs/copilot-superapp/EXPLORATION.md). 이 랩은 데스크톱 화면을 캡처한 거라 **폰(390px)에서는 클릭 대상이 작아요** — 터치 폰에서는 플레이어가 기본 2× 로 확대해 보여 주지만 수업은 노트북/태블릿 이상을 권장해요.

## 구조

```mermaid
flowchart LR
  subgraph Pages["GitHub Pages — 정적 사이트 (HTML/CSS/ES 모듈)"]
    P["포털 /"] --> J["수강생 참여 /join"]
    J --> L["플레이어 /lab"]
    P --> A["강사 /admin"]
    D[("labs/id/lab.json + shots")] --> L
    M[("labs/index.json")] --> P
  end
  A -- "Bearer 강사 토큰" --> API
  J -- "참여" --> API
  L -- "진도 이벤트 · 2초 폴링(하트비트)" --> API
  subgraph Azure["Azure"]
    API["Function App /api/*"] --> T[("Table Storage")]
    API -. "앱 설정" .-> K["강사 키 · 토큰 비밀"]
  end
  M -. "빌드 시 복사 / 선택: URL 로 읽기" .-> API
  Pages -. "apiBase 가 비어 있으면" .-> MOCK["브라우저 mock API (localStorage)"]
```

핵심 규칙은 한 곳에 있어요: [랩 계약](lab-contract.md) · [API 계약](api-contract.md) · [배포 가이드](deploy.md) · [통합/검증 노트](integration.md)

> **계정 · 포인트 · 챌린지**(이메일 로그인, 한 번만 받는 포인트, 스크롤 캡처)는 [`challenges.md`](challenges.md) 에 정리돼 있어요. 이미지 클릭스루가 아닌 **게임 유형 챌린지**(예: 챌린지 12 COPILOT SURFER — 정답은 서버에만 두고 서버가 판정해요)를 넣는 방법은 [`game-challenge.md`](game-challenge.md) 한 장에 있어요.

| 경로 | 내용 |
| --- | --- |
| `index.html`, `portal/` | 포털 (주제 카드 → 혼자 해보기 / 클래스 참여 / 강사 입장) |
| `admin/` | 강사 관리 페이지 (하나, 모든 주제 공용). 위쪽 `[클래스 \| 챌린지]` 전환 |
| `join/` | 수강생 참여 (열린 클래스 선택 + 닉네임) |
| `login/`, `challenges/` | 계정 로그인(Entra, 체험 환경에서는 이메일만)과 챌린지 허브 (포인트 · 카드 · 닉네임) |
| `lab/`, `assets/player/` | 클릭스루 플레이어 (클래스 · 혼자 해보기 · `?challenge=<id>` 챌린지 모드) |
| `assets/css`, `assets/js/shared` | 디자인 시스템, API 클라이언트·mock API·로그인(`auth.js`)·테마·폴링 등 공용 코드 |
| `assets/vendor/msal` | MSAL Browser 4.x (MIT) 를 **그대로 복사**한 로그인 라이브러리 — 출처/SHA-256 은 폴더의 README |
| `labs/<id>/` | 주제별 `lab.json` + `shots/*.png`. `labs/index.json` 은 자동 생성 |
| `api/` | Azure Functions (Node/TypeScript) + Table Storage |
| `infra/` | Bicep (Flex Consumption, Storage + Private Endpoint, Static Web Apps, App Insights) |
| `tools/build` | 검증 · 매니페스트 · 사이트 빌드 · 로컬 서버 · 미리보기 번들 |
| `tools/capture` | 실제 화면을 캡처해 랩을 만드는 도구 (폴더의 README 참고) |
| `tests/` | `player` · `pages` · `e2e`(통합) 테스트와 `fixtures` |
| `.github/workflows` | `ci.yml`(검증·테스트) · `pages.yml`(Pages 배포) · `deploy-api.yml`(API 배포) |

## 로컬에서 실행

필요한 것: Node.js 22(20 이상에서 동작), 테스트용 Chrome 또는 Edge.

```bash
npm install
npm install --prefix api        # 실제 API 를 로컬에서 돌리거나 api 테스트를 할 때
```

**1) mock 으로 (서버 없이, 가장 간단)**

```bash
npm run serve                   # http://localhost:8080
```

`config.js` 의 `apiBase` 가 비어 있으면 브라우저 안의 mock API 를 써요. 강사 키는 `demo`. 강사 탭과 수강생 탭이 **같은 브라우저**여야 서로 보여요(데이터가 localStorage). 강사 홈의 "데모 클래스 만들기"로 가짜 수강생도 만들 수 있어요.

**2) 실제 Functions 핸들러로 (Azure 계정 불필요, 메모리 저장소)**

```bash
npm run dev:real                # 사이트 http://localhost:8080 + API http://localhost:7071
```

이번 실행 전용 **임시 강사 키**가 출력돼요. `config.js` 파일은 고치지 않고 **응답에서만** API 주소로 바뀌어요. (API만 따로 켜려면 `npm run dev:api`)

**3) 바탕 화면 미리보기 번들 (설치 없이 눈으로 보기, Windows)**

```bash
npm run bundle-preview          # 바탕 화면\핸즈온랩_미리보기\
```

폴더의 `serve.bat` 을 더블클릭하면 작은 서버가 켜지고 브라우저가 열려요. `index.html` 을 직접 열면(file://) 브라우저가 ES 모듈/fetch 를 막아서 화면이 비어 보여요 — 꼭 `serve.bat` 으로 여세요. (mock 이라 강사 키는 `demo`)

## 새 주제(랩) 추가하기

```text
캡처 → lab.json → 검증 → 매니페스트 → 배포
```

1. **캡처** — `tools/capture` 로 실제 화면을 캡처해요. 로그인은 사용자가 직접 하고, 파일/폴더 업로드는 진짜 OS 대화상자를 캡처해요. 결과가 `labs/<id>/lab.json` 과 `labs/<id>/shots/*.png` 로 나와요. (손으로 쓰려면 [랩 계약](lab-contract.md)과 `labs/_example` 참고)
2. **검증** — `npm run validate` (스키마 · 이미지 존재/크기 · 클릭 영역 범위 · id 유일성)
3. **매니페스트** — `npm run build-manifest` → `labs/index.json` 갱신. 이 파일이 포털 카드, 서버의 anti-skip 구조, mock API 의 **단일 출처**예요. 반드시 커밋하세요.
4. **확인** — `npm run serve` 로 `?lab=<id>` 혼자 해보기, 강사 화면에서 클래스 만들기.
5. **배포** — `main` 에 push 하면 `pages.yml` 이 사이트를, `deploy-api.yml` 이 `labs/index.json` 변경을 감지해 API 를 다시 배포해요. (모르는 `labId` 로는 클래스를 만들 수 없어요)

> 진행 중인 클래스가 쓰는 랩의 **스텝/액션 구조는 바꾸지 마세요.** 클래스를 만들 때 구조가 서버에 고정돼요. 구조를 바꾸면 `lab.version` 을 올리고 새 클래스를 만드세요.

## 테스트

| 명령 | 내용 |
| --- | --- |
| `npm run validate` · `npm run validate:manifest` | 랩 검증 · `labs/index.json` 최신 여부 |
| `npm run smoke` | mock API 가 [API 계약](api-contract.md)을 지키는지 (브라우저) — 클래스 모드 + 계정/챌린지/포인트/관리자 챌린지 계약 |
| `npm run test:build` | 사이트 빌드(`build-site`: 공개 파일 목록 · `login/` `challenges/` · MSAL · `HL_CONFIG.auth` 주입 규칙)와 랩 검증기 단위 테스트 (브라우저 없음) |
| `npm run test:player` | 플레이어 엔진 (단위 + 브라우저): 스크롤 캡처 · 챌린지 모드 · 게임 챌린지(가짜 게임) 포함 |
| `npm run test:game` | 진짜 3D 게임(챌린지 12)을 **진짜 API 로** 끝까지 플레이하고(서버 판정 · 15문제 · 150점 · 허브), 느린 서버(판정 요청에 0.2/1/4초 주입)에서 기다림이 없는지, 화면 크기 9가지 × 라이트/다크 · 터치 · 소리 상태 · 새로고침 · 불러오기 · Firefox/WebKit 까지 확인 (약 14분, GPU 필요 · [`game-challenge.md`](game-challenge.md)) |
| `npm run test:pages` | 포털 · 강사 · 참여 · **로그인 · 챌린지 허브 · 강사 챌린지 모드** 페이지 (브라우저, mock) |
| `npm run test:api` | Functions 단위/통합 테스트 (Azurite 자동 실행, Azure 계정 불필요): 계정/챌린지/포인트 · Entra/dev 토큰 검증 포함 |
| `npm run test:fast` | 브라우저 없이 빠른 묶음: validate · manifest · smoke · test:build · 플레이어 단위 · api |
| `npm run test:e2e` | **통합 e2e** — 강사↔수강생 전체 여정을 mock 과 실제 핸들러에서, 하위 경로 게시, 미리보기 번들, **실제 핸들러의 계정/챌린지/포인트(`AUTH_MODE=dev`)** |
| `npm run test:e2e:mock` · `test:e2e:real` | 한쪽만 |
| `npm run test:e2e:accounts` | 계정/챌린지/포인트만 실제 핸들러로: HTTP 계약(JIT · 엄격 커서 409 · 포인트 1회 · 동시 완료 · too_fast · 관리자 통계/목록/초기화/삭제 · 401/403 · `accounts_disabled`)과 브라우저(실제 허브/관리자 화면 + 가짜 MSAL). 서버는 빈 포트에 `AUTH_MODE=dev` 로 띄워요 |
| `npm run page-shots` · `challenge-shots` · `admin-challenges-shots` · `admin-prize-shots` · `player-challenge-shots` | 디자인 검토용 스크린샷 (포털/강사/입장 · 로그인/허브 · 강사 챌린지 모드 · 상품 수령 체크·메모 · 플레이어 챌린지 완료 카드) |
| `npm run test:all` | 위의 모든 것 |
| `npm run smoke:site -- <사이트 주소>` · `-- --local` | **배포된 사이트 스모크**(mock 모드): 포털 → 랩 카드 → 캡처 이미지 전부 200 → 혼자 해보기 첫 화면 → 강사 로그인 → 클래스 → 같은 브라우저의 수강생 참여·진행 → 명단, 콘솔 오류/404 0건 확인. `--local` 은 `pages.yml` 과 같은 빌드를 /hands-on-lab/ 아래에 서빙해서 시뮬레이션 |
| `npm run lab-review -- <랩id>` | 랩 육안 검수: 모든 프레임에 클릭 영역을 그린 컨택트 시트 + **액션별 확대 크롭 시트**(작은 아이콘 박스도 눈으로 확인) + 데스크톱/폰 핫스팟 크기·범위 검사 + 플레이어 스크린샷(라이트/다크) → `.tmp/lab-review` |
| `npm run lab-audit` | **랩 품질 게이트**(`tests/e2e/labaudit.test.mjs`): 이미지 크기·박스가 이미지 안/OS 대화상자 안, 모든 액션에 힌트, 복사 문구가 입력 판정을 통과하는지(붙여넣기 줄바꿈·공백 변형 포함), 보이지 않는/전각/둥근 따옴표/이모지 문자 · 해요체, 합성 프레임 표기, **액션 팝업이 폭 360~1920 × 라이트/다크에서 창 안에 들어오는지**, 그리고 **모든 입력 액션을 복사 버튼 → 클립보드 → 붙여넣기로 통과**(틀린 입력은 오답 2번 뒤 힌트) |
| `npm run lab-layout-audit -- <랩id> [--out 폴더] [--quick]` | 모든 액션 × 창 크기(1920×1080 · 1600×1000 · 1440×900 · 1280×720 · 820 · 390 · 터치 폰) × 라이트/다크에서 가이드·캡처가 삐져나오거나 잘리거나 겹치는지, 클릭 영역이 가려지는지 검사하고 문제 화면을 저장 |
| `npm run overflow-audit -- [--shots] [--out 폴더] [--pages portal,admin,join,lab] [--cases 이름] [--widths 1920,390]` | **포털 · 강사 · 입장 · 플레이어(수업 모드, 20자 닉네임) 화면 오버플로 감사**(`tests/e2e/overflow.test.mjs` 로 `test:e2e` 에도 포함, 위반 0건이어야 통과): 주제 1/2/3/5개(예시 펼침 · 아주 긴 이름 · 썸네일 없음) · 강사 로그인/홈/클래스/로스터/새 클래스 창 · 입장 폼/대기/초대 닫힘/이어하기 · 플레이어 소개/진행(손 든 상태)/소개 복습/스텝 복습 막대/게이트 대기 × 폭 1920 · 1600 · 1440 · 1280 · 1024 · 820 · 390(플레이어는 640 · 560 · 440 · 360 도) × 라이트/다크에서 카드 밖으로 삐져나온 요소, 가로 스크롤, 잘린 글, 겹친 버튼/칩, 한 줄이어야 할 글이 줄바꿈된 것, 상단 바 밖으로 나간 것을 검사. `--shots` 는 상태×폭×테마 전체 페이지 스크린샷과 상태별 비교 시트를 저장해요 |

테스트 브라우저는 `PW_CHANNEL=msedge` 처럼 바꿀 수 있고, 바쁜 PC 에서는 `E2E_TIMEOUT_MS=60000` 으로 여유를 줄 수 있어요. 검증 범위와 알려진 위험은 [통합/검증 노트](integration.md) 에 있어요.

## 클래스(핸즈온) 화면 켜고 끄기 (`features.classMode`)

기본값은 **숨김**(`assets/js/shared/config.js` 의 `features: { classMode: false }`)이라 사이트는 챌린지 전용이에요: 포털은 챌린지 중심, 강사 화면(`/admin/`)은 챌린지 현황만, `/join/` · 클래스/혼자 해보기 주소(`/lab/?lab=` · `?class=`)는 "지금은 챌린지만 열려 있어요" 안내로 챌린지 허브를 가리켜요(챌린지 플레이어 `/lab/?challenge=<id>` 는 그대로). 코드·API·클래스 데이터는 지우지 않았어요. 다시 켜려면 빌드에 `--class-mode on`(또는 환경 변수 `CLASS_MODE=on`)을 줘요 — 산출물의 config.js 에만 쓰이고 저장소 파일은 그대로예요. 로컬 서버는 `node tools/build/serve.mjs --class-mode on`(또는 `HL_CLASS_MODE=on`).

## 보안 메모

- **저장소에는 비밀이 없어요.** 강사 키(`LAB_ADMIN_KEY`)와 토큰 서명 비밀(`TOKEN_SECRET`)은 Function App 설정으로만 존재하고(Key Vault 는 조직 정책 때문에 쓰지 않아요), `local.settings.json`·`.env`·캡처 로그인 프로필은 `.gitignore` 예요. `config.js` 에는 공개 API 주소만 있어요.
- **강사 키 로테이션**: `pwsh tools/deploy/rotate-secrets.ps1 -Admin` (앱 설정 교체 → 자동 재시작)으로 바꾸면 기존 강사 세션이 모두 무효가 돼요(수강생은 유지). `TOKEN_SECRET` 을 바꾸면 모든 토큰이 무효가 되니 수업 중에는 하지 마세요. 자세한 절차는 [`deploy.md`](deploy.md) 10절.
- 강사 로그인은 IP 당 분당 시도 횟수 제한이 있고 초과하면 429 가 와요. 토큰은 서명형이며, CORS 는 사이트 오리진 한 곳만 허용해요(앱 코드 + 플랫폼 CORS 에 같은 값). 특정 수강생은 강사 화면의 "내보내기"로 즉시 막을 수 있어요.
- 수강생이 보는 것은 캡처 화면뿐이에요. 캡처 때는 이름·이메일 등을 가리고 Microsoft 365 데모 테넌트/가짜 데이터를 쓰세요.

## 규칙

- UI 는 `hl-` 컴포넌트와 CSS 토큰을 재사용하세요. 라이트/다크는 `light-dark()` 한 곳에서 처리해요.
- 새 랩을 추가하면 `npm run validate && npm run build-manifest` 를 실행하고 `labs/index.json` 을 커밋하세요.
- 테스트용 합성 랩은 `tests/fixtures` 에만 둬요. 게시되는 `labs/` 에 섞지 마세요.
