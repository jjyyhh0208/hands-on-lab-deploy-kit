import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authLinks, safeReturnTo } from '../../assets/js/shared/auth.js';
import { userIdFor, userTokenFor } from '../../assets/js/shared/mock-api.js';
import { classLabs, isChallenge } from '../../assets/js/shared/registry.js';
import { compareChallenges, displayName, mergeChallenges, pointsSummary, sectionsOf, shortEmail, staticChallenges, stateView } from '../../challenges/model.js';

const lab = (id, extra = {}) => ({ id, title: id, status: 'published', totals: { actions: 6, estMinutes: 10 }, ...extra });
const challenge = (id, extra = {}) => lab(id, { kind: 'challenge', points: 50, order: 1, ...extra });
const item = (id, state, extra = {}) => ({ id, title: id, points: 50, order: 1, totalActions: 6, tags: [], state, ...extra });
const state = (over = {}) => ({ status: 'not_started', doneActions: 0, percent: 0, completed: false, pointsAwarded: 0, runFinished: false, ...over });

test('class screens never see challenges (entry.kind ?? "lab")', () => {
  const labs = [lab('a'), challenge('ch-a'), lab('b', { kind: 'lab' }), lab('_example', { status: 'example' })];
  assert.deepEqual(classLabs(labs).map((l) => l.id), ['a', 'b', '_example']);
  assert.equal(isChallenge(labs[1]), true);
  assert.equal(isChallenge(labs[0]), false);
  assert.deepEqual(classLabs(undefined), []);
});

test('signed-out hub lists published challenges ordered by order (missing → last) then id', () => {
  const labs = [challenge('ch-z', { order: 2 }), challenge('ch-b', { order: undefined }), challenge('ch-a', { order: undefined }), challenge('ch-1', { order: 1 }), challenge('ch-draft', { status: 'draft' }), lab('plain')];
  const list = staticChallenges(labs);
  assert.deepEqual(list.map((c) => c.id), ['ch-1', 'ch-z', 'ch-a', 'ch-b']);
  assert.equal(list[0].estMinutes, 10);
  assert.equal(list[0].totalActions, 6);
  assert.equal(list[0].state, null);
  assert.ok(compareChallenges({ id: 'a', order: 1 }, { id: 'b', order: 2 }) < 0);
});

test('signed-in list comes from the API; thumbnails and gaps are filled from the manifest', () => {
  const labs = [challenge('ch-a', { thumbnail: 'labs/ch-a/shots/home.png', summary: '요약', category: 'quiz' })];
  const merged = mergeChallenges([item('ch-b', state(), { order: 2 }), item('ch-a', state(), { order: 1 })], labs);
  assert.deepEqual(merged.map((c) => c.id), ['ch-a', 'ch-b']);
  assert.equal(merged[0].thumbnail, 'labs/ch-a/shots/home.png');
  assert.equal(merged[1].thumbnail, null);
  // the category comes from the manifest when the server answer has none, and the server answer wins when it has one
  assert.equal(merged[0].category, 'quiz');
  assert.equal(merged[1].category, undefined);
  assert.equal(mergeChallenges([item('ch-a', state(), { category: 'code-runtime' })], labs)[0].category, 'code-runtime');
});

test('hub sections: fixed category order, cards by order inside, "완료 n / 전체 m" counts, empty sections hidden, unknown/missing category → 기타 last', () => {
  const mk = (id, order, category, completed = false) => item(id, state({ completed }), { order, ...(category ? { category } : {}) });
  const items = [
    mk('q-1', 20, 'quiz', true),
    mk('s-1', 5, 'studio-agent365'),
    mk('w-2', 4, 'copilot-cowork'),
    mk('w-1', 1, 'copilot-cowork', true),
    mk('no-cat', 2),
    mk('odd', 3, 'something-new'),
    mk('w-3', 4, 'copilot-cowork'),
  ];
  const sections = sectionsOf(items);
  assert.deepEqual(sections.map((s) => s.id), ['copilot-cowork', 'studio-agent365', 'quiz', 'other']);
  assert.deepEqual(sections.map((s) => s.label), ['코파일럿 · 코워크', 'Copilot Studio · Agent 365', '퀴즈', '기타']);
  // order first, then id inside a section (w-2 and w-3 share order 4)
  assert.deepEqual(sections[0].items.map((c) => c.id), ['w-1', 'w-2', 'w-3']);
  assert.deepEqual(sections[3].items.map((c) => c.id), ['no-cat', 'odd']);
  assert.deepEqual(sections.map((s) => [s.completed, s.total]), [[1, 3], [0, 1], [1, 1], [0, 2]]);
  // signed out: no state, so nothing counts as completed
  assert.deepEqual(sectionsOf(items.map((i) => ({ ...i, state: null }))).map((s) => s.completed), [0, 0, 0, 0]);
  assert.deepEqual(sectionsOf([]), []);
  assert.deepEqual(sectionsOf(undefined), []);
});

