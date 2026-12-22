/*
 * Header chips of a game challenge (assets/player/game-header.js): the steps they come in, the words of each step, and the step the page takes.
 * Pure (no browser). The real measurements at 320…1440 px are in tests/player/game.test.mjs (layout) and game-device.e2e.mjs.
 * Run: node --test tests/player/game-header.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HEADER_STEPS, fitGameHeader, gameHeaderChips } from '../../assets/player/game-header.js';

const text = (fragment) => fragment.toString().replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '');
const visible = (fragment) => text(fragment.toString().replace(/<span class="hl-sr-only">[\s\S]*?(?=<span class="(?:pl-chip__text|hl-chip))/g, ''));
const START = { completed: false, points: 150, bestPoints: 0, totalPoints: 0 };
const PARTIAL = { completed: false, points: 150, bestPoints: 90, totalPoints: 90 };
const FULL = { completed: true, points: 150, bestPoints: 150, totalPoints: 1350 };

test('step 0 is the full words, in every state', () => {
  assert.equal(text(gameHeaderChips(START, 0)), '최대 150점|내 포인트 |0|점');
  assert.equal(text(gameHeaderChips(PARTIAL, 0)), '최대 150점 · 최고 90점|내 포인트 |90|점');
  assert.equal(text(gameHeaderChips(FULL, 0)), '만점 150점|내 포인트 |1350|점');
  assert.match(gameHeaderChips(FULL, 0).toString(), /data-pl="my-points">1350</);
  assert.doesNotMatch(gameHeaderChips(FULL, 0).toString(), /hl-sr-only/, 'nothing is shortened yet, so nothing is repeated for screen readers');
});

test('the steps get shorter and never lose the points', () => {
  // step 1: the status gets short ("만점", "최고 90점"), the points keep their words
  assert.equal(visible(gameHeaderChips(FULL, 1)), '만점|내 포인트 |1350|점');
  assert.equal(visible(gameHeaderChips(PARTIAL, 1)), '최고 90점|내 포인트 |90|점');
  assert.equal(visible(gameHeaderChips(START, 1)), '최대 150점|내 포인트 |0|점', 'nothing shorter to say before the first point');
  // step 2: the points get an icon instead of the words
  assert.equal(visible(gameHeaderChips(FULL, 2)), '만점|1350|점');
  assert.match(gameHeaderChips(FULL, 2).toString(), /<svg/);
  // step 3: only the points
  assert.equal(visible(gameHeaderChips(FULL, 3)), '1350|점');
  assert.equal(visible(gameHeaderChips(PARTIAL, 3)), '90|점');
  assert.doesNotMatch(gameHeaderChips(FULL, 3).toString(), /pl-chip--state/);
  assert.match(gameHeaderChips(FULL, 3).toString(), /hl-sr-only">만점 150점/, 'a screen reader still hears the status');
});

test('the full words stay for screen readers (sr-only) and in title, whatever step is shown; the number stays findable', () => {
  for (const status of [START, PARTIAL, FULL]) {
    for (let step = 0; step < HEADER_STEPS; step++) {
      const out = gameHeaderChips(status, step).toString();
      assert.ok(out.includes(`title="내 포인트 ${status.totalPoints}점"`), `step ${step}: title of the points chip`);
      assert.match(out, new RegExp(`data-pl="my-points">${status.totalPoints}<`), `step ${step}: the points number`);
      if (step >= 2) assert.match(out, new RegExp(`hl-sr-only">내 포인트 <span data-pl="my-points">${status.totalPoints}</span>점`), `step ${step}: the words for screen readers`);
    }
  }
  assert.match(gameHeaderChips(FULL, 1).toString(), /hl-sr-only">만점 150점/);
  assert.match(gameHeaderChips(PARTIAL, 1).toString(), /hl-sr-only">최대 150점 · 최고 90점/);
  // the short text is hidden from screen readers (they read the full words once)
  assert.match(gameHeaderChips(FULL, 1).toString(), /pl-chip__text" aria-hidden="true">만점</);
});

test('values are escaped', () => {
  const out = gameHeaderChips({ completed: false, points: '<b>1</b>', bestPoints: 0, totalPoints: '"><img src=x>' }, 0).toString();
  assert.doesNotMatch(out, /<b>1<\/b>|<img/);
});

test('fitGameHeader takes the first step that fits and stops at the last one when none does', () => {
  const clippedAt = (limit) => {
    let step = -1;
    const host = { querySelectorAll: () => [{ scrollWidth: step >= limit ? 50 : 60, clientWidth: 50 }] };
    return { host, paint: (s) => (step = s), used: () => step };
  };
  for (const [limit, expected] of [[0, 0], [1, 1], [2, 2], [3, 3]]) {
    const { host, paint } = clippedAt(limit);
    assert.equal(fitGameHeader(host, paint), expected, `fits from step ${limit}`);
  }
  const none = { querySelectorAll: () => [{ scrollWidth: 99, clientWidth: 50 }] };
  const painted = [];
  assert.equal(fitGameHeader(none, (s) => painted.push(s)), HEADER_STEPS - 1);
  assert.deepEqual(painted, [0, 1, 2, 3], 'every step was tried once');
  // one pixel of rounding is not "cut off"
  assert.equal(fitGameHeader({ querySelectorAll: () => [{ scrollWidth: 51, clientWidth: 50 }] }, () => {}), 0);
});
