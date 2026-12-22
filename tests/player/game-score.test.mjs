/*
 * Best-score wording of a game challenge (assets/player/game-score.js): pure functions, so the result strip and the game's own end cards say the same.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { bestOf, bestRoundsOf, bestSummary } from '../../assets/player/game-score.js';

const run = (over) => bestSummary({ before: 0, after: 0, reached: 0, total: 15, points: 150, ...over });

test('a better attempt: the best score goes up and the gain is told; a full score for the first time is "만점"', () => {
  assert.deepEqual(run({ before: 30, after: 90, reached: 9 }), { kind: 'improved', gain: 60, text: '최고 점수가 올랐어요 · 30점 → 90점 (+60점)' });
  assert.deepEqual(run({ before: 0, after: 30, reached: 3 }), { kind: 'improved', gain: 30, text: '최고 점수가 올랐어요 · 0점 → 30점 (+30점)' });
  assert.deepEqual(run({ before: 90, after: 150, reached: 15 }), { kind: 'full', gain: 60, text: '만점이에요! 최고 점수 150점 달성 (+60점)' });
});

test('no better attempt: the best score stays and the page says so — never "no points", never a lower number', () => {
  assert.deepEqual(run({ before: 90, after: 90, reached: 4 }), { kind: 'same', gain: 0, text: '이번 4/15문제 · 최고 점수 90점은 그대로예요 · 더 높이면 올라가요' });
  assert.deepEqual(run({ before: 0, after: 0, reached: 0 }), { kind: 'none', gain: 0, text: '이번 0/15문제 · 한 문제만 맞혀도 점수가 쌓여요' });
  assert.deepEqual(run({ before: 150, after: 150, reached: 15 }), { kind: 'max', gain: 0, text: '최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요' });
  assert.equal(run({ before: 150, after: 150, reached: 2 }).kind, 'max');
  // a server answer that is lower than the start (it cannot happen, but the text must never show a loss)
  assert.equal(run({ before: 90, after: 60, reached: 4 }).gain, 0);
});

test('an attempt the server did not credit because it was too fast', () => {
  assert.deepEqual(run({ before: 30, after: 30, reached: 15, tooFast: true }), { kind: 'tooFast', gain: 0, text: '너무 빨라서 이번 도전은 점수로 인정되지 않았어요 · 최고 점수 30점' });
});

test('bestOf reads the best points of a snapshot (state.bestPoints, else the points of the challenge)', () => {
  assert.equal(bestOf({ challenge: { state: { bestPoints: 45, pointsAwarded: 45 } } }), 45);
  assert.equal(bestOf({ challenge: { state: { pointsAwarded: 150 } } }), 150);
  assert.equal(bestOf({ challenge: { state: {} } }), 0);
});

test('bestRoundsOf: the best number of right rounds the server holds, a whole number from 0 to the number of rounds — 0 when there is none', () => {
  const snap = (bestRounds) => ({ challenge: { state: { bestRounds } } });
  assert.equal(bestRoundsOf(snap(9), 15), 9);
  assert.equal(bestRoundsOf(snap(15), 15), 15);
  assert.equal(bestRoundsOf(snap(0), 15), 0);
  assert.equal(bestRoundsOf(snap(99), 15), 15, 'never more than the rounds');
  assert.equal(bestRoundsOf(snap(4.9), 15), 4, 'a whole number');
  for (const bad of [undefined, null, '', 'x', -3, Number.NaN, Infinity]) assert.equal(bestRoundsOf(snap(bad), 15), 0, String(bad));
  assert.equal(bestRoundsOf({ challenge: { state: {} } }, 15), 0);
  assert.equal(bestRoundsOf({}, 15), 0);
  assert.equal(bestRoundsOf(null, 15), 0);
  assert.equal(bestRoundsOf(snap(7)), 7, 'without a number of rounds only the whole-number rule applies');
});
