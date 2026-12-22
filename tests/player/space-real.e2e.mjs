/*
 * The REAL arcade fighter quiz (labs/ch-copilot-quiz-space/game) played end to end inside the challenge player against the REAL API handlers (AUTH_MODE=dev): the server
 * draws 10 of the bank's concept questions, hands out the clock of every question (the round ticket) and judges every heal pack — the browser has no answers.
 * The fighter is flown with the mouse and the keyboard like a person would (tests/player/space-harness.mjs). A 2D canvas: no GPU needed.
 * Run on its own: `node --test tests/player/space-real.e2e.mjs` (about 4 minutes; the 3 s-per-round floor of the server is ON here).
 * Covers: keyboard (arrows / WASD, speed, diagonal, opposite keys, acceleration and braking) and mouse flight · missiles fire by themselves · enemy health goes down and
 * enemies are shot down · no health left ends the attempt (nothing judged) · 5 s of battle, then the question + five heal packs + the 12 s countdown · a right pack heals
 * and goes on (explanation of the server) · a wrong pack, and the countdown running out, blow the fighter up with the right answer and the explanation of that question ·
 * the fight between two questions can be paused, a question cannot (no new clock of the server, a stuck page still uses up its time) · 10 right packs → +150 once → the hub shows it done · plain actions never pay ·
 * a reload in the middle is recovered · different questions every attempt.
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, KEY, NAMES, answerOf, explanationOf, flyTo, gameEvents, gameFrame, gameState, openGame, playAll, playRound, sleep, startRun, startSpaceEnv, tune, waitForQuiz } from './space-harness.mjs';

let h;
before(async () => {
  h = await startSpaceEnv();
});
after(async () => h?.close());

const noExplanation = (text, what) => {
  for (const q of KEY.questions) assert.ok(!text.includes(q.explanation), `${what} shows the explanation of question ${q.id}`);
};
/** Presses the retry / play-again button of an end card and waits for the new run (a run is `n` starts in). */
async function again(page, n, { invincible = true, battle } = {}) {
  const frame = gameFrame(page);
  await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
  await frame.locator('#overlay-gameover.visible #btn-retry, #overlay-victory.visible #btn-play-again').first().click();
  await frame.waitForFunction((count) => window.HL_GAME.state.phase === 'battle' && window.HL_GAME.events.filter((e) => e.type === 'start').length === count, n);
  await tune(page, { invincible, battle });
}
const requestsOf = (page, pattern) => {
  const list = [];
  page.on('request', (request) => pattern.test(request.url()) && request.method() === 'POST' && list.push({ url: request.url(), body: request.postDataJSON?.() ?? null, at: Date.now() }));
  return list;
};

