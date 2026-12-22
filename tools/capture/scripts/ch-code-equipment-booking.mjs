// 챌린지 16 — "수기로 하던 장비 예약, 앱으로 바꾸기" 캡처 스크립트
//   node capture.mjs run ch-code-equipment-booking [--resume | --redo 1-1-30..1-1-40]
//   node capture.mjs finalize ch-code-equipment-booking
// 전용 프로필/포트: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch16  HOL_CDP_PORT=9561
//
// 흐름: ① 웹 Excel 에서 예약 요청 4건을 줄마다 눌러 겹침을 직접 확인(수기) → ② Copilot Code 에 엑셀을 올리고 앱을 요청 → ③ "앱에서 열기"로 앱 주소(새 탭)를 열고 → ④ 같은 4건을 앱에 넣어 봐요.
// 스텝: A=Excel 수기(01~15) B=Copilot·Code 열고 요청 보내기(16~21) C=되묻는 질문·공유·앱에서 열기(22~29) D=앱에서 4건 해 보기(30~40)
// 한 번에 끝까지 돌려요(약 25~30분). 중간에 실패하면 --resume 으로 이어 찍어요(Code 생성을 다시 하지 않아요). --redo 는 A(01~15)만 가능해요:
//   B~C(16~29) 는 Code 세션을 새로 만들어야 하고, D(30~40) 는 앱이 예약을 SharePoint 목록에 저장해서(이미 들어간 예약은 겹침으로 막혀요) 같은 앱으로 다시 찍을 수 없어요.
// 시나리오는 모두 가상이에요. 통합문서 주소·앱 주소(앱 고유 번호 포함)는 레포에 두지 않고 out/ch-code-equipment-booking/ctx.json({ workbookUrl, appUrl }, .gitignore) 에서 읽고 써요.
// 환경: out/privacy.json 의 names 에 조직 계정 이름을 넣어 두면(계정 선택 화면의 조직 계정 줄 등) 자동으로 가려요. 통합문서는 sample-data/equipment-booking.mjs 로 만들어 OneDrive 에 올려요.
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { sampleDir } from '../lib/paths.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { btn, challengeMeta, sleep, tab } from './_ch-common.mjs';

const LAB = 'ch-code-equipment-booking';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const writeCtx = (patch) => writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');

const WORKBOOK_FILE = '[장비예약] 장비 예약 현황.xlsx';
const CODE_PROMPT = "첨부한 장비 예약 현황 엑셀을 바탕으로 장비 예약 앱을 만들어 줘. 장비를 고르고 날짜·시작·종료 시간·예약자를 입력해 예약하고, 같은 장비의 시간이 겹치면 예약되지 않게 막고 '이미 예약됨'이라고 알려 줘. 장비별 하루 시간표도 보여 줘. 설명은 한국어로 해 줘.";

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 수기로 하던 장비 예약, 앱으로 바꾸기',
    subtitle: '엑셀에서 겹침을 눈으로 확인하던 장비 예약을, 말로 요청해 만든 앱이 예약하는 순간 막아 주는 일로 바꿔요',
    thumbnailFromStep: '1-1-35',
    points: 150,
    estMinutes: 10,
    order: 12,
    category: 'code-runtime',
    tags: ['코드', '앱 만들기', 'Excel'],
    summary: '엑셀에서 장비 예약이 겹치는지 눈으로 확인하던 일을, 한 문장으로 요청해 만든 앱이 예약하는 순간 막아 주는 일로 바꿔 봐요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(장비 3종 예약 현황, 요청 4건)와 입력 문구는 모두 가상이에요. 통합문서를 데모 테넌트의 OneDrive 에 올리고, Copilot 이 만든 앱을 그 위에서 실제로 실행한 화면이에요.',
          '앞부분은 웹 Excel 에서 실제로 줄을 누르고 값을 입력한 화면이에요(셀을 누른 뒤 F2 로 편집해 입력하고 Tab/Enter 로 확정).',
          '엑셀 파일 올리기는 실제 OS 파일 대화상자를 캡처한 화면이에요(가상 엑셀과 방해용 가상 엑셀 2개). 이름, 계정, 테넌트 정보 중 진짜 신원(조직 계정)이 보이는 곳만 blur 했어요.',
          'Copilot 이 앱을 만드는 도중 저장 위치(SharePoint 사이트·목록), 엑셀의 기존 예약 21건을 넣을지 되묻고 승인 카드를 띄워요. 되묻는 질문과 순서는 실행마다 조금씩 달라질 수 있어요.',
          '앱 주소는 Microsoft 가 운영하는 주소(play.managedapps.cloud.microsoft)의 새 탭이에요. 앱마다 붙는 고유 번호는 화면 밖 글에 넣지 않았어요. 처음 열 때 계정 선택(업무 계정)과 SharePoint 연결 허용을 한 번 물어요.',
          '앱은 열 때 오늘 날짜(캡처일 12월 2일)를 보여 줘서, 시간표에서 12월 10일로 날짜를 바꾸는 단계가 들어 있어요.',
        ],
      },
      scenario: '가상 팀의 장비 예약 담당: 빔프로젝터·노트북·촬영 카메라 3종, 12월 10일 예약 요청 4건',
    },
  });

// ---------------------------------------------------------------- 안내 글
const P = (html) => ({ t: 'p', html });
const NOTE = (tone, html) => ({ t: 'note', tone, html });
const COPY = (label, text) => ({ t: 'copy', label, text });
const UL = (items) => ({ t: 'ul', items });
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

const POPUP_EXCEL = askCards('이 엑셀은 어떤 파일이에요?', '장비 예약을 적어 두는 표예요.', [
  '빔프로젝터, 노트북, 촬영 카메라의 예약을 적어 둔 Excel 통합 문서예요.',
  '날짜, 시작, 종료, 예약자가 한 줄에 예약 하나씩 들어 있어요.',
  '웹 브라우저에서 Excel 로 열었어요. 화면 아래 탭이 장비 이름이에요.',
  '새 요청이 기존 예약과 겹치는지 줄을 눌러 가며 확인해요.',
]);

const POPUP_CODE = askCards('Code 는 어떤 기능이에요?', 'Copilot 안에서 앱을 만들어 주는 기능이에요.', [
  '하고 싶은 일을 말로 적으면 앱을 만들어 주는 Copilot 의 기능이에요.',
  '엑셀 같은 파일을 읽고, 필요한 입력 화면과 기능을 갖춘 앱을 만들어요.',
  'Copilot 왼쪽 위의 Code 탭에서 열어요. 따로 설치하지 않아요.',
  '방금 쓴 예약 현황 엑셀을 붙이고, 만들 앱을 한 문장으로 요청해요.',
]);

const POPUP_APP = askCards('지금 열린 화면은 뭐예요?', '방금 만든 앱을 별도 주소로 연 화면이에요.', [
  'Copilot 이 만든 장비 예약 앱이에요. 앱 주소가 따로 있는 진짜 앱이에요.',
  '장비별로 예약을 받고, 시간이 겹치면 막고, 하루 시간표를 보여 줘요.',
  'Copilot 미리 보기의 앱에서 열기로 열어요. 이 주소를 보내면 팀도 열 수 있어요.',
  '수기로 처리했던 예약 요청 4건을 이 앱에 똑같이 넣어 봐요.',
]);

