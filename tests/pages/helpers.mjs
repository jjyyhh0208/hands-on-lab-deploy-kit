import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '../../tools/build/lib.mjs';
import { startServer } from '../../tools/build/serve.mjs';

export const DB_KEY = 'hl.mock.db.v1';

export async function launchBrowser() {
  for (const options of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      return await chromium.launch(options);
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

/** `classMode`: the class ("핸즈온") screens (HL_CONFIG.features.classMode, off by default in the real config.js). Existing class suites run with it on; pass false for the shipped default. */
export async function startSite({ classMode = true } = {}) {
  const server = await startServer(0, { classMode });
  return { base: `http://localhost:${server.address().port}`, close: () => server.close() };
}

/* Richer lab manifest than the single _example lab, so topic grouping and many gates can be exercised. */
function fixtureLab(id, title, subtitle, sections, status = 'published', extra = {}) {
  const outline = sections.map(([sectionTitle, estMinutes, stepActions], i) => ({
    id: `${i + 1}-1`,
    title: sectionTitle,
    summary: `${sectionTitle} 단계예요.`,
    estMinutes,
    stepCount: stepActions.length,
    actionCount: stepActions.reduce((a, b) => a + b, 0),
    steps: stepActions.map((actions, s) => ({ id: `${i + 1}-1-${String(s + 1).padStart(2, '0')}`, title: `${sectionTitle} · 스텝 ${s + 1}`, actions })),
  }));
  return {
    id,
    title,
    subtitle,
    version: '1.0.0',
    capturedAt: '2026-11-23',
    status,
    path: `labs/${id}/lab.json`,
    thumbnail: 'labs/_example/shots/home.png',
    viewport: { w: 1280, h: 720 },
    totals: {
      sections: outline.length,
      steps: outline.reduce((a, s) => a + s.stepCount, 0),
      actions: outline.reduce((a, s) => a + s.actionCount, 0),
      estMinutes: outline.reduce((a, s) => a + s.estMinutes, 0),
    },
    sections: outline,
    ...extra,
  };
}

/** Titles/summaries that stress card layouts (long words, long tags, one-liners). */
const CHALLENGE_SPECS = [
  ['ch-first-prompt', '첫 프롬프트 보내기', 'Copilot 에게 첫 질문을 해 봐요', '버튼을 누르고 문장을 입력해요.', 50, 10, ['copilot', '입문'], [2, 2, 1, 1]],
  ['ch-excel-pivot', '엑셀 피벗으로 매출 요약하기', '표를 골라 피벗을 만들어요', '데이터를 선택하고 피벗 표를 만들어 합계를 확인해요.', 80, 12, ['excel'], [3, 2, 2, 2]],
  ['ch-long-title', '아주 아주 긴 제목의 챌린지: 데이터 분석 파이프라인을 처음부터 끝까지 한 번에 만들어 보기 (고급 과정)', '긴 부제목도 카드 안에서 줄바꿈돼야 해요 — LongUnbrokenWordLongUnbrokenWordLongUnbrokenWordLongUnbrokenWord', '요약 문장도 길게 이어져서 세 줄을 넘길 수 있어요. 카드 밖으로 나가면 안 돼요. '.repeat(2), 120, 28, ['긴태그긴태그긴태그긴태그긴태그', '고급', 'data', 'pipeline'], [4, 4, 4, 4]],
  ['ch-word-summary', '문서 요약 받기', '긴 문서를 한 장으로', '문서를 올리고 요약을 요청해요.', 30, 8, ['word', '입문'], [1, 2, 1]],
  ['ch-teams-recap', '회의 요약 정리', '회의 내용을 정리해요', '회의록에서 할 일을 뽑아요.', 40, 10, [], [2, 2, 2]],
  ['ch-agent-build', '나만의 에이전트 만들기', '에이전트를 만들고 지침을 넣어요', '이름과 지침을 적고 테스트 대화를 해 봐요.', 100, 15, ['agent', 'copilot'], [3, 3, 3, 3]],
  ['ch-automation', '반복 업무 자동화', '매주 월요일 보고서를 자동으로', '자동화를 만들고 일정을 정해요.', 90, 14, ['automation'], [2, 3, 2, 3]],
  ['ch-security', '안전하게 쓰는 법', '민감 정보를 지키는 습관', '붙여 넣기 전에 확인할 것들을 점검해요.', 20, 6, ['보안'], [1, 1, 2]],
];

/** n challenge entries of labs/index.json (`kind: "challenge"`, one section) — cycles through CHALLENGE_SPECS. */
export function fixtureChallenges(n = 3) {
  return Array.from({ length: n }, (_, i) => {
    const [id, title, subtitle, summary, points, estMinutes, tags, steps] = CHALLENGE_SPECS[i % CHALLENGE_SPECS.length];
    const suffix = i >= CHALLENGE_SPECS.length ? `-${Math.floor(i / CHALLENGE_SPECS.length) + 1}` : '';
    return fixtureLab(`${id}${suffix}`, title, subtitle, [[title.slice(0, 20), estMinutes, steps]], 'published', { kind: 'challenge', points, estMinutes, order: i + 1, tags, summary: summary.slice(0, 140) });
  });
}

/** The site's real index reduced to the sample lab: "a deployment that only has the example". */
export function exampleOnlyManifest() {
  const real = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
  return { schemaVersion: 1, labs: real.labs.filter((lab) => lab.status === 'example') };
}

export function fixtureManifest({ challenges = 3 } = {}) {
  const real = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
  const example = real.labs.find((lab) => lab.id === '_example');
  return {
    schemaVersion: 1,
    labs: [
      fixtureLab('copilot-superapp', 'Copilot 슈퍼앱 시작하기', '대화로 일하는 법을 처음부터 끝까지, 직접 눌러보며 익혀요.', [
        ['Copilot 열고 첫 질문하기', 3, [2, 2]],
        ['파일을 올려 요약 받기', 4, [3, 2]],
        ['폴더로 문서 정리하기', 5, [3, 3]],
        ['결과 공유하고 마무리', 2, [2]],
      ]),
      fixtureLab('azure-foundry', 'Azure AI Foundry 둘러보기', '모델을 고르고 배포하는 흐름을 가볍게 체험해요.', [
        ['프로젝트 만들기', 4, [3, 2]],
        ['모델 배포하기', 5, [3, 3]],
      ]),
      ...(example ? [example] : []),
      ...fixtureChallenges(challenges),
    ],
  };
}

export async function useFixtureLabs(context, options) {
  await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(fixtureManifest(options)) }));
}

