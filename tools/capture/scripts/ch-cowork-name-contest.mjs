// 챌린지 — "Cowork 로 신제품 이름 시안 평가하고 출시 회의까지" 캡처 스크립트 (실제 화면: Copilot 앱 → Cowork → 내 기술 → 승인 카드 → PowerPoint 웹 → /cost)
//   node capture.mjs run ch-cowork-name-contest [--resume | --redo 1-1-05..1-1-10]
//   node capture.mjs finalize ch-cowork-name-contest
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-name-contest  HOL_CDP_PORT=9556
// 시나리오는 모두 가상이에요(새싹푸드·'무설탕 곡물 스낵바'·이름 시안 4개). 테넌트 준비: 가상 메일 4통(제목 "[이름공모] 시안 N - …") + 내 기술 name-proposal-scoring.
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { OLD_ITEMS_PRIVACY, PERSONA_NAMES, challengeMeta, newPage, sideLink, sleep } from './_ch-common.mjs';

const LAB = 'ch-cowork-name-contest';

// ---- 입력 문구(복사 블록 = 실제 입력값) ----
const COWORK_PROMPT = '받은편지함에 제목이 [이름공모]로 시작하는 신제품 이름 시안 메일 4통이 도착했어요. 내 기술로 시안을 채점해서 점수표를 먼저 보여 주고 승인 여부를 선택지로 물어봐 줘. 내가 점수를 승인하면 점수표 파일과 검토 발표자료를 먼저 만든 다음, 내일 오후 2시에 상품기획·마케팅·디자인·영업 담당자 4명과 1시간짜리 출시 회의를 예약해 줘.';
const COST_COMMAND = '/cost';
const SKILL = 'name-proposal-scoring';
const DECK = '신제품 이름 시안 검토.pptx';

// Microsoft 365 데모 테넌트의 다른 사람 이름(디렉터리 데모 사용자)은 화면에서만 blur 해요
const DEMO_USERS = ['Monica Thompson', 'Daichi Maruyama', 'Ronak Gupta', 'Sasha Ouellet', 'Hadar Caspit', 'Mario Rogers', 'Eka Siahaan', 'Lisa Taylor', 'Cora Thomas', 'Corey Gray', 'Sonia Rees', 'Omar Bennett'];
// 이전 챌린지(공급사 RFP)가 만든 기술·메일·작업 문구가 이 챌린지 화면에 섞이지 않게 가려요
const OTHER_CHALLENGE_TEXTS = ['cmo-bid-scoring', 'cmo-supplier-screening', '한결제약', '알러벨라', '위탁생산', '입찰', '\\[행사\\]', '협력업체'];
const PRIVACY = {
  ...OLD_ITEMS_PRIVACY({ names: DEMO_USERS }),
  selectors: ['a[href*="/cowork/#/task/"]', 'a[href*="/chat/conversation/"]'], // 사이드바 '최근 항목'(다른 실습·시험 작업)은 모두 blur
  textMasks: [...PERSONA_NAMES, ...DEMO_USERS, 'HR 현황', ...OTHER_CHALLENGE_TEXTS],
};

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Cowork 로 신제품 이름 공모 시안 채점하고 출시 회의까지',
    subtitle: '메일로 받은 이름 시안 4개를 내 기술로 채점하고, 점수표·발표자료·출시 회의까지 Cowork 에 맡겨요',
    thumbnailFromStep: '1-1-15',
    points: 100,
    estMinutes: 5,
    order: 6,
    category: 'copilot-cowork',
    tags: ['Cowork', '기술(스킬)', 'PowerPoint', '승인'],
    summary: 'Cowork 에 이름 시안 채점을 맡기고, 점수표를 승인한 뒤 발표자료와 출시 회의 초대까지 받아 보는 과정을 따라가요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(새싹푸드·무설탕 곡물 스낵바·이름 시안 4개)와 입력 문구는 모두 가상이에요. 가상 메일 4통과 내 기술(name-proposal-scoring)을 데모 테넌트에 직접 준비한 뒤 그 위에서 실제로 실행한 화면이에요.',
          '발표자료는 웹 PowerPoint 를 같은 탭에서 열어 찍었어요(PowerPoint 에서 열기는 원래 새 탭으로 열려요).',
          '회의 초대는 데모 테넌트 안의 데모 사용자에게만 보냈어요. 참석자 이름과 계정 정보는 blur 처리했어요.',
          '긴 채팅(점수표 읽기)은 스크롤 캡처(긴 이미지)로 찍었어요. 채팅 영역의 가장자리 페이드(mask-image)는 캡처하는 동안만 꺼서 이음새에 흐린 줄이 남지 않게 했어요.',
          '기술 이름에는 영어 소문자·숫자·하이픈만 쓸 수 있어서 name-proposal-scoring 으로 만들었어요(설명과 지침은 한국어).',
          '응답은 실행할 때마다 조금씩 달라요. 안내 글은 응답 문장에 기대지 않고 화면에서 눌러야 할 곳을 설명해요.',
        ],
      },
      scenario: '가상 식품회사 새싹푸드 상품기획팀: 신제품 이름 공모에 들어온 시안 4개를 채점해 점수표·발표자료를 만들고 출시 회의를 잡는 업무',
    },
  });

