import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MODE_KEY, classSearchOf, modeForKey, readStoredMode, resolveMode, searchForMode, writeStoredMode } from '../../admin/mode.js';
import {
  PAGE_SIZE,
  appendPage,
  bucketLabel,
  canReset,
  debounce,
  deletePhrase,
  distributionRows,
  errorView,
  formatSeconds,
  initialOfUser,
  labelOf,
  mergeFirstPage,
  orderChallenges,
  phraseMatches,
  rateOf,
  sectionsOf,
  stateView,
  summarize,
} from '../../admin/challenge-model.js';
import { createPrizeStore, keepNewerPrizes, keepPinned, normalizeNote, prizeErrorText, prizeOf, receivedClock } from '../../admin/challenge-prize.js';

test('deep links force class mode; ?mode= beats the remembered mode; class is the default', () => {
  assert.deepEqual(resolveMode('?class=c_1', 'challenge'), { mode: 'class', source: 'deeplink' });
  assert.deepEqual(resolveMode('?lab=copilot-superapp&mode=challenge', 'challenge'), { mode: 'class', source: 'deeplink' });
  assert.deepEqual(resolveMode('?mode=challenge', 'class'), { mode: 'challenge', source: 'url' });
  assert.deepEqual(resolveMode('?mode=class', 'challenge'), { mode: 'class', source: 'url' });
  assert.deepEqual(resolveMode('', 'challenge'), { mode: 'challenge', source: 'stored' });
  assert.deepEqual(resolveMode('?mode=nope', null), { mode: 'class', source: 'stored' });
  assert.deepEqual(resolveMode('?class=', 'challenge'), { mode: 'challenge', source: 'stored' }, 'an empty ?class= is not a deep link');
});

test('switching back to class mode returns to the class view that was open', () => {
  assert.equal(classSearchOf('?class=c_9&mode=challenge'), '?class=c_9');
  assert.equal(classSearchOf('?lab=azure-foundry'), '?lab=azure-foundry');
  assert.equal(classSearchOf('?mode=class'), '');
  assert.equal(searchForMode('challenge', '?class=c_9'), '?mode=challenge');
  assert.equal(searchForMode('class', '?class=c_9'), '?class=c_9');
  assert.equal(searchForMode('class', ''), '?mode=class');
});

test('the segmented control moves with arrows, wraps, and Home/End jump to the ends', () => {
  assert.equal(modeForKey('ArrowRight', 'class'), 'challenge');
  assert.equal(modeForKey('ArrowRight', 'challenge'), 'class');
  assert.equal(modeForKey('ArrowLeft', 'class'), 'challenge');
  assert.equal(modeForKey('Home', 'challenge'), 'class');
  assert.equal(modeForKey('End', 'class'), 'challenge');
  assert.equal(modeForKey('Enter', 'class'), null);
});

test('the remembered mode survives only valid values and unusable storage', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readStoredMode(storage), null);
  writeStoredMode('challenge', storage);
  assert.equal(store.get(MODE_KEY), 'challenge');
  assert.equal(readStoredMode(storage), 'challenge');
  store.set(MODE_KEY, 'garbage');
  assert.equal(readStoredMode(storage), null);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.equal(readStoredMode(broken), null);
  assert.doesNotThrow(() => writeStoredMode('class', broken));
});

test('durations read like Korean speech and never claim precision they do not have', () => {
  assert.equal(formatSeconds(45), '45초');
  assert.equal(formatSeconds(90), '약 2분');
  assert.equal(formatSeconds(742), '약 12분');
  assert.equal(formatSeconds(3570), '약 1시간', 'rounds up into the hour instead of "60분"');
  assert.equal(formatSeconds(5400), '약 1시간 30분');
  assert.equal(formatSeconds(7200), '약 2시간');
  assert.equal(formatSeconds(null), null);
  assert.equal(formatSeconds(-3), null);
});

