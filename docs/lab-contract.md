# 랩 계약 (Lab Contract)

주제 하나 = `labs/<id>/` 폴더 하나. 플레이어는 **하나**(`/lab/`), 데이터만 주제별로 다릅니다.

```
labs/
  index.json              # 자동 생성 (npm run build-manifest) — 직접 수정 금지
  <id>/
    lab.json              # 이 문서의 계약
    shots/*.png           # 실제로 캡처한 화면 (모든 이미지 크기 = lab.viewport)
```

- JSON Schema: [`schema/lab.schema.json`](../schema/lab.schema.json) (`lab.json` 맨 위에 `"$schema": "../../schema/lab.schema.json"` 를 넣으면 에디터가 검증해 줍니다)
- 검증: `npm run validate` (스키마 + 이미지 존재/크기 + box 범위 + id 유일성 + 챌린지/스크롤 규칙)
- 목록 생성: `npm run build-manifest` → `labs/index.json`
- 작동하는 예시: [`labs/_example/lab.json`](../labs/_example/lab.json)
- 포인트가 걸린 **챌린지**(`kind: "challenge"`)와 **스크롤 영역 캡처**(`scroll`)는 아래 각 절 — 기획/흐름은 [`challenges.md`](challenges.md), 서버 계약은 [`api-contract.md`](api-contract.md) "계정 · 챌린지"

## 구조 한눈에

```
lab ─ viewport {w,h}
    └ sections[]  id "1-1", title, summary, estMinutes, intro?
        ├ intro?    title, lead?, blocks[], startLabel?     (섹션 시작 설명 화면)
        └ steps[]   id, title, url, body[], actions[]
            └ actions[]  kind: click | input | filepick | folderpick | scroll
```

