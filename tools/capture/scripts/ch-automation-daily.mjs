// 챌린지 — "자동화로 매일 반복 업무 맡기기" 캡처 스크립트: 실제 Copilot 웹 앱(자동화 → Cowork 로 만들기 → 예약 → 목록 → 상세)
//   node capture.mjs run ch-automation-daily [--resume]
//   node capture.mjs finalize ch-automation-daily
// 안내 글은 아래 TEXT 가 원본이에요. 글만 고칠 때는 다시 찍지 않고 finalize 만 다시 하면 돼요(stepTexts).
// Microsoft 365 데모 테넌트에 이전 실습이 남긴 자동화·프로젝트·최근 항목은 삭제하지 않고 화면에서만 blur 해요(OLD_ITEMS_PRIVACY).
import { COWORK_STOP, OLD_ITEMS_PRIVACY, OS_MESSAGE, btn, challengeMeta, newPage, sideLink, sleep, untilGone, untilScheduleCard } from './_ch-common.mjs';

const LAB = 'ch-automation-daily';
const AUTOMATION_PROMPT = '매일 오전 9시에 어제 받은 메일 중 확인이 필요한 항목을 정리해서 알려 줘. 메일은 보내지 말고 요약만 보여 줘.';

export const refreshMetaOnFinalize = true;
export const writeLabMeta = (rec) =>
  challengeMeta(LAB, {
    keepDate: !rec,
    title: '챌린지: 자동화로 매일 반복 업무 맡기기',
    subtitle: '매일 오전 9시 메일 요약을 자동화로 등록하고, 일정과 상태를 확인해요',
    thumbnailFromStep: '1-1-02',
    points: 100,
    estMinutes: 5,
    order: 3,
    category: 'copilot-cowork',
    tags: ['자동화', 'Cowork', '반복 업무'],
    summary: '매일 오전 9시에 어제 받은 메일을 요약하는 자동화를 만들고, 목록에서 일정과 상태를 확인해요.',
    labMeta: {
      capture: {
        notes: [
          '자동화는 실제로 예약해서 만든 화면이에요. 카드에 메일 보내기 도구가 들어 있으면 예약하지 않고 취소하도록 캡처 도구가 막아 둬요(이 캡처에서는 메일 읽기 도구만 든 카드였어요). 마지막 단계에서 연습용 자동화를 일시 중지로 꺼 두었어요.',
          '자동화 목록의 흐린 줄, 사이드바의 흐린 프로젝트·최근 항목은 이전 실습이 데모 테넌트에 남긴 항목이에요. 삭제하지 않고 blur 만 했어요.',
          '"보내기" 직후의 대기 화면은 Copilot 이 일정 카드를 만들기 시작한 실제 화면이에요. "예약"과 "지금 실행" 직후에는 결과가 몇 초 안에 나와서 대기 화면 없이 결과 화면으로 넘어가요.',
          '목록 아래쪽 제안 영역은 스크롤 캡처(긴 이미지)로 찍었어요.',
        ],
      },
    },
  });

const COMPARE = {
  title: '채팅과 자동화, 뭐가 달라요?',
  lead: '같은 Copilot 이어도 일을 맡기는 방식이 달라요.',
  blocks: [
    {
      t: 'compare',
      columns: [
        { label: '채팅', tag: '지금 바로', icon: 'chat', points: ['지금 궁금한 걸 물으면 바로 답해요', '내가 열어야 시작돼요', '예: 오늘 받은 메일 요약해 줘'], bestFor: '한 번만 필요한 일' },
        { label: '자동화', icon: 'clock', picked: true, points: ['정한 시간마다 알아서 실행해요', '내가 열지 않아도 결과가 쌓여요', '예: 매일 오전 9시 메일 요약'], bestFor: '매일·매주 되풀이되는 일' },
      ],
      note: '자동화는 Cowork 가 실행해요. 그래서 "추가" 메뉴에서 "Cowork로 만들기"를 골라요.',
    },
  ],
  confirmLabel: '알겠어요',
};

