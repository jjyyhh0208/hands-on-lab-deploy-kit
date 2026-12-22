// 챌린지 — "작업 영역에서 공용 문서 만들기" 캡처 스크립트: 실제 Copilot 웹 앱 + 실제 OS 파일 대화상자 + Office in Copilot(Word)
//   node capture.mjs run ch-workspace-doc [--resume | --redo 1-1-13..1-1-14]
//   node capture.mjs finalize ch-workspace-doc
// 안내 글은 아래 TEXT 가 원본이에요(글만 고칠 때는 finalize 만 다시). 협업자 아이콘은 작업 영역 상단에 실제로 표시돼요(합성 없음).
// Word 는 cross-origin iframe 이라 화면 좌표로 눌러요: 문서 제목 줄이 달라지면 HOL_WORD_TITLE="x,y,w,h" 로 덮어쓸 수 있어요.
import { sampleDir } from '../lib/paths.mjs';
import { OLD_ITEMS_PRIVACY, OS_MESSAGE, WORD, btn, challengeMeta, newPage, sideLink, sleep, untilGone } from './_ch-common.mjs';

const LAB = 'ch-workspace-doc';
const WS_NAME = '신규 입사자 온보딩 자료실';
const WS_GOAL = '신규 입사자 온보딩 안내 자료를 한곳에 모아 팀이 함께 만들고 검토한다.';
const WS_FILE = '신규입사자 온보딩 체크리스트.docx';
const WS_PROMPT = '업로드한 온보딩 체크리스트를 바탕으로 이 문서에 신규 입사자용 첫 주 온보딩 안내문과 30-60-90일 계획 초안을 작성해 줘.';
const WORD_EDIT = ' (HR 검토본)';
const WORD_COMMENT = '입사 첫날 IT 계정 발급 담당 부서를 다시 확인해 주세요.';
const OLD_WS_NAME = '2026 하반기 신입 온보딩'; // 이전 실습이 남긴 같은 주제의 작업 영역 이름: 목록 화면에서 가려요
const TITLE_BOX = process.env.HOL_WORD_TITLE ? process.env.HOL_WORD_TITLE.split(',').map(Number) : WORD.title;

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 작업 영역에서 공용 문서 만들기',
    subtitle: '작업 영역을 만들고 자료를 올려, Copilot 과 함께 신규 입사자 안내 문서를 만들고 검토해요',
    thumbnailFromStep: '1-1-08',
    points: 100,
    estMinutes: 5,
    order: 1,
    category: 'copilot-cowork',
    tags: ['작업 영역', 'Word', '공동 작업'],
    summary: '작업 영역에 체크리스트를 올리고 새로 만들기로 Word 문서를 만들어, 메모와 구성원 확인까지 함께 일하는 흐름을 익혀요.',
    labMeta: {
      capture: {
        notes: [
          '작업 영역·문서 만들기, 파일 업로드(실제 OS 파일 대화상자), Copilot 의 문서 작성, Word 편집과 메모는 모두 실제로 실행한 화면이에요.',
          '이름, 계정, 테넌트 정보와 이전 실습이 남긴 항목은 blur 처리했어요(삭제하지 않았어요).',
          '문서 상단(오른쪽 위)의 협업자 아이콘은 초대한 동료(Adil Eli)가 실제로 표시된 화면이에요. 합성(편집)한 프레임은 없어요. 내 아이콘과 메모 작성자 이름은 blur 처리했어요.',
          '마지막 두 단계(구성원 확인)는 같은 문서를 다시 열어 찍은 화면이라 왼쪽 채팅 패널이 비어 있어요.',
        ],
      },
      scenario: 'Contoso 가상 회사 HR 팀: 신규 입사자 온보딩 안내 문서',
    },
  });

