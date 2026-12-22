# tools/capture

실제 Copilot 화면을 **진짜 브라우저(Edge) + 진짜 OS 대화상자**로 캡처해서 `labs/<id>/shots/*.png` 와 `lab.json` 을 만드는 도구예요.
산출물은 [`docs/lab-contract.md`](../../docs/lab-contract.md) 를 따르고 `npm run validate` 를 통과합니다.

- 의존성은 이 폴더 안에서만 설치해요 (루트 `package.json` 은 건드리지 않음): `cd tools/capture && npm install`
- Windows 전용 (화면 영역 캡처 + UI Automation 을 Windows PowerShell 5.1 로 호출)
- 원본/중간 산출물은 `tools/capture/out/` (`.gitignore` 대상), **로그인 프로필은 레포 밖** `%LOCALAPPDATA%\hands-on-lab\playwright-profile`

## 규칙 (중요)

- **자격증명을 다루지 않아요.** 로그인은 항상 사용자가 열린 Edge 창에서 직접 합니다. 비밀번호·토큰·쿠키를 입력·저장·로그·커밋하지 않아요.
- 프로필/인증 상태(`playwright-profile/`, `auth-state*.json`, `.auth/`)는 `.gitignore` 에 있고 절대 커밋하지 않습니다.
- 캡처하는 동안 **마우스·키보드를 만지지 말고 다른 창으로 가리지 마세요.** (OS 대화상자는 화면 영역을 그대로 찍어요. 도구가 Edge 창을 최상위로 고정하고, 페이지 캡처와 대조해 가려졌는지 검사하지만 안전하게 비워 두는 게 좋아요.)
- Microsoft 365 데모 테넌트에서, 가짜 이름으로, 파괴적이지 않은 동작만 합니다.

## 한눈에 보는 흐름

```
npm run sample-data        바탕 화면\핸즈온샘플\ 만들기 (docx + CSV, 가상 Contoso 인사(HR) 데이터)
node capture.mjs login     캡처용 Edge 열기 → 사용자가 직접 로그인
node capture.mjs privacy   (선택) 가릴 이름/선택자 저장
node capture.mjs calibrate 창 크기·OS 대화상자 캡처 점검
node capture.mjs run <lab> 섹션 캡처 (scripts/<lab>.mjs)
node capture.mjs finalize <lab>   → labs/<lab>/lab.json + shots/ (최적화, 중복 제거)
npm run validate && npm run build-manifest   (저장소 루트)
```

| 명령 | 설명 |
| --- | --- |
| `login` | 캡처용 Edge(프로필 영구, ko-KR) 열기. 이미 떠 있으면 재사용. 닫지 않고 끝나요. |
| `status` | 열린 탭의 주소/제목 출력 |
| `shot [이름]` | 현재 화면을 `out/explore/<이름>.png` 로 저장 (탐색용) |
| `privacy --names "이름1,이름2" --selectors "css1\|css2"` | 캡처 시 blur 할 이름/CSS 선택자를 `out/privacy.json` 에 저장 |
| `calibrate` | 중립 임시 폴더로 입력/클릭/파일·폴더 대화상자 전체를 돌려 `out/calibrate/` 에 저장 |
| `run <lab> [--section 1-1,1-3] [--resume] [--redo 1-1-01..1-1-07]` | `scripts/<lab>.mjs` 의 섹션을 순서대로(또는 지정한 것만) 캡처. 실패하면 `--resume` 으로 끝난 스텝은 건너뛰고 지금 화면에서 이어 찍어요(긴 AI 생성을 다시 하지 않아요). `--redo a..b` 는 완성된 섹션에서 그 스텝 범위만 다시 찍어 바꿔 넣어요(범위 뒤 스텝에서 멈춤, 프레임 번호는 이어서 매겨요) |
| `x <파일.mjs>` | 탐색용 스크립트 실행: `export default async ({ page, shot, aria, sleep }) => {…}` — 열려 있는 Edge 에 붙어 화면 조작/캡처/접근성 트리 출력 |
| `finalize <lab> [--colours 256] [--only 1-3]` | 조각을 조립해 `lab.json` 과 최적화된 `shots/` 생성. `--only` 는 이미 있는 `lab.json` 에서 지정한 섹션만 새 캡처로 바꾸고 나머지 섹션(손으로 고친 부분 포함)은 그대로 둬요. 스크립트가 `sectionIntros`(섹션 시작 설명 화면)를 내보내면 모든 섹션에 적용해요 |
| `close` | 캡처용 Edge 를 정상 종료 (프로필 잠금이 풀릴 때까지 대기) |

## 캡처가 동작하는 방식

- Edge 를 직접 띄워(`--remote-debugging-port`, `--force-device-scale-factor=1`, `--disable-extensions`) Playwright 로 CDP 연결해요. 창 크기는 `innerWidth×innerHeight = lab.viewport` (기본 1600×1000, 환경변수 `HOL_VIEWPORT=1440x900` 로 바꿀 수 있어요) 이 되도록 보정하고, 창은 화면 (0,0) 에 고정해요. 배율은 1 이라 **물리 픽셀 = CSS 픽셀** 이에요. 캡처 중 창이 움직이면 중단해요.
- 학습자의 "한 번의 동작"마다 `Recorder` 가 ① 화면이 잠잠해질 때까지 기다리고 ② 개인정보를 blur, 토스트·커서를 숨긴 뒤 ③ BEFORE 프레임(정확히 viewport 크기 PNG)을 저장하고 ④ 대상 요소의 `boundingBox()` 를 핫스팟 `box` 로 기록하고 ⑤ **진짜 클릭/입력**을 수행한 뒤 ⑥ 다음 프레임을 저장해요. 한 액션의 "다음 프레임"은 다음 액션의 BEFORE 프레임으로 재사용됩니다(같은 PNG 한 장).
- 생성 대기: `wait: { label, afterMs, until }` 로 "생성 중" 프레임 1장 + 결과 프레임 1장을 찍어요. AI 결과는 한 번만 생성하고 이후 액션이 그대로 재사용합니다.
- **파일/폴더 업로드는 Playwright 의 filechooser 를 가로채지 않아요.** 진짜 Windows 대화상자가 열리면
  1. 대화상자를 캡처 영역 가운데로 옮기고 깨끗한 샘플 폴더로 이동(파일: 파일 이름 칸에 경로 → 확인 / 폴더: Alt+D 주소창)하고,
  2. 화면 영역(viewport 크기)을 그대로 캡처(`img`) — 이름·행·확인 버튼 위치는 UI Automation 으로 얻어 `box`/`decoys`/`confirm` 로 기록. **박스는 대화상자 사각형(∩ 파일 목록 영역) 안으로 잘라서(clamp) 기록**해요(대화상자 밖 배경을 눌러도 선택으로 인정되거나 핫스팟이 창 밖으로 나가는 문제 방지). 이 규칙은 캡처할 때, `finalize` 할 때(`lib/dialogcheck.mjs`), `calibrate` 할 때 다시 검사하고 어기면 실패해요,
  3. 실제 마우스로 대상 행을 눌러 선택된 모습(`selectedImg`)을 캡처한 뒤,
  4. "열기/업로드" 를 눌러 **실제로 업로드**를 진행합니다.
- 개인정보: **Microsoft 365 데모 테넌트의 데이터(데모 사용자 이름·프로필 사진·계정 표시·파일/사이트 이름·사이드바 목록·`…onmicrosoft.com` 메일 주소)는 기본으로 가리지 않아요.** 기본으로 blur 하는 것은 "진짜 신원"뿐이에요: 테넌트 밖 도메인의 이메일(조직 계정 등)과 로컬 `out/privacy.json` 의 `names`(실명)가 들어간 요소(프로필 사진은 `blurPhotos: true` 일 때만). 메일처럼 보이는 내부 값(`…@thread.v2` 대화 ID, 단추의 `value`)은 화면에 안 보이니 검사하지 않아요(입력칸 값만 검사). 조직 계정이 화면에 섞이는지는 스크립트가 따로 감지해 캡처를 멈추는 게 안전해요(`rec.beforeFrame = () => …` 가 프레임을 찍기 직전마다 불려요 — 예: `ch-agent-builder-onboarding.mjs` 의 `guardIdentity`, 정규식은 레포 밖 `ctx.json` 의 `corpPattern`). 이전 실습이 남긴 항목처럼 꼭 가려야 하는 것만 스크립트에서 `rec.privacyExtra = { names, selectors, itemMasks, textMasks, maskNth, hideTexts }` 로 **그 스텝에서만** 지정하고(`_ch-common.mjs` 의 `OLD_ITEMS_PRIVACY` 등), 가린 사실은 `lab.json meta.capture.notes` 에 꼭 적으세요. 가렸더라도 학습자가 눌러야 할 줄(메뉴 항목·목록 줄)까지 가리지 않게 주의하세요. OS 대화상자의 탐색 창(왼쪽)과 주소 표시줄은 픽셀 blur 처리해요. 대화상자 캡처는 같은 순간의 페이지 캡처와 비교해 다른 창이 끼어들었는지 검사합니다. (`lib/privacy.mjs`) Shadow DOM 안의 목록(Code 세션 목록 등)은 `textMasks`(Playwright 텍스트 로케이터 → 인라인 blur)로 가려요. cross-origin iframe(Word) 안의 계정 표시명 같은 것은 이미지에서 영역만 blur(`rec.blurSaved(step, [{x,y,w,h}])`). 일시적인 서버 오류 안내 줄처럼 학습 화면에 남기고 싶지 않은 문구는 `rec.privacyExtra = { hideTexts: ['…'] }` 로 캡처 직전에 투명 처리할 수 있어요. 이전 캡처가 같은 이름의 항목(프로젝트, 자동화 등)을 여러 개 남겼을 때는 `rec.privacyExtra = { maskNth: [{ pattern, scope, row, keep }] }` 로 **위쪽 `keep` 개만 남기고 나머지 줄을 blur** 해요.
- **박스(핫스팟) 재기**: `click/input` 은 박스를 재기 전에 **대상 위치가 250ms 간격으로 두 번 같아질 때까지** 기다리고, 그 시점의 프레임을 새로 찍은 뒤 다시 재서 둘이 같을 때만 확정해요(메뉴·팝오버·대화상자가 열리는 도중 프레임과 박스가 어긋나는 것을 막아요; 끝내 안 멈추면 경고를 남겨요). 메뉴 항목·목록 줄은 글자(span)가 아니라 **줄 전체**를 박스로 주세요(`box: (loc, rect) => 줄 요소의 boundingBox`, 예: `ch-agent-builder-onboarding.mjs` 의 `rowBox`). 찍은 뒤에는 원본 프레임 위에 박스를 그려 눈으로 확인하세요(`lab-review` 의 crop sheet 도 같은 그림이에요).
- **이미지 합성(허용된 경우만)**: 화면에 실제로 나오지 않는 것(예: 공동 작업자 아이콘)을 사용자가 명시적으로 허용했을 때만 `rec.synthesize(async (file) => addPresenceAvatars(file, {…}), { kind, reason })` 로 합성해요. 개인정보 blur 가 끝난 뒤 적용되고, 합성한 프레임과 이유는 `lab.json meta.synthesized` 에 기록돼요(`lib/compose.mjs`).
- `click/input` 의 대상은 선택자·함수(Locator 반환)·`[x,y,w,h]`(cross-origin iframe 안의 Word 등, 고정 좌표 클릭)로 줄 수 있어요. 옵션 `hover/force`(마우스를 올려야 보이는 버튼), `noClick/keysBefore/keysAfter`(입력 전후 키).

