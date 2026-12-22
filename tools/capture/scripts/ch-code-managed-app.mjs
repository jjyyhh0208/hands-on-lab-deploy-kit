// 챌린지 — "Code 로 managed app 만들기" 캡처 스크립트
//   node capture.mjs run ch-code-managed-app [--resume | --redo 1-1-12..1-1-14]
//   node capture.mjs finalize ch-code-managed-app
// 1~11 단계: 클래스 랩(copilot-superapp 1-2, 2026-11-24 캡처)의 화면을 그대로 가져와요(rec.importSteps). Code 화면(홈 → 코드, + 메뉴, 세션 목록)은 오늘 다시 열어 대조했고 바뀐 곳이 없었어요.
// 12~14 단계: 같은 세션을 오늘 다시 열어 새로 찍어요 — 채팅 스크롤 영역(Shadow DOM 안), 출력 목록의 앱 열기, 대시보드 스크롤(iframe).
// 안내 글은 아래 TEXT 가 원본이에요(글만 고칠 때는 finalize 만 다시).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { OS_MESSAGE, challengeMeta, sleep } from './_ch-common.mjs';

const LAB = 'ch-code-managed-app';
const SRC = 'copilot-superapp';
// 클래스 랩 1-2 를 만들 때 쓴 Code 세션(HR 현황 대시보드): 같은 세션을 다시 열어 마지막 보고와 앱 주소를 찍어요.
// 【여기에 입력】 sessionUrl — 그 Code 세션의 주소. 레포에 두지 않고 out/ch-code-managed-app/ctx.json 에 { "sessionUrl": "…" } 로 둬요(.gitignore 대상)
//   — 예: https://copilot.cloud.microsoft/code#/sessions/code-<세션 ID> — 확인 방법: Code 화면의 세션 목록에서 그 세션을 열었을 때 주소창의 주소
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const sessionUrl = () => {
  const url = existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')).sessionUrl : '';
  if (!url) throw new Error(`Code 세션 주소가 없어요: ${CTX_FILE} 에 { "sessionUrl": "https://copilot.cloud.microsoft/code#/sessions/code-<세션 ID>" } 를 넣으세요.`);
  return url;
};
const CODE_PROMPT = '첨부한 인원, 채용, 교육 이수 CSV를 합쳐서 HR 현황을 한눈에 보는 중앙 대시보드를 만들어 줘. 부서별 인원, 채용 단계별 현황, 월별 퇴사율, 교육 이수율을 보여 줘.';
const CODE_TWEAK = '대시보드에 부서 필터를 추가해 줘. 부서를 고르면 그 부서만 보이게 해 줘.';
const DEPT_FILTER = '영업';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 코드로 Managed App 만들기',
    subtitle: '데이터를 올리고 말로 요청해 HR 대시보드를 만들고, 앱이 어디서 어떻게 운영되는지 알아봐요',
    thumbnailFromStep: '1-1-07',
    points: 100,
    estMinutes: 5,
    order: 2,
    category: 'code-runtime',
    tags: ['코드', 'Managed Runtime', '대시보드'],
    summary: '인사 데이터를 올리고 말로 요청해 대시보드를 만든 뒤, Copilot Managed Runtime 이 앱을 어떻게 운영하는지 확인해요.',
    labMeta: {
      capture: {
        notes: [
          '1~11단계 화면은 클래스 랩 copilot-superapp 의 1-2 를 캡처한 화면(2026-11-24)이에요. 오늘 Code 화면을 다시 열어 대조했고 바뀐 곳이 없어 그대로 가져왔어요. 12~14단계는 같은 세션을 다시 열어 새로 찍었어요.',
          '파일 업로드는 실제 OS 파일 대화상자를 캡처한 화면이에요(가상·익명 CSV). 이름, 계정, 테넌트 정보와 이전 실습이 남긴 세션은 blur 처리했어요.',
          '12단계의 긴 채팅(Shadow DOM 안의 스크롤 영역)과 14단계의 대시보드(미리 보기 iframe 안의 스크롤 영역)는 스크롤 캡처(긴 이미지)로 찍었어요. 앱에서 열기는 Microsoft 가 운영하는 주소(play.managedapps.cloud.microsoft)의 새 탭으로 열려서 캡처하지 않았어요.',
        ],
      },
      scenario: 'Contoso 가상 회사 HR 팀: 인원·채용·교육 이수 CSV 로 만든 HR 현황 대시보드',
    },
  });

