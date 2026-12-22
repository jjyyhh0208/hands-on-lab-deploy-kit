# assets/player

엄격 클릭스루 **플레이어 엔진**입니다. `labs/<id>/lab.json` ([계약](../../docs/lab-contract.md)) 하나로 어떤 주제든 재생합니다.

- 모든 액션은 **화면에서 직접** 수행해야 다음으로 진행합니다. "대신 해주기" / 건너뛰기 / 앞서 가기 없음. 힌트(버튼 + 오답 2번 시 자동 표시)만 제공합니다.
- 완료한 스텝은 **복습(읽기 전용)** 으로 다시 볼 수 있습니다. 서버에는 아무 이벤트도 보내지 않습니다.
- 페이지: [`/lab/`](../../lab) — `lab/?lab=<id>` (혼자 체험, 진도는 `localStorage`), `lab/?class=<classId>` (수강생, 서버 진도), `lab/?challenge=<id>` (로그인한 사용자, 서버 진도 + 포인트).

## 임베드 API

```js
import { createPlayer } from '../assets/player/index.js';

const player = createPlayer(rootEl, {
  lab,                       // lab.json 객체 (검증 실패 시 LabError)
  mode: 'solo',              // 'solo' | 'class' | 'challenge'
  startCursor: 0,            // 끝낸 액션 수 | {sectionId, stepId, actionIndex} | null(= 전부 완료)
  onEvent(ev) {},            // 아래 이벤트. Promise 를 돌려줄 수 있음
  onPersist({ done, stats }) {},
  onRestart: async () => {}, // 있으면(또는 solo) "처음부터 다시 하기" 노출
  stats,                     // 초기 { ms, misses, hints, sections }
  openSections: ['1-1'],     // class 모드: 게이트가 열린 섹션 (생략 = 전부)
  assetUrl: (rel) => url,    // 기본: labs/<id>/<rel>
  resumePrompt: true,        // solo: 이어서 하기 화면
});
```

`rootEl` 에는 `assets/player/player.css` 와 foundation CSS(tokens/base/components)가 적용돼 있어야 합니다.

### 레이아웃 (PC, 폭 901px 이상)

- **안내 패널(`.pl-guide`)이 왼쪽, 캡처 화면(`.pl-stagecol`)이 오른쪽**이에요(왼 → 오: 안내를 읽고 → 화면을 눌러요). DOM 순서도 안내 → 화면이라 Tab·스크린 리더 순서가 보이는 순서와 같아요 — CSS 로만 순서를 바꾸지 않아요.
- 안내 접기/펼치기 버튼(`.pl-bar-guide`, 아이콘 `panel-left`)은 브라우저 바 왼쪽 끝, 안내 바로 옆에 있어요. 접으면(`data-guide="min"`) 안내가 사라지고 화면이 전체 폭을 써요.
- 900px 이하는 위: 화면 / 아래: 바텀 시트(안내, `position: fixed`)로 따로 그려요.

### 이벤트

`{ type, sectionId, stepId, actionIndex, at }` — `type`:

| type | 시점 | 비고 |
| --- | --- | --- |
| `action` | 액션을 올바르게 수행 | **반환한 Promise 가 resolve 돼야 화면이 넘어감.** reject → 진행 안 함 |
| `miss` | 핫스팟 밖/오답 클릭, 틀린 입력 후 Enter | `reason: outside \| decoy \| input`, `x`,`y`(캡처 픽셀). **스크롤 창 안**에서 틀리게 누르면 `x`,`y` 는 콘텐츠 좌표 + `space: "content"` |
| `hint` | 액션당 첫 힌트 공개 | `auto: true` 면 오답 2번으로 자동 공개 |
| `sectionComplete` | 섹션의 마지막 액션 직후 | `sectionId` 만 |
| `labComplete` | 마지막 섹션 완료 | |

### 인스턴스

`getState()` · `getStats()` · `sync({ done, openSections, archived, stats })` (호스트가 서버 스냅샷을 반영) · `restart()` · `setConnection('offline'|'online')` (재연결 배너) · `reviewStep(stepId)` · `destroy()`

## 스크롤 캡처 (`action.scroll`, `kind: "scroll"`)

캡처 화면 안의 **한 영역만 스크롤되는 장면**(긴 페이지 · 긴 채팅 · 긴 목록)을 직접 스크롤하며 진행해요. 계약은 [`lab-contract.md`](../../docs/lab-contract.md) "스크롤 캡처", 순수 계산은 `scroll.js`(Node 단위 테스트), DOM 은 `stage.js`.

