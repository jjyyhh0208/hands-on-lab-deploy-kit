// 챌린지 19 — "SAP 마감 파일로 사업 실적·전망 보고서 앱 만들기" 캡처 스크립트 (Cowork 의 앱 만들기 = App Builder, 게시된 앱 = Copilot Managed Runtime)
//   node capture.mjs run ch-code-business-report-app [--resume | --redo 1-1-08..1-1-14]
//   node capture.mjs finalize ch-code-business-report-app
// 전용 프로필/포트: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch19  HOL_CDP_PORT=9562
//
// 흐름: ① Cowork 에 OneDrive 의 "[KR10앱] SAP 월마감" 폴더(2026-01~2027-05, 월 폴더 17개)를 붙이고 보고서 앱을 요청 → ② 승인 카드·앱 게시 → ③ 앱 열어 보기
//       → ④ 다음 달(202706) 폴더를 OneDrive 에 올리고(실제 OS 폴더 선택 창) → ⑤ 같은 Cowork 작업에 "앱 코드는 바꾸지 말고 데이터만 갱신" 요청 → ⑥ 앱 새로고침으로 6월 반영 확인.
// 파트로 나눠 찍어요: HOL_BR_PARTS=A(폴더 붙이고 요청 보내기) B(만드는 과정·승인·앱 열기) C(다음 달 폴더 올리기) D(갱신 요청·새로고침). 끝낸 파트 뒤는 --redo <첫 스텝>..<끝 스텝> 으로 이어 찍어요.
// 데이터: 가상 건설회사 KR10 의 SAP 월마감 추출 파일(합성 데이터)을 Microsoft 365 데모 테넌트 계정 OneDrive "내 파일"의 "[KR10앱] SAP 월마감" 폴더에 올려 둬요(레포에는 데이터 파일을 두지 않아요).
//   202706 폴더는 바탕 화면\핸즈온샘플\KR10앱\202706 에 두고 C 파트에서 실제 폴더 선택 창으로 올려요.
// 환경 값(조직 계정 감지 정규식, OneDrive 주소, 만든 작업·앱 주소)은 레포에 두지 않고 out/ch-code-business-report-app/ctx.json 에 둬요(.gitignore 대상).
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { sampleDir } from '../lib/paths.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { win } from '../lib/win.mjs';
import { challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-code-business-report-app';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const writeCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

const SRC_FOLDER = '[KR10앱] SAP 월마감';
const APP_NAME = '[KR10앱] 사업 실적·전망 보고서';

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const BUILD_PROMPT = [
  "App Builder로 경영진용 '[KR10앱] 사업 실적·전망 보고서' 앱을 만들어줘.",
  '[목적]',
  '- 경영진과 사업본부장이 매월 손익 실적과 연말 전망을 한 곳에서 확인',
  '- 매달 SAP 마감 파일만 추가하면 같은 방식으로 갱신',
  '[입력 자료]',
  '- 첨부한 원천 폴더: 월별 하위 폴더(YYYYMM)마다 SAP 월마감 파일과 예산 시스템(PMIS) 실행예산 파일',
  '- 쓸 파일: GL_LineItems(전표), GL_TrialBalance(시산표), HR_Headcount(인사 명단), PS_Project_WBS(프로젝트), CO_ActivityRates(직급별 단가)',
  '- 가장 최근 월(현재 2027년 5월)이 기준월',
  '[처리 규칙]',
  '1. 공사원가·판관비 분류 (전표에는 구분 표시가 없음)',
  ' - WBS에 귀속된 비용, 공사 수행조직(현장·설계·조달) 코스트센터 비용 → 공사원가',
  ' - 영업·견적·사업관리·본부장실과 본사 지원조직(재무·인사·법무 등) 비용 → 판관비',
  ' - 코스트센터 성격은 인사 명단의 조직명·직무로 판단',
  ' - 내부배부(2차 원가요소) 전표는 전사 손익에 영향이 없으니 손익에 이중으로 넣지 않기',
  '2. 손익 검증: 월별 손익 합계를 시산표와 대사하고 결과를 화면에 표시',
  '3. 전망: 기준월 다음 달부터 12월까지 월별로 만들고 분기·연간으로 합산',
  ' - 프로젝트 원가 = 최근 3개월 평균 투입, 프로젝트 매출 = 계약금액 × 월 투입원가 ÷ 총예정원가',
  ' - 판관비 = 최근 3개월 평균',
  '[화면 구성 – 탭]',
  '① 손익 실적: 당월·당해 누계 손익계산서와 전년 동기 비교, 매출·이익률 추이',
  '② 연간 전망: 분기별 실적+전망, 월별 매출·매출총이익률 차트, 전망 가정',
  '[저장·연결]',
  "- 처리 결과: 원천 폴더 옆 '[KR10앱] 보고서' 폴더에 월별 JSON 파일로 저장",
  '- 처리 스크립트: 같은 폴더의 _engine 에 저장해 다음 달에도 그대로 재사용',
  "- 앱은 이 폴더를 SharePoint 커넥터로 읽고, '새로고침'을 누르면 최신 월 반영",
  '- 상단: 기준월 선택',
  '[형식·보고]',
  '- 화면은 모두 한국어, 금액은 억원',
  '- 완료 후 5월 손익 요약, 시산표 대사 결과, 분류 기준 요약을 알려줘',
].join('\n');

const FIX_PROMPT = "앱을 열었더니 'Couldn't load data from SharePoint' 오류가 나고 보고서가 안 보여. 원인을 찾아서 고치고 다시 게시해줘.";

const UPDATE_PROMPT = [
  '원천 폴더에 2027년 6월(202706) 마감 폴더를 추가했어. 보고서를 6월 기준으로 갱신해줘.',
  '[처리]',
  '1. _engine 에 저장해 둔 처리 스크립트로 6월 파일을 처리해서 보고서 폴더에 추가',
  '2. 앱 코드는 바꾸지 말고 데이터만 갱신',
  '3. 6월 마감 기준 전망을 새 버전으로 저장 (5월 버전은 유지)',
  '[보고]',
  '- 6월 핵심 수치와 5월 기준 전망 대비 차이',
].join('\n');

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: SAP 마감 파일로 경영 보고서 앱 만들기',
    subtitle: '월 마감 파일을 Cowork 에 붙이고 한 번 요청해 보고서 앱을 만들고, 다음 달 파일만 넣어 갱신해요',
    thumbnailFromStep: '1-1-46',
    points: 150,
    estMinutes: 10,
    order: 19,
    category: 'code-runtime',
    tags: ['Cowork', '앱 만들기', 'SAP', '보고서'],
    summary: 'SAP 월 마감 파일 17개월치를 Cowork 에 붙여 사업 실적·전망 보고서 앱을 만들고, 다음 달 폴더만 올려 앱 코드를 바꾸지 않고 데이터만 갱신해 봐요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(건설회사 KR10, SAP 월 마감 추출 파일)와 데이터는 모두 가상이에요. 원본 시연 가이드의 프롬프트 1-A(사업 실적·전망 보고서 만들기)와 1-D(다음 달 마감 갱신)를 학습자가 따라 칠 수 있게 줄였고, 앱은 손익 실적과 연간 전망 두 탭으로 줄였어요.',
          '앱은 2026년 1월~2027년 5월(월 폴더 17개)로 만들고, 마지막 달인 202706 폴더를 "다음 달 마감"으로 올려 갱신해요. 원본 가이드의 갱신 달(202707)은 가져온 추출 파일에 없어서 파일에 실제로 있는 달로 맞췄어요.',
          '모든 화면은 데모 테넌트에서 실제로 이어서 실행한 화면이에요. 이미지 합성이나 손으로 그린 화면은 없어요. Cowork 가 파일을 읽고 계산해 앱을 만드는 약 35분(승인 카드 사이의 대기)과 6월 갱신의 약 6분은 결과가 나온 화면으로 건너뛰었어요.',
          '승인 카드의 종류와 횟수, 보고 문장(영어 포함)은 AI 가 정해서 실행마다 달라져요. 이번 실행에서는 만든 앱을 처음 열었을 때 SharePoint 데이터를 못 불러오는 오류가 나서 말로 고쳐 달라고 요청하는 스텝(21~24)이 들어 있어요.',
          '6월 폴더 올리기는 실제 OS 폴더 선택 창과 브라우저가 직접 띄우는 업로드 확인 말풍선을 캡처한 화면이에요(선택 창의 탐색 창·주소 표시줄은 blur 했어요). 왼쪽 목록에 남은 이전 시험 작업 1건은 가렸어요.',
        ],
      },
      scenario: '가상 건설회사 KR10 재무팀: 월 마감 SAP 추출 파일로 만든 사업 실적·전망 보고서 앱',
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
const AV = (label, hint, value) => ({ label, hint, value });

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

const POPUP_COWORK = askCards('Cowork 는 어떤 기능이에요?', '여러 단계의 일을 알아서 진행해 주는 Copilot 의 기능이에요.', [
  '요청 하나를 받아 파일을 읽고, 계산하고, 결과물을 만들어 주는 Copilot 의 작업 기능이에요.',
  '폴더 안의 많은 파일을 읽고, 앱이나 문서 같은 결과물까지 만들어요.',
  'Copilot 홈 입력창 아래의 "채팅 | Cowork" 에서 Cowork 를 골라요.',
  'Cowork 로 바꾸고, 보고서의 재료가 될 폴더를 붙여요.',
]);

const POPUP_FOLDER = askCards('이 폴더는 뭐예요?', '매달 마감 뒤 SAP 에서 내려받은 파일을 월별로 모아 둔 폴더예요.', [
  'SAP(회사의 회계·구매 시스템)에서 월 마감 뒤에 내려받은 파일 묶음이에요.',
  '월마다 폴더가 하나씩 있고, 폴더 이름이 연월(YYYYMM)이에요. 202605 는 2026년 5월이에요.',
  'OneDrive 의 "내 파일" 안에 있어요. 회사에서는 보통 SharePoint 폴더에 둬요.',
  '월 폴더 하나를 열어 안에 어떤 파일이 있는지 봐요.',
]);

const POPUP_FILES = askCards('GL 전표와 시산표는 뭐예요?', '보고서 숫자의 재료가 되는 두 파일이에요.', [
  'GL 전표는 회사의 거래를 한 줄씩 적은 장부이고, 시산표는 계정별 합계를 모은 표예요.',
  '전표를 모아 손익을 계산하고, 그 합계가 시산표와 맞는지 확인(대사)해요.',
  '월 폴더 안의 GL_LineItems 가 전표, GL_TrialBalance 가 시산표예요.',
  '파일 19개를 훑어보고, 보고서에 쓸 파일을 고르는 감을 잡아요.',
]);

const POPUP_BUILD = {
  title: '지금 Cowork 는 무엇을 하고 있나요?',
  lead: '많은 파일을 읽는 일이라 시간이 걸려요. 하는 일은 네 가지예요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'file', title: '파일 읽기', text: '월별 전표·시산표·인사 파일을 읽어요' },
        { icon: 'code', title: '처리 스크립트 만들기', text: '계산하는 프로그램을 만들어 저장해요' },
        { icon: 'cloud', title: '결과 저장', text: '월별 결과를 보고서 폴더에 저장해요' },
        { icon: 'globe', title: '앱 게시', text: '결과를 보여 주는 앱을 만들어 게시해요' },
      ],
    },
    NOTE('info', '저장이나 게시 전에는 Cowork 가 승인을 물어요. 사람이 확인한 뒤에 진행돼요.'),
  ],
  confirmLabel: '알겠어요',
};

