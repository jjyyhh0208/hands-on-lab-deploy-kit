// Hands-on Lab API — Azure Functions (Flex Consumption, Linux, Node) + Table Storage(Private Endpoint) + App Insights + (선택) Static Web Apps.
// Deploy:  tools/deploy/provision.ps1   (또는 az deployment group create -g <rg> -p infra/main.bicepparam — docs/deployment.md)
//
// 네트워크: 조직 정책(Azure Policy)이 Storage 의 공용 네트워크 접근을 자동으로 막는 환경이 있어서 Storage 는 공용 접근을 끄고(Disabled),
//   Function App 을 VNet 에 통합해서 Private Endpoint(blob/table/queue) 로만 접근해요. 정책을 우회하지 않아요.
// 비밀: 강사 키/토큰 비밀은 Key Vault 없이 앱 설정(플랫폼이 암호화 저장)으로 둬요. 값은 파일/Git 에 남기지 않고 배포 시 환경 변수로만 넘겨요.
targetScope = 'resourceGroup'

@description('리소스 이름의 기준이 되는 짧은 이름 (소문자/숫자/하이픈, 3~20자). 예: hol-api')
@minLength(3)
@maxLength(20)
param baseName string

@description('리소스 위치. Flex Consumption 을 지원하는 리전이어야 해요 (예: koreacentral, japaneast).')
param location string = resourceGroup().location

@description('추가로 허용할 CORS 오리진(스킴+호스트, 경로 없음). 쉼표로 여러 개 가능. 예: https://<user>.github.io. Static Web Apps 오리진은 자동으로 추가돼요.')
param allowedOrigin string = ''

@description('true 이면 정적 사이트용 Azure Static Web Apps(Free) 를 함께 만들고 그 오리진을 CORS 에 자동 추가해요.')
param deployStaticSite bool = true

@description('Static Web Apps 리전. Free 요금제가 지원하는 리전만 가능해요 (콘텐츠는 전 세계 엣지에서 제공돼요).')
@allowed(['westus2', 'centralus', 'eastus2', 'westeurope', 'eastasia'])
param staticSiteLocation string = 'eastasia'

@description('true 이면 http://localhost:8080 도 CORS 허용 (개발용). 운영에서는 false.')
param allowLocalhost bool = false

@description('강사 시크릿 키 (8자 이상, 권장 12자 이상). 앱 설정 LAB_ADMIN_KEY 로 저장돼요. 서버가 허용하는 최소 길이는 labAdminKeyMinLength 와 같아야 해요.')
@secure()
@minLength(8)
param labAdminKey string

@description('서버가 강사 키로 받아 주는 최소 길이 (앱 설정 LAB_ADMIN_KEY_MIN_LENGTH). 기본 12. 8 로 낮추면 무차별 대입에 약해져요 (로그인은 IP 당 1분 5회로 제한돼요).')
@minValue(8)
@maxValue(64)
param labAdminKeyMinLength int = 12

@description('토큰 서명 비밀 값 (32자 이상 랜덤). 앱 설정 TOKEN_SECRET 으로 저장돼요.')
@secure()
@minLength(32)
param tokenSecret string

@description('VNet 주소 공간. 두 개의 /24 서브넷(함수 통합용, Private Endpoint 용)으로 나눠 써요.')
param vnetAddressPrefix string = '10.20.0.0/16'

@description('Function 런타임의 Node.js 버전. `az functionapp list-flexconsumption-runtimes --location <region> --runtime node` 로 지원 목록 확인.')
@allowed(['20', '22', '24'])
param nodeVersion string = '22'

@description('인스턴스 메모리(MB). 가벼운 API 라 512 도 충분해요.')
@allowed([512, 2048, 4096])
param instanceMemoryMB int = 2048

@description('최대 인스턴스 수 (비용 상한 겸 보호 장치).')
@minValue(1)
@maxValue(1000)
param maximumInstanceCount int = 20

@description('항상 켜 둘 HTTP 인스턴스 수. 0 이면 콜드 스타트가 있지만 유휴 비용이 없어요.')
@minValue(0)
@maxValue(5)
param alwaysReadyInstances int = 0

@description('클라이언트 IP 판별에 신뢰할 프록시 홉 수 (X-Forwarded-For 오른쪽 기준). Azure 기본 노출이면 1.')
@minValue(0)
@maxValue(5)
param trustedProxyHops int = 1

@description('(선택) 사이트의 labs/index.json 주소. 설정하면 재배포 없이 새 랩을 인식해요 (5분 캐시).')
param labsManifestUrl string = ''