describe('flying the fighter: keyboard, mouse, missiles', () => {
  it('arrow keys and WASD fly it with a smooth start and stop, a diagonal is not faster, the last of two opposite keys wins; the mouse flies it to the pointer', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const frame = gameFrame(page);
    const at = async () => (await gameState(page)).plane;
    const hold = async (keys, ms) => {
      for (const key of keys) await page.keyboard.down(key);
      const samples = [{ t: Date.now(), ...(await at()) }];
      const end = Date.now() + ms;
      while (Date.now() < end) {
        await sleep(30);
        samples.push({ t: Date.now(), ...(await at()) });
      }
      for (const key of keys.toReversed()) await page.keyboard.up(key);
      return samples;
    };
    // the speed over the steady part of the hold (the first 150 ms are the acceleration): samples are 30 ms apart and a few ms off, so one pair of samples is too jumpy
    const topSpeed = (samples) => {
      const steady = samples.filter((s) => s.t >= samples[0].t + 150);
      const first = steady[0];
      const last = steady.at(-1);
      return Math.hypot(last.x - first.x, last.y - first.y) / ((last.t - first.t) / 1000);
    };
    await flyTo(page, 120, 200);

    // arrows and WASD, all four directions
    for (const [key, axis, sign] of [['ArrowLeft', 'x', -1], ['ArrowRight', 'x', 1], ['ArrowUp', 'y', -1], ['ArrowDown', 'y', 1], ['a', 'x', -1], ['d', 'x', 1], ['w', 'y', -1], ['s', 'y', 1]]) {
      const before = await at();
      await hold([key], 320);
      const after = await at();
      assert.ok((after[axis] - before[axis]) * sign > 15, `${key} moves the fighter (${axis} ${before[axis].toFixed(1)} → ${after[axis].toFixed(1)})`);
      const other = axis === 'x' ? 'y' : 'x';
      assert.ok(Math.abs(after[other] - before[other]) < 2, `${key} moves it in a straight line`);
      await sleep(250);
    }

    // speed: about 125 game pixels a second, diagonal included (the direction is normalised: not 1.4 times as fast)
    await flyTo(page, 120, 200);
    const straight = topSpeed(await hold(['ArrowRight'], 400));
    await flyTo(page, 140, 220);
    const diagonal = topSpeed(await hold(['ArrowLeft', 'ArrowUp'], 400));
    assert.ok(straight > 105 && straight < 142, `straight speed ${straight.toFixed(0)}`);
    assert.ok(diagonal > 105 && diagonal < 142, `diagonal speed ${diagonal.toFixed(0)} is not faster than a straight line (${straight.toFixed(0)}; a diagonal that is not normalised would be 177)`);

    // a smooth start and stop: it is not at full speed on the first frames, and it does not stop dead when the key is released
    await flyTo(page, 120, 200);
    await page.keyboard.down('ArrowRight');
    const start = await at();
    await sleep(40);
    const early = await at();
    await sleep(350);
    await page.keyboard.up('ArrowRight');
    const released = await at();
    await sleep(40);
    const soon = await at();
    await sleep(350);
    const stopped = await at();
    await sleep(150);
    const still = await at();
    const trail = [start, early, released, soon, stopped, still].map((p) => p.x.toFixed(1)).join(' → ') + ' ' + JSON.stringify(await frame.evaluate(() => ({ ...window.HL_GAME.test.input(), paused: window.HL_GAME.state.paused, phase: window.HL_GAME.state.phase, events: window.HL_GAME.events.slice(-3).map((e) => e.type) })));
    assert.ok(early.x - start.x < 7, `it accelerates (moved ${(early.x - start.x).toFixed(1)} in the first 40 ms): ${trail}`);
    assert.ok(stopped.x - released.x > 1.5, `it keeps gliding for a moment after the key is released: ${trail}`);
    assert.ok(soon.x >= released.x && Math.abs(still.x - stopped.x) < 0.2, `and then stands still: ${trail}`);
    assert.ok(stopped.x - released.x < 14, `the braking is short: ${trail}`);

    // opposite keys: the one pressed last wins; releasing it hands the flight back to the first
    await flyTo(page, 120, 200);
    await page.keyboard.down('ArrowLeft');
    await sleep(200);
    await page.keyboard.down('ArrowRight');
    await sleep(350);
    const right = await at();
    await sleep(200);
    const rightLater = await at();
    assert.ok(rightLater.x > right.x + 8, 'ArrowRight (pressed last) wins over ArrowLeft');
    await page.keyboard.up('ArrowRight');
    await sleep(350);
    const afterRelease = await at();
    await sleep(200);
    const left = await at();
    await page.keyboard.up('ArrowLeft');
    assert.ok(left.x < afterRelease.x - 8, 'after releasing ArrowRight the fighter flies left again (ArrowLeft is still held)');

    // the mouse: the fighter flies after the pointer and stops there; it stays on the screen
    await flyTo(page, 60, 150);
    assert.ok(Math.abs((await at()).x - 60) <= 3);
    await flyTo(page, 200, 260);
    assert.ok(Math.hypot((await at()).x - 200, (await at()).y - 260) <= 3);
    await page.mouse.move(0, 0);
    await sleep(900);
    const corner = await at();
    assert.ok(corner.x >= 10 && corner.y >= 30, `it stays on the screen (${corner.x.toFixed(0)}, ${corner.y.toFixed(0)})`);
    // the keys take over again from the mouse
    const before = await at();
    await hold(['ArrowRight'], 300);
    assert.ok((await at()).x > before.x + 10);
    assert.equal(await frame.evaluate(() => window.HL_GAME.state.phase), 'battle');
    assert.deepEqual(page.errors, []);
  });

  it('missiles fire by themselves (nothing pressed), in four lines, all the time; the screen scrolls; no mouse or key is needed', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const first = await gameState(page);
    await sleep(1000);
    const second = await gameState(page);
    assert.ok(second.shots - first.shots >= 24, `${second.shots - first.shots} missiles in a second (4 per volley)`);
    assert.equal(second.shots % 4, 0, 'volleys of four');
    assert.ok(second.counts.shots > 8, 'missiles are on their way');
    await sleep(1000);
    assert.ok((await gameState(page)).shots - second.shots >= 24, 'and they keep coming');
    // the fighter did not move on its own and the sea scrolls (two screenshots of the canvas differ)
    assert.deepEqual((await gameState(page)).plane, first.plane);
    const shot = () => gameFrame(page).locator('#screen').screenshot();
    const a = await shot();
    await sleep(400);
    const b = await shot();
    assert.notDeepEqual(a, b, 'the picture moves');
  });
});