// ---- 화면 도우미 ----
const ppFrame = (p) => p.frames().find((f) => /usc-powerpoint\.officeapps\.live\.com\/pods\/ppt/.test(f.url()));

// 긴 채팅을 스크롤 캡처할 때 프레임마다 나타났다 사라져 이음새를 흔드는 요소
const SCROLL_HIDE = ['button[aria-label="최신 항목으로 스크롤"]', '[aria-label="테이블 작업"]'];

// Cowork 채팅 영역은 위쪽 가장자리를 mask-image 로 흐리게 해요. 캡처하는 동안만 끄고 겹침을 220px 로 늘려요(README '긴 채팅 스크롤 캡처 팁').
async function cleanScrollArea(rec, step, target, opts = {}) {
  const noMask = await rec.page.addStyleTag({ content: '[role="region"]{mask-image:none !important;-webkit-mask-image:none !important;}' });
  try {
    return await step.scrollArea(target, { hide: SCROLL_HIDE, overlap: 220, ...opts });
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
          if (/신제품 이름|name-proposal|이름공모|새싹/.test(el.textContent || '')) el.setAttribute('data-hol-keep', '');
        });
      }, 400);
    })
    .catch(() => {});
}

// 화면에 나온 데모 사용자 이름("이름 (메일)")을 읽어 blur 목록에 더해요
async function learnNames(page) {
  const found = await page
    .evaluate(() => [...document.body.innerText.matchAll(/([A-Z][a-z]+(?: [A-Z][a-z]+)+)\s*\([\w.]+@/g)].map((m) => m[1]))
    .catch(() => []);
  for (const n of found) {
    if (!PRIVACY.names.includes(n)) PRIVACY.names.push(n);
    if (!PRIVACY.textMasks.includes(n)) PRIVACY.textMasks.push(n);
  }
}

const isBusy = (page) => page.getByText('작업 중입니다. 다음 단계는 무엇인가요?').count();

// 점수 승인 선택 카드(선택지 + 건너뛰기)가 뜰 때까지
const untilQuestionCard = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 8 * 60 * 1000) {
    if (await page.getByRole('button', { name: '건너뛰기' }).count()) {
      await sleep(2500);
      return;
    }
    await sleep(3000);
  }
  throw new Error('점수 승인 선택 카드가 나타나지 않았어요(시간 초과).');
};
// 일정 카드("일정 이벤트를 만드시겠습니까?")가 뜰 때까지. 다른 질문 카드가 또 뜨면 멈춰요
const untilInviteCard = async (page) => {
  const t0 = Date.now();
  let others = 0;
  while (Date.now() - t0 < 20 * 60 * 1000) {
    if (await page.getByText(/일정 이벤트를 만드시겠습니까/).count()) {
      await sleep(3500);
      return;
    }
    if (await page.getByRole('button', { name: '건너뛰기' }).count()) {
      if (++others >= 3) throw new Error('일정 카드 대신 다른 질문 카드가 떴어요. 화면을 확인하세요.');
    } else others = 0;
    await sleep(4000);
  }
  throw new Error('일정 카드가 나타나지 않았어요(시간 초과).');
};
// Cowork 가 작업을 끝낼 때까지(입력칸이 다시 "메시지 보내기" 상태가 되고 발표자료가 목록에 있을 때)
const untilDone = (minMs = 20000, timeoutMs = 15 * 60 * 1000) => async (page) => {
  const t0 = Date.now();
  let idle = 0;
  while (Date.now() - t0 < timeoutMs) {
    await sleep(5000);
    idle = (await isBusy(page)) ? 0 : idle + 1;
    if (Date.now() - t0 >= minMs && idle >= 3) return;
  }
  throw new Error('Cowork 작업이 끝나지 않았어요(시간 초과).');
};
const untilCostCard = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 3 * 60 * 1000) {
    if (await page.getByText(/크레딧 [\d,]+개가 사용되었습니다/).count()) {
      await sleep(2500);
      return;
    }
    await sleep(2000);
  }
  throw new Error('/cost 사용량 카드가 나타나지 않았어요(시간 초과).');
};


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
        { icon: 'file', title: '메일 읽기', text: '받은편지함의 이름 시안 4통을 찾아요' },
        { icon: 'check-circle', title: '내 기술로 채점', text: '정해 둔 기준과 점수 배분을 써요' },
        { icon: 'shield', title: '물어보고 멈춤', text: '점수표를 보여 주고 내 승인을 기다려요' },
      ],
    },
    { t: 'note', tone: 'info', html: '오른쪽 <b>작업 영역</b>에서 단계와 사용 중인 기술·도구를 볼 수 있어요. 기다리는 동안 다음 화면을 읽어 보세요.' },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: 'Cowork 로 바꾸기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '새싹푸드 상품기획 담당자는 신제품 <b>무설탕 곡물 스낵바</b>의 이름 공모에서 시안 4개를 메일로 받았어요. 이 일을 Copilot 앱 한 곳에서 맡겨 볼 거예요. 먼저 입력창 아래 <b>채팅 | Cowork</b> 토글에서 <b>Cowork</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '채팅은 묻고 답하는 대화, Cowork 는 여러 단계가 필요한 일을 통째로 맡겨 두는 방식이에요.' },
    ],
    actions: [{ label: 'Cowork 토글', hint: '입력창 왼쪽 아래의 "채팅 | Cowork" 중 "Cowork"예요.' }],
  },
  '1-1-02': {
    title: '모델과 작업 수준 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '일을 맡기기 전에 어떤 모델이 일하는지 볼게요. 입력창 오른쪽의 <b>자동 중간</b>(모델과 작업 수준)을 눌러요.' }],
    actions: [{ label: '모델과 작업 수준', hint: '입력창 오른쪽 아래, 마이크 왼쪽의 "자동 중간"이에요.' }],
  },
  '1-1-03': {
    title: '모델 목록 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '열린 상자 맨 위의 <b>모델</b> 줄을 눌러 고를 수 있는 모델 목록을 열어요.' }],
    actions: [{ label: '모델 줄', hint: '열린 상자 맨 위의 "자동 중간" 줄이에요(오른쪽에 > 표시).' }],
  },
  '1-1-04': {
    title: '"자동" 모델 그대로 두기',
    url: 'copilot.cloud.microsoft/home',
    body: [{ t: 'p', html: '목록에 <b>자동</b>(작업에 가장 적합한 모델), <b>GPT</b>(OpenAI), <b>Claude</b>(Anthropic)가 있어요. 이번 일은 <b>자동</b>이면 충분해요. <b>자동</b>을 골라요.' }],
    actions: [{ label: '자동', hint: '목록 맨 위, "자동 · 작업에 가장 적합한 모델"이에요.', popup: POPUP_AUTO }],
  },
  '1-1-05': {
    title: '내 기술 보러 가기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '이름 시안은 정해 둔 기준으로 점수를 매겨야 해요. 그 기준은 내 <b>기술(스킬)</b>에 미리 적어 두었어요. 왼쪽 메뉴의 <b>플러그 인</b>을 눌러 확인해 봐요.' },
    ],
    actions: [{ label: '플러그 인', hint: '왼쪽 메뉴의 "플러그 인"이에요.' }],
  },
  '1-1-06': {
    title: '내 기술 목록 열기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '이 화면에는 쓸 수 있는 플러그 인이 모여 있어요. <b>추가됨</b> 옆의 <b>모두 관리</b>를 누르면 내가 만든 기술이 목록으로 보여요.' }],
    actions: [{ label: '모두 관리', hint: '"추가됨" 줄 오른쪽 끝의 "모두 관리 >"예요.' }],
  },
  '1-1-07': {
    title: '채점 기술 열어 보기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '목록에서 내 기술 <b>name-proposal-scoring</b>을 눌러 내용을 열어 봐요.' },
      { t: 'note', tone: 'info', html: '기술 이름은 영어 소문자·숫자·하이픈(-)만 쓸 수 있어서 <b>name-proposal-scoring</b>(이름 시안 채점)으로 지었어요.' },
      { t: 'note', tone: 'info', html: '기술은 "이런 일은 이 순서로 해 줘"를 적어 둔 문서예요. 이 기술에는 채점 기준(기억하기 쉬움 30, 발음하기 쉬움 25, 브랜드 어울림 25, 상표 위험 20)과 "점수표를 보여 주고 승인을 받은 뒤에 파일을 만든다"는 순서가 적혀 있어요.' },
    ],
    actions: [{ label: SKILL, hint: '목록에서 이름이 name-proposal-scoring 인 카드예요.' }],
  },
  '1-1-08': {
    title: '새 작업 시작하기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [{ t: 'p', html: '기준을 확인했으니 이제 일을 맡겨 볼게요. 왼쪽 위의 <b>새로 만들기</b>를 눌러 홈으로 가요.' }],
    actions: [{ label: '새로 만들기', hint: '왼쪽 메뉴 맨 위의 "새로 만들기"예요.' }],
  },
  '1-1-09': {
    title: '시안 채점을 한 번에 맡기기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Cowork 모드에서 입력칸에 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 작업', text: COWORK_PROMPT },
      { t: 'ul', items: ['<b>채점</b>: 받은편지함의 이름 시안 4통을 내 기술로 점수화', '<b>승인</b>: 점수표를 내가 확인한 뒤에만 다음 단계로', '<b>산출</b>: 점수표 파일과 검토 발표자료', '<b>일정</b>: 내일 오후 2시 출시 회의'] },
    ],
    actions: [{ label: '작업 입력칸', hint: '화면 가운데 "작업 시작" 입력칸이에요.' }],
  },
  '1-1-10': {
    title: '보내고 점수표 기다리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Cowork 가 메일을 읽고 내 기술의 기준으로 채점을 시작해요.' },
      { t: 'note', tone: 'info', html: '실습에서는 잠깐의 대기 화면 뒤 점수표가 나온 화면으로 바로 넘어가요.' },
    ],
    actions: [{ label: '보내기', hint: '입력칸 오른쪽 끝의 보내기 단추예요.', popup: POPUP_WORKFLOW }],
  },
  '1-1-11': {
    title: '점수표를 읽고 승인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '"점수표를 먼저 보여 줘"라고 했으니 Cowork 는 <b>잠정 점수표</b>를 보여 주고 멈춰서 승인을 물어봐요. 채팅을 <b>위로 스크롤</b>해서 순위표와 근거를 확인해요.' },
      { t: 'p', html: '점수가 맞다고 판단되면 다시 내려와 선택지에서 <b>점수 승인</b>을 눌러요.' },
      { t: 'note', tone: 'warn', html: '점수의 근거가 메일 내용과 같은지 꼭 확인하고 승인하세요. 답변은 실행할 때마다 조금씩 달라요.' },
    ],
    actions: [
      { label: '점수표 위로 스크롤', hint: '채팅 영역에서 마우스 휠을 위로 굴리거나 화면을 아래로 끌어 순위표가 보이게 해요.' },
      { label: '점수 승인', hint: '다시 맨 아래로 내려가면 "점수 승인 / 수정 요청 / 직접 입력" 선택지가 있어요.' },
    ],
  },
  '1-1-12': {
    title: '승인 제출하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>점수 승인</b>이 골라졌어요. 이제 <b>제출</b>을 눌러 Cowork 에 답을 보내요. 승인 전에는 파일이나 초대를 만들지 않았어요.' },
      { t: 'note', tone: 'info', html: '파일 만들기와 회의 준비가 끝날 때까지 몇 분 걸려요. 실습에서는 회의 초대 카드가 나온 화면으로 바로 넘어가요.' },
    ],
    actions: [{ label: '제출', hint: '선택지 카드 오른쪽 아래의 "제출"이에요.' }],
  },
  '1-1-13': {
    title: '회의 초대 확인하고 보내기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '점수표 파일과 발표자료가 만들어졌고, Cowork 가 참석자 4명의 출시 회의 초대장을 준비했어요. 메일·회의처럼 다른 사람에게 가는 동작은 Cowork 가 먼저 물어봐요.' },
      { t: 'p', html: '초대장의 제목, 참석자, 시간, 안건을 확인하고 <b>보내기</b>를 눌러요.' },
      { t: 'note', tone: 'warn', html: '보내기 전에 받는 사람과 시간이 맞는지 꼭 확인하세요.' },
    ],
    actions: [
      { label: '회의 초대 보내기', hint: '초대장 카드 오른쪽 아래의 "보내기"예요.', wait: undefined },
    ],
  },
  '1-1-14': {
    title: '완성된 발표자료 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '작업이 끝났어요. 점수표 파일과 검토 발표자료가 만들어졌고, 요약에는 확정 순위와 확인할 점이 적혀 있어요. 발표자료를 눌러 미리 봐요.' },
      { t: 'note', tone: 'info', html: '발표자료 카드는 대화 안이나 오른쪽 <b>작업 영역</b>의 출력 목록에 있어요. 답변은 실행할 때마다 조금씩 달라요.' },
    ],
    actions: [{ label: '발표자료(.pptx)', hint: '대화 맨 아래의 "신제품 이름 시안 검토" PowerPoint 카드예요. 오른쪽 작업 영역 "출력" 목록에도 있어요.' }],
  },
  '1-1-15': {
    title: 'PowerPoint 에서 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '오른쪽에 발표자료 미리 보기가 열렸어요. 슬라이드를 하나씩 넘겨 보려면 <b>PowerPoint 에서 열기</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '실제로는 새 탭에서 열리지만, 실습에서는 같은 화면에서 이어서 보여 줘요.' },
    ],
    actions: [{ label: 'PowerPoint 에서 열기', hint: '미리 보기 오른쪽 위의 주황색 "PowerPoint에서 열기" 단추예요.' }],
  },
  '1-1-16': {
    title: '슬라이드 2: 종합 점수 보기',
    url: 'powerpoint (웹)',
    body: [{ t: 'p', html: '발표자료가 열렸어요. 왼쪽 썸네일에서 <b>2번 슬라이드</b>를 눌러요. 시안별 종합 점수가 막대 차트로 정리돼 있어요.' }],
    actions: [{ label: '슬라이드 2', hint: '왼쪽 썸네일 목록의 두 번째 슬라이드예요.' }],
  },
  '1-1-17': {
    title: '슬라이드 3: 항목별 점수 보기',
    url: 'powerpoint (웹)',
    body: [{ t: 'p', html: '종합 점수가 어떻게 나왔는지 항목별로 봐요. <b>3번 슬라이드</b>를 눌러요.' }],
    actions: [{ label: '슬라이드 3', hint: '왼쪽 썸네일 목록의 세 번째 슬라이드예요.' }],
  },
  '1-1-18': {
    title: '슬라이드 4: 시안 비교 보기',
    url: 'powerpoint (웹)',
    body: [{ t: 'p', html: '항목별 점수 표가 보여요. 이름의 쓰임새와 제안 배경도 비교해 볼게요. <b>4번 슬라이드</b>를 눌러요.' }],
    actions: [{ label: '슬라이드 4', hint: '왼쪽 썸네일 목록의 네 번째 슬라이드예요.' }],
  },
  '1-1-19': {
    title: '슬라이드 5: 상표 확인 보기',
    url: 'powerpoint (웹)',
    body: [{ t: 'p', html: '이름이 겹치는 곳은 없는지가 중요해요. <b>5번 슬라이드</b>를 눌러 비슷한 이름 확인 결과와 최종 의견을 봐요.' }],
    actions: [{ label: '슬라이드 5', hint: '왼쪽 썸네일 목록의 다섯 번째 슬라이드예요.' }],
  },
  '1-1-20': {
    title: '슬라이드 6: 시안별 근거 보기',
    url: 'powerpoint (웹)',
    body: [{ t: 'p', html: '시안마다 왜 이 점수를 줬는지 근거가 있어야 설득할 수 있어요. <b>6번 슬라이드</b>를 눌러요.' }],
    actions: [{ label: '슬라이드 6', hint: '왼쪽 썸네일 목록의 여섯 번째 슬라이드예요.' }],
  },
  '1-1-21': {
    title: 'PowerPoint 안의 Copilot 열기',
    url: 'powerpoint (웹)',
    body: [
      { t: 'p', html: '발표자료를 더 다듬고 싶다면 PowerPoint 안에서도 Copilot 을 부를 수 있어요. 오른쪽 위의 <b>Copilot</b> 단추를 눌러요.' },
    ],
    actions: [{ label: 'Copilot 단추', hint: '리본 오른쪽 끝, 색이 있는 Copilot 아이콘이에요.' }],
  },
  '1-1-22': {
    title: 'Cowork 대화로 돌아가기',
    url: 'powerpoint (웹)',
    body: [
      { t: 'p', html: 'PowerPoint 옆 Copilot 창에서는 요약하기, 레이아웃 정리 같은 편집을 바로 시킬 수 있어요. 오늘은 구경만 하고, 화면 아무 곳이나 눌러 Cowork 대화로 돌아가요.' },
    ],
    actions: [{ label: '아무 곳이나 누르기', hint: 'Copilot 창 안 아무 곳이나 눌러요.' }],
  },
  '1-1-23': {
    title: '사용량 확인 명령 입력하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '긴 작업은 크레딧을 얼마나 썼는지도 확인해야 해요. 입력칸에 아래 명령을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 명령', text: COST_COMMAND },
      { t: 'note', tone: 'info', html: '<b>/cost</b>를 치면 아래에 명령 목록이 뜨는데, 그대로 두고 다음으로 넘어가요. 이 명령은 크레딧을 쓰지 않아요.' },
    ],
    actions: [{ label: '메시지 입력칸', hint: '화면 아래 "Cowork에 메시지 보내기" 입력칸이에요.' }],
  },
  '1-1-24': {
    title: '이 작업의 크레딧 사용량 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 이 작업에 쓴 크레딧과 이번 달 사용량이 카드로 나와요.' },
    ],
    actions: [{ label: '보내기', hint: '입력칸 오른쪽 끝의 보내기 단추예요.' }],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '이름 시안을 채점하고 출시 회의까지 잡아요',
    lead: '가상 식품회사 새싹푸드의 상품기획 담당자가 신제품 이름 공모에서 시안 4개를 메일로 받았어요. Copilot 의 Cowork 에 이 일을 맡겨 봐요.',
    blocks: [
      {
        t: 'flow',
        title: '오늘의 업무 흐름',
        items: [
          { icon: 'layers', title: '내 기술', text: '채점 기준을 적어 둔 기술을 확인해요' },
          { icon: 'check-circle', title: 'Cowork 채점', text: '메일 시안을 읽고 점수표를 만들어요' },
          { icon: 'shield', title: '내 승인', text: '점수표와 회의 초대는 내가 확인해요' },
          { icon: 'file', title: '발표자료·사용량', text: '자료를 확인하고 크레딧도 살펴봐요' },
        ],
      },
      {
        t: 'cards',
        title: '이 챌린지에서 알게 되는 것',
        items: [
          { icon: 'sparkle', title: '내 기술(스킬)', text: '자주 하는 일의 기준과 순서를 적어 두면 Cowork 가 같은 방식으로 일해요.' },
          { icon: 'shield', title: '사람이 승인해요', text: '점수 확정과 회의 초대처럼 영향이 큰 동작은 Cowork 가 먼저 물어봐요.' },
          { icon: 'clock', title: '긴 일도 맡겨요', text: '메일 읽기, 채점, 파일 만들기, 일정 잡기를 한 번의 요청으로 맡겨요.' },
        ],
      },
      { t: 'note', tone: 'tip', html: '회사·제품·이름 시안은 모두 <b>가상</b>이에요. 화면은 실제 Copilot, PowerPoint 에서 찍었어요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

// 이 파트의 이동/준비 코드를 실행할지: --redo 범위가 파트와 겹치거나, --resume 이면 파트의 첫 스텝이 아직 안 끝났을 때, 일반 실행이면 항상
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

// ---- 캡처 ----
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '이름 시안 채점 → 승인 → 출시 회의',
      summary: 'Cowork 에 이름 시안 채점을 맡기고, 점수표를 승인한 뒤 발표자료와 출시 회의 초대, 사용량까지 확인해요.',
      estMinutes: 5,
    });
    rec.privacyExtra = PRIVACY;
    try {
      await partA(rec);
      await partB(rec);
      await partC(rec);
    } catch (e) {
      if (e?.name === 'StopCapture') throw e;
      rec.log(`  ✖ 실패: ${e.message.split('\n')[0]}`);
      process.exitCode = 1;
      throw new StopCapture();
    }
  },
};

