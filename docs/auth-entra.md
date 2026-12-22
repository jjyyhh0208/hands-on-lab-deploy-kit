# 로그인(Entra External ID) 운영 가이드

계정 · 챌린지 · 포인트 기능의 로그인은 **Microsoft Entra External ID(외부 테넌트)** 의 **이메일 일회용 코드(OTP)** 로 해요. 브라우저는 MSAL 로 액세스 토큰을 받고, API 는 그 토큰을 **서버에서 직접 검증**해요(토큰 저장 없음).

- 계약(검증 규칙·오류 코드): [`api-contract.md`](api-contract.md) "계정 · 챌린지 · 포인트" 1절 · 기획: [`challenges.md`](challenges.md)
- 스파이크 실측 근거: [`spikes/entra-external-id.md`](spikes/entra-external-id.md) (이 문서의 `[실증]` 은 거기서 확인한 값)
- 구현: `api/src/auth/**` · 테스트: `api/test/auth/**` · 브라우저 번들: [`assets/vendor/msal/`](../assets/vendor/msal/README.md)
- 표기: **[실증]** 직접 확인 · **[문서]** Microsoft 문서 근거 · **[미검증]** 아직 확인 못 함 · **[변경 필요]** 테넌트/배포 단계에서 할 일

```mermaid
sequenceDiagram
  participant B as 브라우저 (SPA)
  participant E as Entra 외부 테넌트
  participant A as API (Functions)
  B->>E: MSAL loginRedirect (PKCE, prompt=create 로 신규 가입)
  E-->>B: 이메일 OTP 확인 후 액세스 토큰 (aud=API, scp=access_as_user)
  B->>A: Authorization: Bearer 토큰
  A->>E: (24시간에 한 번) JWKS 공개 키
  A-->>B: 서명·iss·aud·tid·exp 검증 → oid 가 사용자 ID
```

## 1. 공개 식별자 (저장소에 커밋해도 돼요)

시크릿·비밀번호·토큰은 **절대** 코드, 문서, 로그, 채팅에 두지 않아요. 아래는 모두 공개 식별자예요.

| 이름 | 값 |
| --- | --- |
| 테넌트 ID (`tid`) | `<테넌트 ID>` |
| 서브도메인 / 권한 호스트 | `<서브도메인>` / `<서브도메인>.ciamlogin.com` |
| authority (브라우저) | `https://<서브도메인>.ciamlogin.com/` |
| SPA 앱 (HL SPA) 클라이언트 ID | `<SPA 클라이언트 ID>` |
| API 앱 (HL API) 클라이언트 ID = 토큰 `aud` | `<API 클라이언트 ID>` |
| API 범위 (scope) | `api://<API 클라이언트 ID>/access_as_user` |
| 발급자 (`iss`) | `https://<테넌트 ID>.ciamlogin.com/<테넌트 ID>/v2.0` ← **서브도메인 자리에 테넌트 GUID** [실증] |
| JWKS | `https://<테넌트 ID>.ciamlogin.com/<테넌트 ID>/discovery/v2.0/keys` (OIDC 메타데이터의 `jwks_uri` 와 같은 값 [실증]) |
| 계정 삭제용 앱 (HL Account Admin) | 클라이언트 ID 는 스파이크의 로컬 설정(`config.local.json`)에 있어요 — 문서에서는 `<ADMIN_APP_CLIENT_ID>` |
| 현재 배포 | 사이트 `<사이트 주소>` · API `<API 주소>` ([`deployment.md`](deployment.md)) |

> `aud` 는 `api://…` 가 아니라 **API 앱의 클라이언트 ID(GUID)** 예요(v2 액세스 토큰) [실증]. `sub` 는 앱마다 달라지는 값이라 쓰지 않고 **`oid`** 가 사용자 ID 예요 [실증].
> 원 환경의 테스트 테넌트(`<서브도메인>`)는 **Microsoft 365 데모 구독** 위에 있어요. 그 구독의 핵심 라이선스 갱신일이 2026-12-12 라서 운영으로 가려면 장수 구독에 새 외부 테넌트를 만들어야 해요(외부 테넌트는 다른 워크포스 테넌트 구독으로 이전 불가 [문서]) — 스파이크 §9.

## 2. 서버 설정 (Function App 앱 설정)

### 2.1 `AUTH_MODE` 별 동작

| `AUTH_MODE` | 계정 API (`/api/account`, `/api/challenges*`, `/api/admin/users*` …) | 사용자 토큰 | 키 | 시작 조건 |
| --- | --- | --- | --- | --- |
| **없음/빈 값** | **404 `accounts_disabled`** — 기존 클래스 모드는 그대로 | 받지 않음 | — | 설정 없이 시작. `GET /api/health` → `accounts: "off"` |
| **`entra`** | 켜짐 | Entra 가 발급한 **RS256 v2 액세스 토큰** | 테넌트 JWKS (https, 캐시) | `ENTRA_ISSUER` · `ENTRA_AUDIENCE` · `ENTRA_TENANT_ID` 필요. **`DEV_AUTH_PUBLIC_KEY` 가 있으면 시작 거부** |
| **`dev`** | 켜짐 (개발·테스트 전용) | 로컬에서 서명한 RS256 테스트 토큰 | `DEV_AUTH_PUBLIC_KEY` 하나 | **운영이면 시작 거부**: `NODE_ENV=production` · `WEBSITE_SITE_NAME`/`WEBSITE_INSTANCE_ID`(Azure) · `ALLOWED_ORIGIN` 에 localhost 아닌 오리진 · 공개 키 없음/잘못됨(개인 키는 거부) |
| 그 외 값 | — | — | — | 시작 오류 |