const POPUP_BUILD = {
  title: '지금 Copilot 은 무엇을 하고 있나요?',
  lead: '개발을 몰라도 괜찮아요. 하는 일은 세 가지예요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'file', title: '엑셀 읽기', text: '장비 이름과 기존 예약 시간을 읽어요' },
        { icon: 'code', title: '앱 만들기', text: '입력 화면과 시간표를 만들어요' },
        { icon: 'cloud', title: '저장 위치 묻기', text: '예약을 어디에 둘지 물어봐요' },
      ],
    },
    NOTE('info', '몇 분 걸려요. 중간에 Copilot 이 물어보는 카드에 답하면 이어서 만들어요.'),
  ],
  confirmLabel: '알겠어요',
};

const REQ_LIST = UL([
  '<b>요청 1</b>: 노트북 13:00~14:00, 김하늘',
  '<b>요청 2</b>: 빔프로젝터 10:00~12:00, 박지훈',
  '<b>요청 3</b>: 촬영 카메라 11:00~13:00, 이도현',
  '<b>요청 4</b>: 빔프로젝터 16:00~17:00, 최유진',
]);

const XL = 'excel.cloud.microsoft';
const CODE = 'copilot.cloud.microsoft/code';
const APP = 'play.managedapps.cloud.microsoft/apps/…';

