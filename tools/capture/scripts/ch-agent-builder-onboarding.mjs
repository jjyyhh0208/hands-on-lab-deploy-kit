// 챌린지 7 — "Agent Builder 로 신입 온보딩 에이전트 만들기" 캡처 스크립트: 실제 Copilot 앱(에이전트 → 새 에이전트 = Agent Builder) → 구성 → 미리 보기 → 만들기 → 공유 → 신입 시점
//   node capture.mjs run ch-agent-builder-onboarding [--resume | --redo 1-1-07..1-1-12]
//   node capture.mjs finalize ch-agent-builder-onboarding
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch7  HOL_CDP_PORT=9557
// 시나리오는 모두 가상이에요(별빛상사). 테넌트 준비: sample-data/generate-onboarding.mjs 의 문서 2개를 SharePoint 사이트 '별빛상사본사' 문서 라이브러리에 올리고(Word 로 한 번 열어 '최근 파일'에 보이게),
// 환경 값(에이전트 주소 등 테넌트가 드러나는 값)은 레포에 두지 않고 out/ch-agent-builder-onboarding/ctx.json 에 둬요(.gitignore 대상).
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
// 파트로 나눠 찍을 수 있어요: HOL_ONB_PARTS=A(만들기 시작) B(기술) C(지식·미리 보기·만들기) D(공유·구성·카탈로그) E(신입 시점). 끝낸 파트 뒤는 `--resume`(남은 스텝을 지금 화면에서 이어서) 또는 `--redo a..b` 로 이어요.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { OS_MESSAGE, challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-agent-builder-onboarding';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

// ---- 입력 문구(복사 블록 = 실제 입력값). 데모와 같은 순서·같은 뜻의 한국어예요 ----
const AGENT_PROMPT = '당신은 신입 직원 온보딩 에이전트예요. 업무 절차에 대한 질문에 답하고, 자주 하는 일을 어떻게 처리하는지 알려 주고, 제품이나 서비스에 대한 질문에도 답해 주세요.';
const SKILL_PROMPT = '생성된 답변을 바탕으로, 이 양식을 따르는 주간 업무 보고 메일 기술을 만들어 주세요.';
const VACATION_PROMPT = '휴가를 신청하는 방법을 알려 주세요. 사전 신청 기한, 승인 절차, 휴가를 쓸 수 없는 기간, 제출 위치를 포함해 주세요.';
const FIRST_WEEK_PROMPT = '별빛상사에서 내 첫 5일 업무 체크리스트를 만들어 주세요.';
const SITE_NAME = '별빛상사본사';
const SHARE_NAME = 'Lisa'; // 공유 대상: 이 테넌트 안의 연습용 직원 계정 1명(외부 주소 아님)
const GUIDE_FILE = '별빛상사 온보딩 지침';
const TEMPLATE_FILE = '주간 업무 보고 양식';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Agent Builder 로 신입 온보딩 에이전트 만들기',
    subtitle: '말로 설명해 에이전트를 만들고, 자료와 기술을 붙여 미리 보기로 확인한 뒤 공유하고 신입 직원 시점에서 써요',
    thumbnailFromStep: '1-1-03',
    points: 150,
    estMinutes: 10,
    order: 7,
    category: 'copilot-cowork',
    tags: ['Agent Builder', '에이전트', '기술(스킬)', '공유'],
    summary: '가상 회사 별빛상사의 신입 온보딩 에이전트를 Agent Builder 로 만들어요. SharePoint 자료와 주간 보고 기술을 붙이고, 미리 보기·공유·조직 카탈로그 제출을 거쳐 신입 직원 시점에서 질문해 봐요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(별빛상사·온보딩 지침·주간 업무 보고 양식)와 입력 문구는 모두 가상이에요. 데모 테넌트에 SharePoint 사이트 "별빛상사본사"와 한국어 문서 2개를 직접 만들어 둔 뒤 그 위에서 실제로 실행한 화면이에요.',
          '에이전트 이름·설명·안내 문장·추천 질문 카드·기술 이름·아이콘은 AI 가 만들어서 실행할 때마다 달라요. 안내 글은 그 문장에 기대지 않고 쓰였어요.',
          '참고 데모와 다른 점: ① 이 환경의 Agent Builder 는 만들기 전에 AI 가 답변 방식을 되묻는 카드를 보여 줄 수 있는데, 이 캡처에서는 나오지 않아 "건너뛰기" 단계가 없어요. ② 데모의 "자동으로 만들어진 기술"은 이 환경에서 문서 자료를 붙이면 만들어졌어요(이름은 영어로 지어져요). ③ 기술 올리기 창(Upload skill)은 파일을 올리지 않고 창만 열어 닫았어요. ④ 공유 대상은 이 테넌트의 연습용 직원 1명이고 권한은 "채팅 가능"이에요. 공유 뒤 "지식 접근 권한 안내" 창은 이 환경에서 나오지 않았어요. ⑤ 조직 카탈로그 제출은 이 환경에서 2단계(안내 → 정보 양식)였고 마지막에 "승인을 기다리는 중"으로 끝나요.',
          '신입 직원 시점은 다른 계정으로 로그인하지 않고 같은 계정의 받은편지함으로 재현했어요. 환영 메일은 같은 계정에게 보냈고, 링크는 실제로 새 탭으로 열리지만 같은 탭에서 같은 주소를 열어 찍었어요.',
          '구성 창과 채팅 답변은 길어서 스크롤 캡처(긴 이미지)로 찍었어요. 답변 스크롤을 찍는 동안만 채팅 입력창을 숨겨서 이음새가 깨끗해요.',
          '이 테넌트의 데모 사용자 이름·프로필 사진·파일/사이트 이름·사이드바 목록은 가리지 않고 그대로 보여요(테넌트 밖의 실제 조직 계정이 화면에 나오면 캡처를 멈추도록 했어요). 메뉴·팝오버·대화상자는 위치가 멈춘 뒤 찍고, 박스는 메뉴 줄·목록 줄 전체로 쟀어요. 합성(편집)한 화면은 없어요.',
        ],
      },
    },
  });

// ---- 화면 도우미 ----
const dlg = (p) => p.getByRole('dialog').last();
// 가리는 것 없음: Microsoft 365 데모 테넌트 데이터는 그대로 보여요. 조직 계정(진짜 신원)이 DOM 에 나타나면 guardIdentity 가 캡처를 멈춰요.
const PRIVACY = {};

// 조직 계정 문자열(레포에 두지 않아요): out/ch-agent-builder-onboarding/ctx.json 의 corpPattern(정규식 문자열)
const guardIdentity = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) throw new Error('ctx.json 에 corpPattern(조직 계정 이름·메일 정규식)이 필요해요. 데모 사용자는 가리지 않으니 조직 계정 감지가 유일한 안전장치예요.');
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};

// 메뉴 줄·목록 줄 전체를 박스로: 글자(span)만 재면 줄보다 좁고 아이콘 쪽이 비어 보여요
const rowBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      const role = n.getAttribute('role');
      if (['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option'].includes(role) || n.tagName === 'BUTTON' || n.tagName === 'A') {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    return null;
  });
  return r ?? rect;
};

// 파트 분할 실행 도우미
const PARTS = (process.env.HOL_ONB_PARTS ?? 'ABCDE').toUpperCase();
const STOP_BEFORE = process.env.HOL_ONB_STOP_BEFORE ?? ''; // 이 스텝 id 를 만들자마자 멈춰요(그 스텝은 --resume 으로 이어 찍어요)
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

