/*
 * The RUNNING part of the block runner (labs/ch-copilot-quiz-blocks/game, docs/game-blocks.md) in the real challenge player against the real API handlers: the character runs for about
 * six seconds, jumps and ducks past what comes (cactus · pipe · log · pit · slime · beetle · bat · boulder · wasp), a hit costs a heart, a slime can be stomped, a pit costs a heart and gets a
 * plank, no heart left is a game over that the SERVER never hears of (no judge, no round clock — the next start resets the server run like after a wrong answer, the best score stays),
 * and the question comes when the ground ahead is clear: its clock (the server's) starts once, when the four blocks have stopped. What flies in WHILE a question is up: blocks-question.e2e.mjs.
 * The learner is the bot of blocks-harness.mjs (real key presses only, reads the hazards from HL_GAME.state). `course()` scripts what comes, `quick()` switches the hazards off.
 * Run on its own: `node --test tests/player/blocks-run.e2e.mjs` (2D canvas: no GPU needed).
 */
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { ID, MAX_SECONDS, RUN_SECONDS, course, gameEvents, gameFrame, nextQuestion, openGame, playRound, quick, sleep, startBlocksEnv, startDodger, startRun, stateOf, stopDodger, waitForPlay } from './blocks-harness.mjs';

let h;
before(async () => {
  h = await startBlocksEnv();
});
after(async () => h?.close());

const recorded = (page, type) => gameEvents(page).then((events) => events.filter((e) => e.type === type));

/** Resolves a sample of the state every `ms` until `until(sample)` is true (or the time is up); returns all the samples. */
async function watch(page, until, { ms = 40, timeout = 30000 } = {}) {
  const frame = gameFrame(page);
  const samples = [];
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await frame.evaluate(() => {
      const st = window.HL_GAME.state;
      return { at: performance.now(), sub: st.sub, round: st.round, hp: st.hp, dodges: st.dodges, combo: st.combo, pose: st.pose, zone: st.zone, speed: st.speed, runClock: st.runClock, hazards: st.hazards.map((x) => ({ ...x })), player: { ...st.player }, paused: st.paused, timeLeft: st.timeLeft };
    });
    samples.push(s);
    if (until(s)) return samples;
    await sleep(ms);
  }
  throw new Error(`the condition did not come true in ${timeout} ms (last: ${JSON.stringify(samples.at(-1)?.sub)})`);
}

