// 챌린지 20 — "말로 설명해 기술 인증 결과 통보 앱 만들기" 캡처 스크립트 (Copilot Code 로 앱을 만들고 게시, 게시된 앱 = Copilot Managed Runtime)
//   node capture.mjs run ch-code-cert-result-app [--resume | --redo 1-1-04..1-1-09]
//   node capture.mjs finalize ch-code-cert-result-app
// 전용 프로필/포트: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch19  HOL_CDP_PORT=9564
//
// 흐름: ① Copilot 홈에서 Code 로 전환해 짧은 요청 하나(화면·기능·데이터)를 보내요 → ② 앱이 만들어지면(약 10분) 미리 보기에서 검수·메일 발송·대시보드를 눌러 보고
//       → ③ 말로 한 줄 고쳐 달라고 요청하고(약 1분) 고쳐진 메일 미리 보기를 확인한 뒤 → ④ 게시하고(약 5분) 앱 주소(새 탭)에서 열어 고친 모습이 그대로 들어 있는지 봐요.
// 파트로 나눠 찍어요: HOL_CC_PARTS=A(Code 열고 요청 보내기) B(미리 보기에서 앱 눌러 보기) C(말로 고치기) D(게시하고 앱 열기). 끝낸 파트 뒤는 --redo <첫 스텝>..<끝 스텝> 으로 이어 찍어요.
// 데이터: 응시자 30명 예시 데이터는 Copilot 이 프롬프트를 보고 직접 만들어요(가상 이름·사번). 샘플 파일도 레포의 데이터도 없어요.
// 환경 값(조직 계정·참고 앱 이름을 잡는 정규식)은 레포에 두지 않고 out/ch-code-cert-result-app/ctx.json 에 둬요(.gitignore 대상).
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { OLD_ITEMS_PRIVACY, btn, challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-code-cert-result-app';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const writeCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

const APP_NAME = '[기술인증앱] 기술 인증 결과 통보';

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const BUILD_PROMPT = [
  `'${APP_NAME}' 앱을 만들어 줘. 인사팀 담당자가 시험 결과를 확인하고 응시자에게 알리는 업무용 앱이야.`,
  '[화면]',
  "- 왼쪽 위에 회사 로고(보라색 육각형 안에 흰색 별)와 'Contoso 인사팀 · 기술 인증 운영'",
  '- 위쪽에서 시험 회차(2026년 1차, 2026년 2차)를 고르고, 아래에 탭 4개: ① 처리 현황 ② 검수 ③ 메일 발송 ④ 결과 대시보드',
  '[기능]',
  "1. 처리 현황: 분야(클라우드·데이터·보안)별로 올림 → 채점 → 검수 → 메일 단계의 진행 상태. 분야마다 '다음 할 일' 버튼(예: 데이터 검수하기)을 두고 누르면 해당 화면으로 이동",
  "2. 검수: 응시자별 점수·합격 여부 표(70점 이상 합격). 담당자가 '확인'하면 '검수 완료'로 바뀜",
  "3. 메일 발송: 검수가 끝난 응시자의 결과 안내 메일 미리 보기(합격·불합격 문구는 다르게). 실제로 보내지는 말고 '발송 완료'로만 표시",
  '4. 결과 대시보드: 분야별 합격률과 점수 분포 차트',
  '[데이터]',
  '- 응시자 30명 예시 데이터(사번·이름·분야·점수)를 직접 만들어 앱에 넣어 줘. 2026년 1차는 모두 끝난 상태, 2차는 검수·발송이 일부만 끝난 진행 중 상태로',
  '- 저장 위치는 묻지 말고 앱 안에서만 처리하고, 화면은 모두 한국어로 만들어 줘',
].join('\n');

const FOLLOW_PROMPT = '불합격 메일에는 재응시 접수 방법을 한 줄 추가해 줘. 접수는 다음 회차 시험 2주 전까지 인사팀에 메일로 신청하는 방식이야.';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 말로 설명해 기술 인증 결과 통보 앱 만들기',
    subtitle: '시험 결과를 확인하고 응시자에게 알리는 인사팀 업무를, 한 번의 요청으로 앱으로 만들고 게시해요',
    thumbnailFromStep: '1-1-19',
    points: 100,
    estMinutes: 5,
    order: 20,
    category: 'code-runtime',
    tags: ['코드', '앱 만들기', '인사', 'Managed Runtime'],
    summary: '시험 결과를 확인하고 응시자에게 알리는 인사팀 업무를 말로 설명해 앱으로 만들고, 한 줄 요청으로 고친 뒤 게시해 앱 주소로 열어 봐요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(가상 회사 Contoso 인사팀의 기술 인증 시험 결과 통보)와 응시자 30명 예시 데이터는 모두 가상이에요. 응시자 데이터·사번·이름·로고(보라색 육각형 안의 별)·회사 이름은 학습자가 따라 치는 프롬프트를 보고 Copilot Code 가 직접 만든 것이에요. 레포에도 샘플 파일이 없어요.',
          '모든 화면은 데모 테넌트에서 Copilot Code 를 실제로 이어서 실행한 화면이에요(이미지 합성·손으로 그린 화면 없음). 앱을 만드는 약 10분은 완성된 앱이 미리 보기에 뜰 때까지 건너뛰었고, 말로 고치는 약 30초와 게시(몇 초~1분)도 결과 화면으로 건너뛰었어요.',
          '미리 보기에서 누른 검수 확인·발송 완료 표시는 그 브라우저의 저장소에만 남아서, 게시된 앱(새 탭)을 처음 열면 처리 상태가 처음 값으로 보여요(스텝 19 의 안내 글에 적었어요). 고친 메일 문구는 게시된 앱에도 그대로 들어 있어요.',
          '앱 이름 앞의 [기술인증앱] 은 실행 환경 정리용 접두어이고 학습 내용과 무관해요. 앱 새 탭의 계정 선택 화면은 프레임에 넣지 않았고(스크립트가 업무 계정을 눌러 넘겨요), 캡처 중 조직 계정 이름이 화면에 보이면 멈추도록 점검했어요.',
          '미리 보기·캔버스 단추를 누른 뒤 남는 안내 말풍선(캔버스 확장/복원·받아쓰기·닫기)은 캡처 직전에 숨겼어요. 데모 계정 이름·프로필 사진·세션 이름은 가리지 않았고, 이전 시험이 남긴 같은 이름의 Code 세션 1건만 왼쪽 목록에서 blur 했어요.',
        ],
      },
      scenario: '가상 회사 Contoso 인사팀: 기술 인증 시험 결과를 검수하고 응시자에게 알리는 업무 앱',
    },
  });