const POPUP_APPROVAL = askCards('승인 카드는 뭐예요?', 'Cowork 가 저장·게시 같은 일을 하기 전에 허락을 구하는 카드예요.', [
  'Cowork 가 폴더를 만들거나 파일을 올리기 전에 사람에게 "해도 될까요?" 하고 묻는 카드예요.',
  '내가 승인한 일만 진행돼요. 이름과 위치를 읽고 맞을 때만 누르면 돼요.',
  '대화 중간에 카드로 떠요. 승인은 이 요청이 끝나거나 1시간 뒤에 끝나요.',
  '만들 폴더의 이름이 [KR10앱] 보고서 인지 확인하고 "모두 만들기"를 눌러요.',
]);

const POPUP_JSON = askCards('JSON 파일은 뭐예요?', '계산 결과를 글자로 적어 둔 파일이에요. 앱이 읽기 쉬워요.', [
  '표나 숫자를 글자로 적어 둔 파일 형식이에요. 파일 이름이 .json 으로 끝나요.',
  '월별 계산 결과를 JSON 으로 저장해 두면, 앱이 이 파일을 읽어서 화면을 그려요.',
  '방금 만든 [KR10앱] 보고서 폴더 안에 저장돼요. OneDrive 에서 그대로 볼 수 있어요.',
  '파일을 올려도 되는지 카드의 파일 이름과 위치를 확인하고 승인해요.',
]);

const POPUP_PNL = askCards('손익 요약은 뭐예요?', '한 달 동안 벌고 쓴 돈을 한 장으로 정리한 표예요.', [
  '매출에서 비용을 차례로 빼서 남는 돈을 보여 주는 표예요. 손익계산서라고도 해요.',
  '매출액에서 공사원가를 빼면 매출총이익, 판관비까지 빼면 영업이익이 돼요.',
  'Cowork 의 마지막 보고에 있어요. 금액은 억원 단위로 적어 달라고 했어요.',
  '5월 당월 숫자와 전년 같은 달·당해 누계(올해 1월부터 합계)를 읽어요.',
]);

const POPUP_TB = askCards('시산표 대사는 뭐예요?', '계산한 숫자가 장부와 같은지 맞춰 보는 일이에요.', [
  '시산표는 SAP 의 계정별 합계표예요. 대사는 두 숫자가 같은지 맞춰 보는 거예요.',
  '계산한 손익 합계가 시산표와 같으면 계산이 맞다는 뜻이에요. 차이는 0원이어야 해요.',
  'Cowork 의 마지막 보고 "시산표 대사 결과" 줄에 적혀 있어요.',
  '17개월이 모두 맞는지, 차이가 0원인지 읽어요.',
]);

const POPUP_COST = askCards('공사원가와 판관비는 뭐예요?', '비용을 어디에 썼는지 나누는 두 가지 구분이에요.', [
  '공사원가는 공사에 직접 든 비용이고, 판관비는 영업·본사 같은 판매와 관리에 든 비용이에요.',
  '전표에는 이 구분이 없어서, 프로젝트 번호(WBS)와 부서 정보로 Cowork 가 나눴어요.',
  'Cowork 의 마지막 보고 "분류 기준 요약" 표에 근거가 적혀 있어요.',
  '어떤 비용이 어느 쪽에 들어갔는지 표에서 확인해요.',
]);

