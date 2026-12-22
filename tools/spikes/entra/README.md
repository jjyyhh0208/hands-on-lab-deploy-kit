# tools/spikes/entra — Entra External ID(외부 테넌트) 스파이크 도구

결과 보고서: [docs/spikes/entra-external-id.md](../../../docs/spikes/entra-external-id.md). 비밀·토큰·실제 ID는 저장소에 두지 않는다 (`config.local.json`, `.vendor/`, `*.jwt` 는 `.gitignore`).

| 파일 | 용도 | 사용 |
|---|---|---|
| `decode-token.mjs` | JWT 를 로컬 디코딩해 **비밀이 아닌** 클레임만 출력 (이메일·oid·sub 마스킹, 서명 검증 안 함) | `node decode-token.mjs <jwt파일\|->` |
| `jwks-check.mjs` | 외부 테넌트 OIDC 메타데이터·JWKS 확인 + (선택) 토큰을 API 와 같은 규칙으로 검증(서명·iss·aud·exp/nbf·ver·scp·oid) | `node jwks-check.mjs --subdomain <서브도메인> --tenant-id <GUID> [--token-file f --audience <API client id> --scope access_as_user --skew 300]` |
| `graph-admin.mjs` | 관리 호출 헬퍼: *Microsoft Graph Command Line Tools* 공개 클라이언트 device code 로그인(사용자가 직접 코드 입력·MFA), 토큰은 메모리에만 | 다른 스크립트가 import |
| `configure-tenant.mjs` | 앱 등록 3개(HL SPA / HL API / HL Account Admin)·관리자 동의·email 선택 클레임·사용자 흐름(Email OTP)·한국어 브랜딩을 **멱등** 생성, ID 를 `config.local.json` 에 기록 | `node configure-tenant.mjs --tenant-id <GUID> --subdomain <서브도메인> --spa-origin https://<사이트 주소> [--only apps\|userflow\|branding\|check]` (`--spa-origin` 은 기본값이 없어요. `--only userflow\|branding\|check` 이면 생략 가능) |
| `setup-msal.mjs` | `@azure/msal-browser` UMD 배포본(`lib/msal-browser.min.js`)을 npm 타르볼에서 `.vendor/` 로 추출 | `node setup-msal.mjs [4.30.0]` |
| `serve.mjs` + `test-page/index.html` | 로컬(127.0.0.1:8080) 로그인 테스트 페이지: 리디렉션/팝업/가입(`prompt=create`)/silent/forceRefresh/로그아웃, 토큰을 OS 임시 폴더에 저장 | `node setup-msal.mjs && node serve.mjs` → http://localhost:8080/ |
| `delete-probe.mjs` | 계정 삭제 프로브: 임시 시크릿(메모리 전용)으로 앱 전용 토큰 발급 → 사용자 soft delete → purge, 필요한 최소 Graph 앱 권한 확인 | `node delete-probe.mjs --oid <GUID> [--az] [--purge-only]` |

## 재현 순서 (요약)
1. 외부 테넌트 생성: 보고서 §3 (`az provider register` → RG → `az rest PUT ciamDirectories`).
2. `node configure-tenant.mjs --tenant-id <GUID> --subdomain <서브도메인> --spa-origin https://<사이트 주소>` (device code 로그인 1회, 동의 화면에서 조직 대신 동의).
3. `node setup-msal.mjs && node serve.mjs` → 브라우저에서 ①'' 가입으로 시작 → 이메일 OTP 입력 → 클레임/토큰 저장.
4. `node jwks-check.mjs --subdomain … --tenant-id … --token-file %TEMP%\entra-spike\access.jwt --audience <API client id> --scope access_as_user`
5. (정리) `node delete-probe.mjs --oid <테스트 사용자 oid>` 로 계정 삭제 경로 검증.

주의: `configure-tenant.mjs` 는 외부 테넌트에 쓰기 권한이 있는 관리자 로그인이 필요하고, `delete-probe.mjs` 는 **지정한 사용자를 영구 삭제**한다 (관리자 `#EXT#` 계정은 거부).