- **DOM**: `.pl-scroll`(창, `scroll.box` 를 스테이지 대비 %로 배치하고 잘라냄) > `.pl-scroll__view`(스크롤러 `role="region"` `tabindex="0"`) > `.pl-scroll__inner`(긴 이미지의 종횡비) > 이미지 + `.pl-scroll__layer`(핫스팟/완료 표시, **콘텐츠 크기 대비 %** — 리사이즈·가이드 접기·전체 화면·폰에서도 제자리). 창 밖은 고정 프레임(`action.img`) 그대로.
- **입력**: 휠 · 터치(세로는 창, 가로는 페이지/줌 패닝) · 스크롤바 · 키보드(스크롤러에 포커스: ↑ ↓ PageUp PageDown Space Home End — 즉시 이동이라 "멈춘 것"으로 봐요). 끝에 닿아도 페이지로 번지지 않아요(`overscroll-behavior-y: contain`). **플레이어는 어떤 경우에도 스스로 스크롤하지 않아요**(위치 복원만 해요).
- **`kind: "scroll"`**: `reveal` 사각형(콘텐츠 좌표)이 창 안에 **완전히** 들어오고(± `tolerancePx`) 150ms 멈추면 성공 → 서버에는 일반 `action` 1개. 이미 보이는 상태로 시작해도(승계 위치) 자동으로 끝나지 않고, 학습자가 한 번 조작(스크롤/키)해야 해요. 창 안의 조작은 절대 `miss` 가 아니고 창 **밖** 클릭만 `miss`.
- **`kind: "click"` + `scroll`**: 핫스팟은 스크롤러 안(콘텐츠 좌표). 창 안에 **보이는 부분만** 눌려요. 화면 밖 대상은 눌리지 않고(포커스도 못 받아요 — 브라우저가 자동 스크롤하는 것을 막아요), **오답 2번째**에 창 가장자리에 "아래로/위로 스크롤" 화살표(`aria-hidden`, 같은 뜻은 상태 안내 음성으로)가 떠요.
- **위치 보존**: `(스텝, scroll.img, scroll.box)` 영역 단위로 그 스텝이 활성인 동안 유지하고 같은 영역의 다음 액션이 승계해요. 다른 영역/스텝/새로고침/복습 복귀는 `startAt`. 서버·`onPersist`·로컬 진도에는 넣지 않아요. 리사이즈 때는 `콘텐츠 px = scrollTop ÷ (clientWidth ÷ box.w)` 로 비율을 보존해요.
- **복습**: 스크롤은 되고(읽기), 핫스팟/성공 판정/이벤트는 없어요. 프레임마다 `startAt` 에서 시작해요. 팝업(모달)이 떠 있는 동안 스크롤러는 `inert`, `wait` 프레임 동안에는 창이 사라져요(위치는 기억).
- **메모리**: 활성 스텝의 긴 이미지만 `decode()` 해서 보여 주고, 캐시에는 최대 2장(현재 + 다음 스텝)만 둬요(이미지당 ≤ 12,000,000 px).
- **접근성/움직임**: `aria-label` = 액션 `label`, 이미지 `alt=""`, 눈에 띄는 포커스 링, 시작할 때 "이 영역을 직접 스크롤해서 계속해요" 를 `aria-live="polite"` 로 안내. `prefers-reduced-motion` 이면 깜빡임/둥실거림 없음.
- **테스트 훅**: `[data-pl="scroll-win"]` 의 `data-top`(콘텐츠 px) · `data-more`(`up down`), `[data-pl="hotspot"]` 의 `data-vis`(`full\|partial\|none`).

## 입력 비교 (`match`)

`exact` / `contains`: NFC + 줄바꿈 LF 정규화 후 대소문자 **구분**. `normalized`(기본): NFC · 앞뒤 공백 제거 · 공백 1칸 · 대소문자 무시. `value` 가 없으면 공백이 아닌 아무 글자. 값이 맞는 순간(입력 후 0.35초) 자동으로 넘어가며, Enter 로 즉시 확인할 수도 있습니다(틀리면 오답).

## class 모드

`startClassSession(root, { classId })` (`class-session.js`) 가 `GET /api/me` → 게이트가 열린 섹션만 표시, 이벤트를 **한 번에 하나씩** 응답을 받고 전송, 409 → 스냅샷으로 재동기화, 403 `gate_closed` → 대기 화면, ~2초(`HL_CONFIG.pollMs`) 폴링(하트비트 + 게이트 감지), 401 → `join/?lab=…&class=…`, 네트워크 오류 → 비차단 재연결 배너(확인되지 않은 액션은 화면을 넘기지 않음).

