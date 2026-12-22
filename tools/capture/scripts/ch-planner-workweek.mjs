// 챌린지 10 — "Copilot 과 Planner 로 한 주 운영하기 ① 월·화" 캡처 스크립트
//   node capture.mjs run ch-planner-workweek [--resume | --redo 1-1-05..1-1-08]
//   node capture.mjs finalize ch-planner-workweek
// 병렬 캡처라서 전용 프로필/포트: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch10  HOL_CDP_PORT=9558
// 시나리오는 모두 가상이에요(다온테크의 모바일 앱 "마이다온" 출시, 사내 AI 활용 발표회). 테넌트 준비:
//  - Planner 계획 "마이다온 앱 출시 계획"(작업 30개, 담당자 = 나), OneDrive 문서 3개(sample-data/generate-planner.mjs), 팀 "마이다온 출시팀"
// 환경 값(조직 계정 이름 정규식)은 레포에 두지 않고 out/ch-planner-workweek/ctx.json 의 corpPattern 에 둬요.
// 파트로 나눠 찍을 수 있어요: HOL_PW_PARTS=A(월요일) B(화요일 ① 계획 초안) C(② 초안 다듬기·저장) D(③ Planner 에서 공유·고정) E(④ 담당자 배정)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-planner-workweek';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

// ---- 입력 문구(복사 블록 = 실제 입력값). 데모와 같은 순서·같은 뜻의 한국어예요 ----
const PRIORITY_PROMPT = '마이다온 앱 출시 계획의 Planner 작업을 보여 주고, 이번 주에 무엇이 가장 급한지 우선순위를 정해 주세요. 메일, 채팅, 회의에서 후속 조치가 필요한 것도 포함해 주세요.';
const ADD_TASK_PROMPT = '마이다온 앱 출시 계획에 "Lisa Taylor에게 수정된 출시 브리프 받기" 작업을 추가해 주세요. 마감일은 이번 주 수요일(12월 2일)이고, 금요일 출시 검토 발표 자료에 쓸 수정된 브리프를 받는 작업이에요.';
const MAIL_PROMPT = 'Lisa Taylor에게 수정된 출시 브리프를 오늘 보내 달라고 요청하는 짧은 메일을 보내 주세요. 금요일 출시 검토 발표 자료에 영향이 있다고 알려 주세요.';
const WORKBACK_PROMPT = '사내 AI 활용 발표회 기획 요약 문서를 바탕으로, 발표회 날짜부터 거꾸로 일정을 계산해서 목표, 버킷, 명확한 날짜가 있는 계획을 만들어 주세요.';
const DETAIL_PROMPT = '방금 추가한 "Lisa Taylor에게 수정된 출시 브리프 받기" 작업의 마감일, 상태, 우선순위와 이어서 할 일을 알려 주세요.';
const NOTE_TEXT = '첫 리허설은 1월 12일에 진행해요.';
const GROUP_QUERY = 'Operations';
const ASSIGN_PROMPT = '프로그램과 콘텐츠에 관한 작업은 모두 Kai Carter에게 배정해 주세요.';
const SELECT_PROMPT = 'Executive Assistant인 Kai Carter를 선택할게요.';
const AGENT_HOME = 'https://copilot.cloud.microsoft/agents/project%20manager';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot 과 Planner 로 한 주 운영하기 ① 월·화',
    subtitle: '월요일에는 Copilot(업무 AI 도우미)에게 이번 주 급한 일의 순서를 묻고, 화요일에는 계획 도우미(Planner Agent)로 발표회 계획을 짜서 팀과 나눠요',
    thumbnailFromStep: '1-1-02',
    points: 150,
    estMinutes: 10,
    order: 10,
    category: 'copilot-cowork',
    tags: ['Planner', 'Planner Agent', 'Copilot 채팅', '계획'],
    summary: '월요일: Copilot 에게 급한 일의 순서를 묻고 할 일을 추가해요. 화요일: 계획 도우미로 발표회 계획을 짜서 Planner(할 일 정리 앱)에 저장하고 팀과 공유해요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(다온테크, 모바일 앱 "마이다온" 출시, 사내 AI 활용 발표회)와 입력 문구는 모두 가상이에요. 데모 테넌트에 Planner 계획 "마이다온 앱 출시 계획"(작업 30개)과 한국어 문서 3개를 직접 만들어 둔 뒤 그 위에서 실제로 실행한 화면이에요.',
          'AI 가 만드는 답변(우선순위 목록, 계획 초안 등)은 실행할 때마다 문장이 달라요. 안내 글은 그 문장에 기대지 않고 쓰였어요.',
          '참고 데모와 다른 점은 최종 보고서에 정리했어요(이 환경의 Copilot 채팅에는 "Planner 에서 작업 열기" 카드가 없고, 메일은 초안으로만 만들어져요 등).',
          '이 테넌트의 데모 사용자 이름·프로필 사진·파일/사이트 이름은 가리지 않고 그대로 보여요(테넌트 밖의 실제 조직 계정이 화면에 나오면 캡처를 멈추도록 했어요). 합성(편집)한 화면은 없어요.',
        ],
      },
    },
  });

// ---- 화면 도우미 ----
const PRIVACY = {}; // 가리는 것 없음 — 조직 계정(진짜 신원)이 DOM 에 나타나면 guardIdentity 가 캡처를 멈춰요
const guardIdentity = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) throw new Error('ctx.json 에 corpPattern(조직 계정 이름·메일 정규식)이 필요해요.');
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};

// 메뉴 줄·목록 줄 전체를 박스로: 글자(span)만 재면 줄보다 좁고 아이콘 쪽이 비어 보여요
const rowBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      const role = n.getAttribute('role');
      if (['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'listitem'].includes(role) || n.tagName === 'BUTTON' || n.tagName === 'A') {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    return null;
  });
  return r ?? rect;
};

const PARTS = (process.env.HOL_PW_PARTS ?? 'ABCDE').toUpperCase();
const STOP_BEFORE = process.env.HOL_PW_STOP_BEFORE ?? ''; // 이 스텝 id 를 만들자마자 멈춰요(그 스텝은 --resume 으로 이어 찍어요)
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

// ---- 설명 팝업: 처음 보는 사람 기준. 한 줄 뜻풀이(lead) → 무슨 일을 해 줘요 → 어디서 열어요 → 지금은 뭘 해요 ----
const card = (icon, title, text) => ({ icon, title, text });
const popup = (title, lead, items) => ({ title, lead, blocks: [{ t: 'cards', items }], confirmLabel: '알겠어요' });

