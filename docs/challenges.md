# 챌린지 · 계정 · 포인트

기존 **클래스 모드**(강사가 클래스를 열고 수강생이 닉네임으로 참여)는 그대로 두고, 그 옆에 **계정 + 포인트 + 챌린지**를 추가해요. 이 문서는 기획 요약과 **후속 세션들의 작업 분담/파일 소유권**을 정리한 곳이고, 정확한 규칙은 계약 문서에 있어요.

| 계약 | 문서 | 기계 판독용 |
| --- | --- | --- |
| API (인증 · 계정 · 챌린지 · 관리자 · 저장소 · 속도 제한) | [`api-contract.md`](api-contract.md) "계정 · 챌린지 · 포인트" | [`schema/api.openapi.yaml`](../schema/api.openapi.yaml) |
| 랩 (챌린지 필드 · **스크롤 캡처** · 매니페스트) | [`lab-contract.md`](lab-contract.md) "스크롤 캡처", "챌린지" | [`schema/lab.schema.json`](../schema/lab.schema.json) · `npm run validate` |

## 개념

- **게임 유형 챌린지**: 이미지 클릭스루 대신 미니게임(iframe)을 해요. **정답은 서버에만 있고**, 서버가 문제마다 맞는지 판정해요(맞으면 서버 액션 1개). **무제한 재도전 + 최고 점수**: 맞힌 문제 수만큼 점수가 쌓이고 내 포인트는 최고 점수예요(낮으면 그대로, 줄지 않아요). 아래 "한 번만 받아요" 규칙은 **일반 챌린지에만** 해당해요. 포인트·장부·허브·강사 화면은 같은 틀이고, 새 API 는 `game/attempt` 하나예요 — [`game-challenge.md`](game-challenge.md).
- **계정**: 이메일 + 일회용 코드로 로그인해요(**Microsoft Entra External ID** — 로그인 화면과 코드 메일은 Microsoft 가 맡아요). SPA 는 MSAL 로 액세스 토큰을 받고, API 는 그 토큰을 검증해서 `oid` 를 사용자 ID 로 써요. 사용자는 **첫 API 호출 때 자동으로 만들어져요**(가입 폼 없음).
- **챌린지**: `kind: "challenge"` 인 랩. **섹션 1개 · 5~30분(권장 5~15분) · 게이트 없음 · `points` 필수**.
- **포인트**: 챌린지를 서버가 검증한 순서대로 **모든 액션 완료**하면 **그 챌린지에서 딱 한 번** 받아요. 허브에는 **내 포인트만** 보여요(리더보드 없음).
- **포인트 · 시간 구간**(클릭스루): 액션(`totals.actions`)이 **30개 미만이면 100점 · 약 5분, 30개 이상이면 150점 · 약 10분**이에요(클릭스루는 보통 5~10분에 끝나요). 게임 · 시험은 최대 150점이고 시간은 게임마다 따로 정해요(5 · 7 · 10 · 10 · 15분). `points` · `estMinutes` 는 `lab.json`(챌린지 캡처 스크립트의 `challengeMeta`)에 있고, 이미 받은 점수(장부)는 바꾸지 않아요.
- **스크롤 캡처**(새 기능): 캡처 화면 안의 한 영역이 스크롤되는 장면(긴 페이지·긴 채팅·긴 목록)을 플레이어에서 직접 스크롤하며 진행해요. 챌린지뿐 아니라 일반 랩에서도 쓸 수 있어요.

```mermaid
flowchart LR
  U["브라우저 SPA"] -->|"이메일 + 코드"| E["Entra External ID<br/>(Microsoft 호스팅)"]
  E -->|"액세스 토큰"| U
  U -->|"Bearer 사용자 토큰"| API["Functions /api/*"]
  API -->|"JWKS 검증 · oid → userId"| T[("users · challengeprogress<br/>pointledger")]
  A["강사 /admin"] -->|"기존 강사 키 토큰"| API
```

## 사용자 흐름