const TEXT = {
  // ------------------------------------------------ A. 엑셀로 직접 (수기)
  '1-1-01': {
    title: '요청 1: 노트북 탭 열기',
    url: XL,
    body: [
      P('여러분은 팀의 장비 예약을 맡고 있어요. 장비는 <b>빔프로젝터, 노트북, 촬영 카메라</b> 세 가지예요.'),
      P('예약 현황은 엑셀에 <b>장비별 탭</b>으로 적혀 있어요. 오늘 예약 요청이 4건 들어왔어요. 모두 <b>12월 10일(목)</b> 이에요.'),
      REQ_LIST,
      NOTE('info', '같은 장비의 시간이 조금이라도 겹치면 예약할 수 없어요. 겹치는지는 줄을 하나씩 눌러 가며 확인해요.'),
      P('먼저 요청 1의 장비인 <b>노트북</b> 탭을 눌러요.'),
    ],
    actions: [A('노트북 탭', '화면 맨 아래 시트 탭 줄에서 빔프로젝터 오른쪽이에요.', POPUP_EXCEL)],
  },
  '1-1-02': {
    title: '12월 10일 줄 확인하기 (1/2)',
    url: XL,
    body: [
      P('노트북 탭이 열렸어요. 요청 1은 <b>12월 10일 13:00~14:00</b> 이에요.'),
      P('날짜가 다른 줄은 볼 필요가 없어요. <b>12/10(목) 09:00~11:00</b> 줄을 눌러 시간을 확인해요.'),
    ],
    actions: [A('12/10 09:00~11:00 줄', '표 위쪽에서 날짜가 12/10(목)인 첫 번째 줄(4행)이에요.')],
  },
  '1-1-03': {
    title: '12월 10일 줄 확인하기 (2/2)',
    url: XL,
    body: [
      P('09:00~11:00 은 13:00 보다 먼저 끝나요. 겹치지 않아요.'),
      P('다음 줄 <b>12/10(목) 15:00~17:00</b> 을 눌러요.'),
    ],
    actions: [A('12/10 15:00~17:00 줄', '바로 아래 줄(5행)이에요. 날짜가 12/10(목)이에요.')],
  },
  '1-1-04': {
    title: '겹치는 줄이 없으면 새 줄에 입력하기 (1/2)',
    url: XL,
    body: [
      P('15:00 에 시작하는 줄이라 14:00 에 끝나는 요청과 겹치지 않아요. 요청 1은 <b>예약할 수 있어요</b>.'),
      P('표 맨 아래 빈 줄(9행)에 <b>날짜</b>와 <b>시작</b> 시간을 입력해요. 칸을 누르고 값을 입력하면 돼요.'),
      COPY('날짜', '12/10(목)'),
      COPY('시작', '13:00'),
    ],
    actions: [A('날짜 칸(A9)', '표 맨 아래 빈 줄의 첫 번째 칸이에요.'), A('시작 칸(B9)', '날짜 칸 바로 오른쪽 칸이에요.')],
  },
  '1-1-05': {
    title: '새 줄에 입력하기 (2/2)',
    url: XL,
    body: [P('이어서 <b>종료</b> 시간과 <b>예약자</b> 이름을 입력해요.'), COPY('종료', '14:00'), COPY('예약자', '김하늘')],
    actions: [A('종료 칸(C9)', '시작 칸 바로 오른쪽 칸이에요.'), A('예약자 칸(D9)', '종료 칸 바로 오른쪽 칸이에요.')],
  },
  '1-1-06': {
    title: '요청 2: 빔프로젝터 탭 열기',
    url: XL,
    body: [
      P('요청 1 입력을 마쳤어요. 이제 <b>요청 2</b> 예요.'),
      P('빔프로젝터 <b>10:00~12:00</b>, 박지훈 님 요청이에요. <b>빔프로젝터</b> 탭을 눌러요.'),
    ],
    actions: [A('빔프로젝터 탭', '화면 맨 아래 시트 탭 줄의 첫 번째 탭이에요.')],
  },
  '1-1-07': {
    title: '12월 10일 줄 확인하기 (1/2)',
    url: XL,
    body: [
      P('12월 10일 줄이 세 개 있어요. 위에서부터 하나씩 확인해요.'),
      P('<b>12/10(목) 09:00~10:00</b> 줄을 눌러요.'),
    ],
    actions: [A('12/10 09:00~10:00 줄', '날짜가 12/10(목)인 첫 번째 줄(4행)이에요.')],
  },
  '1-1-08': {
    title: '12월 10일 줄 확인하기 (2/2)',
    url: XL,
    body: [
      P('09:00~10:00 은 10:00 에 끝나고 요청은 10:00 에 시작해요. 시간이 맞닿을 뿐 겹치지는 않아요.'),
      P('다음 줄 <b>12/10(목) 10:00~12:00</b> 을 눌러요.'),
    ],
    actions: [A('12/10 10:00~12:00 줄', '바로 아래 줄(5행)이에요.')],
  },
  '1-1-09': {
    title: '요청 3: 촬영 카메라 탭 열기',
    url: XL,
    body: [
      P('정민지 님이 이미 <b>10:00~12:00</b> 로 예약했어요. 요청 2와 시간이 똑같아서 <b>예약할 수 없어요</b>. 새 줄에는 입력하지 않고 넘어가요.'),
      P('<b>요청 3</b>: 촬영 카메라 <b>11:00~13:00</b>, 이도현 님이에요. <b>촬영 카메라</b> 탭을 눌러요.'),
    ],
    actions: [A('촬영 카메라 탭', '화면 맨 아래 시트 탭 줄의 세 번째 탭이에요.')],
  },
  '1-1-10': {
    title: '12월 10일 줄 확인하기 (1/2)',
    url: XL,
    body: [
      P('12월 10일 줄이 세 개 있어요. 위에서부터 확인해요.'),
      P('<b>12/10(목) 09:00~10:00</b> 줄을 눌러요.'),
    ],
    actions: [A('12/10 09:00~10:00 줄', '날짜가 12/10(목)인 첫 번째 줄(4행)이에요.')],
  },
  '1-1-11': {
    title: '12월 10일 줄 확인하기 (2/2)',
    url: XL,
    body: [
      P('09:00~10:00 은 요청 시간(11:00~13:00)보다 훨씬 일러요. 겹치지 않아요.'),
      P('다음 줄 <b>12/10(목) 10:00~12:00</b> 을 눌러요. 요청 시간과 겹치는지 눈으로 비교해 봐요.'),
    ],
    actions: [A('12/10 10:00~12:00 줄', '바로 아래 줄(5행)이에요.')],
  },
  '1-1-12': {
    title: '요청 4: 빔프로젝터 탭 열기',
    url: XL,
    body: [
      P('송재윤 님이 <b>10:00~12:00</b> 에 카메라를 쓰고, 요청은 <b>11:00~13:00</b> 이에요. 시작 시간이 달라 보여도 <b>11:00~12:00 가 겹쳐요</b>. 요청 3도 예약할 수 없어요.'),
      NOTE('warn', '이렇게 일부만 겹치는 경우는 눈으로 보면 놓치기 쉬워요.'),
      P('<b>요청 4</b>: 빔프로젝터 <b>16:00~17:00</b>, 최유진 님이에요. <b>빔프로젝터</b> 탭을 눌러요.'),
    ],
    actions: [A('빔프로젝터 탭', '화면 맨 아래 시트 탭 줄의 첫 번째 탭이에요.')],
  },
  '1-1-13': {
    title: '맞닿는 줄 확인하기',
    url: XL,
    body: [
      P('12월 10일 오전 두 줄은 요청 시간보다 훨씬 일러서 겹치지 않아요.'),
      P('오후에 있는 <b>12/10(목) 14:00~16:00</b> 줄을 눌러요.'),
    ],
    actions: [A('12/10 14:00~16:00 줄', '12/10(목) 줄 중 마지막 줄(6행)이에요.')],
  },
  '1-1-14': {
    title: '맞닿으면 예약할 수 있어요: 새 줄에 입력하기 (1/2)',
    url: XL,
    body: [
      P('14:00~16:00 은 16:00 에 끝나고 요청은 16:00 에 시작해요. 시간이 맞닿을 뿐 <b>겹치지 않아서</b> 예약할 수 있어요.'),
      P('빈 줄(9행)에 <b>날짜</b>와 <b>시작</b> 시간을 입력해요.'),
      COPY('날짜', '12/10(목)'),
      COPY('시작', '16:00'),
    ],
    actions: [A('날짜 칸(A9)', '표 맨 아래 빈 줄의 첫 번째 칸이에요.'), A('시작 칸(B9)', '날짜 칸 바로 오른쪽 칸이에요.')],
  },
  '1-1-15': {
    title: '새 줄에 입력하기 (2/2)',
    url: XL,
    body: [P('이어서 <b>종료</b> 시간과 <b>예약자</b> 이름을 입력해요.'), COPY('종료', '17:00'), COPY('예약자', '최유진')],
    actions: [A('종료 칸(C9)', '시작 칸 바로 오른쪽 칸이에요.'), A('예약자 칸(D9)', '종료 칸 바로 오른쪽 칸이에요.')],
  },

  // ------------------------------------------------ B. Copilot Code 로 앱 만들기
  '1-1-16': {
    title: '수기 확인을 마쳤어요: 앱 시작 관리자 열기',
    url: XL,
    body: [
      P('4건을 모두 처리했어요. 겹치는지 보려고 줄을 하나씩 눌러야 했어요.'),
      P('이제 같은 일을 앱으로 해 볼게요. 앱은 <b>Copilot</b> 에서 만들어요.'),
      P('왼쪽 위의 <b>앱 시작 관리자</b>(점 아홉 개 아이콘)를 눌러요.'),
    ],
    actions: [A('앱 시작 관리자', '화면 맨 왼쪽 위, 점 아홉 개 모양 아이콘이에요.')],
  },
  '1-1-17': {
    title: 'Copilot 앱 열기',
    url: XL,
    body: [P('앱 목록 맨 앞의 <b>Copilot</b> 을 눌러요. 새 탭에서 Copilot 이 열려요.')],
    actions: [A('Copilot 앱', '목록 맨 위 줄, 첫 번째 아이콘이에요.')],
  },
  '1-1-18': {
    title: 'Code 로 전환하기',
    url: 'copilot.cloud.microsoft/home',
    body: [P('Copilot 홈이 열렸어요. 왼쪽 위 <b>Code</b> 를 눌러요.'), NOTE('info', 'Code 는 하고 싶은 일을 말로 적으면 앱을 만들어 주는 기능이에요.')],
    actions: [A('Code 탭', '왼쪽 위 "홈 | Code" 토글의 오른쪽이에요.', POPUP_CODE)],
  },
  '1-1-19': {
    title: '엑셀 파일 올리기 (실제 파일 선택 창)',
    url: CODE,
    body: [
      P('입력창의 <b>+</b> → <b>이미지 및 파일 업로드</b>를 누르면 <b>내 PC 의 진짜 파일 선택 창</b>이 열려요. <code>[장비예약] 장비 예약 현황</code> 파일을 골라요.'),
      NOTE('info', '방금 눈으로 확인하던 예약 현황 엑셀이에요. 장비 3종의 기존 예약 21건이 들어 있어요.'),
    ],
    actions: [
      A('콘텐츠 추가(+) 버튼', '입력창 왼쪽 아래의 + 아이콘이에요.'),
      A('이미지 및 파일 업로드 메뉴', '+ 를 누르면 나오는 작은 메뉴의 첫 항목이에요.'),
      A('장비 예약 현황 파일', '장비예약 폴더 안의 "[장비예약] 장비 예약 현황" 파일이에요.'),
    ],
  },
  '1-1-20': {
    title: '한 문장으로 앱 요청하기',
    url: CODE,
    body: [
      P('엑셀이 입력창 위에 붙었어요. 만들고 싶은 앱을 한 문장으로 <b>직접 입력</b>해요.'),
      COPY('입력할 프롬프트', CODE_PROMPT),
      NOTE('info', '겹침을 막는 것과 장비별 시간표를 함께 요청했어요.'),
    ],
    actions: [A('요청 입력창', '"무엇이든 만들기" 입력창에 입력해요.')],
  },
  '1-1-21': {
    title: '앱 만들기 시작하기',
    url: CODE,
    body: [
      P('<b>보내기</b>를 누르면 Copilot 이 엑셀을 읽고 앱을 만들기 시작해요.'),
      NOTE('info', '몇 분 걸려요. 중간에 Copilot 이 몇 가지를 물어봐요. 물어보는 카드에 답하면 이어서 만들어요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 끝의 동그란 화살표 버튼이에요.', POPUP_BUILD)],
  },
  '1-1-22': {
    title: 'Copilot 이 되묻는 질문에 답하기: 저장 위치',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('Copilot 이 예약 내용을 어디에 저장할지 물어봐요. 저장해 두면 앱을 닫았다 열어도, 다른 사람이 열어도 예약이 그대로 있어요.'),
      P('먼저 <b>Yes, save to SharePoint</b> 를 눌러요. 새 SharePoint 사이트를 만들지 물으면 <b>새 사이트 만들기</b> 를 눌러요.'),
      NOTE('info', 'SharePoint 는 팀이 같이 쓰는 파일과 목록을 저장하는 곳이에요. 예약 목록이 거기에 만들어져요.'),
    ],
    actions: [A('SharePoint 에 저장 선택', '화면 아래 질문 카드의 첫 번째 항목이에요.'), A('새 사이트 만들기 선택', '다음 질문 카드의 첫 번째 항목이에요.')],
  },
  '1-1-23': {
    title: '사이트와 목록 만들기를 승인하기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('Copilot 이 사이트를 만들기 전에 허락을 구해요. 이름을 읽어 보고 <b>사이트 만들기</b> 를 눌러요.'),
      P('이어서 예약 목록을 만드는 카드가 나오면 <b>목록 만들기</b> 를 눌러요.'),
    ],
    actions: [A('사이트 만들기 승인', '화면 아래 카드의 오른쪽 아래 검은 단추예요.'), A('목록 만들기 승인', '다음 카드의 오른쪽 아래 검은 단추예요.')],
  },
  '1-1-24': {
    title: '엑셀의 기존 예약 넣기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('엑셀에 있던 예약 21건을 앱에도 넣을지 물어봐요. <b>Yes, add the sample data</b> 를 눌러요.'),
      P('이어서 항목 21개를 추가하는 카드가 나오면 <b>항목 추가</b> 를 눌러요.'),
    ],
    actions: [A('예약 21건 넣기 선택', '화면 아래 질문 카드의 첫 번째 항목이에요.'), A('항목 추가 승인', '다음 카드의 오른쪽 아래 검은 단추예요.')],
  },
  '1-1-25': {
    title: '완성된 앱을 팀에 공유하기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('앱이 완성돼서 오른쪽 <b>미리 보기</b>에 나타났어요. 장비, 날짜, 시간, 예약자를 입력하는 칸과 장비별 시간표가 있어요.'),
      P('팀과 나누려면 미리 보기 오른쪽 위의 <b>공유</b> 를 눌러요.'),
    ],
    actions: [A('공유 단추', '미리 보기 오른쪽 위, 화살표가 나가는 모양의 아이콘이에요.')],
  },
  '1-1-26': {
    title: '링크 복사하기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('<b>공유 링크</b> 오른쪽의 <b>링크 복사</b> 를 눌러요. 이 링크를 팀에게 보내면 팀원도 같은 앱을 열어요.'),
      NOTE('warn', '링크를 받은 사람이 예약을 보려면 예약이 저장된 SharePoint 목록에도 접근 권한이 있어야 해요. 목록 권한은 따로 줘야 해요.'),
    ],
    actions: [A('링크 복사', '공유 창의 "공유 링크" 줄 오른쪽 끝 단추예요.')],
  },
  '1-1-27': {
    title: '공유 창 닫기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [P('링크가 복사됐어요. 공유 창 오른쪽 위의 X 를 눌러 닫아요.')],
    actions: [A('공유 창 닫기', '공유 창 오른쪽 위의 X 예요.')],
  },
  '1-1-28': {
    title: '진짜 앱 주소로 열기: 앱에서 열기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      P('미리 보기는 Copilot 화면 안의 작은 창이에요. 진짜 앱은 따로 주소가 있어요.'),
      P('미리 보기 오른쪽 위의 <b>앱에서 열기</b> 아이콘을 눌러요. 새 탭에서 앱이 열려요.'),
    ],
    actions: [A('앱에서 열기', '미리 보기 오른쪽 위, 네모에서 화살표가 나가는 아이콘이에요.')],
  },
  '1-1-29': {
    title: '데이터 연결 허용하기',
    url: APP,
    body: [
      P('앱 주소(<code>play.managedapps.cloud.microsoft</code>)의 새 탭에서 앱이 열렸어요. 앱이 예약이 저장된 SharePoint 에 접근해도 되는지 물어봐요.'),
      P('내가 만든 앱이니 <b>허용</b> 을 눌러요.'),
      NOTE('info', '처음 열 때 한 번만 물어요. 로그인 계정을 고르는 화면이 먼저 나오면 업무 계정을 눌러요.'),
    ],
    actions: [A('허용 단추', '창 아래 왼쪽의 진한 단추예요.', POPUP_APP)],
  },

  // ------------------------------------------------ D. 앱에서 같은 4건 해 보기
  // (장비·시작·종료는 누르면 목록이 열리는 선택 칸이에요. 목록에서 값을 고르는 것까지 한 동작으로 세요.)
  '1-1-30': {
    title: '날짜를 12월 10일로 바꾸기',
    url: APP,
    body: [
      P('앱을 열면 엑셀에 있던 예약이 시간표에 이미 들어와 있어요. 지금은 <b>12월 9일(수)</b> 시간표예요.'),
      P('요청은 모두 <b>12월 10일</b> 이에요. 왼쪽 <b>날짜</b> 칸을 누르고, 달력에서 <b>10</b> 을 눌러요.'),
    ],
    actions: [A('날짜 칸', '"새 예약" 카드의 날짜 칸이에요.'), A('10일', '열린 달력에서 12월 10일이에요.')],
  },
  '1-1-31': {
    title: '요청 1: 노트북 13:00~14:00 고르기',
    url: APP,
    body: [
      P('12월 10일 예약 8건이 장비별 시간표에 보여요. 노트북은 13:00~14:00 이 비어 있어요.'),
      P('<b>장비</b> 에서 <b>노트북</b>, <b>시작</b> 에서 <b>13:00</b>, <b>종료</b> 에서 <b>14:00</b> 을 골라요. 칸을 누르면 목록이 열려요.'),
    ],
    actions: [A('장비 칸: 노트북', '"장비" 아래의 선택 칸이에요. 눌러서 노트북을 골라요.'), A('시작 칸: 13:00', '"시작" 선택 칸이에요. 눌러서 13:00 을 골라요.'), A('종료 칸: 14:00', '"종료" 선택 칸이에요. 눌러서 14:00 을 골라요.')],
  },
  '1-1-32': {
    title: '요청 1 예약하기',
    url: APP,
    body: [
      P('<b>예약자</b> 칸에 이름을 입력하고 <b>예약하기</b> 를 눌러요.'),
      COPY('예약자', '김하늘'),
    ],
    actions: [A('예약자 칸', '"예약자" 아래의 입력칸이에요.'), A('예약하기', '입력칸 아래의 진한 단추예요.')],
  },
  '1-1-33': {
    title: '요청 2: 빔프로젝터 10:00~12:00 고르기',
    url: APP,
    body: [
      P('노트북 열에 김하늘 님 예약(13:00~14:00)이 들어갔어요.'),
      P('이제 요청 2예요. <b>빔프로젝터</b>, 시작 <b>10:00</b>, 종료 <b>12:00</b> 을 골라요. 정민지 님과 시간이 똑같아요.'),
    ],
    actions: [A('장비 칸: 빔프로젝터', '"장비" 아래의 선택 칸이에요. 눌러서 빔프로젝터를 골라요.'), A('시작 칸: 10:00', '"시작" 선택 칸이에요. 눌러서 10:00 을 골라요.'), A('종료 칸: 12:00', '"종료" 선택 칸이에요. 눌러서 12:00 을 골라요.')],
  },
  '1-1-34': {
    title: '같은 시간을 예약해 보기',
    url: APP,
    body: [
      P('엑셀에서는 줄을 눌러 가며 겹치는지 찾았어요. 앱은 예약하는 순간 막아 줘요. 예약자를 입력하고 <b>예약하기</b> 를 눌러요.'),
      COPY('예약자', '박지훈'),
    ],
    actions: [A('예약자 칸', '"예약자" 아래의 입력칸이에요.'), A('예약하기', '입력칸 아래의 진한 단추예요.')],
  },
  '1-1-35': {
    title: '요청 3: 촬영 카메라 11:00~13:00 고르기',
    url: APP,
    body: [
      P('<b>이미 예약됨</b> 이라고 막혔어요. 겹치는 예약(정민지 님)이 시간표에서 빨간 테두리로 표시되고, 예약은 저장되지 않아요.'),
      P('요청 3예요. <b>촬영 카메라</b>, 시작 <b>11:00</b>, 종료 <b>13:00</b> 을 골라요. 엑셀에서 놓치기 쉬웠던, 일부만 겹치는 요청이에요.'),
    ],
    actions: [A('장비 칸: 촬영 카메라', '"장비" 아래의 선택 칸이에요. 눌러서 촬영 카메라를 골라요.'), A('시작 칸: 11:00', '"시작" 선택 칸이에요. 눌러서 11:00 을 골라요.'), A('종료 칸: 13:00', '"종료" 선택 칸이에요. 눌러서 13:00 을 골라요.')],
  },
  '1-1-36': {
    title: '일부만 겹치는 시간을 예약해 보기',
    url: APP,
    body: [
      P('11:00~13:00 은 송재윤 님의 10:00~12:00 과 11:00~12:00 가 겹쳐요. 예약자 칸에 앞의 이름이 남아 있으면 지우고 입력한 뒤 <b>예약하기</b> 를 눌러 봐요.'),
      COPY('예약자', '이도현'),
    ],
    actions: [A('예약자 칸', '"예약자" 아래의 입력칸이에요.'), A('예약하기', '입력칸 아래의 진한 단추예요.')],
  },
  '1-1-37': {
    title: '요청 4: 빔프로젝터 16:00~17:00 고르기',
    url: APP,
    body: [
      P('일부만 겹치는 요청도 <b>이미 예약됨</b> 으로 막혔어요. 이 요청은 예약하지 않고 넘어가요.'),
      P('요청 4예요. <b>빔프로젝터</b>, 시작 <b>16:00</b>, 종료 <b>17:00</b> 을 골라요. 앞 예약이 16:00 에 끝나서 맞닿기만 해요.'),
    ],
    actions: [A('장비 칸: 빔프로젝터', '"장비" 아래의 선택 칸이에요. 눌러서 빔프로젝터를 골라요.'), A('시작 칸: 16:00', '"시작" 선택 칸이에요. 눌러서 16:00 을 골라요.'), A('종료 칸: 17:00', '"종료" 선택 칸이에요. 눌러서 17:00 을 골라요.')],
  },
  '1-1-38': {
    title: '맞닿는 시간은 예약돼요',
    url: APP,
    body: [
      P('맞닿는 시간은 겹치는 게 아니에요. 예약자를 입력하고 <b>예약하기</b> 를 눌러요.'),
      COPY('예약자', '최유진'),
    ],
    actions: [A('예약자 칸', '"예약자" 아래의 입력칸이에요.'), A('예약하기', '입력칸 아래의 진한 단추예요.')],
  },
  '1-1-39': {
    title: '다음 날 시간표도 보기',
    url: APP,
    body: [
      P('빔프로젝터 16:00~17:00 에 최유진 님 예약이 들어갔어요. 세 장비의 하루 예약이 한 화면에 보여요.'),
      P('시간표 오른쪽 위의 <b>다음 날</b>(&gt;) 을 눌러 12월 11일 시간표도 봐요.'),
    ],
    actions: [A('다음 날', '시간표 제목 오른쪽 위의 ">" 단추예요.')],
  },
  '1-1-40': {
    title: '엑셀과 앱, 무엇이 달라졌나요?',
    url: APP,
    body: [
      P('엑셀에서는 겹치는지 줄을 하나씩 <b>눈으로</b> 확인해야 해서, 실수가 생기기 쉬웠어요.'),
      P('앱에서는 장비별 시간표가 <b>한 화면에 바로 보여요</b>. 겹치는 시간은 예약하는 순간 <b>막아 줘서</b> 실수할 일이 없어요.'),
      NOTE('tip', '예약 현황이 앱 하나에 모여요. 링크로 팀 모두 같은 화면을 봐요.'),
      P('앞 화면으로 돌아가려면 <b>이전 날</b>(&lt;) 을 눌러요.'),
    ],
    actions: [A('이전 날', '시간표 제목 오른쪽 위의 "<" 단추예요.')],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '엑셀로 하던 예약 확인, 앱이 대신해요',
    lead: '먼저 엑셀에서 직접 겹침을 확인해 보고, 같은 일을 앱으로 다시 해 봐요.',
    blocks: [
      {
        t: 'flow',
        title: '이렇게 진행해요',
        items: [
          { icon: 'file', title: '엑셀로 직접', text: '예약이 겹치는지 눈으로 확인해요' },
          { icon: 'code', title: '한 문장으로 요청', text: 'Copilot 에 앱을 만들어 달라고 해요' },
          { icon: 'globe', title: '앱에서 열기', text: '별도 앱 주소의 새 탭에서 열어요' },
          { icon: 'check-circle', title: '달라진 점 확인', text: '같은 요청 4건을 앱에 넣어 봐요' },
        ],
      },
      {
        t: 'cards',
        title: '앱이 엑셀과 다른 점',
        items: [
          { icon: 'shield', title: '예약하는 순간 막아요', text: '같은 장비의 시간이 겹치면 저장하기 전에 알려 줘요.' },
          { icon: 'layers', title: '장비별 시간표', text: '세 장비의 하루 예약을 한 화면에서 봐요.' },
          { icon: 'link', title: '링크 하나로 공유', text: '앱 주소를 보내면 팀이 같은 앱을 열어요.' },
        ],
      },
    ],
    startLabel: '챌린지 시작하기',
  },
};

