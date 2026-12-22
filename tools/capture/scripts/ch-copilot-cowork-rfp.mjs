// 챌린지 — "Copilot 과 Cowork 로 공급사 RFP 끝내기" 캡처 스크립트 (실제 화면: Copilot 앱 → Excel 의 Copilot → Cowork)
//   node capture.mjs run ch-copilot-cowork-rfp [--resume | --redo 1-1-07..1-1-22]
//   node capture.mjs finalize ch-copilot-cowork-rfp
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-cowork-rfp  HOL_CDP_PORT=9555
// 시나리오는 모두 가상이에요(한결제약·알러벨라정·공급사 이름). 테넌트 준비: sample-data/cowork-rfp.mjs(통합문서) + 가상 메일 5통 + 기술 2개(cmo-supplier-screening, cmo-bid-scoring).
// 통합문서 주소처럼 테넌트가 드러나는 값은 레포에 두지 않고 out/cowork-rfp.local.json({ "workbookUrl": "…" }) 에서 읽어요.
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { OLD_ITEMS_PRIVACY, OS_MESSAGE, PERSONA_NAMES, challengeMeta, newPage, sideLink, sleep } from './_ch-common.mjs';

const LAB = 'ch-copilot-cowork-rfp';

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const EXCEL_PROMPT_1 = "'공급사 원본' 시트의 데이터로 공급사를 한 곳당 한 줄씩, 재무·품질·성과·제조 범주별로 나눈 비교표를 현재 시트에 세로로 쌓아 만들어 줘. 공급사끼리 한눈에 비교할 수 있게 해 줘.";
const EXCEL_PROMPT_2 = "'요구 조건' 시트의 제외 기준과 최근에 받은 메일을 근거로, 알러벨라정 RFP를 받을 적격 공급사와 탈락 공급사를 가려 '적격 여부' 시트에 정리해 줘. 탈락 사유도 적어 줘.";
const COWORK_PROMPT = '받은편지함에 알러벨라정 위탁생산 RFP에 대한 공급사 응답이 도착했어요. 입찰 응답을 채점해서 점수표를 먼저 보여 주고, 내가 점수를 승인하면 이해관계자 검토용 발표자료를 만들고, 내일 오후에 재무·생산·R&D·운영 부서장 4명과 검토 회의를 예약해 줘.';
const APPROVE_PROMPT = '점수표를 확인했고 승인해요. 부서장은 조직도에서 알아서 찾아 주고, 내일 오후에 모두 가능한 시간으로 새 회의를 예약해 줘.';

// Microsoft 365 데모 테넌트의 다른 사람 이름(디렉터리 데모 사용자)은 화면에서만 blur 해요
const DEMO_USERS = ['Hadar Caspit', 'Mario Rogers', 'Monica Thompson', 'Lisa Taylor', 'Eka Siahaan'];
const PRIVACY = {
  ...OLD_ITEMS_PRIVACY({ names: DEMO_USERS }),
  selectors: ['a[href*="/cowork/#/task/"]', 'a[href*="/chat/conversation/"]'], // 사이드바 '최근 항목'(다른 실습·시험 작업)은 모두 blur
  textMasks: [...PERSONA_NAMES, ...DEMO_USERS, 'HR 현황'],
};

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot 과 Cowork 로 공급사 RFP 끝내기',
    subtitle: '공급사 11곳을 Excel 에서 가리고, Cowork 가 입찰 응답을 채점해 발표자료와 회의까지 챙기는 과정을 따라가요',
    thumbnailFromStep: '1-1-26',
    points: 200,
    estMinutes: 25,
    order: 5,
    category: 'copilot-cowork',
    tags: ['Cowork', 'Excel', '기술(스킬)', 'RFP'],
    summary: 'Copilot 앱에서 채팅·Cowork·코드를 둘러보고, Excel 의 Copilot 으로 공급사를 가린 뒤, Cowork 에 입찰 채점·발표자료·회의 예약을 맡겨요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(한결제약·알러벨라정·공급사 11곳)와 입력 문구는 모두 가상이에요. 통합문서, 가상 메일 5통, 기술 2개를 데모 테넌트에 직접 준비한 뒤 그 위에서 실제로 실행한 화면이에요.',
          'Excel 은 웹 Excel 을 같은 탭에서 열어 찍었어요. 새 탭으로 열리는 "PowerPoint 에서 열기"는 캡처하지 않았고, 발표자료는 Cowork 의 미리 보기 화면으로 확인해요.',
          '회의 초대는 데모 테넌트 안의 데모 사용자에게만 보냈어요. 참석자 이름과 계정 정보는 blur 처리했어요. Excel 화면(iframe) 우측 위의 계정 이니셜은 DOM 으로 가릴 수 없어서 이미지에서 blur 했어요(scripts/blur-frames.mjs).',
          '긴 채팅(점수표 읽기, 완료 요약)은 스크롤 캡처(긴 이미지)로 찍었어요. 채팅 영역의 가장자리 페이드(mask-image)는 캡처하는 동안만 꺼서 이음새에 흐린 줄이 남지 않게 했어요.',
          '데모(원본)와 다른 점: Autopilot 구간, 데이터 플랫폼 라이브 모델, ERP, 민감도 레이블 자동 변경, /cost 명령은 이 테넌트에 없어서 빼거나 같은 목적의 실제 화면(공급사 원본 시트, 설정 메뉴의 사용량)으로 바꿨어요.',
        ],
      },
      scenario: '가상 제약사 한결제약 구매팀: 알러벨라정 수요 급증으로 위탁생산(CMO) 공급사를 가려 RFP 응답을 채점하고 검토 회의를 잡는 업무',
    },
  });