시작 거부는 `src/config.ts`(`loadConfig`)와 `createUserTokenVerifier` 가 **둘 다** 해요(테스트로 서로 어긋나지 않는지 확인).

### 2.2 `entra` 설정 이름

| 설정 | 필수 | 운영 값 / 설명 |
| --- | --- | --- |
| `AUTH_MODE` | ✅ | `entra` |
| `ENTRA_ISSUER` | ✅ | §1 의 발급자(토큰 `iss` 와 **정확히 같게**, 끝 슬래시 없음) |
| `ENTRA_AUDIENCE` | ✅ | `<API 클라이언트 ID>` (쉼표로 여러 값 가능. GUID 는 대소문자 무시) |
| `ENTRA_TENANT_ID` | ✅ | `<테넌트 ID>` (토큰 `tid` 와 비교) |
| `ENTRA_JWKS_URI` | 권장 | §1 의 JWKS 주소(https). 비우면 `ENTRA_AUTHORITY_HOST`/`ENTRA_TENANT_SUBDOMAIN` 으로 만들고, 그것도 없으면 `ENTRA_ISSUER/.well-known/openid-configuration` 의 `jwks_uri` 를 읽어요(첫 요청에 1번 더) |
| `ENTRA_AUTHORITY_HOST` · `ENTRA_TENANT_SUBDOMAIN` | 선택 | `<서브도메인>.ciamlogin.com` / `<서브도메인>` → JWKS 를 `https://<호스트>/<tid>/discovery/v2.0/keys` 로 만들어요 (`ENTRA_JWKS_URI` 가 없을 때만) |
| `ENTRA_REQUIRED_SCOPE` | **권장** | `access_as_user` — 토큰의 `scp` 에 이 범위가 있어야 통과(앱 전용 토큰 등 **사용자가 아닌 토큰 차단**). 비우면 검사 안 해요 |
| `USER_TOKEN_SKEW_SEC` | 선택 | 시계 오차 허용(초), 기본 `60`, 0~300 |
| `ALLOWED_ORIGIN` | ✅ | 사이트 오리진(스킴+호스트만). 기존 설정 그대로 |

이 모듈이 **읽지 않는** 이름: `ENTRA_CLIENT_ID`(스파이크 이름 → **`ENTRA_AUDIENCE`** 로 대체), `ENTRA_ADMIN_OIDS`(관리자는 강사 키 토큰이라 사용자 JWT 로는 `/api/admin/*` 가 **403** — 관리자 판별에 쓰지 않아요), `ENTRA_GRAPH_*`(§8 계정 삭제 스크립트용이며 서버 코드는 아직 읽지 않아요).

앱 설정 예시(PowerShell, 이름은 환경에 맞게 바꿔요. 시크릿이 아니에요):

```powershell
$tid = '<테넌트 ID>'
az functionapp config appsettings set -g <resourceGroup> -n <functionAppName> --settings `
  "AUTH_MODE=entra" `
  "ENTRA_ISSUER=https://$tid.ciamlogin.com/$tid/v2.0" `
  "ENTRA_AUDIENCE=<API 클라이언트 ID>" `
  "ENTRA_TENANT_ID=$tid" `
  "ENTRA_JWKS_URI=https://$tid.ciamlogin.com/$tid/discovery/v2.0/keys" `
  "ENTRA_REQUIRED_SCOPE=access_as_user"
```

설정을 바꾸면 Function App 이 다시 시작돼요. 잘못된 값이면 시작이 거부되고 이유가 로그(`잘못된 서버 설정: …`)에 남아요. 반영 확인: `GET /api/health` → `"accounts": "entra"`.

### 2.3 서버가 토큰을 검사하는 방법

계약의 표를 그대로 구현했어요(`api/src/auth/jwt.ts`, `jwks.ts`). 요약:

| 단계 | 규칙 |
| --- | --- |
| 형식 | 8192자 이하 · 점 3개 · base64url · 헤더에 `jku`/`x5u`/`jwk`/`crit` 있으면 거부 |
| 알고리즘 | **`RS256` 만** (`none`/`HS*`/`RS384`/`PS256` … 모두 401). Node 내장 `crypto` 만 써요(새 의존성 없음) |
| 서명 | 헤더 `kid` 로 JWKS 키 선택 → 서명 확인 **후에** 클레임을 봐요 |
| 클레임 | `iss` 정확히 일치 · `aud` · `tid` · `ver`(있으면 `2.0`) · `idtyp=app` 거부 · (설정 시) `scp` · `oid` 는 GUID(소문자로 저장) |
| 시간 | `exp`(없거나 지남 → 401 `token_expired`) · `nbf`(미래 → 401) — `USER_TOKEN_SKEW_SEC`(기본 60초) 허용. `iat` 는 강제하지 않아요 |
| 이메일 | 검증된 토큰의 `email` → (없거나 형식이 아니면) `preferred_username`. 소문자·공백 제거·254자·`local@domain` 형식, 아니면 `null`. 표시/검색용일 뿐 **권한 판단에 쓰지 않아요** |

JWKS 키 캐시:

| 상황 | 동작 |
| --- | --- |
| 정상 | 키 집합을 24시간 캐시해요(서버 프로세스마다) |
| 모르는 `kid` | **최대 1분에 1번** 키를 다시 받아 보고, 그래도 없으면 그 `kid` 를 5분간 부정 캐시(없는 키로 외부 요청을 만들게 할 수 없어요) → 401 |
| 키 회전 | 새 키가 쓰이기 시작하면 첫 요청이 갱신을 일으켜요. 목록에서 빠진 키는 다음 갱신 때 신뢰를 잃어요 |
| 엔드포인트 장애 | 요청 3초 제한 · 응답 64KB 제한 · 리디렉션 거부. **캐시도 없으면 503 `auth_unavailable`**(+`Retry-After: 5`). 실패 후 5초는 재시도하지 않아요. 캐시가 만료돼도 이미 아는 키는 최대 7일간 계속 써요(그 사이 모르는 키는 503) |

오류 응답은 계약대로예요: 서명/클레임 문제 401 `unauthorized` · 만료 401 `token_expired` · 키 조회 불가 503 `auth_unavailable`. 어떤 검사에서 실패했는지는 일부러 응답에 담지 않아요.

> **네트워크**: Function App 에서 `*.ciamlogin.com` **443 아웃바운드**가 열려 있어야 해요. VNet 통합 + 아웃바운드 제한(NSG/방화벽)을 쓰면 JWKS 조회가 막혀 모든 로그인이 503 이 돼요 **[변경 필요: 배포 단계에서 확인]**.

## 3. Entra 앱 등록·설정 (이미 만들어 둔 것의 요약과 재현)

외부 테넌트 안에 앱 3개와 사용자 흐름 1개가 있어요(스파이크 §1, `tools/spikes/entra/configure-tenant.mjs` 가 멱등으로 만들어요).

| 앱/구성 | 설정 |
| --- | --- |
| **HL SPA** | 플랫폼 **단일 페이지 애플리케이션(SPA)**, 리디렉션 URI(§5), ID 토큰 `email` 선택 클레임, 관리자 동의(AllPrincipals): HL API `access_as_user` + Graph `openid profile offline_access email` |
| **HL API** | 앱 ID URI `api://<API 클라이언트 ID>`, 범위 `access_as_user`, **토큰 버전 v2**(`requestedAccessTokenVersion = 2`), 액세스 토큰 `email` 선택 클레임 |
| **HL Account Admin** | 계정 삭제 전용. Graph **앱 역할 `User.DeleteRestore.All` 하나만**(§8) |
| 사용자 흐름 **HL-SignUpSignIn** | 가입+로그인, **Email one-time passcode**(비밀번호 없음), 속성: 이메일 + 표시 이름(선택), HL SPA 연결 |
| 회사 브랜딩 | `ko-KR` 로컬라이제이션(한국어 안내문) |

> 외부 테넌트는 **사용자 동의가 불가능**해요. SPA 가 API 범위를 쓰려면 관리자 동의(조직 대신 동의)가 미리 있어야 해요(없으면 로그인 때 `AADSTS65001`) [문서].

### `email` 선택 클레임 켜기

관리자 화면에서 이메일을 보려면 **액세스 토큰**에 `email` 이 있어야 해요. 없으면 서버는 `preferred_username`(이 테넌트에서는 가입 이메일과 같음 [실증])을 대신 쓰고, 그것도 없으면 `null` 로 저장해요.

1. Entra 관리 센터(**외부 테넌트**로 전환) → *앱 등록* → **HL API** → *토큰 구성* → *선택적 클레임 추가*
2. 토큰 유형 **액세스** → `email` 선택 → 추가 (Microsoft Graph `email` 권한을 켤지 물으면 **켬**)
3. (ID 토큰 표시용) **HL SPA** 에서 같은 방법으로 토큰 유형 **ID** → `email`
4. 매니페스트에서 HL API 의 `requestedAccessTokenVersion` 이 `2` 인지 확인

이미 로그인한 사용자의 **기존 토큰에는 반영되지 않아요**. 새 토큰을 받아야 해요(재로그인, 또는 `forceRefresh` — 선택 클레임이 `forceRefresh` 로 반영되는지는 **[미검증]**). 서버는 다음 호출에서 저장된 이메일을 새 값으로 갱신해요.

## 4. 브라우저 설정 (`window.HL_CONFIG.auth`)

`assets/js/shared/config.js` 의 `auth` 키예요(공개 식별자만, 시크릿 금지). 실제 파일 반영은 **배포 단계**에서 해요.

**운영 값 스니펫**

```js
window.HL_CONFIG = {
  apiBase: '<API 주소>',
  timeoutMs: 10000,
  pollMs: 2000,
  auth: {
    mode: 'entra',
    authority: 'https://<서브도메인>.ciamlogin.com/',
    clientId: '<SPA 클라이언트 ID>',
    scopes: ['api://<API 클라이언트 ID>/access_as_user'],
    redirectUri: '<사이트 주소>/login/',
    postLogoutRedirectUri: '<사이트 주소>/login/',
    knownAuthorities: ['<서브도메인>.ciamlogin.com'],
  },
  features: { classMode: false }, // 빌드가 --class-mode on|off 로 써요(§12). 기본 false = 클래스(핸즈온) 화면 숨김
};
```