describe('the stretch of running between two questions', () => {
  it('about 6 seconds of running, then the question: the card comes at once, the blocks run in, the round clock (the server\'s) starts ONCE when they have stopped — and every stretch has its own picture and palette', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const tickets = [];
    page.on('response', (response) => {
      if (response.request().method() === 'POST' && response.url().includes(`/api/challenges/${ID}/game/round`)) tickets.push({ at: Date.now(), status: response.status() });
    });
    await openGame(page, h.env.base);
    await startRun(page);
    const frame = gameFrame(page);
    const stretches = [];
    for (let round = 1; round <= 3; round++) {
      const t0 = Date.now();
      const samples = await watch(page, (s) => s.sub === 'play' && s.round === round, { timeout: 40000 });
      const run = samples.filter((s) => s.sub === 'run');
      const runin = samples.filter((s) => s.sub === 'runin');
      assert.ok(run.length > 20, `stretch ${round}: it ran`);
      assert.equal(await frame.evaluate(() => document.getElementById('time-label').textContent), '남은 시간', 'the clock of the bar is the round clock once the question is there');
      const first = run[0];
      assert.equal(first.hp > 0, true);
      // the question card is there from the first moment of the blocks running in, the clock does not run yet
      const cardIn = await frame.evaluate(() => document.getElementById('quiz-card').classList.contains('is-in'));
      assert.equal(cardIn, true);
      assert.ok(runin.length > 20 && runin.every((s) => s.timeLeft === MAX_SECONDS), `stretch ${round}: the blocks ran in (${runin.length} samples) with the clock standing at ${MAX_SECONDS}`);
      const sec = (runin.at(-1).at - run[0].at) / 1000;
      assert.ok(run.at(-1).runClock >= RUN_SECONDS - 0.2 && run.at(-1).runClock < RUN_SECONDS + 2.5, `stretch ${round}: the question came after ${run.at(-1).runClock.toFixed(2)} s of running (${RUN_SECONDS} s + the ground ahead cleared)`);
      assert.ok(sec > RUN_SECONDS + 1 && sec < RUN_SECONDS + 6, `stretch ${round}: running and the blocks running in took ${sec.toFixed(1)} s`);
      stretches.push({ zone: first.zone, hazards: run.flatMap((s) => s.hazards.map((x) => `${x.sprite}`)), speedAtEnd: run.at(-1).speed, t0 });
      const events = await gameEvents(page);
      assert.equal(events.filter((e) => e.type === 'round').length, round, `exactly one round message per question (${round} so far)`);
      assert.equal(events.filter((e) => e.type === 'judge').length, round - 1, 'nothing was judged while running');
      await playRound(page, round);
      if (round < 3) await nextQuestion(page);
    }
    await frame.locator('#overlay-correct.visible').waitFor();
    // one ticket per question, asked for at the start of the countdown, never while running
    assert.deepEqual(tickets.map((t) => t.status), [200, 200, 200]);

    // every stretch: another palette, other things coming (≥ 3 kinds over the first three), a little faster each time
    assert.deepEqual(stretches.map((s) => s.zone), ['day', 'noon', 'sunset'], 'the background changes with every question');
    const kinds = new Set(stretches.flatMap((s) => s.hazards));
    assert.ok(kinds.size >= 4, `at least four different things came (${[...kinds].join(', ')})`);
    const signatures = new Set(stretches.map((s) => [...new Set(s.hazards)].join('>')));
    assert.ok(signatures.size >= 2, 'the stretches are not the same');
    assert.ok(stretches[2].speedAtEnd > stretches[0].speedAtEnd + 5, `the world runs faster (${stretches[0].speedAtEnd} → ${stretches[2].speedAtEnd} px/s)`);
    // dodging cost nothing and paid a little fun
    const state = await stateOf(page);
    assert.ok(state.hp >= 1 && state.dodges >= 6, `hp ${state.hp}, ${state.dodges} dodges`);
    assert.equal((await h.serverOf(user)).row.state.doneActions, 3);
    stopDodger(page);
    assert.deepEqual(page.errors, []);
  });

  it('while only running the window can lose the focus and the run waits (no server clock); while a question is up nothing waits', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await course(page, ['cactusS', 'log']);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'run' && window.HL_GAME.state.runClock > 0.3);
    await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
    const a = await stateOf(page);
    assert.equal(a.paused, true);
    assert.match(await frame.locator('#note').innerText(), /잠깐 멈췄어요/);
    await sleep(900);
    const b = await stateOf(page);
    assert.equal(b.runClock, a.runClock, 'the 6 seconds stand still');
    assert.equal(b.camX, a.camX, 'the world stands still');
    await frame.evaluate(() => window.dispatchEvent(new Event('focus')));
    await startDodger(page);
    await sleep(300);
    const c = await stateOf(page);
    assert.equal(c.paused, false);
    assert.ok(c.runClock > a.runClock + 0.1, 'it runs on');
    // a question is up: the clock of the server does not wait for anything
    await quick(page);
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'play', null, { timeout: 30000 });
    const left = (await stateOf(page)).timeLeft;
    await frame.evaluate(() => window.dispatchEvent(new Event('blur')));
    await sleep(700);
    const d = await stateOf(page);
    assert.equal(d.paused, false, 'no pause while a question is up');
    assert.ok(d.timeLeft < left - 0.5, 'the countdown went on');
    assert.match(await frame.locator('#note').innerText(), /게임 화면을 한 번 눌러 주세요/);
    stopDodger(page);
  });
});