## 새 랩 캡처 스크립트 쓰기

`scripts/<lab>.mjs` 가 `writeLabMeta()` 와 `sections`(섹션 id → async 함수)를 내보내요. 예:

```js
import { writeMeta } from '../lib/build.mjs';
import { sampleDir } from '../lib/paths.mjs';

export const writeLabMeta = () =>
  writeMeta('my-lab', { title: '제목', subtitle: '한 줄 설명 (캡처 2026-11-23)', capturedAt: '2026-11-23', thumbnailFromStep: '1-1-01' });

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({ id: '1-1', title: '시작하기', summary: '…', estMinutes: 5 });
    await rec.goto('https://m365.cloud.microsoft/chat');
    const s = rec.step({ id: '1-1-01', title: '프롬프트 입력', body: [{ t: 'p', html: '아래 문장을 <b>직접 입력</b>하세요.' }] });
    await s.input('[role=textbox]', '안녕', { label: '프롬프트 입력창', hint: '화면 아래 입력창이에요.' });
    await s.click('button[aria-label="보내기"]', { label: '보내기', hint: '입력창 오른쪽 끝', wait: { label: '답을 만드는 중…', afterMs: 1500, until: (page) => page.waitForSelector('…') } });
    await s.pick({ kind: 'file', trigger: '…', triggerLabel: '파일 올리기', triggerHint: '…', dir: sampleDir(), name: '프로젝트 킥오프 메모.docx', label: '킥오프 메모 파일', hint: '…' });
  },
};
```

- `click/input` 옵션: `label`, `hint`(필수), `wait`, `after`, `hover`, `box`(핫스팟 직접 지정), `perform`(직접 수행), `settleMs`
- `pick` 옵션: `kind`(`file|folder`), `trigger`, `triggerLabel`, `triggerHint`, `dir`(대화상자를 먼저 이동시킬 폴더), `name`, `label`, `hint`, `targetText`, `confirmLabel`
- 섹션마다 `rec.endSection()` 이 `out/<lab>/sections/<id>.json` 을 저장하므로 **섹션 단위로 다시 캡처**할 수 있어요.

## 스크롤 영역 캡처 (긴 목록·긴 답변·앱 미리보기)

화면에 다 안 담기는 영역(스크롤되는 목록·답변·미리보기)은 **구간별로 스크롤하며 찍어 세로로 이어 붙인 긴 이미지**(`scroll.img`)로 저장해요. 플레이어가 그 영역 안에서 학습자가 직접 스크롤하게 해 줘요. 계약: `docs/lab-contract.md` "스크롤 캡처".

```js
// 1) 스크롤 영역을 한 번 캡처 (target: 선택자/Locator/함수, null 이면 문서 전체 스크롤)
const region = await s.scrollArea('[data-testid="answer-scroller"]', { hide: ['.floating-toolbar'] });
// 2) "이 대상이 보일 때까지 스크롤" 액션 (kind: scroll) — reveal 은 선택자/Locator/콘텐츠 좌표 [x,y,w,h]
await s.scroll(region, { reveal: 'text=결론', label: '답변 맨 아래', hint: '답변 영역을 아래로 스크롤해요.' });
// 3) 스크롤 영역 안의 대상을 누르는 클릭 — box 는 자동으로 콘텐츠 좌표로 기록돼요
await s.click('button:has-text("공유")', { scroll: region, label: '공유 단추', hint: '답변 맨 아래에 있어요.' });
```

- 동작: 스크롤바 숨김 + `scroll-behavior:auto` 고정 → 지연 로딩이 끝날 때까지(스크롤 높이가 두 번 연속 같아질 때까지) 끝까지 내려 보기 → 스티키/고정 요소 숨김(`data-hol-scrollhide`, 프레임마다 다시 적용) → `창높이 - overlap(기본 64px)` 간격으로 프레임 캡처 → **이음새 검증**(겹친 행의 평균 차이 ≤ 2, ±12px 자동 정렬, 최대 4회 재촬영) → 이어 붙임. 개인정보 blur(`applyPrivacy`)는 **캡처 전에** 매 프레임 적용돼요.
- 가드: 콘텐츠 높이 ≤ 6000px(넘으면 `ScrollTooTall`, `range:[from,to]` 로 구간을 줄이세요), 이미지 ≤ 6MB, 창이 viewport 안에 완전히 들어와야 해요(`allowClip` 로 해제). 이음새 정보는 `meta.capture`(`frames, stepPx, overlapPx, seamMaxDiff, aligned`)에 남아요.
- 옵션: `overlap`, `maxHeight`, `seamMax`, `hide:[css]`, `keepSticky`, `range:[from,to]`, `startAt: 0|'initial'|px`(플레이어가 처음 보여 줄 스크롤 위치), `allowClip`, `inset: px|'auto'`. 이음새가 안 맞을 때는 `HOL_SCROLL_DEBUG=<폴더>` 로 실패한 프레임을 저장해 확인하세요.
- **머리글(검색창·탭 줄·툴바)이 영역 안에 sticky 로 붙어 있을 때는 `inset: 'auto'`** 를 써요. 기본 동작은 sticky 를 숨기고 찍어서 긴 이미지 맨 위에 빈 띠가 생기고, 플레이어가 그 띠로 머리글을 덮어 버려요. `inset` 을 주면 머리글 높이(자동 측정 또는 px)만큼은 찍지 않고 그 아래만 이어 붙여요. `box` 도 머리글 아래부터라서 머리글은 베이스 프레임 그대로 보여요(`scroll.meta.capture.insetPx` 에 기록). Copilot Studio 의 도구 추가 창(`[data-testid="tool-picker-browse-scroll"]`)과 미리 보기 채팅이 이런 경우였어요.
- `s.scroll()` 의 reveal 이 시작 위치에서 이미 다 보이면(스크롤이 필요 없는 액션) 계약 위반이라 캡처 단계에서 실패해요.
- 자체 점검: `npm run selftest-scroll` — 합성 페이지로 이어 붙인 결과를 정답 이미지와 픽셀 비교(이음새·콘텐츠 좌표·6000px 가드·계약 검증).
- 점검 도구(`tests/e2e/lib/labcheck.mjs`, `lab-audit`, `lab-review`)는 `scroll` 액션을 이해해요: 박스 없음, 콘텐츠 좌표, 긴 이미지 크기, 이음새 수치. `npm run lab-review -- <lab>` 은 `scroll-NN.png`(긴 이미지에 시작 창·클릭·reveal 표시)를 함께 만들어요.

## 챌린지(혼자 하는 짧은 랩) 캡처

`labs/ch-<slug>/` 는 클래스 랩과 구조가 같고 `kind: 'challenge'`, `points`, `estMinutes`(클릭스루는 동작 30개 미만 = 5분·100점, 30개 이상 = 10분·150점), `order`, `category`, `tags`, `summary` 가 더해져요. 스크립트의 `writeMeta` 에 `labFields` 로 넘기면 `lab.json` 최상위에 들어가요. `category` 는 허브·강사 화면에서 챌린지를 묶는 구간 id(`copilot-cowork` · `code-runtime` · `studio-agent365` · `quiz`, 정의는 `assets/js/shared/challenge-categories.js`)로, 빠뜨리거나 모르는 값이면 `validate` 가 오류를 내요. `lab.json` 은 캡처·finalize 때마다 이 호출로 다시 만들어지니 스크립트에도 꼭 적어요(`_ch-common.mjs` 의 `challengeMeta` 는 없으면 바로 오류).