1. **로그인**(`login/`): 이메일 입력 → Microsoft 화면에서 일회용 코드 입력 → 사이트로 복귀(`?next=` 상대 경로로 원래 가려던 곳). 처음이면 **닉네임**(1~20자, 다른 사람이 쓰는 이름은 쓸 수 없어요 — 기념품을 닉네임으로 확인해서 나눠 줘요)을 정해요.
2. **허브**(`challenges/`): 챌린지 카드 목록(정적 정보는 `labs/index.json`, 내 상태는 `GET /api/challenges`). 카드는 **구간(카테고리)** 별로 나뉘어요 — 코파일럿 · 코워크 / 코드 · Managed Runtime / Copilot Studio · Agent 365 / 퀴즈(고정 순서, 구간 안은 `order` 순, 카테고리가 없거나 모르는 챌린지는 맨 뒤 "기타", 챌린지가 없는 구간은 숨김). 구간 제목에 로그인하면 "완료 n / 전체 m", 아니면 개수를 보여 주고, 제목 줄을 눌러 구간을 접고 펼 수 있어요(브라우저에 기억) · 위쪽 바로가기 칩으로 구간으로 이동해요. 강사 화면의 챌린지별 현황도 같은 구간으로 나뉘어요(`assets/js/shared/challenge-categories.js` 가 id·라벨·순서를 한 곳에서 정의). 상태: 시작 전 · 진행 중(%) · **완료(초록)**. 로그인하지 않아도 목록은 볼 수 있고, 시작하려면 로그인해요.
3. **챌린지 진행**(`lab/?challenge=<id>`): 클래스 모드와 같은 엄격 클릭스루. 이벤트는 한 번에 하나씩 `POST /api/challenges/{id}/progress`, 어긋나면 409 → 스냅샷으로 맞춤, 새로고침해도 서버 진도에서 이어가요. 스크롤 영역은 직접 스크롤해야 하고 자동으로 움직이지 않아요.
4. **완주 화면**: 마지막 액션의 응답 `completion` 으로 "+50 포인트!"(첫 완주) / "이미 완주한 챌린지예요"(다시 하기) / "너무 빨라서 인정되지 않았어요, 다시 해 볼까요?"(`too_fast`)를 보여 줘요. 허브로 돌아오면 초록 카드.
5. **계정**: 닉네임 변경 · 내 포인트/완료 수. **본인 계정 삭제는 막혀 있어요**(`DELETE /api/account` → 403 `account_delete_disabled`). 행사가 끝나면 운영자(강사)가 통계를 내려받은 뒤 강사 화면에서 사용자를 삭제해요.

## 포인트 규칙

| 상황 | 결과 |
| --- | --- |
| 처음 끝까지 완주 | 챌린지의 `points` 를 **한 번** 지급(`firstTime: true`) — 이후 `lab.json` 의 `points` 를 바꿔도 받은 값은 그대로 |
| 완주한 챌린지를 다시 끝까지 | 포인트 없음(`reason: already_completed`), 허브의 초록 표시는 유지 |
| **다시 시작**(`restart`) | 진행도만 0 으로. **완주 기록과 포인트는 유지** |
| 너무 빠른 완주 | 첫 `action` 수락부터 마지막까지 `0.8초 × (액션 수 − 1)` 미만이면 지급 안 함(`reason: too_fast`), 기록 안 만듦 → 다시 해서 받을 수 있어요 |
| 동시에/두 탭에서 마지막 액션 | 한 번만 지급(조건부 삽입) |
| 랩 구조(버전)가 바뀜 | 진행 중이던 실행만 버리고(0부터), 받은 포인트는 유지 |
| 관리자가 초기화 | 현재 실행만 초기화. **포인트 회수는 `revokePoints: true` 를 명시했을 때만** |

> 포인트는 학습 동기용이에요. `lab.json` 이 공개 파일이라 "순서대로·사람 속도로"까지만 서버가 검증해요 — 경품/금전 가치와 연결하지 않아요.