| 필드 | 설명 |
| --- | --- |
| `lab.id` | 폴더명과 동일. `_` 로 시작하면 예시/내부용 |
| `lab.version` | semver. 스텝/액션 구조를 바꾸면 minor 이상 올림 |
| `lab.status` | `example` \| `draft` \| `published`(기본) |
| `lab.kind` | `lab`(기본) \| `challenge` — [챌린지](#챌린지-kind-challenge) |
| `lab.points` · `lab.estMinutes` · `lab.order` · `lab.category` · `lab.tags` · `lab.summary` · `lab.prerequisites` | 챌린지/허브용 메타 — [챌린지](#챌린지-kind-challenge) |
| `lab.viewport` | **모든 캡처 이미지의 픽셀 크기.** 모든 `box` 는 이 좌표계(좌상단 원점, 캡처 픽셀). 단, `scroll` 이 있는 액션의 `box`/`reveal` 은 스크롤 이미지의 콘텐츠 좌표 ([스크롤 캡처](#스크롤-캡처-scroll-kind-scroll)) |
| `section.id` | `1-1` 형태. 강사 게이트·진도 서버 키로 쓰임. lab 안에서 유일 |
| `section.intro` | 선택. 섹션 시작 설명 화면 (아래 "섹션 소개"). **진행도/서버 계산에 들어가지 않아요** |
| `step.id` | lab 전체에서 유일 (예: `1-1-03`) |
| `step.url` | 브라우저 프레임 주소창에 보여 줄 문자열 (실제 이동 아님) |
| `step.body[]` | 화면 옆 해설 블록 (아래) |
| `step.actions[]` | **순서대로 전부 수행해야** 다음 스텝. 최소 1개 |

### body 블록

`step.body[]` 와 `section.intro.blocks[]` 에서 쓰는 블록이에요. (`copy` 만 스텝 안에서만 — 입력 판정과 짝이라서요.)

| `t` | 필드 | 렌더 |
| --- | --- | --- |
| `p` | `html` | 문단 |
| `ul` | `items[]` (html) | 불릿 목록 |
| `note` | `tone: info\|warn\|tip`, `html` | `.hl-note` |
| `copy` | `label`, `text` | `.hl-copy` (복사 버튼 + 입력해야 할 문장) — 스텝 전용 |
| `compare` | `title?`, `columns[2..3]`, `note?` | **비교 카드** (아래) |
| `cards` | `title?`, `items[1..6]` | **아이콘 카드** (아래) |
| `flow` | `title?`, `items[2..5]` | **흐름 도식** (아래) |

`html` 은 `assets/js/shared/dom.js` 의 `sanitizeHtml()` 로 걸러서 렌더하세요. (허용: `b strong i em u s code kbd br mark span`, 안전한 `a`) 아래 새 블록의 **모든 글자 필드도 같은 방식으로 걸러서** 렌더해요. 이모지는 쓰지 말고 `icon` 을 쓰세요(`npm run validate` 가 막아요).

#### `compare` — 둘(셋) 중 무엇이 다른지 한눈에

```json
{ "t": "compare", "title": "채팅과 Cowork, 뭐가 달라요?",
  "columns": [
    { "label": "채팅", "tag": "대화로 묻기", "icon": "chat", "picked": true,
      "points": ["질문하면 바로 답해 줘요", "내 파일을 올려 두고 물어봐요"], "bestFor": "궁금한 걸 빠르게 확인할 때" },
    { "label": "Cowork", "tag": "일을 맡기기", "icon": "layers",
      "points": ["여러 단계 일을 알아서 진행해요", "끝나면 결과를 알려 줘요"], "bestFor": "반복되는 일을 통째로 맡길 때" }
  ],
  "note": "이 실습에서는 <b>채팅</b>을 써요." }
```

| 필드 | 한도 | 설명 |
| --- | --- | --- |
| `columns[].label` | ≤30 | 열 제목 |
| `columns[].tag` | ≤24 | 제목 위 작은 글자 (선택) |
| `columns[].icon` | 아이콘 이름 | 선택 |
| `columns[].points[]` | 1~6개, 각 ≤90 | 특징 (짧게, 한 줄) |
| `columns[].bestFor` | ≤90 | "이럴 때 좋아요" 한 줄 (선택) |
| `columns[].picked` | boolean | **이 실습에서 쓰는 쪽** — 글자 배지 "이 실습에서 사용" + 체크 아이콘 + 강조 테두리(색에만 의존 안 함). 한 블록에 최대 1개 |
| `note` | ≤160 | 표 아래 한 줄 (선택) |

넓은 화면에서는 열이 나란히, 좁은 화면(≤560px)에서는 **세로로 쌓여요**(카드는 절대 화면 밖으로 나가지 않아요).

> 가이드(300~360px) 같은 좁은 칸에서는 카드가 촘촘해지고, 블록 제목 옆에 **`크게 보기`** 버튼이 생겨요(태블릿/데스크톱의 좁은 가이드에서만, 폰 제외) — 같은 블록을 큰 대화상자에서 나란히 보여 줘요. 작성자가 할 일은 없어요. 그래도 **스텝 본문에 비교/카드/도식을 넣을 때는 짧게**(열당 3줄 이하) 써 주세요. 길수록 가이드가 길어져요.

#### `cards` — 개념 설명 카드 1~6장

`{ "t": "cards", "title": "프로젝트는 이런 거예요", "items": [{ "icon": "folder", "title": "자료를 한곳에", "text": "..." }] }` — `title` ≤30, `text` ≤110, `icon` 선택. 넓은 화면 2~3열, 좁은 화면 1열.

#### `flow` — 가로 흐름 도식 2~5칸

`{ "t": "flow", "title": "앱은 이렇게 돌아가요", "items": [{ "icon": "users", "title": "나", "text": "말로 요청해요" }, { "icon": "code", "title": "Copilot", "text": "앱을 만들어요" }, ...] }` — `title` ≤24, `text` ≤60. 칸 사이에 화살표, 좁은 화면에서는 세로 흐름(화살표가 아래로).

> 작성 원칙(수강생은 개발을 모르는 분들이에요): **한 화면 한 메시지**, 한 줄 ≤ 한두 문장, 전문 용어는 풀어서, 문장은 해요체, 이모지·긴 표 금지.

### 섹션 소개 (`section.intro`)

학습자가 섹션에 **처음 들어갈 때**(수업 모드에서는 강사가 게이트를 연 뒤) 첫 스텝 **앞에** 큰 설명 화면을 한 번 보여 줘요.

```json
"intro": { "title": "이 섹션에서는 프로젝트를 써 봐요", "lead": "자료와 규칙을 한곳에 모아 두는 작업 공간이에요.",
           "blocks": [ { "t": "cards", "items": [ ... ] } ], "startLabel": "프로젝트 시작하기" }
```

- `title` ≤60 · `lead` ≤140 · `blocks` 1~6개 · `startLabel` ≤20(기본 "시작하기").
- 화면 구성: 큰 제목 → 한 줄 요약 → 시각 블록 → 하단 큰 **시작하기** 버튼. 토스풍 둥근 카드, 라이트/다크, 390px 에서도 안 삐져나와요.
- **클라이언트 전용**이에요. "시작하기"는 서버 액션/진행도에 들어가지 않고, 서버가 아는 구조(섹션/스텝/액션 수)·매니페스트도 그대로예요. 새로고침했을 때 섹션 첫 액션이라면 소개가 다시 보일 수 있어요(진행 중이면 보이지 않아요).
- 학습자는 목차의 "섹션 소개 다시 보기"나 "이전 단계"로 다시 볼 수 있어요(읽기 전용).

### action

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `kind` | ✓ | `click` \| `input` \| `filepick` \| `folderpick` \| `scroll` (스크롤해서 보이게 하기 — [스크롤 캡처](#스크롤-캡처-scroll-kind-scroll)) |
| `img` | ✓ | 이 액션을 수행하는 **실제 캡처 화면** (`shots/xxx.png`). file/folderpick 은 **실제 OS 대화상자 캡처**. `scroll` 이 있으면 스크롤 창 바깥의 고정 프레임 |
| `box` | ✓ (`scroll` 종류 제외) | `[x,y,w,h]` 캡처 픽셀. click: 눌러야 할 영역 · input: 입력칸 · pick: 대화상자의 대상 항목 행. **`scroll` 이 있는 click 은 스크롤 이미지의 콘텐츠 좌표**, `kind: "scroll"` 은 `box` 를 쓰지 않아요 |
| `label` | ✓ | 핫스팟 이름 (접근성/툴팁). 스크롤 영역(`role="region"`)의 `aria-label` 로도 써요 |
| `hint` | ✓ | **힌트 버튼을 눌러야만** 보이는 안내. 대신 수행해 주지 않음 |
| `id` |  | 생략하면 `<stepId>.<index+1>`. lab 안에서 유일 |
| `value` |  | `input` 전용. 기대 입력 텍스트 (생략 시 비어 있지 않은 아무 텍스트) |
| `match` |  | `input` 전용. `exact` \| `contains` \| `normalized`(기본: NFC·앞뒤 공백 제거·공백 1칸·대소문자 무시) |
| `wait` |  | `{img, ms, label?}` 액션 성공 직후, 다음 화면 전에 보여 줄 생성/로딩 프레임 (클릭 불가) |
| `popup` |  | `{title, lead?, blocks[1..4], confirmLabel?}` 액션 성공 **직후 화면 위에 알림 카드로** 띄우는 설명 (아래) |
| `scroll` | `kind: scroll` 필수 | `{box, img, contentHeight, startAt?}` 이 액션 화면 안의 스크롤 영역. `click` 에서만 선택, `input`/`filepick`/`folderpick` 에서는 불가 |
| `reveal` | `kind: scroll` 필수 | 스크롤 이미지의 콘텐츠 좌표 `[x,y,w,h]` — 창 안에 완전히 보이면 성공 |
| `tolerancePx` |  | `kind: scroll` 전용, 0~64. `reveal` 이 창 위/아래로 이만큼 잘려도 성공 (기본 0) |
| `choices` | pick 필수 | 아래 |

**액션 직후 팝업 (`popup`)** — "이 버튼을 누르는 순간 설명이 떠야 할 때"(예: 채팅 vs Cowork 선택) 가이드 옆에 길게 두지 말고 팝업으로 보여 줘요.

```jsonc
{ "kind": "click", "label": "채팅 모드", ...,
  "popup": { "title": "채팅과 Cowork, 뭐가 달라요?", "lead": "...", "confirmLabel": "알겠어요",
             "blocks": [ { "t": "compare", "columns": [ ... ] } ] } }
```

| 필드 | 한도 | 설명 |
| --- | --- | --- |
| `title` | ≤60 | 큰 제목 |
| `lead` | ≤140 | 제목 아래 한 줄 (html 일부 허용) |
| `blocks` | 1~4개 | `p` · `ul` · `note` · `compare` · `cards` · `flow` (**`copy` 금지** — 팝업에서는 입력을 따라 하지 않아요). 이모지 금지, 모든 글자는 `sanitizeHtml` 통과 |
| `confirmLabel` | ≤20 | 하단 큰 버튼. 기본 "알겠어요" |

- **클라이언트 전용**: 서버 액션/진행도/오답/힌트/매니페스트에 영향이 없어요. 수업 모드에서는 **서버가 그 액션을 받아들인 직후**(`wait` 프레임이 있으면 그 뒤) 떠요.
- **닫아야 다음으로**: 버튼 · Enter · Esc · 배경 클릭으로 닫아요. 떠 있는 동안 캡처 화면은 눌리지 않아요(건너뛰기 수단이 아니라 보조 설명이에요). 모달(`role="dialog"` `aria-modal`, 포커스 가둠)이고, 폰(≤900px)에서는 바닥 시트로 떠요.
- **자동으로는 그 액션을 방금 끝냈을 때만** 떠요. 새로고침/복귀/복습(읽기 전용) 중에는 안 떠요. 가이드에 **`설명 다시 보기`** 버튼(이미 끝낸 액션만)이 생겨서 언제든 다시 열 수 있어요(복습 중에도, 가이드를 접었을 땐 프레임 막대에).
- 팝업이 있는 스텝의 `body` 에는 "○○를 고르면 설명이 나와요" 같은 **짧은 한 줄**만 두세요.

**filepick / folderpick (`choices`)** — 대화상자를 흉내 내지 않고 실제 캡처 위에서 진행합니다.

1. `img` 위의 `box`(대상 행)를 누르면 → `choices.selectedImg`(선택된 모습 캡처, 생략 시 `img`)로 교체
2. `selectedImg` 위의 `choices.confirm.box`("열기"/"폴더 선택")를 누르면 액션 성공
3. `choices.decoys[].box`(다른 항목)를 누르면 **miss** (오답 횟수 +1)
4. `choices.target` 은 안내/검증용 텍스트(파일명 또는 폴더 경로)

> 한 액션 = 서버에 한 번의 `action` 이벤트. 위 1~2는 클라이언트 안에서만 처리합니다.

## 스크롤 캡처 (`scroll`, kind `scroll`)

캡처한 **화면 안의 한 영역만 스크롤되는 장면**(긴 페이지 · 긴 채팅 · 긴 목록)을 다뤄요. 영역 밖은 그대로 고정된 캡처 프레임이고, 영역 안은 **그 영역 전체 내용을 이어 붙인 긴 PNG** 를 플레이어가 안쪽 스크롤러로 보여 줘요. 스크롤 위치는 서버와 무관한 클라이언트 상태예요.

```jsonc
// 1) "스크롤해서 보이게 하기" — kind: scroll (서버에서는 평범한 액션 1개)
{ "kind": "scroll", "img": "shots/1-2-03.png",                       // 고정 프레임 (viewport 크기)
  "label": "긴 답변", "hint": "아래로 내려서 표가 보이게 해요.",
  "scroll": { "box": [240, 120, 800, 480], "img": "shots/1-2-03-scroll.png", "contentHeight": 2400 },
  "reveal": [120, 1980, 680, 120], "tolerancePx": 8 }                // 콘텐츠 좌표

// 2) 스크롤 영역 안의 버튼 누르기 — click + scroll (box 는 콘텐츠 좌표)
{ "kind": "click", "img": "shots/1-2-03.png", "box": [300, 2010, 200, 60], "label": "복사 버튼", "hint": "…",
  "scroll": { "box": [240, 120, 800, 480], "img": "shots/1-2-03-scroll.png", "contentHeight": 2400 } }
```

### 데이터 모델 — `scroll` 영역

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `box` | ✓ | `[x,y,w,h]` **정수**, **viewport 좌표**의 스크롤 창. viewport 안, `w`,`h` ≥ 64 |
| `img` | ✓ | 영역 전체 내용의 긴 **PNG** (`shots/…png`). **너비 == `box` 너비, 높이 == `contentHeight`**. 같은 영역을 쓰는 여러 액션이 파일 하나를 공유해도 돼요 |
| `contentHeight` | ✓ | `img` 높이(px). `box` 높이 이상, **≤ 6000** |
| `startAt` |  | 처음 보이는 스크롤 위치(px, 콘텐츠 위에서부터). 기본 0, `0 ≤ startAt ≤ contentHeight − box.h` |
| `meta` |  | 캡처 도구가 남기는 자유 메타데이터 (플레이어는 무시) |

- 세로 스크롤만 지원해요(가로 스크롤 없음). 액션당 스크롤 영역은 **최대 1개**.
- 액션의 `img` 는 평소처럼 viewport 크기의 캡처 프레임이에요. 창 안쪽 픽셀은 스크롤 이미지로 덮이므로 무엇이 있어도 상관없지만, **창 바깥은 사용자가 보게 될 실제 화면**이어야 해요.

### 좌표 규칙 (결정: 콘텐츠 좌표)

> **같은 액션에 `scroll` 이 있으면 그 액션의 `box`(click) 와 `reveal`(scroll) 은 `scroll.img` 의 콘텐츠 좌표**(좌상단 원점, 픽셀: `0 ≤ x`, `x+w ≤ box.w`, `y+h ≤ contentHeight`)예요. `scroll` 이 없으면 지금까지처럼 viewport 좌표예요.

왜 별도의 `space` 플래그가 아닌가요? ① 스크롤해도 대상의 좌표가 변하지 않아서 캡처/검증이 단순하고 ② 플레이어는 핫스팟을 스크롤러 **안에** `콘텐츠 크기 대비 %` 로 그리면 브라우저가 알아서 같이 스크롤하며 ③ 좌표계를 고르는 플래그는 한 액션 안에 두 좌표계가 섞이는 실수를 부르기 때문이에요. 한 규칙만 외우면 돼요: **스크롤이 있으면 콘텐츠 좌표.**

### 새 액션 종류 `scroll` — "이 영역이 보일 때까지 스크롤"

- 필수: `scroll`, `reveal`(콘텐츠 좌표), `label`, `hint`, `img`. **`box`·`value`·`match`·`choices` 는 쓰지 않아요.** 선택: `tolerancePx`(0~64, 기본 0), `wait`, `popup`, `id`.
- **성공 조건**: 스크롤 위치 `top` 에서 `reveal.y ≥ top − tol` **그리고** `reveal.y + reveal.h ≤ top + box.h + tol` (가로는 항상 만족 — 이미지 너비 == 창 너비) 이고, 그 위치가 **150ms 이상 멈춰 있을 때**(관성이 끝난 시점; 스쳐 지나가기만 해서는 성공하지 않아요). 키보드로 한 칸씩 이동한 경우는 즉시 멈춘 것으로 봐요.
- 서버에서는 **일반 액션과 똑같이 `action` 이벤트 1개**예요. 매니페스트의 `actionCount`/`totals.actions` 에도 1개로 들어가요. 서버 계약 변경 없음.
- 검증기가 거부해요: `reveal` 이 콘텐츠 밖 · `reveal.h` > 창 높이(한 번에 다 보일 수 없음) · **시작 위치(`startAt`, 승계 위치 제외)에서 이미 다 보이는 `reveal`**(스크롤 없이 끝나는 액션) · `contentHeight ≤ box.h`.

### 클릭 + 스크롤 (`kind: "click"` + `scroll`)

- 핫스팟은 스크롤러 안에 콘텐츠 좌표 `%` 로 배치돼서 내용과 함께 움직여요.
- **창 안에 보이는 부분만 눌려요.** 대상이 일부만 보이면 보이는 부분만 정답이에요.
- **화면 밖(스크롤해야 보이는) 대상은 눌리지 않아요.** 오답 2번(자동 힌트 시점)이 되면 창 가장자리에 **"아래로/위로 스크롤" 화살표**(대상이 있는 방향)를 보여 줘요. **자동으로 스크롤해 주는 일은 절대 없어요**(대신 해주기 금지 규칙).
- 오답: 창 안의 다른 곳 클릭 → `miss`(`reason: "outside"`, `x`,`y` 는 콘텐츠 좌표 + `space: "content"`), 창 밖 고정 프레임 클릭 → `miss`(viewport 좌표). 모두 **클라이언트가 서버에 `miss` 이벤트 1개**를 보내는 것으로 끝이에요.
- `kind: "scroll"` 에서는 **창 안의 조작**(휠·터치·스크롤바·키보드·탭)은 절대 `miss` 가 아니고, 창 **밖**(고정 프레임) 클릭만 `miss` 예요.

### 플레이어 계약 (assets/player 구현)

| 항목 | 규칙 |
| --- | --- |
| 렌더 | 스크롤이 있는 액션이 활성이면 base `img` 위에 `scroll.box`(viewport 대비 %) 위치로 안쪽 스크롤러를 올리고, 그 안에 `scroll.img`(너비 100%)를 둬요. 창 밖은 base 프레임 그대로. 오버레이/핫스팟 좌표는 **콘텐츠 크기 대비 %** |
| 크기 조절 | 스테이지가 스케일되면 스크롤 영역도 같은 비율로 같이 스케일(퍼센트 배치) — 폰, 가이드 접기/전체화면, 리사이즈에서도 동작해야 해요. 리사이즈 시에는 `scrollTop / 콘텐츠 높이` 비율로 위치를 보존해요 |
| 입력 | 마우스 휠 · 터치(세로 제스처는 영역, 가로는 페이지 — `touch-action: pan-y`) · 스크롤바 · 키보드(스크롤러에 포커스: ↑ ↓ PageUp PageDown Home End Space·Shift+Space). 관성 OK. **영역 안에서만** 스크롤하고 끝에 닿아도 바깥 페이지로 번지지 않아요(`overscroll-behavior: contain`) |
| 위치 보존 | 위치는 **(스텝, `scroll.img`, `scroll.box`)** 로 식별되는 영역 단위로 **그 스텝이 활성인 동안** 유지해요. 같은 스텝에서 같은 영역을 쓰는 다음 액션(예: `scroll` 액션 뒤의 `click`)은 위치를 **승계**하고, 영역이 다르거나 스텝이 바뀌면 `startAt`(기본 0)에서 시작해요. 새로고침/복귀에서도 `startAt`. **서버로 보내지 않고** `onPersist`/로컬 진도에도 넣지 않아요 |
| 복습(읽기 전용) | 스크롤은 허용(읽기), 핫스팟/성공 판정은 없음, `startAt` 에서 시작. 서버 이벤트 없음 |
| 팝업·소개·`wait` | 영향 없음. 팝업(모달)이 떠 있는 동안 스크롤러는 비활성(`inert`), 섹션 소개 화면에는 스크롤러가 없고, 액션 성공 뒤 `wait` 프레임이 보이는 동안 스크롤러는 숨겨요 |
| 접근성 | 스크롤러는 `role="region"` · `aria-label` = 액션 `label` · `tabindex="0"` + 눈에 띄는 포커스 링. `scroll.img` 는 장식(`alt=""`) — 의미는 라벨과 가이드 본문이 전달. 방향 화살표는 `aria-hidden` + 같은 뜻의 텍스트가 가이드/힌트에 있어요 |
| 움직임 줄이기 | `prefers-reduced-motion: reduce` 이면 부드러운 스크롤/화살표 깜빡임 없음(`scroll-behavior: auto`). 자동 스크롤은 어떤 경우에도 없어요 |
| 로딩/메모리 | 스텝에 들어갈 때 활성 스텝의 `scroll.img` 만 `decode()` 해서 보여 주고(실패 시 재시도), 다른 스텝의 긴 이미지는 해제할 수 있어요. 이미지당 픽셀 ≤ 12,000,000(검증기 한도) |
| 서버/집계 | 변화 없음. 스크롤 이벤트는 서버로 가지 않고, 성공 시점에 일반 `action` 1개만 가요(직렬 큐 규칙 동일) |

### 검증기 규칙 (`npm run validate`)

| 규칙 | 심각도 |
| --- | --- |
| `scroll.img` 가 존재, **PNG**, 너비 == `scroll.box` 너비, 높이 == `contentHeight` | 오류 |
| `scroll.box` 가 viewport 안 · 정수 · 가로세로 ≥ 64 | 오류 |
| `contentHeight` ≥ `box.h`, ≤ 6000, 너비 × 높이 ≤ 12,000,000 px | 오류 |
| `startAt` ≤ `contentHeight − box.h` | 오류 |
| click(+scroll)의 `box`, scroll 의 `reveal` 이 **콘텐츠 영역**(`0..box.w` × `0..contentHeight`) 안 | 오류 |
| `reveal.h` ≤ `box.h`, 시작 위치(`startAt`, `tolerancePx` 반영)에서 이미 다 보이지 않을 것 | 오류 |
| `scroll` 은 `click`/`scroll` 에서만, `reveal`/`tolerancePx` 는 `scroll` 에서만, `kind: scroll` 은 `scroll`+`reveal` 필수·`box` 금지 | 오류 (스키마) |
| 랩의 참조된 이미지 파일 합계 **≥ 40 MB** | 경고 |
| 랩의 참조된 이미지 파일 합계 **> 60 MB** | 오류 |

기계 판독용 정의는 `schema/lab.schema.json`(`scrollRegion`, `action`), 한도 상수는 `tools/build/lib.mjs` 의 `LIMITS`. 테스트용 합성 랩은 `tests/fixtures/labs-ext/e2e-scroll` ([아래](#테스트-픽스처)).

### 캡처 도구 계약 (tools/capture 구현)

1. **영역 찾기**: 스크롤되는 요소(`overflow:auto|scroll` 또는 문서 스크롤)의 `getBoundingClientRect()` ∩ viewport 를 정수로 반올림해 `scroll.box` 로 써요. 이미지 너비 == 클라이언트 너비가 되도록 **스크롤바는 캡처에서 숨겨요**(`scrollbar-width: none`).
2. **캡처 순서**: ① 먼저 **베이스 프레임**(스크롤 0, 원래 화면 그대로)을 캡처 → ② 개인정보 마스킹(기존 캡처 마스킹)을 **모든 프레임에 똑같이, 캡처 전에** 적용 → ③ 영역과 겹치는 `position: sticky|fixed` 요소(스티키 헤더/푸터, 플로팅 버튼)·캐럿·호버·툴팁·애니메이션을 숨김 → ④ 지연 로딩 콘텐츠가 다 불러와지도록 맨 아래까지 한 번 훑고 `scrollHeight` 가 2번 연속 같을 때까지 기다린 뒤 맨 위로 복귀.
3. **프레임 찍기**: `scrollTop` 을 `box.h − overlap`(overlap ≥ 48px, 기본 64) 씩 늘려가며 영역 클립(`page.screenshot({ clip })`)을 찍고, 각 프레임의 **실제 `el.scrollTop` 을 읽어서** 기록해요(마지막은 `scrollHeight − clientHeight` 로 clamp).
4. **이어 붙이기**: 프레임 i 를 캔버스의 `y = 실제 scrollTop_i` 에 그려요. 결과 높이 == `scrollHeight`(정수), 너비 == `box.w`.
5. **이음새 검증**: 연속 프레임의 겹친 구간 픽셀 차이(채널당 평균 절대차)가 **≤ 2/255** 인지 확인해요. 넘으면 스티키/애니메이션 잔재이므로 재촬영(최대 3회) 후 사람에게 보고. 최종 높이 > 6000 이면 **중단하고 "영역을 나누거나 요약해야 해요"로 보고**(상한을 넘기지 않아요).
6. **좌표**: 영역 안 대상의 `box`/`reveal` 은 `(rect.x − box.x, rect.y − box.y + 캡처 시 scrollTop)` 로 **콘텐츠 좌표**를 계산하고, 콘텐츠 경계 안인지 캡처 시점에 검증해요(OS 대화상자 `dialogcheck` 처럼).
7. **기록**: `lab.json` 에는 `scroll: { box, img, contentHeight, startAt? }` + `scroll.meta.capture = { frames, stepPx, overlapPx, scrollHeight, hiddenSelectors[], seamMaxDiff, capturedAt }`. 파일 이름은 `shots/<stepId>-scroll-<n>.png` 를 권장해요.

## 챌린지 (`kind: "challenge"`)

챌린지는 **로그인한 사용자가 한 번 끝까지 완주하면 포인트를 받는** 짧은 랩이에요(계정·포인트·관리자 모드는 [`challenges.md`](challenges.md), 서버 계약은 [`api-contract.md`](api-contract.md)). 클래스 모드에서는 쓰지 않아요 — **`kind: "challenge"` 랩으로는 클래스를 만들 수 없어요**(서버 400).

| 필드 | 필수 | 설명 |
| --- | --- | --- |
| `kind` | 챌린지는 ✓ | `lab`(기본) \| `challenge` |
| `points` | ✓ (`challenge`) | 정수 1~1000. 처음 완주할 때 **한 번만** 지급 (`kind` 가 `lab` 이면 쓸 수 없어요) |
| `estMinutes` |  | `challenge` 전용, 5~30. 생략하면 유일한 섹션의 `estMinutes`. 둘 다 있으면 같아야 해요 |
| `order` |  | 정수 0~9999. 허브 정렬(작을수록 앞) — **구간 안에서의 정렬**이에요. 생략 시 맨 뒤 |
| `category` | ✓ (`challenge`) | 허브·강사 화면이 챌린지를 묶는 **구간 id**: `copilot-cowork`(코파일럿 · 코워크) · `code-runtime`(코드 · Managed Runtime) · `studio-agent365`(Copilot Studio · Agent 365) · `quiz`(퀴즈). 없거나 모르는 값이면 `npm run validate` 가 오류를 내요(`kind` 가 `lab` 이면 쓸 수 없어요). id 와 라벨은 `assets/js/shared/challenge-categories.js` 한 곳에서 정의해요. 캡처 스크립트로 만드는 챌린지는 `lab.json` 이 다시 만들어지므로 스크립트의 `challengeMeta` 에도 같은 값을 적어요 |
| `tags` |  | 문자열 ≤5개, 각 ≤20자, 중복 없음 |
| `summary` |  | ≤140자. 카드 소개 (`kind` 와 무관하게 쓸 수 있어요) |
| `prerequisites` |  | 선행 챌린지 id ≤5개 — **예약 필드**: 검증기는 받아들이고 `아직 강제되지 않아요` 경고를 내요(서버/UI 도 강제 안 함) |

챌린지 규칙(검증기가 강제):

- **섹션 정확히 1개**. 게이트(섹션 열기)는 챌린지에 없어요 — 서버는 게이트를 보지 않아요.
- 섹션 `estMinutes` **5~30**(권장 5~15 — 밖이면 경고). 그 외 구조(스텝/액션/`intro`/`popup`/`scroll`)는 일반 랩과 같아요.
- id 는 일반 랩의 id 규칙(소문자·숫자·하이픈)을 따르고 **`ch-` 로 시작하길 권장**(아니면 경고). 장부 키로 쓰이므로 id 는 **발행 후 바꾸지 않아요**.
- 구조(스텝/액션 수)를 바꾸면 `version` 을 올려요: 서버는 진행 중인 실행(run)을 버리고(`done=0`) 완주 기록(포인트)은 그대로 둬요.
- 챌린지의 스텝 `body` 는 일반 랩과 같지만, 한 액션 = 서버 `action` 이벤트 1개(속도 하한 계산에 쓰여요 — [API 계약](api-contract.md) `minSecondsPerAction`).
- **게임 유형**(선택): `game: { entry, rounds, minSecondsPerRound?, maxSecondsPerRound?, lives? }` 를 쓰면 이미지 클릭스루 대신 `game/` 의 미니게임을 iframe 으로 열어요(`maxSecondsPerRound` = 문제당 제한 시간 3~120초, 서버가 시계를 재요 — 없으면 제한 없음. `lives` = 목숨 1~5: 한 판에서 앞의 `lives − 1`번 오답은 서버가 봐주고 `lives` 번째 오답에서 판이 끝나요 — 없으면 첫 오답에서 끝나요). 이때 액션은 모두 `kind: "round"`(화면 필드 없음, 라운드 1개 = 액션 1개)이고 `thumbnail` 이 필수예요. 정답 키는 사이트가 아니라 API 의 `api/src/game-keys/<id>.json` 에 두고, 문제 수는 `game.rounds` · 액션 수 · 정답 키가 같아야 해요. `game/` 안의 파일은 **하나당 1 MB 이하**. 매니페스트에는 `game` 객체가 그대로 추가돼요(없는 랩은 변함 없음). 자세히: [`game-challenge.md`](game-challenge.md).

### 테스트 픽스처

| 폴더 | 내용 |
| --- | --- |
| `tests/fixtures/labs-ext/ch-ok` | 정상 챌린지(클릭 · 입력 · 스크롤 포함, 액션 5개, `points: 50`). 계약 필드 전부 사용 |
| `tests/fixtures/labs-ext/e2e-scroll` | 스크롤 영역 e2e 용 일반 랩: `kind: scroll` ×2(아래로/위로 · `startAt`), 스크롤 영역 안 click ×2(콘텐츠 좌표 · 화면 밖 대상 · 위치 승계 · 팝업), 일반 click ×1 |
| `tests/fixtures/labs-ext/index.json` | 위 두 랩의 매니페스트(`HL_LABS_DIR=tests/fixtures/labs-ext npm run build-manifest`) |
| `tests/fixtures/make-ext-shots.mjs` | 합성 PNG 재생성(`node tests/fixtures/make-ext-shots.mjs`). 긴 이미지 `feed-2400.png` = 800×2400, 300px 밴드 8개(숫자) + 100px 눈금(y 좌표 글자) + TOP/파란 항목(1500)/END 표식 |
| `tests/build/validate-lab.test.mjs` | 검증기 단위 테스트(`node --test tests/build/validate-lab.test.mjs`). 잘못된 경우(bad-*)는 이 픽스처의 변형본을 임시 폴더에서 만들어 검사해요 |

> 기존 `tests/fixtures/labs/`(e2e-multi, e2e-intro)와 `tests/e2e/lib/site.mjs` 의 `FIXTURE_LAB_IDS` 는 건드리지 않으려고 새 픽스처는 **별도 폴더**(`labs-ext`)에 뒀어요. 플레이어/e2e 세션이 쓰려면 `site.mjs` 에서 `labs-ext` 를 `FIXTURE_LABS` 와 함께 병합하거나, 폴더째 `tests/fixtures/labs/` 로 옮기고 `FIXTURE_LAB_IDS` 에 `ch-ok`, `e2e-scroll` 을 추가한 뒤 `index.json` 을 다시 만들면 돼요.

## 플레이어가 지켜야 할 엄격 규칙

1. 모든 액션은 **화면에서 직접** 수행해야 다음으로 진행. "대신 해주기"/건너뛰기 버튼 없음.
2. 핫스팟 밖을 누르면 miss(서버에 `miss` 이벤트) — 진행되지 않음.
3. 힌트는 `hint` 텍스트만 보여 주고, 사용 횟수를 서버에 `hint` 이벤트로 보냄.
4. 서버가 순서를 검증하므로(anti-skip) 이벤트는 **한 개씩 순서대로** 보내고 응답을 받은 뒤 다음을 보냄. ([API 계약](api-contract.md))
5. **뒤로가기(복습)는 되지만 앞질러 갈 수는 없어요.** 학습자는 이미 끝낸 스텝/섹션 소개로 "← 이전 단계"(단축키 `[`)로 돌아가 볼 수 있고, "다음 단계"(`]`)로는 **지금 진행 지점까지만** 갈 수 있어요. 복습 중에는 읽기 전용 — 핫스팟을 눌러도 진행/오답/서버 이벤트가 생기지 않고, 새로고침하면 지금 지점으로 돌아와요. 섹션 소개는 서버 진행도에 들어가지 않아서(클라이언트 전용) 건너뛰기가 아니에요.
6. **액션 직후 팝업(`popup`)도 클라이언트 전용 보조 설명**이에요. 서버 이벤트·진행도·오답 집계를 만들지 않고, 떠 있는 동안 캡처 화면은 눌리지 않으며, 닫는 것이 다음 액션으로의 유일한 조건이에요(건너뛰기 수단 아님).
7. **스크롤은 사용자가 직접 해야 해요.** 플레이어는 스크롤 영역을 자동으로 움직이지 않고(힌트 화살표는 방향만 알려 줘요), 스크롤 위치/조작은 서버로 보내지 않아요. `kind: scroll` 은 성공 시 일반 `action` 1개만 보내요 ([스크롤 캡처](#스크롤-캡처-scroll-kind-scroll)).

## 좌표 → 화면 배치

`box` 는 캡처 픽셀이므로 퍼센트로 바꿔 오버레이에 씁니다. (`.hl-hotspot` 이 `--x --y --w --h` 퍼센트를 받음)

```js
const [x, y, w, h] = action.box;
hotspot.style.cssText =
  `--x:${(x / lab.viewport.w) * 100};--y:${(y / lab.viewport.h) * 100};` +
  `--w:${(w / lab.viewport.w) * 100};--h:${(h / lab.viewport.h) * 100}`;
```

`.hl-browser__viewport` 에 `--vw/--vh` 를 lab.viewport 로 지정하면 종횡비가 맞습니다. 이미지·핫스팟은 같은 컨테이너 안에 두세요.

> **`action.scroll` 이 있으면 분모가 달라져요**: 스크롤러 안에서 `box`/`reveal` 은 `scroll.box[2]`(너비) × `scroll.contentHeight`(높이) 를 분모로 계산해요(`x / box.w`, `y / contentHeight`). `scroll.box` 자체(창 위치)는 위 식대로 `lab.viewport` 를 분모로 써요. `kind: "scroll"` 액션에는 `box` 가 없으므로 `scroll.box` 를 "눌러야 할 영역" 으로 강조해요.

## URL 규칙 (페이지 간 약속)

| 용도 | URL |
| --- | --- |
| 혼자 체험 (서버 없음, 로컬 진도) | `lab/?lab=<labId>` |
| 수강생 참여 (열린 클래스 선택 + 닉네임) | `join/?lab=<labId>` (`lab` 은 목록 필터용, 선택) |
| 클래스 진행 (참여 후 이동) | `lab/?class=<classId>` — 학생 토큰은 `sessionStorage`(탭 단위, `api.me.*` 가 사용). 클래스 화면은 `features.classMode` 가 켜져 있을 때만 보여요 |
| 강사 관리 | `admin/` (`?lab=<labId>` 이면 새 클래스 생성 시 랩 미리 선택) · `admin/?mode=challenge` (챌린지 모드) |
| **로그인** (이메일 + 일회용 코드) | `login/` — `?next=<사이트 안 상대 경로>` 만 허용(외부 URL 은 무시). Entra 리다이렉트 복귀도 이 페이지 |
| **챌린지 허브** | `challenges/` |
| **챌린지 진행** (로그인 필요, 서버 진도) | `lab/?challenge=<challengeId>` |

`assets/js/shared/registry.js` 의 `labLinks(labId)` 가 위 링크를 만들어 줍니다(챌린지 링크 추가는 frontend-accounts 담당).

## 작은 예시

```json
{
  "$schema": "../../schema/lab.schema.json",
  "id": "my-topic",
  "title": "내 주제",
  "subtitle": "한 줄 설명",
  "version": "1.0.0",
  "capturedAt": "2026-11-23",
  "viewport": { "w": 1280, "h": 720 },
  "sections": [
    {
      "id": "1-1",
      "title": "시작하기",
      "summary": "버튼을 누르고 프롬프트를 입력해요.",
      "estMinutes": 3,
      "steps": [
        {
          "id": "1-1-01",
          "title": "프롬프트 입력",
          "url": "app.example.com/chat",
          "body": [
            { "t": "p", "html": "아래 문장을 <b>직접 입력</b>하세요." },
            { "t": "copy", "label": "입력할 문장", "text": "Hello Copilot" }
          ],
          "actions": [
            {
              "kind": "input",
              "img": "shots/chat.png",
              "box": [260, 612, 760, 64],
              "label": "프롬프트 입력창",
              "hint": "화면 아래쪽 둥근 입력창이에요.",
              "value": "Hello Copilot",
              "match": "normalized"
            },
            {
              "kind": "click",
              "img": "shots/chat.png",
              "box": [966, 622, 44, 44],
              "label": "보내기 버튼",
              "hint": "입력창 오른쪽 끝 파란 동그라미예요.",
              "wait": { "img": "shots/generating.png", "ms": 2500, "label": "Copilot이 답을 만드는 중…" }
            }
          ]
        }
      ]
    }
  ]
}
```

파일/폴더 선택 예시는 [`labs/_example/lab.json`](../labs/_example/lab.json) 의 `1-2` 섹션을 보세요.

## `labs/index.json` (자동 생성)

```json
{
  "schemaVersion": 1,
  "labs": [
    {
      "id": "…", "title": "…", "subtitle": "…", "version": "1.0.0", "capturedAt": "…", "status": "published",
      "path": "labs/<id>/lab.json",
      "thumbnail": "labs/<id>/shots/….png",
      "viewport": { "w": 1280, "h": 720 },
      "totals": { "sections": 3, "steps": 12, "actions": 30, "estMinutes": 25 },
      "sections": [
        { "id": "1-1", "title": "…", "summary": "…", "estMinutes": 8, "stepCount": 4, "actionCount": 10,
          "steps": [ { "id": "1-1-01", "title": "…", "actions": 3 } ] }
      ]
    }
  ]
}
```

- `status: example` 랩은 목록 맨 뒤에 정렬됩니다. (정렬은 `예제 마지막 → id` 순서 그대로예요. 챌린지 허브는 소비 쪽에서 `order ?? 9999 → id` 로 다시 정렬하세요.)
- **서버(Azure Functions)는 이 파일의 `sections[].steps[].actions`(개수)로 순서 검증(anti-skip)을 합니다.** 클래스가 진행 중일 때는 해당 랩의 스텝/액션 구조를 바꾸지 마세요. `kind: "scroll"` 액션도 액션 1개로 세어요.

### 챌린지/허브용 추가 필드 (선언한 랩에만 생겨요)

`lab.json` 에 선언한 경우에만 항목에 **추가**돼요. 선언하지 않은 기존 랩의 항목은 **바이트까지 그대로**예요(`labs/index.json` 이 바뀌지 않아요).

| 필드 | 언제 | 비고 |
| --- | --- | --- |
| `kind` | `"challenge"` 일 때만 | 기본값 `lab` 은 **생략** — 읽을 때는 `entry.kind ?? 'lab'` |
| `points` | 챌린지 | 정수 1~1000 |
| `estMinutes` | 챌린지 | 항상 채워짐(`lab.estMinutes ?? 섹션 estMinutes`). 일반 랩은 `totals.estMinutes` 를 써요 |
| `order` · `category` · `tags` · `summary` | 선언했을 때 | 그대로 복사 (`category` 는 챌린지에만 있어요) |

```json
{ "id": "ch-copilot-first-prompt", "title": "…", "subtitle": "…", "version": "1.0.0", "capturedAt": "…", "status": "published",
  "kind": "challenge", "points": 50, "estMinutes": 10, "order": 1, "category": "copilot-cowork", "tags": ["copilot", "입문"], "summary": "…",
  "path": "labs/ch-copilot-first-prompt/lab.json", "thumbnail": "…", "viewport": { "w": 1280, "h": 720 },
  "totals": { "sections": 1, "steps": 4, "actions": 5, "estMinutes": 10 }, "sections": [ … ] }
```

- 서버는 챌린지 목록을 `kind === 'challenge'` 이고 `status === 'published'`(관리자가 공개 여부를 덮어쓰지 않았다면) 인 항목에서 만들어요. `prerequisites` 는 매니페스트에 넣지 않아요(아직 강제하지 않음).
- 썸네일/뷰포트 같은 정적 정보는 이 매니페스트에서 읽고, API 는 **상태(진행/완료/포인트)** 만 줘요.