```js
writeMeta('ch-my-challenge', { title, subtitle, capturedAt, status: 'published', thumbnailFromStep: '1-1-01',
  labFields: { kind: 'challenge', points: 100, estMinutes: 5, order: 1, category: 'code-runtime', tags: ['코드'], summary: '한 줄 요약' } });
```

섹션은 정확히 1개(`1-1`)만 써요. 랩 폴더끼리 이미지를 참조하지 않아요(자기 `shots/` 만). 환경변수 `HOL_LABS_DIR` 로 `labs/` 위치를 바꿀 수 있어요(자체 점검이 임시 폴더를 쓸 때 사용).

**기존 랩의 스텝 재사용**: 이미 캡처한 스텝은 다시 찍지 않고 `rec.importSteps('copilot-superapp', [{ from: '1-1-09', id: '1-1-04', title?, body?, edit? }, …])` 로 가져올 수 있어요. 프레임 PNG 는 이 랩의 새 이름으로 복사되고(다른 랩 폴더를 참조하지 않아요), 합성 프레임 기록(`meta.synthesized`)도 따라와요. 가져온 스텝 앞뒤에 `rec.step()` 으로 새로 찍은 스텝을 섞을 수 있고, `--resume`/`--redo` 와도 같이 동작해요. 재사용한 프레임이 최신 UI 와 어긋나면 그 스텝만 목록에서 빼고 직접 캡처하세요.

**챌린지 스크립트 공통 도구** (`scripts/_ch-common.mjs`): 선택자(`sideLink/tab/btn`), 대기 조건(`untilGone`, 자동화 확인 카드 `untilScheduleCard` — 메일 발송 도구가 든 카드는 취소하고 멈춰요), 이전 실습이 남긴 항목을 가리는 `OLD_ITEMS_PRIVACY`, Word 좌표 `WORD`, 메타 `challengeMeta()`. 세 챌린지 스크립트(`ch-workspace-doc`, `ch-code-managed-app`, `ch-automation-daily`)가 같이 써요.
`ch-code-managed-app` 은 12~14단계에서 클래스 랩 1-2 를 만들 때 쓴 Code 세션을 다시 열어요. **그 세션 주소는 레포에 두지 않고** `out/ch-code-managed-app/ctx.json` 에 `{ "sessionUrl": "https://copilot.cloud.microsoft/code#/sessions/code-<세션 ID>" }` 로 넣어요(없으면 그 단계에서 오류로 멈춰요).

- **안내 글의 원본은 스크립트**예요: `stepTexts`(스텝 id → `{title, url, body, actions:[{label,hint,popup,value…}]}`)와 `sectionIntros`, 제목·부제·메모(`writeLabMeta`)를 `finalize` 때 다시 적용해요(`export const refreshMetaOnFinalize = true`). 그래서 글만 고칠 때는 다시 찍지 않고 `finalize` 만 하면 돼요(캡처일은 `meta.json` 의 값을 유지).
- 액션 옵션: `popup`(액션 직후 설명 카드), `value`(실제로 친 글자와 다를 때 학습자에게 보이는 기대값 — 예: 앞에 공백을 두고 쳤지만 복사 문구는 공백 없이).
- `--redo a..b` 로 일부 스텝만 다시 찍을 때, 그 스텝이 시작하는 화면까지는 스크립트 앞부분의 "redo 준비" 블록이 기록 없이 이동시켜요(예: `ch-automation-daily` 의 `--redo 1-1-05..1-1-06`, `1-1-11..1-1-13`). 새 스텝 id 를 뒤에 더 붙여도 같은 방식으로 이어서 찍어요.
- 스크롤 영역: 문서 스크롤(`target: null`), 안쪽 스크롤 요소(`main`, `[class*="historyScroll"]` 처럼 **Shadow DOM 안의 요소도** 돼요), cross-origin iframe(Code 미리 보기, `frameLocator(...).locator('body')`) 모두 실제 Copilot 화면에서 확인했어요. Shadow DOM 안 요소는 페이지를 한 번 `about:blank` 로 갔다 와서 렌더가 끝난 뒤(`.count()` 로 확인) 잡으세요.
- **병렬 캡처**(같은 계정으로 두 챌린지를 동시에 찍을 때): 프로필과 디버그 포트를 따로 줘요 — `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-<이름>` + `HOL_CDP_PORT=9555`. 다른 캡처의 Edge 창·프로세스는 건드리지 마세요.
- **웹 Excel(`ch-copilot-excel-shortlist`, 이전 `ch-copilot-cowork-rfp`)**: 통합문서 주소로 **같은 탭**에서 이동하면 새 탭 없이 찍혀요(`rec.goto`). Copilot 앱에서 Excel 로 이어 가려면 앱 시작 관리자(`앱 등`) → Excel 이 **새 탭**으로 열리므로 `perform` 에서 `page` 이벤트를 받아 `rec.page` 를 새 탭으로 바꿔요(`followNewTab`). Excel 홈의 "다음으로 점프백" 카드는 **같은 계정이 가장 최근에 연 파일**을 보여줘서(병렬로 도는 다른 캡처가 연 파일일 수 있어요) 클릭 전에 카드 안의 파일 이름을 확인해요. Excel 은 `frames()` 의 `officeapps.live.com/x/`, Copilot 창은 `resources.office.net` iframe 이라 `page.frames().find(...)` 로 잡아요. 표시 언어는 계정의 Office 표시 언어를 따라가요(주소의 `ui=` 로는 안 바뀌어요). 통합문서 주소처럼 테넌트가 드러나는 값은 레포에 두지 않고 `out/event-workbook.local.json` 에서 읽어요. 이 iframe 안의 계정 이니셜은 DOM 으로 못 가리니 `node scripts/blur-frames.mjs <lab> <from>..<to> 1552,4,48,40` 로 이미지에서 가려요(1600x1000 프레임만). Copilot 이 만든 시트(캔버스)는 중첩 iframe(`loop.usercontent.microsoft/?preview=true`) 이고 스크롤 요소는 바깥 iframe 의 `#preview-pane` 이에요.
- **여러 번에 나눠 찍기(`HOL_RFP_PARTS`)**: `--resume` 은 **실패해서 남은(partial) 섹션**에만 써요. 이미 끝난 섹션에서 다음 파트를 이어 찍으려면 `--redo <첫 스텝>..<끝 스텝>` 을 써야 앞 스텝이 지워지지 않아요(파트를 `run` 만으로 다시 돌리면 그 섹션이 새로 시작돼요).
- **긴 채팅 스크롤 캡처 팁(Cowork)**: ① 채팅 영역의 위쪽 24px 가장자리 페이드(`mask-image`)와 "최신 항목으로 스크롤" 단추·"테이블 작업" 도구 모음이 이음새에 흐린 줄을 남겨요 → 캡처 중에만 `[role="region"]{mask-image:none !important}` 스타일을 넣고 `hide: [...]` 로 숨겨요(`ch-copilot-cowork-rfp.mjs` 의 `cleanScrollArea`). ② 프레임 맨 아래 약 10줄이 살짝 흐려서 `overlap: 220` 으로 겹침을 늘려요(뒤 프레임이 앞 프레임의 가장자리를 덮어써요). ③ 응답이 길어 6000px 를 넘으면 `range` 대신 승인 메시지 이후만 잡는 식으로 줄이되, reveal 은 이미지 맨 아래 기준으로 잡아요.
- 스크롤 재생 확인은 플레이어에 스크롤 지원이 있는 브랜치에서 `npm run lab-audit` / `npm run lab-review -- <lab>` 으로 해요(`img[data-pl="img"]` 는 베이스 프레임, `img[data-pl="scroll-img"]` 는 긴 이미지예요).

## 다시 캡처하기 (제품 UI 가 바뀌었을 때)

```powershell
cd tools/capture
npm run sample-data                                  # 샘플 데이터가 없으면
node capture.mjs login                               # 로그인이 풀렸으면 사용자가 다시 로그인
node capture.mjs run copilot-superapp                # 전체 (또는 --section 1-2)
node capture.mjs finalize copilot-superapp
cd ../..; npm run validate; npm run build-manifest
node tools/capture/capture.mjs close                 # 끝나면 Edge 종료
```

챌린지도 같은 방식이에요: `node capture.mjs run ch-workspace-doc` → `finalize ch-workspace-doc`. 일부 스텝만 다시 찍으려면 `--redo 1-1-05..1-1-09`.

### Copilot Studio 챌린지 (`ch-copilot-studio-agent`) 다시 찍기

`node capture.mjs run ch-copilot-studio-agent` 는 **새 에이전트를 만들어요**(실행할 때마다 테넌트에 에이전트가 1개씩 늘어요 — 삭제는 하지 않으니 끝나고 사용자가 정리). 재캡처 전에 준비할 것:

- **샘플 자료**: `npm run sample-data-mono` 가 바탕 화면 `핸즈온샘플\모노헬스밴드출시` 에 한국어 문서 3개(제품 사양·호환 정보·자주 묻는 질문, **가격 정보 없음**)를 만들어요. 이 폴더를 Microsoft 365 데모 테넌트의 SharePoint 통신 사이트(`모노헬스밴드출시`, 주소 `…/sites/monohealthband-launch`)의 문서 라이브러리에 올려 두세요(이미 있으면 생략). 가격 정보를 일부러 뺐기 때문에 에이전트가 가격 질문에는 답하지 않고 영업 담당자 연결을 안내해요.
- **연결용 에이전트**: 연결된 에이전트 단계에서 고르는 `모노 제품 인텔리전스 에이전트` 를 미리 만들어 **게시**해 두세요(지침: 제품 사양만 답하고 가격은 모른다고 답함).
- **환경 값(레포에 두지 않아요)**: `out/ch-copilot-studio-agent/ctx.json` 에 `{ "studioHome", "sharepointUrl", "cdxAccount", "corpPattern" }`(스크립트 맨 위 설명 참고; `corpPattern` 은 조직 계정 이름 정규식 — 그 글자가 화면에 보이면 캡처를 멈춰요). 시작 화면은 일반 홈이 아니라 **미리 보기 홈**(`copilotstudio.preview.microsoft.com/environments/<환경 ID>/home`, 큰 입력창으로 에이전트를 말로 만드는 화면)이에요.
- **계정 선택**: Studio·Teams·SharePoint 를 처음 열 때마다 Entra 계정 선택 화면이 떠요. 스크립트가 Microsoft 365 데모 테넌트 계정 타일만 눌러요(조직 계정 화면이 보이면 멈춰요). 로그인·MFA 는 사용자가 직접 해요.
- **Teams**: 게시 완료 창의 "Teams + Microsoft 365에서 보기" 링크는 새 탭 `teams.microsoft.com/dl/launcher` 로 열리는데 "웹 응용 프로그램을 대신 사용합니다" 에서 멈춰요. 그래서 같은 탭에서 `https://teams.cloud.microsoft/_#/l/app/?titleId=<링크의 titleId>` 로 이동해 앱 소개 창을 열어요. 방금 게시한 에이전트는 Teams 에서 답할 준비가 되는 데 몇 분 걸려서(바로 물으면 답이 오지 않았어요) 스크립트가 질문 전에 3분 가까이 기다려요.
- 되묻는 질문의 수와 문장은 AI 가 정해서 매번 달라요. 스크립트는 "SharePoint 사이트" 선택지를 찾아 고르고, 예상 밖의 추가 질문(Skip)·"유지" 확인 창은 기록 없이 넘겨요(그 사실을 최종 보고에 적으세요).
- **Teams 탭이 쌓이면** `connectOverCDP` 가 시간 초과로 실패할 수 있어요. 그럴 땐 `curl -X PUT "http://127.0.0.1:9333/json/new?about:blank"` 로 빈 탭을 열고 `curl http://127.0.0.1:9333/json/close/<탭 id>` 로 Teams 탭을 닫은 뒤 다시 실행하세요.

### Agent Builder 챌린지 (`ch-agent-builder-onboarding`) 다시 찍기

`ch-agent-builder-onboarding.mjs` 는 **파트(A~E)로 나눠** 찍어요: `HOL_ONB_PARTS=A`(만들기 시작) `B`(기술) `C`(지식·미리 보기) `D`(만들기·공유·아이콘·모니터·카탈로그 제출) `E`(신입 시점). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-99` 로 이어 찍어요(`HOL_ONB_STOP_BEFORE=<스텝 id>` 로 그 스텝 직전에 멈출 수 있어요). 실행할 때마다 테넌트에 **에이전트 1개**가 만들어지고, D 파트는 **연습용 직원 1명에게 공유(알림 메일 포함)** 하고 **조직 카탈로그에 제출**(관리자 승인 대기)해요 — 삭제·철회는 하지 않으니 끝나고 사용자가 정리하세요(에이전트 삭제는 에이전트 화면 ⋯ → 삭제).

- **샘플 자료**: `npm run sample-data-onboarding` 이 바탕 화면 `핸즈온샘플\별빛상사본사` 에 한국어 문서 2개(온보딩 지침·주간 업무 보고 양식, 모두 가상)를 만들어요. 테넌트에 SharePoint 통신 사이트 `별빛상사본사` 를 만들어 문서 라이브러리에 올리고, **사이트를 팔로우**하고 두 문서를 Word 웹에서 한 번씩 열어 두세요. 그래야 Agent Builder 의 콘텐츠 추가 창(사이트·파일 탭)에 바로 보여요(새 사이트는 검색 색인에 한참 안 올라올 수 있어요).
- **환경 값(레포에 두지 않아요)**: `out/ch-agent-builder-onboarding/ctx.json` 에 `{ "agentChatUrl": "<만든 에이전트의 /chat/agent/… 주소>" }`. 신입 시점(E)은 환영 메일(`[온보딩] …`, 에이전트 주소 링크 포함)을 **같은 계정에게** 보내 두고 받은편지함에서 열어요. 링크는 실제로는 새 탭이라 같은 탭에서 같은 주소로 이동해 찍어요.
- 공유 대상은 이 테넌트의 연습용 직원 계정이에요(스크립트의 `SHARE_NAME`). 이름·프로필·메일 주소는 가리지 않고 그대로 보여요.
- 부분 재촬영: `HOL_ONB_PARTS=A --redo 1-1-01..1-1-06`(새 초안 에이전트가 하나 더 생기니 끝나고 그 초안만 삭제), `HOL_ONB_PARTS=E --redo 1-1-36..1-1-41`(링크가 여는 소개 창까지 기록 없이 이동해요).
- 긴 답변(채팅 스크롤)을 이어 붙일 때는 채팅 맨 아래에 떠 있는 입력창이 이음새를 흔들어서, 캡처하는 동안만 `hide` 로 숨겨요.

### Agent 365 챌린지 (`ch-agent365-admin`) 다시 찍기

Microsoft 365 **관리 센터**(`admin.cloud.microsoft`)의 에이전트(= Agent 365) 화면을 **한국어 화면**으로 찍어요. 같은 계정으로 다른 챌린지와 동시에 찍을 때는 `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch9` + `HOL_CDP_PORT=9560` 을 써요. 같은 이름의 이미지는 브라우저가 최대 1시간 캐시하니, 다시 찍을 때마다 `HOL_FRAME_TAG=<새 글자>`(예: `ko`)로 이미지 이름을 바꿔요(`shots/1-1-ko001.png`). 같은 실행의 모든 파트·`--redo` 에 같은 값을 써요.

- **한국어 화면으로 바꾸는 법**: 관리 센터는 브라우저 언어(`--lang`, `?lang=`)나 My Account 의 "표시 언어"가 아니라 로그인한 계정의 Entra 속성 **`preferredLanguage`** 를 따라요. 이 값이 `en` 이면 `?lang=ko-KR`, `?culture=ko-KR` 도 안 먹고 영어로만 나와요. Graph Explorer(`developer.microsoft.com/graph/graph-explorer`)에서 그 계정으로 로그인해(권한은 본인 계정만의 `User.ReadWrite`, "조직을 대신해 동의"는 하지 않아요) `PATCH https://graph.microsoft.com/v1.0/me` 본문 `{"preferredLanguage": "ko-KR"}` 로 바꾸고, **새로 로그인**(관리 센터 쿠키를 지우고 계정 선택 화면에서 다시 고르기)하면 한국어로 나와요. 되돌리려면 같은 요청에 `"en"`. 이 계정의 원래 값은 `en` 이었어요.
- **로그인**: 이 PC 는 조직 계정으로 자동 로그인돼서 관리자 센터가 "권한이 있는 계정으로 전환하세요"만 보여 줘요. 캡처용 Edge 에서 `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?…&prompt=select_account` 로 계정 선택 화면을 열어 Microsoft 365 데모 테넌트 관리자 계정(`admin@…onmicrosoft.com`)을 고르고, 암호·MFA 는 **사용자가 직접** 해요. 조직 계정이 화면에 섞이는지는 `ctx.json` 의 `corpPattern` 으로 감지해 멈춰요(`out/ch-agent365-admin/ctx.json`, 레포에 두지 않아요).
- **파트로 나눠 찍어요**: `HOL_A365_PARTS=A`(메뉴 → 요청 상세) `B`(스토어에 게시 마법사) `C`(레지스트리·제3자·차단 창) `D`(에이전트 지도). 파트 전체(`ABCD`)를 한 번에 돌리는 게 가장 안전해요. 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-MM` 으로 이어 찍고, 앞 파트가 남긴 화면에서 바로 이어 찍을 때는 `HOL_A365_NOPREP=1`(C 는 `1-1-20`, D 는 `1-1-27` 에서 시작할 때만 기록 없는 이동을 해요; D 를 `1-1-33` 부터 다시 찍으려면 상세 창을 막 닫은 지도 화면에서 `HOL_A365_NOPREP=1` 로 이어 가거나, 지도 이어짐이 끊기지 않게 `1-1-27` 부터 다시 찍어요).
- **B 는 실제로 게시해요(되돌릴 수 없어요)**: 요청 탭에 승인 대기 건이 있어야 하므로 먼저 Agent Builder 로 `[에이전트365] 휴가 문의 도우미` 에이전트를 만들어 **조직 카탈로그에 제출**해 두세요(챌린지 7 의 제출 흐름과 같아요). 게시 대상은 테넌트 안의 연습용 그룹(`Operations Department`)뿐이고, 다른 사람이 낸 요청(예: 챌린지 7 의 `별빛 온보딩 도우미`)은 읽기만 해요. 한 번 게시되면 그 요청은 사라지니 B 를 다시 찍으려면 새 요청을 만들어 두세요.
- **차단 창은 열기만 해요**: 제3자 에이전트 상세의 `차단` → 창 → `취소`. 저장하지 않아요.
- **이 테넌트에는 Agent 365 사용 권한(체험)이 없어요**: `위험한 상태의 에이전트`·`관리되지 않는 에이전트` 카드, 보안 탭, 위험 열이 자물쇠로 잠겨 있거나 0이에요. 그래서 위험 에이전트 흐름은 뺐어요. 데이터를 꾸며 넣지 마세요.
- **마지막 클릭의 결과 화면**: 챌린지는 마지막 액션 뒤에 다음 화면이 없어서, 마지막 클릭의 결과를 `wait` 프레임(타이머)으로 보여 주면 스피너처럼 보이고 9초 뒤 저절로 넘어가요. 그래서 결과는 **다음 스텝의 첫 화면**으로 보여 줘요(챌린지 8 과 같은 방식): `1-1-35` 가 `View connections` 를 누르고, `1-1-36`(결과 화면에서 `보기에 맞추기`)·`1-1-37`(전체 연결 지도를 읽고 에이전트 탭 `X` 로 닫기)이 결과를 멈춘 화면으로 보여 줘요.
- **연결 보기는 연결이 있는 에이전트로**: 이 테넌트의 에이전트는 목록의 활성 사용자·총 세션 수가 전부 0이라서, 우리가 게시한 `[에이전트365] 휴가 문의 도우미` 의 연결 보기는 "활동을 찾을 수 없습니다"로 비어요. 그래서 `1-1-33~34` 에서 `보기에 맞추기` 로 전체 지도를 다시 보이게 한 뒤, 도구(SharePoint)·사용자가 선으로 이어진 Copilot Studio 에이전트 `모노 헬스밴드 고객 상담` 의 `View connections` 를 눌러요(읽기만 해요, 바꾸지 않아요). 상세 창을 닫으면 지도가 그 에이전트 쪽으로 확대돼 있어서 다른 원의 네모는 DOM 에도 없으니, 꼭 `보기에 맞추기` 를 먼저 눌러요. 연결 지도는 처음엔 왼쪽 필터 창·도구 줄에 일부가 가려져서 `보기에 맞추기` 를 한 번 더 눌러 전부 보이게 했어요.
- **선택자 주의**: 왼쪽 메뉴의 하위 항목은 `a[href="#/agents/overview|all|map"]`, 최상위 `에이전트` 는 `nav button`(텍스트에 `hasText: '에이전트'`)이에요. 화면 글자에 보이지 않는 방향 표식(U+200E)이 섞여 있어서 정확 일치(`getByText(…, { exact: true })`)가 안 맞을 때가 있어요. 탭 줄(`요청`)·라디오는 `force: true`, 지도의 에이전트 네모는 `perform` 으로 박스 중심을 마우스로 눌러요(로케이터 클릭은 시간 초과). 지도에서 상세 창을 닫으면 에이전트 카드도 함께 닫혀요. 에이전트 탭의 `X` 는 `span[role="button"][aria-label*="탭 닫기"]` 예요. 지도 메뉴(`Agent map`)와 카드 단추(`View details`·`View connections`)는 제품에서 아직 번역되지 않아 영어로 나와요.
- 라디오 단추(`특정 사용자/그룹`, 미리 설치 `없음`)는 DOM 상자가 그룹 전체만큼 넓어서 박스를 고정 좌표(`RADIO_BOX`)로 줘요.

### Copilot 홈 챌린지 (`ch-copilot-home-briefing`) 다시 찍기

홈에서 모델 고르기 → 고객 조사 요약을 붙여 채팅으로 Word 브리핑 만들기(편집·메모) → 기술 저장 → Cowork 에 문서 감시(되풀이 작업) 맡기기 → 프로젝트로 옮기기까지 31스텝이에요. **파트로 나눠** 찍어요: `HOL_HOME_PARTS=A`(홈·모델 1-6) `B`(브리핑·편집·메모 7-15) `C`(기술 16-19) `D`(Cowork·프로젝트 20-31). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-MM` 으로 이어 찍어요(각 파트의 "redo 준비" 블록이 필요한 화면까지 기록 없이 이동해요). 병렬 캡처용: `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch8 HOL_CDP_PORT=9559`.

