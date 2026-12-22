// Lab 1 — "Copilot 슈퍼앱" (HR 팀 업무 시나리오) 캡처 스크립트: 실제 Copilot 웹 앱 + 실제 OS 파일 대화상자
//   node capture.mjs run copilot-superapp [--section 1-1,1-2,1-3] [--resume]
//   node capture.mjs finalize copilot-superapp
// 화면이 바뀌면 이 파일의 선택자/문구만 고쳐서 다시 캡처하면 돼요. (README 참고)
// 시나리오: 가상 회사 Contoso 의 인사(HR)팀 — 1-1 신입 온보딩 작업 영역 / 1-2 HR 현황 대시보드 / 1-3 하반기 성과평가 운영 프로젝트
import { writeMeta } from '../lib/build.mjs';
import { addPresenceAvatars } from '../lib/compose.mjs';
import { blurRegions } from '../lib/images.mjs';
import { sampleDir } from '../lib/paths.mjs';

const LAB = 'copilot-superapp';
const CAPTURED_AT = new Date().toLocaleDateString('sv-SE');
const HOME = 'https://copilot.cloud.microsoft/home';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 시나리오 문구 (복사 블록·입력 검증값으로 그대로 쓰여요) ----------
const WS_NAME = '2026 하반기 신입 온보딩';
const WS_GOAL = '하반기 신규 입사자 12명의 온보딩을 일관된 절차로 운영하고, 안내 자료를 한곳에서 함께 관리한다.';
const WS_FILE = '신규입사자 온보딩 체크리스트.docx';
const WS_PROMPT = '업로드한 온보딩 체크리스트를 바탕으로 이 문서에 신규 입사자용 첫 주 온보딩 안내문과 30-60-90일 계획 초안을 작성해 줘.';
const WORD_EDIT = ' (HR 검토본)';
const WORD_COMMENT = '입사 첫날 IT 계정 발급 담당 부서를 다시 확인해 주세요.';

const CODE_PROMPT = '첨부한 인원, 채용, 교육 이수 CSV를 합쳐서 HR 현황을 한눈에 보는 중앙 대시보드를 만들어 줘. 부서별 인원, 채용 단계별 현황, 월별 퇴사율, 교육 이수율을 보여 줘.';
const CODE_TWEAK = '대시보드에 부서 필터를 추가해 줘. 부서를 고르면 그 부서만 보이게 해 줘.';
const DEPT_FILTER = '영업';

const PROJECT_NAME = '2026 하반기 성과평가 운영';
const PROJECT_INSTRUCTIONS = '항상 한국어로 쉽고 짧게 답해 줘. 평가 일정은 표로 정리하고, 개인별 평가 내용은 다루지 말고 절차와 일정 중심으로 안내해 줘. 모르는 내용은 추측하지 말고 확인이 필요하다고 알려 줘.';
const PROJECT_FILE = '하반기 성과평가 운영 가이드.docx';
const PROJECT_PROMPT = '이 프로젝트의 목표를 한 문장으로 정리하고, 이번 주 인사팀이 해야 할 일을 알려 줘.';
const AUTOMATION_PROMPT = '매주 월요일 오전에 성과평가 진행 현황과 이번 주 마감 항목을 요약해서 알려 줘. 메일은 보내지 말고 요약만 보여 줘.';
const COWORK_PROMPT = '성과평가 마감 일정을 표로 정리한 Word 문서와, 각 팀장에게 보낼 안내 메일 초안 Word 문서를 각각 만들어 줘.';
// Microsoft 365 데모 테넌트의 프로젝트 저장소 서버 오류 안내 줄은 학습 화면에 남기지 않아요(화면에서 투명 처리). 재현되면 캡처 로그에 경고가 남아요.
const PROJECT_ERROR_TEXTS = ['파일을 로드할 수 없습니다', '지침을 저장하지 못했습니다'];
// 이전 캡처가 테넌트에 같은 이름으로 남긴 항목은 화면 위쪽(가장 최근) 것만 두고 가려요 (keep: 남길 개수)
const DUP_PROJECT = (keep) => ({ pattern: `^${PROJECT_NAME}$`, scope: '[role="navigation"]', row: 'button, li', keep });
const DUP_AUTOMATION = (keep) => ({ pattern: '성과평가 진행 현황', scope: '[role="grid"]', row: '[role="row"]', keep });
// 사이드바 '최근 항목' 에 이전 시도(탐색)가 남긴 같은 이름의 자동화 대화 — 이 랩에서 만들기 전에는 모두 가려요
const DUP_RECENT = (keep) => ({ pattern: '^주간 성과평가', scope: '[role="navigation"]', row: 'a, li', keep });
// Cowork 답변에 나올 수 있는 Microsoft 365 데모 테넌트의 가상 인물 이름(주소록에서 가져와 예시로 적는 경우)
const PERSONA_NAMES = ['Daichi Maruyama', 'Hadar Caspit', 'Sasha Ouellet', 'Sonia Rees', 'Omar Bennett'];
// 프로젝트 섹션 공통 개인정보 처리: 서버 오류 안내 줄 숨김 + 같은 이름의 이전 항목 가리기 + 가상 인물 이름 blur
const PROJECT_PRIVACY = ({ project = 1, automation = 1, recent = 1 } = {}) => ({
  hideTexts: PROJECT_ERROR_TEXTS,
  maskNth: [DUP_PROJECT(project), DUP_AUTOMATION(automation), DUP_RECENT(recent)],
  textMasks: PERSONA_NAMES,
});
// Cowork 가 작업 중일 때만 보이는 중지 단추
const COWORK_STOP = (p) => p.getByRole('button', { name: /중지|Stop|중단/ });

const COMPARE_CHAT_COWORK = {
  t: 'compare',
  title: '채팅과 Cowork, 뭐가 달라요?',
  columns: [
    {
      label: '채팅',
      tag: '지금 단계에서 사용',
      icon: 'chat',
      points: ['짧게 묻고 바로 답을 받아요', '프로젝트의 지침과 자료를 바탕으로 해요', '예: 목표 한 줄 정리, 이번 주 할 일 확인'],
      bestFor: '빠르게 확인하거나 정리할 때',
    },
    {
      label: 'Cowork',
      tag: '다음 단계에서 사용',
      icon: 'layers',
      points: ['여러 단계의 일을 통째로 맡기면 끝까지 해 줘요', '결과물이 파일로 만들어져 프로젝트 출력에 쌓여요', '예: 마감 일정 문서 만들기, 주간 자동화'],
      bestFor: '문서를 만들거나 반복 업무를 맡길 때',
    },
  ],
  note: '지금은 짧게 묻는 단계라 채팅을 써요. 문서 만들기와 자동화에서는 Cowork 를 써요.',
};