export function watchErrors(page, sink = []) {
  page.on('pageerror', (error) => sink.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) sink.push(`console: ${msg.text()}`);
  });
  return sink;
}

/**
 * Builds a mock-API database (hl.mock.db.v1). classes[]: { title, labId, enrollmentOpen, archived, open (#gates open),
 * ageMin, students: [{ nick, done, misses, hints, seen (seconds since last seen), hand (seconds since the hand went up), handAt, handCount }] }.
 */
export function buildDb({ classes, now = Date.now(), manifest = fixtureManifest() }) {
  const db = { classes: {}, participants: {}, sessions: {} };
  classes.forEach((spec, ci) => {
    const lab = manifest.labs.find((l) => l.id === spec.labId);
    const id = spec.id ?? `c_seed${ci + 1}`;
    const createdAt = now - (spec.ageMin ?? 30) * 60000;
    db.classes[id] = {
      id,
      title: spec.title,
      labId: lab.id,
      labTitle: lab.title,
      labVersion: lab.version,
      enrollmentOpen: spec.enrollmentOpen ?? true,
      archived: spec.archived ?? false,
      gates: Object.fromEntries(lab.sections.map((s, i) => [s.id, i < (spec.open ?? 1)])),
      createdAt,
      updatedAt: createdAt,
    };
    (spec.students ?? []).forEach((st, si) => {
      const pid = `p_seed${ci + 1}x${si + 1}`;
      db.participants[pid] = {
        id: pid,
        classId: id,
        nickname: st.nick,
        joinedAt: createdAt + (si + 1) * 20000,
        lastSeenAt: now - (st.seen ?? 3) * 1000,
        misses: st.misses ?? 0,
        hints: st.hints ?? 0,
        done: st.done ?? 0,
        keep: (st.seen ?? 3) < 10,
        ...(st.hand == null ? {} : handFields(lab, st, now)),
      };
    });
  });
  return db;
}

/** Raised hand for a seeded student: { hand: seconds ago, handAt: 'first' | 'last' (section/step it was raised on), handCount }. */
function handFields(lab, st, now) {
  const section = st.handAt === 'last' ? lab.sections.at(-1) : lab.sections[0];
  const step = st.handAt === 'last' ? section.steps.at(-1) : section.steps[0];
  return { helpRaised: true, helpCount: st.handCount ?? 1, helpSince: now - st.hand * 1000, helpSectionId: section.id, helpStepId: step.id, helpChangedAt: now - st.hand * 1000 };
}

/* Seeded "online" students keep a fresh lastSeenAt so presence dots don't flip offline mid-test. */
export const installKeepAlive = (context) =>
  context.addInitScript((key) => {
    setInterval(() => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const db = JSON.parse(raw);
        let changed = false;
        for (const p of Object.values(db.participants || {})) {
          if (p.keep) {
            p.lastSeenAt = Date.now() - 2000;
            changed = true;
          }
        }
        if (changed) localStorage.setItem(key, JSON.stringify(db));
      } catch {}
    }, 1000);
  }, DB_KEY);

export const ROSTER_12 = [
  { nick: '민지', done: 0, seen: 2 },
  { nick: '준호', done: 2, seen: 3 },
  { nick: '서연', done: 4, seen: 2 },
  { nick: '도윤', done: 6, misses: 3, hints: 2, seen: 4 },
  { nick: '하은', done: 9, seen: 3 },
  { nick: '지후', done: 9, misses: 1, seen: 95 },
  { nick: '유나', done: 7, seen: 5 },
  { nick: '시우', done: 9, seen: 6 },
  { nick: '아린', done: 5, misses: 6, hints: 1, seen: 2 },
  { nick: '현우', done: 3, seen: 40 },
  { nick: '소율', done: 17, seen: 3 },
  { nick: 'Ethan', done: 1, seen: 4 },
];

