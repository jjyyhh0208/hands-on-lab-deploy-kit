// 챌린지 — "Copilot Studio 에이전트를 말로 만들고 Teams 에서 불러 보기" 캡처 스크립트: 실제 Copilot Studio(미리 보기 홈) → 편집기 → 미리 보기 → 게시 → Teams
//   node capture.mjs run ch-copilot-studio-agent [--resume | --redo 1-1-07..1-1-09]
//   node capture.mjs finalize ch-copilot-studio-agent
// 안내 글은 아래 TEXT 가 원본이에요. 글만 고칠 때는 다시 찍지 않고 finalize 만 다시 하면 돼요(stepTexts).
//
// 레포에 남기지 않는 값(환경 주소·테넌트 계정·사이트 주소)은 out/ch-copilot-studio-agent/ctx.json 에 둬요(.gitignore 대상):
//   { "studioHome": "https://copilotstudio.preview.microsoft.com/environments/<환경 ID>/home",
//     "sharepointUrl": "https://<테넌트>.sharepoint.com/sites/monohealthband-launch", "cdxAccount": "<Microsoft 365 데모 테넌트 계정 이메일>",
//     "corpPattern": "<조직 계정 이름|별칭 (정규식) — 이 글자가 화면에 보이면 캡처를 멈춰요>" }
// 로그인은 사용자가 직접 해요. 이 스크립트는 계정 선택 화면에서 Microsoft 365 데모 테넌트 계정 타일만 눌러요(비밀번호·토큰은 다루지 않아요).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { blurRegions } from '../lib/images.mjs';
import { OS_MESSAGE, challengeMeta, sleep } from './_ch-common.mjs';

const LAB = 'ch-copilot-studio-agent';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

// 모든 입력 문구는 참고 데모와 같은 순서·같은 뜻의 한국어예요 (이름만 가상으로 바꿈)
const CREATE_PROMPT = '고객이 모노 헬스밴드 제품에 대해 알아보고, 구매 전 질문에 답을 얻고, 관심 있는 구매자를 영업 담당자와 연결할 수 있도록 도와주세요.';
const SITE_URL_EXPECTED = 'https://hanbit.sharepoint.com/sites/monohealthband-launch'; // 학습자에게 보이는 연습용 가상 주소 (실제로 친 주소는 ctx.json, 화면에서는 blur)
const CONNECTED_DESC = '제품 인텔리전스 연결';
const Q1 = '모노 헬스밴드가 뭐예요?';
const Q2 = '가격이 얼마예요?';
const HELPER_AGENT = /제품 인텔리전스/; // 미리 게시해 둔 연결용 연습 에이전트

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot Studio 에이전트를 만들어 Teams 에서 불러 보기',
    subtitle: '말로 설명해 에이전트를 만들고, 미리 보기로 테스트한 뒤 게시해서 Teams 에서 호출해요',
    thumbnailFromStep: '1-1-01',
    points: 150,
    estMinutes: 10,
    order: 4,
    category: 'studio-agent365',
    tags: ['Copilot Studio', '에이전트', 'Teams', '게시'],
    summary: '가상 제품 시나리오로 Copilot Studio 에이전트를 말로 만들고, 미리 보기로 테스트해 게시한 뒤 Teams 에서 불러 써요.',
    labMeta: {
      capture: {
        notes: [
          '이 챌린지의 시작 화면은 Copilot Studio 의 "미리 보기" 홈(큰 입력창으로 에이전트를 말로 만드는 화면)이에요. 일반 홈에는 이 입력창이 없어서 미리 보기 주소(copilotstudio.preview.microsoft.com)에서 캡처했어요. 조직 설정에 따라 메뉴가 다를 수 있어요.',
          '되묻는 질문의 개수와 문장은 AI 가 정해서 실행할 때마다 조금씩 달라요. 이 캡처에서는 "제품 정보 위치(SharePoint 사이트 선택) → 영업 연결 방식(건너뛰기) → 사이트 주소(직접 입력)" 순서였고, 참고 데모에 있던 "변경 사항 유지" 확인 창은 나타나지 않았어요.',
          '연결된 에이전트 목록에 보이는 연습용 에이전트("제품 인텔리전스 에이전트")는 캡처 전에 미리 만들어 게시해 둔 것이에요. 같은 목록의 다른 에이전트는 blur 로 가렸어요.',
          '사이트 주소 입력 화면의 테넌트 주소는 blur 로 가렸고, 학습자에게 보이는 입력값은 연습용 가상 주소예요.',
          '모델 목록·기술·도구·지식·연결된 에이전트 창은 실제 화면이에요. 도구의 MCP·커넥터 목록은 스크롤 캡처(긴 이미지)로 찍었고, 워크플로 탭은 이 환경에 만든 워크플로가 없어 비어 있는 그대로예요.',
          '이 환경에는 참고 데모의 "Microsoft IQ" 메뉴가 없어서 그 단계는 뺐어요.',
          '게시 성공 창의 "Teams + Microsoft 365에서 보기" 링크는 실제로는 새 탭으로 열려요. 캡처는 같은 탭에서 같은 주소(Teams 앱 소개 창)로 이동해 찍었어요.',
          '답변 문장은 실행할 때마다 조금씩 달라요. 안내 글은 답변 문장에 기대지 않고 쓰였어요. 합성(편집)한 화면은 없어요.',
          '도구 창의 MCP·커넥터 목록은 맨 위의 검색창·탭 줄(머리글)은 그대로 두고 그 아래 목록만 스크롤 캡처했어요. Teams 의 답은 길어서 채팅 화면을 스크롤 캡처했어요. Teams 왼쪽의 채팅·팀 목록은 이 환경의 다른 대화가 있어 blur 로 가렸어요.',
          '방금 게시한 에이전트는 Teams 에서 답할 준비가 되는 데 몇 분 걸려서(바로 물으면 답이 오지 않았어요) 캡처 도구가 질문 전에 기다렸어요. 화면은 같아서 단계는 그대로예요.',
        ],
      },
    },
  });