// ---------------------------------------------------------------- 안내 글
const P = (html) => ({ t: 'p', html });
const NOTE = (tone, html) => ({ t: 'note', tone, html });
const COPY = (label, text) => ({ t: 'copy', label, text });
const UL = (items) => ({ t: 'ul', items });
const A = (label, hint, popup) => ({ label, hint, ...(popup ? { popup } : {}) });
// 복사 문구·입력 기대값에는 줄바꿈을 못 써요(lab-audit: 한 줄 입력칸). 실제로는 여러 줄로 보냈고, 입력 판정(normalized)이 공백을 접어 비교하니 한 줄로 이은 값을 기대값으로 써요.
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const AV = (label, hint, value, popup) => ({ label, hint, value, ...(popup ? { popup } : {}) });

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

const POPUP_CODE = askCards('Code 는 어떤 기능이에요?', 'Copilot 안에서 앱을 만들어 주는 기능이에요.', [
  '하고 싶은 일을 말로 적으면 앱을 만들어 주는 Copilot 의 기능이에요.',
  '화면, 계산, 예시 데이터까지 갖춘 앱을 알아서 만들고 바로 보여 줘요.',
  'Copilot 왼쪽 위의 Code 탭에서 열어요. 따로 설치하지 않아요.',
  '시험 결과를 확인하고 응시자에게 알리는 앱을 만들 준비를 해요.',
]);

const POPUP_BUILD = {
  title: '지금 Copilot 은 무엇을 하고 있나요?',
  lead: '개발을 몰라도 괜찮아요. 하는 일은 네 가지예요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'keyboard', title: '요청 읽기', text: '화면·기능·데이터를 이해해요' },
        { icon: 'code', title: '앱 만들기', text: '화면과 계산을 만들어요' },
        { icon: 'file', title: '예시 데이터', text: '응시자 30명을 만들어 넣어요' },
        { icon: 'check-circle', title: '스스로 점검', text: '오류가 없는지 확인해요' },
      ],
    },
    NOTE('info', '만드는 동안 진행 내용이 왼쪽에 계속 보여요. 앱이 완성되면 오른쪽 미리 보기에 나타나요.'),
  ],
  confirmLabel: '알겠어요',
};

const POPUP_PREVIEW = askCards('미리 보기는 뭐예요?', 'Copilot 이 만든 앱을 바로 써 볼 수 있게 보여 주는 창이에요.', [
  'Copilot 이 만든 앱을 만들자마자 화면 안에서 써 볼 수 있게 보여 주는 창이에요.',
  '탭을 누르고 단추를 눌러 보며 앱이 요청대로 만들어졌는지 확인해요.',
  'Code 화면 오른쪽에 있어요. 오른쪽 위의 캔버스 확장을 누르면 크게 열려요.',
  '앱을 크게 열어 처리 현황부터 살펴봐요.',
]);

const POPUP_REVIEW = askCards('검수는 뭐예요?', '점수와 합격 여부가 맞는지 담당자가 확인하는 일이에요.', [
  '채점된 점수와 합격 여부를 담당자가 눈으로 확인하고 "확인"을 눌러 두는 일이에요.',
  '확인을 마친 응시자만 결과 안내 메일을 보낼 수 있어요.',
  '앱 위쪽의 ② 검수 탭에서 열어요. 처리 현황의 다음 할 일 단추로도 바로 와요.',
  '데이터 분야에서 검수를 기다리는 응시자를 확인해요.',
]);

const POPUP_FOLLOW = askCards('후속 요청은 뭐예요?', '만들어진 앱을 말로 고쳐 달라고 하는 요청이에요.', [
  '이미 만든 앱에서 바꾸고 싶은 점을 말로 적어 보내는 요청이에요.',
  '문구를 바꾸거나 기능을 더하는 일을 코드를 만지지 않고 말로 해요.',
  'Code 채팅 맨 아래의 "후속작업 요청 또는 변경 내용 요청" 칸이에요.',
  '불합격 메일에 재응시 접수 방법을 한 줄 더 넣어 달라고 해요.',
]);