@description('계정 · 챌린지 · 포인트 기능의 로그인 방식. 빈 값이면 꺼져요(클래스 모드만, /api/account 등은 404 accounts_disabled). entra 이면 아래 entra* 값이 모두 필요해요. DEV_AUTH_PUBLIC_KEY 는 절대 넣지 않아요(서버가 시작을 거부해요).')
@allowed(['', 'entra'])
param authMode string = ''

@description('Entra 발급자(iss). https://<tenantId>.ciamlogin.com/<tenantId>/v2.0 (서브도메인 자리에 테넌트 GUID, 끝 슬래시 없음).')
param entraIssuer string = ''

@description('Entra 토큰 aud = API 앱의 클라이언트 ID (api://… 아님).')
param entraAudience string = ''

@description('Entra 테넌트 ID (토큰 tid 와 비교).')
param entraTenantId string = ''

@description('(선택) JWKS 주소(https). 비우면 서버가 issuer 의 메타데이터에서 읽어요.')
param entraJwksUri string = ''

@description('(권장) 토큰 scp 에 있어야 하는 범위 이름. 예: access_as_user. 사용자가 아닌(앱 전용) 토큰을 막아요.')
param entraRequiredScope string = ''

var suffix = uniqueString(resourceGroup().id)
var compact = take(replace(toLower(baseName), '-', ''), 11)
var storageName = 'st${compact}${take(suffix, 8)}'
var functionAppName = '${toLower(baseName)}-${take(suffix, 6)}'
var deploymentContainer = 'app-package'
var tableEndpoint = 'https://${storageName}.table.${environment().suffixes.storage}'
var staticSiteName = '${functionAppName}-web'
var vnetName = '${functionAppName}-vnet'
var storageServices = ['blob', 'table', 'queue']

var roles = {
  // Azure 기본 제공 역할 정의 ID — 모든 테넌트가 같아요(이 환경 고유의 값이 아니에요).
  storageBlobDataOwner: 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'
  storageTableDataContributor: '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3'
  storageQueueDataContributor: '974c5e8b-45b9-4653-ba55-5f855dd0fb88'
}

// 사용자 할당 관리 ID: 앱보다 먼저 만들어 역할을 부여하므로 스토리지 접근이 첫 기동부터 동작해요.
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${functionAppName}-id'
  location: location
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${functionAppName}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${functionAppName}-ai'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
    IngestionMode: 'LogAnalytics'
  }
}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: vnetName
  location: location
  properties: {
    addressSpace: { addressPrefixes: [vnetAddressPrefix] }
    subnets: [
      {
        name: 'snet-function'
        properties: {
          addressPrefix: cidrSubnet(vnetAddressPrefix, 24, 0)
          delegations: [
            { name: 'flex-consumption', properties: { serviceName: 'Microsoft.App/environments' } }
          ]
        }
      }
      {
        name: 'snet-private-endpoints'
        properties: { addressPrefix: cidrSubnet(vnetAddressPrefix, 24, 1) }
      }
    ]
  }
}

var functionSubnetId = '${vnet.id}/subnets/snet-function'
var endpointSubnetId = '${vnet.id}/subnets/snet-private-endpoints'

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    // 조직 정책(Azure Policy)이 자동으로 맞추는 상태와 같게 명시해요: 공용 접근 없음, Private Endpoint 로만 접근.
    publicNetworkAccess: 'Disabled'
    networkAcls: { defaultAction: 'Deny', bypass: 'None' }
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource packageContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: deploymentContainer
  properties: { publicAccess: 'None' }
}

resource zones 'Microsoft.Network/privateDnsZones@2020-06-01' = [for service in storageServices: {
  name: 'privatelink.${service}.${environment().suffixes.storage}'
  location: 'global'
}]

resource zoneLinks 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = [for (service, i) in storageServices: {
  parent: zones[i]
  name: '${vnetName}-link'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: vnet.id }
  }
}]

resource endpoints 'Microsoft.Network/privateEndpoints@2024-05-01' = [for service in storageServices: {
  name: '${storageName}-${service}-pe'
  location: location
  properties: {
    subnet: { id: endpointSubnetId }
    privateLinkServiceConnections: [
      {
        name: service
        properties: { privateLinkServiceId: storage.id, groupIds: [service] }
      }
    ]
  }
}]

resource endpointDns 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = [for (service, i) in storageServices: {
  parent: endpoints[i]
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      { name: service, properties: { privateDnsZoneId: zones[i].id } }
    ]
  }
}]

resource blobOwner 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, identity.id, roles.storageBlobDataOwner)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.storageBlobDataOwner)
  }
}

resource tableContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, identity.id, roles.storageTableDataContributor)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.storageTableDataContributor)
  }
}

resource queueContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, identity.id, roles.storageQueueDataContributor)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.storageQueueDataContributor)
  }
}