const POPUP_RUNTIME = {
  title: '이 앱은 어디서 돌아가요?',
  lead: 'Cowork 가 만든 앱은 Microsoft 가 운영하는 환경에서 돌아가요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'keyboard', title: '내가 요청', text: '원하는 앱을 말로 설명해요' },
        { icon: 'code', title: 'Cowork 가 생성', text: '화면과 계산을 만들어요' },
        { icon: 'cloud', title: 'Microsoft 가 운영', text: '앱 주소(managedapps)에서 돌아가요' },
        { icon: 'link', title: '팀과 공유', text: '링크로 보내요' },
      ],
    },
    {
      t: 'cards',
      items: [
        { icon: 'server', title: '서버를 몰라도 돼요', text: '호스팅과 운영은 Microsoft 가 대신해요.' },
        { icon: 'layers', title: '앱 목록에도 나와요', text: 'Copilot Studio 의 "앱(미리 보기)" 목록에 게시됨으로 보여요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_FORECAST = askCards('전망은 뭐예요?', '아직 오지 않은 달의 매출과 이익을 예상한 숫자예요.', [
  '지난 달까지는 실제로 번 돈(실적)이고, 이번 달 이후는 계산으로 예상한 숫자(전망)예요.',
  '실적과 전망을 합쳐 연말까지의 매출·이익을 한눈에 보여 줘요. 전망은 최근 3개월 평균 같은 가정으로 계산해요.',
  '앱 위쪽의 "② 연간 전망" 탭에서 봐요.',
  '분기별 표와 월별 차트에서 실적과 전망이 어디서 나뉘는지 읽어요.',
]);

const POPUP_APPHOME = askCards('앱 홈은 뭐예요?', '조직에서 관리하는 앱을 한곳에 모아 둔 화면이에요.', [
  '내가 만들었거나 공유받은 앱을 모아 보여 주는 화면이에요. 앱 주소가 managedapps 로 시작해요.',
  '앱을 이름으로 찾아 바로 열어요. 게시된 앱에는 "게시됨"이 붙어요.',
  '게시된 앱 맨 왼쪽 위의 홈 단추로 가요.',
  '내 앱 목록에서 방금 만든 보고서 앱이 게시됨으로 보이는지 확인해요.',
]);

const POPUP_BASEMONTH = askCards('기준월은 뭐예요?', '보고서가 어느 달까지의 실적을 기준으로 하는지 정하는 칸이에요.', [
  '보고서의 기준이 되는 마지막 달이에요. 지금 앱에는 2027년 5월이 선택돼 있어요.',
  '다른 달을 고르면 그 달 기준의 손익과 전망으로 화면이 바뀌어요.',
  '앱 오른쪽 위의 "기준월" 선택 칸이에요.',
  '목록을 열어 다른 달을 골라 봐요.',
]);

const POPUP_ONEOFF = askCards('일회성 비용은 뭐예요?', '매달 생기지 않고 한 번만 크게 생긴 비용이에요.', [
  '거래처가 대금을 못 줄 상황이 되면 받을 돈을 비용으로 잡아요. 그런 비용을 일회성 비용이라고 해요.',
  '그 달의 이익을 크게 줄여요. 이후 전망의 평균에도 섞이면 전망이 낮아지니 따로 볼지 정해야 해요.',
  'Cowork 보고의 "One-off charge" 줄과 6월 실적 표에서 찾아요.',
  '5월 기준 전망과 6월 실적의 차이 표를 읽고, 차이의 원인을 확인해요.',
]);

const TEXT = {
  '1-1-01': {
    title: 'Cowork 로 바꾸기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('KR10 건설 재무팀이 됐어요. 매달 SAP 에서 내려받는 <b>월 마감 파일</b>로 경영진이 보는 <b>사업 실적·전망 보고서</b>를 만들어야 해요.'),
      P('이런 보고서는 엑셀로 몇 시간씩 걸려요. Copilot 에게 맡겨 볼게요. 입력창 아래의 <b>Cowork</b> 를 눌러요.'),
      NOTE('info', 'Cowork 는 파일을 읽고 결과물을 만들어 주는 작업용 Copilot 이에요.'),
    ],
    actions: [A('Cowork', '입력창 아래쪽 왼쪽, "채팅 | Cowork" 두 칸 중 오른쪽 "Cowork"예요.', POPUP_COWORK)],
  },
  '1-1-02': {
    title: '클라우드 폴더 붙이기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('원천 파일은 OneDrive 에 올라와 있어요. 입력창 왼쪽 아래 <b>+</b> 를 누르고 <b>클라우드 파일 및 폴더 첨부</b>를 골라요.'),
    ],
    actions: [A('첨부 파일 추가 (+)', '입력창 왼쪽 아래의 + 단추예요.'), A('클라우드 파일 및 폴더 첨부', '열린 메뉴의 "이미지 및 파일 업로드" 아래 줄이에요. OneDrive, SharePoint, Teams 라고 적혀 있어요.')],
  },
  '1-1-03': {
    title: 'SAP 월마감 폴더 열어 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('<b>내 파일</b>을 누르고, 맨 위의 <b>[KR10앱] SAP 월마감</b> 폴더를 눌러 열어요.'),
      NOTE('info', '폴더 이름 줄을 누르면 폴더가 열려요. 폴더 자체를 고르는 방법은 조금 뒤에 나와요.'),
    ],
    actions: [A('내 파일', '창 왼쪽 목록에서 "홈" 아래의 "내 파일"이에요.'), A('[KR10앱] SAP 월마감 폴더', '파일 목록 맨 위 줄이에요.', POPUP_FOLDER)],
  },
  '1-1-04': {
    title: '월 폴더 안 살펴보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('폴더 안에는 <b>월별 폴더</b>가 있어요. 이번 보고서는 2026년 1월부터 2027년 5월까지 <b>17개월</b>을 써요.'),
      P('가장 먼저 <b>202601</b> 폴더를 눌러 안에 어떤 파일이 있는지 봐요.'),
    ],
    actions: [A('202601 폴더', '목록 맨 위 줄이에요. 폴더 이름이 연월(YYYYMM)이에요.', POPUP_FILES)],
  },
  '1-1-05': {
    title: '폴더 전체를 골라 붙이기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('보고서에는 17개월이 모두 필요하니 월 폴더를 하나씩 고르지 않고 <b>폴더 전체</b>를 붙여요.'),
      P('왼쪽 <b>내 파일</b>로 돌아가서, <b>[KR10앱] SAP 월마감</b> 줄 왼쪽의 <b>동그라미</b>를 눌러 고른 뒤 <b>선택</b>을 눌러요.'),
      NOTE('info', '줄의 이름을 누르면 폴더가 열리고, 줄 왼쪽의 동그라미를 누르면 그 폴더가 선택돼요.'),
    ],
    actions: [
      A('내 파일', '창 왼쪽 목록에서 "홈" 아래의 "내 파일"이에요.'),
      A('[KR10앱] SAP 월마감 선택 (동그라미)', '목록 맨 위 폴더 줄의 왼쪽 끝이에요. 줄에 마우스를 올리면 동그라미가 보여요.'),
      A('선택', '창 오른쪽 아래의 파란색 "선택" 단추예요.'),
    ],
  },
  '1-1-06': {
    title: '보고서 앱을 한 번에 요청하기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('폴더가 입력창에 붙었어요. 이제 만들 보고서를 <b>업무 지시서</b>처럼 적어요. 목적, 입력 자료, 처리 규칙, 화면 구성, 저장 순서로 써요.'),
      COPY('입력할 프롬프트', oneLine(BUILD_PROMPT)),
      UL([
        '<b>WBS</b>: 프로젝트를 작은 일로 나눠 붙인 번호예요.',
        '<b>코스트센터</b>: 비용을 모아서 보는 부서 단위예요.',
        '<b>대사</b>: 두 숫자가 서로 맞는지 맞춰 보는 일이에요.',
      ]),
      NOTE('info', '길어 보여도 한 번에 붙여 넣으면 돼요. 아래 칸에 입력하면 입력창에 그대로 들어가요.'),
    ],
    actions: [AV('Cowork 입력창', '화면 가운데 입력창이에요. 붙인 폴더 칩 뒤에 이어서 입력해요.', oneLine(BUILD_PROMPT))],
  },
  '1-1-07': {
    title: '보내서 일 시작하기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('<b>보내기</b>를 누르면 Cowork 가 폴더 속 파일을 읽고 계산해서 앱을 만들기 시작해요.'),
      NOTE('info', '파일이 많아서 몇 분 걸려요. 저장이나 게시 전에는 승인 카드가 떠요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 검은 동그라미 화살표예요.', POPUP_BUILD)],
  },
  '1-1-08': {
    title: '승인 카드: 보고서 폴더 만들기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('Cowork 가 17개월 파일을 읽고 손익을 계산하는 일을 마쳤어요. 이제 결과를 저장할 폴더를 <b>만들기 전에 허락</b>을 구해요.'),
      P('카드의 이름이 <b>[KR10앱] 보고서</b> 인지 확인하고 <b>모두 만들기(이 요청에만)</b> 를 눌러요.'),
      NOTE('info', '승인은 이 요청이 끝나거나 1시간 뒤에 끝나요. 사람이 확인한 일만 진행돼요.'),
    ],
    actions: [A('모두 만들기(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 왼쪽의 "취소"와 헷갈리지 마세요.', POPUP_APPROVAL)],
  },
  '1-1-09': {
    title: '승인 카드: 처리 스크립트 폴더 만들기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('이어서 <b>_engine</b> 폴더를 만들겠다는 카드가 떠요. 계산에 쓴 <b>처리 스크립트</b>를 저장해 두는 폴더예요.'),
      P('스크립트를 저장해 두면 다음 달에는 이 스크립트로 새 파일만 처리해요. <b>모두 만들기(이 요청에만)</b> 를 눌러요.'),
    ],
    actions: [A('모두 만들기(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 이름 칸에는 _engine 이라고 적혀 있어요.')],
  },
  '1-1-10': {
    title: '같은 카드가 다시 뜨면 다시 승인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('방금 만든 폴더가 보이지 않아서 Cowork 가 <b>폴더 만들기를 다시 시도</b>해요. 그래서 같은 <b>_engine</b> 카드가 한 번 더 떠요.'),
      P('AI 는 실행할 때마다 방법이 조금 달라서, 이렇게 한 번 더 묻는 일이 있어요. 이름을 다시 확인하고 <b>모두 만들기(이 요청에만)</b> 를 눌러요.'),
      NOTE('tip', '승인 카드는 이름과 위치를 읽고 누르는 거예요. 같은 이름이면 안심하고 승인해도 돼요.'),
    ],
    actions: [A('모두 만들기(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 이름 칸에는 _engine 이라고 적혀 있어요.')],
  },
  '1-1-11': {
    title: '승인 카드: 결과 파일 올리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('폴더가 만들어졌어요. 이번에는 계산 결과 파일 <b>index.json</b> 을 올려도 되는지 물어요.'),
      P('카드에 <b>무슨 작업</b>(쓰기·파일), <b>어떤 파일</b>(index.json), <b>어디에 쓰는지</b>가 적혀 있어요. 읽어 보고 <b>모두 업로드(이 요청에만)</b> 를 눌러요.'),
      NOTE('info', '이번 요청 동안은 같은 종류의 업로드를 다시 묻지 않아요. 월별 결과 파일이 차례로 올라가요.'),
    ],
    actions: [A('모두 업로드(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 왼쪽의 "취소"와 헷갈리지 마세요.', POPUP_JSON)],
  },
  '1-1-12': {
    title: '승인 카드: 처리 스크립트 올리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('이번에는 <b>kr10_engine.py</b> 를 올려도 되는지 물어요. 계산에 쓴 <b>처리 스크립트</b>예요.'),
      P('카드의 파일 이름과 위치를 읽고 <b>모두 업로드(이 요청에만)</b> 를 눌러요.'),
      NOTE('info', '스크립트를 저장해 두면 다음 달에는 이 스크립트로 새 파일만 처리해요. 그래서 갱신이 빨라요.'),
    ],
    actions: [A('모두 업로드(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 파일 칸에는 kr10_engine.py 라고 적혀 있어요.')],
  },
  '1-1-13': {
    title: '결과 보고를 읽으려고 미리 보기 닫기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('앱이 만들어져 게시됐어요. 오른쪽 미리 보기에는 "SharePoint 에서 데이터를 불러오지 못했다"고 나와요. 앱을 처음 열 때는 데이터 사용을 <b>허용</b>해야 해서 그래요. 조금 뒤에 허용해요.'),
      P('먼저 Cowork 가 마지막에 쓴 <b>보고</b>를 읽어요. 표가 넓게 보이도록 미리 보기 오른쪽 위의 <b>X</b> 를 눌러 닫아요.'),
    ],
    actions: [A('미리 보기 닫기 (X)', '미리 보기 창 맨 오른쪽 위의 X 예요.')],
  },
  '1-1-14': {
    title: '5월 손익 요약 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('채팅이 넓어졌어요. 마지막 보고를 <b>아래로 스크롤</b>해서 <b>2027년 5월 손익 요약</b> 표를 읽어요.'),
      P('매출액, 매출총이익, 판관비, 영업이익, 당기순이익이 <b>당월 · 전년 동월 · 당해 누계</b> 순서로 나란히 있어요.'),
      NOTE('warn', 'AI 가 계산한 숫자는 원본과 한 번 대조해 보세요. 이 보고서는 시산표와의 대사로 한 번 검증돼 있어요.'),
    ],
    actions: [A('5월 손익 요약 표', '채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. "2027년 5월 손익 요약 (억원)" 제목과 표가 보이면 돼요.', POPUP_PNL)],
  },
  '1-1-15': {
    title: '시산표 대사 결과 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('조금 더 내려서 <b>시산표 대사 결과</b>를 읽어요. 계산한 손익이 SAP 시산표와 <b>차이 없이</b> 맞는지 알려 줘요.'),
      NOTE('info', '17개월 모두 차이가 <b>0원</b>이면 계산 방식이 장부와 맞는다는 뜻이에요.'),
    ],
    actions: [A('시산표 대사 결과', '채팅 영역을 조금 더 아래로 스크롤해요. "시산표 대사 결과" 제목 아래 글머리 3줄이 보이면 돼요.', POPUP_TB)],
  },
  '1-1-16': {
    title: '공사원가와 판관비를 나눈 기준 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('SAP 전표에는 공사원가와 판관비의 구분이 없어요. 그래서 Cowork 가 <b>프로젝트 번호와 부서 정보</b>로 나눴어요.'),
      P('<b>분류 기준 요약</b> 표에서 어떤 비용이 어디에 들어갔는지 읽어요.'),
    ],
    actions: [A('분류 기준 요약 표', '채팅 영역을 더 아래로 스크롤해요. "분류 기준 요약" 제목과 표가 보이면 돼요.', POPUP_COST)],
  },
  '1-1-17': {
    title: '맨 아래: 다음 달 갱신 방법과 앱',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('맨 아래까지 내려요. <b>다음 달에 할 일</b>이 적혀 있어요. 새 월 폴더를 원천 폴더에 넣고, 같은 작업에서 처리 스크립트를 실행해 달라고 하면 돼요.'),
      P('그 아래 카드가 방금 만든 <b>앱</b>이에요.'),
    ],
    actions: [A('맨 아래의 앱 카드', '채팅 영역을 끝까지 스크롤해요. "Next month:" 문장과 그 아래 앱 카드가 보이면 돼요.')],
  },
  '1-1-18': {
    title: '앱 카드를 눌러 미리 보기 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [P('<b>[KR10앱] 사업 실적·전망 보고서</b> 앱 카드를 눌러요. 오른쪽에 미리 보기가 열려요.')],
    actions: [A('앱 카드', '채팅 맨 아래, 앱 아이콘과 "앱"이라고 적힌 카드예요.')],
  },
  '1-1-19': {
    title: '게시된 앱을 브라우저에서 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('미리 보기가 열렸지만 "SharePoint 에서 데이터를 불러오지 못했다"고 나와요. 앱이 보고서 폴더를 읽어도 되는지 <b>허용</b>하기 전이라서 그래요.'),
      P('미리 보기 오른쪽 위의 <b>브라우저에서 열기</b>(네모에서 화살표가 나가는 아이콘)를 눌러요. 새 탭에서 게시된 앱이 열려요.'),
    ],
    actions: [A('브라우저에서 열기', '미리 보기 창 오른쪽 위, 공유 아이콘 왼쪽의 네모에서 화살표가 나가는 아이콘이에요.', POPUP_RUNTIME)],
  },
  '1-1-20': {
    title: '데이터 접근 허용하기',
    url: 'play.managedapps.cloud.microsoft/apps/…',
    body: [
      P('앱 주소가 <code>play.managedapps.cloud.microsoft</code> 인 새 탭에서 앱이 열렸어요. 앱이 <b>SharePoint 데이터</b>를 읽어도 되는지 물어요.'),
      P('내가 만든 앱이니 <b>허용</b> 을 눌러요.'),
      NOTE('info', '처음 열 때 한 번만 물어요. 로그인 계정을 고르는 화면이 먼저 나오면 업무 계정을 눌러요.'),
    ],
    actions: [A('허용 단추', '창 가운데 카드 오른쪽 아래의 진한 단추예요. 오른쪽의 "허용 안 함"과 헷갈리지 마세요.')],
  },
  '1-1-21': {
    title: '오류가 나면 다시 시도해 보기',
    url: 'play.managedapps.cloud.microsoft/apps/…',
    body: [
      P('허용했는데도 앱에 <b>Something went wrong</b> 가 떠요. SharePoint 에서 데이터를 불러오지 못했다는 뜻이에요.'),
      P('먼저 <b>다시 시도</b> 를 눌러 봐요.'),
      NOTE('warn', 'AI 가 만든 앱은 처음 열 때 이렇게 오류가 날 수 있어요. 그럴 때는 말로 고쳐 달라고 하면 돼요.'),
    ],
    actions: [A('다시 시도', '오류 문구 아래의 흰색 단추예요.')],
  },
  '1-1-22': {
    title: '오류를 그대로 알려 주고 고쳐 달라고 하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('다시 해 봐도 같아요. Cowork 작업 탭으로 돌아가서 <b>화면에 나온 오류</b>를 그대로 알려 줘요.'),
      COPY('입력할 요청', FIX_PROMPT),
      NOTE('tip', '오류 문구를 그대로 옮겨 주면 AI 가 원인을 찾기 쉬워요.'),
    ],
    actions: [A('Cowork 입력창', '화면 아래 "Cowork에 메시지 보내기" 입력칸이에요.')],
  },
  '1-1-23': {
    title: '고쳐 달라고 보내기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('<b>보내기</b>를 누르면 Cowork 가 원인을 찾아 고치고 앱을 다시 게시해요.'),
      NOTE('info', '몇 분 걸려요. 승인 카드가 뜨면 이름을 읽어 보고 승인해요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 검은 동그라미 화살표예요.')],
  },
  '1-1-24': {
    title: '고쳐진 앱을 다시 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('Cowork 가 원인을 찾아 고치고 앱을 다시 게시했어요. 오른쪽 미리 보기에 <b>2027년 5월 기준</b> 보고서가 나타났어요. 당월 매출액·영업이익과 손익계산서가 보여요.'),
      P('게시된 앱도 같은지 <b>브라우저에서 열기</b> 를 눌러 새 탭에서 열어요.'),
      NOTE('info', '데이터 접근은 처음 한 번만 허용하면 돼서, 이번에는 다시 묻지 않아요.'),
    ],
    actions: [A('브라우저에서 열기', '미리 보기 창 오른쪽 위, 공유 아이콘 왼쪽의 네모에서 화살표가 나가는 아이콘이에요.')],
  },
  '1-1-25': {
    title: '연간 전망 탭 보기',
    url: 'play.managedapps.cloud.microsoft/apps/…',
    body: [
      P('게시된 앱이 열렸고 이번에는 <b>2027년 5월 기준</b> 보고서가 보여요. 손익계산서, 월별 추이, 시산표 대사, 분류 기준이 한 화면에 모였어요.'),
      P('위쪽 두 탭 중 <b>② 연간 전망</b> 을 눌러요. 1~5월은 <b>실적</b>이고 6~12월은 <b>전망</b>이에요.'),
    ],
    actions: [A('② 연간 전망 탭', '"2027년 5월 기준" 제목 오른쪽의 두 탭 중 오른쪽 탭이에요.', POPUP_FORECAST)],
  },
  '1-1-26': {
    title: '앱 홈으로 가 보기',
    url: 'play.managedapps.cloud.microsoft/apps/…',
    body: [
      P('분기별 실적+전망 표와 월별 차트가 보여요. 이 앱은 <b>조직에서 관리하는 앱</b> 목록에도 올라가 있어요.'),
      P('앱 맨 왼쪽 위의 <b>홈</b> 단추를 눌러 앱 홈으로 가 봐요.'),
    ],
    actions: [A('홈 단추', '앱 화면 맨 왼쪽 위, 집 모양 아이콘이에요. 앱 이름 왼쪽에 있어요.', POPUP_APPHOME)],
  },
  '1-1-27': {
    title: '내 앱 목록에서 게시된 앱 확인하기',
    url: 'managedapps.cloud.microsoft',
    body: [
      P('<b>조직에서 관리하는 앱입니다</b> 라고 적힌 앱 홈이에요. <b>내 앱</b> 목록에 방금 만든 <b>[KR10앱] 사업 실적·전망 보고서</b> 가 <b>게시됨</b> 으로 보여요.'),
      P('목록의 앱을 눌러 열어요. 앱 홈은 <b>공유한 항목 · 내 앱 · 전체</b> 탭으로 나뉘어 있어서 언제든 이 앱을 다시 찾아 열 수 있어요.'),
      NOTE('info', 'Copilot Studio 의 <b>앱(미리 보기)</b> 메뉴에도 같은 앱이 게시됨으로 나와요.'),
    ],
    actions: [A('[KR10앱] 사업 실적·전망 보고서 카드', '"내 앱" 목록의 첫 번째 줄이에요. 이름 아래에 "게시됨"이라고 적혀 있어요.')],
  },
  '1-1-28': {
    title: '다음 달 파일을 넣으러 원천 폴더 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('브라우저의 Cowork 작업 탭으로 돌아와요. 한 달이 지나 <b>2027년 6월(202706) 마감 파일</b>이 나왔다고 해 볼게요. 새 월 폴더를 원천 폴더에 넣어야 해요.'),
      P('오른쪽 <b>참조</b> 칸의 <b>[KR10앱] SAP 월마감</b> 을 눌러요. OneDrive 에서 그 폴더가 열려요.'),
      NOTE('info', '"참조"는 이 작업이 읽은 폴더와 파일이에요. 누르면 원래 위치가 열려요.'),
    ],
    actions: [A('참조의 [KR10앱] SAP 월마감', '화면 오른쪽 "작업 영역"의 "참조" 아래, 폴더 아이콘이 붙은 이름이에요.')],
  },
  '1-1-29': {
    title: '업로드 메뉴 열기',
    url: 'onedrive.cloud.microsoft/…',
    body: [
      P('OneDrive 에 <b>[KR10앱] SAP 월마감</b> 폴더가 열렸어요. 월 폴더가 17개 있고 가장 마지막이 <b>202705</b> 예요.'),
      P('오른쪽 위의 <b>만들기 또는 업로드</b> 를 눌러요.'),
    ],
    actions: [A('만들기 또는 업로드', '화면 오른쪽 위의 파란색 단추예요.')],
  },
  '1-1-30': {
    title: '6월 폴더 올리기 (실제 폴더 선택 창)',
    url: 'onedrive.cloud.microsoft/…',
    body: [
      P('메뉴에서 <b>폴더 업로드</b> 를 누르면 <b>내 PC 의 진짜 폴더 선택 창</b>이 열려요. <code>202706</code> 폴더를 골라요.'),
      NOTE('warn', '5월(202705)이나 4월(202704) 폴더와 헷갈리지 마세요. 새로 올릴 6월 마감 파일은 202706 이에요.'),
      P('폴더를 고르면 브라우저가 한 번 더 물어요. 위쪽에 뜬 <b>"이 사이트에 19개 파일을 업로드하시겠습니까?"</b> 말풍선에서 <b>업로드</b> 를 눌러요.'),
    ],
    actions: [
      A('폴더 업로드 메뉴', '열린 메뉴의 "파일 업로드" 바로 아래 줄이에요.'),
      A('202706 폴더', 'KR10앱 폴더 안의 202706 이라고 적힌 폴더예요. 202705, 202704 와 헷갈리지 마세요.'),
      A('업로드 확인 단추', '화면 위쪽 말풍선 오른쪽 아래의 "업로드" 단추예요. 오른쪽 "취소"와 헷갈리지 마세요.'),
    ],
  },
  '1-1-31': {
    title: '올라간 6월 폴더 확인하기',
    url: 'onedrive.cloud.microsoft/…',
    body: [
      P('6월 폴더가 올라가서 월 폴더가 <b>18개</b>가 됐어요. <b>202706</b> 폴더를 눌러 안에 파일 19개가 모두 있는지 확인해요.'),
    ],
    actions: [A('202706 폴더', '목록 맨 아래 줄이에요. 202705 바로 아래에 있어요.')],
  },
  '1-1-32': {
    title: '6월 폴더가 들어갔어요: 앱 시작 관리자 열기',
    url: 'onedrive.cloud.microsoft/…',
    body: [
      P('<b>202706</b> 폴더 안에 6월 마감 파일 19개가 모두 올라갔어요. 이제 Cowork 에게 6월 기준으로 갱신해 달라고 해야 해요.'),
      P('Cowork 는 Copilot 안에 있어요. 왼쪽 위의 <b>앱 시작 관리자</b>(점 아홉 개 아이콘)를 눌러요.'),
    ],
    actions: [A('앱 시작 관리자', '화면 맨 왼쪽 위, 점 아홉 개 모양 아이콘이에요.')],
  },
  '1-1-33': {
    title: 'Copilot 앱 열기',
    url: 'onedrive.cloud.microsoft/…',
    body: [P('앱 목록 맨 앞의 <b>Copilot</b> 을 눌러요. 새 탭에서 Copilot 이 열려요.')],
    actions: [A('Copilot 앱', '앱 목록 맨 위 줄, 첫 번째 아이콘이에요.')],
  },
  '1-1-34': {
    title: '전에 하던 작업 다시 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      P('Copilot 이 열렸어요. 보고서 앱을 만든 <b>같은 작업</b>에서 이어서 요청할 거예요. 처리 스크립트를 저장해 둔 작업이라 6월 파일만 처리하면 돼요.'),
      P('왼쪽 <b>최근 항목</b> 맨 위의 <b>SAP 월마감 기반 사업 실적·전망 앱 구축</b> 을 눌러요.'),
    ],
    actions: [A('최근 항목의 앱 구축 작업', '왼쪽 "최근 항목" 맨 위 줄이에요. 이름이 "SAP 월마감 기반 사업 실적·전망 앱 구축"으로 시작해요.')],
  },
  '1-1-35': {
    title: '앱 코드는 두고 데이터만 갱신해 달라고 요청하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('앞서 만든 작업이 그대로 열렸어요. 이 작업은 <b>처리 스크립트(_engine)를 저장해 둔</b> 작업이라서, 새 달 파일만 처리하면 돼요.'),
      P('6월 폴더를 넣었다고 알리고 <b>앱 코드는 바꾸지 말고 데이터만</b> 갱신해 달라고 <b>직접 입력</b>해요.'),
      COPY('입력할 요청', oneLine(UPDATE_PROMPT)),
      NOTE('tip', '앱을 새로 만들지 않아서 처음 만들 때보다 훨씬 짧게 끝나요.'),
    ],
    actions: [AV('Cowork 입력창', '화면 아래 "Cowork에 메시지 보내기" 입력칸이에요.', oneLine(UPDATE_PROMPT))],
  },
  '1-1-36': {
    title: '갱신 요청 보내기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('<b>보내기</b>를 누르면 Cowork 가 저장해 둔 처리 스크립트로 6월 파일을 읽고 결과를 보고서 폴더에 추가해요.'),
      NOTE('info', '파일을 올리기 전에는 이번에도 승인 카드가 떠요. 이름과 위치를 읽고 승인해요.'),
    ],
    actions: [A('보내기 버튼', '입력창 오른쪽 아래의 검은 동그라미 화살표예요.')],
  },
  '1-1-37': {
    title: '승인 카드: 6월 결과 파일 올리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('Cowork 가 저장해 둔 처리 스크립트로 6월 파일을 계산했어요. 이번에는 <b>report_202706.json</b>, 6월 한 달 결과 파일을 올려도 되는지 물어요.'),
      P('파일 이름이 <b>202706</b> 로 끝나는지 확인하고 <b>모두 업로드(이 요청에만)</b> 를 눌러요. 5월까지의 파일은 그대로 두고 6월 파일 하나만 <b>새로 추가</b>돼요.'),
      NOTE('info', '앱 코드는 건드리지 않아요. 앱은 보고서 폴더의 파일을 읽어서 보여 주니, 파일 하나가 늘면 새로고침만으로 6월이 나타나요.'),
    ],
    actions: [A('모두 업로드(이 요청에만)', '카드 오른쪽 아래의 검은색 단추예요. 파일 칸에는 report_202706.json 이라고 적혀 있어요.')],
  },
  '1-1-38': {
    title: '승인 카드: 월 목록 파일 갱신하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('6월 결과 파일이 올라갔어요. 이어서 <b>index.json</b> 을 <b>바꿔 쓸지</b> 물어요. 이 파일은 앱의 <b>기준월 목록</b>이에요. 6월을 목록에 넣어야 앱이 6월을 보여 줘요.'),
      P('카드에 <b>OneDrive 의 index.json 을 새 내용으로 바꾼다</b>고 적혀 있어요. 읽어 보고 <b>업로드</b> 를 눌러요.'),
      NOTE('warn', '기존 파일을 덮어쓰는 카드는 바뀌는 파일 이름을 꼭 읽고 승인해요. 지금은 우리 보고서 폴더의 월 목록 하나만 바뀌어요.'),
    ],
    actions: [A('업로드 단추', '카드 오른쪽 아래의 검은색 단추예요. 왼쪽의 "취소"와 헷갈리지 마세요.')],
  },
  '1-1-39': {
    title: '갱신 결과 보고 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('Cowork 가 6월 갱신을 마쳤어요. 채팅을 <b>아래로 스크롤</b>해서 보고의 첫 문단과 <b>What I did</b> 를 읽어요.'),
      P('저장해 둔 처리 스크립트로 6월 파일만 처리했고, 6월 결과 파일 하나를 보고서 폴더에 <b>추가</b>했다고 해요. <b>앱 코드는 바꾸지 않았다</b>고도 알려 줘요.'),
      NOTE('info', '보고 문장은 AI 가 쓰는 거라 실행할 때마다 조금씩 달라져요.'),
    ],
    actions: [A('갱신 결과 보고의 첫 부분', '채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. "I\'ve updated the reports to the June 2027 close" 문단과 "What I did" 목록이 보이면 돼요.')],
  },
  '1-1-40': {
    title: '6월 핵심 수치와 시산표 대사 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('조금 더 내려서 <b>June core figures</b> 표를 읽어요. 6월 매출은 늘었는데 <b>영업이익은 69.3억</b>으로 많이 줄었어요. 판관비가 크게 늘었기 때문이에요.'),
      P('표 아래의 <b>시산표 대사</b> 줄에는 6월 계정 49개가 장부와 <b>0원 차이</b>로 맞는다고 적혀 있어요. 갱신한 숫자도 장부와 맞아요.'),
    ],
    actions: [A('6월 핵심 수치 표', '채팅 영역을 아래로 스크롤해요. "June core figures (억원)" 제목과 표, 그 아래 "시산표 대사" 줄이 보이면 돼요.')],
  },
  '1-1-41': {
    title: '5월 기준 전망과 6월 실적 비교하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('<b>June actual vs. the May-based forecast</b> 표는 5월에 세운 전망과 6월 실제 결과를 나란히 보여 줘요. 6월 영업이익은 전망보다 <b>146.3억</b> 낮아요.'),
      P('아래 글에서 원인을 확인해요. 고객사의 <b>회생절차</b> 때문에 받을 돈을 비용으로 잡은 <b>일회성 비용</b>이 컸어요. Cowork 는 전망에 그 영향을 넣을지도 되물어요.'),
      NOTE('tip', '5월 보고서와 5월 기준 전망은 그대로 남아 있어서, 이렇게 전망과 실적을 비교할 수 있어요.'),
    ],
    actions: [A('전망 대비 6월 실적 표', '채팅 영역을 아래로 스크롤해요. "June actual vs. the May-based forecast" 제목과 표, 아래의 "Two forecast points to review" 글이 보이면 돼요.', POPUP_ONEOFF)],
  },
  '1-1-42': {
    title: '갱신된 앱 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('앱 코드를 바꾸지 않고 데이터만 넣었어요. 앱이 6월을 보여 주는지 열어 봐요.'),
      P('화면 오른쪽 <b>출력</b> 에 있는 <b>[KR10앱] 사업 실적·전망 보고서</b> 를 눌러요.'),
    ],
    actions: [A('출력의 보고서 앱', '화면 오른쪽 "작업 영역"의 "출력" 아래, 앱 아이콘이 붙은 이름이에요.')],
  },
  '1-1-43': {
    title: '기준월 목록 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('앱이 열리고 <b>2027년 6월 기준</b> 보고서가 보여요. 5월에는 영업이익이 164.8억이었는데 6월은 <b>69.3억</b>이에요.'),
      P('오른쪽 위 <b>기준월</b> 칸을 눌러 목록을 열어요.'),
      NOTE('info', '앱을 처음 열 때는 준비하는 시간이 조금 걸려요.'),
    ],
    actions: [A('기준월 선택 칸', '미리 보기 안 오른쪽 위, "기준월" 글자 옆의 "2027년 6월"이라고 적힌 칸이에요.', POPUP_BASEMONTH)],
  },
  '1-1-44': {
    title: '5월 보고서도 남아 있는지 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('목록 맨 위에 <b>2027년 6월</b> 이 새로 생겼어요. 이전 달은 그대로 있어요.'),
      P('<b>2027년 5월</b> 을 눌러 5월 보고서를 열어 봐요.'),
    ],
    actions: [A('2027년 5월', '열린 목록의 두 번째 줄이에요.')],
  },
  '1-1-45': {
    title: '새로고침으로 최신 월로 돌아오기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('5월 보고서는 갱신 전 숫자 그대로예요. 영업이익이 <b>164.8억</b> 이에요.'),
      P('앱 오른쪽 위의 <b>새로고침</b> 을 누르면 보고서 폴더를 다시 읽어서 <b>가장 최근 월</b>로 돌아와요. 다음 달에도 이렇게 해요.'),
    ],
    actions: [A('새로고침', '기준월 칸 오른쪽의 "새로고침"이라고 적힌 단추예요. 최신 월 반영이라는 설명이 있어요.')],
  },
  '1-1-46': {
    title: '갱신된 6월 보고서 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      P('<b>2027년 6월 기준</b> 보고서로 돌아왔어요. 당월 매출액 1,487.8억, 영업이익 69.3억이에요. 앱 코드는 그대로이고 <b>6월 폴더와 처리 결과 파일 하나</b>만 더했어요.'),
      P('다음 달에도 폴더를 넣고, 같은 작업에 요청하고, 앱에서 새로고침하면 돼요. 위쪽 <b>② 연간 전망</b> 탭에서 6월 기준 새 전망도 볼 수 있어요.'),
      NOTE('tip', '처리 스크립트를 저장해 두었기 때문에 갱신은 처음 만들 때보다 훨씬 빨라요.'),
    ],
    actions: [A('② 연간 전망 탭', '"2027년 6월 기준" 제목 오른쪽의 두 탭 중 오른쪽 탭이에요.')],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '월 마감 파일로 보고서 앱을 만들어요',
    lead: 'SAP 파일을 Cowork 에 붙이고 한 번 요청하면, 매달 갱신되는 보고서 앱이 만들어져요.',
    blocks: [
      {
        t: 'flow',
        title: '이렇게 진행해요',
        items: [
          { icon: 'file', title: '파일 붙이기', text: 'SAP 월 마감 폴더를 Cowork 에 붙여요' },
          { icon: 'keyboard', title: '한 번 요청', text: '보고서 앱을 만들어 달라고 해요' },
          { icon: 'check-circle', title: '승인하기', text: 'Cowork 가 묻는 저장·게시를 승인해요' },
          { icon: 'refresh', title: '다음 달 갱신', text: '새 폴더만 올려 데이터를 갱신해요' },
        ],
      },
    ],
    startLabel: '챌린지 시작하기',
  },
};