**빌드로 넣는 방법(통합 단계에서 추가)**: 위 값을 파일에 커밋하지 않고 `tools/build/build-site.mjs` 의 인자/환경 변수로 줘요 — `--auth-authority` · `--auth-client-id` · `--auth-scopes` · `--auth-redirect-uri` · `--auth-post-logout-redirect-uri` (환경 변수 `AUTH_AUTHORITY` · `AUTH_CLIENT_ID` · `AUTH_SCOPES` · `AUTH_REDIRECT_URI` · `AUTH_POST_LOGOUT_REDIRECT_URI`). `mode: 'entra'` 는 자동으로 들어가고, `knownAuthorities`(`*.ciamlogin.com` 이면 authority 에서 만들어짐)는 기본값이면 생략해요. 하나도 안 주면 `auth` 를 넣지 않고(로그인 미설정 안내), 일부만/잘못된 값/`--api-base` 없이 주면 빌드가 실패해요. 클래스(핸즈온) 화면은 `--class-mode on|off`(환경 변수 `CLASS_MODE`)로 정해요 — 안 주면 기본값 **숨김**(챌린지 전용)이에요. 예: `node tools/build/build-site.mjs --out dist/site --api-base <API 주소> --auth-authority https://<서브도메인>.ciamlogin.com/ --auth-client-id <SPA 클라이언트 ID> --auth-scopes api://<API 클라이언트 ID>/access_as_user --auth-redirect-uri <사이트 주소>/login/ --auth-post-logout-redirect-uri <사이트 주소>/login/`.

**로컬 개발(진짜 Entra 로그인을 로컬 사이트에서)**: 같은 값에 `redirectUri`/`postLogoutRedirectUri` 만 `http://localhost:8080/login/` 로, `apiBase` 는 로컬 API(`http://localhost:7071`) 또는 배포 API 로 바꿔요(배포 API 를 쓰려면 `ALLOWED_ORIGIN` 에 `http://localhost:8080` 이 있어야 해요).

**mock(브라우저 안 가짜 로그인)**: `apiBase: ''` 로 두면 `auth` 없이도 mock 이에요. 로컬 서버와 쓰는 mock 로그인은 `auth: { mode: 'mock' }`.

| 키 | 설명 |
| --- | --- |
| `authority` | 외부 테넌트 주소. 끝 슬래시 포함 형태로 실증했어요 [실증] |
| `clientId` | **SPA 앱**의 클라이언트 ID (API 앱이 아님) |
| `scopes` | **API 범위 하나**. `openid`/`profile`/`offline_access` 는 MSAL 이 자동으로 더해요 |
| `redirectUri` | 로그인 후 돌아올 주소. **Entra 에 등록한 값과 문자 그대로 같아야** 해요(스킴·호스트·경로·끝 슬래시) |
| `postLogoutRedirectUri` | 로그아웃 후 복귀 주소(§5) |
| `knownAuthorities` | `*.ciamlogin.com` 이면 프런트가 authority 에서 만들어요. 스파이크에서는 없어도 동작했어요 [실증] |
| `cacheLocation` | **설정하지 않아요.** MSAL 캐시는 항상 `sessionStorage` — 탭/브라우저를 닫으면 로그인이 사라져요(§12). 예전 값(`localStorage`)은 무시해요 |

MSAL 번들은 `assets/vendor/msal/msal-browser.min.js`(v4.30.0 LTS UMD, 전역 `window.msal`)이고, 프런트 `assets/js/shared/auth.js` 가 클래식 `<script>` 로 불러와요(경로와 전역 이름이 일치함을 확인했어요). 사이트 빌드의 공개 파일 허용 목록에 `assets/vendor/` 가 들어가야 해요 **[변경 필요: deploy]**.

## 5. 리디렉션 URI와 로그아웃 후 복귀

| URI | 용도 | 등록 상태 |
| --- | --- | --- |
| `<사이트 주소>/login/` | 운영 로그인 복귀 + 로그아웃 복귀 | ✅ 등록됨(2026-11-25 5차 배포, 기존 URI 4개 유지). 로그인 버튼 → Microsoft 로그인 화면이 `AADSTS50011` 없이 열리는 것을 라이브에서 확인 — [`deployment.md`](deployment.md) 1-1절 |
| `http://localhost:8080/login/` | 로컬 개발 | ❌ **[변경 필요]** 위와 같음 |
| 사이트 `/` · `/auth/callback.html` | 스파이크 테스트 페이지용 | ✅ 스파이크가 등록(4개 중 SWA 2개) |
| `http://localhost:8080/` · `http://localhost:8080/auth/callback.html` | 스파이크 테스트 페이지용 | ✅ 스파이크가 등록(4개 중 localhost 2개) |

- SPA 플랫폼의 리디렉션 URI 로 등록해요(웹 플랫폼이 아님). 불일치하면 로그인 중에 `AADSTS50011` 이에요. 미등록 주소는 **로그인 후에야** 문제가 드러날 수 있어요 [실증].
- `/login` 과 `/login/` 은 SWA 가 같게 서빙하지만 Entra 는 **문자 그대로** 비교해요 → 프런트가 항상 끝 슬래시 형태(`/login/`)로 보내고, 등록도 같은 형태로 해요.
- 사이트를 서브패스(`/<repo>/`)로 호스팅하면 그 주소도 따로 등록해요.
- 이 세션은 **테넌트 설정을 바꾸지 않았어요.** 위 두 URI 추가는 승인 후 배포 단계에서 해 주세요(포털: *앱 등록 › HL SPA › 인증 › SPA › URI 추가*).

**로그아웃 후 복귀**: `logoutRedirect` 는 로그아웃 후 ciamlogin 화면에 머물러 **자동으로 돌아오지 않았어요** [실증](등록된 `/` 를 `postLogoutRedirectUri` 로 줬는데도). `postLogoutRedirectUri` 는 등록된 SPA 리디렉션 URI 중 하나여야 하는 것으로 알려져 있어요 [문서]. 그래서 권장 방식은 두 가지예요.