// A. Cowork 모드 → 모델 → 내 기술 (1-1-01 ~ 1-1-08)
async function partA(rec) {
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    await installKeeper(rec.page);
    rec.invalidate();
  }
  if (rec.redo && rec.redo.from === '1-1-05') {
    // --redo 1-1-05.. : 기록 없이 홈의 Cowork 모드까지 이동
    await newPage(rec);
    await installKeeper(rec.page);
    await rec.page.getByRole('radio', { name: 'Cowork', exact: true }).first().click({ force: true });
    await sleep(2000);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click((p) => p.getByRole('radio', { name: 'Cowork', exact: true }).first(), { label: 'Cowork 토글', hint: TEXT['1-1-01'].actions[0].hint, force: true, settleMs: 1500 });
  s = step(rec, '1-1-02');
  await s.click((p) => p.getByRole('button', { name: /^모델 및 생성 설정/ }).first(), { label: '모델과 작업 수준', hint: TEXT['1-1-02'].actions[0].hint, settleMs: 1500 });
  s = step(rec, '1-1-03');
  await s.click((p) => p.getByRole('button', { name: /^모델 변경/ }).first(), { label: '모델 줄', hint: TEXT['1-1-03'].actions[0].hint, settleMs: 1500 });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('menuitemradio', { name: /^자동/ }).first(), {
    label: '자동',
    hint: TEXT['1-1-04'].actions[0].hint,
    popup: POPUP_AUTO,
    after: async (page) => {
      await page.keyboard.press('Escape');
      await sleep(400);
      await page.keyboard.press('Escape');
    },
    settleMs: 1200,
  });
  s = step(rec, '1-1-05');
  await s.click(sideLink('플러그 인'), { label: '플러그 인', hint: TEXT['1-1-05'].actions[0].hint, settleMs: 6000 });
  s = step(rec, '1-1-06');
  await s.click((p) => p.getByText('모두 관리', { exact: true }).first(), { label: '모두 관리', hint: TEXT['1-1-06'].actions[0].hint, settleMs: 5000 });
  s = step(rec, '1-1-07');
  await s.click((p) => p.getByRole('button', { name: new RegExp(`^${SKILL}`) }).or(p.getByText(SKILL, { exact: true })).first(), { label: SKILL, hint: TEXT['1-1-07'].actions[0].hint, settleMs: 4000 });
  s = step(rec, '1-1-08');
  await s.click(sideLink('새로 만들기'), {
    label: '새로 만들기',
    hint: TEXT['1-1-08'].actions[0].hint,
    after: async (page) => {
      await sleep(5000);
      const mode = page.getByRole('radio', { name: 'Cowork', exact: true }).first();
      if ((await mode.count()) && (await mode.getAttribute('aria-checked')) !== 'true') await mode.click({ force: true }).catch(() => {});
      await sleep(800);
    },
    settleMs: 1500,
  });
}