// ---------------------------------------------------------------- 화면 도우미
const PARTS = (process.env.HOL_BR_PARTS ?? 'ABCD').toUpperCase();
const live = (s) => s.constructor.name !== 'SkippedStep';
// 이 단계의 이동/준비 코드를 실행할지: --redo 범위가 첫 스텝을 포함하거나, --resume 이면 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);
const act = (id, i) => TEXT[id].actions[i];
const step = (rec, id) => rec.step({ id, ...TEXT[id] });

const corpRe = () => new RegExp(readCtx().corpPattern ?? '@microsoft\\.com', 'i');

// 가려야 하는 것: 내가 먼저 해 본 시험 작업(왼쪽 목록) — 이전 작업이 남긴 항목이라 화면에서만 가려요
const PRIVACY = { maskNth: [{ pattern: '^Two-Number Addition', scope: '[role="navigation"]', row: 'a, li', keep: 0 }] };

const nav = (p) => p.getByRole('navigation').first();
const composer = (p) => p.getByRole('textbox').first();
const sendBtn = (p) => p.getByRole('button', { name: '보내기', exact: true }).first();
const plusBtn = (p) => p.getByRole('button', { name: '첨부 파일 추가' }).first();
const modeRadio = (name) => (p) => p.getByRole('radio', { name, exact: true }).first();