const POPUP_CONNECTED = {
  title: '연결된 에이전트가 뭐예요?',
  lead: '일을 나눠 맡기는 동료 에이전트를 붙이는 기능이에요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'users', title: '일을 나눠 맡겨요', text: '제품 정보 정리처럼 전문적인 일은 다른 에이전트에게 넘겨요.' },
        { icon: 'file', title: '설명이 길잡이예요', text: '어떤 일을 맡길지 설명을 보고 정해요. 짧고 분명하게 적어요.' },
        { icon: 'cloud', title: '게시된 에이전트만 연결돼요', text: '연결할 에이전트는 먼저 게시돼 있어야 목록에 나와요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_SCOPE = {
  title: '자료에 없는 질문은 어떻게 답해야 할까요?',
  lead: '좋은 에이전트는 모르는 것을 지어내지 않아요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'shield', title: '모르면 모른다고', text: '자료에 없는 내용은 추측하지 않고 모른다고 알려요.' },
        { icon: 'users', title: '사람에게 넘기기', text: '가격처럼 담당자가 답할 내용은 영업 담당자 연결을 안내해요.' },
        { icon: 'file', title: '지침과 자료가 범위를 정해요', text: '답할 수 있는 범위는 지침과 지식(자료)으로 정해져요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_TEAMS = {
  title: '게시하면 어디서 쓸 수 있나요?',
  lead: '채널을 Teams 와 Microsoft 365 로 정했으니, 이렇게 이어져요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'upload', title: '게시', text: '에이전트를 앱으로 등록해요' },
        { icon: 'plus', title: '내 Teams 에 추가', text: '앱 소개 창에서 추가해요' },
        { icon: 'chat', title: '채팅으로 호출', text: '동료에게 묻듯 질문해요' },
      ],
    },
    { t: 'note', tone: 'info', html: '관리자가 허용한 범위 안에서 조직 구성원이 같은 에이전트를 쓸 수 있어요.' },
    {
      t: 'note',
      tone: 'tip',
      html: '<b>더 넓게 쓰고 싶다면</b> 웹사이트에는 임베드 코드를 복사해 붙여 넣으면 돼요. 우리 회사 앱·고객 포털 같은 외부 맞춤 화면에도 배포할 수 있고, 보안·정책이 필요한 정식 앱은 Microsoft 365 Agents SDK 를 써요.',
    },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '만들고 싶은 에이전트를 말로 설명하기',
    url: 'copilotstudio.preview.microsoft.com/home',
    body: [
      { t: 'p', html: 'Copilot Studio 홈이에요. 가운데 큰 입력창에 <b>어떤 에이전트가 필요한지</b> 문장으로 적으면 돼요. 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 설명', text: CREATE_PROMPT },
      { t: 'ul', items: ['<b>누가 쓰나</b>: 제품이 궁금한 고객', '<b>무엇을 하나</b>: 구매 전 질문에 답하기', '<b>마지막에는</b>: 관심 있는 구매자를 영업 담당자와 연결'] },
      { t: 'note', tone: 'info', html: '가상의 회사 한빛전자가 새로 내놓는 <b>모노 헬스밴드</b>를 소개하는 에이전트를 만들어요.' },
    ],
  },
  '1-1-02': {
    title: '보내고 Copilot Studio 가 정리하기를 기다리기',
    url: 'copilotstudio.preview.microsoft.com/home',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot Studio 가 요청을 읽고 어떤 에이전트를 만들지 계획해요. 잠시 뒤 필요한 정보를 되물어 와요.' },
      { t: 'note', tone: 'info', html: 'AI 가 요청을 분석하는 데 1~2분쯤 걸려요. 기다리는 화면도 실제 화면이에요.' },
    ],
  },
  '1-1-03': {
    title: '질문 ① 제품 정보가 어디에 있는지 알려 주기',
    url: 'copilotstudio.preview.microsoft.com/build',
    body: [
      { t: 'p', html: '에이전트가 답할 때 참고할 <b>제품 자료가 어디에 있는지</b> 물어봐요. 자료가 올라 있는 <b>SharePoint 사이트</b> 항목을 고르고 <b>계속</b>을 눌러요.' },
      { t: 'note', tone: 'info', html: '질문과 선택지 문장은 실행할 때마다 조금씩 달라요. 뜻이 같은 SharePoint 사이트 항목을 고르면 돼요.' },
    ],
  },
  '1-1-04': {
    title: '질문 ② 영업 담당자 연결 방식은 건너뛰기',
    url: 'copilotstudio.preview.microsoft.com/build',
    body: [
      { t: 'p', html: '구매자를 영업 담당자에게 연결하는 방법도 물어봐요. 이 실습에서는 에이전트가 만든 기본 흐름을 그대로 쓰니까 <b>Skip</b>(건너뛰기)을 눌러 넘어가요.' },
      { t: 'note', tone: 'tip', html: '모든 질문에 꼭 답할 필요는 없어요. 나중에 편집 화면에서 언제든 고칠 수 있어요.' },
    ],
  },
  '1-1-05': {
    title: '질문 ③ SharePoint 사이트 주소 직접 입력하기',
    url: 'copilotstudio.preview.microsoft.com/build',
    body: [
      { t: 'p', html: '제품 자료가 있는 사이트의 <b>주소(URL)</b>를 직접 적어 달라고 해요. 아래 주소를 입력하고 <b>Submit</b>을 눌러요.' },
      { t: 'copy', label: '입력할 사이트 주소', text: SITE_URL_EXPECTED },
      { t: 'note', tone: 'info', html: '연습용 가상 주소예요. 실제 업무에서는 우리 팀 SharePoint 사이트 주소를 넣어요. 화면에 보이는 주소는 개인정보 보호를 위해 흐리게 처리했어요.' },
      { t: 'p', html: '<b>Submit</b>을 누르면 에이전트를 만들기 시작해요. 2~3분쯤 걸려요.' },
    ],
  },
  '1-1-06': {
    title: '만들어진 에이전트 열어 보기',
    url: 'copilotstudio.preview.microsoft.com/build',
    body: [
      { t: 'p', html: '에이전트와 영업 연결에 쓰는 <b>기술(스킬)</b>이 함께 만들어졌어요. 오른쪽 <b>Artifacts</b>에도 결과물이 모여 있어요.' },
      { t: 'p', html: '대화창의 에이전트 카드에서 <b>열기</b> 아이콘을 눌러 편집 화면으로 가요.' },
    ],
  },
  '1-1-07': {
    title: '편집 화면 둘러보기: 모델',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '에이전트 편집 화면이에요. 왼쪽에는 에이전트가 따르는 규칙인 <b>지침</b>이, 오른쪽에는 <b>모델·채널·기술·도구·지식·연결된 에이전트·메모리</b> 설정이 있어요.' },
      { t: 'p', html: '먼저 오른쪽 위의 <b>모델</b> 단추를 눌러 목록을 열어 봐요. 에이전트가 쓰는 AI 모델을 고르는 곳이에요. 기본 모델이 이미 골라져 있어서 바꾸지 않아도 돼요. 확인했으면 같은 단추를 다시 눌러 닫아요.' },
    ],
  },
  '1-1-08': {
    title: '기술(스킬) 열어 보기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '<b>기술</b>은 에이전트가 특정 상황에서 따르는 업무 절차예요. 이번에 만들어진 기술은 구매에 관심 있는 고객을 영업 담당자에게 연결하는 절차예요.' },
      { t: 'p', html: '기술 이름을 눌러 내용을 확인한 뒤, <b>취소</b>로 닫아요.' },
    ],
  },
  '1-1-09': {
    title: '도구 살펴보기: MCP 목록',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '<b>도구</b>는 에이전트가 메일·일정·파일 같은 외부 기능을 쓰게 해 줘요. <b>도구 추가</b>를 누르면 연결할 수 있는 도구 목록이 열려요.' },
      { t: 'p', html: '<b>MCP</b> 탭으로 가서 목록을 <b>아래로 스크롤</b>해 봐요.' },
      { t: 'note', tone: 'info', html: 'MCP 는 AI 가 외부 도구와 데이터에 연결하는 공통 규격이에요. 이번 실습에서는 도구를 추가하지 않고 구경만 해요.' },
    ],
  },
  '1-1-10': {
    title: '도구 살펴보기: 커넥터와 워크플로',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '<b>커넥터</b> 탭에는 연결할 수 있는 서비스가 아주 많아요. 이 목록도 <b>아래로 스크롤</b>해 봐요.' },
      { t: 'p', html: '<b>워크플로</b> 탭에는 에이전트가 호출할 자동화 흐름이 모여요. 이 환경에는 만든 워크플로가 아직 없어서 비어 있어요. 다 봤으면 오른쪽 위 <b>닫기</b>(X)를 눌러요.' },
    ],
  },
  '1-1-11': {
    title: '지식 확인하기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '<b>지식</b>은 에이전트가 답할 때 근거로 삼는 자료예요. 아까 알려 준 SharePoint 사이트가 지식으로 연결돼 있어요.' },
      { t: 'p', html: '이름을 눌러 이름과 설명을 확인한 뒤, <b>취소</b>로 닫아요.' },
      { t: 'note', tone: 'info', html: '에이전트는 이 자료에서 찾은 내용으로 답해요. 자료에 없는 내용을 지어내지 않도록 지침에도 적혀 있어요.' },
    ],
  },
  '1-1-12': {
    title: '연결된 에이전트 추가하기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '제품 정보를 정리해 두는 <b>다른 에이전트</b>가 있다면 연결해서 일을 나눌 수 있어요. 오른쪽 <b>연결된 에이전트</b>의 + 를 눌러요.' },
      { t: 'p', html: '목록에서 <b>제품 인텔리전스 에이전트</b>를 고르고, 필수인 <b>설명</b>을 입력한 뒤 <b>연결</b>을 눌러요.' },
      { t: 'copy', label: '입력할 설명', text: CONNECTED_DESC },
      { t: 'note', tone: 'info', html: '이 에이전트는 연습을 위해 미리 만들어 게시해 둔 거예요. 같은 목록의 흐린 항목은 이 환경에 있는 다른 에이전트예요.' },
    ],
    actions: [null, { hint: '목록 오른쪽 위의 "제품 인텔리전스 에이전트" 카드예요. 이 이름이 적힌 카드만 눌러요. 흐리게 가려진 카드와 "연결하기 전에 게시하세요" 카드는 다른 에이전트예요.' }],
  },
  '1-1-13': {
    title: '메모리 켜기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [{ t: 'p', html: '<b>메모리</b>를 켜면 에이전트가 이후 답변을 더 낫게 하려고 대화에서 알게 된 정보를 기억해 써요. 오른쪽 맨 아래 <b>스위치</b>를 눌러 켜요.' }],
  },
  '1-1-14': {
    title: '미리 보기로 테스트하러 가기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [{ t: 'p', html: '설정을 마쳤으니 게시하기 전에 에이전트가 잘 답하는지 확인해요. 위쪽 <b>미리 보기</b> 탭을 눌러요.' }],
  },
  '1-1-15': {
    title: '첫 질문: 제품이 뭔지 물어보기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '고객이 처음 던질 만한 질문을 입력하고 보내요. 에이전트가 연결한 SharePoint 자료를 검색해서 답을 만들어요.' },
      { t: 'copy', label: '입력할 질문', text: Q1 },
      { t: 'p', html: '답변이 길어요. 대화 영역을 <b>아래로 스크롤</b>해서 끝까지 읽어 봐요.' },
      { t: 'note', tone: 'info', html: '답변 문장은 실행할 때마다 조금씩 달라요. 답변 아래 <b>인용</b>에 자료 파일 이름이 보이면 문서를 근거로 답했다는 뜻이에요.' },
    ],
  },
  '1-1-16': {
    title: '범위 밖 질문: 가격 물어보기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '이번에는 자료에 없는 질문을 해 봐요. 에이전트가 모르는 내용을 지어내지 않고 영업 담당자 연결을 안내하는지 확인해요.' },
      { t: 'copy', label: '입력할 질문', text: Q2 },
      { t: 'note', tone: 'tip', html: '가격은 일부러 자료에 넣지 않았어요. 문장은 달라도 "가격 정보가 없다"고 알리고 담당자 연결을 권하면 잘 만든 에이전트예요.' },
    ],
  },
  '1-1-17': {
    title: '게시할 채널 정하기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '테스트가 끝났으니 사람들이 쓰도록 게시해요. 먼저 위쪽 <b>빌드</b> 탭으로 돌아가요. 그런 다음 에이전트를 만날 <b>채널</b>을 정해요. 오른쪽 <b>채널</b>에서 + → <b>Teams + Microsoft 365</b> → <b>채널 추가</b> 순서로 눌러요.' },
      { t: 'note', tone: 'info', html: '기본 선택인 "Microsoft 365 Copilot 및 Microsoft Teams"는 그대로 둬요. 게시한 뒤에는 이 설정을 바꿀 수 없다고 안내돼요.' },
    ],
  },
  '1-1-18': {
    title: '에이전트 게시하기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '오른쪽 위의 <b>게시</b>를 누르고, 열린 창에서 <b>에이전트 게시</b>를 눌러요. 1분쯤 걸려요.' },
      { t: 'note', tone: 'info', html: '게시하는 동안의 화면과 완료 창도 실제 화면이에요.' },
    ],
  },
  '1-1-19': {
    title: 'Teams 에서 열기',
    url: 'copilotstudio.preview.microsoft.com/agents',
    body: [
      { t: 'p', html: '게시가 끝나면 <b>Teams + Microsoft 365에서 보기</b> 링크가 나와요. 눌러서 Teams 에서 에이전트 소개 창을 열어요.' },
      { t: 'note', tone: 'info', html: '실제 화면에서는 이 링크가 새 탭으로 열려요. 이 실습의 다음 화면은 같은 탭에서 Teams 를 연 모습이에요.' },
    ],
    actions: [{ popup: POPUP_TEAMS }],
  },
  '1-1-20': {
    title: 'Teams 에 에이전트 추가하고 열기',
    url: 'teams.cloud.microsoft',
    body: [
      { t: 'p', html: '에이전트 소개 창이 열려요. <b>추가</b>를 누르면 내 Teams 에 설치되고, 끝나면 <b>열기</b>가 나타나요. <b>열기</b>를 눌러 에이전트와의 채팅 화면으로 가요.' },
      { t: 'note', tone: 'info', html: 'Teams 가 처음 열릴 때는 로그인 계정을 고르는 화면이 먼저 나올 수 있어요.' },
    ],
  },
  '1-1-21': {
    title: 'Teams 에서 에이전트 호출하기',
    url: 'teams.cloud.microsoft',
    body: [
      { t: 'p', html: 'Teams 채팅에서 에이전트에게 질문해 봐요. 미리 보기에서 했던 첫 질문을 그대로 물어봐요.' },
      { t: 'copy', label: '입력할 질문', text: Q1 },
      { t: 'note', tone: 'info', html: '답변 문장은 달라질 수 있어요. 방금 게시한 에이전트는 첫 답이 조금 늦을 수 있어요.' },
    ],
  },
  '1-1-22': {
    title: 'Teams 에서 받은 답 읽기',
    url: 'teams.cloud.microsoft',
    body: [
      { t: 'p', html: '에이전트가 Teams 채팅으로 답했어요. 답이 길어서 한 화면에 다 안 담겨요. 채팅 화면을 <b>아래로 스크롤</b>해서 끝까지 읽어 봐요.' },
      { t: 'note', tone: 'info', html: '미리 보기에서 확인한 것과 같은 에이전트가 Teams 에서도 같은 자료로 답해요. 문장은 실행할 때마다 조금씩 달라요.' },
      OS_MESSAGE('말로 설명해서 만든 에이전트가 동료가 쓰는 Teams 에서 바로 질문에 답해요. 일하는 도구 안에서 불러 쓰는 에이전트가 업무 OS 로서의 Copilot 이에요. Teams 뿐 아니라 웹사이트에 붙이는 임베드 코드나, 우리 회사 앱·고객 포털 같은 외부 맞춤 화면에도 같은 에이전트를 배포할 수 있어요.'),
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '말로 설명해 에이전트를 만들고 Teams 에서 불러 봐요',
    lead: '코드를 쓰지 않고 만든 에이전트를 테스트하고, 동료가 쓰는 Teams 까지 연결해요.',
    blocks: [
      {
        t: 'flow',
        title: '이번 챌린지의 흐름',
        items: [
          { icon: 'keyboard', title: '말로 설명', text: '만들 에이전트를 문장으로 적어요' },
          { icon: 'sparkle', title: '에이전트 생성', text: 'Copilot Studio 가 초안을 만들어요' },
          { icon: 'check-circle', title: '미리 보기 테스트', text: '질문을 던져 답을 확인해요' },
          { icon: 'upload', title: '게시', text: 'Teams 와 Microsoft 365 에 올려요' },
          { icon: 'chat', title: 'Teams 에서 호출', text: '동료에게 묻듯 채팅으로 불러요' },
        ],
      },
      { t: 'p', html: '가상의 회사 <b>한빛전자</b>가 새 제품 <b>모노 헬스밴드</b>를 내놓아요. 고객의 구매 전 질문에 답하고 관심 있는 구매자를 영업 담당자에게 연결하는 <b>프리세일즈 에이전트</b>를 만들어 봐요.' },
      { t: 'note', tone: 'tip', html: 'Copilot Studio 는 코드를 쓰지 않고 에이전트를 만드는 도구예요. 이 화면은 미리 보기 기능이라 조직 설정에 따라 보이는 메뉴가 다를 수 있어요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });
// --resume/--redo 로 건너뛰는 스텝에서는 화면을 건드리는 준비 동작을 하지 않아요
const live = (s) => s.constructor.name !== 'SkippedStep';
// 입력칸을 먼저 눌러 포커스를 둔 뒤 천천히 쳐요 (누르자마자 치면 앞 글자가 빠지는 일이 있어요). 포커스가 보이는 화면이 BEFORE 프레임이 돼요
const typed = async (s, page, target, text, o) => {
  if (live(s)) {
    const loc = (typeof target === 'function' ? await target(page) : page.locator(target)).first();
    await loc.click();
    await sleep(800);
  }
  return s.input(target, text, { ...o, noClick: true, preDelay: 300 });
};

/* ───────────── 계정·이동 ───────────── */
// 조직 계정(SSO) 화면이 섞이지 않게 막는 가드 — 이름 패턴은 레포에 두지 않고 ctx.json 의 corpPattern(정규식 문자열)에서 읽어요
const guardCdx = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) return;
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};
// Entra 계정 선택 화면이 뜨면 Microsoft 365 데모 테넌트 계정 타일만 눌러요
async function pickCdx(page) {
  const acct = readCtx().cdxAccount;
  if (!acct || !/login\.microsoftonline\.com/.test(page.url())) return false;
  const tile = page.getByText(acct, { exact: false }).first();
  if (!(await tile.count())) return false;
  await tile.click().catch(() => {});
  return true;
}
async function openPage(page, url, ready, timeoutMs = 150000) {
  await page.goto('about:blank');
  await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await pickCdx(page)) {
      await sleep(3500);
      continue;
    }
    if (await ready(page).count().catch(() => 0)) {
      await guardCdx(page);
      return;
    }
    await sleep(1500);
  }
  throw new Error(`${url} 가 열리지 않았어요(시간 초과). 로그인이 풀렸으면 사용자가 다시 로그인해야 해요.`);
}
const homeBox = (p) => p.getByRole('textbox', { name: '빌드하려는 항목 설명' });
const editorReady = (p) => p.getByRole('button', { name: '에이전트 이름 바꾸기' });
async function openStudioHome(page) {
  const { studioHome } = readCtx();
  if (!studioHome) throw new Error('out/ch-copilot-studio-agent/ctx.json 에 studioHome 이 없어요(스크립트 맨 위 설명 참고).');
  await openPage(page, studioHome, homeBox);
  await sleep(2500);
  // 환경 안내 말풍선과 새 기능 안내 말풍선(Got it)은 닫아요
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: '확인', exact: true }).click({ timeout: 1500 }).catch(() => {});
    await page.getByRole('button', { name: 'Got it', exact: true }).click({ timeout: 1500 }).catch(() => {});
    await sleep(1500);
  }
}
async function openEditor(page, tabName) {
  const { agentUrl } = readCtx();
  if (!agentUrl) throw new Error('ctx.json 에 agentUrl 이 없어요. 1-1-06 까지 한 번은 끝까지 캡처해야 해요.');
  await openPage(page, agentUrl, editorReady);
  await sleep(3500);
  if (tabName) {
    await page.getByRole('tab', { name: tabName }).or(page.getByRole('button', { name: tabName, exact: true })).first().click();
    await sleep(2500);
  }
}