const POPUP_PUBLISH = askCards('게시는 뭐예요?', '미리 보기의 앱을 실제로 쓸 수 있게 올리는 일이에요.', [
  '미리 보기에 있던 앱을 실제로 쓸 수 있게 올리는 일이에요.',
  '게시하면 앱 주소가 생겨요. 접근 권한이 있는 사람은 그 주소로 앱을 열 수 있어요.',
  'Code 미리 보기 오른쪽 위의 게시 단추예요.',
  '고친 앱을 게시하고, 앱 주소로 열어 봐요.',
]);

const POPUP_RUNTIME = {
  title: '이 앱은 어디서 돌아가요?',
  lead: 'Copilot 이 만든 앱은 Copilot Managed Runtime 에서 운영돼요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'keyboard', title: '내가 요청', text: '말로 설명해요' },
        { icon: 'code', title: 'Copilot 이 생성', text: '앱을 만들어요' },
        { icon: 'cloud', title: 'Microsoft 가 운영', text: '호스팅과 관리를 맡아요' },
        { icon: 'link', title: '팀과 공유', text: '앱 주소로 열어요' },
      ],
    },
    {
      t: 'cards',
      items: [
        { icon: 'server', title: '서버를 몰라도 돼요', text: '호스팅과 운영은 Microsoft 가 대신해요.' },
        { icon: 'shield', title: '우리 조직 안에서 안전하게', text: '앱은 조직 안에서 안전하게 호스팅돼요.' },
        { icon: 'layers', title: 'IT 가 한곳에서 관리', text: 'IT 담당자는 Microsoft 365 관리 센터에서 모든 앱을 보고 관리해요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const CODE = 'copilot.cloud.microsoft/code';
const APP = 'play.managedapps.cloud.microsoft/apps/…';

const TEXT = {
  // ------------------------------------------------ A. Code 열고 요청 보내기
  '1-1-01': {
    title: '홈에서 Code 로 전환',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('인사팀 담당자는 기술 인증 시험이 끝나면 점수를 확인하고, 합격·불합격 결과를 응시자에게 메일로 알려요. 지금까지는 표를 보며 한 명씩 처리했어요.'),
      P('이 일을 한 화면에서 처리하는 앱을 만들어 볼게요. 왼쪽 위의 <b>Code</b> 를 눌러요.'),
      NOTE('info', 'Code 는 하고 싶은 일을 말로 적으면 앱을 만들어 주는 기능이에요.'),
    ],
    actions: [A('Code 탭', '왼쪽 위 "홈 | Code" 토글의 오른쪽이에요.', POPUP_CODE)],
  },
  '1-1-02': {
    title: '한 번의 요청으로 앱 설명하기',
    url: CODE,
    body: [
      P('만들 앱을 <b>화면 → 기능 → 데이터</b> 순서로 적어서 <b>직접 입력</b>해요. 로고나 분야 이름 같은 세부 모습도 말로 정해요.'),
      COPY('입력할 프롬프트', oneLine(BUILD_PROMPT)),
      NOTE('info', '응시자 30명의 예시 데이터도 Copilot 이 직접 만들어 넣어요. 실제 응시자 정보는 필요 없어요.'),
    ],
    actions: [AV('요청 입력창', '"무엇이든 만들기" 입력창에 입력해요.', oneLine(BUILD_PROMPT))],
  },
  '1-1-03': {
    title: '앱 만들기 시작하기',
    url: CODE,
    body: [
      P('<b>보내기</b>를 누르면 Copilot 이 앱을 만들기 시작해요. 진행 상황이 실시간으로 보여요.'),
      NOTE('info', '약 10분 걸려요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 끝의 동그란 화살표 버튼이에요.', POPUP_BUILD)],
  },

  // ------------------------------------------------ B. 미리 보기에서 앱 눌러 보기
  '1-1-04': {
    title: '완성된 앱을 크게 열어 보기',
    url: CODE,
    body: [
      P('앱이 완성돼서 오른쪽 <b>미리 보기</b>에 나타났어요. 왼쪽 채팅에는 Copilot 이 무엇을 만들고 무엇을 확인했는지가 적혀 있어요.'),
      P('미리 보기가 좁으니 오른쪽 위의 <b>캔버스 확장</b>을 눌러 앱을 크게 열어요.'),
      NOTE('info', '화면은 요청할 때마다 조금씩 달라질 수 있어요. 응시자 데이터는 Copilot 이 직접 만든 예시예요.'),
    ],
    actions: [A('캔버스 확장', '미리 보기 맨 오른쪽 위, 화살표 두 개가 밖을 향한 아이콘이에요.', POPUP_PREVIEW)],
  },
  '1-1-05': {
    title: '처리 현황에서 다음 할 일 누르기',
    url: CODE,
    body: [
      P('첫 화면은 <b>① 처리 현황</b>이에요. 분야마다 올림 → 채점 → 검수 → 메일 중 어디까지 왔는지 한눈에 보여요. 위쪽에는 회사 로고와 팀 이름이 들어갔어요.'),
      P('데이터 분야는 검수가 4/10명에서 멈춰 있어요. 오른쪽 <b>다음 할 일</b>의 <b>데이터 검수하기</b>를 눌러요.'),
    ],
    actions: [A('데이터 검수하기', '"데이터" 줄 맨 오른쪽의 파란 단추예요.', POPUP_REVIEW)],
  },
  '1-1-06': {
    title: '검수 대기 응시자 확인하기',
    url: CODE,
    body: [
      P('<b>② 검수</b> 탭이 열렸어요. 응시자별 점수와 합격 여부(70점 이상 합격)가 표로 나오고, 검수를 기다리는 사람에게는 <b>확인</b> 단추가 있어요.'),
      P('먼저 검수 대기인 응시자 한 명의 <b>확인</b>을 눌러 점수를 확인했다고 표시해요. 그다음 위쪽의 <b>모두 확인</b>으로 남은 사람을 한 번에 처리해요.'),
      NOTE('warn', 'AI 가 만든 앱의 숫자는 실제 업무에서는 원본 성적표와 한 번 대조한 뒤 확인해요.'),
    ],
    actions: [A('첫 번째 확인 단추', '검수 대기인 줄 맨 오른쪽의 "확인" 단추예요.'), A('모두 확인 단추', '표 위쪽 오른쪽 끝의 파란 단추예요.')],
  },
  '1-1-07': {
    title: '메일 발송 탭 열기',
    url: CODE,
    body: [P('검수를 마친 응시자만 메일 발송 대상이 돼요. 위쪽 <b>③ 메일 발송</b> 탭을 눌러요.')],
    actions: [A('③ 메일 발송 탭', '탭 줄의 세 번째 탭이에요.')],
  },
  '1-1-08': {
    title: '결과 안내 메일 미리 보기',
    url: CODE,
    body: [
      P('왼쪽은 받는 사람 목록이고, 오른쪽은 선택한 사람에게 갈 메일이에요. 지금은 불합격한 응시자의 메일이 보여요.'),
      P('합격한 응시자를 눌러 문구가 어떻게 다른지 비교해요.'),
    ],
    actions: [A('합격한 응시자', '목록에서 "합격" 배지가 붙은 줄이에요.')],
  },
  '1-1-09': {
    title: '발송 완료로 표시하기',
    url: CODE,
    body: [
      P('이 앱은 실제 메일을 보내지 않고, 보낸 것으로 <b>표시</b>만 해요. 오른쪽 아래의 <b>발송 완료로 표시</b>를 눌러요.'),
    ],
    actions: [A('발송 완료로 표시', '메일 미리 보기 오른쪽 아래의 파란 단추예요.')],
  },
  '1-1-10': {
    title: '결과 대시보드 보기',
    url: CODE,
    body: [
      P('메일 아래에 <b>발송 완료</b>와 시각이 표시됐어요. 실제로 보내지는 않았지만 보낸 것으로 기록돼요.'),
      P('이제 위쪽 <b>④ 결과 대시보드</b> 탭을 눌러 분야별 합격률과 점수 분포를 봐요.'),
    ],
    actions: [A('④ 결과 대시보드 탭', '탭 줄의 맨 오른쪽 탭이에요.')],
  },

  // ------------------------------------------------ C. 말로 고치기
  '1-1-11': {
    title: '메일 문구를 고치고 싶어요: 채팅으로 돌아가기',
    url: CODE,
    body: [
      P('합격률과 점수 분포가 차트와 표로 나와요. 이제 불합격 메일에 <b>재응시 접수 방법</b>을 더 넣고 싶어요.'),
      P('Copilot 에게 고쳐 달라고 하려면 채팅이 보여야 해요. 오른쪽 위의 <b>캔버스 복원</b>을 눌러요.'),
    ],
    actions: [A('캔버스 복원', '미리 보기 맨 오른쪽 위, 화살표 두 개가 안쪽을 향한 아이콘이에요.')],
  },
  '1-1-12': {
    title: '말로 한 줄 고쳐 달라고 하기',
    url: CODE,
    body: [
      P('채팅 맨 아래의 <b>후속작업 요청</b> 칸에 바꾸고 싶은 점을 <b>직접 입력</b>해요. 코드를 열 필요가 없어요.'),
      COPY('입력할 요청', FOLLOW_PROMPT),
    ],
    actions: [AV('후속작업 요청 입력칸', '채팅 맨 아래 "후속작업 요청 또는 변경 내용 요청" 칸이에요.', FOLLOW_PROMPT, POPUP_FOLLOW)],
  },
  '1-1-13': {
    title: '고치는 과정 지켜보기',
    url: CODE,
    body: [
      P('<b>보내기</b>를 누르면 Copilot 이 앱의 메일 문구를 고쳐요. 처음 만들 때보다 훨씬 빨라요.'),
      NOTE('info', '약 1분 걸려요.'),
    ],
    actions: [A('보내기 버튼', '입력칸 오른쪽 끝의 동그란 화살표 버튼이에요.')],
  },
  '1-1-14': {
    title: '고쳐진 앱 크게 열기',
    url: CODE,
    body: [
      P('Copilot 이 고친 내용을 채팅에 알려 줘요. 이번 수정은 우선 <b>미리 보기</b>에만 반영돼요.'),
      P('다시 오른쪽 위의 <b>캔버스 확장</b>을 눌러 고쳐진 앱을 크게 열어요.'),
    ],
    actions: [A('캔버스 확장', '미리 보기 맨 오른쪽 위, 화살표 두 개가 밖을 향한 아이콘이에요.')],
  },
  '1-1-15': {
    title: '고친 불합격 메일 확인하기',
    url: CODE,
    body: [
      P('고친 앱이 크게 열렸어요. 위쪽 <b>③ 메일 발송</b> 탭을 눌러 불합격 메일을 열어 봐요.'),
    ],
    actions: [A('③ 메일 발송 탭', '탭 줄의 세 번째 탭이에요.')],
  },

  // ------------------------------------------------ D. 게시하고 앱 주소로 열기
  '1-1-16': {
    title: '고친 앱 게시하기',
    url: CODE,
    body: [
      P('불합격 메일에 <b>재응시 접수</b> 안내 한 줄이 들어갔어요. 코드를 만지지 않고 말로만 고쳤어요.'),
      P('마음에 들면 오른쪽 위의 <b>게시</b>를 눌러 앱을 올려요.'),
      NOTE('info', '약 5분 걸려요.'),
    ],
    actions: [A('게시 단추', '미리 보기 맨 위 오른쪽, "공유" 옆의 단추예요.', POPUP_PUBLISH)],
  },
  '1-1-17': {
    title: '게시된 앱 열기',
    url: CODE,
    body: [
      P('"앱이 게시되었습니다" 안내가 떴어요. <b>앱 열기</b>를 누르면 앱 주소(<code>play.managedapps.cloud.microsoft</code>)의 새 탭에서 열려요.'),
      NOTE('info', '처음 열 때 로그인 계정을 고르는 화면이 먼저 나오면 업무 계정을 눌러요.'),
    ],
    actions: [A('앱 열기', '안내 창의 "앱 열기" 단추예요.', POPUP_RUNTIME)],
  },
  '1-1-18': {
    title: '게시된 앱에서 메일 문구 확인하기',
    url: APP,
    body: [
      P('앱이 자기 주소의 새 탭에서 열렸어요. 미리 보기와 같은 앱이고, 주소만 있으면 팀도 열 수 있어요.'),
      P('이 앱에도 고친 문구가 들어갔는지 볼게요. 위쪽 <b>③ 메일 발송</b> 탭을 눌러요.'),
    ],
    actions: [A('③ 메일 발송 탭', '탭 줄의 세 번째 탭이에요.')],
  },
  '1-1-19': {
    title: '게시된 앱 끝까지 살펴보기',
    url: APP,
    body: [
      P('게시된 앱의 불합격 메일에도 <b>재응시 접수 방법</b>이 그대로 들어 있어요.'),
      P('말로 요청해 만들고, 말로 고치고, 게시해서 주소로 여는 것까지 마쳤어요. 마지막으로 <b>④ 결과 대시보드</b>를 열어 봐요.'),
      NOTE('info', '앱의 처리 상태(검수 완료·발송 완료)는 쓰는 브라우저마다 따로 저장돼요. 팀이 같은 기록을 같이 보려면 저장 위치를 정해 달라고 요청해요.'),
    ],
    actions: [A('④ 결과 대시보드 탭', '탭 줄의 맨 오른쪽 탭이에요.')],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '말로 설명하면 업무 앱이 만들어져요',
    lead: '시험 결과를 확인하고 응시자에게 알리는 일을, 한 번의 요청으로 앱으로 만들어 봐요.',
    blocks: [
      {
        t: 'flow',
        title: '이렇게 진행해요',
        items: [
          { icon: 'keyboard', title: '말로 요청', text: '화면·기능·데이터를 한 번에 적어요' },
          { icon: 'code', title: '앱 만들기', text: 'Copilot 이 앱을 만들어 줘요' },
          { icon: 'refresh', title: '말로 고치기', text: '바꾸고 싶은 점을 한 줄로 요청해요' },
          { icon: 'globe', title: '게시하고 열기', text: '앱 주소로 열어 확인해요' },
        ],
      },
      {
        t: 'cards',
        title: '앱으로 만들면 달라지는 점',
        items: [
          { icon: 'layers', title: '한 화면에서 처리', text: '진행 현황, 검수, 메일 안내, 결과 통계를 탭으로 오가며 봐요.' },
          { icon: 'sparkle', title: '말로 바로 수정', text: '문구나 기능을 바꾸고 싶으면 한 줄로 요청해요.' },
          { icon: 'link', title: '주소로 공유', text: '게시한 앱은 주소로 열 수 있어요. IT 담당자가 관리 센터에서 한곳에서 관리해요.' },
        ],
      },
    ],
    startLabel: '챌린지 시작하기',
  },
};

// ---------------------------------------------------------------- 화면 도우미
const PARTS = (process.env.HOL_CC_PARTS ?? 'ABCD').toUpperCase();
const live = (s) => s.constructor.name !== 'SkippedStep';
// 이 단계의 이동/준비 코드를 실행할지: --redo 범위가 첫 스텝을 포함하거나, --resume 이면 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);
const act = (id, i) => TEXT[id].actions[i];
const step = (rec, id) => rec.step({ id, ...TEXT[id] });

// 화면에 이 글자들이 보이면 캡처를 멈춰요: 조직 계정·참고용 다른 테넌트 계정(ctx.json 의 corpPattern), 참고로 삼은 실제 회사의 이름·약칭(레포에 글자로 남기지 않으려고 조각을 이어 만들어요)
const corpRe = () => new RegExp(readCtx().corpPattern ?? '@microsoft\\.com', 'i');
const REF_RE = new RegExp(['\\bC\\s?J\\b', '\\bO\\s?N\\s?S\\b', 'o\\s?l\\s?i\\s?v\\s?e\\s?n\\s?e\\s?t\\s?w\\s?o\\s?r\\s?k\\s?s', '올\\s?리\\s?브'].join('|'), 'i');
// 눈에 안 보이는 로그인 도우미 프레임(savedusers·Me.srf)에는 저장된 계정 정보가 들어 있어서 빼고 읽어요
const allText = async (p) => {
  const parts = [];
  for (const f of p.frames()) {
    if (f !== p.mainFrame() && /login\.(microsoftonline|live)\.com/.test(f.url())) continue;
    parts.push(await f.locator('body').innerText({ timeout: 3000 }).catch(() => ''));
  }
  return parts.join('\n');
};

// 이전 시험이 남긴 같은 이름의 Code 세션(왼쪽 목록)은 삭제하지 않고 화면에서만 가려요 — 위쪽(방금 만든 것) 하나만 남겨요.
const PRIVACY = OLD_ITEMS_PRIVACY({ maskNth: [{ pattern: '^기술 인증 결과 통보', scope: 'body', keep: 1 }, { pattern: '^Two-Number Addition', scope: '[role="navigation"]', row: 'a, li', keep: 0 }] });
// 단추를 누른 뒤 남는 안내 말풍선(툴팁: 캔버스 확장/복원, 받아쓰기, 닫기)은 프레임에 안 담아요. 단추 자체(아이콘만 있는 button)는 건드리지 않고 말풍선 글자 요소만 숨겨요.
const hideTooltips = (p) =>
  p
    .getByText(/^(캔버스 (복원|확장)|받아쓰기|닫기)$/)
    .evaluateAll((els) => els.forEach((el) => !el.closest('button,[role="button"]') && el.style.setProperty('visibility', 'hidden', 'important')))
    .catch(() => {});

const codeTab = (p) => p.getByRole('tab', { name: 'Code', exact: true }).first();
const composer = (p) => p.getByRole('textbox', { name: '무엇이든 만들기' }).first();
const followBox = (p) => p.getByRole('textbox', { name: /후속작업 요청/ }).first();
const sendBtn = btn('메시지 보내기');
const previewFrame = (p) => p.frames().find((f) => /island\.powerapps\.com\/v1\/preview/.test(f.url()));
const STOP = (p) => p.getByRole('button', { name: /^(응답 생성 중지|중지)$/ });

// 입력칸을 먼저 눌러 포커스를 둔 뒤 천천히 쳐요 (누르자마자 치면 앞 글자가 빠지는 일이 있어요)
const typed = async (s, page, target, text, o) => {
  if (live(s)) {
    const loc = (typeof target === 'function' ? await target(page) : page.locator(target)).first();
    await loc.click();
    await sleep(800);
  }
  return s.input(target, text, { ...o, noClick: true, preDelay: 300 });
};

// Code 가 앱을 만들고 미리 보기에 그릴 때까지: 응답 생성 중지 단추가 사라지고, 미리 보기에 탭(검수·메일 발송·결과 대시보드)이 보일 때 3번 연속
const untilBuilt = async (page, ms = 25 * 60 * 1000) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < ms) {
    const stop = await STOP(page).count();
    const pf = previewFrame(page);
    const t = pf ? await pf.locator('body').innerText().catch(() => '') : '';
    const ready = /검수/.test(t) && /메일 발송/.test(t) && /대시보드/.test(t);
    idle = !stop && ready ? idle + 1 : 0;
    if (idle >= 3) {
      await sleep(2500);
      return;
    }
    await sleep(6000);
  }
  throw new Error('앱 생성이 끝나지 않았어요(시간 초과).');
};