// 메뉴 줄·목록 줄 전체를 박스로
const rowBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    for (let n = el, i = 0; n && i < 6; n = n.parentElement, i++) {
      const role = n.getAttribute('role');
      if (['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'row'].includes(role) || n.tagName === 'BUTTON' || n.tagName === 'A') {
        const b = n.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }
    }
    return null;
  });
  return r ?? rect;
};
// 파일 선택 창(iframe)의 목록 줄 전체: 글자 요소에서 바깥으로 올라가며 가로가 450 이상, 세로가 90 이하인 요소 (iframe 안 좌표를 페이지 좌표로)
const pickerRowBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    const me = el.getBoundingClientRect();
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const b = n.getBoundingClientRect();
      if (b.width >= 450 && b.height <= 90) return { dx: b.x - me.x, dy: b.y - me.y, w: b.width, h: b.height };
    }
    return null;
  });
  return r ? { x: rect.x + r.dx, y: rect.y + r.dy, width: r.w, height: r.h } : rect;
};

const frameBy = (re) => (p) => p.frames().find((f) => re.test(f.url()));
const waitFrame = async (p, re, ms = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = frameBy(re)(p);
    if (f) return f;
    await sleep(500);
  }
  throw new Error(`프레임(${re})이 열리지 않았어요.`);
};
const inPicker = (fn) => async (p) => fn(await waitFrame(p, /FilePicker\.aspx/));

// 입력칸을 먼저 눌러 포커스를 둔 뒤 천천히 쳐요 (누르자마자 치면 앞 글자가 빠지는 일이 있어요)
const typed = async (s, page, target, text, o) => {
  if (live(s)) {
    const loc = (typeof target === 'function' ? await target(page) : page.locator(target)).first();
    await loc.click();
    await sleep(800);
  }
  return s.input(target, text, { ...o, noClick: true, preDelay: 300 });
};

/* ───────────── A. Cowork 에 폴더 붙이고 요청 보내기 ───────────── */
async function partA(rec) {
  const page = rec.page;
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click(modeRadio('Cowork'), { ...act('1-1-01', 0), settleMs: 2500 });

  s = step(rec, '1-1-02');
  await s.click(plusBtn, { ...act('1-1-02', 0), settleMs: 1500 });
  await s.click((p) => p.getByRole('menuitem', { name: /클라우드 파일 및 폴더 첨부/ }).first(), {
    ...act('1-1-02', 1),
    box: rowBox,
    after: (p) => waitFrame(p, /FilePicker\.aspx/),
    settleMs: 4500,
  });

  s = step(rec, '1-1-03');
  await s.click(inPicker((f) => f.getByRole('button', { name: '내 파일' }).first()), { ...act('1-1-03', 0), settleMs: 3500 });
  await s.click(inPicker((f) => f.getByText(SRC_FOLDER, { exact: true }).first()), { ...act('1-1-03', 1), box: pickerRowBox, settleMs: 3500 });

  s = step(rec, '1-1-04');
  await s.click(inPicker((f) => f.getByText('202601', { exact: true }).first()), { ...act('1-1-04', 0), box: pickerRowBox, settleMs: 3500 });

  s = step(rec, '1-1-05');
  await s.click(inPicker((f) => f.getByRole('button', { name: '내 파일' }).first()), { ...act('1-1-05', 0), settleMs: 3500 });
  // 줄 왼쪽의 동그라미는 줄에 마우스를 올려야 보여요: 줄에 올린 뒤 동그라미를 박스로 재고 눌러요
  await s.click(inPicker((f) => f.locator('[role="row"]').filter({ hasText: SRC_FOLDER }).first()), {
    ...act('1-1-05', 1),
    hover: true,
    box: (_loc, r) => ({ x: r.x + 12, y: r.y + r.height / 2 - 15, width: 30, height: 30 }),
    perform: async (loc) => loc.locator('[role="checkbox"], [role="radio"], input[type="checkbox"], [class*="check"]').first().click({ force: true }),
    settleMs: 1500,
  });
  await s.click(inPicker((f) => f.getByRole('button', { name: '선택', exact: true })), { ...act('1-1-05', 2), settleMs: 3500 });

  s = step(rec, '1-1-06');
  await typed(s, page, composer, BUILD_PROMPT, {
    ...act('1-1-06', 0),
    match: 'normalized',
    paste: true,
    keysBefore: ['Shift+Enter'],
    settleMs: 1500,
  });

  s = step(rec, '1-1-07');
  await s.click(sendBtn, {
    ...act('1-1-07', 0),
    wait: { label: 'Cowork 가 폴더를 읽고 계획을 세우는 중…', afterMs: 3000, ms: 5000, until: () => sleep(20000) },
    settleMs: 2000,
  });
  if (live(s)) writeCtx({ startedAt: new Date().toISOString() });
}

