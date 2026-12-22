// 챌린지 11 — "Copilot 과 Planner 로 한 주 운영하기 ② 수·목·금" 캡처 스크립트
//   node capture.mjs run ch-planner-workweek-2 [--resume | --redo 1-1-05..1-1-08]
//   node capture.mjs finalize ch-planner-workweek-2
// 병렬 캡처라서 전용 프로필/포트: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch10  HOL_CDP_PORT=9558
// 시나리오는 모두 가상이에요(다온테크의 모바일 앱 "마이다온" 출시). 챌린지 ① 과 같은 테넌트 준비(Planner 계획 "마이다온 앱 출시 계획", 문서 3개)에 더해:
//  - "출시 커뮤니케이션 전략 만들기" 작업에 메모와 첨부 문서 2개, 계획을 기존 팀(Operations Department)과 공유(파일 첨부용)
// 환경 값(조직 계정 이름 정규식)은 레포에 두지 않고 out/ch-planner-workweek/ctx.json 의 corpPattern 에 둬요(① 과 같이 씀).
// 파트로 나눠 찍을 수 있어요: HOL_PW_PARTS=W(수요일) T(목요일 ① 작업 넘기기) U(② 일정·확인) F(금요일 ① 보고서) G(② 대시보드·게시)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-planner-workweek-2';
const CTX_FILE = join(OUT_DIR, 'ch-planner-workweek', 'ctx.json');
const OWN_CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
const readOwnCtx = () => (existsSync(OWN_CTX_FILE) ? JSON.parse(readFileSync(OWN_CTX_FILE, 'utf8')) : {});
const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(OWN_CTX_FILE, JSON.stringify({ ...readOwnCtx(), ...patch }, null, 2), 'utf8');
};

// ---- 입력 문구(복사 블록 = 실제 입력값). 데모와 같은 순서·같은 뜻의 한국어예요 ----
const AGENT_HOME = 'https://copilot.cloud.microsoft/agents/project%20manager';
const HELP_PROMPT = '내가 맡은 Planner 작업 중에서 Cowork 가 도와줄 수 있는 게 어떤 건지 알려 주세요.';
const HANDOFF_PROMPT = '"출시 커뮤니케이션 전략 만들기" 작업을 끝내 주세요. 작업에 연결된 출시 브리프와 베타 설문 결과를 바탕으로 PowerPoint 발표 자료를 만들고, 완성되면 작업에 첨부한 다음 작업을 완료로 표시해 주세요.';
const MEETING_PROMPT = '이 발표 자료를 검토하는 30분짜리 회의를 내일 오전에 잡아 주세요. 참석자는 Lisa Taylor, Hadar Caspit, Omar Bennett이고, 회의 설명에 발표 자료 링크를 넣어 주세요.';
const REPORT_PROMPT = '마이다온 앱 출시 계획의 상태 보고서를 경영진 점검 회의에 쓸 수 있게 작성해 주세요.';
const SHORT_PROMPT = '경영진용으로 더 짧게 줄여 주세요. 위험을 맨 앞에 두고, 경영진 요약은 빼고, 차트는 그대로 유지해 주세요.';
const DASH_PROMPT = '마이다온 앱 출시 계획의 이번 주 진행 상황과 다음 주 할 일을 한눈에 볼 수 있는 간단한 HTML 대시보드를 만들어 주세요. 지연된 작업, 위험, 담당자별 작업이 보이면 좋겠어요.';
const POST_PROMPT = '이 대시보드 요약을 Operations Department 팀의 General 채널에 올려 주세요. 그리고 매주 금요일 오후 4시에 대시보드를 새로 만들어 같은 채널에 올려 주세요.';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot 과 Planner 로 한 주 운영하기 ② 수·목·금',
    subtitle: '수요일에는 놓친 일을 찾고, 목요일에는 Cowork(일을 통째로 맡기는 Copilot 기능)에게 발표 자료를 맡기고, 금요일에는 보고서와 현황판을 만들어 공유해요',
    thumbnailFromStep: '1-1-03',
    points: 150,
    estMinutes: 10,
    order: 11,
    category: 'copilot-cowork',
    tags: ['Planner', 'Planner Agent', 'Cowork', '작업 따라잡기', '보고서'],
    summary: '수요일: 놓친 일을 초안으로 받아요. 목요일: Cowork 에게 발표 자료와 회의를 맡겨요. 금요일: 상태 보고서와 팀 현황판(대시보드)을 만들어 공유해요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(다온테크, 모바일 앱 "마이다온" 출시)와 입력 문구는 모두 가상이에요. 챌린지 ① 에서 만든 Planner 계획 "마이다온 앱 출시 계획"(작업 약 30개)과 한국어 문서·메일을 데모 테넌트에 직접 만들어 둔 뒤 그 위에서 실제로 실행한 화면이에요.',
          'AI 가 만드는 답변(작업 초안, 보고서, 대시보드 등)은 실행할 때마다 문장과 숫자가 달라요. 안내 글은 그 문장에 기대지 않고 쓰였어요.',
          '메일과 회의 초대는 테넌트 안의 가상 사용자에게만 보내요. 참고 데모와 다른 점은 최종 보고서에 정리했어요(이 환경에는 Teams 알림이 없어서 Planner Agent 홈에서 시작해요 등).',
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

const PARTS = (process.env.HOL_PW_PARTS ?? 'WTUFG').toUpperCase();
const STOP_BEFORE = process.env.HOL_PW_STOP_BEFORE ?? ''; // 이 스텝 id 를 만들자마자 멈춰요(그 스텝은 --resume 으로 이어 찍어요)
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);
const needNav = (rec, firstId, part) => (rec.redo ? rec.redo.from === firstId : rec.resuming ? !rec.completed.has(firstId) : !PARTS.slice(0, PARTS.indexOf(part)).length);

// ---- 설명 팝업: 처음 보는 사람 기준. 한 줄 뜻풀이(lead) → 무슨 일을 해 줘요 → 어디서 열어요 → 지금은 뭘 해요 ----
const card = (icon, title, text) => ({ icon, title, text });
const popup = (title, lead, items) => ({ title, lead, blocks: [{ t: 'cards', items }], confirmLabel: '알겠어요' });

