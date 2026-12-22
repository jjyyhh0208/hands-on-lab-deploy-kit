# 막히기 쉬운 곳 · 확인 목록

배포 순서는 [README](../README.md) 를 보세요.
이 문서는 배포 중 막혔을 때와 배포가 끝난 뒤 확인할 때 쓰는 표예요.

## 막히기 쉬운 곳

| 증상 | 원인과 해결 |
| --- | --- |
| 로그인 중 `AADSTS50011` | HL SPA 리디렉션 URI 에 `/login/` 이 없거나 끝 슬래시가 달라요. [README 5단계](../README.md#5단계--리디렉션-uri-1건-추가-포털) 참고 |
| 로그인 중 `AADSTS65001` | 관리자 동의(조직 대신 동의)가 안 됐어요. 외부 테넌트는 사용자 동의를 받을 수 없어요 |
| API 호출이 전부 401 또는 503 | `entra.config.json` 값이 틀렸거나, Function 앱에서 `*.ciamlogin.com` 443 아웃바운드가 막혔어요. 앱 로그의 "잘못된 서버 설정" 메시지를 확인하세요 |
| 브라우저에서 CORS 오류 | `ALLOWED_ORIGIN` 과 플랫폼 CORS 두 곳에 새 사이트 주소가 같아야 해요. `provision.ps1` 이 둘 다 넣어요. 사이트 주소가 바뀌었으면 다시 실행하세요 |
| 배포가 403 으로 실패 / Storage 접근 불가 | Storage 공용 접근을 끄고 Private Endpoint 로만 접근하는 구조예요. 구독 정책이 공용 접근을 다시 끄는 것은 정상이에요 |
| `ServiceAssociationLink` 오류 | `Microsoft.App` 공급자 미등록이에요. `provision.ps1` 이 등록하지만 권한이 없으면 구독 관리자에게 요청하세요 |
| `deploy.local.json` 의 알 수 없는 항목 경고 | 항목 이름 오타예요. 샘플 파일의 이름을 그대로 쓰세요 |
| `설정 'subscription' 이 아직 자리표시(<새 구독 ID>)예요` ([README 2단계](../README.md#2단계--1차-배포-로그인-기능은-끄고-먼저-올려요)에서 멈춤) | [README 1단계](../README.md#1단계--받기--azure-로그인)의 `<…>` 를 안 바꿨어요. `resourceGroup` · `baseName` 도 같은 형식의 오류로 멈춰요. `$SUB` · `$RG` · `$BASE` 를 실제 값으로 바꾸고 2단계 첫 명령부터 다시 실행하세요. Azure 를 부르기 전에 멈추니 만들어진 것은 없어요 |
| `리소스 그룹 이름이 필요해요` | `deploy.local.json` 에 `resourceGroup` 이 없거나 비어 있어요. [README 2단계](../README.md#2단계--1차-배포-로그인-기능은-끄고-먼저-올려요) 첫 명령을 다시 실행하거나 `HOL_RESOURCE_GROUP` 환경 변수를 주세요 |
| `entra.tenantId 은 GUID 여야 해요` 같은 배포 오류 | `entra.config.json` 값 형식이 틀렸어요. ID 는 GUID, `authorityHost` 는 `<서브도메인>.ciamlogin.com` 형식이어야 해요 |
| `entra.tenantId 이 아직 자리표시(0000…)예요` 로 배포가 멈춤 (`spaClientId` · `apiClientId` 도 같은 형식) | `enabled: true` 인데 ID 가 자리표시 `0000…` 예요. 인프라 배포 전에 멈춰요. [README 6단계](../README.md#6단계--설정-값-채우고-2차-배포) 명령을 다시 실행하세요. 4단계가 만든 `tools/spikes/entra/config.local.json` 의 값이 `entra.config.json` 에 들어가요. 로그인 없이 배포하려면 `enabled` 를 `false` 로 두세요 |
| `entra.authorityHost 가 아직 자리표시(your-subdomain)예요` 로 배포가 멈춤 | `authorityHost` 가 `your-subdomain.ciamlogin.com` 그대로예요. `<새 서브도메인>.ciamlogin.com` 으로 바꾸고 다시 배포하세요 |
| 2차 배포 뒤에도 `accounts: off` | [README 2단계](../README.md#2단계--1차-배포-로그인-기능은-끄고-먼저-올려요)의 `HOL_ENTRA_ENABLED=false` 가 그 창에 남아 있어요. `Remove-Item Env:HOL_ENTRA_ENABLED` 후 `deploy-all.ps1` 을 다시 실행하세요 |
| 회사 메일 가입이 안 될 때 | 사용자 흐름과 교차 테넌트 인바운드 설정을 점검하세요 ([`auth-entra.md`](auth-entra.md) 6절) |
| GitHub Actions 워크플로 실패 | 호스티드 러너나 GitHub Pages 가 꺼져 있는 조직(엔터프라이즈 등)에서는 `.github/workflows` 가 바로 실패해요. 배포는 `tools/deploy/` 스크립트로 하므로 영향 없어요. 러너를 쓸 수 있는 조직이면 [`deploy.md`](deploy.md) 5절(OIDC 방식)을 쓸 수 있어요 |

## 확인 목록

| 확인 | 기대 결과 | 누가 |
| --- | --- | --- |
| `GET <API 주소>/api/health` | `status: ok`, `accounts: entra` | 누구나 |
| 키 없이 `GET <API 주소>/api/admin/report` | 401 (`accounts` 가 `off` 면 404) | 누구나 |
| 이메일로 가입 → 코드 입력 → 닉네임 정하기 | 가입 완료, 챌린지 허브 화면 | **직접 입력 필요** (이메일 코드) |
| 로그인한 뒤 챌린지 허브 | 챌린지 20개가 보여요 | 직접 |
| 챌린지 1개 끝까지 + 게임 1판 | 포인트가 올라가요 | 직접 |
| 강사 화면 로그인 (강사 키) → 리포트 | 처음에는 참여자가 없어 빈 상태예요. 가입 · 챌린지를 끝낸 뒤에는 "핵심 성과 요약"에 숫자가 채워져요 | 직접 |
| 브라우저 개발자 도구 콘솔 | CORS 오류 없음 | 직접 |
