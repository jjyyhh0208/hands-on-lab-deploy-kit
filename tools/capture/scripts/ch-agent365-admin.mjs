// 챌린지 9 — "관리자 센터에서 에이전트 승인하고 살펴보기" 캡처 스크립트: 실제 Microsoft 365 관리 센터(에이전트 = Agent 365) → 승인 요청 검토 → 스토어에 게시 → 레지스트리 → 제3자 에이전트·차단 창 → 에이전트 지도
//   node capture.mjs run ch-agent365-admin [--resume | --redo 1-1-20..1-1-26]
//   node capture.mjs finalize ch-agent365-admin
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch9  HOL_CDP_PORT=9560
// 이미지 이름을 바꿔 찍어요(브라우저 캐시 때문에): HOL_FRAME_TAG=ko  → shots/1-1-ko001.png …  (같은 실행의 모든 파트·--redo 에 같은 값을 써요)
// 파트로 나눠 찍을 수 있어요: HOL_A365_PARTS=A(메뉴→요청 상세) B(스토어에 게시 마법사 — 실제로 게시해요, 되돌릴 수 없음) C(레지스트리·제3자·차단 창) D(에이전트 지도).
// 테넌트 준비: Agent Builder 로 "[에이전트365] 휴가 문의 도우미" 에이전트를 만들어 '조직 카탈로그에 제출'해 요청 탭에 승인 대기 건이 있어야 해요(파트 B 를 한 번 돌리면 그 요청은 게시돼 사라져요).
// 한국어 화면: 관리자 센터는 로그인한 계정의 'preferredLanguage'(Entra 사용자 속성)를 따라요. ko-KR 로 바꾸고 새로 로그인하면 한국어로 나와요(README 참고).
// 환경 값(조직 계정 감지용 corpPattern)은 레포에 두지 않고 out/ch-agent365-admin/ctx.json 에 둬요(.gitignore 대상).
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { challengeMeta, sleep } from './_ch-common.mjs';

const LAB = 'ch-agent365-admin';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});

const AGENT = '[에이전트365] 휴가 문의 도우미';
const AGENT2 = '모노 헬스밴드 고객 상담';
const GROUP_QUERY = 'Operations';
const GROUP_NAME = 'Operations Department';
const POLICY_NAME = '에이전트용 기본 정책 템플릿';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 관리자 센터에서 에이전트 승인하고 살펴보기',
    subtitle: 'IT 관리자가 Agent 365 에서 에이전트 승인 요청을 검토해 게시하고, 레지스트리에서 거르고, 에이전트 지도로 살펴봐요',
    thumbnailFromStep: '1-1-05',
    points: 150,
    estMinutes: 10,
    order: 9,
    category: 'studio-agent365',
    tags: ['Agent 365', '관리자', '에이전트 승인', '에이전트 지도'],
    summary: 'IT 관리자가 되어 에이전트 승인 요청을 검토해 한 부서에 게시하고, 레지스트리에서 제3자 에이전트를 거르고, 차단 창과 에이전트 지도를 살펴봐요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(회사 안 휴가 문의 도우미 에이전트)는 가상이에요. 데모 테넌트에서 Agent Builder 로 "[에이전트365] 휴가 문의 도우미" 를 직접 만들어 조직 카탈로그에 제출해 두고, 관리자 센터에서 그 요청을 실제로 검토·게시한 화면이에요. 게시 대상은 이 테넌트 안의 연습용 그룹(Operations Department)뿐이에요.',
          '관리자 센터 화면은 한국어로 찍었어요. 단, 제품이 아직 번역하지 않은 이름(왼쪽 메뉴의 "Agent map", 지도 카드의 "View details"·"View connections", 일부 정책 이름 등)은 실제 화면 그대로 영어로 남아 있어요. 목록의 에이전트 이름·게시자 이름은 이 테넌트에 실제로 있는 것이에요.',
          '참고 데모와 다른 점: ① 이 테넌트에는 Agent 365 사용 권한(체험)이 없어서 "위험한 에이전트" 카드·보안 탭·위험 열이 자물쇠로 잠겨 있거나 0이에요. 그래서 데모의 "위험 에이전트 → 보안 탭 → 차단" 흐름은 "제3자 에이전트 상세 → 차단 창을 열어 보기만 하고 취소"로 바꿨고, 위험·소유자 없음·미관리 카드를 누르는 스텝은 뺐어요(데이터를 꾸며 넣지 않았어요). ② 게시 마법사의 둘째 단계 이름은 "보안 정책"이고 템플릿 선택지는 1개, 권한 검토 단계는 "필요한 권한 없음"으로 나와요. ③ 방금 게시한 에이전트는 사용 기록이 없어서 "연결 보기"가 "활동을 찾을 수 없습니다"로 비어 있어요. 이 테넌트의 에이전트는 목록의 활성 사용자·총 세션 수가 모두 0이라서, 연결선이 실제로 그려지는 Copilot Studio 에이전트("모노 헬스밴드 고객 상담": SharePoint 도구 1개, 사용자 1명)의 연결 보기를 마지막 결과 화면으로 썼어요(읽기만 했고 바꾸지 않았어요).',
          '차단 창은 열기만 하고 "취소"로 닫아서 어떤 에이전트도 실제로 차단하지 않았어요. 다른 사람이 만든 승인 요청("별빛 온보딩 도우미")은 읽기만 했고 게시·반려하지 않았어요.',
          '이 테넌트의 데모 사용자 이름·그룹 이름·에이전트 이름은 가리지 않고 그대로 보여요(테넌트 밖의 실제 조직 계정이 화면에 나오면 캡처를 멈추도록 했어요). 합성(편집)한 화면은 없어요.',
        ],
      },
    },
  });

// ---- 화면 도우미 ----
const panel = (p) => p.getByRole('dialog').last();
// 가리는 것 없음: Microsoft 365 데모 테넌트 데이터는 그대로 보여요. 조직 계정(진짜 신원)이 DOM 에 나타나면 guardIdentity 가 캡처를 멈춰요.
const PRIVACY = {};
const guardIdentity = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) throw new Error('ctx.json 에 corpPattern(조직 계정 이름·메일 정규식)이 필요해요. 데모 사용자는 가리지 않으니 조직 계정 감지가 유일한 안전장치예요.');
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};