1. **앱 상태만 정리하는 로그아웃**(프런트 `auth.signOut({ local: true })` — MSAL 캐시 삭제 후 앱 안에서 복귀). 이 사이트에서 로그아웃돼요. Microsoft 쪽 로그인 세션(SSO 쿠키)은 남을 수 있지만, 다음 일반 로그인은 `prompt: 'login'` 이라 코드 입력부터 다시 해요(§12).
2. 완전 로그아웃이 필요하면 `logoutRedirect` + 등록된 `postLogoutRedirectUri`. 복귀 여부는 **[미검증]** 이에요(`logoutPopup` 도 **[미검증]**).

## 6. 로그인·가입 흐름

- **신규 가입은 `prompt: 'create'`**, **그 밖의 모든 로그인은 `prompt: 'login'`** 으로 시작해요. 가입 화면이 바로 열려요 [실증]. 같은 이메일로 `prompt` 없이 로그인을 시작하면 신규 주소는 "해당 이메일 주소가 있는 계정을 찾을 수 없습니다" 가 보였다는 보고가 있어요(스파이크 §5). `prompt: 'login'` 은 브라우저에 남은 Microsoft SSO 쿠키를 무시하고 이메일·코드 화면을 매번 보여 줘요(§12).
  ```js
  const request = { scopes, extraQueryParameters: { ui_locales: 'ko-KR' } };
  await pca.loginRedirect({ ...request, prompt: 'create' });        // 가입
  await pca.loginRedirect({ ...request, prompt: 'login', loginHint: 'me@gmail.com' }); // 로그인(이메일 미리 채우기, 항상 재인증)
  ```
  현재 `auth.js` 의 `signIn` 은 `prompt`(`create`/`login`)와 `ui_locales` 를 모두 보내요.
- 한국어 화면·메일 [실증]: 8자리 코드, 1분 이내 수신(네이버 1건), 유효 30분 [문서].
- 계정은 **JIT** 로 생겨요: 로그인 후 첫 `GET /api/account` 때 서버가 `users` 행을 만들어요(계약).

### 회사/학교 이메일 — 가입·로그인이 되는 환경이 있어요 (2026-11-26 정정)

> **정정(2026-11-26):** 같은 환경의 일반 Edge 에서도 회사 메일 가입이 확인됐어요. 스파이크의 `AADSTS50020`(3경로 실패)의 **원인은 미확정**이에요(스파이크 시점의 설정·테스트 페이지/요청 파라미터 차이 가능성). 현재는 회사 메일 가입이 동작하므로 로그인 화면은 "개인 이메일만"이라고 안내하지 않아요. **교차 테넌트 설정 변경(스파이크 대안 C)이나 자체 OTP(스파이크 §10)는 지금 필요하지 않아요.** 오류가 재현되면 사용자 흐름·교차 테넌트 인바운드 설정을 점검 대상으로 삼아요.

스파이크 당시 기록: `@<조직 도메인>` 처럼 자체 Entra 도메인이 있는 이메일은 이 구성에서 가입·로그인이 모두 **`AADSTS50020`** 으로 막혔고(3가지 경로 재현, OTP 메일도 오지 않았어요 [실증, 위 정정 참고]), 교차 테넌트 설정 변경(스파이크 대안 C)은 **승인되지 않았고 시도하지 않았어요.** Outlook.com/Hotmail 같은 Microsoft 개인 계정은 **[미검증]** 이에요.

사용자 안내 문구(로그인 화면은 frontend 세션이 정해요 — `auth.js` 는 `AADSTS50020` 을 감지해 `work_account` 오류로 안내해요):

| 위치 | 문구 |
| --- | --- |
| 로그인 화면 카드 제목 | 이메일로 가입하고 시작해요 (처음 오는 사람 기준 — 가입이 맨 위, 로그인은 그 아래예요) |
| 가입 버튼 바로 위 안내(크게) | 처음 오셨다면 먼저 가입해 주세요. — 실제 계정: 다음 화면(Microsoft)에서 이메일을 입력하고, 메일로 받은 일회용 코드만 입력하면 돼요. 비밀번호는 필요 없어요. / mock: 비밀번호나 확인 코드 없이 이메일만 입력하면 돼요. |
| 가입 버튼 바로 위 안내 | 개인 메일, 회사 메일 모두 사용할 수 있어요 — Microsoft 계정이 아니어도 괜찮아요. 평소 쓰는 이메일 주소를 그대로 입력해 주세요. (mock·실제 계정 둘 다, 같은 카드 안에서 가입 버튼 바로 위에 보여요. 허브의 "챌린지는 이렇게 진행돼요" 1단계에도 한 줄 있어요) |
| 가입 버튼 바로 위 안내 | 행사가 끝나면 이메일은 삭제돼요 — 가입한 이메일은 로그인에만 쓰이고, 행사 종료 후 운영자가 삭제해요. |
| 가입 버튼 | 이메일로 가입하기 (큰 파란 버튼, 맨 위 — 실제 계정은 `prompt: 'create'`) |
| 구분선 | 이미 가입된 계정이 있으시면 로그인으로 진행해 주세요 |
| 로그인 버튼 | 이메일로 로그인 (작은 보조 버튼, 구분선 아래) |
| 로그인 버튼 아래(실제 계정) | 혹시 가입한 적이 없는데 '로그인'을 누르면 Microsoft 가 계정을 찾을 수 없다고 안내해요. 그때는 위의 '이메일로 가입하기'를 눌러 주세요. |
| `AADSTS50020` 이후 | 회사 계정으로 가입하는 중 문제가 생겼어요. 휴대폰이나 다른 브라우저, 또는 다른 이메일로 다시 시도해 주세요. (원인을 단정하지 않아요) |

## 7. 토큰 수명과 `forceRefresh`

