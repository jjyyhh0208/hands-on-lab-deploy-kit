# 핸즈온 랩

**Copilot**(Microsoft 365 에 들어 있는 AI 도우미)을 업무에 쓰는 법을 **챌린지**로 익히는 사이트예요.
챌린지 = 한 가지 업무를 처음부터 끝까지 따라 해 보는 약 5~15분짜리 실습이에요. 지금 20개예요.

| 카테고리 | 개수 | 무엇을 하나요 | 대표 챌린지 |
| --- | --- | --- | --- |
| 코파일럿 · 코워크 | 9 | Copilot 에게 문서·메일·계획 같은 업무를 말로 시켜요. **Cowork** = 여러 단계 일을 맡기면 대신 처리해 주는 Copilot 기능이에요 | 작업 영역에서 공용 문서 만들기 · 자동화로 매일 반복 업무 맡기기 · Cowork 로 신제품 이름 공모 시안 채점하고 출시 회의까지 |
| 코드 · Managed Runtime | 4 | 데이터를 올리고 말로 설명해 업무 앱을 만들어요. **Managed Runtime** = Copilot 코드로 만든 앱이 실제로 돌아가는 곳이에요 | 코드로 Managed App 만들기 · 수기로 하던 장비 예약, 앱으로 바꾸기 |
| Copilot Studio · Agent 365 | 2 | **에이전트**(정해진 일을 맡아 하는 AI)를 만들고 관리해요. **Copilot Studio** = 코드 없이 에이전트를 만드는 도구, **Agent 365** = 에이전트를 관리하는 곳이에요 | Copilot Studio 에이전트를 만들어 Teams 에서 불러 보기 · 관리자 센터에서 에이전트 승인하고 살펴보기 |
| 퀴즈 | 5 | 게임·시험 화면에서 Copilot 제품 개념 문제를 풀어요 | Copilot 퀴즈 러너 · 두더지 퀴즈 · 코파일럿 수능 |

| 누가 | 하는 일 |
| --- | --- |
| 참가자 | 캡처한 실제 화면 위에서 지시대로 한 단계씩 클릭·입력해요 (눌러야 할 곳을 정확히 눌러야 다음으로 가요) |
| 참가자 | 실제 Copilot·Microsoft 365 계정은 필요 없어요. 사이트 가입은 이메일 + 일회용 코드예요 (개인·회사 메일 모두 가능) |
| 참가자 | 끝내면 포인트를 받아요 (챌린지당 100점 또는 150점, 20개 합계 2,700점) |
| 강사 | 챌린지별 진행 현황과 참여 리포트(CSV 내려받기)를 `/admin/` 화면에서 봐요 |
| 강사 | 상품 수령 여부를 체크하고 메모해요 |

# 호스팅 방법 (클론 → 배포)

이 키트는 핸즈온 랩 사이트를 **내 Azure 구독**에 올리고, **내 Microsoft Entra 외부 테넌트**로 로그인을 붙여 줘요.

기존 환경의 사용자 · 점수 · 진행 기록은 옮기지 않아요. 새 환경은 빈 상태로 시작해요.

아래 명령을 **위에서 아래로 순서대로** 붙여 넣으면 돼요. **PowerShell 7(`pwsh`) 창 하나**에서 끝까지 진행하세요(변수가 그 창에 남아요).

```mermaid
flowchart TD
  S1["① 받기<br/>Azure 로그인<br/>👤 코드 입력"] --> S2["② 1차 배포<br/>(로그인 끈 채)"]
  S2 --> S3["③ 외부 테넌트<br/>만들기<br/>👤 포털에서 직접"]
  S3 --> S4["④ 앱 등록<br/>(스크립트)<br/>👤 관리자 로그인"]
  S4 --> S5["⑤ 리디렉션 URI<br/>1건 추가<br/>👤 포털에서 직접"]
  S5 --> S6["⑥ 설정 채우기<br/>2차 배포"]
  S6 --> S7["⑦ 확인<br/>👤 이메일 코드"]
  classDef cmd fill:#E5F1FB,stroke:#0F6CBD,color:#0C4F8C
  classDef human fill:#FFF4CE,stroke:#C19C00,stroke-width:3px,color:#5C4400
  class S2,S6 cmd
  class S1,S3,S4,S5,S7 human
```

🟦 명령만 실행 · 🟨 **👤 사람이 직접 입력**하는 단계 (로그인 · 포털 · 이메일 코드)

렌더가 안 되면: `1 받기·로그인👤 → 2 1차 배포 → 3 외부 테넌트 만들기👤 → 4 앱 등록 스크립트👤 → 5 리디렉션 URI 추가👤 → 6 설정 채우고 2차 배포 → 7 확인👤`