// 메뉴·목록·탭 줄 전체를 박스로: 글자(span)만 재면 줄보다 좁고 한쪽으로 치우쳐요
const ROW_ROLES = ['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'tab', 'treeitem', 'radio'];
const rowBox = async (loc, rect) => {
  const r = await loc.evaluate((el, roles) => {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      const role = n.getAttribute('role');
      if (roles.includes(role) || n.tagName === 'BUTTON' || n.tagName === 'A') {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    return null;
  }, ROW_ROLES);
  return r ?? rect;
};
// 라디오 단추(1-1-11, 1-1-13)의 박스는 고정 좌표로 줘요(1600x1000 화면 기준, 눈에 보이는 동그라미+글자만).
// 입력 요소(input)·label 의 상자는 그룹 전체만큼 넓어서 DOM 으로 재면 박스가 줄 전체로 커져요.
const RADIO_BOX = { specific: [779, 549, 132, 24], none: [779, 767, 62, 24] };

// 파트 분할 실행 도우미
const PARTS = (process.env.HOL_A365_PARTS ?? 'ABCD').toUpperCase();
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

const POPUP_REQUESTS = {
  title: '레지스트리와 요청은 뭐가 달라요?',
  lead: '같은 화면의 두 탭이지만 담고 있는 것이 달라요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'layers', title: '레지스트리', text: '회사 안에서 쓰이는 모든 에이전트를 모아 둔 목록이에요.' },
        { icon: 'upload', title: '요청', text: '사람들이 올린 에이전트 중 관리자 승인을 기다리는 것만 모여 있어요.' },
        { icon: 'check-circle', title: '승인하면', text: '요청에서 빠지고, 고른 사람들이 스토어에서 설치할 수 있어요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_STORE = {
  title: '스토어에 게시하면 어떻게 돼요?',
  lead: '관리자가 허락해야 회사 사람들이 그 에이전트를 쓸 수 있어요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'upload', title: '요청이 들어와요', text: '만든 사람이 승인을 요청해요' },
        { icon: 'shield', title: '관리자가 확인해요', text: '데이터·도구·권한을 살펴봐요' },
        { icon: 'users', title: '대상에게 열려요', text: '고른 사람만 설치해서 써요' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_POLICY = {
  title: '보안 정책 템플릿이 뭐예요?',
  lead: '에이전트에 한꺼번에 적용하는 보안 규칙 묶음이에요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'shield', title: '규칙을 묶어 둬요', text: '접근 조건, 접근 권한 같은 규칙을 미리 짜 둔 틀이에요.' },
        { icon: 'check-circle', title: '모든 에이전트에 똑같이', text: '게시할 때마다 같은 틀을 골라 쓰면 기준이 흔들리지 않아요.' },
        { icon: 'info', title: '이 환경에는 1개뿐이에요', text: '선택지가 하나라서 그대로 고르고 넘어가요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_BLOCK = {
  title: '에이전트를 차단하면 어떻게 돼요?',
  lead: '문제가 있을 때 관리자가 바로 막을 수 있는 가장 강한 조치예요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'lock', title: '사용할 수 없어요', text: '사람들이 그 에이전트를 새로 설치하거나 쓸 수 없게 돼요.' },
        { icon: 'x', title: '이미 설치한 것도 사라져요', text: '이미 설치한 사람의 에이전트도 함께 제거돼요.' },
        { icon: 'hand', title: '이번에는 열어만 봐요', text: '실습에서는 아무것도 막지 않고, 창이 어떻게 생겼는지만 보고 취소해요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '에이전트 메뉴 열기',
    url: 'admin.cloud.microsoft/#/homepage',
    body: [
      { t: 'p', html: '<b>Microsoft 365 관리 센터</b> 홈이에요. 회사 안의 AI 에이전트를 한곳에서 관리하는 <b>Agent 365</b>가 이 안에 있어요. 먼저 왼쪽 메뉴의 <b>에이전트</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: 'IT 관리자가 되어 실습해요. 화면의 이름은 실제 관리 센터에 나오는 그대로 적었어요.' },
    ],
  },
  '1-1-02': {
    title: '개요 화면 열기',
    url: 'admin.cloud.microsoft/#/homepage',
    body: [
      { t: 'p', html: '<b>에이전트</b> 아래로 메뉴가 펼쳐졌어요. 맨 위의 <b>개요</b>를 눌러서 회사의 에이전트가 지금 어떤지 한눈에 봐요.' },
    ],
  },
  '1-1-03': {
    title: '개요에서 할 일 확인하고 전체 목록으로',
    url: 'admin.cloud.microsoft/#/agents/overview',
    body: [
      { t: 'p', html: '<b>Agent 365 개요</b>예요. 위쪽에는 전체 에이전트 수와 쓰는 사람 수가 있고, 아래 <b>추천 작업</b>에는 <b>에이전트에 대한 보류 중인 요청</b>이 보여요. 지금 요청이 들어와 있어요.' },
      { t: 'p', html: '요청을 처리하러 왼쪽 메뉴의 <b>모든 에이전트</b>를 눌러요.' },
    ],
  },
  '1-1-04': {
    title: '요청 탭 열기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '<b>모든 에이전트</b> 화면이에요. 지금은 <b>레지스트리</b> 탭이고, 회사의 모든 에이전트가 목록으로 나와 있어요. 승인 대기 중인 것만 보려고 <b>요청</b> 탭을 눌러요.' },
      { t: 'note', tone: 'info', html: '탭을 누르면 레지스트리와 요청이 어떻게 다른지 설명이 나와요.' },
    ],
    actions: [{ popup: POPUP_REQUESTS }],
  },
  '1-1-05': {
    title: '승인 요청 열어 보기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '승인을 기다리는 에이전트가 <b>보류 중인 검토</b>로 보여요. 인사팀이 올린 <b>휴가 문의 도우미</b>예요. 게시하기 전에 어떤 에이전트인지 살펴보려고 이름을 눌러요.' },
      { t: 'note', tone: 'info', html: '목록에 다른 사람이 올린 요청이 함께 있을 수 있어요. 이름 앞에 <b>[에이전트365]</b>가 붙은 줄만 눌러요.' },
    ],
  },
  '1-1-06': {
    title: '에이전트 정보 보기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '오른쪽에 에이전트 상세 창이 열렸어요. 위쪽 탭 줄에서 <b>세부 정보</b>를 눌러요. 누가 만들었는지, 어디서 쓰는지, 소유자가 누구인지가 나와요.' },
    ],
  },
  '1-1-07': {
    title: '데이터와 도구 보기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '<b>데이터 및 도구</b> 탭을 눌러요. 이 에이전트가 <b>어떤 자료를 읽을 수 있고</b>, <b>어떤 일을 할 수 있는지</b>가 나와요. 게시하기 전에 꼭 확인할 부분이에요.' },
    ],
  },
  '1-1-08': {
    title: '권한 확인하기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '<b>사용 권한</b> 탭을 눌러요. 에이전트가 따로 받은 접근 권한이 있는지 보여 줘요. 이 에이전트는 별도 권한이 없어요.' },
      { t: 'note', tone: 'info', html: '옆의 <b>보안</b> 탭에 자물쇠가 있어요. Agent 365 사용 권한이 있어야 열려서, 이 환경에서는 건너뛰어요.' },
    ],
  },
  '1-1-09': {
    title: '상세 창 닫기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '자료와 도구, 권한을 모두 확인했어요. 문제가 없으니 게시할 차례예요. 오른쪽 위의 <b>X</b>를 눌러 상세 창을 닫아요.' },
    ],
  },
  '1-1-10': {
    title: '스토어에 게시 시작하기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '요청 줄에서 이름 오른쪽의 <b>점 세 개(⋯)</b>를 누르면 메뉴가 열려요. 거기서 <b>Microsoft Store에 게시</b>를 골라요. 바로 아래 <b>제출 거부</b>는 누르지 않아요.' },
      { t: 'note', tone: 'info', html: '메뉴에서 고르면 게시가 어떤 순서로 이뤄지는지 설명이 나와요.' },
    ],
    actions: [null, { popup: POPUP_STORE }],
  },
  '1-1-11': {
    title: '누가 설치할 수 있게 할까요',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '게시 마법사가 열렸어요. 먼저 <b>누가 이 에이전트를 설치할 수 있는지</b> 정해요. 처음에는 시험 삼아 한 부서에만 열어 볼 거라서 <b>특정 사용자/그룹</b>을 눌러요.' },
      { t: 'note', tone: 'tip', html: '<b>모든 사용자</b>로 한 번에 다 열 수도 있지만, 새 에이전트는 작은 범위에서 먼저 써 보는 게 안전해요.' },
    ],
  },
  '1-1-12': {
    title: '부서 찾아서 고르기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '아래 입력칸을 누르면 회사의 그룹 목록이 나와요. 아래 글자를 <b>직접 입력</b>해서 목록을 좁히고, 나타난 <b>Operations Department</b>를 눌러요.' },
      { t: 'copy', label: '입력할 글자', text: GROUP_QUERY },
    ],
  },
  '1-1-13': {
    title: '미리 설치는 하지 않기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '선택한 부서가 <b>추가 대상</b>에 올라갔어요. 아래쪽 <b>미리 설치할 사용자</b> 칸에서는 <b>없음</b>을 눌러요. 사람들이 필요할 때 직접 설치하게 해요.' },
    ],
  },
  '1-1-14': {
    title: '보안 정책 단계로 넘어가기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '대상 정하기를 마쳤어요. 오른쪽 아래의 <b>다음</b>을 눌러요.' },
    ],
  },
  '1-1-15': {
    title: '보안 정책 템플릿 고르기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '<b>템플릿</b> 상자를 눌러 목록을 열고, <b>에이전트용 기본 정책 템플릿</b>을 골라요. 에이전트에 적용할 보안 규칙 묶음이에요.' },
      { t: 'note', tone: 'info', html: '상자를 누르면 보안 정책 템플릿이 무엇인지 설명이 나와요.' },
    ],
    actions: [{ popup: POPUP_POLICY }, null],
  },
  '1-1-16': {
    title: '권한 단계로 넘어가기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '정책 템플릿을 골랐어요. 아래로 내려 보면 <b>Custom</b>(맞춤) 정책은 이 계정의 역할로는 적용할 수 없다고 나와요. 그대로 <b>다음</b>을 눌러요.' },
    ],
  },
  '1-1-17': {
    title: '권한 검토하고 마지막 확인으로',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '<b>권한 검토</b> 단계예요. 이 에이전트는 <b>특별한 권한이 필요 없다</b>고 나와요. 확인했으니 <b>다음</b>을 눌러요.' },
    ],
  },
  '1-1-18': {
    title: '내용을 확인하고 게시하기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '<b>검토 및 완료</b> 화면이에요. 에이전트 이름, 게시 대상(<b>Operations Department</b>), 배포 대상(<b>없음</b>), 정책 템플릿이 모두 맞는지 확인하고 <b>게시</b>를 눌러요.' },
    ],
  },
  '1-1-19': {
    title: '게시 마치기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '게시가 끝났어요! 단계마다 초록 체크가 붙고, 게시 결과가 요약돼 있어요. <b>완료</b>를 눌러 마법사를 닫아요.' },
    ],
  },
  '1-1-20': {
    title: '레지스트리로 돌아가기',
    url: 'admin.cloud.microsoft/#/agents/all/requested',
    body: [
      { t: 'p', html: '승인한 요청이 목록에서 빠졌어요. 이번에는 회사 전체 에이전트 중 <b>밖에서 들어온 에이전트</b>를 살펴볼 차례예요. <b>레지스트리</b> 탭을 눌러요.' },
    ],
  },
  '1-1-21': {
    title: '게시자 유형으로 거르기 ①',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '레지스트리에는 에이전트가 400개 넘게 있어요. 목록 위의 <b>상태 · 게시자 유형 · 플랫폼 · 채널</b> 단추로 거를 수 있어요. 누가 만든 에이전트인지 거르려고 <b>게시자 유형</b>을 눌러요.' },
    ],
  },
  '1-1-22': {
    title: '게시자 유형으로 거르기 ②',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '목록에서 <b>제3자</b>를 눌러요. 우리 회사나 Microsoft 가 아니라 <b>다른 회사가 만든 에이전트</b>만 남아요.' },
      { t: 'note', tone: 'info', html: '위쪽에 <b>게시자 유형: 제3자</b> 필터 알약이 생기고 개수가 줄어드는 것을 확인해요.' },
    ],
  },
  '1-1-23': {
    title: '제3자 에이전트 열어 보기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '다른 회사가 만든 에이전트만 남았어요. 상태, 사용자 수, 마지막 수정일을 한눈에 볼 수 있어요. 맨 위 줄의 에이전트 <b>이름</b>을 눌러 상세 창을 열어요.' },
      { t: 'note', tone: 'info', html: '목록은 그날 등록된 순서로 나와서 맨 위 에이전트 이름은 달라질 수 있어요. 맨 위 줄이면 돼요.' },
    ],
  },
  '1-1-24': {
    title: '차단 창 열어 보기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '상세 창 위쪽에 <b>설치</b>와 <b>차단</b> 단추가 있어요. 문제가 있는 에이전트를 바로 막을 때 쓰는 <b>차단</b>을 눌러 창이 어떻게 생겼는지만 봐요.' },
      { t: 'note', tone: 'warn', html: '실제로 막지 않아요. 창이 열리면 설명이 나오고, 바로 <b>취소</b>해요.' },
    ],
    actions: [{ popup: POPUP_BLOCK }],
  },
  '1-1-25': {
    title: '차단하지 않고 닫기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '<b>에이전트 차단</b> 창이에요. 상자를 체크하고 이유를 고르면 그 에이전트가 막혀요. 지금은 아무것도 체크하지 않고 <b>취소</b>를 눌러 닫아요.' },
    ],
  },
  '1-1-26': {
    title: '상세 창 닫기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '오른쪽 위의 <b>X</b>를 눌러 에이전트 상세 창을 닫아요. 이제 에이전트들이 서로 어떻게 이어져 있는지 지도로 볼 거예요.' },
    ],
  },
  '1-1-27': {
    title: '에이전트 지도 열기',
    url: 'admin.cloud.microsoft/#/agents/all',
    body: [
      { t: 'p', html: '목록만으로는 에이전트들의 관계를 보기 어려워요. 왼쪽 메뉴의 <b>Agent map</b>(에이전트 지도)을 눌러요.' },
      { t: 'note', tone: 'info', html: '이 메뉴 이름은 제품에서 아직 번역되지 않아 영어로 나와요.' },
    ],
  },
  '1-1-28': {
    title: '모두 펼치기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '에이전트 지도는 에이전트를 <b>만든 플랫폼별로 묶어서</b> 원으로 보여 줘요. 지금은 원 안이 접혀 있어요. 오른쪽 위 도구 줄의 <b>모두 확장</b>을 눌러 모든 에이전트를 한 번에 펼쳐요.' },
      { t: 'note', tone: 'info', html: '원의 크기와 위치는 열 때마다 조금씩 달라질 수 있어요.' },
    ],
  },
  '1-1-29': {
    title: '화면에 맞추기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '펼치니 지도가 화면보다 커졌어요. 도구 줄의 <b>보기에 맞추기</b>를 눌러 전체가 한 화면에 들어오게 해요.' },
    ],
  },
  '1-1-30': {
    title: '에이전트 하나 골라 보기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '작은 네모 하나가 에이전트 하나예요. 보라색 원(<b>Microsoft 365 Copilot의 에이전트 작성기</b>) 안에서 방금 게시한 <b>[에이전트365] 휴가 문의 도우미</b>를 눌러요. 사용자 수·대화 수·오류 수가 담긴 카드가 떠요.' },
      { t: 'note', tone: 'tip', html: '네모가 작아서 헷갈리면 힌트를 눌러 위치를 확인해요. 눌렀을 때 카드 위쪽 이름이 <b>[에이전트365]</b> 인지 보면 돼요.' },
    ],
  },
  '1-1-31': {
    title: '자세히 보기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '카드 아래의 <b>View details</b>(자세히 보기)를 눌러요. 지도를 떠나지 않고도 레지스트리에서 본 것과 같은 상세 창을 열어 볼 수 있어요.' },
      { t: 'note', tone: 'info', html: '카드의 두 단추 이름은 제품에서 아직 번역되지 않아 영어로 나와요.' },
    ],
  },
  '1-1-32': {
    title: '상세 창 닫기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '레지스트리에서 본 것과 같은 상세 창이 열렸어요. 이름, 게시자, 소유자와 함께 에이전트의 현재 상태가 나와요. 오른쪽 위의 <b>X</b>를 눌러 닫아요.' },
      { t: 'note', tone: 'info', html: '상세 창을 닫으면 지도 위의 카드도 함께 닫혀요.' },
    ],
  },
  '1-1-33': {
    title: '지도를 다시 한눈에 맞추기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '상세 창을 닫으니 지도가 방금 본 에이전트 쪽으로 확대돼 있어서 다른 원(플랫폼)이 화면 밖에 있어요. 이번에는 에이전트의 연결을 볼 거예요. 그런데 방금 게시한 <b>[에이전트365] 휴가 문의 도우미</b>는 아직 쓰는 사람이 없어서 연결 지도가 비어 있어요. 그래서 연결이 이어져 있는 다른 에이전트를 골라 볼게요.' },
      { t: 'p', html: '먼저 도구 줄의 <b>보기에 맞추기</b>를 눌러 전체 지도가 보이게 해요.' },
    ],
  },
  '1-1-34': {
    title: '연결이 있는 에이전트 고르기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '전체 지도가 다시 보여요. 주황색 원 <b>Copilot Studio</b> 안에서 <b>모노 헬스밴드 고객 상담</b> 네모를 눌러요. 도구와 사용자가 이어져 있는 에이전트예요.' },
      { t: 'note', tone: 'tip', html: '네모가 작아서 헷갈리면 힌트를 눌러 위치를 확인해요. 눌렀을 때 카드 위쪽 이름이 <b>모노 헬스밴드 고객 상담</b>인지 보면 돼요.' },
    ],
  },
  '1-1-35': {
    title: '연결 보기 누르기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '카드 아래의 <b>View connections</b>(연결 보기)를 눌러요. 이 에이전트가 어떤 도구·사용자와 이어져 있는지 선으로 그려 주는 화면이 열려요.' },
      { t: 'note', tone: 'info', html: '카드의 두 단추 이름은 제품에서 아직 번역되지 않아 영어로 나와요.' },
    ],
  },
  '1-1-36': {
    title: '연결 지도를 한눈에 맞추기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '연결 지도가 열렸어요. 가운데 <b>모노 헬스밴드 고객 상담</b> 에이전트에서 선이 뻗어 나가요. 그런데 왼쪽 필터 창과 오른쪽 위 도구 줄에 일부가 가려져 있어요. 도구 줄의 <b>보기에 맞추기</b>를 눌러 전부 보이게 해요.' },
    ],
  },
  '1-1-37': {
    title: '연결 결과 읽고 닫기',
    url: 'admin.cloud.microsoft/#/agents/map',
    body: [
      { t: 'p', html: '가운데 에이전트에서 왼쪽 위로 <b>Tools 1</b>(SharePoint 도구 1개), 오른쪽 위로 <b>Users 1</b>(사용자 1명)이 선으로 이어져 있어요. 연결된 다른 에이전트(<b>에이전트 0</b>)는 없어요.' },
      { t: 'p', html: '방금 게시한 <b>[에이전트365] 휴가 문의 도우미</b>처럼 아직 쓰는 사람이 없으면 이 화면이 "활동을 찾을 수 없습니다"로 비어 있어요.' },
      { t: 'p', html: '다 읽었으면 위쪽 탭의 <b>X</b>를 눌러 닫아요.' },
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: 'Agent 365 에서 에이전트를 승인하고 관리해 봐요',
    lead: '회사 안의 AI 에이전트를 보고, 허락하고, 필요하면 막는 IT 관리자의 일을 따라 해요.',
    blocks: [
      {
        t: 'flow',
        title: '이번 챌린지의 흐름',
        items: [
          { icon: 'upload', title: '요청 검토', text: '승인을 기다리는 에이전트를 살펴봐요' },
          { icon: 'users', title: '스토어에 게시', text: '한 부서에만 먼저 열어 줘요' },
          { icon: 'layers', title: '레지스트리 거르기', text: '밖에서 온 에이전트만 모아 봐요' },
          { icon: 'lock', title: '차단 창 확인', text: '막는 창이 어떻게 생겼는지 봐요' },
          { icon: 'link', title: '지도로 살펴보기', text: '에이전트의 연결을 눈으로 확인해요' },
        ],
      },
      { t: 'p', html: '<b>AI 에이전트</b>는 사람 대신 일을 해 주는 AI 도우미예요. 직원들이 에이전트를 마음대로 늘리면 관리하기 어려워서, IT 관리자는 <b>Agent 365</b>에서 한곳에 모아 확인하고 허락해요. 인사팀이 올린 <b>휴가 문의 도우미</b> 승인 요청이 기다리고 있어요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

// 입력칸을 먼저 눌러 포커스를 둔 뒤 천천히 쳐요 (누르자마자 치면 앞 글자가 빠지는 일이 있어요)
const typed = async (s, page, target, text, o) => {
  if (live(s)) {
    const loc = (typeof target === 'function' ? await target(page) : page.locator(target)).first();
    await loc.click();
    await sleep(800);
  }
  return s.input(target, text, { ...o, noClick: true, preDelay: 300 });
};

/* ───────────── 대기 조건 ───────────── */
const waitVisible = (fn, timeout = 30000, extra = 800) => async (page) => {
  await fn(page).first().waitFor({ state: 'visible', timeout });
  await sleep(extra);
};
// 대상이 켜질 때까지(로딩 중에는 꺼져 있는 단추) 기다렸다가 돌려줘요
const enabled = (fn, timeout = 60000) => async (page) => {
  const loc = fn(page).first();
  await loc.waitFor({ state: 'visible', timeout });
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await loc.isEnabled().catch(() => false)) return loc;
    await sleep(500);
  }
  throw new Error('단추가 켜지지 않았어요(시간 초과).');
};
const gone = (fn, timeout = 20000) => async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (!(await fn(page).count())) return;
    await sleep(500);
  }
};

