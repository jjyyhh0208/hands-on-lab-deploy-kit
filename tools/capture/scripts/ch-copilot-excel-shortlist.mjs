// 챌린지 5 — "Copilot 앱에서 Excel 까지: 협력업체 고르기" 캡처 스크립트 (데모 7411 의 구간 1·2 = 앱 둘러보기 + Excel 의 Copilot)
//   node capture.mjs run ch-copilot-excel-shortlist [--resume | --redo 1-1-06..1-1-14]
//   node capture.mjs finalize ch-copilot-excel-shortlist
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch5  HOL_CDP_PORT=9555
// 시나리오는 모두 가상이에요(새봄상사 총무팀의 연말 행사, 협력업체 11곳). 테넌트 준비: sample-data/event-vendors.mjs(통합문서, 웹 Excel 홈 "파일 업로드") + 가상 메일 3통([행사] 머리말).
// 통합문서 주소처럼 테넌트가 드러나는 값은 레포에 두지 않고 out/event-workbook.local.json({ "workbookUrl": "…" }) 에서 읽어요.
// 데모와의 대응: 앱 둘러보기 6화면 중 홈→Cowork→Code 만(Autopilot 은 이 테넌트에 없어 제외), Excel 18화면은 같은 순서·같은 클릭. 스텝 순서 = 데모 순서.
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { OLD_ITEMS_PRIVACY, OS_MESSAGE, challengeMeta, newPage, sleep } from './_ch-common.mjs';

const LAB = 'ch-copilot-excel-shortlist';

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const PROMPT_1 = "'협력업체 원본' 시트의 데이터로 협력업체를 한 곳당 한 줄씩, 비용·안전·실적·시설 범주별로 나눈 비교표를 현재 시트에 세로로 쌓아 만들어 줘. 업체끼리 한눈에 비교할 수 있게 해 줘.";
const PROMPT_2 = "이번 행사의 전체 협력업체 목록에 우리 제외 기준을 적용해 줘. '요구 조건' 시트와 최근에 받은 메일을 근거로 누가 견적 요청 대상이고 누가 탈락인지 보여 주고, 탈락 이유별 업체 수 차트와 통과한 업체끼리 나란히 비교하는 카드도 넣어 줘.";

const PRIVACY = {
  ...OLD_ITEMS_PRIVACY({}),
  selectors: ['a[href*="/cowork/#/task/"]', 'a[href*="/chat/conversation/"]'], // 사이드바 '최근 항목'(다른 실습·시험 작업)은 모두 blur
};

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot 앱에서 Excel 로, 협력업체 고르기',
    subtitle: 'Copilot 앱을 둘러본 뒤 Excel 안의 Copilot 으로 협력업체 11곳을 비교하고, 기술(스킬)로 견적 요청 대상을 가려 대시보드로 확인해요',
    thumbnailFromStep: '1-1-18',
    points: 100,
    estMinutes: 5,
    order: 5,
    category: 'copilot-cowork',
    tags: ['Copilot', 'Excel', '기술(스킬)', '대시보드'],
    summary: 'Copilot 앱(채팅·Cowork·코드)을 둘러보고 Excel 로 넘어가, 협력업체 비교표와 견적 요청 대상 판정 대시보드를 Copilot 에게 만들게 해요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(새봄상사 총무팀의 연말 행사, 협력업체 11곳)와 입력 문구는 모두 가상이에요. 통합문서와 가상 메일 3통을 데모 테넌트에 직접 준비한 뒤 그 위에서 실제로 실행한 화면이에요.',
          'Copilot 앱에서 Excel 로 넘어가는 단계(앱 시작 관리자 → Excel → 파일 열기)는 실제 클릭이에요. Excel 아이콘은 새 탭으로 Excel 홈을 열어서, 이 탭을 이어서 찍었어요.',
          '캔버스(대시보드)는 Excel 안에서 만들어진 실제 화면이에요(숫자 카드, 탈락 이유 차트, 탈락 업체 표, 통과 업체 비교 카드, 전체/견적 요청 대상/탈락 단추). 길어서 아래쪽은 스크롤 캡처(긴 이미지)로 찍었어요.',
          'Excel 화면(iframe) 우측 위의 계정 이니셜은 DOM 으로 가릴 수 없어서 이미지에서 blur 했어요(scripts/blur-frames.mjs). 사이드바 최근 항목과 계정 표시는 blur 처리했어요.',
          '데모(원본)와 다른 점: Autopilot 구간(홈→Cowork→Code→Autopilot→알림→브리핑)은 이 테넌트에 Autopilot 이 없어 홈→Cowork→Code 까지만 넣었어요. 데이터 플랫폼의 라이브 모델은 협력업체 원본 시트로, 민감도 레이블 자동 변경은 제외했어요. 내 사용자 기술 선택은 Excel 의 기술 목록에 내 기술이 표시되지 않아 기본 기술(interactive-canvas) 선택으로 이어가요. 세 번째 필터 단추는 데모의 "적격" 대신 "전체"로 돌아와요(긴 화면을 끝까지 스크롤해 비교 카드를 보여 주려고).',
        ],
      },
      scenario: '가상 회사 새봄상사 총무팀: 12월 19일 연말 행사(약 300명)에 함께할 협력업체 11곳 중 견적 요청을 보낼 곳을 가리는 업무',
    },
  });