## 필요한 것

| 필요한 것 | 뜻 · 확인 방법 |
| --- | --- |
| 새 **Azure 구독**의 **Owner** 권한 | 구독 = 요금이 청구되는 Azure 단위. Owner = 그 안에 리소스를 만들 수 있는 권한 |
| 새 테넌트의 **전역 관리자** 계정 | 테넌트 = 조직의 계정 디렉터리. 전역 관리자 = 그 디렉터리의 최고 권한 |
| **Entra 외부 테넌트** (3단계에서 만들어요) | 사이트 방문자(고객)의 가입·로그인 계정을 따로 보관하는 디렉터리예요. 이메일 + 일회용 코드로 로그인해요 |
| Git · PowerShell 7 · Azure CLI 2.60+ · Node.js 22 | `git --version` · `pwsh -v` · `az version` · `node -v` |

## 명령 (저장소 폴더에서, 순서대로)

### 1단계 · 받기 · Azure 로그인

```powershell
$SUB  = '<새 구독 ID>'             # 구독 ID (GUID)
$RG   = '<새 리소스 그룹 이름>'     # 리소스 그룹 = Azure 리소스를 담는 폴더. 없으면 스크립트가 만들어요
$BASE = '<이름 앞부분>'            # 소문자·숫자·하이픈 3~20자 (예: handson)
git clone <이 저장소 주소> hands-on-lab-deploy-kit
cd hands-on-lab-deploy-kit
az login --use-device-code
az account set --subscription $SUB
az account show --query name -o tsv
```

- ✅ **성공**: 구독 이름이 한 줄 나와요.
- 👤 **직접**: `az login` 이 알려 주는 주소에서 코드를 입력하고 로그인해요.
- `<…>` 3곳은 꼭 실제 값으로 바꾸세요. 그대로 두면 이후 단계에서 멈춰요. 모든 설정값 목록: [`docs/configuration.md`](docs/configuration.md)

### 2단계 · 1차 배포 (로그인 기능은 끄고 먼저 올려요)

```powershell
@{ subscription = $SUB; resourceGroup = $RG; location = 'koreacentral'; baseName = $BASE } |
  ConvertTo-Json | Set-Content tools\deploy\deploy.local.json -Encoding utf8
$env:HOL_ENTRA_ENABLED = 'false'      # 이 창에서만 적용돼요
pwsh tools/deploy/deploy-all.ps1      # 인프라 → API → 사이트 (오래 걸려요)
$SITE = az deployment group show -g $RG -n main --query properties.outputs.staticSiteUrl.value -o tsv
$API  = az deployment group show -g $RG -n main --query properties.outputs.apiBaseUrl.value -o tsv
$SITE; $API                           # 새 사이트 주소 · 새 API 주소
Invoke-RestMethod "$API/api/health"   # status: ok · accounts: off
```

✅ **성공**: 배포 로그에 `✔ 사이트 응답 200` 과 `✔ labs/index.json 200` 이 보이고, health 가 `status: ok` 와 `accounts: off` 로 나와요.

### 3단계 · Entra 외부 테넌트 만들기 (포털)

👤 **직접** — 명령이 없는 단계예요.

| 순서 | 할 일 |
| --- | --- |
| 1 | 브라우저에서 Entra 관리 센터(`entra.microsoft.com`)에 새 테넌트의 전역 관리자로 로그인 |
| 2 | **Entra ID → 개요 → 테넌트 관리 → 만들기 → 외부** 를 선택 |
| 3 | 테넌트 이름 · **도메인 이름**(= 서브도메인, 전 세계에서 유일) · 국가/지역 · 구독 · 리소스 그룹을 넣고 만들기 |
| 4 | 만들어진 테넌트로 전환 → **개요** 에서 **테넌트 ID**(GUID) 확인 |

- ✅ **성공**: 새 외부 테넌트로 전환돼 있고 테넌트 ID 가 보여요. 테넌트 ID 와 서브도메인(`<서브도메인>.onmicrosoft.com` 의 앞부분)을 메모하세요.
- 메뉴 이름은 포털 업데이트로 달라질 수 있어요(미검증). 명령줄로 만드는 방법: [`docs/spikes/entra-external-id.md`](docs/spikes/entra-external-id.md) 3절.

### 4단계 · 앱 등록 · 사용자 흐름 · 브랜딩 (스크립트)

```powershell
$EXT       = '<외부 테넌트 ID (GUID)>'      # 3단계에서 메모한 값
$SUBDOMAIN = '<외부 테넌트 서브도메인>'      # 3단계에서 메모한 값
node tools/spikes/entra/configure-tenant.mjs --tenant-id $EXT --subdomain $SUBDOMAIN --spa-origin $SITE
```