const POPUP_BUILD = {
  title: '지금 Copilot 은 무엇을 하고 있나요?',
  lead: '개발을 몰라도 괜찮아요. 하는 일은 세 가지예요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'file', title: '데이터 살펴보기', text: '올린 CSV 의 열과 값을 읽어요' },
        { icon: 'code', title: '앱 만들기', text: '화면과 계산을 알아서 만들어요' },
        { icon: 'check-circle', title: '스스로 점검', text: '오류가 없는지 확인해요' },
      ],
    },
    { t: 'note', tone: 'info', html: '만드는 동안 진행 내용이 왼쪽에 계속 보여요. 기다리는 동안 다음 화면을 읽어 보세요.' },
  ],
  confirmLabel: '알겠어요',
};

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
        { icon: 'link', title: '팀과 공유', text: '링크로 보내요' },
      ],
    },
    {
      t: 'cards',
      items: [
        { icon: 'server', title: '서버를 몰라도 돼요', text: '호스팅과 운영은 Microsoft 가 대신해요.' },
        { icon: 'shield', title: '우리 조직 안에서 안전하게', text: '앱은 조직(테넌트) 안에서 안전하게 호스팅돼요.' },
        { icon: 'layers', title: 'IT 가 한곳에서 관리', text: 'IT 담당자는 Microsoft 365 관리 센터에서 모든 앱을 보고 관리해요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const attachBody = (name, note) => [
  { t: 'p', html: `입력창의 <b>+</b> → <b>이미지 및 파일 업로드</b>를 누르면 <b>내 PC 의 진짜 파일 선택 창</b>이 열려요. <code>${name}</code> 파일을 골라요.` },
  { t: 'note', tone: 'info', html: `${note} (이름·연락처가 없는 익명 가상 데이터예요)` },
];

const TEXT = {
  '1-1-01': {
    title: '홈에서 코드로 전환',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '매달 엑셀로 만들던 HR 현황 보고를 대시보드로 바꿔 볼게요. 왼쪽 위 토글에서 <b>코드</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '코드는 하고 싶은 일을 말로 설명하면 앱이나 대시보드를 만들어 주는 기능이에요.' },
    ],
  },
  '1-1-02': { title: '인원 데이터 올리기 (실제 파일 선택 창)', url: 'copilot.cloud.microsoft/code', body: attachBody('인원현황', '사번·부서·직급·입사일·재직 상태와 퇴사 정보가 담긴 인원 데이터예요.') },
  '1-1-03': { title: '채용 데이터 올리기', url: 'copilot.cloud.microsoft/code', body: attachBody('채용현황', '포지션별 채용 단계(서류·면접·오퍼·입사)와 목표 인원이에요.') },
  '1-1-04': { title: '교육 이수 데이터 올리기', url: 'copilot.cloud.microsoft/code', body: attachBody('교육이수', '법정 의무교육 등 과정별 대상자와 이수자 수예요.') },
  '1-1-05': {
    title: '한 문장으로 대시보드 요청하기',
    url: 'copilot.cloud.microsoft/code',
    body: [
      { t: 'p', html: '세 파일이 입력창 위에 붙었어요. 보고 싶은 지표를 담아 요청을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 프롬프트', text: CODE_PROMPT },
      { t: 'note', tone: 'info', html: '퇴사 정보는 인원현황 파일에 들어 있어서 월별 퇴사율도 함께 계산해 줘요.' },
    ],
  },
  '1-1-06': {
    title: '만드는 과정 지켜보기',
    url: 'copilot.cloud.microsoft/code',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 데이터를 살펴보고 코드를 쓰고 앱을 만들어요. 진행 상황이 실시간으로 보여요.' },
      { t: 'note', tone: 'info', html: '약 4~5분 걸려요.' },
    ],
  },
  '1-1-07': {
    title: '완성된 HR 대시보드 미리 보기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '오른쪽 <b>미리 보기</b>에 재직 인원, 누적 퇴사율, 채용 입사/목표, 교육 이수율이 한눈에 모였어요. 아래로 내리면 부서별 인원, 채용 단계, 월별 퇴사율, 교육 이수율 그래프가 이어져요.' },
      { t: 'p', html: '그래프 숫자의 근거는 <b>부서별 인원 표</b>를 눌러 표로 확인할 수 있어요.' },
      { t: 'note', tone: 'info', html: '화면은 요청할 때마다 조금씩 달라질 수 있어요. 실제로 동작하는 앱이에요. Copilot 이 만든 숫자는 원본 CSV 와 한 번 대조해 보세요.' },
    ],
  },
  '1-1-08': {
    title: '말로 고쳐 달라고 하기: 부서 필터',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '부서 담당자가 자기 부서만 보고 싶어 해요. 아래 <b>후속작업 요청</b> 칸에 바꾸고 싶은 점을 말하면 대시보드가 바로 고쳐져요.' },
      { t: 'copy', label: '입력할 요청', text: CODE_TWEAK },
    ],
  },
  '1-1-09': {
    title: '부서 필터로 한 부서만 보기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: `대시보드 위쪽 <b>부서</b> 선택 칸을 눌러 <b>${DEPT_FILTER}</b> 를 골라 보세요. 요약 숫자, 채용, 퇴사, 교육 이수가 그 부서 기준으로 바뀌어요.` },
      { t: 'note', tone: 'tip', html: '코드를 한 줄도 쓰지 않고, 말로만 기능을 고쳤어요. 이번 요청에서 Copilot 은 부서 선택이 화면 전체에 적용되도록 정리해 줬어요.' },
    ],
  },
  '1-1-10': {
    title: '팀과 공유하기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '마음에 들면 미리 보기 오른쪽 위의 <b>공유</b>로 동료를 초대하고 링크를 만들 수 있어요. (<b>게시</b>를 누르면 팀 전체에 앱으로 배포돼요.)' },
      { t: 'note', tone: 'info', html: '인사 데이터는 접근 권한이 있는 사람에게만 공유하세요.' },
    ],
  },
  '1-1-11': {
    title: '공유 창 닫기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [{ t: 'p', html: '공유 창 오른쪽 위의 X 를 눌러 닫아요.' }],
  },
  '1-1-12': {
    title: 'Copilot 의 마지막 보고 읽기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '세션을 다시 열어도 만든 과정과 Copilot 의 설명이 채팅에 그대로 남아 있어요. 채팅을 <b>아래로 스크롤</b>해서 마지막 보고의 <b>확인한 것</b>과 <b>남은 것</b>을 읽어요.' },
      { t: 'note', tone: 'warn', html: '<b>남은 것</b>에는 "이번 변경은 미리보기에만 반영됐고, 게시된 링크에는 이전 버전이 보인다"처럼 중요한 내용이 들어 있어요. 고친 앱을 팀에게 보이려면 다시 게시해야 해요.' },
    ],
  },
  '1-1-13': {
    title: '앱 다시 열기',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '세션을 다시 열어도 만든 앱은 그대로 있어요. 오른쪽 <b>출력</b> 목록의 <b>HR 현황 대시보드 열기</b>를 누르면 미리 보기가 다시 열려요.' },
      { t: 'note', tone: 'info', html: '이 앱은 어디서 돌아갈까요? 누르면 알려 드려요.' },
    ],
  },
  '1-1-14': {
    title: '대시보드 끝까지 살펴보기 (스크롤)',
    url: 'copilot.cloud.microsoft/code/sessions',
    body: [
      { t: 'p', html: '미리 보기 안의 대시보드도 <b>아래로 스크롤</b>할 수 있어요. 부서별 인원, 채용 단계, 월별 퇴사율, 교육 이수율을 차례로 살펴봐요.' },
      { t: 'note', tone: 'info', html: '이 앱은 그림이 아니라 실제로 동작하는 앱이에요. 미리 보기 오른쪽 위의 <b>앱에서 열기</b>를 누르면 Microsoft 가 운영하는 앱 주소(<code>managedapps.cloud.microsoft</code>)의 새 탭에서 열려요.' },
      OS_MESSAGE('데이터를 올리고 말로 요청해 대시보드를 만들고, 서버나 배포를 몰라도 Microsoft 가 운영하는 환경에서 팀과 공유했어요. 만드는 도구, 데이터, 운영이 한곳에 있는 것이 업무 OS 로서의 Copilot 이에요.'),
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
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
    startLabel: '챌린지 시작하기',
  },
};

