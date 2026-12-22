# API 배포 가이드 (Azure Functions + Table Storage)

> **실제 배포 기록·운영 명령(재배포 한 줄, 비밀 교체, 비용, 문제 해결)은 [`deployment.md`](deployment.md)에 있어요.** 이 문서는 구조와 설정 레퍼런스예요. 실제로 해 보니 달라진 점은 아래 "정정 기록"에 모았어요.

프론트엔드는 정적 사이트(GitHub Pages 또는 Azure Static Web Apps), 백엔드는 **별도로 배포하는 Azure Functions**(Flex Consumption, Linux, Node/TypeScript)입니다.
상태(클래스·참여자·진도)는 Azure Table Storage에 저장하고, 강사 키·토큰 비밀은 Function 앱 설정에 둡니다(Key Vault 없음).

```mermaid
flowchart LR
  P["정적 사이트<br/>(Static Web Apps / Pages)"] -- "HTTPS + Bearer 토큰" --> F["Function App<br/>/api/*"]
  F -- "VNet 통합 + Private Endpoint" --> T[("Table Storage<br/>classes · participants<br/>nicknames · ratelimits")]
  F --> A["App Insights"]
```

> **정정 기록 (실제 배포 후)**
> 1. 조직 정책(Azure Policy)이 Storage 와 Key Vault 의 **공용 네트워크 접근을 자동으로 Disabled** 로 바꾸는 환경이 있어요. 그러면 배포(403)와 런타임 접근이 모두 막혀서, Storage 는 **Private Endpoint + Function VNet 통합**으로 바꿨고 **Key Vault 는 제거**했어요(비밀은 앱 설정). 정책을 우회하지 않아요.
> 2. 조직이 관리하는 GitHub 계정의 private 저장소에서는 GitHub Pages 가 불가능하고 GitHub Actions 호스티드 러너도 정책으로 꺼져 있을 수 있어요. 그래서 정적 사이트는 **Azure Static Web Apps Free 를 이 PC 에서 CLI 로 배포**해요(`tools/deploy/`).
> 3. `main.bicepparam` 의 `allowedOrigin` 기본값이 자리표시자(`https://<github-user>.github.io`)라 그대로 배포하면 CORS 가 틀려져요 → 기본값을 비우고 SWA 오리진을 자동 추가하도록 바꿨어요.
> 4. Flex Consumption + VNet 통합에는 `Microsoft.App` 리소스 공급자 등록이 필요해요(없으면 `ServiceAssociationLink` 오류). 새 구독에서는 처음 한 번 `provision.ps1` 이 등록해 줘요.
> 5. 아래 3·10·13·15절의 Key Vault 관련 설명은 이 변경에 맞춰 고쳤어요.
> 6. **CORS 는 앱 코드 + 플랫폼 두 곳에 같은 오리진을 넣어야 해요.** (이전 문서는 "플랫폼 CORS 는 비워 두라"고 했지만, Flex Consumption 에서는 Functions 호스트가 preflight 를 먼저 가로채 CORS 헤더 없이 204 만 돌려줘서 `Authorization`/JSON 요청이 브라우저에서 실패해요.) 6절 참고.

> 이 문서의 명령은 **직접 실행해서** 리소스를 만드는 단계입니다. 저장소의 코드/워크플로는 자동으로 Azure에 아무것도 만들지 않아요.
> 계약(요청/응답)은 [`api-contract.md`](api-contract.md), 서버 코드는 [`/api`](../api/README.md), 인프라는 [`/infra/main.bicep`](../infra/main.bicep) 입니다.

---

## 1. 사전 준비

| 항목 | 내용 |
| --- | --- |
| Azure 구독 | 리소스 그룹에서 **Owner**(또는 Contributor + User Access Administrator). 역할 할당(RBAC)을 만들어서 필요해요. |
| 도구 | Azure CLI 2.60+ (`az bicep` 포함), Node.js 22, PowerShell 7(`pwsh`, `tools/deploy` 스크립트용), (수동 배포 시) Azure Functions Core Tools 4 |
| 정적 사이트 오리진 | 예) `https://<앱>.azurestaticapps.net` 또는 `https://<github-user>.github.io` — **스킴+호스트만**. `/hands-on-lab` 같은 경로는 넣지 않아요. SWA 를 Bicep 으로 같이 만들면 자동으로 들어가요. |
| 리전 | Flex Consumption 지원 리전. `az functionapp list-flexconsumption-locations -o table` |

