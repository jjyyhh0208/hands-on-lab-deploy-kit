// 챌린지 8 — "Copilot 홈에서 채팅·Cowork 시작하고 프로젝트로 묶기" 캡처 스크립트: 실제 Copilot 앱(홈 → 모델 선택 → Word 브리핑 → 기술 저장 → Cowork 되풀이 작업 → 프로젝트)
//   node capture.mjs run ch-copilot-home-briefing [--resume | --redo 1-1-07..1-1-12]
//   node capture.mjs finalize ch-copilot-home-briefing
// 병렬 캡처라서 전용 프로필/포트로 띄워요: HOL_PROFILE_DIR=%LOCALAPPDATA%\hands-on-lab\playwright-profile-ch8  HOL_CDP_PORT=9559
// 시나리오는 모두 가상이에요(다온생활 · 신제품 "맑은숨 미니"). 테넌트 준비: sample-data/generate-home.mjs 가 만든 문서 2개를 Microsoft 365 데모 테넌트 계정 OneDrive "내 파일" 맨 위에 올리고
//   (파일 이름 앞의 "[홈]" 은 같은 테넌트에서 병렬로 도는 다른 캡처와 섞이지 않게 하는 접두어), 프로젝트 "[홈] 맑은숨 출시" 를 하나 만들어 둬요.
// 환경 값(조직 계정 감지 정규식)은 레포에 두지 않고 out/ch-copilot-home-briefing/ctx.json 에 둬요(.gitignore 대상): { "corpPattern": "…" }
// 안내 글의 원본은 아래 TEXT 예요(글만 고칠 때는 finalize 만 다시).
// 파트로 나눠 찍을 수 있어요: HOL_HOME_PARTS=A(홈·모델) B(브리핑·편집·메모) C(기술) D(Cowork·프로젝트). 끝낸 파트 뒤는 `--resume` 이나 `--redo a..b` 로 이어요.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/config.mjs';
import { StopCapture } from '../lib/recorder.mjs';
import { COWORK_STOP, challengeMeta, newPage, sleep, untilGone, untilScheduleCard } from './_ch-common.mjs';

const LAB = 'ch-copilot-home-briefing';
const CTX_FILE = join(OUT_DIR, LAB, 'ctx.json');
const readCtx = () => (existsSync(CTX_FILE) ? JSON.parse(readFileSync(CTX_FILE, 'utf8')) : {});
export const saveCtx = (patch) => {
  mkdirSync(join(OUT_DIR, LAB), { recursive: true });
  writeFileSync(CTX_FILE, JSON.stringify({ ...readCtx(), ...patch }, null, 2), 'utf8');
};

// ---- 입력 문구(복사 블록 = 실제 입력값). 데모와 같은 순서·같은 뜻의 한국어예요 ----
const BRIEF_PROMPT = '첨부한 고객 조사 요약을 바탕으로 출시팀을 위한 한 페이지 브리핑을 Word 문서로 만들어 주세요. 고객이 가장 많이 말한 주제, 가장 큰 걱정, 다음 주 경영진 출시 검토 회의에서 쓸 발언 요점을 넣어 주세요. 맨 아래에는 조사 범위 메모도 넣어 주세요.';
const NEXT_NOTE = '다음 단계: 출시팀 사전 모임에서 담당자를 정하고 일정을 맞춰요.';
const MEMO = '필터 교체 비용 문구는 마케팅팀과 한 번 더 확인해 주세요.';
const SKILL_PROMPT = '방금 한 브리핑 작성 과정과 Word 형식을 기술(스킬)로 만들어 주세요. 이름은 home-research-brief 로 하고, 새 고객 조사 자료가 올 때마다 같은 한 페이지 브리핑이 나오게 해 주세요.';
const WATCH_PROMPT = '첨부한 2026년 12월 사업 검토 문서를 1시간마다 확인해서 계속 지켜봐 주세요. 문서가 바뀔 때마다 무엇이 달라졌는지 요약해 주고, 관련된 Teams 대화도 함께 추적해 주세요. 답은 모두 한국어로 해 주세요.';
const RESEARCH_FILE = '[홈] 맑은숨 고객 조사 요약.docx';
const REVIEW_FILE = '[홈] 2026년 12월 사업 검토.docx';
const PROJECT_NAME = '[홈] 맑은숨 출시';
const SKILL_NAME = 'home-research-brief';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: Copilot 홈에서 채팅·Cowork 시작하고 프로젝트로 묶기',
    subtitle: '홈에서 모델을 고르고, 고객 조사로 Word 브리핑을 만들어 기술로 저장한 뒤, 계속 지켜보는 일은 Cowork 에 맡기고 프로젝트에 모아요',
    thumbnailFromStep: '1-1-01',
    points: 150,
    estMinutes: 10,
    order: 8,
    category: 'copilot-cowork',
    tags: ['Copilot 홈', '채팅', 'Cowork', '기술(스킬)', '프로젝트'],
    summary: '가상 회사 다온생활의 신제품 출시 담당자가 되어, Copilot 홈에서 시작해요. 고객 조사 요약으로 Word 브리핑을 만들고 기술로 저장한 뒤, 사업 검토 문서를 계속 지켜보는 일은 Cowork 에 맡기고 프로젝트에 모아요.',
    labMeta: {
      capture: {
        notes: [
          '시나리오(다온생활·맑은숨 미니·고객 조사 요약·사업 검토 문서)와 입력 문구는 모두 가상이에요. 데모 테넌트의 OneDrive 에 한국어 문서 2개와 프로젝트 1개를 직접 만들어 둔 뒤 그 위에서 실제로 실행한 화면이에요.',
          '브리핑 문서·기술 카드·Cowork 작업 이름과 설명은 AI 가 만들어서 실행할 때마다 달라요. 안내 글은 그 문장에 기대지 않고 쓰였어요.',
          '참고 데모와 다른 점: ① 이 환경의 Word 메모(댓글) 창에는 미리 달린 메모가 없어서(브리핑 문서를 Copilot 이 새로 만들어요) 학습자가 새 메모를 쓰는 스텝으로 바꿨어요. ② 채팅 대화의 ⋯ 메뉴에는 "프로젝트로 이동"이 없어서(Cowork 작업 메뉴에만 있어요) 채팅을 프로젝트에 담는 화면은 뺐고, Cowork 작업만 프로젝트로 옮겨요. ③ 기술을 저장할 때 "자동으로 쓰도록 허용" 확인 창은 이 환경에서 나오지 않아 뺐어요. ④ 채팅에 "계속 지켜봐 달라"고 하면 "Cowork 로 보내기" 추천 카드 대신 채팅 안에서 한 번 확인하고 끝나서, 홈에서 Cowork 를 직접 골라 시작해요. Cowork 의 "자동화 활성화" 카드와 트리거 패널은 이 환경에서 "되풀이 작업을 만드시겠습니까?" 카드와 오른쪽 "예약된 작업" 패널(매시 정각)이에요.',
          '이 테넌트의 데모 사용자 이름·프로필 사진·파일 이름·사이드바 목록은 가리지 않고 그대로 보여요(테넌트 밖의 실제 조직 계정이 화면에 나오면 캡처를 멈추도록 했어요). 메뉴·팝오버·창은 위치가 멈춘 뒤 찍고, 박스는 메뉴 줄·목록 줄 전체로 쟀어요. 합성(편집)한 화면은 없어요.',
        ],
      },
    },
  });