// 섹션 시작 설명 화면(section.intro) — `finalize` 가 lab.json 의 모든 섹션에 적용해요. 비개발자 대상, 해요체, 짧게.
// 근거: Microsoft Ignite 2026 공식 블로그(2026-11-17) 의 Workspaces / Code / Copilot Managed Runtime / Chat·Cowork 설명
export const sectionIntros = {
  '1-1': {
    title: '작업 영역은 함께 일하는 공간이에요',
    lead: '같은 목표, 같은 자료, 같은 대화를 팀원과 Copilot 이 함께 보며 일하는 곳이에요.',
    blocks: [
      {
        t: 'cards',
        title: '작업 영역에서 할 수 있는 일',
        items: [
          { icon: 'users', title: '함께 쓰는 공간', text: '팀원과 에이전트를 초대해서 한 가지 목표를 같이 진행해요.' },
          { icon: 'folder', title: '자료는 한곳에', text: '파일을 올려 두면 모두가 같은 자료를 보고 일해요.' },
          { icon: 'chat', title: '자료를 알고 답해요', text: '작업 영역 안의 Copilot 은 올려 둔 자료를 바탕으로 답해요.' },
          { icon: 'file', title: '문서까지 바로', text: '새로 만들기로 Word 문서를 만들고 함께 고쳐요.' },
        ],
      },
      { t: 'p', html: '이번 실습에서는 인사팀이 <b>신규 입사자 온보딩 자료</b>를 작업 영역에서 함께 만들어 봐요.' },
      { t: 'note', tone: 'info', html: '작업 영역은 Copilot 노트북이 발전한 기능이에요. 조직 설정에 따라 보이지 않을 수 있어요.' },
    ],
    startLabel: '작업 영역 시작하기',
  },
  '1-2': {
    title: '말로 설명하면 앱이 만들어져요',
    lead: 'Copilot 코드는 원하는 앱이나 대시보드를 말로 설명하면 만들어 줘요. 개발을 몰라도 괜찮아요.',
    blocks: [
      {
        t: 'cards',
        title: '코드가 편한 이유',
        items: [
          { icon: 'sparkle', title: '말로 요청해요', text: '만들고 싶은 걸 일상 말로 적으면 Copilot 이 방법을 골라 만들어요.' },
          { icon: 'refresh', title: '바로 고쳐요', text: '마음에 안 들면 말로 다시 요청해요. 코드를 직접 만질 필요가 없어요.' },
          { icon: 'users', title: '문서처럼 공유해요', text: '만든 앱은 Word 문서를 공유하듯 동료에게 보낼 수 있어요.' },
        ],
      },
      {
        t: 'flow',
        title: '만든 앱은 어디서 돌아가요?',
        items: [
          { icon: 'keyboard', title: '내가 요청', text: '원하는 앱을 말로 설명해요' },
          { icon: 'code', title: 'Copilot 이 생성', text: '화면과 기능을 만들어요' },
          { icon: 'cloud', title: 'Microsoft 가 운영', text: '호스팅과 관리를 맡아 줘요' },
          { icon: 'link', title: '팀과 공유', text: '링크나 초대로 보내요' },
        ],
      },
      { t: 'note', tone: 'tip', html: '앱은 우리 조직 안에서 안전하게 호스팅되고(<b>Copilot Managed Runtime</b>), IT 담당자는 Microsoft 365 관리 센터에서 모든 앱을 보고 관리해요. 서버나 배포는 몰라도 돼요.' },
    ],
    startLabel: '코드 시작하기',
  },
  '1-3': {
    title: '프로젝트는 한 가지 일을 이어 가는 공간이에요',
    lead: '지침, 자료, 대화, 결과물, 자동화가 한곳에 모이고, 안에서 하는 모든 대화가 같은 맥락을 기억해요.',
    blocks: [
      {
        t: 'cards',
        title: '프로젝트에 모이는 것',
        items: [
          { icon: 'bulb', title: '지침', text: '이 프로젝트에서 항상 지킬 규칙을 적어 둬요.' },
          { icon: 'file', title: '자료', text: '가이드 같은 문서를 넣어 두면 대화가 참고해요.' },
          { icon: 'chat', title: '대화', text: '프로젝트 안의 대화가 쌓여서 나중에 이어 갈 수 있어요.' },
          { icon: 'layers', title: '출력', text: 'Cowork 가 만든 문서가 파일로 모여요.' },
          { icon: 'clock', title: '자동화', text: '반복되는 확인을 일정에 맞춰 맡겨요.' },
        ],
      },
      { t: 'p', html: '몇 주에서 몇 달 이어지는 업무나, 매주 같은 자료로 하는 보고에 잘 맞아요.' },
      { t: 'note', tone: 'info', html: '작업 영역은 팀원과 에이전트가 함께 쓰는 곳이고, 프로젝트는 한 가지 일의 지침, 자료, 결과물을 모아 이어 가는 곳이에요.' },
    ],
    startLabel: '프로젝트 시작하기',
  },
};

// Word(Office in Copilot) 는 cross-origin iframe 이라 화면 좌표로 누릅니다. (뷰포트 1600×1000 기준 — 레이아웃이 바뀌면 여기만 고치세요)
// 문서 영역은 가운데 패널(x 492~1200)이고, 아래 값은 실제 캡처 프레임에서 잰 값이에요.
const WORD = {
  accept: [750, 941, 78, 34], // 문서 아래쪽에 뜨는 "완료 | 실행 취소" 막대의 "완료"
  title: [592, 285, 490, 62], // 문서 맨 위 큰 제목의 마지막 줄 — 눌러서 End 로 제목 문단 끝에 이어 써요 (제목 길이가 달라지면 이 값을 다시 재세요)
  reviewTab: [760, 124, 32, 24],
  newComment: [715, 163, 30, 28],
  commentBox: [897, 299, 256, 47], // 새 메모를 누르면 열리는 입력 상자
  // 문서 상단(제목 줄 오른쪽)에 협업자(공동 작업자) 아이콘을 합성할 자리 — 실제로 표시되지 않을 때만 사용
  presence: { x: 955, y: 77, avatars: [{ initials: 'AE' }, { initials: 'JM' }], size: 26, overlap: 4 },
  // 메모 카드의 작성자(계정 표시명) 영역: 입력 전 카드 / 게시된 카드 — 이미지에서 blur
  authorBlur: { editing: { x: 893, y: 256, w: 170, h: 34 }, posted: { x: 893, y: 296, w: 170, h: 34 } },
};

export const writeLabMeta = () =>
  writeMeta(LAB, {
    title: 'Copilot 슈퍼앱: HR 팀 업무 시나리오',
    subtitle: `신입 온보딩 · HR 현황 대시보드 · 성과평가 운영을 직접 눌러 보며 익혀요 (실제 화면 캡처 ${CAPTURED_AT})`,
    capturedAt: CAPTURED_AT,
    status: 'published',
    version: '2.1.0',
    thumbnailFromStep: '1-2-07',
    labMeta: {
      capture: {
        tool: 'tools/capture',
        viewport: '1600x1000',
        locale: 'ko-KR',
        note: '제품 화면은 자주 바뀌어요. 재캡처 방법은 tools/capture/README.md',
        notes: [
          '프로젝트(1-3): 데모 테넌트의 프로젝트 저장소 서버 오류로 지침 저장과 컨텍스트 파일 목록 로드가 실패했어요. 오류 안내 줄은 화면에서 숨기고 캡처했어요.',
          '프로젝트(1-3)의 Cowork 문서 만들기와 자동화 예약은 실제로 실행한 화면이에요. 관련 메일과 일정이 없는 데모 환경이라 Copilot 은 예시 일정으로 문서를 만들었고, 자동화 첫 실행은 확인된 항목이 없다고 답했어요.',
          '이름, 계정, 테넌트 정보와 이전 캡처의 항목은 blur 처리했어요.',
        ],
      },
      scenario: 'Contoso 가상 회사 HR 팀: 신입 온보딩 작업 영역 / HR 현황 대시보드(코드) / 하반기 성과평가 운영 프로젝트',
    },
  });

// ---------- 공통 선택자 ----------
const sideLink = (name) => (p) => p.getByRole('navigation').first().getByRole('link', { name, exact: true }).first();
const tab = (name) => (p) => p.getByRole('tab', { name, exact: true }).first();
const btn = (name, opts = {}) => (p) => p.getByRole('button', { name, ...opts }).first();
// Code 의 앱 미리 보기는 powerapps 도메인의 iframe 안에 있어요. 역할(role)이 앱마다 달라서 텍스트로 찾아요.
const preview = (p) => p.frames().find((f) => /powerapps/.test(f.url()));
const previewBtn = (text) => (p) => preview(p).locator('button, [role="radio"], [role="tab"], [role="checkbox"], [role="option"]').filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) });

async function scrollPreviewTop(p) {
  const f = preview(p);
  if (!f) return;
  await f.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0;
  });
  await sleep(600);
}

const untilVisible = (locatorFn, timeoutMs = 4 * 60 * 1000) => async (page) => {
  await locatorFn(page).first().waitFor({ state: 'visible', timeout: timeoutMs });
  await sleep(1500);
};

// 자동화 확인 카드(`예약` 버튼)가 뜰 때까지 기다려요. Copilot 이 메일 발송 도구가 들어간 2단계 승인 카드(`다음`)를 제안하면
// 메일이 실제로 나갈 수 있으니 승인하지 않고 취소한 뒤 멈춰요(다시 실행하면 보통 조회 도구만 든 카드가 나와요).
const untilScheduleCard = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 3 * 60 * 1000) {
    if (await page.getByRole('button', { name: /^예약/ }).count()) {
      await sleep(1500);
      return;
    }
    if ((await page.getByText(/SendEmail|SendMail/).count()) || (await page.getByRole('button', { name: '다음', exact: true }).count())) {
      await page.getByRole('button', { name: /^취소/ }).first().click().catch(() => {});
      throw new Error('Copilot 이 메일 발송 도구가 든 자동화를 제안해서 취소했어요. 같은 명령(--section 1-3 --resume)으로 다시 실행하세요.');
    }
    await sleep(2000);
  }
  throw new Error('자동화 확인 카드가 나타나지 않았어요(시간 초과).');
};

const untilGone = (locatorFn, timeoutMs = 8 * 60 * 1000) => async (page) => {
  const loc = locatorFn(page);
  const t0 = Date.now();
  await sleep(1500);
  while (Date.now() - t0 < timeoutMs) {
    if (!(await loc.count())) return;
    await sleep(3000);
  }
  throw new Error('생성이 끝나지 않았어요(시간 초과).');
};