describe('the battle: enemies, health, bombs', () => {
  it('planes and a bomber come down; missiles take health off the bomber (it has a health bar) and shoot planes down', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const frame = gameFrame(page);
    await frame.evaluate(() => {
      window.HL_GAME.test.clearEnemies();
      window.HL_GAME.test.spawn('bomber');
    });
    // sit under the bomber
    const bomber = async () => (await gameState(page)).enemies.find((e) => e.kind === 'bomber');
    await frame.waitForFunction(() => window.HL_GAME.state.enemies.some((e) => e.kind === 'bomber'));
    let hp0 = (await bomber()).max;
    assert.equal(hp0, 140);
    for (let i = 0; i < 6; i++) {
      const b = await bomber();
      if (!b) break;
      await flyTo(page, b.x, 250, { near: 6 });
      await sleep(250);
    }
    const hurt = await bomber();
    assert.ok(!hurt || hurt.hp < hp0, `the bomber lost health (${hurt?.hp} of ${hp0})`);
    // keep shooting until it is down
    for (let i = 0; i < 40 && (await bomber()); i++) {
      const b = await bomber();
      await flyTo(page, b.x, 250, { near: 8 });
      await sleep(200);
    }
    assert.equal(await bomber(), undefined, 'the bomber is shot down');
    const kills = (await gameState(page)).kills;
    assert.ok(kills >= 1);
    await frame.evaluate(() => window.HL_GAME.test.spawn('pink', window.HL_GAME.state.plane.x, 120));
    await frame.waitForFunction((n) => window.HL_GAME.state.kills > n, kills, { timeout: 8000 });
    assert.deepEqual(page.errors, []);
  });

  it('a meteor hurts and cannot be shot; no health left blows the fighter up and ends the attempt — nothing is judged and nothing is lost on the server', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600 });
    const frame = gameFrame(page);
    await frame.evaluate(() => window.HL_GAME.test.clearEnemies());
    await flyTo(page, 120, 240);
    // a meteor right above the fighter is not shot down by the missiles: it hurts (20)
    await frame.evaluate(() => {
      const p = window.HL_GAME.state.plane;
      window.HL_GAME.test.spawn('meteor', p.x, p.y - 40);
    });
    await frame.waitForFunction(() => window.HL_GAME.state.hp < 100, null, { timeout: 5000 });
    assert.equal((await gameState(page)).hp, 80);
    // the second one ends it
    await frame.evaluate(() => {
      window.HL_GAME.test.setHp(15);
      window.HL_GAME.test.clearEnemies();
    });
    await sleep(1400); // the fighter blinks (cannot be hurt) for a moment after a hit
    await frame.evaluate(() => {
      const p = window.HL_GAME.state.plane;
      window.HL_GAME.test.spawn('meteor', p.x, p.y - 30);
    });
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'gameover', null, { timeout: 8000 });
    assert.equal((await gameState(page)).over.reason, 'hp');
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 10000 });
    assert.equal(await frame.locator('#gameover-title').innerText(), '체력이 다 떨어졌어요');
    assert.equal(await frame.locator('#gameover-answer-box').isHidden(), true, 'nothing was judged: no answer to show');
    assert.equal(await frame.locator('#gameover-picked-box').isHidden(), true);
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'judge'), []);
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'fail').map((e) => e.reason), ['hp']);
    assert.equal((await h.serverOf(user)).row?.misses ?? 0, 0, 'the server counted nothing');
    // the retry works and starts at full health
    await again(page, 2, { invincible: false, battle: 600 });
    assert.equal((await gameState(page)).hp, 100);
  });

  it('a bomb (space bar or the bomb button) wipes enemy shots and meteors and hurts the enemies; three of them per attempt', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const frame = gameFrame(page);
    await sleep(2500);
    assert.equal((await gameState(page)).bombs, 3);
    // meteors and enemy shots to wipe (the battle brings new ones every second or so: count what the bomb leaves, right after it)
    await frame.evaluate(() => {
      for (const x of [50, 100, 150, 200]) window.HL_GAME.test.spawn('meteor', x, 60);
    });
    await frame.waitForFunction(() => window.HL_GAME.state.counts.meteors >= 4);
    await page.keyboard.press('Space');
    await frame.waitForFunction(() => window.HL_GAME.state.bombs === 2);
    await sleep(150);
    let s = await gameState(page);
    assert.ok(s.counts.meteors <= 1, `the bomb wiped the meteors (${s.counts.meteors} left, a new one may have come)`);
    assert.ok(s.counts.enemyShots <= 2, `and the enemy shots (${s.counts.enemyShots} left)`);
    await frame.locator('#btn-bomb').click();
    await frame.waitForFunction(() => window.HL_GAME.state.bombs === 1);
    await page.keyboard.press('b');
    await frame.waitForFunction(() => window.HL_GAME.state.bombs === 0);
    assert.equal(await frame.locator('#btn-bomb').isDisabled(), true);
    await page.keyboard.press('Space');
    await sleep(200);
    assert.equal((await gameState(page)).bombs, 0, 'no fourth bomb');
  });
});