/* ───────────── 대기 조건 ───────────── */
// 새 탭이 열리는 클릭: 클릭한 뒤 새 탭으로 갈아타서 이어 찍어요
const followNewTab = (rec, settleMs = 8000) => async (loc, page) => {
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
// --redo 로 이어 찍을 때 어느 탭에서 이어 가는지: 가장 마지막에 연 해당 주소 탭으로 맞춰요
const useTab = async (rec, pattern) => {
  const page = rec.page.context().pages().filter((p) => pattern.test(p.url())).at(-1);
  if (page && page !== rec.page) {
    rec.page = page;
    await page.bringToFront();
    rec.invalidate();
  }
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
const consentFrame = (p) => p.frames().find((f) => /connection\/consent/.test(f.url()));
const appFrame = (p) => p.frames().find((f) => /\?ms_runtimeSessionId=/.test(f.url()));
// Cowork 미리 보기(오른쪽 패널) 안의 앱
const previewFrame = (p) => p.frames().find((f) => /island\.powerapps\.com\/v1\/preview/.test(f.url()));
// 미리 보기 앱이 그려질 때까지: 개발 서버를 켜는 동안은 "Starting dev server" 가 보이고, 그다음 "불러오는 중"이 지나가요. month: 기대하는 기준월(6 = 6월)
const untilPreviewLoaded = async (page, month, ms = 240000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = previewFrame(page);
    const t = f ? (await f.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ') : '';
    if (/기준월/.test(t) && !/불러오는 중|Starting dev server|Something went wrong/.test(t) && new RegExp(`2027년 ${month}월 기준`).test(t)) {
      await sleep(3000);
      return;
    }
    await sleep(4000);
  }
  throw new Error('미리 보기 앱이 열리지 않았어요(시간 초과).');
};
// 앱이 그려진 탭(여러 개 열려 있을 수 있어요)으로 갈아타요
async function useAppTab(rec) {
  await sleep(2000);
  for (const p of rec.page.context().pages().filter((x) => /play\.managedapps\.cloud\.microsoft/.test(x.url()))) {
    const f = appFrame(p);
    const t = f ? await f.locator('body').innerText().catch(() => '') : '';
    if (/기준월/.test(t)) {
      if (p !== rec.page) {
        rec.page = p;
        rec.invalidate();
      }
      await p.bringToFront();
      return;
    }
  }
  throw new Error('앱이 열린 탭을 찾지 못했어요.');
}
const untilConsent = async (page, ms = 90000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await chooseAccount(page);
    const f = consentFrame(page);
    if (f && (await f.getByRole('button', { name: '허용', exact: true }).count().catch(() => 0))) {
      await sleep(1500);
      return;
    }
    await sleep(2500);
  }
  throw new Error('데이터 접근 허용 카드가 나타나지 않았어요(시간 초과).');
};
// 앱이 한 번 그려질 때까지(데이터가 보이든, 오류 문구가 보이든). needData: 데이터(손익 표)가 보일 때까지만
const untilAppLoaded = async (page, { needData = false, ms = 150000 } = {}) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = appFrame(page);
    const t = f ? await f.locator('body').innerText().catch(() => '') : '';
    if (/기준월/.test(t) && !/불러오는 중/.test(t) && (!needData || (!/Something went wrong/.test(t) && /손익|매출/.test(t)))) {
      await sleep(3000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('앱 화면이 열리지 않았어요(시간 초과).');
};
// 여러 영역을 모두 덮는 사각형(콘텐츠 좌표 [x,y,w,h]) + 여백
const unionRect = (rects, pad = 0) => {
  const x1 = Math.min(...rects.map((r) => r[0])) - pad;
  const y1 = Math.min(...rects.map((r) => r[1])) - pad;
  const x2 = Math.max(...rects.map((r) => r[0] + r[2])) + pad;
  const y2 = Math.max(...rects.map((r) => r[1] + r[3])) + pad;
  return [Math.max(0, x1), Math.max(0, y1), x2 - Math.max(0, x1), y2 - Math.max(0, y1)];
};
// Cowork 채팅 영역은 위쪽 가장자리를 mask-image 로 흐리게 해서 이음새마다 흐린 줄이 남아요 → 캡처하는 동안만 끄고, 떠 있는 단추를 숨겨요
const SCROLL_HIDE = ['button[aria-label="최신 항목으로 스크롤"]', '[aria-label="테이블 작업"]'];
async function cleanScrollArea(rec, step, target, opts = {}) {
  const noMask = await rec.page.addStyleTag({ content: '[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' });
  try {
    return await step.scrollArea(target, { hide: SCROLL_HIDE, overlap: 220, ...opts });
  } finally {
    await noMask.evaluate((el) => el.remove()).catch(() => {});
  }
}
const STOP = (p) => p.getByRole('button', { name: /중지|중단/ });
const approvalCount = (p) => p.getByText('승인 대기 중').count();
// 클릭이 남긴 말풍선이 결과 프레임에 찍히지 않게 마우스를 비켜 둬요
const park = async (p) => {
  await p.mouse.move(640, 330);
  await sleep(500);
};
// 방금 누른 승인 카드가 사라진 뒤, 다음 승인 카드가 뜨거나 Cowork 가 일을 마칠 때까지 기다려요
const untilNextStop = (timeoutMs = 45 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 30000 && (await approvalCount(page)) > 0) await sleep(1500);
  let ok = 0;
  while (Date.now() - t0 < timeoutMs) {
    const stop = (await approvalCount(page)) > 0 || (await STOP(page).count()) === 0;
    ok = stop ? ok + 1 : 0;
    if (ok >= 2) {
      await sleep(2500);
      return;
    }
    await sleep(5000);
  }
  throw new Error('Cowork 가 다음 승인 카드를 띄우지 않았어요(시간 초과).');
};

/* ───────────── B. 승인과 앱 게시 ───────────── */
async function partB(rec) {
  const page = rec.page;
  if (/cowork\/#\/task\//.test(page.url())) writeCtx({ taskUrl: page.url() });
  if (rec.redo && setup(rec, '1-1-08')) {
    const url = readCtx().taskUrl;
    if (!url) throw new Error('ctx.json 에 taskUrl 이 없어요.');
    if (page.url() !== url) await page.goto(url, { waitUntil: 'domcontentloaded' });
    await sleep(8000);
    rec.invalidate();
  }
  if (rec.redo) {
    await page.mouse.move(640, 330); // 직전 클릭이 남긴 말풍선(툴팁)이 프레임에 찍히지 않게 마우스를 비켜 둬요
    await sleep(600);
    rec.invalidate();
  }
  // 승인 카드의 단추를 누르고, 다음 승인 카드가 뜨거나 일이 끝날 때까지 건너뛰어요
  const approve = async (id, buttonRe, waitLabel) => {
    const st = step(rec, id);
    await st.click((p) => p.getByRole('button', { name: buttonRe }).first(), {
      ...act(id, 0),
      wait: { label: waitLabel, afterMs: 2500, ms: 4000, until: untilNextStop() },
      after: park,
      settleMs: 1500,
    });
    return st;
  };
  await approve('1-1-08', /^모두 만들기/, 'Cowork 가 폴더를 만드는 중…');
  await approve('1-1-09', /^모두 만들기/, 'Cowork 가 폴더를 만드는 중…');
  await approve('1-1-10', /^모두 만들기/, 'Cowork 가 처리 결과를 올릴 준비를 하는 중…');
  await approve('1-1-11', /^모두 업로드/, 'Cowork 가 결과 파일을 올리는 중…');
  await approve('1-1-12', /^모두 업로드/, 'Cowork 가 처리 스크립트를 올리는 중…');

  // 13: 미리 보기를 닫아 채팅을 넓게
  let s = step(rec, '1-1-13');
  await s.click((p) => p.getByRole('button', { name: '프리뷰 닫기' }).first(), { ...act('1-1-13', 0), after: park, settleMs: 2500 });

  // 14~17: 마지막 보고(긴 채팅)를 스크롤해서 읽어요
  const chat = (p) => p.locator('div[role="region"]').filter({ has: p.getByText("I've built and published") }).last();
  const heading = (p, re) => chat(p).getByRole('heading', { name: re }).first();
  const readStep = async (id, startTop, revealOf, extra = {}) => {
    const st = step(rec, id);
    if (live(st) && startTop !== null) {
      await chat(rec.page).evaluate((el, v) => (el.scrollTop = v), startTop);
      await sleep(1500);
      rec.invalidate();
    }
    const region = await cleanScrollArea(rec, st, chat);
    const rect = await revealOf(region, rec.page);
    await st.scroll(region, { ...act(id, 0), reveal: rect, settleMs: 1200, ...extra });
    return st;
  };
  await readStep('1-1-14', 0, async (region, p) => {
    const h = await region.contentRect(heading(p, /5월 손익 요약/));
    const t = await region.contentRect(chat(p).locator('table').first());
    return unionRect([h, t], 10);
  });
  await readStep('1-1-15', null, async (region, p) => {
    const h = await region.contentRect(heading(p, /시산표 대사 결과/));
    const b = await region.contentRect(chat(p).getByText('No unclassified postings.').first());
    return unionRect([h, b], 12);
  });
  await readStep('1-1-16', null, async (region, p) => {
    const h = await region.contentRect(heading(p, /분류 기준 요약/));
    const t = await region.contentRect(chat(p).locator('table').nth(1));
    return unionRect([h, t], 10);
  });
  await readStep('1-1-17', null, async (region, p) => {
    const n = await region.contentRect(chat(p).getByText('Next month:').first());
    const c = await region.contentRect(chat(p).getByText('사…적·전망 보고서').first());
    return unionRect([n, c], 14);
  });

  // 18: 앱 카드를 눌러 미리 보기를 다시 열어요
  s = step(rec, '1-1-18');
  const cardBox = async (loc, r) => {
    const b = await loc.evaluate((el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const x = n.getBoundingClientRect();
        if (x.width >= 220 && x.width <= 360 && x.height >= 60 && x.height <= 120) return { x: x.x, y: x.y, width: x.width, height: x.height };
      }
      return null;
    });
    return b ?? r;
  };
  await s.click((p) => chat(p).getByText('사…적·전망 보고서').first(), {
    ...act('1-1-18', 0),
    box: cardBox,
    perform: async (loc, p) => {
      const b = await loc.boundingBox();
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
    },
    after: park,
    settleMs: 6000,
  });

  // 19~20: 게시된 앱을 새 탭에서 열고 데이터 접근을 허용해요
  s = step(rec, '1-1-19');
  await s.click((p) => p.getByRole('button', { name: /브라우저에서 열기/ }).first(), {
    ...act('1-1-19', 0),
    perform: async (loc, p) => {
      await followNewTab(rec, 6000)(loc, p);
      writeCtx({ appUrl: rec.page.url() }); // 앱 고유 번호가 들어 있어서 레포에 두지 않아요
    },
    after: async (p) => {
      await chooseAccount(p);
      await untilConsent(p);
      await p.mouse.move(800, 900);
    },
    settleMs: 1500,
  });
  if (setup(rec, '1-1-20')) await useTab(rec, /play\.managedapps\.cloud\.microsoft/);

  s = step(rec, '1-1-20');
  await s.click((p) => consentFrame(p).getByRole('button', { name: '허용', exact: true }).first(), {
    ...act('1-1-20', 0),
    after: async (p) => {
      await untilAppLoaded(p);
      await p.mouse.move(800, 900);
    },
    settleMs: 2500,
  });

  // 21: 앱 탭에서 다시 시도
  if (setup(rec, '1-1-21')) {
    await useTab(rec, /play\.managedapps\.cloud\.microsoft/);
    await rec.page.mouse.move(800, 900);
    await sleep(600);
    rec.invalidate();
  }
  s = step(rec, '1-1-21');
  await s.click((p) => appFrame(p).getByRole('button', { name: '다시 시도' }).first(), { ...act('1-1-21', 0), after: park, settleMs: 9000 });

  // 22~23: Cowork 탭으로 돌아가 오류를 알리고 고쳐 달라고 해요
  if (setup(rec, '1-1-22')) {
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    await rec.page.mouse.move(640, 330);
    await sleep(800);
    rec.invalidate();
  }
  s = step(rec, '1-1-22');
  await typed(s, rec.page, composer, FIX_PROMPT, { ...act('1-1-22', 0), match: 'normalized', paste: true, settleMs: 1200 });
  s = step(rec, '1-1-23');
  await s.click(sendBtn, {
    ...act('1-1-23', 0),
    wait: { label: 'Cowork 가 원인을 찾아 고치는 중…', afterMs: 3000, ms: 5000, until: untilNextStop() },
    after: park,
    settleMs: 2000,
  });

  // 24: 고쳐진 앱을 새 탭에서 다시 열어요 (이번에는 허용을 다시 묻지 않아요)
  if (setup(rec, '1-1-24')) {
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    await rec.page.mouse.move(640, 330);
    await sleep(800);
    rec.invalidate();
  }
  s = step(rec, '1-1-24');
  await s.click((p) => p.getByRole('button', { name: /브라우저에서 열기/ }).first(), {
    ...act('1-1-24', 0),
    perform: async (loc, p) => {
      await followNewTab(rec, 6000)(loc, p);
      writeCtx({ appUrl: rec.page.url() });
    },
    after: async (p) => {
      await chooseAccount(p);
      await untilAppLoaded(p, { needData: true });
      await p.mouse.move(800, 960);
    },
    settleMs: 1500,
  });

  // 25~27: 앱 탭에서 연간 전망 탭과 기준월을 눌러 봐요
  if (setup(rec, '1-1-25')) {
    await useAppTab(rec);
    await rec.page.mouse.move(800, 990);
    await sleep(800);
    rec.invalidate();
  }
  s = step(rec, '1-1-25');
  await s.click((p) => appFrame(p).getByRole('tab', { name: /연간 전망/ }).first(), { ...act('1-1-25', 0), after: async (p) => { await p.mouse.move(800, 990); await sleep(2500); }, settleMs: 2000 });
  if (rec.redo && setup(rec, '1-1-26')) {
    // redo 준비(기록 없음): 앱이 열린 탭이 없으면 새 탭에서 앱을 열고 연간 전망 탭까지 눌러 둬요(1-1-25 를 누른 직후 화면)
    let ok = false;
    try {
      await useAppTab(rec);
      ok = true;
    } catch {}
    if (!ok) {
      const url = readCtx().appUrl;
      if (!url) throw new Error('ctx.json 에 appUrl 이 없어요.');
      const np = await rec.page.context().newPage();
      await np.goto(url, { waitUntil: 'domcontentloaded' });
      await chooseAccount(np);
      rec.page = np;
      await untilAppLoaded(np, { needData: true });
    }
    // 갱신 전 이야기와 맞게 기준월을 5월로 맞춘 뒤 연간 전망 탭을 눌러 둬요(앱은 열 때 가장 최근 월인 6월을 보여 줘요)
    const f5 = appFrame(rec.page);
    await f5.getByRole('combobox', { name: '기준월 선택' }).click();
    await sleep(800);
    await f5.getByRole('option', { name: '2027년 5월', exact: true }).first().click();
    await sleep(3500);
    await appFrame(rec.page).getByRole('tab', { name: /연간 전망/ }).first().click();
    await rec.page.mouse.move(800, 990);
    await sleep(3000);
    rec.invalidate();
  }
  s = step(rec, '1-1-26');
  await s.click((p) => p.getByRole('button', { name: '홈', exact: true }).first(), {
    ...act('1-1-26', 0),
    box: (_loc, r) => ({ x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 }),
    after: async (p) => {
      // 앱 홈은 처음 열 때 계정 선택 화면을 거칠 수 있어요: 앱 홈이 그려질 때까지 계정 선택을 넘기며 기다려요
      const home = p.getByText('조직에서 관리하는 앱입니다').first();
      for (let i = 0; i < 20 && !(await home.isVisible().catch(() => false)); i++) {
        await chooseAccount(p);
        await sleep(3000);
      }
      await home.waitFor({ state: 'visible', timeout: 60000 });
      await p.getByText('[KR10앱] 사업 실적·전망 보고서', { exact: true }).last().waitFor({ state: 'visible', timeout: 60000 });
      await p.mouse.move(800, 990);
      await sleep(3000);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-27');
  const appCardBox = async (loc, r) => {
    const b = await loc.evaluate((el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const x = n.getBoundingClientRect();
        if (x.width >= 450 && x.width <= 700 && x.height >= 80 && x.height <= 150) return { x: x.x, y: x.y, width: x.width, height: x.height };
      }
      return null;
    });
    return b ?? r;
  };
  await s.click((p) => p.getByText('[KR10앱] 사업 실적·전망 보고서', { exact: true }).last(), { ...act('1-1-27', 0), box: appCardBox, after: park, settleMs: 4000 });
}

// OneDrive 목록 줄 전체: role=row 는 크기가 0 이라서(display: contents) 줄의 첫 칸(rowheader)의 위치·높이와 목록(grid)의 너비로 재요
const rowBoxWide = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    const head = el.closest('[role="rowheader"]');
    const grid = el.closest('[role="grid"]');
    if (!head || !grid) return null;
    const h = head.getBoundingClientRect();
    const g = grid.getBoundingClientRect();
    return { x: g.x, y: h.y, width: g.width, height: h.height };
  });
  return r ?? rect;
};
// 목록(스크롤 요소)을 맨 아래로 내려요
const scrollListToBottom = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('div')) {
      const cs = getComputedStyle(el);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40 && el.querySelector('[role="grid"]')) el.scrollTop = el.scrollHeight;
    }
  });