```bash
az login --use-device-code
az account set --subscription <SUBSCRIPTION_ID>
```

## 2. 비밀 값 만들기

두 값은 **저장소·채팅·이슈에 절대 붙여 넣지 마세요.** `tools/deploy/provision.ps1` 이 랜덤으로 만들어 앱 설정에만 저장해요(직접 정하려면 아래 환경 변수로 미리 지정).

| 이름 | 용도 | 조건 |
| --- | --- | --- |
| `LAB_ADMIN_KEY` | 강사 로그인 키 (관리자 화면에서 입력) | 기본 12자 이상(`LAB_ADMIN_KEY_MIN_LENGTH` 로 8자까지 낮출 수 있음 — 아래 경고). 외우기 쉬운 문장형도 OK |
| `TOKEN_SECRET` | 토큰 서명(HMAC-SHA256) 비밀 값 | 32자 이상 랜덤, 강사 키와 달라야 함 |

> ⚠️ **짧은 키는 추측(무차별 대입·사전 대입)에 약해요.** 기본값인 12자 이상을 권장해요. 8~11자 키를 쓰려면 앱 설정 `LAB_ADMIN_KEY_MIN_LENGTH`(8~64)를 함께 지정해야 해요. 로그인에는 IP 당 분당 시도 횟수 제한이 있고, 초과하면 429 가 와요. 이 제한은 여러 IP 에서의 시도까지 막지는 못해요. 키를 짧게 쓸 때는 흔한 단어/이름은 피하고 수업이 끝나면 교체하세요.

PowerShell:

```powershell
$bytes = New-Object byte[] 48; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:TOKEN_SECRET = [Convert]::ToBase64String($bytes)
$env:LAB_ADMIN_KEY = Read-Host "강사 키 (기본 12자 이상)"
# 12자 미만 키를 쓸 때만 (보안 약화를 감수하는 경우, 최소 8):  $env:LAB_ADMIN_KEY_MIN_LENGTH = "8"
$env:ALLOWED_ORIGIN = "https://<github-user>.github.io"
```

bash:

```bash
export TOKEN_SECRET="$(openssl rand -base64 48)"
read -rsp "강사 키 (기본 12자 이상): " LAB_ADMIN_KEY && export LAB_ADMIN_KEY
# 12자 미만 키를 쓸 때만 (보안 약화를 감수하는 경우, 최소 8):  export LAB_ADMIN_KEY_MIN_LENGTH=8
export ALLOWED_ORIGIN="https://<github-user>.github.io"
```

## 3. 인프라 배포 (Bicep)

```bash
az group create -n rg-hands-on-lab -l koreacentral
az deployment group create -g rg-hands-on-lab -p infra/main.bicepparam
```

`main.bicepparam` 은 환경 변수(`LAB_ADMIN_KEY`, `TOKEN_SECRET`, 선택: `ALLOWED_ORIGIN`·`HOL_BASE_NAME`·`HOL_LOCATION`·`HOL_SWA_LOCATION`·`HOL_DEPLOY_STATIC_SITE`)를 읽습니다. 스크립트 한 줄로 하려면 `pwsh tools/deploy/provision.ps1` (설정은 `tools/deploy/deploy.local.json`).

만들어지는 리소스:

| 리소스 | 설명 |
| --- | --- |
| Function App + Flex Consumption 플랜 | Linux, Node 22, 최대 20 인스턴스, 항상-켜짐 0 (파라미터로 조절). VNet 통합 |
| Storage Account | Table(상태), Blob(배포 패키지). **공유 키 접근·공용 네트워크 접근 비활성** — 관리형 ID(RBAC) + Private Endpoint 로만 접근 |
| VNet + Private Endpoint 3개 + Private DNS 영역 3개 | Storage 의 blob/table/queue 에 대한 사설 연결 |
| 사용자 할당 관리 ID | 앱이 Storage 에 접근할 때 사용 (앱보다 먼저 만들어 역할 부여) |
| Log Analytics + Application Insights | 로그/메트릭 (보존 30일) |
| Static Web Apps (Free, 선택) | 정적 사이트. CORS 오리진에 자동 추가 |
| (앱 설정) `LAB_ADMIN_KEY`, `TOKEN_SECRET` | Key Vault 없이 앱 설정(플랫폼 암호화 저장)에 둬요. Function App 읽기 권한이 있는 사람은 볼 수 있어요. |

배포가 끝나면 출력값을 확인하세요:

```bash
az deployment group show -g rg-hands-on-lab -n main --query properties.outputs
```

`functionAppName`(= `AZURE_FUNCTIONAPP_NAME`), `apiBaseUrl`(= 프론트엔드 `apiBase`), `staticSiteUrl` 이 이후 단계에서 필요합니다.

> 앱 설정은 인프라 템플릿이 관리합니다. 포털/CLI에서 바꾼 값은 다음 `az deployment` 때 덮어써질 수 있어요. 영구 변경은 `main.bicep` / `main.bicepparam` 에 반영하세요.

## 4. 코드 배포

### 4-A. GitHub Actions (OIDC) → 5단계 설정 후 `main` 에 push

> 조직이 관리하는 GitHub 계정에서는 GitHub Actions 호스티드 러너가 조직 정책으로 꺼져 있을 수 있어요. 그러면 워크플로가 시작되자마자 실패해요. 그 경우 **4-C(스크립트)** 를 쓰세요. 워크플로 파일은 Actions 가 켜진 환경을 위해 그대로 두었어요.

### 4-B. 수동 배포

```bash
cd api
npm ci
npm run build          # labs/index.json 복사 + TypeScript 컴파일
func azure functionapp publish <functionAppName>
```

### 4-C. 스크립트 (이 저장소에서 실제로 쓴 방법)

```powershell
pwsh tools/deploy/deploy-api.ps1     # 테스트 → 빌드 → 운영 의존성만 zip → az 로 배포 → /api/health 확인
pwsh tools/deploy/deploy-site.ps1    # 정적 사이트 (apiBase 자동 주입) → Static Web Apps
```

전체 흐름과 설정(`tools/deploy/deploy.local.json`)은 [`deployment.md`](deployment.md).

`npm run build` 가 저장소 루트의 `labs/index.json` 을 `api/data/labs-index.json` 으로 복사해 패키지에 포함시킵니다. (아래 9절)

## 5. GitHub Actions 배포 설정 (OIDC — 저장된 Azure 비밀 없음)

워크플로: [`.github/workflows/deploy-api.yml`](../.github/workflows/deploy-api.yml) — `api/**` 또는 `labs/index.json` 이 바뀐 `main` push, 또는 수동 실행(workflow_dispatch). PR 에서는 테스트만 돌아요.

1. **배포용 앱 등록 + 페더레이션 자격 증명** (한 번만)

   ```bash
   APP_ID=$(az ad app create --display-name hands-on-lab-deploy --query appId -o tsv)
   az ad sp create --id "$APP_ID"
   az ad app federated-credential create --id "$APP_ID" --parameters '{
     "name": "github-production",
     "issuer": "https://token.actions.githubusercontent.com",
     "subject": "repo:<owner>/<repo>:environment:production",
     "audiences": ["api://AzureADTokenExchange"]
   }'
   ```

2. **Function App 범위에만** 배포 권한 부여

   ```bash
   az role assignment create --assignee "$APP_ID" --role "Contributor" \
     --scope "$(az functionapp show -g rg-hands-on-lab -n <functionAppName> --query id -o tsv)"
   ```