describe('hazards, hearts and rewards', () => {
  it('a hit costs a heart, the character blinks and is protected for a while (a second hazard in that time does nothing), the world stumbles', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await course(page, ['cactusS', 'pipeS']);
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    const samples = await watch(page, (s) => s.hp < 3, { timeout: 8000 });
    assert.equal(samples.at(-1).hp, 2, 'one heart is gone');
    assert.equal(await frame.locator('#hearts .heart.is-lost').count(), 1);
    assert.equal(await frame.locator('#stat-hp').getAttribute('aria-label'), '목숨 2 / 3');
    const hurt = (await recorded(page, 'hurt')).at(-1);
    assert.deepEqual([hurt.hp, hurt.reason], [2, 'cactus']);
    const during = await watch(page, (s) => s.player.invul <= 0, { timeout: 5000 });
    assert.ok(during.length > 10, 'it was protected for a while');
    assert.ok(during.slice(0, -1).every((s) => s.hp === 2), 'no second heart lost while protected');
    assert.ok(during.some((s) => s.pose === 'hit'), 'the hurt face');
    assert.ok(Math.min(...samples.concat(during).map((s) => s.speed)) < 100, 'the world slowed down for a moment');
  });

  it('a high bat hits a character that stands up (and is passed by ducking: the next test)', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await course(page, ['batHigh']);
    await startRun(page, { dodge: false });
    await watch(page, (s) => s.hp === 2, { timeout: 8000 });
    assert.deepEqual((await recorded(page, 'hurt')).map((e) => e.reason), ['bat']);
  });

  it('a slime can be stomped from above (no heart lost, the dodge count goes up by 3, a "밟았다!" pop); a high bat is passed by ducking; a pit is jumped across; nothing hurts', async () => {
    // a stomp only lands when the feet pass 2–8 px above the slime within one game tick (3 px): the learner is timed to it, and one of a few tries is enough (the jump, not the game, is what misses)
    const tries = [];
    for (let attempt = 1; attempt <= 4; attempt++) {
      const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
      await openGame(page, h.env.base);
      await course(page, ['slime', 'batHigh', 'pit', 'log']);
      await startRun(page, { stomp: true });
      const frame = gameFrame(page);
      const poses = new Set();
      const squashed = [];
      await watch(
        page,
        (s) => {
          poses.add(s.pose);
          if (s.hazards.some((x) => x.sprite === 'slime' && x.state === 'squashed')) squashed.push(s.at);
          return s.sub === 'runin';
        },
        { ms: 25, timeout: 25000 },
      );
      const state = await stateOf(page);
      const stomps = (await recorded(page, 'stomp')).length;
      const dodges = (await recorded(page, 'dodge')).length;
      const problems = [];
      if (state.hp !== 3) problems.push('nothing hurt');
      if (stomps < 1) problems.push('the slime was stomped');
      if (squashed.length === 0) problems.push('the slime was squashed flat');
      if (!(poses.has('duck0') || poses.has('duck1'))) problems.push(`the character ducked (${[...poses].join(' ')})`);
      if (dodges < 2) problems.push('the bat and the pit were dodged');
      if (!(state.dodges >= 5)) problems.push(`the dodge count (${state.dodges}) went up by 3 for the stomp and by 1+ for each of the others`);
      if (!problems.length) assert.equal(await frame.locator('#hud-dodge').innerText(), String(Math.round(state.dodges)), 'the bar shows it');
      stopDodger(page);
      await page.context().close();
      tries.push(problems);
      if (!problems.length) return;
    }
    assert.fail(`no stomp in 4 tries: ${JSON.stringify(tries)}`);
  });

  it('standing still in a pit: a heart is lost, the character falls in and is back on the ground beyond it, the pit gets a plank', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await course(page, ['pit']);
    await startRun(page, { dodge: false });
    const samples = await watch(page, (s) => s.hazards.some((x) => x.kind === 'pit' && x.bridged), { timeout: 12000 });
    assert.ok(samples.find((s) => s.player.pitFall), 'the character was in the pit');
    assert.equal(samples.at(-1).hp, 2, 'the fall cost one heart');
    assert.deepEqual((await recorded(page, 'hurt')).map((e) => e.reason), ['pit']);
    const back = await watch(page, (s) => s.player.onGround && !s.player.pitFall, { timeout: 4000 });
    assert.ok(back.at(-1).player.y <= (await stateOf(page)).view.gy + 0.5, 'back on the ground');
  });
});