// Edge 가 직접 그리는 업로드 확인 말풍선("이 사이트에 N개 파일을 업로드하시겠습니까?")은 웹 페이지 밖이라서 화면(OS) 캡처로 찍고,
// UI Automation 으로 "업로드" 단추를 찾아 실제 마우스로 눌러요. 눌러서 올라간 6월 폴더가 목록에 보일 때까지 기다린 뒤 다음 프레임을 저장해요.
async function confirmUploadPrompt(rec, s) {
  const region = rec.region;
  if (!region) throw new Error('rec.region 이 없어요.');
  let btn = null;
  for (let i = 0; i < 40 && !btn; i++) {
    const found = await win('find-buttons', { hwnd: region.top.hwnd, name: '업로드' });
    btn = (found ?? []).find((f) => f.rect && f.rect.y >= region.y - 20 && f.rect.y < region.y + 500 && f.rect.w < 200);
    if (!btn) await sleep(500);
  }
  if (!btn) throw new Error('업로드 확인 말풍선이 나타나지 않았어요.');
  await sleep(700);
  const name = rec.nextName();
  const file = join(rec.sectionDir, `${name}.png`);
  await win('capture', { x: region.x, y: region.y, w: region.w, h: region.h, out: file });
  const r = btn.rect;
  const box = rec.boxOf({ x: r.x - region.x, y: r.y - region.y, width: r.w, height: r.h });
  const a = act('1-1-30', 2);
  rec.pending = null;
  s._push({ kind: 'click', img: `shots/${name}.png`, box, label: a.label, hint: a.hint });
  await win('mouse', { x: r.x + Math.round(r.w / 2), y: r.y + Math.round(r.h / 2), click: true });
  await sleep(1500);
  await rec.page.mouse.move(700, 990);
  await rec.page.getByText('202706', { exact: true }).first().waitFor({ state: 'visible', timeout: 180000 });
  await sleep(12000);
  rec.pending = await rec.frame();
}

/* ───────────── C. 다음 달 폴더 올리기 (OneDrive, 실제 폴더 선택 창) ───────────── */
async function partC(rec) {
  if (rec.redo && setup(rec, '1-1-28')) {
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    // 미리 보기가 열려 있으면 닫아서 오른쪽에 "작업 영역"(참조 칸)이 보이게
    const close = rec.page.getByRole('button', { name: '프리뷰 닫기' });
    if (await close.count()) {
      await close.first().click();
      await sleep(2500);
    }
    await rec.page.mouse.move(640, 330);
    await sleep(800);
    rec.invalidate();
  }
  const chipLink = (p) => p.locator('li a').filter({ hasText: SRC_FOLDER }).first();
  let s = step(rec, '1-1-28');
  await s.click(chipLink, {
    ...act('1-1-28', 0),
    perform: async (loc, p) => {
      await followNewTab(rec, 6000)(loc, p);
      writeCtx({ driveUrl: rec.page.url() }); // 주소에 계정 경로가 들어 있어서 레포에 두지 않아요
    },
    after: async (p) => {
      await chooseAccount(p);
      await p.getByText('202705', { exact: true }).first().waitFor({ state: 'visible', timeout: 90000 });
      await sleep(3000);
      await p.mouse.move(700, 990);
    },
    settleMs: 1500,
  });

  if (rec.redo && setup(rec, '1-1-29')) await useTab(rec, /sharepoint\.com\/my/);
  s = step(rec, '1-1-29');
  await s.click((p) => p.getByRole('button', { name: '만들기 또는 업로드' }).first(), { ...act('1-1-29', 0), settleMs: 1800 });

  s = step(rec, '1-1-30');
  if (rec.redo && setup(rec, '1-1-30')) {
    // redo 준비: 업로드 메뉴를 열어 둬요(기록 없음)
    await useTab(rec, /sharepoint\.com\/my/);
    await rec.page.keyboard.press('Escape');
    await rec.page.getByRole('button', { name: '만들기 또는 업로드' }).first().click();
    await sleep(1800);
    rec.invalidate();
  }
  await s.pick({
    kind: 'folder',
    trigger: (p) => p.getByRole('menuitem', { name: '폴더 업로드', exact: true }).first(),
    triggerLabel: act('1-1-30', 0).label,
    triggerHint: act('1-1-30', 0).hint,
    dir: sampleDir('KR10앱'),
    name: '202706',
    label: act('1-1-30', 1).label,
    hint: act('1-1-30', 1).hint,
    targetText: '핸즈온샘플\\KR10앱\\202706',
    settleMs: 1200,
  });
  if (live(s)) await confirmUploadPrompt(rec, s);

  s = step(rec, '1-1-31');
  const junRow = (p) => p.locator('[role="row"]').filter({ hasText: '202706' }).first();
  if (setup(rec, '1-1-31')) {
    await useTab(rec, /sharepoint\.com\/my/);
    // 업로드가 끝나 6월 폴더가 "19개 항목"으로 보이고 진행 말풍선이 사라질 때까지 기다려요(필요하면 새로고침)
    for (let i = 0; i < 30; i++) {
      const t = (await junRow(rec.page).innerText().catch(() => '')).replace(/\s+/g, ' ');
      if (/19개 항목/.test(t)) break;
      if (i === 12) await rec.page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(5000);
    }
    await junRow(rec.page).scrollIntoViewIfNeeded().catch(() => {});
    await scrollListToBottom(rec.page);
    await rec.page.mouse.move(900, 600);
    await sleep(800);
    await scrollListToBottom(rec.page);
    await rec.page.mouse.move(700, 990);
    await sleep(2500);
    rec.invalidate();
  }
  await s.click((p) => junRow(p).getByText('202706', { exact: true }).first(), { ...act('1-1-31', 0), box: rowBoxWide, settleMs: 4000 });
}