// ---- 화면 도우미 ----
// 가리는 것 없음: Microsoft 365 데모 테넌트 데이터는 그대로 보여요. 조직 계정(진짜 신원)이 DOM 에 나타나면 guardIdentity 가 캡처를 멈춰요.
const PRIVACY = {};
const guardIdentity = async (page) => {
  const p = readCtx().corpPattern;
  if (!p) throw new Error('ctx.json 에 corpPattern(조직 계정 이름·메일 정규식)이 필요해요. 데모 사용자는 가리지 않으니 조직 계정 감지가 유일한 안전장치예요.');
  const text = await page.locator('body').innerText().catch(() => '');
  if (new RegExp(p, 'i').test(text)) throw new Error('조직 계정 정보가 화면에 보여요. 캡처를 멈췄어요(데모 테넌트 계정 MOD Administrator 로 전환 후 --resume).');
};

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

const nav = (p) => p.getByRole('navigation').first();
// redo 준비용: 왼쪽 목록에서 이 챌린지의 브리핑 대화(제목에 "고객조사"나 "브리핑")를 열어요
const openMyChat = async (page) => {
  await nav(page).getByRole('link', { name: /고객조사|브리핑/ }).first().click();
  await sleep(9000);
};
const composer = (p) => p.getByRole('textbox').first();
const sendBtn = (p) => p.getByRole('button', { name: '보내기', exact: true }).first();
const plusBtn = (p) => p.getByRole('button', { name: '첨부 파일 추가' }).first();
const modeRadio = (name) => (p) => p.getByRole('radio', { name, exact: true }).first();

