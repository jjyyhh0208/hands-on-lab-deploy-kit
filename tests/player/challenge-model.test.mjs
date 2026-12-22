/* Challenge mode, part 1 (no browser): what the completion card is built from — the server's `completion`, or the snapshot when that answer is gone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outcomeOf, statusOf } from '../../assets/player/challenge-session.js';

const state = (over = {}) => ({ status: 'in_progress', doneActions: 5, percent: 100, completed: false, pointsAwarded: 0, runFinished: true, ...over });
const snap = ({ completion, ...stateOver } = {}, total = 170) => ({
  challenge: { id: 'ch-ok', title: '합성 챌린지', points: 50, totalActions: 5, state: state(stateOver) },
  cursor: null,
  points: { total },
  serverTime: '2026-11-25T02:20:00.000Z',
  ...(completion ? { completion } : {}),
});

test('outcomeOf: the answer of the last action decides the card', () => {
  assert.deepEqual(outcomeOf(snap({ completed: true, pointsAwarded: 50, completion: { completed: true, firstTime: true, awarded: true, pointsAwarded: 50, totalPoints: 170 } })), { kind: 'first', points: 50, total: 170 });
  assert.deepEqual(outcomeOf(snap({ completed: true, pointsAwarded: 50, completion: { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 170, reason: 'already_completed' } })), { kind: 'repeat', total: 170 });
  assert.deepEqual(outcomeOf(snap({ completion: { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 120, reason: 'too_fast' } }, 120)), { kind: 'tooFast', total: 120 });
});

test('outcomeOf: without the answer (reload, a re-sent last action) the snapshot tells: a record → "done", no record → too fast', () => {
  assert.deepEqual(outcomeOf(snap({ completed: true, pointsAwarded: 50 })), { kind: 'done', pointsAwarded: 50, total: 170 });
  assert.deepEqual(outcomeOf(snap({ completed: false }, 120)), { kind: 'tooFast', total: 120 });
});

test('statusOf: what the header shows', () => {
  assert.deepEqual(statusOf(snap({ completed: true, pointsAwarded: 50, percent: 100 })), { id: 'ch-ok', title: '합성 챌린지', points: 50, totalPoints: 170, completed: true, pointsAwarded: 50, percent: 100 });
  const fresh = snap({ completed: false, doneActions: 0, percent: 0, runFinished: false }, 0);
  assert.deepEqual(statusOf(fresh), { id: 'ch-ok', title: '합성 챌린지', points: 50, totalPoints: 0, completed: false, pointsAwarded: 0, percent: 0 });
});