// B. 맡기기 → 점수표 승인 → 회의 초대 → 완료 (1-1-09 ~ 1-1-14)
async function partB(rec) {
  let s = step(rec, '1-1-09');
  await s.input((p) => p.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }).first(), COWORK_PROMPT, { label: '작업 입력칸', hint: TEXT['1-1-09'].actions[0].hint, typeDelay: 8 });
  s = step(rec, '1-1-10');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).first(), {
    label: '보내기',
    hint: TEXT['1-1-10'].actions[0].hint,
    popup: POPUP_WORKFLOW,
    wait: { label: 'Cowork 가 메일을 읽고 채점하는 중…', afterMs: 6000, until: untilQuestionCard },
    settleMs: 2500,
  });
  await installKeeper(rec.page);

  // 11: 점수표(채팅 위쪽)를 읽고, 아래에 고정된 선택 카드에서 '점수 승인'
  s = step(rec, '1-1-11');
  const chat = (p) => p.locator('div[role="region"][aria-label="채팅 메시지"]').first();
  const region = await cleanScrollArea(rec, s, chat, { startAt: 'initial' });
  await s.scroll(region, {
    reveal: (p) => chat(p).locator('table').first(),
    label: '점수표 위로 스크롤',
    hint: TEXT['1-1-11'].actions[0].hint,
    settleMs: 1200,
  });
  await s.click((p) => p.getByRole('option').filter({ hasText: '점수 승인' }).first(), { label: '점수 승인', hint: TEXT['1-1-11'].actions[1].hint, settleMs: 1000 });
  s = step(rec, '1-1-12');
  await s.click((p) => p.getByRole('button', { name: /^제출/ }).first(), {
    label: '제출',
    hint: TEXT['1-1-12'].actions[0].hint,
    wait: { label: 'Cowork 가 점수표·발표자료를 만들고 회의를 준비하는 중…', afterMs: 6000, until: untilInviteCard },
    settleMs: 2500,
  });
  await learnNames(rec.page);

  // 13: 초대장을 확인하고 '보내기'. 초대장 본문 스크롤 창은 높이 243px 에 실제 스크롤 거리가 17px 뿐이라(좁은 화면에서 창이 80px 밑으로 작아져 쓸 수 없어서) 스크롤 액션은 만들지 않아요.
  s = step(rec, '1-1-13');
  await s.click((p) => p.getByRole('button', { name: /^보내기: 일정/ }).first(), {
    label: '회의 초대 보내기',
    hint: TEXT['1-1-13'].actions[0].hint,
    // 초대가 마지막 단계라 보내자마자 완료 화면이 돼요. 가짜 대기 화면을 만들지 않고 완료될 때까지 기다린 뒤 결과 화면을 다음 프레임으로 써요.
    after: untilDone(20000),
    settleMs: 4000,
  });

  // 14: 발표자료 카드(대화 안, 보이면) 또는 작업 영역 출력 목록의 pptx
  s = step(rec, '1-1-14');
  const chatCard = rec.page.getByRole('button', { name: /\.pptx, PowerPoint/ }).last();
  const panelItem = rec.page.getByRole('button', { name: /^신제품 이름 시안 검토\.pptx\s/ }).first();
  const useChat = (await chatCard.count()) && (await chatCard.isVisible().catch(() => false)) && (await chatCard.boundingBox().then((b) => b && b.y > 0 && b.y + b.height < 1000).catch(() => false));
  const deckLoc = useChat ? chatCard : panelItem;
  await s.click(() => deckLoc, {
    label: '발표자료(.pptx)',
    hint: TEXT['1-1-14'].actions[0].hint,
    // 미리 보기 머리글(제목·단추)이 그려질 때까지. 뼈대 화면에서 멈추면 새로고침해서 다시 열어요.
    after: async (page) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const ok = await ppFrame(page)?.getByRole('button', { name: 'PowerPoint에서 열기' }).first().waitFor({ state: 'attached', timeout: 30000 }).then(() => true).catch(() => false);
        if (ok) break;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await sleep(12000);
        const again = page.getByRole('button', { name: /^신제품 이름 시안 검토\.pptx\s/ }).first();
        await again.click({ timeout: 20000 }).catch(() => {});
      }
      await sleep(5000);
    },
    settleMs: 2000,
  });
}

