// 챌린지 18 — "공지를 한 장의 도식으로 만들어 주는 에이전트 만들기" 캡처 스크립트: 실제 Copilot 앱(에이전트 → 새 에이전트 = Agent Builder) → 이름·자료 정리 → 만들기 → 채팅 시작 → 공지 글을 넣어 도식 이미지 받기 → 고쳐 달라고 하기 → 저장 → 팀에 공유
//   node capture.mjs run ch-agent-notice-image [--resume | --redo 1-1-11..1-1-18]
//   node capture.mjs finalize ch-agent-notice-image
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch18  HOL_CDP_PORT=9563
// 시나리오(총무팀의 연말 송년회 공지)와 입력 문구는 이 파일의 상수가 원본이에요. 샘플 파일은 필요 없어요(공지 글을 채팅에 그대로 붙여 넣어요).
// 환경 값(조직 계정 정규식 corpPattern, 만든 에이전트의 채팅 주소 agentUrl)은 레포에 두지 않고 out/ch-agent-notice-image/ctx.json 에 둬요(.gitignore 대상).
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
// 파트로 나눠 찍을 수 있어요: HOL_NTC_PARTS=A(만들기 시작~만들기·채팅 시작, 01~10) B(공지 넣기·고치기, 11~14) C(팀에 공유, 15~20) D(도식 크게 보기·저장·마치기, 21~24). 끝낸 파트 뒤는 `--redo 1-1-NN..1-1-99` 로 이어요.
//   (B 는 ctx.json 의 agentUrl 에서, C·D 는 B 가 저장한 chatUrl(도식이 든 대화)에서 시작하는 redo 준비가 있어요.)
//   Agent Builder 안의 '미리 보기'는 이미지를 만드는 중('Loading image')에서 멈춰서 쓰지 않고, 만든 에이전트의 채팅(채팅 시작)에서 실행해요.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-agent-notice-image';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const AGENT_PROMPT =
  '공지 글을 붙여 넣으면 날짜, 장소, 준비물, 일정을 한눈에 보이는 한 장짜리 도식 이미지로 만들어 주는 에이전트를 만들어 줘. 되묻지 말고 바로 이미지 한 장을 만들어 줘. 글자는 한국어로 정확하게 쓰고, 큰 제목, 핵심 정보 카드, 시간 순서 타임라인을 넣어 줘.';
const AGENT_NAME = '[공지에이전트] 공지 도식 메이커';
const NOTICE =
  '[총무팀 공지] 2026년 연말 송년회 안내 안녕하세요, 총무팀입니다. 올해도 한 해 동안 수고 많으셨습니다. 아래와 같이 연말 송년회를 열려고 하니 많은 참석 바랍니다. ' +
  '일시: 2026년 12월 18일(금) 오후 6시 30분 ~ 9시 ' +
  '장소: 서울 마포구 월드컵로 12, 한강뷰 홀 3층 (합정역 2번 출구에서 도보 5분) ' +
  '일정: 18:30 입장 및 접수, 19:00 대표 인사말, 19:20 저녁 식사, 20:10 팀별 게임과 경품 추첨, 20:50 마무리 및 귀가 ' +
  '준비물: 사원증, 팀별 게임에 쓸 간식 1개(선택) ' +
  '참석 확인: 12월 14일(월)까지 사내 게시판 댓글로 알려 주세요. ' +
  '문의: 총무팀 이서윤 매니저 (내선 5021)';
const REVISE_PROMPT = '참석 확인 마감을 12월 15일(화)로 바꿔서 도식을 다시 만들어 줘.';
const SHARE_NAME = 'Lisa'; // 공유 대상: 이 테넌트 안의 직원 계정 1명(외부 주소 아님)

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 공지를 한 장의 도식으로 만들어 주는 에이전트 만들기',
    subtitle: '긴 글 공지를 붙여 넣으면 날짜·장소·준비물·일정이 한눈에 보이는 도식 이미지 한 장으로 바꿔 주는 에이전트를 만들고, 결과를 확인해 팀에 공유해요',
    thumbnailFromStep: '1-1-24',
    points: 150,
    estMinutes: 10,
    order: 18,
    category: 'copilot-cowork',
    tags: ['Agent Builder', '에이전트', '이미지', '공지'],
    summary: '총무팀의 연말 송년회 공지를 긴 글이 아니라 한 장의 도식 이미지로 전하는 에이전트를 말로 만들어요. 공지 글을 넣어 도식을 받고, 고칠 곳을 말로 요청해 다시 받은 뒤, 이미지를 저장하고 에이전트를 팀에 공유해요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(총무팀 연말 송년회 공지)와 입력 문구는 예시예요. 데모 테넌트에서 Agent Builder 로 에이전트를 만들고, 그 에이전트의 채팅에서 공지 글을 넣어 실제로 이미지를 만든 화면이에요.',
          '에이전트 이름·설명·안내 문장·기술(스킬) 유무·추천 프롬프트는 AI 가 만들어서 실행할 때마다 달라요. 안내 글은 그 문장에 기대지 않고 쓰였어요. 이름은 직접 바꿔 넣는 단계가 있어요.',
          '도식 이미지는 AI 가 그려서 실행할 때마다 디자인(색·배치·장식)이 조금씩 달라요. 같은 공지로 3번 돌렸을 때 날짜·요일·장소·준비물·문의·시간표의 글자는 모두 정확했어요.',
          'Agent Builder 안의 "미리 보기"에서는 이미지가 "Loading image" 에서 멈춰서(8분 이상, 2번 재현) 쓰지 않았어요. 만들기 → 채팅 시작으로 연 에이전트 채팅에서는 40~50초 안에 이미지가 나와요.',
          '도식을 크게 여는 창(이미지 편집기)은 별도 주소(designer.svc.cloud.microsoft)의 iframe 이에요. 저장 형식(PNG)을 누르면 파일이 내려받아져요.',
          '공유 대상은 이 테넌트의 직원 1명이고 권한은 "채팅 가능"이에요(알림 보내기 선택 상태 그대로 추가해서 알림 메일이 나가요).',
          '이전 시험이 남긴 같은 이름의 에이전트·대화 항목은 삭제하지 않고 화면에서만 흐리게 가렸어요(왼쪽 목록과 에이전트 목록). 데모 사용자 이름·프로필 사진·사이드바 항목은 가리지 않았어요. 합성(편집)한 화면은 없어요.',
        ],
      },
      scenario: '총무팀 담당자의 연말 송년회 공지(2026년 12월 18일 금요일, 참석 확인 마감 12월 14일 월요일 → 15일 화요일로 변경)',
    },
  });