async function newPage(rec, url = HOME) {
  await rec.goto(url, { settleMs: 5000 });
  await rec.page.waitForLoadState('domcontentloaded');
  await sleep(2500);
  // 홈 입력창에 이전 작업의 임시 글이 남아 있으면 지우고, 직전에 Cowork 로 바꿨다면 기본인 채팅으로 되돌려요 (새 학습자의 첫 화면과 같게)
  const mode = rec.page.getByRole('radio', { name: '채팅', exact: true }).first();
  if ((await mode.count()) && (await mode.getAttribute('aria-checked')) === 'false') {
    await mode.click({ force: true }).catch(() => {});
    await sleep(800);
  }
  const box = rec.page.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }).first();
  if (await box.count()) {
    const text = ((await box.innerText().catch(() => '')) || '').trim();
    if (text) {
      await box.click();
      await rec.page.keyboard.press('Control+A');
      await rec.page.keyboard.press('Delete');
      await sleep(600);
    }
  }
}

const OS_MESSAGE = (html) => ({ t: 'note', tone: 'tip', html: `<b>Copilot = 업무 OS</b> — ${html}` });

// =====================================================================
export const sections = {
  // ---------------------------------------------------------------- 1-1
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '신입 온보딩 작업 영역',
      summary: '온보딩 체크리스트를 작업 영역에 올리고, 안내문과 30-60-90일 계획을 Copilot 과 함께 만들고 검토해요.',
      estMinutes: 16,
    });
    await newPage(rec);
    // 같은 이름의 작업 영역이 이전 캡처로 이미 있으면 새로 만들기 전 목록 화면에 섞여 보이지 않게 가려요 (만들기 직전까지만)
    rec.privacyExtra = { names: [WS_NAME] };
    let s = rec.step({
      id: '1-1-01',
      title: '홈과 코드, 두 가지 모드',
      url: 'copilot.cloud.microsoft/home',
      body: [
        { t: 'p', html: '인사팀 업무는 문서 작성, 데이터 확인, 일정 운영이 섞여 있어요. Copilot 은 이 모두를 한 화면에서 다뤄요. 왼쪽 위의 <b>홈 | 코드</b> 토글로 두 모드를 오갈 수 있어요.' },
        { t: 'ul', items: ['<b>홈</b>: 채팅과 Cowork 로 문서·메일·일정 업무를 맡겨요.', '<b>코드</b>: 데이터를 올리고 말로 설명하면 대시보드와 앱을 만들어 줘요.'] },
        { t: 'note', tone: 'info', html: '먼저 <b>코드</b>를 눌러 보고, 다시 <b>홈</b>으로 돌아와요.' },
      ],
    });
    await s.click(tab('코드'), { label: '코드 탭', hint: '왼쪽 위 "홈 | 코드" 토글에서 오른쪽 "코드"예요.', settleMs: 3500 });
    await s.click(tab('홈'), { label: '홈 탭', hint: '같은 토글의 왼쪽 "홈"이에요.', settleMs: 3500 });

    s = rec.step({
      id: '1-1-02',
      title: '검색: 회사 안의 모든 것 찾기',
      url: 'copilot.cloud.microsoft/search',
      body: [{ t: 'p', html: '<b>검색</b>은 파일·메일·모임·채팅을 한 번에 찾아 줘요. 규정 문서나 지난 공지를 찾을 때 쓰세요.' }],
    });
    await s.click(sideLink('검색'), { label: '검색 메뉴', hint: '왼쪽 메뉴에서 돋보기 아이콘 옆 "검색"이에요.', settleMs: 3500 });

    s = rec.step({
      id: '1-1-03',
      title: '라이브러리: 만든 결과가 모이는 곳',
      url: 'copilot.cloud.microsoft/library',
      body: [{ t: 'p', html: 'Copilot 이 만든 문서·프레젠테이션·페이지가 <b>라이브러리</b>에 모여요.' }],
    });
    await s.click(sideLink('라이브러리'), { label: '라이브러리 메뉴', hint: '검색 바로 아래 "라이브러리"예요.', settleMs: 3500 });

    s = rec.step({
      id: '1-1-04',
      title: '자동화: 반복 업무 맡기기',
      url: 'copilot.cloud.microsoft/cowork',
      body: [{ t: 'p', html: '<b>자동화</b>는 "매주 월요일에 진행 현황 요약하기"처럼 반복되는 인사 업무를 맡겨 두는 곳이에요. 세 번째 섹션에서 직접 써 봐요.' }],
    });
    await s.click(sideLink('자동화'), { label: '자동화 메뉴', hint: '라이브러리 아래 순환 화살표 아이콘의 "자동화"예요.', settleMs: 5000 });

    s = rec.step({
      id: '1-1-05',
      title: '플러그 인: 도구 연결하기',
      url: 'copilot.cloud.microsoft/plugins',
      body: [{ t: 'p', html: '<b>플러그 인</b>으로 회사가 쓰는 인사·근태·채용 서비스에 Copilot 을 연결해요.' }],
    });
    await s.click(sideLink('플러그 인'), { label: '플러그 인 메뉴', hint: '자동화 아래 "플러그 인"이에요.', settleMs: 4500 });

    s = rec.step({
      id: '1-1-06',
      title: '에이전트: 역할이 있는 도우미',
      url: 'copilot.cloud.microsoft/agents',
      body: [{ t: 'p', html: '<b>에이전트</b>는 Word, PowerPoint, Planner 처럼 맡은 일이 정해진 도우미예요. 눌러서 목록을 확인해 보세요.' }],
    });
    await s.click(btn('에이전트', { exact: true }), { label: '에이전트 메뉴', hint: '플러그 인 아래 "에이전트"예요.', settleMs: 2500 });

    s = rec.step({
      id: '1-1-07',
      title: '작업 영역: 사람과 에이전트가 함께 일하는 곳',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [
        { t: 'p', html: '<b>작업 영역</b>에는 파일, 모임, 사람, 에이전트를 한곳에 모아 팀이 함께 일할 수 있어요. 신입 온보딩처럼 여러 부서가 얽힌 일에 잘 맞아요.' },
        { t: 'note', tone: 'info', html: '아래쪽 <b>프로젝트</b> 영역은 이 실습의 세 번째 섹션에서 다뤄요.' },
      ],
    });
    await s.click(sideLink('작업 영역'), { label: '작업 영역 메뉴', hint: '에이전트 아래 "작업 영역"이에요.', settleMs: 6000, after: () => sleep(2500) });

    // --- 작업 영역 만들기
    s = rec.step({
      id: '1-1-08',
      title: '새 작업 영역 만들기',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [{ t: 'p', html: '하반기 신규 입사자 온보딩을 운영할 공간을 만들어요. 점선 카드 <b>작업 영역 만들기</b>를 눌러요.' }],
    });
    await s.click(btn('작업 영역 만들기'), { label: '작업 영역 만들기 카드', hint: '화면 왼쪽 위의 점선 카드(+)예요.', settleMs: 3000 });

    const dlg = (p) => p.getByRole('dialog', { name: '공유 작업 영역 만들기' });
    rec.privacyExtra = {}; // 이름을 직접 입력하는 화면부터는 가리지 않아요
    s = rec.step({
      id: '1-1-09',
      title: '이름 정하기',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [
        { t: 'p', html: '작업 영역 이름을 <b>직접 입력</b>하세요. (Contoso 가상 회사 예시예요)' },
        { t: 'copy', label: '입력할 이름', text: WS_NAME },
      ],
    });
    await s.input((p) => dlg(p).getByRole('textbox', { name: '작업 영역 이름' }), WS_NAME, { label: '작업 영역 이름 칸', hint: '대화상자 맨 위, "이름 추가"라고 쓰인 큰 글씨 자리예요.', match: 'normalized' });

    s = rec.step({
      id: '1-1-10',
      title: '목표 적기',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [
        { t: 'p', html: '이 팀이 무엇을 이루려는지 한두 문장으로 적어요. Copilot 은 이 목표를 기억하고 이후 작업에 반영해요.' },
        { t: 'copy', label: '입력할 목표', text: WS_GOAL },
      ],
    });
    await s.input((p) => dlg(p).getByRole('textbox', { name: '팀이 달성하려는 목표는 무엇인가요?' }), WS_GOAL, { label: '목표 입력칸', hint: '"팀이 달성하려는 목표는 무엇인가요?" 아래의 네모 칸이에요.', match: 'normalized' });

    s = rec.step({
      id: '1-1-11',
      title: '함께할 동료 초대하기',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [
        { t: 'p', html: '<b>사람 또는 팀 초대</b>에서 온보딩에 참여할 동료를 찾아 추가해요. 사람뿐 아니라 채널·그룹도 초대할 수 있어요.' },
        { t: 'copy', label: '검색할 이름', text: 'Adil' },
        { t: 'note', tone: 'info', html: '목록에서 <b>Adil Eli</b> 를 눌러 추가하세요. (데모 테넌트의 가상 사용자예요)' },
      ],
    });
    await s.click((p) => dlg(p).getByRole('button', { name: 'Add people, channel, or group' }), { label: '사람 추가 버튼', hint: '내 아이콘(MA) 옆의 사람+ 모양 동그라미예요.', settleMs: 1200 });
    await s.input((p) => dlg(p).getByRole('combobox'), 'Adil', { label: '사람 검색칸', hint: '방금 열린 검색칸에 이름 일부를 입력해요.', match: 'contains', settleMs: 2500 });
    await s.click((p) => dlg(p).getByRole('option', { name: /Adil Eli/ }), { label: 'Adil Eli', hint: '검색 결과 목록에서 "Adil Eli" 를 눌러요.', settleMs: 1500 });

    s = rec.step({
      id: '1-1-12',
      title: '체크리스트 올리기 (실제 파일 선택 창)',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [
        { t: 'p', html: '<b>콘텐츠 추가</b>에서 <b>파일 업로드</b>를 누르면 <b>내 PC 의 진짜 파일 선택 창</b>이 열려요. <code>신규입사자 온보딩 체크리스트</code> 를 골라 <b>열기</b>를 눌러요.' },
        { t: 'note', tone: 'warn', html: '비슷한 이름의 다른 인사 문서(취업규칙 개정안, 면접 일정)가 함께 보여요. 이름을 꼭 확인하세요.' },
      ],
    });
    await s.click((p) => dlg(p).getByRole('button', { name: '콘텐츠 추가' }), { label: '콘텐츠 추가 버튼', hint: '"Add files, meetings, and more" 아래 점선 + 동그라미예요.', settleMs: 1800 });
    await s.pick({
      kind: 'file',
      trigger: (p) => dlg(p).getByRole('button', { name: '파일 업로드' }),
      triggerLabel: '파일 업로드 버튼',
      triggerHint: '검색칸 아래 탭 줄 오른쪽 끝, 위쪽 화살표(↑) 아이콘이에요.',
      dir: sampleDir(),
      name: WS_FILE,
      label: '신규입사자 온보딩 체크리스트 파일',
      hint: '목록에서 "신규입사자 온보딩 체크리스트" 라는 이름의 Word 문서예요.',
      targetText: WS_FILE,
      confirmLabel: '열기',
    });

    s = rec.step({
      id: '1-1-13',
      title: '작업 영역 만들기 완료',
      url: 'copilot.cloud.microsoft/workspaces',
      body: [{ t: 'p', html: '이름, 목표, 동료, 체크리스트가 준비됐어요. <b>만들기</b>를 누르면 Copilot 이 파일을 읽고 작업 영역의 첫 활동을 정리해 줘요.' }],
    });
    await s.click((p) => dlg(p).getByRole('button', { name: '만들기' }), {
      label: '만들기 버튼',
      hint: '대화상자 오른쪽 아래 검은색 "만들기" 버튼이에요.',
      wait: { label: '작업 영역을 준비하고 파일을 읽는 중…', afterMs: 1500, ms: 3000 },
      settleMs: 9000,
      after: async (p) => {
        await p.waitForURL(/\/workspaces\/[A-Za-z0-9]/, { timeout: 60000 }).catch(() => {});
        await sleep(8000);
        // 처음 한 번 뜨는 "채팅 범위 설정 변경" 안내 말풍선은 닫아 둬요.
        const ok = p.getByRole('dialog', { name: '채팅 범위 설정 변경' }).getByRole('button', { name: '확인', exact: true });
        if (await ok.count()) await ok.click().catch(() => {});
        await sleep(1500);
      },
    });

    // --- 작업 영역 안에서 새 문서 만들기 (오른쪽 패널의 "새로 만들기")
    const wsNav = (p) => p.getByRole('navigation', { name: '작업 영역' });
    s = rec.step({
      id: '1-1-14',
      title: '작업 영역에서 바로 새로 만들기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '오른쪽 패널에 방금 올린 체크리스트가 <b>콘텐츠</b>로 보여요. 이 자료를 바탕으로 새 결과물을 만들려면 <b>새로 만들기</b>를 눌러요.' },
        { t: 'note', tone: 'info', html: '앱을 옮겨 다니지 않고, 작업 영역 안에서 곧바로 문서를 만들 수 있어요.' },
      ],
    });
    await s.click((p) => wsNav(p).getByRole('button', { name: '새로 만들기' }), { label: '새로 만들기', hint: '오른쪽 패널 맨 위, Pulse·최근 항목 아래의 "새로 만들기"예요.', settleMs: 2000 });

    s = rec.step({
      id: '1-1-15',
      title: 'Copilot 이 만들어 주는 결과물 종류',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '열린 메뉴에서 Copilot 이 만들 수 있는 결과물을 고를 수 있어요.' },
        { t: 'ul', items: ['<b>페이지 · 채팅</b>: 정리된 페이지, 자료를 보며 나누는 대화', '<b>문서 · 프레젠테이션 · 통합 문서</b>: Word, PowerPoint, Excel 파일', '<b>보고서 · 마인드맵 · 인포그래픽</b>: 자료를 구조화하거나 시각화', '<b>학습 가이드 · 오디오 개요</b>: 교육·학습용 요약'] },
        { t: 'p', html: '신입 안내문은 Word 로 배포할 거라서 <b>문서</b>를 골라요.' },
      ],
    });
    await s.click((p) => p.getByRole('menuitem', { name: '문서', exact: true }), { label: '문서', hint: '열린 메뉴의 세 번째 묶음 맨 위, Word 아이콘이 있는 "문서"예요.', settleMs: 2500 });

    s = rec.step({
      id: '1-1-16',
      title: '안내문과 30-60-90일 계획 요청하기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '<b>문서</b>를 고르자마자 빈 Word 문서가 작업 영역 <b>콘텐츠</b>에 만들어지고 가운데에 열렸어요. 왼쪽 Copilot 입력창에 요청하면 Copilot 이 이 문서에 직접 써 넣어요.' },
        { t: 'p', html: '올린 체크리스트를 근거로 쓰도록, 아래 문장을 <b>직접 입력</b>하세요.' },
        { t: 'copy', label: '입력할 프롬프트', text: WS_PROMPT },
        { t: 'ul', items: ['"업로드한 체크리스트"라고 말하면 작업 영역의 파일을 근거로 써요.', '복사해서 붙여 넣어도 괜찮아요.'] },
      ],
    });
    await s.input((p) => p.getByRole('textbox', { name: '메시지 Copilot' }), WS_PROMPT, { label: 'Copilot 입력창', hint: '화면 왼쪽 아래 "메시지 Copilot" 둥근 입력창이에요.', match: 'normalized', typeDelay: 8 });

    s = rec.step({
      id: '1-1-17',
      title: '보내고 문서가 채워질 때까지 기다리기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 체크리스트를 읽고 문서를 <b>직접 작성해 넣어요</b>. 1~2분 정도 걸려요.' },
        { t: 'note', tone: 'info', html: '진행 단계가 왼쪽에 보이고, 작성이 끝나면 가운데 문서에 내용이 나타나요.' },
      ],
    });
    await s.click(btn('보내기', { exact: true }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표 버튼이에요.',
      wait: {
        label: 'Copilot 이 체크리스트를 읽고 문서를 작성하는 중…',
        afterMs: 9000,
        ms: 6000,
        // 서비스가 멈춰 응답이 오지 않으면(Microsoft 365 데모 테넌트에서 한 번 15분 넘게 멈췄어요) 중지 → 새 채팅 → 같은 요청을 다시 보내요
        until: async (p) => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await untilGone((q) => q.getByRole('button', { name: 'Stop', exact: true }), 5 * 60 * 1000)(p);
              return;
            } catch {
              rec.log(`    ! 문서 생성이 5분 넘게 멈췄어요. 중지하고 다시 요청해요(${attempt + 1}/3).`);
              rec.warnings.push('문서 생성이 멈춰 다시 요청함');
              await p.getByRole('button', { name: 'Stop', exact: true }).click().catch(() => {});
              await sleep(3000);
              await p.getByRole('button', { name: '새 채팅' }).first().click();
              await sleep(3000);
              await p.getByRole('textbox', { name: '메시지 Copilot' }).click();
              await p.keyboard.type(WS_PROMPT, { delay: 8 });
              await p.getByRole('button', { name: '보내기', exact: true }).click();
              await sleep(6000);
            }
          }
          throw new Error('문서 생성이 반복해서 멈췄어요.');
        },
      },
      settleMs: 8000,
    });

    // --- Word 에서 함께 편집 + 협업자 아이콘
    s = rec.step({
      id: '1-1-18',
      title: 'Copilot 이 쓴 내용 확인하고 완료하기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '문서에 안내문과 30-60-90일 계획이 채워졌어요. 문서 아래의 <b>완료 | 실행 취소</b> 막대에서 마음에 들면 <b>완료</b>를 눌러 확정해요.' },
        { t: 'note', tone: 'warn', html: 'Copilot 이 만든 내용은 항상 사람이 검토해야 해요. 담당 부서와 기한이 체크리스트와 같은지 확인하세요.' },
      ],
    });
    await s.click(WORD.accept, { label: '완료 버튼', hint: '문서 아래쪽에 떠 있는 검은색 "완료" 버튼이에요.', settleMs: 2500 });

    s = rec.step({
      id: '1-1-19',
      title: 'Word 에서 바로 고치기 (Office in Copilot)',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '앱을 옮기지 않고 <b>가운데 Word 화면</b>에서 바로 고칠 수 있어요. 인사팀 검토본이라는 표시를 제목에 붙여 볼게요.' },
        { t: 'p', html: '큰 글씨 제목의 <b>마지막 줄 끝</b>을 눌러 아래 문구를 <b>직접 입력</b>해 보세요.' },
        { t: 'copy', label: '이어서 쓸 문구', text: WORD_EDIT.trim() },
      ],
    });
    await s.input(WORD.title, WORD_EDIT, { label: '문서 제목 마지막 줄', hint: '가운데 Word 화면 맨 위, 큰 글씨 제목의 두 번째 줄 끝이에요. 눌러서 커서를 둔 뒤 입력해요.', match: 'contains', keysBefore: ['End'], settleMs: 2500 });

    s = rec.step({
      id: '1-1-20',
      title: '메모(댓글) 남기기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '동료가 볼 수 있도록 <b>검토 → 새 메모</b>로 확인이 필요한 곳을 남겨요.' },
        { t: 'copy', label: '남길 메모', text: WORD_COMMENT },
      ],
    });
    await s.click(WORD.reviewTab, { label: '검토 탭', hint: '문서 위쪽 메뉴 줄에서 "검토"예요.', settleMs: 2000 });
    await s.click(WORD.newComment, { label: '새 메모 버튼', hint: '검토 메뉴 줄의 말풍선+ 아이콘이에요.', settleMs: 2500 });
    await s.input(WORD.commentBox, WORD_COMMENT, { label: '메모 입력칸', hint: '방금 열린 메모 상자의 입력칸에 입력해요.', match: 'contains', noClick: true, preDelay: 1200, settleMs: 2000, keysAfter: ['Control+Enter'] });
    // Word 는 cross-origin iframe 이라 DOM 으로 못 가려요. 메모 작성자(계정 표시명)를 이미지에서 가려요 (입력 전 프레임, 게시 후 프레임)
    await rec.blurSaved(s, [WORD.authorBlur.editing]);

    // 협업자(공동 작업자) 아이콘: 실제로 표시되면 그대로 쓰고, 표시되지 않으면 사용자가 허용한 범위(아이콘만)로 합성해요.
    const realPresence = await rec.page
      .frames()
      .find((f) => /wordeditorframe/.test(f.url()))
      ?.locator('[class*="presence" i], [aria-label*="Adil" i], [data-automation-id*="presence" i]')
      .count()
      .catch(() => 0);
    if (!realPresence) {
      await rec.synthesize(async (file) => {
        await blurRegions(file, [WORD.authorBlur.posted]);
        await addPresenceAvatars(file, WORD.presence);
      }, {
        kind: 'presence-avatars',
        reason: '데모 테넌트에서 두 번째 사용자 세션을 열 수 없어 공동 작업자 아이콘이 실제로 표시되지 않아, 문서 상단에 가상 이니셜 아바타만 합성했어요(나머지 화면은 실제 캡처).',
      });
    } else {
      await rec.blurPending([WORD.authorBlur.posted]);
    }
    s = rec.step({
      id: '1-1-21',
      title: '함께 편집하는 사람 확인하기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '문서 상단의 동그란 아이콘은 <b>지금 이 문서를 함께 보고 있는 사람</b>이에요. 같은 문서를 여러 명이 동시에 고쳐도 서로의 변경이 바로 반영돼요.' },
        { t: 'p', html: '오른쪽 위의 <b>구성원</b> 버튼에서는 이 작업 영역에 누가 있는지, 어떻게 공유됐는지 확인할 수 있어요.' },
        { t: 'note', tone: 'info', html: '함께 편집하는 사람은 이렇게 상단에 아이콘으로 표시돼요.' },
      ],
    });
    await s.click((p) => p.getByRole('button', { name: /^구성원 \d+명/ }), { label: '구성원 및 공유 보기', hint: '화면 오른쪽 위, 동그란 이니셜 아바타 옆의 사람 모양 버튼이에요.', settleMs: 3500 });

    s = rec.step({
      id: '1-1-22',
      title: '공유 창 닫고 마무리하기',
      url: 'copilot.cloud.microsoft/workspaces/…',
      body: [
        { t: 'p', html: '구성원 목록과 공유 링크를 확인했으면 창을 닫아요.' },
        OS_MESSAGE('체크리스트 업로드, 문서 작성, 검토, 공유까지 앱을 옮기지 않고 한 작업 영역에서 끝냈어요. 사람과 파일과 AI 가 같은 맥락에서 일하는 것이 업무 OS 로서의 Copilot 이에요.'),
      ],
    });
    await s.click((p) => p.getByRole('dialog').getByRole('button', { name: /닫기|Close/ }), { label: '초대 창 닫기(X)', hint: '"이 작업 영역에 초대" 창 오른쪽 위 X 예요.', settleMs: 1500 });
  },

  // ---------------------------------------------------------------- 1-2
  '1-2': async (rec) => {
    rec.beginSection({
      id: '1-2',
      title: 'HR 현황 대시보드',
      summary: '인원·채용·교육 이수 데이터를 올리고, 말로 요청해 HR 현황 대시보드를 만들고 부서 필터를 더해 봐요.',
      estMinutes: 14,
    });
    await newPage(rec);
    rec.privacyExtra = {};

    let s = rec.step({
      id: '1-2-01',
      title: '홈에서 코드로 전환',
      url: 'copilot.cloud.microsoft/home',
      body: [{ t: 'p', html: '매달 엑셀로 만들던 HR 현황 보고를 대시보드로 바꿔 볼게요. 왼쪽 위 토글에서 <b>코드</b>를 눌러요.' }],
    });
    await s.click(tab('코드'), { label: '코드 탭', hint: '왼쪽 위 "홈 | 코드" 토글의 오른쪽이에요.', settleMs: 5000 });

    const attach = async (id, title, name, note) => {
      const st = rec.step({
        id,
        title,
        url: 'copilot.cloud.microsoft/code',
        body: [
          { t: 'p', html: `입력창의 <b>+</b> → <b>이미지 및 파일 업로드</b>를 누르면 <b>내 PC 의 진짜 파일 선택 창</b>이 열려요. <code>${name.replace('.csv', '')}</code> 파일을 골라요.` },
          { t: 'note', tone: 'info', html: `${note} (이름·연락처가 없는 익명 가상 데이터예요)` },
        ],
      });
      await st.click(btn('콘텐츠 추가'), { label: '콘텐츠 추가(+) 버튼', hint: '입력창 왼쪽 아래의 + 아이콘이에요.', settleMs: 1500 });
      await st.pick({
        kind: 'file',
        trigger: (p) => p.getByText('이미지 및 파일 업로드').first(),
        triggerLabel: '이미지 및 파일 업로드 메뉴',
        triggerHint: '+ 를 누르면 나오는 작은 메뉴의 위쪽 화살표(↑) 항목이에요.',
        dir: sampleDir('내부데이터'),
        name,
        label: `${name} 파일`,
        hint: `내부데이터 폴더 안의 "${name.replace('.csv', '')}" 파일이에요.`,
        targetText: `내부데이터\\${name}`,
        confirmLabel: '열기',
        settleMs: 2500,
      });
    };
    await attach('1-2-02', '인원 데이터 올리기 (실제 파일 선택 창)', '인원현황.csv', '사번·부서·직급·입사일·재직 상태와 퇴사 정보가 담긴 인원 데이터예요.');
    await attach('1-2-03', '채용 데이터 올리기', '채용현황.csv', '포지션별 채용 단계(서류·면접·오퍼·입사)와 목표 인원이에요.');
    await attach('1-2-04', '교육 이수 데이터 올리기', '교육이수.csv', '법정 의무교육 등 과정별 대상자와 이수자 수예요.');

    s = rec.step({
      id: '1-2-05',
      title: '한 문장으로 대시보드 요청하기',
      url: 'copilot.cloud.microsoft/code',
      body: [
        { t: 'p', html: '세 파일이 입력창 위에 붙었어요. 보고 싶은 지표를 담아 요청을 <b>직접 입력</b>하세요.' },
        { t: 'copy', label: '입력할 프롬프트', text: CODE_PROMPT },
        { t: 'note', tone: 'info', html: '퇴사 정보는 인원현황 파일에 들어 있어서 월별 퇴사율도 함께 계산해 줘요.' },
      ],
    });
    await s.input((p) => p.getByRole('textbox', { name: '무엇이든 만들기' }), CODE_PROMPT, { label: '요청 입력창', hint: '"무엇이든 만들기" 입력창에 입력해요.', match: 'normalized', typeDelay: 8 });

    s = rec.step({
      id: '1-2-06',
      title: '만드는 과정 지켜보기',
      url: 'copilot.cloud.microsoft/code',
      body: [
        { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 데이터를 살펴보고 코드를 쓰고 앱을 만들어요. 진행 상황이 실시간으로 보여요.' },
        { t: 'note', tone: 'info', html: '약 4~5분 걸려요. 실습에서는 잠깐의 로딩 화면 뒤 완성된 결과로 넘어가요.' },
      ],
    });
    await s.click(btn('메시지 보내기'), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표 버튼이에요.',
      wait: {
        label: '데이터를 살펴보고 HR 대시보드를 만드는 중…',
        afterMs: 40000,
        ms: 7000,
        until: untilGone((p) => p.getByRole('button', { name: '응답 생성 중지' }), 12 * 60 * 1000),
      },
      // 미리 보기가 이전 스크롤 위치에 있을 수 있어서 맨 위(요약 숫자)부터 보여요
      after: (p) => scrollPreviewTop(p),
      settleMs: 6000,
    });

    s = rec.step({
      id: '1-2-07',
      title: '완성된 HR 대시보드 미리 보기',
      url: 'copilot.cloud.microsoft/code/sessions',
      body: [
        { t: 'p', html: '오른쪽 <b>미리 보기</b>에 재직 인원, 누적 퇴사율, 채용 입사/목표, 교육 이수율이 한눈에 모였어요. 아래로 내리면 부서별 인원, 채용 단계, 월별 퇴사율, 교육 이수율 그래프가 이어져요.' },
        { t: 'p', html: '그래프 숫자의 근거는 <b>부서별 인원 표</b>를 눌러 표로 확인할 수 있어요.' },
        { t: 'note', tone: 'info', html: '화면은 요청할 때마다 조금씩 달라질 수 있어요. 실제로 동작하는 앱이에요. Copilot 이 만든 숫자는 원본 CSV 와 한 번 대조해 보세요.' },
      ],
    });
    await s.click(previewBtn('부서별 인원 표'), { label: '부서별 인원 표 펼치기', hint: '"부서별 인원" 그래프 바로 아래, 화살표(⌄)가 붙은 "부서별 인원 표" 줄이에요.', settleMs: 2500 });

    s = rec.step({
      id: '1-2-08',
      title: '말로 고쳐 달라고 하기: 부서 필터',
      url: 'copilot.cloud.microsoft/code/sessions',
      body: [
        { t: 'p', html: '부서 담당자가 자기 부서만 보고 싶어 해요. 아래 <b>후속작업 요청</b> 칸에 바꾸고 싶은 점을 말하면 대시보드가 바로 고쳐져요.' },
        { t: 'copy', label: '입력할 요청', text: CODE_TWEAK },
      ],
    });
    await s.input((p) => p.getByRole('textbox', { name: /후속작업 요청/ }), CODE_TWEAK, { label: '후속 요청 입력칸', hint: '화면 아래 "후속작업 요청 또는 변경 내용 요청" 입력창이에요.', match: 'normalized', typeDelay: 8 });
    await s.click(btn('메시지 보내기'), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표예요.',
      wait: { label: '부서 필터를 적용하는 중…', afterMs: 30000, ms: 6000, until: untilGone((p) => p.getByRole('button', { name: '응답 생성 중지' }), 12 * 60 * 1000) },
      after: (p) => scrollPreviewTop(p),
      settleMs: 8000,
    });

    s = rec.step({
      id: '1-2-09',
      title: '부서 필터로 한 부서만 보기',
      url: 'copilot.cloud.microsoft/code/sessions',
      body: [
        { t: 'p', html: `대시보드 위쪽 <b>부서</b> 선택 칸을 눌러 <b>${DEPT_FILTER}</b> 를 골라 보세요. 요약 숫자, 채용, 퇴사, 교육 이수가 그 부서 기준으로 바뀌어요.` },
        { t: 'note', tone: 'tip', html: '코드를 한 줄도 쓰지 않고, 말로만 기능을 고쳤어요. 이번 요청에서 Copilot 은 부서 선택이 화면 전체에 적용되도록 정리해 줬어요.' },
      ],
    });
    await s.click((p) => preview(p).getByRole('combobox').first(), { label: '부서 선택 칸', hint: '미리 보기 오른쪽 위, "부서" 글자 옆 "전체"라고 쓰인 선택 칸이에요.', settleMs: 1500 });
    await s.click((p) => preview(p).getByRole('option', { name: DEPT_FILTER, exact: true }), { label: `${DEPT_FILTER} 선택`, hint: `열린 목록에서 "${DEPT_FILTER}" 를 눌러요.`, settleMs: 2500 });

    s = rec.step({
      id: '1-2-10',
      title: '팀과 공유하기',
      url: 'copilot.cloud.microsoft/code/sessions',
      body: [
        { t: 'p', html: '마음에 들면 미리 보기 오른쪽 위의 <b>공유</b>로 동료를 초대하고 링크를 만들 수 있어요. (<b>게시</b>를 누르면 팀 전체에 앱으로 배포돼요.)' },
        { t: 'note', tone: 'info', html: '실습에서는 공유 창을 열어 보기만 하고 닫아요. 인사 데이터는 접근 권한이 있는 사람에게만 공유하세요.' },
      ],
    });
    await s.click((p) => p.locator('button[aria-label$="공유"]').last(), { label: '공유 버튼', hint: '미리 보기 오른쪽 위, 화살표가 나가는 모양의 아이콘이에요.', settleMs: 3000 });

    s = rec.step({
      id: '1-2-11',
      title: '공유 창 닫고 마무리하기',
      url: 'copilot.cloud.microsoft/code/sessions',
      body: [
        { t: 'p', html: '공유 창 오른쪽 위의 X 를 눌러 닫아요.' },
        OS_MESSAGE('엑셀 취합과 보고서 편집에 쓰던 시간을, 데이터를 올리고 말로 요청하는 일로 바꿨어요. 데이터, 만드는 도구, 공유가 한곳에 있는 것이 업무 OS 로서의 Copilot 이에요.'),
      ],
    });
    await s.click((p) => p.getByTestId('app-share-dialog').getByRole('button', { name: '닫기' }), { label: '공유 창 닫기(X)', hint: '공유 창 오른쪽 위의 X 예요.', box: [1017, 360, 28, 28], settleMs: 1500 });
  },

  // ---------------------------------------------------------------- 1-3
  '1-3': async (rec) => {
    rec.beginSection({
      id: '1-3',
      title: '하반기 성과평가 운영 프로젝트',
      summary: '프로젝트에 지침과 자료를 모으고, 채팅으로 묻고, Cowork 로 결과물과 주간 자동화를 만들어요.',
      estMinutes: 16,
    });
    await newPage(rec);
    // 같은 이름의 프로젝트가 이전 캡처로 이미 있어도 새로 만들기 전 화면에는 섞여 보이지 않게 사이드바 줄을 가려요
    rec.privacyExtra = PROJECT_PRIVACY({ project: 0, automation: 0, recent: 0 });

    let s = rec.step({
      id: '1-3-01',
      title: '프로젝트 추가하기',
      url: 'copilot.cloud.microsoft/home',
      body: [
        { t: 'p', html: '성과평가는 몇 달에 걸쳐 같은 자료와 일정을 계속 다뤄요. 왼쪽 메뉴의 <b>프로젝트</b> 줄에 마우스를 올리면 <b>+</b> 버튼이 나타나요. 눌러서 새 프로젝트를 만들어요.' },
        { t: 'note', tone: 'info', html: '프로젝트가 하나도 없을 때는 <b>여기에 프로젝트 추가</b> 라는 줄이 대신 보여요. 같은 역할이에요.' },
      ],
    });
    await s.click(btn('새 프로젝트', { exact: true }), { label: '새 프로젝트(+) 버튼', hint: '왼쪽 메뉴의 "프로젝트" 글자 오른쪽 끝에, 마우스를 올리면 나타나는 + 아이콘이에요.', hover: true, force: true, settleMs: 2500 });

    s = rec.step({
      id: '1-3-02',
      title: '프로젝트 이름 정하기',
      url: 'copilot.cloud.microsoft/home',
      body: [
        { t: 'p', html: '이름을 <b>직접 입력</b>하고 <b>만들기</b>를 눌러요.' },
        { t: 'copy', label: '입력할 이름', text: PROJECT_NAME },
      ],
    });
    await s.input((p) => p.getByRole('textbox', { name: '프로젝트 이름' }), PROJECT_NAME, { label: '프로젝트 이름 칸', hint: '"새 프로젝트" 창의 맨 위 입력칸이에요.', match: 'normalized' });
    await s.click(btn('만들기', { exact: true }), {
      label: '만들기 버튼',
      hint: '창 오른쪽 아래 "만들기"예요.',
      settleMs: 6000,
      // 프로젝트가 만들어진 뒤부터는 새 프로젝트(맨 위)만 보이게 하고, 서버 오류 안내 줄은 숨겨요
      after: async () => {
        rec.privacyExtra = PROJECT_PRIVACY({ automation: 0, recent: 0 });
      },
    });

    s = rec.step({
      id: '1-3-03',
      title: '지침 넣기: 이 프로젝트의 규칙',
      url: 'copilot.cloud.microsoft/home/projects',
      body: [
        { t: 'p', html: '오른쪽 위 <b>⋯</b> → <b>지침 편집</b>에서 이 프로젝트에서만 적용할 규칙을 적어 둬요. 평가 내용 같은 민감한 정보는 다루지 않도록 범위도 정해요.' },
        { t: 'copy', label: '입력할 지침', text: PROJECT_INSTRUCTIONS },
        { t: 'note', tone: 'info', html: '실습 캡처 때는 이 데모 환경의 프로젝트 저장소 오류로 <b>저장</b>이 끝까지 되지 않았어요. 일반 환경에서는 저장하면 이 지침이 프로젝트의 모든 대화에 적용돼요.' },
      ],
    });
    await s.click(btn('추가 작업'), { label: '추가 작업(⋯) 버튼', hint: '화면 오른쪽 위 점 세 개(⋯) 버튼이에요.', settleMs: 1500 });
    await s.click((p) => p.getByRole('menuitem', { name: '지침 편집' }), { label: '지침 편집 메뉴', hint: '메뉴의 두 번째 항목이에요.', settleMs: 2000 });
    await s.input((p) => p.getByRole('textbox', { name: '프로젝트 지침' }), PROJECT_INSTRUCTIONS, { label: '지침 입력칸', hint: '"지침 편집" 창의 큰 입력칸이에요.', match: 'normalized', typeDelay: 8 });
    await s.click(btn('저장', { exact: true }), {
      label: '저장 버튼',
      hint: '창 오른쪽 아래 "저장"이에요.',
      settleMs: 2500,
      // Microsoft 365 데모 테넌트에서 프로젝트 저장소 오류로 저장이 실패할 수 있어요. 간격을 두고 몇 번 더 시도하고, 그래도 안 되면 창을 닫고 계속해요.
      after: async (p) => {
        for (let i = 0; i < 4; i++) {
          await sleep(3000);
          if (!(await p.getByRole('alert').filter({ hasText: '저장하지 못했' }).count())) return;
          await sleep(15000 * (i + 1));
          await p.getByRole('button', { name: '저장', exact: true }).click().catch(() => {});
        }
        rec.log('    ! 프로젝트 지침 저장이 서버 오류로 실패했어요(데모 테넌트). 창을 닫고 계속해요.');
        rec.warnings.push('프로젝트 지침 저장 서버 오류 재현');
        await p.getByRole('button', { name: '취소', exact: true }).click().catch(() => {});
        await sleep(1500);
      },
    });

    // --resume 으로 이어 찍을 때는 이전 스텝이 끝난 화면(프로젝트 > 최근 항목 탭)으로 먼저 돌아가요
    if (rec.resuming && !rec.completed.has('1-3-04')) {
      rec.privacyExtra = PROJECT_PRIVACY({ automation: 0, recent: 0 });
      await rec.page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(6000);
      await rec.page.getByText('프로젝트 보기', { exact: true }).first().click().catch(() => {});
      await sleep(4000);
      await rec.page.getByRole('tab', { name: '최근 항목' }).click();
      await sleep(3000);
    }

    s = rec.step({
      id: '1-3-04',
      title: '가이드 넣기: 프로젝트 컨텍스트 (실제 파일 선택 창)',
      url: 'copilot.cloud.microsoft/home/projects',
      body: [
        { t: 'p', html: '<b>프로젝트 컨텍스트</b> 탭에 가이드를 넣어 두면 이 프로젝트의 대화가 참고할 자료가 돼요. <code>하반기 성과평가 운영 가이드</code> 를 골라요.' },
        { t: 'note', tone: 'warn', html: '목록에 다른 인사 문서가 함께 보여요. 이름을 꼭 확인하세요.' },
        { t: 'note', tone: 'info', html: '이 실습 화면은 데모 환경에서 캡처해서, 가이드가 컨텍스트 목록에 올라간 결과 화면은 담지 못했어요.' },
      ],
    });
    await s.click(tab('프로젝트 컨텍스트'), { label: '프로젝트 컨텍스트 탭', hint: '입력창 아래 탭 줄의 오른쪽 탭이에요.', settleMs: 4000 });
    await s.click(btn('프로젝트 컨텍스트에 추가'), { label: '컨텍스트 추가(+) 버튼', hint: '탭 줄 오른쪽 끝의 + 아이콘이에요.', settleMs: 2500 });
    await s.pick({
      kind: 'file',
      trigger: (p) => p.getByRole('button', { name: '이미지 및 파일 업로드' }),
      triggerLabel: '이미지 및 파일 업로드 버튼',
      triggerHint: '창 위쪽 "업로드 옵션" 줄의 첫 번째 버튼이에요.',
      dir: sampleDir(),
      name: PROJECT_FILE,
      label: '하반기 성과평가 운영 가이드 파일',
      hint: '목록에서 "하반기 성과평가 운영 가이드" Word 문서예요.',
      targetText: PROJECT_FILE,
      confirmLabel: '열기',
      maxDecoys: 6,
      settleMs: 3500,
      // 컨텍스트 목록 로드 오류가 화면에 남지 않도록 '최근 항목' 탭으로 돌아가요.
      after: async (p) => {
        await sleep(6000);
        await p.getByRole('tab', { name: '최근 항목' }).click().catch(() => {});
        await sleep(2000);
      },
    });

    s = rec.step({
      id: '1-3-05',
      title: '채팅으로 짧게 물어보기',
      url: 'copilot.cloud.microsoft/home/projects',
      body: [
        { t: 'p', html: '프로젝트 입력창에는 <b>채팅 | Cowork</b> 선택이 있어요. 지금은 짧게 물어볼 거라서 <b>채팅</b>을 골라요.' },
        COMPARE_CHAT_COWORK,
        { t: 'copy', label: '입력할 질문', text: PROJECT_PROMPT },
        { t: 'note', tone: 'info', html: 'Copilot 은 근거가 부족하면 확정하지 않고 "확인이 필요하다"고 알려 줘요. 인사 업무에서는 답에 나온 날짜와 대상을 직접 한 번 더 확인하세요.' },
      ],
    });
    await s.click((p) => p.getByRole('radio', { name: '채팅', exact: true }), { label: '채팅 모드', hint: '입력창 안의 "채팅 | Cowork" 선택에서 "채팅"이에요.', settleMs: 1200, force: true });
    await s.input((p) => p.getByRole('textbox', { name: '채팅 입력' }), PROJECT_PROMPT, { label: '프로젝트 입력창', hint: '프로젝트 이름 아래 큰 입력창이에요.', match: 'normalized', typeDelay: 8 });
    await s.click(btn('보내기', { exact: true }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표예요.',
      wait: { label: 'Copilot 이 답을 만드는 중…', afterMs: 2500, ms: 3000, until: untilVisible((p) => p.getByRole('button', { name: '응답 복사' })) },
      settleMs: 4000,
    });

    s = rec.step({
      id: '1-3-06',
      title: 'Cowork 에 문서 만들기 맡기기',
      url: 'copilot.cloud.microsoft/home/projects',
      body: [
        { t: 'p', html: '이번에는 <b>일을 맡겨</b> 볼게요. <b>프로젝트 보기</b>로 돌아가 입력창에서 <b>Cowork</b>를 고르고, 문서 두 개를 한 번에 요청해요.' },
        { t: 'copy', label: '입력할 요청', text: COWORK_PROMPT },
        { t: 'note', tone: 'info', html: '1~2분 걸려요. 실습에서는 진행 화면을 잠깐 보여 준 뒤 완성된 화면으로 넘어가요.' },
        { t: 'note', tone: 'warn', html: '데모 환경에는 관련 메일과 일정이 없어서 Copilot 이 일반적인 예시 일정으로 문서를 만들었어요. 실제로 쓸 때는 날짜와 담당이 맞는지 꼭 확인하세요.' },
      ],
    });
    await s.click((p) => p.getByText('프로젝트 보기', { exact: true }).first(), { label: '프로젝트 보기', hint: '왼쪽 메뉴 프로젝트 이름 아래, 대화 목록 끝의 "프로젝트 보기"예요.', settleMs: 4000 });
    await s.click((p) => p.getByRole('radio', { name: 'Cowork', exact: true }), { label: 'Cowork 모드', hint: '입력창 안의 "채팅 | Cowork" 선택에서 "Cowork"예요.', settleMs: 1200, force: true });
    await s.input((p) => p.getByRole('textbox', { name: '채팅 입력' }), COWORK_PROMPT, { label: '프로젝트 입력창', hint: '프로젝트 이름 아래 큰 입력창이에요.', match: 'normalized', typeDelay: 8 });
    await s.click(btn('보내기', { exact: true }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표예요.',
      wait: { label: 'Cowork 가 단계를 나눠 문서를 만드는 중…', afterMs: 25000, ms: 6000, until: untilGone(COWORK_STOP, 8 * 60 * 1000) },
      settleMs: 5000,
    });

    s = rec.step({
      id: '1-3-07',
      title: '출력 탭에서 결과물 모아 보기',
      url: 'copilot.cloud.microsoft/home/projects',
      body: [
        { t: 'p', html: 'Cowork 가 만든 문서는 오른쪽 <b>출력</b> 목록에도 보여요. 이 파일들은 프로젝트의 <b>출력</b> 탭에 모여요.' },
        { t: 'p', html: '<b>프로젝트 보기 → 출력</b>을 열고, 문서를 눌러 바로 열어 봐요. Word 에서 열려서 그 자리에서 확인하고 고칠 수 있어요.' },
        { t: 'note', tone: 'tip', html: '프로젝트에서 만든 결과물이 계속 쌓여서, 나중에 어떤 파일을 만들었는지 한곳에서 찾을 수 있어요.' },
      ],
    });
    await s.click((p) => p.getByText('프로젝트 보기', { exact: true }).first(), { label: '프로젝트 보기', hint: '왼쪽 메뉴 프로젝트 이름 아래의 "프로젝트 보기"예요.', settleMs: 4000 });
    await s.click(tab('출력'), { label: '출력 탭', hint: '입력창 아래 탭 줄의 가운데 탭이에요. 이 프로젝트에서 만든 결과물이 여기에 모여요.', settleMs: 9000 });
    await s.click((p) => p.locator('button[data-telemetry-id="ProjectDetailView.HomeOutputTile"]').first(), { label: '마감 일정 문서', hint: '출력 탭의 첫 번째 문서 카드예요. 눌러서 열어요.', settleMs: 8000 });

    // --resume 으로 이어 찍을 때는 이전 스텝이 끝난 화면(Word 가 열린 프로젝트 출력)까지 돌아가요
    if (rec.resuming && rec.completed.has('1-3-07') && !rec.completed.has('1-3-08')) {
      rec.privacyExtra = PROJECT_PRIVACY({ automation: 0, recent: 0 });
      await rec.page.goto(HOME, { waitUntil: 'domcontentloaded' });
      await sleep(6000);
      await rec.page.locator('[role="navigation"]').getByText(PROJECT_NAME, { exact: true }).first().click();
      await sleep(4000);
      await rec.page.getByText('프로젝트 보기', { exact: true }).first().click();
      await sleep(4000);
      await rec.page.getByRole('tab', { name: '출력' }).click();
      await sleep(4000);
      await rec.page.locator('button[data-telemetry-id="ProjectDetailView.HomeOutputTile"]').first().click();
      await sleep(8000);
    }

    s = rec.step({
      id: '1-3-08',
      title: '반복 업무는 자동화로 맡기기',
      url: 'copilot.cloud.microsoft/cowork',
      body: [
        { t: 'p', html: '성과평가 기간에는 같은 현황 확인이 매주 반복돼요. <b>자동화 → 추가 → Cowork로 만들기</b>를 누르면, 반복할 일을 말로 설명해서 맡길 수 있어요.' },
        { t: 'copy', label: '입력할 요청', text: AUTOMATION_PROMPT },
        { t: 'note', tone: 'info', html: '이 단계는 채팅이 아니라 <b>Cowork</b>예요. 여러 단계를 알아서 반복하는 일이라서요. 입력창에 미리 적힌 안내 문장은 지우고 위 요청으로 바꿔 입력해요. 자동으로 메일이 나가지 않도록 "메일은 보내지 말고" 라는 말도 함께 적었어요.' },
      ],
    });
    // 이전 캡처가 남긴 같은 이름의 자동화는 내가 만들기 전에는 모두 가리고, 만든 뒤에는 위쪽 하나만 보이게 해요
    rec.privacyExtra = PROJECT_PRIVACY({ automation: 0, recent: 0 });
    await s.click(sideLink('자동화'), { label: '자동화 메뉴', hint: '왼쪽 메뉴의 "자동화"예요.', settleMs: 6000 });
    await s.click(btn('추가', { exact: true }), { label: '추가 버튼', hint: '자동화 화면 오른쪽 위의 "추가" 버튼이에요.', settleMs: 1500 });
    await s.click((p) => p.getByRole('menuitem', { name: /Cowork로 만들기/ }).or(p.getByText('Cowork로 만들기', { exact: true })), { label: 'Cowork로 만들기', hint: '"추가"를 누르면 열리는 작은 메뉴의 첫 번째 항목이에요.', settleMs: 4000 });
    await s.input((p) => p.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }), AUTOMATION_PROMPT, { label: '자동화 요청 입력칸', hint: '화면 가운데 큰 입력창이에요. 안에 적힌 문장을 지우고 새로 입력해요.', match: 'normalized', keysBefore: ['Control+A'], typeDelay: 8 });
    await s.click((p) => p.getByRole('button', { name: /^보내기/ }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표예요.',
      wait: { label: 'Copilot 이 일정과 내용을 정리하는 중…', afterMs: 8000, ms: 4000, until: untilScheduleCard },
      settleMs: 3000,
      // 방금 만든 대화가 '최근 항목' 맨 위에 생기므로, 이제부터는 위쪽 하나만 보이게 해요
      after: async () => {
        rec.privacyExtra = PROJECT_PRIVACY({ automation: 0, recent: 1 });
      },
    });

    s = rec.step({
      id: '1-3-09',
      title: '일정을 확인하고 예약하기',
      url: 'copilot.cloud.microsoft/cowork',
      body: [
        { t: 'p', html: 'Copilot 이 <b>이름</b>, <b>반복</b>(매주 월요일 오전 9시), 사용할 <b>도구</b>를 정리해 보여 줘요. 맞는지 확인하고 <b>예약</b>을 눌러요.' },
        { t: 'p', html: '<b>지금 한 번 실행</b>이 켜져 있어서, 예약과 함께 첫 요약도 바로 받아 볼 수 있어요.' },
        { t: 'note', tone: 'info', html: '데모 환경에는 성과평가 관련 메일과 일정이 없어서, 첫 요약은 "확인된 항목이 없다"고 나와요. 실제 업무 환경에서는 찾은 내용이 요약돼요.' },
      ],
    });
    await s.click((p) => p.getByRole('button', { name: /^예약/ }), {
      label: '예약 버튼',
      hint: '카드 오른쪽 아래 어두운 "예약" 버튼이에요.',
      wait: { label: '자동화를 등록하고 첫 요약을 만드는 중…', afterMs: 9000, ms: 5000, until: untilGone(COWORK_STOP, 4 * 60 * 1000) },
      settleMs: 3000,
      after: async () => {
        rec.privacyExtra = PROJECT_PRIVACY();
      },
    });

    s = rec.step({
      id: '1-3-10',
      title: '자동화 목록에서 확인하고 마무리하기',
      url: 'copilot.cloud.microsoft/cowork',
      body: [
        { t: 'p', html: 'Copilot 이 첫 요약을 알려 줬어요. 앞으로는 매주 월요일 오전 9시에 자동으로 실행돼요.' },
        { t: 'p', html: '왼쪽 <b>자동화</b>에서 방금 만든 자동화가 <b>활성</b>으로 등록됐는지, 다음 실행은 언제인지 확인해요. 눌러서 열어 보세요.' },
        OS_MESSAGE('지침, 자료, 대화, 결과물, 자동화가 하나의 프로젝트에 모여서, 몇 주 걸리는 인사 업무도 맥락을 잃지 않고 이어 갈 수 있어요.'),
      ],
    });
    await s.click(sideLink('자동화'), { label: '자동화 메뉴', hint: '왼쪽 메뉴의 "자동화"예요.', settleMs: 6000 });
    await s.click((p) => p.locator('main [role="row"]').filter({ hasText: /성과평가/ }).first(), { label: '방금 만든 자동화', hint: '"활성" 아래에 보이는 주간 성과평가 자동화 줄이에요. 눌러서 열어 봐요.', settleMs: 2500 });
  },
};