/* ───────────── D. Cowork 작업으로 돌아가 6월 갱신 요청 ───────────── */
// redo 준비(기록 없음): OneDrive 탭이 없으면 같은 탭에서 원천 폴더를 열고 202706 폴더 안으로 들어가요(1-1-31 을 누른 직후 화면)
async function openJuneFolder(rec) {
  let drive = rec.page.context().pages().find((p) => /sharepoint\.com\/my/.test(p.url()));
  if (!drive) {
    const url = readCtx().driveUrl;
    if (!url) throw new Error('ctx.json 에 driveUrl 이 없어요.');
    await rec.page.goto(url, { waitUntil: 'domcontentloaded' });
    drive = rec.page;
    await chooseAccount(drive);
    await drive.locator('[role="row"]').filter({ hasText: '202706' }).first().waitFor({ state: 'visible', timeout: 90000 });
    await sleep(2500);
  }
  if (rec.page !== drive) {
    rec.page = drive;
    await drive.bringToFront();
  }
  if (!(await drive.getByText(/GL_LineItems_KR10_202706/).count())) {
    await drive.locator('[role="row"]').filter({ hasText: '202706' }).first().getByText('202706', { exact: true }).first().click();
    await drive.getByText(/GL_LineItems_KR10_202706/).first().waitFor({ state: 'visible', timeout: 60000 });
  }
  await drive.keyboard.press('Escape');
  await drive.mouse.move(900, 990);
  await sleep(3500);
  rec.invalidate();
}

async function partD(rec) {
  let s;
  if (rec.redo && setup(rec, '1-1-32')) await openJuneFolder(rec);
  s = step(rec, '1-1-32');
  await s.click((p) => p.getByRole('button', { name: /앱 시작 관리자/ }).first(), { ...act('1-1-32', 0), settleMs: 2000 });

  s = step(rec, '1-1-33');
  await s.click((p) => p.getByText('Copilot', { exact: true }).last(), {
    ...act('1-1-33', 0),
    box: (_loc, r) => ({ x: r.x - 26, y: r.y - 48, width: 90, height: 80 }),
    perform: async (loc, p) => followNewTab(rec, 9000)(loc, p),
    settleMs: 2000,
  });

  if (rec.redo && setup(rec, '1-1-34')) {
    await rec.page.goto('https://copilot.cloud.microsoft/home', { waitUntil: 'domcontentloaded' });
    await sleep(8000);
    rec.invalidate();
  }
  s = step(rec, '1-1-34');
  await s.click((p) => nav(p).getByRole('link', { name: /SAP 월마감 기반/ }).first(), { ...act('1-1-34', 0), after: park, settleMs: 7000 });

  // 35~36: 같은 작업에서 6월 갱신을 요청해요
  s = step(rec, '1-1-35');
  await typed(s, rec.page, composer, UPDATE_PROMPT, { ...act('1-1-35', 0), match: 'normalized', paste: true, settleMs: 1500 });
  s = step(rec, '1-1-36');
  await s.click(sendBtn, {
    ...act('1-1-36', 0),
    wait: { label: 'Cowork 가 6월 파일을 처리하는 중…', afterMs: 3000, ms: 5000, until: untilNextStop() },
    after: park,
    settleMs: 2000,
  });

  // 37~: 승인 카드를 차례로 승인해요 (카드의 이름·종류는 Cowork 가 정해서 실행마다 조금 달라질 수 있어요)
  const approveD = async (id, buttonRe, waitLabel) => {
    const st = step(rec, id);
    await st.click((p) => p.getByRole('button', { name: buttonRe }).first(), {
      ...act(id, 0),
      wait: { label: waitLabel, afterMs: 2500, ms: 4000, until: untilNextStop() },
      after: park,
      settleMs: 1500,
    });
    return st;
  };
  if (rec.redo && setup(rec, '1-1-37')) {
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    await park(rec.page);
    rec.invalidate();
  }
  await approveD('1-1-37', /^모두 업로드/, 'Cowork 가 6월 결과 파일을 올리는 중…');
  await approveD('1-1-38', /^업로드/, 'Cowork 가 월 목록을 갱신하는 중…');

  // 39~41: 갱신 결과 보고(긴 채팅)를 스크롤해서 읽어요. 채팅이 6000px 를 넘어서 뒤쪽 구간(range)만 이어 붙여요
  const chatJ = (p) => p.locator('div[role="region"]').filter({ has: p.getByText("I've updated the reports to the June 2027 close") }).last();
  const absTopOf = (p, src) =>
    chatJ(p).evaluate((region, s2) => {
      const rr = region.getBoundingClientRect();
      const w = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
      const rx = new RegExp(s2);
      let n;
      let hit = null;
      while ((n = w.nextNode())) if (rx.test(n.textContent)) hit = n;
      if (!hit) return null;
      return Math.round(hit.parentElement.getBoundingClientRect().top - rr.top + region.scrollTop);
    }, src);
  if (rec.redo && setup(rec, '1-1-39')) {
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    const close = rec.page.getByRole('button', { name: '프리뷰 닫기' });
    if (await close.count()) {
      await close.first().click();
      await sleep(2500);
    }
    await park(rec.page);
    rec.invalidate();
  }
  const readJ = async (id, revealOf) => {
    const st = step(rec, id);
    let opts = {};
    if (live(st)) {
      // 채팅은 아래로 내릴 때 지연 로딩으로 높이가 조금 자라요: 끝까지 내려 높이가 안정된 뒤에 범위를 정해요
      let sh = 0;
      for (let i = 0; i < 6; i++) {
        const now = await chatJ(rec.page).evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          return el.scrollHeight;
        });
        await sleep(1200);
        if (now === sh) break;
        sh = now;
      }
      const anchor = await absTopOf(rec.page, "I've updated the reports to the June 2027 close");
      opts = { range: [Math.max(0, (anchor ?? sh - 1700) - 800), sh] };
    }
    const region = await cleanScrollArea(rec, st, chatJ, opts);
    const rect = await revealOf(region, rec.page);
    await st.scroll(region, { ...act(id, 0), reveal: rect, settleMs: 1200 });
    return st;
  };
  await readJ('1-1-39', async (region, p) => {
    const a = await region.contentRect(chatJ(p).getByText("I've updated the reports to the June 2027 close").first());
    const b = await region.contentRect(chatJ(p).getByText(/Press 새로고침 in the app/).first());
    return unionRect([a, b], 10);
  });
  await readJ('1-1-40', async (region, p) => {
    const a = await region.contentRect(chatJ(p).getByText('June core figures (억원)').first());
    const b = await region.contentRect(chatJ(p).getByText(/49 of 49 accounts match/).first());
    return unionRect([a, b], 12);
  });
  await readJ('1-1-41', async (region, p) => {
    const a = await region.contentRect(chatJ(p).getByText('June actual vs. the May-based forecast (억원)').first());
    const b = await region.contentRect(chatJ(p).getByText(/Should I change either of these/).last());
    return unionRect([a, b], 10);
  });

  // 42~46: 갱신된 앱을 열고 기준월 목록과 새로고침을 눌러 봐요 (앱 코드는 그대로예요)
  const outputItem = (p) => p.getByText('[KR10앱] 사업 실적·전망 보고서', { exact: true }).last();
  const outputRowBox = async (loc, r) => {
    const b = await loc.evaluate((el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const x = n.getBoundingClientRect();
        if (x.width >= 250 && x.width <= 340 && x.height >= 36 && x.height <= 80) return { x: x.x, y: x.y, width: x.width, height: x.height };
      }
      return null;
    });
    return b ?? r;
  };
  if (rec.redo && setup(rec, '1-1-42')) {
    // redo 준비(기록 없음): 열려 있는 미리 보기를 닫아 오른쪽에 "작업 영역"(출력 목록)이 보이게 해요
    await useTab(rec, /copilot\.cloud\.microsoft\/cowork/);
    await rec.page.bringToFront();
    const closeBtn = rec.page.getByRole('button', { name: '프리뷰 닫기' });
    if (await closeBtn.count()) {
      await closeBtn.first().click();
      await sleep(2500);
    }
    await park(rec.page);
    rec.invalidate();
  }
  s = step(rec, '1-1-42');
  await s.click(outputItem, {
    ...act('1-1-42', 0),
    box: outputRowBox,
    wait: { label: '앱을 여는 중…', afterMs: 1500, ms: 3500, until: (p) => untilPreviewLoaded(p, 6) },
    after: park,
    settleMs: 2500,
  });
  s = step(rec, '1-1-43');
  await s.click((p) => previewFrame(p).getByRole('combobox', { name: '기준월 선택' }).first(), { ...act('1-1-43', 0), settleMs: 1500 });
  s = step(rec, '1-1-44');
  await s.click((p) => previewFrame(p).getByRole('option', { name: '2027년 5월', exact: true }).first(), {
    ...act('1-1-44', 0),
    after: async (p) => {
      await park(p);
      await sleep(3500);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-45');
  await s.click((p) => previewFrame(p).getByRole('button', { name: /새로고침/ }).first(), {
    ...act('1-1-45', 0),
    after: async (p) => {
      await park(p);
      await untilPreviewLoaded(p, 6);
    },
    settleMs: 2500,
  });
  s = step(rec, '1-1-46');
  await s.click((p) => previewFrame(p).getByRole('tab', { name: /연간 전망/ }).first(), { ...act('1-1-46', 0), settleMs: 1500 });
}

/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: 'SAP 월 마감 파일로 보고서 앱 만들기',
      summary: 'SAP 월 마감 폴더를 Cowork 에 붙여 보고서 앱을 만들고, 다음 달 폴더만 올려 앱 코드를 바꾸지 않고 데이터만 갱신해요.',
      estMinutes: 10,
    });
    rec.privacyExtra = PRIVACY;
    rec.beforeFrame = async () => {
      const p = rec.page;
      if (/login\.microsoftonline\.com/.test(p.url())) return;
      const txt = await p.locator('body').innerText({ timeout: 4000 }).catch(() => '');
      if (corpRe().test(txt)) throw new Error('조직 계정 이름이 화면에 보여요. 캡처를 멈춰요.');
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