/* ───────────── 대기 조건 ───────────── */
const SKIP = (p) => p.getByRole('button', { name: 'Skip', exact: true });
const untilAskBack = async (page) => {
  const t0 = Date.now();
  await sleep(2500);
  while (Date.now() - t0 < 6 * 60 * 1000) {
    if ((await page.getByRole('radio').count()) && (await SKIP(page).count())) {
      await sleep(1500);
      return;
    }
    await sleep(2500);
  }
  throw new Error('되묻는 질문이 나타나지 않았어요(시간 초과).');
};
// 에이전트 카드의 "<이름> 열기" 단추 (왼쪽 아래 "…계정 메뉴 열기" 단추는 제외)
const OPEN_BTN = /^(?!.*계정).*\s열기$/;
// 에이전트가 다 만들어질 때까지: 예상 밖의 추가 질문·확인 창이 뜨면 Skip/유지 로 넘기고(스텝 기록 없음, 최종 보고에 적어요) 계속 기다려요
const untilBuilt = async (page) => {
  const t0 = Date.now();
  await sleep(3000);
  while (Date.now() - t0 < 12 * 60 * 1000) {
    if (await page.getByRole('button', { name: OPEN_BTN }).count()) {
      await sleep(2500);
      return;
    }
    if (await SKIP(page).count()) {
      console.log('    ! 예상 밖의 추가 질문이 떠서 Skip 했어요(스텝에는 기록되지 않아요).');
      await SKIP(page).click().catch(() => {});
      await sleep(2500);
      continue;
    }
    const keep = page.getByRole('button', { name: /^(유지|Keep)/ });
    if (await keep.count()) {
      console.log('    ! "유지" 확인 창이 떠서 눌렀어요(스텝에는 기록되지 않아요).');
      await keep.first().click().catch(() => {});
      await sleep(2500);
      continue;
    }
    await sleep(3000);
  }
  throw new Error('에이전트 생성이 끝나지 않았어요(시간 초과).');
};
let likeBase = 0;
const LIKE = (p) => p.getByRole('button', { name: '좋아요' });
const untilAnswered = async (page) => {
  const t0 = Date.now();
  await sleep(4000);
  while (Date.now() - t0 < 5 * 60 * 1000) {
    if ((await LIKE(page).count()) > likeBase) {
      await sleep(2500);
      return;
    }
    await sleep(2500);
  }
  throw new Error('답변이 끝나지 않았어요(시간 초과).');
};
const CHAT_SCROLL = '[data-testid="message-list-scroll-container"]';
const chatToTop = (page) => page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.scrollTop = 0; }, CHAT_SCROLL);
const TOOL_SCROLL = '[data-testid="tool-picker-browse-scroll"]';