/* ───────────── 미리 보기·게시된 앱 도우미 ───────────── */
// 마우스를 빈 곳에 두고 포커스를 풀어, 단추 위의 안내 말풍선·강조 테두리가 프레임에 남지 않게 해요
const blurActive = () => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  a?.blur?.();
};
const park = async (p) => {
  await p.mouse.move(900, 985);
  await p.evaluate(blurActive).catch(() => {});
  for (const f of p.frames()) if (f !== p.mainFrame()) await f.evaluate(blurActive).catch(() => {});
  await sleep(300);
};
const pv = (fn) => (p) => fn(previewFrame(p));
const pvTab = (re) => pv((f) => f.getByRole('tab', { name: re }).first());
const expandBtn = (p) => p.getByRole('button', { name: '캔버스 확장' }).first();
const restoreBtn = (p) => p.getByRole('button', { name: '캔버스 복원' }).first();
const recipients = (f) => f.getByRole('list', { name: '수신자' }).getByRole('button');
const appFrame = (p) => p.frames().filter((f) => /powerplatformusercontent\.com/.test(f.url())).at(-1);
const appTab = (re) => (p) => appFrame(p).getByRole('tab', { name: re }).first();

// 새 탭이 열리는 클릭: 클릭한 뒤 새 탭으로 갈아타서 이어 찍어요
const followNewTab = (rec) => async (loc, page) => {
  const waiter = page.context().waitForEvent('page', { timeout: 20000 }).catch(() => null);
  await loc.click();
  const np = await waiter;
  if (np) {
    await np.waitForLoadState('domcontentloaded').catch(() => {});
    rec.page = np;
    await np.bringToFront();
    writeCtx({ appUrl: np.url() }); // 로그인 화면 주소일 수 있어서 열린 뒤 다시 써요(앱 고유 번호가 들어 있어 레포에 두지 않아요)
  }
};
// 계정 선택 화면이 끼어들면 업무 계정 줄을 눌러요(자격증명을 입력하지 않아요 — Windows 에 연결된 계정이에요). 이 화면은 프레임에 담지 않아요.
async function chooseAccount(page) {
  const tile = page.getByText(/admin@[\w.-]+\.onmicrosoft\.com/).first();
  if (/login\.microsoftonline\.com/.test(page.url()) && (await tile.count())) {
    await tile.click();
    await sleep(9000);
    return true;
  }
  return false;
}
// 게시된 앱 탭이 그려질 때까지(계정 선택이 끼면 넘겨요)
const untilAppReady = async (page, ms = 120000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await chooseAccount(page);
    const f = appFrame(page);
    const t = f ? await f.locator('body').innerText().catch(() => '') : '';
    if (/메일 발송/.test(t) && /결과 대시보드/.test(t)) {
      writeCtx({ appUrl: page.url() });
      await sleep(3000);
      return;
    }
    await sleep(2500);
  }
  throw new Error('게시된 앱이 열리지 않았어요(시간 초과).');
};
// --redo 로 이어 찍을 때 어느 탭에서 이어 가는지: 가장 마지막에 연 해당 주소 탭으로 맞춰요
const useTab = async (rec, pattern) => {
  const page = rec.page.context().pages().filter((p) => pattern.test(p.url())).at(-1);
  if (page && page !== rec.page) {
    rec.page = page;
    await page.bringToFront();
    rec.invalidate();
  }
};
// Code 세션 화면으로: 이미 그 세션이면 그대로 두고, 미리 보기에 앱이 그려질 때까지 기다려요
async function openSession(rec) {
  const page = rec.page;
  const url = readCtx().sessionUrl;
  if (!url) throw new Error(`Code 세션 주소가 없어요: ${CTX_FILE} (A 파트가 써요)`);
  if (!page.url().includes(url.split('#')[1])) {
    await page.goto('about:blank');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
  }
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const f = previewFrame(page);
    const t = f ? await f.locator('body').innerText().catch(() => '') : '';
    if (/메일 발송/.test(t) && /결과 대시보드/.test(t)) break;
    await sleep(2000);
  }
  await sleep(2500);
  rec.invalidate();
}
// 미리 보기 앱을 처음 상태로(다시 찍을 때 지난번에 누른 검수·발송 기록을 지워요)
async function resetPreview(page) {
  const f = previewFrame(page);
  await f
    ?.evaluate(async () => {
      try {
        localStorage.clear();
        sessionStorage.clear();
        for (const d of (await indexedDB.databases?.()) ?? []) indexedDB.deleteDatabase(d.name);
      } catch {}
    })
    .catch(() => {});
  await page.getByRole('button', { name: '앱 미리 보기 새로 고침' }).first().click();
  await sleep(6000);
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const g = previewFrame(page);
    if (g && /처리 현황/.test(await g.locator('body').innerText().catch(() => ''))) break;
    await sleep(1500);
  }
  await sleep(1500);
}
// 캔버스를 원하는 상태로(expanded: 미리 보기를 크게)
async function ensureCanvas(page, expanded) {
  const isExpanded = (await restoreBtn(page).count()) > 0;
  if (expanded && !isExpanded) await expandBtn(page).click();
  if (!expanded && isExpanded) await restoreBtn(page).click();
  await sleep(1800);
  await park(page);
}
// 고치는 요청이 끝날 때까지: 응답 생성 중지 단추가 사라지고 미리 보기가 다시 그려져 있을 때 3번 연속(최소 20초)
const untilFollowDone = async (page, ms = 10 * 60 * 1000) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < ms) {
    const stop = await STOP(page).count();
    const pf = previewFrame(page);
    const t = pf ? await pf.locator('body').innerText().catch(() => '') : '';
    idle = !stop && /메일 발송/.test(t) && Date.now() - t0 > 20000 ? idle + 1 : 0;
    if (idle >= 3) {
      await sleep(2500);
      return;
    }
    await sleep(5000);
  }
  throw new Error('앱 수정이 끝나지 않았어요(시간 초과).');
};
// 게시가 끝나 "앱이 게시되었습니다" 안내가 뜰 때까지
const untilPublished = async (page, ms = 20 * 60 * 1000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.getByText(/앱이 게시되었습니다/).count()) {
      await sleep(600);
      return;
    }
    if (await page.getByText(/게시하지 못|게시에 실패|게시 실패/).count()) throw new Error('게시가 실패했어요.');
    await sleep(1000);
  }
  throw new Error('게시가 끝나지 않았어요(시간 초과).');
};