- **샘플 자료**: `npm run sample-data-home` 이 바탕 화면 `핸즈온샘플\다온생활홈` 에 한국어 문서 2개(`[홈] 맑은숨 고객 조사 요약`·`[홈] 2026년 12월 사업 검토`, 모두 가상)를 만들어요. Microsoft 365 데모 테넌트 계정 **OneDrive "내 파일" 맨 위**에 올리고(브라우저 파일 선택으로 올릴 수 있어요), 프로젝트 `[홈] 맑은숨 출시` 를 하나 만들어 두세요. 파일은 `+ → 클라우드 파일 첨부`(채팅) / `클라우드 파일 및 폴더 첨부`(Cowork)의 웹 선택 창(`FilePicker.aspx` iframe)에서 고르니 OS 대화상자가 필요 없어요.
- **환경 값(레포에 두지 않아요)**: `out/ch-copilot-home-briefing/ctx.json` 에 `{ "corpPattern": "<조직 계정 이름·메일 정규식>" }`. 그 글자가 화면에 보이면 캡처를 멈춰요.
- **Word(채팅 옆)**: `wordeditorframe` iframe 안에서 role 로 잡아요(좌표 클릭은 불안정). 편집 모드는 연필 단추 → 목록의 "편집하기", 문서 안 글자는 해당 줄을 누른 뒤 `Control+End` 로 끝에 이어 써요. 메모(댓글) 창은 말풍선 "메모" 단추이고, Copilot 이 새로 만든 문서에는 메모가 없어서 "새로 만들기"로 직접 써요(Ctrl+Enter 로 올림).
- **기술 저장**: 기술 이름은 영어 소문자·숫자·하이픈이라 프롬프트에서 이름을 영어로 줘요. "자동으로 쓰도록 허용" 확인 창은 이 환경에서 안 나와요.
- **Cowork 되풀이 작업**: 채팅에 "계속 지켜봐 줘"를 하면 채팅 안에서 처리되고 "Cowork 로 보내기" 추천 카드는 안 떠서, 홈에서 Cowork 를 직접 골라요. 프롬프트에 주기(1시간마다)를 넣으면 되묻는 질문 없이 "되풀이 작업을 만드시겠습니까?" 카드(예약)가 떠요. **예약하면 실제로 매시간 도는 작업이 생기고 "지금 한 번 실행" 결과가 새 작업으로 남아요.**
- **정리(매 시험 실행 뒤)**: Cowork 작업은 **프로젝트 화면의 행 ⋯ → 삭제** 로 지워야 해요(왼쪽 목록의 ⋯ → 삭제는 "채팅 삭제"라 Cowork 작업이 남아요). 작업을 지우면 그 예약된 작업도 같이 사라져요. 프로젝트 화면의 목록은 열린 뒤에도 한참 비어 보일 수 있어서 스크립트가 목록이 채워질 때까지 기다려요. 기술은 플러그 인 → 추가됨 타일에 마우스를 올린 뒤 "추가 옵션 → 삭제"(바로 안 사라질 수 있어요 — 몇 분 뒤 다시 확인), 채팅은 왼쪽 목록 ⋯ → 삭제.
- 다른 점(데모 대비): 채팅 대화 ⋯ 메뉴에 "프로젝트로 이동"이 없고(Cowork 작업에만 있음) 감시 요청의 Cowork 추천 카드가 안 떠서 홈에서 Cowork 로 직접 시작하도록 바꿨어요. 자세한 이유는 `lab.json meta.capture.notes`.
- **마지막 클릭**: 마지막 스텝은 `1-1-31`(홈으로 돌아오기 — 왼쪽 위 Copilot 클릭)이에요. 플레이어는 마지막 클릭 다음에 바로 완료 화면으로 가서 클릭 뒤의 홈 화면은 보여 주지 않아요. 그래서 `1-1-31` 본문에 "누르면 홈 화면으로 돌아와요"를 적었고, 결과 스텝(`1-1-32`)이나 타이머 대기(`wait`) 프레임은 일부러 넣지 않았어요.

### Planner 한 주 챌린지 (`ch-planner-workweek` 월·화, `ch-planner-workweek-2` 수·목·금) 다시 찍기

두 스크립트는 **파트로 나눠** 찍어요: ① `HOL_PW_PARTS=A`(월) `B`(화 초안) `C`(초안 다듬기·저장) `D`(공유·고정) `E`(담당자 배정), ② `W`(수 따라잡기) `T`(목 Cowork 에 맡기기) `U`(결과·회의) `F`(금 보고서·Pages) `G`(대시보드·Teams 게시). 한 파트를 끝낸 뒤는 `--redo 1-1-NN..1-1-99` 로 이어 찍어요(`HOL_PW_STOP_BEFORE=<스텝 id>` 로 직전에 멈출 수 있어요). 전용 프로필·포트(`HOL_PROFILE_DIR`, `HOL_CDP_PORT`)로 다른 캡처와 따로 돌려요.

