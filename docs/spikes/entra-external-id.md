# Entra External ID(외부 테넌트) 스파이크 결과

- 작성: 2026-11-25 (KST) · 담당: ENTRA SPIKE 워크스트림 · 상태: **검증 완료(회사 이메일 대응 결정만 남음)**
- 표기: **[실증]** = 이 환경에서 직접 실행·확인(일시·명령 명시), **[문서]** = Microsoft Learn/Q&A 근거(링크), **[미검증]** = 확인 못 함.
- ID 표기: 실제 GUID 는 커밋하지 않고 placeholder 사용 (`<EXT_TENANT_ID>` 등). 값은 코디네이터 보고 메시지와 로컬 `tools/spikes/entra/config.local.json`(gitignore)에 있음.

## 0. 결론

> **정정 메모 (2026-11-26):** 이 문서가 기록한 "회사(Entra 도메인) 이메일은 가입·로그인이 모두 막힌다"는 결론은 **확정이 아니에요.** 같은 환경의 일반 Edge 에서도 회사 메일 가입이 확인됐어요. 아래 `AADSTS50020` ×3 재현의 **원인은 미확정**이에요(스파이크 시점의 설정·테스트 페이지/요청 파라미터 차이 가능성). 현재는 회사 메일 가입이 동작하므로 아래 권고 1·2(교차 테넌트 설정 변경 C, 자체 OTP)는 **지금 필요하지 않아요.** 오류가 재현되면 사용자 흐름·교차 테넌트 인바운드 설정이 점검 대상이에요. 아래 본문은 당시 기록 그대로 두었어요(표의 "불가"는 "당시 스파이크에서 불가"로 읽어 주세요).

**판정: 조건부 가능.** 개인 이메일(비-Entra 도메인)로는 *이메일 일회용 암호(OTP) 가입 → 재로그인 → 액세스 토큰 → API 검증 → 앱 전용 계정 삭제*까지 전부 실증했다. 그러나 **회사(Entra 테넌트가 있는 도메인) 이메일은 가입·로그인 모두 막힌다** (AADSTS50020, 3가지 경로 재현 — 위 정정 메모 참고).

| 요구사항 | 결과 | 근거 |
|---|---|---|
| 외부 테넌트 생성 (이 계정/구독/정책) | ✅ 가능 | [실증] 생성 ~1분, 정책 차단 없음 (§2) |
| 한국 데이터 위치 | ⚠️ 한국 전용 없음 → **Asia Pacific** | [실증] `location` 목록, [문서] Go-Local 은 호주·일본만 |
| 이메일 OTP(비밀번호 없음) 가입/로그인, 개인 이메일 | ✅ 가능 | [실증] 네이버 메일: 가입 + 재로그인, 메일 1분 이내·한국어·8자리 |
| **회사(Entra 도메인) 이메일 가입/로그인** | ❌ **불가(당시 스파이크)** — ⚠️ 2026-11-26 정정: 같은 환경의 Edge 에서 가입이 확인됨, 원인 미확정 | [실증, 스파이크 당시] `@<조직 도메인>` → AADSTS50020 ×3 (§8) |
| 토큰 검증용 userId(`oid`)·이메일 | ✅ 가능 (`email` 은 선택 클레임 추가 필요) | [실증] (§6) |
| SPA 정적 호스팅 + MSAL.js | ✅ 가능 (v4.30.0 LTS UMD 권장) | [실증] redirect·popup 성공 (§5) |
| 계정 삭제(우리 데이터 + Entra 사용자) | ✅ 가능 (앱 전용 `User.DeleteRestore.All` 하나로 삭제+영구삭제) | [실증] (§7) |
| 비용 | ✅ 월 활성 사용자 50,000명까지 무료 | [문서] (§9) |
| Microsoft 365 데모 테넌트 수명 | ⚠️ **위험**: 핵심 라이선스 갱신일 2026-12-12 | [실증] Graph `directory/subscriptions` (§9) |

**권고 (사용자 결정 필요 → §11)**
1. 사용자층에 회사 이메일이 많다면 Entra 단독으로는 부족하다. 먼저 **교차 테넌트 액세스 '기본 인바운드 B2B 협업' 차단**(되돌릴 수 있는 설정 1건)이 회사 메일 가로채기를 막는지 시험할 것을 제안한다 — **[미검증·미시도]**, 사용자 명시 승인 전에는 변경하지 않았다.
2. 그래도 안 되면 **대안 A(자체 OTP + Azure Communication Services Email)** 가 현실적 (도메인 + DNS 필요, §10).
3. 운영용이면 **내구성 있는 구독에 새 외부 테넌트**를 만들어야 한다 (외부 테넌트는 다른 워크포스 테넌트의 구독으로 이전 불가, §9).

## 1. 생성한 리소스 (모두 사용자 ask_user 승인 후)

승인: 2026-11-25 ~13:05 KST "외부 테넌트 생성 승인 요청 … 비용/영구성/구독 연결/데모 라이선스 만료 위험 명시" → 답 `approval="승인 (위 이름으로 생성)", custom="그대로"`. 외부 테넌트 안 항목은 13:2x 에 항목 단위로 재승인 ("승인 (1~4 전부)").