// C. 웹 PowerPoint → 대화로 돌아와 /cost (1-1-15 ~ 1-1-24)
async function partC(rec) {
  // Cowork 대화 주소: --redo 로 PowerPoint 화면에서 이어 찍을 때를 위해 파일에 남겨 둬요(테넌트 주소라 레포 밖 out/ 에만)
  const taskUrlFile = join(OUT_DIR, LAB, 'task-url.txt');
  let taskUrl = rec.redo && rec.redo.from > '1-1-15' && existsSync(taskUrlFile) ? readFileSync(taskUrlFile, 'utf8').trim() : rec.page.url();
  let s = step(rec, '1-1-15');
  await s.click([1349, 12, 140, 32], {
    label: 'PowerPoint 에서 열기',
    hint: TEXT['1-1-15'].actions[0].hint,
    perform: async (_loc, page) => {
      taskUrl = page.url();
      mkdirSync(join(OUT_DIR, LAB), { recursive: true });
      writeFileSync(taskUrlFile, taskUrl, 'utf8');
      const ctx = page.context();
      const [np] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }), page.mouse.click(1419, 28)]);
      for (let i = 0; i < 40; i++) {
        if (/sharepoint\.com\/:p:/i.test(np.url())) break;
        const tile = np.getByText('MOD Administrator', { exact: true }).first();
        if (/login\.microsoftonline\.com/.test(np.url()) && (await tile.count().catch(() => 0))) await tile.click().catch(() => {});
        await sleep(1500);
      }
      const url = np.url();
      await np.close().catch(() => {});
      if (!/sharepoint\.com\/:p:/i.test(url)) throw new Error(`PowerPoint 웹 주소를 얻지 못했어요: ${url.slice(0, 80)}`);
      // 대화 연결 값을 빼면 Copilot 창이 닫힌 상태로 열려요(데모와 같은 순서: 슬라이드 → Copilot 단추)
      const clean = url.replace(/&wdbizchatconversationid=[^&]*/g, '').replace(/&wdConversationSource=[^&]*/g, '');
      await page.goto(clean, { waitUntil: 'domcontentloaded' });
    },
    after: async (page) => {
      for (let i = 0; i < 40; i++) {
        const pf = ppFrame(page);
        if (pf && (await pf.getByRole('option').count().catch(() => 0)) >= 7) break;
        await sleep(1500);
      }
      await sleep(3500);
    },
    settleMs: 3000,
  });
  const thumb = (k) => (p) => ppFrame(p).getByRole('option').nth(k);
  const slideSteps = [
    ['1-1-16', 1],
    ['1-1-17', 2],
    ['1-1-18', 3],
    ['1-1-19', 4],
    ['1-1-20', 5],
  ];
  for (const [id, k] of slideSteps) {
    s = step(rec, id);
    await s.click(thumb(k), { label: `슬라이드 ${k + 1}`, hint: TEXT[id].actions[0].hint, settleMs: 2500 });
  }
  s = step(rec, '1-1-21');
  await s.click((p) => ppFrame(p).getByRole('button', { name: /Copilot과 채팅/ }).first(), {
    label: 'Copilot 단추',
    hint: TEXT['1-1-21'].actions[0].hint,
    after: async (page) => {
      await ppFrame(page).getByText(/프레젠테이션을 편집해/).first().waitFor({ timeout: 40000 }).catch(() => {});
      await sleep(2500);
    },
    settleMs: 2000,
  });
  // 22: 화면 아무 곳이나 눌러 Cowork 대화로 — 데모와 같은 "다음으로" 동작. 대화 주소로 같은 탭을 되돌려요.
  s = step(rec, '1-1-22');
  await s.click([1222, 128, 378, 740], {
    label: '아무 곳이나 누르기',
    hint: TEXT['1-1-22'].actions[0].hint,
    perform: async (_loc, page) => {
      await page.goto(taskUrl, { waitUntil: 'domcontentloaded' });
    },
    after: async (page) => {
      await page.getByRole('textbox', { name: /채팅 입력|Cowork에 메시지 보내기/ }).first().waitFor({ timeout: 60000 }).catch(() => {});
      await sleep(6000);
      await installKeeper(page);
    },
    settleMs: 3000,
  });
  s = step(rec, '1-1-23');
  await s.input((p) => p.getByRole('textbox', { name: /채팅 입력|Cowork에 메시지 보내기/ }).first(), COST_COMMAND, {
    label: '메시지 입력칸',
    hint: TEXT['1-1-23'].actions[0].hint,
    typeDelay: 60,
    after: async (page) => {
      await sleep(1800);
      await page.keyboard.press('Enter'); // 목록의 "/cost" 를 골라 입력칸에 넣어요(바로 보내지는 않아요)
      await sleep(1200);
    },
    settleMs: 800,
  });
  s = step(rec, '1-1-24');
  await s.click((p) => p.getByRole('button', { name: '보내기', exact: true }).first(), {
    label: '보내기',
    hint: TEXT['1-1-24'].actions[0].hint,
    // 마지막 액션의 결과 화면은 저장되지 않아서, 결과 카드가 뜬 화면을 이 대기 프레임으로 보여 줘요(오래 머물게 6초)
    wait: { label: '사용량 카드가 나타나요', afterMs: 5000, ms: 6000, until: untilCostCard },
    after: async (page) => {
      await page.mouse.move(700, 300);
      await sleep(1500);
    },
    settleMs: 1000,
  });
}