- **샘플 자료**: `npm run sample-data-planner` 가 바탕 화면 `핸즈온샘플\마이다온출시` 에 한국어 문서 3개(출시 브리프·베타 설문 결과·행사 기획 요약, 모두 가상)를 만들어요. 테넌트에는 Planner 계획 `마이다온 앱 출시 계획`(작업 약 30개, 일부는 마감이 지난 것, 담당자 = 나)과 문서·후속 메일·Teams 대화를 미리 만들어 두세요. 계획은 기존 팀(Operations Department)과 **공유**해야 작업에 파일을 첨부할 수 있어요.
- **환경 값(레포에 두지 않아요)**: `out/ch-planner-workweek/ctx.json` 의 `corpPattern`(조직 계정 정규식)을 두 스크립트가 같이 써요.
- **AI 답변은 매번 달라요**: Copilot/Planner Agent/Cowork 의 답과 도구 승인 카드(승인 횟수·모양)는 실행마다 달라요. 스크립트는 답이 깨졌는지(`assertNotGarbled`), 승인 카드가 떴는지를 감지해 처리하고, 이어 찍을 때는 `--redo` 로 해당 구간을 처음부터 다시 찍으세요(중간 스텝만 다시 찍으면 앞 화면과 이어지지 않아요).
- **다시 찍기 전에 되돌릴 것**: 수요일은 Planner Agent 홈의 `매주 평일의 제안된 작업` 예약을 삭제하고 Planner `내 작업 > 비공개 작업` 의 저장된 초안을 지워야 같은 초안이 나와요. 목요일은 작업 `출시 커뮤니케이션 전략 만들기` 를 미완료로 되돌리고 첨부된 pptx 를 제거하세요. 월·화는 실행마다 `Lisa Taylor에게 수정된 출시 브리프 받기` 작업이 하나씩 늘어요(중복 삭제).
- 메일·회의 초대·Teams 게시는 **이 테넌트 안의 가상 사용자·팀(Operations Department)** 에게만 가요. Teams 링크(`teams.microsoft.com/dl/launcher`)는 이 환경에서 멈춰서 챌린지에는 넣지 않았어요.
- 화면 확인 팁: 이미지 보기 도구가 같은 경로의 PNG 를 캐시하니 `out/overlay/<랩>/sheet-NN.png` 는 새 이름으로 복사해서 보세요.
- **설명 팝업·안내 글은 재촬영 없이 고쳐요**: 두 스크립트는 안내 글(`TEXT`)을 `export const stepTexts` 로 내보내서 `node capture.mjs finalize <랩>` 만으로 lab.json 에 다시 적용돼요. 앱·에이전트·기능이 처음 나오는 지점의 설명 팝업(`action.popup`)은 스크립트 위쪽의 `POPUP_*` 상수이고(`popup(제목, 한 줄 뜻풀이, 카드들)` 도우미), `TEXT` 의 스텝에 `actions: [{ popup: POPUP_… }]` 로 붙어요(팝업은 그 액션이 끝난 뒤 다음 화면이 뜬 다음에 열려요). 처음 보는 사람 기준이라 용어는 팝업·본문에서 한 줄 뜻풀이부터 쓰고, 영어 화면 이름은 그대로 적고 바로 옆에 쉬운 한국어 뜻을 붙여요. 섹션 제목·요약은 섹션 JSON 에 구워져 있어서 바꾸려면 `out/<랩>/sections/1-1.json` 을 고친 뒤 finalize 하세요.
- **마지막 클릭 뒤의 결과 화면**: 플레이어는 마지막 클릭의 `wait`(진행 중 화면) 다음에 바로 완료 화면으로 가서, 결과를 보이려면 결과를 읽는 마지막 스텝이 따로 있어야 해요. ch10 은 `1-1-39`(저장 직후 결과 문장을 눌러 확인), ch11 은 `1-1-50`(Cowork 채팅 맨 아래 게시·예약 안내를 스크롤로 읽기)이에요. ch10 의 저장 결과는 대화 기록에 남지 않아서 현재 `1-1-39` 는 저장 직후 raw 프레임(`1-1-101.png`)을 섹션 JSON 에 붙인 것이고(전체 재촬영하면 partE 가 라이브로 만들어요), ch11 `1-1-50` 은 `ctx.json` 의 `fridayTaskUrl`(금요일 Cowork 작업 주소)로 대화를 다시 열어 `--redo 1-1-50..1-1-50` 으로 찍을 수 있어요.

### 장비 예약 챌린지 (`ch-code-equipment-booking`) 다시 찍기

웹 Excel 에서 장비 예약 요청 4건이 겹치는지 줄마다 눌러 확인(수기, 01~15)한 뒤, Copilot Code 로 예약 앱을 만들고(16~29) **앱에서 열기**로 연 앱 주소(새 탭, `play.managedapps.cloud.microsoft`)에서 같은 4건을 넣어 봐요(30~40). 40스텝·62액션이에요. 전용 프로필·포트: `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch16` + `HOL_CDP_PORT=9561`.

- **샘플 자료**: `npm run sample-data-equipment` 가 바탕 화면 `핸즈온샘플\장비예약` 에 통합문서 `[장비예약] 장비 예약 현황.xlsx`(장비 3탭, 탭마다 예약 7줄, 열은 날짜·시작·종료·예약자이고 모두 텍스트 서식)와 파일 선택 창의 방해용 엑셀 2개를 만들어요. 통합문서를 Microsoft 365 데모 테넌트 계정 OneDrive 에 올리고(웹 Excel 홈의 "파일 업로드") 웹 주소를 `out/ch-code-equipment-booking/ctx.json` 의 `workbookUrl` 에 적어요(레포에 두지 않아요. `appUrl` 은 스크립트가 써요).
- **환경 값**: `out/privacy.json` 의 `names` 에 조직 계정 이름을 넣어 두세요(앱 새 탭에서 계정 선택 화면이 뜨면 조직 계정 줄을 blur 해요). `ctx.json` 의 `corpPattern`(조직 계정 이름·메일 정규식)이 계정 선택 화면 말고 다른 화면에 보이면 스크립트가 멈춰요.
- **한 번에 끝까지**(약 30분): `node capture.mjs run ch-code-equipment-booking`. 나눠 찍으려면 `HOL_EQ_STOP_BEFORE=<스텝 id>`(1-1-16 / 1-1-22 / 1-1-30)로 그 스텝 직전에 멈추고, 이어서 `--redo <그 스텝>..1-1-40` 으로 찍어요(그 사이 화면과 탭은 그대로 두세요). A(01~15)는 `--redo 1-1-01..1-1-15` 로 따로 다시 찍을 수 있어요(통합문서를 열고 9행 이후를 지운 뒤 시작해요). B~C(16~29)는 Code 세션을 새로 만들어야 해서 다시 찍으려면 전체를 새로 실행하세요. D(30~40)는 앱이 예약을 SharePoint 목록에 저장해서, 같은 앱으로 다시 찍으려면 먼저 김하늘·최유진 예약을 취소해야 해요(`--redo 1-1-30..1-1-40` 이 앱을 새로 고치고 시간표의 휴지통 단추로 취소해 보지만 이 부분은 아직 실제로 시험하지 않았어요. 안 되면 앱에서 직접 취소하세요).
- **Excel 은 고정 좌표**예요(격자가 canvas 라서요): 리본 펼침·100%·1600x1000 기준으로 행 n 의 위쪽은 `246 + 21×(n−1)`, 열 A~D 의 x 는 `42·154·234·314`(너비 `112·80·80·112`)예요. 값은 셀을 누르고 `F2` 로 편집한 뒤 입력하고 `Tab`/`Enter` 로 확정해요(한글도 돼요). 줄 확인은 행 머리글(x=33)을 눌러요. 탭을 바꾸면 시트의 스크롤 위치가 남으니, 초기화할 때 각 탭에서 `A1` 로 돌아가요.
- **Code 가 되묻는 카드**(순서·문구는 실행마다 달라질 수 있어요): `Yes, save to SharePoint` → `새 사이트 만들기` → `사이트 만들기` → `목록 만들기` → `Yes, add the sample data` → `항목 추가`. 프롬프트 끝의 "설명은 한국어로 해 줘."가 빠지면 마지막 보고가 영어로 나올 때가 있어요. 앱 생성은 카드마다 `wait` 프레임과 `until` 로 이어 가요(승인 뒤 최대 몇 분).
- **앱의 화면과 동작은 실행마다 달라요**: 첫 시험의 앱은 장비를 단추로 고르고 시간을 고르는 순간 빨간 경고가 떴고, 캡처한 앱은 장비·시작·종료가 선택 칸이고 `예약하기` 를 누를 때 "이미 예약됨" 카드가 떠요(앱은 엑셀의 첫 예약일 12월 9일로 열렸어요). D 의 선택자와 안내 글(`TEXT`)은 캡처한 앱에 맞춰 써요. 선택 칸은 `pickOption` 으로 "누르고 목록에서 고르기"를 한 동작으로 기록해요. 마지막 스텝(1-1-40)의 결론 글에는 동작 수·확인 횟수 같은 숫자 비교를 넣지 않아요(눈으로 확인 → 한 화면 시각화·겹침 차단 → 앱 하나로 모으기만 말해요).
- **앱 새 탭**: 처음 열 때 로그인 계정 선택 화면이 먼저 나올 수 있어요(이미 로그인된 세션이면 건너뛰고 SharePoint 연결 `허용` 창만 떠요. 캡처 때는 계정 선택이 안 떠서 그 스텝이 없어요). 앱 주소의 고유 번호는 레포 밖 `ctx.json` 에만 두고, `lab.json` 의 주소는 `play.managedapps.cloud.microsoft/apps/…` 로 일반화했어요.
- **실행할 때마다 테넌트에 남는 것**(삭제하지 않으니 끝나고 사용자가 정리하세요): Code 세션 1개, SharePoint 사이트 1개(이름 `App xxxxxx` 자동), 목록 1개(`reservations-xxxxxx`), 게시된 앱 1개(`장비 예약 관리`), 그 앱의 SharePoint 연결 허용, 목록 안의 예약(엑셀 21건 + D 가 넣은 김하늘·최유진). OneDrive 에는 `[장비예약] 장비 예약 현황.xlsx` 가 남아요.

### 공지 도식 챌린지 (`ch-agent-notice-image`) 다시 찍기