// ---- 화면 도우미 ----
const excelFrame = (p) => p.frames().find((f) => /officeapps\.live\.com\/x\//.test(f.url()));
const paneFrame = (p) => p.frames().find((f) => /resources\.office\.net/.test(f.url()));
const pane = (p) => paneFrame(p) ?? p.mainFrame();

function workbookUrl() {
  const file = join(OUT_DIR, 'cowork-rfp.local.json');
  if (!existsSync(file)) throw new Error(`통합문서 주소 파일이 없어요: ${file} ({ "workbookUrl": "https://…/doc2.aspx?sourcedoc=…" })`);
  return JSON.parse(readFileSync(file, 'utf8')).workbookUrl;
}

// 이 파트의 이동/준비 코드를 실행할지: --redo 범위가 파트와 겹치거나, --resume 이면 파트의 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId, lastId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

// HOL_RFP_PARTS=A(또는 AB, C…) 로 파트를 나눠 찍어요. 한 파트를 끝낸 뒤 나머지는 `--redo 1-1-07..1-1-22` 처럼 범위로 이어 붙여요.
const PARTS = (process.env.HOL_RFP_PARTS ?? 'ABC').toUpperCase();

// 긴 채팅을 스크롤 캡처할 때 프레임마다 나타났다 사라져 이음새를 흔드는 요소: "최신 항목으로 스크롤" 단추, 표 위에 뜨는 "테이블 작업" 도구 모음
const SCROLL_HIDE = ['button[aria-label="최신 항목으로 스크롤"]', '[aria-label="테이블 작업"]'];

// Cowork 채팅 영역은 위쪽 24px 가장자리를 mask-image 로 흐리게 하고(이음새마다 흐린 줄이 남아요), 프레임 맨 아래 약 10줄도 그림자로 살짝 흐려요.
// 그래서 캡처하는 동안만 마스크를 스타일시트 규칙으로 끄고(인라인 스타일은 다시 그려질 때 사라져요) 겹침을 220px 로 늘려요. 이어 붙일 때는 뒤 프레임이 앞 프레임의 가장자리를 덮어써요.
async function cleanScrollArea(rec, step, target, { fromText } = {}) {
  const noMask = await rec.page.addStyleTag({ content: '[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' });
  try {
    const opts = { hide: SCROLL_HIDE, overlap: 220 };
    if (fromText) {
      // 채팅이 길어 상한(6000px)을 넘으면, 이 문구가 든 메시지부터 끝까지만 찍어요
      const region = target(rec.page);
      const info = await region.evaluate((el) => ({ top: el.getBoundingClientRect().top, st: el.scrollTop, sh: el.scrollHeight }));
      const box = await region.getByText(fromText).first().boundingBox();
      if (box) opts.range = [Math.max(0, Math.round(box.y - info.top + info.st - 24)), info.sh];
    }
    return await step.scrollArea(target, opts);
  } finally {
    await noMask.evaluate((el) => el.remove()).catch(() => {});
  }
}

// 이 실습의 항목(출력 목록 등)은 blur 에서 빼 줘요(data-hol-keep)
async function installKeeper(page) {
  await page
    .evaluate(() => {
      if (window.__holKeeper) return;
      window.__holKeeper = setInterval(() => {
        document.querySelectorAll('[role="region"][aria-label="출력"] li, [role="region"][aria-label="출력"] [role="listitem"], [aria-label="작업 영역"] [role="listitem"]').forEach((el) => {
          if (/알러벨라|CMO|cmo-|공급사|RFP/.test(el.textContent || '')) el.setAttribute('data-hol-keep', '');
        });
      }, 400);
    })
    .catch(() => {});
}

// Excel Copilot 창이 응답을 다 쓸 때까지: 글이 25초 이상, 연속 3번(5초 간격) 같을 때
const untilPaneIdle = (minMs = 25000, timeoutMs = 9 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  let prev = '';
  let same = 0;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(5000);
    const txt = await pane(page).locator('body').innerText().catch(() => '');
    same = txt === prev ? same + 1 : 0;
    prev = txt;
    if (Date.now() - t0 >= minMs && same >= 3) return;
  }
  throw new Error('Excel Copilot 응답이 끝나지 않았어요(시간 초과).');
};

// Cowork 가 "다음 단계는 무엇인가요?" 상태에서 벗어날 때까지
const untilCoworkIdle = (minMs = 20000, timeoutMs = 25 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(5000);
    idle = (await page.getByText('작업 중입니다. 다음 단계는 무엇인가요?').count()) ? 0 : idle + 1;
    if (Date.now() - t0 >= minMs && idle >= 3) return;
  }
  throw new Error('Cowork 작업이 끝나지 않았어요(시간 초과).');
};

const detectCard = async (page) => {
  if (await page.getByText(/일정 이벤트를 만드시겠습니까/).count()) return 'invite';
  if (await page.getByRole('button', { name: '건너뛰기' }).count()) return 'question';
  return null;
};
// 점수 승인 질문 카드나 일정 카드가 뜰 때까지. 카드 없이 Cowork 가 멈추면(글로만 승인을 물을 때) 오류로 알려 줘요
const untilCard = async (page) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < 15 * 60 * 1000) {
    if (await detectCard(page)) {
      await sleep(2500);
      return;
    }
    idle = (await page.getByText('작업 중입니다. 다음 단계는 무엇인가요?').count()) ? 0 : idle + 1;
    if (Date.now() - t0 > 60000 && idle >= 10) throw new Error('Cowork 가 승인 카드 없이 멈췄어요(글로 승인을 물었을 수 있어요). 화면을 확인하세요.');
    await sleep(4000);
  }
  throw new Error('승인 카드가 나타나지 않았어요(시간 초과).');
};
// 점수표가 나와 Cowork 가 멈추거나(글로 승인을 물을 때), 승인 카드가 뜨면 끝나요
const untilIdleOrCard = async (page) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < 25 * 60 * 1000) {
    if (await detectCard(page)) {
      await sleep(2500);
      return;
    }
    idle = (await page.getByText('작업 중입니다. 다음 단계는 무엇인가요?').count()) ? 0 : idle + 1;
    if (Date.now() - t0 > 60000 && idle >= 8) {
      await sleep(2500);
      return;
    }
    await sleep(4000);
  }
  throw new Error('Cowork 가 멈추지 않았어요(시간 초과).');
};

