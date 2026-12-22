/*
 * Slow server, whack-a-mole quiz (challenge 13, `npm run test:game`; the game is DOM + CSS + WebAudio, so no GPU is needed): the judge request goes out the moment
 * a mole is tapped and the answer is awaited while the mallet swings (0.42 s); the result is shown when BOTH are done, and "정답을 확인하는 중이에요…" only when the
 * answer is still missing at the end of the swing. Nothing is counted before the verdict. The delay (0.03 / 0.23 / 1 / 4 s per judge request) is injected on the
 * browser's way to the REAL API — the numbers are what HL_GAME.state.timing says. Contract: docs/game-challenge.md "판정이 느리게 느껴지지 않게".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { gameFrame, startGameEnv } from './game-harness.mjs';

const ID = 'ch-copilot-quiz-whack';
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-whack.json', import.meta.url), 'utf8'));
const BANK = (() => {
  const win = {};
  new Function('window', readFileSync(new URL('../../labs/ch-copilot-quiz-whack/game/questions.js', import.meta.url), 'utf8'))(win);
  return win.WHACK_QUESTIONS;
})();
const keyOf = (qid) => KEY.questions.find((q) => q.id === qid);
const rightText = (qid) => BANK.find((q) => q.id === qid).choices[keyOf(qid).answer];
const HIT_MS = 420; // whack.js: the mallet swing the result waits for

let h;
before(async () => {
  h = await startGameEnv();
});
after(async () => h?.close());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const inGame = (page, fn, arg) => gameFrame(page).evaluate(fn, arg);
/** What the server holds for this learner in the whack challenge (the harness' own serverOf looks at the surfer). */
const serverOf = async (user) => {
  const detail = (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body;
  return { row: detail.challenges?.find((c) => c.id === ID), points: detail.points };
};

/** A learner whose judge requests (POST …/progress) wait `delay.ms` before they reach the server; `seen` lists every request to that URL. */
async function slowPlayer() {
  const delay = { ms: 0 };
  const seen = [];
  const entries = new Map();
  const { page, user } = await h.player({
    routes: (context) =>
      context.route('**/api/challenges/*/progress', async (route) => {
        const request = route.request();
        const entry = { at: Date.now(), method: request.method(), auth: request.headers().authorization ?? '' };
        seen.push(entry);
        entries.set(request, entry);
        if (request.method() === 'POST') await sleep(delay.ms);
        await route.continue().catch(() => {});
      }),
  });
  page.on('response', (response) => {
    const entry = entries.get(response.request());
    if (entry) entry.status = response.status();
  });
  return { page, user, delay, seen };
}

async function openGame(page) {
  await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}
const waitPlay = (page, round) =>
  gameFrame(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round, { timeout: 20000 });
const waitPhase = (page, name, timeout = 30000) => gameFrame(page).waitForFunction((p) => window.HL_GAME.state.phase === p, name, { timeout });

/** Taps the right (or a wrong) mole of the round on screen and samples what the game counts while the verdict is on its way. */
async function tapTimed(page, { wrong = false } = {}) {
  const frame = gameFrame(page);
  const q = await inGame(page, () => {
    const s = window.HL_GAME.state;
    return { round: s.round, qid: s.questions[s.round].qid, shown: s.questions[s.round].shown };
  });
  const right = q.shown.indexOf(rightText(q.qid));
  await frame.evaluate(() => {
    window.__watch = { pill: 0, counted: [], hud: new Set(), timer: 0 };
    window.__watch.timer = setInterval(() => {
      const note = document.getElementById('note');
      if (note.classList.contains('is-on') && note.textContent.includes('정답을 확인하는 중')) window.__watch.pill += 1;
      if (window.HL_GAME.state.phase === 'asking') {
        window.__watch.counted.push(window.HL_GAME.state.done.length);
        window.__watch.hud.add(document.getElementById('hud-n').textContent);
      }
    }, 25);
  });
  await frame.locator(`.wk-mole[data-c="${wrong ? (right + 1) % 4 : right}"] .wk-sign`).click();
  return { ...q, right };
}
async function endWatch(page) {
  return inGame(page, () => {
    clearInterval(window.__watch.timer);
    return { pill: window.__watch.pill, counted: window.__watch.counted, hud: [...window.__watch.hud] };
  });
}

describe('the judge request goes out at the tap and the swing hides the wait', () => {
  it('start screen: the judge endpoint is warmed by the page (refused at once, nothing counted) while the questions are asked for', async () => {
    const { page, user, seen } = await slowPlayer();
    await openGame(page);
    const warm = seen.filter((request) => request.method === 'POST');
    assert.ok(warm.length >= 1, 'a warm-up request to the judge endpoint before the first round');
    assert.equal(warm[0].status, 401, 'refused at once (no sign-in)');
    assert.ok(!warm[0].auth.includes(user.token), 'the warm-up carries no real token');
    assert.equal((await serverOf(user)).row?.state.doneActions ?? 0, 0, 'nothing is counted');
    assert.equal(await inGame(page, () => window.HL_GAME.state.phase), 'title');
    assert.ok((await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'judge').length)) === 0, 'the game itself sent no judge before a tap');
  });

  it('server delay 0.03 / 0.23 / 1 / 4 s: in time → no wait and no "확인하는 중"; late → the result follows the answer and the note appears only after the swing; nothing is counted or shown before the verdict', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();

    const plan = [30, 230, 1000, 4000];
    const rows = [];
    for (let round = 0; round < plan.length; round++) {
      await waitPlay(page, round);
      delay.ms = plan[round];
      const before = { best: await page.locator('[data-pl="best"]').innerText(), hud: (await frame.locator('#hud-n').innerText()).trim() };
      const tapped = await tapTimed(page);
      let mid = null;
      if (plan[round] >= 1000) {
        await sleep(plan[round] / 2); // the answer is still on its way: the server has not seen the request, the game and the page have not counted it
        mid = {
          phase: await inGame(page, () => window.HL_GAME.state.phase),
          done: await inGame(page, () => window.HL_GAME.state.done.length),
          hud: (await frame.locator('#hud-n').innerText()).trim(),
          best: await page.locator('[data-pl="best"]').innerText(),
          note: await inGame(page, () => (document.getElementById('note').classList.contains('is-on') ? document.getElementById('note').textContent : '')),
          server: (await serverOf(user)).row?.state.doneActions ?? 0,
          feedbackOpen: await frame.locator('#card-feedback').isVisible(),
          prepared: await inGame(page, () => window.HL_GAME.state.preparedIndex),
        };
      }
      await waitPhase(page, 'right');
      const watch = await endWatch(page);
      const t = await inGame(page, () => ({ ...window.HL_GAME.state.timing }));
      rows.push({ round: round + 1, server: plan[round], ...t, visible: Math.max(0, t.shown - HIT_MS), pill: watch.pill });

      assert.ok(t.sent <= 20, `round ${round + 1}: the judge request left at the tap (${t.sent} ms)`);
      for (const counted of watch.counted) assert.equal(counted, round, `round ${round + 1}: counted before the verdict`);
      assert.deepEqual(watch.hud, [String(round + 1)], `round ${round + 1}: the round number moved before the verdict`);
      if (mid) {
        assert.equal(mid.phase, 'asking', `round ${round + 1}: still waiting for the server`);
        assert.equal(mid.done, round);
        assert.equal(mid.hud, before.hud);
        assert.equal(mid.best, before.best, 'the page has not raised the best score yet');
        assert.equal(mid.server, round, 'the server has not counted it yet either');
        assert.equal(mid.feedbackOpen, false, 'no result card yet');
        assert.equal(mid.prepared, round + 1, 'the next question is made ready while waiting');
        assert.match(mid.note, /정답을 확인하는 중/);
      }
      if (plan[round] <= 230) {
        assert.equal(t.checkingAt, 0, `round ${round + 1}: the answer was there when the swing ended — no "확인하는 중"`);
        assert.equal(watch.pill, 0);
        assert.ok(t.got > 0 && t.got < HIT_MS, `round ${round + 1}: the answer came in ${t.got} ms`);
        assert.ok(t.shown >= HIT_MS - 10 && t.shown < HIT_MS + 100, `round ${round + 1}: the result came with the end of the swing (${t.shown} ms)`);
      } else {
        assert.ok(t.checkingAt >= HIT_MS - 10 && t.checkingAt < HIT_MS + 250, `round ${round + 1}: the note came after the swing (${t.checkingAt} ms)`);
        assert.ok(watch.pill > 0, `round ${round + 1}: the wait says what it waits for`);
        assert.ok(t.got >= plan[round], `round ${round + 1}: the answer took ${t.got} ms for a ${plan[round]} ms delay`);
        assert.ok(t.shown >= t.got && t.shown - t.got < 150, `round ${round + 1}: the result followed the answer at once (${t.shown - t.got} ms later)`);
      }
      await frame.waitForFunction(() => !document.getElementById('btn-next').disabled, null, { timeout: 10000 });
      if (round < plan.length - 1) await frame.locator('#btn-next').click();
    }
    console.log(`whack-a-mole, judge request sent at the tap, result at the end of the ${HIT_MS} ms swing or when the answer is here:\n${rows.map((r) => `  server delay ${r.server} ms: answer after ${r.got} ms · result after ${r.shown} ms · visible wait after the swing ${Math.round(r.visible)} ms · "확인하는 중" ${r.checkingAt ? `at ${r.checkingAt} ms` : 'never'}`).join('\n')}`);
    assert.equal((await serverOf(user)).row.state.doneActions, plan.length);
  });

  it('a wrong tap on a slow server (1 s): the wrong result — answer, explanation, why not — comes after the answer, nothing was shown early, the best score keeps the rounds before it', async () => {
    const { page, user, delay } = await slowPlayer();
    await openGame(page);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();
    for (let round = 0; round < 2; round++) {
      await waitPlay(page, round);
      await tapTimed(page);
      await waitPhase(page, 'right');
      await endWatch(page);
      await frame.waitForFunction(() => !document.getElementById('btn-next').disabled, null, { timeout: 10000 });
      await frame.locator('#btn-next').click();
    }
    await waitPlay(page, 2);
    delay.ms = 1000;
    const wrongQ = await tapTimed(page, { wrong: true });
    await waitPhase(page, 'over');
    const watch = await endWatch(page);
    const t = await inGame(page, () => ({ ...window.HL_GAME.state.timing }));
    for (const counted of watch.counted) assert.equal(counted, 2, 'nothing was counted for the wrong tap');
    assert.ok(t.got >= 1000 && t.shown >= t.got, `the wrong result came after the answer (${t.got} / ${t.shown} ms)`);
    assert.ok(watch.pill > 0, 'the wait was announced');
    await frame.locator('#card-over').waitFor({ state: 'visible' });
    const miss = (await frame.locator('#over-miss').innerText()).replace(/\s+/g, ' ');
    assert.ok(miss.includes(rightText(wrongQ.qid)), 'the right answer');
    assert.ok(miss.includes(keyOf(wrongQ.qid).explanation.split('\n')[0]), 'the explanation');
    const row = (await serverOf(user)).row;
    assert.deepEqual([row.state.doneActions, row.misses, row.state.bestRounds, row.state.bestPoints], [0, 1, 2, 30]);
  });
});