describe('no heart left', () => {
  it('a game over of the screen alone: no judge, no round ticket, the card says where it stopped; the server run is reset by the NEXT start and the best score stays; the next attempt counts normally', async () => {
    const { page, user } = await h.player({ viewport: { width: 1280, height: 720 } });
    const posts = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes(`/api/challenges/${ID}`)) posts.push(request.url().split(`${ID}`)[1]);
    });
    await openGame(page, h.env.base);
    const frame = gameFrame(page);
    await quick(page);
    await startRun(page, { dodge: false });
    // two right answers first: the server holds a run at 2 and a best of 2 rounds
    await playRound(page, 1);
    await nextQuestion(page);
    await playRound(page, 2);
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.equal((await h.serverOf(user)).row.state.doneActions, 2);
    // now a long stretch of cacti and a character that does not move: three hits take all three hearts
    await course(page, ['cactusS'], { hazards: true, runSeconds: 20 });
    await frame.locator('#btn-next').click();
    const before = posts.length;
    const judges = (await recorded(page, 'judge')).length;
    const rounds = (await recorded(page, 'round')).length;
    await frame.waitForFunction(() => window.HL_GAME.state.sub === 'down', null, { timeout: 35000 });
    const hurt = await recorded(page, 'hurt');
    assert.equal(hurt.length, 3, 'three hits');
    assert.deepEqual(hurt.map((e) => e.hp), [2, 1, 0]);
    assert.ok((await recorded(page, 'down')).length === 1);
    await frame.waitForFunction(() => window.HL_GAME.state.pose.startsWith('dead'), null, { timeout: 3000 });
    await frame.locator('#overlay-down.visible').waitFor({ timeout: 10000 });
    const card = await frame.locator('#overlay-down').innerText();
    assert.match(card, /쓰러졌어요/);
    assert.match(card, /문제 3번을 만나기 전에 장애물에 3번 부딪혔어요\. 목숨\(♥\)을 모두 잃었어요\. 이번에는 2문제를 맞혔고, 내 최고는 2문제예요/);
    assert.match(card, /점수\(최고 점수\)는 줄지 않아요/);
    assert.equal((await recorded(page, 'judge')).length, judges, 'nothing was judged');
    assert.equal((await recorded(page, 'round')).length, rounds, 'no round clock was started');
    assert.deepEqual(posts.slice(before), [], 'the server was not called at all while running into the hearts');
    assert.equal(await frame.evaluate(() => window.HL_GAME.state.phase), 'over');
    // the server still holds the run at 2 until the next start; the best score is safe
    let server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds, server.row.state.bestPoints], [2, 2, 30]);
    assert.equal(server.row.misses ?? 0, 0, 'no miss was counted: nothing was judged wrong');
    // retry: the page resets the run before the first round of the new attempt
    await frame.waitForFunction(() => !document.getElementById('btn-retry-down').disabled);
    await quick(page);
    await frame.locator('#btn-retry-down').click();
    await frame.waitForFunction(() => window.HL_GAME.events.filter((e) => e.type === 'start').length === 2 && window.HL_GAME.state.phase === 'running');
    await page.waitForFunction((n) => document.querySelector('[data-pl="saved"]')?.textContent === n, '저장된 진행 0 / 10 문제', { timeout: 15000 });
    assert.equal(await frame.evaluate(() => [window.HL_GAME.state.hp, window.HL_GAME.state.maxHp, window.HL_GAME.state.dodges, window.HL_GAME.state.streak].join()), '3,3,0,0', 'a new attempt: three hearts, nothing counted');
    server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds], [0, 2]);
    await sleep(0);
    await playRound(page, 1);
    server = await h.serverOf(user);
    assert.deepEqual([server.row.state.doneActions, server.row.state.bestRounds, server.points.total], [1, 2, 30], 'the new attempt counts, the best score stays at 30');
    assert.deepEqual(page.errors, []);
  });

  it('a right answer gives a heart back that a hazard took (up to the three there are); what a wrong answer does to the hearts: blocks-lives.e2e.mjs', async () => {
    const { page } = await h.player({ viewport: { width: 1280, height: 720 } });
    await openGame(page, h.env.base);
    await course(page, ['cactusS', 'pipeS', 'log'], { runSeconds: RUN_SECONDS, questionHazards: false });
    await startRun(page, { dodge: false });
    const frame = gameFrame(page);
    await watch(page, (s) => s.hp === 2, { timeout: 8000 });
    await startDodger(page);
    await waitForPlay(page, 1, 40000);
    const hpBefore = (await stateOf(page)).hp;
    assert.ok(hpBefore <= 2);
    await playRound(page, 1);
    await frame.locator('#overlay-correct.visible').waitFor();
    assert.equal((await stateOf(page)).hp, hpBefore + 1, 'one heart back');
    assert.equal(await frame.locator('#hearts .heart.is-lost').count(), 3 - (hpBefore + 1));
    assert.equal(await frame.locator('#stat-hp').getAttribute('aria-label'), `목숨 ${hpBefore + 1} / 3`);
    stopDodger(page);
  });
});