| 위치 | 리소스 | 값 | 상태/되돌리기 |
|---|---|---|---|
| 구독 `<구독 이름 1>` | 리소스 공급자 `Microsoft.AzureActiveDirectory` | `NotRegistered` → `Registered` | 구독 수준 설정. `az provider unregister` 가능 |
| 구독 | 리소스 그룹 | `<CIAM 리소스 그룹>` (koreacentral) — `<리소스 그룹>` 은 건드리지 않음 | 비어 있으면 삭제 가능 |
| 구독 | `Microsoft.AzureActiveDirectory/ciamDirectories` | 이름 `<서브도메인>` (`<서브도메인>.onmicrosoft.com`, 표시명 *Hands-on Lab Customers*, 국가 KR, 위치 Asia Pacific, 청구 MAU) → 테넌트 ID `<EXT_TENANT_ID>` | 2026-11-25 13:06 KST 생성. **삭제는 사용자 승인 후에만** (§11) |
| 외부 테넌트 | 앱 등록 **HL SPA** | `<SPA_CLIENT_ID>`, SPA 플랫폼, 리디렉션 4개, ID 토큰 `email` 선택 클레임 | 삭제 가능 |
| 외부 테넌트 | 앱 등록 **HL API** | `<API_CLIENT_ID>`, `api://<API_CLIENT_ID>`, 범위 `access_as_user`, 토큰 v2, 액세스·ID 토큰 `email` 선택 클레임 | 삭제 가능 |
| 외부 테넌트 | 앱 등록 **HL Account Admin** | `<ADMIN_APP_CLIENT_ID>`, Graph 앱 역할 `User.DeleteRestore.All` **만**, 시크릿 없음(테스트용 임시 시크릿은 제거됨) | 삭제 가능 |
| 외부 테넌트 | 관리자 동의(AllPrincipals) | HL SPA → `access_as_user`, Graph `openid profile offline_access email` | 삭제 가능 |
| 외부 테넌트 | 사용자 흐름 **HL-SignUpSignIn** | `<USER_FLOW_ID>`, 가입+로그인, **Email one-time passcode**, 속성 이메일+표시 이름(선택), HL SPA 연결 | 삭제 가능 |
| 외부 테넌트 | 회사 브랜딩 | `ko-KR` + 기본(`0`) 로컬라이제이션: 한국어 안내문·이메일 힌트, 배경 `#E5F1FB`, 헤더 `#0F6CBD` | 삭제 가능 |
| 외부 테넌트 | 엔터프라이즈 앱 *Microsoft Graph Command Line Tools* | device code 로그인 시 자동 생성 + 위임 권한 관리자 동의(앱/사용자 흐름/브랜딩 관리용) | **정리 권장**(동의 취소) |
| 외부 테넌트 | 테스트 사용자 1명 (개인 이메일 `er***@naver.com`) | 삭제 프로브로 **영구 삭제 완료** | 완료 (§7) |
| 로컬 | `tools/spikes/entra/config.local.json`(gitignore), `%TEMP%\entra-spike\*.jwt` | 토큰 파일은 삭제함 | — |

참고: 외부 테넌트 안의 앱 목록에는 시스템 앱 `b2c-extensions-app` 도 있음(건드리지 않음).

## 2. 외부 테넌트 생성 가능 여부 [실증]

| 항목 | 결과 (명령/시각) |
|---|---|
| 로그인 상태 | 기존 az 토큰이 2026-11-22 폐기되어 `AADSTS50173` → 2026-11-25 device code 로 재로그인 (`az login --tenant <WORKFORCE_TENANT_ID> --use-device-code`) |
| 구독 | `<구독 이름 1>` = Enabled, `<구독 이름 2>` = **Disabled** (`az account list`), quota `Internal_2014-09-01`, spendingLimit Off |
| 권한 | 구독 Owner + 관리 그룹 Owner/UAA (`az role assignment list`), 디렉터리 역할 **Global Administrator** (Graph `me/transitiveMemberOf`). 일반 사용자는 `allowedToCreateTenants=false` 이지만 전역 관리자는 가능 |
| 공급자 | `az provider show -n Microsoft.AzureActiveDirectory` → `NotRegistered`; `resourceTypes[ciamDirectories].locations` = Global, United States, Europe, **Asia Pacific**, Australia, Japan |
| 이름 확인 | `POST …/checkNameAvailability?api-version=2023-05-17-preview {"name","countryCode":"KR"}` → `<다른 서브도메인 후보>` = AlreadyExists, `<서브도메인>` = available |
| 조직 정책(Azure Policy) | 구독 정책 할당은 ASC 3건뿐(`az policy assignment list --disable-scope-strict-match`). 공급자 등록·RG·테넌트·앱·사용자 흐름·브랜딩 생성 중 **정책 거부 0건** (이전에 Storage/Key Vault 공용 접근을 막던 조직 정책은 이 작업과 무관) |
| 생성 | `az provider register … --wait` → `az group create -n <CIAM 리소스 그룹> -l koreacentral` → `az rest --method put …/ciamDirectories/<서브도메인>?api-version=2023-05-17-preview` → **201**, 2026-11-25 13:06:19 KST 시작, 13:07 에 `provisioningState=Created` 및 OIDC 메타데이터 응답. 응답의 `sku.name` 은 요청한 `Standard` 가 아니라 `Base`(`tier A0`), `billingConfig.billingType = MAU` |
| 한국 위치 | 국가 KR → 데이터 위치 **Asia Pacific** 로 매핑 [문서 data-residency]. **한국 단독 위치 없음**, Go-Local(지역 고정) 은 호주·일본만 [문서] |
| 구독 연결 | 별도 연결 절차 없이 생성 시 `-1` 구독/RG 에 연결·MAU 청구. 외부 테넌트는 **같은 워크포스 테넌트 안의 구독으로만** 이전 가능 [문서 external-identities-pricing] |