// ---------------------------------------------------------------- 안내 글
const P = (html) => ({ t: 'p', html });
const NOTE = (tone, html) => ({ t: 'note', tone, html });
const COPY = (label, text) => ({ t: 'copy', label, text });
const A = (label, hint, popup) => ({ label, hint, ...(popup ? { popup } : {}) });

const askCards = (title, lead, [a, b, c, d]) => ({
  title,
  lead,
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'info', title: '이게 뭐예요?', text: a },
        { icon: 'sparkle', title: '무슨 일을 해요?', text: b },
        { icon: 'globe', title: '어디서 열어요?', text: c },
        { icon: 'cursor', title: '지금은 뭘 해요?', text: d },
      ],
    },
  ],
  confirmLabel: '알겠어요',
});

const POPUP_AGENT = askCards('에이전트가 뭐예요?', '정해 준 일을 대신 해 주는 Copilot 의 도우미예요.', [
  'Copilot 안에서 쓰는 도우미예요. 한 가지 일에 맞게 만들어 둘 수 있어요.',
  '내가 적어 준 규칙대로 같은 일을 매번 똑같이 해 줘요.',
  'Copilot 왼쪽 메뉴의 에이전트에서 열어요.',
  '공지를 도식으로 만들어 주는 새 에이전트를 만들어요.',
]);

const POPUP_BUILDER = askCards('Agent Builder 는 어떤 기능이에요?', '말로 설명하면 에이전트를 만들어 주는 Copilot 의 기능이에요.', [
  '코드 없이 에이전트를 만드는 화면이에요.',
  '설명을 읽고 이름, 설명, 규칙(안내)이 든 에이전트 초안을 만들어요.',
  '에이전트 메뉴에서 새 에이전트를 누르면 열려요. 따로 설치하지 않아요.',
  '만들고 싶은 에이전트를 두세 문장으로 적어요.',
]);

const POPUP_INSTRUCTIONS = askCards('안내는 뭐예요?', '에이전트가 늘 따르는 규칙을 적은 칸이에요.', [
  '에이전트에게 주는 규칙 글이에요. 지침이라고도 해요.',
  '무엇을 어떻게 만들지, 하지 말아야 할 것은 무엇인지 알려 줘요.',
  'Agent Builder 구성 화면의 맨 위 칸이에요.',
  'Agent Builder 가 방금 써 준 규칙을 읽어 봐요.',
]);

const POPUP_SOURCES = askCards('지식은 뭐예요?', '에이전트가 참고해도 되는 자료 목록이에요.', [
  '에이전트가 답을 만들 때 찾아봐도 되는 곳을 고르는 칸이에요.',
  '켜 둔 곳(클라우드 파일, 메일, Teams 대화, 웹)에서 내용을 찾아 써요.',
  '구성 화면을 아래로 내리면 나오는 지식 칸이에요.',
  '이 에이전트는 붙여 넣은 공지 글만 쓰면 돼요. 나머지는 꺼요.',
]);