3. **GitHub 설정** — Settings → Environments → `production` 생성(필요하면 승인자 지정) 후, 같은 환경(또는 리포지토리)의 **Variables** 에 추가. (Secrets 는 필요 없어요.)

   | Variable | 값 |
   | --- | --- |
   | `AZURE_CLIENT_ID` | 위의 `$APP_ID` |
   | `AZURE_TENANT_ID` | `az account show --query tenantId -o tsv` |
   | `AZURE_SUBSCRIPTION_ID` | `az account show --query id -o tsv` |
   | `AZURE_FUNCTIONAPP_NAME` | 3단계 출력 `functionAppName` |
   | `API_BASE_URL` (선택) | 3단계 출력 `apiBaseUrl` — 있으면 배포 후 `/api/health` 확인 |

## 6. CORS 와 앱 설정

CORS 는 **두 곳**이 같은 오리진 목록을 가져야 해요. 실제 요청의 CORS 헤더는 **앱 코드**가 `ALLOWED_ORIGIN` 으로 붙이고, 브라우저의 **preflight**(`OPTIONS` + `Access-Control-Request-Method`)는 Functions 호스트(플랫폼 CORS, `siteConfig.cors`)가 앱 코드보다 먼저 가로채서 **목록에 없으면 CORS 헤더 없이 204** 만 줘요(→ `Authorization` 헤더나 JSON 본문이 있는 요청이 브라우저에서 `Failed to fetch`). 그래서 Bicep 이 두 목록을 같은 값으로 설정해요(단순 `GET` 은 플랫폼 CORS 가 없어도 통과해서 놓치기 쉬워요).

- `ALLOWED_ORIGIN`: 정적 사이트 오리진 정확히 일치(스킴·호스트·포트). 여러 개는 쉼표로. 와일드카드(`*`)는 거부됩니다. (SWA 를 Bicep 으로 만들면 자동으로 들어가요.)
- 커스텀 도메인을 쓰면 그 오리진을 추가하세요. 값을 바꾸려면 `main.bicepparam` 수정 후 재배포하거나, 급할 땐:

  ```bash
  az functionapp config appsettings set -g rg-hands-on-lab -n <functionAppName> \
    --settings "ALLOWED_ORIGIN=https://<github-user>.github.io"
  ```

- 로컬 개발용 `http://localhost:8080` 은 `ALLOW_LOCALHOST=true` 일 때만 허용됩니다. **운영에서는 끄세요.**

## 7. 프론트엔드 연결

가장 간단한 방법은 저장소 **Variables** 에 `API_BASE_URL` = 3단계의 `apiBaseUrl`(끝 슬래시·경로 없이)을 넣는 거예요. 같은 변수를 `deploy-api.yml`(배포 후 `/api/health` 확인)과 [`pages.yml`](../.github/workflows/pages.yml) 이 같이 써서, Pages 배포 산출물의 `config.js` 에만 주입해요(저장소 파일은 그대로).

직접 넣고 싶다면 [`assets/js/shared/config.js`](../assets/js/shared/config.js) 의 `apiBase` 에 3단계의 `apiBaseUrl` 을 넣고(끝 슬래시 없이) push 하면 mock 대신 실제 API를 씁니다.

```js
window.HL_CONFIG = {
  apiBase: 'https://<functionAppName>.azurewebsites.net',   // 출력값 그대로
  // …
};
```

강사 화면(`/admin`)에서 `LAB_ADMIN_KEY` 로 로그인하면 됩니다. `apiBase` 는 공개 값이라 커밋해도 괜찮지만 **키는 절대 넣지 마세요.**

## 8. 배포 확인

```bash
curl -s https://<functionAppName>.azurewebsites.net/api/health
# {"status":"ok","checks":{"storage":"ok","labs":"ok"},"time":"…"}

# 전체 시나리오 스모크 (클래스 1개를 만들고 마지막에 종료 처리)
LAB_ADMIN_KEY=<강사 키> npm --prefix api run smoke:live -- https://<functionAppName>.azurewebsites.net
```

## 9. 랩 정보(`labs/index.json`)가 서버에 전달되는 방식

서버는 anti-skip 검증을 위해 랩의 섹션/스텝/액션 **개수**를 알아야 합니다. 출처는 `labs/index.json`(`npm run build-manifest` 로 생성) 하나예요.