## 3. 설정 절차 (재현용, placeholder)

```powershell
# 0) 워크포스 테넌트 로그인 (사용자가 device code 입력)
az login --tenant <WORKFORCE_TENANT_ID> --use-device-code
# 1) 공급자 등록 + RG
az provider register --namespace Microsoft.AzureActiveDirectory --subscription <SUBSCRIPTION_ID> --wait
az group create -n <CIAM 리소스 그룹> -l koreacentral --subscription <SUBSCRIPTION_ID>
# 2) 외부 테넌트 생성 (body: {"location":"Asia Pacific","sku":{"name":"Standard","tier":"A0"},
#    "properties":{"createTenantProperties":{"displayName":"Hands-on Lab Customers","countryCode":"KR"}}})
az rest --method put --url "https://management.azure.com/subscriptions/<SUBSCRIPTION_ID>/resourceGroups/<CIAM 리소스 그룹>/providers/Microsoft.AzureActiveDirectory/ciamDirectories/<서브도메인>?api-version=2023-05-17-preview" --headers "Content-Type=application/json" --body "@ciam-create.json"
az rest --method get --url "<위와 동일 URL>" --query "{state:properties.provisioningState,tenantId:properties.tenantId}"   # Created 될 때까지
# 3) 앱/사용자 흐름/브랜딩 (device code 1회, 동의 화면에서 '조직 대신 동의')
node tools/spikes/entra/configure-tenant.mjs --tenant-id <EXT_TENANT_ID> --subdomain <서브도메인> --spa-origin <사이트 주소>
# 4) 확인
node tools/spikes/entra/jwks-check.mjs --subdomain <서브도메인> --tenant-id <EXT_TENANT_ID>
```

포털 경로(동일 결과): Entra 관리 센터 → *Entra ID › Overview › Manage tenants › Create › External* → 이름·도메인·국가 → 구독/RG → Create (최대 30분 [문서]; 실제 ~1분). 앱 등록: *App registrations*, 사용자 흐름: *External Identities › User flows › New user flow › Email one-time passcode*, 브랜딩: *Company branding*.

환경 메모 [실증]
- **az CLI 토큰은 외부 테넌트의 사용자 흐름/ID 공급자/인증 방법 정책 쓰기 권한이 없다**(`AADB2C … IdentityProvider.Read.All` 403, `authenticationMethodsPolicy` 403). 앱 등록·브랜딩 읽기/쓰기는 가능. 그래서 *Microsoft Graph Command Line Tools* 공개 클라이언트 device code(`graph-admin.mjs`)를 사용했다.
- 기본 브랜딩 `PATCH /organization/{id}/branding` 은 404 (`Request_ResourceNotFound`). **`ko-KR` 로컬라이제이션을 먼저 `POST …/branding/localizations`** 하면 기본(`0`)이 자동 생성되고 이후 PATCH 가능.
- `az rest --body @file.json`(UTF-8 한글)은 정상 저장됨(Graph 재조회로 확인).
- 이메일 OTP: 인증 방법 정책 `email` = enabled, 기본 제공 ID 공급자 `EmailOtpSignup-OAUTH`, `EmailPassword-OAUTH`. 사용자 흐름 생성 JSON 은 `configure-tenant.mjs` 참고(`identityProviders:[{id:'EmailOtpSignup-OAUTH'}]`, `isSignUpAllowed:true`). 예제의 `displayName` 정규식은 한글을 막으므로 `^.{1,64}$` 로 바꿨다.
- 앱 등록 `AzureADMyOrg`, 토큰 v2(외부 테넌트 신규 앱은 `requestedAccessTokenVersion` 이 2 로 보임). **외부 테넌트는 사용자 동의가 불가** → SPA 에 대한 관리자 동의(AllPrincipals)를 미리 부여해야 한다 [문서 how-to-register-ciam-app].

## 4. API(Functions) 설정값과 토큰 검증 규칙

앱 설정 이름(값은 placeholder):