const POPUP_PLUGINS = popup('플러그 인 화면은 뭐예요?', '플러그 인 화면은 Copilot 에 붙여 쓰는 도우미와 추가 기능을 한곳에 모아 둔 화면이에요.', [
  card('layers', '무엇이 모여 있어요?', '에이전트(정해진 일을 대신 해 주는 도우미)와 다른 서비스와의 연결이 있어요.'),
  card('cursor', '어디서 열어요?', 'Copilot 왼쪽 메뉴의 "플러그 인"을 눌러요.'),
  card('arrow-right', '지금은 뭘 해요?', '"추가됨" 줄에서 Planner Agent(Planner 일을 대신 해 주는 도우미)를 찾을 거예요.'),
]);
const POPUP_CATCHUP = popup('작업 따라잡기는 뭐예요?', '작업 따라잡기는 할 일 목록에 오르지 못하고 지나간 일을 찾아 주는 기능이에요.', [
  card('info', 'Planner Agent 는 뭐예요?', 'Copilot 안에서 Planner(할 일을 카드로 모아 보는 Microsoft 앱)의 일을 대신 해 주는 도우미예요.'),
  card('sparkle', '무슨 일을 해 줘요?', '지난 2주의 메일·채팅·회의를 읽고, 내게 온 부탁이나 내가 한 약속을 작업 초안으로 보여 줘요.'),
  card('cursor', '어디서 봐요?', 'Planner Agent 첫 화면의 "작업 따라잡기" 카드예요. "먼저 시도"는 지금 한 번 써 보기예요.'),
  card('arrow-right', '"예약"은 뭐예요?', '정해 둔 때마다 이 기능이 저절로 실행되게 맞춰 두는 단추예요. 먼저 "먼저 시도"를 눌러 볼 거예요.'),
]);
const POPUP_DRAFTS = popup('작업 초안 카드는 뭐예요?', '작업 초안은 Copilot 이 "내 일 같다"고 골라 온 후보예요. 아직 저장된 것이 아니에요.', [
  card('file', '카드에는 뭐가 있어요?', '작업 이름, 마감일, 근거를 적은 "AI notes", 원본 메일로 가는 "More in Outlook" 링크가 있어요.'),
  card('info', 'Outlook 은 뭐예요?', 'Outlook 은 회사 메일과 일정을 쓰는 Microsoft 앱이에요. 링크를 누르면 원본 메일을 볼 수 있어요.'),
  card('check-circle', '저장은 누가 해요?', '내가 필요한 것만 남기고 "작업 저장"을 눌러야 저장돼요. 누르기 전에는 아무것도 바뀌지 않아요.'),
]);
const POPUP_PRIVATE = popup('비공개 작업은 뭐예요?', '비공개 작업(Private Tasks)은 어느 계획에도 넣지 않은, 나만의 작업 목록이에요.', [
  card('lock', '무엇이 들어 있어요?', '방금 "작업 저장"으로 남긴 초안이 내 작업 카드로 들어가요.'),
  card('cursor', '어디서 봐요?', 'Planner 앱 왼쪽의 "내 작업"에서 "비공개 작업"을 열어요.'),
  card('arrow-right', '지금은 뭘 해요?', 'Copilot 화면에서 저장됐다는 안내를 확인해요.'),
]);
const POPUP_SCHEDULE = {
  title: '예약은 뭐예요?',
  lead: '예약은 정해 둔 때마다 이 기능이 저절로 실행되게 맞춰 두는 일이에요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'clock', title: '때 정하기', text: '"빈도"(얼마나 자주)와 시간을 골라요.' },
        { icon: 'check-circle', title: '예약 누르기', text: '설정이 저장돼요.' },
        { icon: 'refresh', title: '자동 실행', text: '정한 때마다 놓친 일을 찾아 줘요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};
const POPUP_COWORK = popup('Cowork 는 뭐예요?', 'Cowork 는 일을 통째로 맡기면 단계를 밟아 결과물까지 만들어 주는 Copilot 기능이에요.', [
  card('sparkle', '무슨 일을 해 줘요?', '채팅은 질문에 답해 주고, Cowork 는 맡긴 일을 진행해서 발표 자료 같은 결과물을 만들어 줘요.'),
  card('shield', '내가 통제할 수 있어요?', '내용을 바꾸는 단계마다 먼저 승인을 물어요. 승인하기 전에는 바뀌지 않아요.'),
  card('cursor', '어디서 열어요?', 'Copilot 왼쪽 메뉴의 "새로 만들기"에서 시작해요. 여기 "플러그 인" 화면에도 Cowork 탭이 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '여기는 Cowork 에 붙일 기능 목록이에요. 그중 Planner Plugin 이 있는지 볼 거예요.'),
]);
const POPUP_PLUGIN = popup('Planner Plugin 은 뭐예요?', 'Planner Plugin 은 Cowork 가 Planner 의 계획과 작업을 읽고 다룰 수 있게 이어 주는 연결 기능이에요.', [
  card('link', '없으면 어떻게 돼요?', 'Cowork 가 Planner 의 일을 읽거나 고칠 수 없어요. 연결돼 있어야 Planner 일을 맡길 수 있어요.'),
  card('cursor', '어디서 봐요?', '플러그 인 화면의 "추가됨" 줄에 카드로 있어요. 눌러 보면 연결 상태가 나와요.'),
  card('arrow-right', '지금은 뭘 해요?', '"연결됨"으로 나오는지 확인해요. 이 연습 환경에는 미리 연결돼 있어요.'),
]);
const POPUP_WORKSPACE = popup('"작업 영역"은 뭐예요?', '작업 영역은 Cowork 가 일하면서 쓴 기능, 만든 파일, 읽은 자료를 보여 주는 오른쪽 창이에요.', [
  card('panel-right', '무엇이 쌓여요?', '"플러그인"에는 쓰는 기능, "출력"에는 만든 파일, "참조"에는 참고한 자료가 나와요.'),
  card('cursor', '어디서 봐요?', 'Cowork 대화 화면의 오른쪽에 나와요. 지금은 "플러그인"에 Planner Plugin 이 보여요.'),
  card('arrow-right', '지금은 뭘 해요?', 'Cowork 의 첫 답을 읽어요. 내 작업 중 무엇을 맡길 수 있는지 알려 줘요.'),
]);
const POPUP_APPROVAL = popup('승인 카드는 뭐예요?', '승인 카드는 Cowork 가 Planner 를 바꾸기 전에 "이렇게 해도 될까요?"라고 허락을 구하는 카드예요.', [
  card('shield', '왜 물어봐요?', 'Planner 에 작업을 만들거나 완료로 바꾸면 실제 내용이 바뀌어요. 그래서 먼저 내 허락을 받아요.'),
  card('file', '카드에는 뭐가 있어요?', 'Cowork 가 쓰려는 기능의 이름(예: PlannerCreate)과 "승인" 단추가 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '카드를 읽고 "승인"을 눌러요. 누르기 전에는 아무것도 바뀌지 않아요.'),
]);
const POPUP_PPT = popup('발표 자료 창은 뭐예요?', 'Cowork 가 만든 발표 자료(슬라이드)가 오른쪽에 미리 보기로 열린 창이에요.', [
  card('file', 'PowerPoint 는 뭐예요?', 'PowerPoint 는 발표 자료를 만드는 Microsoft 앱이에요. 이 자료도 PowerPoint 파일이에요.'),
  card('cursor', '어디서 열어요?', '답변 맨 아래의 발표 자료 카드를 눌러요. 창 위쪽 "PowerPoint에서 열기"로 앱에서도 열 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '자료가 요청대로 만들어졌는지 훑어봐요.'),
]);
const POPUP_CALENDAR = popup('일정 카드는 뭐예요?', '일정 카드는 Cowork 가 찾은 회의를 초대를 보내기 전에 미리 보여 주는 카드예요.', [
  card('clock', '카드에는 뭐가 있어요?', '회의 제목, 시간, 장소, 참석자, 회의 설명(발표 자료 링크 포함)이 있어요.'),
  card('info', 'Outlook 은 뭐예요?', 'Outlook 은 회사 메일과 일정을 쓰는 Microsoft 앱이에요. 이 회의도 Outlook 일정이 돼요.'),
  card('check-circle', '초대는 언제 나가요?', '"보내기"를 눌러야 참석자에게 초대가 나가요. 누르기 전에는 나가지 않아요.'),
]);
const POPUP_AGENT_AGAIN = popup('다시 Planner Agent 예요', 'Planner Agent 는 수요일에 쓴 계획 도우미예요. 오늘은 계획의 현황을 보고서로 써 달라고 해요.', [
  card('info', '"포커스 지정"은 뭐예요?', '어느 계획 이야기인지 알려 주는 칸이에요. 계획을 고르면 그 계획의 작업만 읽어요.'),
  card('arrow-right', '지금은 뭘 해요?', '보고서를 쓸 계획을 고른 뒤, 경영진 점검 회의에 쓸 상태 보고서를 부탁할 거예요.'),
]);
const POPUP_REPORT = popup('상태 보고서는 뭐예요?', '상태 보고서는 계획의 작업을 하나하나 읽고, 지금 어디까지 왔는지 정리한 글이에요.', [
  card('file', '어떻게 만들어요?', 'Planner Agent 가 계획의 실제 작업(마감일·진행 상태)을 읽어서 써요. 내가 열어 볼 필요가 없어요.'),
  card('alert', '"Frontier 미리 보기"는요?', '답변 위에 보이는 이 표시는 아직 시험 중인 기능이라는 뜻이에요.'),
  card('shield', '그대로 믿어도 돼요?', 'AI 가 만든 내용은 부정확할 수 있어요. 중요한 숫자는 Planner 에서 한 번 더 확인해요.'),
]);
const POPUP_PAGES = popup('Pages 는 뭐예요?', 'Pages 는 Copilot 의 답을 문서처럼 고쳐 쓰고 링크로 나눌 수 있게 열어 주는 페이지예요.', [
  card('file', '무엇을 할 수 있어요?', '보고서를 문서처럼 직접 고치고, 링크로 다른 사람과 같은 페이지를 볼 수 있어요.'),
  card('cursor', '어디서 열어요?', '답변 아래 "옵션 더 보기" 메뉴에서 "Pages에서 편집"을 눌러요.'),
  card('arrow-right', '지금은 뭘 해요?', '보고서가 오른쪽 페이지로 열렸어요. 공유 링크를 만들어 볼 거예요.'),
]);
const POPUP_DASHBOARD = popup('대시보드는 뭐예요?', '대시보드는 진행 상황을 숫자와 표로 한 화면에 모아 보여 주는 현황판이에요.', [
  card('code', 'HTML 파일은 뭐예요?', 'HTML 은 웹 브라우저로 여는 웹 페이지 파일이에요. Cowork 가 이 파일로 현황판을 만들었어요.'),
  card('cursor', '어디서 봐요?', '답변 아래의 파일 카드를 누르거나, 오른쪽 작업 영역의 "출력"에서 열어요.'),
  card('layers', '무엇이 보여요?', '전체 작업 수, 완료·지연 개수, 지연된 작업 표, 이번 주 진행과 다음 주 할 일이 나와요.'),
  card('arrow-right', '지금은 뭘 해요?', '숫자와 표가 보이는지 확인해요. 이 화면은 만든 날의 모습이에요.'),
]);
const POPUP_TEAMS = popup('게시글 초안 카드는 뭐예요?', '이 카드는 Teams 채널에 올릴 글을 올리기 전에 미리 보여 줘요. Teams 는 회사 사람들이 채팅·회의를 하는 앱이에요.', [
  card('users', '채널은 뭐예요?', '채널은 Teams 안에서 팀원이 함께 글을 올리고 읽는 공용 대화방이에요. 여기서는 #General 이에요.'),
  card('file', '카드에는 뭐가 있어요?', '글을 올릴 팀과 채널, 제목, 본문이 있어요. 본문은 올리기 전에 고칠 수 있어요.'),
  card('check-circle', '언제 올라가요?', '"보내기"를 눌러야 올라가요. 누르기 전에는 팀원에게 아무것도 보이지 않아요.'),
]);
const POPUP_RECURRING = popup('되풀이 작업은 뭐예요?', '되풀이 작업은 정한 때마다 같은 일을 저절로 반복해 주는 설정이에요.', [
  card('refresh', '카드에는 뭐가 있어요?', '작업 이름, 반복 주기(주간·금요일·오후 4:00), 쓸 기능, 설명이 있어요.'),
  card('cursor', '어디서 관리해요?', 'Copilot 왼쪽 메뉴의 "자동화"에서 만들어 둔 예약 작업을 볼 수 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '이름과 주기를 확인하고 "다음"을 눌러요.'),
]);
const POPUP_PERMISSION = popup('권한 검토 카드는 뭐예요?', '권한은 이 작업이 대신 해도 되는 일의 범위예요. 이 카드는 그 범위를 미리 보여 줘요.', [
  card('shield', '왜 물어봐요?', '내가 자리에 없을 때도 돌아가는 작업이라서, 허용할 범위를 먼저 확인받아요.'),
  card('file', '카드에는 뭐가 있어요?', '허용되는 일(여기서는 팀 채널에 글 올리기)과 "예약" 단추가 있어요.'),
  card('arrow-right', '지금은 뭘 해요?', '허용 범위를 읽고 "예약"을 눌러요.'),
]);

const TEXT = {
  '1-1-01': {
    title: '수요일, 플러그 인 메뉴 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '수요일이에요. 중요한 일 중에는 <b>할 일 목록에 오르지 못하고 지나가는 것</b>이 있어요. 채팅으로 온 부탁, 메일로 한 약속, 내 답을 기다리는 동료 같은 일이에요. 이런 일을 찾아 주는 기능이 <b>작업 따라잡기</b>예요.' },
      { t: 'p', html: '이 기능은 <b>Planner Agent</b>(Planner 일을 대신 해 주는 Copilot 도우미)에 있어요. 도우미들은 왼쪽 메뉴의 <b>플러그 인</b>에 모여 있어요. 눌러요.' },
      { t: 'note', tone: 'info', html: '월·화 챌린지(①)와 같은 가상 회사 다온테크, 같은 계획 "마이다온 앱 출시 계획"에서 이어져요. 그 계획은 Planner 에 만들어 둔 할 일 모음이에요.' },
    ],
    actions: [{ popup: POPUP_PLUGINS }],
  },
  '1-1-02': {
    title: 'Planner Agent 열기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '<b>추가됨</b> 목록의 <b>Planner Agent</b> 카드를 눌러요.' }],
    actions: [{ popup: POPUP_CATCHUP }],
  },
  '1-1-03': {
    title: '작업 따라잡기 먼저 시도하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '<b>작업 따라잡기</b> 카드의 <b>먼저 시도</b>를 눌러요. 지난 2주의 메일·채팅·회의를 읽느라 1분쯤 걸려요.' },
    ],
    actions: [{ popup: POPUP_DRAFTS }],
  },
  '1-1-04': {
    title: '초안 작업의 근거 보기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '<b>놓쳤을 수 있는 작업 초안</b>이 나왔어요. 사람이 고르는 단계예요. 첫 초안 줄 오른쪽 끝의 <b>작업 세부 정보 표시</b>(▾)를 눌러 어디서 온 일인지 봐요. (마우스를 올리면 보여요.)' },
    ],
  },
  '1-1-05': {
    title: '필요 없는 초안 빼기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '초안 중에는 <b>내 일이 아닌 것</b>이 섞일 수 있어요(예: 행사 담당자에게 간 요청). 그런 초안은 줄 오른쪽 끝의 <b>작업 제거</b>(X)로 뺄 수 있어요. 카드 안쪽을 아래로 내려 마지막 초안을 찾아 <b>작업 제거</b>를 눌러요.' },
    ],
  },
  '1-1-06': {
    title: '남은 초안 저장하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '남긴 초안은 카드 위의 <b>작업 저장</b>으로 저장해요. 클릭 한 번에 내 <b>비공개 작업</b>(Private Tasks)으로 들어가요.' },
      { t: 'note', tone: 'tip', html: 'Planner Agent 는 초안만 만들고, <b>저장은 내가 결정</b>해요.' },
    ],
    actions: [{ popup: POPUP_PRIVATE }],
  },
  '1-1-07': {
    title: '새 채팅으로 Planner Agent 홈 가기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '이제 이 기능을 매일 알아서 돌게 해 볼게요. 위쪽의 <b>새 채팅</b>을 눌러 Planner Agent 첫 화면으로 가요.' }],
  },
  '1-1-08': {
    title: '예약 주기 고르기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '<b>작업 따라잡기</b> 카드를 보면 <b>빈도</b>(얼마나 자주 실행할지)가 월요일로 되어 있어요. 이 <b>빈도</b> 칸을 눌러 목록을 열어요.' }],
  },
  '1-1-09': {
    title: '평일마다로 바꾸기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '목록에서 <b>평일</b>을 골라요. 시간(오전 8:00)과 이메일 알림은 그대로 둬요.' }],
  },
  '1-1-10': {
    title: '예약하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '<b>예약</b>을 눌러요.' }],
    actions: [{ popup: POPUP_SCHEDULE }],
  },
  '1-1-11': {
    title: '예약 관리 메뉴 열기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '예약이 <b>평일마다 제안된 작업</b>으로 첫 화면에 나타났어요. 오른쪽의 <b>옵션 더 보기</b>(…)를 눌러요.' },
    ],
  },
  '1-1-12': {
    title: '예약을 마음대로 관리하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '메뉴에서 <b>사용자 지정</b>(설정 바꾸기), <b>일시 중지</b>(잠시 멈추기), <b>삭제</b>를 고를 수 있고, 옆의 <b>지금 실행</b>으로 바로 돌려 볼 수도 있어요. 한 번 더 <b>옵션 더 보기</b>를 눌러 메뉴를 닫아요.' },
      { t: 'note', tone: 'tip', html: '수요일 정리: Planner Agent 는 초안을 만들고, 저장은 내가 정해요. 한 번 예약해 두면 평일 아침마다 알아서 찾아 줘요.' },
    ],
  },
  '1-1-13': {
    title: '목요일, 플러그 인 메뉴 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '목요일이에요. 이번에는 일을 직접 하지 않고 <b>Cowork</b>(일을 통째로 맡기면 결과물까지 만들어 주는 Copilot 기능)에게 맡겨 볼 거예요.' },
      { t: 'p', html: 'Cowork 가 내 Planner 작업과 계획을 읽고 다루려면 <b>Planner Plugin</b>(Cowork 와 Planner 를 이어 주는 연결 기능)이 필요해요. 왼쪽 메뉴의 <b>플러그 인</b>을 눌러요.' },
    ],
  },
  '1-1-14': {
    title: 'Cowork 탭 보기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '플러그 인 화면 위쪽에는 <b>채팅</b>과 <b>Cowork</b> 두 탭이 있어요. Cowork 용 플러그 인은 따로 모여 있어요. <b>Cowork</b>를 눌러요.' }],
    actions: [{ popup: POPUP_COWORK }],
  },
  '1-1-15': {
    title: 'Planner Plugin 확인하기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '<b>추가됨</b> 줄에 <b>Planner Plugin</b>이 있어요. 카드를 눌러 내용을 확인해요.' },
    ],
    actions: [{ popup: POPUP_PLUGIN }],
  },
  '1-1-16': {
    title: '새로 만들기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '왼쪽 메뉴 맨 위의 <b>새로 만들기</b>를 눌러 새 작업을 시작해요. 입력칸 아래에서 <b>Cowork</b> 모드가 골라지게 돼요.' }],
  },
  '1-1-17': {
    title: 'Cowork 가 도울 수 있는 일 묻기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '먼저 Cowork 에게 내 Planner 작업 중 <b>도와줄 수 있는 것</b>이 무엇인지 물어요. 입력칸을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: HELP_PROMPT },
    ],
  },
  '1-1-18': {
    title: '보내고 Cowork 의 답 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 가 내게 할당된 작업을 모두 읽고, 직접 결과물을 만들 수 있는 것과 사람이 해야 하는 것을 나눠 알려 줘요.' },
      { t: 'note', tone: 'info', html: '작업 설명에 원하는 결과물이 적혀 있는 작업은 바로 맡기기 좋아요. 이번에는 <b>출시 커뮤니케이션 전략 만들기</b>를 맡길 거예요.' },
    ],
    actions: [{ popup: POPUP_WORKSPACE }],
  },
  '1-1-19': {
    title: '작업을 통째로 맡기기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '이 작업에는 메모와 함께 출시 브리프(출시 내용을 요약한 문서)와 베타 설문 결과(시험 사용자에게 받은 의견)가 <b>첨부</b>(함께 붙여 둔 파일)되어 있어요. Cowork 는 그 자료를 읽고 <b>발표 자료</b>(PowerPoint 앱으로 만드는 슬라이드 파일)를 만들 수 있어요. 아래 입력칸에 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: HANDOFF_PROMPT },
    ],
  },
  '1-1-20': {
    title: '보내고 Cowork 가 일하는 동안 기다리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 는 첨부 자료를 읽고, PowerPoint 발표 자료를 만들고, 검토한 뒤, Planner 작업에 붙이고 완료로 바꾸려고 해요. 몇 분 걸리니 커피 한 잔 하고 와도 돼요.' },
      { t: 'note', tone: 'warn', html: '승인 카드가 뜨면 내용을 읽고 <b>승인</b>을 눌러요.' },
    ],
    actions: [{ popup: POPUP_APPROVAL }, { popup: POPUP_PPT }],
  },
  '1-1-21': {
    title: '완성된 발표 자료 열어 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: 'Cowork 가 일을 마쳤어요. 발표 자료를 만들어 Planner 작업에 붙이고, 작업을 <b>완료</b>로 바꿨다고 알려 줘요. 답변 맨 아래의 <b>발표 자료 카드</b>를 눌러 만들어진 자료를 확인해요.' },
      { t: 'note', tone: 'info', html: '답변에는 어떤 자료를 근거로 했는지, 작업 메모와 다른 점(예: 출시 날짜)도 함께 적혀요. <b>확인할 점</b>을 꼭 읽어 보세요.' },
    ],
  },
  '1-1-22': {
    title: '발표 자료 창 닫기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '8장짜리 발표 자료가 표지부터 일정, 위험, 다음 단계까지 만들어져 있어요. 확인했으면 오른쪽 위의 <b>X</b>로 창을 닫아요.' }],
  },
  '1-1-23': {
    title: '검토 회의 잡아 달라고 하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '자료가 마음에 들면 팀과 검토할 시간을 잡아요. 이번에도 말로 시켜요. 입력칸에 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: MEETING_PROMPT },
      { t: 'note', tone: 'info', html: '회의 초대는 <b>이 연습용 회사 계정 안의 가상 사용자</b>에게만 가요.' },
    ],
  },
  '1-1-24': {
    title: '모두 비는 시간 찾기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 가 참석자들의 일정을 보고 모두 비는 시간을 찾아 <b>일정 카드</b>로 제안해요.' }],
    actions: [{ popup: POPUP_CALENDAR }],
  },
  '1-1-25': {
    title: '일정 카드를 확인하고 초대 보내기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '카드에서 <b>제목, 시간, 참석자</b>를 확인하고 <b>보내기</b>를 눌러요. 그러면 회의 초대가 나가요.' },
      { t: 'note', tone: 'tip', html: '목요일 정리: Planner 가 일의 배경을 주고, Cowork 가 일을 해 주고, 나는 <b>승인</b>해서 모든 걸 내 손에 두었어요.' },
    ],
  },
  '1-1-26': {
    title: '금요일, 플러그 인 메뉴 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '금요일이에요. 오늘은 검토의 날이라 경영진(회사를 이끄는 임원들)이 <b>마이다온 출시가 지금 어디까지 왔는지</b> 알고 싶어 해요. 이럴 때 <b>Planner Agent</b>가 계획의 실제 작업을 읽고 보고서를 써 줘요. 왼쪽 메뉴의 <b>플러그 인</b>을 눌러요.' },
    ],
  },
  '1-1-27': {
    title: 'Planner Agent 열기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '<b>추가됨</b> 줄의 <b>Planner Agent</b> 카드를 눌러요.' }],
    actions: [{ popup: POPUP_AGENT_AGAIN }],
  },
  '1-1-28': {
    title: '보고서를 쓸 계획 고르기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '화면 위쪽 <b>포커스 지정</b> 옆의 <b>플랜 선택</b>(계획 고르기) 칸을 눌러요. 보고서를 만들 계획을 정해 두면 그 계획의 작업만 읽어요.' }],
  },
  '1-1-29': {
    title: '마이다온 앱 출시 계획 고르기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '목록에서 <b>마이다온 앱 출시 계획</b>을 골라요.' }],
  },
  '1-1-30': {
    title: '상태 보고서 부탁하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '입력창을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: REPORT_PROMPT },
    ],
  },
  '1-1-31': {
    title: '보내고 보고서 기다리기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Planner Agent 가 계획의 작업 하나하나를 읽고 보고서를 써요. 클릭해서 일일이 열어 볼 필요가 없어요.' },
    ],
    actions: [{ popup: POPUP_REPORT }],
  },
  '1-1-32': {
    title: '보고서 읽어 보기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '보고서가 나왔어요. <b>전체 상태</b>(몇 개 작업이 지연됐는지), <b>경영진 요약</b>(경영진이 먼저 읽는 짧은 요약), 차트, <b>지연된 작업 표</b>, 주요 성과, 향후 일정이 들어 있어요. 답변 영역에서 <b>아래로 스크롤</b>해서 끝까지 읽어 봐요.' },
      { t: 'note', tone: 'info', html: '숫자는 이 계획의 실제 작업에서 나왔어요. 실행할 때마다 문장과 표 모양은 조금씩 달라요.' },
    ],
  },
  '1-1-33': {
    title: '경영진용으로 줄여 달라고 하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '경영진은 가장 중요한 것부터 보고 싶어 해요. 같은 대화에서 입력칸을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: SHORT_PROMPT },
    ],
  },
  '1-1-34': {
    title: '보내고 줄인 보고서 받기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. 위험을 맨 앞에 두고 경영진 요약을 뺀 짧은 보고서가 나와요. 차트는 그대로 남아요.' }],
  },
  '1-1-35': {
    title: '답변 옵션 열기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '이 보고서를 경영진과 나누려고 해요. 답변 아래의 <b>옵션 더 보기</b>(⋯)를 눌러요.' }],
  },
  '1-1-36': {
    title: 'Pages 에서 편집하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '메뉴에서 <b>Pages에서 편집</b>을 눌러요. 보고서가 문서(페이지)로 열려요.' },
      { t: 'note', tone: 'info', html: '메뉴에는 <b>응답 공유</b>, <b>다음으로 내보내기</b>(다른 형식으로 저장), <b>소리 내어 읽기</b>도 있어요.' },
    ],
    actions: [{ popup: POPUP_PAGES }],
  },
  '1-1-37': {
    title: '페이지 공유 메뉴 열기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '제목, 위험, 차트가 그대로 남아 있고, 문서처럼 고칠 수 있어요. 오른쪽 위의 <b>공유</b> 아이콘을 눌러요.' }],
  },
  '1-1-38': {
    title: '링크 복사하기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '<b>링크 복사</b>를 눌러요. 잠시 뒤 <b>링크 생성됨</b> 안내가 떠요. 이 링크를 경영진에게 메시지나 메일로 보내면 같은 페이지를 열 수 있어요.' },
      { t: 'note', tone: 'warn', html: '링크가 있는 조직 안의 사람은 이 페이지를 볼 수 있고 고칠 수도 있어요. 보내기 전에 범위를 확인하세요.' },
    ],
  },
  '1-1-39': {
    title: '안내 창과 페이지 창 닫기',
    url: 'copilot.cloud.microsoft/agents',
    body: [{ t: 'p', html: '링크가 만들어졌어요. 먼저 작은 안내 창의 <b>X</b>로 닫고, 이어서 오른쪽 위의 <b>X</b>로 페이지 창을 닫아요. 이제 경영진 보고는 끝났어요.' }],
  },
  '1-1-40': {
    title: '팀을 위한 일은 Cowork 로, 새로 만들기',
    url: 'copilot.cloud.microsoft/agents',
    body: [
      { t: 'p', html: '경영진 보고는 끝났어요. 이제 <b>팀</b>이 한 주 진행을 한눈에 볼 수 있는 시각 자료가 필요해요. 이런 일은 <b>Cowork</b>가 잘해요. 왼쪽 메뉴의 <b>새로 만들기</b>를 눌러요.' },
    ],
  },
  '1-1-41': {
    title: '대시보드 만들어 달라고 하기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '입력칸 아래에서 <b>Cowork</b>가 골라진 걸 확인하고, 입력칸을 눌러 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: DASH_PROMPT },
    ],
  },
  '1-1-42': {
    title: '보내고 대시보드 기다리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 가 Planner 계획의 작업과 관련 자료를 읽고, 한 화면에 이번 주 진행, 다음 주 일, 위험, 담당자별 작업이 보이는 <b>HTML 대시보드</b>(웹 페이지 형태의 현황판)를 만들어요.' },
    ],
  },
  '1-1-43': {
    title: '완성된 대시보드 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '대시보드가 만들어졌어요. 답변에는 작업 수, 지연된 작업, 주요 위험이 요약돼 있어요. 대시보드는 오른쪽에 저절로 열려요. 열리지 않으면 답변 맨 아래의 <b>대시보드 파일 카드</b>를 눌러 열어요.' },
      { t: 'note', tone: 'info', html: '이 대시보드는 <b>만든 날의 모습</b>이에요. Planner 가 바뀌어도 저절로 바뀌지 않아요. 그래서 다음에 매주 새로 만들도록 시킬 거예요.' },
    ],
    actions: [{ popup: POPUP_DASHBOARD }],
  },
  '1-1-44': {
    title: '대시보드 창 닫기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '작업 수, 진행률, 위험이 한 화면에 보여요. 확인했으면 오른쪽 위의 <b>X</b>로 창을 닫아요.' }],
  },
  '1-1-45': {
    title: '팀 채널에 올리고 매주 새로 고치라고 하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '마음에 들면 팀이 늘 같은 그림을 보도록 <b>Teams 채널에 올리고, 매주 금요일에 새로 만들어 올리게</b> 해요. Teams 는 회사 사람들이 채팅하는 앱이고, 채널은 팀원이 함께 쓰는 대화방이에요. 입력칸에 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 문장', text: POST_PROMPT },
      { t: 'note', tone: 'info', html: '게시는 <b>이 연습용 회사 계정 안의 팀</b>(Operations Department)에만 해요.' },
    ],
  },
  '1-1-46': {
    title: '게시글 초안 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 는 바로 올리지 않고 올릴 글을 카드로 먼저 보여 줘요.' }],
    actions: [{ popup: POPUP_TEAMS }],
  },
  '1-1-47': {
    title: '게시를 승인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '카드에서 <b>채널(#General)</b>과 글 내용을 확인하고 <b>보내기</b>를 눌러요. 그러면 Teams 채널에 글이 올라가요.' },
      { t: 'note', tone: 'info', html: '이 환경에서는 Teams 화면을 따로 열지 않고, Cowork 화면에서 글이 올라간 것까지만 확인해요.' },
    ],
    actions: [{ popup: POPUP_RECURRING }],
  },
  '1-1-48': {
    title: '매주 올리는 되풀이 작업 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '글이 올라갔어요. 이제 매주 금요일 오후 4시에 대시보드를 새로 만들어 올리게 할 거예요. 카드에서 이름, 반복(주간·금요일·오후 4:00), 쓸 기능을 확인하고 <b>다음</b>을 눌러요.' },
    ],
    actions: [{ popup: POPUP_PERMISSION }],
  },
  '1-1-49': {
    title: '권한을 확인하고 예약하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '내가 자리에 없어도 이 작업이 돌아가려면 <b>Teams 채널에 글을 올릴 권한</b>(대신 해도 되는 일)이 필요해요. 카드에 어떤 권한이 <b>허용</b>되는지 적혀 있어요. 확인하고 <b>예약</b>을 눌러요. 매주 금요일 오후 4시에 대시보드가 새로 만들어져 같은 채널에 올라가요.' },
      { t: 'note', tone: 'warn', html: '허용되는 범위는 카드에 적힌 <b>그 채널의 글 올리기</b>뿐이에요. 카드 아래 <b>지금 한 번 실행</b>에 체크돼 있으면, 예약과 함께 지금도 한 번 실행해요.' },
    ],
  },
  '1-1-50': {
    title: '예약 결과 읽기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '예약이 끝났어요. 채팅 영역을 <b>아래로 스크롤</b>해서 Cowork 의 마지막 안내를 읽어요. 대시보드 요약이 <b>Operations Department 의 General 채널</b>에 올라갔고(<b>Teams에 게시됨</b>), 매주 금요일 오후 4시에 새 대시보드를 올리는 예약이 켜졌다고 알려 줘요.' },
      { t: 'p', html: '오른쪽 작업 영역의 <b>예약된 작업</b>에도 같은 예약(영어로 "Every week on Friday at 16:00", 매주 금요일 16시)이 보여요. 내가 자리에 없어도 팀은 매주 같은 최신 현황을 보게 돼요.' },
      { t: 'note', tone: 'tip', html: '금요일 정리: Planner Agent 가 경영진용 보고서를 쓰고, Cowork 가 팀용 대시보드를 만들어 매주 공유해요. 모두 <b>내가 승인한 일만</b> 일어났어요.' },
    ],
  },
};