/* ───────────── 위치 (한국어 관리 센터) ───────────── */
const navAgents = (p) => p.locator('nav button').filter({ hasText: '에이전트' }).first();
const navLink = (key) => (p) => p.locator(`a[href="#/agents/${key}"]`).first();
const tabNamed = (name) => (p) => p.getByRole('tab', { name, exact: true }).first();
const requestName = (p) => p.getByText(AGENT, { exact: true }).first();
const requestRow = (p) => p.locator('[role="row"]').filter({ hasText: AGENT }).first();
const panelTab = (name) => (p) => panel(p).getByRole('tab', { name, exact: true }).first();
const panelClose = (p) => panel(p).getByRole('button', { name: '닫기', exact: true }).first();
const wizBtn = (name) => (p) => panel(p).getByRole('button', { name, exact: typeof name === 'string' }).first();
const wizRadio = (i) => (p) => panel(p).getByRole('radio').nth(i);
const SEARCH_PH = '추가할 사용자나 그룹 검색';
const firstRowName = async (p) => ((await p.locator('[role="row"]').nth(1).innerText()).split('\n').map((s) => s.replace(/[\u200b-\u200f\u202a-\u202e]/g, '').trim()).find((s) => /[\p{L}\p{N}]/u.test(s)));
const thirdPartyRow = async (p) => p.locator('[role="row"]').nth(1).getByText(await firstRowName(p), { exact: true }).first();
const NODE = (p) => p.getByRole('button', { name: `${AGENT}, button`, exact: true }).first();
const NODE2 = (p) => p.getByRole('button', { name: `${AGENT2}, button`, exact: true }).first();
const agentTabClose = (p) => p.locator('[role="button"][aria-label*="탭 닫기"]').first();
const mapBtn = (name) => (p) => p.getByRole('button', { name, exact: typeof name === 'string' }).first();