const POPUP_FORMATS = {
  title: '저장 형식은 뭐가 달라요?',
  lead: '이미지를 어디에 쓸지에 따라 골라요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'file', title: 'PNG', text: '글자가 또렷해요. 게시판이나 메신저에 올리기 좋아요.' },
        { icon: 'file', title: 'JPG', text: '용량이 작아요. 메일에 붙이기 좋아요.' },
        { icon: 'file', title: 'PDF', text: '문서 한 장이에요. 인쇄할 때 좋아요.' },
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
        { icon: 'chat', title: '채팅 가능', text: '에이전트에게 공지 글을 넣고 도식을 받을 수 있어요. 팀원에게는 이 권한이면 충분해요.' },
        { icon: 'keyboard', title: '편집할 수 있음', text: '이름과 규칙까지 고칠 수 있어요. 함께 관리하는 사람에게만 줘요.' },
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
      P('여러분은 회사 총무팀 담당자예요. 연말 송년회 안내를 사내에 알려야 해요.'),
      P('긴 글 대신 <b>한 장의 도식 이미지</b>로 전하려고 해요. 도식을 만들어 주는 <b>에이전트</b>를 직접 만들어요.'),
      P('먼저 왼쪽 메뉴의 <b>에이전트</b>를 눌러요.'),
    ],
    actions: [A('에이전트 메뉴', '왼쪽 메뉴에서 "플러그 인" 아래, "작업 영역" 위에 있는 "에이전트"예요.', POPUP_AGENT)],
  },
  '1-1-02': {
    title: '새 에이전트 만들기 시작',
    url: 'copilot.cloud.microsoft/home',
    body: [P('이미 쓸 수 있는 에이전트 목록이 열렸어요. 우리는 새로 만들 거라서 목록 아래쪽의 <b>새 에이전트</b>를 눌러요.')],
    actions: [A('새 에이전트', '열린 목록의 아래쪽에 있는 "새 에이전트"예요. 바로 아래 "추가 에이전트 및 플러그인"과 헷갈리지 마세요.', POPUP_BUILDER)],
  },
  '1-1-03': {
    title: '만들 에이전트를 말로 설명하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('가운데 입력창에 어떤 에이전트를 원하는지 말하듯 적으면 돼요.'),
      P('아래 문장을 <b>직접 입력</b>하세요.'),
      COPY('입력할 설명', AGENT_PROMPT),
      NOTE('info', '"되묻지 말고"라고 적어 두면 에이전트가 질문 없이 바로 이미지를 만들어요.'),
    ],
    actions: [A('Agent Builder 입력창', '화면 가운데 큰 입력창이에요. "Agent Builder에 메시지 보내기"라고 적혀 있어요.')],
  },
  '1-1-04': {
    title: '보내서 에이전트 초안 받기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('설명이 준비됐어요. <b>보내기</b>를 누르면 Agent Builder 가 이름, 설명, 규칙이 든 에이전트 초안을 만들어요.'),
      P('1분쯤 걸려요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 검은 동그라미 화살표예요.')],
  },
  '1-1-05': {
    title: '에이전트 이름 정하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('오른쪽에 에이전트 초안이 만들어졌어요. 이름과 설명은 AI 가 정해서 실행할 때마다 조금씩 달라요.'),
      P('이름을 우리가 쓸 이름으로 바꿔요. 이름 칸의 글자를 지우고 아래 이름을 <b>직접 입력</b>하세요.'),
      COPY('입력할 이름', AGENT_NAME),
    ],
    actions: [A('에이전트 이름 칸', '오른쪽 구성 화면 맨 위, 큰 글자로 쓰인 에이전트 이름이에요. 눌러서 글자를 모두 지우고(Ctrl+A) 새 이름을 써요.')],
  },
  '1-1-06': {
    title: '에이전트가 따를 규칙 읽어 보기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('이름 아래의 <b>안내</b> 칸에는 에이전트가 늘 따르는 규칙이 적혀 있어요.'),
      P('방금 설명한 내용을 Agent Builder 가 규칙으로 풀어 써 줬어요. 상자 안쪽을 눌러 읽어 봐요.'),
      NOTE('tip', '마음에 들지 않으면 이 칸에서 직접 고칠 수 있어요.'),
    ],
    actions: [A('안내 상자', '이름 아래, "안내"라고 적힌 글 상자예요. 상자 안쪽 아무 곳이나 눌러요.', POPUP_INSTRUCTIONS)],
  },
  '1-1-07': {
    title: '아래로 내려 자료 연결 칸 찾기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('에이전트는 켜 둔 곳의 자료도 찾아서 답해요.'),
      P('이 에이전트는 <b>붙여 넣은 공지 글만</b> 쓰면 돼요. 구성 창을 아래로 스크롤해서 <b>지식</b> 칸의 목록을 찾아요.'),
    ],
    actions: [A('구성 창 아래로 스크롤', '오른쪽 구성 창 안쪽에서 마우스 휠을 아래로 굴려요. "클라우드 파일 · Outlook · Teams · 웹 검색" 스위치가 보일 때까지요.', POPUP_SOURCES)],
  },
  '1-1-08': {
    title: '쓰지 않는 자료 끄기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('공지에 없는 내용이 도식에 섞이지 않게 해요.'),
      P('<b>클라우드 파일, Outlook, Teams, 웹 검색</b>의 스위치를 차례로 눌러 꺼요.'),
      NOTE('info', '스위치가 켜져 있으면 진한 색, 꺼져 있으면 회색이에요.'),
    ],
    actions: [
      A('클라우드 파일 스위치', '"클라우드 파일" 줄 오른쪽 끝의 스위치예요.'),
      A('Outlook 스위치', '"Outlook" 줄 오른쪽 끝의 스위치예요.'),
      A('Teams 스위치', '"Teams" 줄 오른쪽 끝의 스위치예요.'),
      A('웹 검색 스위치', '"웹 검색" 줄 오른쪽 끝의 스위치예요.'),
    ],
  },
  '1-1-09': {
    title: '에이전트 만들기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [P('설정이 끝났어요. 오른쪽 위의 <b>만들기</b>를 눌러 에이전트를 완성해요. 잠시 걸려요.')],
    actions: [A('만들기 버튼', '화면 오른쪽 위, 점 세 개와 X 단추 왼쪽의 "만들기"예요.')],
  },
  '1-1-10': {
    title: '만든 에이전트와 채팅 시작하기',
    url: 'copilot.cloud.microsoft/agents/new',
    body: [
      P('"에이전트를 만들었습니다!" 창이 떴어요. 이 에이전트와 바로 대화해 봐요.'),
      P('오른쪽 아래의 검은 <b>채팅 시작</b>을 눌러요.'),
      NOTE('info', '지금은 나만 쓸 수 있어요. 팀에 공유하는 것은 마지막에 해요.'),
    ],
    actions: [A('채팅 시작 단추', '창 오른쪽 아래의 검은 "채팅 시작"이에요. 옆의 회색 "공유"와 헷갈리지 마세요.')],
  },
  '1-1-11': {
    title: '공지 글 붙여 넣기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('방금 만든 에이전트와 대화하는 화면이에요.'),
      P('총무팀이 글로 쓴 송년회 공지를 그대로 넣어요. 글이 길어서 날짜와 장소를 찾으려면 끝까지 읽어야 해요.'),
      P('아래 글을 <b>직접 입력</b>하세요.'),
      COPY('입력할 공지 글', NOTICE),
    ],
    actions: [A('메시지 입력창', '화면 아래 입력창이에요. 에이전트 이름이 들어간 "…에 메시지 보내기"라고 적혀 있어요.')],
  },
  '1-1-12': {
    title: '보내서 도식 이미지 받기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('<b>보내기</b>를 누르면 에이전트가 공지에서 날짜, 장소, 준비물, 일정을 뽑아 한 장짜리 도식 이미지를 만들어요.'),
      P('1분 안에 나와요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 동그란 화살표 단추예요.')],
  },
  '1-1-13': {
    title: '고칠 내용을 말로 요청하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('도식이 나왔어요. 날짜와 장소는 카드로, 일정은 시간 순서로 정리됐어요.'),
      P('그런데 총무팀이 참석 확인 마감을 하루 늦추기로 했어요. 고칠 곳은 <b>말로 요청</b>하면 에이전트가 도식을 다시 만들어요.'),
      P('아래 문장을 <b>직접 입력</b>하세요.'),
      COPY('입력할 요청', REVISE_PROMPT),
    ],
    actions: [A('메시지 입력창', '화면 아래 입력창이에요. 처음 공지를 넣었던 칸이에요.')],
  },
  '1-1-14': {
    title: '보내서 고친 도식 받기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [P('<b>보내기</b>를 눌러요. 에이전트가 앞의 공지 내용은 그대로 두고 마감만 바꿔 도식을 다시 만들어요.')],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 동그란 화살표 단추예요.')],
  },
  '1-1-15': {
    title: '에이전트 목록 열기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('고친 도식이 나왔어요. 도식이 마음에 들면 팀도 이 에이전트를 쓸 수 있게 공유해요.'),
      P('왼쪽 메뉴의 <b>에이전트</b>를 눌러 목록을 열어요.'),
    ],
    actions: [A('에이전트 메뉴', '왼쪽 메뉴에서 "플러그 인" 아래, "작업 영역" 위에 있는 "에이전트"예요.')],
  },
  '1-1-16': {
    title: '에이전트 공유 열기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('방금 만든 <b>[공지에이전트] 공지 도식 메이커</b> 줄에 마우스를 올리면 오른쪽에 <b>⋯</b>가 나타나요.'),
      P('<b>⋯</b>를 누르고 <b>에이전트 공유</b>를 골라요.'),
    ],
    actions: [
      A('더 보기 (⋯)', '목록에서 이름이 [공지에이전트]로 시작하는 줄 오른쪽 끝의 점 세 개 단추예요.'),
      A('에이전트 공유', '열린 메뉴의 세 번째 항목이에요. "핀", "정보" 아래에 있어요.'),
    ],
  },
  '1-1-17': {
    title: '함께 쓸 동료 고르기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('<b>이름, 그룹 또는 이메일 추가</b> 칸에 동료 이름을 써요. 아래 이름을 <b>직접 입력</b>하세요.'),
      COPY('입력할 이름', SHARE_NAME),
      P('입력칸 아래에 나온 동료를 눌러요.'),
    ],
    actions: [
      A('이름 입력칸', '공유 창 맨 위의 "이름, 그룹 또는 이메일 추가" 칸이에요.'),
      A('동료 선택', '입력칸 아래에 뜬 목록의 첫 번째 줄이에요.'),
    ],
  },
  '1-1-18': {
    title: '사용 권한 정하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('동료가 에이전트를 어디까지 쓸 수 있게 할지 정해요.'),
      P('공지 글을 넣고 도식을 받기만 하면 되니 <b>채팅 가능</b>이면 충분해요.'),
    ],
    actions: [
      A('권한 목록 (채팅 가능)', '이름 칩 줄 오른쪽 끝, 말풍선 아이콘이 붙은 "채팅 가능" 단추예요.'),
      A('채팅 가능', '열린 목록의 첫 번째 "채팅 가능"이에요. 두 번째 "편집할 수 있음"은 고르지 않아요.', POPUP_PERMISSION),
    ],
  },
  '1-1-19': {
    title: '공유 확정하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [P('동료와 권한이 정해졌어요. 오른쪽 아래의 검은 <b>추가</b>를 눌러 공유해요.')],
    actions: [A('추가 버튼', '창 오른쪽 아래의 검은 "추가" 단추예요. 왼쪽 회색 "취소"가 아니에요.')],
  },
  '1-1-20': {
    title: '공유 완료 확인하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('에이전트가 공유됐어요. 이제 동료도 목록에서 이 에이전트를 열 수 있어요.'),
      P('왼쪽 회색 <b>닫기</b>를 눌러 창을 닫아요.'),
    ],
    actions: [A('닫기 단추', '"에이전트가 공유되었습니다" 창의 왼쪽 회색 "닫기" 단추예요. 오른쪽 "채팅 링크 복사"는 누르지 않아요.')],
  },
  '1-1-21': {
    title: '고친 도식을 크게 열어 확인하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('팀원도 이 에이전트에 공지 글을 붙여 넣으면 이렇게 한 장의 도식을 받아요.'),
      P('이번 공지의 도식은 참석 확인 마감이 <b>12월 15일(화)</b>로 바뀌었어요. 도식 이미지를 누르면 오른쪽에 크게 열려요.'),
    ],
    actions: [A('고친 도식 이미지', '채팅 아래쪽에 새로 나온 도식 이미지예요. 위쪽 첫 번째 이미지가 아니라 가장 아래 이미지를 눌러요.')],
  },
  '1-1-22': {
    title: '저장 및 복사 열기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('도식이 오른쪽에 크게 열렸어요. 글자가 또렷하게 보여요.'),
      P('사내 게시판에 올리려면 이미지를 파일로 저장해요. 오른쪽 위의 <b>저장 및 복사</b>를 눌러요.'),
    ],
    actions: [A('저장 및 복사 단추', '이미지 창 오른쪽 위의 "저장 및 복사" 단추예요. 점 세 개와 X 단추 왼쪽이에요.')],
  },
  '1-1-23': {
    title: 'PNG 로 저장하기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('저장 형식 목록이 열렸어요. 게시판에 올릴 이미지는 글자가 또렷한 <b>PNG</b>가 좋아요.'),
      P('<b>PNG</b>를 눌러요. 파일이 컴퓨터에 저장돼요.'),
    ],
    actions: [A('PNG', '"다른 이름으로 저장" 아래 첫 번째 줄이에요. JPG, PDF 와 헷갈리지 마세요.', POPUP_FORMATS)],
  },
  '1-1-24': {
    title: '완성한 도식 확인하고 마치기',
    url: 'copilot.cloud.microsoft/chat/agent',
    body: [
      P('긴 글 대신 이 한 장을 게시판에 올리면 날짜, 장소, 준비물, 일정이 한눈에 보여요.'),
      P('저장한 PNG 파일은 메일이나 사내 게시판에 그대로 올리면 돼요.'),
      P('도식을 읽어 봤다면 오른쪽 위의 <b>X</b>를 눌러 이미지 창을 닫아요.'),
    ],
    actions: [A('이미지 창 닫기 (X)', '이미지 창 맨 오른쪽 위의 X 단추예요.')],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '공지를 한 장의 도식으로 만들어 주는 에이전트를 만들어 봐요',
    lead: '긴 글 공지를 붙여 넣으면 날짜, 장소, 준비물, 일정이 한눈에 보이는 도식 이미지 한 장으로 바꿔 주는 에이전트를 만들어요.',
    blocks: [
      {
        t: 'flow',
        title: '만드는 순서',
        items: [
          { icon: 'keyboard', title: '말로 설명', text: '만들 에이전트를 문장으로 적어요' },
          { icon: 'check', title: '이름·자료 정리', text: '이름을 정하고 쓰지 않는 자료를 꺼요' },
          { icon: 'file', title: '공지 글 넣기', text: '글로 쓴 공지를 붙여 넣어요' },
          { icon: 'maximize', title: '도식 받기', text: '한 장의 도식을 받고 고칠 곳은 말로 요청해요' },
          { icon: 'users', title: '팀에 공유', text: '동료도 쓸 수 있게 공유하고 도식을 저장해요' },
        ],
      },
      P('총무팀 담당자인 여러분이 연말 송년회 공지를 글로 썼어요. 글이 길어서 날짜와 장소를 찾으려면 끝까지 읽어야 해요.'),
      P('같은 내용을 <b>한 장의 도식</b>으로 보여 주면 한눈에 읽혀요. 그 도식을 만들어 주는 에이전트를 만들어 봐요.'),
    ],
    startLabel: '챌린지 시작하기',
  },
};