test('the signed-out list keeps the category of every manifest entry', () => {
  const labs = [challenge('ch-a', { category: 'code-runtime' }), challenge('ch-b')];
  assert.deepEqual(staticChallenges(labs).map((c) => c.category), ['code-runtime', undefined]);
});

test('card state: not started / in progress / completed / replaying / too fast / signed out', () => {
  assert.deepEqual([stateView(item('a', null)).kind, stateView(item('a', null)).action], ['locked', 'start']);
  assert.deepEqual([stateView(item('a', state())).kind, stateView(item('a', state())).action], ['not_started', 'start']);

  const mid = stateView(item('a', state({ status: 'in_progress', doneActions: 3, percent: 50 })));
  assert.deepEqual([mid.kind, mid.action, mid.percent, mid.done, mid.total], ['in_progress', 'resume', 50, 3, 6]);

  // just finished for the first time: the run is over, so playing again needs a restart first
  const finished = stateView(item('a', state({ status: 'completed', completed: true, doneActions: 6, percent: 100, pointsAwarded: 50, runFinished: true })));
  assert.deepEqual([finished.kind, finished.action, finished.points], ['completed', 'restart-start', 50]);

  // completed, then restarted: a fresh run (green card stays)
  const fresh = stateView(item('a', state({ status: 'completed', completed: true, pointsAwarded: 50 })));
  assert.deepEqual([fresh.kind, fresh.action, fresh.replaying], ['completed', 'start', false]);

  const replay = stateView(item('a', state({ status: 'completed', completed: true, doneActions: 2, percent: 33, pointsAwarded: 50 })));
  assert.deepEqual([replay.kind, replay.action, replay.replaying], ['completed', 'resume', true]);

  // too_fast: the run ended but nothing was paid → offer another try
  const retry = stateView(item('a', state({ status: 'in_progress', doneActions: 6, percent: 100, runFinished: true })));
  assert.deepEqual([retry.kind, retry.action], ['retry', 'restart-start']);
});

test('my-points summary counts completed challenges and what is still up for grabs', () => {
  const items = [item('a', state({ completed: true }), { points: 50 }), item('b', state(), { points: 80 }), item('c', state({ doneActions: 2 }), { points: 20 })];
  assert.deepEqual(pointsSummary(items, 120), { total: 120, completed: 1, count: 3, remainingPoints: 100, percent: 33 });
  assert.equal(pointsSummary([], 0).percent, 0);
});

test('game card: best score instead of "completed once" — partial is in progress, only a full score is completed, the action is always "play"', () => {
  const game = (over) => item('g', state({ bestRounds: 0, bestPoints: 0, ...over }), { game: true, points: 150, totalActions: 15 });
  const none = stateView(game({}));
  assert.deepEqual([none.kind, none.action, none.bestPoints], ['not_started', 'start', 0]);
  // a run is going on, no score yet
  assert.equal(stateView(game({ status: 'in_progress', doneActions: 2 })).kind, 'in_progress');
  // a partial best score: in progress with the best numbers, the finished run needs no "restart" (the game resets it itself)
  const partial = stateView(game({ status: 'in_progress', bestRounds: 9, bestPoints: 90, pointsAwarded: 90, percent: 60, doneActions: 15, runFinished: true }));
  assert.deepEqual([partial.kind, partial.action, partial.bestRounds, partial.bestPoints, partial.percent, partial.points], ['in_progress', 'start', 9, 90, 60, 90]);
  // a full score is completed; replaying it never says "no points" and never needs a reset
  const full = stateView(game({ status: 'completed', completed: true, bestRounds: 15, bestPoints: 150, pointsAwarded: 150, percent: 100, doneActions: 15, runFinished: true }));
  assert.deepEqual([full.kind, full.action, full.bestPoints], ['completed', 'start', 150]);
  // the same state on a normal challenge keeps the old meaning
  assert.equal(stateView(item('n', state({ status: 'in_progress', doneActions: 6, percent: 100, runFinished: true }), { totalActions: 6 })).kind, 'retry');
});