// 섹션 시작 설명 화면 (finalize 때 적용돼요)
export const sectionIntros = {
  '1-1': {
    title: '수요일에는 따라잡고, 목요일에는 맡기고, 금요일에는 보고해요',
    lead: '가상의 회사 다온테크 이야기의 둘째 편이에요. 업무 AI 도우미로 놓친 일을 찾고, 일을 맡기고, 보고해요.',
    blocks: [
      {
        t: 'cards',
        title: '먼저 알아 둘 말',
        items: [
          { icon: 'sparkle', title: 'Copilot', text: '문장으로 묻고 시키면 업무를 도와주는 Microsoft 의 AI 도우미예요.' },
          { icon: 'layers', title: 'Planner', text: '해야 할 일을 카드로 만들어 담당자·마감일과 함께 한곳에 모아 보는 Microsoft 앱이에요.' },
          { icon: 'hand', title: 'Planner Agent', text: 'Copilot 안에서 Planner 의 일을 대신 해 주는 도우미(에이전트)예요.' },
          { icon: 'play', title: 'Cowork', text: '일을 통째로 맡기면 단계를 밟아 발표 자료 같은 결과물까지 만들어 주는 Copilot 기능이에요.' },
        ],
      },
      {
        t: 'flow',
        title: '오늘 해 볼 일',
        items: [
          { icon: 'check-circle', title: '수요일', text: '놓친 일을 찾아 작업 초안(미리 써 본 안)으로 받기' },
          { icon: 'sparkle', title: '목요일', text: 'Cowork 에게 발표 자료와 회의를 맡기기' },
          { icon: 'file', title: '금요일 ①', text: '상태 보고서를 만들고 경영진(임원)용으로 줄이기' },
          { icon: 'users', title: '금요일 ②', text: '팀 현황판을 만들어 Teams(회사 채팅 앱)에 올리기' },
        ],
      },
      { t: 'note', tone: 'info', html: '코드는 쓰지 않아요. 전부 <b>말로 시키고, 화면에서 확인</b>해요. 앱이나 기능이 처음 나올 때마다 <b>설명 창</b>이 열려서 무엇인지 알려 줘요. 이 챌린지는 두 편 중 두 번째(수·목·금)예요. 월·화 편을 먼저 해 보면 이야기가 이어져요.' },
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
const pluginTile = (p) => p.getByText('Planner Plugin', { exact: true }).locator('visible=true').first();

const navCopilotHome = async (rec) => {
  await newPage(rec);
  rec.invalidate();
};

/* ───────────── Cowork 도우미 ───────────── */
const coworkBusy = (p) => p.getByText('작업 중입니다. 다음 단계는 무엇인가요?').count();
const approveBtn = (p) => p.locator('button[aria-label^="승인"]').last();
const cardSendBtn = (p) => p.locator('button[aria-label^="보내기:"]').last();
const coworkInput = (p) => p.getByRole('textbox', { name: /메시지 보내기|채팅 입력/ }).first();
const sendBtn = (p) => p.getByRole('button', { name: '보내기', exact: true }).first();
// Cowork 가 일을 마치거나(작업 중 표시가 없어짐), 사람의 승인을 기다리는 카드가 뜰 때까지
const untilCoworkReady = ({ minMs = 20000, timeoutMs = 25 * 60 * 1000, card = 'approve', autoApprove = false } = {}) => async (page) => {
  const t0 = Date.now();
  let idle = 0;
  let lastLen = -1;
  let stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(4000);
    const len = await page.evaluate(() => (document.querySelector('[role="feed"]') ?? document.body).innerText.length).catch(() => -1);
    stable = len === lastLen ? stable + 1 : 0;
    lastLen = len;
    if (await approveBtn(page).count()) {
      // 같은 종류의 승인 카드가 다시 뜨면(도구 호출을 다시 시도할 때) 화면에 남기지 않고 이어서 승인해요
      if (!autoApprove) {
        await sleep(2500);
        return;
      }
      await approveBtn(page).click().catch(() => {});
      idle = 0;
      stable = 0;
      await sleep(3000);
      continue;
    }
    if (card === 'send' && (await cardSendBtn(page).count())) {
      await sleep(2500);
      return;
    }
    idle = (await coworkBusy(page)) || (await page.getByRole('button', { name: /중지|Stop|중단/ }).count()) ? 0 : idle + 1;
    // 일이 끝난 것으로 보려면 "작업 중" 표시가 없고, 대화 글도 20초 동안 그대로여야 해요
    if (Date.now() - t0 >= minMs && idle >= 4 && stable >= 5) {
      await sleep(2500);
      return;
    }
  }
  throw new Error('Cowork 가 끝나지 않았어요(시간 초과).');
};
// 보내기를 누르고, 도구 승인 카드가 뜨면 첫 카드는 화면에 남기며 승인하고(이후 같은 카드는 조용히 승인) Cowork 가 끝날 때까지 가요
const sendCowork = async (s, page, o) => {
  await s.click(sendBtn, {
    label: '보내기 버튼',
    hint: '입력칸 오른쪽 끝의 동그란 화살표 단추예요.',
    wait: { label: o.label, afterMs: 4000, ms: 8000, until: untilCoworkReady({ minMs: o.minMs ?? 20000, card: o.card }) },
    settleMs: 2500,
  });
  if (live(s) && (await approveBtn(page).count())) {
    await s.click(approveBtn, {
      label: '승인 단추',
      hint: '답변 영역에 나타난 카드 오른쪽 아래의 검은 "승인" 단추예요. 옆의 "취소"가 아니에요.',
      wait: { label: '승인한 뒤 이어서 일하는 중…', afterMs: 4000, ms: 8000, until: untilCoworkReady({ minMs: 30000, card: o.card, autoApprove: true }) },
      settleMs: 2500,
    });
  }
};
const coworkMode = async (p) => {
  await sleep(5000);
  const mode = p.getByRole('radio', { name: 'Cowork', exact: true }).first();
  if ((await mode.count()) && (await mode.getAttribute('aria-checked')) !== 'true') await mode.click({ force: true }).catch(() => {});
  await sleep(800);
};
const sideNew = (p) => p.getByRole('navigation').first().getByRole('link', { name: '새로 만들기', exact: true }).first();
// 게시가 끝나고 "되풀이 작업을 만드시겠습니까?" 카드(다음 단추)가 뜰 때까지
const untilRecurringCard = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 5 * 60 * 1000) {
    await sleep(4000);
    if (Date.now() - t0 > 25000 && (await page.getByText('되풀이 작업을 만드시겠습니까').count()) && (await page.getByRole('button', { name: '다음', exact: true }).count())) {
      await sleep(2500);
      return;
    }
  }
  throw new Error('되풀이 작업 카드가 나타나지 않았어요(시간 초과).');
};