// ---------------------------------------------------------------- 화면 도우미
const PARTS = 'ABCD';
// HOL_EQ_STOP_BEFORE=<스텝 id> 로 그 스텝 직전에 멈춰요(1-1-16 / 1-1-22 / 1-1-30). 이어서는 --redo <그 스텝>..1-1-40 으로 찍어요(화면은 멈춘 그대로).
const stopBefore = (id) => {
  if (process.env.HOL_EQ_STOP_BEFORE === id) throw new StopCapture();
};
// --redo 로 이어 찍을 때 어느 탭에서 이어 가는지: 앱 탭(D)이면 앱 탭으로, 그 밖에는 가장 마지막에 연 탭으로 맞춰요
const useTab = async (rec, pattern) => {
  const page = rec.page.context().pages().filter((p) => pattern.test(p.url())).at(-1);
  if (page && page !== rec.page) {
    rec.page = page;
    await page.bringToFront();
    rec.invalidate();
  }
};
// 이 단계의 이동/준비 코드를 실행할지: --redo 범위가 첫 스텝을 포함하거나, --resume 이면 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);
const act = (id, i) => TEXT[id].actions[i];

// 조직 계정이 계정 선택 화면 말고 다른 화면에 보이면 캡처를 멈춰요(계정 선택 화면은 이름·메일을 자동으로 blur).
// 정규식은 레포 밖 out/ch-code-equipment-booking/ctx.json 의 corpPattern 에 둬요(조직 계정 이름·메일; 레포에 실명을 넣지 않아요)
const corpRe = () => new RegExp(readCtx().corpPattern ?? '@microsoft\\.com', 'i');