// ---------------------------------------------------------------- 화면 도우미
const dlg = (p) => p.getByRole('dialog').last();
const PARTS = (process.env.HOL_NTC_PARTS ?? 'ABCD').toUpperCase();
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

const step = (rec, id) => rec.step({ id, ...TEXT[id] });
const act = (id, i = 0) => {
  const { label, hint } = TEXT[id].actions[i];
  return { label, hint };
};

// 조직 계정 문자열(레포에 두지 않아요): ctx.json 의 corpPattern(정규식 문자열). 데모 사용자는 가리지 않으니 조직 계정 감지가 유일한 안전장치예요.
const guardIdentity = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) throw new Error('ctx.json 에 corpPattern(조직 계정 이름·메일 정규식)이 필요해요.');
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};

// 이전 시험이 남긴 같은 이름의 에이전트·대화는 삭제하지 않고 화면에서만 가려요 (keep: 위에서부터 남길 개수)
// 가린 줄이 다시 그려지며 다른 항목에 남지 않도록, 프레임마다 먼저 예전 blur 를 지우고 다시 적용해요(clearStaleBlur).
const clearStaleBlur = (page) =>
  page
    .evaluate(() => document.querySelectorAll('[role="navigation"] *, [role="menuitem"], [role="option"], li, a, button').forEach((el) => el.style.getPropertyValue('filter') && el.style.removeProperty('filter')))
    .catch(() => {});
