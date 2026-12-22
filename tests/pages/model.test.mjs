import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ONLINE_WINDOW_MS, isHandUp, isOnline, isStuck, matchesFilter, matchesQuery, sectionStats, sortRoster, summarize, waitedLabel } from '../../admin/model.js';
import { formatRemaining, toneFor } from '../../admin/session.js';
import { nicknameSuggestions, normalizeNickname, validateNickname } from '../../join/validate.js';

const NOW = Date.parse('2026-11-23T05:00:00.000Z');
const seen = (secAgo) => new Date(NOW - secAgo * 1000).toISOString();

const person = (id, nickname, { status = 'working', done = 0, total = 10, misses = 0, hints = 0, secAgo = 2, cursorSection = '1-1', sections = {} } = {}) => ({
  id,
  nickname,
  status,
  joinedAt: new Date(NOW - 60000 + Number(id.slice(1)) * 1000).toISOString(),
  cursor: status === 'finished' ? null : { sectionId: cursorSection, stepId: `${cursorSection}-01`, actionIndex: 0 },
  progress: { doneActions: done, totalActions: total, percent: Math.round((done / total) * 100), sections },
  metrics: { misses, hints, lastSeenAt: seen(secAgo) },
});

test('online means seen within 10 seconds of server time', () => {
  assert.equal(ONLINE_WINDOW_MS, 10_000);
  assert.equal(isOnline(person('p1', 'a', { secAgo: 10 }), new Date(NOW).toISOString()), true);
  assert.equal(isOnline(person('p1', 'a', { secAgo: 11 }), new Date(NOW).toISOString()), false);
});

test('stuck needs many misses, hints, or a combined score — and never applies to finished students', () => {
  assert.equal(isStuck(person('p1', 'a', { misses: 1, hints: 1 })), false);
  assert.equal(isStuck(person('p1', 'a', { misses: 5 })), true);
  assert.equal(isStuck(person('p1', 'a', { hints: 3 })), true);
  assert.equal(isStuck(person('p1', 'a', { misses: 3, hints: 2 })), true);
  assert.equal(isStuck(person('p1', 'a', { status: 'finished', misses: 9, hints: 9 })), false);
});

test('summary counts and roster filters agree', () => {
  const roster = [
    person('p1', '가', { status: 'not_started' }),
    person('p2', '나', { status: 'working', misses: 6 }),
    person('p3', '다', { status: 'waiting_gate', secAgo: 60 }),
    person('p4', '라', { status: 'ready' }),
    person('p5', '마', { status: 'finished', done: 10 }),
  ];
  const server = new Date(NOW).toISOString();
  const sum = summarize(roster, server);
  assert.deepEqual(sum, { joined: 5, working: 3, waiting: 1, finished: 1, stuck: 1, hands: 0, online: 4, offline: 1 });
  for (const [filter, expected] of [['all', 5], ['working', 3], ['waiting', 1], ['finished', 1], ['stuck', 1], ['hand', 0], ['offline', 1]]) {
    assert.equal(roster.filter((p) => matchesFilter(p, filter, server)).length, expected, filter);
  }
});

test('a raised hand is a student request: own filter and count, first in every sort (longest wait first), with a waiting time label', () => {
  const hand = (p, secAgo) => ({ ...p, help: { raised: true, since: new Date(NOW - secAgo * 1000).toISOString(), count: 1 } });
  const roster = [person('p1', '가', { done: 9 }), hand(person('p2', '나', { done: 1 }), 30), hand(person('p3', '다', { done: 5 }), 400), person('p4', '라', { misses: 6 })];
  const server = new Date(NOW).toISOString();
  assert.equal(isHandUp(roster[1]), true);
  assert.equal(isHandUp(roster[0]), false);
  assert.equal(isHandUp({ ...roster[0], help: { raised: false, count: 2 } }), false);
  assert.equal(summarize(roster, server).hands, 2);
  assert.equal(summarize(roster, server).stuck, 1, '손들기는 자동 "도움 필요"와 따로 세요');
  assert.deepEqual(roster.filter((p) => matchesFilter(p, 'hand', server)).map((p) => p.id), ['p2', 'p3']);
  for (const sort of [{ key: 'joined', dir: 'asc' }, { key: 'name', dir: 'desc' }, { key: 'progress', dir: 'desc' }]) {
    assert.deepEqual(sortRoster(roster, sort).slice(0, 2).map((p) => p.id), ['p3', 'p2'], `${sort.key}: 오래 기다린 순으로 맨 위`);
  }
  assert.deepEqual([5, 30, 61, 400, 4000].map((sec) => waitedLabel(hand(person('p9', 'z'), sec), server)), ['방금', '30초째', '1분째', '6분째', '1시간째']);
});