/* ───────────── B. 미리 보기에서 앱 눌러 보기 ───────────── */
async function partB(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-04')) {
    await openSession(rec);
    if (rec.redo) await resetPreview(page);
    await ensureCanvas(page, false);
    await pvTab(/처리 현황/)(page).click();
    await sleep(1500);
    await park(page);
    rec.invalidate();
  }
  let s = step(rec, '1-1-04');
  await s.click(expandBtn, { ...act('1-1-04', 0), after: park, settleMs: 2500 });

  s = step(rec, '1-1-05');
  await s.click(pv((f) => f.getByRole('button', { name: /데이터 검수하기/ }).first()), { ...act('1-1-05', 0), after: park, settleMs: 2000 });

  s = step(rec, '1-1-06');
  await s.click(pv((f) => f.getByRole('button', { name: '확인', exact: true }).first()), { ...act('1-1-06', 0), after: park, settleMs: 1500 });
  await s.click(pv((f) => f.getByRole('button', { name: /모두 확인$/ }).first()), { ...act('1-1-06', 1), after: park, settleMs: 2000 });

  s = step(rec, '1-1-07');
  await s.click(pvTab(/메일 발송/), { ...act('1-1-07', 0), after: park, settleMs: 2000 });

  s = step(rec, '1-1-08');
  await s.click(pv((f) => recipients(f).filter({ hasText: '합격' }).filter({ hasNotText: '불합격' }).filter({ hasText: '발송 대기' }).first()), { ...act('1-1-08', 0), after: park, settleMs: 1500 });

  s = step(rec, '1-1-09');
  await s.click(pv((f) => f.getByRole('button', { name: '발송 완료로 표시', exact: true }).first()), { ...act('1-1-09', 0), after: park, settleMs: 1800 });

  s = step(rec, '1-1-10');
  await s.click(pvTab(/결과 대시보드/), { ...act('1-1-10', 0), after: park, settleMs: 3000 });
}