const FLYOUT = '[role="dialog"]'; // 에이전트 메뉴(목록)가 뜨는 팝오버
const OLD_AGENT = { pattern: '^공지 도식 메이커$', scope: FLYOUT, row: 'li', keep: 0 };
const NAMED_AGENT = (keep) => ({ pattern: `^${AGENT_NAME.replace(/[[\]]/g, '\\$&')}$`, scope: FLYOUT, row: 'li', keep });
const OLD_CHATS = (keep) => ({ pattern: '^(2026년 연말 송년회 안내|연말 송년회 안내 도식)$', scope: '[role="navigation"]', row: 'a, li', keep });
// keepAgent: 같은 이름의 에이전트가 목록에 여러 개일 때 위에서부터 남길 개수(방금 만든 것이 맨 위)
const privacyFor = (keepChats, keepAgent = 1) => ({ maskNth: [OLD_AGENT, NAMED_AGENT(keepAgent), OLD_CHATS(keepChats)] });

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
const generating = (p) => p.getByRole('button', { name: '생성 중지' }).count();
// 보낸 뒤: 되묻는 질문 카드(건너뛰기)가 뜨거나, 질문 없이 에이전트 초안이 다 만들어질 때까지
const untilDraft = async (page) => {
  const t0 = Date.now();
  await sleep(6000);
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
    if ((await inBuilder(page)) > 0 && !(await generating(page)) && stable >= 3 && (await page.getByRole('textbox', { name: '에이전트 이름 입력' }).count())) {
      await sleep(2000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('에이전트 초안이 만들어지지 않았어요(시간 초과).');
};
const untilBuilt = async (page) => {
  const t0 = Date.now();
  await sleep(4000);
  while (Date.now() - t0 < 5 * 60 * 1000) {
    if (!(await generating(page)) && (await page.getByRole('textbox', { name: '에이전트 이름 입력' }).count())) {
      await sleep(2500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('에이전트 초안이 만들어지지 않았어요(시간 초과).');
};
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
// 채팅에 큰 이미지(도식)가 n 장 이상 나올 때까지
const bigImages = (page) => page.locator('img').evaluateAll((els) => els.filter((e) => e.complete && e.naturalWidth > 500).length);
const untilImages = (n, timeoutMs = 4 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  await sleep(8000);
  while (Date.now() - t0 < timeoutMs) {
    if ((await bigImages(page)) >= n) {
      await sleep(3500);
      return;
    }
    await sleep(3000);
  }
  throw new Error(`도식 이미지가 ${n}장 나오지 않았어요(시간 초과).`);
};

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
// 오른쪽 구성 창 안의 안내(지침) 글 상자: 안에서 스크롤되는 <section>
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
// 지식 칸의 스위치: 줄 이름(클라우드 파일·Outlook·Teams·웹 검색)에서 가장 가까운 스위치 하나
const sourceSwitch = (name) => (p) => p.locator(`xpath=//*[normalize-space(text())="${name}"]/ancestor::*[count(.//input[@role="switch"])=1][1]//input[@role="switch"]`).first();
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
// 대화상자 맨 아래의 글자 단추(오른쪽 위 X 와 이름이 같아도 글자가 있는 쪽): 대화상자가 뜰 때까지 기다려 표식을 붙여요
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
// 채팅의 가장 아래(최신) 도식 이미지. 박스는 입력창에 가려지는 아래쪽을 잘라 눈에 보이는 부분만 줘요.
const lastImageBox = async (loc, rect) => ({ x: rect.x, y: rect.y, width: rect.width, height: Math.min(rect.height, 846 - rect.y) });
const lastImage = async (page) => {
  const ok = await page.evaluate(() => {
    document.querySelectorAll('[data-hol-pick="lastimg"]').forEach((e) => e.removeAttribute('data-hol-pick'));
    const c = [...document.querySelectorAll('img')].filter((e) => e.complete && e.naturalWidth > 500);
    const el = c.at(-1);
    if (el) el.setAttribute('data-hol-pick', 'lastimg');
    return !!el;
  });
  if (!ok) throw new Error('도식 이미지를 찾지 못했어요.');
  return page.locator('[data-hol-pick="lastimg"]');
};
// 도식을 크게 여는 창(이미지 편집기)은 별도 주소의 iframe 이에요
const viewer = (p) => p.frameLocator('iframe[src*="designer"]');
// 위쪽 머리글의 단추(저장 및 복사 · 닫기)는 모두 이미지 창(iframe) 안에 있어요
const viewerButton = (name) => (page) => viewer(page).getByRole('button', { name, exact: true }).first();

/* ───────────── A. 만들기 시작 ~ 채팅 시작 (1-1-01 ~ 1-1-10) ───────────── */
async function partA(rec) {
  const page = rec.page;
  rec.privacyExtra = privacyFor(0, 0);
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click((p) => p.getByRole('button', { name: '에이전트', exact: true }).first(), { ...act('1-1-01'), settleMs: 1500 });
  s = step(rec, '1-1-02');
  await s.click((p) => p.getByText('새 에이전트', { exact: true }).first(), { ...act('1-1-02'), box: rowBox, settleMs: 5000 });
  s = step(rec, '1-1-03');
  await typed(s, page, (p) => p.getByRole('textbox').first(), AGENT_PROMPT, { ...act('1-1-03'), match: 'normalized', typeDelay: 14 });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }), {
    ...act('1-1-04'),
    wait: { label: '에이전트 초안을 만드는 중…', afterMs: 3000, ms: 8000, until: untilDraft },
    settleMs: 2500,
  });
  if (live(s) && (await SKIP_Q(page).count())) {
    rec.log('  ! 되묻는 질문 카드가 떠서 기록 없이 건너뛰어요.');
    await SKIP_Q(page).click();
    await untilBuilt(page);
    rec.invalidate();
  }
  s = step(rec, '1-1-05');
  await typed(s, page, (p) => p.getByRole('textbox', { name: '에이전트 이름 입력' }), AGENT_NAME, {
    ...act('1-1-05'),
    keysBefore: ['Control+A'],
    match: 'normalized',
    typeDelay: 25,
    settleMs: 1500,
  });
  s = step(rec, '1-1-06');
  await s.click(instrBox, { ...act('1-1-06'), settleMs: 1200 });
  s = step(rec, '1-1-07');
  const region = await s.scrollArea(configScroller, { overlap: 120 });
  await s.scroll(region, { ...act('1-1-07'), reveal: sourceSwitch('웹 검색') });
  s = step(rec, '1-1-08');
  const names = ['클라우드 파일', 'Outlook', 'Teams', '웹 검색'];
  for (let i = 0; i < names.length; i++) {
    await s.click(sourceSwitch(names[i]), { ...act('1-1-08', i), settleMs: 1000 });
  }
  s = step(rec, '1-1-09');
  await s.click(rightmostButton('만들기'), {
    ...act('1-1-09'),
    wait: { label: '에이전트를 만드는 중…', afterMs: 2500, ms: 6000, until: untilDialog(/만들었/) },
    settleMs: 2000,
  });
  s = step(rec, '1-1-10');
  await s.click((p) => dlg(p).getByRole('button', { name: '채팅 시작', exact: true }), {
    ...act('1-1-10'),
    after: (p) => p.getByRole('textbox').first().waitFor({ timeout: 60000 }),
    settleMs: 4000,
  });
  if (live(s)) saveCtx({ agentUrl: page.url() });
}

/* ───────────── B. 공지 넣기 · 고치기 (1-1-11 ~ 1-1-14) ───────────── */
// 만든 에이전트(채팅 시작)의 새 대화 화면으로 기록 없이 이동해요: 소개 창에서 열기 → 채팅
const openAgentChat = async (rec) => {
  const url = readCtx().agentUrl;
  if (!url) throw new Error('ctx.json 에 agentUrl 이 없어요. A 파트를 먼저 찍어요.');
  await rec.page.goto(url, { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  const open = rec.page.getByRole('button', { name: '열기', exact: true }).first();
  if (await open.count()) {
    await open.click();
    await sleep(5000);
  }
  rec.invalidate();
};
// 도식이 이미 들어 있는 대화로 기록 없이 이동해요(C·D 파트를 따로 다시 찍을 때)
const openChat = async (rec) => {
  const url = readCtx().chatUrl;
  if (!url) throw new Error('ctx.json 에 chatUrl 이 없어요. B 파트를 먼저 찍어요.');
  await rec.page.goto(url, { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  const open = rec.page.getByRole('button', { name: '열기', exact: true }).first();
  if (await open.count()) {
    await open.click();
    await sleep(5000);
  }
  await untilImages(2)(rec.page);
  rec.invalidate();
};
const startsAt = (rec, id) => rec.redo?.from === id && !process.env.HOL_NTC_NOPREP; // HOL_NTC_NOPREP=1: 지금 화면(도식이 든 대화)에서 바로 이어 찍어요

async function partB(rec) {
  const page = rec.page;
  if (startsAt(rec, '1-1-11')) await openAgentChat(rec);
  rec.privacyExtra = privacyFor(0);
  const chatInput = (p) => p.getByRole('textbox').first();
  let s = step(rec, '1-1-11');
  await typed(s, page, chatInput, NOTICE, { ...act('1-1-11'), match: 'normalized', typeDelay: 8 });
  s = step(rec, '1-1-12');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).last(), {
    ...act('1-1-12'),
    wait: {
      label: '도식 이미지를 만드는 중…',
      afterMs: 3000,
      ms: 8000,
      until: async (p) => {
        await untilImages(1)(p);
        rec.privacyExtra = privacyFor(1); // 이제 이번 대화가 목록 맨 위에 있어요: 그 아래의 같은 이름(이전 시험)만 가려요
      },
    },
    settleMs: 4000,
  });
  rec.privacyExtra = privacyFor(1);
  s = step(rec, '1-1-13');
  await typed(s, page, chatInput, REVISE_PROMPT, { ...act('1-1-13'), match: 'normalized', typeDelay: 12 });
  s = step(rec, '1-1-14');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).last(), {
    ...act('1-1-14'),
    wait: { label: '고친 도식을 만드는 중…', afterMs: 3000, ms: 8000, until: untilImages(2) },
    settleMs: 2500,
  });
  if (live(s)) {
    for (let i = 0; i < 20 && !/\/conversation\//.test(page.url()); i++) await sleep(1000);
    saveCtx({ chatUrl: page.url() });
  }
}

/* ───────────── C. 팀에 공유 (1-1-15 ~ 1-1-20) ───────────── */
async function partC(rec) {
  const page = rec.page;
  rec.privacyExtra = privacyFor(1);
  if (startsAt(rec, '1-1-15')) await openChat(rec);
  let s = step(rec, '1-1-15');
  await s.click((p) => p.getByRole('button', { name: '에이전트', exact: true }).first(), { ...act('1-1-15'), settleMs: 1500 });
  s = step(rec, '1-1-16');
  const row = (p) => p.locator(FLYOUT).getByText(AGENT_NAME, { exact: true }).first();
  if (live(s)) {
    await row(page).hover();
    await sleep(700);
    rec.invalidate();
  }
  const moreOfRow = (p) => row(p).locator('xpath=ancestor::*[.//button[@aria-label="더 보기"]][1]//button[@aria-label="더 보기"]').first();
  await s.click(moreOfRow, { ...act('1-1-16', 0), force: true, settleMs: 1200 });
  await s.click((p) => p.getByRole('menuitem', { name: '에이전트 공유' }).first(), {
    ...act('1-1-16', 1),
    box: rowBox,
    after: (p) => dlg(p).getByRole('combobox').first().waitFor({ timeout: 30000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-17');
  await typed(s, page, (p) => dlg(p).getByRole('combobox').first(), SHARE_NAME, {
    ...act('1-1-17', 0),
    match: 'contains',
    typeDelay: 60,
    after: (p) => p.getByRole('option').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  await s.click((p) => p.getByRole('option').first(), { ...act('1-1-17', 1), settleMs: 2500 });
  s = step(rec, '1-1-18');
  await s.click((p) => dlg(p).getByRole('button', { name: '채팅 가능' }), { ...act('1-1-18', 0), settleMs: 1500 });
  await s.click((p) => p.getByRole('menuitemradio', { name: '채팅 가능' }), { ...act('1-1-18', 1), settleMs: 1500 });
  s = step(rec, '1-1-19');
  await s.click((p) => dlg(p).getByRole('button', { name: '추가', exact: true }), { ...act('1-1-19'), settleMs: 4000 });
  s = step(rec, '1-1-20');
  await s.click(dlgTextButton('닫기'), { ...act('1-1-20'), settleMs: 2500 });
}

/* ───────────── D. 도식 크게 보기 · 저장 (1-1-21 ~ 1-1-24) ───────────── */
async function partD(rec) {
  rec.privacyExtra = privacyFor(1);
  if (startsAt(rec, '1-1-21')) await openChat(rec);
  let s = step(rec, '1-1-21');
  await s.click(lastImage, { ...act('1-1-21'), box: lastImageBox, after: (p) => viewer(p).getByRole('button').first().waitFor({ timeout: 60000 }), settleMs: 4000 });
  s = step(rec, '1-1-22');
  await s.click(viewerButton('저장 및 복사'), { ...act('1-1-22'), settleMs: 1500 });
  s = step(rec, '1-1-23');
  await s.click((p) => viewer(p).getByRole('menuitem', { name: 'PNG' }).first(), { ...act('1-1-23'), settleMs: 2500 });
  s = step(rec, '1-1-24');
  await s.click(viewerButton('닫기'), { ...act('1-1-24'), settleMs: 2500 });
}

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '공지를 한 장의 도식으로',
      summary: '긴 글 공지를 한 장의 도식 이미지로 바꿔 주는 에이전트를 Agent Builder 로 만들고, 공지를 넣어 도식을 받고 고친 뒤 팀에 공유하고 이미지를 저장해요.',
      estMinutes: 10,
    });
    rec.beforeFrame = async () => {
      await clearStaleBlur(rec.page);
      await guardIdentity(rec.page);
    };
    if (PARTS.includes('A')) await partA(rec);
    if (PARTS.includes('B')) await partB(rec);
    if (PARTS.includes('C')) await partC(rec);
    if (PARTS.includes('D')) await partD(rec);
    rec.endSection();
  },
};