// ---- 화면 도우미 ----
const excelFrame = (p) => p.frames().find((f) => /officeapps\.live\.com\/x\//.test(f.url()));
const paneFrame = (p) => p.frames().find((f) => /resources\.office\.net/.test(f.url()) && !f.childFrames().some((c) => /loop\.usercontent/.test(c.url())));
const pane = (p) => paneFrame(p) ?? p.mainFrame();
const canvasOuter = (p) => p.frames().find((f) => f.childFrames().some((c) => /loop\.usercontent\.microsoft/.test(c.url())));
const canvasInner = (p) => p.frames().find((f) => /loop\.usercontent\.microsoft\/\?preview=true/.test(f.url()));

function workbookUrl() {
  const file = join(OUT_DIR, 'event-workbook.local.json');
  if (!existsSync(file)) throw new Error(`통합문서 주소 파일이 없어요: ${file} ({ "workbookUrl": "https://…/Doc.aspx?sourcedoc=…" })`);
  return JSON.parse(readFileSync(file, 'utf8')).workbookUrl;
}

// 이 파트의 이동/준비 코드를 실행할지: --redo 범위가 파트의 첫 스텝을 포함하거나, --resume 이면 파트의 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

// HOL_RFP_PARTS=A(또는 AB, B, C…) 로 파트를 나눠 찍어요. A=앱 둘러보기+Excel 열기(01~05), B=Excel 의 Copilot(06~21), C=대시보드(22~26)
const PARTS = (process.env.HOL_RFP_PARTS ?? 'ABC').toUpperCase();

// 계정 선택 화면이 끼어들면 Microsoft 365 데모 테넌트 계정을 눌러요(진행 중인 로그인을 쓰는 것이라 자격증명은 다루지 않아요)
async function chooseAccount(page) {
  const acct = page.getByRole('button', { name: /^admin@/ });
  if (await acct.count()) {
    await acct.first().click();
    await sleep(10000);
  }
}

// 통합문서가 열리고 Excel 프레임이 뜰 때까지
async function untilWorkbookReady(page, timeoutMs = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await chooseAccount(page);
    if (excelFrame(page) && (await excelFrame(page).getByRole('button', { name: /^Copilot/ }).count().catch(() => 0))) {
      await sleep(3000);
      return;
    }
    await sleep(3000);
  }
  throw new Error('통합문서가 열리지 않았어요(시간 초과).');
}

// Copilot 창의 응답이 끝날 때까지: "완료 | 실행 취소" 단추가 뜨면 끝나요(안 뜨면 글이 25초 이상 같을 때까지)
const untilPaneDone = (timeoutMs = 9 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  let prev = '';
  let same = 0;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(4000);
    if (await pane(page).getByRole('button', { name: /^완료/ }).count().catch(() => 0)) {
      await sleep(5000);
      return;
    }
    const txt = await pane(page).locator('body').innerText().catch(() => '');
    same = txt === prev ? same + 1 : 0;
    prev = txt;
    if (Date.now() - t0 > 60000 && same >= 8) return;
  }
  throw new Error('Excel Copilot 응답이 끝나지 않았어요(시간 초과).');
};

// 새 탭이 열리는 클릭: 클릭한 뒤 새 탭으로 갈아타서 이어 찍어요
const followNewTab = (rec) => async (loc, page) => {
  const waiter = page.context().waitForEvent('page', { timeout: 20000 });
  await loc.click();
  const np = await waiter;
  await np.waitForLoadState('domcontentloaded').catch(() => {});
  rec.page = np;
  await np.bringToFront();
  await sleep(9000);
};