Agent Builder 로 "공지 글을 한 장의 도식 이미지로 만들어 주는 에이전트"를 만들고(01~10), 그 에이전트의 채팅에서 공지 글을 넣어 도식을 받고 고쳐 달라고 한 뒤(11~14), 팀에 공유하고(15~20), 도식을 크게 열어 PNG 로 저장하는(21~24) 24스텝·30액션이에요(30액션이라 150점·약 10분). 전용 프로필·포트: `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch18` + `HOL_CDP_PORT=9563`. **파트로 나눠** 찍어요: `HOL_NTC_PARTS=A`(01~10) `B`(11~14) `C`(15~20) `D`(21~24). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-MM` 으로 이어 찍어요(B 는 만든 에이전트의 채팅 화면까지, C·D 는 도식이 든 대화까지 기록 없이 이동해요. 이미 그 화면이면 `HOL_NTC_NOPREP=1`).

- **샘플 자료는 필요 없어요.** 공지 글(총무팀 연말 송년회, 2026-12-18 금요일, 참석 확인 마감 12-14 월요일 → 12-15 화요일로 변경)과 입력 문구는 스크립트 위쪽 상수(`NOTICE`·`AGENT_PROMPT`·`REVISE_PROMPT`)가 원본이에요. **요일이 틀린 날짜(예: 12-19 는 토요일)를 넣으면 에이전트가 되물어요** — 날짜를 바꿀 때는 요일을 꼭 확인하세요.
- **환경 값(레포에 두지 않아요)**: `out/ch-agent-notice-image/ctx.json` 에 `{ "corpPattern": "<조직 계정 이름·메일 정규식>" }`(그 글자가 화면에 보이면 캡처를 멈춰요). `agentUrl`(만든 에이전트의 채팅 주소)·`chatUrl`(도식이 든 대화 주소)은 스크립트가 써요.
- **Agent Builder 안의 `미리 보기`는 쓰지 않아요.** 거기서는 이미지 생성이 `Loading image` 에서 8분 넘게 멈췄어요(2번 재현). `만들기 → 채팅 시작` 으로 연 에이전트 채팅에서는 40~50초 안에 도식이 나와요. 처음 설명에 `되묻지 말고 바로 이미지 한 장을 만들어 줘`가 있어야 되묻는 질문 없이 바로 만들어요. 같은 공지로 3번 돌렸을 때 날짜·요일·장소·준비물·문의·시간표 글자는 모두 정확했고 디자인(색·배치·장식)만 달랐어요.
- **AI 가 정하는 것**: 에이전트 이름·설명·안내 문장·기술(스킬) 이름·추천 프롬프트는 매번 달라서 안내 글은 그 문장에 기대지 않아요. 이름은 `[공지에이전트] 공지 도식 메이커` 로 직접 바꿔 넣어요(`1-1-05`). 구성 창의 `지식` 칸(클라우드 파일·Outlook·Teams·웹 검색)은 기본이 켜져 있어서 4개를 꺼요(`1-1-08`, 스위치는 `input[role=switch]` 의 줄 이름 기준 선택자 `sourceSwitch`).
- **도식을 크게 여는 창**(이미지를 누르면 오른쪽에 열려요)은 `designer.svc.cloud.microsoft` iframe 이에요. `저장 및 복사`·`PNG`·`닫기` 단추가 모두 그 안에 있어서 `frameLocator('iframe[src*="designer"]')` 로 잡아요. `PNG` 를 누르면 실제로 파일이 내려받아져요(`Designer.png`). 챌린지의 **마지막 스텝(`1-1-24`)** 은 이 창에 완성된 도식 전체가 멈춘 채 보이고, 학습자가 읽은 뒤 `X` 를 한 번 눌러 끝나요(타이머·스피너 없음).
- **이전 시험이 남긴 같은 이름의 에이전트·대화**는 삭제하지 않고 화면에서만 가려요(`privacyFor`: 에이전트 목록 팝오버의 같은 이름 줄과 왼쪽 `최근 항목` 의 같은 제목 줄을 blur). 방금 만든 것은 위쪽에 있어서 남겨요. 이름·프로필·사이드바의 다른 항목은 가리지 않아요.
- **공유 대상은 이 테넌트의 직원 1명**(`SHARE_NAME`, 권한 `채팅 가능`, `알림 보내기` 선택 그대로)이고 공유 알림 메일이 나가요. 되돌리려면 에이전트 ⋯ → 에이전트 공유에서 권한을 거두세요.
- **실행할 때마다 테넌트에 남는 것**(삭제하지 않으니 끝나고 사용자가 정리하세요): 에이전트 1개(`[공지에이전트] 공지 도식 메이커`, 공유됨), Copilot 채팅 기록 1개(`2026년 연말 송년회 안내`), Agent Builder 가 자동으로 만든 기술 1개(이름은 AI 가 영어로 지어요, 에이전트에 포함).

### 경영 보고서 앱 챌린지 (`ch-code-business-report-app`) 다시 찍기

Cowork 에 OneDrive 의 SAP 월 마감 폴더(2026-01~2027-05, 월 폴더 17개)를 붙이고 보고서 앱을 만들어 달라고 해서(01~07) 승인 카드로 저장·게시를 허락하고(08~12), 마지막 보고를 스크롤해서 읽고(13~18) 앱을 새 탭에서 열어 SharePoint 데이터 접근을 허용한(19~20) 뒤 첫 실행 오류를 말로 고치고(21~24) 앱의 탭을 누르고 앱 홈의 내 앱 목록에서 게시된 앱을 확인하고(25~27), 다음 달(202706) 폴더를 올려(28~31) 같은 작업에 "앱 코드는 바꾸지 말고 데이터만 갱신"을 요청해(32~38) 6월 결과를 읽고 앱에서 확인하는(39~46) 46스텝·52액션이에요(150점·약 10분). 전용 프로필·포트: `HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch19` + `HOL_CDP_PORT=9562`. **파트로 나눠** 찍어요: `HOL_BR_PARTS=A`(01~07 폴더 붙이고 요청) `B`(08~27 승인·읽기·앱) `C`(28~31 다음 달 폴더 올리기) `D`(32~46 갱신). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-MM` 으로 이어 찍어요(각 파트의 redo 준비 블록이 필요한 탭·화면까지 기록 없이 이동해요). 모든 스텝의 안내 글은 스크립트의 `TEXT` 가 원본이라 글만 고칠 때는 `finalize` 만 다시 해요.

- **데이터는 레포에 두지 않아요.** 가상 건설회사 KR10 의 SAP 월마감 추출 파일(18개월, 월 폴더마다 19개)을 Microsoft 365 데모 테넌트 계정 OneDrive "내 파일"에 `[KR10앱] SAP 월마감` 폴더로 올려 두세요(2026-01~2027-05, 17개월). 마지막 달 폴더 `202706` 은 바탕 화면 `핸즈온샘플\KR10앱\202706` 에 두고(`202704`·`202705` 사본도 같이 — 폴더 선택 창의 방해 항목이에요) C 파트에서 실제 OS 폴더 선택 창으로 올려요. 앱 갱신 달을 202707 로 쓰는 원본 가이드와 달리 추출 파일에는 202707 이 없어서 파일에 있는 달로 맞췄어요.
- **환경 값(레포에 두지 않아요)**: `out/ch-code-business-report-app/ctx.json` 에 `{ "corpPattern": "<조직 계정 이름·메일 정규식>" }`(그 글자가 화면에 보이면 캡처를 멈춰요). `taskUrl`(Cowork 작업)·`driveUrl`(원천 폴더)·`appUrl`(게시된 앱)은 스크립트가 써요.
- **계정 선택 화면**: Edge 를 다시 띄우면(`node capture.mjs login`) 계정 선택 화면이 떠요. `MOD Administrator` 줄(Windows 에 연결된 계정)을 누르면 비밀번호 입력 없이 들어가요. 스크립트는 `chooseAccount` 로 같은 일을 해요.
- **프롬프트는 여러 줄이에요.** 입력칸에 한 글자씩 치면 줄머리 `- ` 가 글머리 기호로 바뀌어서, 입력 옵션 `paste: true`(복사해 붙여 넣는 것과 같은 붙여넣기 이벤트)를 써요. 줄을 직접 칠 때는 줄 사이를 `Shift+Enter` 로 이어요(`lib/recorder.mjs`).
- **Cowork 가 파일을 읽고 앱을 만드는 데 약 35분**, 6월 갱신에 약 6분 걸려요. 중간에 승인 카드가 차례로 떠요(폴더 만들기·파일 올리기·월 목록 바꿔 쓰기 등). 카드의 종류·횟수·순서는 AI 가 정해서 실행마다 달라요 — `approve*` 도우미가 "다음 승인 카드가 뜨거나 일이 끝날 때까지"(`untilNextStop`) 기다려요. 처음 열면 앱이 SharePoint 데이터를 못 불러오는 오류가 날 수 있고(이번 실행에서 났어요) 말로 고쳐 달라고 하면 돼요(21~24).
- **긴 채팅의 스크롤 캡처**: 마지막 보고가 길어 채팅이 6000px 를 넘으면 `range` 로 뒤쪽 구간만 이어 붙여요(`readJ`). 채팅은 끝까지 내릴 때 지연 로딩으로 높이가 자라서, 높이가 안정된 뒤에 범위를 정해야 해요(`스크롤 위치가 앞으로 가지 않아요` 오류의 원인이었어요). 디버그: `HOL_SCROLL_DEBUG=<폴더>` 면 프레임마다 목표·실제 위치를 로그로 남겨요.
- **Edge 가 직접 그리는 업로드 확인 말풍선**("이 사이트에 N개 파일을 업로드하시겠습니까?")은 웹 페이지가 아니라서 UI Automation 으로 `업로드` 단추를 찾고(`win.ps1 find-buttons`) 화면(OS) 캡처로 찍어요(`confirmUploadPrompt`). 폴더 선택 창으로 이동할 때는 `dialog-goto` 가 **실제 마우스**(위로 단추·목록 더블클릭)로 움직여요 — 키보드 입력은 다른 창이 포커스를 가져가면 엉뚱한 창에 들어가서 마지막 수단으로만 써요.
- **미리 보기 앱은 처음 열 때 개발 서버를 켜서 한참 걸려요**(`Starting dev server`, `앱 미리 보기를 로드하는 중…`). 42번 스텝이 대기 프레임(`wait`)으로 건너뛰고 앱이 6월 기준으로 그려질 때까지 기다려요(`untilPreviewLoaded`). 갱신 확인(43~46)은 이 미리 보기 안에서 해요.
- **앱이 게시되는 곳**: Cowork 의 앱 만들기(App Builder)로 만든 앱은 게시된 앱 왼쪽 위 **홈** 단추로 가는 앱 홈(`managedapps.cloud.microsoft`, "조직에서 관리하는 앱입니다")의 **내 앱** 목록에 `게시됨` 으로 나와요(26~27번 스텝). Copilot Studio 의 왼쪽 메뉴 **앱(미리 보기)** 목록에도 같은 앱이 `게시됨` 으로 나와요(환경 이름은 계정마다 달라요). 앱 주소는 `play.managedapps.cloud.microsoft` 예요. 화면에 `Managed Runtime` 글자가 직접 나오는 곳은 아직 못 찾았어요. 앱 홈은 처음 열 때 계정 선택 화면을 거칠 수 있어서 `after` 에서 `chooseAccount` 를 되풀이해요. 26번 스텝 준비에서 기준월을 5월로 맞춰요(앱은 열 때 가장 최근 월을 보여 줘서, 6월 갱신 뒤에 다시 찍으면 갱신 전 이야기와 어긋나요).
- **마지막 스텝(`1-1-46`)** 은 6월 기준으로 돌아온 보고서 앱이 멈춘 채 보이고, 학습자가 읽은 뒤 `② 연간 전망` 탭을 한 번 눌러 끝나요(타이머·스피너 없음). 표지(thumbnail)도 이 화면이에요.
- **가린 것**: 왼쪽 목록에 남은 이전 시험 작업 1건(`PRIVACY.maskNth`), 폴더 선택 창의 탐색 창·주소 표시줄(자동 blur). 데모 계정 이름·프로필 사진·파일 이름은 가리지 않아요.
- **실행할 때마다 테넌트에 남는 것**(삭제하지 않으니 끝나고 사용자가 정리하세요): Cowork 작업 1개(`SAP 월마감 기반 사업 실적·전망 앱 구축`), 게시된 앱 1개(`[KR10앱] 사업 실적·전망 보고서`)와 그 SharePoint 연결 허용, OneDrive 폴더 2개(`[KR10앱] SAP 월마감`, 처리 결과 `[KR10앱] 보고서` + `_engine`), 시험 앱 `[KR10앱] 시험 앱`.