## 강사(관리자) 챌린지 모드

`admin/` 상단에 **모드 전환 [클래스 | 챌린지]**(`admin/?mode=challenge`). 로그인은 기존 **강사 키 토큰** 그대로예요.

- **통계**: 전체 사용자 · 최근 7일 활동 · 챌린지별 시작/완료/완료율/평균·중앙 소요 시간 · 포인트 분포(고정 6구간). (`GET /api/admin/challenges/stats`, ≥5초 간격 폴링)
- **사용자**: 이메일/닉네임 검색 + 정렬 + 페이지(`GET /api/admin/users`), 상세(챌린지별 진행/오답/힌트/소요 시간) → **현재 실행 초기화**(포인트 유지/회수 선택), **사용자 삭제**.
- (선택) 챌린지 공개/숨김 토글(`PATCH /api/admin/challenges/{id}`).
- **리포트 칸**(`admin/?view=report`, 상단 메뉴 "리포트"): 참여 통계를 그래프와 표로 보고(**맨 위 "핵심 성과 요약" 카드 — 총 참여자 수 · 평균 플레이 시간 · 평균 점수 · 최고 점수 · 1인당 평균 완료 챌린지 수, 점수 구간별 인원(800 · 1,600 · 2,000점 이상, 누적), 챌린지별 완료 인원(20개 전부, 많은 순 막대)** · 지급한 포인트와 상품 수령 · **시간 흐름(시간대별 24칸 — 날짜를 고르거나 전체 기간을 시간대별로 합산)** · **챌린지 카테고리별 완주(완주 횟수 · 비중 그래프, 카테고리마다 챌린지 1개당 수치, 카테고리 이름을 누르면 그 안의 챌린지별 현황이 펼쳐져요)** · 끝내지 못한 사람이 간 지점 · **퀴즈 점수 분포(퀴즈 챌린지별 · 퀴즈 전체 합산)** · 문제별 오답률 · 사용자 분포 · 접속/다시 시도), 기간(KST)을 골라 다시 계산해요(`GET /api/admin/report`). 완주는 클릭스루는 끝까지 한 것, 게임 · 시험은 만점이에요. 핵심 성과 요약의 점수 · 플레이 시간은 **참여자(한 번이라도 시작한 사람) 기준**이고, 플레이 시간은 완주한 챌린지의 소요 시간(`pointledger.durationSec`) 합이라 끝내지 못한 시도와 기다린 시간은 빠져요(자세한 정의는 `docs/api-contract.md` 의 `summary`). 내려받기 3종: **요약 CSV**(익명 · 엑셀에서 한글 그대로, 맨 위에 핵심 성과 요약 + 점수 구간 + 챌린지별 완료 인원, 카테고리별 줄 + 카테고리마다 모든 챌린지 + 시간대별 24줄 + 퀴즈 점수 분포), **사용자별 표 CSV**(이메일 · 닉네임 포함 — 보관만, 공유 금지, 카테고리별 완주 개수 열 5개: 4개 + 기타), **공유용 요약 한 장**(외부 요청 없는 HTML 파일 1개, 인쇄하면 PDF, 맨 위가 핵심 성과 요약, 접힌 내용 없이 카테고리마다 모든 챌린지가 들어가요). 공유용 요약과 요약 CSV 는 이메일 · 닉네임 · 사용자 ID 없이 집계 숫자만 담아요(최고 점수도 숫자 하나뿐).
- 클래스 모드 화면과 API 는 그대로예요. 클래스용 랩 목록에서는 챌린지(`kind: "challenge"`)를 **제외**해요.

## 개인정보 요약