const xlFrame = (p) => p.frames().find((f) => /officeapps\.live\.com\/x\//.test(f.url()));
const consentFrame = (p) => p.frames().find((f) => /connection\/consent/.test(f.url()));
const appFrame = (p) => p.frames().find((f) => /powerplatformusercontent\.com\/\?ms_runtime/.test(f.url()));
const previewFrame = (p) => p.frames().find((f) => /island\.powerapps\.com/.test(f.url()));

// Excel 격자는 canvas 라서 고정 좌표예요(뷰포트 1600x1000, 리본 펼침, 100%): 행 n 의 위쪽 y, 열 A~D 의 x·너비
const ROW_TOP = (n) => 246 + 21 * (n - 1);
const COL = { A: [42, 112], B: [154, 80], C: [234, 80], D: [314, 112] };
const rowBand = (n) => [0, ROW_TOP(n), 426, 21];
const cellBox = (col, n) => [COL[col][0], ROW_TOP(n), COL[col][1], 21];
const clickRowHeader = (n) => async (_loc, page) => page.mouse.click(33, ROW_TOP(n) + 10);

const xlTab = (name) => (p) => xlFrame(p).getByRole('tab').filter({ hasText: name }).first();
const tabBox = (_loc, r) => ({ x: r.x - 10, y: r.y - 5, width: r.width + 20, height: r.height + 10 });

// 목록·카드의 줄 전체 박스: 글자 요소에서 바깥으로 올라가며 가로가 minW 이상, 세로가 maxH 이하인 가장 안쪽 요소
const rowBox = (minW = 700, maxH = 120) => async (loc, r) => {
  const anc = loc.locator('xpath=ancestor-or-self::*');
  const n = await anc.count();
  for (let i = n - 1; i >= 0; i--) {
    const b = await anc.nth(i).boundingBox().catch(() => null);
    if (b && b.width >= minW && b.height <= maxH && b.height >= r.height) return b;
  }
  return r;
};
// 가장 가까운 단추/칸 요소의 박스(달력 날짜처럼 글자만 잡히는 경우)
const closestBox = (xpath) => async (loc, r) => (await loc.locator(`xpath=${xpath}`).first().boundingBox().catch(() => null)) ?? r;

const untilVisible = (locFn, timeoutMs = 10 * 60 * 1000) => async (page) => {
  await locFn(page).first().waitFor({ state: 'visible', timeout: timeoutMs });
  await sleep(1500);
};
const byText = (text) => (p) => p.getByText(text, { exact: typeof text === 'string' ? false : undefined }).first();
const byButton = (name) => (p) => p.getByRole('button', { name, exact: true }).first();

// 새 탭이 열리는 클릭: 클릭한 뒤 새 탭으로 갈아타서 이어 찍어요
const followNewTab = (rec, settleMs = 9000) => async (loc, page) => {
  const waiter = page.context().waitForEvent('page', { timeout: 20000 }).catch(() => null);
  await loc.click();
  const np = await waiter;
  if (np) {
    await np.waitForLoadState('domcontentloaded').catch(() => {});
    rec.page = np;
    await np.bringToFront();
  }
  await sleep(settleMs);
};

// 계정 선택 화면이 끼어들면 업무 계정 줄을 눌러요(자격증명을 입력하지 않아요 — Windows 에 연결된 계정이에요)
async function chooseAccount(page) {
  const tile = page.getByText(/admin@[\w.-]+\.onmicrosoft\.com/).first();
  if (/login\.microsoftonline\.com/.test(page.url()) && (await tile.count())) {
    await tile.click();
    await sleep(9000);
    return true;
  }
  return false;
}

// 통합문서를 열고 Excel 프레임이 뜰 때까지
async function openWorkbook(rec) {
  const url = readCtx().workbookUrl;
  if (!url) throw new Error(`통합문서 주소가 없어요: ${CTX_FILE} ({ "workbookUrl": "…" })`);
  await rec.page.goto(url, { waitUntil: 'domcontentloaded' });
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    await chooseAccount(rec.page);
    const xf = xlFrame(rec.page);
    if (xf && (await xf.getByRole('tab').filter({ hasText: '빔프로젝터' }).count().catch(() => 0))) {
      await sleep(4000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('통합문서가 열리지 않았어요(시간 초과).');
}

// 처음 상태로: 각 탭의 9행 이후(이전 캡처가 입력한 값)를 지우고 빔프로젝터 탭의 A1 에서 시작해요
async function resetWorkbook(rec) {
  const page = rec.page;
  const xf = xlFrame(page);
  const nameBox = xf.getByRole('combobox', { name: /이름 상자|Name Box/ });
  for (const name of ['빔프로젝터', '노트북', '촬영 카메라']) {
    await xf.getByRole('tab').filter({ hasText: name }).first().click();
    await sleep(1500);
    await nameBox.click();
    await page.keyboard.type('A9:D40');
    await page.keyboard.press('Enter');
    await sleep(500);
    await page.keyboard.press('Delete');
    await sleep(800);
    // 선택을 A1 로 되돌려 시트가 맨 위로 스크롤되게 해요(탭마다 스크롤 위치를 기억해요)
    await nameBox.click();
    await page.keyboard.type('A1');
    await page.keyboard.press('Enter');
    await sleep(800);
  }
  await xf.getByRole('tab').filter({ hasText: '빔프로젝터' }).first().click();
  await sleep(1500);
  await page.mouse.move(900, 620); // 이름 상자 위에 마우스가 남아 설명 말풍선이 뜨지 않게
  await sleep(1500);
  rec.invalidate();
}

// Code 생성이 끝나고 미리 보기가 뜰 때까지
const untilBuilt = async (page) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < 15 * 60 * 1000) {
    const stop = await page.getByRole('button', { name: /^(응답 생성 중지|중지)$/ }).count();
    const pf = previewFrame(page);
    const ready = pf ? await pf.getByText('새 예약').count().catch(() => 0) : 0;
    idle = !stop && ready ? idle + 1 : 0;
    if (idle >= 3) {
      await sleep(2000);
      return;
    }
    await sleep(6000);
  }
  throw new Error('앱 생성이 끝나지 않았어요(시간 초과).');
};

// 새 탭의 앱이 떠서 입력칸이 보일 때까지
const untilAppReady = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const f = appFrame(page);
    if (f && (await f.getByText('새 예약').count().catch(() => 0))) {
      await sleep(3000);
      return;
    }
    await sleep(2500);
  }
  throw new Error('앱이 열리지 않았어요(시간 초과).');
};