| 설정 | 값 | 비고 |
|---|---|---|
| `ENTRA_TENANT_ID` | `<EXT_TENANT_ID>` | `tid` 와 비교 |
| `ENTRA_TENANT_SUBDOMAIN` | `<서브도메인>` | 메타데이터/JWKS/토큰 호스트 `<서브도메인>.ciamlogin.com` |
| `ENTRA_CLIENT_ID` | `<API_CLIENT_ID>` | **audience** — v2 액세스 토큰 `aud` 는 `api://…` 가 아니라 **API 앱의 client ID GUID** [실증] |
| `ENTRA_ISSUER` | `https://<EXT_TENANT_ID>.ciamlogin.com/<EXT_TENANT_ID>/v2.0` | **서브도메인 자리에 테넌트 GUID**가 들어간다 [실증] (도메인 이름 `<서브도메인>` 이 아님). 메타데이터 `issuer` 와 토큰 `iss` 가 동일 |
| `ENTRA_AUTHORITY_HOST` | `<서브도메인>.ciamlogin.com` | JWKS: `https://<서브도메인>.ciamlogin.com/<EXT_TENANT_ID>/discovery/v2.0/keys`, 메타데이터: `…/<EXT_TENANT_ID>/v2.0/.well-known/openid-configuration` ([실증] 서브도메인으로 GUID 를 써도 동일 응답) |
| `ENTRA_REQUIRED_SCOPE` | `access_as_user` | `scp` 에 포함 확인 |
| `ENTRA_ADMIN_OIDS` (선택) | 쉼표 구분 `oid` 목록 | 관리자 판별은 변경 가능한 이메일이 아니라 `oid` 허용목록 권장 |
| `ENTRA_GRAPH_CLIENT_ID` | `<ADMIN_APP_CLIENT_ID>` | 계정 삭제 전용 (§7) |
| `ENTRA_GRAPH_CLIENT_SECRET` | (비밀, 앱 설정) | Key Vault 공용 접근이 정책으로 막혀 있으므로 기존 관례대로 앱 설정. 최대 24개월, 회전 필요 |

검증 규칙 (`tools/spikes/entra/jwks-check.mjs` 가 동일 규칙으로 실행 — 2026-11-25 13:44/13:51 KST 실제 액세스 토큰에 대해 모든 검사 OK):
1. `Authorization: Bearer` JWT, 헤더 `alg=RS256`, `kid` 로 JWKS 키 선택 (JWKS 7개 RSA 키 [실증], **캐시 + kid 미스 시 재조회**로 키 회전 대응).
2. 서명 검증 → `iss` == `ENTRA_ISSUER` 정확 일치 → `aud` == `ENTRA_CLIENT_ID` → `tid` == `ENTRA_TENANT_ID` → `ver == "2.0"` → `scp` 에 `access_as_user`.
3. `exp`/`nbf`: **시계 오차 허용 300초**(Microsoft.IdentityModel 기본 5분과 동일한 관례, 문서화된 별도 규정은 못 찾음 **[미검증]**). 액세스 토큰 수명 [실증] 72분·87분(60~90분 랜덤), ID 토큰 65분.
4. **userId = `oid`**. `sub` 는 앱별로 달라(pairwise) ID 토큰·액세스 토큰의 값이 서로 다르므로 쓰면 안 된다 [실증].
5. 이메일은 `email`(선택 클레임 추가 후) → 없으면 `preferred_username`(이 테스트에서는 이메일과 동일 [실증]). **표시용으로만**, 권한 판단에는 사용 금지 [문서 optional-claims-reference: 변경 가능].
6. 구현 힌트: `jose` 의 `createRemoteJWKSet` + `jwtVerify({ issuer, audience, clockTolerance: 300 })` (현 `api/src/tokens.ts` 는 자체 HMAC 토큰이라 교체/병행 설계가 필요).

## 5. 프런트(MSAL.js)가 필요한 설정

```js
// MSAL 4.30.0 LTS UMD (전역 `msal`) — 아래 값으로 redirect 와 popup 모두 [실증]
const msalConfig = {
  auth: {
    clientId: '<SPA_CLIENT_ID>',
    authority: 'https://<서브도메인>.ciamlogin.com/',        // knownAuthorities 불필요 [실증]
    redirectUri: location.origin + '/',                        // 등록된 값과 문자 그대로 일치해야 함
    postLogoutRedirectUri: location.origin + '/',
    navigateToLoginRequestUrl: true,
  },
  cache: { cacheLocation: 'localStorage' },                    // 테스트는 sessionStorage: 탭을 닫으면 로그인 소실 [실증]
};
const apiScopes = ['api://<API_CLIENT_ID>/access_as_user'];    // openid/profile/offline_access 는 MSAL 이 자동 추가
const loginRequest = { scopes: apiScopes, extraQueryParameters: { ui_locales: 'ko-KR' } };
// 로그인:  pca.loginRedirect(loginRequest)            또는 pca.loginPopup({ ...loginRequest, redirectUri: location.origin + '/auth/callback.html' })
// 가입:    pca.loginRedirect({ ...loginRequest, prompt: 'create' })   ← 신규 사용자는 이 경로로
// 토큰:    pca.acquireTokenSilent({ scopes: apiScopes, account })      → Authorization: Bearer <accessToken>
```

