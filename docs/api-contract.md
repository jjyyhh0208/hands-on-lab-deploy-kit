# API 계약 (Azure Functions ↔ 프론트엔드)

백엔드(`/api`, Azure Functions + Table Storage)가 구현하고, 관리자/수강생 페이지가 사용하는 **정확한** JSON 계약입니다.
같은 계약을 브라우저에서 흉내 내는 구현이 [`assets/js/shared/mock-api.js`](../assets/js/shared/mock-api.js) 에 있으니 애매하면 그 동작이 기준입니다.
기계 판독용: [`schema/api.openapi.yaml`](../schema/api.openapi.yaml)

## 공통

- 요청/응답은 모두 `application/json; charset=utf-8`. 시간은 ISO 8601 UTC 문자열(`2026-11-23T05:07:18.978Z`).
- 인증: `Authorization: Bearer <token>`.
  - **관리자 토큰**: `POST /api/admin/login` 으로 발급, HMAC-SHA256 서명 세션, **8시간**.
  - **수강생 토큰**: `POST /api/classes/{id}/join` 으로 발급, 같은 방식 서명, 7일. (페이로드: `sub`=participantId, `cid`=classId, `role`)
  - **사용자 토큰** (확장, 역할 `user`): Microsoft Entra External ID 가 발급한 **v2 액세스 토큰(JWT)** — 서버가 JWKS 로 검증해요. 자세한 규칙은 [계정 · 챌린지 · 포인트](#계정--챌린지--포인트-확장)의 "1. 인증".
  - 권장 형식(관리자/수강생): `base64url(JSON{role,sub,cid?,iat,exp}) + "." + base64url(HMAC_SHA256(secret, payload))`. 비밀 값은 Function App 설정(`ADMIN_KEY`, `TOKEN_SECRET`)에만 둡니다. (점 2개 = 위 HMAC 토큰, 점 3개 = 사용자 JWT 로 구분해요.)
- CORS: `Access-Control-Allow-Origin` 은 **Pages 오리진 한 곳**(`ALLOWED_ORIGIN` 설정)만. 허용 헤더 `Authorization, Content-Type`, 메서드 `GET, POST, PATCH, DELETE, OPTIONS`. 쿠키 사용 안 함(`credentials: omit`). (계정 기능에서도 **그대로**예요.)
- 에러 형식(항상): `{ "error": "사람이 읽는 한국어 메시지", "code": "machine_code", ...추가필드 }`

| HTTP | code | 언제 |
| --- | --- | --- |
| 400 | `bad_request` | 본문/파라미터 형식 오류 |
| 401 | `invalid_key` | 관리자 키 불일치 |
| 401 | `unauthorized` / `token_expired` | 토큰 없음·변조 / 만료 (사용자 JWT: 서명·iss·aud·tid·nbf 불일치는 `unauthorized`, `exp` 지남은 `token_expired`) |
| 403 | `forbidden` | 역할 불일치 (예: 수강생·사용자 토큰으로 `/api/admin/*`, 관리자·수강생 토큰으로 `/api/account`) |
| 403 | `enrollment_closed` | 참여 닫힌(또는 종료된) 클래스에 join |
| 403 | `gate_closed` | 닫힌 섹션에 대한 progress 이벤트 (`{ sectionId }` 포함) |
| 403 | `class_archived` | 종료된 클래스에서 진행/재시작 |
| 403 | `account_delete_disabled` | **(확장)** 사용자 본인 토큰으로 `DELETE /api/account` — 본인 삭제는 막혀 있고 운영자(관리자)만 사용자를 삭제해요 |
| 404 | `not_found` | 클래스/참여자/경로/챌린지/사용자 없음 |
| 404 | `accounts_disabled` | **(확장)** 서버에 계정 기능(`AUTH_MODE`)이 꺼져 있을 때 계정·챌린지·사용자 관리 엔드포인트 |
| 409 | `nickname_taken` | 같은 클래스에 같은 닉네임(클래스 모드), 또는 다른 사용자가 이미 쓰는 닉네임(계정 모드 `PATCH /api/account`) |
| 409 | `cursor_mismatch` | anti-skip 위반 (`{ expected, snapshot }` 포함; 챌린지에서는 `snapshot` 이 `ChallengeSnapshot`) |
| 409 | `section_incomplete` | 안 끝난 섹션에 `sectionComplete` (`{ expected, snapshot }`) |
| 429 | `rate_limited` | 로그인 연속 실패, 도움 요청(`/api/me/help`) 너무 잦은 변경, **사용자별 쓰기 제한** (`{ retryAfterSec }`, `Retry-After` 헤더) |
| 500 | `server_error` | 그 외 |
| 503 | `auth_unavailable` | **(확장)** 로그인 서버의 서명 키(JWKS)를 가져올 수 없어 사용자 토큰을 검증할 수 없음 (`Retry-After` 5초) |

## 데이터 모델

```jsonc
// ParticipantStatus (서버가 계산해서 내려줌, 저장하지 않음)
"not_started" | "working" | "waiting_gate" | "ready" | "finished"

// Cursor = "다음에 수행해야 할 액션"
{ "sectionId": "1-1", "stepId": "1-1-03", "actionIndex": 0 }   // 전부 끝났으면 null

// Participant
{
  "id": "p_ab12cd34",
  "nickname": "민지",
  "status": "working",
  "joinedAt": "2026-11-23T05:00:00.000Z",
  "cursor": { "sectionId": "1-1", "stepId": "1-1-03", "actionIndex": 0 },   // null = finished
  "progress": {
    "doneActions": 4, "totalActions": 8, "percent": 50,
    "sections": { "1-1": { "doneActions": 4, "totalActions": 4, "completed": true },
                  "1-2": { "doneActions": 0, "totalActions": 4, "completed": false } }
  },
  "metrics": {
    "misses": 2, "hints": 1,
    "lastSeenAt": "2026-11-23T05:07:16.100Z",      // 인증된 /api/me* 호출마다 갱신 (오프라인 판단: serverTime - lastSeenAt > 10s)
    "currentSectionId": "1-1", "currentStepId": "1-1-03",   // = cursor (finished 면 null)
    "completedSections": ["1-1"]
  },
  "help": {                                         // 손들기(도움 요청). 항상 포함됨 (기본 raised:false, count:0)
    "raised": true,
    "since": "2026-11-23T05:06:40.000Z",            // raised=true 일 때만: 손 든 시각
    "sectionId": "1-1", "stepId": "1-1-03",         // raised=true 일 때만: 요청 시점의 cursor (모두 끝낸 상태면 생략)
    "count": 2,                                     // 누적 요청 횟수 (손든 횟수, 취소해도 줄지 않음)
    "lastResolvedAt": "2026-11-23T05:03:10.000Z"    // 강사가 마지막으로 '해결' 처리한 시각 (없으면 생략, 학생이 스스로 내린 건 기록 안 함)
  }
}

// ClassPublic (수강생에게 노출)
{ "id": "c_x1y2z3", "title": "11월 Copilot 교육", "labId": "copilot-super-app", "labTitle": "…", "labVersion": "1.0.0",
  "enrollmentOpen": true, "archived": false,
  "gates": { "1-1": true, "1-2": false, "1-3": false },
  "sections": [ { "id": "1-1", "title": "…" }, … ] }

// Class (관리자용) = ClassPublic + 
{ "createdAt": "…", "updatedAt": "…", "participantCount": 12,
  "helpCount": 2,                                    // 지금 손 들고 있는 학생 수 (목록/상세/생성/PATCH 응답 모두)
  "statusCounts": { "not_started": 1, "working": 7, "waiting_gate": 2, "ready": 1, "finished": 1 } }

// Snapshot (수강생용 한 번에 받는 상태)
{ "serverTime": "…", "class": ClassPublic, "participant": Participant }
```

### status 계산 규칙 (서버가 결정, 위에서부터 첫 번째 일치)

1. 모든 액션 완료 → `finished`
2. 다음 액션이 속한 섹션의 게이트가 **닫힘** → `waiting_gate`
3. 아직 한 액션도 수행하지 않음 → `not_started`
4. 다음 섹션에서 수행한 액션이 0개 (이전 섹션을 막 끝내고 열려 있는 상태) → `ready`
5. 그 외 → `working`

> 진행 상태는 서버에 **완료한 액션 개수(`done`)** 하나로 저장하면 cursor/section 완료/status 가 모두 파생됩니다. 랩 구조는 `labs/index.json`(`sections[].steps[].actions`)에서 읽으세요(Pages 에서 fetch 후 5분 캐시, 또는 배포 시 복사).

## 엔드포인트

### 관리자

#### `POST /api/admin/login`
```json
// req
{ "key": "강사 시크릿 키" }
// 200
{ "token": "…", "expiresAt": "2026-11-23T13:07:00.000Z" }
```
401 `invalid_key`. 연속 실패가 IP 당 분당 시도 한도를 넘으면 429 `rate_limited`. 키 비교는 상수 시간. 강사 키(`LAB_ADMIN_KEY`)는 기본 12자 이상이며 앱 설정 `LAB_ADMIN_KEY_MIN_LENGTH`(8~64)로 최소 길이를 낮출 수 있어요 — 짧은 키는 추측에 약하므로 [배포 가이드](deploy.md)의 경고를 확인하세요. (이 설정은 서버 시작 시 검증만 하며 요청/응답 계약은 바뀌지 않아요.)

#### `GET /api/admin/classes?archived=false`
```json
// 200
{ "classes": [ Class, … ] }      // createdAt 내림차순. archived 기본 false
```

#### `POST /api/admin/classes`
```json
// req
{ "title": "11월 Copilot 교육", "labId": "copilot-super-app" }
// 201
{ "class": Class }
```
`labId` 는 `labs/index.json` 에 있어야 함(아니면 400). 기본값: `enrollmentOpen=false`, 모든 `gates=false`. 제목 1~60자.

#### `PATCH /api/admin/classes/{id}`
```json
// req (모두 선택, 부분 갱신)
{ "enrollmentOpen": true, "archived": false, "gates": { "1-2": true }, "title": "새 이름" }
// 200
{ "class": Class }
```
`gates` 는 **병합**(보낸 섹션만 변경, 모르는 sectionId 는 400). `archived: true` 이면 `enrollmentOpen` 은 자동으로 `false`.

#### `GET /api/admin/classes/{id}`
```json
// 200   (참여자는 joinedAt 오름차순)
{ "class": Class, "roster": [ Participant, … ], "serverTime": "…" }
```
관리자 화면은 ~2초 폴링(`startPolling`).

#### (확장) `DELETE /api/admin/classes/{id}/participants/{pid}` → `204`
부적절한 닉네임 제거. 해당 학생 토큰은 이후 401.

#### (확장) `POST /api/admin/classes/{id}/participants/{pid}/reset` → `200 { "participant": Participant }`
진행/miss/hint 과 **손들기(`help`)를 모두 초기화**(`raised=false`, `count=0`, `lastResolvedAt` 삭제).

#### (확장) `POST /api/admin/classes/{id}/participants/{pid}/help/resolve` → `200 { "participant": Participant }`
강사가 도움 요청을 **해결 처리**: `raised` 였다면 `raised=false` + `lastResolvedAt=서버 시각`(누적 `count` 는 유지). 이미 손이 내려가 있으면 아무것도 바꾸지 않고 200(멱등, `lastResolvedAt` 도 그대로). 보관된 클래스에서도 가능. 관리자 토큰 필요(없으면 401, 수강생 토큰이면 403 `forbidden`), 없는 클래스/참여자는 404 `not_found`.

### 공개

#### `GET /api/classes/open`
```json
{ "classes": [ { "id": "c_…", "title": "…", "labId": "…", "labTitle": "…" } ] }   // enrollmentOpen && !archived
```
인증 불필요.

#### `POST /api/classes/{id}/join`
```json
// req
{ "nickname": "민지" }
// 201
{ "token": "…", "expiresAt": "…", "participant": Participant }
```
닉네임: 앞뒤 공백 제거·연속 공백 1칸, 1~20자(코드포인트), 제어문자 금지. 같은 클래스에서 NFKC+소문자 기준 중복이면 409 `nickname_taken`. 클래스가 닫혔거나 종료면 403 `enrollment_closed`.

### 수강생 (Bearer = 수강생 토큰)

#### `GET /api/me` → `Snapshot`
수강생 폴링(대기 화면에서 ~2~3초) 겸 `lastSeenAt` 갱신. 클래스가 archived 여도 200 (`class.archived: true`).

#### `POST /api/me/progress` → `Snapshot`
```json
// req
{ "sectionId": "1-1", "stepId": "1-1-03", "actionIndex": 0, "event": "action" }
```

| event | 의미 | 서버 처리 |
| --- | --- | --- |
| `action` | 이 액션을 방금 올바르게 수행 | `done += 1` (섹션의 마지막 액션이면 그 섹션은 자동으로 완료) |
| `miss` | 핫스팟 밖/오답 클릭 | `metrics.misses += 1` |
| `hint` | 힌트 열람 | `metrics.hints += 1` |
| `sectionComplete` | 섹션 완료 확인(멱등) | `sectionId` 만 필수. 이미 완료면 200, 아니면 409 `section_incomplete` |

**anti-skip 규칙**
- `action`/`miss`/`hint` 는 `(sectionId, stepId, actionIndex)` 가 서버의 **다음 기대 액션(cursor)과 정확히 일치**할 때만 받음. 아니면 **409** `cursor_mismatch`:
  ```json
  { "error": "진행 상태가 서버와 달라요.", "code": "cursor_mismatch",
    "expected": { "sectionId": "1-1", "stepId": "1-1-02", "actionIndex": 1 },
    "snapshot": { … } }
  ```
  `expected` 가 `null` 이면 이미 전부 완료. 클라이언트는 `snapshot` 으로 화면을 다시 맞춥니다. (재전송으로 중복 도착한 `action` 도 이 경로 → 이미 처리된 것이므로 그냥 resync)
- cursor 가 일치해도 해당 섹션 게이트가 닫혀 있으면 **403** `gate_closed`.
- **클라이언트는 이벤트를 한 번에 하나씩, 응답을 받은 뒤 다음을 전송**(직렬 큐). 순서가 어긋나면 위 409 로 복구.
- 종료된 클래스는 403 `class_archived`.

#### `POST /api/me/restart` → `Snapshot`
본문 없음. `done=0, misses=0, hints=0` 으로 초기화(닉네임/토큰 유지). 손이 올라가 있으면 내리되(`raised=false`, 컨텍스트 삭제) 누적 `help.count`/`lastResolvedAt` 은 유지.

#### `POST /api/me/help` → `{ help, serverTime }`
학생이 **손들기(도움 요청)** 를 올리거나 내려요. 진행(cursor/`done`/miss/hint)과 status 에는 **절대 영향 없음** — 게이트가 닫혀 있거나(`waiting_gate`) 시작 전(`not_started`)이어도 허용되고, 이후 `action` 등 진행 이벤트를 보내도 손은 내려가지 않아요(자동 해제 없음).
```json
// req
{ "raised": true }
// 200
{ "help": { "raised": true, "since": "…", "sectionId": "1-1", "stepId": "1-1-03", "count": 1 },
  "serverTime": "…" }
```
- `raised` 는 boolean 필수(아니면 400 `bad_request`). 인증 먼저(401/403 은 기존 규칙).
- `raised:true` → `since`=서버 시각, `sectionId`/`stepId`=요청 시점의 cursor(전부 끝낸 상태면 생략), `count += 1`. `raised:false`(학생이 스스로 취소) → 컨텍스트 삭제, `count`·`lastResolvedAt` 유지.
- **멱등**: 이미 같은 상태면 아무것도 바꾸지 않고 200 으로 현재 `help` 를 돌려줘요(레이트리밋 대상 아님).
- **레이트리밋**: 참가자당 **3초에 1번** 상태 변경(`HELP_MIN_INTERVAL_MS`, 기본 3000). 초과하면 `429 rate_limited` + `{ retryAfterSec }` + `Retry-After` 헤더 — 상태는 그대로. 강사의 `resolve`/`reset` 은 이 제한에 영향을 주지 않아요.
- 보관된 클래스는 403 `class_archived`(올리기/내리기 모두). 변경이 일어나면 `lastSeenAt` 도 갱신돼요.
- 강사는 `GET /api/admin/classes/{id}` 의 `roster[].help` 와 `class.helpCount` 로 확인하고, `.../help/resolve` 로 해결 처리해요. 화면에서 `/api/me` 폴링(`participant.help`)으로 해결 여부(`raised:false` + `lastResolvedAt`)를 알 수 있어요.

> 기존(손들기 도입 전) 참가자 레코드에는 필드가 없어도 동작해요 — `help` 는 항상 기본값(`raised:false`, `count:0`)으로 내려갑니다.

## 계정 · 챌린지 · 포인트 (확장)

> **위의 클래스 모드는 하나도 바뀌지 않아요.** 이 절은 전부 **추가**예요. 사용자는 이메일 + 일회용 코드로 로그인(Microsoft Entra External ID)하고, **챌린지**(`kind: "challenge"` 랩)를 끝까지 완주하면 **한 번만** 포인트를 받아요. 기획/흐름은 [`challenges.md`](challenges.md), 랩 필드는 [`lab-contract.md`](lab-contract.md) "챌린지". 기계 판독용: [`schema/api.openapi.yaml`](../schema/api.openapi.yaml).
>
> 서버 설정 `AUTH_MODE` 가 **없으면** 이 절의 모든 엔드포인트(`/api/account`, `/api/challenges*`, `/api/admin/challenges/*`, `/api/admin/users*`)는 **404 `accounts_disabled`** — 계정 기능을 켜지 않은 기존 배포는 설정 변경 없이 그대로 동작해요. `GET /api/health` 의 응답에는 `accounts: "off" | "entra" | "dev"` 가 **추가**돼요(프런트/배포 점검용).

### 1. 인증 — Bearer 사용자 토큰 (역할 `user`)

| 토큰 | 발급 | 형식 | 역할 | 어디서 |
| --- | --- | --- | --- | --- |
| 관리자 | `POST /api/admin/login` | HMAC `body.sig` (점 2개) | `admin` | `/api/admin/*` 전부 (**챌린지 관리자 API 포함 — 기존 강사 키 토큰 그대로**) |
| 수강생 | `POST /api/classes/{id}/join` | HMAC (점 2개) | `student` | `/api/me*` |
| **사용자** | Entra 가 발급 (SPA 가 MSAL 로 획득) | **JWT** `header.payload.sig` (점 3개) | **`user`** | `/api/account`, `/api/challenges*` |

서버는 점 3개면 사용자 JWT 로, 점 2개면 기존 HMAC 토큰으로 검증해요. 사용자 토큰은 **서버가 발급하지 않고 저장하지도 않아요**(SPA 는 MSAL 이 호출마다 `acquireTokenSilent` 로 얻은 액세스 토큰을 `Authorization` 에 실어요. 우리 코드가 `localStorage` 에 따로 저장하지 않아요).

#### 검증 규칙 (`AUTH_MODE=entra`)

| 검사 | 규칙 |
| --- | --- |
| 크기·형식 | 전체 ≤ 8192자, 점 3개, 각 부분 base64url. 헤더에 `jku`·`x5u`·`jwk`·`crit` 가 있으면 거부 |
| 알고리즘 | **`RS256` 만**. `none`/`HS*`/그 외는 401 (알고리즘 혼동 공격 방지) |
| 서명 | 헤더 `kid` 의 공개 키(JWKS)로 검증. JWKS 는 `ENTRA_JWKS_URI`(생략 시 `ENTRA_ISSUER` 의 OIDC 메타데이터 `jwks_uri`)에서 **https 로만**, 타임아웃 3초 · 응답 ≤ 64KB, **24시간 캐시**. 모르는 `kid` 는 **최대 1분에 1번** 다시 받아 보고, 그래도 없으면 5분간 부정 캐시(서명 키 조회 증폭 방지). 키를 못 가져오고 캐시도 없으면 **503 `auth_unavailable`** |
| `iss` | `ENTRA_ISSUER` 와 **정확히 같음** |
| `aud` | `ENTRA_AUDIENCE`(API 앱 등록의 클라이언트 ID; 쉼표로 여러 값 허용) 중 하나와 같음 |
| `tid` | `ENTRA_TENANT_ID` 와 같음 |
| 시간 | `exp`(없거나 지남 → 401 `token_expired`), `nbf`(미래 → 401 `unauthorized`) — **`USER_TOKEN_SKEW_SEC`(기본 60초, 0~300)** 의 시계 오차 허용. `iat` 는 강제하지 않아요 |
| 버전 | `ver` 가 있으면 `2.0` 이어야 해요(v1 토큰 거부) |
| 식별 | **`oid`**(GUID 형식 필수)를 소문자로 → `userId`. `oid` 가 없으면 401 (`sub` 는 앱마다 달라서 폴백으로 쓰지 않아요) |

이름만 정해 둔 서버 설정(값/자리표시자는 배포 문서·인프라 세션이 정해요):

| 설정 | 설명 |
| --- | --- |
| `AUTH_MODE` | `entra` \| `dev`. **없으면 계정 기능 꺼짐**(위 404 `accounts_disabled`). 그 외 값은 서버 시작 오류 |
| `ENTRA_ISSUER` | 토큰 `iss` 와 정확히 같은 값(https URL). `entra` 에서 필수 |
| `ENTRA_AUDIENCE` | 토큰 `aud` (API 앱 클라이언트 ID). `entra` 에서 필수 |
| `ENTRA_TENANT_ID` | 토큰 `tid` (GUID). `entra` 에서 필수 |
| `ENTRA_JWKS_URI` | 선택. 생략하면 `ENTRA_ISSUER` 의 `/.well-known/openid-configuration` 의 `jwks_uri` 를 써요 |
| `USER_TOKEN_SKEW_SEC` | 시계 오차 허용(초), 기본 60, 0~300 |
| `DEV_AUTH_PUBLIC_KEY` | **`AUTH_MODE=dev` 에서만**. 테스트 토큰 서명 공개 키(PEM, SPKI). `entra` 모드에서 이 값이 있으면 서버가 시작을 거부해요(잔여 테스트 키 신뢰 방지) |
| `CHALLENGE_MIN_SECONDS_PER_ACTION` | 포인트 속도 하한 ([4절](#4-챌린지-사용자)), 기본 `0.8`, 0~10 (0 = 끔) |
| `USER_EVENT_RATE_PER_MIN` · `USER_READ_RATE_PER_MIN` · `USER_ACCOUNT_WRITE_RATE_PER_HOUR` | 사용자별 제한 ([7절](#7-속도-제한--보안--개인정보)), 기본 120 · 120 · 20 |

> `ENTRA_ISSUER`/JWKS 의 정확한 모양(External ID 는 `ciamlogin.com` 도메인)과 이메일/삭제 관련 클레임은 **auth-entra 스파이크가 확인**한 값으로 배포 문서에 적어요. 이 계약은 위 검사를 만족하는 어떤 Entra 토큰이든 받아요. (선택 강화: `azp`/`scp` 검사는 v1 에서는 하지 않아요 — `aud` 로 충분.)

#### `AUTH_MODE=dev` — 개발/테스트 전용

로컬에서 서명한 **RS256 테스트 JWT** 를 받아요. 클레임 규칙은 `entra` 와 같고, 키만 JWKS 대신 `DEV_AUTH_PUBLIC_KEY` 하나를 써요. `iss`/`aud`/`tid` 는 `ENTRA_*` 가 설정돼 있으면 그 값, 없으면 `https://login.dev.local/00000000-0000-0000-0000-000000000000/v2.0` · `hands-on-lab-dev` · `00000000-0000-0000-0000-000000000000` 이에요. 테스트는 **실행할 때마다 일회용 키쌍을 만들어** 토큰을 찍어요(개인 키를 저장소에 두지 않아요).

**운영 설정이면 서버가 시작을 거부해요**(`ConfigError`) — 다음 중 하나라도 해당하면:
`NODE_ENV=production` · Azure 호스팅 환경 변수(`WEBSITE_SITE_NAME` 또는 `WEBSITE_INSTANCE_ID`) 존재 · `ALLOWED_ORIGIN` 에 `localhost` 가 아닌 오리진이 있음 · `DEV_AUTH_PUBLIC_KEY` 없음. 시작할 때 `AUTH_MODE=dev` 경고를 로그에 남겨요.

#### 사용자 식별과 이메일

- 사용자 키는 **`oid` 하나**예요. 이메일은 식별에 쓰지 않아요.
- **이메일은 검증된 토큰 클레임에서만** 가져와요: `email` → (없으면) `preferred_username` 이 `@` 하나를 포함하면 그 값. 소문자·앞뒤 공백 제거, 최대 254자, 기본 형식(`local@domain`)이 아니면 무시. **클라이언트가 보내는 이메일(헤더/본문)은 절대 믿지 않고 받지도 않아요.**
- 액세스 토큰에 이메일 클레임이 없으면 `email: null` 로 저장하고 계정은 이메일 없이 동작해요(UI 는 이메일 없이 닉네임/ID 만 보여 줘요). 관리자 화면 검색/식별을 위해 **Entra 앱 등록에서 액세스 토큰에 `email` 선택 클레임을 켜 두길 권장**(auth-entra 담당).
- 이후 호출에서 클레임이 바뀌어 있으면 저장된 이메일을 갱신해요.

#### 401 / 403 — 기존 계약과 같은 방식

| 상황 | 응답 |
| --- | --- |
| 헤더 없음, 형식 오류, 서명/`iss`/`aud`/`tid`/`nbf`/알고리즘/`oid` 불일치 | **401** `unauthorized` |
| `exp` 지남 | **401** `token_expired` |
| 서명 키(JWKS)를 못 가져옴 | **503** `auth_unavailable` (+ `Retry-After: 5`) |
| **다른 역할**의 유효한 토큰 (관리자/수강생 HMAC 토큰으로 `/api/account`·`/api/challenges*`, 또는 유효한 사용자 JWT 로 `/api/admin/*`·`/api/me*`) | **403** `forbidden` |
| `AUTH_MODE` 꺼짐 | **404** `accounts_disabled` |

프런트의 `api-client` 는 403 `forbidden`(역할 불일치)을 401 과 똑같이 처리해요(해당 역할 토큰 삭제 + `hl:unauthorized` 이벤트, `detail.role === 'user'`) — 이 동작을 그대로 유지해요.

#### 자동 생성 (JIT)

`GET /api/account`(와 챌린지 엔드포인트)가 처음 불렸을 때 `users` 행이 없으면 서버가 만들어요(`createdAt = lastLoginAt = lastSeenAt = 서버 시각`, `nickname = null`, `email` = 클레임에서). 동시에 두 요청이 와도 **조건부 삽입**(이미 있으면 그냥 읽기)이라 한 행만 생겨요. `DELETE` 는 거부만 하고 행을 만들지도 지우지도 않아요.

### 2. 데이터 모델

```jsonc
// User (본인에게만 — 다른 사람의 User 는 어디서도 안 보여요)
{ "id": "3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11",   // = Entra oid (소문자)
  "email": "minji@example.com",                       // 토큰 클레임에서, 없으면 null
  "nickname": "민지",                                 // 아직 안 정했으면 null
  "createdAt": "2026-11-25T02:00:00.000Z",
  "lastLoginAt": "2026-11-25T02:00:00.000Z" }         // GET /api/account 가 마지막으로 처리된 시각 (10분 이내 재호출은 갱신 안 함)

// Points
{ "total": 120, "challengesCompleted": 3 }            // 장부(pointledger) 합계 / 행 수

// ChallengeState — "현재 실행(run)" 진도 + "완주 기록"
{ "status": "not_started" | "in_progress" | "completed",
  "doneActions": 4,                 // 현재 실행에서 끝낸 액션 수 (restart 하면 0)
  "percent": 33,                    // round(doneActions / totalActions × 100)
  "completed": false,               // 장부에 완주 기록(포인트)이 있는가 — 허브에서 초록으로 보이는 기준
  "completedAt": "…",               // completed 일 때만 (최초 완주 시각)
  "pointsAwarded": 0,               // 장부에 기록된 이 챌린지의 포인트 (미완주 0)
  "runFinished": false }            // 현재 실행이 마지막 액션까지 끝났는가 (doneActions == totalActions)

// ChallengeItem — 정적 정보는 labs/index.json 과 같은 값 (썸네일/뷰포트는 매니페스트에서 읽어요)
{ "id": "ch-copilot-first-prompt", "title": "첫 프롬프트 보내기", "subtitle": "…", "summary": "…",
  "order": 1, "category": "copilot-cowork", "points": 50, "estMinutes": 10, "tags": ["copilot", "입문"], "totalActions": 12,
  "state": ChallengeState }

// ChallengeSnapshot — 한 챌린지의 상태 + 다음 액션 (progress 409 의 snapshot 도 이것)
{ "challenge": ChallengeItem,
  "cursor": { "sectionId": "1-1", "stepId": "1-1-03", "actionIndex": 0 },   // 다음에 수행할 액션, 실행이 끝났으면 null
  "points": { "total": 120 },
  "serverTime": "2026-11-25T02:07:18.978Z" }
```

`state.status` 계산(위에서부터 첫 일치): **장부에 기록 있음 → `completed`** (다시 하는 중이어도 계속 `completed`, `doneActions` 만 이번 실행 진도) · `doneActions == 0` → `not_started` · 그 외 `in_progress` (실행이 끝났지만 `too_fast` 로 포인트가 인정되지 않은 경우도 `in_progress` + `runFinished: true` → UI 는 "다시 해 볼까요?" 로 `restart` 를 안내).

**게임 챌린지(매니페스트 `game`)는 달라요 — 최고 점수 방식.** 장부 행 하나가 **최고 점수**(`points` = `floor(챌린지 points × 맞힌 문제 수 ÷ rounds)`, 올라가기만 해요)이고 `bestRounds` 를 함께 기록해요. 그래서 `Points.total` 은 챌린지별 최고 점수의 합, `Points.challengesCompleted` 는 **만점인 챌린지 수**예요. `ChallengeState` 는 `completed` = **만점**일 때만 `true`, 부분 점수는 `in_progress` 이고 아래 필드가 더해져요(일반 챌린지에는 없어요):
```jsonc
{ "bestRounds": 6, "bestPoints": 90,   // 최고 도전에서 맞힌 문제 수 / 최고 점수(= pointsAwarded)
  "percent": 40 }                      // 게임은 round(bestRounds / totalActions × 100)
```
`bestRounds` 가 없는 옛 장부 행과 `points` 가 챌린지 만점과 같거나 높은 행은 **만점**으로 읽어요(`api/src/game.ts` `bestRoundsOf`). 자세히: [`game-challenge.md`](game-challenge.md) "무제한 재도전 + 최고 점수".

정적 필드 기본값(JSON 타입을 고정하기 위해): 매니페스트에 없으면 `subtitle`/`summary` = `""`, `tags` = `[]`, `order` = `9999`. **`category`**(허브·강사 화면의 구간 id)는 매니페스트에 있을 때만 응답에 실려요 — 서버는 모양(`^[a-z0-9][a-z0-9-]{0,31}$`)만 확인하고 값 목록은 모르기 때문에, 더 새로운 매니페스트의 모르는 구간 id 도 그대로 내려가고 화면이 "기타" 로 보여 줘요. 응답에 없으면 화면이 `labs/index.json` 의 값을 써요.

### 3. 계정 엔드포인트 (Bearer = 사용자 토큰)

#### `GET /api/account`
```json
// 200
{ "user": { "id": "3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11", "email": "minji@example.com", "nickname": null,
            "createdAt": "2026-11-25T02:00:00.000Z", "lastLoginAt": "2026-11-25T02:00:00.000Z" },
  "points": { "total": 0, "challengesCompleted": 0 },
  "serverTime": "2026-11-25T02:00:00.100Z" }
```
첫 호출이면 사용자를 만들어요(JIT). `lastSeenAt` 은 모든 사용자 호출에서 **최대 60초에 1번** 갱신해요(`lastLoginAt` 은 이 엔드포인트에서 10분 간격).

#### `PATCH /api/account`
```json
// req
{ "nickname": "민지" }
// 200  (GET /api/account 와 같은 모양)
```
- 규칙은 **클래스 닉네임과 같아요**(`parseNickname`): NFC 정규화 → 앞뒤 공백 제거 · 연속 공백 1칸 → **1~20자(코드포인트)**, `<` `>` 금지, 제어 문자(`Cc`)와 서식 문자(`Cf` — 양방향 제어·제로폭 공백 등) 금지(이모지/인도계 문자에 쓰는 ZWJ·ZWNJ 는 허용). 위반 시 400 `bad_request`.
- **계정 닉네임은 유일해요** — 기념품을 닉네임으로 확인해 나눠 주기 때문이에요. 비교는 NFKC + 소문자 + 연속 공백 1칸 + 제로폭 접합 문자 제거로 접은 값이에요(`Minji` · `minji` · 전각 `ＭＩＮＪＩ` 는 같은 이름). 다른 사용자가 이미 쓰는 이름이면 **409 `nickname_taken`**("이미 다른 분이 쓰고 있는 닉네임이에요. 다른 닉네임을 입력해 주세요.")이고 저장되지 않아요. 내 이름을 다시 보내거나 대소문자만 바꾸는 것은 200이에요. 이 규칙이 생기기 전에 같은 이름을 쓰던 사용자는 그대로 두고, **새로 정하거나 바꿀 때만** 막아요. 구현은 `api/src/nickname-index.ts`(아래 "Table Storage 스키마" 참고).
- 같은 값을 다시 보내도 200(멱등). `nickname` 외 필드는 무시/거부(400)해요 — 이메일은 바꿀 수 없어요.

#### `DELETE /api/account` → `403` (항상 거부)
**사용자는 자기 계정을 직접 삭제할 수 없어요.** 행사가 끝난 뒤 운영자가 통계를 내려받고 나서 관리자 화면에서 사용자를 삭제하므로(`DELETE /api/admin/users/{id}`, 아래 "사용자 관리"), 학습자가 먼저 지워 통계가 사라지는 일을 막아요.
- 유효한 **사용자 토큰**이면 `403 { "error": "계정 삭제는 운영자가 도와드려요.", "code": "account_delete_disabled" }`. 요청은 인증만 하고 **행을 읽거나 만들거나 지우지 않아요**(사용자 속도 제한 카운터도 올리지 않아요).
- 토큰이 없거나 틀리면 401, 관리자·수강생 토큰이면 `403 forbidden`, `AUTH_MODE` 가 꺼져 있으면 404 `accounts_disabled` — 다른 `/api/account` 엔드포인트와 같아요.
- 프런트(허브 내 메뉴)에는 계정 삭제 항목이 없어요. 옛 화면이 열려 있을 때 눌러도 위 403 문구가 그대로 보여요(`account_delete_disabled` 는 로그인 화면으로 보내지 않아요).
- **Entra 쪽 계정 삭제는 이 API 가 하지 않아요**(best-effort, 별도 문서 — Graph 권한이 필요해요). 운영자 삭제 뒤에도 같은 로그인 토큰은 유효하므로 **같은 계정으로 다음에 API 를 부르면 빈 새 계정이 JIT 로 만들어져요**(`createdAt` 이 새 값).

### 4. 챌린지 (사용자)

챌린지 목록의 출처는 매니페스트(`labs/index.json` 의 `kind === 'challenge'`)예요. **공개 여부** = `challengeconfig` 의 관리자 덮어쓰기(`published`)가 있으면 그 값, 없으면 `status === 'published'`. 공개가 아니거나 챌린지가 아닌 id 는 **404 `not_found`**(챌린지 엔드포인트에서 존재 여부를 구분하지 않아요).

#### `GET /api/challenges`
```json
// 200   (order 오름차순 → id)
{ "challenges": [
    { "id": "ch-copilot-first-prompt", "title": "첫 프롬프트 보내기", "subtitle": "Copilot 에게 첫 질문을 해 봐요",
      "summary": "버튼을 누르고 문장을 입력해요.", "order": 1, "points": 50, "estMinutes": 10, "tags": ["copilot", "입문"], "totalActions": 12,
      "state": { "status": "completed", "doneActions": 0, "percent": 0, "completed": true,
                 "completedAt": "2026-11-25T02:20:00.000Z", "pointsAwarded": 50, "runFinished": false } },
    { "id": "ch-excel-pivot", "title": "…", "subtitle": "…", "summary": "…", "order": 2, "points": 80, "estMinutes": 12, "tags": [], "totalActions": 15,
      "state": { "status": "not_started", "doneActions": 0, "percent": 0, "completed": false, "pointsAwarded": 0, "runFinished": false } } ],
  "points": { "total": 50 },
  "serverTime": "2026-11-25T02:30:00.000Z" }
```
로그인하지 않아도 허브의 **정적 목록은 `labs/index.json` 으로** 그릴 수 있어요(API 는 상태가 필요할 때만).

#### `GET /api/challenges/{id}` → `ChallengeSnapshot`
위 `ChallengeItem` + `cursor` + `points.total` + `serverTime`. 현재 실행이 **다른 `version`** 에서 시작된 것이면 그 실행은 없는 것으로(`done=0`) 보여 줘요([랩 버전 변경](#랩-버전이-바뀌면)) — 조회는 저장소를 바꾸지 않아도 돼요.

#### `POST /api/challenges/{id}/progress` → `ChallengeSnapshot` (+ `completion`)
```json
// req — /api/me/progress 와 같은 이벤트. sectionId 는 선택(보내면 챌린지의 유일한 섹션이어야 함, 아니면 400)
{ "stepId": "1-1-03", "actionIndex": 0, "event": "action" }
```

| event | 의미 | 서버 처리 |
| --- | --- | --- |
| `action` | 이 액션을 방금 올바르게 수행 | `done += 1` (첫 액션이면 `runStartedAt = 서버 시각`) |
| `miss` | 핫스팟 밖/오답 | `misses += 1` |
| `hint` | 힌트 열람 | `hints += 1` |

`sectionComplete` 는 없어요(섹션이 하나라 마지막 액션이 곧 완주) — 보내면 400.

**anti-skip 규칙은 `/api/me/progress` 와 똑같아요.** `(stepId, actionIndex)` 가 서버의 **다음 기대 액션**과 정확히 같을 때만 받고, 아니면 **409** `cursor_mismatch`:
```json
{ "error": "진행 상태가 서버와 달라요.", "code": "cursor_mismatch",
  "expected": { "sectionId": "1-1", "stepId": "1-1-02", "actionIndex": 1 },     // 실행이 끝났으면 null
  "snapshot": ChallengeSnapshot }
```
이벤트는 **한 번에 하나씩 응답을 받은 뒤** 보내요(직렬 큐). 게이트(`gate_closed`)/`class_archived` 는 챌린지에 없어요.

```json
// 200 — 마지막 액션을 받아들인 요청에만 completion 이 있어요
{ "challenge": { "id": "ch-copilot-first-prompt", "title": "첫 프롬프트 보내기", "subtitle": "Copilot 에게 첫 질문을 해 봐요", "summary": "버튼을 누르고 문장을 입력해요.",
                "order": 1, "points": 50, "estMinutes": 10, "tags": ["copilot", "입문"], "totalActions": 12,
                "state": { "status": "completed", "doneActions": 12, "percent": 100, "completed": true,
                           "completedAt": "2026-11-25T02:20:00.000Z", "pointsAwarded": 50, "runFinished": true } },
  "cursor": null,
  "points": { "total": 170 },
  "serverTime": "2026-11-25T02:20:00.000Z",
  "completion": { "completed": true, "firstTime": true, "awarded": true, "pointsAwarded": 50, "totalPoints": 170 } }
```

`completion` (이번 실행이 마지막 액션까지 끝난 **바로 그 요청**의 응답에만):

| 필드 | 설명 |
| --- | --- |
| `completed` | 항상 `true` — 이번 실행이 끝났어요 |
| `firstTime` | 이 요청이 **완주 기록(장부 행)을 처음 만들어 포인트를 지급했는가** (= `awarded`) |
| `awarded` | 포인트가 이 요청에서 지급됐는가 |
| `pointsAwarded` | 이 요청에서 새로 받은 포인트 (`awarded: false` 이면 0) |
| `totalPoints` | 이 요청 이후 내 포인트 합계 |
| `reason` | `awarded: false` 일 때만: `"already_completed"`(이미 완주한 챌린지를 다시 끝냄) \| `"too_fast"`(속도 하한 미달) |

**포인트 규칙 (정확히)**

1. **한 챌린지당 한 번.** 장부 `(userId, challengeId)` 행의 **조건부 삽입**(없을 때만 생성, `If-None-Match: *` 의미)이 유일한 지급 게이트예요. 같은 사용자가 두 탭/재전송/동시 요청으로 마지막 액션을 보내도 행은 하나만 생기고 나머지는 `already_completed` 예요. 지급 포인트는 **그때의 `points`** 로 장부에 고정돼요(나중에 랩의 `points` 를 바꿔도 이미 받은 포인트는 그대로).
2. **다시 하기**: 완주한 챌린지도 다시 할 수 있고(같은 엄격 규칙), 끝까지 가면 `completion = { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints, reason: "already_completed" }`. 포인트 변화 없음.
3. **속도 하한 `minSecondsPerAction` (기본 0.8초, `CHALLENGE_MIN_SECONDS_PER_ACTION`)**: 마지막 액션을 받아들이는 순간 `경과 = 서버 now − runStartedAt`(첫 `action` 이 수락된 시각)이고 `경과 < minSecondsPerAction × (totalActions − 1)` 이면 **지급하지 않아요** → `completion = { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints, reason: "too_fast" }`, **장부 행을 만들지 않아요**. (액션 사이 간격이 `totalActions − 1` 개라서 `totalActions` 가 아니라 `totalActions − 1` 로 곱해요. `totalActions == 1` 이면 하한 없음.) 사용자는 `restart` 로 다시 할 수 있어요. 이미 완주한 챌린지(`already_completed`)에는 이 검사를 하지 않아요. 시각은 **서버 시계만** 써요(클라이언트 시각 무시). **게임 챌린지**는 매니페스트 `game.minSecondsPerRound` 가 더 크면 그 값을 써요(`max(전체 설정, game.minSecondsPerRound)`); 전체 설정이 `0`(끔)이면 게임도 꺼져요 — [`game-challenge.md`](game-challenge.md).
4. 마지막 액션을 받아들인 뒤 서버 처리 순서: ① `done`(=`totalActions`)·`runResult` 를 **ETag(If-Match)로 한 번에** 기록 → ② 지급 대상이면 장부 조건부 삽입 → ③ `runResult` 를 `awarded`/`already_completed` 로 갱신. ①~② 사이에 서버가 죽으면 `runResult = "pending"` 으로 남으니, **다음 `GET`/`progress`/`restart` 호출이 ② 를 이어서 수행**해요(멱등 — 포인트는 절대 사라지거나 중복되지 않아요).
5. 재전송으로 마지막 `action` 이 한 번 더 도착하면 실행이 이미 끝났으므로 **409 `cursor_mismatch` + `expected: null` + 스냅샷**(`state.completed: true`)이에요 — 클라이언트는 `completion` 을 못 받았어도 스냅샷의 `state.completed`/`pointsAwarded` 로 완주 화면을 그려요.

#### `POST /api/challenges/{id}/restart` → `ChallengeSnapshot`
본문 없음. 현재 실행을 `done=0, misses=0, hints=0, runStartedAt=지움` 으로 되돌려요. **완주 기록(장부)과 `completedAt`/`pointsAwarded` 는 그대로**라 `state.completed` 가 유지돼요(다시 하기 연습용 / `too_fast` 다시 하기). 이미 처음 상태면 그대로 200(멱등).

#### (게임 챌린지) `POST /api/challenges/{id}/game/attempt` → `{ attempt, order, rounds, serverTime }`
매니페스트에 `game` 이 있는 챌린지만(아니면 `404`). 본문 없음. 새 플레이 한 번의 **문제 순서**를 서버가 뽑아 줘요(정답 없음).
- `attempt`: 서버가 HMAC 으로 서명한 불투명 토큰(사용자·챌린지·순서를 묶어요, 24시간). 라운드마다 `progress` 에 다시 보내요.
- `order`: 문제 `id` 배열(이웃한 두 문제의 정답 선로가 같지 않게 섞어요). `rounds`: 라운드 수.
- 서버에 이 게임의 정답 키가 없거나 문제 수가 `totalActions` 와 다르면 `503 game_unavailable`. 사용자별 이벤트 한도(`USER_EVENT_RATE_PER_MIN`)를 같이 써요.

#### (게임 챌린지) `progress` 의 판정 확장
게임 챌린지의 `POST /api/challenges/{id}/progress` 는 **서버가 정답을 판정**해요. `event: "action"` 에 아래 필드를 같이 보내야 하고, `miss`·`hint`·필드 없는 `action` 은 `400 judge_required` 예요.
```json
// req
{ "stepId": "1-1-03", "actionIndex": 0, "event": "action", "attempt": "<game/attempt 의 attempt>", "question": 7, "lane": 2 }
// 200 — 평소 ChallengeSnapshot(+ 마지막 정답이면 completion) + judge
{ "...": "ChallengeSnapshot", "judge": { "correct": true, "answer": 2, "explanation": "…" } }
```
- 검사 순서: 형식(`lane` 은 `0..choices-1` 정수, `question` 정수) → 토큰(`400 attempt_invalid` 위조·다른 사용자/챌린지 · `400 attempt_expired` 24시간 지남) → **커서**(409 `cursor_mismatch`, 위 규칙 그대로) → `question` 이 서버 순서의 지금 문제와 같은지(`400 question_mismatch`) → 판정.
- **정답**: 평소 `action` 처럼 `done += 1`. 그리고 **최고 점수 장부**를 올려요: 점수 `floor(points × done ÷ totalActions)` 가 장부의 `points` 보다 높으면(그리고 `game.minSecondsPerRound × (done − 1)` 보다 빨리 도달한 게 아니면) 장부 행을 **먼저** 올리고(없으면 조건부 삽입, 있으면 etag 조건부 갱신) 그다음 진행을 써요. 마지막 문제를 맞힌 요청의 응답에만 `completion`(아래).
- **오답**: `200`, `judge.correct = false`, `misses += 1`, **`done = 0` 으로 처음부터**(`runStartedAt` 지움). 장부는 그대로예요(그때까지 맞힌 만큼이 최고 점수로 남아요). 응답 스냅샷은 되돌아간 상태예요. **`game.lives` ≥ 2 인 게임만 다르게**: 이번 판의 틀린 횟수(`wrongInRun`)가 `lives` 보다 작으면 오답을 **봐줘요** — `misses += 1` 과 `wrongInRun += 1`, `done += 1`(다음 라운드로 이어져요, 그 문제는 다시 안 나와요), 장부는 그대로, `judge` 에 `wrong`(이번 판의 틀린 횟수)·`ended: false`. `lives` 번째 오답은 위처럼 처음부터이고 `ended: true`예요. 이 게임의 최고 점수는 `floor(points × (done − wrongInRun) ÷ totalActions)`(맞힌 수)이고, 봐준 오답이 있는 판이 끝까지 가면 `completion` 은 없어요(만점이 아니에요). 자세히: [`game-challenge.md`](game-challenge.md) "목숨".
- `judge.answer`/`explanation` 은 **판정이 끝난 문제에 대해서만** 나가요. 정답 키는 API 패키지에만 있고 사이트 파일에는 없어요.
- 게임 챌린지의 `completion`: `{ completed: true, firstTime, awarded, pointsAwarded, totalPoints, reason? }` — `pointsAwarded` 는 **그 요청으로 더해진** 점수(마지막 몫), `awarded = pointsAwarded > 0`, `reason` 은 `already_completed`(이미 만점이거나 더 높지 않음) \| `too_fast`. 일반 챌린지의 "처음 한 번만 받는 150점" 의미는 게임에는 없어요.
- 챌린지 `version`·기존 챌린지의 동작은 바뀌지 않아요.

#### (게임 챌린지, 시간 제한) `POST /api/challenges/{id}/game/round` → `{ ticket, maxSeconds, serverTime }`
매니페스트 `game.maxSecondsPerRound`(정수 3~120)가 있는 게임 챌린지만(아니면 `404`). 시간 제한이 **없는** 게임은 이 필드도 이 API 도 없고 위 규칙이 그대로예요.
```json
// req — 한 라운드의 카운트다운이 시작될 때
{ "attempt": "<game/attempt 의 attempt>", "round": 3, "question": 7 }
// 200
{ "ticket": "<서명된 토큰>", "maxSeconds": 10, "serverTime": "2026-12-02T02:00:00.000Z" }
```
- `ticket`: 사용자·챌린지·시도(`attempt`)·라운드·문제를 묶고 **서버의 지금 시각**을 찍은 HMAC 토큰(서버는 아무것도 저장하지 않아요). 이 라운드의 판정 요청에 `ticket` 으로 다시 보내요.
- 검사: `round` 는 `1..totalActions` 정수, `question` 정수, 토큰(`400 attempt_invalid`·`attempt_expired`), `question` 이 `order[round − 1]` 인지(`400 question_mismatch`). 사용자별 이벤트 한도를 같이 써요.
- **시간 초과 규칙**: 판정 요청의 서버 시각이 `ticket` 시각 + `maxSeconds` + **4초(여유)** 보다 늦으면 **시간 초과 오답**이에요 — 고른 선택이 정답이어도 `judge.correct = false`, `judge.timeout = true`, `misses += 1`, **`done = 0` 으로 처음부터**, 정답·해설은 오답과 똑같이 알려 줘요(고른 보기가 왜 아닌지 줄은 없어요). 기준 시계는 **서버 시계뿐**이에요.
- **선택 없음**: 시간 제한 게임은 `lane` 없이(`lane` 생략·`null`) 또는 `timeout: true` 로 보내는 판정을 `400` 이 아니라 같은 시간 초과 오답으로 처리해요(티켓 없이도). `lane` 이 있는데 범위 밖이면 이전처럼 `400`.
- **티켓은 한 번만**: 판정에 쓰는 티켓은 그 실행의 마지막 이벤트(`lastEventAt`, 맞힘·오답·다시 시작 모두)보다 **새로** 받은 것이어야 해요. 아니면 `400 round_invalid`(티켓 없음·위조·다른 라운드/문제/시도/사용자 포함) — 아무것도 기록하지 않아요. 그래서 오답·다시 시작 뒤에는 새 티켓(= 새 시계)이 필요하고, 미리 받아 둔 티켓으로 다음 라운드의 시간을 앞당길 수 없어요.
- 검사 순서(판정): 형식 → 토큰 → 커서 → `question_mismatch` → (시간 제한 게임) 티켓 → 판정. 최소 시간(`minSecondsPerRound`)·분당 한도·150점/최고 점수 규칙은 그대로예요.
- 서버는 라운드가 **화면에 보인 시각**을 알 수 없어요(문제 글은 정적 파일). 그래서 시계는 게임이 알려 주는 시작 시각(티켓)부터 재요. 화면 타이머를 멈추거나 늘려 점수를 받는 건 막지만, 문제를 미리 읽고 티켓을 늦게 받는 직접 호출은 서버가 알 수 없어요.

게임 챌린지 전체 설명: [`game-challenge.md`](game-challenge.md).

#### (시험 챌린지) `POST /api/challenges/{id}/exam/attempt` → `{ attempt, bundles, questions, rounds, serverTime }`
매니페스트 `game.kind: "exam"` 이고 서버에 시험 키가 있는 챌린지만(아니면 `404`, 키가 매니페스트와 안 맞으면 `503 game_unavailable`). 본문은 없거나 `{ "previous": "<이전 attempt>" }`(그 시험지의 구성은 다시 뽑지 않아요).
- `attempt`: HMAC 서명 토큰(사용자·챌린지·묶음 순서·발급 시각·무작위 값, 24시간). `bundles`: 묶음 id 배열(지문 묶음은 쪼개지 않아요). `questions`: 문항 `id` 배열(보기 순서는 그대로). 정답 없음.
- 사용자별 이벤트 한도를 같이 써요.

#### (시험 챌린지) `POST /api/challenges/{id}/exam/submit` → `ChallengeSnapshot + result`
```json
// req — answers: 문항 수만큼, 각 0..4 정수 또는 null(안 푼 문항)
{ "attempt": "<exam/attempt 의 attempt>", "answers": [2, null, 0, 4, 1, 3, 0, 2, 1, 4] }
// 200
{ "...": "ChallengeSnapshot", "result": { "correct": 7, "total": 10, "score": 105,
  "items": [{ "n": 1, "qid": 12, "chosen": 2, "answer": 2, "correct": true, "explanation": "…" }],
  "sources": [{ "title": "…", "questions": [1, 2] }],
  "credit": { "awarded": true, "pointsAwarded": 105, "totalPoints": 105 } } }
```
- 점수 = `15 × correct`(`floor(points × correct ÷ total)`), 게임과 같은 **최고 점수 장부**를 올려요(줄지 않아요, 10개 모두 맞힌 경우만 `completed`). `credit.reason`: `already_completed`(더 높지 않음) \| `too_fast`(받은 지 `minSecondsPerRound × rounds` 초 안에 제출 — 채점은 하되 점수 없음).
- `400 attempt_invalid`·`attempt_expired`(토큰), `400`(`answers` 모양), **`409 attempt_used`**(이미 채점한 시험지이거나 더 새로운 시험지가 있어요). 같은 토큰 + 같은 답을 다시 보내면 `200` + `result.replayed: true` 이고 아무것도 쓰지 않아요.
- 정답·해설(`answer`·`explanation`)은 **이 응답에만** 있어요.
- 시험 챌린지의 `progress`·`game/attempt`·`game/round` 는 `400 exam_submit_required` 예요. 다른 챌린지의 동작은 바뀌지 않아요. 전체 설명: [`exam-challenge.md`](exam-challenge.md).

#### 랩 버전이 바뀌면
`challengeprogress.version` 은 실행을 시작할 때의 매니페스트 `version` 이에요. 챌린지 구조(스텝/액션 수)가 바뀐 새 `version` 이 배포되면 서버는 **진행 중이던 실행을 버리고**(읽을 때는 `done=0` 으로 취급, 다음 쓰기 이벤트에서 `done`/`misses`/`hints`/`runStartedAt` 을 초기화하고 새 `version` 으로 저장) 새 구조로 다시 시작시켜요. 장부(완주/포인트)는 유지돼요.

### 5. 관리자 — 챌린지 모드 (Bearer = **기존 강사 키 토큰**)

401/403/404 규칙은 클래스 관리자 API 와 같아요(수강생·사용자 토큰이면 403 `forbidden`). 사용자의 **이메일을 보는 것은 관리자뿐**이에요.

#### `GET /api/admin/challenges/stats`
```json
{ "users": { "total": 128, "activeLast7d": 41 },
  "challenges": [
    { "id": "ch-copilot-first-prompt", "title": "첫 프롬프트 보내기", "points": 50, "published": true,
      "started": 40, "completed": 31, "completionRate": 0.775, "avgSeconds": 742, "p50Seconds": 690 } ],
  "pointsDistribution": { "totalPointsAwarded": 5400,
    "buckets": [ { "label": "0", "min": 0, "max": 0, "users": 20 }, { "label": "1-49", "min": 1, "max": 49, "users": 18 },
                 { "label": "50-99", "min": 50, "max": 99, "users": 40 }, { "label": "100-199", "min": 100, "max": 199, "users": 30 },
                 { "label": "200-499", "min": 200, "max": 499, "users": 15 }, { "label": "500+", "min": 500, "max": null, "users": 5 } ] },
  "serverTime": "2026-11-25T02:30:00.000Z" }
```
- `users.activeLast7d` = `lastSeenAt` 이 7일 이내인 사용자. `users.total` = `users` 행 수.
- 챌린지별: `started` = 액션을 한 번이라도 수락받은(`firstStartedAt` 있음) 사용자 수, `completed` = 장부 행 수, `completionRate = completed / started`(0~1, 소수 3자리, `started = 0` 이면 0), `avgSeconds`/`p50Seconds` = 장부에 기록된 **지급된 실행의 소요 시간**(`durationSec`)의 평균/중앙값(정수 초, 완주자가 없으면 `null`; `p50Seconds` 는 서버가 생략할 수 있어요). 공개되지 않은 챌린지도 `published: false` 로 포함돼요.
- `pointsDistribution.buckets` 는 **고정 6개**(위 예시) — 사용자 포인트 합계 기준, `min`/`max` 포함, 마지막 `max` 는 `null`. 합계는 `users.total` 과 같아요.
- 서버는 계산 결과를 **최대 30초 캐시**할 수 있어요(응답은 `no-store`, `serverTime` 은 응답 시각). 관리자 화면은 ≥ 5초 간격으로 폴링하세요.

- 게임 챌린지(`game`): **점수 있는 사람**과 **만점**이 달라서 통계 항목에 `game: true`, `scored`(장부 행이 있는 사용자 수), `avgBestPoints`(최고 점수 평균)가 더해지고, `completed` · `completionRate` · `avgSeconds` · `p50Seconds` 는 **만점**만 세요.

#### `GET /api/admin/report?from=&to=` (익명 사용 현황 리포트, 관리자 전용)
강사 화면의 **리포트 칸**(`/admin/?view=report`)이 쓰는 **익명 집계**예요. **숫자만** 돌려주고 이메일 · 닉네임 · 사용자 ID 는 어디에도 없어요(응답 · 로그 · 오류 메시지 모두). 사용자 수십~수백 명 규모라 서버가 테이블을 스캔해서 한 번에 계산해요(캐시 없음, `no-store`). 시간은 모두 **한국 시간(KST)** 이에요.

| 쿼리 | 설명 |
| --- | --- |
| `from`, `to` | 선택. KST 날짜 `YYYY-MM-DD`(둘 다 **포함**). 없으면 처음부터 / 지금까지. 형식이 틀리거나 달력에 없는 날짜, `from` > `to`, 400일 초과는 400 `bad_request` |

```json
{ "version": 1, "generatedAt": "2026-12-16T09:00:00.000Z", "generatedAtKst": "2026-12-16 18:00", "timezone": "Asia/Seoul",
  "period": { "from": null, "to": null, "firstActivity": "2026-12-15", "lastActivity": "2026-12-16" },
  "totals": { "users": 120, "joined": 120, "participants": 96, "participationRate": 0.8, "completions": 210,
              "avgCompleted": 1.8, "avgPoints": 171.2, "pointsAwarded": 20544, "prizesReceived": 30, "prizesPending": 90 },
  "summary": { "participants": 96, "signups": 120, "playUsers": 70, "avgPlaySeconds": 4320, "avgChallengeSeconds": 610,
               "avgPoints": 214, "maxPoints": 2380, "maxPossiblePoints": 2700, "avgCompletedPerUser": 2.2, "challengeCount": 20,
               "tiers": [ { "min": 800, "users": 12, "share": 0.125 }, { "min": 1600, "users": 5, "share": 0.052 }, { "min": 2000, "users": 2, "share": 0.021 } ] },
  "timeline": { "unit": "hour", "buckets": [ { "t": "2026-12-15T10", "signups": 12, "starts": 20, "completes": 8 } ] },
  "hourly": { "days": [ { "date": "2026-12-15", "signups": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 12, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "starts": [ /* 24개 */ ], "completes": [ /* 24개 */ ], "access": [ /* 24개 */ ] } ] },
  "challenges": [ { "id": "ch-…", "title": "…", "kind": "click", "points": 50, "published": true, "total": 14, "started": 40, "completed": 31,
                    "completionRate": 0.775, "avgSeconds": 742, "p50Seconds": 690, "popularityRank": 1,
                    "dropoff": [ { "label": "0~25%", "min": 0, "max": 25, "users": 3 }, { "label": "25~50%", "min": 25, "max": 50, "users": 2 }, { "label": "50~75%", "min": 50, "max": 75, "users": 3 }, { "label": "75~100%", "min": 75, "max": 100, "users": 1 } ],
                    "score": null } ],
  "categories": [ { "id": "copilot-cowork", "label": "코파일럿 · 코워크", "challengeIds": ["ch-…"], "challengeCount": 9, "completions": 120, "completionShare": 0.571,
                    "completedUsers": 70, "startedUsers": 90, "scoredUsers": 70, "completionRate": 0.778, "pointsAwarded": 6400,
                    "avgPerChallenge": 13.3, "avgCompletionRate": 0.148 } ],
  "quiz": { "maxPoints": 750, "participants": 80, "avgPoints": 312.5, "distribution": [ { "label": "0", "min": 0, "max": 0, "users": 5 }, { "label": "1~150", "min": 1, "max": 150, "users": 20 } ] },
  "questions": [ { "challengeId": "ch-copilot-quiz-blocks", "challengeTitle": "…", "qid": 61, "label": "문제 61", "attempts": 40, "wrong": 22, "wrongRate": 0.55, "rank": 1 } ],
  "distributions": { "completed": [ { "count": 0, "users": 24 }, { "count": 1, "users": 40 } ], "points": [ { "label": "0", "min": 0, "max": 0, "users": 20 } ] },
  "events": { "available": true, "count": 1432, "since": "2026-12-15 15:40", "incomplete": true, "dailyAccess": [ { "date": "2026-12-15", "users": 96, "logins": 130 } ], "returning": { "loginUsers": 100, "returningUsers": 41 },
              "retries": [ { "challengeId": "ch-…", "challengeTitle": "…", "runStarts": 60, "users": 40, "retryUsers": 12 } ],
              "plays": [ { "challengeId": "ch-copilot-quiz-blocks", "challengeTitle": "…", "kind": "game", "plays": 80, "avgScore": 4.2, "perfect": 6, "over": 74, "examDone": 0 } ] } }
```
- **기간은 "사건이 일어난 시각"에 거는 창**이에요: `users` = 창이 끝나기 전에 가입한 사용자, `joined` = 창 안에서 가입한 사용자, 시작 · 완주 · 포인트는 창 안에서 일어난 것만 세요. "막힌 지점"은 창 안에서 시작한 실행의 **지금** 상태예요.
- **데이터 출처**: 가입 · 시작 · 완주 시각, 소요 시간, 진행 위치, 포인트, 상품 수령은 **기존 테이블**(`users.createdAt` · `challengeprogress.firstStartedAt`/`done` · `pointledger.awardedAt`/`durationSec` · `userprizes`)에서 읽어서 **과거 기록도 포함**돼요. `useractivity` 이벤트(활동 기록)에서만 오는 것: 문제별 오답(`questions`), 날짜별 접속과 재접속(`events.dailyAccess`/`returning`), 다시 시도(`events.retries`), 게임 한 판 결과(`events.plays`). 이벤트가 하나도 없으면 `events.available: false` 이고 위 항목은 빈 배열이에요 — 화면은 "기록 시작 전이라 데이터가 없어요"라고 보여 줘요.
- `challenges[].kind`: `click`(따라 하기) · `game` · `exam`. 게임 · 시험은 **만점**을 `completed` 로 세고(`completionRate` = 만점 / 시작), `score` 에 사람별 최고 점수 분포(`distribution[score].users`, 시작했지만 점수가 없으면 0점), 평균, 만점 수 · 만점률이 와요. `click` 은 `dropoff`(끝내지 못한 사람이 실행의 몇 %까지 갔는지 4구간) 가 와요. 공개되지 않았고 기록도 없는 챌린지는 빠져요. `popularityRank` = 시작한 사람이 많은 순(없으면 `null`).
- `questions`: 게임 · 시험 문제별 시도 · 오답 · 오답률, **오답률 높은 순**(같으면 오답 수 · 시도 수 · 챌린지 id). 시간 초과와 시험에서 안 푼 문항도 오답으로 세요. 정답이나 해설은 담지 않아요(문제 **번호**만; 문제 문장은 강사 화면이 공개 랩 파일에서 읽어 붙여요).
- `categories` (**추가 필드**, 기존 필드는 그대로): 허브 구간(`manifest category`)별 집계예요. 순서는 화면 순서(`copilot-cowork` · `code-runtime` · `studio-agent365` · `quiz`)로 **항상 4개**(기록이 없어도 0 으로) 오고, 매니페스트에 `category` 가 없거나 이 서버가 모르는 값인 챌린지 · 매니페스트에서 빠진 챌린지의 기록은 `other`("기타") 로 묶여요(`other` 는 챌린지도 기록도 없으면 빠져요). 그래서 **`completions` 의 합 = `totals.completions`**, `pointsAwarded` 의 합 = `totals.pointsAwarded` 예요. 이름은 화면이 `assets/js/shared/challenge-categories.js` 의 라벨을 써요(서버의 `label` 은 그 복사본이고 `api/test/report.test.ts` 가 같은지 비교해요). 계산은 기간 창과 같은 규칙, 같은 테이블(`pointledger` · `challengeprogress`)이라 **과거 기록도 포함**돼요:
  - `challengeIds`: 이 구간에 속한 `challenges[]` 항목의 id(허브 순서) — 화면은 이 id 로 `challenges[]` 의 **같은 행**을 그려서 두 곳의 숫자가 어긋나지 않아요. `challengeCount`: 구간의 챌린지 수(= `challengeIds` 개수 + 매니페스트에서 빠졌지만 기록이 남은 id 수. 공개 취소됐어도 기록이 있으면 자기 구간에 세고, 공개 취소 + 기록 없음은 빠져요).
  - `completions`: 완주 횟수 — **클릭스루는 장부 행, 게임 · 시험은 만점**(`challenges[].completed` 와 같은 기준). `completionShare` = `completions` ÷ 전체 완주(없으면 0).
  - `completedUsers`: 이 구간에서 1개 이상 완주한 사용자 수, `startedUsers`: 1개 이상 시작했거나 점수가 있는 사용자 수, `completionRate` = `completedUsers` ÷ `startedUsers`, `scoredUsers`: 이 구간에 장부 행(완주 또는 점수)이 있는 사용자 수 — 퀴즈는 만점이 아니어도 점수가 있으면 "참여"로 봐요.
  - **챌린지 개수가 구간마다 달라서** 개수에 맞춘 값도 와요: `avgPerChallenge` = `completions` ÷ `challengeCount`(챌린지 1개당 평균 완주 인원, 소수 1자리, 챌린지가 없으면 `null`), `avgCompletionRate` = `completions` ÷ (`challengeCount` × `startedUsers`)(시작한 사람이 이 구간 챌린지를 평균 몇 % 끝냈는지, 시작한 사람이 없으면 0).
  - 숫자만 있어요: 사람별 행 · 이메일 · 닉네임 · 사용자 ID 는 없고, 사용자가 적은 구간도 집계만 나가요.
- `quiz` (**추가 필드**): 퀴즈 구간(`category: "quiz"`)만의, 사람별 합산 점수예요(챌린지별 점수 분포는 `challenges[].score`). `maxPoints` = 퀴즈 챌린지 점수의 합(한 사람이 받을 수 있는 최대, 예: 5 × 150 = 750), `participants` = 퀴즈를 시작했거나 점수가 있는 사용자 수, `avgPoints` = 그 사람들의 합산 점수 평균(소수 1자리, 없으면 `null`), `distribution` = 합산 점수별 사람 수: `0` 구간 + `maxPoints` 를 5등분한 구간(750 → `1~150` … `601~750`). 퀴즈 챌린지가 없으면 `maxPoints: 0` 에 빈 배열이에요. 시작만 하고 점수가 없는 사람은 0 구간에 들어요.
- `hourly` (**추가 필드**): 시간대별(24칸) 시간 흐름이에요. `days[]` = 창 안에서 가입 · 시작 · 완주 · 로그인이 있었던 **한국 날짜마다 1개**(오래된 날 먼저). 각 배열은 **항상 24개**(인덱스 = 한국 시각 0~23시, 자정을 넘기면 다음 날 칸): `signups`(가입한 사람), `starts`(시작 횟수), `completes`(완주 횟수 — `totals.completions` 와 같은 기준), `access`(그 시간에 로그인 기록이 있는 **서로 다른 사람 수**, 활동 기록이 없으면 전부 0). 하루만 보거나 전체 기간을 시간대별로 더하는 건 화면이 이 배열로 해요(`timeline` 은 예전 그대로 있어요).
- `events.since`: 창 안에서 가장 이른 활동 기록의 시각(KST, 없으면 `null`). `events.incomplete`: 창 안의 가입 · 시작 · 완주 중 `since` 보다 1분 넘게 앞선 것이 있으면 `true` — 활동 기록이 늦게 시작해서 **그 전의 접속 · 오답 · 다시 시도는 기록이 없다**는 뜻이라 화면은 "활동 기록은 … 부터 쌓였어요" 안내를 붙여요. 가입 · 시작 · 완주 · 점수는 기존 테이블에서 읽으니 그 전 기간도 그대로 나와요.
- `totals.avgCompleted`/`avgPoints` 는 **창이 끝나기 전에 가입한 전체 사용자 1명당** 평균(소수 1자리). `timeline.unit` 은 창이 72시간 이하면 `hour`, 아니면 `day`.
- `summary` (**추가 필드**, 기존 필드는 그대로): 강사 화면 맨 위 **"핵심 성과 요약" 카드**의 숫자예요. 화면 · 요약 CSV · 공유용 HTML 이 모두 이 필드(와 `challenges[]`)에서 읽어서 같은 숫자가 나와요. **숫자 하나씩만** 있어요 — 사용자별 행 · 이메일 · 닉네임 · 사용자 ID 는 없고, 최고 점수도 주인 없이 숫자만 와요(참여자가 1~2명이어도 같아요). **옛 서버 응답(필드 없음)이면 화면이 카드를 숨기고 예전 "한눈에 보기" 타일 6개를 그대로 보여 줘요.** 새로 읽는 테이블은 없고(이벤트 `useractivity` 도 안 써요) 기존 `pointledger` · `challengeprogress` · `users` 에서 기간 창 규칙대로 계산해요. 아래에서 **참여자** = 창 안에서 1개 이상 시작했거나 점수가 있는 사용자(= `totals.participants`):
  - `participants`(총 참여자 수) = `totals.participants`, `signups` = `totals.users`(창이 끝나기 전에 가입한 전체) — 화면은 둘이 다르면 "가입 N명 중 참여 M명"으로 보여 줘요.
  - `avgPoints` / `maxPoints`: **참여자 1명이 받은 포인트의 합계(장부 합)** 의 평균(소수 1자리) / 최댓값. 참여자가 없으면 `null`. `maxPossiblePoints` = **게시된 챌린지**의 `points` 합(한 사람이 받을 수 있는 최대, 예 2,700), `challengeCount` = 게시된 챌린지 수(예 20). 참고: `totals.avgPoints` 는 가입자 전체 기준이라 값이 달라요.
  - `avgCompletedPerUser` = `totals.completions` ÷ 참여자(소수 1자리, 참여자가 없으면 `null`). 참고: `totals.avgCompleted` 는 가입자 전체 기준이에요.
  - **플레이 시간** (`pointledger.durationSec` 만 써요 — 활동 기록은 늦게 시작했고 사용자를 지우면 같이 지워지므로 쓰지 않아요): **사용자 1명당 플레이 시간 = 그 사용자가 완주한 챌린지(따라 하기는 장부 행, 게임 · 시험은 만점)들의 소요 시간 합**. `avgPlaySeconds` = 완주 기록이 있는 사용자(`playUsers`명)들의 이 값의 평균(초, 반올림), 없으면 `null`. `avgChallengeSeconds` = 완주 1건당 평균 소요 시간(초, 같은 행들의 평균, `challenges[].avgSeconds` 와 같은 근거). **한계**: 끝내지 못한 시도 · 다시 시도 · 기다린 시간은 들어 있지 않고, 게임 · 시험의 행은 **그 점수를 낸 판의 시간**이에요(여러 번 해서 합치지 않아요).
  - `tiers[]`: 서버 상수 `SUMMARY_TIER_MINS`(800 · 1,600 · 2,000, 오름차순)마다 1개. `users` = **참여자 중 총 포인트가 `min` 이상인 사람 수** — **누적**이라 2,000점 이상인 사람은 세 칸 모두에 들어요(경계 포함: 799 는 800 칸에 안 들고 800 은 들어요). `share` = `users` ÷ 참여자(3자리 반올림, 참여자가 없으면 0). 값은 응답에 들어 있어서 화면 · CSV · HTML 은 상수를 따로 갖지 않아요(로컬 mock 의 복사본은 테스트가 같은지 비교해요).
  - 챌린지별 완료 인원은 새 필드 없이 기존 `challenges[].completed`(시작은 `started`)를 그대로 써서 카테고리별 표의 숫자와 어긋나지 않아요.
- 인증/오류: 강사 토큰 없으면 401, 사용자 · 수강생 토큰이면 403, 계정 기능이 꺼져 있으면 404 `accounts_disabled`. 수강생(사용자) API 에는 이 정보가 **전혀 나가지 않아요**.
- 서버 · 로컬(mock) 구현은 같은 알고리즘이에요: `api/src/report.ts` ↔ `assets/js/shared/mock-report.js`(`api/test/report.test.ts` 가 같은 입력으로 결과가 같은지 비교해요).

#### `GET /api/admin/users?query=&sort=&limit=&cursor=&prize=`
| 쿼리 | 설명 |
| --- | --- |
| `query` | 선택, 1~100자. 이메일/닉네임에 **대소문자 무시 부분 일치**(NFKC). 없으면 전체 |
| `sort` | `lastSeenAt`(기본, 최근 먼저) \| `createdAt`(최근 먼저) \| `points`(많은 순) \| `email`(오름차순, null 은 맨 뒤). 같으면 `id` 순 |
| `limit` | 1~100, 기본 50. 범위 밖이면 400 |
| `cursor` | 이전 응답의 `nextCursor`(불투명 문자열). 이상한 값은 400. 변경이 잦으면 일부 항목이 건너뛰어지거나 겹칠 수 있어요(관리용 목록이라 허용) |
| `prize` | 선택. `received`(상품 수령 완료만) \| `pending`(미수령만). 없으면 전체. 그 외 값은 400. `query` 와 함께 쓰면 둘 다 만족하는 사용자만 |
```json
{ "users": [
    { "id": "3f2c9a52-…", "email": "minji@example.com", "nickname": "민지", "totalPoints": 170,
      "completedChallenges": ["ch-copilot-first-prompt", "ch-excel-pivot"],
      "lastSeenAt": "2026-11-25T02:29:00.000Z", "createdAt": "2026-11-20T01:00:00.000Z",
      "prize": { "received": true, "receivedAt": "2026-11-25T02:31:00.000Z", "note": "팀원 대리 수령", "updatedAt": "2026-11-25T02:31:00.000Z" } } ],
  "matched": 128, "prizeCounts": { "received": 12, "pending": 116 }, "nextCursor": "eyJvIjo1MH0", "serverTime": "…" }
```
`nextCursor` 가 `null` 이면 마지막 페이지. `matched` = `query`·`prize` 에 맞는 전체 사용자 수. `prize` 는 **관리자 전용** 상품 수령 정보예요([아래](#get--patch-apiadminusersidprize)) — 기록이 없는 사용자는 `{ "received": false, "receivedAt": null, "note": "", "updatedAt": null }`. `prizeCounts` 는 `query` 에 맞는 사용자를 수령/미수령으로 센 값이에요(`prize` 필터와 무관해서 칩 두 개의 숫자를 한 번에 그릴 수 있어요).

#### `GET /api/admin/users/{id}`
```json
{ "user": { "id": "3f2c9a52-…", "email": "minji@example.com", "nickname": "민지",
            "createdAt": "…", "lastLoginAt": "…", "lastSeenAt": "…" },
  "points": { "total": 170, "challengesCompleted": 2 },
  "challenges": [
    { "id": "ch-copilot-first-prompt", "title": "첫 프롬프트 보내기", "points": 50, "published": true,
      "state": { "status": "completed", "doneActions": 0, "percent": 0, "completed": true, "completedAt": "…", "pointsAwarded": 50, "runFinished": false },
      "misses": 0, "hints": 0, "startedAt": "…", "lastEventAt": "…", "durationSec": 742 } ],
  "prize": { "received": false, "receivedAt": null, "note": "", "updatedAt": null },
  "serverTime": "…" }
```
`challenges` 는 **공개된 모든 챌린지 + 이 사용자의 기록이 있는 챌린지**(공개 취소됐어도). `misses`/`hints`/`lastEventAt` 은 **현재 실행** 기준, `startedAt` = 최초 시작(`firstStartedAt`), `durationSec` = 완주(장부)한 실행의 소요 시간(없으면 생략). `prize` 는 목록과 같은 모양이에요. 없는 사용자 → 404 `not_found`.

#### `GET`·`PATCH /api/admin/users/{id}/prize` (상품 수령 체크 + 메모, 관리자 전용)
```json
// PATCH req — 둘 중 하나 이상(둘 다 가능). 보낸 필드만 바뀌어요
{ "received": true, "note": "팀원 대리 수령" }
// GET·PATCH 200
{ "prize": { "received": true, "receivedAt": "2026-11-25T02:31:00.000Z", "note": "팀원 대리 수령", "updatedAt": "2026-11-25T02:31:00.000Z" }, "serverTime": "…" }
```
- 현장 데스크에서 상품을 받은 사람을 표시하고 메모를 남겨요. **서버에 저장**돼서 브라우저를 닫아도, 다른 PC 에서 열어도, 서버를 재시작·재배포해도 그대로예요. 포인트·장부·진행 기록과는 **별개**(`userprizes` 테이블)라 서로 영향을 주지 않아요.
- `received` 는 `true`/`false`. 처음 `true` 가 될 때 `receivedAt` 에 그 시각을 기록하고(이미 `true` 인데 다시 `true` 를 보내면 첫 시각 유지), `false` 로 돌리면 `null`. 누가 체크했는지는 저장하지 않아요.
- `note` 는 문자열, **최대 500자**(유니코드 문자 단위). NFC 로 맞추고 줄바꿈은 `\n` 으로, 앞뒤 공백은 지워요. 줄바꿈·탭 외 제어 문자는 400. 빈 문자열이면 메모 삭제. 오류 메시지는 **메모 내용을 되돌려 주지 않아요**.
- 두 필드는 **서로 덮어쓰지 않아요**(병합) — 체크 저장과 메모 저장이 겹쳐도 각자 반영돼요. 같은 필드에 동시에 쓰면 **마지막 저장이 남아요**. 알 수 없는 필드·둘 다 없음·타입이 틀리면 400 `bad_request`, 없는 사용자 404 `not_found`. 강사 토큰이 없으면 401, 사용자/수강생 토큰이면 403.
- **수강생(사용자) API 는 이 값을 절대 돌려주지 않아요**(`/api/account`, `/api/challenges*` 응답에 없음). 사용자를 지우면(관리자 삭제) 이 정보도 함께 지워지고, 같은 이메일로 다시 로그인한 새 계정은 "미수령, 메모 없음"으로 시작해요.
- 메모에는 개인정보가 들어갈 수 있어요: 로그·오류 응답·점검 도구 출력에 남기지 않고, 관리자 동작 로그에는 `admin: prize {userId} (received=true, note)` 처럼 **어떤 필드가 바뀌었는지만** 기록해요.

#### `POST /api/admin/users/{id}/challenges/{cid}/reset`
```json
// req — 본문은 생략 가능
{ "revokePoints": false }
// 200  (GET /api/admin/users/{id} 와 같은 모양)
```
그 사용자의 챌린지 **현재 실행을 초기화**(`done=0, misses=0, hints=0, runStartedAt` 지움)해요. **`revokePoints: true`** 이면 장부 행도 **삭제**해서 포인트를 회수하고 `completed` 가 `false` 로 돌아가요(다시 지급받을 수 있음). 기본 `false`(포인트 유지). 멱등. 사용자가 없거나, 챌린지 id 가 매니페스트에도 없고 사용자의 기록도 없으면 404.

#### `DELETE /api/admin/users/{id}` → `204`
그 사용자의 `users` · `challengeprogress` · `pointledger` · `userprizes` · `useractivity`(시간순 활동 기록) 행을 삭제해요(Entra 쪽은 건드리지 않아요 — 계정 삭제는 이 관리자 경로로만 해요; 사용자 본인의 `DELETE /api/account` 는 막혀 있어요). 없으면 404 `not_found`(기존 `DELETE .../participants/{pid}` 와 같은 관례). 삭제된 사용자가 다시 로그인하면 빈 새 계정이 만들어져요.

#### `PATCH /api/admin/challenges/{id}` (선택 확장)
```json
// req
{ "published": false }
// 200
{ "challenge": { "id": "ch-copilot-first-prompt", "title": "…", "points": 50, "published": false } }
```
`published` 로 **공개 여부를 덮어써요**(`challengeconfig` 에 저장; 덮어쓰기가 없으면 매니페스트 `status === 'published'`). 숨기면 사용자 `GET /api/challenges` 에서 빠지고 `GET/POST /api/challenges/{id}...` 는 404 가 되지만, **이미 받은 포인트/기록은 그대로**예요(합계에도 포함). 챌린지가 아닌 id 는 404. 프런트는 이 엔드포인트가 없는 서버(404)에서도 동작해야 해요(후순위 구현).

### 6. 저장소 모델 (Table Storage, 비규범이지만 키/의미는 이대로)

기존 `classes`/`participants`/`nicknames`/`ratelimits` 는 **그대로**예요(`TABLE_PREFIX` 규칙도 동일). 새 테이블:

| Table | PartitionKey | RowKey | 컬럼 | 비고 |
| --- | --- | --- | --- | --- |
| `users` | `user` | `userId` (= `oid` 소문자) | `email`(소문자, 없으면 `""`), `emailKey`·`nicknameKey`(검색용: NFKC·소문자), `nickname`(없으면 `""`), `createdAt`, `lastLoginAt`, `lastSeenAt` | 관리자 목록은 파티션 한 개 스캔. JIT 는 `createEntity`(이미 있으면 읽기) |
| `challengeprogress` | `userId` | `challengeId` | `done`, `misses`, `hints`, `version`(실행 시작 때의 랩 버전), `runStartedAt`, `firstStartedAt`, `lastEventAt`, `runResult`(`""` \| `pending` \| `awarded` \| `already_completed` \| `too_fast`) | 클래스의 `participants.done` 과 **같은 의미**: 완료한 액션 개수 하나로 cursor/percent/status 가 파생돼요. `done` 갱신은 **ETag(If-Match)** 낙관적 동시성 → 동시 요청이 와도 한 번만 증가. 행이 없으면 `done=0` |
| `pointledger` | `userId` | `challengeId` | `points`(지급 당시 값), `awardedAt`, `durationSec`, `labVersion` | **조건부 삽입(없을 때만)** = 한 번만 지급. 삭제는 관리자 `revokePoints` 와 계정 삭제뿐. `points.total` = 파티션 합 |
| `challengeconfig` (선택) | `challenge` | `challengeId` | `published`, `updatedAt` | 공개 여부 덮어쓰기 |
| `userprizes` | `prize` | `userId` | `received`(bool), `receivedAt`(ISO, 미수령이면 `""`), `note`(≤ 500자), `updatedAt` | 현장 **상품 수령 체크 + 메모**(관리자 전용). 행이 없으면 "미수령·메모 없음"이라 **마이그레이션이 필요 없어요**. `upsert Merge` 라서 보낸 필드만 바뀌고(체크·메모 저장이 서로 덮어쓰지 않음) 같은 필드는 마지막 저장이 남아요. 관리자 목록은 파티션 한 개 스캔. 테이블은 서버 `init()` 이 자동 생성. 사용자 삭제 때 함께 삭제 |
| `ratelimits` (기존) | 기존 그대로(`login`) | `user:<userId>:<bucket>:<window>` | 기존 컬럼(`count`, `windowStart`) | 사용자별 제한 카운터 (`bucket` = `event` \| `read` \| `account`) |
| `useractivity` | 한국 날짜 `YYYY-MM-DD` | ISO 시각(ms)`-`순번·난수 (시간순 정렬) | `userId`, `type`(`login` \| `run_start` \| `complete` \| `answer` \| `game_end`), `at`(ISO UTC), `challengeId`(없으면 `""`), `qid`·`value`·`seconds`(숫자, 없으면 컬럼 자체가 없음 = `null`), `correct`(bool, 없으면 `null`), `result`(없으면 `""`) | **시간순 활동 기록(리포트용, 쓰기 전용)**. 점수·판정·응답에 영향이 없고(실패·지연 무시), 학습자 API 에는 어떤 형태로도 나가지 않아요. 종류별 값과 쓰는 지점은 [`challenges.md` "활동 기록"](challenges.md#활동-기록-시간순-이벤트-로그). 테이블은 서버 `init()` 이 자동 생성. 관리자(운영자)의 사용자 삭제 때 함께 삭제(날짜 파티션을 `userId` 로 거른 스캔) |

파생 값(저장하지 않음): `state.status/percent/completed/runFinished`, `cursor`, `points.total/challengesCompleted`, 관리자 통계. 구조(스텝/액션 수)는 클래스와 같은 방식으로 매니페스트(`labs/index.json` / `LABS_MANIFEST_*`)에서 읽어요 — 챌린지는 섹션 1개라 `cursor.sectionId` 는 그 섹션의 id 예요.

### 7. 속도 제한 · 보안 · 개인정보

| 항목 | 규칙 |
| --- | --- |
| **사용자별 쓰기 제한** | 키는 항상 토큰의 `userId`(요청에서 받은 값 무시). `progress`+`restart`(챌린지 이벤트): **1분에 120번**(`USER_EVENT_RATE_PER_MIN`). `PATCH /api/account`: **1시간에 20번**(`USER_ACCOUNT_WRITE_RATE_PER_HOUR`). 읽기(`GET /api/account`, `GET /api/challenges*`): **1분에 120번**(`USER_READ_RATE_PER_MIN`). 고정 윈도(`ratelimits`) 기준. 초과 → **429 `rate_limited`** + `{ retryAfterSec }` + `Retry-After` — **그 이벤트는 처리되지 않으니** 클라이언트는 기다렸다 같은 이벤트를 다시 보내요(직렬 큐 유지) |
| 관리자 API | 기존 정책(강사 키 로그인 IP 제한). 관리자 목록 `limit` ≤ 100 |
| 본문 크기 | 기존 `MAX_BODY_BYTES`(기본 16 KB) 그대로 — 413 `bad_request`. 모든 새 본문은 JSON 객체, `Content-Type: application/json` |
| 데이터 노출 | 사용자 API 는 **본인 데이터만**: `userId` 는 항상 토큰에서, 경로/본문의 id 로 다른 사용자를 지정할 수 없어요. 챌린지 엔드포인트는 존재하지 않는/비공개 챌린지를 모두 404 로 답해요. **이메일은 관리자와 본인 외에게 나가지 않아요.** 리더보드/다른 사용자 조회 없음 |
| 사용자 ID | `oid`(무작위 GUID) — 추측/열거가 의미 없어요. 관리자 `GET /api/admin/users/{id}` 는 없는 id 를 404 로 답해요 |
| 로그 | **토큰(`Authorization`)·클레임 전체는 절대 로그에 남기지 않아요.** 이메일은 마스킹(`mi***@example.com`)해서만, `userId` 는 그대로 가능. 관리자 동작은 대상 `userId` 만 기록. **상품 수령 메모는 어떤 로그·오류 응답에도 남기지 않아요**(바뀐 필드 이름만 기록) |
| 토큰 검증 보안 | 알고리즘 고정(RS256), `jku`/`x5u`/`jwk`/`crit` 거부, JWKS 는 설정된 https URI 에서만·크기/시간 제한·캐시([1절](#1-인증--bearer-사용자-토큰-역할-user)) |
| CORS/캐시 | **변경 없음**(`ALLOWED_ORIGIN` 만, `Authorization` 헤더 허용, 쿠키 없음). 모든 응답 `Cache-Control: no-store` |
| 저장하는 개인정보 | `oid`(ID), **이메일**(클레임에서, 없을 수 있음), **닉네임**, 시각(`createdAt`/`lastLoginAt`/`lastSeenAt`), 챌린지 진행 카운터, 포인트 장부, **챌린지 시작·완주·문제별 정답/오답 기록(시각 포함, 사용자 계정(`userId`)에 연결 — 이메일·정답 값은 넣지 않아요; `useractivity`)**, **강사가 적은 상품 수령 메모**(개인정보가 들어갈 수 있어요 — 관리자만 읽고, 운영자가 사용자를 삭제할 때 함께 지워져요). **저장하지 않는 것**: 액세스 토큰·ID 토큰·이름·전화번호·IP(레이트리밋 키는 `userId`) |
| 삭제 | 관리자만: `DELETE /api/admin/users/{id}`(위 5개 테이블 `users` · `challengeprogress` · `pointledger` · `userprizes` · `useractivity` 행 삭제, Entra 쪽은 best-effort/별도 문서). 사용자 본인의 `DELETE /api/account` 는 403 `account_delete_disabled` 로 막혀 있어요 |
| 포인트의 신뢰 수준 | 랩 정의(`lab.json`)가 공개 파일이라 **서버 검증은 "정해진 순서대로·사람 속도로" 까지**예요. 포인트는 학습 동기용이고 금전/경품 가치에 쓰지 않는다는 전제예요 |

### 8. 호환성과 변경 요약

기존 엔드포인트의 요청/응답은 **바뀌지 않아요**. 추가/변경은 아래뿐이에요.

| 구분 | 엔드포인트 / 항목 | 요약 |
| --- | --- | --- |
| 신규 | `GET`·`PATCH`·`DELETE /api/account` | 계정 조회(JIT)·닉네임·(`DELETE` 는 항상 403 `account_delete_disabled` — 본인 삭제 금지) |
| 신규 | `GET /api/challenges`, `GET /api/challenges/{id}` | 챌린지 목록/상태 (사용자) |
| 신규 | `POST /api/challenges/{id}/progress`, `POST /api/challenges/{id}/restart` | 엄격 진행(+완주 시 `completion`), 다시 하기 |
| 신규(게임) | `POST /api/challenges/{id}/game/attempt`, `progress` 의 `attempt`·`question`·`lane` → `judge` | 게임 챌린지의 서버 판정 — 매니페스트에 `game` 이 있는 챌린지에만 적용돼요(다른 챌린지는 그대로) |
| 신규(게임, 선택) | `POST /api/challenges/{id}/game/round`, `progress` 의 `ticket`·`timeout` → `judge.timeout` | 문제당 제한 시간 — 매니페스트 `game.maxSecondsPerRound` 가 있는 게임에만 적용돼요(없으면 그대로) |
| 신규(게임, 선택) | `judge.wrong`·`judge.ended` (진행 행의 `wrongInRun`) | 목숨 — 매니페스트 `game.lives` ≥ 2 인 게임(블록 러너: 3)에만 적용돼요: 앞의 `lives − 1`번 오답을 봐주고 `lives` 번째 오답에서 판이 끝나요(없으면 그대로) |
| 신규(시험) | `POST /api/challenges/{id}/exam/attempt`, `POST /api/challenges/{id}/exam/submit` | 시험지 한 장을 한 번에 채점(맞힌 개수 × 15점) — 매니페스트 `game.kind: "exam"` 인 챌린지에만 적용돼요(다른 챌린지는 그대로) |
| 신규 | `GET /api/admin/challenges/stats` | 챌린지 통계 (관리자) |
| 신규 | `GET /api/admin/report` | 익명 사용 현황 리포트 — 숫자만(이메일 · 닉네임 · 사용자 ID 없음), 기간 `from`/`to`(KST), 활동 기록(`useractivity`)이 없으면 그 항목만 비어요 (관리자 전용, 사용자 API 에는 없음) |
| 신규 | `GET /api/admin/users`, `GET`·`DELETE /api/admin/users/{id}` | 사용자 검색/상세/삭제 (관리자) |
| 신규 | `POST /api/admin/users/{id}/challenges/{cid}/reset` | 진행 초기화(+선택 포인트 회수) |
| 신규(선택) | `PATCH /api/admin/challenges/{id}` | 공개 여부 덮어쓰기 |
| 신규 | `GET`·`PATCH /api/admin/users/{id}/prize`, `GET /api/admin/users` 의 `prize` 쿼리와 응답의 `prize`·`prizeCounts`, `GET /api/admin/users/{id}` 의 `prize` | 현장 상품 수령 체크 + 메모 (관리자 전용, 사용자 API 에는 없음) |
| 변경 | `POST /api/admin/classes` | `labId` 가 챌린지(`kind: "challenge"`)면 **400** `bad_request` ("챌린지는 클래스로 만들 수 없어요") |
| 변경 | `GET /api/health` | 응답에 `accounts: "off" \| "entra" \| "dev"` **추가**(기존 필드 그대로) |
| 신규 | 역할 `user`, 에러 코드 `accounts_disabled`(404)·`account_delete_disabled`(403)·`auth_unavailable`(503) | 위 표 |
| 신규 | 설정 | `AUTH_MODE`, `ENTRA_ISSUER`, `ENTRA_AUDIENCE`, `ENTRA_TENANT_ID`, `ENTRA_JWKS_URI`, `USER_TOKEN_SKEW_SEC`, `DEV_AUTH_PUBLIC_KEY`, `CHALLENGE_MIN_SECONDS_PER_ACTION`, `USER_EVENT_RATE_PER_MIN`, `USER_READ_RATE_PER_MIN`, `USER_ACCOUNT_WRITE_RATE_PER_HOUR` |
| 신규 | 테이블 | `users`, `challengeprogress`, `pointledger`, (선택) `challengeconfig`, `userprizes`(상품 수령 체크·메모), `useractivity`(시간순 활동 기록 — 쓰기 전용, 리포트용) |
| 호환 | `/api/classes/open`, `/api/classes/{id}/join`, `/api/me*`, 기존 관리자 API, 관리자/수강생 토큰, `Snapshot`/`Participant` | **그대로**. 챌린지 랩은 `labs/index.json` 에 섞여 들어오므로 **포털·참여·관리자 화면의 클래스용 랩 목록은 `kind !== 'challenge'` 만** 보여 주세요 |

프런트 호출 이름(제안 — frontend-accounts/admin-challenges 가 `api-client.js`/`mock-api.js` 에 같은 표면으로 구현):
`api.account.get()` · `api.account.update({ nickname })` · `api.challenges.list()` · `api.challenges.get(id)` · `api.challenges.progress(id, { stepId, actionIndex, event })` · `api.challenges.restart(id)` · `api.admin.challengeStats()` · `api.admin.listUsers({ query, sort, limit, cursor, prize })` · `api.admin.getUser(id)` · `api.admin.getUserPrize(id)` · `api.admin.saveUserPrize(id, { received, note })` · `api.admin.resetUserChallenge(id, cid, { revokePoints })` · `api.admin.removeUser(id)` · `api.admin.setChallengePublished(id, published)`. 사용자 토큰은 `role: 'user'` 로 호출하고, 401/403(`forbidden`) 시 `hl:unauthorized`(`detail.role === 'user'`)를 발생시켜 로그인 화면으로 보내요. 새 오류 코드의 기본 문구 제안: `accounts_disabled` "아직 계정 기능이 준비되지 않았어요.", `auth_unavailable` "로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."

## Table Storage 권장 스키마 (비규범)

| Table | PartitionKey | RowKey | 주요 컬럼 |
| --- | --- | --- | --- |
| `classes` | `class` | `classId` | title, labId, labVersion, enrollmentOpen, archived, gatesJson, createdAt, updatedAt |
| `participants` | `classId` | `participantId` | nickname, nicknameKey(NFKC·소문자), joinedAt, lastSeenAt, done, misses, hints, helpRaised, helpCount, helpSince, helpSectionId, helpStepId, helpResolvedAt, helpChangedAt (help* 는 없어도 됨 — 기본값) |
| `events` (선택, append-only) | `classId` | `ts_participantId_seq` | event, sectionId, stepId, actionIndex |

- `done` 갱신은 ETag 낙관적 동시성(If-Match)으로 처리 → 동시 요청이 와도 한 번만 증가.
- 닉네임 유일성은 `nicknames` 인덱스 테이블(`PK=classId`, `RK=nicknameKey`) 삽입 충돌로 보장.
- **계정 닉네임 유일성**은 같은 `nicknames` 테이블의 별도 파티션(`PK=account`, `RK=접은 닉네임의 sha256`, `userId`, `claimedAt`)에 조건부 삽입(이미 있으면 409)으로 예약해 동시 저장에서도 한 명만 성공시켜요. 새 이름을 먼저 예약 → `users` 행 저장 → 옛 이름 예약 반납(저장이 실패하면 새 예약을 되돌려요). 예약이 없던 기존 닉네임은 `users` 전체를 읽어 같은 이름이 있는지 먼저 확인하고(별도 이전 작업 없음), 계정 삭제(`deleteUserData` — 운영자의 `DELETE /api/admin/users/{id}`)가 그 사용자의 예약을 풀어요. 주인이 없는 예약(저장 도중 중단)은 60초가 지나면 다음 저장이 인수해요.
- 계정/챌린지 테이블(`users`, `challengeprogress`, `pointledger`, `challengeconfig`, `userprizes`, `useractivity`)은 위 "계정 · 챌린지 · 포인트" 6절을 보세요.

## 프론트엔드 사용법

```js
import { api, ApiError } from '../assets/js/shared/api-client.js';

await api.admin.login(key);                       // 토큰은 sessionStorage('hl.admin.token') — 탭/브라우저를 닫으면 사라져요
const { classes } = await api.admin.listClasses({ archived: false });
await api.admin.updateClass(id, { gates: { '1-2': true } });

const { classes: open } = await api.classes.listOpen();
await api.classes.join(classId, '민지');          // 토큰은 sessionStorage('hl.student.token') — 탭 단위(같은 탭 새로고침은 유지)
const snap = await api.me.get();
try { await api.me.progress({ sectionId, stepId, actionIndex, event: 'action' }); }
catch (e) { if (e instanceof ApiError && e.code === 'cursor_mismatch') resync(e.snapshot); }
```

- `window.HL_CONFIG.apiBase` 가 **비어 있으면 mock**(`localStorage` 의 `hl.mock.db.v1`), 값이 있으면 그 오리진의 `/api/*` 로 실제 호출. (`assets/js/shared/config.js`)
- mock 관리자 키: `HL_CONFIG.mockAdminKey` (기본 `demo`). 개발 중 `HL_MOCK.seedDemo()`, `HL_MOCK.simulate()` 로 가짜 수강생 데이터를 만들 수 있어요 (`api.devtools()` 로 로드).
- 인증이 만료/무효(401)되면 토큰을 지우고 `window` 에 `hl:unauthorized` 이벤트(`detail.role`)를 발생시킵니다.
- 계정/챌린지 호출(`api.account.*`, `api.challenges.*`, 관리자 챌린지 API)의 이름·역할은 "계정 · 챌린지 · 포인트" 8절의 제안을 따르세요.
