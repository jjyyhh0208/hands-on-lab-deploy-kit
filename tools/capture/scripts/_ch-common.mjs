// 챌린지(ch-*) 캡처 스크립트가 같이 쓰는 도우미 — 선택자, 대기 조건, 개인정보 가림 설정, Word 좌표.
// (클래스 랩 copilot-superapp.mjs 에서 검증된 것만 옮겼어요. 화면이 바뀌면 여기만 고치면 세 챌린지에 모두 적용돼요.)
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { categoryProblem } from '../../../assets/js/shared/challenge-categories.js';
import { writeMeta } from '../lib/build.mjs';
import { OUT_DIR } from '../lib/config.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const CAPTURED_AT = new Date().toLocaleDateString('sv-SE');
export const HOME = 'https://copilot.cloud.microsoft/home';

export const sideLink = (name) => (p) => p.getByRole('navigation').first().getByRole('link', { name, exact: true }).first();
export const tab = (name) => (p) => p.getByRole('tab', { name, exact: true }).first();
export const btn = (name, opts = {}) => (p) => p.getByRole('button', { name, ...opts }).first();

export const OS_MESSAGE = (html) => ({ t: 'note', tone: 'tip', html: `<b>Copilot = 업무 OS</b> — ${html}` });

// 이전 캡처(클래스 랩·탐색)가 Microsoft 365 데모 테넌트에 남긴 항목은 삭제하지 않고 화면에서만 가려요 (keep: 위에서부터 남길 개수)
export const OLD_PROJECT = { pattern: '^2026 하반기 성과평가 운영$', scope: '[role="navigation"]', row: 'button, li', keep: 0 };
export const OLD_RECENT = { pattern: '^(주간 성과평가|프로젝트 목표와|연말 성수기)', scope: '[role="navigation"]', row: 'a, li', keep: 0 };
export const OLD_AUTOMATION = { pattern: '성과평가', scope: '[role="grid"]', row: '[role="row"]', keep: 0 };
export const PERSONA_NAMES = ['Daichi Maruyama', 'Hadar Caspit', 'Sasha Ouellet', 'Sonia Rees', 'Omar Bennett'];
export const OLD_ITEMS_PRIVACY = (extra = {}) => ({
  maskNth: [OLD_PROJECT, OLD_RECENT, OLD_AUTOMATION, ...(extra.maskNth ?? [])],
  textMasks: PERSONA_NAMES,
  ...(extra.names ? { names: extra.names } : {}),
});

// Cowork 가 작업 중일 때만 보이는 중지 단추
export const COWORK_STOP = (p) => p.getByRole('button', { name: /중지|Stop|중단/ });

export const untilGone = (locatorFn, timeoutMs = 8 * 60 * 1000) => async (page) => {
  const loc = locatorFn(page);
  const t0 = Date.now();
  await sleep(1500);
  while (Date.now() - t0 < timeoutMs) {
    if (!(await loc.count())) return;
    await sleep(3000);
  }
  throw new Error('생성이 끝나지 않았어요(시간 초과).');
};

// 자동화 확인 카드(`예약` 버튼)가 뜰 때까지 기다려요. Copilot 이 메일 발송 도구가 들어간 2단계 승인 카드(`다음`)를 제안하면
// 메일이 실제로 나갈 수 있으니 승인하지 않고 취소한 뒤 멈춰요(다시 실행하면 보통 조회 도구만 든 카드가 나와요).
export const untilScheduleCard = async (page) => {
  const t0 = Date.now();
  while (Date.now() - t0 < 3 * 60 * 1000) {
    if (await page.getByRole('button', { name: /^예약/ }).count()) {
      await sleep(1500);
      return;
    }
    if ((await page.getByText(/SendEmail|SendMail/).count()) || (await page.getByRole('button', { name: '다음', exact: true }).count())) {
      await page.getByRole('button', { name: /^취소/ }).first().click().catch(() => {});
      throw new Error('Copilot 이 메일 발송 도구가 든 자동화를 제안해서 취소했어요. 같은 명령(--resume)으로 다시 실행하세요.');
    }
    await sleep(2000);
  }
  throw new Error('자동화 확인 카드가 나타나지 않았어요(시간 초과).');
};

// 홈에서 시작: 입력창에 남은 글을 지우고, 직전에 Cowork 로 바꿨다면 기본인 채팅으로 되돌려요 (새 학습자의 첫 화면과 같게)
export async function newPage(rec, url = HOME) {
  await rec.goto(url, { settleMs: 5000 });
  await rec.page.waitForLoadState('domcontentloaded');
  await sleep(2500);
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

// Word(Office in Copilot) 는 cross-origin iframe 이라 화면 좌표로 누릅니다. (뷰포트 1600×1000 기준 — 레이아웃이 바뀌면 여기만 고치세요)
export const WORD = {
  accept: [750, 941, 78, 34], // 문서 아래쪽에 뜨는 "완료 | 실행 취소" 막대의 "완료"
  title: [592, 285, 490, 62], // 문서 맨 위 큰 제목의 마지막 줄 — 눌러서 End 로 제목 문단 끝에 이어 써요
  reviewTab: [760, 124, 32, 24],
  newComment: [715, 163, 30, 28],
  commentBox: [897, 299, 256, 47], // 새 메모를 누르면 열리는 입력 상자
  // 문서 상단(제목 줄 오른쪽)에 협업자(공동 작업자) 아이콘을 합성할 자리 — 실제로 표시되지 않을 때만 사용
  presence: { x: 955, y: 77, avatars: [{ initials: 'AE' }, { initials: 'JM' }], size: 26, overlap: 4 },
  // 메모 카드의 작성자(계정 표시명) 영역: 입력 전 카드 / 게시된 카드 — 이미지에서 blur
  authorBlur: { editing: { x: 893, y: 256, w: 170, h: 34 }, posted: { x: 893, y: 296, w: 170, h: 34 } },
};

/** 챌린지 공통 메타: lab.json 최상위에 kind/points/estMinutes/order/category/tags/summary 를 넣어요. keepDate: finalize 때 다시 부르면 out/<lab>/meta.json 의 캡처일을 유지해요.
 *  lab.json 은 이 호출로 다시 만들어지므로 category(허브·강사 화면의 구간)를 빠뜨리면 바로 오류를 내요. */
export function challengeMeta(labId, { title, subtitle, version = '1.0.0', thumbnailFromStep, points, estMinutes, order, category, tags, summary, labMeta = {}, keepDate = false }) {
  const categoryError = categoryProblem(category);
  if (categoryError) throw new Error(`${labId}: ${categoryError}`);
  const metaFile = join(OUT_DIR, labId, 'meta.json');
  const kept = keepDate && existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')).capturedAt : null;
  const capturedAt = kept ?? CAPTURED_AT;
  return writeMeta(labId, {
    title,
    subtitle: `${subtitle} (실제 화면 캡처 ${capturedAt})`,
    capturedAt,
    status: 'published',
    version,
    thumbnailFromStep,
    labFields: { kind: 'challenge', points, estMinutes, order, category, tags, summary },
    labMeta: {
      capture: {
        tool: 'tools/capture',
        viewport: '1600x1000',
        locale: 'ko-KR',
        note: '제품 화면은 자주 바뀌어요. 재캡처 방법은 tools/capture/README.md',
        ...(labMeta.capture ?? {}),
      },
      ...Object.fromEntries(Object.entries(labMeta).filter(([k]) => k !== 'capture')),
    },
  });
}