const TEXT = {
  '1-1-01': {
    title: '자동화 열어 보기',
    url: 'copilot.cloud.microsoft/home',
    body: [
      { t: 'p', html: '매일 아침 같은 메일 확인을 반복하고 있다면, Copilot 에 맡겨 둘 수 있어요. 왼쪽 메뉴의 <b>자동화</b>를 눌러요.' },
      { t: 'note', tone: 'info', html: '자동화는 한 번 정해 두면 정한 시간마다 Copilot 이 알아서 실행해요. 내가 Copilot 을 열지 않아도 돼요.' },
    ],
  },
  '1-1-02': {
    title: '등록된 자동화와 제안 둘러보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>활성</b> 아래에 등록된 자동화가 줄로 보여요. 줄마다 <b>이름, 반복 일정, 다음 실행</b> 시간이 있고, 오른쪽 스위치로 켜고 끌 수 있어요.' },
      { t: 'p', html: '화면을 <b>아래로 스크롤</b>하면 Copilot 이 제안하는 자동화 예시가 나와요. 일일 브리핑, 모임 정리 같은 예시를 참고해도 좋아요.' },
      { t: 'note', tone: 'info', html: '흐리게 가린 줄은 다른 실습의 자동화예요.' },
    ],
  },
  '1-1-03': {
    title: '새 자동화 만들기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '이제 내 자동화를 만들어요. 화면 오른쪽 위의 <b>추가</b>를 눌러요.' }],
  },
  '1-1-04': {
    title: 'Cowork 로 만들기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '열린 메뉴에서 <b>Cowork로 만들기</b>를 골라요. 자동화는 Cowork 가 실행하기 때문이에요.' },
      { t: 'note', tone: 'info', html: '누르면 채팅과 자동화가 어떻게 다른지 알려 드려요.' },
    ],
  },
  '1-1-05': {
    title: '언제, 무엇을, 어떻게 쓰기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '아래 문장을 <b>직접 입력</b>하세요. 입력창에 미리 적힌 안내 문장은 지우고 바꿔 입력해요.' },
      { t: 'copy', label: '입력할 요청', text: AUTOMATION_PROMPT },
      { t: 'ul', items: ['<b>언제</b>: 매일 오전 9시', '<b>무엇을</b>: 어제 받은 메일 중 확인이 필요한 항목 정리', '<b>어떻게</b>: 메일은 보내지 말고 요약만'] },
      { t: 'note', tone: 'warn', html: '"메일은 보내지 말고 요약만"이라고 정해 두면 안전해요. 사람이 판단할 일을 자동으로 보내 버리지 않아요.' },
    ],
  },
  '1-1-06': {
    title: '보내고 일정 카드 기다리기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '<b>보내기</b>를 누르면 Copilot 이 요청을 읽고 <b>반복 일정</b>과 <b>사용할 도구</b>를 정리한 카드를 보여 줘요. 잠시 기다려요.' },
    ],
  },
  '1-1-07': {
    title: '카드 확인하고 예약하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: 'Copilot 이 정리한 카드에서 <b>이름</b>(어제 받은 메일 중 확인 필요 항목 요약), <b>반복</b>(일별 · 오전 9:00), 사용할 <b>도구</b>를 확인해요. 맞으면 <b>예약</b>을 눌러요.' },
      { t: 'p', html: '<b>지금 한 번 실행</b>이 켜져 있어서, 예약과 함께 첫 요약도 바로 받아 볼 수 있어요.' },
      { t: 'note', tone: 'warn', html: '도구에 메일 <b>보내기</b>가 들어 있으면 예약하지 말고 취소해요. 이번 카드의 도구는 메일 목록과 메시지를 <b>읽기만</b> 해서 안전해요.' },
      { t: 'note', tone: 'info', html: '어제 받은 메일이 거의 없어서 첫 요약은 "확인이 필요한 항목이 없습니다"라고 나와요. 확인할 메일이 있으면 요약에 정리돼요.' },
    ],
  },
  '1-1-08': {
    title: '목록에서 확인하기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '예약이 끝났어요. 왼쪽 <b>자동화</b>로 돌아가면 방금 만든 자동화가 <b>활성</b> 맨 위에 등록돼 있어요. 반복 일정(매일 오전 9:00)과 <b>다음 실행</b>까지 남은 시간이 보여요.' }],
  },
  '1-1-09': {
    title: '예약됨 탭으로 날짜별로 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [{ t: 'p', html: '위쪽의 <b>예약됨</b> 탭을 누르면 날짜별로 그날 실행될 자동화를 볼 수 있어요. 오늘 날짜에 방금 만든 매일 자동화가 보여요.' }],
  },
  '1-1-10': {
    title: '자동화 열어 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '방금 만든 자동화 줄을 눌러요. <b>예약</b>(반복 일정), <b>안내</b>(Copilot 이 따르는 지시), <b>실행</b>(실행 기록)을 한 화면에서 확인할 수 있어요.' },
      { t: 'note', tone: 'tip', html: '일정이나 안내를 바꾸고 싶으면 <b>편집</b>을, 지금 바로 돌려 보고 싶으면 <b>지금 실행</b>을 눌러요.' },
    ],
  },
  '1-1-11': {
    title: '지금 한 번 더 실행해 보기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '정해 둔 시간(내일 오전 9시)까지 기다리지 않고 바로 돌려 볼 수도 있어요. 오른쪽 위의 <b>지금 실행</b>을 눌러요.' },
      { t: 'p', html: 'Copilot 이 같은 지시대로 어제 받은 메일을 확인하고, 결과를 이 자동화의 대화에 이어서 알려 줘요.' },
    ],
  },
  '1-1-12': {
    title: '결과 확인하고 자동화로 돌아가기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '대화 맨 아래에 방금 실행한 결과가 이어졌어요. 어제 받은 메일이 없어서 <b>확인이 필요한 항목이 없습니다</b>라고 나와요.' },
      { t: 'p', html: '오른쪽 <b>예약된 작업</b>에서 방금 만든 자동화(<b>Every day at 09:00</b>)를 눌러 상세 화면으로 돌아가요.' },
    ],
  },
  '1-1-13': {
    title: '연습이 끝났으면 꺼 두기',
    url: 'copilot.cloud.microsoft/cowork',
    body: [
      { t: 'p', html: '아래 <b>실행</b>에는 실행한 작업의 요약과 완료 시각이 보여요. 제목 아래의 <b>스위치</b>로 자동화를 켜고 끌 수 있어요. 이번에는 연습용이라서 스위치를 눌러 꺼요. 상태가 <b>일시 중지</b>로 바뀌고, 다시 켜면 정한 일정대로 다시 실행돼요.' },
      OS_MESSAGE('매일 반복하던 메일 확인을 말 한마디로 등록하고, 일정·기록·켜고 끄기까지 한곳에서 관리했어요. 반복 업무는 Copilot 에 맡기고, 사람은 판단이 필요한 일에 집중하는 것이 업무 OS 로서의 Copilot 이에요.'),
    ],
  },
};
export const stepTexts = TEXT;