- ✅ **성공**: 오류 없이 끝나고 마지막 줄이 `config.local.json 저장 …` 이에요(`spaClientId` · `apiClientId` 가 들어 있어야 해요. 실패해도 이 줄이 나오니 위쪽에 오류가 없는지 보세요).
- 👤 **직접**: 화면이 알려 주는 주소에서 코드를 입력하고 **외부 테넌트의 관리자 계정**으로 로그인해요. 동의 화면에서 **조직 대신 동의**를 선택하세요.

### 5단계 · 리디렉션 URI 1건 추가 (포털)

리디렉션 URI = 로그인이 끝난 뒤 Microsoft 가 사용자를 돌려보낼 주소예요. 스크립트가 이 주소를 등록하지 않아서 직접 넣어야 해요.

```powershell
"$SITE/login/" | Set-Clipboard; "$SITE/login/"    # 이 값을 포털에 붙여 넣어요 (끝 슬래시 포함)
```

- 👤 **직접**: 외부 테넌트로 전환한 포털에서 **앱 등록 → HL SPA → 인증 → 단일 페이지 애플리케이션 → URI 추가** → 붙여 넣기 → **저장**.
- 영문 화면: App registrations → HL SPA → Authentication → Single-page application → Add URI → Save. (메뉴 이름은 미검증)
- ✅ **성공**: 목록에 `…/login/` 이 보여요. **끝 슬래시까지 똑같아야** 해요.

### 6단계 · 설정 값 채우고 2차 배포

```powershell
Remove-Item Env:HOL_ENTRA_ENABLED -ErrorAction SilentlyContinue   # 2단계의 '끄기'를 해제
$c = Get-Content tools\spikes\entra\config.local.json -Raw | ConvertFrom-Json
$f = 'tools\deploy\entra.config.json'; $e = Get-Content $f -Raw | ConvertFrom-Json
$e.enabled = $true; $e.tenantId = $c.tenantId; $e.authorityHost = "$($c.subdomain).ciamlogin.com"
$e.spaClientId = $c.spaClientId; $e.apiClientId = $c.apiClientId
$e | ConvertTo-Json | Set-Content $f -Encoding utf8
Get-Content $f -Raw | ConvertFrom-Json | Format-List enabled, tenantId, authorityHost, spaClientId, apiClientId
pwsh tools/deploy/deploy-all.ps1
```

✅ **성공**: 위 출력에 `enabled: True` 와 GUID 3개 · `…ciamlogin.com` 이 보이고, 배포 로그에 `✔ 사이트 응답 200` 과 `✔ labs/index.json 200` 이 보여요.

### 7단계 · 확인

```powershell
(Invoke-RestMethod "$API/api/health").accounts                               # entra
(Invoke-WebRequest "$API/api/admin/report" -SkipHttpErrorCheck).StatusCode   # 401 (accounts 가 off 면 404)
Start-Process "$SITE/login/"                       # 이메일로 가입 → 코드 입력 → 닉네임
pwsh tools/deploy/show-admin-key.ps1 -Clipboard    # 강사 키를 클립보드로 (화면에 안 나와요)
Start-Process "$SITE/admin/"                       # 강사 화면: 키를 붙여 넣고 리포트 확인
```

- ✅ **성공**: health 가 `entra`, 키 없는 리포트가 `401`, 가입 뒤 챌린지 허브에 챌린지 20개가 보여요. 리포트는 처음엔 비어 있어요(정상).
- 👤 **직접**: 이메일로 받은 일회용 코드를 입력해요. 강사 키는 붙여 넣은 뒤 클립보드를 비우세요(다른 글자를 복사해 덮어쓰기).

비밀번호 · MFA 코드 · 강사 키는 문서나 채팅에 붙이지 마세요. 로그인은 각자 직접 입력해요.

## 더 자세한 문서

- [`docs/configuration.md`](docs/configuration.md) — 설정값 목록
- [`docs/deployment.md`](docs/deployment.md) — 배포 기록 · 명령 · 비용 · 지우기
- [`docs/auth-entra.md`](docs/auth-entra.md) — 로그인 설정
- [`docs/troubleshooting.md`](docs/troubleshooting.md) — 막히기 쉬운 곳 · 확인 목록
- [`docs/development.md`](docs/development.md) — 개발자 가이드 (구조 · 로컬 실행 · 새 챌린지 추가 · 테스트)

실제 새 구독에서 끝까지 배포해 본 적은 없어요(미검증).
