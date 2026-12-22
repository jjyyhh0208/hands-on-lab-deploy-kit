// Contract smoke test: drives the mock API through api-client.js in a real browser. Usage: npm run smoke
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib.mjs';
import { startServer } from './serve.mjs';

async function launch() {
  for (const options of [{ channel: 'msedge' }, { channel: 'chrome' }, {}]) {
    try {
      return await chromium.launch(options);
    } catch {}
  }
  throw new Error('브라우저를 실행할 수 없어요. `npx playwright install chromium` 을 실행해 보세요.');
}

const server = await startServer(0);
const browser = await launch();
const page = await (await browser.newContext()).newPage();
page.on('pageerror', (e) => console.error('pageerror:', e.message));
await page.goto(`http://localhost:${server.address().port}/index.html`);

const failures = await page.evaluate(async () => {
  const { api, ApiError } = await import('/assets/js/shared/api-client.js');
  window.HL_CONFIG.mockLatencyMs = 0;
  const bad = [];
  const check = (name, ok, extra) => ok || bad.push(`${name}${extra ? ` → ${JSON.stringify(extra)}` : ''}`);
  const codeOf = async (fn) => {
    try {
      await fn();
      return null;
    } catch (e) {
      return e instanceof ApiError ? { code: e.code, status: e.status, data: e.data } : String(e);
    }
  };

  (await api.devtools()).reset();
  const LAB = '_example';
  const step = (sectionId, stepId, actionIndex, event = 'action') => ({ sectionId, stepId, actionIndex, event });

  check('wrong key', (await codeOf(() => api.admin.login('nope')))?.code === 'invalid_key');
  check('admin route needs token', (await codeOf(() => api.admin.listClasses()))?.status === 401);
  await api.admin.login('demo');

  const { class: cls } = await api.admin.createClass({ title: '스모크 클래스', labId: LAB });
  check('class defaults closed', cls.enrollmentOpen === false && Object.values(cls.gates).every((g) => g === false), cls);
  check('unknown lab rejected', (await codeOf(() => api.admin.createClass({ title: 'x', labId: 'nope' })))?.code === 'bad_request');
  check('open list empty while closed', (await api.classes.listOpen()).classes.length === 0);
  check('join while closed', (await codeOf(() => api.classes.join(cls.id, '민지')))?.code === 'enrollment_closed');

  await api.admin.updateClass(cls.id, { enrollmentOpen: true });
  check('open list has class', (await api.classes.listOpen()).classes[0]?.id === cls.id);

  const joined = await api.classes.join(cls.id, '민지');
  check('join → waiting_gate (gates closed)', joined.participant.status === 'waiting_gate', joined.participant.status);
  check('dup nickname', (await codeOf(() => api.classes.join(cls.id, ' 민지 ')))?.code === 'nickname_taken');

  await api.admin.updateClass(cls.id, { gates: { '1-1': true } });
  let snap = await api.me.get();
  check('gate open → not_started', snap.participant.status === 'not_started', snap.participant.status);
  check('cursor is first action', snap.participant.cursor?.stepId === '1-1-01' && snap.participant.cursor.actionIndex === 0);

  const skip = await codeOf(() => api.me.progress(step('1-1', '1-1-02', 0)));
  check('skip → cursor_mismatch', skip?.code === 'cursor_mismatch' && skip.status === 409 && skip.data.expected?.stepId === '1-1-01', skip);

  snap = await api.me.progress(step('1-1', '1-1-01', 0));
  check('action → working', snap.participant.status === 'working' && snap.participant.progress.doneActions === 1, snap.participant.status);
  snap = await api.me.progress(step('1-1', '1-1-02', 0, 'miss'));
  snap = await api.me.progress(step('1-1', '1-1-02', 0, 'hint'));
  check('miss/hint counted', snap.participant.metrics.misses === 1 && snap.participant.metrics.hints === 1);
  check('miss on wrong cursor → 409', (await codeOf(() => api.me.progress(step('1-1', '1-1-03', 0, 'miss'))))?.code === 'cursor_mismatch');

  await api.admin.updateClass(cls.id, { gates: { '1-1': false } });
  check('closed gate → 403', (await codeOf(() => api.me.progress(step('1-1', '1-1-02', 0))))?.code === 'gate_closed');
  check('closed gate → waiting_gate', (await api.me.get()).participant.status === 'waiting_gate');
  await api.admin.updateClass(cls.id, { gates: { '1-1': true } });

  await api.me.progress(step('1-1', '1-1-02', 0));
  await api.me.progress(step('1-1', '1-1-02', 1));
  check('sectionComplete too early', (await codeOf(() => api.me.progress({ sectionId: '1-1', event: 'sectionComplete' })))?.code === 'section_incomplete');
  snap = await api.me.progress(step('1-1', '1-1-03', 0));
  check('section 1-1 completed', snap.participant.metrics.completedSections.join() === '1-1', snap.participant.metrics);
  check('next gate closed → waiting_gate', snap.participant.status === 'waiting_gate', snap.participant.status);
  snap = await api.me.progress({ sectionId: '1-1', event: 'sectionComplete' });
  check('sectionComplete idempotent', snap.participant.metrics.completedSections.length === 1);

  await api.admin.updateClass(cls.id, { gates: { '1-2': true } });
  check('next gate open → ready', (await api.me.get()).participant.status === 'ready');
  check('unknown gate rejected', (await codeOf(() => api.admin.updateClass(cls.id, { gates: { nope: true } })))?.code === 'bad_request');

  const roster = await api.admin.getClass(cls.id);
  check('roster shape', roster.roster.length === 1 && roster.roster[0].metrics.lastSeenAt && roster.class.statusCounts.ready === 1, roster.class.statusCounts);

  for (const [stepId, idx] of [['1-2-01', 0], ['1-2-01', 1], ['1-2-02', 0], ['1-2-02', 1]]) snap = await api.me.progress(step('1-2', stepId, idx));
  check('all done → finished', snap.participant.status === 'finished' && snap.participant.cursor === null && snap.participant.progress.percent === 100, snap.participant.status);
  const extra = await codeOf(() => api.me.progress(step('1-2', '1-2-02', 1)));
  check('after finish → cursor_mismatch(expected null)', extra?.code === 'cursor_mismatch' && extra.data.expected === null, extra);

  snap = await api.me.restart();
  check('restart resets', snap.participant.progress.doneActions === 0 && snap.participant.metrics.misses === 0);

  // raise hand (docs/api-contract.md POST /api/me/help, .../help/resolve)
  const pid = snap.participant.id;
  check('help default', snap.participant.help?.raised === false && snap.participant.help.count === 0 && !('since' in snap.participant.help), snap.participant.help);
  let help = (await api.me.help(true)).help;
  check('help raise', help.raised && help.count === 1 && help.since && help.sectionId === '1-1' && help.stepId === '1-1-01' && !help.lastResolvedAt, help);
  check('help idempotent', (await api.me.help(true)).help.count === 1);
  const limited = await codeOf(() => api.me.help(false));
  check('help rate limit', limited?.status === 429 && limited.code === 'rate_limited' && limited.data.retryAfterSec >= 1, limited);
  check('help bad body', (await codeOf(() => api.me.help('yes')))?.code === 'bad_request');
  check('class helpCount', (await api.admin.getClass(cls.id)).class.helpCount === 1);
  check('progress keeps hand', (await api.me.progress(step('1-1', '1-1-01', 0))).participant.help.raised === true);
  const resolved = (await api.admin.resolveHelp(cls.id, pid)).participant.help;
  check('resolve lowers the hand', resolved.raised === false && resolved.count === 1 && resolved.lastResolvedAt && !resolved.since, resolved);
  check('resolve is idempotent', (await api.admin.resolveHelp(cls.id, pid)).participant.help.lastResolvedAt === resolved.lastResolvedAt);
  check('resolve unknown participant', (await codeOf(() => api.admin.resolveHelp(cls.id, 'p_nope')))?.code === 'not_found');
  window.HL_CONFIG.mockHelpMinIntervalMs = 0;
  await api.me.help(true);
  help = (await api.me.help(false)).help;
  check('self cancel keeps count and lastResolvedAt', !help.raised && help.count === 2 && help.lastResolvedAt === resolved.lastResolvedAt, help);
  await api.me.help(true);
  check('admin reset clears help', (await api.admin.resetParticipant(cls.id, pid)).participant.help.count === 0);
  await api.me.help(true);
  check('student restart lowers the hand, keeps count', (await api.me.restart()).participant.help.raised === false && (await api.me.get()).participant.help.count === 1);
  await api.me.help(true);

  await api.admin.updateClass(cls.id, { archived: true });
  check('archived closes enrollment', (await api.classes.listOpen()).classes.length === 0);
  check('archived blocks progress', (await codeOf(() => api.me.progress(step('1-1', '1-1-01', 0))))?.code === 'class_archived');
  check('archived blocks help', (await codeOf(() => api.me.help(false)))?.code === 'class_archived');
  check('archived list', (await api.admin.listClasses({ archived: true })).classes.length === 1);

  await api.admin.removeParticipant(cls.id, snap.participant.id);
  check('removed participant → 401', (await codeOf(() => api.me.get()))?.status === 401);
  return bad;
});