/* ───────────── T. 목요일 ① Cowork 에게 작업 넘기기 (1-1-13 ~ 1-1-22) ───────────── */
async function partT(rec) {
  const page = rec.page;
  if (needNav(rec, '1-1-13', 'T')) await navCopilotHome(rec);
  let s = step(rec, '1-1-13');
  await s.click(pluginsLink, {
    label: '플러그 인 메뉴',
    hint: '왼쪽 메뉴에서 "자동화" 아래, "에이전트" 위에 있는 "플러그 인"이에요.',
    after: (p) => sleep(4000),
    settleMs: 2500,
  });
  s = step(rec, '1-1-14');
  await s.click((p) => p.getByText('Cowork', { exact: true }).first(), {
    label: 'Cowork 탭',
    hint: '"플러그 인" 제목 아래에 있는 "채팅 / Cowork" 두 탭 중 "Cowork"예요.',
    after: (p) => pluginTile(p).waitFor({ state: 'visible', timeout: 30000 }),
    settleMs: 2500,
  });
  s = step(rec, '1-1-15');
  await s.click(pluginTile, {
    label: 'Planner Plugin',
    box: tileBox,
    hint: '"추가됨" 줄의 "Planner Plugin" 카드예요.',
    settleMs: 3500,
  });
  s = step(rec, '1-1-16');
  await s.click(sideNew, {
    label: '새로 만들기',
    hint: '왼쪽 메뉴 맨 위의 "새로 만들기"예요.',
    after: coworkMode,
    settleMs: 1500,
  });
  s = step(rec, '1-1-17');
  await typed(s, page, coworkInput, HELP_PROMPT, {
    label: '작업 입력칸',
    hint: '화면 가운데 입력칸이에요. 아래에서 "Cowork"가 골라져 있는지 확인하세요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-18');
  await sendCowork(s, page, { label: 'Cowork 가 Planner 작업을 읽는 중…', minMs: 25000 });
  s = step(rec, '1-1-19');
  await typed(s, page, coworkInput, HANDOFF_PROMPT, {
    label: '채팅 입력칸',
    hint: '화면 아래의 입력칸이에요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-20');
  await sendCowork(s, page, { label: 'Cowork 가 발표 자료를 만드는 중… (몇 분 걸려요)', minMs: 60000 });
}

/* ───────────── U. 목요일 ② 결과 확인과 회의 잡기 (1-1-21 ~ 1-1-25) ───────────── */
const deckCard = (p) => p.getByRole('button', { name: /\.pptx, PowerPoint/ }).last();
async function partU(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-21');
  await s.click(deckCard, {
    label: '발표 자료 카드',
    hint: '답변 맨 아래의 "마이다온 출시 커뮤니케이션 전략 · PowerPoint 프레젠테이션" 카드예요.',
    after: () => sleep(9000),
    settleMs: 3000,
  });
  s = step(rec, '1-1-22');
  await s.click([1547, 13, 34, 32], {
    label: '발표 자료 닫기',
    hint: '오른쪽에 열린 발표 자료 창의 맨 오른쪽 위 구석에 있는 X(닫기) 단추예요.',
    after: () => sleep(3000),
    settleMs: 2500,
  });
  s = step(rec, '1-1-23');
  await typed(s, page, coworkInput, MEETING_PROMPT, {
    label: '채팅 입력칸',
    hint: '화면 아래의 입력칸이에요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-24');
  await sendCowork(s, page, { label: 'Cowork 가 모두 비는 시간을 찾는 중…', minMs: 30000, card: 'send' });
  s = step(rec, '1-1-25');
  await s.click(cardSendBtn, {
    label: '일정 카드의 보내기',
    hint: '일정 카드 오른쪽 아래의 검은 "보내기" 단추예요. (옆의 "취소"가 아니에요.)',
    wait: { label: '회의 초대를 보내는 중…', afterMs: 4000, ms: 8000, until: untilCoworkReady({ minMs: 30000 }) },
    settleMs: 3000,
  });
}

/* ───────────── W. 수요일: 작업 따라잡기 (1-1-01 ~ 1-1-12) ───────────── */
async function partW(rec) {
  if (needNav(rec, '1-1-01', 'W')) await navCopilotHome(rec);
  let s = step(rec, '1-1-01');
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
  s = step(rec, '1-1-02');
  await s.click(agentTile, {
    label: 'Planner Agent',
    box: tileBox,
    hint: '"추가됨" 줄에서 보라색 하트 모양 아이콘 아래에 "Planner Agent"라고 적힌 카드예요.',
    perform: async (loc, p) => {
      const b = await tileBox(loc, await loc.boundingBox());
      await p.mouse.click(b.x + b.width / 2, b.y + 28);
    },
    after: (p) => p.getByRole('button', { name: '먼저 시도' }).waitFor({ timeout: 60000 }),
    settleMs: 3500,
  });
  s = step(rec, '1-1-03');
  await s.click((p) => p.getByRole('button', { name: '먼저 시도' }).first(), {
    label: '먼저 시도 단추',
    hint: '"작업 따라잡기" 카드 아래쪽 오른쪽의 "먼저 시도"(흰 단추)예요. 옆의 검은 "예약"이 아니에요.',
    wait: { label: '지난 2주의 메일·채팅·회의를 읽는 중…', afterMs: 4000, ms: 8000, until: untilButton('작업 저장', { minMs: 30000 }) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('button', { name: '작업 세부 정보 표시' }).first(), {
    label: '작업 세부 정보 표시',
    hint: '초안 카드 안 첫 작업 줄의 오른쪽 끝, 마우스를 올리면 나타나는 작은 ▾ 단추예요.',
    hover: true,
    settleMs: 2000,
  });
  s = step(rec, '1-1-05');
  if (live(s)) {
    // 초안 카드는 자체 스크롤이 있어서, 마지막 줄이 보일 때까지 카드 안을 먼저 내려요
    await rec.page.getByRole('button', { name: '작업 제거' }).last().scrollIntoViewIfNeeded();
    await sleep(900);
    rec.invalidate();
  }
  await s.click((p) => p.getByRole('button', { name: '작업 제거' }).last(), {
    label: '작업 제거 단추',
    hint: '초안 카드 안쪽을 아래로 내려 마지막 작업 줄을 찾고, 그 줄 오른쪽 끝의 X 단추를 눌러요.',
    hover: true,
    settleMs: 2000,
  });
  s = step(rec, '1-1-06');
  await s.click((p) => p.getByRole('button', { name: '작업 저장' }).first(), {
    label: '작업 저장 단추',
    hint: '초안 카드 위쪽 오른쪽의 검은 "작업 저장" 단추예요.',
    wait: { label: '비공개 작업으로 저장하는 중…', afterMs: 3000, ms: 6000, until: untilButton('작업 저장', { gone: true, minMs: 8000 }) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-07');
  await s.click((p) => p.getByRole('button', { name: '새 채팅' }).first(), {
    label: '새 채팅 단추',
    hint: '화면 위쪽, 대화 제목 옆의 "새 채팅"이에요.',
    after: async (p) => {
      await p.getByRole('button', { name: '예약' }).first().waitFor({ timeout: 60000 });
      await p.mouse.move(700, 420);
    },
    settleMs: 3500,
  });
  s = step(rec, '1-1-08');
  await s.click((p) => p.getByRole('combobox', { name: '빈도' }).first(), {
    label: '빈도 칸',
    hint: '"작업 따라잡기" 카드에서 "빈도" 아래의 칸이에요. 지금은 "월요일"이라고 적혀 있어요.',
    after: (p) => p.getByRole('option').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-09');
  await s.click((p) => p.getByRole('option', { name: '평일', exact: true }).first(), {
    label: '평일',
    box: rowBox,
    hint: '열린 목록에서 "평일"이에요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-10');
  await s.click((p) => p.getByRole('button', { name: '예약', exact: true }).first(), {
    label: '예약 단추',
    hint: '카드 아래쪽 오른쪽의 검은 "예약" 단추예요.',
    wait: { label: '예약을 저장하는 중…', afterMs: 3000, ms: 6000, until: () => sleep(5000) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-11');
  await s.click((p) => p.getByRole('button', { name: '옵션 더 보기' }).last(), {
    label: '옵션 더 보기(…)',
    hint: '"평일마다 제안된 작업" 카드 오른쪽 끝, "지금 실행" 옆의 ⋯ 단추예요.',
    after: (p) => p.getByRole('menuitem').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-12');
  await s.click((p) => p.getByRole('button', { name: '옵션 더 보기' }).last(), {
    label: '옵션 더 보기 다시 누르기',
    hint: '메뉴를 열었던 ⋯ 단추를 한 번 더 눌러 메뉴를 닫아요.',
    settleMs: 1500,
  });
}

/* ───────────── F. 금요일 ① 상태 보고서 (1-1-26 ~ 1-1-39) ───────────── */
const planPicker = (p) => p.getByRole('combobox').first();
const sendAgent = (p) => p.getByRole('button', { name: /보내기/ }).last();
// Planner Agent 가 보고서를 다 쓸 때까지(생성 중지 단추가 없어지고 글이 멈출 때)
const untilAgentDone = ({ minMs = 20000 } = {}) => async (page) => {
  const t0 = Date.now();
  let last = -1;
  let stable = 0;
  await sleep(minMs);
  while (Date.now() - t0 < 8 * 60 * 1000) {
    const len = await page.evaluate(() => (document.querySelector('[role="feed"]') ?? document.body).innerText.length);
    stable = len === last ? stable + 1 : 0;
    last = len;
    if (stable >= 3 && !(await page.getByRole('button', { name: /생성 중지|중지/ }).count())) {
      await sleep(3000);
      return;
    }
    await sleep(4000);
  }
  throw new Error('Planner Agent 의 답이 끝나지 않았어요(시간 초과).');
};
// 채팅 입력창을 감싼 떠 있는(absolute/fixed/sticky) 상자에 표시를 달아요(스크롤 캡처 동안만 숨기려고)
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
const scrollReport = async (s, page, o) => {
  const noMask = live(s) ? await page.addStyleTag({ content: '[role="feed"],[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' }) : null;
  if (live(s)) await markComposer(page);
  try {
    const opts = { overlap: 220, hide: ['button[aria-label="맨 아래로 스크롤"]', '[data-hol-x="composer"]'] };
    if (live(s)) {
      // 보고서가 6000px 를 넘으면 맨 아래 6000px 만 이어 붙여요(스크롤 캡처 상한)
      const sh = await page.evaluate(() => (document.querySelector('[role="feed"]') ?? { scrollHeight: 0 }).scrollHeight);
      if (sh > 5990) opts.range = [sh - 5990, sh];
    }
    const region = await s.scrollArea('[role="feed"]', opts);
    await s.scroll(region, o);
  } finally {
    await noMask?.evaluate((el) => el.remove()).catch(() => {});
  }
};
// "링크 복사됨"(또는 "링크 생성됨") 안내는 페이지 편집기 안에 떠서, 모든 프레임에서 찾아요
const linkPopupText = async (p) => {
  for (const f of p.frames()) {
    const l = f.getByText(/링크 (복사|생성)됨/).first();
    if (await l.isVisible().catch(() => false)) return l;
  }
  return null;
};
async function partF(rec) {
  const page = rec.page;
  if (needNav(rec, '1-1-26', 'F')) {
    // 이어 찍기: 목요일 Cowork 작업 화면(회의 초대를 보낸 대화)으로 돌아가서 시작해요
    await page.goto('https://copilot.cloud.microsoft/home', { waitUntil: 'domcontentloaded' });
    await sleep(9000);
    const href = await page.evaluate(() => [...document.querySelectorAll('nav a, [role="navigation"] a')].find((a) => /Cowork 활용/.test(a.innerText || ''))?.getAttribute('href'));
    if (!href) throw new Error('목요일 Cowork 작업(Planner 작업 중 Cowork 활용…)을 왼쪽 목록에서 찾지 못했어요.');
    await page.goto(new URL(href, 'https://copilot.cloud.microsoft').href, { waitUntil: 'domcontentloaded' });
    await sleep(12000);
    rec.invalidate();
  }
  let s = step(rec, '1-1-26');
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
  s = step(rec, '1-1-27');
  await s.click(agentTile, {
    label: 'Planner Agent',
    box: tileBox,
    hint: '"추가됨" 줄에서 보라색 하트 모양 아이콘 아래에 "Planner Agent"라고 적힌 카드예요.',
    perform: async (loc, p) => {
      const b = await tileBox(loc, await loc.boundingBox());
      await p.mouse.click(b.x + b.width / 2, b.y + 28);
    },
    after: (p) => planPicker(p).waitFor({ timeout: 60000 }),
    settleMs: 3500,
  });
  s = step(rec, '1-1-28');
  await s.click(planPicker, {
    label: '플랜 선택 칸',
    hint: '화면 위쪽, "포커스 지정" 글자 옆에 있는 "플랜 선택" 칸이에요.',
    after: (p) => p.getByRole('option').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-29');
  await s.click((p) => p.getByRole('option').filter({ hasText: '마이다온 앱 출시 계획' }).first(), {
    label: '마이다온 앱 출시 계획',
    box: rowBox,
    hint: '목록에서 "마이다온 앱 출시 계획"이에요.',
    settleMs: 2000,
  });
  s = step(rec, '1-1-30');
  await typed(s, page, agentInput, REPORT_PROMPT, {
    label: 'Planner Agent 입력창',
    hint: '화면 가운데 큰 입력창이에요. "채팅을 시작하여 작업과 계획을 관리하세요"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 10,
  });
  s = step(rec, '1-1-31');
  await s.click(sendAgent, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '계획의 작업을 모두 읽고 보고서를 쓰는 중…', afterMs: 4000, ms: 8000, until: untilAgentDone({ minMs: 30000 }) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-32');
  await scrollReport(s, page, {
    reveal: (p) => p.getByRole('button', { name: /경영진용 1페이지/ }).last(),
    label: '보고서 맨 아래',
    hint: '답변 영역 안쪽에서 마우스 휠을 아래로 굴려 보고서 맨 아래의 추천 질문까지 읽어요.',
  });
  s = step(rec, '1-1-33');
  await typed(s, page, (p) => p.getByRole('textbox', { name: /메시지 보내기/ }).last(), SHORT_PROMPT, {
    label: '메시지 입력칸',
    hint: '화면 아래의 "메시지 보내기" 입력칸이에요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-34');
  await s.click(sendAgent, {
    label: '보내기 버튼',
    hint: '입력칸 오른쪽 아래의 동그란 화살표 단추예요.',
    wait: { label: '경영진용으로 줄이는 중…', afterMs: 4000, ms: 8000, until: untilAgentDone({ minMs: 25000 }) },
    settleMs: 2500,
  });
  s = step(rec, '1-1-35');
  await s.click((p) => p.getByRole('button', { name: '옵션 더 보기' }).last(), {
    label: '옵션 더 보기',
    hint: '줄인 보고서 답변 맨 아래, 좋아요·싫어요 줄 오른쪽의 ⋯ 단추예요.',
    after: (p) => p.getByRole('menuitem').first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-36');
  await s.click((p) => p.getByRole('menuitem', { name: /Pages에서 편집/ }).first(), {
    label: 'Pages에서 편집',
    box: rowBox,
    hint: '열린 메뉴의 "Pages에서 편집"이에요.',
    after: () => sleep(9000),
    settleMs: 3000,
  });
  s = step(rec, '1-1-37');
  await s.click((p) => p.getByRole('button', { name: '공유', exact: true }).last(), {
    label: '공유 단추',
    hint: '페이지 창 오른쪽 위, 점 세 개(⋯) 왼쪽에 있는 공유 아이콘이에요.',
    after: (p) => p.getByRole('menuitem', { name: '링크 복사' }).first().waitFor({ timeout: 30000 }),
    settleMs: 1500,
  });
  s = step(rec, '1-1-38');
  await s.click((p) => p.getByRole('menuitem', { name: '링크 복사' }).first(), {
    label: '링크 복사',
    box: rowBox,
    hint: '열린 메뉴의 "링크 복사"예요.',
    after: async (p) => {
      // 링크를 만드는 동안 화면이 어두워지고 작은 창이 떠요. "링크 복사됨" 안내가 보일 때까지 기다려요(안내는 페이지 편집기 안에 떠서 모든 프레임에서 찾아요)
      let found = null;
      for (let i = 0; i < 20 && !found; i++) {
        await sleep(2500);
        found = await linkPopupText(p);
      }
      if (!found) rec.log(`    · 링크 안내를 못 찾았어요(프레임 ${p.frames().length}개)`);
      await sleep(1500);
    },
    settleMs: 2000,
  });
  s = step(rec, '1-1-39');
  // "링크 생성됨" 작은 창의 닫기(X) — 창이 떠 있을 때만
  const linkPopupClose = async (p) => {
    const t = await linkPopupText(p);
    return t.locator('xpath=ancestor::*[.//button[@aria-label="닫기" or normalize-space(.)="닫기" or @aria-label="Close"]][1]').getByRole('button', { name: /닫기|Close/ }).first();
  };
  if (live(s) && (await linkPopupText(page))) {
    await s.click(linkPopupClose, {
      label: '링크 안내 창 닫기',
      hint: '"링크 생성됨" 작은 창 오른쪽 위의 X 단추예요.',
      settleMs: 2000,
    });
  }
  await s.click([1547, 13, 34, 32], {
    label: '페이지 창 닫기',
    hint: '페이지 창의 맨 오른쪽 위 구석에 있는 X(닫기) 단추예요.',
    after: () => sleep(3000),
    settleMs: 2500,
  });
}
/* ───────────── G. 금요일 ② 팀용 대시보드와 Teams 게시 (1-1-40 ~ 1-1-47) ───────────── */
const htmlCard = (p) => p.getByRole('button', { name: /\.html, HTML/ }).last();
// Cowork 채팅 영역("채팅 메시지" 리전). 마지막 결과를 읽는 스크롤 캡처에 써요
const chatRegion = (p) => p.locator('div[role="region"]').filter({ has: p.getByText('내 메시지:') }).last();
const outputItem = (p) => p.locator('[role="region"][aria-label="출력"] li').filter({ hasText: /\.html/ }).first();
async function partG(rec) {
  const page = rec.page;
  let s = step(rec, '1-1-40');
  await s.click(sideNew, {
    label: '새로 만들기',
    hint: '왼쪽 메뉴 맨 위의 "새로 만들기"예요.',
    after: coworkMode,
    settleMs: 1500,
  });
  s = step(rec, '1-1-41');
  await typed(s, page, coworkInput, DASH_PROMPT, {
    label: '작업 입력칸',
    hint: '화면 가운데 입력칸이에요. 아래에서 "Cowork"가 골라져 있는지 확인하세요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-42');
  await sendCowork(s, page, { label: 'Cowork 가 계획을 읽고 대시보드를 만드는 중…', minMs: 60000 });
  s = step(rec, '1-1-43');
  let dashTarget = htmlCard;
  if (live(s)) {
    await sleep(5000);
    // 미리 보기 창이 저절로 열려 있으면(창 위쪽에 "공유" 단추가 보여요) 닫아서, 파일을 눌러 여는 장면부터 보이게 해요
    if ((await page.getByRole('button', { name: '공유', exact: true }).count()) || (await page.getByText(/\.html이\(가\) 미리 보기/).count())) {
      await page.mouse.click(1566, 28);
      await sleep(2500);
      rec.invalidate();
    }
    // 대시보드 파일은 답변 아래 카드로 나오거나, 오른쪽 "출력" 목록에만 나와요
    const t0 = Date.now();
    for (;;) {
      if (await htmlCard(page).count()) break;
      if (await outputItem(page).count()) {
        dashTarget = outputItem;
        break;
      }
      if (Date.now() - t0 > 120000) throw new Error('대시보드 파일이 나타나지 않았어요.');
      await sleep(3000);
    }
  }
  await s.click(dashTarget, {
    label: '대시보드 파일',
    hint: '답변 맨 아래의 "HTML 파일" 카드(또는 오른쪽 "출력" 목록의 maidaon…dashboard.html)예요.',
    after: () => sleep(9000),
    settleMs: 3000,
  });
  s = step(rec, '1-1-44');
  await s.click([1547, 13, 34, 32], {
    label: '대시보드 창 닫기',
    hint: '오른쪽에 열린 대시보드 창의 맨 오른쪽 위 구석에 있는 X(닫기) 단추예요.',
    after: () => sleep(3000),
    settleMs: 2500,
  });
  s = step(rec, '1-1-45');
  await typed(s, page, coworkInput, POST_PROMPT, {
    label: '채팅 입력칸',
    hint: '화면 아래의 입력칸이에요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-46');
  await sendCowork(s, page, { label: 'Cowork 가 게시글 초안을 만드는 중…', minMs: 25000, card: 'send' });
  s = step(rec, '1-1-47');
  await s.click(cardSendBtn, {
    label: '게시 카드의 보내기',
    hint: '"채널에 게시하시겠습니까?" 카드 오른쪽 아래의 검은 "보내기" 단추예요. (옆의 "취소"가 아니에요.)',
    wait: { label: 'Teams 채널에 게시하는 중…', afterMs: 4000, ms: 8000, until: untilRecurringCard },
    settleMs: 3000,
  });
  s = step(rec, '1-1-48');
  await s.click((p) => p.getByRole('button', { name: '다음', exact: true }).last(), {
    label: '다음 단추',
    hint: '"되풀이 작업을 만드시겠습니까?" 카드 오른쪽 아래의 검은 "다음" 단추예요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-49');
  await s.click((p) => p.locator('button[aria-label^="예약"]').last(), {
    label: '예약 단추',
    hint: '"필요한 액세스 권한을 검토하세요" 카드 오른쪽 아래의 검은 "예약" 단추예요. (옆의 "취소"가 아니에요.)',
    wait: { label: '매주 금요일 실행을 예약하는 중…', afterMs: 4000, ms: 8000, until: () => sleep(8000) },
    settleMs: 3000,
  });
  if (live(s)) saveCtx({ fridayTaskUrl: page.url() });
  // 마지막 클릭 뒤의 결과 화면: Cowork 가 끝낸 대화의 맨 아래(게시·예약 안내)를 읽어요
  s = step(rec, '1-1-50');
  if (live(s)) {
    if (rec.redo?.from === '1-1-50') {
      const url = readOwnCtx().fridayTaskUrl;
      if (!url) throw new Error('ctx.json 의 fridayTaskUrl(금요일 Cowork 작업 주소)이 없어요.');
      await rec.goto(url, { settleMs: 14000 });
    } else {
      await untilCoworkReady({ minMs: 30000, autoApprove: true })(page);
    }
    rec.invalidate();
  }
  const noMask = live(s) ? await page.addStyleTag({ content: '[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' }) : null;
  try {
    const opts = { overlap: 220, hide: ['button[aria-label="최신 항목으로 스크롤"]'] };
    if (live(s)) {
      const sh = await chatRegion(page).evaluate((el) => el.scrollHeight);
      opts.range = [Math.max(0, sh - 1100), sh];
    }
    const region = await s.scrollArea(chatRegion, opts);
    await s.scroll(region, {
      reveal: (p) => p.getByText(/Teams에 게시됨/).last(),
      label: '채팅 맨 아래의 게시 결과',
      hint: '채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. 맨 아래의 "General · Teams에 게시됨" 카드가 보이면 돼요.',
    });
  } finally {
    await noMask?.evaluate((el) => el.remove()).catch(() => {});
  }
}

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '수·목·금 따라잡기, 맡기기, 보고',
      summary: 'Planner Agent 의 작업 따라잡기로 놓친 일을 받고, Cowork 에게 발표 자료와 회의를 맡기고, 상태 보고서와 팀 대시보드를 만들어 공유해요.',
      estMinutes: 10,
    });
    rec.privacyExtra = PRIVACY;
    rec.beforeFrame = () => guardIdentity(rec.page);
    // 중간에 실패해도 그때까지 찍은 스텝은 저장돼요(--resume/--redo 로 이어 찍을 수 있게)
    try {
      if (PARTS.includes('W')) await partW(rec);
      if (PARTS.includes('T')) await partT(rec);
      if (PARTS.includes('U')) await partU(rec);
      if (PARTS.includes('F')) await partF(rec);
      if (PARTS.includes('G')) await partG(rec);
    } catch (e) {
      if (e?.name === 'StopCapture') throw e;
      rec.log(`  ✖ ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
      throw new StopCapture();
    }
  },
};