// ---- 안내 글 ----
const POPUP_APP_VS_EXCEL = {
  title: 'Copilot 앱과 Excel 안의 Copilot, 뭐가 달라요?',
  lead: '같은 Copilot 이어도 일하는 곳이 달라요.',
  blocks: [
    {
      t: 'compare',
      columns: [
        { label: 'Copilot 앱', tag: '여러 곳을 오가며', icon: 'chat', points: ['메일·일정·파일을 두루 찾아봐요', '채팅, Cowork, 코드를 한곳에서 써요', '예: 이번 주 일정 정리해 줘'], bestFor: '여러 앱에 걸친 일' },
        { label: 'Excel 안의 Copilot', icon: 'file', picked: true, points: ['열려 있는 표를 읽고 직접 고쳐요', '새 시트, 표, 차트를 바로 만들어 넣어요', '예: 이 표로 비교표 만들어 줘'], bestFor: '표 위에서 하는 일' },
      ],
      note: '협력업체 비교는 표 위에서 하는 일이라 Excel 안의 Copilot 이 잘 맞아요.',
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_AUTO = {
  title: '"자동"은 무엇을 해 줘요?',
  lead: '모델을 직접 고르지 않아도 Copilot 이 일에 맞는 모델을 골라 줘요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'sparkle', title: '자동', text: '작업에 가장 알맞은 모델을 알아서 골라요. 처음에는 이대로 쓰면 돼요.' },
        { icon: 'layers', title: '직접 고르기', text: 'Claude(Anthropic)나 GPT(OpenAI)를 골라 쓸 수도 있어요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_SKILL = {
  title: '기술(스킬)이 뭐예요?',
  lead: '자주 하는 일의 방법을 미리 적어 둔 도우미예요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'keyboard', title: '기술을 골라요', text: '목록에서 필요한 기술을 붙여요' },
        { icon: 'sparkle', title: '요청을 적어요', text: '평소 말처럼 한 번에 적어요' },
        { icon: 'check-circle', title: '결과가 나와요', text: '기술이 정한 모양으로 만들어 줘요' },
      ],
    },
    { t: 'note', tone: 'info', html: '이번에 고르는 <b>interactive-canvas</b> 는 표의 데이터를 눌러 가며 볼 수 있는 <b>대시보드 화면</b>으로 만들어 주는 기술이에요.' },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_NEW_SHEET = {
  title: '앞의 비교표와 뭐가 달라졌나요?',
  lead: '같은 데이터인데 보여 주는 방식이 확 달라졌어요.',
  blocks: [
    {
      t: 'compare',
      columns: [
        { label: '앞의 비교표', tag: '표만', icon: 'file', points: ['협력업체마다 한 줄씩 값이 나열돼요', '범주별로 표가 세로로 쌓여요', '결론은 직접 읽어서 찾아요'], bestFor: '값을 나란히 볼 때' },
        { label: '새로 생긴 화면', icon: 'sparkle', picked: true, points: ['숫자 카드로 결과가 한눈에 보여요', '차트와 필터 단추로 눌러 가며 볼 수 있어요', '통과한 업체는 나란히 비교해 줘요'], bestFor: '결론을 바로 볼 때' },
      ],
      note: '메일에서 알게 된 변경(점검, 시정 요구)도 판정에 반영돼서, 표만 봤을 때와 결과가 달라질 수 있어요.',
    },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '홈에서 Cowork 로 바꾸기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '새봄상사 총무팀 행사 담당자는 12월 연말 행사에 함께할 <b>협력업체</b>를 골라야 해요. 후보는 11곳이고, 견적 문의는 조건에 맞는 곳에만 보내려고 해요.' },
      { t: 'p', html: '먼저 Copilot 앱을 둘러봐요. 입력창 아래 토글에서 <b>Cowork</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '<b>채팅</b>은 묻고 답하는 대화이고, <b>Cowork</b>는 여러 단계가 필요한 일을 맡겨 두는 방식이에요.' },
    ],
  },
  '1-1-02': {
    title: '코드 탭 둘러보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Cowork 모드가 되면 입력창 문구가 "작업 시작"으로 바뀌고, 추천 작업이 보여요. 이번에는 왼쪽 위의 <b>코드</b> 탭을 눌러 봐요.' },
      { t: 'note', tone: 'info', html: '코드는 하고 싶은 일을 말로 설명하면 앱이나 대시보드를 만들어 주는 기능이에요. 이번 챌린지에서는 구경만 해요.' },
    ],
  },
  '1-1-03': {
    title: '이제 Excel 로 가요',
    url: 'copilot.cloud.microsoft/code',
    body: [
      { t: 'p', html: 'Copilot 앱에서는 채팅, Cowork, 코드를 한곳에서 쓸 수 있는 걸 봤어요. 그런데 협력업체 11곳의 견적과 점검 결과는 <b>Excel 표</b>에 들어 있어요.' },
      { t: 'p', html: '그래서 표가 있는 Excel 로 이동해요. 왼쪽 위의 <b>앱 시작 관리자</b>(점이 아홉 개 모인 단추)를 눌러요.' },
    ],
  },
  '1-1-04': {
    title: 'Excel 고르기',
    url: 'copilot.cloud.microsoft/code',
    body: [
      { t: 'p', html: '앱 목록에서 <b>Excel</b>을 눌러요. Excel 이 새 탭으로 열려요.' },
      { t: 'note', tone: 'info', html: '누르면 Copilot 앱과 Excel 안의 Copilot 이 어떻게 다른지 알려 드려요.' },
    ],
  },
  '1-1-05': {
    title: '협력업체 파일 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: 'Excel 홈에 방금까지 쓰던 파일이 <b>다음으로 점프백</b> 아래에 보여요. 파일 이름은 <b>연말 행사 협력업체</b>예요. <b>Excel에서 열기</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '이 파일에는 협력업체 11곳의 견적·점검 결과가 있는 <b>협력업체 원본</b> 시트와 우리 기준이 적힌 <b>요구 조건</b> 시트가 있어요. 첫 시트 <b>협력업체 비교</b>는 비어 있어요.' },
    ],
  },
  '1-1-06': {
    title: 'Excel 안에서 Copilot 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '파일이 열렸어요. 오른쪽 아래에 떠 있는 <b>Copilot</b> 아이콘을 눌러 Copilot 창을 열어요. 이제부터 이 표를 보면서 Copilot 에게 일을 시킬 수 있어요.' },
    ],
  },
  '1-1-07': {
    title: '모델 단추 열기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: 'Copilot 창 위쪽에 현재 모델이 <b>자동</b>이라고 보여요. 이 단추를 눌러 어떤 모델을 쓸 수 있는지 볼게요.' }],
  },
  '1-1-08': {
    title: '"자동" 그대로 두기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '목록에 <b>자동</b>(작업에 가장 알맞은 모델), <b>Claude</b>, <b>GPT</b>가 있어요. <b>자동</b>을 골라요.' }],
  },
  '1-1-09': {
    title: '설정 및 기타 항목',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: 'Copilot 창 위쪽 오른쪽의 <b>…</b>(설정 및 기타 항목)를 눌러 메뉴를 열어요.' }],
  },
  '1-1-10': {
    title: '개인 설정 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>개인 설정</b>을 누르면 Copilot 이 나를 어떻게 도와줄지 미리 정해 둘 수 있어요.' },
      { t: 'note', tone: 'info', html: '행사 담당자는 "나는 총무팀 행사 담당자예요", "업체 심사는 점수가 아니라 통과/탈락으로 판정해 줘", "표의 글이 잘리지 않게 줄바꿈해 줘" 같은 지침을 저장해 두었어요.' },
    ],
  },
  '1-1-11': {
    title: '저장된 지침 확인하고 닫기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '저장된 지침을 확인했으면 <b>취소</b>로 닫아요. 한 번 저장해 두면 요청할 때마다 다시 말하지 않아도 계속 적용돼요.' }],
  },
  '1-1-12': {
    title: '비교표 만들어 달라고 요청하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '아래 문장을 입력칸(<b>Copilot으로 편집</b>)에 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: PROMPT_1 },
      { t: 'note', tone: 'info', html: '협력업체 원본 시트에는 업체 11곳의 견적, 점검 결과, 정시 완료율, 수용 인원이 한 줄씩 들어 있어요. 업체 이름은 모두 가상이에요.' },
    ],
  },
  '1-1-13': {
    title: '보내고 표가 만들어지길 기다리기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 시트를 읽고 비교표를 직접 만들어 넣어요. 몇 분 걸려요.' },
      { t: 'note', tone: 'info', html: '실습에서는 잠깐의 대기 화면 뒤 완성된 시트로 넘어가요. 만들어지는 모습은 요청할 때마다 조금씩 달라요.' },
    ],
  },
  '1-1-14': {
    title: '바뀐 내용 유지하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '비교표가 시트에 만들어졌어요. 마음에 들면 <b>완료</b>(유지)를 눌러 확정해요. 마음에 안 들면 <b>실행 취소</b>로 되돌릴 수 있어요.' },
      { t: 'note', tone: 'warn', html: 'Copilot 이 만든 숫자는 <b>협력업체 원본</b> 시트와 한 번 대조해 보세요.' },
    ],
  },
  '1-1-15': {
    title: '이번엔 견적 보낼 업체를 가려 볼게요',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '비교표로 업체를 나란히 봤어요. 이제 <b>누구에게 견적을 요청할지</b> 가려야 해요. 이럴 때는 Copilot 에게 <b>기술(스킬)</b>을 붙여서 요청해요.' },
      { t: 'p', html: '입력칸 왼쪽 아래의 <b>소스, 기술 등 추가</b> 단추(+ 모양)를 눌러요.' },
    ],
  },
  '1-1-16': {
    title: '기술 목록 열기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '메뉴에서 <b>플러그 인 선택</b>을 누르면 Excel 에서 쓸 수 있는 기술 목록이 나와요.' }],
  },
  '1-1-17': {
    title: '기술 고르기: interactive-canvas',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '목록에서 <b>interactive-canvas</b>를 골라요. 표의 데이터를 눌러 가며 볼 수 있는 화면(대시보드)으로 만들어 주는 기술이에요.' },
      { t: 'note', tone: 'info', html: '누르면 기술이 무엇인지 알려 드려요.' },
    ],
  },
  '1-1-18': {
    title: '견적 요청 대상 가려 달라고 요청하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '기술 이름이 입력칸에 붙었어요. 이어서 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: PROMPT_2 },
      { t: 'ul', items: ['<b>기준</b>: 요구 조건 시트(안전·위생 점검, 준비 기간, 수용 인원, 견적)', '<b>근거</b>: 최근에 받은 메일(시설 점검, 위생 시정 요구)', '<b>결과</b>: 숫자 카드, 탈락 이유 차트, 통과 업체 비교 카드'] },
    ],
  },
  '1-1-19': {
    title: '보내고 결과 기다리기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '<b>보내기</b>를 눌러요. Copilot 이 요구 조건과 메일을 함께 읽고 업체 11곳을 하나씩 따져요. 이번에는 시간이 조금 더 걸려요.' }],
  },
  '1-1-20': {
    title: '결과 유지하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: 'Copilot 이 <b>협력업체 심사</b>라는 새 화면(캔버스)을 만들었다고 알려 줘요. 견적 요청 대상이 몇 곳인지, 화면에 어떤 내용이 들어 있는지도 정리해 줘요. 확인했으면 <b>완료</b>(유지)를 눌러요.' },
      { t: 'note', tone: 'warn', html: '답변은 요청할 때마다 조금씩 달라요. 탈락 이유가 원본 시트와 메일 내용에 맞는지 꼭 읽어 보세요.' },
    ],
  },
  '1-1-21': {
    title: '새로 생긴 시트 열기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '화면 아래쪽 시트 탭 맨 오른쪽에 <b>새 시트</b>가 생겼어요(작은 화면 모양 아이콘이 붙어 있어요). 눌러서 열어 봐요.' },
      { t: 'note', tone: 'info', html: '누르면 앞의 비교표와 무엇이 달라졌는지 알려 드려요.' },
    ],
  },
  '1-1-22': {
    title: '아래로 스크롤해서 판정 표 보기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '맨 위에는 전체 협력업체 수, 견적 요청 대상, 탈락 업체 수가 <b>숫자 카드</b>로 보이고, 그 아래에는 <b>탈락 이유별 업체 수 차트</b>, <b>탈락 업체와 이유 표</b>, <b>메일에서 반영한 변경 사항</b>이 있어요. 앞의 비교표에는 없던 화면이에요.' },
      { t: 'p', html: '화면을 <b>아래로 스크롤</b>해서 맨 아래의 <b>전체 협력업체 판정</b> 표와 <b>전체 / 견적 요청 대상 / 탈락</b> 단추가 보이게 해요.' },
    ],
  },
  '1-1-23': {
    title: '"견적 요청 대상" 단추로 통과한 업체만 보기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '표 위의 단추 줄에서 <b>견적 요청 대상</b>을 눌러요. 조건을 모두 통과한 업체만 남아요.' }],
  },
  '1-1-24': {
    title: '"탈락" 단추로 탈락한 업체와 이유 보기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '이번에는 <b>탈락</b>을 눌러요. 탈락한 업체만 남고 업체마다 <b>탈락 이유</b>가 보여요.' },
      { t: 'note', tone: 'info', html: '원본 시트만 보면 통과인 업체도 최근 메일(시설 점검, 위생 시정 요구)에 문제가 적혀 있으면 탈락으로 바뀔 수 있어요. 표 위쪽의 <b>메일 근거</b> 칸에서 반영한 내용을 확인해 보세요.' },
    ],
  },
  '1-1-25': {
    title: '"전체" 단추로 처음 상태로 돌아오기',
    url: 'excel.cloud.microsoft',
    body: [{ t: 'p', html: '마지막으로 <b>전체</b>를 눌러 모든 협력업체가 보이는 처음 상태로 돌아와요. 단추를 누를 때마다 같은 표가 걸러져서 보이는 거예요.' }],
  },
  '1-1-26': {
    title: '통과한 업체끼리 나란히 비교하기',
    url: 'excel.cloud.microsoft',
    body: [
      { t: 'p', html: '화면을 <b>위로 스크롤</b>하면 견적 요청 대상 업체를 <b>나란히 비교하는 카드</b>가 있어요. 견적, 선금, 준비 기간, 수용 인원, 만족도 같은 항목을 한눈에 비교할 수 있어요.' },
      { t: 'note', tone: 'tip', html: '항목마다 가장 유리한 값에 "최고" 같은 표시가 붙어요. 마지막으로 이 카드를 보고 견적을 요청할 업체를 정하면 돼요.' },
      OS_MESSAGE('Copilot 앱에서 시작해 Excel 안에서 표 비교, 기술을 붙인 판정, 대시보드까지 한 번에 끝냈어요. 메일의 최신 소식까지 반영해서 견적을 보낼 업체를 정했어요.'),
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '연말 행사 협력업체, 견적 보낼 곳을 골라요',
    lead: '새봄상사 총무팀 행사 담당자가 12월 19일 연말 행사에 함께할 협력업체 11곳 중 견적 문의를 보낼 곳을 정해야 해요. Copilot 앱에서 시작해 Excel 의 Copilot 으로 끝까지 해 봐요.',
    blocks: [
      {
        t: 'flow',
        title: '오늘의 업무 흐름',
        items: [
          { icon: 'layers', title: 'Copilot 앱', text: '채팅·Cowork·코드를 둘러봐요' },
          { icon: 'file', title: 'Excel 열기', text: '협력업체 11곳이 든 표로 가요' },
          { icon: 'sparkle', title: '비교표 만들기', text: 'Copilot 에게 표를 만들게 해요' },
          { icon: 'panel-right', title: '대시보드 확인', text: '기술로 판정한 결과를 눌러 가며 봐요' },
        ],
      },
      {
        t: 'cards',
        title: '이 챌린지에서 알게 되는 것',
        items: [
          { icon: 'file', title: '표 위에서 바로 일해요', text: 'Excel 안의 Copilot 은 열려 있는 표를 읽고 새 시트까지 만들어 줘요.' },
          { icon: 'sparkle', title: '기술(스킬)을 붙여요', text: '자주 하는 일의 방법을 미리 적어 둔 기술을 붙이면 결과가 새로운 모양으로 나와요.' },
          { icon: 'shield', title: '메일까지 반영해요', text: '표에 없는 최근 소식(점검, 시정 요구)도 근거로 읽어서 판정해요.' },
        ],
      },
      { t: 'note', tone: 'tip', html: '회사와 협력업체 이름은 모두 <b>가상</b>이에요. 화면은 실제 Copilot 과 Excel 에서 찍었어요.' },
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
      title: 'Excel 로 넘어가 협력업체 고르기',
      summary: 'Copilot 앱을 둘러보고 Excel 로 넘어가, 협력업체 비교표를 만들고 기술(interactive-canvas)로 견적 요청 대상을 가려 대시보드로 확인해요.',
      estMinutes: 5,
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

// A. Copilot 앱 둘러보기 + Excel 열기 (1-1-01 ~ 1-1-05)
async function partA(rec) {
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click((p) => p.getByRole('radio', { name: 'Cowork', exact: true }).first(), {
    label: 'Cowork 토글',
    hint: '입력창 왼쪽 아래의 "채팅 | Cowork" 중 "Cowork"예요.',
    force: true,
    settleMs: 1500,
  });
  s = step(rec, '1-1-02');
  await s.click((p) => p.getByRole('tab', { name: '코드', exact: true }).first(), {
    label: '코드 탭',
    hint: '왼쪽 위의 "홈 | 코드" 토글에서 "코드"예요.',
    settleMs: 6000,
  });
  s = step(rec, '1-1-03');
  await s.click((p) => p.getByRole('button', { name: '앱 등', exact: true }).first(), {
    label: '앱 시작 관리자',
    hint: '왼쪽 위 "Copilot" 글자 오른쪽의 점 아홉 개 모양 단추예요.',
    settleMs: 2000,
    // 코드 화면이 아직 준비 중이면 첫 클릭이 메뉴를 못 열 때가 있어서, 메뉴가 안 열렸으면 한 번 더 눌러요
    perform: async (loc, page) => {
      for (let i = 0; i < 3; i++) {
        await loc.click();
        await sleep(1800);
        if (await page.getByRole('menuitem', { name: /^Excel 앱 열기/ }).count()) return;
      }
    },
  });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('menuitem', { name: /^Excel 앱 열기/ }).first(), {
    label: 'Excel',
    hint: '앱 목록 위쪽 줄, Word 오른쪽의 초록색 Excel 아이콘이에요.',
    popup: POPUP_APP_VS_EXCEL,
    perform: async (loc, page) => {
      await followNewTab(rec)(loc, page);
      // "다음으로 점프백" 카드는 가장 최근에 연 파일을 보여줘요(같은 계정을 쓰는 다른 작업이 연 파일일 수 있음) → 내 파일이 아니면 멈춰요
      const card = await rec.page.evaluate(() => (document.body.innerText.match(/다음으로 점프백([\s\S]*?)서식 파일/) || [])[1] || '');
      if (!card.includes('연말 행사 협력업체')) throw new Error(`점프백 카드가 내 통합문서가 아니에요: ${card.replace(/\s+/g, ' ').slice(0, 60)} — 내 통합문서를 다시 연 뒤 파트 A 를 다시 찍으세요.`);
    },
    settleMs: 2500,
  });
  s = step(rec, '1-1-05');
  await s.click((p) => p.getByRole('button', { name: 'Excel에서 열기', exact: true }).first(), {
    label: 'Excel에서 열기',
    hint: '"다음으로 점프백" 아래, 연말 행사 협력업체 파일 카드의 "Excel에서 열기"예요.',
    after: async (page) => {
      await untilWorkbookReady(page);
    },
    settleMs: 2000,
  });
}

// B. Excel 의 Copilot (1-1-06 ~ 1-1-21)
async function partB(rec) {
  if (setup(rec, '1-1-06')) {
    await rec.goto(workbookUrl(), { settleMs: 8000 });
    await untilWorkbookReady(rec.page);
    // 이전에 열려 있던 Copilot 창이 있으면 닫아서 처음 상태로
    const closeBtn = pane(rec.page).getByRole('button', { name: /Copilot Chat 닫기/ });
    if (await closeBtn.count().catch(() => 0)) {
      await closeBtn.first().click().catch(() => {});
      await sleep(1500);
    }
    rec.invalidate();
  }
  let s = step(rec, '1-1-06');
  await s.click((p) => excelFrame(p).getByRole('button', { name: /^Copilot/ }).first(), {
    label: 'Copilot 단추',
    hint: '화면 오른쪽 아래에 떠 있는 Copilot 아이콘(Copilot과 채팅)이에요.',
    after: async (page) => {
      await pane(page).getByRole('button', { name: '설정 및 기타 항목' }).waitFor({ timeout: 60000 }).catch(() => {});
      await sleep(2500);
      await pane(page).getByRole('button', { name: /^(해제|Dismiss)$/ }).click({ timeout: 3000 }).catch(() => {});
      await sleep(1000);
    },
    settleMs: 2500,
  });
  s = step(rec, '1-1-07');
  await s.click((p) => pane(p).getByRole('button', { name: /^선택한 모델/ }).first(), {
    label: '모델 단추',
    hint: 'Copilot 창 위쪽의 "자동"이에요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-08');
  await s.click((p) => pane(p).getByRole('menuitemradio', { name: /자동/ }).or(pane(p).getByRole('option', { name: /자동/ })).or(pane(p).getByRole('menuitem', { name: /자동/ })).first(), {
    label: '자동',
    hint: '목록 맨 위의 "자동 · 작업에 가장 적합한 모델"이에요.',
    popup: POPUP_AUTO,
    settleMs: 1500,
  });
  s = step(rec, '1-1-09');
  await s.click((p) => pane(p).getByRole('button', { name: '설정 및 기타 항목' }).first(), {
    label: '설정 및 기타 항목',
    hint: 'Copilot 창 위쪽 오른쪽의 …(점 세 개)예요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-10');
  await s.click((p) => pane(p).getByRole('menuitem', { name: /개인 설정/ }).first(), {
    label: '개인 설정',
    hint: '메뉴 맨 위의 "개인 설정"이에요.',
    settleMs: 4000,
  });
  s = step(rec, '1-1-11');
  await s.click((p) => pane(p).getByRole('button', { name: '취소' }).first(), {
    label: '취소',
    hint: '대화상자 아래 왼쪽의 "취소"예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-12');
  await s.input((p) => pane(p).getByRole('combobox', { name: '채팅 입력' }).first(), PROMPT_1, {
    label: '요청 입력칸',
    hint: '아래의 "Copilot으로 편집" 입력칸이에요.',
    typeDelay: 8,
  });
  s = step(rec, '1-1-13');
  await s.click((p) => pane(p).getByRole('button', { name: /^(보내기|전송|Send)/ }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    wait: { label: 'Copilot 이 비교표를 만드는 중…', afterMs: 3000, until: untilPaneDone() },
    settleMs: 2500,
  });
  s = step(rec, '1-1-14');
  await s.click((p) => pane(p).getByRole('button', { name: /^완료/ }).first(), {
    label: '완료',
    hint: '결과 아래의 "완료 | 실행 취소" 중 "완료"예요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-15');
  await s.click((p) => pane(p).getByRole('button', { name: '소스, 기술 등 추가' }).first(), {
    label: '소스, 기술 등 추가',
    hint: '입력칸 왼쪽 아래의 + 모양 단추예요.',
    settleMs: 1500,
  });
  s = step(rec, '1-1-16');
  await s.click((p) => pane(p).getByRole('menuitem', { name: /플러그\s?인 선택/ }).first(), {
    label: '플러그 인 선택',
    hint: '메뉴 중간쯤의 "플러그 인 선택"이에요.',
    settleMs: 3000,
  });
  s = step(rec, '1-1-17');
  await s.click((p) => pane(p).getByRole('option', { name: /^interactive-canvas/ }).first(), {
    label: 'interactive-canvas',
    hint: '기술 목록 아래쪽의 "interactive-canvas"예요. (Visualization 범주)',
    popup: POPUP_SKILL,
    settleMs: 1500,
  });
  s = step(rec, '1-1-18');
  await s.input((p) => pane(p).getByRole('combobox', { name: '채팅 입력' }).first(), ' ' + PROMPT_2, {
    label: '요청 입력칸',
    hint: '기술 이름 뒤에 이어서 입력해요.',
    value: PROMPT_2,
    keysBefore: ['End'],
    typeDelay: 8,
  });
  s = step(rec, '1-1-19');
  await s.click((p) => pane(p).getByRole('button', { name: /^(보내기|전송|Send)/ }).first(), {
    label: '보내기',
    hint: '입력칸 오른쪽 끝의 보내기 단추예요.',
    wait: { label: 'Copilot 이 업체를 판정하고 화면을 만드는 중…', afterMs: 3000, until: untilPaneDone() },
    settleMs: 2500,
  });
  s = step(rec, '1-1-20');
  await s.click((p) => pane(p).getByRole('button', { name: /^완료/ }).first(), {
    label: '완료',
    hint: '결과 아래의 "완료 | 실행 취소" 중 "완료"예요.',
    settleMs: 2500,
  });
  // 새로 생긴 캔버스 시트: 탭 이름은 Copilot 이 정해요(계산용 시트 "(Calc)" 는 제외하고 맨 오른쪽의 것)
  const canvasTab = (p) =>
    excelFrame(p)
      .getByRole('tab')
      .filter({ hasNotText: /Calc|협력업체 비교|협력업체 원본|요구 조건/ })
      .last();
  s = step(rec, '1-1-21');
  await s.click(canvasTab, {
    label: '새로 생긴 시트',
    hint: '화면 아래쪽 시트 탭 맨 오른쪽, 작은 화면 모양 아이콘이 붙은 새 시트예요.',
    popup: POPUP_NEW_SHEET,
    settleMs: 9000,
  });
}

// C. 대시보드 둘러보기 (1-1-22 ~ 1-1-26): 캔버스는 Excel 안의 iframe 이고 스크롤 요소는 #preview-pane 이에요
async function partC(rec) {
  const scroller = (p) => canvasOuter(p).locator('#preview-pane');
  const filterBtn = (n) => (p) => canvasInner(p).getByRole('button').nth(n);
  if (setup(rec, '1-1-22')) {
    if (!canvasOuter(rec.page)) throw new Error('캔버스 시트가 열려 있지 않아요. 파트 B 를 먼저 끝내세요.');
    await scroller(rec.page).evaluate((el) => (el.scrollTop = 0)).catch(() => {});
    // 필터는 처음 상태("전체")에서 시작해요
    await canvasInner(rec.page).getByRole('button').nth(0).click().catch(() => {});
    await sleep(1500);
    await sleep(1500);
    rec.invalidate();
  }
  let s = step(rec, '1-1-22');
  const region = await s.scrollArea(scroller, {});
  // 맨 아래의 "전체 협력업체 판정" 표(전체/견적 요청 대상/탈락 단추 포함)가 보일 때까지 내려요
  const tableHead = await region.contentRect(canvasInner(rec.page).getByText('전체 협력업체 판정', { exact: true }).last());
  const tableTop = Math.max(0, tableHead[1] - 8);
  await s.scroll(region, {
    reveal: [0, tableTop, region.result.box[2], region.result.contentHeight - tableTop],
    label: '전체 협력업체 판정 표와 단추',
    hint: '대시보드 위에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. 맨 아래에 "전체 협력업체 판정" 표와 단추 줄이 보이면 돼요.',
    settleMs: 1200,
  });
  s = step(rec, '1-1-23');
  await s.click(filterBtn(1), {
    label: '견적 요청 대상 단추',
    hint: '표 위 단추 줄의 두 번째 단추예요(통과한 업체만 보기).',
    settleMs: 1500,
  });
  s = step(rec, '1-1-24');
  await s.click(filterBtn(2), {
    label: '탈락 단추',
    hint: '표 위 단추 줄의 세 번째 단추예요(탈락한 업체만 보기).',
    settleMs: 1500,
  });
  s = step(rec, '1-1-25');
  await s.click(filterBtn(0), {
    label: '전체 단추',
    hint: '표 위 단추 줄의 첫 번째 단추예요(모든 업체 보기).',
    settleMs: 1500,
  });
  s = step(rec, '1-1-26');
  const region2 = await s.scrollArea(scroller, { startAt: 'initial' });
  const cardsHead = await region2.contentRect(canvasInner(rec.page).getByText('견적 요청 대상 업체 나란히 비교', { exact: true }).last());
  const cardsTop = Math.max(0, cardsHead[1] - 12);
  const nextHead = await region2.contentRect(canvasInner(rec.page).getByText('전체 협력업체 판정', { exact: true }).last());
  await s.scroll(region2, {
    reveal: [0, cardsTop, region2.result.box[2], Math.min(nextHead[1], cardsTop + 400) - cardsTop],
    label: '통과한 업체 비교 카드',
    hint: '대시보드 위에서 마우스 휠을 위로 굴리거나 화면을 위로 밀어요. "견적 요청 대상 업체 나란히 비교" 카드가 보이면 돼요.',
    settleMs: 1200,
  });
}