### 기술 인증 결과 통보 앱 챌린지 (`ch-code-cert-result-app`) 다시 찍기

Copilot Code 에 짧은 요청 하나(화면·기능·데이터, 가상 회사 로고·이름까지)를 보내 앱을 만들고(01~03), 미리 보기에서 처리 현황 → 검수 → 메일 발송 → 결과 대시보드를 눌러 보고(04~10), 말로 한 줄 고쳐 달라고 요청한 뒤(11~15), 게시하고 앱 주소(새 탭)에서 고친 메일 문구가 그대로 있는지 보는(16~19) 19스텝·20액션이에요(동작 30개 미만이라 100점·약 5분). 전용 프로필·포트: 기존 `playwright-profile-ch19` + `HOL_CDP_PORT=9564`. **파트로 나눠** 찍어요: `HOL_CC_PARTS=A`(01~03 요청 보내고 앱 만들기) `B`(04~10 미리 보기 눌러 보기) `C`(11~15 말로 고치기) `D`(16~19 게시·앱 열기). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-MM` 으로 이어 찍어요(각 파트의 redo 준비 블록이 Code 세션을 다시 열고 캔버스·탭을 그 파트 시작 화면으로 맞춰요). 안내 글의 원본은 스크립트의 `TEXT` 라서 글만 고칠 때는 `finalize` 만 다시 해요.

- **샘플 자료는 필요 없어요.** 응시자 30명·사번·이름·회사 로고(보라색 육각형 안의 별)·메일 문구는 요청 문구(`BUILD_PROMPT`)를 보고 Copilot Code 가 직접 만들어요. 요청 문구에 로고·회사 이름(`Contoso`)을 직접 정해 줘야 실제 회사 이름이 화면에 안 나와요.
- **환경 값(레포에 두지 않아요)**: `out/ch-code-cert-result-app/ctx.json` 에 `{ "corpPattern": "<조직 계정·다른 테넌트 계정 이름 정규식>" }`. 그 글자나 참고로 삼은 실제 회사의 이름(스크립트의 `REF_RE`)이 화면에 보이면 캡처를 멈춰요. `sessionUrl`(만든 Code 세션)·`appUrl`(게시된 앱)은 스크립트가 써요. 프로필에 다른 테넌트 계정이 같이 로그인돼 있으면 계정 선택 화면에서 `admin@…` 줄(MOD Administrator)을 눌러 들어가고(`chooseAccount`), 계정 선택 화면은 프레임에 넣지 않아요.
- **Code 는 되묻지 않았어요**: 요청에 "저장 위치는 묻지 말고 앱 안에서만 처리"를 넣었더니 되묻는 질문·승인 카드 없이 약 9~10분 만에 앱이 나왔어요(승인 카드가 뜨면 장비 예약 챌린지의 도우미를 참고하세요). 후속 요청은 약 30초~1분, 게시는 몇 초~1분이에요. 앱의 처리 상태는 브라우저 저장소(`이 브라우저에 저장됨`)에만 남아서, 미리 보기를 다시 찍을 때는 `resetPreview` 가 저장소를 지우고 새로 고쳐요(`--redo` 의 B 파트 시작). 게시된 앱(새 탭)은 저장소가 따로라 처음 값으로 열려요.
- **안내 말풍선(툴팁)**: 캔버스 확장/복원·받아쓰기·닫기 단추를 누른 뒤 남는 말풍선은 `hideTooltips` 가 캡처 직전에 숨겨요(말풍선 글자 요소만 숨기고 단추는 건드리지 않아요 — 글자 요소를 줄 단위로 숨기는 `privacyExtra.hideTexts` 는 아이콘만 있는 머리글까지 숨겨서 쓰지 않아요). 다시 찍을 때는 `HOL_FRAME_TAG` 로 프레임 이름을 바꾸세요.
- **마지막 스텝(`1-1-19`)** 은 게시된 앱(새 탭)에서 고친 불합격 메일이 멈춘 채 보이고, 학습자가 읽은 뒤 `④ 결과 대시보드` 탭을 한 번 눌러 끝나요(타이머·스피너 없음). 표지(thumbnail)도 이 화면이에요.
- **실제 회사 이름 점검**: `tests/build/ch-code-cert-result-app-copy.test.mjs` 가 lab.json(meta 포함)·캡처 스크립트·랩 폴더 글에 참고로 삼은 회사의 이름·약칭이 없는지 보고, 제작자 시점 표현·입력 기대값=복사 블록·마지막 스텝을 점검해요. 이 이름들은 레포 어디에도 글자로 두지 않아요(점검 정규식도 조각을 이어 만들어요).
- **실행할 때마다 테넌트에 남는 것**(삭제하지 않으니 끝나고 사용자가 정리하세요): Code 세션 1개와 게시된 앱 1개(`[기술인증앱] 기술 인증 결과 통보`, 이름 앞 접두어로 찾아요).

## 문제 해결

- **조직 계정(SSO)으로 열렸어요**: 이 PC 는 Windows 에 연결된 계정이라 캡처용 Edge 도 먼저 조직 계정으로 로그인돼요(로그아웃·쿠키 삭제·직접 만든 로그인 주소로는 바뀌지 않아요). Copilot 왼쪽 아래 **계정 단추 → "MOD Administrator, admin@…(으)로" 항목**을 누르면 Microsoft 365 데모 테넌트 계정으로 전환돼요(`?login_hint=` 로 다시 열려요). 전환 뒤에도 조직 계정이 보이는 동안에는 절대 캡처하지 마세요. (이미 찍었다면 그 파일을 지우세요.) 확인은 화면 글자에 조직 계정 이름이 없고 이 Microsoft 365 데모 테넌트의 항목만 보이는지로 해요.
- `page.screenshot` 이 멈춰요 → 창이 최소화/가려졌을 수 있어요. 도구가 `--disable-backgrounding-occluded-windows` 등을 쓰지만, 창을 최소화하지 마세요. 필요하면 `node capture.mjs close` 후 다시 실행.
- "같은 프로필의 Edge 가 이미 열려 있다" → 캡처용 Edge 가 종료되는 중일 수 있어요. 잠시 후 재시도하거나 `close`.
- 창 크기 보정 오류 → `node capture.mjs calibrate` 로 확인. 다른 해상도/배율의 PC 에서는 `lib/config.mjs` 의 `VIEWPORT` 가 화면에 들어가야 해요.
- 환경변수: `HOL_PROFILE_DIR`(프로필 위치), `HOL_CDP_PORT`(기본 9333), `HOL_START_URL`, `HOL_EDGE_PATH`, `HOL_VIEWPORT`(예: `1440x900`, 기본 `1600x1000`).
- 확장 프로그램(정책으로 설치되는 것 포함)은 CDP 연결을 느리게 해서 캡처용 Edge 에서는 꺼 둬요(`--disable-extensions`).
