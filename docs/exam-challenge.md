# 시험 유형 챌린지 (코파일럿 수능)

수능 시험지와 같은 화면에서 객관식 10문제를 풀고, **맞힌 개수 × 15점**을 받는 챌린지예요.
지금 들어 있는 시험: `ch-copilot-exam` (챌린지 17, 마지막, 150점, `category: "quiz"`).

게임 챌린지([game-challenge.md](game-challenge.md))와 **같은 장부·최고 점수·완료 처리**를 쓰지만,
"한 문제 = 판정 1번"이 아니라 **시험지 한 장을 한 번에 제출**해요.

## 한눈에 보기

```mermaid
sequenceDiagram
  participant P as 시험지 화면
  participant S as 서버
  P->>S: POST /exam/attempt (시험지 받기)
  S-->>P: { attempt(서명 토큰), bundles, questions, rounds }
  Note over P: 문제 글은 사이트 파일(labs/…/exam/questions.json)에서 읽어요
  Note over P: 번호를 누르면 답이 이 브라우저에 저장돼요 (서버 요청 없음)
  P->>S: POST /exam/submit { attempt, answers[10] }
  S-->>P: 채점 결과 + 문항별 정답·해설 + 근거 자료
```

## 화면 (시험지와 같은 포맷)

| 쪽 | 내용 |
| --- | --- |
| 표지 | "2027학년도 대학수학능력시험 문제지" · 제 1 교시 · 코파일럿 영역 · 홀수형 · 성명/수험 번호 칸 · 응시 유의 사항(10문항·문항당 15점·시간 제한 없음) · Copilot 평가원 |
| 시험지 쪽 | 쪽 번호 · 가운데 제목 · 홀수형 표시 · 굵은 이중 가로줄 · 가운데 세로선 2단 · 지문 상자 · 〈보 기〉 상자 · ①～⑤ · 맨 아래 저작권 줄 |
| 답안지 (옆 패널) | 1～10번 OMR 칸 · "몇 문항 답함" · 제출 · 클릭해도 답이 바뀌어요 |
| 정답 및 해설 쪽 | 제출한 뒤에만 생겨요: 정답표(내 답·정답·채점) · 문항별 해설 · 근거 자료 |

- 시험지 쪽은 **595.28 × 841.89**(원본 PDF 쪽 크기) 그대로 그리고 폭에 맞춰 `transform: scale()` 로 줄이고 늘려요(PC 1024～1920 폭).
- 시험지는 다크 테마에서도 흰 종이 · 검정 글씨예요. 바깥 틀(허브·플레이어 막대)만 앱 디자인이에요.
- 글꼴: Noto Serif KR(본문) · Noto Sans KR 700(굵은 제목). SIL OFL 1.1, 파일마다 1 MB 미만(`assets/fonts/`, 라이선스 파일 포함). 외부 CDN 없음.
  `tools/exam/subset-font.py` 가 KS X 1001 한글 2,350자 + 시험지에 쓰인 글자만 담은 woff2 를 만들어요.
  **`layout_features=[]`** 로 잘라야 해요. 안 그러면 Chrome 이 `locl`·`calt` 꼴로 띄어쓰기 폭을 바꿔 줄바꿈이 원본과 달라져요.
- 줄바꿈은 원본 PDF 와 100 % 같아요(지문 143줄 · 〈보 기〉 63줄 · 보기 174줄). 문장 끝 `.`·`,` 가 줄 끝에 걸치는 모양은 `<h>`(폭 0 인 inline-block)로 따라 해요.

## 답 저장: 브라우저에 (localStorage)

- 키: `hl-exam:v1:<챌린지 id>:<계정 id | anon>` → `{ paper, answers, started, page, student, result }`.
- 번호를 누르면 바로 저장하고, 새로고침해도 같은 시험지·같은 문항 순서·같은 표시가 남아요.
- **왜 서버가 아닌가요**: 클릭마다 요청이 한 번씩 가야 하고, 서버는 어차피 다 풀기 전의 반쪽 답안지를 채점하지 못해요. 채점에 필요한 건 제출 한 번뿐이에요.
- 한계: 다른 브라우저·기기에서는 새 시험지를 받아요(저장은 브라우저마다). 점수와 최고 점수는 서버가 가지고 있어서 그대로예요.