// Word 의 메뉴 한 줄 전체(iframe 안 좌표 → 페이지 좌표로 옮겨서)
const menuRowBox = async (loc, rect) => {
  const r = await loc.evaluate((el) => {
    const me = el.getBoundingClientRect();
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const b = n.getBoundingClientRect();
      if (b.width >= 200 && b.height >= 40 && b.height <= 80) return { dx: b.x - me.x, dy: b.y - me.y, w: b.width, h: b.height };
    }
    return null;
  });
  return r ? { x: rect.x + r.dx, y: rect.y + r.dy, width: r.w, height: r.h } : rect;
};
const wideRowBox = async (loc, rect) => {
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

// Word(채팅 옆에 열리는 Office in Copilot)와 파일 선택 창은 iframe 이에요. 프레임이 뜰 때까지 기다린 뒤 그 안의 요소를 잡아요.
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
const inWord = (fn) => async (p) => fn(await waitFrame(p, /wordeditorframe/));
const inPicker = (fn) => async (p) => fn(await waitFrame(p, /FilePicker\.aspx/));

// 파트 분할 실행 도우미
const PARTS = (process.env.HOL_HOME_PARTS ?? 'ABCD').toUpperCase();
const STOP_BEFORE = process.env.HOL_HOME_STOP_BEFORE ?? '';
const live = (s) => s.constructor.name !== 'SkippedStep';
const setup = (rec, firstId) => (rec.redo ? rec.redo.from <= firstId && rec.redo.to >= firstId : rec.resuming ? !rec.completed.has(firstId) : true);

/* ───────────── 팝업 ───────────── */
const POPUP_MODE = {
  title: '채팅과 Cowork, 뭐가 달라요?',
  lead: '한 번에 끝나는 일은 채팅, 이어지는 일은 Cowork 예요.',
  blocks: [
    {
      t: 'compare',
      columns: [
        { label: '채팅', tag: '묻고 답하기', icon: 'chat', points: ['질문하면 바로 답해 줘요', '문서 초안도 금방 만들어 줘요'], bestFor: '한 번에 끝나는 일에 좋아요' },
        { label: 'Cowork', tag: '일을 맡기기', icon: 'sparkle', points: ['여러 단계를 알아서 진행해요', '시간이 지나도 계속 이어서 해요'], bestFor: '계속 이어지는 일에 좋아요' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_SKILL = {
  title: '기술(스킬)이 뭐예요?',
  lead: '한 번 해 본 일의 순서와 모양을 저장해 두는 거예요.',
  blocks: [
    {
      t: 'cards',
      items: [
        { icon: 'file', title: '일하는 방식을 저장해요', text: '방금 만든 브리핑의 순서와 Word 모양을 그대로 기억해요.' },
        { icon: 'check-circle', title: '매번 같은 모양으로', text: '새 조사 자료가 와도 같은 한 페이지 브리핑이 나와요.' },
        { icon: 'users', title: '팀과 나눌 수 있어요', text: '같은 방식으로 일하도록 팀원에게도 공유할 수 있어요.' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

const POPUP_RECUR = {
  title: '예약하면 어떻게 되나요?',
  lead: '한 번 맡기면 정해진 때마다 알아서 확인해요.',
  blocks: [
    {
      t: 'flow',
      items: [
        { icon: 'check-circle', title: '지금 한 번', text: '바로 문서를 읽고 기준을 기록해요' },
        { icon: 'sparkle', title: '매시 정각', text: '문서가 바뀌었는지 다시 확인해요' },
        { icon: 'file', title: '바뀌었으면', text: '달라진 점을 요약해서 알려 줘요' },
      ],
    },
  ],
  confirmLabel: '알겠어요',
};

/* ───────────── 안내 글 ───────────── */
const TEXT = {
  '1-1-01': {
    title: '홈에서 Cowork 살펴보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '<b>Copilot 홈</b>이에요. 오늘은 가상의 회사 <b>다온생활</b>에서 신제품 <b>맑은숨 미니</b> 출시를 맡은 담당자가 되어 하루 일을 Copilot 으로 처리해 봐요. 먼저 입력창 아래의 <b>Cowork</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '<b>Cowork</b>를 누르면 채팅과 Cowork 의 차이를 설명해 줘요.' },
    ],
    actions: [{ popup: POPUP_MODE }],
  },
  '1-1-02': {
    title: '채팅으로 돌아가기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: 'Cowork 홈에는 맡겨 볼 만한 작업 제안이 보여요. 이번에는 질문하고 문서를 만드는 일부터 할 거라서 <b>채팅</b>을 다시 눌러요.' },
    ],
  },
  '1-1-03': {
    title: '모델 선택기 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '화면 위쪽 <b>자동</b> 단추는 Copilot 이 어떤 AI <b>모델</b>로 답할지 정하는 곳이에요. 눌러서 목록을 열어요.' },
      { t: 'note', tone: 'info', html: '<b>모델</b>은 답을 만들어 내는 AI 예요. 만든 회사마다 여러 모델이 있어요.' },
    ],
  },
  '1-1-04': {
    title: 'Claude 모델 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '목록에는 <b>자동</b>, <b>빠른 응답</b>, <b>깊이 생각하기</b>와 회사별 모델이 있어요. <b>Claude</b>(Anthropic)를 눌러 어떤 모델이 있는지 봐요.' },
    ],
  },
  '1-1-05': {
    title: 'GPT 모델 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '이번에는 <b>GPT</b>(OpenAI)를 눌러 다른 회사의 모델 목록도 봐요. 이 환경에 있는 모델은 실행할 때마다 조금 달라질 수 있어요.' },
    ],
  },
  '1-1-06': {
    title: '자동으로 돌려놓기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '모델을 직접 고를 수도 있지만 요청마다 고민하기는 어려워요. <b>자동</b>은 요청에 알맞은 모델을 Copilot 이 알아서 골라 줘요. 목록 맨 위의 <b>자동</b>을 눌러요.' },
    ],
  },
  '1-1-07': {
    title: '고객 조사 요약 파일 붙이기 ①',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '방금 고객 조사 결과가 도착했어요. 출시팀이 볼 <b>한 페이지 브리핑</b>이 필요하니 조사 요약 파일을 채팅에 붙여요. 입력창 왼쪽 아래 <b>+</b>를 누르고 <b>클라우드 파일 첨부</b>를 골라요.' },
      { t: 'note', tone: 'info', html: '<b>클라우드 파일</b>은 OneDrive·SharePoint 에 저장된 내 파일이에요.' },
    ],
  },
  '1-1-08': {
    title: '고객 조사 요약 파일 붙이기 ②',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '창에서 <b>내 파일</b>을 누르고, 목록에서 <b>[홈] 맑은숨 고객 조사 요약</b>을 골라 <b>선택</b>을 눌러요.' },
      { t: 'note', tone: 'info', html: '목록의 다른 파일과 폴더는 이 환경에 있는 다른 연습용 자료예요.' },
    ],
  },
  '1-1-09': {
    title: '브리핑 요청 입력하기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '파일이 입력창에 붙었어요. 아래 문장을 <b>직접 입력</b>하세요. 어떤 내용을 담을지 구체적으로 말해 주면 더 쓸모 있는 문서가 나와요.' },
      { t: 'copy', label: '입력할 요청', text: BRIEF_PROMPT },
    ],
  },
  '1-1-10': {
    title: '보내서 Word 브리핑 받기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 파일을 읽고 한 페이지짜리 Word 문서를 만들어요(1분쯤). 완성된 문서는 채팅 옆에 바로 열려요.' },
      { t: 'note', tone: 'info', html: '문서의 내용과 모양은 AI 가 정해서 실행할 때마다 조금씩 달라요. 그래서 이 안내는 문장이 아니라 위치로 설명해요.' },
    ],
  },
  '1-1-11': {
    title: '문서 편집 모드 켜기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '채팅 옆에 열린 문서는 Word 앱과 같은 기능을 써요. 문서 오른쪽 위의 연필 모양 <b>편집 모드</b> 단추를 눌러 모드 목록을 열고, <b>편집하기</b>를 골라요.' },
      { t: 'note', tone: 'info', html: '<b>편집하기</b>는 문서를 직접 고치는 모드예요. <b>검토하기</b>는 고친 곳을 표시로 남겨요.' },
    ],
  },
  '1-1-12': {
    title: '문서에 다음 단계 적기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '문서 맨 아래 <b>조사 범위 메모</b> 글씨를 눌러 커서를 두고, 아래 문장을 <b>직접 입력</b>하세요. 문서 끝에 다음 단계가 새 줄로 추가돼요.' },
      { t: 'copy', label: '입력할 문장', text: NEXT_NOTE },
      { t: 'note', tone: 'tip', html: '문서를 직접 고쳐도 되고, 채팅으로 Copilot 에게 고쳐 달라고 말해도 돼요.' },
    ],
  },
  '1-1-13': {
    title: '메모 창 열기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '함께 쓰는 문서에는 동료에게 <b>메모</b>(댓글)를 남길 수 있어요. 문서 오른쪽 위의 말풍선 모양 <b>메모</b> 단추를 눌러 메모 창을 열어요.' },
    ],
  },
  '1-1-14': {
    title: '동료에게 메모 남기기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '아직 메모가 없어요. <b>새로 만들기</b>를 누르고, 아래 문장을 <b>직접 입력</b>한 뒤 <b>Ctrl+Enter</b>로 올려요.' },
      { t: 'copy', label: '입력할 메모', text: MEMO },
    ],
  },
  '1-1-15': {
    title: '문서 닫고 채팅으로 돌아오기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '문서 맨 오른쪽 위의 <b>X</b>(닫기)를 눌러 채팅으로 돌아와요. 만든 문서는 내 OneDrive 에 저장돼 있어요.' },
    ],
  },
  '1-1-16': {
    title: '이 방식을 기술로 만들어 달라고 하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '고객 조사는 앞으로도 계속 들어와요. 매번 설명하지 않도록, 방금 한 일을 <b>기술(스킬)</b>로 만들어 달라고 말해요. 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: SKILL_PROMPT },
      { t: 'note', tone: 'info', html: '기술 이름은 <b>영어 소문자·숫자·하이픈(-)</b>만 쓸 수 있어요. 그래서 영어 이름으로 부탁해요.' },
    ],
  },
  '1-1-17': {
    title: '보내서 기술 받기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Copilot 이 기술을 만들고 확인한 뒤, 답변 아래에 기술 카드를 보여 줘요(1분 안팎).' },
    ],
  },
  '1-1-18': {
    title: '기술 저장하기',
    url: 'copilot.cloud.microsoft/chat',
    body: [
      { t: 'p', html: '답변 맨 아래의 기술 카드에서 <b>기술 저장</b>을 눌러요. 저장하면 내 플러그 인 목록에 올라가요.' },
      { t: 'note', tone: 'info', html: '<b>기술 저장</b>을 누르면 기술이 뭔지 설명이 나와요.' },
    ],
    actions: [{ popup: POPUP_SKILL }],
  },
  '1-1-19': {
    title: '플러그 인에서 확인하기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '왼쪽 메뉴의 <b>플러그 인</b>을 눌러요. <b>추가됨</b> 목록에 방금 저장한 기술(영어 이름)이 보여요. 이제 채팅이나 Cowork 에서 같은 일을 할 때 언제든 불러 쓸 수 있어요.' },
    ],
  },
  '1-1-20': {
    title: '홈으로 돌아가기',
    url: 'copilot.cloud.microsoft/plugins',
    body: [
      { t: 'p', html: '브리핑은 준비됐지만 출시 계획은 계속 바뀌어요. 제품팀이 고치는 <b>사업 검토 문서</b>를 매번 열어 보지 않도록, 변경을 계속 지켜보는 일을 맡겨 볼게요. 왼쪽 위 <b>Copilot</b>을 눌러 홈으로 가요.' },
    ],
  },
  '1-1-21': {
    title: '이어지는 일은 Cowork 로',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '한 번 답하고 끝나는 일이 아니라 <b>시간이 지나도 계속 이어지는 일</b>이라서 Cowork 가 알맞아요. 입력창 아래 <b>Cowork</b>를 눌러요.' },
    ],
  },
  '1-1-22': {
    title: '사업 검토 문서 붙이기 ①',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '지켜볼 문서를 붙여요. 입력창 왼쪽 아래 <b>+</b>를 누르고 <b>클라우드 파일 및 폴더 첨부</b>를 골라요.' },
    ],
  },
  '1-1-23': {
    title: '사업 검토 문서 붙이기 ②',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '<b>내 파일</b>을 누르고 <b>[홈] 2026년 12월 사업 검토</b>를 골라 <b>선택</b>을 눌러요.' },
    ],
  },
  '1-1-24': {
    title: '지켜봐 달라고 요청하기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '평소에 말하듯 부탁해요. 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 요청', text: WATCH_PROMPT },
    ],
  },
  '1-1-25': {
    title: '보내서 승인 카드 받기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 눌러요. Cowork 가 문서를 확인하고 계획을 세운 뒤, 일을 시작하기 전에 <b>되풀이 작업을 만드시겠습니까?</b> 카드로 허락을 구해요(1분 안팎).' },
    ],
  },
  '1-1-26': {
    title: '예약해서 맡기기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '카드에서 <b>이름</b>, <b>반복</b>(얼마나 자주 확인하는지), <b>도구</b>(읽기만 하는 도구예요)를 확인하고 <b>예약</b>을 눌러요.' },
      { t: 'note', tone: 'info', html: '<b>예약</b>을 누르면 어떻게 되는지 설명이 나와요.' },
    ],
    actions: [{ popup: POPUP_RECUR }],
  },
  '1-1-27': {
    title: '대화 메뉴 열기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '예약이 끝나면 오른쪽 <b>예약된 작업</b>에 방금 만든 작업이 보이고, 처음 한 번 확인한 결과도 나와요. 이제 이 Cowork 대화를 프로젝트에 모아 둘게요. 왼쪽 목록에서 이 대화 줄의 <b>⋯</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '⋯ 는 줄에 마우스를 올리면 나타나요.' },
    ],
  },
  '1-1-28': {
    title: '프로젝트로 이동 고르기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '메뉴에서 <b>프로젝트로 이동</b>을 눌러요.' }],
  },
  '1-1-29': {
    title: '담을 프로젝트 고르기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '프로젝트 목록에서 <b>[홈] 맑은숨 출시</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '목록의 다른 프로젝트는 이 환경에 있는 다른 연습용 프로젝트예요.' },
    ],
  },
  '1-1-30': {
    title: '프로젝트 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '대화가 프로젝트 아래로 옮겨졌어요. 그 아래의 <b>프로젝트 보기</b>를 눌러 프로젝트 화면을 열어요.' }],
  },
  '1-1-31': {
    title: '홈으로 돌아오기',
    url: 'copilot.cloud.microsoft/home/projects',
    body: [
      { t: 'p', html: '<b>맑은숨 출시</b> 프로젝트에 Cowork 작업이 모였어요. 왼쪽 위 <b>Copilot</b>을 눌러 홈으로 돌아가요.' },
      { t: 'p', html: '누르면 홈 화면으로 돌아와요.' },
      { t: 'note', tone: 'tip', html: '오늘 한 일을 돌아봐요. 채팅으로 <b>브리핑</b>을 만들고, 그 방식을 <b>기술</b>로 저장하고, 계속 지켜보는 일은 <b>Cowork</b>에 맡기고, 결과를 <b>프로젝트</b>에 모았어요. 모두 홈 한 곳에서 시작했어요.' },
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: 'Copilot 홈에서 하루 일을 시작해 봐요',
    lead: '신제품 출시 담당자가 되어 채팅·기술·Cowork·프로젝트를 한 흐름으로 써요.',
    blocks: [
      {
        t: 'flow',
        title: '이번 챌린지의 흐름',
        items: [
          { icon: 'chat', title: '홈과 모델', text: '채팅과 Cowork, 모델 목록을 살펴봐요' },
          { icon: 'file', title: '브리핑 만들기', text: '고객 조사로 Word 문서를 만들고 고쳐요' },
          { icon: 'sparkle', title: '기술로 저장', text: '그 방식을 기술로 저장해 두어요' },
          { icon: 'check-circle', title: 'Cowork 에 맡기기', text: '문서 변경을 계속 지켜보게 해요' },
          { icon: 'users', title: '프로젝트로 모으기', text: '결과를 프로젝트에 모아요' },
        ],
      },
      { t: 'p', html: '가상의 회사 <b>다온생활</b>은 신제품 <b>맑은숨 미니</b>를 곧 내놓아요. 출시를 맡은 내가 고객 조사 결과를 정리하고, 계속 바뀌는 출시 계획을 놓치지 않도록 Copilot 에 도움을 받아요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => {
  const s = rec.step({ id, ...TEXT[id] });
  if (STOP_BEFORE && id === STOP_BEFORE && live(s)) throw new Error(`멈춤 요청(HOL_HOME_STOP_BEFORE=${id}) — --resume 으로 이어 찍어요`);
  return s;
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
const STOP = (p) => p.getByRole('button', { name: /중지|중단/ });
// 연속 3번(3초 간격) 조건이 맞으면 끝
const pollUntil = async (page, cond, what, ms = 6 * 60 * 1000, settle = 3000) => {
  const t0 = Date.now();
  let ok = 0;
  await sleep(6000);
  while (Date.now() - t0 < ms) {
    ok = (await cond(page).catch(() => false)) ? ok + 1 : 0;
    if (ok >= 3) {
      await sleep(settle);
      return;
    }
    await sleep(3000);
  }
  throw new Error(`${what}(시간 초과).`);
};
const untilBriefing = (page) =>
  pollUntil(page, async (p) => {
    const f = frameBy(/wordeditorframe/)(p);
    if (!f || (await STOP(p).count())) return false;
    return (await f.getByRole('button', { name: '메모' }).count()) > 0;
  }, 'Word 브리핑이 열리지 않았어요', 6 * 60 * 1000, 4000);
const untilSkillCard = (page) => pollUntil(page, async (p) => (await p.getByRole('button', { name: '기술 저장' }).count()) > 0 && !(await STOP(p).count()), '기술 카드가 나타나지 않았어요');
const untilSaved = (page) => pollUntil(page, async (p) => (await p.getByRole('button', { name: '기술 사용해 보기' }).count()) > 0, '기술이 저장되지 않았어요', 3 * 60 * 1000, 1500);
const untilScheduled = (page) =>
  pollUntil(page, async (p) => (await p.getByText('예약된 작업', { exact: true }).count()) > 0 && !(await COWORK_STOP(p).count()), '예약된 작업이 나타나지 않았어요', 6 * 60 * 1000, 2500);

/* ───────────── A. 홈 · 모델 (1-1-01 ~ 1-1-06) ───────────── */
async function partA(rec) {
  if (setup(rec, '1-1-01')) {
    await newPage(rec);
    rec.invalidate();
  }
  let s = step(rec, '1-1-01');
  await s.click(modeRadio('Cowork'), { label: 'Cowork', hint: '입력창 아래쪽 왼쪽, "채팅 | Cowork" 두 칸 중 오른쪽 "Cowork"예요.', settleMs: 2500 });
  s = step(rec, '1-1-02');
  await s.click(modeRadio('채팅'), { label: '채팅', hint: '"채팅 | Cowork" 두 칸 중 왼쪽 "채팅"이에요.', settleMs: 2500 });
  s = step(rec, '1-1-03');
  await s.click((p) => p.getByRole('button', { name: /모델 선택기/ }).first(), { label: '모델 선택기(자동)', hint: '화면 맨 위, "Work IQ" 오른쪽의 "자동 ⌄" 단추예요.', settleMs: 1800 });
  s = step(rec, '1-1-04');
  await s.click((p) => p.getByRole('menuitem', { name: /^Claude/ }).first(), { label: 'Claude', box: rowBox, hint: '열린 목록 아래쪽의 "Claude Anthropic" 줄이에요.', settleMs: 1800 });
  s = step(rec, '1-1-05');
  await s.click((p) => p.getByRole('menuitem', { name: /^GPT/ }).first(), { label: 'GPT', box: rowBox, hint: '"Claude" 바로 아래의 "GPT OpenAI" 줄이에요.', settleMs: 1800 });
  s = step(rec, '1-1-06');
  await s.click((p) => p.getByRole('menuitemradio', { name: /^자동/ }).first(), { label: '자동', box: rowBox, hint: '목록 맨 위의 "자동 · 생각할 기간 결정" 줄이에요.', settleMs: 1800 });
}

/* ───────────── B. 브리핑 · 편집 · 메모 (1-1-07 ~ 1-1-15) ───────────── */
async function partB(rec) {
  const page = rec.page;
  if (!PARTS.includes('A') && setup(rec, '1-1-07')) {
    await newPage(rec); // redo 준비: 홈의 새 채팅에서 시작
    rec.invalidate();
  }
  let s = step(rec, '1-1-07');
  await s.click(plusBtn, { label: '첨부 파일 추가 (+)', hint: '입력창 왼쪽 아래의 + 단추예요.', settleMs: 1500 });
  await s.click((p) => p.getByRole('menuitem', { name: '클라우드 파일 첨부' }).first(), {
    label: '클라우드 파일 첨부',
    box: rowBox,
    hint: '열린 메뉴에서 "콘텐츠 추가", "이미지 및 파일 업로드" 다음 줄이에요.',
    after: (p) => waitFrame(p, /FilePicker\.aspx/),
    settleMs: 4500,
  });
  s = step(rec, '1-1-08');
  await s.click(inPicker((f) => f.getByRole('button', { name: '내 파일' }).first()), { label: '내 파일', hint: '창 왼쪽 목록에서 "홈" 아래의 "내 파일"이에요.', settleMs: 3500 });
  await s.click(inPicker((f) => f.getByText(RESEARCH_FILE, { exact: true }).first()), {
    label: '[홈] 맑은숨 고객 조사 요약',
    box: wideRowBox,
    hint: '파일 목록에서 "[홈] 맑은숨 고객 조사 요약.docx"라고 적힌 줄이에요. 폴더들 아래쪽에 있어요.',
    settleMs: 1500,
  });
  await s.click(inPicker((f) => f.getByRole('button', { name: '선택', exact: true })), { label: '선택', hint: '창 오른쪽 아래의 파란색 "선택" 단추예요.', settleMs: 3000 });
  s = step(rec, '1-1-09');
  await typed(s, page, composer, BRIEF_PROMPT, {
    label: '채팅 입력창',
    hint: '화면 아래쪽 입력창이에요. 붙인 파일 칩 아래 "Copilot에 메시지 보내기" 자리예요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-10');
  await s.click(sendBtn, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 검은 동그라미 화살표예요.',
    wait: { label: 'Copilot 이 파일을 읽고 브리핑을 만드는 중…', afterMs: 3000, ms: 8000, until: untilBriefing },
    settleMs: 2500,
  });
  s = step(rec, '1-1-11');
  await s.click(inWord((f) => f.getByRole('button', { name: /모드 메뉴/ }).first()), {
    label: '편집 모드 (연필)',
    hint: '문서 오른쪽 위, 말풍선 모양 바로 옆의 연필 단추예요. 눌러서 모드 목록을 열어요.',
    settleMs: 1800,
  });
  await s.click(inWord((f) => f.getByText('편집하기', { exact: true }).first()), {
    label: '편집하기',
    box: menuRowBox,
    hint: '열린 목록 맨 위의 "편집하기" 줄이에요. 바로 아래 "검토하기"와 헷갈리지 마세요.',
    settleMs: 2500,
  });
  s = step(rec, '1-1-12');
  await s.input(
    inWord(async (f) => {
      const m = f.getByText(/조사 범위/);
      return (await m.count()) ? m.last() : f.locator('p').last();
    }),
    NEXT_NOTE,
    {
      label: '문서 맨 아래 조사 범위 메모',
      hint: '문서 맨 아래, 작은 글씨 "조사 범위 메모" 제목이에요. 눌러서 커서를 둔 뒤 입력해요.',
      keysBefore: ['Control+End', 'Enter'],
      match: 'contains',
      value: NEXT_NOTE,
      typeDelay: 14,
      settleMs: 2500,
    },
  );
  s = step(rec, '1-1-13');
  await s.click(inWord((f) => f.getByRole('button', { name: '메모' }).first()), { label: '메모 (말풍선)', hint: '문서 오른쪽 위, 연필 단추 왼쪽의 말풍선 단추예요.', settleMs: 3500 });
  s = step(rec, '1-1-14');
  await s.click(inWord((f) => f.getByRole('button', { name: /새로운 댓글|새로 만들기/ }).first()), { label: '새로 만들기', hint: '메모 창 맨 위, "메모" 제목 아래의 "새로 만들기" 단추예요.', settleMs: 2500 });
  await s.input(
    inWord((f) => f.getByRole('textbox').last()),
    MEMO,
    { label: '메모 입력칸', hint: '방금 열린 메모 상자의 입력칸에 입력하고 Ctrl+Enter 를 눌러요.', noClick: true, preDelay: 1200, match: 'contains', keysAfter: ['Control+Enter'], settleMs: 3000 },
  );
  s = step(rec, '1-1-15');
  await s.click(inWord((f) => f.getByRole('button', { name: '닫기' }).first()), { label: '문서 닫기 (X)', hint: '문서 맨 오른쪽 위의 X 예요. "..." 단추 바로 오른쪽이에요. (오른쪽 메모 창 안의 X 와 헷갈리지 마세요.)', settleMs: 3000 });
}

/* ───────────── C. 기술 (1-1-16 ~ 1-1-19) ───────────── */
async function partC(rec) {
  const page = rec.page;
  if (rec.redo && setup(rec, '1-1-16')) {
    await openMyChat(page); // redo 준비: 이 챌린지의 브리핑 대화로 돌아와요
    rec.invalidate();
  }
  let s = step(rec, '1-1-16');
  await typed(s, page, composer, SKILL_PROMPT, {
    label: '채팅 입력창',
    hint: '화면 아래쪽 입력창이에요. "Copilot에 메시지 보내기"라고 적혀 있어요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-17');
  await s.click(sendBtn, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 검은 동그라미 화살표예요.',
    wait: { label: 'Copilot 이 기술을 만드는 중…', afterMs: 3000, ms: 8000, until: untilSkillCard },
    settleMs: 2000,
  });
  s = step(rec, '1-1-18');
  await s.click((p) => p.getByRole('button', { name: '기술 저장' }).last(), {
    label: '기술 저장',
    hint: '답변 맨 아래 기술 카드(영어 이름) 오른쪽 끝의 "기술 저장" 단추예요. 답이 길면 아래로 내려 봐요.',
    wait: { label: '기술을 저장하는 중…', afterMs: 1500, ms: 4000, until: untilSaved },
    settleMs: 1500,
  });
  if (rec.redo && setup(rec, '1-1-19')) {
    await openMyChat(page); // redo 준비: 플러그 인에서 대화로 돌아와요
    rec.invalidate();
  }
  s = step(rec, '1-1-19');
  if (!live(s) || frameBy(/wordeditorframe/)(page)) {
    await s.click(inWord((f) => f.getByRole('button', { name: '닫기' }).first()), {
      label: '문서 닫기 (X)',
      hint: '기술을 확인하느라 다시 열린 문서의 맨 오른쪽 위 X 예요. "..." 단추 바로 오른쪽이에요.',
      settleMs: 3000,
    });
  }
  await s.click((p) => nav(p).getByRole('link', { name: '플러그 인', exact: true }).first(), { label: '플러그 인', hint: '왼쪽 메뉴에서 "자동화" 아래, "에이전트" 위에 있는 "플러그 인"이에요.', settleMs: 5000 });
}

/* ───────────── D. Cowork · 프로젝트 (1-1-20 ~ 1-1-31) ───────────── */
const taskLink = (p) => nav(p).getByRole('link', { name: /사업 검토/ }).first();
// 프로젝트 화면의 목록은 열린 뒤 한참 있다가 채워지거나, 비어 보이다가 새로고침하면 나타나요 — 화면 가운데 목록에 작업 줄이 보일 때까지 기다리고, 안 보이면 새로고침해요
const untilProjectListed = async (p) => {
  for (let i = 0; i < 12; i++) {
    await sleep(4000);
    if ((await p.getByRole('main').getByRole('button', { name: /사업 검토.*에 대한 추가 작업/ }).count()) > 0) {
      await sleep(1500);
      return;
    }
    if (i % 4 === 3) {
      await p.reload({ waitUntil: 'domcontentloaded' });
      await sleep(5000);
    }
  }
  throw new Error('프로젝트 화면에 옮긴 작업이 보이지 않아요.');
};
async function partD(rec) {
  const page = rec.page;
  if (rec.redo && setup(rec, '1-1-20')) {
    await page.goto('https://copilot.cloud.microsoft/plugins', { waitUntil: 'domcontentloaded' }); // redo 준비: 플러그 인 화면(채팅 탭)에서 시작
    await sleep(7000);
    await page.getByRole('tab', { name: '채팅', exact: true }).first().click();
    await sleep(3000);
    rec.invalidate();
  }
  let s = step(rec, '1-1-20');
  await s.click((p) => nav(p).getByRole('link', { name: /^Copilot, 홈/ }).first(), { label: 'Copilot (홈)', hint: '왼쪽 맨 위의 "Copilot" 글자예요.', settleMs: 4500 });
  s = step(rec, '1-1-21');
  await s.click(modeRadio('Cowork'), { label: 'Cowork', hint: '입력창 아래쪽 왼쪽, "채팅 | Cowork" 두 칸 중 오른쪽 "Cowork"예요.', settleMs: 2500 });
  s = step(rec, '1-1-22');
  await s.click(plusBtn, { label: '첨부 파일 추가 (+)', hint: '입력창 왼쪽 아래의 + 단추예요.', settleMs: 1500 });
  await s.click((p) => p.getByRole('menuitem', { name: /클라우드 파일 및 폴더 첨부/ }).first(), {
    label: '클라우드 파일 및 폴더 첨부',
    box: rowBox,
    hint: '열린 메뉴에서 "콘텐츠 추가", "이미지 및 파일 업로드" 다음 줄이에요.',
    after: (p) => waitFrame(p, /FilePicker\.aspx/),
    settleMs: 4500,
  });
  s = step(rec, '1-1-23');
  await s.click(inPicker((f) => f.getByRole('button', { name: '내 파일' }).first()), { label: '내 파일', hint: '창 왼쪽 목록에서 "홈" 아래의 "내 파일"이에요.', settleMs: 3500 });
  await s.click(inPicker((f) => f.getByText(REVIEW_FILE, { exact: true }).first()), {
    label: '[홈] 2026년 12월 사업 검토',
    box: wideRowBox,
    hint: '파일 목록에서 "[홈] 2026년 12월 사업 검토.docx"라고 적힌 줄이에요. 폴더들 아래쪽에 있어요.',
    settleMs: 1500,
  });
  await s.click(inPicker((f) => f.getByRole('button', { name: '선택', exact: true })), { label: '선택', hint: '창 오른쪽 아래의 파란색 "선택" 단추예요.', settleMs: 3000 });
  s = step(rec, '1-1-24');
  await typed(s, page, composer, WATCH_PROMPT, {
    label: 'Cowork 입력창',
    hint: '화면 가운데 입력창이에요. 붙인 파일 칩 아래 자리예요.',
    match: 'normalized',
    typeDelay: 8,
  });
  s = step(rec, '1-1-25');
  await s.click(sendBtn, {
    label: '보내기 버튼',
    hint: '입력창 오른쪽 아래의 검은 동그라미 화살표예요.',
    wait: { label: 'Cowork 가 문서를 확인하고 계획을 세우는 중…', afterMs: 3000, ms: 8000, until: untilScheduleCard },
    settleMs: 2500,
  });
  s = step(rec, '1-1-26');
  await s.click((p) => p.getByRole('button', { name: /^예약/ }).first(), {
    label: '예약',
    hint: '카드 맨 아래 오른쪽의 검은색 "예약" 단추예요. 왼쪽 "취소"와 헷갈리지 마세요.',
    wait: { label: '처음 한 번 문서를 확인하는 중…', afterMs: 3000, ms: 8000, until: untilScheduled },
    settleMs: 2500,
  });
  // 새 작업은 왼쪽 목록에 한참 뒤에 나타나요 — 없으면 새로고침해서 불러와요
  if (setup(rec, '1-1-27')) {
    for (let i = 0; i < 6 && !(await taskLink(page).count()); i++) {
      if (i === 2) await page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(5000);
    }
    rec.invalidate();
  }
  s = step(rec, '1-1-27');
  await s.click(
    async (p) => {
      const link = taskLink(p);
      return link.locator('xpath=ancestor::*[.//button[@aria-label="기타"]][1]').getByRole('button', { name: '기타' }).first();
    },
    {
      label: '대화 옆 ⋯ (기타)',
      hover: true,
      force: true,
      hint: '왼쪽 "최근 항목" 맨 위, 방금 만든 Cowork 대화 줄 오른쪽 끝의 ⋯ 예요. 줄에 마우스를 올리면 보여요.',
      settleMs: 1800,
    },
  );
  s = step(rec, '1-1-28');
  await s.click((p) => p.getByRole('menuitem', { name: '프로젝트로 이동' }).first(), { label: '프로젝트로 이동', box: rowBox, hint: '열린 메뉴에서 "이름 바꾸기" 아래의 "프로젝트로 이동" 줄이에요.', settleMs: 1800 });
  s = step(rec, '1-1-29');
  await s.click((p) => p.getByRole('menuitem', { name: PROJECT_NAME, exact: true }).first(), { label: PROJECT_NAME, box: rowBox, hint: '프로젝트 목록 맨 위의 "[홈] 맑은숨 출시" 줄이에요. 아래 줄들은 이 환경에 있는 다른 프로젝트예요.', settleMs: 4000 });
  s = step(rec, '1-1-30');
  await s.click((p) => nav(p).getByRole('link', { name: '프로젝트 보기' }).first(), {
    label: '프로젝트 보기',
    hint: '왼쪽 "[홈] 맑은숨 출시" 아래 줄, 옮겨진 대화 바로 밑의 "프로젝트 보기"예요.',
    after: untilProjectListed,
    settleMs: 2500,
  });
  if (rec.redo && rec.redo.from === '1-1-31') {
    // redo 준비: 프로젝트 화면을 열고 작업이 목록에 보일 때까지 기다려요
    await page.goto('https://copilot.cloud.microsoft/home', { waitUntil: 'domcontentloaded' });
    await sleep(9000);
    if (!(await nav(page).getByRole('link', { name: '프로젝트 보기' }).count())) {
      await nav(page).getByText(PROJECT_NAME, { exact: true }).first().click();
      await sleep(3000);
    }
    await nav(page).getByRole('link', { name: '프로젝트 보기' }).first().click();
    await untilProjectListed(page);
    rec.invalidate();
  }
  s = step(rec, '1-1-31');
  await s.click((p) => nav(p).getByRole('link', { name: /^Copilot, 홈/ }).first(), { label: 'Copilot (홈)', hint: '왼쪽 맨 위의 "Copilot" 글자예요.', settleMs: 4500 });
}

/* ───────────── 캡처 ───────────── */
export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: 'Copilot 홈에서 시작하는 하루 일',
      summary: '홈에서 모델을 고르고, 고객 조사로 Word 브리핑을 만들어 기술로 저장한 뒤, 계속 지켜보는 일은 Cowork 에 맡기고 프로젝트에 모아요.',
      estMinutes: 10,
    });
    rec.privacyExtra = PRIVACY;
    rec.beforeFrame = () => guardIdentity(rec.page);
    // 중간에 실패해도 그때까지 찍은 스텝은 저장돼요(--resume/--redo 로 이어 찍을 수 있게)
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