test('what is left to earn counts the open part of a game challenge only', () => {
  const items = [
    item('g', state({ status: 'in_progress', bestRounds: 9, bestPoints: 90, pointsAwarded: 90 }), { game: true, points: 150 }),
    item('b', state(), { points: 80 }),
    item('c', state({ status: 'completed', completed: true, bestPoints: 150 }), { game: true, points: 150 }),
  ];
  assert.deepEqual(pointsSummary(items, 240), { total: 240, completed: 1, count: 3, remainingPoints: 60 + 80, percent: 33 });
});

test('email is shortened without losing the domain; names fall back sensibly', () => {
  assert.equal(shortEmail('a@b.co'), 'a@b.co');
  const short = shortEmail('minji.longaddress.for.layout@example.com', 24);
  assert.ok(short.length <= 24 && short.endsWith('@example.com') && short.includes('…'), short);
  assert.ok(shortEmail('x'.repeat(40), 12).length <= 12);
  assert.equal(shortEmail(null), '');
  assert.equal(displayName({ nickname: '민지', email: 'a@b.co' }), '민지');
  assert.equal(displayName({ nickname: null, email: 'minji@example.com' }), 'minji');
  assert.equal(displayName(null), '내 계정');
});

test('returnTo allow-list: only paths inside this site, never the login page', () => {
  for (const root of ['http://localhost:8091/', 'https://example.github.io/hands-on-lab/']) {
    const ok = (value) => safeReturnTo(value, { root });
    assert.equal(ok('challenges/'), 'challenges/');
    assert.equal(ok('lab/?challenge=ch-ok'), 'lab/?challenge=ch-ok');
    assert.equal(ok(`${root}lab/?challenge=ch-ok#x`), 'lab/?challenge=ch-ok#x');
    assert.equal(ok(new URL('challenges/', root).pathname), 'challenges/');
    for (const bad of ['https://evil.example/', '//evil.example/x', 'javascript:alert(1)', 'data:text/html,x', '\\\\evil', '/\\evil', 'login/', 'login', `${root}login/?next=x`, '', '  ', null, undefined, 42, 'x'.repeat(700)]) {
      assert.equal(ok(bad), null, `should reject ${JSON.stringify(bad)}`);
    }
  }
  // a sub-path site cannot be escaped with ..
  assert.equal(safeReturnTo('../other/', { root: 'https://example.github.io/hands-on-lab/' }), null);
  assert.equal(safeReturnTo('/other/', { root: 'https://example.github.io/hands-on-lab/' }), null);
});

test('login links keep the trailing slash and only carry safe targets', () => {
  assert.match(authLinks.login(null), /\/login\/$/);
  assert.match(authLinks.login('challenges/'), /\/login\/$/); // the default target is implied
  assert.match(authLinks.login('lab/?challenge=ch-ok'), /\/login\/\?next=lab%2F%3Fchallenge%3Dch-ok$/);
  assert.match(authLinks.login('https://evil.example/', { reason: 'expired' }), /\/login\/\?reason=expired$/);
});

test('mock identity: same email → same GUID-shaped id; token carries sub/email/exp like a 3-part JWT', () => {
  assert.equal(userIdFor(' Minji@Example.com '), userIdFor('minji@example.com'));
  assert.notEqual(userIdFor('a@example.com'), userIdFor('b@example.com'));
  assert.match(userIdFor('minji@example.com'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  const { token, userId, email } = userTokenFor('Minji@Example.com', { now: Date.parse('2026-11-25T00:00:00Z'), ttlMs: 3600_000 });
  assert.equal(token.split('.').length, 3);
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  assert.deepEqual([claims.sub, claims.email, claims.exp], [userId, email, Date.parse('2026-11-25T01:00:00Z') / 1000]);
});