| 항목 | 결과 |
|---|---|
| **배포본** | `@azure/msal-browser@4.30.0` (`lts` 태그) `lib/msal-browser.min.js` UMD(전역 `msal`), **332,695 B / gzip 81,096 B**, sha256 `2b580165…a04eb`, **MIT**. 최신 `5.29.1` 도 min.js(309,138 B / gzip 78,197 B) 가 있으나 **v5 는 모든 흐름에 '리디렉션 브리지' 페이지 필요**(COOP 대응) [문서 v4-migration] → 빌드 도구 없는 정적 사이트엔 v4 LTS 권장. `npm pack @azure/msal-browser@4.30.0` 로 추출(`setup-msal.mjs`) |
| 리디렉션 URI | SPA 플랫폼에 등록한 값과 **정확히 일치**해야 함(스킴·호스트·경로·끝 슬래시) [문서]. 등록한 4개: SWA `/`, SWA `/auth/callback.html`, `http://localhost:8080/`, `http://localhost:8080/auth/callback.html`. 서브패스 호스팅(`/<repo>/`)을 쓰면 그 URL 도 추가 등록. SWA 는 `/admin` 과 `/admin/` 을 같게 서빙하지만 **MSAL 이 보내는 문자열이 등록값과 달라지면 실패**하므로 한 형태로 고정할 것 |
| 부정 테스트 | 미등록 URI 로 비인증 authorize 호출 시 즉시 AADSTS50011 이 아닌 일반 로그인 페이지가 렌더링됨 [실증] → 불일치는 로그인 후에 드러날 수 있음. **[미검증]** (SWA 도메인 실제 로그인은 미실행, localhost 만 실증) |
| redirect 로그인 | ✅ `loginRedirect` + `handleRedirectPromise`, `navigateToLoginRequestUrl:true` (v4 설정) [실증] |
| popup 로그인 | ✅ `loginPopup` 성공 (SSO 로 코드 없이) [실증]. `redirectUri` 로 쓸 페이지(`/auth/callback.html`)가 MSAL 을 로드하고 `handleRedirectPromise()` 를 호출해야 함 |
| 로그아웃 | `logoutRedirect` → ciamlogin 로그아웃 화면에서 자동 복귀하지 않고 **Microsoft 화면에 머묾** [실증]. 대안: 로컬 상태만 정리하는 로그아웃, 또는 `logoutPopup` **[미검증]** |
| 신규 가입 UX | 로그인(`prompt` 없음)으로 신규 주소를 넣으면 **"해당 이메일 주소가 있는 계정을 찾을 수 없습니다"** 가 보였다는 사용자 보고. 가입은 `prompt:'create'` 로 시작하면 바로 가입 화면 [실증]. 화면의 '계정 만들기' 링크 동작은 **[미검증]** |
| 한국어 | 로그인/가입 화면·메일 모두 한국어 [실증, 사용자 보고]. `ui_locales=ko-KR` 를 보냈고 브랜딩 `ko-KR` 도 등록 — 브라우저 언어 효과와 분리는 **[미검증]**. 지원 언어 목록에 Korean(Korea) 포함 [문서 how-to-customize-languages-customers]. 브랜딩 색상 적용은 사용자 확인 안 받음 |
| silent / 갱신 | 재로그인 후 토큰 취득·`email` 클레임 확인 [실증]. `forceRefresh` 로 선택 클레임이 반영되는지는 탭 소실로 **[미검증]** |

## 6. 클레임 [실증] (2026-11-25 13:38~13:51 KST, 실제 개인 이메일 가입 사용자)

| 클레임 | 액세스 토큰 | ID 토큰 | 비고 |
|---|---|---|---|
| `iss` | `https://<EXT_TENANT_ID>.ciamlogin.com/<EXT_TENANT_ID>/v2.0` | 동일 | |
| `aud` | `<API_CLIENT_ID>` (GUID) | `<SPA_CLIENT_ID>` | |
| `tid`, `ver` | ✅, `2.0` | ✅, `2.0` | |
| `oid` | ✅ | ✅ (같은 값) | **userId 로 사용** |
| `sub` | ✅ (앱별 pairwise) | ✅ (값 다름) | 사용 금지 |
| `scp` | `access_as_user` | — | |
| `azp`, `azpacr` | ✅ (SPA client ID, `0`) | — | |
| `idp` | `mail` | `mail` | 이메일 OTP 계정 표시 |
| `name` | ✅ (표시 이름) | ✅ | |
| `preferred_username` | ✅ = **이메일** | ✅ | 사용자 객체 `mail` 과 동일 확인 |
| `email` | **선택 클레임 추가 전 ❌ → 추가 후 ✅** | 추가 후 ✅ | HL API 앱 `optionalClaims.accessToken=[email]`, HL SPA `optionalClaims.idToken=[email]` |
| 기타 | `aio, rh, sid, uti, xms_ftd` | `nonce, rh, sid, uti` | |

사용자 객체(Graph): `userType=Member`, `mail`=이메일, UPN=`<oid 접두>…@<서브도메인>.onmicrosoft.com`, `identities`=`federated@mail` + `userPrincipalName` (로그인 이름이 emailAddress 형식 ID 가 아님 → 이메일로 사용자 조회는 `mail eq` 사용). 따라서 API 는 **토큰의 `oid` 로 직접 삭제/조회**하면 된다.