| 항목 | 값 |
| --- | --- |
| 액세스 토큰 | 약 **72~87분**(60~90분 사이 무작위) [실증]. 서버는 매 요청마다 검증해요 |
| ID 토큰 | 약 65분 [실증] |
| 서버 허용 오차 | `USER_TOKEN_SKEW_SEC`(기본 60초) |
| 리프레시 | MSAL 이 로그인 때 받은 리프레시 토큰으로 `acquireTokenSilent` 갱신. SPA 리프레시 토큰은 약 24시간 고정 수명으로 알려져 있어요 **[문서·미실증]** → 하루가 지나면 다시 로그인해야 할 수 있어요 |

- 호출마다 `acquireTokenSilent({ scopes, account })` 를 쓰면 MSAL 이 캐시된 토큰을 돌려주고, 만료가 가까우면(기본 5분 이내) 알아서 갱신해요. 토큰을 우리 코드가 따로 저장하지 않아요.
- **`forceRefresh: true`** 는 캐시를 건너뛰고 Entra 에서 새 토큰을 받아요(네트워크 호출). 쓸 때: ① 서버가 **401 `token_expired`** 를 줬을 때 **1번만** 갱신하고 재시도, 그래도 401 이면 로그인 화면으로 ② `email` 선택 클레임을 막 켠 직후 이메일이 비어 있을 때(반영은 **[미검증]**).
- 갱신이 `interaction_required`/`login_required` 로 실패하면 토큰이 없는 상태로 보고 로그인 화면으로 보내요(`auth.js` 가 이렇게 해요).

## 8. 계정 삭제 (Entra 쪽)

`DELETE /api/admin/users/{id}`(관리자 삭제)는 **우리 테이블 데이터만** 지워요(사용자 본인의 `DELETE /api/account` 는 403 `account_delete_disabled` 로 막혀 있어요). 같은 계정으로 다시 로그인하면 빈 새 계정이 만들어져요(계약). Entra 사용자까지 지우려면 **앱 전용 Graph 호출**이 필요해요 [실증, 스파이크 §7]:

| 항목 | 값 |
| --- | --- |
| 앱 | 외부 테넌트의 **HL Account Admin** (`<ADMIN_APP_CLIENT_ID>`) |
| 권한 | Graph 앱 역할 **`User.DeleteRestore.All` 하나만** (삭제 + 영구 삭제 + 조회까지 이 권한으로 충분했어요) |
| 인증 | client credentials. 토큰 주소 `https://<서브도메인>.ciamlogin.com/<tid>/oauth2/v2.0/token`, `scope=https://graph.microsoft.com/.default` |
| 관리 ID | **쓸 수 없어요** — Function App(원 환경의 Microsoft 365 데모 테넌트)과 사용자(외부 테넌트)의 테넌트가 달라요 [문서] |

삭제 순서: ① 우리 데이터 삭제(관리자 `DELETE /api/admin/users/{id}`) → ② 앱 전용 토큰 → ③ `DELETE https://graph.microsoft.com/v1.0/users/{oid}` (soft delete) → ④ `DELETE https://graph.microsoft.com/v1.0/directory/deletedItems/{oid}` (영구 삭제 — ③ 직후엔 404 일 수 있어 몇 초 뒤 재시도). ④ 를 생략하면 30일 뒤 자동 영구 삭제돼요 [문서]. `oid` 는 우리 `users` 행의 `id` 와 같아요.

**시크릿 다루기** (값은 어디에도 적지 않아요):

1. Entra 관리 센터(외부 테넌트) → *앱 등록 › HL Account Admin › 인증서 및 비밀* → *새 클라이언트 비밀*. 최대 24개월이에요 — **만료일을 캘린더에 적어 둬요**. 값은 만든 직후 한 번만 보여요.
2. Key Vault 는 이 구독의 정책(공용 접근 차단)으로 쓰기 어려워서 **앱 설정**으로 넣어요. 화면에 값을 찍지 않도록 보안 입력으로 받아 넘겨요:
   ```powershell
   $secret = Read-Host 'HL Account Admin 클라이언트 비밀' -AsSecureString
   $plain = [System.Net.NetworkCredential]::new('', $secret).Password
   az functionapp config appsettings set -g <resourceGroup> -n <functionAppName> --settings "ENTRA_GRAPH_CLIENT_ID=<ADMIN_APP_CLIENT_ID>" "ENTRA_GRAPH_CLIENT_SECRET=$plain" | Out-Null
   Remove-Variable plain, secret
   ```
3. 회전: 새 비밀 추가 → 앱 설정 교체 → 이전 비밀 삭제. 비밀 전파에 수 초가 걸려 첫 토큰 요청이 `AADSTS7000215` 로 실패할 수 있어요 → 재시도하면 돼요.
4. 채팅·이슈·커밋·로그에 비밀을 붙여 넣지 않아요. 유출됐다면 즉시 해당 비밀을 삭제하고 새로 발급해요.

현재 서버 코드는 Entra 삭제를 호출하지 않아요. 지금은 운영자가 스크립트(예: `tools/spikes/entra/delete-probe.mjs` 의 흐름)로 처리하고, 자동화하려면 backend-core 에 관리자 삭제 뒤 Graph 호출을 넣는 작업이 필요해요(best-effort 로 실패해도 우리 데이터 삭제는 성공 처리). 비용: client credentials 토큰 요청은 **M2M 인증 애드온(거래당 과금)** 이에요 [문서] — 삭제가 드물고 토큰을 약 1시간 캐시하면 소액이에요(단가 **[미검증]**).

## 9. 로컬 개발·테스트 (`AUTH_MODE=dev`)