test('completion rate uses the server value, else derives it from the counts', () => {
  assert.equal(rateOf({ completionRate: 0.775, started: 40, completed: 31 }), 78);
  assert.equal(rateOf({ started: 40, completed: 31 }), 78);
  assert.equal(rateOf({ started: 0, completed: 0 }), 0);
  assert.equal(rateOf({ completionRate: 1.4 }), 100);
});

test('tiles only show numbers the API provides', () => {
  const stats = {
    users: { total: 128, activeLast7d: 41 },
    challenges: [{ completed: 31 }, { completed: 9 }, {}],
    pointsDistribution: { totalPointsAwarded: 5400, buckets: [] },
  };
  assert.deepEqual(summarize(stats), { users: 128, active: 41, completions: 40, points: 5400 });
  assert.deepEqual(summarize(null), { users: 0, active: 0, completions: 0, points: 0 });
});

test('the points distribution has a text label, a share and a bar width relative to the biggest bucket', () => {
  const buckets = [
    { label: '0', min: 0, max: 0, users: 20 },
    { label: '1-49', min: 1, max: 49, users: 18 },
    { label: '50-99', min: 50, max: 99, users: 40 },
    { label: '500+', min: 500, max: null, users: 0 },
  ];
  const rows = distributionRows({ buckets }, 78);
  assert.deepEqual(rows.map((r) => r.label), ['0점', '1–49점', '50–99점', '500점 이상']);
  assert.deepEqual(rows.map((r) => r.users), [20, 18, 40, 0]);
  assert.deepEqual(rows.map((r) => r.width), [50, 45, 100, 0]);
  assert.equal(rows[2].share, 51);
  assert.equal(bucketLabel({ label: 'x' }), 'x');
});

test('challenge cards follow the manifest order, unknown ones keep the server order at the end', () => {
  const labMap = new Map([['b', { order: 1 }], ['a', { order: 2 }]]);
  const list = [{ id: 'z' }, { id: 'a' }, { id: 'b' }, { id: 'y' }];
  assert.deepEqual(orderChallenges(list, labMap).map((c) => c.id), ['b', 'a', 'z', 'y']);
});

test('instructor cards are split by category: fixed section order, manifest order inside, no/unknown category → 기타 at the end, empty sections left out', () => {
  const labMap = new Map([
    ['q1', { order: 9, category: 'quiz' }],
    ['c2', { order: 2, category: 'copilot-cowork' }],
    ['c1', { order: 1, category: 'copilot-cowork' }],
    ['s1', { order: 4, category: 'studio-agent365' }],
    ['odd', { order: 3, category: 'not-a-category' }],
  ]);
  const list = [{ id: 'q1' }, { id: 'ghost' }, { id: 'c2' }, { id: 's1' }, { id: 'odd' }, { id: 'c1' }];
  const sections = sectionsOf(list, labMap);
  assert.deepEqual(sections.map((s) => [s.id, s.label, s.items.map((c) => c.id)]), [
    ['copilot-cowork', '코파일럿 · 코워크', ['c1', 'c2']],
    ['studio-agent365', 'Copilot Studio · Agent 365', ['s1']],
    ['quiz', '퀴즈', ['q1']],
    ['other', '기타', ['odd', 'ghost']],
  ]);
  // a stats row may carry the category itself when the lab is not in the manifest
  assert.deepEqual(sectionsOf([{ id: 'x', category: 'code-runtime' }], new Map()).map((s) => s.id), ['code-runtime']);
  assert.deepEqual(sectionsOf([], labMap), []);
});

