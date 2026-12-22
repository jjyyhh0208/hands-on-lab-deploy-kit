import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { bestRoundsOf, newOrder, scoreFor } from '../src/game';
import { GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, parseManifest, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* The game challenge of the real bundled manifest (labs/ch-copilot-quiz-surfer → api/data/labs-index.json): 15 rounds = 15 server actions,
   every round judged by the server with the answer key in api/src/game-keys. docs/game-challenge.md */
const GAME = 'ch-copilot-quiz-surfer';
const key = GAME_KEYS.get(GAME)!;
const ROUNDS = 15;
const PER = 10; // points of one round: floor(150 / 15)
const LAST = ROUNDS - 1;
const IDS = Array.from({ length: ROUNDS }, (_, i) => 11 + i); // the question ids of the key (new ids for new questions: a stale page can never be judged against another text)
const answerOf = (qid: number) => key.questions.find((q) => q.id === qid)!.answer;
const explanationOf = (qid: number) => key.questions.find((q) => q.id === qid)!.explanation;
const entry = async (): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === GAME);
  if (!found) throw new Error(`${GAME} is not in the bundled manifest`);
  return found;
};
const FLOW = async (): Promise<[string, number][]> => buildOutline((await entry()).outline).flat.map((a) => [a.stepId, a.actionIndex]);

interface Attempt {
  attempt: string;
  order: number[];
}