진짜 Entra 없이 로컬 서버에서 사용자 토큰 흐름을 시험하는 방법이에요(운영에서는 시작이 거부돼요).

```powershell
cd api
npx tsx test/auth/dev-token.ts                     # 키 한 쌍을 만들고 서버 설정 줄과 호출 예시를 출력
# 출력된 `$env:AUTH_MODE = 'dev'; $env:DEV_AUTH_PUBLIC_KEY = '…'` 줄을 붙여 넣고
npm run dev:local                                  # http://localhost:7071
curl.exe -H "Authorization: Bearer <출력된 토큰>" http://localhost:7071/api/account
```

- `--key <파일>` 을 주면 개인 키를 그 파일에 보관해서(저장소 밖에 두세요) 서버를 다시 켜도 같은 공개 키로 새 토큰을 만들 수 있어요. `--oid`/`--email`/`--ttl` 로 사용자를 바꿔요.
- 토큰의 `iss`/`aud`/`tid` 는 `ENTRA_*` 가 설정돼 있으면 그 값, 없으면 `https://login.dev.local/00000000-0000-0000-0000-000000000000/v2.0` · `hands-on-lab-dev` · `00000000-0000-0000-0000-000000000000`.
- `DEV_AUTH_PUBLIC_KEY` 는 PEM 공개 키(SPKI)예요. 한 줄로 넣을 땐 줄바꿈을 `\n` 으로 써도 돼요. **개인 키를 넣으면 시작이 거부돼요.**
- 테스트(`npm test --prefix api`)는 실행할 때마다 일회용 키쌍을 만들어요(개인 키를 저장소에 두지 않아요).

## 10. 장애 · 롤백

| 상황 | 증상 | 대처 |
| --- | --- | --- |
| 계정 기능만 끄고 싶음 | — | 앱 설정 **`AUTH_MODE` 를 지워요**(나머지 `ENTRA_*` 는 둬도 돼요). 재시작 후 `/api/account`·`/api/challenges*`·`/api/admin/users*` 가 **404 `accounts_disabled`**, `/api/health` 의 `accounts` 는 `"off"`. 클래스 모드는 영향 없고, 저장된 사용자 데이터(테이블)는 그대로예요. 다시 켜려면 `AUTH_MODE=entra` 를 넣어요 |
| 잘못된 설정으로 시작 실패 | `잘못된 서버 설정: …` 로그, API 가 500 | 로그의 설정 이름을 고치거나 `AUTH_MODE` 를 지워 먼저 복구해요 |
| 모든 로그인이 503 `auth_unavailable` | JWKS 를 못 가져오고 캐시도 없음(예: 재시작 직후 + 아웃바운드 차단) | `*.ciamlogin.com:443` 아웃바운드, `ENTRA_JWKS_URI` 오타를 확인해요. 캐시가 있으면 이미 아는 키는 계속 통과해요 |
| 로그인은 되는데 모든 호출이 401 | 설정 불일치 | `ENTRA_AUDIENCE` 는 `api://…` 가 아니라 **API 앱 클라이언트 ID**, `ENTRA_ISSUER` 는 **GUID 서브도메인** 형식, 토큰 `ver` 가 `2.0`(HL API 토큰 버전), 브라우저 `scopes` 가 API 범위인지 확인해요. 토큰을 jwt.ms 같은 외부 사이트에 붙이지 말고 `node tools/spikes/entra/decode-token.mjs <파일>`(클레임만 출력, 서명 검증 없음)을 써요 |
| 이메일이 비어 있음 | 액세스 토큰에 `email` 없음 | §3 `email` 선택 클레임, 새 토큰 발급 |
| 가입/로그인 때 `AADSTS50020` | 원인 미확정(스파이크에서 재현됐지만 2026-11-26 같은 환경의 Edge 에서는 회사 메일 가입이 됨, §6 정정) | 휴대폰이나 다른 브라우저, 다른 이메일로 다시 시도해요. 재현되면 사용자 흐름·교차 테넌트 인바운드 설정을 점검해요 |
| 로그인 후 `AADSTS50011` | 리디렉션 URI 불일치 | §5 — 등록값과 `HL_CONFIG.auth.redirectUri` 를 문자 그대로 맞춰요 |
| `AADSTS65001` | 관리자 동의 없음 | §3 관리자 동의(조직 대신 동의) |
| Entra 장애 | 로그인/가입 불가 | 이미 받은 토큰은 만료 전까지 통과(서버는 Entra 를 요청마다 부르지 않아요). 클래스 모드는 영향 없어요 |

## 11. 다른 세션 · 배포 단계에 넘기는 일

| 대상 | 내용 |
| --- | --- |
| **테넌트(승인 필요)** | HL SPA 리디렉션 URI 에 `<사이트>/login/` 와 `http://localhost:8080/login/` 추가(§5) — 이 세션은 테넌트를 바꾸지 않았어요 |
| **deploy** | 앱 설정 `AUTH_MODE`/`ENTRA_*`(§2.2) · SWA 공개 파일 허용 목록에 `assets/vendor/` · Function App 의 `*.ciamlogin.com:443` 아웃바운드 · `HL_CONFIG.auth` 운영 값(§4) · 계정 삭제 시크릿을 앱 설정으로(§8) |
| **frontend-accounts** | 신규 가입 버튼에서 `prompt: 'create'` 와 `extraQueryParameters: { ui_locales: 'ko-KR' }`(§6) · 안내 문구(§6) · 401 `token_expired` 에서 `forceRefresh` 1회 재시도(§7) · 완전 로그아웃이 필요하면 `logoutRedirect` 동작 확인(§5) |
| **backend-core** | `src/config.ts` 는 `DEV_AUTH_PUBLIC_KEY` 가 비어 있지만 않으면 통과해요(PEM 형식은 안 봐요). `test/helpers.ts` 의 `accountsEnv()` 는 `test-only-key` 를 쓰는데, 이 값으로는 `createUserTokenVerifier` 가 시작을 거부해요(FakeVerifier 를 주입하는 테스트에는 영향 없어요). `ENTRA_*` 이름은 `ENTRA_AUDIENCE` 로 통일했어요 |