| | |
| --- | --- |
| 저장 | 사용자 ID(`oid`) · **이메일**(토큰 클레임에서만, 없을 수 있음) · 닉네임 · 가입/로그인/최근 활동 시각 · 챌린지 진행 카운터(완료 액션 수·오답·힌트) · 포인트 장부 · **챌린지 시작·완주·문제별 정답/오답 기록(시각 포함, 사용자 계정에 연결 — 이메일·정답 값은 없어요)** |
| 저장 안 함 | 액세스/ID 토큰 · 이름 · 전화번호 · IP · 클라이언트가 보낸 이메일(받지 않아요) |
| 누가 보나 | 사용자: **본인 것만**. 관리자: 이메일 포함 전부. 다른 사용자 조회/리더보드 없음 |
| 로그 | 토큰·클레임은 절대 기록하지 않고, 이메일은 마스킹(`mi***@example.com`) |
| 삭제 | **관리자(운영자)만** `DELETE /api/admin/users/{id}` — 테이블 5종(`users` · `challengeprogress` · `pointledger` · `userprizes` · `useractivity`)의 행 삭제 — **활동 기록도 함께 지워져요**. 사용자 본인의 `DELETE /api/account` 는 403 `account_delete_disabled` 로 막혀 있어요(행사 통계를 지키려는 거예요). **Entra 쪽 계정 삭제는 별도(best-effort, 문서화 예정)** 이고, 같은 계정으로 다시 로그인하면 빈 새 계정이 만들어져요 |

## 활동 기록 (시간순 이벤트 로그)

**왜**: 행사가 끝난 뒤 "몇 명이, 무엇을, 얼마나 했는지"를 뽑으려면 현재 상태 말고 **시간순 기록**이 필요해요.
다시 시도 횟수 · 문제별 정답률 · 날짜별 접속 · 게임 한 판 결과가 여기서 나와요.
가입 · 첫 시작 · 완주 시각은 기존 `users` · `challengeprogress` · `pointledger` 에서 이미 뽑을 수 있어서 다시 쓰지 않아요.

**어디에**: Table `useractivity` (`TABLE_PREFIX` 규칙 · `init()` 자동 생성은 다른 테이블과 같아요). **쓰기 전용**이고, 학습자 API 응답 어디에도 나가지 않아요.

| | |
| --- | --- |
| PartitionKey | 한국 날짜 `YYYY-MM-DD` |
| RowKey | ISO 시각(ms) + `-` + 순번·난수 (그래서 시간순으로 정렬돼요) |
| 컬럼 | `userId` · `type` · `at`(ISO UTC) · `challengeId`(없으면 `""`) · `qid`(숫자 또는 null) · `correct`(참/거짓 또는 null) · `value`(숫자 또는 null) · `seconds`(숫자 또는 null) · `result`(없으면 `""`) |
| 안 넣는 것 | 이메일 · 닉네임 · 정답 값 · 고른 선택지 |

| `type` | 언제 쓰나요 | 값 |
| --- | --- | --- |
| `login` | 사용자의 `lastLoginAt` 이 갱신될 때 (가입 직후 첫 호출 포함, 이후 10분에 한 번) | — |
| `run_start` | 새 실행의 첫 액션이 수락될 때 (처음도, 다시 시작한 뒤도). 시험은 시험지를 받을 때(`.../exam/attempt`) | `challengeId` |
| `answer` | 서버가 판정한 게임 · 시험 답 하나마다 (시간 초과 포함) | `challengeId` · `qid` · `correct` · `seconds`(서버가 아는 시간, 없으면 null) · `result`(`""` \| `timeout`=시간 초과 \| `blank`=시험에서 안 푼 문항) |
| `complete` | 포인트가 지급될 때. 게임 · 시험은 최고 점수가 오를 때마다 한 줄 | `challengeId` · `value`=이번에 더해진 점수(한 사용자 · 챌린지의 `value` 합 = 장부의 포인트) · `seconds`=소요 시간 |
| `game_end` | 게임 · 시험 한 판이 끝날 때 | `challengeId` · `value`=그 판의 맞힌 수 · `seconds`=그 판의 소요 시간 · `result` |