1. **빌드 시 복사**: `npm run build` 가 `labs/index.json` → `api/data/labs-index.json` 으로 복사하고 배포 패키지에 포함합니다. 네트워크 의존이 없어 가장 단순하고 견고해요.
2. **클래스 생성 시 스냅샷**: 강사가 클래스를 만들 때 그 시점의 랩 구조를 클래스 레코드에 저장합니다. 이후 랩 파일을 고쳐도 **이미 만든 클래스는 영향이 없어요.**
3. **새 랩 반영**: `npm run validate && npm run build-manifest` → commit/push. `labs/index.json` 변경이 **Deploy API 워크플로를 자동 실행**하므로 서버도 갱신됩니다. 모르는 `labId` 로 클래스를 만들면 400 이에요.
4. **(선택) 재배포 없이 반영**: `labsManifestUrl`(예: `https://<github-user>.github.io/<repo>/labs/index.json`)을 설정하면 서버가 이 주소를 5분 캐시로 읽어 번들 파일 위에 덮어씁니다. 실패하면 번들본으로 계속 동작해요.

> 진행 중인 클래스에서 쓰는 랩의 **스텝/액션 구조는 바꾸지 마세요**(바꾸려면 `lab.version` 을 올리고 새 클래스를 만드세요).

## 10. 키 로테이션

| 대상 | 방법 | 영향 |
| --- | --- | --- |
| 강사 키 | 앱 설정 `LAB_ADMIN_KEY` 교체 (앱이 자동 재시작) | 기존 **관리자 세션은 자동 무효**(키 지문이 토큰에 들어 있음). 수강생 토큰은 유지 |
| `TOKEN_SECRET` | 앱 설정 `TOKEN_SECRET` 교체 | **모든 토큰(강사+수강생) 무효** → 수강생은 다시 참여해야 해요. 수업 중엔 하지 마세요 |
| 둘 다 의심될 때 | 둘 다 교체 | 모든 세션 종료 |

```powershell
pwsh tools/deploy/rotate-secrets.ps1 -Admin            # 강사 키만 (새 값은 랜덤 생성, 직접 정하려면 $env:LAB_ADMIN_KEY)
pwsh tools/deploy/rotate-secrets.ps1 -Admin -Token     # 둘 다
pwsh tools/deploy/show-admin-key.ps1 -Clipboard        # 새 강사 키를 클립보드로
```

수동으로 하려면 `az functionapp config appsettings set -g <rg> -n <functionAppName> --settings "LAB_ADMIN_KEY=<새 키>"` (명령줄에 값이 남으니 개인 PC 에서만). `provision.ps1` 은 다음 배포에서 앱 설정의 현재 값을 그대로 재사용해서 키가 바뀌지 않아요.

스토리지 접근은 관리형 ID라 **로테이션할 스토리지 키가 없습니다.**

## 11. 로컬 개발

```bash
cd api
npm install
npm test                 # 단위 + 통합 테스트. Azure 계정 불필요 (Azurite 를 자동으로 띄워요)
npm run dev:local        # 메모리 저장소의 작은 HTTP 서버 → http://localhost:7071/api/health
```

- `dev:local` 은 실행할 때마다 **임시 강사 키**를 콘솔에 출력합니다(`LAB_ADMIN_KEY` 를 지정하면 그 값 사용). `ALLOW_LOCALHOST` 가 기본으로 켜져 있어 `npm run serve`(`http://localhost:8080`)에서 바로 호출할 수 있어요. 프론트까지 한 번에 켜려면 저장소 루트에서 `npm run dev:real` (사이트 + API, `config.js` 파일은 그대로) 을 쓰세요. 직접 하려면 `config.js` 의 `apiBase` 를 `http://localhost:7071` 로 바꾸되 커밋하지 마세요.
- 실제 Functions 호스트로 확인: 터미널 1 `npm run storage`(Azurite), 터미널 2 `cp local.settings.sample.json local.settings.json` 후 값을 채우고 `npm run dev`. 호스트가 Node 버전 경고를 내도(로컬 Node 가 22 가 아닐 때) 동작은 하지만, 배포 런타임은 22 입니다.
- 전체 흐름 검증은 `LAB_ADMIN_KEY=… npm run smoke:live -- http://localhost:7071`.