const POPUP_SKILL = {
  title: '기술(스킬)이 뭐예요?',
  lead: '에이전트가 특정 일을 맡았을 때 그대로 따르는 업무 절차예요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'file', title: '절차를 글로 적어 둬요', text: '"이런 요청이 오면 이 순서로 처리해요"를 한 번 적어 두면 돼요.' },
        { icon: 'check-circle', title: '매번 같은 모양으로', text: '양식 파일을 붙여 두면 결과물이 늘 같은 모양으로 나와요.' },
        { icon: 'sparkle', title: '말로 만들 수 있어요', text: '채팅으로 설명하면 Agent Builder 가 기술 파일을 대신 만들어 줘요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_PERMISSION = {
  title: '권한은 어떻게 나눠 줘야 할까요?',
  lead: '필요한 만큼만 주는 것이 안전해요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'chat', title: '채팅 가능', text: '에이전트에게 질문하고 답을 받을 수 있어요. 신입 직원에게는 이 권한이면 충분해요.' },
        { icon: 'keyboard', title: '편집할 수 있음', text: '지침과 자료까지 고칠 수 있어요. 함께 만드는 동료에게만 줘요.' },
        { icon: 'shield', title: '자료 권한은 그대로', text: '받는 사람은 본인이 열람할 수 있는 문서로만 답을 받아요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_CATALOG = {
  title: '공유와 카탈로그 제출은 뭐가 달라요?',
  lead: '누가 에이전트를 찾을 수 있는지가 달라요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'users', title: '공유', text: '고른 사람에게 링크로 바로 열어 줘요' },
        { icon: 'upload', title: '카탈로그 제출', text: '관리자가 검토한 뒤 조직 목록에 올려요' },
        { icon: 'check-circle', title: '승인 후', text: '회사 사람들이 목록에서 찾아 써요' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '에이전트 메뉴 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Copilot 홈이에요. 오늘은 <b>신입 직원이 궁금한 것을 대신 알려 주는 에이전트</b>를 직접 만들어 볼 거예요. 먼저 왼쪽 메뉴의 <b>에이전트</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '가상의 회사 <b>별빛상사</b> 구매팀 담당자가 되어 실습해요. 코드는 쓰지 않아요.' },
    ],
  },
  '1-1-02': {
    title: '새 에이전트 만들기 시작',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '이미 쓸 수 있는 에이전트 목록이 열렸어요. 우리는 새로 만들 거라서 목록 맨 아래의 <b>새 에이전트</b>를 눌러요.' },
    ],
  },
  '1-1-03': {
    title: '만들 에이전트를 말로 설명하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>Agent Builder</b> 화면이에요. 가운데 입력창에 어떤 에이전트를 원하는지 말하듯 적으면 돼요. 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 설명', text: AGENT_PROMPT },
      { t: 'note', tone: 'info', html: '이 에이전트는 새로 입사한 직원에게 회사 업무 방식을 대신 설명해 줘요.' },
    ],
  },
  '1-1-04': {
    title: '자료 ① 회사 사이트 붙이기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '에이전트가 믿고 답할 <b>회사 자료</b>를 알려 줄 차례예요. 입력창 왼쪽 아래 <b>+</b>에서 <b>콘텐츠 추가</b>를 열고, <b>사이트</b> 탭에서 <b>별빛상사본사</b>를 골라요.' },
    ],
  },
  '1-1-05': {
    title: '자료 ② 온보딩 지침 파일 붙이기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '사이트가 입력창에 붙었어요. 이번에는 사이트 전체가 아니라 <b>꼭 읽어야 할 문서 한 개</b>를 더 붙여요. 같은 방법으로 <b>+ → 콘텐츠 추가</b>를 열고 <b>파일</b> 탭에서 <b>별빛상사 온보딩 지침</b>을 골라요.' },
      { t: 'note', tone: 'tip', html: '사이트는 폭넓게, 중요한 문서는 콕 집어서 붙이면 답이 더 정확해져요.' },
    ],
  },
  '1-1-06': {
    title: '보내서 에이전트 초안 받기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '설명과 자료가 준비됐어요. <b>보내기</b>를 누르면 Agent Builder 가 이름·설명·지침을 가진 에이전트 초안을 만들기 시작해요. 1분쯤 걸려요.' },
      { t: 'note', tone: 'info', html: '가끔 답변 방식을 되묻는 카드가 먼저 나와요. 그럴 때는 <b>건너뛰기</b>를 눌러도 돼요. 이번에는 질문 없이 바로 초안이 만들어졌어요.' },
    ],
  },
  '1-1-07': {
    title: '만들어진 에이전트 초안 살펴보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '초안이 완성됐어요! 오른쪽에 에이전트의 <b>이름과 설명</b>, 그리고 에이전트가 늘 따르는 규칙인 <b>안내</b>가 채워졌어요. 안내 상자를 눌러 어떤 규칙이 만들어졌는지 읽어 봐요.' },
      { t: 'note', tone: 'info', html: '이름과 안내 문장은 AI 가 정해서 실행할 때마다 조금씩 달라요. 마음에 안 들면 직접 고칠 수도 있어요.' },
    ],
  },
  '1-1-08': {
    title: '기술(스킬) 칸 열어 보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>기술</b>은 에이전트가 특정 일을 맡았을 때 따르는 <b>업무 절차</b>예요. 자료를 근거로 Agent Builder 가 기술을 하나 만들어 두기도 해요.' },
      { t: 'p', html: '직접 만든 기술 파일이 있다면 올릴 수도 있어요. <b>추가</b>를 눌러 올리는 창이 어떻게 생겼는지 보고, 이번에는 올리지 않으니 <b>닫기</b>(X)를 눌러요.' },
    ],
  },
  '1-1-09': {
    title: '채팅으로 새 기술 만들기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '파일을 올리는 것보다 쉬운 방법이 있어요. Agent Builder 와 <b>대화하면서</b> 기술을 만드는 거예요. <b>추가</b> 옆의 ▾ 를 눌러 <b>채팅을 사용하여 만들기</b>를 골라요.' },
    ],
    actions: [null, { popup: POPUP_SKILL }],
  },
  '1-1-10': {
    title: '만들 기술을 말로 설명하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '왼쪽 입력창에 문장이 미리 적혀 있어요. 우리가 원하는 기술은 <b>매주 금요일 팀장에게 보내는 주간 업무 보고 메일</b>이에요. 미리 적힌 문장을 지우고 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 설명', text: SKILL_PROMPT },
    ],
  },
  '1-1-11': {
    title: '보고 양식 파일 붙이기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '보고서 모양을 에이전트가 정확히 따르도록 <b>양식 문서</b>를 같이 알려 줘요. 앞에서 한 것처럼 <b>+ → 콘텐츠 추가</b>를 열고, <b>파일</b> 탭에서 <b>주간 업무 보고 양식</b>을 골라요.' },
      { t: 'note', tone: 'tip', html: '양식(제목·요약·완료한 일·진행 중·막힌 점·다음 주 계획)을 붙이면 매번 같은 모양의 보고서가 나와요.' },
    ],
  },
  '1-1-12': {
    title: '보내서 주간 보고 기술 만들기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '설명과 양식이 준비됐어요. <b>보내기</b>를 누르면 Agent Builder 가 양식을 읽고 <b>새 기술</b>을 만들어 기술 칸에 추가해요(1분쯤).' },
      { t: 'note', tone: 'info', html: '기술 이름은 AI 가 영어로 짓기도 해요. 이름 대신 <b>기술 칸에 줄이 하나 늘어난 것</b>을 확인하면 돼요.' },
    ],
  },
  '1-1-13': {
    title: '아래로 내려 지식 칸 보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '기술이 하나 더 생겼어요. 이제 구성 창을 <b>아래로 스크롤</b>해서 에이전트가 답할 때 참고하는 <b>지식</b> 칸을 볼게요. 지식은 에이전트가 근거로 삼는 자료예요.' },
      { t: 'p', html: '<b>지식 추가</b>를 눌러 어떤 종류의 자료를 붙일 수 있는지 살펴봐요.' },
    ],
  },
  '1-1-14': {
    title: '지식 선택 창 닫고 나머지 설정 훑어보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '회사 파일·사이트가 목록에 나와요. 이번에는 이미 붙인 자료로 충분하니 선택 창 바깥 <b>아무 곳이나</b> 눌러 닫아요.' },
      { t: 'p', html: '구성 창을 끝까지 <b>아래로 스크롤</b>해 클라우드 파일·Outlook·Teams·웹 검색 켜고 끄기와 <b>추천 프롬프트</b>를 확인해요. 추천 프롬프트는 에이전트를 처음 쓰는 사람에게 보이는 질문 카드예요.' },
    ],
  },
  '1-1-15': {
    title: '미리 보기로 바꾸기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '설정을 마쳤으니 사람들에게 내보내기 전에 에이전트가 잘 답하는지 먼저 시험해 봐요. 위쪽 <b>구성 ▾</b>를 열어 <b>미리 보기</b>를 골라요.' },
    ],
  },
  '1-1-16': {
    title: '추천 질문 카드 눌러 보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '미리 보기 화면이에요. 방금 구성 창에서 본 <b>추천 프롬프트</b>가 카드로 나와요. 신입 직원이 가장 먼저 궁금해할 <b>휴가 신청</b> 카드를 눌러요.' },
      { t: 'note', tone: 'info', html: '카드 제목과 문장은 AI 가 만들어서 실행할 때마다 조금씩 달라요. 휴가를 다루는 카드를 고르면 돼요.' },
    ],
  },
  '1-1-17': {
    title: '질문을 더 구체적으로 바꿔 쓰기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '카드를 누르면 아래 입력창에 질문이 채워져요. 이번에는 기한·승인·제한 기간·제출 위치를 <b>한 번에</b> 확인할 수 있도록 질문을 바꿔 써요. 입력창의 문장을 지우고 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 질문', text: VACATION_PROMPT },
    ],
  },
  '1-1-18': {
    title: '보내서 답 확인하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. 에이전트가 연결된 <b>온보딩 지침 문서</b>를 찾아 답해요.' },
      { t: 'note', tone: 'info', html: '답변 문장은 실행할 때마다 달라요. 지침 문서에 적은 휴가 규칙(신청 기한·승인·제한 기간·제출 위치)이 들어 있으면 잘 만든 거예요.' },
    ],
  },
  '1-1-19': {
    title: '에이전트 만들기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '답이 만족스러우니 이제 진짜 에이전트로 <b>만들어요</b>. 오른쪽 위의 <b>만들기</b>를 눌러요.' },
    ],
  },
  '1-1-20': {
    title: '동료와 공유하기 시작',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '에이전트가 만들어졌어요! 지금은 나만 쓸 수 있는 상태예요. 신입 직원이 쓰려면 <b>공유</b>해야 해요. 창의 <b>공유</b> 단추를 눌러요.' },
    ],
  },
  '1-1-21': {
    title: '함께 쓸 동료 고르기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '공유 창 맨 위 칸에 이름을 적으면 조직 안의 사람이 목록으로 나와요. 아래처럼 <b>직접 입력</b>하고 나타난 사람을 눌러요.' },
      { t: 'copy', label: '입력할 이름', text: SHARE_NAME },
      { t: 'note', tone: 'info', html: '이 환경의 연습용 직원 계정이에요. 실제 업무에서는 신입 직원 이름이나 팀 그룹을 넣어요.' },
    ],
  },
  '1-1-22': {
    title: '사용 권한 정하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '받는 사람이 에이전트로 <b>무엇까지 할 수 있는지</b> 정해요. 신입 직원은 질문하기만 하면 되니 <b>채팅 가능</b>을 골라요. (<b>편집할 수 있음</b>은 에이전트를 고칠 수 있는 권한이라 신입에게는 주지 않아요.)' },
    ],
    actions: [null, { popup: POPUP_PERMISSION }],
  },
  '1-1-23': {
    title: '공유 확정하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '고른 사람과 권한이 한 장에 정리됐어요. <b>알림 보내기</b>가 체크돼 있으면 받는 사람에게 안내 메일이 가요. <b>추가</b>를 눌러 공유를 확정해요.' },
    ],
  },
  '1-1-24': {
    title: '공유 완료 확인하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>에이전트가 공유되었습니다</b>라는 창이 떴어요. 이제 고른 동료가 에이전트에 접근해 질문할 수 있고, 안내 메일도 갔어요. <b>닫기</b>를 눌러 창을 닫아요.' },
      { t: 'note', tone: 'info', html: '에이전트는 받는 사람이 접근할 수 있는 자료로만 답해요. 그 사람에게 열람 권한이 없는 문서는 답에 쓰지 않아요.' },
    ],
  },
  '1-1-25': {
    title: '구성 화면으로 돌아가기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '이제 에이전트의 <b>얼굴</b>인 아이콘을 다듬어 볼게요. 위쪽 <b>미리 보기 ▾</b>를 열고 <b>구성</b>을 골라 설정 화면으로 돌아가요.' },
    ],
  },
  '1-1-26': {
    title: '아이콘 바꾸기 시작',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '에이전트 이름 왼쪽의 <b>아이콘</b>을 눌러요. 아이콘을 만들거나 올리는 창이 열려요.' },
    ],
  },
  '1-1-27': {
    title: '에이전트 설명으로 아이콘 만들기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>에이전트 세부 정보에서 생성</b>을 누르면 이름과 설명을 읽고 어울리는 아이콘을 AI 가 그려 줘요(30초쯤).' },
      { t: 'note', tone: 'info', html: '아이콘 그림은 실행할 때마다 달라요. 직접 설명을 적어 다시 만들 수도 있어요.' },
    ],
  },
  '1-1-28': {
    title: '만들어진 아이콘 적용하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '아이콘 후보가 나왔어요. 마음에 들면 <b>적용</b>을 눌러 에이전트에 반영해요.' },
    ],
  },
  '1-1-29': {
    title: '모니터 탭 살펴보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '에이전트를 내보낸 뒤에는 <b>얼마나 쓰이는지</b> 봐야 해요. 위쪽 <b>구성 ▾</b>를 열어 <b>모니터</b>를 골라요.' },
      { t: 'note', tone: 'info', html: '모니터에는 이용 횟수, 하루 사용자 수 같은 숫자가 모여요. 방금 만든 에이전트라 아직 모두 0이에요.' },
    ],
  },
  '1-1-30': {
    title: '조직 카탈로그에 올릴 준비하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '공유한 동료만이 아니라 <b>회사 전체</b>가 이 에이전트를 찾게 하려면 조직의 에이전트 목록(<b>카탈로그</b>)에 올려야 해요. 오른쪽 위 <b>⋯</b>를 눌러 <b>조직 카탈로그에 제출</b>을 골라요.' },
    ],
    actions: [null, { popup: POPUP_CATALOG }],
  },
  '1-1-31': {
    title: '제출 안내 확인하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '제출하면 <b>관리자가 검토</b>해서 에이전트를 사람들에게 열어 줘요. 사용자는 자기가 열람할 수 있는 자료로만 답을 받는다는 안내가 보여요. 읽었으면 <b>계속</b>을 눌러요.' },
    ],
  },
  '1-1-32': {
    title: '제출 정보 확인하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '관리자 승인을 위해 보낼 <b>정보 양식</b>이 열렸어요. 간단한 설명, 표시 이름, 개발자 이름과 안내 주소들이 이미 채워져 있어요. 이번 실습에서는 그대로 두고 <b>계속</b>을 눌러요.' },
      { t: 'note', tone: 'info', html: '주소 칸의 값은 화면이 채워 준 예시예요. 실제 업무에서는 회사의 제작자 웹사이트와 개인정보처리방침, 이용 약관 주소로 바꿔서 제출해요.' },
    ],
  },
  '1-1-33': {
    title: '제출 완료 확인하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      { t: 'p', html: '<b>승인을 기다리는 중</b>이라고 나와요. 제출은 끝났고, 이제 관리자가 Microsoft 365 관리 센터에서 검토해요. 승인되면 회사 사람들이 에이전트 목록에서 이 에이전트를 찾을 수 있어요. <b>완료</b>를 눌러 창을 닫아요.' },
      { t: 'note', tone: 'tip', html: '여기까지가 <b>만드는 사람</b>의 일이에요. 다음 단계에서는 새로 들어온 직원이 이 에이전트를 쓰는 모습을 봐요.' },
    ],
  },
  '1-1-34': {
    title: '신입 직원 시점: 환영 메일 열기',
    url: 'outlook.cloud.microsoft/mail',
    body: [
      { t: 'p', html: '여기서부터는 <b>새로 입사한 직원</b>의 하루예요. 신입 직원의 받은편지함에 환영 메일이 와 있어요. 메일에 에이전트로 가는 링크가 들어 있어요. 메일을 눌러 열어 봐요.' },
      { t: 'note', tone: 'info', html: '실습에서는 같은 계정으로 신입 직원의 화면을 재현했어요.' },
    ],
  },
  '1-1-35': {
    title: '메일의 링크로 에이전트 열기',
    url: 'outlook.cloud.microsoft/mail',
    body: [
      { t: 'p', html: '메일 본문의 <b>채팅에서 열기</b> 링크를 눌러요. 새 탭에서 에이전트 화면이 열려요.' },
      { t: 'note', tone: 'info', html: '실제로는 새 탭으로 열려요. 이 실습의 다음 화면은 같은 탭에서 그 주소를 연 모습이에요.' },
    ],
  },
  '1-1-36': {
    title: '에이전트 소개 창에서 열기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '링크를 누르면 Copilot 의 <b>에이전트 소개 창</b>이 열려요. 이름과 설명, 만든 사람, 이 에이전트가 쓰는 권한이 적혀 있어요. 믿고 쓸 수 있는 에이전트인지 읽어 본 뒤 <b>열기</b>를 눌러 채팅을 시작해요.' },
      { t: 'note', tone: 'info', html: '처음 쓰는 직원은 이 창에서 에이전트를 <b>추가</b>해 둘 수도 있어요. 이 실습에서는 바로 <b>열기</b>를 써요.' },
    ],
  },
  '1-1-37': {
    title: '추천 질문 더 보기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      { t: 'p', html: '신입 온보딩 에이전트와의 채팅 화면이 열렸어요. 입력창 아래에 만든 사람이 정해 둔 <b>추천 질문 카드</b>가 보여요. 일부만 보이니 <b>자세히 표시</b>를 눌러 전체를 펼쳐요.' },
    ],
  },
  '1-1-38': {
    title: '첫 주 일정 카드 고르기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      { t: 'p', html: '신입 직원이 가장 먼저 궁금한 것은 <b>첫 주에 뭘 해야 하나</b>예요. 첫 5일 일정을 다루는 카드를 눌러 봐요.' },
      { t: 'note', tone: 'info', html: '카드 제목과 문장은 AI 가 만든 거라 달라질 수 있어요. "첫 5일"이 들어 있는 카드를 고르면 돼요.' },
    ],
  },
  '1-1-39': {
    title: '내 상황에 맞게 요청 바꿔 쓰기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      { t: 'p', html: '카드가 입력창에 질문을 채워 줬어요. 우리 회사 이름을 넣어 <b>체크리스트</b> 모양으로 받아 보도록 문장을 바꿔 써요. 입력창의 문장을 지우고 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: FIRST_WEEK_PROMPT },
    ],
  },
  '1-1-40': {
    title: '보내서 첫 주 체크리스트 받기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 에이전트가 온보딩 지침 문서를 찾아 날짜별 체크리스트를 만들어 줘요.' },
      { t: 'note', tone: 'info', html: '답변 문장은 실행할 때마다 달라요. 지침 문서의 첫 5일 일정이 날짜별로 정리돼 있으면 잘 된 거예요.' },
    ],
  },
  '1-1-41': {
    title: '체크리스트 끝까지 읽기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      { t: 'p', html: '답이 길어서 한 화면에 다 안 담겨요. 답변 영역을 <b>아래로 스크롤</b>해서 끝까지 읽어 봐요. 날짜별로 할 일을 체크리스트로 정리해 줘요.' },
      { t: 'note', tone: 'tip', html: '<b>Agent Builder</b> 로는 코드 없이 몇 분 만에 이런 전문 에이전트를 만들 수 있어요. 회사 자료를 근거로 하니 믿고 쓸 수 있는 답이 나오고, 같은 양식의 결과물을 매번 받을 수 있어요.' },
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: 'Agent Builder 로 신입 온보딩 에이전트를 만들어 봐요',
    lead: '말로 설명해 에이전트를 만들고, 자료와 기술을 붙인 뒤 미리 보기로 확인하고 동료에게 공유해요.',
    blocks: [
      {
        t: 'flow',
        title: '이번 챌린지의 흐름',
        items: [
          { icon: 'keyboard', title: '말로 설명', text: '만들 에이전트를 문장으로 적어요' },
          { icon: 'file', title: '자료 연결', text: '회사 사이트와 문서를 붙여요' },
          { icon: 'sparkle', title: '기술 추가', text: '주간 보고 메일 기술을 만들어요' },
          { icon: 'check-circle', title: '미리 보기·만들기', text: '질문해 보고 완성해요' },
          { icon: 'users', title: '공유·사용', text: '동료에게 공유하고 신입 시점에서 써요' },
        ],
      },
      { t: 'p', html: '가상의 회사 <b>별빛상사</b>에 새로 들어온 직원은 업무 방식을 매번 사람에게 물어봐야 해요. 구매팀 담당자인 내가 <b>신입 온보딩 에이전트</b>를 만들어 그 일을 덜어 봐요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => {
  const s = rec.step({ id, ...TEXT[id] });
  if (STOP_BEFORE && id === STOP_BEFORE && live(s)) throw new Error(`멈춤 요청(HOL_ONB_STOP_BEFORE=${id}) — --resume 으로 이어 찍어요`);
  return s;
};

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
const SKIP_Q = (p) => p.getByRole('button', { name: '건너뛰기' }).or(p.getByText('건너뛰기', { exact: true })).first();
const inBuilder = (p) => p.getByRole('button', { name: '에이전트 작성기 메뉴' }).count();
const isNamed = async (p) => (await inBuilder(p)) > 0 && !(await p.getByText('새 에이전트', { exact: true }).count());
// 보낸 뒤: 되묻는 질문 카드(건너뛰기)가 뜨거나, 질문 없이 에이전트 초안이 바로 다 만들어질 때까지
const untilQuestion = async (page) => {
  const t0 = Date.now();
  await sleep(4000);
  let last = -1;
  let stable = 0;
  while (Date.now() - t0 < 5 * 60 * 1000) {
    if (await SKIP_Q(page).count()) {
      await sleep(1500);
      return;
    }
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if ((await isNamed(page)) && stable >= 3) {
      await sleep(1500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('에이전트 초안이 만들어지지 않았어요(시간 초과).');
};
// 에이전트 초안이 다 만들어질 때까지: 제목이 '새 에이전트' 에서 바뀌고 글이 더 늘지 않을 때
const untilBuilt = async (page) => {
  const t0 = Date.now();
  await sleep(4000);
  let last = -1;
  let stable = 0;
  while (Date.now() - t0 < 5 * 60 * 1000) {
    const named = await isNamed(page);
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if (named && stable >= 3) {
      await sleep(1500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('에이전트 초안이 만들어지지 않았어요(시간 초과).');
};

/* ───────────── A. 만들기 시작 (1-1-01 ~ 1-1-06) ───────────── */
async function partA(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click((p) => p.getByRole('button', { name: '에이전트', exact: true }).first(), {
    label: '에이전트 메뉴',
    hint: '왼쪽 메뉴에서 "플러그 인" 아래, "작업 영역" 위에 있는 "에이전트"예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-02');
  await s.click((p) => p.getByText('새 에이전트', { exact: true }).first(), {
    label: '새 에이전트',
    box: rowBox,
    hint: '열린 목록의 맨 아래쪽에 있는 "새 에이전트"예요. 바로 아래 "추가 에이전트 및 플러그인"과 헷갈리지 마세요.',
    settleMs: 5000,
  });
  s = step(rec, '1-1-03');
  await typed(s, page, (p) => p.getByRole('textbox').first(), AGENT_PROMPT, {
    label: 'Agent Builder 입력창',
    hint: '화면 가운데 큰 입력창이에요. "Agent Builder에 메시지 보내기"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 14,
  });
  s = step(rec, '1-1-04');
  if (process.env.HOL_ONB_NO_SITE) rec.log('  ! 시험 실행: 사이트 붙이기를 건너뛰어요(결과는 버려요).');
  else {
  await s.click((p) => p.getByRole('button', { name: '원본 추가 및 관리' }).first(), {
    label: '원본 추가 단추 (+)',
    hint: '입력창 왼쪽 아래의 + 단추예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByText('콘텐츠 추가', { exact: true }).first(), {
    label: '콘텐츠 추가',
    box: rowBox,
    hint: '열린 메뉴 맨 위의 "콘텐츠 추가"예요.',
    after: (p) => dlg(p).getByRole('tab', { name: '사이트', exact: true }).waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  await s.click((p) => dlg(p).getByRole('tab', { name: '사이트', exact: true }), {
    label: '사이트 탭',
    hint: '창 위쪽 탭 줄(전체 · 파일 · 모임 · 채팅 · 채널 · 사이트)에서 "사이트"예요.',
    settleMs: 3000,
  });
  await s.click((p) => dlg(p).getByRole('option', { name: new RegExp(SITE_NAME) }), {
    label: '별빛상사본사 사이트',
    hint: '목록에서 "별빛상사본사"라고 적힌 줄이에요.',
    settleMs: 2500,
  });
  }
  s = step(rec, '1-1-05');
  await s.click((p) => p.getByRole('button', { name: '원본 추가 및 관리' }).first(), {
    label: '원본 추가 단추 (+)',
    hint: '입력창 왼쪽 아래의 + 단추예요. 방금 붙인 사이트 이름 칩 아래에 있어요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByText('콘텐츠 추가', { exact: true }).first(), {
    label: '콘텐츠 추가',
    box: rowBox,
    hint: '열린 메뉴 맨 위의 "콘텐츠 추가"예요.',
    after: (p) => dlg(p).getByRole('tab', { name: '파일', exact: true }).waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  await s.click((p) => dlg(p).getByRole('tab', { name: '파일', exact: true }), {
    label: '파일 탭',
    hint: '창 위쪽 탭 줄에서 "전체" 바로 옆의 "파일"이에요.',
    settleMs: 3000,
  });
  await s.click((p) => dlg(p).getByRole('option', { name: new RegExp(GUIDE_FILE) }), {
    label: '별빛상사 온보딩 지침 파일',
    hint: '목록에서 "별빛상사 온보딩 지침"이라고 적힌 줄이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-06');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }), {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 검은 동그라미 화살표예요.',
    wait: { label: 'Agent Builder 가 요청을 읽는 중…', afterMs: 3000, ms: 6000, until: untilQuestion },
    settleMs: 1500,
  });
  if (!live(s) || (await SKIP_Q(page).count())) {
    await s.click(SKIP_Q, {
      label: '건너뛰기',
      hint: '질문 카드 맨 아래 오른쪽의 "건너뛰기"예요. 질문 문장은 매번 달라도 이 글자는 같아요.',
      wait: { label: '에이전트 초안을 만드는 중…', afterMs: 3000, ms: 8000, until: untilBuilt },
      settleMs: 2500,
    });
  } else rec.log('  ! 되묻는 질문 없이 초안이 바로 만들어졌어요(건너뛰기 액션 없음).');
}

/* ───────────── 구성 화면 도우미 ───────────── */
const REASON = (p) => p.getByText(/초 동안 추론됨/);
// Agent Builder 가 답을 다 쓸 때까지: 추론 표시가 base 보다 늘고, 화면 글이 3번(3초 간격) 같을 때
const untilReplied = (base, minMs = 8000) => async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(minMs);
  while (Date.now() - t0 < 6 * 60 * 1000) {
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if ((await REASON(page).count()) > base && stable >= 3) {
      await sleep(1500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('Agent Builder 의 답이 끝나지 않았어요(시간 초과).');
};
// 오른쪽 구성 창 안에서 안내(지침) 글 상자: 안에서 스크롤되는 <section>
const instrBox = async (page) => {
  const ok = await page.evaluate(() => {
    document.querySelectorAll('[data-hol-pick="instr"]').forEach((e) => e.removeAttribute('data-hol-pick'));
    const el = [...document.querySelectorAll('section')].find((e) => e.scrollHeight > e.clientHeight + 20 && e.getBoundingClientRect().x > 600 && e.getBoundingClientRect().width > 500);
    if (el) el.setAttribute('data-hol-pick', 'instr');
    return !!el;
  });
  if (!ok) throw new Error('안내 글 상자를 찾지 못했어요.');
  return page.locator('[data-hol-pick="instr"]');
};

/* ───────────── B. 안내 확인 · 기술 (1-1-07 ~ 1-1-12) ───────────── */
async function partB(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-07');
  await s.click(instrBox, {
    label: '안내 상자',
    hint: '오른쪽 구성 창 맨 위, 에이전트 이름 아래의 "안내" 글 상자예요. 상자 안쪽 아무 곳이나 눌러요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-08');
  await s.click((p) => p.getByRole('button', { name: /^추가$/ }).first(), {
    label: '기술 추가 단추',
    hint: '"기술" 칸 오른쪽 위의 "+ 추가" 단추예요(오른쪽의 작은 ▾ 가 아니라 글자가 있는 쪽).',
    after: (p) => dlg(p).getByRole('button', { name: '닫기' }).waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  await s.click((p) => dlg(p).getByRole('button', { name: '닫기' }), {
    label: '닫기(X)',
    hint: '기술 업로드 창 오른쪽 위의 X 단추예요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-09');
  await s.click((p) => p.getByRole('button', { name: /추가 옵션 더 보기/ }).first(), {
    label: '추가 옵션 (▾)',
    hint: '"기술" 칸의 "+ 추가" 단추 바로 오른쪽에 붙은 작은 ▾ 예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('menuitem', { name: '채팅을 사용하여 만들기' }), {
    label: '채팅을 사용하여 만들기',
    hint: '열린 메뉴의 첫 번째 항목이에요. 두 번째 "업로드"와 헷갈리지 마세요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-10');
  await s.input((p) => p.getByRole('textbox').first(), SKILL_PROMPT, {
    label: '왼쪽 채팅 입력창',
    hint: '왼쪽 아래 "Agent Builder에 메시지 보내기" 입력창이에요. 미리 적혀 있는 문장은 지우고(Ctrl+A) 아래 문장으로 바꿔 써요.',
    keysBefore: ['Control+A', 'Delete'],
    match: 'normalized',
    typeDelay: 14,
  });
  s = step(rec, '1-1-11');
  await s.click((p) => p.getByRole('button', { name: '원본 추가 및 관리' }).first(), {
    label: '원본 추가 단추 (+)',
    hint: '입력창 왼쪽 아래의 + 단추예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByText('콘텐츠 추가', { exact: true }).first(), {
    label: '콘텐츠 추가',
    box: rowBox,
    hint: '열린 메뉴 맨 위의 "콘텐츠 추가"예요.',
    after: (p) => dlg(p).getByRole('tab', { name: '파일', exact: true }).waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  await s.click((p) => dlg(p).getByRole('tab', { name: '파일', exact: true }), {
    label: '파일 탭',
    hint: '창 위쪽 탭 줄에서 "전체" 바로 옆의 "파일"이에요.',
    settleMs: 3000,
  });
  await s.click((p) => dlg(p).getByRole('option', { name: new RegExp(TEMPLATE_FILE) }), {
    label: '주간 업무 보고 양식 파일',
    hint: '목록에서 "주간 업무 보고 양식"이라고 적힌 줄이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-12');
  const base = live(s) ? await REASON(page).count() : 0;
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }), {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 검은 동그라미 화살표예요.',
    wait: { label: '기술을 만드는 중…', afterMs: 3000, ms: 8000, until: untilReplied(base, 12000) },
    settleMs: 2500,
  });
}

/* ───────────── C. 지식 · 미리 보기 · 만들기 (1-1-13 ~ 1-1-19) ───────────── */
// 오른쪽 구성 창 전체가 스크롤되는 요소(머리글 아래)에 표식을 붙여 Locator 로 돌려줘요
const configScroller = async (page) => {
  const ok = await page.evaluate(() => {
    document.querySelectorAll('[data-hol-pick="cfg"]').forEach((e) => e.removeAttribute('data-hol-pick'));
    const el = [...document.querySelectorAll('div')].find((e) => e.scrollHeight > e.clientHeight + 150 && getComputedStyle(e).overflowY !== 'visible' && e.getBoundingClientRect().x > 500 && e.getBoundingClientRect().width > 700);
    if (el) el.setAttribute('data-hol-pick', 'cfg');
    return !!el;
  });
  if (!ok) throw new Error('구성 창의 스크롤 영역을 찾지 못했어요.');
  return page.locator('[data-hol-pick="cfg"]');
};
const previewCard = (re) => (p) => p.locator('.webchat__basic-transcript button').filter({ hasText: re }).first();
// 같은 이름의 단추가 여러 개일 때(왼쪽 채팅 글 안의 "만들기" 와 위쪽 단추) 가장 오른쪽 것
const rightmostButton = (name) => async (page) => {
  const ok = await page.evaluate((nm) => {
    document.querySelectorAll('[data-hol-pick="rightmost"]').forEach((e) => e.removeAttribute('data-hol-pick'));
    const c = [...document.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || b.innerText || '').trim() === nm && b.getBoundingClientRect().width > 0);
    c.sort((a, b) => b.getBoundingClientRect().x - a.getBoundingClientRect().x);
    if (c[0]) c[0].setAttribute('data-hol-pick', 'rightmost');
    return !!c[0];
  }, name);
  if (!ok) throw new Error(`"${name}" 단추를 찾지 못했어요.`);
  return page.locator('[data-hol-pick="rightmost"]');
};
const previewInput = (p) => p.getByRole('textbox').last();
const TRANSCRIPT = '.webchat__basic-transcript';
// 미리 보기의 답이 다 올 때까지: 보낸 뒤 글이 base 보다 크게 늘고 12초 동안 그대로일 때
const untilPreviewAnswered = (baseLen) => async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(8000);
  while (Date.now() - t0 < 4 * 60 * 1000) {
    const len = await page.evaluate((sel) => (document.querySelector(sel)?.innerText ?? '').length, TRANSCRIPT);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if (len > baseLen + 250 && stable >= 4) {
      await sleep(1500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('미리 보기의 답이 오지 않았어요(시간 초과).');
};

async function partC(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-13');
  let region = await s.scrollArea(configScroller, { overlap: 120 });
  const knowledgeAdd = (p) => p.getByRole('button', { name: '지식 추가' }).first();
  try {
    await s.scroll(region, {
      reveal: knowledgeAdd,
      label: '구성 창 아래로 스크롤',
      hint: '오른쪽 구성 창 안쪽에서 마우스 휠을 아래로 굴려 "지식" 칸이 보이게 해요.',
    });
  } catch (e) {
    if (!/이미 다 보여요/.test(e.message)) throw e;
    rec.log('    ! 지식 칸이 처음부터 보여서 스크롤 액션은 생략했어요.');
  }
  await s.click(knowledgeAdd, {
    scroll: region,
    label: '지식 추가',
    hint: '"지식" 칸 안의 "+ 지식 추가" 단추예요. 점선 상자 한가운데 있어요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-14');
  await s.click((p) => p.getByText('지식', { exact: true }).first(), {
    label: '지식 제목',
    hint: '열린 선택 창 바깥, 위쪽의 "지식" 글자예요. 아무 곳이나 눌러 선택 창을 닫아요.',
    settleMs: 1500,
  });
  region = await s.scrollArea(configScroller, { overlap: 120, startAt: 'initial' });
  await s.scroll(region, {
    reveal: (p) => p.getByText('추천 프롬프트 추가', { exact: true }).first(),
    label: '구성 창 맨 아래로 스크롤',
    hint: '구성 창 안쪽을 끝까지 내려 "추천 프롬프트"까지 확인해요.',
  });
  s = step(rec, '1-1-15');
  await s.click((p) => p.getByRole('button', { name: /구성/ }).first(), {
    label: '구성 ▾ 단추',
    hint: '화면 위쪽 가운데의 "구성 ▾" 단추예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('menuitem', { name: '미리 보기' }), {
    label: '미리 보기',
    hint: '열린 메뉴의 "미리 보기"예요.',
    after: (p) => previewCard(/휴가/)(p).waitFor({ timeout: 60000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-16');
  await s.click(previewCard(/휴가/), {
    label: '휴가 신청 추천 카드',
    hint: '미리 보기 가운데에 줄지은 추천 카드 중 "휴가"가 들어간 카드예요. 카드 제목은 달라도 휴가를 다루는 카드를 눌러요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-17');
  await s.input(previewInput, VACATION_PROMPT, {
    label: '미리 보기 입력창',
    hint: '화면 아래 "메시지 입력" 칸이에요. 카드가 채워 준 문장을 지우고(Ctrl+A) 아래 문장으로 바꿔 써요.',
    keysBefore: ['Control+A', 'Delete'],
    match: 'normalized',
    typeDelay: 12,
  });
  s = step(rec, '1-1-18');
  const baseLen = live(s) ? await page.evaluate((sel) => (document.querySelector(sel)?.innerText ?? '').length, TRANSCRIPT) : 0;
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).last(), {
    label: '보내기 버튼',
    hint: '미리 보기 입력창 오른쪽 아래의 종이비행기 모양 단추예요.',
    wait: { label: '에이전트가 답을 쓰는 중…', afterMs: 3000, ms: 8000, until: untilPreviewAnswered(baseLen) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-19');
  await s.click(rightmostButton('만들기'), {
    label: '만들기 버튼',
    hint: '화면 오른쪽 위, 점·X 단추 왼쪽의 "만들기"예요.',
    wait: { label: '에이전트를 만드는 중…', afterMs: 2500, ms: 6000, until: untilDialog(/만들었/) },
    settleMs: 2000,
  });
}

/* ───────────── D. 공유 · 아이콘 · 모니터 · 카탈로그 (1-1-20 ~) ───────────── */
const untilDialog = (re, timeoutMs = 4 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  await sleep(2500);
  while (Date.now() - t0 < timeoutMs) {
    const t = await dlg(page).innerText().catch(() => '');
    if (re.test(t)) {
      await sleep(1200);
      return;
    }
    await sleep(2500);
  }
  throw new Error(`대화상자(${re})가 나타나지 않았어요(시간 초과).`);
};
// 위쪽 가운데 화면 전환 단추: 지금 화면 이름(구성 · 미리 보기 · 모니터)이 적혀 있어요
const modeButton = async (page) => {
  const ok = await page.evaluate(() => {
    document.querySelectorAll('[data-hol-pick="mode"]').forEach((e) => e.removeAttribute('data-hol-pick'));
    const b = [...document.querySelectorAll('button')].find((e) => /^(구성|미리 보기|모니터)$/.test((e.innerText || '').trim()) && e.getBoundingClientRect().y < 70 && e.getBoundingClientRect().x > 800);
    if (b) b.setAttribute('data-hol-pick', 'mode');
    return !!b;
  });
  if (!ok) throw new Error('화면 전환 단추를 찾지 못했어요.');
  return page.locator('[data-hol-pick="mode"]');
};
// 대화상자 맨 아래의 글자 단추(오른쪽 위 X 와 이름이 같아도 글자가 있는 쪽)
const dlgTextButton = (name) => async (page) => {
  let ok = false;
  for (let i = 0; i < 40 && !ok; i++) {
    ok = await page.evaluate((nm) => {
      document.querySelectorAll('[data-hol-pick="dlgbtn"]').forEach((e) => e.removeAttribute('data-hol-pick'));
      const d = [...document.querySelectorAll('[role="dialog"]')].pop();
      const b = d && [...d.querySelectorAll('button')].find((e) => (e.innerText || '').trim() === nm);
      if (b) b.setAttribute('data-hol-pick', 'dlgbtn');
      return !!b;
    }, name);
    if (!ok) await sleep(1000);
  }
  if (!ok) throw new Error(`대화상자의 "${name}" 단추를 찾지 못했어요.`);
  return page.locator('[data-hol-pick="dlgbtn"]');
};
const untilApplyEnabled = async (page) => {
  const t0 = Date.now();
  await sleep(4000);
  while (Date.now() - t0 < 3 * 60 * 1000) {
    if (await page.getByRole('button', { name: '적용', exact: true }).isEnabled().catch(() => false)) {
      await sleep(1500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('아이콘이 만들어지지 않았어요(시간 초과).');
};
async function partD(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-20');
  await s.click((p) => dlg(p).getByRole('button', { name: '공유', exact: true }), {
    label: '공유 단추',
    hint: '"에이전트를 만들었습니다!" 창 오른쪽 아래의 회색 "공유" 단추예요. 옆의 검은 "채팅 시작"과 헷갈리지 마세요.',
    after: (p) => dlg(p).getByRole('combobox').first().waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-21');
  await typed(s, page, (p) => dlg(p).getByRole('combobox').first(), SHARE_NAME, {
    label: '이름 입력칸',
    hint: '공유 창 맨 위의 "이름, 그룹 또는 이메일 추가" 칸이에요.',
    match: 'contains',
    typeDelay: 60,
    after: (p) => p.getByRole('option').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  await s.click((p) => p.getByRole('option').first(), {
    label: '동료 선택',
    hint: '입력칸 아래에 뜬 목록의 첫 번째 줄이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-22');
  await s.click((p) => dlg(p).getByRole('button', { name: '채팅 가능' }), {
    label: '권한 목록 (채팅 가능)',
    hint: '이름 칩 줄 오른쪽 끝, 말풍선 아이콘이 붙은 "채팅 가능" 단추예요.',
    settleMs: 1500,
  });
  await s.click((p) => p.getByRole('menuitemradio', { name: '채팅 가능' }), {
    label: '채팅 가능',
    hint: '열린 목록의 첫 번째 "채팅 가능"이에요. 두 번째 "편집할 수 있음"은 고르지 않아요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-23');
  await s.click((p) => dlg(p).getByRole('button', { name: '추가', exact: true }), {
    label: '추가 버튼',
    hint: '창 오른쪽 아래의 검은 "추가" 단추예요. 왼쪽 회색 "취소"가 아니에요.',
    settleMs: 4000,
  });
  s = step(rec, '1-1-24');
  await s.click(dlgTextButton('닫기'), {
    label: '닫기 단추',
    hint: '"에이전트가 공유되었습니다" 창의 왼쪽 회색 "닫기" 단추예요. 오른쪽 "채팅 링크 복사"는 누르지 않아요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-25');
  await s.click(modeButton, {
    label: '화면 전환 단추 (미리 보기 ▾)',
    hint: '화면 위쪽 가운데의 "미리 보기 ▾" 단추예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('menuitem', { name: '구성' }), {
    label: '구성',
    hint: '열린 목록의 맨 위 "구성"이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-26');
  await s.click((p) => p.getByRole('button', { name: '에이전트 아이콘 편집' }), {
    label: '에이전트 아이콘',
    hint: '구성 화면 맨 위, 에이전트 이름 왼쪽의 둥근 사각형 아이콘이에요.',
    after: (p) => p.getByRole('button', { name: '에이전트 세부 정보에서 생성' }).waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-27');
  await s.click((p) => p.getByRole('button', { name: '에이전트 세부 정보에서 생성' }), {
    label: '에이전트 세부 정보에서 생성',
    hint: '아이콘 아래의 "에이전트 세부 정보에서 생성" 글자 단추예요.',
    wait: { label: '아이콘을 만드는 중…', afterMs: 4000, ms: 8000, until: untilApplyEnabled },
    settleMs: 1500,
  });
  s = step(rec, '1-1-28');
  await s.click((p) => p.getByRole('button', { name: '적용', exact: true }), {
    label: '적용 버튼',
    hint: '창 오른쪽 아래의 검은 "적용" 단추예요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-29');
  await s.click(modeButton, {
    label: '화면 전환 단추 (구성 ▾)',
    hint: '화면 위쪽 가운데의 "구성 ▾" 단추예요.',
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('menuitem', { name: '모니터' }), {
    label: '모니터',
    hint: '열린 목록의 세 번째 "모니터"예요.',
    after: (p) => p.getByText('총 세션 수').waitFor({ timeout: 60000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-30');
  await s.click((p) => p.getByRole('button', { name: '더 보기', exact: true }).last(), {
    label: '에이전트 메뉴 (⋯)',
    hint: '화면 오른쪽 위, X 단추 왼쪽의 점 세 개(⋯) 단추예요.',
    after: (p) => p.getByRole('menuitem', { name: '조직 카탈로그에 제출' }).waitFor({ timeout: 30000 }),
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('menuitem', { name: '조직 카탈로그에 제출' }), {
    label: '조직 카탈로그에 제출',
    hint: '열린 메뉴의 세 번째 줄이에요.',
    after: (p) => dlg(p).getByRole('button', { name: '계속' }).waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-31');
  await s.click((p) => dlg(p).getByRole('button', { name: '계속', exact: true }), {
    label: '계속 버튼',
    hint: '창 오른쪽 아래의 검은 "계속" 단추예요. 왼쪽 "취소"가 아니에요.',
    settleMs: 3500,
  });
  s = step(rec, '1-1-32');
  await s.click((p) => dlg(p).getByRole('button', { name: '계속', exact: true }), {
    label: '계속 버튼',
    hint: '창 맨 아래 왼쪽의 검은 "계속" 단추예요. 오른쪽 "취소"가 아니에요.',
    settleMs: 5000,
  });
  s = step(rec, '1-1-33');
  await s.click(dlgTextButton('완료'), {
    label: '완료 버튼',
    hint: '"관리자 승인을 위해 제출됨" 창의 검은 "완료" 단추예요.',
    settleMs: 2500,
  });
}

/* ───────────── E. 신입 직원 시점 (1-1-34 ~) ───────────── */
const MAIL_SUBJECT_RE = /\[온보딩\] 별빛상사 신입/;
const mailRow = (p) => p.getByRole('option').filter({ hasText: MAIL_SUBJECT_RE }).first();

async function partE(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-34')) {
    await rec.goto('https://outlook.cloud.microsoft/mail/inbox', { settleMs: 9000 });
    await mailRow(page).waitFor({ timeout: 90000 });
    rec.invalidate();
  }
  // --redo 1-1-36.. 준비: 환영 메일의 링크가 여는 에이전트 소개 창(같은 탭)까지 기록 없이 이동해요
  if (rec.redo && rec.redo.from >= '1-1-36') {
    const titleId = /\/chat\/agent\/([^.]+)\./.exec(readCtx().agentChatUrl ?? '')?.[1];
    if (!titleId) throw new Error('ctx.json 의 agentChatUrl 에서 titleId 를 읽지 못했어요.');
    await rec.goto(`https://copilot.cloud.microsoft/plugins?titleId=${titleId}&pluginsTab=chat`, { settleMs: 3000 });
    await dlg(page).getByRole('button', { name: '열기', exact: true }).waitFor({ timeout: 90000 });
    rec.invalidate();
  }
  let s = step(rec, '1-1-34');
  await s.click(mailRow, {
    label: '환영 메일',
    hint: '받은편지함 맨 위쪽에서 제목이 "[온보딩] 별빛상사 신입 온보딩 에이전트를 소개해요"인 메일이에요.',
    after: (p) => p.getByRole('link', { name: '채팅에서 열기' }).first().waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-35');
  await s.click((p) => p.getByRole('link', { name: '채팅에서 열기' }).first(), {
    label: '채팅에서 열기 링크',
    hint: '열린 메일 본문 가운데의 파란 밑줄 글자 "채팅에서 열기"예요.',
    // 실제로는 새 탭으로 열려서, 같은 탭에서 같은 주소로 이동해 찍어요
    perform: async (loc, p) => {
      const href = await loc.getAttribute('href');
      await p.goto('about:blank');
      await p.goto(href, { waitUntil: 'domcontentloaded' });
    },
    after: async (p) => {
      // 링크는 에이전트 소개 창(열기)으로 열려요. 이미 쓴 적 있어 채팅이 바로 열리면 같은 소개 창 주소로 가요
      const openBtn = dlg(p).getByRole('button', { name: '열기', exact: true });
      for (let i = 0; i < 12; i++) {
        await sleep(3000);
        if (await openBtn.count()) break;
        if (i === 5 && /\/chat\/agent\//.test(p.url())) {
          const titleId = /\/chat\/agent\/([^.]+)\./.exec(p.url())?.[1];
          if (titleId) await p.goto(`https://copilot.cloud.microsoft/plugins?titleId=${titleId}&pluginsTab=chat`, { waitUntil: 'domcontentloaded' });
        }
      }
      await openBtn.waitFor({ timeout: 30000 });
    },
    settleMs: 3000,
  });
  s = step(rec, '1-1-36');
  await s.click((p) => dlg(p).getByRole('button', { name: '열기', exact: true }), {
    label: '열기 단추',
    hint: '에이전트 소개 창 위쪽, 이름 아래의 검은 "열기" 단추예요.',
    after: (p) => p.getByText('자세히 표시', { exact: true }).first().waitFor({ timeout: 60000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-37');
  await s.click((p) => p.getByText('자세히 표시', { exact: true }).first(), {
    label: '자세히 표시',
    hint: '입력창 아래 추천 카드들 오른쪽 아래의 "자세히 표시 ▾" 글자예요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-38');
  await s.click((p) => p.getByRole('button').filter({ hasText: /첫 5일/ }).first(), {
    label: '첫 5일 일정 카드',
    hint: '펼쳐진 추천 카드 중 "첫 5일"이 들어 있는 카드예요. 제목은 달라도 첫 주 일정을 다루는 카드를 눌러요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-39');
  await s.input((p) => p.getByRole('textbox').first(), FIRST_WEEK_PROMPT, {
    label: '채팅 입력창',
    hint: '화면 가운데 입력창이에요. 카드가 채워 준 문장을 지우고(Ctrl+A) 아래 문장으로 바꿔 써요.',
    keysBefore: ['Control+A', 'Delete'],
    match: 'normalized',
    typeDelay: 12,
  });
  s = step(rec, '1-1-40');
  const eBase = live(s) ? await page.evaluate(() => document.body.innerText.length) : 0;
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).first(), {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '에이전트가 답을 쓰는 중…', afterMs: 3500, ms: 8000, until: untilChatAnswered(eBase) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-41');
  const noMask = live(s) ? await page.addStyleTag({ content: '[role="feed"],[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' }) : null;
  // 입력창(채팅 맨 아래에 떠 있는 상자)은 스크롤 이미지의 이음새를 흔들어서 캡처하는 동안만 숨겨요
  if (live(s)) {
    await page.evaluate(() => {
      document.querySelectorAll('[data-hol-x="composer"]').forEach((e) => e.removeAttribute('data-hol-x'));
      const tb = document.querySelector('[class*="BebopLiteChatInput"]');
      for (let n = tb; n; n = n.parentElement) if (getComputedStyle(n).position === 'absolute') { n.setAttribute('data-hol-x', 'composer'); break; }
    });
  }
  try {
    const region = await s.scrollArea('[role="feed"]', { overlap: 220, hide: ['button[aria-label="맨 아래로 스크롤"]', '[data-hol-x="composer"]'] });
    await s.scroll(region, {
      reveal: (p) => p.getByRole('button', { name: '응답 복사' }).last(),
      label: '답변 맨 아래',
      hint: '답변 영역 안쪽에서 마우스 휠을 아래로 굴려 맨 아래 "복사" 단추가 보일 때까지 내려요.',
    });
  } finally {
    await noMask?.evaluate((el) => el.remove()).catch(() => {});
  }
}

// 채팅 답이 다 올 때까지: 글이 base 보다 크게 늘고 12초 동안 그대로일 때
const untilChatAnswered = (baseLen) => async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(10000);
  while (Date.now() - t0 < 5 * 60 * 1000) {
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if (len > baseLen + 300 && stable >= 4) {
      await sleep(2000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('에이전트의 답이 오지 않았어요(시간 초과).');
};
/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '말로 만들고 공유해서 써 보는 에이전트',
      summary: 'Agent Builder 로 신입 온보딩 에이전트를 만들고, 자료·기술을 붙여 미리 보기로 확인한 뒤 공유하고 신입 시점에서 써요.',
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
      if (PARTS.includes('E')) await partE(rec);
    } catch (e) {
      if (e?.name === 'StopCapture') throw e;
      rec.log(`  ✖ ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
      throw new StopCapture();
    }
  },
};