test('user labels: nickname, else e-mail, else a neutral word; deletion needs the e-mail (else nickname, else 삭제)', () => {
  assert.equal(labelOf({ nickname: ' 민지 ', email: 'a@b.co' }), '민지');
  assert.equal(labelOf({ nickname: null, email: 'a@b.co' }), 'a@b.co');
  assert.equal(labelOf({}), '사용자');
  assert.equal(initialOfUser({ nickname: 'ethan' }), 'E');
  assert.equal(initialOfUser({ email: 'doyun@x.co' }), 'D');
  assert.equal(initialOfUser({}), '?');
  assert.equal(deletePhrase({ email: 'a@b.co', nickname: '민지' }), 'a@b.co');
  assert.equal(deletePhrase({ email: null, nickname: '민지' }), '민지');
  assert.equal(deletePhrase({}), '삭제');
  assert.equal(phraseMatches('  A@B.co ', 'a@b.co'), true);
  assert.equal(phraseMatches('a@b.c', 'a@b.co'), false);
});

test('state chips: completed is green, a finished-but-unrecognised run is called out, and reset needs something to reset', () => {
  assert.deepEqual(stateView({ status: 'completed', completed: true }), { key: 'completed', tone: 'green', label: '완료' });
  assert.equal(stateView({ status: 'in_progress', percent: 40 }).label, '진행 중 · 40%');
  assert.equal(stateView({ status: 'in_progress', runFinished: true, percent: 100 }).key, 'unrecognized');
  assert.equal(stateView({ status: 'not_started' }).label, '시작 전');
  assert.equal(canReset({ state: { status: 'not_started', doneActions: 0 }, misses: 0, hints: 0 }), false);
  assert.equal(canReset({ state: { status: 'completed', completed: true, doneActions: 0 } }), true, 'points can still be revoked');
  assert.equal(canReset({ state: { status: 'in_progress', doneActions: 2 } }), true);
  // a game challenge keeps the best score: a partial score is "최고 N점" (even when the last run ended), a full score is completed
  assert.deepEqual(stateView({ status: 'in_progress', bestPoints: 90, bestRounds: 9, runFinished: true, percent: 60 }), { key: 'best', tone: 'blue', label: '최고 90점' });
  assert.equal(stateView({ status: 'in_progress', bestPoints: 0, doneActions: 3, percent: 0 }).key, 'progress');
  assert.equal(stateView({ status: 'completed', completed: true, bestPoints: 150 }).key, 'completed');
});

test('errors: accounts off and auth unavailable get their own copy; others fall back to the message', () => {
  assert.equal(errorView({ code: 'accounts_disabled', status: 404 }).kind, 'off');
  assert.equal(errorView({ code: 'auth_unavailable', status: 503 }).kind, 'auth');
  assert.equal(errorView({ code: 'timeout' }).kind, 'network');
  const other = errorView({ code: 'server_error', message: '서버에 문제가 생겼어요.' });
  assert.equal(other.kind, 'error');
  assert.equal(other.text, '서버에 문제가 생겼어요.');
});

test('a poll refreshes the first page in place and keeps rows loaded with "더 보기"; no duplicates', () => {
  const u = (n) => ({ id: `u${n}` });
  const loaded = Array.from({ length: PAGE_SIZE + 20 }, (_, i) => u(i));
  const fresh = [u(1000), ...Array.from({ length: PAGE_SIZE - 1 }, (_, i) => u(i))];
  const merged = mergeFirstPage(loaded, fresh);
  assert.equal(merged.length, PAGE_SIZE + 20, 'u49 moved off the first page but is still loaded, so the tail keeps the rest');
  assert.deepEqual(merged.slice(0, 2).map((x) => x.id), ['u1000', 'u0']);
  assert.equal(new Set(merged.map((x) => x.id)).size, merged.length);
  assert.deepEqual(mergeFirstPage([u(1), u(2)], [u(2), u(3)]), [u(2), u(3)], 'a short list is simply replaced');
  assert.deepEqual(appendPage([u(1), u(2)], [u(2), u(3)]).map((x) => x.id), ['u1', 'u2', 'u3']);
});

test('debounce runs once with the last arguments and can be cancelled', async () => {
  const calls = [];
  const d = debounce((v) => calls.push(v), 20);
  d('a');
  d('b');
  d('c');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(calls, ['c']);
  d('x');
  d.cancel();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(calls, ['c']);
});

/* ───────── prize hand-out: the shared save queue ───────── */