test('search ignores case, width and surrounding spaces', () => {
  assert.equal(matchesQuery({ nickname: 'Ethan' }, '  eTH '), true);
  assert.equal(matchesQuery({ nickname: 'ＥＴＨＡＮ' }, 'ethan'), true);
  assert.equal(matchesQuery({ nickname: '민지' }, '서'), false);
  assert.equal(matchesQuery({ nickname: '민지' }, ''), true);
});

test('sorting is stable and respects direction', () => {
  const roster = [person('p1', '다', { done: 5 }), person('p2', '가', { done: 9 }), person('p3', '나', { done: 5 })];
  assert.deepEqual(sortRoster(roster, { key: 'joined', dir: 'asc' }).map((p) => p.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(sortRoster(roster, { key: 'name', dir: 'asc' }).map((p) => p.nickname), ['가', '나', '다']);
  assert.deepEqual(sortRoster(roster, { key: 'progress', dir: 'desc' }).map((p) => p.id), ['p2', 'p1', 'p3']);
});

test('gate stats count completed/waiting and nudge only when the previous section is done by everyone', () => {
  const cls = { sections: [{ id: '1-1', title: 'A' }, { id: '1-2', title: 'B' }, { id: '1-3', title: 'C' }], gates: { '1-1': true, '1-2': false, '1-3': false } };
  const done1 = { '1-1': { completed: true } };
  const roster = [
    person('p1', 'a', { status: 'waiting_gate', cursorSection: '1-2', sections: done1 }),
    person('p2', 'b', { status: 'waiting_gate', cursorSection: '1-2', sections: done1 }),
  ];
  let stats = sectionStats(cls, roster);
  assert.equal(stats[0].allDone, true);
  assert.equal(stats[1].waiting, 2);
  assert.equal(stats[1].nudge, true);
  assert.equal(stats[2].nudge, false);

  roster.push(person('p3', 'c', { status: 'working', cursorSection: '1-1' }));
  stats = sectionStats(cls, roster);
  assert.equal(stats[0].allDone, false);
  assert.equal(stats[1].nudge, false);
  assert.equal(stats[0].active, 1);
});

test('nickname rules match the API contract', () => {
  assert.equal(normalizeNickname('  민지   님 '), '민지 님');
  assert.equal(validateNickname('').error.code, 'empty');
  assert.equal(validateNickname('   ').error.code, 'empty');
  assert.equal(validateNickname('가'.repeat(20)).error, null);
  assert.equal(validateNickname('가'.repeat(21)).error.code, 'too_long');
  assert.equal(validateNickname('😀'.repeat(20)).error, null);
  assert.equal(validateNickname('a\u0007b').error.code, 'control');
  assert.deepEqual(nicknameSuggestions('민지'), ['민지2', '민지3']);
  assert.ok(nicknameSuggestions('가'.repeat(20)).every((s) => [...s].length <= 20));
});

test('session countdown wording and tone', () => {
  assert.equal(formatRemaining(7 * 3600e3 + 52 * 60e3), '로그인 7시간 52분 남음');
  assert.equal(formatRemaining(12 * 60e3 + 5e3), '로그인 12분 남음');
  assert.equal(formatRemaining(20e3), '로그인 1분 미만 남음');
  assert.equal(toneFor(40 * 60e3), '');
  assert.equal(toneFor(20 * 60e3), 'warn');
  assert.equal(toneFor(3 * 60e3), 'danger');
});