`game_end.result`: **`perfect`** = 마지막 라운드까지 끝냄 (만점이면 `value` 가 전체 라운드 수, 목숨을 쓴 완주는 더 작아요) · **`over`** = 오답 한도(목숨)로 끝남 · **`exam_done`** = 시험지 한 장을 제출해서 채점됨.
클릭스루의 매 액션마다는 쓰지 않아요(쓰기가 늘어요). 막히는 지점은 `challengeprogress.done` 으로 봐요.

**쓰기 규칙** (`api/src/activity.ts` 한 곳, 핸들러에는 한 줄 호출만):
- 점수 · 판정 · 응답에 **영향 0**: 기록이 실패하거나 느려도 요청은 정상으로 답해요 (실패는 무시, 최대 1.5초까지만 기다려요).
- 한 요청의 줄은 **저장소 호출 1번**(트랜잭션)이에요. 판정 요청은 이미 있던 **진행 행 쓰기와 동시에** 보내서 왕복이 늘지 않아요 (게임 판정 지연 시험 `api/test/game-latency.test.ts`: 60ms/왕복에서 한 라운드 249ms → 249ms(메모리) · 291ms → 294ms(Tables), 호출 수만 7 → 8).
- 진행 쓰기가 동시 요청에 져서 다시 시도하는 요청은 **자기 줄을 도로 지우고** 다시 시작해요 (같은 라운드를 여러 번 한꺼번에 보내도 줄은 한 번만 남아요). 단 `complete` 줄은 남겨요: 장부는 조건부 쓰기로 실제로 올랐고, 그 쓰기는 한 번만 이기니까요.
- "응답을 보낸 뒤 맡기기"는 쓰지 않아요: Functions 는 응답 뒤에 인스턴스가 정리되면 남은 작업이 사라질 수 있어서, 응답 전에 기다려요 (최대 1.5초).
- 점수 지급과 겹치는 곳(일반 챌린지의 완주 `complete`)도 진행 행 갱신과 동시에 보내요. 시험 · 로그인 · 시험지 발급은 한 번만 일어나서 그냥 한 번 더 기다려요.

**읽기**: `Store.listActivity(fromDay, toDay)` (날짜 범위, 오래된 줄부터 · 메모리/Table 둘 다). 서비스 화면 · API 에는 노출하지 않아요 (리포트용).

**삭제**: 관리자(운영자)의 사용자 삭제(`DELETE /api/admin/users/{id}`)가 `deleteUserData` 로 이 사용자의 활동 줄을 가장 먼저 지워요 (사용자 본인의 삭제는 막혀 있어요). 날짜 파티션 전체를 `userId` 로 거른 스캔 한 번 — 수십~수백 명 규모에서 몇 초라서, 줄마다 보조 인덱스를 또 쓰는 것보다 쓰기가 가벼운 쪽을 골랐어요.
삭제 도중에 아직 쓰고 있던 요청의 줄이 남지 않게, 마지막에 **최근 10분만** 한 번 더 지워요 (RowKey 범위 읽기라 가벼워요).

**행사 뒤 활동 기록을 한 번에 비우는 방법 (운영자용)** — 통계를 내려받은 **다음에** 해요. 되돌릴 수 없어요.
1. `GET`으로는 읽는 화면이 없어서, 내려받을 때는 `listActivity` 를 쓰는 리포트 도구(또는 Storage 탐색기)로 먼저 저장해요.
2. 테이블을 통째로 삭제해요: `az storage table delete --account-name <저장소> --name <TABLE_PREFIX><빈 문자열이면 생략>useractivity --auth-mode login` (데이터 읽기·쓰기 역할이 필요해요).
3. 기록을 다시 켜려면 API(Function App)를 한 번 다시 시작해요 — 테이블은 첫 요청의 `init()` 이 다시 만들어요 (삭제 직후 약 30초는 만들기가 거부될 수 있어요). 다시 켜지 않으면 기록은 조용히 건너뛰어요(요청에는 영향 없음).
4. 사용자 계정까지 지울 때는 관리자 화면 · API 로 사용자를 삭제하면 그 사용자의 활동 줄도 같이 지워져요.