## 7. 계정 삭제 [실증] (2026-11-25 13:57~14:00 KST, `delete-probe.mjs`)

| 단계 | 결과 |
|---|---|
| 방식 | 외부 테넌트 안 앱 등록 `HL Account Admin` + **클라이언트 시크릿**(client credentials). 토큰: `https://<서브도메인>.ciamlogin.com/<EXT_TENANT_ID>/oauth2/v2.0/token`, `scope=https://graph.microsoft.com/.default` (login.microsoftonline.com 도 동작). `roles` 클레임에 `User.DeleteRestore.All` 하나만 |
| `DELETE /users/{oid}` | ✅ **`User.DeleteRestore.All` 단독으로 soft delete 성공** (`User.ReadWrite.All` 불필요, 같은 권한으로 `GET /users/{oid}` 도 가능) |
| `DELETE /directory/deletedItems/{oid}` (영구 삭제) | ✅ 같은 권한으로 성공. 단 **삭제 직후 즉시 호출하면 404**(복제 지연) → 몇 초 뒤 재시도(스크립트는 폴링·재시도) |
| 최종 확인 | 사용자 목록에서 사라짐, `deletedItems` 0건, 앱에 남은 시크릿 0개 |
| 시크릿 전파 | 새 시크릿으로 첫 토큰 요청 시 수 초간 `invalid_client AADSTS7000215` → 재시도하면 성공 |
| 청구 | 클라이언트 자격 증명 토큰 요청은 **M2M 인증 애드온(거래당 과금, 무료 구간 없음)** [문서 external-identities-pricing]. 삭제는 드물어 토큰 캐시(≈1시간) 시 사실상 소액. 단가는 가격 페이지에서 조회 불가 **[미검증]** |

최소 권한 방안: **외부 테넌트 앱 등록 1개 + 시크릿(앱 설정) + `User.DeleteRestore.All`**. 삭제 절차: (1) 우리 Table Storage 데이터 삭제 → (2) 앱 전용 토큰 → (3) `DELETE /users/{oid}` → (4) `DELETE /directory/deletedItems/{oid}`(재시도). 대안/폴백: Entra 사용자는 soft delete 만 하고 30일 후 자동 영구 삭제에 맡기기 [문서 user-delete], 또는 우리 데이터만 삭제하고 안내.

**관리 ID(Managed Identity) 불가**: Function App 은 Microsoft 365 데모(워크포스) 테넌트, 사용자는 외부 테넌트. MI 를 연합 자격 증명으로 신뢰시키는 방식은 *앱과 MI 가 같은 테넌트*여야 한다 [문서 workload-identity-federation-config-app-trust-managed-identity]. 다중 테넌트 앱으로 우회하는 방법은 외부 테넌트에서 동의 가능한지 **[미검증]**, 권장하지 않음.
Entra 의 자체 '내 계정 삭제' UI 는 확인하지 못함 **[미검증]** → 앱이 처리.

## 8. 회사(Entra 도메인) 이메일 — 핵심 위험 [실증] (⚠️ 2026-11-26 정정: 원인 미확정, 현재는 가입이 됨)

> **정정 (2026-11-26):** 같은 환경의 일반 Edge 에서도 회사 메일 가입이 확인됐어요. 아래 표의 `AADSTS50020`(3경로 실패)의 **원인은 미확정**이에요(스파이크 시점의 설정·테스트 페이지/요청 파라미터 차이 가능성). 현재는 회사 메일 가입이 동작하므로 교차 테넌트 설정 변경(대안 C)과 자체 OTP(대안 A, §10)는 **지금 필요하지 않아요.** 오류가 재현되면 사용자 흐름·교차 테넌트 인바운드 설정이 점검 대상이에요. 아래 "해석"은 이 정정 전의 추정이에요.

| # | 시도 (2026-11-25 KST) | 결과 |
|---|---|---|
| 1 | `@<조직 도메인>`, 일반 Edge, 로그인(①) | **AADSTS50020**: `'<id>' from identity provider 'https://sts.windows.net/<회사 테넌트>/' does not exist in tenant 'Hands-on Lab Customers' …` · OTP 메일 **안 옴** |
| 2 | 같은 주소, **InPrivate** + `prompt=login` | 동일 |
| 3 | 같은 주소, InPrivate + **`prompt=create`(가입으로 시작)** | 동일 |
| 4 | 개인 이메일(네이버), 가입으로 시작 | ✅ 가입 → OTP 메일 **받은편지함·1분 이내·한국어·8자리** |
| 5 | 같은 개인 이메일 재로그인(13:50) | ✅ 새 OTP 메일 수신 후 로그인 |

해석: 외부 테넌트의 로그인 페이지가 **Entra 테넌트가 존재하는 이메일 도메인을 홈 영역 검색(HRD)으로 직장 계정으로 인식해 홈 테넌트로 보내고**, 그 계정이 외부 테넌트에 없어 실패한다. InPrivate·`prompt` 변경에도 동일 → 브라우저 SSO 단독 원인이 아님. 문서(`customers can sign up for a local account using an email from another Microsoft Entra organization`, [문서 how-to-user-flow-sign-up-sign-in-customers])와 **실제 동작이 다름 → 실제 동작을 기준**으로 기록. 관련 근거: 외부 테넌트도 B2B 게스트의 UPN 기준 HRD 를 수행 [Q&A: Home Realm Discovery in Entra External], B2B OTP 에서 기존 SSO 세션이 있으면 '다른 계정 사용' 필요 [문서 cross-tenant-access-overview].