const later = () => new Promise((resolve) => setTimeout(resolve, 0));
const confirmed = (over = {}) => ({ prize: { received: false, receivedAt: null, note: '', updatedAt: null, ...over } });

/** A store whose save() is answered by hand, so every interleaving can be reproduced. */
function manualStore(options = {}) {
  const sent = [];
  const changes = [];
  const saved = [];
  const store = createPrizeStore({
    save: (id, patch) => new Promise((resolve, reject) => sent.push({ id, patch, resolve, reject })),
    onChange: (id) => changes.push(id),
    onSaved: (id, prize) => saved.push([id, prize]),
    savedMs: 20,
    ...options,
  });
  return { store, sent, changes, saved };
}

test('prize: a check is shown at once, sent as a partial patch, then confirmed with the server value', async () => {
  const { store, sent, saved } = manualStore();
  assert.deepEqual(store.view('u1', undefined), { received: false, receivedAt: null, note: '', updatedAt: null, status: 'idle', error: '', dirty: false, busy: false }, 'a row without prize reads as the default');
  store.set('u1', 'received', true, undefined);
  assert.equal(store.view('u1', undefined).received, true, 'shown before the server answered');
  assert.equal(store.view('u1', undefined).status, 'saving');
  assert.deepEqual(sent.map((s) => s.patch), [{ received: true }]);
  sent[0].resolve(confirmed({ received: true, receivedAt: '2026-12-14T05:03:00.000Z' }));
  await later();
  assert.equal(store.view('u1', undefined).status, 'saved');
  assert.equal(store.view('u1', undefined).receivedAt, '2026-12-14T05:03:00.000Z');
  assert.deepEqual(saved.map(([id, p]) => [id, p.received]), [['u1', true]]);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(store.view('u1', { received: true, receivedAt: 'x' }).status, 'idle', 'the "saved" mark fades and the row value is used again');
  store.destroy();
});

test('prize: saves of one user run one at a time and the last value of each field wins', async () => {
  const { store, sent } = manualStore();
  store.set('u1', 'note', 'a', undefined);
  store.set('u1', 'note', 'ab', undefined);
  store.set('u1', 'received', true, undefined);
  assert.equal(sent.length, 1, 'only one request is in flight');
  assert.deepEqual(sent[0].patch, { note: 'a' });
  sent[0].resolve(confirmed({ note: 'a' }));
  await later();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].patch, { note: 'ab', received: true }, 'what changed meanwhile goes out together');
  assert.equal(store.view('u1', undefined).note, 'ab');
  sent[1].resolve(confirmed({ note: 'ab', received: true }));
  await later();
  assert.equal(store.view('u1', undefined).dirty, false);
  assert.equal(store.view('u1', undefined).status, 'saved');
  store.destroy();
});

test('prize: toggling back before the first save finished cancels out without a second request', async () => {
  const { store, sent } = manualStore();
  store.set('u1', 'received', true, undefined);
  store.set('u1', 'received', false, undefined);
  sent[0].resolve(confirmed({ received: true }));
  await later();
  assert.equal(sent.length, 2, 'the confirmed true has to be turned back to false on the server');
  assert.deepEqual(sent[1].patch, { received: false });
  sent[1].resolve(confirmed({ received: false }));
  await later();
  assert.equal(store.view('u1', undefined).received, false);
  store.destroy();
});