export const sectionIntros = {
  '1-1': {
    title: '반복 업무는 자동화에 맡겨요',
    lead: '정해 둔 시간마다 Copilot 이 알아서 일하고 결과를 알려 줘요.',
    blocks: [
      {
        t: 'flow',
        title: '자동화는 이렇게 돌아가요',
        items: [
          { icon: 'keyboard', title: '말로 요청', text: '언제 무엇을 할지 적어요' },
          { icon: 'clock', title: '일정 등록', text: '매일·매주 반복을 정해요' },
          { icon: 'sparkle', title: 'Copilot 이 실행', text: '정한 시간에 알아서 해요' },
          { icon: 'check-circle', title: '결과 확인', text: '목록에서 상태와 기록을 봐요' },
        ],
      },
      { t: 'p', html: '이번 챌린지에서는 <b>매일 오전 9시에 어제 받은 메일 중 확인이 필요한 항목</b>을 요약해 주는 자동화를 만들어요.' },
      { t: 'note', tone: 'tip', html: '메일을 보내는 일은 맡기지 않고 요약만 받도록 정해요. 사람이 판단할 일은 사람에게 남겨요.' },
    ],
    startLabel: '챌린지 시작하기',
  },
};

const step = (rec, id) => rec.step({ id, ...TEXT[id] });