## 범위 밖 (하지 않아요)

리더보드/순위 · VM/실습 환경 퀴즈 · 선행 챌린지 강제(`prerequisites` 는 예약 필드) · 이메일 알림 · 소셜 로그인 · 포인트 교환/경품 · 챌린지의 클래스 모드 사용 · 오프라인 완주.

## 먼저 읽을 곳

| 세션 | 먼저 읽기 |
| --- | --- |
| backend-core | `api-contract.md` "계정 · 챌린지 · 포인트" 전체(특히 4절 포인트 규칙 · 6절 저장소) · `schema/api.openapi.yaml` · `api/src/handlers/me.ts`(엄격 진행의 기준 구현) |
| auth-entra | `api-contract.md` 1절(인증) · 아래 `UserTokenVerifier` 인터페이스 |
| frontend-accounts | `api-contract.md` 2~4절(JSON 모양) · 8절(호출 이름 제안) · `lab-contract.md` URL 규칙 · `assets/js/shared/{api-client,mock-api,token-store}.js` |
| player-challenge-mode + scroll | `lab-contract.md` "스크롤 캡처"(플레이어 계약) · "챌린지" · `api-contract.md` 4절 · `assets/player/README.md` · 픽스처 `tests/fixtures/labs-ext/` |
| admin-challenges | `api-contract.md` 5절 · `assets/js/shared/api-client.js`(frontend-accounts 가 추가한 관리자 호출) |
| capture | `lab-contract.md` "스크롤 캡처"(캡처 도구 계약) · "챌린지" · `tools/capture/README.md` |
| deploy | `api-contract.md` 1절 설정 표 · 7절 · `docs/deployment.md` |

### 서버 ↔ 인증 어댑터 인터페이스 (backend-core 와 auth-entra 의 경계)

```ts
// api/src/auth/ (auth-entra 소유). backend-core 는 이 인터페이스만 사용하고, 테스트에서는 가짜 구현을 써요.
export interface UserClaims { userId: string; email: string | null }          // userId = oid(소문자), email = 검증된 클레임에서만
export interface UserTokenVerifier {
  /** 실패하면 HttpError 를 던져요: 401 unauthorized | 401 token_expired | 503 auth_unavailable */
  verify(token: string, nowMs: number): Promise<UserClaims>;
}
export function createUserTokenVerifier(env: Record<string, string | undefined>): UserTokenVerifier | null; // AUTH_MODE 없으면 null → 404 accounts_disabled
```

## 세션별 작업과 파일 소유권

**한 파일은 한 세션만 고쳐요.** 다른 세션의 파일이 바뀌어야 하면 그 세션(또는 조율자)에게 요청하고, **계약 문서/스키마는 계약 세션(조율자)만** 바꿔요 — 계약이 어긋나면 구현이 아니라 계약을 먼저 고쳐요.