const IMPORTS = [
  { from: '1-2-01', id: '1-1-01' },
  { from: '1-2-02', id: '1-1-02' },
  { from: '1-2-03', id: '1-1-03' },
  { from: '1-2-04', id: '1-1-04' },
  { from: '1-2-05', id: '1-1-05' },
  { from: '1-2-06', id: '1-1-06', edit: (s) => (s.actions[0].popup = POPUP_BUILD) },
  { from: '1-2-07', id: '1-1-07' },
  { from: '1-2-08', id: '1-1-08' },
  { from: '1-2-09', id: '1-1-09' },
  { from: '1-2-10', id: '1-1-10' },
  { from: '1-2-11', id: '1-1-11' },
].map((i) => ({ ...i, ...TEXT[i.id] }));

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '말로 요청해 앱 만들고 운영 방식 알아보기',
      summary: '인사 데이터 CSV 3개를 올리고 말로 요청해 HR 대시보드를 만들고 고친 뒤, 앱이 어디서 운영되는지 확인해요.',
      estMinutes: 5,
    });
    const frames = rec.importSteps(SRC, IMPORTS);
    rec.log(`  ⤓ ${SRC} 1-2 에서 ${frames}개 프레임을 가져왔어요`);

    // ---- 12~14: 같은 세션을 다시 열어 새로 찍어요 (빈 페이지를 한 번 거쳐서 같은 주소로의 이동이 새로고침 없이 끝나지 않게 해요)
    if (!rec.resuming || !rec.completed.has('1-1-12')) {
      await rec.page.goto('about:blank');
      await rec.page.goto(sessionUrl(), { waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 20; i++) {
        await sleep(2000);
        if (await rec.page.locator('[class*="historyScroll"]').count()) break;
      }
      await sleep(3000);
      rec.invalidate();
    }
    const chat = (p) => p.locator('[class*="historyScroll"]').first();

    let s = step(rec, '1-1-12');
    // 채팅 맨 위에서 시작해요(스크롤 영역의 시작 위치)
    await rec.page.locator('[class*="historyScroll"]').first().evaluate((el) => (el.scrollTop = 0));
    await sleep(1500);
    const region = await s.scrollArea(chat, {});
    const head = await region.contentRect(rec.page.getByText('남은 것', { exact: true }).last());
    const tail = await region.contentRect(rec.page.getByText(/게시된 링크에는 아직 이전 버전이 보입니다/).last());
    const top = Math.min(head[1], tail[1]);
    const bottom = Math.min(Math.max(head[1] + head[3], tail[1] + tail[3]) + 16, region.result.contentHeight);
    await s.scroll(region, {
      reveal: [Math.min(head[0], tail[0]), top, Math.max(head[0] + head[2], tail[0] + tail[2]) - Math.min(head[0], tail[0]), bottom - top],
      label: '채팅 맨 아래의 마지막 보고',
      hint: '채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. "확인한 것"과 "남은 것"이 보이면 돼요.',
      settleMs: 1200,
    });

    s = step(rec, '1-1-13');
    await s.click((p) => p.getByText('HR 현황 대시보드 열기', { exact: true }).last(), {
      label: 'HR 현황 대시보드 열기',
      hint: '오른쪽 패널의 "출력" 아래, 앱 아이콘이 붙은 "HR 현황 대시보드 열기"예요.',
      settleMs: 9000,
      popup: POPUP_RUNTIME,
    });

    // 미리 보기(iframe) 안의 대시보드를 아래로 스크롤: 문서 전체가 스크롤되는 cross-origin iframe 이에요
    const previewFrame = (p) => p.frameLocator('iframe[src*="powerapps"]');
    s = step(rec, '1-1-14');
    const dash = await s.scrollArea((p) => previewFrame(p).locator('body'), {});
    const lastChart = await dash.contentRect(previewFrame(rec.page).getByText('교육 이수율', { exact: true }).last());
    const dTop = Math.max(0, lastChart[1] - 12);
    const dBottom = Math.min(dash.result.contentHeight, dTop + 520);
    await s.scroll(dash, {
      reveal: [lastChart[0], dTop, 640, dBottom - dTop],
      label: '대시보드 아래쪽 그래프',
      hint: '미리 보기 안에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. 맨 아래 "교육 이수율" 그래프가 보이면 돼요.',
      after: () => dash.setTop(0),
      settleMs: 1500,
    });
  },
};