/* ───────────── C. 말로 고치기 ───────────── */
async function partC(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-11')) {
    await openSession(rec);
    await ensureCanvas(page, true);
    rec.invalidate();
  }
  let s = step(rec, '1-1-11');
  await s.click(restoreBtn, { ...act('1-1-11', 0), after: park, settleMs: 2500 });

  s = step(rec, '1-1-12');
  await typed(s, page, followBox, FOLLOW_PROMPT, { ...act('1-1-12', 0), match: 'normalized', typeDelay: 8, settleMs: 1200 });

  s = step(rec, '1-1-13');
  await s.click(sendBtn, {
    ...act('1-1-13', 0),
    wait: { label: 'Copilot 이 앱을 고치는 중…', afterMs: 10000, ms: 5000, until: (p) => untilFollowDone(p) },
    settleMs: 2000,
  });

  if (rec.redo && setup(rec, '1-1-14')) {
    await openSession(rec);
    await ensureCanvas(page, false);
    await pvTab(/처리 현황/)(page).click();
    await sleep(1500);
    await park(page);
    rec.invalidate();
  }
  s = step(rec, '1-1-14');
  await s.click(expandBtn, { ...act('1-1-14', 0), after: park, settleMs: 2500 });

  s = step(rec, '1-1-15');
  await s.click(pvTab(/메일 발송/), { ...act('1-1-15', 0), after: park, settleMs: 2000 });
}