test('prize: a failed save keeps the change on screen with a reason and a retry; the memo text is never part of the message', async () => {
  const { store, sent } = manualStore();
  const SECRET = '010-1234-5678';
  store.set('u1', 'received', true, undefined);
  store.set('u1', 'note', SECRET, undefined);
  sent[0].reject(Object.assign(new Error(`bad ${SECRET}`), { status: 0, code: 'network' }));
  await later();
  const failed = store.view('u1', undefined);
  assert.equal(failed.status, 'error');
  assert.equal(failed.received, true, 'the checkbox does not silently snap back');
  assert.equal(failed.note, SECRET, 'the typed memo stays');
  assert.equal(failed.dirty, true);
  assert.match(failed.error, /연결할 수 없어요/);
  assert.equal(failed.error.includes(SECRET), false);
  assert.equal(store.pending('u1'), true);
  store.retry('u1');
  assert.equal(store.view('u1', undefined).status, 'saving');
  assert.deepEqual(sent[1].patch, { received: true, note: SECRET }, 'the retry sends everything that is still unsaved');
  sent[1].resolve(confirmed({ received: true, note: SECRET }));
  await later();
  assert.equal(store.view('u1', undefined).status, 'saved');
  assert.equal(store.pending('u1'), false);
  store.destroy();
});

test('prize: error copy for the usual failures; 400 shows the server message, nothing else is echoed', () => {
  assert.match(prizeErrorText({ status: 401 }), /^저장하지 못했어요\. 로그인/);
  assert.match(prizeErrorText({ code: 'timeout' }), /연결/);
  assert.match(prizeErrorText({ status: 404 }), /찾을 수 없어요/);
  assert.equal(prizeErrorText({ status: 400, message: '메모는 500자 이하로 입력해 주세요.' }), '저장하지 못했어요. 메모는 500자 이하로 입력해 주세요.');
  assert.equal(prizeErrorText({ status: 500, message: 'secret detail' }), '저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  assert.equal(normalizeNote('  줄1\r\n줄2  '), '줄1\n줄2');
  assert.deepEqual(prizeOf({ id: 'u1' }), { received: false, receivedAt: null, note: '', updatedAt: null }, 'a server that does not know the field');
});

test('prize: a list response requested before a save was confirmed does not undo it; other rows take the fresh value', async () => {
  const { store, sent } = manualStore();
  const startedAt = Date.now() - 1;
  store.set('u1', 'received', true, undefined);
  sent[0].resolve(confirmed({ received: true }));
  await later();
  const previous = [{ id: 'u1', prize: confirmed({ received: true }).prize }, { id: 'u2', prize: confirmed().prize }];
  const stale = [{ id: 'u1', prize: confirmed().prize }, { id: 'u2', prize: confirmed({ received: true }).prize }];
  const kept = keepNewerPrizes(stale, previous, store.touchedAt, startedAt);
  assert.equal(kept[0].prize.received, true, 'u1: what the instructor just saved wins over an older answer');
  assert.equal(kept[1].prize.received, true, 'u2: nobody touched it here, so the server value is taken');
  const after = keepNewerPrizes(stale, previous, store.touchedAt, Date.now() + 5);
  assert.equal(after[0].prize.received, false, 'a response that started after the save describes the new state');
  store.destroy();
});

test('prize: with a filter on, rows changed here stay in place until the server list is asked afresh', () => {
  const u = (n) => ({ id: `u${n}` });
  const previous = [u(1), u(2), u(3), u(4)];
  const fresh = [u(1), u(3), u(4)]; // u2 now has the other prize state
  assert.deepEqual(keepPinned(fresh, previous, new Set()), { users: fresh, ghosts: new Set() });
  const kept = keepPinned(fresh, previous, new Set(['u2']));
  assert.deepEqual(kept.users.map((x) => x.id), ['u1', 'u2', 'u3', 'u4'], 'back at its old position, so the rows under the cursor do not shift');
  assert.deepEqual([...kept.ghosts], ['u2']);
  assert.deepEqual(keepPinned([u(1), u(2), u(3)], previous, new Set(['u2'])).ghosts.size, 0, 'a pinned row the server still returns is a normal row');
});

test('prize: a time label for today and for another day', () => {
  const now = new Date(2026, 11, 14, 15, 0);
  assert.equal(receivedClock(new Date(2026, 11, 14, 9, 5), now), '09:05');
  assert.equal(receivedClock(new Date(2026, 11, 13, 23, 59), now), '12.13 23:59');
  assert.equal(receivedClock('nope', now), '');
});