/* ───────── accounts · points · challenges (docs/api-contract.md "계정 · 챌린지 · 포인트") ───────── */
/* The test manifest = the real index WITHOUT its published challenges (these checks are written for exactly two: ch-ok and a second, pricier copy) + the ch-ok fixture.
   The real challenges are exercised by tests/e2e/accounts-real.test.mjs (structure + a strict run through the real handlers). */
const ext = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'labs-ext', 'index.json'), 'utf8'));
const chOk = ext.labs.find((lab) => lab.id === 'ch-ok');
const accountsManifest = {
  schemaVersion: 1,
  labs: [...JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8')).labs.filter((lab) => lab.kind !== 'challenge'), chOk, { ...chOk, id: 'ch-two', title: '두 번째 챌린지', order: 2, points: 80, tags: [] }],
};
const accountsContext = await browser.newContext();
await accountsContext.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(accountsManifest) }));
const accountsPage = await accountsContext.newPage();
accountsPage.on('pageerror', (e) => console.error('pageerror:', e.message));
await accountsPage.goto(`http://localhost:${server.address().port}/index.html`);

failures.push(
  ...(await accountsPage.evaluate(async () => {
    const { api, ApiError } = await import('/assets/js/shared/api-client.js');
    const { auth, safeReturnTo } = await import('/assets/js/shared/auth.js');
    const mock = await api.devtools();
    window.HL_CONFIG.mockLatencyMs = 0;
    window.HL_CONFIG.mockChallengeMinSecondsPerAction = 0;
    const bad = [];
    const check = (name, ok, extra) => ok || bad.push(`${name}${extra ? ` → ${JSON.stringify(extra)}` : ''}`);
    const codeOf = async (fn) => {
      try {
        await fn();
        return null;
      } catch (e) {
        return e instanceof ApiError ? { code: e.code, status: e.status, data: e.data } : String(e);
      }
    };
    const raw = (path, token, method = 'GET', body = null) => mock.handle({ method, path, token, body });
    const step = (stepId, actionIndex, event = 'action') => ({ stepId, actionIndex, event });
    const FLOW = [['1-1-01', 0], ['1-1-02', 0], ['1-1-02', 1], ['1-1-03', 0], ['1-1-04', 0]];
    const runAll = async (id) => {
      let last;
      for (const [s, i] of FLOW) last = await api.challenges.progress(id, step(s, i));
      return last;
    };

    mock.reset();
    const events = [];
    window.addEventListener('hl:unauthorized', (e) => events.push(e.detail.role));

    /* signed out */
    const anon = await codeOf(() => api.challenges.list());
    check('signed out → 401 + hl:unauthorized(user)', anon?.status === 401 && anon.code === 'unauthorized' && events.at(-1) === 'user', { anon, events });
    check('signed out account → 401', (await codeOf(() => api.account.get()))?.status === 401);

    /* sign-in (mock) + JIT account */
    const badEmail = await auth.signIn({ email: 'nope' }).then(() => null, (e) => e.code);
    check('bad email rejected', badEmail === 'invalid_email', badEmail);
    await auth.signIn({ email: ' Smoke.User@Example.com ' });
    check('mock account', auth.getAccount()?.email === 'smoke.user@example.com' && auth.getAccount().id === mock.userIdFor('SMOKE.USER@example.com'), auth.getAccount());
    let acc = await api.account.get();
    check('JIT account', acc.user.email === 'smoke.user@example.com' && acc.user.nickname === null && acc.points.total === 0 && /^[0-9a-f-]{36}$/.test(acc.user.id) && acc.user.createdAt && acc.serverTime, acc);
    const userId = acc.user.id;
    const created = acc.user.createdAt;

    /* nickname rules */
    acc = await api.account.update({ nickname: '  민지   Kim ' });
    check('nickname normalised', acc.user.nickname === '민지 Kim', acc.user);
    check('nickname 20 ok / 21 rejected', (await api.account.update({ nickname: '가'.repeat(20) })).user.nickname.length === 20 && (await codeOf(() => api.account.update({ nickname: '가'.repeat(21) })))?.code === 'bad_request');
    check('nickname < > rejected', (await codeOf(() => api.account.update({ nickname: '<b>' })))?.code === 'bad_request');
    check('nickname control char rejected', (await codeOf(() => api.account.update({ nickname: 'a\u200Bb' })))?.code === 'bad_request');
    check('empty nickname rejected', (await codeOf(() => api.account.update({ nickname: '   ' })))?.code === 'bad_request');
    check('other fields rejected', (await raw('/api/account', mock.userTokenFor('smoke.user@example.com').token, 'PATCH', { nickname: 'ok', email: 'x@y.z' })).body?.code === 'bad_request');
    await api.account.update({ nickname: '스모크' });
    const takenBy = await raw('/api/account', mock.userTokenFor('other.user@example.com').token, 'PATCH', { nickname: ' 스모크 ' });
    check('nickname is unique across users (409 nickname_taken), own name again is fine', takenBy.status === 409 && takenBy.body?.code === 'nickname_taken' && (await api.account.update({ nickname: '스모크' })).user.nickname === '스모크', takenBy);
    /* list */
    let list = await api.challenges.list();
    check('list shape', list.challenges.length === 2 && list.challenges[0].id === 'ch-ok' && list.challenges[1].id === 'ch-two' && list.points.total === 0 && list.serverTime, list.challenges.map((c) => c.id));
    const ok0 = list.challenges[0];
    check('item fields', ok0.points === 50 && ok0.totalActions === 5 && ok0.estMinutes === 10 && Array.isArray(ok0.tags) && typeof ok0.summary === 'string' && ok0.order === 1 && ok0.category === 'copilot-cowork', ok0);
    check('initial state', ok0.state.status === 'not_started' && ok0.state.doneActions === 0 && ok0.state.completed === false && ok0.state.pointsAwarded === 0 && ok0.state.runFinished === false, ok0.state);
    check('missing tags → []', list.challenges[1].tags.length === 0);

    /* anti-skip + validation */
    check('unknown challenge', (await codeOf(() => api.challenges.get('nope')))?.status === 404);
    check('class lab is not a challenge', (await codeOf(() => api.challenges.get('_example')))?.status === 404);
    let snap = await api.challenges.get('ch-ok');
    check('snapshot', snap.challenge.id === 'ch-ok' && snap.cursor?.stepId === '1-1-01' && snap.cursor.sectionId === '1-1' && snap.points.total === 0, snap);
    const skip = await codeOf(() => api.challenges.progress('ch-ok', step('1-1-02', 0)));
    check('skip → 409 cursor_mismatch (+expected, +snapshot.challenge)', skip?.status === 409 && skip.code === 'cursor_mismatch' && skip.data.expected?.stepId === '1-1-01' && skip.data.snapshot?.challenge?.id === 'ch-ok', skip);
    check('sectionComplete → 400', (await codeOf(() => api.challenges.progress('ch-ok', { ...step('1-1-01', 0), event: 'sectionComplete' })))?.code === 'bad_request');
    check('wrong sectionId → 400', (await codeOf(() => api.challenges.progress('ch-ok', { ...step('1-1-01', 0), sectionId: '9-9' })))?.code === 'bad_request');
    check('sectionId optional but accepted', (await api.challenges.progress('ch-ok', { ...step('1-1-01', 0, 'miss'), sectionId: '1-1' })).challenge.state.status === 'not_started');
    snap = await api.challenges.progress('ch-ok', step('1-1-01', 0, 'hint'));
    snap = await api.challenges.progress('ch-ok', step('1-1-01', 0));
    check('action → in_progress 20%', snap.challenge.state.status === 'in_progress' && snap.challenge.state.percent === 20 && snap.cursor.stepId === '1-1-02' && !snap.completion, snap.challenge.state);

    /* completion: points once */
    for (const [s, i] of FLOW.slice(1, 4)) snap = await api.challenges.progress('ch-ok', step(s, i));
    check('not completed before the last action', !snap.completion && snap.challenge.state.doneActions === 4 && snap.cursor.stepId === '1-1-04');
    snap = await api.challenges.progress('ch-ok', step('1-1-04', 0));
    check('completion awarded', snap.completion?.completed && snap.completion.firstTime && snap.completion.awarded && snap.completion.pointsAwarded === 50 && snap.completion.totalPoints === 50 && !('reason' in snap.completion), snap.completion);
    check('completed state', snap.challenge.state.status === 'completed' && snap.challenge.state.completed && snap.challenge.state.pointsAwarded === 50 && snap.challenge.state.runFinished && snap.challenge.state.completedAt && snap.cursor === null && snap.points.total === 50, snap.challenge.state);
    const again = await codeOf(() => api.challenges.progress('ch-ok', step('1-1-04', 0)));
    check('resend of last action → 409 expected null + completed snapshot', again?.code === 'cursor_mismatch' && again.data.expected === null && again.data.snapshot.challenge.state.completed === true, again);
    check('hub shows completed', (await api.challenges.list()).challenges[0].state.status === 'completed' && (await api.account.get()).points.challengesCompleted === 1);

    /* restart keeps the completion; redo pays nothing */
    snap = await api.challenges.restart('ch-ok');
    check('restart: run 0, completion kept', snap.challenge.state.status === 'completed' && snap.challenge.state.doneActions === 0 && snap.challenge.state.completed && snap.cursor.stepId === '1-1-01' && snap.points.total === 50, snap.challenge.state);
    check('restart idempotent', (await api.challenges.restart('ch-ok')).challenge.state.doneActions === 0 && (await api.challenges.restart('ch-two')).challenge.state.status === 'not_started');
    snap = await runAll('ch-ok');
    check('redo → already_completed', snap.completion?.reason === 'already_completed' && snap.completion.awarded === false && snap.completion.pointsAwarded === 0 && snap.completion.firstTime === false && snap.completion.totalPoints === 50, snap.completion);

    /* too_fast: the floor is 0.8 s × (actions − 1); no ledger row, restart to try again */
    window.HL_CONFIG.mockChallengeMinSecondsPerAction = 0.8;
    snap = await runAll('ch-two');
    check('too_fast', snap.completion?.reason === 'too_fast' && snap.completion.awarded === false && snap.completion.totalPoints === 50 && snap.challenge.state.status === 'in_progress' && snap.challenge.state.runFinished === true && snap.challenge.state.completed === false, snap);
    check('too_fast leaves no ledger row', (await api.account.get()).points.total === 50);
    check('too_fast run is over → 409', (await codeOf(() => api.challenges.progress('ch-two', step('1-1-04', 0))))?.data?.expected === null);
    snap = await api.challenges.restart('ch-two');
    check('restart after too_fast', snap.challenge.state.doneActions === 0 && snap.challenge.state.status === 'not_started');
    window.HL_CONFIG.mockChallengeMinSecondsPerAction = 0;

    /* two tabs finishing at once: one payment */
    for (const [s, i] of FLOW.slice(0, 4)) await api.challenges.progress('ch-two', step(s, i));
    const race = await Promise.all([api.challenges.progress('ch-two', step('1-1-04', 0)), api.challenges.progress('ch-two', step('1-1-04', 0))].map((p) => p.then((v) => ({ ok: v }), (e) => ({ err: e.code }))));
    check('simultaneous last action pays once', race.filter((r) => r.ok?.completion?.awarded).length === 1 && race.filter((r) => r.err === 'cursor_mismatch').length === 1, race);
    check('total after both', (await api.account.get()).points.total === 130);

    /* roles */
    const userToken = mock.userTokenFor('smoke.user@example.com').token;
    check('user token on /api/admin → 403', (await raw('/api/admin/users', userToken)).status === 403);
    check('user token on /api/me → 403', (await raw('/api/me', userToken)).status === 403);
    check('expired user token → 401 token_expired', (await raw('/api/account', mock.userTokenFor('a@b.co', { ttlMs: -5000 }).token)).body.code === 'token_expired');
    await api.admin.login('demo');
    const adminToken = JSON.parse(sessionStorage.getItem('hl.admin.token')).token;
    const wrong = await raw('/api/account', adminToken);
    check('admin token on /api/account → 403 forbidden', wrong.status === 403 && wrong.body.code === 'forbidden', wrong);

    /* admin */
    const stats = await api.admin.challengeStats();
    const sOk = stats.challenges.find((c) => c.id === 'ch-ok');
    check('stats shape', stats.users.total === 1 && stats.users.activeLast7d === 1 && stats.challenges.length === 2 && sOk.started === 1 && sOk.completed === 1 && sOk.completionRate === 1 && sOk.published === true && sOk.points === 50, stats);
    check('stats buckets', stats.pointsDistribution.buckets.length === 6 && stats.pointsDistribution.buckets.reduce((a, b) => a + b.users, 0) === 1 && stats.pointsDistribution.buckets[3].users === 1 && stats.pointsDistribution.totalPointsAwarded === 130 && stats.pointsDistribution.buckets[5].max === null, stats.pointsDistribution);
    check('stats duration null or int', sOk.avgSeconds === null || Number.isInteger(sOk.avgSeconds));

    await mock.seedChallengeDemo({ users: 6 });
    const all = await api.admin.listUsers();
    check('users list', all.users.length === 7 && all.matched === 7 && all.nextCursor === null && all.users[0].email, all.matched);
    const page1 = await api.admin.listUsers({ limit: 4, sort: 'points' });
    const page2 = await api.admin.listUsers({ limit: 4, sort: 'points', cursor: page1.nextCursor });
    check('paging + points sort', page1.users.length === 4 && page1.nextCursor && page2.users.length === 3 && page2.nextCursor === null && page1.users[0].totalPoints >= page1.users[3].totalPoints && page1.users[3].totalPoints >= page2.users[0].totalPoints, [page1.users.map((u) => u.totalPoints), page2.users.map((u) => u.totalPoints)]);
    check('search email/nickname (case-insensitive)', (await api.admin.listUsers({ query: 'MINJI' })).matched === 1 && (await api.admin.listUsers({ query: 'SMOKE' })).matched === 1 && (await api.admin.listUsers({ query: '준호' })).matched === 1 && (await api.admin.listUsers({ query: 'zzz-none' })).matched === 0);
    check('email sort ascending', (await api.admin.listUsers({ sort: 'email' })).users.map((u) => u.email).join() === [...all.users.map((u) => u.email)].sort((a, b) => a.localeCompare(b)).join());
    check('list: bad sort/limit/cursor → 400', (await codeOf(() => api.admin.listUsers({ sort: 'nope' })))?.code === 'bad_request' && (await codeOf(() => api.admin.listUsers({ limit: 0 })))?.code === 'bad_request' && (await codeOf(() => api.admin.listUsers({ limit: 101 })))?.code === 'bad_request' && (await codeOf(() => api.admin.listUsers({ cursor: '!!' })))?.code === 'bad_request');
    check('alias surface', api.admin.users.list === api.admin.listUsers && api.admin.challenges.stats === api.admin.challengeStats && api.account.patch === api.account.update && api.account.remove === undefined && api.account.delete === undefined);

    let detail = await api.admin.getUser(userId);
    const dOk = detail.challenges.find((c) => c.id === 'ch-ok');
    check('user detail', detail.user.email === 'smoke.user@example.com' && detail.points.total === 130 && detail.points.challengesCompleted === 2 && detail.challenges.length === 2 && dOk.state.completed && dOk.title && dOk.published === true && Number.isInteger(dOk.durationSec) && dOk.startedAt, detail);
    check('detail unknown user → 404', (await codeOf(() => api.admin.getUser('00000000-0000-4000-8000-000000000000')))?.status === 404);
    detail = await api.admin.resetUserChallenge(userId, 'ch-ok');
    check('reset keeps points', detail.points.total === 130 && detail.challenges.find((c) => c.id === 'ch-ok').state.completed === true);
    detail = await api.admin.resetUserChallenge(userId, 'ch-ok', { revokePoints: true });
    const rOk = detail.challenges.find((c) => c.id === 'ch-ok');
    check('revokePoints removes the ledger row', detail.points.total === 80 && rOk.state.completed === false && rOk.state.status === 'not_started' && detail.points.challengesCompleted === 1, detail.points);
    check('reset unknown challenge/user → 404', (await codeOf(() => api.admin.resetUserChallenge(userId, 'nope')))?.status === 404 && (await codeOf(() => api.admin.resetUserChallenge('00000000-0000-4000-8000-000000000000', 'ch-ok')))?.status === 404);
    check('reset bad body → 400', (await raw(`/api/admin/users/${userId}/challenges/ch-ok/reset`, adminToken, 'POST', { revokePoints: 'yes' })).status === 400);
    snap = await runAll('ch-ok');
    check('points can be earned again after revoke', snap.completion?.awarded === true && snap.completion.totalPoints === 130, snap.completion);

    const toggled = await api.admin.setChallengePublished('ch-two', false);
    check('publish toggle', toggled.challenge.published === false && toggled.challenge.id === 'ch-two' && toggled.challenge.points === 80, toggled);
    check('hidden: list excludes, get → 404, points kept', (await api.challenges.list()).challenges.length === 1 && (await codeOf(() => api.challenges.get('ch-two')))?.status === 404 && (await api.account.get()).points.total === 130);
    check('hidden challenge still in admin stats/detail', (await api.admin.challengeStats()).challenges.find((c) => c.id === 'ch-two').published === false && (await api.admin.getUser(userId)).challenges.some((c) => c.id === 'ch-two'));
    check('publish bad body / unknown → 400/404', (await codeOf(() => api.admin.setChallengePublished('ch-two', 'no')))?.code === 'bad_request' && (await codeOf(() => api.admin.setChallengePublished('_example', true)))?.status === 404);
    await api.admin.setChallengePublished('ch-two', true);

    check('class creation rejects challenges', (await codeOf(() => api.admin.createClass({ title: 'x', labId: 'ch-ok' })))?.code === 'bad_request');

    /* prize hand-out (docs/api-contract.md "GET·PATCH /api/admin/users/{id}/prize") */
    const NOTE = 'smoke memo 010-0000-0000';
    const blank = { received: false, receivedAt: null, note: '', updatedAt: null };
    check('prize default: list, detail and GET', JSON.stringify((await api.admin.getUserPrize(userId)).prize) === JSON.stringify(blank) && JSON.stringify((await api.admin.getUser(userId)).prize) === JSON.stringify(blank) && (await api.admin.listUsers()).users.every((u) => JSON.stringify(u.prize) === JSON.stringify(blank)));
    let prized = (await api.admin.saveUserPrize(userId, { received: true })).prize;
    check('prize check stamps receivedAt', prized.received === true && Date.parse(prized.receivedAt) > 0 && prized.note === '', prized);
    const firstAt = prized.receivedAt;
    prized = (await api.admin.saveUserPrize(userId, { note: NOTE })).prize;
    check('prize memo merges, keeps the check and the first time', prized.received === true && prized.receivedAt === firstAt && prized.note === NOTE, prized);
    check('prize shows in list, detail and filter counts', (await api.admin.getUser(userId)).prize.note === NOTE && (await api.admin.listUsers()).users.find((u) => u.id === userId).prize.received === true && (await api.admin.listUsers()).prizeCounts.received === 1 && (await api.admin.listUsers({ prize: 'received' })).matched === 1 && (await api.admin.listUsers({ prize: 'pending' })).matched === 6 && (await api.admin.listUsers({ prize: 'pending' })).prizeCounts.pending === 6);
    check('prize filter rejects other values', (await codeOf(() => api.admin.listUsers({ prize: 'both' })))?.code === 'bad_request');
    prized = (await api.admin.saveUserPrize(userId, { received: false })).prize;
    check('prize uncheck clears the time, keeps the memo', prized.received === false && prized.receivedAt === null && prized.note === NOTE, prized);
    const badPrize = [{}, { received: 'yes' }, { note: 5 }, { note: 'x'.repeat(501) }, { note: 'a\u0000b' }, { received: true, extra: 1 }];
    let prizeBad = true;
    for (const body of badPrize) {
      const res = await raw(`/api/admin/users/${userId}/prize`, adminToken, 'PATCH', body);
      if (res.status !== 400 || JSON.stringify(res.body).includes('xxxxx')) prizeBad = false;
    }
    check('prize bad bodies → 400 (the memo is never echoed)', prizeBad);
    check('prize unknown user → 404, no token → 401, user token → 403', (await codeOf(() => api.admin.saveUserPrize('00000000-0000-4000-8000-000000000000', { received: true })))?.status === 404 && (await raw(`/api/admin/users/${userId}/prize`, null, 'PATCH', { received: true })).status === 401 && (await raw(`/api/admin/users/${userId}/prize`, userToken, 'GET')).status === 403);
    const learner = JSON.stringify([await api.account.get(), await api.challenges.list()]);
    check('prize never reaches the student API', !/prize|receivedAt|smoke memo/.test(learner));

    /* report (docs/api-contract.md "GET /api/admin/report"): anonymous counts that agree with the stats and the user list */
    const report = await api.admin.report();
    const statsNow = await api.admin.challengeStats();
    const listNow = await api.admin.listUsers();
    check('report shape', report.version === 1 && report.timezone === 'Asia/Seoul' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(report.generatedAtKst) && report.timeline.buckets.length > 0 && report.distributions.points.length === 6 && Array.isArray(report.questions) && report.events.available === true && report.events.count === mock.activityLog().length, Object.keys(report));
    check('report agrees with stats, user list and prizes', report.totals.users === statsNow.users.total && report.totals.pointsAwarded === statsNow.pointsDistribution.totalPointsAwarded && report.totals.completions === statsNow.challenges.reduce((sum, c) => sum + c.completed, 0) && report.totals.prizesReceived === listNow.prizeCounts.received && report.totals.prizesPending === listNow.prizeCounts.pending, report.totals);
    const dumpedUsers = Object.values(mock.dump().users);
    const reportText = JSON.stringify(report);
    check('report is anonymous (no e-mail, nickname or user id)', !/@/.test(reportText) && dumpedUsers.every((u) => !reportText.includes(u.id) && !(u.nickname && reportText.includes(u.nickname))), reportText.slice(0, 200));
    check('report period: window, bad dates → 400, token rules', (await api.admin.report({ from: '2020-01-01', to: '2020-01-02' })).totals.users === 0 && (await codeOf(() => api.admin.report({ from: '2026-12-16', to: '2026-12-15' })))?.code === 'bad_request' && (await codeOf(() => api.admin.report({ from: 'x' })))?.code === 'bad_request' && (await raw('/api/admin/report', null)).status === 401 && (await raw('/api/admin/report', userToken)).status === 403);

    /* activity log (api/src/activity.ts): login, run_start and complete lines only for click-through challenges, none per action; never in a learner response */
    const mine = mock.activityLog().filter((l) => l.userId === userId);
    const kinds = (type) => mine.filter((l) => l.type === type);
    check('activity: only login / run_start / complete, a few lines', mine.length > 0 && mine.length < 20 && mine.every((l) => ['login', 'run_start', 'complete'].includes(l.type)), mine.map((l) => l.type));
    check('activity: one login, run_start per run, complete per grant (sum = points granted)', kinds('login').length === 1 && kinds('run_start').length >= 4 && kinds('complete').reduce((sum, l) => sum + l.value, 0) === 50 + 80 + 50, mine.map((l) => [l.type, l.challengeId, l.value]));
    check('activity: shape, Korean-date day, ISO time, no e-mail', mine.every((l) => Object.keys(l).sort().join() === 'at,challengeId,correct,day,id,qid,result,seconds,type,userId,value' && /^\d{4}-\d{2}-\d{2}$/.test(l.day) && l.id.startsWith(l.at) && !JSON.stringify(l).includes('@')), mine[0]);
    check('activity never reaches the student API', !/useractivity|run_start|game_end/.test(learner));

    /* delete: a learner cannot delete their own account (403, nothing written); only the admin deletes */
    const blocked = await raw('/api/account', userToken, 'DELETE');
    check('DELETE /api/account → 403 account_delete_disabled', blocked.status === 403 && blocked.body?.code === 'account_delete_disabled' && blocked.body.error === '계정 삭제는 운영자가 도와드려요.', blocked);
    check('self delete keeps the user, points, prize row and activity lines', Object.keys(mock.dump().users).includes(userId) && (await api.account.get()).points.total === 130 && userId in (mock.dump().userPrizes ?? {}) && mock.activityLog().some((l) => l.userId === userId));
    check('admin delete removes the user and the prize row', (await api.admin.removeUser(userId)) === null && !Object.keys(mock.dump().users).includes(userId) && !(userId in (mock.dump().userPrizes ?? {})));
    check('admin delete removes the activity lines too', mock.activityLog().every((l) => l.userId !== userId));
    check('deleted user gone for admin', (await codeOf(() => api.admin.getUser(userId)))?.status === 404);
    acc = await api.account.get();
    check('sign-in again → empty new account', acc.user.id === userId && acc.user.nickname === null && acc.points.total === 0 && acc.user.createdAt >= created, acc);
    check('admin delete user', (await api.admin.removeUser(userId)) === null && (await codeOf(() => api.admin.removeUser(userId)))?.status === 404);

    /* sign out / disabled */
    await auth.signOut();
    check('signed out again → 401', (await codeOf(() => api.account.get()))?.status === 401 && auth.getAccount() === null);
    await auth.signIn({ email: 'smoke.user@example.com' });
    window.HL_CONFIG.mockAccounts = 'off';
    const off = await codeOf(() => api.account.get());
    check('accounts off → 404 accounts_disabled', off?.status === 404 && off.code === 'accounts_disabled' && off.data !== undefined, off);
    check('accounts off also covers admin endpoints', (await codeOf(() => api.admin.challengeStats()))?.code === 'accounts_disabled');
    window.HL_CONFIG.mockAccounts = undefined;

    /* return-to allow-list */
    const root = location.origin + '/';
    check('safeReturnTo accepts site paths', safeReturnTo('challenges/') === 'challenges/' && safeReturnTo('/lab/?challenge=ch-ok') === 'lab/?challenge=ch-ok' && safeReturnTo(root + 'challenges/#x') === 'challenges/#x');
    check('safeReturnTo rejects the rest', ['https://evil.example/', '//evil.example', 'javascript:alert(1)', '\\\\evil', 'login/', '/login/?next=x', ''].every((v) => safeReturnTo(v) === null));
    return bad;
  })),
);

await browser.close();
server.close();

if (failures.length) {
  console.error(`✖ smoke: ${failures.length}건 실패`);
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log('✔ smoke: mock API 계약 통과');