**[미검증]** (구현·배포 단계에서 확인): 사이트 도메인에서의 실제 로그인, 로그아웃 후 복귀(`logoutRedirect`/`logoutPopup`), `forceRefresh` 로 선택 클레임 반영, 메일 발신자/스팸 분류(Outlook/Gmail/회사 메일), M2M 단가, Microsoft 365 데모 테넌트 정확한 만료일, SPA 리프레시 토큰 수명, Microsoft 개인 계정(Outlook.com 등) 가입.

## 12. 세션 정책(공용/대여 기기)

대여 랩탑·공용 PC 를 쓰는 행사를 전제로, **브라우저/탭을 닫으면 로그아웃, 새로고침은 유지, 새 로그인은 항상 이메일+코드를 다시 입력**하게 해요.

| 규칙 | 구현 |
| --- | --- |
| 로그인 상태는 **`sessionStorage` 에만** 둬요 | MSAL `cacheLocation` 고정(`auth.js`, 설정으로 바꿀 수 없어요) · 강사 키/수강생 토큰(`token-store.js`) · mock 세션 `hl.auth.mock` · 로그인 복귀 주소 `hl.auth.returnTo` |
| 탭/브라우저를 닫으면 로그아웃 | `sessionStorage` 는 탭 단위라 사라져요. 새 탭·새 창은 로그아웃 상태로 시작해요 |
| 같은 탭 새로고침은 유지 | 세션 만료(강사 8시간, 사용자 토큰 수명) 전까지 그대로예요 |
| 새 로그인은 항상 재인증 | 일반 로그인 `prompt: 'login'`, 가입 `prompt: 'create'`(§6). 앱을 열 때 `ssoSilent` 같은 조용한 자동 로그인은 쓰지 않아요 — 토큰이 없으면 로그인 안 된 상태예요 |
| 예전 localStorage 흔적 정리 | 앱이 시작할 때 `localStorage` 의 `msal.*` · `hl.auth.mock` · `hl.admin.token` · `hl.student.token` 을 지워요(이전 버전이 남긴 로그인 상태) |
| 로그아웃 | 기존대로 Microsoft 로그아웃을 거쳐 `login/` 으로 돌아와요 |
| 강사 키 로그인 | 키 입력 → 토큰은 `sessionStorage`. 탭/브라우저를 닫으면 키를 다시 입력해야 해요 |

**왜 `prompt: 'login'` 인가**: MSAL 캐시를 지워도 Microsoft(`ciamlogin.com`) 쪽에는 로그인 세션 쿠키(SSO)가 남을 수 있어요. 그대로 두면 다음 사람이 '로그인'을 눌렀을 때 코드 입력 없이 앞사람 계정으로 바로 들어갈 수 있어요. `prompt: 'login'` 은 그 쿠키를 무시하고 이메일·코드 화면을 매번 보여 줘요.

**클래스 모드(숨김 상태)에 미치는 영향**: 수강생 토큰도 `sessionStorage` 라서 학생이 탭을 닫았다 다시 열거나 새 탭으로 링크를 열면 같은 기기에서 '이어하기'가 안 되고 닉네임으로 다시 참여해야 해요(진도는 서버에 남아요). 클래스 모드는 `HL_CONFIG.features.classMode`(기본 false)로 화면에서만 숨겨 둔 상태이고, 켜면 예전 화면이 그대로 돌아와요(API·데이터는 그대로예요).

**남는 한계**
- 브라우저의 이메일 **자동완성**은 브라우저 설정이라 막을 수 없어요(공용 PC 라면 자동완성을 끄거나 시크릿 창을 쓰게 안내해요).
- 닫기 전에 발급된 액세스 토큰은 **만료 전까지 유효**해요(약 1시간대, §7). 브라우저를 닫아도 서버가 토큰을 즉시 폐기하지는 않아요.
- Microsoft 쪽 SSO 쿠키는 브라우저를 닫아도 남을 수 있어요. 새 로그인이 재인증을 강제하므로 앱 입장에서는 영향이 없지만, Microsoft 계정 화면 자체를 닫는 방법은 아니에요.
- 같은 브라우저 창에서 **탭을 복제**하거나 `window.open` 으로 연 탭은 그 시점의 `sessionStorage` 를 복사해 가져요.

**이메일 보관과 폐기(자동 아님)**: 로그인에 쓴 이메일은 Entra 외부 테넌트의 사용자로 남고, 사용자 본인의 계정 삭제는 막혀 있어요(`DELETE /api/account` → 403 `account_delete_disabled`). 관리자 삭제(`DELETE /api/admin/users/{id}`)도 **우리 테이블(닉네임·포인트·진행 기록)만** 지워요(§8). 로그인 화면은 "행사가 끝나면 이메일은 삭제돼요 — 행사 종료 후 운영자가 삭제해요"라고 안내하므로, **행사 종료 후 운영자가 Entra 사용자와 앱 데이터를 직접 삭제하는 운영 절차가 필요해요(자동 삭제가 아니에요).**