/* ───────────── D. 게시하고 앱 주소로 열기 ───────────── */
async function partD(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-16')) {
    await openSession(rec);
    await ensureCanvas(page, true);
    await pvTab(/메일 발송/)(page).click(); // 앞 파트가 끝난 화면(고친 불합격 메일)으로
    await sleep(1800);
    await park(page);
    rec.invalidate();
  }
  let s = step(rec, '1-1-16');
  await s.click((p) => p.getByRole('button', { name: /게시$/ }).last(), {
    ...act('1-1-16', 0),
    wait: { label: '앱을 게시하는 중…', afterMs: 6000, ms: 7000, until: (p) => untilPublished(p) },
    settleMs: 800,
  });

  s = step(rec, '1-1-17');
  await s.click((p) => p.getByRole('button', { name: '앱 열기', exact: true }).first(), {
    ...act('1-1-17', 0),
    perform: async (loc, p) => {
      await followNewTab(rec)(loc, p);
      await untilAppReady(rec.page);
    },
    settleMs: 1500,
  });

  if (setup(rec, '1-1-18')) await useTab(rec, /play\.managedapps\.cloud\.microsoft/);
  s = step(rec, '1-1-18');
  await s.click(appTab(/메일 발송/), { ...act('1-1-18', 0), after: park, settleMs: 2000 });

  s = step(rec, '1-1-19');
  await s.click(appTab(/결과 대시보드/), { ...act('1-1-19', 0), after: park, settleMs: 3000 });
}

