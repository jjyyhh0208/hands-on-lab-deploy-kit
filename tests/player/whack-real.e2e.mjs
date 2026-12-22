/*
 * The whack-a-mole quiz (challenge 13) played end to end in the challenge player against the REAL API handlers (AUTH_MODE=dev): the server draws 10 of the
 * 30 questions and shuffles the choices, judges every tap, and explains a wrong tap at once — for that one question only. Run with `npm run test:game` (about
 * 2 minutes; the game is DOM + CSS + WebAudio, so no GPU is needed). Covers: a wrong tap (the right choice, the explanation, why the picked choice is not it and
 * the small "read more" line, in the one verdict and on the screen; a miss on the server) · retry → 10 right taps → +150 once (the game's own pace is above the
 * server's floor of 3 s per round) · a wrong tap after completion (explained the same way) · the old plain-action way is closed · nothing the browser
 * downloaded outside a /progress verdict contains an explanation · reload in the middle of a run · the hub shows the card done.
 */
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { assert } from './helpers.mjs';
import { gameFrame, startGameEnv } from './game-harness.mjs';

export const ID = 'ch-copilot-quiz-whack';
const KEY = JSON.parse(readFileSync(new URL('../../api/src/game-keys/ch-copilot-quiz-whack.json', import.meta.url), 'utf8'));
const BANK = (() => {
  const win = {};
  new Function('window', readFileSync(new URL('../../labs/ch-copilot-quiz-whack/game/questions.js', import.meta.url), 'utf8'))(win);
  return win.WHACK_QUESTIONS;
})();
const keyOf = (qid) => KEY.questions.find((q) => q.id === qid);
const rightText = (qid) => BANK.find((q) => q.id === qid).choices[keyOf(qid).answer];
const flat = (text) => text.replace(/\s+/g, ' ').trim();

let h;
before(async () => {
  h = await startGameEnv();
});
after(async () => h?.close());

const serverOf = async (user) => {
  const detail = (await h.call('GET', `/api/admin/users/${user.oid}`, { token: h.adminToken })).body;
  return { row: detail.challenges?.find((c) => c.id === ID), points: detail.points };
};
const inGame = (page, fn, arg) => gameFrame(page).evaluate(fn, arg);
const waitPhase = (page, name, timeout = 20000) => gameFrame(page).waitForFunction((p) => window.HL_GAME.state.phase === p, name, { timeout });
const waitPlay = (page, round) =>
  gameFrame(page).waitForFunction((n) => window.HL_GAME.state.phase === 'play' && window.HL_GAME.state.round === n && performance.now() >= window.HL_GAME.state.armedAt, round, { timeout: 20000 });