// 앱이 시험 예약(김하늘·최유진)을 SharePoint 에 저장해 두므로, 같은 앱으로 다시 찍을 때는 먼저 취소해요(12월 10일 시간표의 휴지통 단추)
async function cancelTestBookings(page) {
  const f = () => appFrame(page);
  await f().locator('button', { hasText: /월 \d+일 \(/ }).first().click();
  await sleep(800);
  await f().getByText('10', { exact: true }).first().click();
  await sleep(2500);
  for (const who of ['김하늘', '최유진']) {
    const b = f().getByRole('button', { name: new RegExp(`^${who} .*예약 취소$`) });
    if (await b.count()) {
      await b.first().click();
      await sleep(1500);
      const ok = f().getByRole('button', { name: /^(확인|예|삭제|취소하기)$/ });
      if (await ok.count()) await ok.first().click();
      await sleep(2000);
    }
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await untilAppReady(page);
}

// 앱 프레임 안의 요소들 (Copilot 이 만든 앱이라 실행마다 화면이 조금 달라질 수 있어요: 이 앱은 장비·시작·종료가 선택 칸(콤보박스)이에요)
const ap = {
  combo: (i) => (p) => appFrame(p).getByRole('combobox').nth(i),
  who: (p) => appFrame(p).locator('input').first(),
  submit: (p) => appFrame(p).getByRole('button', { name: '예약하기', exact: true }).first(),
  dateBtn: (p) => appFrame(p).locator('button', { hasText: /월 \d+일 \(/ }).first(),
  day: (d) => (p) => appFrame(p).getByText(String(d), { exact: true }).first(),
  next: (p) => appFrame(p).getByRole('button', { name: /^다음 날/ }).first(),
  prev: (p) => appFrame(p).getByRole('button', { name: /^이전 날/ }).first(),
};
// 선택 칸을 누르고 목록에서 값을 골라요(한 동작으로 기록)
const pickOption = (label) => async (loc, page) => {
  await loc.click();
  await sleep(700);
  await appFrame(page).getByRole('option', { name: label, exact: true }).first().click();
};

// ---------------------------------------------------------------- 캡처
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '엑셀로 확인하고 앱으로 해 보기',
      summary: '엑셀에서 장비 예약 요청 4건이 겹치는지 눈으로 확인하고, Copilot Code 로 만든 앱을 앱 주소로 열어 같은 4건을 넣어 봐요.',
      estMinutes: 10,
    });
    rec.privacyExtra = {};
    rec.beforeFrame = async () => {
      const p = rec.page;
      if (/login\.microsoftonline\.com/.test(p.url())) return; // 계정 선택 화면은 조직 계정 줄을 blur 해요(눈으로 확인)
      const txt = await p.locator('body').innerText({ timeout: 4000 }).catch(() => '');
      if (corpRe().test(txt)) throw new Error('조직 계정 이름이 화면에 보여요. 캡처를 멈춰요.');
    };

    // ================================================================ A. 엑셀로 직접
    if (setup(rec, '1-1-01')) {
      await openWorkbook(rec);
      await resetWorkbook(rec);
    }
    let s = rec.step({ id: '1-1-01', ...TEXT['1-1-01'] });
    await s.click(xlTab('노트북'), { ...act('1-1-01', 0), box: tabBox, settleMs: 1500 });

    const scan = async (id, row, lbl) => {
      const st = rec.step({ id, ...TEXT[id] });
      await st.click(rowBand(row), { ...act(id, 0), perform: clickRowHeader(row), settleMs: 900 });
    };
    const typeCells = async (id, row, vals, last) => {
      const st = rec.step({ id, ...TEXT[id] });
      const cols = vals.length === 2 ? (last ? ['C', 'D'] : ['A', 'B']) : ['A', 'B', 'C', 'D'];
      for (let i = 0; i < vals.length; i++) {
        const c = cols[i];
        const isLast = last && i === vals.length - 1;
        await st.input(cellBox(c, row), vals[i], { ...act(id, i), keysBefore: ['F2'], keysAfter: [isLast ? 'Enter' : 'Tab'], settleMs: 900 });
      }
    };
    await scan('1-1-02', 4);
    await scan('1-1-03', 5);
    await typeCells('1-1-04', 9, ['12/10(목)', '13:00'], false);
    await typeCells('1-1-05', 9, ['14:00', '김하늘'], true);

    s = rec.step({ id: '1-1-06', ...TEXT['1-1-06'] });
    await s.click(xlTab('빔프로젝터'), { ...act('1-1-06', 0), box: tabBox, settleMs: 1500 });
    await scan('1-1-07', 4);
    await scan('1-1-08', 5);

    s = rec.step({ id: '1-1-09', ...TEXT['1-1-09'] });
    await s.click(xlTab('촬영 카메라'), { ...act('1-1-09', 0), box: tabBox, settleMs: 1500 });
    await scan('1-1-10', 4);
    await scan('1-1-11', 5);

    s = rec.step({ id: '1-1-12', ...TEXT['1-1-12'] });
    await s.click(xlTab('빔프로젝터'), { ...act('1-1-12', 0), box: tabBox, settleMs: 1500 });
    await scan('1-1-13', 6);
    await typeCells('1-1-14', 9, ['12/10(목)', '16:00'], false);
    await typeCells('1-1-15', 9, ['17:00', '최유진'], true);

    // ================================================================ B. Copilot 열기 → Code → 엑셀 올리기 → 요청 보내기
    stopBefore('1-1-16');
    if (setup(rec, '1-1-16')) await useTab(rec, /sharepoint\.com/);
    s = rec.step({ id: '1-1-16', ...TEXT['1-1-16'] });
    await s.click((p) => xlFrame(p).getByRole('button', { name: /앱 시작 관리자/ }).first(), { ...act('1-1-16', 0), settleMs: 2000 });

    s = rec.step({ id: '1-1-17', ...TEXT['1-1-17'] });
    await s.click((p) => xlFrame(p).getByText('Copilot', { exact: true }).first(), {
      ...act('1-1-17', 0),
      box: (_loc, r) => ({ x: r.x - 26, y: r.y - 48, width: 90, height: 80 }),
      perform: followNewTab(rec, 10000),
      settleMs: 2000,
    });

    rec.privacyExtra = {};
    s = rec.step({ id: '1-1-18', ...TEXT['1-1-18'] });
    await s.click((p) => p.getByRole('tab', { name: 'Code', exact: true }).first(), { ...act('1-1-18', 0), settleMs: 5000 });

    s = rec.step({ id: '1-1-19', ...TEXT['1-1-19'] });
    await s.click(btn('콘텐츠 추가'), { ...act('1-1-19', 0), settleMs: 1500 });
    await s.pick({
      kind: 'file',
      trigger: (p) => p.getByText('이미지 및 파일 업로드').first(),
      triggerLabel: act('1-1-19', 1).label,
      triggerHint: act('1-1-19', 1).hint,
      dir: sampleDir('장비예약'),
      name: WORKBOOK_FILE,
      label: act('1-1-19', 2).label,
      hint: act('1-1-19', 2).hint,
      targetText: `장비예약\\${WORKBOOK_FILE}`,
      confirmLabel: '열기',
      settleMs: 3000,
    });

    s = rec.step({ id: '1-1-20', ...TEXT['1-1-20'] });
    await s.input((p) => p.getByRole('textbox', { name: '무엇이든 만들기' }), CODE_PROMPT, { ...act('1-1-20', 0), match: 'normalized', typeDelay: 8 });

    s = rec.step({ id: '1-1-21', ...TEXT['1-1-21'] });
    await s.click(btn('메시지 보내기'), {
      ...act('1-1-21', 0),
      wait: { label: '엑셀을 읽고 앱을 만드는 중…', afterMs: 30000, ms: 7000, until: untilVisible(byText('Yes, save to SharePoint')) },
      settleMs: 1500,
    });

    // ================================================================ C. 되묻는 질문·승인, 공유, 앱에서 열기
    const opt = () => ({ box: rowBox(700, 120) });
    stopBefore('1-1-22');
    s = rec.step({ id: '1-1-22', ...TEXT['1-1-22'] });
    await s.click(byText('Yes, save to SharePoint'), {
      ...act('1-1-22', 0),
      ...opt(),
      wait: { label: '저장 방법을 정하는 중…', afterMs: 4000, ms: 4000, until: untilVisible((p) => p.getByText('새 사이트 만들기', { exact: true })) },
      settleMs: 1500,
    });
    await s.click((p) => p.getByText('새 사이트 만들기', { exact: true }).first(), {
      ...act('1-1-22', 1),
      ...opt(),
      wait: { label: '사이트를 만들 준비를 하는 중…', afterMs: 4000, ms: 4000, until: untilVisible(byButton('사이트 만들기')) },
      settleMs: 1500,
    });

    s = rec.step({ id: '1-1-23', ...TEXT['1-1-23'] });
    await s.click(byButton('사이트 만들기'), {
      ...act('1-1-23', 0),
      wait: { label: 'SharePoint 사이트를 만드는 중…', afterMs: 5000, ms: 5000, until: untilVisible(byButton('목록 만들기')) },
      settleMs: 1500,
    });
    await s.click(byButton('목록 만들기'), {
      ...act('1-1-23', 1),
      wait: { label: '예약 목록을 만드는 중…', afterMs: 5000, ms: 5000, until: untilVisible(byText('Yes, add the sample data')) },
      settleMs: 1500,
    });

    s = rec.step({ id: '1-1-24', ...TEXT['1-1-24'] });
    await s.click(byText('Yes, add the sample data'), {
      ...act('1-1-24', 0),
      ...opt(),
      wait: { label: '엑셀의 예약을 옮길 준비를 하는 중…', afterMs: 4000, ms: 4000, until: untilVisible(byButton('항목 추가')) },
      settleMs: 1500,
    });
    await s.click(byButton('항목 추가'), {
      ...act('1-1-24', 1),
      wait: { label: '예약 21건을 넣고 앱을 마무리하는 중…', afterMs: 20000, ms: 8000, until: untilBuilt },
      settleMs: 3000,
    });

    s = rec.step({ id: '1-1-25', ...TEXT['1-1-25'] });
    await s.click((p) => p.locator('button[aria-label$="공유"]').last(), { ...act('1-1-25', 0), settleMs: 3000 });
    s = rec.step({ id: '1-1-26', ...TEXT['1-1-26'] });
    await s.click(byButton('링크 복사'), { ...act('1-1-26', 0), settleMs: 1500 });
    s = rec.step({ id: '1-1-27', ...TEXT['1-1-27'] });
    await s.click(
      (p) => p.locator('[data-testid="app-share-dialog"] button', { hasText: '닫기' }).last(),
      { ...act('1-1-27', 0), box: (_loc, r) => ({ x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 }), settleMs: 1500 },
    );

    s = rec.step({ id: '1-1-28', ...TEXT['1-1-28'] });
    await s.click((p) => p.getByRole('button', { name: /^앱에서 .* 열기$/ }).first(), {
      ...act('1-1-28', 0),
      perform: async (loc, page) => {
        await followNewTab(rec, 8000)(loc, page);
        writeCtx({ appUrl: rec.page.url() }); // 앱 고유 번호가 들어 있어서 레포에 두지 않아요(ctx.json 은 .gitignore)
      },
      settleMs: 1500,
    });

    if (setup(rec, '1-1-29')) await useTab(rec, /play\.managedapps\.cloud\.microsoft/);
    s = rec.step({ id: '1-1-29', ...TEXT['1-1-29'] });
    await s.click((p) => consentFrame(p).getByRole('button', { name: '허용', exact: true }).first(), { ...act('1-1-29', 0), after: untilAppReady, settleMs: 1500 });

    // ================================================================ D. 앱에서 같은 4건 해 보기
    stopBefore('1-1-30');
    if (setup(rec, '1-1-30')) {
      await useTab(rec, /play\.managedapps\.cloud\.microsoft/);
      if (rec.redo) {
        // 다시 찍을 때는 앱을 새로 고쳐 처음 상태(날짜·선택값)로 돌리고, 지난번에 넣은 예약(김하늘·최유진)을 취소해요
        await rec.page.reload({ waitUntil: 'domcontentloaded' });
        await untilAppReady(rec.page);
        await cancelTestBookings(rec.page);
        rec.invalidate();
      }
    }
    rec.privacyExtra = {};

    s = rec.step({ id: '1-1-30', ...TEXT['1-1-30'] });
    await s.click(ap.dateBtn, { ...act('1-1-30', 0), settleMs: 1200 });
    await s.click(ap.day(10), { ...act('1-1-30', 1), box: closestBox('ancestor-or-self::*[self::button or @role="gridcell" or @role="option" or self::td][1]'), settleMs: 3500 });

    const choose = async (id, equip, start, end) => {
      const st = rec.step({ id, ...TEXT[id] });
      await st.click(ap.combo(0), { ...act(id, 0), perform: pickOption(equip), settleMs: 1200 });
      await st.click(ap.combo(1), { ...act(id, 1), perform: pickOption(start), settleMs: 1200 });
      await st.click(ap.combo(2), { ...act(id, 2), perform: pickOption(end), settleMs: 1800 });
    };
    const book = async (id, who) => {
      const st = rec.step({ id, ...TEXT[id] });
      await st.input(ap.who, who, { ...act(id, 0), keysBefore: ['Control+A'], settleMs: 800 });
      await st.click(ap.submit, { ...act(id, 1), settleMs: 2500 });
    };
    await choose('1-1-31', '노트북', '13:00', '14:00');
    await book('1-1-32', '김하늘');
    await choose('1-1-33', '빔프로젝터', '10:00', '12:00');
    await book('1-1-34', '박지훈');
    await choose('1-1-35', '촬영 카메라', '11:00', '13:00');
    await book('1-1-36', '이도현');
    await choose('1-1-37', '빔프로젝터', '16:00', '17:00');
    await book('1-1-38', '최유진');

    s = rec.step({ id: '1-1-39', ...TEXT['1-1-39'] });
    await s.click(ap.next, { ...act('1-1-39', 0), settleMs: 2500 });
    s = rec.step({ id: '1-1-40', ...TEXT['1-1-40'] });
    await s.click(ap.prev, { ...act('1-1-40', 0), settleMs: 1500 });
  },
};