| 세션 | 만드는 것 | 소유 파일 (이 목록 밖은 건드리지 않아요) |
| --- | --- | --- |
| **contract** (끝남) | 위 계약 문서 · 스키마 · 검증기/매니페스트 · 픽스처 | `docs/{api-contract,lab-contract,challenges}.md` · `schema/**` · `tools/build/{lib,validate-lab,build-manifest}.mjs` · `tests/build/**` · `tests/fixtures/labs-ext/**` · `tests/fixtures/make-ext-shots.mjs` · README 포인터 |
| **backend-core** | 계정/챌린지/관리자 API, 저장소(`users`·`challengeprogress`·`pointledger`·선택 `challengeconfig`), 속도 제한, `AUTH_MODE` 설정 검증, `POST /api/admin/classes` 의 챌린지 거부, `/api/health.accounts`, mock-store 와 Azurite 테스트 | `api/**` **단, `api/src/auth/**` 와 `api/test/auth/**` 는 제외** · `api/data/**`(생성물) · `api/package.json`(의존성 추가는 auth-entra 와 한 PR 안에서 조율) · `tools/build/dev-real.mjs` |
| **auth-entra** | `createUserTokenVerifier`(RS256 JWKS 검증 · iss/aud/tid/exp/nbf · `oid`/이메일 클레임 · `kid` 캐시/갱신 제한) + `AUTH_MODE=dev` 검증기(+ 운영 설정 거부) + **MSAL 브라우저 번들 벤더링** + Entra 앱 등록/설정 가이드(클레임·`email` 선택 클레임·계정 삭제 방법 스파이크 결과) | `api/src/auth/**` · `api/test/auth/**` · `assets/vendor/msal/**`(라이선스 포함) · `docs/auth-entra.md`(새 문서) |
| **frontend-accounts** | 로그인 페이지, 챌린지 허브, 계정/닉네임/삭제 UI, 포털 진입, **공용 클라이언트**: `api-client.js` 에 `api.account.*`/`api.challenges.*` **+ 관리자 챌린지 호출**, `mock-api.js` 에 같은 동작(JIT 계정 · 포인트 once · `too_fast` · 409 · 관리자 통계/사용자), 브라우저 `auth.js`(MSAL 래퍼 + mock 로그인), `hl:unauthorized`(`role: 'user'`) | `login/**` · `challenges/**` · `portal/**` · `index.html` · `assets/js/shared/{api-client,mock-api,token-store,registry,config,auth}.js` · `assets/css/challenges.css`(새 파일) · `tests/pages/{helpers.mjs,portal.e2e.test.mjs,join.e2e.test.mjs,model.test.mjs}` + 새 `tests/pages/{login,challenges}.*` · `tests/e2e/{mockrace.test.mjs,lib/mockdb.mjs}` · `tools/build/smoke.mjs` |
| **player-challenge-mode + scroll** | `lab/?challenge=<id>` 모드(`challenge-session.js`: 엄격 진행 · 409 복구 · `completion` 화면 · 로그인 요구), **스크롤 영역 플레이어**(렌더 · 입력 · 위치 보존 · 접근성 · 복습 · 힌트 화살표), `model.js` 의 `scroll` 종류 검증 | `assets/player/**` · `lab/**` · `tests/player/**` · `tests/e2e/lib/{ui,site}.mjs`(픽스처 `labs-ext` 병합 포함) |
| **admin-challenges** | 모드 전환 [클래스 \| 챌린지], 통계 카드/표, 사용자 검색·상세·초기화·삭제, (선택) 공개 토글 | `admin/**` · `tests/pages/admin*.test.mjs` — `api-client`/`mock-api` 는 frontend-accounts 가 먼저 넣은 표면을 **쓰기만** 해요 |
| **capture** | 스크롤 영역 캡처(스티키 숨김 · 스텝 캡처 · 이어 붙이기 · 이음새 검증 · 콘텐츠 좌표), 챌린지 랩(`labs/ch-*`) 제작, `labs/index.json` 재생성, 랩 품질 점검 도구의 `scroll` 지원 | `tools/capture/**` · `labs/ch-*/**` · `labs/index.json`(생성물 — **이 세션만** 재생성) · `tests/e2e/lib/{labcheck,layoutcheck}.mjs` · `tests/e2e/{labaudit.test,lab1-review,lab-layout-audit}.*` |
| **deploy** | `AUTH_MODE`/`ENTRA_*` 앱 설정 · 테이블(`users` 등) 권한/프로비저닝 · SWA 공개 파일 허용 목록에 `login/` `challenges/` `assets/vendor/` 추가 · 비밀/설정 문서 · 배포 점검 | `infra/**` · `tools/deploy/**` · `tools/build/build-site.mjs` · `.github/workflows/**` · `docs/deploy.md` · `docs/deployment.md` · `tests/live/**` · `tests/e2e/{site-smoke,subpath}.*` |

### 권장 진행 순서