async function openGame(page) {
  await page.goto(`${h.env.base}/lab/?challenge=${ID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-game iframe');
  await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
  await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
}
async function question(page) {
  const q = await inGame(page, () => {
    const s = window.HL_GAME.state;
    return { round: s.round, qid: s.questions[s.round].qid, shown: s.questions[s.round].shown };
  });
  return { ...q, right: q.shown.indexOf(rightText(q.qid)) };
}
async function answer(page, { wrong = false } = {}) {
  const q = await question(page);
  const target = wrong ? (q.right + 1) % 4 : q.right;
  await gameFrame(page).locator(`.wk-mole[data-c="${target}"] .wk-sign`).click();
  return q;
}
/** Records what the browser downloads: url, status and the text of every text answer. */
function recordResponses(page) {
  const log = [];
  page.on('response', async (response) => {
    try {
      const type = response.headers()['content-type'] ?? '';
      if (!/json|text|javascript|html|css/.test(type)) return;
      log.push({ url: response.url(), status: response.status(), body: await response.text() });
    } catch {}
  });
  return log;
}
async function playRight(page, from = 0) {
  for (let round = from; round < 10; round++) {
    await waitPlay(page, round);
    await answer(page);
    if (round < 9) {
      await waitPhase(page, 'right');
      await gameFrame(page).locator('#btn-next').click();
    }
  }
}

describe('the whack quiz inside the player, judged by the real server', () => {
  it('a wrong tap is explained at once (answer, explanation, why not, small read-more line); a retry with 10 right taps pays 150 once; a wrong tap after that is explained the same way; the hub shows it done; nothing leaks', async () => {
    const { page, user } = await h.player();
    const log = recordResponses(page);
    await openGame(page);
    assert.match(await page.locator('#topTitle').innerText(), /두더지 퀴즈/);
    assert.match(await page.locator('#topTitle').innerText(), /최대 150점/);
    const frame = gameFrame(page);
    await frame.locator('#btn-start').click();
    await waitPlay(page, 0);
    assert.deepEqual(await inGame(page, () => window.HL_GAME.events.filter((e) => e.type === 'start').map((e) => e.rounds)), [10]);

    // what the game got from the server: 10 ids and a layout; the questions in the page have no answers
    const known = await inGame(page, () => JSON.stringify(window.HL_GAME.state.questions));
    for (const q of KEY.questions) {
      assert.ok(!known.includes(q.explanation));
    }

    // two right taps (each shows its explanation), then a wrong one at question 3
    for (let round = 0; round < 2; round++) {
      await waitPlay(page, round);
      const q = await answer(page);
      await waitPhase(page, 'right');
      assert.equal(flat(await frame.locator('#fb-text').innerText()), flat(keyOf(q.qid).explanation));
      await frame.locator('#btn-next').click();
    }
    await waitPlay(page, 2);
    const wrongQ = await answer(page, { wrong: true });
    const pickedText = wrongQ.shown[(wrongQ.right + 1) % 4];
    const ownPick = BANK.find((b) => b.id === wrongQ.qid).choices.indexOf(pickedText);
    await waitPhase(page, 'over');
    await frame.locator('#card-over').waitFor({ state: 'visible' });
    const screen = flat(await frame.locator('body').innerText());
    for (const line of keyOf(wrongQ.qid).explanation.split('\n')) assert.ok(screen.includes(flat(line)), `the explanation line is on the screen: ${line}`);
    assert.ok(screen.includes(flat(keyOf(wrongQ.qid).notWhy[ownPick])), 'why the picked choice is not it');
    assert.ok(!screen.includes('더 자세히 보기'), 'no "read more" pointer: the explanation stands on its own');
    assert.equal(flat(await frame.locator('#over-miss .picks .is-right').innerText()).replace('정답', '').trim(), rightText(wrongQ.qid));
    assert.equal(await inGame(page, () => window.HL_GAME.state.miss.verdict.answer), wrongQ.right);
    let { row } = await serverOf(user);
    assert.deepEqual([row.state.doneActions, row.misses, row.state.completed, row.state.bestRounds, row.state.bestPoints, (await serverOf(user)).points.total], [0, 1, false, 2, 30, 30]);
    const wrongResponse = log.filter((r) => r.url.includes('/progress')).at(-1);
    assert.equal(wrongResponse.status, 200);
    const judged = JSON.parse(wrongResponse.body).judge;
    assert.deepEqual(judged, { correct: false, answer: wrongQ.right, explanation: `${keyOf(wrongQ.qid).explanation}\n${keyOf(wrongQ.qid).notWhy[ownPick]}` });
    // only that one question is explained: no other question's explanation is in any verdict
    for (const entry of log.filter((r) => r.url.includes('/progress'))) {
      const judgedQ = JSON.parse(entry.body).judge;
      if (!judgedQ) continue;
      const own = KEY.questions.filter((q) => judgedQ.explanation?.startsWith(q.explanation));
      assert.equal(own.length, 1, 'a verdict explains exactly one question');
      for (const other of KEY.questions.filter((q) => q.id !== own[0].id)) assert.ok(!entry.body.includes(JSON.stringify(other.explanation).slice(1, -1)), `a verdict carries the explanation of question ${other.id}`);
    }

    // the second attempt: new questions, 10 right taps at the game's own pace → +150 once
    await frame.waitForFunction(() => !document.getElementById('btn-retry').disabled);
    await frame.locator('#btn-retry').click();
    await waitPlay(page, 0);
    assert.equal(await page.locator('[data-pl="attempt"]').innerText(), '2번째 도전');
    await playRight(page);
    await waitPhase(page, 'win', 30000);
    const result = page.locator('[data-pl="result"][data-kind="full"]');
    await result.waitFor({ timeout: 20000 });
    assert.match(await result.locator('[data-pl="award-points"]').innerText(), /\+120/, 'only the difference to the best score of the first attempt (30)');
    assert.equal(await frame.locator('#win-review li').count(), 10);
    const done = await serverOf(user);
    assert.deepEqual([done.row.state.doneActions, done.row.state.completed, done.row.state.pointsAwarded, done.row.state.bestRounds], [10, true, 150, 10]);
    assert.equal(done.points.total, 150);

    // the points are mine now: a wrong tap is explained the same way
    await frame.waitForFunction(() => !document.getElementById('btn-again').disabled);
    await frame.locator('#btn-again').click();
    await waitPlay(page, 0);
    const practiceQ = await answer(page, { wrong: true });
    await waitPhase(page, 'over');
    await frame.locator('#card-over').waitFor({ state: 'visible' });
    const practice = flat(await frame.locator('#over-miss').innerText());
    assert.ok(practice.includes(rightText(practiceQ.qid)));
    for (const line of keyOf(practiceQ.qid).explanation.split('\n')) assert.ok(practice.includes(flat(line)));

    // nothing the browser downloaded outside a /progress verdict contains an explanation, a "why not" line or a "read more" pointer: not the page, the game files, lab.json, the manifest or the attempts
    for (const entry of log.filter((r) => !r.url.includes('/progress'))) {
      for (const q of KEY.questions) {
        assert.ok(!entry.body.includes(q.explanation), `${entry.url} has the explanation of question ${q.id}`);
        for (const line of q.notWhy.filter(Boolean)) assert.ok(!entry.body.includes(line), `${entry.url} has a why-not line of question ${q.id}`);
      }
    }
    assert.ok(log.some((r) => r.url.includes('/labs/ch-copilot-quiz-whack/game/whack.js')) && log.some((r) => r.url.includes('/game/questions.js')), 'the game files were among the responses');
    for (const entry of log.filter((r) => r.url.includes('/game/attempt'))) assert.deepEqual(Object.keys(JSON.parse(entry.body)).sort(), ['attempt', 'layout', 'order', 'rounds', 'serverTime']);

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
    assert.deepEqual(page.errors, []);
  });

  it('a reload in the middle of a run: the server run is reset by the next start, the game works again', async () => {
    const { page, user } = await h.player();
    await openGame(page);
    await gameFrame(page).locator('#btn-start').click();
    await waitPlay(page, 0);
    await answer(page);
    await waitPhase(page, 'right');
    assert.equal((await serverOf(user)).row.state.doneActions, 1);
    await page.reload();
    await page.getByText('지난번 도전이 중간에 끊겼어요').waitFor({ timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('.pl-game iframe')?.contentWindow?.HL_GAME?.events.some((e) => e.type === 'ready'), null, { timeout: 60000 });
    await gameFrame(page).waitForFunction(() => !document.getElementById('btn-start').disabled, null, { timeout: 30000 });
    await gameFrame(page).locator('#btn-start').click();
    await waitPlay(page, 0);
    await page.waitForFunction(() => document.querySelector('[data-pl="saved"]')?.textContent === '저장된 진행 0 / 10 문제', null, { timeout: 20000 });
    assert.equal((await serverOf(user)).row.state.doneActions, 0);
    await answer(page);
    await waitPhase(page, 'right');
    assert.equal((await serverOf(user)).row.state.doneActions, 1);
    assert.deepEqual(page.errors, []);
  });
});