const TEXT = {
  '1-1-01': {
    title: '작업 영역 열기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '신규 입사자 온보딩은 여러 사람이 같은 자료를 보며 함께 준비해요. 왼쪽 메뉴의 <b>작업 영역</b>을 눌러요.' },
      { t: 'note', tone: 'info', html: '작업 영역에는 파일, 사람, Copilot 이 한곳에 모여 같은 목표를 향해 일해요.' },
    ],
  },
  '1-1-02': {
    title: '새 작업 영역 만들기',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [{ t: 'p', html: '온보딩 자료를 함께 만들 공간이 필요해요. 점선 카드 <b>작업 영역 만들기</b>를 눌러요.' }],
  },
  '1-1-03': {
    title: '이름 정하기',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [
      { t: 'p', html: '작업 영역 이름을 <b>직접 입력</b>하세요. (Contoso 가상 회사 예시예요)' },
      { t: 'copy', label: '입력할 이름', text: WS_NAME },
    ],
  },
  '1-1-04': {
    title: '하는 일 적기',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [
      { t: 'p', html: '<b>수행 중인 작업 설명</b> 칸에 이 작업 영역에서 무엇을 하는지 한 문장으로 적어요. Copilot 은 이 설명을 바탕으로 관련 콘텐츠를 찾아 추가할 수 있어요.' },
      { t: 'copy', label: '입력할 설명', text: WS_GOAL },
    ],
  },
  '1-1-05': {
    title: '함께할 동료 초대하기',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [
      { t: 'p', html: '<b>사람 또는 팀 초대</b>에서 함께 일할 동료를 찾아 추가해요. 사람뿐 아니라 채널·그룹도 초대할 수 있어요.' },
      { t: 'copy', label: '검색할 이름', text: 'Adil' },
      { t: 'note', tone: 'info', html: '목록에서 <b>Adil Eli</b> 를 눌러 추가하세요. (데모 테넌트의 가상 사용자예요)' },
    ],
  },
  '1-1-06': {
    title: '체크리스트 올리기 (실제 파일 선택 창)',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [
      { t: 'p', html: '<b>콘텐츠 추가</b>에서 <b>파일 업로드</b>를 누르면 <b>내 PC 의 진짜 파일 선택 창</b>이 열려요. <code>신규입사자 온보딩 체크리스트</code> 를 골라 <b>열기</b>를 눌러요.' },
      { t: 'note', tone: 'warn', html: '비슷한 이름의 다른 인사 문서(취업규칙 개정안, 면접 일정)가 함께 보여요. 이름을 꼭 확인하세요.' },
    ],
  },
  '1-1-07': {
    title: '작업 영역 만들기 완료',
    url: 'copilot.cloud.microsoft/workspaces',
    body: [{ t: 'p', html: '이름, 목표, 동료, 체크리스트가 준비됐어요. <b>만들기</b>를 누르면 Copilot 이 파일을 읽고 작업 영역의 첫 활동을 정리해 줘요.' }],
  },
  '1-1-08': {
    title: '작업 영역에서 바로 새로 만들기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '오른쪽 패널에 방금 올린 체크리스트가 <b>콘텐츠</b>로 보여요. 이 자료를 바탕으로 새 결과물을 만들려면 <b>새로 만들기</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '앱을 옮겨 다니지 않고, 작업 영역 안에서 곧바로 문서를 만들 수 있어요.' },
    ],
  },
  '1-1-09': {
    title: 'Copilot 이 만들어 주는 결과물 종류',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '열린 메뉴에서 Copilot 이 만들 수 있는 결과물을 고를 수 있어요.' },
      { t: 'ul', items: ['<b>페이지 · 채팅</b>: 정리된 페이지, 자료를 보며 나누는 대화', '<b>문서 · 프레젠테이션 · 통합 문서</b>: Word, PowerPoint, Excel 파일', '<b>보고서 · 마인드맵 · 인포그래픽</b>: 자료를 구조화하거나 시각화', '<b>학습 가이드 · 오디오 개요</b>: 교육·학습용 요약'] },
      { t: 'p', html: '신입 안내문은 Word 로 배포할 거라서 <b>문서</b>를 골라요.' },
    ],
  },
  '1-1-10': {
    title: '안내문과 30-60-90일 계획 요청하기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '<b>문서</b>를 고르자마자 빈 Word 문서가 작업 영역 <b>콘텐츠</b>에 만들어지고 가운데에 열렸어요. 왼쪽 Copilot 입력창에 요청하면 Copilot 이 이 문서에 직접 써 넣어요.' },
      { t: 'p', html: '올린 체크리스트를 근거로 쓰도록, 아래 문장을 <b>직접 입력</b>하세요.' },
      { t: 'copy', label: '입력할 프롬프트', text: WS_PROMPT },
      { t: 'ul', items: ['"업로드한 체크리스트"라고 말하면 작업 영역의 파일을 근거로 써요.', '복사해서 붙여 넣어도 괜찮아요.'] },
    ],
  },
  '1-1-11': {
    title: '보내고 문서가 채워질 때까지 기다리기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 체크리스트를 읽고 문서를 <b>직접 작성해 넣어요</b>. 1~2분 정도 걸려요.' },
      { t: 'note', tone: 'info', html: '진행 단계가 왼쪽에 보이고, 작성이 끝나면 가운데 문서에 내용이 나타나요.' },
    ],
  },
  '1-1-12': {
    title: 'Copilot 이 쓴 내용 확인하고 완료하기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '문서에 안내문과 30-60-90일 계획이 채워졌어요. 문서 아래의 <b>완료 | 실행 취소</b> 막대에서 마음에 들면 <b>완료</b>를 눌러 확정해요.' },
      { t: 'note', tone: 'warn', html: 'Copilot 이 만든 내용은 항상 사람이 검토해야 해요. 담당 부서와 기한이 체크리스트와 같은지 확인하세요.' },
    ],
  },
  '1-1-13': {
    title: 'Word 에서 바로 고치기 (Office in Copilot)',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '앱을 옮기지 않고 <b>가운데 Word 화면</b>에서 바로 고칠 수 있어요. 인사팀 검토본이라는 표시를 제목에 붙여 볼게요.' },
      { t: 'p', html: '큰 글씨 제목의 <b>마지막 줄 끝</b>을 눌러 아래 문구를 <b>직접 입력</b>해 보세요.' },
      { t: 'copy', label: '이어서 쓸 문구', text: WORD_EDIT.trim() },
    ],
    // 실제로는 앞에 공백을 하나 두고 쳤지만(제목과 띄우려고), 학습자에게 보이는 기대값은 복사 문구와 같게 공백 없이 기록해요
    actions: [{ value: WORD_EDIT.trim() }],
  },
  '1-1-14': {
    title: '메모(댓글) 남기기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '동료가 볼 수 있도록 <b>검토 → 새 메모</b>로 확인이 필요한 곳을 남겨요.' },
      { t: 'copy', label: '남길 메모', text: WORD_COMMENT },
    ],
  },
  '1-1-15': {
    title: '함께 있는 사람 확인하기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '화면 오른쪽 위의 동그란 아이콘은 이 작업 영역에 <b>함께 있는 사람</b>이에요. 초대한 동료(AE, Adil Eli)도 같은 문서와 자료를 같이 볼 수 있고, 같은 문서를 여러 명이 동시에 고쳐도 서로의 변경이 바로 반영돼요.' },
      { t: 'p', html: '아이콘을 누르면 누가 있는지, 어떻게 공유됐는지 확인할 수 있어요.' },
      { t: 'note', tone: 'info', html: '내 아이콘과 이름은 개인정보 보호를 위해 흐리게 가렸어요.' },
    ],
  },
  '1-1-16': {
    title: '공유 창 닫고 마무리하기',
    url: 'copilot.cloud.microsoft/workspaces/…',
    body: [
      { t: 'p', html: '구성원 목록과 공유 링크를 확인했으면 창을 닫아요.' },
      OS_MESSAGE('체크리스트 업로드, 문서 작성, 검토, 공유까지 앱을 옮기지 않고 한 작업 영역에서 끝냈어요. 사람과 파일과 AI 가 같은 맥락에서 일하는 것이 업무 OS 로서의 Copilot 이에요.'),
    ],
  },
};
export const stepTexts = TEXT;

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
      { t: 'p', html: '이번 챌린지에서는 인사팀이 <b>신규 입사자 온보딩 안내 문서</b>를 작업 영역에서 만들고 함께 검토해요.' },
      { t: 'note', tone: 'info', html: '작업 영역은 Copilot 노트북이 발전한 기능이에요. 조직 설정에 따라 보이지 않을 수 있어요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

// 작업 영역 목록에서 이 챌린지의 작업 영역을 열고, 그 안에 만들어 둔 Word 문서("문서")를 열어요 (--redo 로 뒤쪽 스텝만 다시 찍을 때만 사용)
async function reopenDoc(rec) {
  const p = rec.page;
  await p.goto('https://copilot.cloud.microsoft/workspaces', { waitUntil: 'domcontentloaded' });
  await sleep(6000);
  await p.getByText(WS_NAME, { exact: true }).first().click();
  await p.waitForURL(/\/workspaces\/[A-Za-z0-9]/, { timeout: 30000 }).catch(() => {});
  await sleep(9000);
  await p.getByText('문서', { exact: true }).first().click();
  await sleep(10000);
}

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '작업 영역에서 공용 문서 만들기',
      summary: '작업 영역을 만들고 체크리스트를 올려, 새로 만들기로 Word 문서를 만들고 메모와 구성원을 확인해요.',
      estMinutes: 5,
    });
    await newPage(rec);
    // --redo 로 문서가 열려 있어야 하는 뒤쪽 스텝만 다시 찍을 때: 작업 영역을 다시 열고 만들어 둔 문서를 열어요
    if (rec.redo && rec.redo.from >= '1-1-12') await reopenDoc(rec);
    // 같은 주제의 이전 작업 영역(이름이 같은 카드)은 목록 화면에서만 가려요
    rec.privacyExtra = OLD_ITEMS_PRIVACY({ names: [OLD_WS_NAME] });

    let s = step(rec, '1-1-01');
    await s.click(sideLink('작업 영역'), { label: '작업 영역 메뉴', hint: '왼쪽 메뉴 맨 아래쪽, 에이전트 아래 "작업 영역"이에요.', settleMs: 6000, after: () => sleep(2500) });

    s = step(rec, '1-1-02');
    await s.click(btn('작업 영역 만들기'), { label: '작업 영역 만들기 카드', hint: '화면 왼쪽 위의 점선 카드(+)예요.', settleMs: 3000 });

    rec.privacyExtra = OLD_ITEMS_PRIVACY(); // 이름을 직접 입력하는 화면부터는 이름 가림이 필요 없어요
    const dlg = (p) => p.getByRole('dialog', { name: '공유 작업 영역 만들기' });

    s = step(rec, '1-1-03');
    await s.input((p) => dlg(p).getByRole('textbox', { name: '작업 영역 이름' }), WS_NAME, { label: '작업 영역 이름 칸', hint: '대화상자 맨 위, "이름 추가"라고 쓰인 큰 글씨 자리예요.', match: 'normalized' });

    s = step(rec, '1-1-04');
    await s.input((p) => dlg(p).locator('textarea').first(), WS_GOAL, { label: '작업 설명 입력칸', hint: '"수행 중인 작업 설명" 아래의 네모 칸이에요.', match: 'normalized' });

    s = step(rec, '1-1-05');
    await s.click((p) => dlg(p).getByRole('button', { name: /사람, 채널 또는 그룹 추가|Add people, channel, or group/ }), { label: '사람 추가 버튼', hint: '"팀 초대" 아래, 내 아이콘 옆의 사람+ 모양 동그라미예요.', settleMs: 1200 });
    await s.input((p) => dlg(p).getByRole('combobox'), 'Adil', { label: '사람 검색칸', hint: '방금 열린 검색칸에 이름 일부를 입력해요.', match: 'contains', typeDelay: 45, settleMs: 2500 });
    // 검색 결과가 "Adil Eli" 하나로 정리될 때까지 기다린 뒤 눌러요(목록이 갱신되는 중에 누르면 다른 줄이 눌릴 수 있어요). 2초 넘게 안 줄어들면 다시 입력해요.
    await s.click(
      async (p) => {
        const one = async () => (await p.getByRole('option').count()) === 1 && (await p.getByRole('option', { name: /Adil Eli/ }).count()) === 1;
        for (let attempt = 0; attempt < 3; attempt++) {
          for (let i = 0; i < 12; i++) {
            if (await one()) {
              await sleep(800);
              return p.getByRole('option', { name: /Adil Eli/ });
            }
            await sleep(500);
          }
          const box = dlg(p).getByRole('combobox').first();
          await box.fill('');
          await box.click();
          await p.keyboard.type('Adil', { delay: 60 });
        }
        throw new Error('사람 검색 결과가 "Adil Eli" 하나로 정리되지 않았어요.');
      },
      { label: 'Adil Eli', hint: '검색 결과 목록에서 "Adil Eli" 를 눌러요.', settleMs: 1500,
        // 선택한 뒤에도 사람 검색 목록이 열린 채 남아서 아래의 "콘텐츠 추가" 단추를 가려요. Esc 로 목록만 닫아 둬요(다음 프레임에 단추가 보이도록).
        after: async (p) => {
          if (await p.getByRole('option').count()) {
            await p.keyboard.press('Escape');
            await sleep(800);
          }
        },
      },
    );

    s = step(rec, '1-1-06');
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

    s = step(rec, '1-1-07');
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

    const wsNav = (p) => p.getByRole('navigation', { name: '작업 영역' });
    s = step(rec, '1-1-08');
    await s.click((p) => wsNav(p).getByRole('button', { name: '새로 만들기' }), { label: '새로 만들기', hint: '오른쪽 패널 맨 위, Pulse·최근 항목 아래의 "새로 만들기"예요.', settleMs: 2000 });

    s = step(rec, '1-1-09');
    await s.click((p) => p.getByRole('menuitem', { name: '문서', exact: true }), { label: '문서', hint: '열린 메뉴의 세 번째 묶음 맨 위, Word 아이콘이 있는 "문서"예요.', settleMs: 2500 });

    s = step(rec, '1-1-10');
    await s.input((p) => p.getByRole('textbox', { name: '메시지 Copilot' }), WS_PROMPT, { label: 'Copilot 입력창', hint: '화면 왼쪽 아래 "메시지 Copilot" 둥근 입력창이에요.', match: 'normalized', typeDelay: 8 });

    s = step(rec, '1-1-11');
    await s.click(btn('보내기', { exact: true }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표 버튼이에요.',
      wait: {
        label: 'Copilot 이 체크리스트를 읽고 문서를 작성하는 중…',
        afterMs: 9000,
        ms: 6000,
        // 서비스가 멈춰 응답이 오지 않으면 중지 → 새 채팅 → 같은 요청을 다시 보내요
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

    s = step(rec, '1-1-12');
    await s.click(WORD.accept, { label: '완료 버튼', hint: '문서 아래쪽에 떠 있는 검은색 "완료" 버튼이에요.', settleMs: 2500 });

    s = step(rec, '1-1-13');
    await s.input(TITLE_BOX, WORD_EDIT, { label: '문서 제목 마지막 줄', hint: '가운데 Word 화면 맨 위, 큰 글씨 제목의 마지막 줄 끝이에요. 눌러서 커서를 둔 뒤 입력해요.', match: 'contains', value: WORD_EDIT.trim(), keysBefore: ['End'], settleMs: 2500 });

    s = step(rec, '1-1-14');
    await s.click(WORD.reviewTab, { label: '검토 탭', hint: '문서 위쪽 메뉴 줄에서 "검토"예요.', settleMs: 2000 });
    await s.click(WORD.newComment, { label: '새 메모 버튼', hint: '검토 메뉴 줄의 말풍선+ 아이콘이에요.', settleMs: 2500 });
    await s.input(WORD.commentBox, WORD_COMMENT, { label: '메모 입력칸', hint: '방금 열린 메모 상자의 입력칸에 입력해요.', match: 'contains', noClick: true, preDelay: 1200, settleMs: 2000, keysAfter: ['Control+Enter'] });
    // Word 는 cross-origin iframe 이라 DOM 으로 못 가려요. 메모 작성자(계정 표시명)를 이미지에서 가려요 (입력 전 프레임)
    if (s.data) await rec.blurSaved(s, [WORD.authorBlur.editing]);

    // 협업자(공동 작업자) 아이콘: 이 화면은 작업 영역 상단(오른쪽 위)에 함께 있는 사람의 아이콘(AE, 내 아이콘)이 실제로 표시돼요.
    // 그래서 합성 없이 실제 캡처를 그대로 써요. (실제로 보이지 않는 화면에서만 허용된 범위의 합성: README "이미지 합성")
    // 게시된 메모 카드의 작성자(계정 표시명)는 이미지에서 가려요: 다음 스텝의 BEFORE 프레임 (--redo 로 문서를 다시 열었을 때는 카드가 접혀 있어 가릴 게 없어요)
    if (!rec.redo) await rec.blurPending([WORD.authorBlur.posted]);

    s = step(rec, '1-1-15');
    await s.click((p) => p.getByRole('button', { name: /^구성원 \d+명/ }), { label: '구성원 및 공유 보기', hint: '화면 오른쪽 위, 동그란 이니셜 아바타 옆의 사람 모양 버튼이에요.', settleMs: 3500 });

    s = step(rec, '1-1-16');
    await s.click((p) => p.getByRole('dialog').getByRole('button', { name: /닫기|Close/ }), { label: '초대 창 닫기(X)', hint: '"이 작업 영역에 초대" 창 오른쪽 위 X 예요.', settleMs: 1500 });
  },
};