## 챌린지 모드 (`lab/?challenge=<id>`)

`startChallengeSession(root, { challengeId })` (`challenge-session.js`, 모델은 `class-session.js`) — 계약은 [`api-contract.md`](../../docs/api-contract.md) "챌린지", [`challenges.md`](../../docs/challenges.md).

- **로그인 필요**: 토큰은 `api-client` 의 `role: 'user'` 호출이 알아서 가져와요(`api.challenges.*`, 토큰 없음 → 합성 401). 401(및 `forbidden`)이면 `hl:unauthorized`(`detail.role === 'user'`) → `login/?next=lab/?challenge=<id>`(`authLinks.login`, 끝 슬래시 포함)로 이동. 계정 기능이 꺼져 있으면(404 `accounts_disabled`)·없는/비공개 id(404)·서버 오류는 친절한 카드.
- `api.challenges.get(id)`(`ChallengeSnapshot`)로 시작 → 섹션 1개짜리 랩으로 렌더(게이트·대기 화면 없음, 엄격 모드 그대로). 새로고침하면 서버 진도(`state.doneActions`)에서 이어요(이어하기 화면 없음).
- **이벤트는 한 번에 하나씩** `api.challenges.progress(id, { stepId, actionIndex, event })` 로 보내고 응답을 받은 뒤에 화면이 넘어가요. 409 `cursor_mismatch` → `snapshot` 으로 재동기화(이미 서버가 센 액션이면 그대로 진행), 429 → `Retry-After` 만큼 기다렸다가 **같은 이벤트를 다시** 보내고(알림 배너, 화면은 막지 않아요), 네트워크 오류 → 재연결 배너 + 확인되지 않은 액션은 넘어가지 않아요. 하트비트/폴링은 없어요.
- **완료 화면**: 마지막 액션 응답의 `completion` 을 `player.setOutcome()` 으로 전달 — `firstTime` → **+N점**(숫자가 올라가요, 움직임 줄이기면 바로 최종값) · 내 포인트 · "챌린지 목록으로"/"다시 해 보기", `already_completed` → "이미 완료한 챌린지예요 · 포인트는 한 번만", `too_fast` → "너무 빨라서 인정되지 않았어요" + 다시 해 보기. 응답을 놓친 경우(새로고침, 재전송된 마지막 액션)는 스냅샷(`state.completed`/`pointsAwarded`)으로 "완료한 챌린지" 또는 `too_fast` 카드를 그려요.
- **다시 하기** = `api.challenges.restart`(진행만 0, 완주 기록·포인트 유지). 이미 완료한 챌린지는 시작할 때부터 "이미 완료한 챌린지 · 다시 해도 포인트는 없어요" 안내(`player.setNotice`)를 보여요.
- 상단 바: 챌린지 제목 · `N점 획득 가능`/`완료` · `내 포인트 N점`(응답마다 갱신). 사용자 칩은 허브가 맡아요.
- `createPlayer(root, { mode: 'challenge', outcome, hubUrl, onRestart, … })` 로 직접 임베드할 수도 있어요(`tests/player/challenge-embed.html`). 이 모드의 인스턴스 메서드: `setOutcome({ kind: 'first'|'repeat'|'tooFast'|'done', points?, total?, pointsAwarded? })` · `setNotice(text|null)`.

## 파일

| 파일 | 역할 |
| --- | --- |
| `model.js` | lab 검증(친절한 메시지) · 평탄화 · 입력 비교 (DOM 없음, Node 단위 테스트) |
| `scroll.js` | 스크롤 영역의 순수 계산(배치 %, 보임 판정, `reveal` 성공 조건, 키 이동, 좌표 변환) — Node 단위 테스트 |
| `player.js` | `createPlayer` — 상태/흐름/이벤트 |
| `stage.js` | 브라우저 프레임 + 핫스팟/입력/선택 오버레이 + 스크롤 창 |
| `guide.js` · `screens.js` | 안내 패널 · 완료/대기/이어하기 화면 · 챌린지 완료 카드 |
| `class-session.js` · `challenge-session.js` · `storage.js` | 서버 동기화(클래스 / 챌린지) · 로컬 진도 |
| `player.css` | 플레이어 스타일 (foundation 토큰 사용, 라이트/다크) |

테스트: `npm run test:player` (Playwright, `tests/player/`) — 스크롤: `scroll-model`(단위) · `scroll` · `scroll-layout`, 챌린지: `challenge` · `challenge-layout`(+ `challenge-embed.html`). 스크린샷: `node tests/player/challenge-shots.mjs <출력 폴더>`.