describe('the question: 5 s of battle, five heal packs, 12 s', () => {
  it('the question comes after 5 seconds of battle with five named heal packs in random places and the countdown; nothing in the page knows an answer', async () => {
    const { page, user } = await h.player();
    const tickets = requestsOf(page, /\/game\/round$/);
    await openGame(page, h.env.base);
    assert.match(await page.locator('#topTitle').innerText(), /최대 150점/);
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), '저장된 진행 0 / 10 문제');
    assert.equal(await page.locator('[data-pl="best"]').innerText(), '아직 점수가 없어요');
    assert.match(await page.locator('.pl-game__tip').innerText(), /방향키·WASD 또는 마우스/);
    assert.match(await page.locator('.pl-game__tip').innerText(), /12초 안에/);
    const frame = gameFrame(page);
    // the start card: the five names with a meaning each, how to play, the basis of the questions, the numbers of this game (10 of the bank, 12 seconds)
    assert.deepEqual(await frame.locator('#legend-start .legend__name').allInnerTexts(), NAMES);
    assert.match(await frame.locator('.basis').first().innerText(), /Microsoft Learn 공식 문서/);
    assert.match(await frame.locator('#overlay-start .how').innerText(), /방향키 또는 W A S D .*마우스.*12초 안에/s);
    assert.doesNotMatch(await frame.locator('#overlay-start').innerText(), /챌린지 \d|운석을 쏘|숫자 1~5/);

    const clicked = Date.now();
    await frame.locator('#btn-start').click();
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'quiz', null, { timeout: 15000 });
    const battle = (Date.now() - clicked) / 1000;
    assert.ok(battle > 4.7 && battle < 6.3, `the question came after ${battle.toFixed(2)} s of battle`);
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'start').map((e) => e.rounds), [10]);
    const s = await gameState(page);
    assert.equal(s.round, 1);

    // the question and five packs: every name once, a place each (random, not read from anywhere), the names whole
    assert.equal(await frame.locator('#quiz-card').getAttribute('data-mode'), 'question');
    assert.equal(await frame.locator('#quiz-text').innerText(), s.quizList[0].question);
    assert.deepEqual((await frame.locator('.pack .pack__name').allInnerTexts()).toSorted(), [...NAMES].toSorted());
    assert.deepEqual([...s.layout].toSorted(), [0, 1, 2, 3, 4]);
    for (const slot of [0, 1, 2, 3, 4]) assert.equal(await frame.locator(`.pack[data-slot="${slot}"] .pack__name`).innerText(), NAMES[s.layout[slot]]);
    assert.equal(s.packs.length, 5);
    assert.ok(s.packs.every((p) => !p.taken));
    // the countdown: 12 s, a bar that runs down
    assert.equal(s.maxSeconds, 12);
    assert.ok(s.timeLeft > 11.2 && s.timeLeft <= 12, `time left ${s.timeLeft}`);
    assert.match(await frame.locator('#quiz-time').innerText(), /^1[12]초$/);
    const bar = () => frame.evaluate(() => getComputedStyle(document.getElementById('quiz-bar')).transform);
    const bar0 = await bar();
    await sleep(2200);
    const later = await gameState(page);
    assert.ok(later.timeLeft < s.timeLeft - 1.8 && later.timeLeft > s.timeLeft - 3, `the countdown runs (${s.timeLeft.toFixed(2)} → ${later.timeLeft.toFixed(2)})`);
    assert.notEqual(await bar(), bar0, 'the bar runs down');
    assert.ok(later.packs.every((p, i) => p.y > s.packs[i].y), 'the packs fall');
    // the server's clock of the question: one ticket was asked for when the countdown started, with the attempt, the round and the question
    assert.equal(tickets.length, 1);
    assert.deepEqual([tickets[0].body.round, tickets[0].body.question], [1, s.quizList[0].qid]);
    assert.equal(typeof tickets[0].body.attempt, 'string');
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'round'), [{ hl: 'game', v: 2, type: 'round', round: 1, qid: s.quizList[0].qid }]);

    // nothing in the page knows an answer or an explanation: not the question list, not the markup of the page or of the game
    const leaks = await frame.evaluate(() => {
      const list = window.HL_GAME.state.quizList;
      return { answers: list.filter((q) => 'answer' in q || 'explanation' in q).length, total: list.length, html: document.documentElement.outerHTML, state: JSON.stringify(window.HL_GAME.state) };
    });
    assert.deepEqual([leaks.answers, leaks.total], [0, 10]);
    noExplanation(leaks.html, 'the game page');
    noExplanation(leaks.state, 'the game state');
    noExplanation(await page.content(), 'the challenge page');
    // the heal packs cannot be eaten in their first second (they blink): a fighter that happens to hang there is not punished
    assert.equal((await h.serverOf(user)).row?.misses ?? 0, 0);
  });

  it('a fresh pack cannot be eaten at once (it blinks for a second), then it can', async () => {
    const { page } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    await waitForQuiz(page, 1);
    // put the fighter just under where a pack appears: it overlaps the crate for the whole first second without eating it, and is touching it when it is armed
    const s0 = await gameState(page);
    const pack = s0.packs[0];
    assert.equal(s0.packs.every((p) => p.armed), false, 'just spawned: not armed');
    await frame.evaluate(([x, y]) => window.HL_GAME.test.place(x, y), [pack.x, pack.y + 10]);
    await sleep(500);
    assert.equal((await gameState(page)).phase, 'quiz', 'nothing was eaten while the packs blink');
    await frame.waitForFunction(() => ['judging', 'gameover', 'battle'].includes(window.HL_GAME.state.phase), null, { timeout: 5000 });
  });

  it('a right pack heals, counts, shows the explanation of the server and the battle goes on; the names change places every question', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 3, invincible: true }); // the explanation stays up for the whole battle: 3 s are plenty to read it in the test
    const frame = gameFrame(page);
    const layouts = [];
    const streak = () => frame.evaluate(() => document.getElementById('quiz-streak').textContent);
    assert.equal(await streak(), '지금 0문제 연속 정답');
    for (let round = 1; round <= 4; round++) {
      await waitForQuiz(page, round);
      await frame.evaluate(() => window.HL_GAME.test.setHp(50));
      const shot = await playRound(page, round);
      layouts.push(shot.layout);
      const s = await gameState(page);
      assert.equal(s.hp, 90, `round ${round}: +40 health`);
      assert.deepEqual([s.cleared, s.points], [round, round * 15]);
      assert.equal(s.phase, 'battle');
      assert.equal(s.round, round + 1, 'the next battle is for the next question');
      assert.equal(await frame.locator('#quiz-card').getAttribute('data-mode'), 'explain');
      assert.equal(await frame.locator('#quiz-text').innerText(), explanationOf(shot.qid), 'the explanation the server sent');
      assert.equal(await frame.locator('#quiz-kicker').innerText(), `정답이에요! ${NAMES[shot.right]}`);
      assert.equal(await streak(), `지금 ${round}문제 연속 정답 · 내 최고 ${round}문제`);
      assert.equal(await frame.locator('.pack').count(), 0, 'the packs are gone');
    }
    // a name never shows up in the same place twice in a row
    for (let i = 1; i < layouts.length; i++) for (let slot = 0; slot < 5; slot++) assert.notEqual(layouts[i][slot], layouts[i - 1][slot], `question ${i + 1}, place ${slot}`);
    assert.equal((await h.serverOf(user)).row.state.doneActions, 4);
  });

  it('a wrong pack blows the fighter up: the right pack and the easy explanation of THAT question, why the eaten one is not right; the server run is back at 0 with 1 miss', async () => {
    const { page, user } = await h.player();
    const progress = [];
    page.on('response', async (response) => {
      if (response.url().includes(`/api/challenges/${ID}/progress`) && response.request().method() === 'POST') progress.push({ request: response.request().postDataJSON(), body: await response.json().catch(() => null) });
    });
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    const first = await playRound(page, 1);
    await sleep(100);
    const wrong = await playRound(page, 2, { wrong: true });
    assert.equal(wrong.type, 'fail');
    // on the screen: the right label green, the eaten one red, the others dimmed — and the fighter exploded
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'gameover');
    assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('.pack.is-answer')].map((el) => Number(el.dataset.choice))), [wrong.right]);
    assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('.pack.is-miss')].map((el) => Number(el.dataset.choice))), [wrong.target]);
    assert.equal((await gameState(page)).over.reason, 'wrong');
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 10000 });
    const card = await frame.locator('#overlay-gameover').innerText();
    assert.equal(await frame.locator('#gameover-title').innerText(), '아쉬워요, 오답이에요');
    assert.match(card, /문제 2번에서 틀린 힐팩을 먹어서 전투기가 터졌어요/);
    assert.equal(await frame.locator('#gameover-answer-chip').innerText(), NAMES[wrong.right]);
    assert.equal(await frame.locator('#gameover-explain').innerText(), explanationOf(wrong.qid));
    const picked = await frame.locator('#gameover-picked').innerText();
    assert.ok(picked.startsWith(`${NAMES[wrong.target]}: `) && /정답이 아니에요/.test(picked), picked);
    for (const q of KEY.questions) if (q.id !== wrong.qid) assert.ok(!card.includes(q.explanation), `the card shows the explanation of question ${q.id}`);
    assert.doesNotMatch(card, /다시 보세요|설명창/);
    // the server said so too, only for that question
    const miss = progress.at(-1);
    assert.deepEqual(miss.body.judge, { correct: false, answer: wrong.right, explanation: explanationOf(wrong.qid) });
    assert.equal(typeof miss.request.ticket, 'string', 'the judged request carries the clock of the question');
    assert.equal(miss.request.lane, wrong.target, 'the server got the choice number in its own order');
    for (const q of KEY.questions) if (q.id !== wrong.qid) assert.ok(!JSON.stringify(miss.body).includes(q.explanation));
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'fail').map((e) => e.reason), ['wrong']);
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 0 / 10 문제');
    const { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints], [0, 1, false, 1, 15], 'the right answer stays as the best score');
    assert.ok(first.qid > 0);
    assert.equal(await frame.locator('#gameover-best').getAttribute('data-kind'), 'improved');
    assert.match(await frame.locator('#gameover-sub').innerText(), /이번에는 1문제를 연속으로 맞혔고, 내 최고는 1문제예요/);
  });

  it('the countdown running out blows the fighter up too: no lane is sent (timeout), the server judges it wrong and tells the right pack and the explanation', async () => {
    const { page, user } = await h.player();
    const progress = [];
    page.on('response', async (response) => {
      if (response.url().includes(`/api/challenges/${ID}/progress`) && response.request().method() === 'POST') progress.push({ request: response.request().postDataJSON(), body: await response.json().catch(() => null) });
    });
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    await playRound(page, 1);
    await tune(page, { seconds: 2 }); // a short countdown from the second question on (a fast pack would hit the fighter on the way in the first)
    await frame.evaluate(() => (window.HL_GAME.config.packArmSeconds = 100)); // the packs cannot be eaten: nobody touches one by accident while the test waits for the countdown
    await waitForQuiz(page, 2);
    const qid = (await gameState(page)).quizList[1].qid;
    await frame.waitForFunction(() => window.HL_GAME.state.phase === 'gameover', null, { timeout: 15000 });
    const state = await gameState(page);
    assert.equal(state.over.reason, 'timeout');
    assert.equal(state.timeLeft, 0);
    const judges = (await gameEvents(page)).filter((e) => e.type === 'judge');
    assert.deepEqual([judges.at(-1).round, judges.at(-1).qid, judges.at(-1).timeout, 'lane' in judges.at(-1)], [2, qid, true, false], 'a judge request without a lane');
    const last = progress.at(-1);
    assert.equal(last.request.timeout, true);
    assert.equal(last.request.lane, undefined);
    assert.equal(typeof last.request.ticket, 'string');
    assert.deepEqual(last.body.judge, { correct: false, timeout: true, answer: answerOf(qid), explanation: explanationOf(qid) });
    assert.deepEqual((await gameEvents(page)).filter((e) => e.type === 'fail').map((e) => e.reason), ['timeout']);
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 10000 });
    assert.equal(await frame.locator('#gameover-title').innerText(), '시간이 지났어요');
    assert.match(await frame.locator('#gameover-sub').innerText(), /문제 2번을 2초 안에 풀지 못해서 전투기가 터졌어요/);
    assert.equal(await frame.locator('#gameover-answer-chip').innerText(), NAMES[answerOf(qid)]);
    assert.equal(await frame.locator('#gameover-explain').innerText(), explanationOf(qid));
    assert.equal(await frame.locator('#gameover-picked-box').isHidden(), true, 'nothing was eaten');
    const { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds], [0, 1, 1]);
    // the retry has a new clock again
    await again(page, 2, { invincible: true, battle: 0.4 });
    await waitForQuiz(page, 1);
    assert.ok((await gameState(page)).timeLeft > 1.5);
  });

  it('the fight between two questions can be paused (its time stands still); a question cannot: no pause by key, button or hidden tab, no new clock, and a page that was stuck still uses up the time', async () => {
    const { page, user } = await h.player();
    const tickets = requestsOf(page, /\/game\/round$/);
    await openGame(page, h.env.base);
    await startRun(page, { battle: 600, invincible: true });
    const frame = gameFrame(page);
    const left = () => frame.evaluate(() => window.HL_GAME.state.battleLeft);

    // the fight: the pause card stops its clock and the picture; no question and no clock of the server are involved
    assert.equal(await frame.evaluate(() => [document.getElementById('btn-pause').disabled, document.getElementById('btn-help').disabled]).then((a) => a.join()), 'false,false');
    await page.keyboard.press('p');
    await frame.locator('#overlay-pause.visible').waitFor();
    const pausedAt = await left();
    const scroll = await frame.evaluate(() => window.HL_GAME.test.world().scroll);
    await sleep(1200);
    assert.ok(Math.abs((await left()) - pausedAt) < 0.05, 'the fight clock stands still');
    assert.equal(await frame.evaluate(() => window.HL_GAME.test.world().scroll), scroll, 'and so does the sea');
    assert.match(await frame.locator('#pause-sub').innerText(), /문제가 나오면 멈출 수 없고/);
    await frame.locator('#btn-resume').click();
    await frame.waitForFunction(() => !window.HL_GAME.state.paused);
    await sleep(300);
    assert.equal(tickets.length, 0, 'no question yet, so no clock of the server');

    // the tab going away in the fight pauses it too
    const setVisibility = (value) =>
      frame.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
    await setVisibility('hidden');
    await frame.locator('#overlay-pause.visible').waitFor();
    await setVisibility('visible');
    await frame.locator('#btn-resume').click();
    await frame.waitForFunction(() => !window.HL_GAME.state.paused);

    // the question: from here on nothing stops it
    await tune(page, { battle: 0.3 });
    await waitForQuiz(page, 1);
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'round').length === 1);
    assert.equal(await frame.evaluate(() => [document.getElementById('btn-pause').disabled, document.getElementById('btn-help').disabled].join()), 'true,true', 'both buttons are off while a question is up');
    assert.match(await frame.locator('#btn-pause').getAttribute('title'), /문제가 나온 동안에는 멈출 수 없어요/);
    const first = await gameState(page);
    await page.keyboard.press('p');
    await page.keyboard.press('Escape');
    await frame.locator('#note:not([hidden])').waitFor();
    assert.match(await frame.locator('#note').innerText(), /문제가 나온 동안에는 멈출 수 없어요/);
    await setVisibility('hidden');
    await sleep(100);
    await setVisibility('visible');
    await sleep(1000);
    const going = await gameState(page);
    assert.equal(going.paused, false, 'the game is not paused');
    assert.equal(await frame.locator('#overlay-pause.visible').count(), 0, 'no pause card');
    assert.ok(going.timeLeft < first.timeLeft - 1, `the countdown went on (${first.timeLeft.toFixed(2)} → ${going.timeLeft.toFixed(2)})`);
    assert.ok(going.packs[0].y > first.packs[0].y + 3, 'and the packs kept falling');
    assert.equal(tickets.length, 1, 'one clock for this question, never a fresh one');

    // a page that cannot draw (a background tab, a stuck machine) still uses up the time of the question: the clock is the wall clock, like the server's
    const timeBefore = (await gameState(page)).timeLeft;
    await frame.evaluate(() => {
      const end = performance.now() + 3000;
      while (performance.now() < end);
    });
    await frame.waitForFunction(() => true);
    await sleep(150);
    const stalled = await gameState(page);
    assert.ok(stalled.timeLeft <= timeBefore - 2.9, `3 s of standing still cost 3 s of the question (${timeBefore.toFixed(2)} → ${stalled.timeLeft.toFixed(2)})`);
    assert.equal(tickets.length, 1, 'and still no fresh clock');

    // the question is still answered right with what is left of the time (the server accepts it: its clock started with the question)
    await playRound(page, 1);
    assert.equal((await h.serverOf(user)).row.state.doneActions, 1);
  });
});