/* ───────────── A. Code 열고 요청 보내기 ───────────── */
async function partA(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click(codeTab, { ...act('1-1-01', 0), settleMs: 5000 });

  s = step(rec, '1-1-02');
  await typed(s, page, composer, BUILD_PROMPT, { ...act('1-1-02', 0), match: 'normalized', typeDelay: 8, settleMs: 1200 });

  s = step(rec, '1-1-03');
  await s.click(sendBtn, {
    ...act('1-1-03', 0),
    wait: { label: 'Copilot 이 앱을 만드는 중…', afterMs: 40000, ms: 7000, until: (p) => untilBuilt(p) },
    settleMs: 2000,
  });
  if (live(s)) writeCtx({ sessionUrl: page.url(), builtAt: new Date().toISOString() });
}

/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '말로 요청해 앱 만들고 게시하기',
      summary: '시험 결과를 확인하고 알리는 업무를 한 번의 요청으로 앱으로 만들고, 말로 한 줄 고친 뒤 게시해 앱 주소로 열어 봐요.',
      estMinutes: 5,
    });
    rec.privacyExtra = PRIVACY;
    rec.beforeFrame = async () => {
      const p = rec.page;
      if (/login\.microsoftonline\.com/.test(p.url())) throw new Error('계정 선택 화면이 프레임에 잡히려 해요. 캡처를 멈춰요.');
      await hideTooltips(p);
      const txt = await allText(p);
      if (corpRe().test(txt)) throw new Error('조직 계정 또는 참고용 다른 계정 이름이 화면에 보여요. 캡처를 멈춰요.');
      if (REF_RE.test(txt)) throw new Error('참고로 삼은 실제 회사의 이름이 화면에 보여요. 캡처를 멈춰요.');
    };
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