/* ───────────── 편집기 안의 칩(기술·지식) 찾기 ───────────── */
// 오른쪽 패널 섹션(heading) 아래의 첫 칩 단추에 표식을 붙여 Locator 로 돌려줘요
const chipUnder = (heading, tag) => async (page) => {
  const ok = await page.evaluate(({ heading, tag }) => {
    document.querySelectorAll(`[data-hol-pick="${tag}"]`).forEach((e) => e.removeAttribute('data-hol-pick'));
    // 이전 화면(만들기 채팅)의 요소가 숨겨진 채 남아 있어서 보이는 것만 봐요
    const vis = (e) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const label = [...document.querySelectorAll('div,span,h2,h3,p')].find((e) => e.childElementCount === 0 && e.textContent.trim() === heading && vis(e));
    let n = label;
    for (let i = 0; i < 6 && n; i++, n = n.parentElement) {
      const hit = [...n.querySelectorAll('button')].find((b) => {
        const t = (b.getAttribute('aria-label') || b.innerText || '').trim();
        return t && vis(b) && !/추가|제거|삭제|remove|add/i.test(t);
      });
      if (hit) {
        hit.setAttribute('data-hol-pick', tag);
        return true;
      }
    }
    return false;
  }, { heading, tag });
  if (!ok) throw new Error(`"${heading}" 아래의 항목을 찾지 못했어요.`);
  return page.locator(`[data-hol-pick="${tag}"]`);
};
const dlg = (p) => p.getByRole('dialog').last();
const dlgBtn = (name, opts = {}) => (p) => dlg(p).getByRole('button', { name, ...opts });
const tabBtn = (name) => (p) => p.getByRole('tab', { name }).first();

