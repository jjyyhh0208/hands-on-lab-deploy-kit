import { demoReportData } from '../../assets/js/shared/mock-report-seed.js';
import { userIdFor } from '../../assets/js/shared/mock-api.js';
import { adminLogin, seedDb } from './helpers.mjs';
import { challengeLab, challengeManifest, CH_ACTIONS } from './admin-challenges.helpers.mjs';

/* Fixtures for the instructor report tests: a manifest with click-through, game and exam challenges and a mock DB made by the report demo generator (invented people). */

export const REPORT_TITLES = ['첫 프롬프트 보내기', '파일 올려 요약 받기', '엑셀 피벗 테이블 만들기'];
export const GAME_TITLE = '블록 러너 퀴즈';
export const EXAM_TITLE = 'Copilot 활용 시험';
export const LONG_TITLE = '2026년 하반기 신규 입사자 온보딩을 위한 Copilot 업무 자동화 종합 실습 챌린지 (아주 긴 이름)';

/** The click-through challenges are spread over the three hub sections that have such challenges; the game and the exam are the quiz section. */
const CLICK_CATEGORIES = ['copilot-cowork', 'code-runtime', 'studio-agent365'];

export function reportManifest({ titles = REPORT_TITLES, categories = true } = {}) {
  const base = challengeManifest({ count: 0 });
  const at = (lab, category) => (categories && category ? { ...lab, category } : lab);
  const click = titles.map((title, i) => at(challengeLab(i + 1, { title }), CLICK_CATEGORIES[i % CLICK_CATEGORIES.length]));
  const game = at({ ...challengeLab(titles.length + 1, { title: GAME_TITLE, points: 100 }), id: 'ch-game', game: { rounds: CH_ACTIONS, minSecondsPerRound: 1 } }, 'quiz');
  const exam = at({ ...challengeLab(titles.length + 2, { title: EXAM_TITLE, points: 100 }), id: 'ch-exam', game: { kind: 'exam', rounds: CH_ACTIONS } }, 'quiz');
  return { ...base, labs: [...base.labs, ...click, game, exam] };
}

/** The labs list the demo generator needs, from a manifest made by reportManifest. */
export const demoLabs = (manifest) =>
  manifest.labs
    .filter((lab) => lab.kind === 'challenge')
    .map((lab) => ({ id: lab.id, kind: lab.game?.kind === 'exam' ? 'exam' : lab.game ? 'game' : 'click', points: lab.points, total: lab.totals.actions, version: lab.version }));

/** A mock DB (hl.mock.db.v1) with a two-day event: `users` invented people, their runs, scores, prizes and activity events (`events: false` = none). */
export function reportDb({ manifest = reportManifest(), users = 40, now = Date.now(), events = true, power = 0 } = {}) {
  const data = demoReportData({ labs: demoLabs(manifest), idFor: userIdFor, base: now, users, power });
  return {
    classes: {},
    participants: {},
    sessions: {},
    users: data.users,
    challengeProgress: data.challengeProgress,
    pointLedger: data.pointLedger,
    challengeConfig: {},
    userPrizes: data.userPrizes,
    userActivity: events ? data.activity : [],
  };
}

export const emptyReportDb = () => ({ classes: {}, participants: {}, sessions: {}, users: {}, challengeProgress: {}, pointLedger: {}, challengeConfig: {}, userPrizes: {}, userActivity: [] });

/** Opens /admin/?view=report in a fresh context with the manifest and the seeded mock DB. */
export async function openReport(env, { manifest = reportManifest(), db = reportDb({ manifest }), path = '?view=report', wait = '.rp', viewport, colorScheme } = {}) {
  const ctx = await env.newPage({ viewport, colorScheme });
  const { context, page } = ctx;
  await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) }));
  await page.goto(`${env.base}/admin/`);
  await seedDb(page, db);
  await page.reload();
  await adminLogin(page);
  await page.locator('#session').waitFor();
  await page.goto(`${env.base}/admin/${path}`);
  await page.locator(wait).waitFor();
  return ctx;
}

/** Waits until the report has arrived (no skeleton, the tiles are filled). */
export const reportReady = (page) => page.locator('.rp-tile').first().waitFor();

/** What GET /api/admin/report answers right now (mock API), for the same period as the screen. */
export const fetchReport = (page, query = {}) =>
  page.evaluate(async (q) => {
    const { api } = await import('/assets/js/shared/api-client.js');
    return api.admin.report(q);
  }, query);