export const seedDb = (page, db) => page.evaluate(([key, value]) => localStorage.setItem(key, value), [DB_KEY, JSON.stringify(db)]);
export const readDb = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}'), DB_KEY);

/** Polls an async predicate (Node side) so assertions don't race the mock API's artificial latency. */
export async function until(predicate, { timeout = 8000, interval = 100, message = 'until() timed out' } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > end) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
export const mutateDb = (page, fn) =>
  page.evaluate(
    ([key, source]) => {
      const db = JSON.parse(localStorage.getItem(key) || '{}');
      new Function('db', source)(db);
      localStorage.setItem(key, JSON.stringify(db));
    },
    [DB_KEY, `(${fn.toString()})(db)`],
  );

export async function adminLogin(page, key = 'demo') {
  await page.getByLabel('강사 키').fill(key);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
}

/** One browser + static server for a test file. newPage() gives an isolated context (own localStorage = own mock DB). */
export async function startE2E({ classMode = true } = {}) {
  const site = await startSite({ classMode });
  const browser = await launchBrowser();
  const contexts = [];
  return {
    base: site.base,
    async newPage({ viewport = { width: 1280, height: 900 }, fixture = true, colorScheme = 'light', challenges, storageState } = {}) {
      // storageState = what survives a browser restart (cookies + localStorage; never sessionStorage)
      const context = await browser.newContext({ viewport, colorScheme, ...(storageState ? { storageState } : {}) });
      contexts.push(context);
      if (fixture) await useFixtureLabs(context, challenges === undefined ? undefined : { challenges });
      await installKeepAlive(context);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      return { context, page, errors: watchErrors(page) };
    },
    async close() {
      await Promise.all(contexts.map((c) => c.close().catch(() => {})));
      await browser.close();
      site.close();
    },
  };
}

/** Opens /admin/ in a fresh context, optionally seeds the mock DB first, logs in and lands on `path`. */
export async function openAdmin(env, { db, path = '', viewport } = {}) {
  const ctx = await env.newPage({ viewport });
  const { page } = ctx;
  await page.goto(`${env.base}/admin/`);
  if (db) {
    await seedDb(page, db);
    await page.reload();
  }
  await adminLogin(page);
  await page.locator('#session').waitFor();
  if (path) await page.goto(`${env.base}/admin/${path}`);
  return ctx;
}

/* ───────── accounts / challenges (mock mode) ───────── */

/** Signs in through the mock auth (email only) — same call the login page makes. Needs a page on the site origin. */
export const signIn = (page, email = 'minji@example.com') =>
  page.evaluate(async (e) => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: e }), email);

/**
 * Seeds a user straight into the mock DB: completed = [challenge ids with points], progress = { id: doneActions }, best = { game challenge id: rounds right }.
 * Goes through mock-api's own helpers (same Web Lock as the handlers). The page must already be on the site origin.
 */
export const seedUser = (page, { email = 'minji@example.com', nickname, completed = [], progress = {}, best = {}, anchor }) =>
  page.evaluate(
    async (spec) => {
      const m = await import('/assets/js/shared/mock-api.js');
      for (const id of spec.completed) await m.completeChallenge({ email: spec.email, challengeId: id, nickname: spec.nickname });
      for (const [id, done] of Object.entries(spec.progress)) await m.setChallengeProgress({ email: spec.email, challengeId: id, done, nickname: spec.nickname });
      for (const [id, rounds] of Object.entries(spec.best)) await m.setChallengeBest({ email: spec.email, challengeId: id, rounds, nickname: spec.nickname });
      if (!spec.completed.length && !Object.keys(spec.progress).length && !Object.keys(spec.best).length && spec.anchor) await m.setChallengeProgress({ email: spec.email, challengeId: spec.anchor, done: 0, nickname: spec.nickname });
    },
    { email, nickname, completed, progress, best, anchor },
  );

/** The first-login nickname prompt is a modal; tests that are not about it switch it off for this tab session. */
export const skipNicknamePrompt = (context) => context.addInitScript(() => sessionStorage.setItem('hl.ch.nickAsked', '1'));

/** Mock config for tests: the too_fast floor off (clicks happen in milliseconds) and no artificial latency. The class screens stay at the shipped default (hidden) unless `features` says otherwise. */
export const fastMockConfig = (context, extra = {}) =>
  context.route('**/assets/js/shared/config.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: `window.HL_CONFIG = ${JSON.stringify({ apiBase: '', timeoutMs: 10000, pollMs: 2000, mockAdminKey: 'demo', mockLatencyMs: 0, mockChallengeMinSecondsPerAction: 0, features: { classMode: false }, ...extra })};` }),
  );