/* ───────────── 선택 단추 위치(되묻기 카드의 줄) ───────────── */
const rowBox = async (loc, rect) => ({ x: 330, y: Math.round(rect.y + rect.height / 2 - 19), width: 764, height: 38 });
const siteRadioIndex = (page) =>
  page.getByRole('radio').evaluateAll((els) =>
    els.findIndex((e) => {
      let n = e;
      for (let i = 0; i < 4 && n; i++) {
        n = n.parentElement;
        if (n && (n.innerText || '').trim().length > 10) return /SharePoint/.test(n.innerText);
      }
      return false;
    }),
  );

/* ───────────── Teams ───────────── */
const TEAMS_TEXTBOX = (p) => p.getByRole('textbox', { name: '메시지를 입력하세요.' });
const teamsInstall = (p) => p.locator('[data-tid="install-app-btn"], [role="dialog"] button:not([data-tid="install-app-btn-collapsed"])[aria-label$="추가"]').first();
const teamsOpen = (p) => dlg(p).getByRole('button', { name: '열기', exact: true }).first();
async function openTeamsApp(page, titleId) {
  await page.goto('about:blank');
  await page.goto(`https://teams.cloud.microsoft/_#/l/app/?titleId=${encodeURIComponent(titleId)}`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  const t0 = Date.now();
  while (Date.now() - t0 < 4 * 60 * 1000) {
    if (await pickCdx(page)) {
      await sleep(3500);
      continue;
    }
    if ((await teamsInstall(page).count().catch(() => 0)) || (await teamsOpen(page).count().catch(() => 0))) {
      await guardCdx(page);
      await sleep(2500);
      return;
    }
    await sleep(2000);
  }
  throw new Error('Teams 앱 소개 창이 열리지 않았어요(시간 초과).');
}
let teamsBase = 0;
// 에이전트의 답이 도착해 글이 더 이상 늘지 않을 때까지: 내가 보낸 말풍선만으로는 늘어나는 글자가 200자를 넘지 않아서, 그 이상 늘어야 답이 온 거예요
const untilTeamsAnswered = async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(8000);
  while (Date.now() - t0 < 5 * 60 * 1000) {
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if (len > teamsBase + 200 && stable >= 4) return;
    await sleep(3000);
  }
  throw new Error('Teams 에서 에이전트의 답이 오지 않았어요(시간 초과).');
};
// 왼쪽 채팅·팀 목록은 이 환경의 다른 대화와 연습용 에이전트 이름이 있어 통째로 가려요
const TEAMS_PRIVACY = { names: ['Sydney Mattos'], selectors: ['[role="tree"]'], textMasks: ['^asdf$'], hideTexts: ['새 Teams 데스크톱 앱'] };
const STUDIO_PRIVACY = {};
// 홈의 "마지막으로 연" 목록에는 앞서 연습으로 만든 에이전트가 남아 있어 줄째로 가려요 (삭제하지 않고 화면에서만)
// (입력창에 친 설명 글이 같이 가려지지 않도록 '모노 헬스밴드' 만으로는 가리지 않아요)
const HOME_PRIVACY = {
  maskNth: [{ pattern: '프리세일즈|제품 인텔리전스|어시스턴트|도우미|zz-test', scope: 'main', row: '[role="row"], tr, [role="listitem"]', keep: 0 }],
  textMasks: ['모노 헬스밴드 (프리세일즈|상담 어시스턴트|도우미)', '제품 인텔리전스 에이전트', '프리세일즈 어시스턴트', 'zz-test-agent'],
};
// 연결된 에이전트 목록: 이 환경의 다른(연습·점검용·이전 캡처가 만든) 에이전트 카드는 가려요 — 연결할 "제품 인텔리전스 에이전트" 카드만 보여요
const BLUR_CONNECTED_ROW = [{ x: 425, y: 377, w: 369, h: 64 }, { x: 806, y: 377, w: 369, h: 64 }];
// Teams: 앱 소개 창·"추가됨" 창 바깥(뒤에 비치는 이전 채팅)을 가려요. 좌표는 1600x1000 뷰포트 기준
const TEAMS_PANE = { x: 428, y: 85, w: 1172, h: 915 };
const TEAMS_DIALOG_APP = { x: 350, y: 140, w: 900, h: 720 };
const TEAMS_DIALOG_ADDED = { x: 540, y: 190, w: 520, h: 620 };
const around = (box, area) => {
  const out = [];
  const bx2 = box.x + box.w;
  const by2 = box.y + box.h;
  const ax2 = area.x + area.w;
  const ay2 = area.y + area.h;
  if (box.y > area.y) out.push({ x: area.x, y: area.y, w: area.w, h: box.y - area.y });
  if (by2 < ay2) out.push({ x: area.x, y: by2, w: area.w, h: ay2 - by2 });
  const y0 = Math.max(area.y, box.y);
  const y1 = Math.min(ay2, by2);
  if (box.x > area.x) out.push({ x: area.x, y: y0, w: box.x - area.x, h: y1 - y0 });
  if (bx2 < ax2) out.push({ x: bx2, y: y0, w: ax2 - bx2, h: y1 - y0 });
  return out;
};
// 이미 저장한 프레임(rel: 'shots/…png')의 일부를 픽셀로 blur — DOM 으로 못 가리는 곳용. 프라이버시 처리 뒤에 적용해요
const blurShots = async (rec, rels, rects) => {
  if (rec.resuming) return;
  for (const rel of rels) await blurRegions(join(rec.sectionDir, rel.replace(/^shots\//, '')), rects, 9);
};
const CONNECTED_PRIVACY = {
  itemMasks: [{ items: '[role="dialog"] button, [role="dialog"] [role="button"], [role="dialog"] [role="listitem"]', allow: '(?:)', deny: '모노 헬스밴드|프리세일즈|어시스턴트|도우미|zz-test|Classic agent' }],
  textMasks: ['zz-test-agent-nosolution', '프리세일즈 어시스턴트', 'Classic agent connections are not supported'],
};

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '말로 만들어 Teams 에서 호출하는 에이전트',
      summary: 'Copilot Studio 에서 말로 설명해 에이전트를 만들고, 설정을 둘러본 뒤 미리 보기로 테스트하고 게시해서 Teams 에서 불러요.',
      estMinutes: 10,
    });
    const page = rec.page;
    rec.privacyExtra = HOME_PRIVACY;
    const from = rec.redo?.from;

    // 처음부터 찍을 때: 새 에이전트를 만들 홈에서 시작해요(이전 대화 기록이 없는 깨끗한 화면)
    if ((!rec.resuming && !rec.redo) || (rec.redo && from <= '1-1-02')) await openStudioHome(page);
    if (rec.redo && from > '1-1-02') rec.privacyExtra = STUDIO_PRIVACY;
    // --redo 준비: 그 스텝이 시작하는 화면까지는 기록 없이 이동해요 (에이전트 편집기 이후는 방금 만든 에이전트 주소를 써요)
    if (rec.redo && from >= '1-1-07' && from <= '1-1-14') await openEditor(page);
    if (rec.redo && from >= '1-1-15' && from <= '1-1-16') await openEditor(page, '미리 보기');
    if (rec.redo && from >= '1-1-17' && from <= '1-1-18') await openEditor(page);
    if (rec.redo && from === '1-1-20') await openTeamsApp(page, readCtx().teamsTitleId);
    if (rec.redo && from === '1-1-21') {
      await openTeamsApp(page, readCtx().teamsTitleId);
      if (await teamsOpen(page).count()) await teamsOpen(page).click();
      await TEAMS_TEXTBOX(page).waitFor({ timeout: 90000 });
      await sleep(3000);
    }
    if (rec.redo) rec.invalidate();

    /* 1-1-01 ~ 1-1-06: 말로 설명해서 만들기 */
    let s = step(rec, '1-1-01');
    await typed(s, page, homeBox, CREATE_PROMPT, {
      label: '에이전트 설명 입력창',
      hint: '화면 가운데 큰 입력창이에요. "빌드하려는 항목 설명" 칸에 입력해요.',
      match: 'normalized',
      typeDelay: 14,
    });

    s = step(rec, '1-1-02');
    await s.click((p) => p.getByRole('button', { name: '메시지 보내기' }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 파란 동그라미 화살표예요.',
      wait: { label: 'Copilot Studio 가 요청을 읽고 계획하는 중…', afterMs: 3500, ms: 6000, until: untilAskBack },
      settleMs: 1500,
    });

    s = step(rec, '1-1-03');
    rec.privacyExtra = STUDIO_PRIVACY; // 홈 전용 가림은 여기서 끝(--resume 으로 건너뛰어 와도 같게)
    let siteIdx = 2;
    if (live(s)) siteIdx = Math.max(0, await siteRadioIndex(page));
    await s.click((p) => p.getByRole('radio').nth(siteIdx), {
      label: 'SharePoint 사이트 선택지',
      hint: '아래 질문 카드의 선택지 중 "SharePoint 사이트"가 들어 있는 줄이에요.',
      box: rowBox,
      settleMs: 900,
    });
    await s.click((p) => p.getByRole('button', { name: '계속', exact: true }), {
      label: '계속 버튼',
      hint: '질문 카드 오른쪽 아래의 파란 "계속" 버튼이에요.',
      after: () => sleep(3500),
      settleMs: 800,
    });

    s = step(rec, '1-1-04');
    await s.click(SKIP, {
      label: 'Skip 버튼',
      hint: '질문 카드 오른쪽 아래, "계속" 옆의 "Skip" 글자예요.',
      after: (p) => p.getByRole('textbox', { name: '여러분만의 답변을 입력하세요' }).waitFor({ timeout: 90000 }),
      settleMs: 1200,
    });

    s = step(rec, '1-1-05');
    await typed(s, page, (p) => p.getByRole('textbox', { name: '여러분만의 답변을 입력하세요' }), readCtx().sharepointUrl ?? SITE_URL_EXPECTED, {
      value: SITE_URL_EXPECTED,
      label: '사이트 주소 입력칸',
      hint: '질문 카드 안의 "여러분만의 답변을 입력하세요" 칸이에요.',
      match: 'normalized',
      typeDelay: 8,
    });
    await s.click((p) => p.getByRole('button', { name: 'Submit', exact: true }), {
      label: 'Submit 버튼',
      hint: '질문 카드 오른쪽 아래의 파란 "Submit" 버튼이에요.',
      wait: { label: '에이전트와 기술을 만드는 중…', afterMs: 4000, ms: 8000, until: untilBuilt },
      settleMs: 3000,
    });

    s = step(rec, '1-1-06');
    await s.click((p) => p.getByRole('button', { name: OPEN_BTN }).first(), {
      label: '에이전트 열기 아이콘',
      hint: '대화창 가운데 에이전트 카드 오른쪽 끝의 네모 화살표(열기) 아이콘이에요.',
      after: async (p) => {
        await editorReady(p).waitFor({ timeout: 120000 });
        saveCtx({ agentUrl: p.url() });
        await sleep(3500);
      },
      settleMs: 2000,
    });

    /* 1-1-07 ~ 1-1-13: 편집 화면 둘러보기 */
    s = step(rec, '1-1-07');
    const modelBtn = (p) => p.getByRole('button', { name: /^모델:/ });
    await s.click(modelBtn, { label: '모델 선택 단추', hint: '오른쪽 패널 맨 위, 현재 모델 이름이 적힌 단추예요.', settleMs: 1600 });
    await s.click(modelBtn, {
      label: '모델 목록 닫기',
      hint: '같은 모델 단추를 다시 누르면 목록이 닫혀요. 모델은 바꾸지 않아도 돼요.',
      perform: async (loc, p) => {
        await loc.click({ timeout: 5000 }).catch(() => {});
        await sleep(900);
        if (await p.getByText('More models', { exact: true }).count()) await p.keyboard.press('Escape');
      },
      settleMs: 1200,
    });

    s = step(rec, '1-1-08');
    await s.click(chipUnder('기술', 'skill'), { label: '기술 이름', hint: '오른쪽 패널 "기술" 아래, 책갈피 모양 아이콘이 붙은 이름이에요.', settleMs: 2500 });
    await s.click(dlgBtn('취소', { exact: true }), { label: '취소 버튼', hint: '기술 창 오른쪽 아래의 "취소"예요.', settleMs: 1500 });

    s = step(rec, '1-1-09');
    await s.click((p) => p.getByRole('button', { name: '도구 추가' }), { label: '도구 추가 단추', hint: '오른쪽 패널 "도구" 제목 줄 오른쪽 끝의 + 아이콘이에요.', settleMs: 2800 });
    await s.click(tabBtn('MCP'), { label: 'MCP 탭', hint: '도구 창 위쪽 탭 줄의 두 번째 "MCP"예요.', settleMs: 2800 });
    {
      const region = await s.scrollArea(TOOL_SCROLL, { range: [0, 1000], inset: 'auto' });
      await s.scroll(region, {
        reveal: (p) => p.getByRole('button', { name: /^Dynamics 365 Sales MCP Server/ }),
        label: '아래쪽 MCP 도구',
        hint: '목록 안에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. "Dynamics 365 Sales MCP Server" 도구가 보이면 돼요.',
        after: () => region.setTop(0),
        settleMs: 900,
      });
    }

    s = step(rec, '1-1-10');
    await s.click(tabBtn('커넥터'), { label: '커넥터 탭', hint: '도구 창 탭 줄의 세 번째 "커넥터"예요.', settleMs: 3000 });
    {
      const region = await s.scrollArea(TOOL_SCROLL, { range: [0, 1000], inset: 'auto' });
      await s.scroll(region, {
        reveal: (p) => p.getByRole('button', { name: /^Azure AD Identity and Access/ }),
        label: '아래쪽 커넥터',
        hint: '목록 안에서 마우스 휠을 아래로 굴려요. "Azure AD Identity and Access" 커넥터가 보이면 돼요.',
        after: () => region.setTop(0),
        settleMs: 900,
      });
    }
    await s.click(tabBtn('워크플로'), { label: '워크플로 탭', hint: '도구 창 탭 줄의 맨 오른쪽 "워크플로"예요.', settleMs: 2500 });
    await s.click(dlgBtn('닫기', { exact: true }), { label: '창 닫기(X)', hint: '도구 창 오른쪽 위의 X 아이콘이에요.', settleMs: 1800 });

    s = step(rec, '1-1-11');
    await s.click(chipUnder('지식', 'knowledge'), { label: '지식 이름', hint: '오른쪽 패널 "지식" 아래, SharePoint 아이콘이 붙은 이름이에요.', settleMs: 2800 });
    await s.click(dlgBtn('취소', { exact: true }), { label: '취소 버튼', hint: '지식 창 오른쪽 아래의 "취소"예요.', settleMs: 1500 });

    s = step(rec, '1-1-12');
    if (live(s)) rec.privacyExtra = CONNECTED_PRIVACY;
    await s.click((p) => p.getByRole('button', { name: '다중 에이전트 추가' }), {
      label: '연결된 에이전트 추가 단추',
      hint: '오른쪽 패널 "연결된 에이전트" 제목 줄 오른쪽 끝의 + 아이콘이에요.',
      settleMs: 3500,
      popup: POPUP_CONNECTED,
    });
    await s.click((p) => dlg(p).getByRole('button', { name: HELPER_AGENT }).first(), {
      label: '제품 인텔리전스 에이전트',
      hint: '목록의 첫 번째 카드, "제품 인텔리전스 에이전트"예요. 흐린 카드는 다른 에이전트라 누르지 않아요.',
      settleMs: 2500,
    });
    // 이전 캡처·점검이 만든 다른 에이전트 카드(가운데 줄)는 DOM 선택자로 다 못 가려서 BEFORE 프레임에서 픽셀로 가려요
    await blurShots(rec, [s.data.actions.at(-1).img], BLUR_CONNECTED_ROW);
    await typed(s, page, (p) => dlg(p).getByRole('textbox').first(), CONNECTED_DESC, {
      label: '연결된 에이전트 설명 칸',
      hint: '창 위쪽의 "이 연결된 에이전트 설명" 칸이에요. 필수 항목이라 비워 두면 연결할 수 없어요.',
      match: 'normalized',
      typeDelay: 25,
    });
    await s.click(dlgBtn('연결', { exact: true }), {
      label: '연결 버튼',
      hint: '창 오른쪽 아래의 "연결" 버튼이에요. 설명을 입력하면 파랗게 켜져요.',
      after: async (p) => {
        await p.getByRole('button', { name: HELPER_AGENT }).first().waitFor({ timeout: 60000 }).catch(() => {});
        await sleep(1500);
      },
      settleMs: 2500,
    });
    if (live(s)) rec.privacyExtra = STUDIO_PRIVACY;

    s = step(rec, '1-1-13');
    await s.click((p) => p.getByRole('switch').first(), { label: '메모리 스위치', hint: '오른쪽 패널 맨 아래 "메모리" 제목 줄 오른쪽 끝의 스위치예요.', settleMs: 2200 });

    /* 1-1-14 ~ 1-1-16: 미리 보기에서 테스트 */
    s = step(rec, '1-1-14');
    await s.click((p) => p.getByRole('tab', { name: '미리 보기' }).or(p.getByRole('button', { name: '미리 보기', exact: true })).first(), {
      label: '미리 보기 탭',
      hint: '화면 위쪽 가운데 "빌드 | 미리 보기 | 평가 | 모니터" 탭 줄의 두 번째예요.',
      after: async (p) => {
        await p.getByRole('textbox', { name: /채팅 메시지 입력/ }).first().waitFor({ timeout: 90000 });
        await sleep(3500);
      },
      settleMs: 1500,
    });

    const chatBox = (p) => p.getByRole('textbox', { name: /채팅 메시지 입력/ }).first();
    const sendBtn = (p) => p.getByRole('button', { name: '보내기', exact: true });
    s = step(rec, '1-1-15');
    if (live(s)) likeBase = await LIKE(page).count();
    await typed(s, page, chatBox, Q1, { label: '질문 입력창', hint: '화면 아래의 "메시지 …" 입력창이에요.', match: 'normalized', typeDelay: 30 });
    await s.click(sendBtn, {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 보내기 화살표예요.',
      wait: { label: '에이전트가 자료를 검색하고 답을 만드는 중…', afterMs: 3500, ms: 7000, until: untilAnswered },
      after: async (p) => {
        await chatToTop(p);
        await sleep(1200);
      },
      settleMs: 1500,
    });
    {
      const region = await s.scrollArea(CHAT_SCROLL, { inset: 'auto' });
      await s.scroll(region, {
        reveal: (p) => p.getByText('인용', { exact: true }).last(),
        label: '답변 맨 아래',
        hint: '대화 영역에서 마우스 휠을 아래로 굴려요. 답변이 끝나는 "인용" 줄이 보이면 돼요.',
        settleMs: 900,
      });
    }

    s = step(rec, '1-1-16');
    if (live(s)) likeBase = await LIKE(page).count();
    await typed(s, page, chatBox, Q2, { label: '질문 입력창', hint: '화면 아래의 "메시지 …" 입력창이에요.', match: 'normalized', typeDelay: 40 });
    await s.click(sendBtn, {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 보내기 화살표예요.',
      wait: { label: '에이전트가 답을 만드는 중…', afterMs: 3500, ms: 6000, until: untilAnswered },
      settleMs: 2500,
      popup: POPUP_SCOPE,
    });

    /* 1-1-17 ~ 1-1-19: 게시 */
    s = step(rec, '1-1-17');
    await s.click((p) => p.getByRole('tab', { name: '빌드' }).or(p.getByRole('button', { name: '빌드', exact: true })).first(), {
      label: '빌드 탭',
      hint: '화면 위쪽 가운데 "빌드 | 미리 보기 | 평가 | 모니터" 탭 줄의 맨 왼쪽이에요. 설정 화면으로 돌아가요.',
      settleMs: 2800,
    });
    await s.click((p) => p.getByRole('button', { name: '채널 추가' }).first(), { label: '채널 추가 단추', hint: '오른쪽 패널 "채널" 제목 줄 오른쪽 끝의 + 아이콘이에요.', settleMs: 2800 });
    await s.click((p) => p.getByText('Teams + Microsoft 365', { exact: true }).first(), {
      label: 'Teams + Microsoft 365',
      hint: '채널 창 왼쪽 위의 첫 번째 카드예요.',
      settleMs: 2800,
    });
    await s.click((p) => p.getByRole('button', { name: '채널 추가', exact: true }).last(), {
      label: '채널 추가 버튼',
      hint: '창 오른쪽 아래의 파란 "채널 추가" 버튼이에요. "사용 가능 위치"는 기본값 그대로 둬요.',
      after: async (p) => {
        await p.getByText('Teams + Microsoft 365', { exact: true }).first().waitFor({ timeout: 60000 }).catch(() => {});
        await sleep(3500);
      },
      settleMs: 1500,
    });

    s = step(rec, '1-1-18');
    await s.click((p) => p.getByRole('button', { name: '게시', exact: true }).first(), { label: '게시 버튼', hint: '화면 오른쪽 위의 파란 "게시" 버튼이에요.', settleMs: 3000 });
    await s.click(dlgBtn('에이전트 게시'), {
      label: '에이전트 게시 버튼',
      hint: '게시 창 오른쪽 아래의 파란 "에이전트 게시" 버튼이에요.',
      wait: {
        label: '에이전트를 게시하는 중…',
        afterMs: 5000,
        ms: 8000,
        until: (p) => p.getByText('성공적으로 게시', { exact: false }).first().waitFor({ timeout: 6 * 60 * 1000 }),
      },
      settleMs: 2500,
    });

    s = step(rec, '1-1-19');
    const teamsLink = (p) => p.getByRole('link', { name: /Teams \+ Microsoft 365에서 보기/ });
    await s.click(teamsLink, {
      label: 'Teams + Microsoft 365에서 보기',
      hint: '완료 창 가운데 오른쪽의 파란 링크예요.',
      popup: POPUP_TEAMS,
      perform: async (loc, p) => {
        const href = (await loc.getAttribute('href')) ?? '';
        const titleId = new URL(href).searchParams.get('titleId');
        if (!titleId) throw new Error('Teams 링크에서 titleId 를 찾지 못했어요.');
        saveCtx({ teamsTitleId: titleId });
        rec.privacyExtra = TEAMS_PRIVACY;
        await openTeamsApp(p, titleId);
      },
      settleMs: 1500,
    });

    /* 1-1-20 ~ 1-1-21: Teams */
    s = step(rec, '1-1-20');
    if (live(s)) rec.privacyExtra = TEAMS_PRIVACY;
    await s.click(teamsInstall, {
      label: '추가 버튼',
      hint: '에이전트 소개 창 위쪽, 이름 아래의 파란 "추가" 버튼이에요.',
      wait: { label: 'Teams 에 에이전트를 추가하는 중…', afterMs: 700, ms: 4000, until: (p) => teamsOpen(p).waitFor({ timeout: 120000 }) },
      settleMs: 2000,
    });
    // 소개 창 뒤에 보이는 이전 채팅(다른 에이전트와의 대화)은 창 바깥만 픽셀로 가려요
    {
      const a = s.data.actions.at(-1);
      await blurShots(rec, [a.img, a.wait?.img].filter(Boolean), around(TEAMS_DIALOG_APP, TEAMS_PANE));
    }
    await s.click(teamsOpen, {
      label: '열기 버튼',
      hint: '추가가 끝나면 나타나는 "열기" 버튼이에요.',
      after: async (p) => {
        await TEAMS_TEXTBOX(p).waitFor({ timeout: 120000 });
        // 방금 게시한 에이전트는 Teams 에서 답할 준비가 되는 데 몇 분 걸려요(바로 물으면 답이 오지 않았어요). 화면 변화 없이 기다려요
        await sleep(170000);
      },
      settleMs: 1500,
    });
    await blurShots(rec, [s.data.actions.at(-1).img], around(TEAMS_DIALOG_ADDED, TEAMS_PANE));

    s = step(rec, '1-1-21');
    if (live(s)) teamsBase = await page.evaluate(() => document.body.innerText.length);
    await typed(s, page, TEAMS_TEXTBOX, Q1, { label: '메시지 입력칸', hint: '채팅 화면 아래의 "메시지를 입력하세요." 칸이에요.', match: 'normalized', typeDelay: 30 });
    await s.click((p) => p.locator('[data-tid="newMessageCommands-send"], button[aria-label="보내기"], button[aria-label="Send"]').first(), {
      label: '보내기 버튼',
      hint: '입력칸 맨 오른쪽의 종이비행기 아이콘이에요.',
      wait: { label: '에이전트가 답을 만드는 중…', afterMs: 3500, ms: 6000, until: untilTeamsAnswered },
      settleMs: 2500,
    });

    /* 1-1-22: 답 읽기 — 답이 한 화면보다 길어서 채팅 창을 스크롤해요. 맨 아래의 좋아요/싫어요 줄이 보이면 끝까지 읽은 거예요 */
    s = step(rec, '1-1-22');
    {
      const region = await s.scrollArea('body', { inset: 'auto' });
      const q = await region.contentRect(page.getByText(Q1, { exact: true }).last());
      const [, , , boxH] = region.result.box;
      region.result.startAt = Math.max(0, Math.min(q[1] - 24, region.result.contentHeight - boxH));
      await s.scroll(region, {
        reveal: (p) => p.getByRole('button', { name: '좋아요' }).last(),
        label: '답변 맨 아래',
        hint: '채팅 화면에서 마우스 휠을 아래로 굴려요. 답변 아래에 좋아요·싫어요 단추가 보이면 끝까지 본 거예요.',
        settleMs: 900,
      });
    }
    await sleep(500);
  },
};
