# api

Azure Functions v4 (Node/TypeScript) + Azure Table Storage 백엔드입니다. 강사 로그인 → 클래스/게이트 관리 → 수강생 참여·진도(anti-skip) 를 [`docs/api-contract.md`](../docs/api-contract.md) · [`schema/api.openapi.yaml`](../schema/api.openapi.yaml) 그대로 구현합니다. (브라우저 mock `assets/js/shared/mock-api.js` 와 같은 의미) 그 위에 **계정 · 챌린지 · 포인트**(아래 [전용 절](#계정--챌린지--포인트)) 가 `AUTH_MODE` 로 켜지는 확장으로 들어 있어요.

- 배포/운영: [`docs/deploy.md`](../docs/deploy.md) · 인프라: [`/infra/main.bicep`](../infra/main.bicep) · CI/CD: [`.github/workflows/deploy-api.yml`](../.github/workflows/deploy-api.yml)

## 빠른 시작

```bash
cd api
npm install
npm test                # 단위 + 통합 + 계약 스모크 (Azurite 자동 기동, Azure 계정 불필요)
npm run typecheck
npm run build           # labs/index.json 복사 + dist/ 컴파일
npm run dev:local       # 메모리 저장소 HTTP 서버: http://localhost:7071 (임시 강사 키를 콘솔에 출력)
npm run dev             # 실제 Functions 호스트 (Core Tools + Azurite: `npm run storage`, local.settings.sample.json 참고)
LAB_ADMIN_KEY=<키> npm run smoke:live -- http://localhost:7071   # 떠 있는 API 에 대한 전체 시나리오 확인
```

프런트가 로컬 API 를 쓰려면 `assets/js/shared/config.js` 의 `apiBase` 를 `http://localhost:7071` 로 바꾸세요(커밋 금지). 프런트를 `npm run serve`(`http://localhost:8080`)로 띄우면 CORS 는 `ALLOW_LOCALHOST` 기본값으로 통과합니다.

## 구조

```
src/
  app.ts            라우터 · CORS · 본문 제한 · 에러 형식 ({error, code, …}) — 호스트 독립
  functions/index.ts Azure Functions 바인딩 (모든 /api/* 를 app.handle 로 전달)
  local/server.ts   Functions 없이 쓰는 작은 node:http 어댑터
  handlers/         admin · public(join/open) · me(progress/restart) · health
                    account · challenges · admin-users (계정/챌린지/관리자 사용자 — 아래 절)
  domain.ts         랩 → 평탄화된 액션 순서, cursor/status/progress 파생 (done 개수 하나로 모두 계산)
  tokens.ts auth.ts HMAC-SHA256 서명 토큰(관리자 8h / 수강생 7d), 상수 시간 키 비교
  auth/index.ts     사용자 토큰 검증 경계(UserTokenVerifier) — 지금은 auth-entra 가 교체할 STUB
  accounts.ts       requireUser · 사용자별 속도 제한 · JIT 계정 · 이메일 마스킹
  challenges.ts     챌린지 상태/스냅샷 파생 · 포인트 지급 마무리(settlePending)
  store/            Store 인터페이스 + MemoryStore(테스트·로컬) + TableStore(@azure/data-tables, ETag 낙관적 동시성)
  labs.ts           번들 labs-index.json (+ 선택적 원격 manifest 5분 캐시) 로 랩 구조 제공 (챌린지 메타 포함)
  config.ts         앱 설정 검증 (비밀 값 길이/형식, CORS 오리진, AUTH_MODE)
test/               vitest — 같은 시나리오를 memory/Azurite(TableStore) 양쪽에서 실행 (support/ = 테스트 전용 가짜 사용자 검증기)
scripts/            sync-labs.mjs (labs/index.json 복사) · live-smoke.mjs
```

## 설계 메모

- **상태는 `done`(완료한 액션 수) 하나**: cursor/섹션 완료/status 는 모두 파생. 이벤트는 `If-Match`(ETag) 로만 반영하므로 동시 요청이 와도 한 번만 증가하고 건너뛰기가 불가능합니다. 충돌하면 재조회 → 이미 처리된 이벤트는 `409 cursor_mismatch`.
- **클래스 생성 시 랩 구조를 스냅샷**해서 클래스에 저장합니다. 이후 랩 파일을 바꿔도 진행 중인 클래스는 영향이 없어요.
- 닉네임 유일성은 `nicknames` 인덱스 테이블의 삽입 충돌로 보장(NFKC+소문자). 로그인 시도 제한은 `ratelimits` 테이블에 원자적으로 기록.
- 계약 해석: 닉네임 최대 20자(계약 값), 강사 키 설정명은 `LAB_ADMIN_KEY`(`ADMIN_KEY` 도 인식), 역할이 다른 유효 토큰은 `403 forbidden`, PATCH 의 알 수 없는 필드는 `400`, 본문 초과는 `413`(code `bad_request`).
- Functions 호스트는 `admin/*` 라우트를 예약해 두기 때문에 `host.json` 의 `routePrefix` 를 비우고 각 함수 라우트에 `api/` 를 직접 붙였습니다 (`/api/admin/*` 가 계약 경로).

## 계정 · 챌린지 · 포인트

계약: [`docs/api-contract.md`](../docs/api-contract.md) "계정 · 챌린지 · 포인트" · 기획/분담: [`docs/challenges.md`](../docs/challenges.md). 기존 클래스 모드는 하나도 바뀌지 않았고, `AUTH_MODE` 가 **없으면** 새 엔드포인트는 전부 `404 accounts_disabled` 예요(`/api/health` 는 `accounts: "off"`).

| 엔드포인트 | 인증 | 파일 |
| --- | --- | --- |
| `GET`·`PATCH`·`DELETE /api/account` | 사용자 토큰 | `handlers/account.ts` (`DELETE` 는 항상 403 `account_delete_disabled` — 본인 삭제 금지, 관리자만 삭제) |
| `GET /api/challenges` · `GET /api/challenges/{id}` · `POST …/progress` · `POST …/restart` | 사용자 토큰 | `handlers/challenges.ts` |
| `GET /api/admin/challenges/stats` · `PATCH /api/admin/challenges/{id}` · `GET /api/admin/users` · `GET`·`DELETE /api/admin/users/{id}` · `POST /api/admin/users/{id}/challenges/{cid}/reset` | 기존 강사 키 토큰 | `handlers/admin-users.ts` |
| `GET /api/admin/report?from=&to=` (익명 집계 — 계산은 `src/report.ts`) | 기존 강사 키 토큰 | `handlers/report.ts` |

### 설정 (모두 선택 — 기본값은 계약 값)

| 설정 | 기본 | 설명 |
| --- | --- | --- |
| `AUTH_MODE` | (없음 = 꺼짐) | `entra` \| `dev`. 그 외 값은 시작 오류. `entra` 는 `ENTRA_ISSUER`(https) · `ENTRA_AUDIENCE` · `ENTRA_TENANT_ID`(GUID) 필수, `DEV_AUTH_PUBLIC_KEY` 가 있으면 거부. `dev` 는 `NODE_ENV=production` · `WEBSITE_SITE_NAME`/`WEBSITE_INSTANCE_ID` · localhost 가 아닌 `ALLOWED_ORIGIN` 이 있거나 `DEV_AUTH_PUBLIC_KEY` 가 없으면 **시작을 거부**하고, 시작할 때 경고를 로그에 남겨요 |
| `ENTRA_JWKS_URI` · `USER_TOKEN_SKEW_SEC` | – · 60 | 모양만 여기서 검증(https / 0~300). 실제 토큰 검증은 `src/auth/` (auth-entra) |
| `CHALLENGE_MIN_SECONDS_PER_ACTION` | 0.8 | `too_fast` 하한 = 이 값 × (액션 수 − 1) 초. 0~10, 0 = 끔 |
| `USER_EVENT_RATE_PER_MIN` · `USER_READ_RATE_PER_MIN` · `USER_ACCOUNT_WRITE_RATE_PER_HOUR` | 120 · 120 · 20 | 사용자별 고정 윈도 제한(`ratelimits` 의 `user:<userId>:<event\|read\|account>` 한 행씩, 윈도가 지나면 덮어씀) |

### 저장소 · 포인트가 한 번만 나가는 이유

`users`(PK `user`) · `challengeprogress`(PK userId, RK challengeId) · `pointledger`(PK userId, RK challengeId) · `challengeconfig`(선택) · `userprizes`(PK `prize`, RK userId — 관리자 전용 상품 수령 체크·메모) · `useractivity`(PK 한국 날짜, RK ISO 시각+순번·난수 — 시간순 활동 기록, 쓰기 전용·리포트용; `src/activity.ts`, [`docs/challenges.md`](../docs/challenges.md#활동-기록-시간순-이벤트-로그))이 `Store` 에 추가됐어요(Memory/Table 둘 다, 테이블은 `init()` 이 자동 생성).

- **지급 게이트는 장부의 조건부 삽입 하나**예요. 마지막 `action` 은 ① 진도(`done`, `runResult`)를 ETag 로 기록 → ② 장부 조건부 삽입 → ③ `runResult` 갱신 순서이고, ①과 ② 사이에 서버가 죽으면 `runResult = pending` 으로 남아 **다음 GET/progress/restart/목록 호출이 ② 를 이어서** 해요(`challenges.ts` `settlePending`, 멱등). 같은 마지막 액션이 동시에 여러 번 와도 ETag 승자 1명만 200(+`completion`), 나머지는 `409 cursor_mismatch`(`expected: null`)예요.
- `too_fast` 는 장부를 만들지 않고, 완주 기록이 이미 있으면 속도 검사를 하지 않아요(`already_completed`).
- 랩 `version` 이 바뀌면 읽을 때는 진행 중인 실행을 0 으로 보고, 다음 쓰기에서 카운터를 새 버전으로 초기화해요. 장부는 그대로예요.
- 관리자(운영자)의 사용자 삭제(`deleteUserData`; 본인 삭제는 막혀 있어요)는 닉네임 예약 반납 → `useractivity`(활동 기록) → `challengeprogress` → `pointledger` → `userprizes` → `users` 순서로 지우고 마지막에 최근 10분의 활동 기록을 한 번 더 지워서(멱등) 중간에 죽어도 다시 호출하면 끝나요.
- 이메일은 토큰 클레임에서만 받고(클라이언트 값 무시) 로그에는 `mi***@example.com` 형태로만 남겨요. 토큰/클레임은 로그에 남기지 않아요.

### 인증 경계 (auth-entra 와의 분담)

서버는 `src/auth/index.ts` 의 `UserTokenVerifier`/`createUserTokenVerifier(env)` 만 사용해요(점 3개 = 사용자 JWT, 점 2개 = 기존 HMAC 토큰 → 역할 불일치는 `403`). 지금 그 파일은 `// STUB owned by auth-entra` 이고 **AUTH_MODE 가 설정돼 있으면 항상 `503 auth_unavailable`** 을 던지는 fail-closed 구현이라, **auth-entra 가 이 파일을 통째로 교체**하면 돼요(`./auth` 는 `auth.ts`(HMAC) 로 해석되므로 반드시 `./auth/index` 로 import). 테스트는 `test/support/fake-verifier.ts` 의 테스트 전용 가짜 검증기를 `createApp({ userVerifier })` 로 주입해요.

### 로컬에서 쓰기

- 기본(`npm run dev:local`): 계정 기능 꺼짐 — 기존과 같아요.
- 계정 기능을 로컬에서 켜려면 **auth-entra 의 dev 검증기가 들어온 뒤**: `AUTH_MODE=dev DEV_AUTH_PUBLIC_KEY=<일회용 공개키 PEM> npm run dev:local` (localhost 오리진만 허용돼요 — `dev:local` 은 `ALLOW_LOCALHOST=true` 가 기본). 챌린지 목록은 `LABS_MANIFEST_PATH=../tests/fixtures/labs-ext/index.json` 같이 챌린지가 들어 있는 매니페스트를 가리키면 `ch-ok` 등으로 시험할 수 있어요. 루트의 `npm run dev:real`(`tools/build/dev-real.mjs`)도 환경 변수를 그대로 넘기므로 같은 `AUTH_MODE`/`DEV_AUTH_PUBLIC_KEY` 로 사이트+API 를 함께 띄울 수 있어요(허용 오리진이 localhost 라 dev 모드 조건을 만족). 그 전까지는 위 stub 때문에 토큰이 있는 호출이 `503 auth_unavailable` 이고, 통합 동작은 `npm test` 의 가짜 검증기 테스트로 확인해요.
- `npm run build` 는 `labs/index.json` 을 그대로 복사하므로 챌린지 필드(`kind`·`points`·`estMinutes`·`order`·`category`·`tags`·`summary`)는 자동으로 따라와요(`kind` 가 없으면 `lab`). `category`(허브·강사 화면의 구간 id)는 모양만 확인하고 목록 응답에 그대로 실어요 — 허용 값은 `npm run validate` 가 지켜요. 클래스 생성(`POST /api/admin/classes`)은 `kind: "challenge"` 랩을 `400` 으로 거부해요.