// 정적 사이트(Free). 콘텐츠 배포는 tools/deploy/deploy-site.ps1 (SWA CLI + 배포 토큰) 이 해요.
resource staticSite 'Microsoft.Web/staticSites@2023-12-01' = if (deployStaticSite) {
  name: staticSiteName
  location: staticSiteLocation
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

var staticSiteOrigin = deployStaticSite ? 'https://${staticSite!.properties.defaultHostname}' : ''
var allowedOrigins = join(filter([staticSiteOrigin, allowedOrigin], origin => !empty(origin)), ',')

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${functionAppName}-plan'
  location: location
  kind: 'functionapp'
  sku: { tier: 'FlexConsumption', name: 'FC1' }
  properties: { reserved: true }
}

var baseSettings = [
  { name: 'AzureWebJobsStorage__accountName', value: storage.name }
  { name: 'AzureWebJobsStorage__credential', value: 'managedidentity' }
  { name: 'AzureWebJobsStorage__clientId', value: identity.properties.clientId }
  { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
  { name: 'TABLES_ENDPOINT', value: tableEndpoint }
  { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
  { name: 'LAB_ADMIN_KEY', value: labAdminKey }
  { name: 'LAB_ADMIN_KEY_MIN_LENGTH', value: string(labAdminKeyMinLength) }
  { name: 'TOKEN_SECRET', value: tokenSecret }
  { name: 'ALLOWED_ORIGIN', value: allowedOrigins }
  { name: 'ALLOW_LOCALHOST', value: string(allowLocalhost) }
  { name: 'TRUSTED_PROXY_HOPS', value: string(trustedProxyHops) }
]

var manifestSettings = empty(labsManifestUrl) ? [] : [
  { name: 'LABS_MANIFEST_URL', value: labsManifestUrl }
]

// 로그인(Entra) 설정은 공개 식별자뿐이에요(시크릿 없음). authMode 가 비어 있으면 아무것도 넣지 않아서 계정 기능이 꺼져요.
var authSettings = authMode == 'entra' ? concat([
  { name: 'AUTH_MODE', value: 'entra' }
  { name: 'ENTRA_ISSUER', value: entraIssuer }
  { name: 'ENTRA_AUDIENCE', value: entraAudience }
  { name: 'ENTRA_TENANT_ID', value: entraTenantId }
], empty(entraJwksUri) ? [] : [
  { name: 'ENTRA_JWKS_URI', value: entraJwksUri }
], empty(entraRequiredScope) ? [] : [
  { name: 'ENTRA_REQUIRED_SCOPE', value: entraRequiredScope }
]) : []

// CORS: 실제 요청의 헤더는 앱 코드가 ALLOWED_ORIGIN 으로 붙이고, preflight 는 아래 siteConfig.cors(플랫폼)가 먼저 받아요. 두 목록은 항상 같은 값(allowedOrigins)이에요.
resource functionApp 'Microsoft.Web/sites@2024-04-01' = {
  name: functionAppName
  location: location
  kind: 'functionapp,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    virtualNetworkSubnetId: functionSubnetId
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${deploymentContainer}'
          authentication: {
            type: 'UserAssignedIdentity'
            userAssignedIdentityResourceId: identity.id
          }
        }
      }
      scaleAndConcurrency: {
        maximumInstanceCount: maximumInstanceCount
        instanceMemoryMB: instanceMemoryMB
        alwaysReady: alwaysReadyInstances > 0 ? [
          { name: 'http', instanceCount: alwaysReadyInstances }
        ] : []
      }
      runtime: { name: 'node', version: nodeVersion }
    }
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      // Functions 호스트가 CORS preflight(OPTIONS + Access-Control-Request-Method)를 앱 코드보다 먼저 가로채서, 목록에 없는 오리진에는 CORS 헤더 없이 204 만 줘요.
      // 그래서 앱 코드의 ALLOWED_ORIGIN 과 같은 오리진을 플랫폼 CORS 에도 등록해요(실제 요청의 CORS 헤더는 하나로 합쳐져 나가요).
      cors: { allowedOrigins: filter(split(allowedOrigins, ','), origin => !empty(origin)), supportCredentials: false }
      appSettings: concat(baseSettings, manifestSettings, authSettings)
    }
  }
  dependsOn: [
    packageContainer
    blobOwner
    tableContributor
    queueContributor
    zoneLinks
    endpointDns
  ]
}

output functionAppName string = functionApp.name
output apiBaseUrl string = 'https://${functionApp.properties.defaultHostName}'
output storageAccountName string = storage.name
output managedIdentityClientId string = identity.properties.clientId
output appInsightsName string = insights.name
output vnetName string = vnet.name
output staticSiteName string = deployStaticSite ? staticSite!.name : ''
output staticSiteUrl string = staticSiteOrigin
output allowedOrigins string = allowedOrigins