describe('game challenge manifest and key', () => {
  it('is a published 150-point game challenge of 15 rounds with a per-round floor of 4 seconds', async () => {
    const game = await entry();
    expect(game).toMatchObject({ kind: 'challenge', status: 'published', challenge: { points: 150, order: 13, estMinutes: 5, minSecondsPerAction: 4, game: true } });
    expect(await FLOW()).toHaveLength(ROUNDS);
  });

  it('has a key for every question: ids 11..25, a lane for each, an explanation for each, no level (the order never follows a difficulty) and every lane is an answer', () => {
    expect(key.choices).toBe(4);
    expect(key.questions.map((q) => q.id)).toEqual(IDS);
    for (const q of key.questions) {
      expect(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices).toBe(true);
      expect(q.explanation.length).toBeGreaterThan(10);
      expect(Object.keys(q).sort()).toEqual(['answer', 'explanation', 'id']);
    }
    expect([0, 1, 2, 3].map((lane) => key.questions.filter((q) => q.answer === lane).length)).toEqual([4, 4, 4, 3]);
  });

  it('checks game.rounds against the actions and the floor against 0..60 seconds; other challenges have neither', () => {
    const base = { id: 'g', title: 'G', version: '1.0.0', kind: 'challenge', points: 10, sections: [{ id: '1-1', title: 'S', estMinutes: 5, steps: [{ id: '1-1-01', actions: 2 }] }] };
    const plain = parseManifest({ labs: [base] })[0]?.challenge;
    expect(plain?.game).toBeUndefined();
    expect(plain?.minSecondsPerAction).toBeUndefined();
    expect(parseManifest({ labs: [{ ...base, game: { entry: 'game/index.html', rounds: 2, minSecondsPerRound: 0 } }] })[0]?.challenge).toMatchObject({ game: true, minSecondsPerAction: 0 });
    expect(() => parseManifest({ labs: [{ ...base, game: { entry: 'game/index.html', rounds: 3 } }] })).toThrow(/game\.rounds/);
    for (const bad of [-1, 61, '4', null, Number.NaN]) {
      expect(() => parseManifest({ labs: [{ ...base, game: { entry: 'game/index.html', rounds: 2, minSecondsPerRound: bad } }] }), String(bad)).toThrow();
    }
  });

  it('draws all 15 questions in a new random order every time: no difficulty ramp, the first 5 change, no same right lane twice in a row', () => {
    const firstFive = new Set<string>();
    const full = new Set<string>();
    const startedWith = new Set<number>();
    const inFirstFive = new Set<number>();
    const DRAWS = 300;
    for (let i = 0; i < DRAWS; i++) {
      const order = newOrder(key);
      expect([...order].sort((a, b) => a - b)).toEqual(IDS); // every question exactly once
      expect(order.some((id, k) => k > 0 && answerOf(id) === answerOf(order[k - 1]!))).toBe(false);
      firstFive.add([...order.slice(0, 5)].sort((a, b) => a - b).join(','));
      full.add(order.join(','));
      startedWith.add(order[0]!);
      for (const id of order.slice(0, 5)) inFirstFive.add(id);
    }
    expect(firstFive.size).toBeGreaterThan(DRAWS / 2); // 3,003 possible sets: the old "5 easy ones first" gave exactly 1
    expect(full.size).toBeGreaterThan(DRAWS - 5);
    expect(startedWith.size).toBeGreaterThan(10);
    expect([...inFirstFive].sort((a, b) => a - b)).toEqual(IDS); // any question can open the run, also the old "hard" ones
  });

  it('twenty draws in a row: the first 5 questions are not the same set, and two draws rarely agree on a position', () => {
    const orders = Array.from({ length: 20 }, () => newOrder(key));
    const sets = new Set(orders.map((order) => [...order.slice(0, 5)].sort((a, b) => a - b).join(',')));
    expect(sets.size).toBeGreaterThan(1);
    let same = 0;
    let pairs = 0;
    for (let i = 0; i < orders.length; i++) {
      for (let j = i + 1; j < orders.length; j++) {
        pairs++;
        same += orders[i]!.filter((id, k) => id === orders[j]![k]).length;
      }
    }
    expect(same / pairs).toBeLessThan(3); // two random orders of 15 agree on 1 position on average
  });

  it('a level still orders a key that has levels; a key without levels is shuffled as a whole', () => {
    const plain = { choices: 4, questions: [1, 2, 3, 4, 5, 6].map((id) => ({ id, answer: id % 4, explanation: 'x' })) };
    const order = newOrder(plain);
    expect([...order].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    const leveled = { choices: 4, questions: [1, 2, 3, 4, 5, 6].map((id) => ({ id, answer: id % 4, explanation: 'x', level: id > 3 ? 1 : 2 })) };
    for (let i = 0; i < 30; i++) expect(newOrder(leveled).map((id) => (id > 3 ? 1 : 2))).toEqual([1, 1, 1, 2, 2, 2]);
  });
});

describe.each(storeKinds)('game challenge, judged by the server (%s)', (kind) => {
  const setup = async (options: { env?: Record<string, string>; catalog?: StaticLabCatalog } = {}) =>
    harness({ kind, accounts: true, catalog: options.catalog ?? new StaticLabCatalog([await entry()]), env: options.env });

  const attemptOf = async (h: Harness, token: string): Promise<Attempt> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
    expect(res.status).toBe(200);
    return res.body as Attempt;
  };
  /** Round i (0-based) of an attempt; the right lane unless `lane` is given. */
  const round = async (h: Harness, token: string, a: Attempt, i: number, lane?: number, patch: Record<string, unknown> = {}) => {
    const flow = await FLOW();
    return h.call('POST', `/api/challenges/${GAME}/progress`, {
      token,
      body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], lane: lane ?? answerOf(a.order[i]!), ...patch },
    });
  };
  const play = async (h: Harness, token: string, a: Attempt, gapMs: number, count = ROUNDS) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push(await round(h, token, a, i));
      h.clock.advance(gapMs);
    }
    return out;
  };
  const wrongLane = (qid: number) => (answerOf(qid) + 1) % key.choices;

  it('hands out a signed attempt with the question order; every call is a new random order', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const b = await attemptOf(h, token);
    expect(a.attempt).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect([...a.order].sort((x, y) => x - y)).toEqual(IDS);
    expect(a.order.join()).not.toBe(b.order.join());
    expect(JSON.stringify(a)).not.toContain('explanation');
    // the page must not be able to read the answers out of the attempt either
    const payload = Buffer.from(a.attempt.split('.')[0]!, 'base64url').toString();
    expect(payload).not.toMatch(/answer|explanation/);
    expect((await h.call('POST', `/api/challenges/${GAME}/game/attempt`)).status).toBe(401);
  });

  it('a retry after a wrong answer and a new attempt after a full run are each drawn fresh: never the order of the attempt before', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const orders: string[] = [];
    const first = await attemptOf(h, token);
    orders.push(first.order.join());
    await play(h, token, first, 7000, 2);
    const wrong = await round(h, token, first, 2, wrongLane(first.order[2]!)); // a wrong answer: the run is back at round 1
    expect(wrong.body.judge.correct).toBe(false);
    h.clock.advance(7000);
    const retry = await attemptOf(h, token);
    orders.push(retry.order.join());
    expect((await play(h, token, retry, 7000))[LAST]?.body.completion).toMatchObject({ completed: true });
    expect((await h.call('POST', `/api/challenges/${GAME}/restart`, { token })).status).toBe(200);
    const replay = await attemptOf(h, token);
    orders.push(replay.order.join());
    expect(new Set(orders).size).toBe(3);
    // the points do not depend on which order was drawn: 15 rounds of 10, 150 in all
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ challengeId: GAME, points: 150, bestRounds: ROUNDS })]);
  });

  it('pays 150 for 15 right answers at game pace (10 per round, raised round by round); the verdict of every round carries the answer and the explanation', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const results = await play(h, token, a, 7000);
    results.forEach((res, i) => {
      expect(res.status).toBe(200);
      expect(res.body.judge).toEqual({ correct: true, answer: answerOf(a.order[i]!), explanation: explanationOf(a.order[i]!) });
      expect(res.body.challenge.state).toMatchObject({ bestRounds: i + 1, bestPoints: (i + 1) * PER, pointsAwarded: (i + 1) * PER });
      expect(res.body.points.total).toBe((i + 1) * PER);
      expect(res.body.completion === undefined).toBe(i < LAST); // only the last round of a run carries `completion`
    });
    // the last request added the last 10 points; the total is the whole best score
    expect(results[LAST]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: PER, totalPoints: 150 });
    expect(results[LAST]?.body.challenge.state).toMatchObject({ status: 'completed', completed: true, runFinished: true, bestRounds: ROUNDS, bestPoints: 150, percent: 100 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ challengeId: GAME, points: 150, bestRounds: ROUNDS })]);

    expect((await h.call('POST', `/api/challenges/${GAME}/restart`, { token })).status).toBe(200);
    const again = await play(h, token, await attemptOf(h, token), 7000);
    expect(again[LAST]?.body.completion).toMatchObject({ awarded: false, pointsAwarded: 0, totalPoints: 150, reason: 'already_completed' });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 150, bestRounds: ROUNDS })]);
  });

  it('refuses the old way — a plain action, miss or hint without a judged round — and records nothing', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const flow = await FLOW();
    for (const event of ['action', 'miss', 'hint']) {
      const res = await h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]![0], actionIndex: 0, event } });
      expect([res.status, res.body.code]).toEqual([400, 'judge_required']);
    }
    // the attacker's script from before: ten serial actions at the right pace, no answers
    for (const [stepId, actionIndex] of flow) {
      expect((await h.chProgress(token, GAME, [stepId, actionIndex])).status).toBe(400);
      h.clock.advance(7000);
    }
    expect(await h.store.getProgress(guid(1), GAME)).toBeNull();
    expect(await h.store.listLedger(guid(1))).toEqual([]);
  });

  it('cannot be completed without the answers: always the wrong lane never pays and never gets past round 1', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let k = 0; k < 6; k++) {
      const res = await round(h, token, a, 0, wrongLane(a.order[0]!));
      expect(res.status).toBe(200);
      expect(res.body.judge.correct).toBe(false);
      expect(res.body.challenge.state).toMatchObject({ doneActions: 0, completed: false });
      h.clock.advance(7000);
    }
    expect(await h.store.listLedger(guid(1))).toEqual([]);
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 6, runStartedAt: '' });
  });

  it('a wrong answer is a miss and sends the run back to round 1 — the lanes of one round cannot be tried one after another; the rounds before it stay as the best score', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      expect((await round(h, token, a, i)).status).toBe(200);
      h.clock.advance(7000);
    }
    const wrong = await round(h, token, a, 3, wrongLane(a.order[3]!));
    expect(wrong.status).toBe(200);
    expect(wrong.body.judge).toEqual({ correct: false, answer: answerOf(a.order[3]!), explanation: explanationOf(a.order[3]!) });
    // the run is back at round 1, the 3 rounds that were right are the best score so far (in progress, not completed)
    expect(wrong.body.challenge.state).toMatchObject({ doneActions: 0, status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 3 * PER, pointsAwarded: 3 * PER });
    expect(wrong.body.points.total).toBe(3 * PER);
    expect(wrong.body.cursor).toMatchObject({ stepId: (await FLOW())[0]![0] });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1, runStartedAt: '' });

    // round 4 again (the "other lane" attempt) is not possible any more: the server expects round 1
    const retry = await round(h, token, a, 3, answerOf(a.order[3]!));
    expect([retry.status, retry.body.code]).toEqual([409, 'cursor_mismatch']);

    // a new attempt from the start works and the miss of the first one is cleared by the restart
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const second = await attemptOf(h, token);
    const done = await play(h, token, second, 7000);
    expect(done[LAST]?.body.completion).toMatchObject({ awarded: true, pointsAwarded: PER, totalPoints: 150 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ misses: 0 });
  });

  it('best score: every right round raises it, a worse attempt changes nothing, a better one adds only the difference; completed only at a full score', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const ledgerOf = async () => (await h.store.getLedger(guid(1), GAME))!;
    const account = async () => (await h.call('GET', '/api/account', { token })).body.points;
    const stateOf = async () => (await h.call('GET', `/api/challenges/${GAME}`, { token })).body.challenge.state;
    const attempt = async (right: number) => {
      // `right` right rounds, then (when not the whole run) a wrong one
      await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
      const a = await attemptOf(h, token);
      for (let i = 0; i < right; i++) {
        expect((await round(h, token, a, i)).status).toBe(200);
        h.clock.advance(7000);
      }
      if (right < ROUNDS) expect((await round(h, token, a, right, wrongLane(a.order[right]!))).body.judge.correct).toBe(false);
      h.clock.advance(7000);
    };

    expect(await stateOf()).toMatchObject({ status: 'not_started', bestRounds: 0, bestPoints: 0, completed: false });
    await attempt(3);
    expect(await ledgerOf()).toMatchObject({ points: 30, bestRounds: 3 });
    expect(await account()).toEqual({ total: 30, challengesCompleted: 0 });
    expect(await stateOf()).toMatchObject({ status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 30, percent: 20, pointsAwarded: 30 });
    const firstAt = (await ledgerOf()).awardedAt;

    await attempt(2); // worse: nothing changes (the row is not even rewritten)
    expect(await ledgerOf()).toMatchObject({ points: 30, bestRounds: 3, awardedAt: firstAt });
    await attempt(3); // the same: nothing changes
    expect(await ledgerOf()).toMatchObject({ points: 30, awardedAt: firstAt });
    await attempt(0); // wrong at once: still 30
    expect(await account()).toEqual({ total: 30, challengesCompleted: 0 });

    await attempt(6); // better: 60 — the total grows by the difference, not by the whole run
    expect(await ledgerOf()).toMatchObject({ points: 60, bestRounds: 6 });
    expect(await account()).toEqual({ total: 60, challengesCompleted: 0 });
    expect(await h.store.listLedger(guid(1))).toHaveLength(1);

    await attempt(ROUNDS); // a full score completes it: 150 in all, one row
    expect(await ledgerOf()).toMatchObject({ points: 150, bestRounds: ROUNDS });
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
    expect(await stateOf()).toMatchObject({ status: 'completed', completed: true, bestRounds: ROUNDS, bestPoints: 150, percent: 100 });
    const doneAt = (await ledgerOf()).awardedAt;
    await attempt(4); // nothing can lower it any more
    await attempt(ROUNDS);
    expect(await ledgerOf()).toMatchObject({ points: 150, bestRounds: ROUNDS, awardedAt: doneAt });
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
  });

  it('best score: the same round sent many times at once raises the ledger once; the total is exactly the best score', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      await round(h, token, a, i);
      h.clock.advance(7000);
    }
    await round(h, token, a, 3, wrongLane(a.order[3]!)); // best 30, run back at 0
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      await round(h, token, b, i); // still 30: no raise
      h.clock.advance(7000);
    }
    // round 4 of this run is a new best: eight identical requests at once
    const burst = await Promise.all(Array.from({ length: 8 }, () => round(h, token, b, 3)));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(1);
    expect(burst.filter((r) => r.status === 409)).toHaveLength(7);
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 40, bestRounds: 4 })]);
    expect((await h.call('GET', '/api/account', { token })).body.points.total).toBe(40);

    // and many users at once never touch each other's score
    const many = await Promise.all(
      [2, 3, 4, 5].map(async (n) => {
        const t = h.userToken(n);
        const x = await attemptOf(h, t);
        for (let i = 0; i < n; i++) {
          await round(h, t, x, i);
          h.clock.advance(7000);
        }
        return (await h.call('GET', '/api/account', { token: t })).body.points.total;
      }),
    );
    expect(many).toEqual([20, 30, 40, 50]);
  });

  it('best score: a ledger row from before best scores (150 points, no bestRounds) is a full score — completed, total and state unchanged', async () => {
    const h = await setup();
    const token = h.userToken(1);
    await h.store.insertLedger({ userId: guid(1), challengeId: GAME, points: 150, awardedAt: '2026-12-01T01:00:00.000Z', durationSec: 80, labVersion: '1.0.0' });
    const state = (await h.call('GET', `/api/challenges/${GAME}`, { token })).body;
    expect(state.challenge.state).toMatchObject({ status: 'completed', completed: true, completedAt: '2026-12-01T01:00:00.000Z', pointsAwarded: 150, bestRounds: ROUNDS, bestPoints: 150, percent: 100 });
    expect(state.points.total).toBe(150);
    expect((await h.call('GET', '/api/account', { token })).body.points).toEqual({ total: 150, challengesCompleted: 1 });

    // a new run that ends early never lowers it or rewrites it
    const a = await attemptOf(h, token);
    await round(h, token, a, 0);
    h.clock.advance(7000);
    const wrong = await round(h, token, a, 1, wrongLane(a.order[1]!));
    expect(wrong.body.challenge.state).toMatchObject({ status: 'completed', completed: true, bestPoints: 150 });
    expect(await h.store.listLedger(guid(1))).toEqual([{ userId: guid(1), challengeId: GAME, points: 150, awardedAt: '2026-12-01T01:00:00.000Z', durationSec: 80, labVersion: '1.0.0' }]);
    expect(wrong.body.points.total).toBe(150);
  });

  it('growing from 10 to 15 questions: a 10-question full score stays full; a partial 10-question row keeps its points and only a better run raises it', async () => {
    const h = await setup();
    // two learners from the 10-question days: a full score written with bestRounds 10, and 3 of 10 rounds = 45 points
    await h.store.insertLedger({ userId: guid(1), challengeId: GAME, points: 150, awardedAt: '2026-12-01T01:00:00.000Z', durationSec: 80, labVersion: '1.0.0', bestRounds: 10 });
    await h.store.insertLedger({ userId: guid(2), challengeId: GAME, points: 45, awardedAt: '2026-12-01T02:00:00.000Z', durationSec: 20, labVersion: '1.0.0', bestRounds: 3 });
    const full = (await h.call('GET', `/api/challenges/${GAME}`, { token: h.userToken(1) })).body;
    expect(full.challenge.state).toMatchObject({ status: 'completed', completed: true, bestRounds: ROUNDS, bestPoints: 150 });
    expect(full.points.total).toBe(150);

    const token = h.userToken(2);
    expect((await h.call('GET', `/api/challenges/${GAME}`, { token })).body.challenge.state).toMatchObject({ status: 'in_progress', completed: false, bestRounds: 5, bestPoints: 45 });
    const a = await attemptOf(h, token);
    const results = await play(h, token, a, 7000, 5);
    expect(results.map((r) => r.body.challenge.state.bestPoints)).toEqual([45, 45, 45, 45, 50]); // 4 rounds = 40 < 45: nothing; the 5th round is a new best
    expect(await h.store.listLedger(guid(2))).toEqual([expect.objectContaining({ points: 50, bestRounds: 5 })]);
    expect(results[4]?.body.points.total).toBe(50);
  });

  it('best score: the floor applies to the rounds reached — a run faster than 4 s per round is not credited, even for a partial score', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const results = await play(h, token, a, 1000, 5); // 1 s per round: round 1 is fine (no gap yet), later rounds are too fast
    expect(results.map((r) => r.body.challenge.state.bestPoints)).toEqual([PER, PER, PER, PER, PER]);
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: PER, bestRounds: 1 })]);
    // the same run at game pace is credited
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    const paced = await play(h, token, b, 4000, 5);
    expect(paced.map((r) => r.body.challenge.state.bestPoints)).toEqual([10, 20, 30, 40, 50]);
  });

  it('scoring helpers: floor(points × rounds ÷ total); a row at full points or without bestRounds is full whatever the round count is', () => {
    expect([0, 1, 7, 10].map((r) => scoreFor(150, r, 10))).toEqual([0, 15, 105, 150]);
    expect([0, 1, 7, 14, 15].map((r) => scoreFor(150, r, 15))).toEqual([0, 10, 70, 140, 150]);
    expect(scoreFor(100, 7, 15)).toBe(46);
    expect(scoreFor(150, 99, 10)).toBe(150);
    expect(scoreFor(150, -3, 10)).toBe(0);
    const info = (total: number) => ({ total, entry: { challenge: { points: 150 } } });
    expect(bestRoundsOf(info(15), null)).toBe(0);
    expect(bestRoundsOf(info(15), { points: 150 })).toBe(15); // before best scores existed
    expect(bestRoundsOf(info(15), { points: 150, bestRounds: 10 })).toBe(15); // a 10-question full score is a full score of 15 questions
    expect(bestRoundsOf(info(15), { points: 90, bestRounds: 9 })).toBe(9);
    // the number of rounds changed after a partial row was written (3 of 10 = 45 points): the points never move, the rounds are what they now stand for
    expect(bestRoundsOf(info(15), { points: 45, bestRounds: 3 })).toBe(5);
    expect(bestRoundsOf(info(10), { points: 90, bestRounds: 99 })).toBe(6); // a bestRounds that cannot be right is read from the points
  });

  it('rejects forged, foreign, expired and out-of-order attempts and malformed rounds', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const other = await attemptOf(h, h.userToken(2));
    const code = async (pending: ReturnType<typeof round>) => {
      const r = await pending;
      return [r.status, r.body.code];
    };

    expect(await code(round(h, token, other, 0))).toEqual([400, 'attempt_invalid']); // another user's attempt
    const [body, sig] = a.attempt.split('.') as [string, string];
    const swapped = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), o: [...a.order].reverse() })).toString('base64url');
    expect(await code(round(h, token, a, 0, undefined, { attempt: `${swapped}.${sig}` }))).toEqual([400, 'attempt_invalid']); // order edited
    expect(await code(round(h, token, a, 0, undefined, { attempt: `${body}.${sig.slice(0, -2)}AA` }))).toEqual([400, 'attempt_invalid']); // signature
    for (const attempt of [undefined, '', 'x', 'a.b', 42, 'x'.repeat(3000)]) expect(await code(round(h, token, a, 0, undefined, { attempt })), String(attempt)).toEqual([400, 'attempt_invalid']);
    expect(await code(round(h, token, a, 0, undefined, { question: a.order[1] }))).toEqual([400, 'question_mismatch']); // another question than the order says
    expect(await code(round(h, token, a, 0, undefined, { question: 99 }))).toEqual([400, 'question_mismatch']);
    for (const lane of [-1, 4, 1.5, '0', null]) expect((await round(h, token, a, 0, undefined, { lane })).status, String(lane)).toBe(400);
    expect((await round(h, token, a, 0, undefined, { question: 'x' })).status).toBe(400);
    expect(await h.store.getProgress(guid(1), GAME)).toBeNull();

    h.clock.advance(25 * 3_600_000);
    expect(await code(round(h, token, a, 0))).toEqual([400, 'attempt_expired']);
  });

  it('keeps the floor: below 4 s per round no points, even though the global 0.8 s floor would allow it; the global switch 0 turns it off', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const quick = await play(h, token, await attemptOf(h, token), 3999);
    // only round 1 (no gap before it) is credited: 10 points; the whole run at 3.999 s per round is "too fast" for a score
    expect(quick[LAST]?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast', totalPoints: PER });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: PER, bestRounds: 1 })]);
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const exact = await play(h, token, await attemptOf(h, token), 4000);
    expect(exact[LAST]?.body.completion).toMatchObject({ awarded: true, pointsAwarded: PER, totalPoints: 150 });

    const off = await setup({ env: { CHALLENGE_MIN_SECONDS_PER_ACTION: '0' } });
    const instant = await play(off, off.userToken(1), await attemptOf(off, off.userToken(1)), 0);
    expect(instant[LAST]?.body.completion).toMatchObject({ awarded: true, pointsAwarded: PER, totalPoints: 150 });
  });

  it('is closed (503 game_unavailable) when a game challenge has no answer key — never open for unjudged play', async () => {
    const orphan: LabEntry = { ...(await entry()), id: 'ch-no-key' };
    const h = await setup({ catalog: new StaticLabCatalog([orphan]) });
    const token = h.userToken(1);
    for (const res of [await h.call('POST', '/api/challenges/ch-no-key/game/attempt', { token }), await h.chProgress(token, 'ch-no-key', ['1-1-01', 0])]) {
      expect([res.status, res.body.code]).toEqual([503, 'game_unavailable']);
    }
    expect((await h.call('GET', '/api/challenges/ch-no-key', { token })).status).toBe(200); // the page can still show it
  });

  it('has no attempt endpoint for a normal challenge (404)', async () => {
    const h = await setup();
    const plain = harness({ kind, accounts: true });
    expect((await plain.call('POST', '/api/challenges/ch-ok/game/attempt', { token: plain.userToken(1) })).status).toBe(404);
    expect((await h.call('POST', '/api/challenges/nope/game/attempt', { token: h.userToken(1) })).status).toBe(404);
  });

  it('shows up in the admin statistics: completed = full scores only, plus how many have a score and their average best points; the misses of failed attempts', async () => {
    const h = await setup();
    const admin = await h.adminToken();
    await play(h, h.userToken(1), await attemptOf(h, h.userToken(1)), 7000);
    const b = await attemptOf(h, h.userToken(2));
    await round(h, h.userToken(2), b, 0);
    await round(h, h.userToken(2), b, 1, wrongLane(b.order[1]!));

    const stats = await h.call('GET', '/api/admin/challenges/stats', { token: admin });
    expect(stats.status).toBe(200);
    expect(stats.body.challenges).toEqual([
      expect.objectContaining({ id: GAME, points: 150, published: true, started: 2, completed: 1, completionRate: 0.5, avgSeconds: 98, game: true, scored: 2, avgBestPoints: 80 }),
    ]);
    expect(stats.body.pointsDistribution.totalPointsAwarded).toBe(160);
    const detail = await h.call('GET', `/api/admin/users/${guid(2)}`, { token: admin });
    expect(detail.body.challenges[0]).toMatchObject({ id: GAME, misses: 1, state: { doneActions: 0, status: 'in_progress', completed: false, bestRounds: 1, bestPoints: PER } });
    expect(detail.body.points).toEqual({ total: PER, challengesCompleted: 0 });
    const list = await h.call('GET', '/api/admin/users', { token: admin });
    const rows = new Map((list.body.users as { id: string; totalPoints: number; completedChallenges: string[] }[]).map((u) => [u.id, u]));
    expect(rows.get(guid(1))).toMatchObject({ totalPoints: 150, completedChallenges: [GAME] });
    expect(rows.get(guid(2))).toMatchObject({ totalPoints: PER, completedChallenges: [] });
  });
});

describe('the answer key and the public game files agree (and the public ones have no answers)', () => {
  const dir = resolve(__dirname, '../../labs', GAME, 'game');
  it('questions.js has exactly the key ids and shows no answer or explanation', () => {
    const text = readFileSync(resolve(dir, 'questions.js'), 'utf8');
    const win: Record<string, { questions: { id: number }[] }> = {};
    new Function('window', text)(win);
    const shown = Object.values(win)[0]!.questions;
    expect(shown.map((q) => q.id)).toEqual(key.questions.map((q) => q.id));
    expect(text).not.toMatch(/\banswer\b\s*:/);
    for (const q of key.questions) expect(text).not.toContain(q.explanation);
  });
});