## 시험지 10문항 만들기 (서버가 뽑아요)

- 문제 은행은 원본 PDF 20문항, **지문 묶음 8개**: b1=[1～4] · b2=[5～7] · b3=[8～10] · b4=[11～13] · b5=[14～16] · b6=[17～18] · b7=[19] · b8=[20].
- 묶음 크기 {4, 3, 3, 3, 3, 2, 1, 1} 에서 **합이 10 이 되는 묶음 모음 = 28가지**. 묶음은 쪼개지 않아요.
- 묶음 순서는 시험지마다 섞고, 번호는 1～10 으로 다시 매기고, 지문 머리말 `[n～m]` 도 다시 써요.
- 보기(①～⑤)의 순서는 **절대 섞지 않아요**(〈보 기〉·ㄱ ㄴ 조합 문항이 있어요).
- 같은 구성이 연달아 나오지 않게 해요: 서버가 마지막으로 낸 구성(`examMark`)과 요청의 `previous` 토큰 구성은 뽑지 않아요.

## 서버

새 경로 두 개뿐이에요. 둘 다 사용자 이벤트 한도(`USER_EVENT_RATE_PER_MIN`, 분당 120)를 같이 써요.

| 경로 | 설명 |
| --- | --- |
| `POST /api/challenges/{id}/exam/attempt` | 새 시험지. 본문(선택) `{ previous }`. 응답 `{ attempt, bundles, questions, rounds, serverTime }` (정답 없음) |
| `POST /api/challenges/{id}/exam/submit` | 본문 `{ attempt, answers }` (`answers`: 문항 수(10)만큼, 각 `0～4` 정수 또는 `null` = 안 푼 문항). 응답: 평소 `ChallengeSnapshot` + `result` |

`result`: `{ correct, total, score, items[{ n, qid, chosen, answer, correct, explanation }], sources[{ title, questions }], credit{ awarded, pointsAwarded, totalPoints, reason? }, replayed? }`.
**정답·해설은 이 응답에만** 나가요.

- 토큰(`attempt`): 사용자·챌린지·묶음 순서·발급 시각·무작위 값을 HMAC 으로 묶은 서명(`exam-attempt:` 도메인, 24시간). 위조·다른 사용자·다른 챌린지는 `400 attempt_invalid`, 지난 토큰은 `400 attempt_expired`.
- **한 번만 쓸 수 있어요**: 진행 기록의 `examMark`(`<발급 시각>.<답 마스크>.<토큰 표식 + 답 지문>`)에 마지막으로 채점한 시험지를 남겨요.
  - 더 오래됐거나 다른 시험지 토큰 → `409 attempt_used`.
  - 같은 토큰 + 같은 답(응답을 잃고 다시 보낸 경우) → `200`, `replayed: true`, 아무것도 쓰지 않아요.
- 점수: `scoreFor(150, 맞힌 개수, 10) = 15 × 맞힌 개수`. 게임과 같은 `raiseBest` 로 **최고 점수 장부**를 올려요(없으면 조건부 삽입, 있으면 etag 조건부 갱신, **줄어들지 않아요**). 장부를 먼저 올리고 그다음 `examMark` 를 써요(재시도해도 이중 지급 없음).
- 10개 모두 맞힌 경우만 `completed`(장부 점수 150). 틀린 개수는 `misses` 에 쌓여요.
- 너무 빠르면: 시험지를 받은 뒤 `minSecondsPerRound × 10` = **45초** 안에 낸 시험지는 채점은 하되 점수를 올리지 않아요(`reason: "too_fast"`). `CHALLENGE_MIN_SECONDS_PER_ACTION=0` 이면 꺼져요(시험은 이걸 써요).
- 정답 키: `api/src/game-keys/ch-copilot-exam.json`(정답 · 쉬운 해설 · 묶음 · 근거 문서) → `EXAM_KEYS`(`GAME_KEYS` 와 **따로**). 사이트 파일(labs · 빌드 산출물)에는 정답·해설 문장이 한 줄도 없어요(`tests/build/exam-challenge.test.mjs`).