describe('a whole run, the points, the hub', () => {
  it('a wrong pack ends the attempt; a retry with 10 right packs pays 150 once; the hub shows it done; a full score is never lowered', async () => {
    const { page, user } = await h.player();
    const progressBodies = [];
    page.on('response', async (response) => {
      if (response.url().includes(`/api/challenges/${ID}/progress`) && response.request().method() === 'POST') progressBodies.push(await response.json().catch(() => null));
    });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    // 3.2 s of battle keeps the server's floor of 3 s per round without waiting
    await startRun(page, { battle: 3.2, invincible: true });
    // first attempt: two right, then one wrong
    await playRound(page, 1);
    await playRound(page, 2);
    const wrong = await playRound(page, 3, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#gameover-answer-chip').innerText(), NAMES[wrong.right]);
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 0 / 10 문제');
    let { row } = await h.serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints], [0, 1, false, 2, 30], 'the two right rounds stay as the best score (15 per round)');
    assert.equal(await page.locator('[data-pl="best"]').innerText(), '최고 점수 30점');
    assert.equal(await frame.locator('#gameover-best').getAttribute('data-kind'), 'improved');
    assert.match(await frame.locator('#gameover-best').innerText(), /0점 → 30점 \(\+30점\)/);
    assert.match(await frame.locator('#gameover-sub').innerText(), /이번에는 2문제를 연속으로 맞혔고, 내 최고는 2문제예요/);

    // second attempt from the game's own retry button
    await again(page, 2, { battle: 3.2 });
    await page.waitForFunction(() => document.querySelector('[data-pl="attempt"]')?.textContent === '2번째 도전');
    assert.equal(await frame.evaluate(() => document.getElementById('quiz-streak').textContent), '지금 0문제 연속 정답 · 내 최고 2문제');
    const shots = [];
    for (let round = 1; round <= 10; round++) shots.push(await playRound(page, round));
    await frame.waitForFunction(() => window.HL_GAME.events.some((e) => e.type === 'victory'), null, { timeout: 30000 });
    for (let i = 1; i < shots.length; i++) for (let slot = 0; slot < 5; slot++) assert.notEqual(shots[i].layout[slot], shots[i - 1].layout[slot], `question ${i + 1}, place ${slot}: a name never repeats its place`);
    // the explanations the server sent: every right pack, and the review of the run on the victory card
    await frame.locator('#overlay-victory.visible').waitFor({ timeout: 10000 });
    const rows = frame.locator('#victory-review .review-row');
    assert.equal(await rows.count(), 10);
    for (const [index, shot] of shots.entries()) {
      const text = await rows.nth(index).innerText();
      assert.ok(text.includes(explanationOf(shot.qid)), `review row ${index + 1}`);
      assert.ok(text.includes(NAMES[shot.right]), `review row ${index + 1} names the right choice`);
    }
    for (let choice = 0; choice < 5; choice++) assert.equal(shots.filter((s) => s.right === choice).length, 2, `${NAMES[choice]}: two of each choice in a run (the server draws them evenly)`);
    const victoryBest = frame.locator('#victory-best');
    await victoryBest.waitFor();
    assert.equal(await victoryBest.getAttribute('data-kind'), 'full');
    assert.match(await victoryBest.innerText(), /만점이에요! 최고 점수 150점 달성 \(\+120점\)/);
    const result = page.locator('[data-pl="result"][data-kind="full"]');
    await result.waitFor({ timeout: 15000 });
    assert.match(await result.locator('[data-pl="award-points"]').innerText(), /\+120/);
    assert.equal(await result.locator('[data-pl="total-points"]').innerText(), '150');
    assert.equal(await page.locator('[data-pl="saved"]').innerText(), '저장된 진행 10 / 10 문제');
    const done = await h.serverOf(user);
    assert.deepEqual([done.row.state.doneActions, done.row.state.completed, done.row.state.pointsAwarded], [10, true, 150]);
    assert.equal(done.points.total, 150);

    // another try after a full score changes nothing: the card says so, the points stay
    await again(page, 3, { battle: 3.2 });
    await playRound(page, 1, { wrong: true });
    await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
    assert.equal(await frame.locator('#gameover-best').getAttribute('data-kind'), 'max');
    assert.match(await frame.locator('#gameover-best').innerText(), /최고 점수 150점 달성 · 다시 해도 점수는 줄지 않아요/);
    const after = await h.serverOf(user);
    assert.deepEqual([after.points.total, after.row.state.completed, after.row.state.bestPoints], [150, true, 150]);

    // the old way is closed on the real server: plain actions never pay
    const intruder = h.mint();
    for (let k = 0; k < 3; k++) {
      const res = await h.call('POST', `/api/challenges/${ID}/progress`, { token: intruder.token, body: { stepId: '1-1-01', actionIndex: 0, event: 'action' } });
      assert.deepEqual([res.status, res.body.code], [400, 'judge_required']);
    }
    await page.goto(`${h.env.base}/challenges/`);
    const hubCard = page.locator(`[data-challenge="${ID}"]`);
    await hubCard.waitFor();
    assert.equal(await hubCard.getAttribute('data-state'), 'completed');
    assert.equal(await hubCard.locator('[data-badge="game"]').count(), 1);
    assert.match(await hubCard.locator('img').getAttribute('src'), /ch-copilot-quiz-space\/shots\/cover\.png$/);
    assert.deepEqual(page.errors, []);
  });

  it('a reload in the middle of a run is recovered: the page says so, the next start resets the server run; ten packs in a few seconds are recorded but pay only what the 3 s floor allows', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { battle: 3.2, invincible: true }); // 3 s per round is the floor: these three rounds are slow enough
    for (let round = 1; round <= 3; round++) await playRound(page, round);
    assert.equal((await h.serverOf(user)).row.state.doneActions, 3);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 3 / 10 문제');
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    await startRun(page, { fast: true, invincible: true });
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 0 / 10 문제');
    await gameFrame(page).evaluate(() => (window.HL_GAME.config.packArmSeconds = 0.3)); // the ten rounds go quickly: well under 3 s each
    for (let round = 1; round <= 10; round++) await playRound(page, round, { teleport: true });
    await page.locator('[data-pl="result"][data-kind="tooFast"]').waitFor({ timeout: 15000 });
    const done = await h.serverOf(user);
    // the 3 quick rounds of the first run were within the floor (6 s for 3 rounds) and stay the best; the ten quick rounds of this run are too fast to add anything
    assert.deepEqual([done.row.state.doneActions, done.row.state.completed, done.row.state.bestRounds, done.points.total], [10, false, 3, 45]);
  });

  it('a different set of questions every attempt, all from the bank; every wrong pack shows the right choice and the explanation of that question', async () => {
    const { page, user } = await h.player();
    await openGame(page, h.env.base);
    await startRun(page, { fast: true, invincible: true });
    const frame = gameFrame(page);
    const sets = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      sets.push(await frame.evaluate(() => window.HL_GAME.state.quizList.map((q) => q.qid)));
      const miss = await playRound(page, 1, { wrong: true });
      await frame.locator('#overlay-gameover.visible').waitFor({ timeout: 15000 });
      assert.equal(await frame.locator('#gameover-explain').innerText(), explanationOf(miss.qid), `attempt ${attempt + 1}: the explanation of the question that was missed`);
      if (attempt < 2) await again(page, attempt + 2, { battle: 0.4 });
    }
    assert.ok(new Set(sets.map((s) => [...s].sort((a, b) => a - b).join(','))).size >= 2, 'the question sets differ between attempts');
    assert.ok(sets.flat().every((id) => KEY.questions.some((q) => q.id === id)), 'every question comes from the bank (ids from 91)');
    assert.equal((await h.serverOf(user)).row.misses, 3);
  });
});