const questionCard = (p) => p.getByRole('button', { name: '건너뛰기' }).first().locator('xpath=ancestor::*[count(.//button) >= 2][1]');
const inviteCard = (p) => p.getByText(/일정 이벤트를 만드시겠습니까/).first().locator('xpath=ancestor::*[.//button[starts-with(normalize-space(.), "취소")]][1]');

// ---- 안내 글 ----
const POPUP_AUTO = {
  title: '"자동" 모델은 무엇을 골라 줘요?',
  lead: '모델을 직접 고르지 않아도 Copilot 이 일에 맞는 모델을 골라 줘요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'sparkle', title: '자동', text: '작업에 가장 적합한 모델을 알아서 골라요. 처음에는 이대로 쓰면 돼요.' },
        { icon: 'layers', title: '직접 고르기', text: 'GPT(OpenAI)나 Claude(Anthropic)를 골라 쓸 수도 있어요.' },
        { icon: 'clock', title: '작업 수준', text: '높을수록 꼼꼼하지만 느리고 크레딧을 더 써요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_WORKFLOW = {
  title: 'Cowork 는 지금 무엇을 하고 있나요?',
  lead: '한 번 맡긴 일을 Cowork 가 여러 단계로 나눠 처리해요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'file', title: '메일 읽기', text: '받은편지함의 입찰 응답을 찾아요' },
        { icon: 'check-circle', title: '기술로 채점', text: '내 채점 기술(cmo-bid-scoring)을 써요' },
        { icon: 'users', title: '발표자료·회의', text: '자료를 만들고 참석자를 찾아요' },
      ],
    },
    { t: 'note', tone: 'info', html: '오른쪽 <b>작업 영역</b>에서 단계와 사용 중인 기술·도구를 볼 수 있어요. 기다리는 동안 다음 화면을 읽어 보세요.' },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '코드 탭 둘러보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Copilot 앱 한 곳에서 <b>채팅</b>, <b>Cowork</b>, <b>코드</b>를 모두 쓸 수 있어요. 먼저 왼쪽 위의 <b>코드</b> 탭을 눌러 봐요.' },
      { t: 'note', tone: 'info', html: '코드는 하고 싶은 일을 말로 설명하면 앱이나 대시보드를 만들어 주는 기능이에요. 이번 챌린지에서는 구경만 해요.' },
    ],
  },
  '1-1-02': {
    title: '홈으로 돌아오기',
    url: 'copilot.cloud.microsoft/code',
    body: [{ t: 'p', html: '코드 화면에는 만들어 둔 세션이 목록으로 쌓여요. 다시 <b>홈</b> 탭을 눌러 처음 화면으로 돌아가요.' }],
  },
  '1-1-03': {
    title: 'Cowork 로 바꾸기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '입력창 아래의 <b>채팅 | Cowork</b> 토글에서 <b>Cowork</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '채팅은 묻고 답하는 대화, Cowork 는 여러 단계가 필요한 일을 맡겨 두는 방식이에요. 이번 시나리오는 후자예요.' },
    ],
  },
  '1-1-04': {
    title: '모델과 작업 수준 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '입력창 오른쪽의 <b>자동 중간</b>(모델과 작업 수준)을 눌러요. 작업 수준은 슬라이더로 정해요.' }],
  },
  '1-1-05': {
    title: '모델 목록 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '위쪽 <b>모델</b> 줄을 눌러 고를 수 있는 모델을 열어요.' }],
  },
  '1-1-06': {
    title: '"자동" 모델 그대로 두기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '목록에 <b>자동</b>(작업에 가장 적합한 모델), <b>GPT</b>(OpenAI), <b>Claude</b>(Anthropic)가 있어요. <b>자동</b>을 골라요.' },
    ],
  },
  '1-1-07': {
    title: 'Excel 의 Copilot 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '이제 <b>Excel</b> 로 가요. 구매 담당자는 알러벨라정 위탁생산 공급사 파일을 열어 두었어요. 오른쪽 아래의 <b>Copilot</b> 단추를 눌러 창을 열어요.' },
      { t: 'note', tone: 'info', html: '이 통합문서에는 공급사 11곳의 <b>공급사 원본</b> 시트와 <b>요구 조건</b> 시트가 있고, 첫 시트 <b>공급사 비교</b>는 비어 있어요.' },
    ],
  },
  '1-1-08': {
    title: 'Excel 에서 모델 고르기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: 'Copilot 창 위쪽의 <b>자동</b>(모델)을 눌러요. Excel 안에서도 앱과 같은 모델을 골라 쓸 수 있어요.' }],
  },
  '1-1-09': {
    title: '"자동" 선택',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '목록에서 <b>자동</b>을 골라요.' }],
  },
  '1-1-10': {
    title: '설정 및 기타 항목',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: 'Copilot 창 위쪽의 <b>…</b>(설정 및 기타 항목)를 눌러 메뉴를 열어요.' }],
  },
  '1-1-11': {
    title: '개인 설정 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>개인 설정</b>을 누르면 Copilot 이 Excel 에서 어떻게 일하면 좋을지 미리 알려 줄 수 있어요.' },
      { t: 'note', tone: 'info', html: '구매 담당자는 "공급사 심사는 점수가 아니라 통과/탈락으로 판정해 줘", "표의 글이 잘리지 않게 줄바꿈해 줘" 같은 지침을 저장해 두었어요. 지침은 요청할 때마다 다시 쓰지 않아도 계속 적용돼요.' },
    ],
  },
  '1-1-12': {
    title: '개인 설정 닫기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '저장된 지침을 확인했으면 <b>취소</b>로 닫아요. 한 번 저장해 두면 다음 요청부터 계속 적용돼요.' }],
  },
  '1-1-13': {
    title: '비교표 만들어 달라고 요청하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '아래 문장을 입력칸(<b>Copilot으로 편집</b>)에 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: EXCEL_PROMPT_1 },
      { t: 'note', tone: 'info', html: '원본 시트에는 공급사 11곳의 매출, 품질, 납기, 생산능력이 한 줄씩 들어 있어요. 이름은 모두 가상이에요.' },
    ],
  },
  '1-1-14': {
    title: '보내고 표가 만들어지길 기다리기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 시트를 읽고 비교표를 직접 만들어 넣어요. 몇 분 걸려요.' },
      { t: 'note', tone: 'info', html: '실습에서는 잠깐의 대기 화면 뒤 완성된 시트로 넘어가요. 만들어지는 모습은 응답마다 조금씩 달라요.' },
    ],
  },
  '1-1-15': {
    title: '바뀐 내용 유지하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '시트가 바뀌었어요. 마음에 들면 <b>완료</b>(유지)를 눌러 확정해요. 마음에 안 들면 <b>실행 취소</b>로 되돌릴 수 있어요.' },
      { t: 'note', tone: 'info', html: '앞에서 저장한 개인 설정(통과/탈락 판정, 줄바꿈)이 결과에 반영돼요. 응답은 실행할 때마다 조금씩 달라질 수 있어요.' },
      { t: 'note', tone: 'warn', html: 'Copilot 이 만든 숫자는 <b>공급사 원본</b> 시트와 한 번 대조해 보세요.' },
    ],
  },
  '1-1-16': {
    title: '소스·기술 추가 메뉴 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '이번에는 "누가 RFP 를 받을 수 있나"를 가려 볼게요. 입력칸 아래의 <b>소스, 기술 등 추가</b> 단추를 눌러요.' },
    ],
  },
  '1-1-17': {
    title: '플러그 인(기술) 고르기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>플러그 인 선택</b>을 누르면 Excel 에서 쓸 수 있는 기술 목록이 나와요. 기술은 자주 하는 일의 절차를 미리 적어 둔 것이에요.' },
    ],
  },
  '1-1-18': {
    title: '기술(interactive-canvas) 고르기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '목록에서 <b>interactive-canvas</b>를 골라요. 시트 데이터를 눌러 보며 살피는 화면으로 만들어 주는 기술이에요.' },
      { t: 'note', tone: 'info', html: '기술은 "이렇게 해 줘"를 정해 둔 힌트예요. 요청 내용에 따라 Copilot 이 기술을 쓸지 스스로 판단하고, 쓰지 않으면 그 이유를 알려 줘요.' },
    ],
  },
  '1-1-19': {
    title: '적격 공급사 가려 달라고 요청하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '기술 이름이 입력칸에 붙었어요. 이어서 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: EXCEL_PROMPT_2 },
      { t: 'ul', items: ['<b>기준</b>: 요구 조건 시트(품질 인증, 규제 승인, 리드타임, 생산능력)', '<b>근거</b>: 최근 받은 메일(보수 안내, 시정 요구)', '<b>결과</b>: 적격 여부 시트에 적격·탈락과 사유'] },
    ],
  },
  '1-1-20': {
    title: '보내고 결과 기다리기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. Copilot 이 요구 조건과 메일을 함께 읽고 공급사 11곳을 하나씩 따져요.' }],
  },
  '1-1-21': {
    title: '결과 유지하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>적격 여부</b> 시트가 새로 생겼어요. 확인했으면 <b>완료</b>(유지)를 눌러요.' },
      { t: 'note', tone: 'info', html: '표의 값에는 메일에서 읽은 내용(예: 정기 보수로 줄어든 생산능력)도 반영돼요. 어떤 근거로 탈락했는지 사유를 꼭 읽어 보세요.' },
    ],
  },
  '1-1-22': {
    title: '두 시트 대조하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>적격 여부</b> 시트에 적격 공급사(RFP 를 받는 곳)와 탈락 공급사, 그리고 탈락 사유가 정리돼 있어요. 아래쪽 시트 탭의 <b>공급사 비교</b>를 눌러 앞에서 만든 비교표와 같은 결과인지 대조해 봐요.' },
      { t: 'note', tone: 'warn', html: '표 한 곳에서 판정이 다르거나 근거가 이상하면 원본 시트와 메일을 직접 확인하세요. 적격이 3곳인 점도 함께 기억해 두세요. 다음 단계에서 이 공급사들의 입찰 응답을 채점해요.' },
    ],
  },
  '1-1-23': {
    title: '내 기술 확인하러 가기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '시간이 지나 공급사 응답이 메일로 도착했어요. 이제 <b>Cowork</b> 로 돌아와요. 왼쪽 <b>플러그 인</b>을 누르고 <b>Cowork</b> 탭을 눌러 내가 만들어 둔 기술을 확인해요.' },
    ],
  },
  '1-1-24': {
    title: '채점 기술 열어 보기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '<b>추가됨</b>에 내 기술 <b>cmo-supplier-screening</b>(공급사 적격 심사)과 <b>cmo-bid-scoring</b>(입찰 채점)이 보여요. <b>cmo-bid-scoring</b>을 눌러 내용을 열어 봐요.' },
      { t: 'note', tone: 'info', html: '기술은 "이런 일은 이 순서로 해 줘"를 적어 둔 문서예요. 채점 기준(가격 35, 품질·GMP 30, 리드타임 20, 거래 관계 10, 위험 5)이 적혀 있어요.' },
    ],
  },
  '1-1-25': {
    title: '새 작업 시작하기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '이제 입찰 응답을 채점해 볼게요. 왼쪽 위의 <b>새로 만들기</b>를 눌러 홈으로 가요.' }],
  },
  '1-1-26': {
    title: 'Cowork 에 한 번에 맡기기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Cowork 모드에서 입력칸에 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 작업', text: COWORK_PROMPT },
      { t: 'ul', items: ['<b>채점</b>: 받은편지함의 입찰 응답을 내 기술로 점수화', '<b>승인</b>: 점수표를 내가 확인한 뒤에만 다음 단계로', '<b>산출</b>: 이해관계자 검토용 발표자료', '<b>일정</b>: 내일 오후 부서장 4명과 검토 회의'] },
    ],
  },
  '1-1-27': {
    title: '보내고 진행 지켜보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Cowork 가 메일을 읽고 내 기술로 채점을 시작해요. 오른쪽 <b>단계</b>와 사용 중인 기술·도구를 지켜봐요.' },
      { t: 'note', tone: 'info', html: '실제로는 몇 분 걸려요. 실습에서는 진행 화면 뒤 점수표가 나온 화면으로 바로 넘어가요.' },
    ],
  },
  '1-1-28': {
    title: '점수표 읽고 근거 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '내가 "점수를 먼저 보여 줘"라고 했으니 Cowork 는 <b>잠정 점수표</b>를 보여 주고 멈춰서 승인을 기다려요. 채팅을 <b>아래로 스크롤</b>해서 순위표, 공급사별 근거, <b>가정 및 자료 공백</b>, 승인 요청까지 읽어요.' },
      { t: 'note', tone: 'warn', html: '점수의 근거가 메일 내용과 같은지, "자료가 없어서 확인하지 못한 것"이 무엇인지 꼭 확인하고 승인하세요. 답변은 실행할 때마다 조금씩 달라요.' },
    ],
  },
  '1-1-29': {
    title: '점수를 승인하고 다음 일 맡기기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '점수표가 맞다고 판단되면 입력칸에 아래 문장을 <b>직접 입력</b>해 승인해요.' },
      { t: 'copy', label: '입력할 답', text: APPROVE_PROMPT },
      { t: 'note', tone: 'info', html: '승인하기 전에는 Cowork 가 발표자료와 회의로 넘어가지 않아요. 부서장이나 시간을 정하고 싶으면 이 답에 함께 적으면 돼요.' },
    ],
  },
  '1-1-30': {
    title: '보내고 발표자료·회의 준비 지켜보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 가 조직도에서 부서장 4명을 찾고, 모두 비는 시간을 찾고, 발표자료를 만들어요.' },
      { t: 'note', tone: 'info', html: '오른쪽 <b>단계</b> 목록이 하나씩 완료로 바뀌어요. 실습에서는 일정 초안이 나온 화면으로 바로 넘어가요.' },
    ],
  },
  '1-1-31': {
    title: '회의 초대 확인하고 보내기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: 'Cowork 가 참석자 4명의 일정이 비는 시간을 찾아 초대장 초안을 만들었어요. <b>중간 위험</b> 표시가 있는 것은 다른 사람에게 가는 동작이라서 꼭 한 번 물어보기 때문이에요.' },
      { t: 'p', html: '제목, 참석자, 안건을 확인하고 <b>보내기</b>를 눌러요.' },
      { t: 'note', tone: 'warn', html: '메일·회의처럼 다른 사람에게 가는 동작은 Cowork 가 먼저 물어봐요. 보내기 전에 받는 사람이 맞는지 꼭 확인하세요.' },
    ],
  },
  '1-1-32': {
    title: '완료 요약과 발표자료 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '작업이 끝났어요. 오른쪽에는 Cowork 가 만든 <b>발표자료 미리 보기</b>가 열려 있어요. 왼쪽 채팅을 <b>아래로 스크롤</b>해서 확정 점수, 발표자료 구성, 회의 정보와 <b>확인해 달라는 내용</b>을 읽어요.' },
      { t: 'note', tone: 'info', html: 'Cowork 의 요약에는 사람이 다시 확인할 부분(예: 참석자가 맞는지, 이미 보낸 초대가 있는지)도 적혀 있어요. 끝까지 읽어 보세요. 답변은 실행할 때마다 조금씩 달라요.' },
    ],
  },
  '1-1-33': {
    title: '이 작업은 크레딧을 얼마나 썼을까?',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '긴 작업은 사용량도 함께 봐야 해요. 왼쪽 아래의 <b>설정 및 기타 항목</b>(톱니바퀴)을 눌러요.' }],
  },
  '1-1-34': {
    title: '사용량 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '메뉴에서 <b>사용량</b>을 눌러요.' }],
  },
  '1-1-35': {
    title: '사용량 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '이번 달 크레딧 사용량과 날짜별 사용 그래프를 볼 수 있어요. 작업 수준을 높이거나 긴 작업을 맡길수록 더 많이 써요. 확인했으면 <b>닫기</b>를 눌러요.' },
      OS_MESSAGE('Copilot 한 곳에서 공급사를 가리고(Excel), 입찰을 채점하고(기술), 발표자료와 회의까지(Cowork) 이어서 맡겼어요. 사람은 점수와 초대를 확인하고 승인했어요.'),
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '공급사를 가리고 입찰을 채점해 회의까지 잡아요',
    lead: '가상 제약사 한결제약의 구매 담당자가 알러벨라정 수요 급증으로 위탁생산(CMO) 공급사를 새로 정해야 해요. Copilot 한 곳에서 이 일을 끝까지 맡겨 봐요.',
    blocks: [
      {
        t: 'flow',
        title: '오늘의 업무 흐름',
        items: [
          { icon: 'layers', title: 'Copilot 앱', text: '채팅·Cowork·코드를 한곳에서 써요' },
          { icon: 'file', title: 'Excel 의 Copilot', text: '공급사 11곳에서 적격 공급사를 가려요' },
          { icon: 'check-circle', title: 'Cowork', text: '입찰 응답을 채점해 승인받아요' },
          { icon: 'users', title: '발표자료·회의', text: '자료를 만들고 검토 회의를 잡아요' },
        ],
      },
      {
        t: 'cards',
        title: '이 챌린지에서 알게 되는 것',
        items: [
          { icon: 'sparkle', title: '내 기술(스킬)', text: '자주 하는 일의 절차를 적어 두면 Copilot 과 Cowork 가 같은 방식으로 일해요.' },
          { icon: 'shield', title: '사람이 승인해요', text: '점수 확정과 회의 초대처럼 영향이 큰 동작은 Cowork 가 먼저 물어봐요.' },
          { icon: 'clock', title: '긴 일도 맡겨요', text: '메일 읽기, 채점, 자료 만들기, 일정 잡기를 한 번의 요청으로 맡겨요.' },
        ],
      },
      { t: 'note', tone: 'tip', html: '회사·의약품·공급사 이름은 모두 <b>가상</b>이에요. 화면은 실제 Copilot, Excel 에서 찍었어요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

// ---- 캡처 ----
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '공급사 가리기 → 입찰 채점 → 발표자료·회의',
      summary: 'Copilot 앱을 둘러보고, Excel 에서 적격 공급사를 가린 뒤, Cowork 에 입찰 채점·발표자료·회의 예약을 맡겨요.',
      estMinutes: 25,
    });
    rec.privacyExtra = PRIVACY;
    // 중간에 실패해도 그때까지 찍은 스텝은 저장돼요(--redo 로 이어 찍을 때 사라지지 않게). 오류는 끝에 알려요.
    try {
      if (PARTS.includes('A')) await partA(rec);
      if (PARTS.includes('B')) await partB(rec);
      if (PARTS.includes('C')) await partC(rec);
    } catch (e) {
      if (e?.name === 'StopCapture') throw e;
      rec.log(`  ✖ 실패: ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
      throw new StopCapture();
    }
  },
};

// A. Copilot 앱 둘러보기 (1-1-01 ~ 1-1-06)
async function partA(rec) {
  if (setup(rec, '1-1-01', '1-1-06')) {
    await newPage(rec);
    await installKeeper(rec.page);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click((p) => p.getByRole('tab', { name: '코드', exact: true }).first(), {
    label: '코드 탭',
    hint: '왼쪽 위의 "홈 | 코드" 토글에서 "코드"예요.',
    settleMs: 6000,
  });
  s = step(rec, '1-1-02');
  await s.click((p) => p.getByRole('tab', { name: '홈', exact: true }).first(), {
    label: '홈 탭',
    hint: '왼쪽 위의 "홈 | 코드" 토글에서 "홈"이에요.',
    settleMs: 4000,
  });
  s = step(rec, '1-1-03');
  await s.click((p) => p.getByRole('radio', { name: 'Cowork', exact: true }).first(), {
    label: 'Cowork 토글',
    hint: '입력창 왼쪽 아래의 "채팅 | Cowork" 중 "Cowork"예요.',
    force: true,
    settleMs: 1500,
  });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('button', { name: /^모델 및 생성 설정/ }).first(), {
    label: '모델과 작업 수준',
    hint: '입력창 오른쪽 아래, 마이크 왼쪽의 "자동 중간"이에요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-05');
  await s.click((p) => p.getByRole('button', { name: /^모델 변경/ }).first(), {
    label: '모델 줄',
    hint: '열린 상자 맨 위의 "자동 중간" 줄이에요(오른쪽에 > 표시).',
    settleMs: 1500,
  });
  s = step(rec, '1-1-06');
  await s.click((p) => p.getByRole('menuitemradio', { name: /^자동/ }).first(), {
    label: '자동',
    hint: '목록 맨 위, "자동 · 작업에 가장 적합한 모델"이에요.',
    popup: POPUP_AUTO,
    after: async (page) => {
      await page.keyboard.press('Escape');
      await sleep(400);
      await page.keyboard.press('Escape');
    },
    settleMs: 1200,
  });
}

// B. Excel 의 Copilot (1-1-07 ~ 1-1-22) — 같은 탭에서 웹 Excel 을 열어요
async function partB(rec) {
  if (setup(rec, '1-1-07', '1-1-22')) {
    await rec.goto(workbookUrl(), { settleMs: 15000 });
  }
  let s = step(rec, '1-1-07');
  await s.click((p) => excelFrame(p).getByRole('button', { name: /^Copilot/ }).first(), {
    label: 'Copilot 단추',
    hint: '오른쪽 아래에 떠 있는 Copilot 아이콘(Copilot과 채팅)이에요.',
    after: async (page) => {
      await paneFrame(page)?.getByRole('button', { name: '설정 및 기타 항목' }).waitFor({ timeout: 60000 }).catch(() => {});
      await sleep(2500);
      await paneFrame(page)?.getByRole('button', { name: /^(해제|Dismiss)$/ }).click({ timeout: 3000 }).catch(() => {});
      await sleep(1000);
    },
    settleMs: 3000,
  });
  s = step(rec, '1-1-08');
  await s.click((p) => pane(p).getByRole('button', { name: /^선택한 모델/ }).first(), {
    label: '모델 단추',
    hint: 'Copilot 창 위쪽의 "자동"이에요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-09');
  await s.click((p) => pane(p).getByRole('menuitemradio', { name: /자동/ }).or(pane(p).getByRole('option', { name: /자동/ })).or(pane(p).getByRole('menuitem', { name: /자동/ })).first(), {
    label: '자동',
    hint: '목록 맨 위의 "자동 · 작업에 가장 적합한 모델"이에요.',
    popup: POPUP_AUTO,
    settleMs: 1500,
  });
  s = step(rec, '1-1-10');
  await s.click((p) => pane(p).getByRole('button', { name: '설정 및 기타 항목' }).first(), {
    label: '설정 및 기타 항목',
    hint: 'Copilot 창 위쪽 오른쪽의 …(점 세 개)예요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-11');
  await s.click((p) => pane(p).getByRole('menuitem', { name: /개인 설정/ }).first(), {
    label: '개인 설정',
    hint: '메뉴 맨 위의 "개인 설정"이에요.',
    settleMs: 4000,
  });
  s = step(rec, '1-1-12');
  await s.click((p) => pane(p).getByRole('button', { name: '취소' }).first(), {
    label: '취소',
    hint: '대화상자 아래 왼쪽의 "취소"예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-13');
  await s.input((p) => pane(p).getByRole('combobox', { name: '채팅 입력' }).first(), EXCEL_PROMPT_1, {
    label: '요청 입력칸',
    hint: '아래의 "Copilot으로 편집" 입력칸이에요.',
    typeDelay: 8,
  });
  s = step(rec, '1-1-14');
  await s.click((p) => pane(p).getByRole('button', { name: /^(보내기|전송|Send)/ }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    wait: { label: 'Copilot 이 비교표를 만드는 중…', afterMs: 3000, until: untilPaneIdle() },
    settleMs: 2500,
  });
  const keep = (p) => pane(p).getByRole('button', { name: /^(완료|유지)/ }).first();
  if (await keep(rec.page).count()) {
    s = step(rec, '1-1-15');
    await s.click(keep, { label: '완료', hint: '결과 아래의 "완료 | 실행 취소" 중 "완료"예요.', settleMs: 2000 });
  }
  s = step(rec, '1-1-16');
  await s.click((p) => pane(p).getByRole('button', { name: '소스, 기술 등 추가' }).first(), {
    label: '소스, 기술 등 추가',
    hint: '입력칸 왼쪽 아래의 + 모양 단추예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-17');
  await s.click((p) => pane(p).getByRole('menuitem', { name: /플러그\s?인 선택/ }).first(), {
    label: '플러그 인 선택',
    hint: '메뉴 중간쯤의 "플러그 인 선택"이에요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-18');
  await s.click((p) => pane(p).getByRole('option', { name: /^interactive-canvas/ }).first(), {
    label: 'interactive-canvas',
    hint: '기술 목록 아래쪽의 "interactive-canvas"예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-19');
  await s.input((p) => pane(p).getByRole('combobox', { name: '채팅 입력' }).first(), ' ' + EXCEL_PROMPT_2, {
    label: '요청 입력칸',
    hint: '기술 이름 뒤에 이어서 입력해요.',
    value: EXCEL_PROMPT_2,
    keysBefore: ['End'],
    typeDelay: 8,
  });
  s = step(rec, '1-1-20');
  await s.click((p) => pane(p).getByRole('button', { name: /^(보내기|전송|Send)/ }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    wait: { label: 'Copilot 이 공급사를 가리는 중…', afterMs: 3000, until: untilPaneIdle(40000) },
    settleMs: 2500,
  });
  if (await keep(rec.page).count()) {
    s = step(rec, '1-1-21');
    await s.click(keep, { label: '완료', hint: '결과 아래의 "완료 | 실행 취소" 중 "완료"예요.', settleMs: 2000 });
  }
  const tabLoc = (p) => excelFrame(p).getByRole('tab', { name: /공급사 비교/ }).first();
  if (await tabLoc(rec.page).count()) {
    s = step(rec, '1-1-22');
    await s.click(tabLoc, { label: '공급사 비교 시트', hint: '화면 아래쪽 시트 탭 맨 왼쪽의 "공급사 비교"예요.', settleMs: 3000 });
  }
}

// C. Cowork 로 입찰 채점·발표자료·회의 (1-1-23 ~ 1-1-34)
async function partC(rec) {
  if (setup(rec, '1-1-23', '1-1-34')) {
    await newPage(rec);
    await installKeeper(rec.page);
    rec.invalidate();
  }
  let s = step(rec, '1-1-23');
  await s.click(sideLink('플러그 인'), { label: '플러그 인', hint: '왼쪽 메뉴의 "플러그 인"이에요.', settleMs: 6000 });
  await s.click((p) => p.getByRole('tab', { name: 'Cowork', exact: true }).first(), {
    label: 'Cowork 탭',
    hint: '"플러그 인" 제목 아래의 "채팅 | Cowork" 탭 중 "Cowork"예요.',
    settleMs: 5000,
  });
  s = step(rec, '1-1-24');
  await s.click((p) => p.getByRole('button', { name: 'cmo-bid-scoring' }).first(), {
    label: 'cmo-bid-scoring',
    hint: '"추가됨" 목록에 있는 내 기술이에요.',
    settleMs: 4000,
  });
  s = step(rec, '1-1-25');
  await s.click(sideLink('새로 만들기'), {
    label: '새로 만들기',
    hint: '왼쪽 메뉴 맨 위의 "새로 만들기"예요.',
    after: async (page) => {
      await sleep(5000);
      const mode = page.getByRole('radio', { name: 'Cowork', exact: true }).first();
      if ((await mode.count()) && (await mode.getAttribute('aria-checked')) !== 'true') await mode.click({ force: true }).catch(() => {});
      await sleep(800);
    },
    settleMs: 1500,
  });
  s = step(rec, '1-1-26');
  await s.input((p) => p.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }).first(), COWORK_PROMPT, {
    label: '작업 입력칸',
    hint: '화면 가운데 "작업 시작" 입력칸이에요.',
    typeDelay: 8,
  });
  s = step(rec, '1-1-27');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    popup: POPUP_WORKFLOW,
    wait: { label: 'Cowork 가 메일을 읽고 채점하는 중…', afterMs: 6000, until: untilIdleOrCard },
    settleMs: 2500,
  });

  // 28: 점수표와 승인 요청이 있는 긴 채팅을 스크롤해서 읽어요
  s = step(rec, '1-1-28');
  const chat = (p) => p.locator('div[role="region"]').filter({ has: p.getByText(/승인해 주세요|승인하시겠|승인 후/) }).last();
  await chat(rec.page).evaluate((el) => (el.scrollTop = 0)).catch(() => {});
  await sleep(1500);
  const region = await cleanScrollArea(rec, s, chat);
  const askRect = await region.contentRect(chat(rec.page).getByText(/승인해 주세요|승인하시겠|승인 후/).last());
  await s.scroll(region, {
    reveal: askRect,
    label: '점수표 아래의 승인 요청',
    hint: '채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. 점수표와 "승인해 주세요" 문장이 보이면 돼요.',
    settleMs: 1200,
  });

  if (process.env.HOL_RFP_STOP === '1-1-28') return;

  s = step(rec, '1-1-29');
  await s.input((p) => p.getByRole('textbox', { name: '채팅 입력' }).first(), APPROVE_PROMPT, {
    label: '답 입력칸',
    hint: '화면 아래의 "Cowork에 메시지 보내기" 입력칸이에요.',
    typeDelay: 8,
  });
  s = step(rec, '1-1-30');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    wait: { label: 'Cowork 가 부서장을 찾고 발표자료를 만드는 중…', afterMs: 6000, until: untilCard },
    settleMs: 2500,
  });
  s = step(rec, '1-1-31');
  await s.click((p) => inviteCard(p).getByRole('button', { name: /^보내기/ }).first(), {
    label: '회의 초대 보내기',
    hint: '일정 카드 오른쪽 아래의 "보내기"예요.',
    wait: { label: 'Cowork 가 마무리하는 중…', afterMs: 6000, until: untilCoworkIdle(45000) },
    settleMs: 4000,
  });
  if (process.env.HOL_RFP_STOP === '1-1-31') return;
  s = step(rec, '1-1-32');
  const deckCard = (p) => p.getByRole('button', { name: /\.pptx, PowerPoint/ }).last();
  const chat2 = (p) => p.locator('div[role="region"]').filter({ has: p.getByRole('button', { name: /\.pptx, PowerPoint/ }) }).last();
  await chat2(rec.page).evaluate((el) => (el.scrollTop = 0)).catch(() => {});
  await sleep(1500);
  const region2 = await cleanScrollArea(rec, s, chat2, { fromText: /점수표를 확인했고 승인해요/ });
  // 카드는 채팅 맨 아래에 있어요. 카드와 바로 위 문장을 덮도록 이미지 맨 아래 185px 를 reveal 로 잡아요(긴 채팅은 레이아웃이 조금씩 움직여 카드 좌표만 재면 박스가 어긋나요)
  const deckBox = await deckCard(rec.page).boundingBox();
  const H2 = region2.result.contentHeight;
  const revealX = Math.max(0, Math.round(deckBox.x - region2.result.box[0]));
  await s.scroll(region2, {
    reveal: [revealX, H2 - 185, Math.min(Math.round(deckBox.width), region2.result.box[2] - revealX), 185],
    label: '채팅 맨 아래의 발표자료 카드',
    hint: '왼쪽 채팅 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. 맨 아래의 "PowerPoint 프레젠테이션" 카드가 보이면 돼요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-33');
  await s.click((p) => p.getByRole('button', { name: '설정 및 기타 항목' }).first(), {
    label: '설정 및 기타 항목',
    hint: '왼쪽 아래 계정 줄 오른쪽의 톱니바퀴예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-34');
  await s.click((p) => p.getByRole('menuitem', { name: '사용량' }).first(), {
    label: '사용량',
    hint: '메뉴의 "설정" 아래 "사용량"이에요.',
    settleMs: 5000,
  });
  s = step(rec, '1-1-35');
  await s.click((p) => p.getByRole('button', { name: /^(닫기|Close)/ }).first(), {
    label: '닫기',
    hint: '사용량 창 오른쪽 위의 닫기(X)예요.',
    settleMs: 2000,
  });
}