1. **contract**(완료) → 2. 병렬: **backend-core**(가짜 검증기로 시작), **auth-entra**, **player + scroll**(픽스처 `labs-ext` 로 e2e), **capture**, **frontend-accounts**(`api-client`/`mock-api` 먼저) → 3. **admin-challenges**(frontend-accounts 의 클라이언트 표면 이후) → 4. **deploy**(backend + frontend 합류 후), 통합 e2e.

### 각 세션의 완료 기준(요약)

- **backend-core**: `npm test --prefix api` 통과 + 계약 예제 JSON 과 응답이 일치(필드/코드/상태), 동시 마지막 액션 2개 → 장부 1행, `too_fast` 는 장부 미생성, 재시작 후 `completed` 유지, `AUTH_MODE` 없으면 404 `accounts_disabled`, 기존 계약 테스트(`tests/e2e/contract.test.mjs`)·`npm run smoke` 불변.
- **auth-entra**: 잘못된 `alg`/`iss`/`aud`/`tid`/만료/`nbf`/`kid`/`oid` 거부 테스트, `AUTH_MODE=dev` 가 운영 설정에서 시작 거부, JWKS 장애 시 503.
- **frontend-accounts**: mock 모드에서 로그인 → 허브 → (플레이어 연동 전) API 호출 계약 테스트, 403 `forbidden` 을 401 처럼 처리, 새 오류 코드 문구.
- **player + scroll**: `e2e-scroll` 픽스처로 휠/터치/키보드/스크롤바 · 위치 승계 · 화면 밖 클릭 불가 · 힌트 화살표 · 복습 · 팝업/`wait` · 폰/리사이즈, `ch-ok` 로 완주 화면 3종(`awarded`/`already_completed`/`too_fast`).
- **admin-challenges**: mock 으로 모드 전환 · 통계 · 검색/페이지 · 초기화(포인트 유지/회수) · 삭제 화면 테스트.
- **capture**: 긴 페이지 스크롤 영역을 이음새 검증을 통과해 캡처하고 `npm run validate` 통과.
- **deploy**: 계정 기능이 꺼진 기존 배포가 설정 변경 없이 그대로 동작(`accounts: "off"`), 켠 배포에서 로그인 → 챌린지 완주 → 포인트 확인.

## 미정/위험

- **Entra External ID 세부 값**(발급자/JWKS 도메인, 액세스 토큰의 이메일 클레임, 사용자 삭제 방법)은 auth-entra 스파이크가 확인해 `docs/auth-entra.md` 에 적어요. 계약은 "검증 가능한 v2 토큰 + `oid`" 만 요구하므로 값이 달라도 계약은 안 바뀌어요.
- 이메일 클레임이 액세스 토큰에 없으면 관리자 화면에서 이메일이 비어 보여요(닉네임/ID 로 식별). Entra 앱 등록에서 `email` 선택 클레임을 켜는 걸 권장해요.
- 챌린지가 `labs/index.json` 에 섞이므로 **클래스용 랩 목록은 반드시 `kind !== 'challenge'` 로 걸러야 해요**(포털/참여/관리자). 서버도 클래스 생성에서 거부해요.
- 플레이어/캡처/e2e 도구 중 **모든 액션에 `box` 가 있다고 가정한 코드**(예: `tests/e2e/lib/{labcheck,layoutcheck}.mjs`, `tests/e2e/lab1-review.mjs`, `tools/capture` 일부)는 `kind: "scroll"`(`box` 없음, `scroll.box` 가 창)을 따로 처리해야 해요(점검 도구는 capture, `assets/player/model.js` 의 `KINDS` 와 `isBox(action.box)` 검사는 player 세션 담당).
- 새 합성 픽스처는 기존 e2e 가 모르는 랩이 섞이지 않게 `tests/fixtures/labs-ext/` 에 따로 뒀어요([`lab-contract.md`](lab-contract.md) "테스트 픽스처").
- 검증기 단위 테스트(`node --test tests/build/validate-lab.test.mjs`)는 아직 `package.json` 의 스크립트/`test:all` 에 연결하지 않았어요(루트 스크립트는 조율자가 정리).