| 대안 | 내용 | 평가 |
|---|---|---|
| **C. 교차 테넌트 액세스 기본 인바운드 B2B 협업 차단** | 현재 기본값이 `allowed`/`AllUsers`/`AllApplications` [실증 Graph]. 차단 시 HRD 로 홈 테넌트에 보내지 않을 가능성 | **[미검증]**: 사용자가 질문을 건너뛰어(승인 아님) 변경하지 않음. 되돌릴 수 있는 설정 1건 → 승인받고 시험할 가치 있음 |
| (a) 직장 계정 허용 구성 | 사용자 흐름에 **특정 Entra 테넌트를 OIDC ID 공급자로 연동**. 단 발급자(issuer)가 **특정 테넌트 ID** 여야 하고 테넌트별로 앱 등록·시크릿 필요 [문서 how-to-entra-id-federation-customers]. 앱 `signInAudience` 를 다중 테넌트로 바꾸는 것으로는 해결 안 됨 | 임의의 다른 회사 사용자 수용 **불가**. 특정 파트너 테넌트만 가능 |
| (b) 회사 메일 사용자에게 '다른 이메일 사용' 안내 | 개인 메일로 가입 | 회사 메일만 가진 학습자 배제, 안내 비용 |
| (c) 소셜 IdP 추가 | Google/Facebook/Apple(및 사용자 정의 OIDC/SAML) [문서 concept-authentication-methods-customers]. Microsoft 개인 계정은 기본 목록에 없음 **[미검증]** | 회사 메일이 Google Workspace 가 아니면 도움 안 됨. Google Cloud OAuth 클라이언트 필요 |
| (d) 대안 A (자체 OTP) | 어떤 이메일 도메인이든 동일 (HRD 간섭 없음) | §10, 도메인·DNS 필요 |

제품 영향: 토큰 `iss`/`tid`/`oid` 는 모두 **외부 테넌트 기준**으로 동일하다(연동 IdP 로 들어와도 외부 테넌트가 토큰 발급) → API 검증 규칙(§4)은 (a)(c) 를 추가해도 변하지 않는다. 단 `idp` 값이 `mail` 이 아닌 공급자 이름으로 달라지고 `email`/`preferred_username` 의미가 공급자마다 다를 수 있어 **[미검증]**.

## 9. 정책·비용·수명·전달성

| 항목 | 내용 |
|---|---|
| 비용 | **월 활성 사용자(MAU) 50,000명까지 무료**, 초과 시 MAU 단가 [문서 azure.microsoft.com 가격 페이지]. 프리미엄 애드온(SMS, **M2M 인증**, Go-Local 등)은 무료 구간 없음. 이 스파이크의 청구액은 확인 불가(구독 Cost 미조회) **[미검증]**, 사용량은 테스트 1명 |
| 조직 정책(Azure Policy) | 생성/설정 중 정책 거부 없음 (§2). 단 구독 `-2` 는 `Disabled` 상태가 관찰됨 → 구독 단위 생애 변동 가능 |
| **Microsoft 365 데모 테넌트 수명** | 워크포스 테넌트 'Contoso'(Microsoft 365 데모 테넌트 유형, `tenantType=AAD`) 생성 2026-07-13 [실증 Graph `organization`]. 핵심 라이선스(`Microsoft_365_E5_(no_Teams)`, Teams Enterprise/Premium)의 `nextLifecycleDateTime` = **2026-12-12** (오늘 기준 17일 뒤), Copilot 라이선스 2027-07-12 [실증 Graph `directory/subscriptions`]. 정확한 테넌트 만료는 **M365 관리 센터에서 확인 필요 [미검증]**. 테넌트가 사라지면 구독·외부 테넌트·사용자 데이터도 소실 위험 |
| 내구성 | 외부 테넌트를 **다른 워크포스 테넌트의 구독으로 이전 불가**(같은 워크포스 테넌트 안에서만) [문서]. 운영용은 장수 구독에 **새로** 만들어야 하고 사용자(비밀번호 없는 OTP 계정)는 이전/재가입 필요 |
| 삭제 | 외부 테넌트 삭제 조건: 전역 관리자 1명 외 사용자 없음, 앱 전부(`b2c-extensions-app` 포함)·사용자 흐름 삭제 [문서 how-to-delete-external-tenant-portal]. **사용자 승인 없이 하지 않음** |
| 메일 전달성 | Microsoft 가 발송. 네이버 받은편지함 정상 [실증, 1건]. 발신자 주소/제목/스팸 분류율은 **[미검증]**(Outlook/Gmail/회사 메일 미시험) |
| OTP 사양 | 코드 **8자리**(실증, Q&A 일치), 유효 30분 [Q&A Smart Lockout…, 문서 B2B OTP]. 재요청 시 이전 코드 무효 여부는 자료가 엇갈림, **명시적 시도 횟수 제한/잠금 문서 없음**(서비스 측 스로틀링에 의존) **[미검증]** |
| 메일 본문 맞춤 | 한국어 메일 수신 [실증]. 발신자·본문·언어를 직접 제어하려면 **사용자 지정 이메일 공급자(OnOtpSend 사용자 지정 인증 확장)** + Azure Communication Services/SendGrid [문서 custom-extension-email-otp-get-started] — Function App 1개와 ACS 이메일 도메인 필요 |
| 한국어 UI | 브랜딩/브라우저 언어 목록에 Korean 포함 [문서], 실제 한국어 화면 [실증] |