export const sections = {
  '1-1': async (rec) => {
    rec.beginSection({
      id: '1-1',
      title: '매일 오전 9시 메일 요약 자동화',
      summary: '자동화 목록을 둘러보고, Cowork 로 매일 반복 일정을 만들어 예약한 뒤 목록과 상세에서 확인해요.',
      estMinutes: 5,
    });
    await newPage(rec);
    rec.privacyExtra = OLD_ITEMS_PRIVACY();
    const list = '자동화 화면 왼쪽 메뉴의';
    // --redo 1-1-05..1-1-06: 요청 입력 화면까지는 기록 없이 이동해요(이전 실행이 남긴 같은 이름의 대화는 위쪽 하나만 보이게 해요)
    if (rec.redo && rec.redo.from === '1-1-05') {
      rec.privacyExtra = OLD_ITEMS_PRIVACY({ maskNth: [{ pattern: '^일일 메일', scope: '[role="navigation"]', row: 'a, li', keep: 1 }] });
      await sideLink('자동화')(rec.page).click();
      await sleep(7000);
      await btn('추가', { exact: true })(rec.page).click();
      await sleep(1500);
      await rec.page.getByText('Cowork로 만들기', { exact: true }).first().click();
      await sleep(4500);
      rec.invalidate();
    }
    // --redo 1-1-11..1-1-13: 방금 만든 자동화의 상세 화면(스위치 켜짐)까지는 기록 없이 이동해요
    if (rec.redo && rec.redo.from === '1-1-11') {
      // 이전 실행들이 남긴 같은 주제의 대화(영문 제목 포함)는 위쪽 하나만 보이게 해요
      rec.privacyExtra = OLD_ITEMS_PRIVACY({
        maskNth: [
          { pattern: '^일일 메일', scope: '[role="navigation"]', row: 'a, li', keep: 1 },
          { pattern: '^Daily Summary', scope: '[role="navigation"]', row: 'a, li', keep: 0 },
        ],
      });
      await sideLink('자동화')(rec.page).click();
      await sleep(8000);
      await rec.page.locator('main [role="row"]').filter({ hasNotText: /성과평가/ }).first().click();
      await sleep(4500);
      if (await rec.page.getByText('일시 중지', { exact: true }).count()) {
        await rec.page.getByRole('switch').first().click();
        await sleep(3000);
      }
      rec.invalidate();
    }

    let s = step(rec, '1-1-01');
    await s.click(sideLink('자동화'), { label: '자동화 메뉴', hint: '왼쪽 메뉴의 라이브러리 아래, 순환 화살표 아이콘의 "자동화"예요.', settleMs: 9000 });

    // 긴 목록(+ 아래쪽 제안 영역)은 스크롤 영역으로 찍어요: 창 안에서 아래로 내려야 제안이 다 보여요
    s = step(rec, '1-1-02');
    const region = await s.scrollArea((p) => p.locator('main').first(), {});
    const head = await region.contentRect(rec.page.getByText('제안됨', { exact: true }).first());
    const last = await region.contentRect(rec.page.getByText('주간 래핑', { exact: true }).first());
    const bottom = Math.min(last[1] + last[3] + 40, region.result.contentHeight);
    await s.scroll(region, {
      reveal: [head[0], head[1], Math.max(last[0] + last[2], head[0] + head[2]) - head[0], bottom - head[1]],
      label: '아래쪽 제안 목록',
      hint: '목록 영역에서 마우스 휠을 아래로 굴리거나 화면을 아래로 밀어요. "제안됨" 카드가 모두 보이면 돼요.',
      after: () => region.setTop(0),
      settleMs: 1200,
    });

    s = step(rec, '1-1-03');
    await s.click(btn('추가', { exact: true }), { label: '추가 버튼', hint: '자동화 화면 오른쪽 위의 "추가" 버튼이에요.', settleMs: 1500 });

    s = step(rec, '1-1-04');
    await s.click((p) => p.getByRole('menuitem', { name: /Cowork로 만들기/ }).or(p.getByText('Cowork로 만들기', { exact: true })), {
      label: 'Cowork로 만들기',
      hint: '"추가"를 누르면 열리는 작은 메뉴의 첫 번째 항목이에요.',
      settleMs: 4000,
      popup: COMPARE,
    });

    s = step(rec, '1-1-05');
    await s.input((p) => p.getByRole('textbox', { name: 'Copilot에 메시지 보내기' }), AUTOMATION_PROMPT, {
      label: '자동화 요청 입력칸',
      hint: '화면 가운데 큰 입력창이에요. 안에 적힌 문장을 지우고 새로 입력해요.',
      match: 'normalized',
      keysBefore: ['Control+A'],
      typeDelay: 8,
    });

    s = step(rec, '1-1-06');
    await s.click((p) => p.getByRole('button', { name: /^보내기/ }), {
      label: '보내기 버튼',
      hint: '입력창 오른쪽 끝의 동그란 화살표예요.',
      wait: { label: 'Copilot 이 일정과 도구를 정리하는 중…', afterMs: 1500, ms: 4000, until: untilScheduleCard },
      settleMs: 3000,
    });

    s = step(rec, '1-1-07');
    await s.click((p) => p.getByRole('button', { name: /^예약/ }), {
      label: '예약 버튼',
      hint: '카드 오른쪽 아래 어두운 "예약" 버튼이에요.',
      wait: { label: '자동화를 등록하고 첫 요약을 만드는 중…', afterMs: 1500, ms: 5000, until: untilGone(COWORK_STOP, 4 * 60 * 1000) },
      settleMs: 3000,
    });

    s = step(rec, '1-1-08');
    await s.click(sideLink('자동화'), { label: '자동화 메뉴', hint: `${list} "자동화"예요.`, settleMs: 9000 });

    s = step(rec, '1-1-09');
    await s.click((p) => p.getByRole('tab', { name: '예약됨', exact: true }).or(p.getByRole('button', { name: '예약됨', exact: true })).first(), {
      label: '예약됨 탭',
      hint: '"모두 | 예약됨 | 트리거" 탭 줄의 가운데 "예약됨"이에요.',
      settleMs: 2500,
    });

    // 이전 실습의 자동화(이름에 '성과평가')는 가려져 있고, 방금 만든 것만 보여요
    const mine = (p) => p.locator('main [role="row"]').filter({ hasNotText: /성과평가/ }).first();
    s = step(rec, '1-1-10');
    await s.click(mine, { label: '방금 만든 자동화', hint: '"활성"(또는 "예약됨") 아래에서 흐리지 않은, 매일 오전 9시 줄이에요. 눌러서 열어요.', settleMs: 3500 });

    s = step(rec, '1-1-11');
    await s.click((p) => p.getByRole('button', { name: '지금 실행', exact: true }).first(), {
      label: '지금 실행 버튼',
      hint: '화면 오른쪽 위의 어두운 "지금 실행" 버튼이에요.',
      wait: { label: 'Copilot 이 어제 받은 메일을 확인하는 중…', afterMs: 300, ms: 3500, until: untilGone(COWORK_STOP, 3 * 60 * 1000) },
      settleMs: 3500,
    });

    s = step(rec, '1-1-12');
    await s.click((p) => p.getByText('Every day at 09:00', { exact: true }).first(), {
      label: '예약된 작업의 자동화',
      hint: '화면 오른쪽 "예약된 작업" 아래, "Every day at 09:00" 이라고 쓰인 줄이에요.',
      settleMs: 5000,
    });

    s = step(rec, '1-1-13');
    await s.click((p) => p.getByRole('switch').first(), { label: '켜짐/꺼짐 스위치', hint: '제목 아래 왼쪽의 동그란 스위치예요. 눌러서 꺼요.', settleMs: 2500 });
    await sleep(500);
  },
};