const POPUP_COPILOT = popup('Copilot 은 뭐예요?', 'Copilot 은 문장으로 묻고 시키면 업무를 도와주는 AI(인공지능) 도우미예요.', [
  card('sparkle', '무슨 일을 해 줘요?', '내 메일·채팅·회의·파일을 참고해서 답해 주고, 문서나 메일 초안도 만들어 줘요.'),
  card('info', 'Planner 는 뭐예요?', 'Planner 는 해야 할 일을 카드로 만들어 담당자·마감일과 함께 한곳에 모아 보는 Microsoft 앱이에요.'),
  card('cursor', '어디서 열어요?', '웹 주소 copilot.cloud.microsoft 에서 열어요. Teams(회사 채팅 앱) 안의 Copilot 에서도 쓸 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '방금 입력한 문장을 보내서, 이번 주에 무엇부터 해야 하는지 물어볼 거예요.'),
]);
const POPUP_SOURCES = popup('출처 창은 뭐예요?', 'Copilot 이 답을 만들 때 읽은 자료의 목록이에요.', [
  card('info', '무엇이 나와요?', '메일, 문서, Planner 같은 자료 이름이 나와요. 답이 어디서 왔는지 확인할 수 있어요.'),
  card('cursor', '어디서 열어요?', '답변 맨 아래의 "출처" 단추를 누르면 오른쪽에 열려요.'),
  card('arrow-right', '지금은 뭘 해요?', '"Planner Plugin"(Copilot 이 Planner 를 읽을 때 쓰는 연결 기능)이 보이는지 찾아봐요.'),
]);
const POPUP_MAILCARD = popup('메일 초안 카드는 뭐예요?', 'Copilot 이 써 둔 메일을 보내기 전에 미리 보여 주는 카드예요.', [
  card('info', 'Outlook 은 뭐예요?', 'Outlook 은 회사 메일과 일정을 쓰는 Microsoft 앱이에요. 이 카드도 Outlook 과 이어져 있어요.'),
  card('file', '카드에는 뭐가 있어요?', '받는 사람, 제목, 내용이 있고 "보내기"와 "열기" 단추가 있어요.'),
  card('shield', '보내기 전에는요?', '"보내기"를 누르기 전에는 메일이 나가지 않아요. 내용을 읽어 보고 직접 보내요.'),
]);
const POPUP_PLUGINS = popup('플러그 인 화면은 뭐예요?', 'Copilot 에 붙여 쓰는 도우미와 추가 기능을 한곳에 모아 둔 화면이에요.', [
  card('layers', '무엇이 모여 있어요?', '에이전트(정해진 일을 대신 해 주는 도우미)와 다른 서비스와의 연결이 있어요.'),
  card('cursor', '어디서 열어요?', 'Copilot 왼쪽 메뉴의 "플러그 인"을 눌러요.'),
  card('arrow-right', '지금은 뭘 해요?', '"추가됨" 줄에서 Planner Agent(계획 도우미)를 찾아 열 거예요.'),
]);
const POPUP_AGENT = popup('Planner Agent 는 뭐예요?', 'Planner Agent(플래너 에이전트)는 Copilot 안에서 계획과 할 일을 대신 만들고 고쳐 주는 도우미예요.', [
  card('info', '에이전트가 뭐예요?', '에이전트는 Copilot 안에서 정해진 일을 대신 해 주는 도우미예요. 이 도우미는 Planner 일을 맡아요.'),
  card('sparkle', '무슨 일을 해 줘요?', '문서를 읽고 계획 초안을 만들고, 작업을 더하거나 고치고, 담당자를 정하고, 보고서도 써 줘요.'),
  card('cursor', '어디서 열어요?', 'Copilot 왼쪽 "플러그 인" 화면의 "추가됨" 줄에 있어요. Teams 안의 Copilot 에서도 열 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '발표회 날짜부터 거꾸로 세어 계획 초안을 만들어 달라고 부탁할 거예요.'),
]);
const POPUP_DRAFT = popup('계획 초안 카드는 뭐예요?', '저장하기 전에 먼저 보여 주는 계획의 미리 보기예요. 아직 Planner 에는 없어요.', [
  card('layers', '카드에는 뭐가 있어요?', '계획 이름, 목표, 버킷(작업을 종류별로 묶는 칸), 작업 카드가 날짜와 함께 있어요.'),
  card('file', '작업은 뭐예요?', '작업은 해야 할 일 하나를 적은 카드예요. 이름·기한(마감일)·담당자(맡을 사람)를 붙여요.'),
  card('check-circle', '저장하면요?', '카드 위의 "플랜 저장"을 누르면 Planner 에 진짜 계획이 만들어져요. 누르기 전에는 아무것도 바뀌지 않아요.'),
]);
const POPUP_SOURCEDOC = popup('오른쪽에 열린 문서는 뭐예요?', 'Planner Agent 가 계획을 만들 때 읽은 기획 요약 문서예요.', [
  card('file', 'Word 는 뭐예요?', 'Word 는 글 문서를 쓰는 Microsoft 앱이에요. 여기서는 Copilot 화면 안에서 미리 보여 줘요.'),
  card('check-circle', '왜 열어 봐요?', '계획이 엉뚱한 자료가 아니라 내가 쓴 문서에서 나왔는지 확인할 수 있어요.'),
  card('cursor', '어디서 열어요?', '답변 속 밑줄 친 문서 이름을 누르면 열려요. "Word에서 열기"로 Word 앱에서도 열 수 있어요.'),
]);
const POPUP_PLANNER_APP = popup('Planner 앱은 뭐예요?', 'Planner 는 해야 할 일을 카드로 만들어 담당자·마감일과 함께 한곳에 모아 보는 Microsoft 앱이에요.', [
  card('layers', '무엇을 모아 봐요?', '계획(플랜) 하나에 작업 카드를 모아 두고, 누가 언제까지 하는지 팀이 같이 봐요.'),
  card('panel-right', '화면은 어떻게 봐요?', '"보드"는 버킷(칸)별로 작업 카드를 나란히 보여 줘요. 위쪽 탭에서 "눈금"(표)·"일정"·"차트"로 바꿔 봐요.'),
  card('cursor', '어디서 열어요?', '웹 주소 planner.cloud.microsoft 에서 열어요. Teams 의 Planner 앱에서도 볼 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '방금 만든 계획이 보드에 나왔어요. 팀과 공유하고, 자주 쓰도록 목록에 고정해 볼 거예요.'),
]);
const POPUP_SHARE = popup('계획을 공유한다는 건 뭐예요?', '공유하면 같은 그룹 사람들이 이 계획을 함께 보고 쓸 수 있어요.', [
  card('users', '그룹은 뭐예요?', '그룹은 같은 일을 하는 사람들을 묶어 둔 모임이에요. 이름을 입력해서 찾아요.'),
  card('lock', '공유하기 전에는요?', '지금은 나만 쓰는 계획이에요. 공유해야 다른 사람이 보고 담당자도 될 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '운영 부서 그룹(Operations Department)을 찾아 "그룹과 공유"를 눌러요.'),
]);
const POPUP_FOCUS = popup('"포커스 지정"은 뭐예요?', '포커스 지정은 Planner Agent 에게 "이 계획 이야기를 해요"라고 알려 주는 칸이에요.', [
  card('info', '고르면 어떻게 돼요?', '이 대화는 고른 계획을 기준으로 작업을 찾고 바꿔요.'),
  card('layers', '왜 필요해요?', '계획이 여러 개일 때, 어느 계획의 일을 말하는지 정해 줘야 정확해요.'),
  card('arrow-right', '지금은 뭘 해요?', '열린 목록에서 방금 만든 발표회 계획을 골라요. 그다음 일을 맡을 사람(담당자) 정하기를 부탁할 거예요.'),
]);

const TEXT = {
  '1-1-01': {
    title: '이번 주 할 일을 Copilot 에게 묻기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '월요일 아침이에요. 오늘은 <b>가상의 회사 다온테크</b>에서 모바일 앱 "마이다온" 출시를 맡은 담당자가 되어 한 주를 보내 봐요.' },
      { t: 'p', html: '오늘은 <b>Copilot</b>(AI 도우미)에게 말로 시켜서 <b>Planner</b>(할 일 정리 앱)의 일을 다뤄 봐요.' },
      { t: 'p', html: 'Copilot 홈의 큰 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요. 입력하면 Copilot 설명이 나와요.' },
      { t: 'copy', label: '입력할 문장', text: PRIORITY_PROMPT },
      { t: 'note', tone: 'info', html: '"우선순위"는 무엇부터 해야 하는지 순서예요. "후속 조치"는 이어서 해야 할 일이에요. 다른 연습 자료와 섞이지 않게 계획 이름("마이다온 앱 출시 계획")을 문장에 넣었어요.' },
    ],
    actions: [{ popup: POPUP_COPILOT }],
  },
  '1-1-02': {
    title: '보내서 우선순위 받기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '입력창 오른쪽 아래의 <b>보내기</b>를 눌러요. Copilot 이 Planner 의 작업과 내 메일·채팅·회의를 함께 읽고 답을 만들어요. 잠깐 기다려요.' }],
  },
  '1-1-03': {
    title: '우선순위 답변 읽어 보기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '이번 주 우선순위가 정리됐어요. <b>마감일이 지난 작업</b>부터 순서대로 나열돼요. 답변 영역 안에서 <b>아래로 스크롤</b>해서 맨 아래 결론까지 읽어 봐요.' },
      { t: 'note', tone: 'info', html: '작업 이름과 마감일은 Planner 에서 왔고, 문장은 Copilot 이 정리한 거예요. 실행할 때마다 표현은 조금씩 달라요.' },
    ],
  },
  '1-1-04': {
    title: '답이 어디서 왔는지 출처 보기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '답변 아래의 <b>출처</b>를 누르면 Copilot 이 어떤 자료를 읽었는지 오른쪽에 보여 줘요. 설명을 읽은 뒤, 확인했으면 오른쪽 위의 <b>X</b>로 닫아요.' },
    ],
    actions: [{ popup: POPUP_SOURCES }],
  },
  '1-1-05': {
    title: 'Planner 에 작업 추가하라고 말하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '이제 말만 하면 Planner 에 작업이 만들어져요. 수정된 출시 브리프(출시 내용을 핵심만 적은 요약 문서)를 받아야 금요일 발표 자료를 끝낼 수 있어서, 그 일을 계획에 작업으로 추가해 달라고 해요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: ADD_TASK_PROMPT },
    ],
  },
  '1-1-06': {
    title: '작업이 추가됐는지 확인하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [{ t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 Planner 계획에 작업을 만들고, 이름·마감일·상태를 알려 줘요.' }],
  },
  '1-1-07': {
    title: '만든 작업의 세부 내용 물어보기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '방금 만든 작업이 Planner 에 제대로 들어갔는지 확인해요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: DETAIL_PROMPT },
      { t: 'note', tone: 'info', html: 'Planner 에 들어간 작업은 계획을 함께 쓰는 팀원들도 볼 수 있어요.' },
    ],
  },
  '1-1-08': {
    title: '작업 내용 확인하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. Copilot 이 Planner 에서 방금 만든 작업을 다시 읽어 상태, 마감일, 이어서 할 일을 알려 줘요.' }],
  },
  '1-1-09': {
    title: '바로 이어서 메일로 재촉하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '작업만 만들어 두면 잊기 쉬워요. 같은 대화에서 지금 바로 담당자에게 메일을 쓰도록 해요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: MAIL_PROMPT },
    ],
  },
  '1-1-10': {
    title: '메일 초안 만들기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Copilot 이 받는 사람을 회사 직원 목록에서 찾아, 보내기 전의 메일인 <b>메일 초안</b> 카드를 만들어 줘요.' },
    ],
    actions: [{ popup: POPUP_MAILCARD }],
  },
  '1-1-11': {
    title: '초안을 확인하고 메일 보내기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '카드의 받는 사람(<b>Lisa Taylor</b>)과 내용을 읽어 봐요. 금요일 발표 자료에 영향이 있다는 이유가 들어 있으면 돼요. 괜찮으면 카드의 <b>보내기</b>를 눌러요.' },
      { t: 'note', tone: 'tip', html: '월요일 정리: 먼저 묻고(우선순위), 바로 행동해요(작업 추가, 메일). 한 대화 안에서 모두 끝났어요.' },
    ],
  },
  // (1-1-12 는 비어 있어요: 초안 카드에서 바로 보내므로 내용을 다시 묻는 스텝을 뺐어요)
  '1-1-13': {
    title: '화요일, 플러그 인 메뉴 열기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '화요일이에요. 새 프로젝트가 생겼어요: <b>사내 AI 활용 발표회</b>. 날짜(2027년 1월 20일)는 이미 정해졌고, 이제 그 날짜에서 거꾸로 세어 일정을 짜야 해요.' },
      { t: 'p', html: '계획 만들기를 대신 해 주는 도우미인 <b>Planner Agent</b>(플래너 에이전트)를 써요. 도우미는 왼쪽 메뉴의 <b>플러그 인</b>(Copilot 에 붙여 쓰는 기능 모음)에 있어요. 눌러요.' },
    ],
    actions: [{ popup: POPUP_PLUGINS }],
  },
  '1-1-14': {
    title: 'Planner Agent 열기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '<b>추가됨</b> 목록에 <b>Planner Agent</b>가 있어요. 눌러서 열어요.' },
      { t: 'note', tone: 'info', html: '이 연습 환경에는 Planner Agent 가 미리 추가돼 있어요.' },
    ],
    actions: [{ popup: POPUP_AGENT }],
  },
  '1-1-15': {
    title: '발표회 계획을 거꾸로 짜 달라고 하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '빈 화면에서 시작하지 않고, 이미 써 둔 <b>기획 요약 문서</b>(행사의 목적과 일정을 적어 둔 Word 문서)를 바탕으로 계획을 만들게 해요. 문장 속 <b>버킷</b>은 작업을 종류별로 묶는 칸이에요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: WORKBACK_PROMPT },
    ],
  },
  '1-1-16': {
    title: '보내서 계획 초안 받기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. 문서를 읽고 계획을 만드느라 1~2분 걸려요. 결과는 저장 전의 <b>초안</b>(미리 써 본 안)이에요.' },
    ],
    actions: [{ popup: POPUP_DRAFT }],
  },
  '1-1-17': {
    title: '계획이 어떤 문서에서 왔는지 확인하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '답변 첫 문장에 밑줄 친 문서 이름 <b>사내 AI 활용 발표회 기획 요약</b>이 있어요. 눌러서 열어요.' },
    ],
    actions: [{ popup: POPUP_SOURCEDOC }],
  },
  '1-1-18': {
    title: '문서를 확인하고 닫기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '문서가 오른쪽에 열렸어요. 발표회의 목적, 목표, 준비 영역이 보여요. 아래쪽에는 <b>반드시 지켜야 하는 일정</b> 표가 있어요. 이 표의 날짜가 계획에 그대로 들어갔는지 확인할 수 있어요. 다 봤으면 오른쪽 위의 <b>닫기</b>를 눌러요.' },
    ],
  },
  '1-1-19': {
    title: '계획 카드에서 작업 하나 열어 보기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '아직 저장 전인 계획 초안이 카드로 보여요. 카드 안에서 <b>최종 리허설</b> 작업을 찾아, 줄 오른쪽의 <b>작업 세부 정보 표시</b>(작업 내용을 펼치는 단추)를 눌러요.' },
      { t: 'note', tone: 'tip', html: '카드 위에서 바로 고칠 수 있어요. 문서에 정해진 날짜는 그대로 두는 게 좋아요.' },
    ],
  },
  '1-1-20': {
    title: '기한 바꾸기 ① 기한 칸 누르기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [{ t: 'p', html: '경험상 리허설은 일찍 한 번 해 봐야 해요. 이 작업의 <b>기한</b>(마감일) 칸을 눌러 날짜를 바꿔요.' }],
  },
  '1-1-21': {
    title: '기한 바꾸기 ② 날짜 고르기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [{ t: 'p', html: '달력이 열렸어요. <b>12일</b>(1월 12일)을 눌러요. 첫 리허설을 일주일 앞당기는 거예요.' }],
  },
  '1-1-22': {
    title: '바꾼 이유를 메모로 남기기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '날짜를 바꾼 이유를 작업 카드의 <b>메모</b>에 적어 두면 팀원이 이유를 알 수 있어요. 메모 칸을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: NOTE_TEXT },
    ],
  },
  '1-1-23': {
    title: '계획 저장하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [{ t: 'p', html: '초안이 마음에 들어요. 카드 위쪽의 <b>플랜 저장</b>(계획 저장)을 눌러 진짜 Planner 계획으로 만들어요.' }],
  },
  '1-1-24': {
    title: '새 계획을 Planner 에서 열기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '저장됐어요! 답변에 <b>Planner에서 계획 열기</b> 링크가 생겼어요. 눌러서 Planner 앱을 열어요.' },
      { t: 'note', tone: 'info', html: 'Planner Agent 는 저장한 뒤 문서에 정해진 날짜(최종 리허설 1월 19일)와 달라진 점도 알려 줘요. 우리가 일부러 첫 리허설을 1월 12일로 앞당긴 거라 괜찮아요. Planner 는 새 창(탭)으로 열려요.' },
    ],
    actions: [{ popup: POPUP_PLANNER_APP }],
  },
  '1-1-25': {
    title: '팀과 공유하기 ① 공유 단추',
    url: 'planner.cloud.microsoft',
    body: [{ t: 'p', html: '새 계획이 Planner 에 만들어졌어요. 버킷(칸)별로 작업 카드가 보드에 보여요. 이제 팀과 함께 보려고 해요. 오른쪽 위의 <b>공유</b>를 눌러요.' }],
  },
  '1-1-26': {
    title: '팀과 공유하기 ② 공유 고르기',
    url: 'planner.cloud.microsoft',
    body: [{ t: 'p', html: '열린 메뉴에서 <b>공유</b>를 눌러요.' }],
    actions: [{ popup: POPUP_SHARE }],
  },
  '1-1-27': {
    title: '팀과 공유하기 ③ 팀 이름 입력',
    url: 'planner.cloud.microsoft',
    body: [
      { t: 'p', html: '이 발표회는 운영 부서가 함께 준비해요. 그룹 이름 칸에 <b>Operations Department</b>(운영 부서)의 앞부분을 입력해요.' },
      { t: 'copy', label: '입력할 글자', text: GROUP_QUERY },
    ],
  },
  '1-1-28': {
    title: '팀과 공유하기 ④ 팀 고르기',
    url: 'planner.cloud.microsoft',
    body: [{ t: 'p', html: '목록에 나온 <b>Operations Department</b>를 눌러요.' }],
  },
  '1-1-29': {
    title: '팀과 공유하기 ⑤ 그룹과 공유',
    url: 'planner.cloud.microsoft',
    body: [{ t: 'p', html: '<b>그룹과 공유</b>를 눌러요. 이 팀 사람들이 모두 이 계획을 볼 수 있게 돼요.' }],
  },
  '1-1-30': {
    title: '공유 창 닫기',
    url: 'planner.cloud.microsoft',
    body: [{ t: 'p', html: '공유가 끝났어요. 창을 <b>닫아요</b>.' }],
  },
  '1-1-31': {
    title: '자주 쓰는 계획으로 고정하기',
    url: 'planner.cloud.microsoft',
    body: [
      { t: 'p', html: '이 계획을 쉽게 찾도록 계획 이름 옆의 <b>고정</b> 단추를 눌러요. 고정하면 왼쪽 목록에 계속 남아서 다음에 바로 열 수 있어요.' },
      { t: 'note', tone: 'info', html: '고정이 끝나면 Planner 탭을 닫고 Copilot 으로 돌아와요. Planner Agent 의 새 대화 화면이 열려요.' },
    ],
  },
  '1-1-32': {
    title: '담당자 정하기 ① 계획 선택 칸 누르기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: 'Planner Agent 의 새 대화 화면으로 돌아왔어요. 이제 일을 나눠 줄 차례예요. 먼저 어느 계획 이야기인지 알려 줘야 해요. 화면 위쪽의 <b>플랜 선택</b> 칸(포커스 지정)을 눌러요.' },
    ],
    actions: [{ popup: POPUP_FOCUS }],
  },
  '1-1-33': {
    title: '담당자 정하기 ② 계획 고르기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [{ t: 'p', html: '목록에서 방금 만든 <b>사내 AI 활용 발표회 2027</b>을 눌러요. 그러면 이 대화는 이 계획에 대해서만 이어져요.' }],
  },
  '1-1-34': {
    title: '말로 담당자 정하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '작업마다 맡을 사람을 정하는 일을 <b>배정</b>이라고 해요. 이것도 말로 시키면 돼요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: ASSIGN_PROMPT },
    ],
  },
  '1-1-35': {
    title: '보내서 배정 요청하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. 이름이 같은 사람이 둘이면 Planner Agent 가 마음대로 고르지 않고 <b>어느 분인지 되물어요</b>.' },
    ],
  },
  '1-1-36': {
    title: '어느 분인지 알려 주기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '회사에 Kai Carter 가 두 분 있다고 되물었어요. 입력창을 눌러 아래 문장을 <b>직접 입력</b>해서 어느 분인지 알려 주세요.' },
      { t: 'copy', label: '입력할 문장', text: SELECT_PROMPT },
      { t: 'note', tone: 'info', html: '되묻는 문장은 실행할 때마다 조금씩 달라요. 직책이 적힌 쪽(Executive Assistant, 경영진 비서)을 고르면 돼요.' },
    ],
  },
  '1-1-37': {
    title: '배정 초안 확인하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Planner Agent 가 어떤 작업을 Kai Carter 에게 맡길지 정리한 <b>확인 카드</b>를 보여 줘요. 아직 바뀐 것은 없어요.' },
    ],
  },
  '1-1-38': {
    title: '변경 내용 저장하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '카드를 읽고 맞으면 <b>변경 내용 저장</b>을 눌러요. 그러면 Planner 의 실제 작업에 담당자가 정해져요.' },
    ],
  },
  '1-1-39': {
    title: '저장 결과 확인하기',
    url: 'copilot.cloud.microsoft/agents/planner',
    body: [
      { t: 'p', html: '저장이 끝났어요. 답변 맨 위에 <b>저장했습니다…</b>라는 문장이 나와요. 프로그램 관련 작업 5개가 모두 <b>Kai Carter</b>에게 배정됐고, 저장한 뒤 Planner 에서도 배정 상태를 다시 확인했다는 뜻이에요. 아래 카드에는 Kai Carter 에게 배정된 작업이 날짜와 함께 나와요.' },
      { t: 'p', html: '결과를 확인했으면 그 <b>문장을 눌러요</b>.' },
      { t: 'note', tone: 'tip', html: '화요일 정리: 마감일에서 거꾸로 계획을 만들고, 카드에서 다듬고, 팀과 공유한 뒤, 말로 담당자를 정했어요.' },
    ],
  },
};