## 12. 비용 메모 (대략적인 추정 — 최신 요금표 확인)

- **Function App (Flex Consumption)**: 실행한 시간×메모리 + 요청 수로 과금, 월 무료 제공량 있음. 항상-켜짐 인스턴스를 0 으로 두면 수업이 없을 때 거의 0 입니다(첫 요청은 콜드 스타트 수 초).
- **Table Storage / Blob**: 수강생 수십 명, 2~3초 폴링으로 수업 1시간 ≈ 수만 건 요청 수준 → 트랜잭션 비용은 센트 단위. 폴링 간격은 `HL_CONFIG.pollMs` 로 조절.
- **Log Analytics / App Insights**: 로그 수집량 소액. 보존 30일, 샘플링 켜짐.
- **Private Endpoint 3개(blob/table/queue)**: 시간당 과금이라 **가장 큰 고정비**(월 약 $22) + Private DNS 영역 3개 약 $1.5. 자세한 추정은 [`deployment.md`](deployment.md) 의 비용 표.
- 상한: `maximumInstanceCount`(기본 20). 안 쓰면 `az group delete -n <리소스 그룹>` 로 전부 삭제(문서화만 — 지우기 전에 그 그룹에 다른 리소스가 없는지 확인).

## 13. 앱 설정 레퍼런스