### 기존 게임·챌린지에 영향이 없는 이유

- 새 코드는 `api/src/exam.ts` 와 새 경로 두 개, 진행 기록의 선택 필드 `examMark`(`store/types.ts`·`tables.ts`)예요. 없는 값은 비어 있는 것과 같아요.
- 한 문제씩 판정하는 길(`/progress`·`/game/attempt`·`/game/round`)은 시험 id 면 `400 exam_submit_required` 로 막아요. 시험이 그냥 클릭만 하는 챌린지로 떨어지는 일도 없어요.
- 게임·챌린지 1～11 의 요청·응답·점수 계산·장부는 바뀐 곳이 없어요(공유하는 건 `raiseBest`·`scoreFor`·`isTooFast`·`statusOf` 를 **읽기만** 해요).

## lab.json

```json
{
  "id": "ch-copilot-exam", "kind": "challenge", "category": "quiz", "order": 17, "points": 150,
  "game": { "kind": "exam", "rounds": 10, "minSecondsPerRound": 5, "tip": "…" },
  "thumbnail": "shots/cover.png"
}
```

- `game.kind: "exam"` 이면 `game.entry`(게임 폴더)가 필요 없고, `labs/<id>/exam/questions.json`(공개 문제 은행: 지문·문항·보기, **정답 없음**)이 있어야 해요.
- 스텝은 `round` 10개(`totals.actions = 10`)예요. 서버가 점수를 `15 × 맞힌 개수` 로 계산하니 스텝 자체는 화면에 쓰이지 않아요.
- 허브 카드: `game.kind === "exam"` 이면 칩이 "시험", 버튼이 "시험 보기"(처음) / "다시 도전하기"예요.

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `labs/ch-copilot-exam/lab.json` · `exam/questions.json` · `shots/cover.png` | 메타 · 공개 문제 은행 · 허브 카드 그림 |
| `assets/player/exam-paper.js` | 시험지 그리기(표지·쪽 나누기·답안지 쪽·글꼴 준비) |
| `assets/player/exam-session.js` | 시험 진행(시험지 받기·답 저장·OMR·제출·결과·다시 풀기) |
| `assets/player/exam.css` | 시험지 치수(원본 PDF 에서 잰 값)와 바깥 틀 |
| `assets/js/shared/api-client.js` | `examAttempt` · `examSubmit` |
| `api/src/exam.ts` · `api/src/game-keys/ch-copilot-exam.json` | 시험지 뽑기 · 토큰 · 채점 · 정답 키 |
| `tools/exam/subset-font.py` · `tools/exam/paper-shots.mjs` | 글꼴 자르기 · 쪽 이미지 뽑기(원본 PDF 비교용) |

## 문제 바꾸기

1. 공개 글(`labs/ch-copilot-exam/exam/questions.json`)과 서버 키(`api/src/game-keys/ch-copilot-exam.json`)의 문항 `id`·묶음이 같아야 해요(`npm run test:build` 가 확인해요).
2. 묶음을 늘리면 가능한 시험지 구성 수가 바뀌어요(`api/test/exam.test.ts`).
3. 문제 글을 바꾸면 줄바꿈이 원본과 달라질 수 있어요. `node tools/exam/paper-shots.mjs` 로 다시 그려 눈으로 보세요.

## 시험

- `npm run test:build` (`tests/build/exam-challenge.test.mjs`: 메타 · 은행 · 글꼴 · 정답·해설 누출 0).
- `npm --prefix api test` (`api/test/exam.test.ts` 33개: 정답 개수별 점수 · 미응답 · 위조·재사용 토큰 · 최고 점수 유지 · 이중 지급 없음 · 분당 제한 · 구성 28가지) + `npm --prefix api run typecheck`.
- `node --test tests/e2e/exam-real.test.mjs` (진짜 Chromium + 진짜 API: 열기 → 답 클릭 → 새로고침 후 유지 → 제출 → 정답·해설 쪽 → 다시 풀기 → 최고 점수 유지, 1024/1280/1440/1920 × 라이트·다크 배치 검사).