/* ───────────── A. 메뉴 → 승인 요청 상세 (1-1-01 ~ 1-1-09) ───────────── */
async function partA(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-01')) {
    await rec.goto('https://admin.cloud.microsoft/', { settleMs: 6000 });
    await page.getByText('조직 한눈에 보기', { exact: false }).first().waitFor({ timeout: 90000 });
    await sleep(3000);
    // 왼쪽 메뉴의 에이전트가 이미 펼쳐져 있으면 접어서 새 관리자의 첫 화면과 같게
    if (await navLink('overview')(page).isVisible().catch(() => false)) {
      await navAgents(page).click();
      await sleep(1500);
    }
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click(navAgents, {
    label: '에이전트 메뉴',
    hint: '왼쪽 메뉴에서 "Copilot" 아래, "앱" 위에 있는 "에이전트"예요. 오른쪽 끝에 ⌄ 표시가 있어요.',
    box: (loc, rect) => rect,
    after: waitVisible(navLink('overview')),
    settleMs: 1000,
  });
  s = step(rec, '1-1-02');
  await s.click(navLink('overview'), {
    label: '개요',
    hint: '펼쳐진 에이전트 아래 첫 번째 줄 "개요"예요.',
    after: async (p) => {
      await p.getByText('에이전트 레지스트리', { exact: true }).first().waitFor({ timeout: 60000 });
      await sleep(5000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-03');
  await s.click(navLink('all'), {
    label: '모든 에이전트',
    hint: '왼쪽 메뉴 에이전트 아래 두 번째 줄 "모든 에이전트"예요.',
    after: async (p) => {
      await tabNamed('요청')(p).waitFor({ state: 'visible', timeout: 60000 });
      await p.getByText('총 에이전트 수', { exact: false }).first().waitFor({ timeout: 60000 });
      await sleep(5000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-04');
  await s.click(tabNamed('요청'), {
    label: '요청 탭',
    hint: '화면 가운데 큰 안내 상자 아래 탭 줄(레지스트리 · 요청 · 로컬 에이전트 · Frontier)에서 두 번째 "요청"이에요.',
    box: rowBox,
    force: true,
    after: async (p) => {
      await requestName(p).waitFor({ state: 'visible', timeout: 60000 });
      await sleep(3000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-05');
  await s.click(requestName, {
    label: '[에이전트365] 휴가 문의 도우미',
    hint: '목록에서 "[에이전트365] 휴가 문의 도우미"라고 적힌 줄의 이름이에요. 다른 사람이 올린 줄은 누르지 않아요.',
    after: async (p) => {
      await panelTab('세부 정보')(p).waitFor({ state: 'visible', timeout: 60000 });
      await sleep(6000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-06');
  await s.click(panelTab('세부 정보'), {
    label: '세부 정보 탭',
    hint: '오른쪽 상세 창 위쪽 탭 줄(세부 정보 · 데이터 및 도구 · 보안 · 사용 권한 · 요청)에서 첫 번째 "세부 정보"예요.',
    box: rowBox,
    after: async (p) => {
      await p.getByText('이 에이전트 정보', { exact: false }).first().waitFor({ timeout: 60000 });
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-07');
  await s.click(panelTab('데이터 및 도구'), {
    label: '데이터 및 도구 탭',
    hint: '상세 창 탭 줄에서 "세부 정보" 바로 옆 "데이터 및 도구"예요.',
    box: rowBox,
    after: async (p) => {
      await panel(p).getByText('기능', { exact: true }).first().waitFor({ timeout: 60000 });
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-08');
  await s.click(panelTab('사용 권한'), {
    label: '사용 권한 탭',
    hint: '상세 창 탭 줄에서 자물쇠가 붙은 "보안" 바로 오른쪽 "사용 권한"이에요. 보안은 누르지 않아요.',
    box: rowBox,
    after: async (p) => {
      await panel(p).getByText('권한이 없습니다', { exact: false }).first().waitFor({ timeout: 60000 });
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-09');
  await s.click(panelClose, {
    label: '상세 창 닫기 (X)',
    hint: '상세 창 오른쪽 맨 위의 X 단추예요.',
    after: async (p) => {
      await panelTab('세부 정보')(p).waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(1500);
    },
    settleMs: 1200,
  });
}

/* ───────────── B. 스토어에 게시 마법사 (1-1-10 ~ 1-1-19) — 실제로 게시해요 ───────────── */
async function partB(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-10');
  await s.click((p) => requestRow(p).getByRole('button').first(), {
    label: '요청 줄의 ⋯ 단추',
    hint: '"[에이전트365] 휴가 문의 도우미" 줄에서 이름 오른쪽에 있는 점 세 개(⋯) 단추예요.',
    after: waitVisible((p) => p.getByRole('menuitem').filter({ hasText: 'Store에 게시' })),
    settleMs: 1000,
  });
  await s.click((p) => p.getByRole('menuitem').filter({ hasText: 'Store에 게시' }).first(), {
    label: 'Microsoft Store에 게시',
    box: rowBox,
    hint: '열린 메뉴의 세 번째 줄 "Microsoft Store에 게시"예요. 그 아래 "제출 거부"는 누르지 않아요.',
    after: async (p) => {
      await wizRadio(2)(p).waitFor({ timeout: 60000 });
      await sleep(5000);
    },
    settleMs: 1000,
  });
  s = step(rec, '1-1-11');
  await s.click(wizRadio(2), {
    label: '특정 사용자/그룹',
    box: RADIO_BOX.specific,
    force: true,
    hint: '"에이전트를 설치할 수 있는 사용자 또는 그룹 선택" 아래 세 번째 선택지 "특정 사용자/그룹"이에요. 아래쪽 미리 설치 칸에도 같은 이름이 있으니 위쪽 것을 눌러요.',
    after: async (p) => {
      await panel(p).getByPlaceholder(SEARCH_PH).first().waitFor({ timeout: 30000 });
      await sleep(1000);
    },
    settleMs: 1000,
  });
  s = step(rec, '1-1-12');
  await typed(s, page, (p) => panel(p).getByPlaceholder(SEARCH_PH).first(), GROUP_QUERY, {
    label: '사용자·그룹 검색칸',
    hint: '"특정 사용자/그룹" 바로 아래 "추가할 사용자나 그룹 검색" 칸이에요(위쪽 칸).',
    match: 'contains',
    typeDelay: 70,
    after: waitVisible((p) => p.getByRole('option').filter({ hasText: GROUP_NAME }), 30000, 1000),
    settleMs: 1000,
  });
  await s.click((p) => p.getByRole('option').filter({ hasText: GROUP_NAME }).first(), {
    label: 'Operations Department',
    box: rowBox,
    hint: '입력칸 아래에 뜬 목록의 "Operations Department" 줄이에요.',
    after: waitVisible((p) => panel(p).getByText('추가 대상', { exact: false }), 30000, 1000),
    settleMs: 1200,
  });
  s = step(rec, '1-1-13');
  await s.click(wizRadio(3), {
    label: '없음 (미리 설치 안 함)',
    box: RADIO_BOX.none,
    force: true,
    hint: '화면 아래쪽 "에이전트를 미리 설치할 사용자 또는 그룹 선택(선택 사항)" 칸의 첫 번째 선택지 "없음"이에요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-14');
  await s.click(enabled(wizBtn('다음')), {
    label: '다음 버튼',
    hint: '화면 맨 아래 가운데의 파란 "다음" 단추예요. 오른쪽 "취소"가 아니에요.',
    after: async (p) => {
      await panel(p).getByRole('combobox').first().waitFor({ timeout: 60000 });
      await (await enabled(wizBtn('다음'))(p));
      await sleep(2000);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-15');
  await s.click((p) => panel(p).getByRole('combobox').first(), {
    label: '템플릿 상자',
    hint: '"템플릿 *" 아래의 "에이전트용 기본 정책 템플릿" 상자예요.',
    after: waitVisible((p) => p.getByRole('option', { name: POLICY_NAME }), 30000, 800),
    settleMs: 800,
  });
  await s.click((p) => p.getByRole('option', { name: POLICY_NAME }).first(), {
    label: '에이전트용 기본 정책 템플릿',
    box: rowBox,
    hint: '열린 목록의 "에이전트용 기본 정책 템플릿" 한 줄이에요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-16');
  await s.click(enabled(wizBtn('다음')), {
    label: '다음 버튼',
    hint: '화면 맨 아래 가운데의 파란 "다음" 단추예요.',
    after: async (p) => {
      await p.getByText('필요한 권한 없음', { exact: true }).first().waitFor({ timeout: 60000 });
      await (await enabled(wizBtn('다음'))(p));
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-17');
  await s.click(enabled(wizBtn('다음')), {
    label: '다음 버튼',
    hint: '화면 맨 아래 가운데의 파란 "다음" 단추예요.',
    after: async (p) => {
      await (await enabled(wizBtn('게시'))(p));
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-18');
  await s.click(enabled(wizBtn('게시')), {
    label: '게시 버튼',
    hint: '화면 맨 아래 가운데의 파란 "게시" 단추예요. 왼쪽 "뒤로"나 오른쪽 "취소"가 아니에요.',
    wait: { label: '게시하는 중…', afterMs: 1500, ms: 3500, until: waitVisible(wizBtn('완료'), 120000, 1500) },
    settleMs: 1500,
  });
  s = step(rec, '1-1-19');
  await s.click(wizBtn('완료'), {
    label: '완료 버튼',
    hint: '화면 맨 아래 가운데의 파란 "완료" 단추예요.',
    after: async (p) => {
      await panel(p).waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(4000);
    },
    settleMs: 1500,
  });
}

/* ───────────── C. 레지스트리 · 제3자 · 차단 창 (1-1-20 ~ 1-1-26) ───────────── */
async function partC(rec) {
  const page = rec.page;
  if (rec.redo && setup(rec, '1-1-20')) {
    // redo 준비: 승인 요청 화면까지 기록 없이 이동
    await rec.goto('https://admin.cloud.microsoft/', { settleMs: 6000 });
    await page.getByText('조직 한눈에 보기', { exact: false }).first().waitFor({ timeout: 90000 });
    await navAgents(page).click();
    await navLink('all')(page).click();
    await tabNamed('요청')(page).waitFor({ timeout: 60000 });
    await sleep(3000);
    await tabNamed('요청')(page).click({ force: true });
    await sleep(4000);
    rec.invalidate();
  }
  let s = step(rec, '1-1-20');
  await s.click(tabNamed('레지스트리'), {
    label: '레지스트리 탭',
    hint: '탭 줄(레지스트리 · 요청 · 로컬 에이전트 · Frontier)에서 첫 번째 "레지스트리"예요.',
    box: rowBox,
    force: true,
    after: async (p) => {
      await p.getByText('항목', { exact: false }).first().waitFor({ timeout: 60000 });
      await p.locator('[role="row"]').nth(1).waitFor({ timeout: 60000 });
      await sleep(4000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-21');
  await s.click((p) => p.getByText('게시자 유형', { exact: true }).first(), {
    label: '게시자 유형 단추',
    box: rowBox,
    hint: '목록 바로 위 필터 줄(상태 · 게시자 유형 · 플랫폼 · 채널)에서 두 번째 "게시자 유형"이에요.',
    after: waitVisible((p) => p.getByRole('menuitemcheckbox', { name: '제3자' }), 30000, 800),
    settleMs: 1000,
  });
  s = step(rec, '1-1-22');
  await s.click((p) => p.getByRole('menuitemcheckbox', { name: '제3자' }).first(), {
    label: '제3자',
    box: rowBox,
    hint: '열린 목록(조직 · 사용자 · Microsoft · 제3자)의 맨 아래 "제3자"예요.',
    after: async (p) => {
      await p.getByText('게시자 유형:', { exact: false }).first().waitFor({ timeout: 60000 });
      await p.keyboard.press('Escape');
      await sleep(5000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-23');
  await s.click(thirdPartyRow, {
    label: '맨 위 제3자 에이전트 이름',
    hint: '필터가 적용된 목록 맨 위 줄에 있는 에이전트 이름이에요. 이름이 아닌 줄의 빈 곳이 아니라 이름 글자를 눌러요.',
    after: async (p) => {
      await panel(p).getByRole('button').filter({ hasText: '차단' }).first().waitFor({ timeout: 60000 });
      await sleep(3000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-24');
  await s.click((p) => panel(p).getByRole('button').filter({ hasText: '차단' }).first(), {
    label: '차단 버튼',
    hint: '상세 창 오른쪽 위, 에이전트 이름 오른쪽의 "차단"(동그라미에 빗금) 단추예요. 그 왼쪽 "설치"가 아니에요.',
    after: async (p) => {
      await p.getByText('차단 이유', { exact: false }).first().waitFor({ timeout: 30000 });
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-25');
  await s.click((p) => p.getByRole('button', { name: '취소', exact: true }).last(), {
    label: '취소 버튼',
    hint: '"에이전트 차단" 창 오른쪽 아래의 "취소"예요. 왼쪽 "확인"은 누르지 않아요(어차피 꺼져 있어요).',
    after: async (p) => {
      await p.getByText('차단 이유', { exact: false }).first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(1500);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-26');
  await s.click(panelClose, {
    label: '상세 창 닫기 (X)',
    hint: '상세 창 오른쪽 맨 위의 X 단추예요.',
    after: async (p) => {
      await panel(p).getByRole('button').filter({ hasText: '차단' }).first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(1500);
    },
    settleMs: 1200,
  });
}

/* ───────────── D. 에이전트 지도 (1-1-27 ~ 1-1-34) ───────────── */
async function partD(rec) {
  const page = rec.page;
  if (rec.redo && setup(rec, '1-1-27') && !process.env.HOL_A365_NOPREP) {
    await rec.goto('https://admin.cloud.microsoft/', { settleMs: 6000 });
    await page.getByText('조직 한눈에 보기', { exact: false }).first().waitFor({ timeout: 90000 });
    await navAgents(page).click();
    await navLink('all')(page).click();
    await tabNamed('레지스트리')(page).waitFor({ timeout: 60000 });
    await sleep(6000);
    rec.invalidate();
  }
  let s = step(rec, '1-1-27');
  await s.click(navLink('map'), {
    label: 'Agent map',
    hint: '왼쪽 메뉴 에이전트 아래 세 번째 줄 "Agent map"이에요(이 이름은 영어 그대로 나와요).',
    after: async (p) => {
      await mapBtn('모두 확장')(p).waitFor({ timeout: 90000 });
      await sleep(8000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-28');
  await s.click(mapBtn('모두 확장'), {
    label: '모두 확장 단추',
    hint: '지도 오른쪽 위 도구 줄에서 가운데쯤, 화살표 네 개가 바깥으로 향한 "모두 확장"이에요.',
    after: async (p) => {
      await mapBtn(/모두 축소|Collapse all/)(p).waitFor({ timeout: 60000 });
      await sleep(7000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-29');
  await s.click(mapBtn('보기에 맞추기'), {
    label: '보기에 맞추기 단추',
    hint: '도구 줄의 왼쪽에서 세 번째, 가운데에 점이 있는 사각형 모양 "보기에 맞추기"예요.',
    after: async (p) => {
      await NODE(p).waitFor({ state: 'attached', timeout: 60000 });
      await sleep(6000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-30');
  await s.click(NODE, {
    label: '[에이전트365] 휴가 문의 도우미 (지도의 네모)',
    hint: '아래쪽 보라색 원 안의 작은 네모 중 하나예요. 눌렀을 때 카드 위쪽에 "[에이전트365] 휴가 문의 도우미"가 나오면 맞아요. 아니면 다른 네모를 눌러 봐요.',
    perform: async (loc, p) => {
      const b = await loc.boundingBox();
      await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    },
    after: async (p) => {
      await mapBtn('View details')(p).waitFor({ timeout: 60000 });
      await sleep(2500);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-31');
  await s.click(mapBtn('View details'), {
    label: 'View details',
    hint: '카드 아래 왼쪽의 "View details" 단추예요. 오른쪽 "View connections"가 아니에요.',
    after: async (p) => {
      await panelTab('세부 정보')(p).waitFor({ timeout: 60000 });
      await sleep(4000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-32');
  await s.click(panelClose, {
    label: '상세 창 닫기 (X)',
    hint: '상세 창 오른쪽 맨 위의 X 단추예요.',
    after: async (p) => {
      await panelTab('세부 정보')(p).waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(3000);
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-33');
  // 상세 창을 닫으면 지도가 방금 본 에이전트 쪽으로 확대돼 있어서, 다른 에이전트를 고르려면 먼저 전체가 보이게 맞춰요
  await s.click(mapBtn('보기에 맞추기'), {
    label: '보기에 맞추기 단추',
    hint: '도구 줄의 왼쪽에서 세 번째, 가운데에 점이 있는 사각형 모양 "보기에 맞추기"예요.',
    after: async (p) => {
      await NODE2(p).waitFor({ state: 'attached', timeout: 60000 });
      await sleep(6000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-34');
  // 우리 에이전트는 사용 기록이 없어 연결 지도가 비어요. 연결이 실제로 이어진 Copilot Studio 에이전트(모노 헬스밴드 고객 상담)로 결과를 봐요.
  await s.click(NODE2, {
    label: `${AGENT2} (지도의 네모)`,
    hint: '주황색 원 "Copilot Studio" 안의 작은 네모 중 하나예요. 눌렀을 때 카드 위쪽에 "모노 헬스밴드 고객 상담"이 나오면 맞아요. 아니면 다른 네모를 눌러 봐요.',
    perform: async (loc, p) => {
      const b = await loc.boundingBox();
      await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    },
    after: async (p) => {
      await mapBtn('View connections')(p).waitFor({ timeout: 60000 });
      await sleep(2500);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-35');
  await s.click(mapBtn('View connections'), {
    label: 'View connections',
    hint: '카드 아래 오른쪽의 "View connections" 단추예요. 왼쪽 "View details"가 아니에요.',
    after: async (p) => {
      await p.getByText('SharePoint', { exact: true }).first().waitFor({ timeout: 90000 });
      await sleep(9000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-36');
  await s.click(mapBtn('보기에 맞추기'), {
    label: '보기에 맞추기 단추',
    hint: '연결 지도 오른쪽 위 도구 줄에서 왼쪽에서 세 번째, 가운데에 점이 있는 사각형 모양 "보기에 맞추기"예요.',
    after: async (p) => {
      await sleep(5000);
      await p.mouse.move(1300, 850);
      await sleep(1500);
    },
    settleMs: 1000,
  });
  s = step(rec, '1-1-37');
  await s.click(agentTabClose, {
    label: '에이전트 탭 닫기 (X)',
    hint: '위쪽 탭 줄에서 "모노 헬스밴드 고객 상담" 탭 오른쪽 끝의 작은 X예요.',
    box: (loc, r) => ({ x: r.x - 4, y: r.y - 4, width: r.width + 8, height: r.height + 8 }),
    after: async (p) => {
      await p.getByRole('tab').filter({ hasText: AGENT2 }).first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
      await sleep(3000);
    },
    settleMs: 1200,
  });
}

/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '승인하고 살펴보는 관리자 일',
      summary: 'Agent 365 에서 승인 요청을 검토해 게시하고, 레지스트리에서 제3자 에이전트를 거르고, 차단 창과 에이전트 지도를 살펴봐요.',
      estMinutes: 10,
    });
    rec.privacyExtra = PRIVACY;
    rec.beforeFrame = () => guardIdentity(rec.page);
    // 중간에 실패해도 그때까지 찍은 스텝은 저장돼요(--resume/--redo 로 이어 찍을 수 있게)
    try {
      if (PARTS.includes('A')) await partA(rec);
      if (PARTS.includes('B')) await partB(rec);
      if (PARTS.includes('C')) await partC(rec);
      if (PARTS.includes('D')) await partD(rec);
    } catch (e) {
      if (e?.name === 'StopCapture') throw e;
      rec.log(`  ✖ ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
      throw new StopCapture();
    }
  },
};