| 설정 | 필수 | 기본 | 설명 |
| --- | --- | --- | --- |
| `LAB_ADMIN_KEY` | ✓ | – | 강사 키(기본 12자 이상, `LAB_ADMIN_KEY_MIN_LENGTH` 로 낮출 수 있음). 앱 설정에 직접 저장. (구 이름 `ADMIN_KEY` 도 인식) |
| `LAB_ADMIN_KEY_MIN_LENGTH` |  | `12` | 강사 키 최소 길이(정수 8~64). 12 미만으로 낮추면 **짧은 키는 추측 위험이 커져요**. 범위 밖/숫자가 아닌 값은 설정 오류(모든 요청 500)이고, 키가 이 값보다 짧아도 마찬가지예요 → [`deployment.md`](deployment.md) 4-1절 |
| `TOKEN_SECRET` | ✓ | – | 토큰 서명 비밀(32자 이상). 앱 설정에 직접 저장 |
| `ALLOWED_ORIGIN` | ✓ | – | CORS 허용 오리진(쉼표 구분, https 만) |
| `ALLOW_LOCALHOST` |  | `false` | `true` 면 `http://localhost:8080` 허용 |
| `TABLES_ENDPOINT` | ✓* | – | `https://<account>.table.core.windows.net` — 관리형 ID 로 접근 (`AZURE_CLIENT_ID` 필요) |
| `TABLES_CONNECTION` |  | – | 연결 문자열(Azurite 등). 있으면 `TABLES_ENDPOINT` 보다 우선 |
| `AzureWebJobsStorage` / `…__accountName` |  | – | 위 둘이 없을 때의 대체 저장소 출처 |
| `HL_STORE` |  | – | `memory` = 단일 프로세스 메모리 저장소 (**개발 전용**) |
| `TABLE_PREFIX` |  | `` | 테이블 이름 접두사(영숫자) |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_WINDOW_SEC` |  | `5` / `60` | 로그인 시도 제한(IP당) |
| `MAX_BODY_BYTES` |  | `16384` | 요청 본문 상한 (초과 시 413) |
| `MAX_PARTICIPANTS_PER_CLASS` |  | `500` | 클래스 정원 |
| `LAST_SEEN_MIN_INTERVAL_MS` |  | `2000` | `lastSeenAt` 저장 최소 간격(쓰기 절약) |
| `HELP_MIN_INTERVAL_MS` |  | `3000` | 학생이 손들기(`/api/me/help`) 상태를 바꿀 수 있는 최소 간격(참가자당). 초과 시 429 |
| `TRUSTED_PROXY_HOPS` |  | `1` | `X-Forwarded-For` 오른쪽에서 몇 번째를 클라이언트 IP 로 볼지 |
| `LABS_MANIFEST_URL` |  | – | (선택) Pages 의 `labs/index.json` URL — 5분 캐시로 번들본 위에 덮어씀 |
| `LABS_MANIFEST_PATH` |  | 번들 | 번들 매니페스트 경로 재정의(테스트용) |
| `AUTH_MODE` |  | 없음(꺼짐) | 계정 · 챌린지 · 포인트(로그인). 운영은 `entra`. 없으면 `/api/account` 등이 404 `accounts_disabled`(클래스 모드는 그대로). **`DEV_AUTH_PUBLIC_KEY` 는 운영에 넣지 않아요**(넣으면 시작 거부). 나머지 `ENTRA_ISSUER` · `ENTRA_AUDIENCE` · `ENTRA_TENANT_ID` · `ENTRA_JWKS_URI` · `ENTRA_REQUIRED_SCOPE` 값과 의미는 [`auth-entra.md`](auth-entra.md) 2절, 실제 운영 값과 롤백은 [`deployment.md`](deployment.md) 1-1절 (Bicep 이 앱 설정으로 넣어요 — 공개 식별자뿐, 비밀 없음) |

\* 위 세 저장소 설정 중 하나는 반드시 있어야 합니다. 설정이 잘못되면 모든 요청이 500 `server_error` 로 응답하고, 로그에 **문제가 있는 설정 이름만**(값은 제외) 남깁니다.

## 14. 보안 메모

- 로그인 제한은 IP 기준(테이블 저장)이라 같은 NAT 뒤 사용자는 한도를 공유합니다. 기본 키 길이(12자 이상)에서는 무차별 대입이 현실적이지 않아요. `LAB_ADMIN_KEY_MIN_LENGTH` 로 키를 8~11자로 낮추면 사전 대입에 취약해지므로 흔한 단어는 피하세요(여러 IP 를 쓰면 IP 당 제한을 그 수만큼 넘을 수 있어요). 최소 길이를 낮추면 로그인 제한에만 기대게 돼요.
- 토큰은 서버에 저장되지 않는 서명형입니다. 특정 수강생을 즉시 막으려면 관리자 화면에서 **참여자 삭제**(이후 그 토큰은 401), 전체 폐기는 `TOKEN_SECRET` 교체입니다.
- 비밀 값·토큰·연결 문자열은 응답/로그에 나가지 않습니다(테스트로 검증).

## 15. 문제 해결

| 증상 | 확인 |
| --- | --- |
| 모든 API 가 500 | App Insights → 로그에서 `서버 설정 오류` 검색. 키 길이, `ALLOWED_ORIGIN` 형식(경로 제거), 저장소 설정 |
| 브라우저 CORS 오류 (특히 `Failed to fetch`) | `ALLOWED_ORIGIN` 이 **정확한** 오리진인지, **플랫폼 CORS(`az functionapp cors show`)에도 같은 오리진이 있는지** 확인(preflight 는 플랫폼이 먼저 처리해요). `curl -i -X OPTIONS <api>/api/me -H "Origin: <사이트>" -H "Access-Control-Request-Method: GET"` 가 `Access-Control-Allow-Origin` 을 돌려줘야 해요. |
| 배포가 `BlobUploadFailedException … 403` | Storage 공용 접근이 꺼져 있는데(조직 정책) Function 이 VNet/Private Endpoint 없이 접근하는 경우예요. `provision.ps1`(VNet 통합 + Private Endpoint)로 인프라를 맞추세요. **Storage 공용 접근을 다시 켜서 해결하지 마세요**(정책이 곧바로 되돌려요). |
| `ServiceAssociationLink … Microsoft.App` 오류 | `Microsoft.App` 공급자 등록이 필요해요 (`az provider register -n Microsoft.App --wait`). |
| `/api/health` 503 | `checks` 에서 `storage`/`labs` 중 어느 쪽인지 확인 (스토리지 RBAC 전파는 몇 분 걸릴 수 있어요) |
| 새 랩으로 클래스 생성이 400 | `labs/index.json` 갱신 + Deploy API 실행(또는 `labsManifestUrl` 설정) |
| 강사 로그인 429 | `retryAfterSec` 만큼 대기 (IP 당 분당 시도 횟수 제한 초과) |