// 섹션 시작 설명 화면 (finalize 때 적용돼요)
export const sectionIntros = {
  '1-1': {
    title: '월요일에는 묻고, 화요일에는 계획을 짜요',
    lead: '가상의 회사 다온테크에서 한 주를 보내며, 업무 AI 도우미와 할 일 정리 앱을 써 봐요.',
    blocks: [
      {
        t: 'cards',
        title: '먼저 알아 둘 말',
        items: [
          { icon: 'sparkle', title: 'Copilot', text: '문장으로 묻고 시키면 업무를 도와주는 Microsoft 의 AI 도우미예요.' },
          { icon: 'layers', title: 'Planner', text: '해야 할 일을 카드로 만들어 담당자·마감일과 함께 한곳에 모아 보는 Microsoft 앱이에요.' },
          { icon: 'hand', title: '에이전트', text: 'Copilot 안에서 정해진 일을 대신 해 주는 도우미예요. 오늘은 Planner 일을 맡는 도우미를 써요.' },
        ],
      },
      {
        t: 'flow',
        title: '오늘 해 볼 일',
        items: [
          { icon: 'chat', title: '월요일 ①', text: 'Copilot 에게 이번 주 급한 일의 순서 묻기' },
          { icon: 'check-circle', title: '월요일 ②', text: '말로 할 일 추가하고 메일 초안(보내기 전 메일) 만들기' },
          { icon: 'sparkle', title: '화요일 ①', text: '계획 도우미로 발표일부터 거꾸로 계획 짜기' },
          { icon: 'users', title: '화요일 ②', text: '팀과 공유하고 일 맡을 사람 정하기' },
        ],
      },
      { t: 'note', tone: 'info', html: '코드는 쓰지 않아요. 전부 <b>말로 시키고, 화면에서 확인</b>해요. 앱이나 도우미가 처음 나올 때마다 <b>설명 창</b>이 열려서 무엇인지 알려 줘요. 이 챌린지는 두 편 중 첫 번째(월·화)예요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

// finalize 가 이 글들을 lab.json 에 다시 적용해요(재촬영 없이 안내·설명 창만 고칠 수 있어요)
export const stepTexts = TEXT;

const step = (rec, id) => {
  const s = rec.step({ id, ...TEXT[id] });
  if (STOP_BEFORE && id === STOP_BEFORE && live(s)) throw new Error(`멈춤 요청(HOL_PW_STOP_BEFORE=${id}) — --resume 으로 이어 찍어요`);
  return s;
};

let lastPrompt = '';
// 입력칸을 먼저 눌러 포커스를 둔 뒤 천천히 쳐요 (누르자마자 치면 앞 글자가 빠지는 일이 있어요)
const typed = async (s, page, target, text, o) => {
  lastPrompt = text;
  if (live(s)) {
    const loc = (typeof target === 'function' ? await target(page) : page.locator(target)).first();
    await loc.click();
    await sleep(800);
  }
  return s.input(target, text, { ...o, noClick: true, preDelay: 300 });
};

/* ───────────── 대기 조건 ───────────── */
// 채팅 답이 다 올 때까지: 방금 보낸 질문 뒤로 답이 충분히 이어지고, 대화 글이 12초 동안 그대로이고, 생성 중지 단추가 없을 때
// (오른쪽 "원본" 창의 글 길이나 좋아요 단추 개수는 답마다 바뀌거나 지워져서 믿을 수 없어요 — 대화 영역([role=feed])만 봐요)
const APPROVE = /^(확인|한 번만 허용)$/;
const approveBtn = (p) => p.locator('[role="feed"]').getByRole('button', { name: APPROVE }).last();
const untilChatAnswered = ({ card = false } = {}) => async (page) => {
  const key = lastPrompt.slice(0, 18);
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(10000);
  while (Date.now() - t0 < 6 * 60 * 1000) {
    const feed = await page.evaluate(() => (document.querySelector('[role="feed"]') ?? document.body).innerText);
    const i = feed.lastIndexOf(key);
    const after = i >= 0 ? feed.length - i - key.length : 0;
    stable = feed.length === last ? stable + 1 : 0;
    last = feed.length;
    // Copilot 이 도구를 쓰기 전에 사람의 허락을 물으면 카드가 떠 있는 채로 멈춰요
    if (await approveBtn(page).count()) {
      if (!card) throw new Error('도구 허용 카드가 떠 있어요 — 이 단계에 허용 클릭을 넣어야 해요.');
      await sleep(2500);
      return;
    }
    const generating = await page.getByRole('button', { name: /중지|Stop/ }).count();
    if (after > 150 && stable >= 4 && !generating) {
      await sleep(2000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('Copilot 의 답이 오지 않았어요(시간 초과).');
};
// 보내기 뒤 카드의 "보내는 중…" 표시가 사라질 때까지(카드는 위젯 iframe 안이라 모든 프레임의 글을 봐요)
const untilMailSent = async (page) => {
  const t0 = Date.now();
  await sleep(6000);
  while (Date.now() - t0 < 60000) {
    let sending = false;
    for (const f of page.frames()) {
      const t = await f.evaluate(() => document.body?.innerText ?? '').catch(() => '');
      if (/보내는 중/.test(t)) sending = true;
    }
    if (!sending) break;
    await sleep(2000);
  }
  await sleep(2500);
};
// 채팅 답이 깨진 글(영어 찌꺼기)로 오면 다시 찍어야 해요
const assertNotGarbled = async (page) => {
  const feed = await page.evaluate(() => (document.querySelector('[role="feed"]') ?? document.body).innerText);
  if (/malformed|Need exact|final concise|tag is/i.test(feed.slice(-1500))) throw new Error('Copilot 의 답이 깨져서 왔어요 — 다시 찍어요.');
};
// 보내기를 누르고, 허락 카드가 뜨면 그때마다 허용을 눌러 답이 끝날 때까지 가요
const sendAndApprove = async (s, page, o) => {
  await s.click(sendBtn, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { ...o.wait, until: untilChatAnswered({ card: true }) },
    settleMs: 2500,
  });
  for (let i = 0; i < 3 && live(s); i++) {
    if (!(await approveBtn(page).count())) break;
    await s.click(approveBtn, {
      label: '허용 단추',
      hint: '답변 영역에 나타난 카드의 왼쪽 아래 "확인"(또는 "한 번만 허용") 단추예요. 옆의 "취소"가 아니에요.',
      wait: { label: '허용한 뒤 이어서 일하는 중…', afterMs: 3000, ms: 7000, until: untilChatAnswered({ card: true }) },
      settleMs: 2500,
    });
  }
  if (live(s)) await assertNotGarbled(page);
};
const composer = (p) => p.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }).first();
const sendBtn = (p) => p.getByRole('button', { name: '보내기', exact: true }).first();
const bodyLen = (page) => page.evaluate(() => document.body.innerText.length);
// 채팅 입력창을 감싼 떠 있는(absolute/fixed/sticky) 상자에 표시를 달아요
const markComposer = (page) =>
  page.evaluate(() => {
    document.querySelectorAll('[data-hol-x="composer"]').forEach((e) => e.removeAttribute('data-hol-x'));
    const tb = [...document.querySelectorAll('[role="textbox"]')].pop();
    for (let n = tb; n && n !== document.body; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (['absolute', 'fixed', 'sticky'].includes(pos)) {
        n.setAttribute('data-hol-x', 'composer');
        return true;
      }
    }
    return false;
  });

/* ───────────── A. 월요일: Copilot 채팅에서 Planner (1-1-01 ~ 1-1-10) ───────────── */
async function partA(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await typed(s, page, composer, PRIORITY_PROMPT, {
    label: 'Copilot 입력창',
    hint: '화면 가운데 큰 입력창이에요. "Copilot에 메시지 보내기"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-02');
  let base = live(s) ? await bodyLen(page) : 0;
  await sendAndApprove(s, page, { wait: { label: 'Copilot 이 Planner 작업을 읽는 중…', afterMs: 3500, ms: 8000 } });
  s = step(rec, '1-1-03');
  const noMask = live(s) ? await page.addStyleTag({ content: '[role="feed"],[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' }) : null;
  // 입력창(채팅 맨 아래에 떠 있는 상자)은 스크롤 이미지의 이음새를 흔들어서 캡처하는 동안만 숨겨요
  if (live(s)) await markComposer(page);
  try {
    const region = await s.scrollArea('[role="feed"]', { overlap: 220, hide: ['button[aria-label="맨 아래로 스크롤"]', '[data-hol-x="composer"]'] });
    await s.scroll(region, {
      reveal: (p) => p.getByRole('button', { name: /^출처/ }).last(),
      label: '답변 맨 아래',
      hint: '답변 영역 안쪽에서 마우스 휠을 아래로 굴려 맨 아래 "출처" 단추가 보일 때까지 내려요.',
    });
  } finally {
    await noMask?.evaluate((el) => el.remove()).catch(() => {});
  }
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('button', { name: /^출처/ }).last(), {
    label: '출처 단추',
    hint: '답변 맨 아래, 좋아요·싫어요 단추 오른쪽의 "출처"예요.',
    settleMs: 3000,
  });
  // 열린 "원본" 창의 X(닫기): 오른쪽 위 구석
  await s.click([1548, 12, 32, 30], {
    label: '원본 창 닫기',
    hint: '오른쪽에 열린 "원본" 창의 맨 오른쪽 위에 있는 X 단추예요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-05');
  await typed(s, page, composer, ADD_TASK_PROMPT, {
    label: 'Copilot 입력창',
    hint: '화면 아래의 입력창이에요. "Copilot에 메시지 보내기"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-06');
  base = live(s) ? await bodyLen(page) : 0;
  await sendAndApprove(s, page, { wait: { label: 'Planner 에 작업을 만드는 중…', afterMs: 3500, ms: 7000 } });
  s = step(rec, '1-1-07');
  await typed(s, page, composer, DETAIL_PROMPT, {
    label: 'Copilot 입력창',
    hint: '화면 아래의 입력창이에요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-08');
  base = live(s) ? await bodyLen(page) : 0;
  await sendAndApprove(s, page, { wait: { label: 'Planner 에서 작업 정보를 읽는 중…', afterMs: 3500, ms: 7000 } });
  s = step(rec, '1-1-09');
  await typed(s, page, composer, MAIL_PROMPT, {
    label: 'Copilot 입력창',
    hint: '화면 아래의 입력창이에요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-10');
  base = live(s) ? await bodyLen(page) : 0;
  await sendAndApprove(s, page, { wait: { label: 'Outlook 메일 초안을 만드는 중…', afterMs: 3500, ms: 7000 } });
  s = step(rec, '1-1-11');
  // 메일 카드는 위젯 iframe 안에 그려져서 화면 좌표로 눌러요(카드 왼쪽 아래의 검은 "보내기"). 위젯 상자 위치에서 계산해요(채팅 폭에 따라 달라져요)
  let sendBox = [0, 0, 10, 10];
  if (live(s)) {
    await sleep(2500);
    const r = await page.locator('iframe[src*="widget-renderer"]').last().boundingBox();
    if (!r) throw new Error('메일 카드(위젯)를 찾지 못했어요.');
    sendBox = [Math.round(r.x + 26), Math.round(r.y + r.height - 59), 87, 32];
  }
  await s.click(sendBox, {
    label: '메일 카드의 보내기',
    hint: '답변 위쪽 Outlook 메일 카드 왼쪽 아래의 검은 "보내기" 단추예요. (입력창 옆의 동그란 화살표와 헷갈리지 마세요.)',
    wait: { label: '메일을 보내는 중…', afterMs: 2500, ms: 6000, until: untilMailSent },
    settleMs: 2500,
  });
}

/* ───────────── 화요일 도우미 ───────────── */
const pluginsLink = (p) => p.getByRole('link', { name: '플러그 인', exact: true }).or(p.getByRole('button', { name: '플러그 인', exact: true })).first();
const agentTile = (p) => p.getByText('Planner Agent', { exact: true }).first();
// 플러그 인 카드(아이콘+이름)는 글자만 재면 작아서, 클릭 가능한(cursor:pointer) 가장 가까운 상자를 박스로 써요
const tileBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      if (getComputedStyle(n).cursor === 'pointer') {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    return null;
  });
  return r ?? { x: rect.x - 20, y: rect.y - 70, width: rect.width + 40, height: rect.height + 80 };
};
const agentInput = (p) => p.getByRole('textbox').first();
const agentComposer = (p) => p.getByRole('textbox', { name: /메시지 보내기/ }).last();
const sendAgent = (p) => p.getByRole('button', { name: /보내기/ }).last();
const rehearsalRow = (p) => p.locator('li').filter({ has: p.locator('input[value="최종 리허설"]') }).first();

// 어떤 단추가 나타날 때까지(그리고 글이 더 안 늘 때까지) 기다려요
const untilButton = (name, { gone = false, minMs = 15000 } = {}) => async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(minMs);
  while (Date.now() - t0 < 6 * 60 * 1000) {
    const len = await page.evaluate(() => document.body.innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    const n = await page.getByRole('button', { name }).count();
    if ((gone ? n === 0 : n > 0) && stable >= 3 && !(await page.getByRole('button', { name: /중지|Stop/ }).count())) {
      await sleep(2000);
      return;
    }
    await sleep(3000);
  }
  throw new Error(`기다리던 화면이 오지 않았어요(시간 초과): ${name}`);
};

// 새 탭으로 열리는 링크: 새 탭을 기록 대상(rec.page)으로 바꿔요
const openInNewTab = (rec) => async (loc, p) => {
  const [np] = await Promise.all([p.context().waitForEvent('page', { timeout: 30000 }), loc.click()]);
  await np.waitForLoadState('domcontentloaded').catch(() => {});
  rec.copilotPage = p;
  rec.page = np;
  await np.bringToFront();
};

const navCopilotHome = async (rec) => {
  await newPage(rec);
  rec.invalidate();
};
const needNav = (rec, firstId) => (rec.redo ? rec.redo.from === firstId : rec.resuming ? !rec.completed.has(firstId) : !PARTS.includes('A'));

/* ───────────── B. 화요일: Planner Agent 열고 계획 초안 받기 (1-1-13 ~ 1-1-16) ───────────── */
async function partB(rec) {
  const page = rec.page;
  if (needNav(rec, '1-1-13')) await navCopilotHome(rec);
  let s = step(rec, '1-1-13');
  await s.click(pluginsLink, {
    label: '플러그 인 메뉴',
    hint: '왼쪽 메뉴에서 "자동화" 아래, "에이전트" 위에 있는 "플러그 인"이에요.',
    after: async (p) => {
      await sleep(3000);
      const t = p.getByText('채팅', { exact: true }).first();
      if (await t.count()) await t.click({ force: true }).catch(() => {});
      await sleep(2000);
    },
    settleMs: 2500,
  });
  s = step(rec, '1-1-14');
  await s.click(agentTile, {
    label: 'Planner Agent',
    box: tileBox,
    hint: '"추가됨" 줄에서 보라색 하트 모양 아이콘 아래에 "Planner Agent"라고 적힌 카드예요.',
    perform: async (loc, p) => {
      const b = await tileBox(loc, await loc.boundingBox());
      await p.mouse.click(b.x + b.width / 2, b.y + 28);
    },
    after: (p) => agentInput(p).waitFor({ timeout: 60000 }),
    settleMs: 3500,
  });
  s = step(rec, '1-1-15');
  await typed(s, rec.page, agentInput, WORKBACK_PROMPT, {
    label: 'Planner Agent 입력창',
    hint: '화면 가운데 큰 입력창이에요. "채팅을 시작하여 작업과 계획을 관리하세요"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-16');
  await s.click(sendAgent, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '문서를 읽고 계획을 만드는 중…', afterMs: 4000, ms: 8000, until: untilButton('플랜 저장', { minMs: 25000 }) },
    settleMs: 2500,
  });
}

/* ───────────── C. 화요일: 출처 확인 · 초안 다듬기 · 저장 (1-1-17 ~ 1-1-23) ───────────── */
async function partC(rec) {
  let s = step(rec, '1-1-17');
  await s.click((p) => p.getByRole('link', { name: /기획 요약/ }).first(), {
    label: '출처 문서 이름',
    hint: '답변 첫 문장에서 밑줄이 쳐진 "사내 AI 활용 발표회 기획 요약"이에요.',
    after: () => sleep(9000),
    settleMs: 3000,
  });
  s = step(rec, '1-1-18');
  await s.click([1547, 13, 34, 32], {
    label: '문서 닫기',
    hint: '오른쪽에 열린 문서 창의 맨 오른쪽 위 구석에 있는 X(닫기) 단추예요.',
    after: () => sleep(3000),
    settleMs: 2500,
  });
  s = step(rec, '1-1-19');
  await s.click((p) => rehearsalRow(p).getByRole('button', { name: '작업 세부 정보 표시' }), {
    label: '작업 세부 정보 표시',
    hint: '계획 카드 안에서 "최종 리허설" 줄을 찾아, 그 줄 왼쪽에 있는 작은 ▾ 단추예요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-20');
  await s.click((p) => rehearsalRow(p).getByRole('button', { name: /^기한/ }), {
    label: '기한 칸',
    hint: '최종 리허설 줄에서 날짜가 적힌 칩 중 오른쪽(기한)이에요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-21');
  await s.click((p) => p.getByRole('button', { name: '12, 1월, 2027' }).first(), {
    label: '12일',
    hint: '열린 달력에서 12 라고 적힌 칸이에요. 19일 위쪽 줄(둘째 줄 아래)에 있어요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-22');
  await typed(s, rec.page, (p) => rehearsalRow(p).locator('[contenteditable]').last(), NOTE_TEXT, {
    label: '메모 칸',
    hint: '최종 리허설 작업 맨 아래, 작업 설명(메모) 글이 적힌 줄이에요. 눌러서 끝에 이어 써요.',
    keysBefore: ['Control+End'],
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-23');
  await s.click((p) => p.getByRole('button', { name: '플랜 저장' }).last(), {
    label: '플랜 저장 단추',
    hint: '계획 카드 위쪽 오른쪽의 검은 "플랜 저장" 단추예요.',
    wait: { label: '계획을 저장하는 중…', afterMs: 3000, ms: 6000, until: untilButton('플랜 저장', { gone: true, minMs: 12000 }) },
    settleMs: 2500,
  });
}

/* ───────────── D. 화요일: Planner 에서 공유 · 고정 (1-1-24 ~ 1-1-31) ───────────── */
// --redo/--resume 으로 24 이후부터 이어 찍을 때: 새 탭으로 계획을 다시 열고(오래된 Planner 탭은 클릭이 안 먹어요), 그 스텝 직전 화면까지 기록 없이 만들어 둬요
async function restorePlanner(rec) {
  const firstId = rec.redo?.from ?? '';
  if (!firstId || firstId <= '1-1-24' || firstId > '1-1-31') return;
  const ctx = rec.page.context();
  // 돌아갈 Copilot 탭(저장 확인 답변이 있는 Planner Agent 대화)
  const agentUrl = readCtx().agentUrl;
  let copilot = agentUrl ? ctx.pages().find((p) => p.url().startsWith(agentUrl)) : null;
  if (!copilot && agentUrl) {
    copilot = await ctx.newPage();
    await copilot.goto(agentUrl, { waitUntil: 'domcontentloaded' });
    await sleep(10000);
  }
  copilot ??= ctx.pages().find((p) => /copilot\.cloud\.microsoft/.test(p.url())) ?? rec.page;
  if (firstId >= '1-1-30') {
    // 공유가 끝난 뒤의 화면(공유 완료 안내)은 다시 만들 수 없으니, 방금 쓰던 Planner 탭 그대로 이어서 찍어요
    const live = ctx.pages().find((p) => /planner\.cloud\.microsoft\/ui\/web\/plan\//.test(p.url()));
    if (live) {
      rec.copilotPage = copilot;
      rec.page = live;
      await live.bringToFront();
      rec.invalidate();
      return;
    }
  }
  const planUrl = readCtx().planUrl ?? ctx.pages().find((p) => /planner\.cloud\.microsoft\/ui\/web\/plan\//.test(p.url()))?.url();
  if (!planUrl) throw new Error('Planner 계획 주소를 알 수 없어요(ctx.json 의 planUrl).');
  saveCtx({ planUrl });
  const np = await ctx.newPage();
  await np.goto(planUrl, { waitUntil: 'domcontentloaded' });
  await np.getByRole('button', { name: '공유' }).first().waitFor({ timeout: 90000 });
  await sleep(3000);
  for (const p of ctx.pages()) if (p !== np && /planner\.cloud\.microsoft/.test(p.url())) await p.close().catch(() => {});
  rec.copilotPage = copilot;
  rec.page = np;
  await np.bringToFront();
  if (firstId === '1-1-26') {
    await np.getByRole('button', { name: '공유' }).first().click();
    await np.getByRole('menuitem', { name: '공유', exact: true }).first().waitFor({ timeout: 30000 });
  }
  if (firstId === '1-1-27') {
    await np.getByRole('button', { name: '공유' }).first().click();
    await np.getByRole('menuitem', { name: '공유', exact: true }).first().waitFor({ timeout: 30000 });
    await np.getByRole('menuitem', { name: '공유', exact: true }).first().click();
    await np.getByRole('combobox').first().waitFor({ timeout: 30000 });
  }
  if (firstId >= '1-1-30') {
    // 29 이후는 공유가 끝난 화면 — 공유 창을 다시 열 수 없으니 이 위치부터 이어 찍으려면 계획 화면에서 시작해요
  }
  rec.invalidate();
}

async function partD(rec) {
  await restorePlanner(rec);
  let s = step(rec, '1-1-24');
  await s.click((p) => p.getByRole('link', { name: 'Planner에서 계획 열기' }).first(), {
    label: 'Planner에서 계획 열기 링크',
    hint: '저장 확인 답변 중간의 파란 글자 "Planner에서 계획 열기"예요.',
    perform: openInNewTab(rec),
    after: (p) => p.getByRole('button', { name: '공유' }).first().waitFor({ timeout: 90000 }),
    settleMs: 4000,
  });
  s = step(rec, '1-1-25');
  await s.click((p) => p.getByRole('button', { name: '공유' }).first(), {
    label: '공유 단추',
    hint: '화면 오른쪽 위의 보라색 "공유" 단추예요.',
    after: (p) => p.getByRole('menuitem', { name: '공유', exact: true }).first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-26');
  await s.click((p) => p.getByRole('menuitem', { name: '공유', exact: true }).first(), {
    label: '공유 항목',
    box: rowBox,
    hint: '열린 메뉴의 맨 위 "공유"예요.',
    after: (p) => p.getByRole('combobox').first().waitFor({ timeout: 30000 }),
    settleMs: 2000,
  });
  s = step(rec, '1-1-27');
  await typed(s, rec.page, (p) => p.getByRole('combobox').first(), GROUP_QUERY, {
    label: '그룹 이름 입력칸',
    hint: '창 가운데의 "그룹 이름 입력" 칸이에요.',
    match: 'contains',
    typeDelay: 70,
    after: async (p) => {
      await p.getByRole('option').filter({ hasText: 'Operations Department' }).first().waitFor({ timeout: 90000 });
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-28');
  await s.click((p) => p.getByRole('option').filter({ hasText: 'Operations Department' }).first(), {
    label: 'Operations Department',
    box: rowBox,
    hint: '입력칸 아래에 나온 목록의 "Operations Department"예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-29');
  await s.click((p) => p.getByRole('button', { name: '그룹과 공유' }).first(), {
    label: '그룹과 공유 단추',
    hint: '창 오른쪽 아래의 "그룹과 공유" 단추예요.',
    wait: { label: '공유하는 중…', afterMs: 2500, ms: 5000, until: () => sleep(4000) },
    settleMs: 2500,
  });
  const hasClose = true;
  if (hasClose) {
    s = step(rec, '1-1-30');
    await s.click((p) => p.getByRole('button', { name: '닫기', exact: true }).last(), {
      label: '닫기 단추',
      hint: '공유 완료 안내 창 오른쪽 아래의 보라색 "닫기" 단추예요.',
      settleMs: 2000,
    });
  }
  s = step(rec, '1-1-31');
  await s.click((p) => p.getByRole('button', { name: '고정', exact: true }).first(), {
    label: '고정 단추',
    hint: '계획 이름 옆의 핀(압정) 모양 단추예요.',
    // 고정 결과를 한 프레임 보여 준 뒤, Planner 탭을 닫고 Copilot 탭으로 돌아와요
    wait: {
      label: '고정했어요',
      afterMs: 1500,
      ms: 3000,
      until: async () => {
        const planner = rec.page;
        rec.page = rec.copilotPage;
        await rec.page.bringToFront();
        await planner.close().catch(() => {});
        await rec.page.goto(AGENT_HOME, { waitUntil: 'domcontentloaded' });
        await planPicker(rec.page).waitFor({ timeout: 60000 });
        await sleep(3000);
      },
    },
    settleMs: 2500,
  });
}

/* ───────────── E. 화요일: 말로 담당자 정하기 (1-1-32 ~ 1-1-38) ───────────── */
const planPicker = (p) => p.getByRole('combobox').first();
async function partE(rec) {
  // 새 대화(Planner Agent 홈)에서 시작해요. 이어 찍기(--redo 1-1-32..)면 기록 없이 그 화면으로 가요
  if (rec.redo ? rec.redo.from === '1-1-32' : rec.resuming ? !rec.completed.has('1-1-32') : !PARTS.includes('D')) {
    const ctx = rec.page.context();
    for (const p of ctx.pages()) if (p !== rec.page && !/copilot\.cloud/.test(p.url())) await p.close().catch(() => {});
    await rec.goto(AGENT_HOME, { settleMs: 8000 });
    await planPicker(rec.page).waitFor({ timeout: 60000 });
    rec.invalidate();
  }
  let s = step(rec, '1-1-32');
  await s.click(planPicker, {
    label: '플랜 선택 칸',
    hint: '화면 위쪽, "포커스 지정" 글자 옆에 있는 "플랜 선택" 칸이에요.',
    after: (p) => p.getByRole('option').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-33');
  await s.click((p) => p.getByRole('option', { name: /사내 AI 활용 발표회 2027/ }).first(), {
    label: '사내 AI 활용 발표회 2027',
    box: rowBox,
    hint: '열린 목록의 첫 번째 줄, 방금 만든 계획 이름이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-34');
  await typed(s, rec.page, agentInput, ASSIGN_PROMPT, {
    label: 'Planner Agent 입력창',
    hint: '화면 가운데 큰 입력창이에요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-35');
  await s.click(sendAgent, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '담당자를 확인하는 중…', afterMs: 3500, ms: 7000, until: untilChatAnswered() },
    settleMs: 2500,
  });
  s = step(rec, '1-1-36');
  await typed(s, rec.page, agentComposer, SELECT_PROMPT, {
    label: 'Planner Agent 입력창',
    hint: '화면 아래의 "메시지 보내기" 입력창이에요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-37');
  await s.click(sendAgent, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '배정 초안을 만드는 중…', afterMs: 4000, ms: 8000, until: untilButton('변경 내용 저장', { minMs: 15000 }) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-38');
  await s.click((p) => p.getByRole('button', { name: '변경 내용 저장' }).last(), {
    label: '변경 내용 저장 단추',
    hint: '확인 카드 위쪽 오른쪽의 검은 "변경 내용 저장" 단추예요.',
    wait: { label: '저장하는 중…', afterMs: 3000, ms: 6000, until: untilButton('변경 내용 저장', { gone: true, minMs: 12000 }) },
    settleMs: 2500,
  });
  // 마지막 클릭 뒤의 결과 화면: 저장했다는 답변 문장을 읽고 눌러 확인해요(문장은 눌러도 아무 일도 안 일어나는 글이에요)
  s = step(rec, '1-1-39');
  await s.click((p) => p.getByText(/저장했습니다/).first(), {
    label: '저장 결과 문장',
    hint: '답변 맨 위의 "저장했습니다. 승인하신 프로그램 관련 작업 5개 모두 Kai Carter에게 배정됐고…" 문장이에요. 읽고 눌러 확인해요.',
    settleMs: 1500,
  });
}

/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '월요일 우선순위, 화요일 역산 계획',
      summary: 'Copilot 채팅에서 Planner 작업의 우선순위를 묻고 작업·메일 초안을 만든 뒤, Planner Agent 로 발표회 역산 계획을 만들어 공유하고 담당자를 정해요.',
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