## 10. 폴백 대안 A — 자체 OTP + Azure Communication Services Email (요약)

- 사실(사전 검증): Azure 관리 도메인은 **구독당 5통/분·10통/시간(증설 불가)**, 인증된 **사용자 지정 도메인은 30통/분·100통/시간(증설 가능)**. 따라서 **도메인 + DNS 수정 권한이 필수**.
- 사용자가 줘야 할 것: ① 발신용 도메인(예: `mail.<도메인>`)과 DNS 편집 권한(SPF/DKIM/DMARC·ACS 검증 TXT) ② 발신자 이름·주소 ③ 운영 구독.
- OTP 설계: 6~8자리 난수(CSPRNG) → **서버에서 해시(HMAC+솔트)만 저장**, 만료 5~10분, 단일 사용, 코드당 시도 5회·계정/IP 별 재전송 쿨다운(60초)·일일 한도, 로그인 성공/실패 동일 응답(**계정 열거 방어**), 코드 일치 시에만 세션 토큰(현재 `api/src/tokens.ts` 방식) 발급, 이메일은 소문자/정규화 후 사용자 키로.
- 장점: 모든 이메일 도메인 허용, Entra 수명/구독 종속 없음, 현 API 구조와 가까움. 단점: 직접 보안·전달성·남용 방어 책임, 계정 삭제는 우리 데이터만.

## 11. 위험 요약 · 열린 질문

| # | 질문/위험 | 필요한 조치 |
|---|---|---|
| 1 | 사용자 중 **회사 이메일** 비중? (현재 구성에서는 가입 불가) | 사용자 결정 → C 시험 승인 또는 대안 A 선택 |
| 2 | C(교차 테넌트 인바운드 B2B 차단) 시험 승인? | 승인 시 변경→`microsoft.com` 재시도→원복 (제가 수행) |
| 3 | 운영 구독/도메인? (Microsoft 365 데모 테넌트 갱신 2026-12-12, 외부 테넌트 이전 불가) | 장수 구독 결정 후 새 외부 테넌트 |
| 4 | 테스트 테넌트 `<서브도메인>` 을 유지/삭제? (삭제는 승인 필수, 앱·사용자 흐름 정리 후) | 사용자 결정 |
| 5 | 실제 tenant/client ID 를 저장소에 커밋해도 되는가? (공개 식별자지만 확인 요청) | 프런트 `config.js` 에는 어차피 공개 값 필요 |
| 6 | *Microsoft Graph Command Line Tools* 위임 동의 정리 | 원하면 취소 |
| 7 | 메일 발신자/제목/스팸 분류·SWA 도메인 실로그인·로그아웃 복귀·`forceRefresh` 선택 클레임·M2M 단가·테넌트 만료일 | **[미검증]** 항목 — 구현 단계에서 확인 |

## 12. 검증 로그 (일시는 KST)

| 시각 | 명령/행동 | 결과 |
|---|---|---|
| 12:57 | `az account show/list`, `az provider show`, Graph `organization`·`subscribedSkus`·`directory/subscriptions`·`policies/authorizationPolicy` (읽기 전용) | §2, §9 |
| 13:05 | `az provider register`, `az group create`, `az rest put ciamDirectories` | 201, 13:07 Created |
| 13:07 | `node jwks-check.mjs --subdomain <서브도메인> --tenant-id <EXT_TENANT_ID>` | issuer·JWKS(7키) 형식 확인 |
| 13:18 | 외부 테넌트 az 로그인, Graph 읽기 | 전역 관리자, 사용자 흐름/IdP 쓰기 권한 없음 |
| 13:2x | `node configure-tenant.mjs …` ×2 (device code) | 앱·동의·사용자 흐름 생성, 브랜딩은 `az rest` 로 보완 후 스크립트 반영 |
| 13:3x~13:57 | 로컬 테스트 페이지(`serve.mjs`): 회사 메일 3경로 | AADSTS50020 ×3 |
| 13:38~13:43 | 네이버 가입(prompt=create) → 토큰 저장 | 서명·iss·aud·exp·ver·scp·oid 검증 통과 |
| 13:50 | 재로그인(OTP 재수신) + `email` 선택 클레임 적용 토큰 | `email` 포함 |
| 13:5x | 팝업 로그인 / 로그아웃 | 팝업 성공 / 로그아웃 후 Microsoft 화면 잔류 |
| 13:57~14:00 | `node delete-probe.mjs --oid <…>` 및 `--az --purge-only` | soft delete + purge 성공, 0건 잔존 |
