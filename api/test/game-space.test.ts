import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { disclose, issueAttempt, judgeRound, newAttempt, newOrder, readAttempt, roundsOf } from '../src/game';
import { GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, TOKEN_SECRET, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* Challenge 14 (labs/ch-copilot-quiz-space): a bank of concept questions (ids from 91) of which every attempt asks 10, five choices (Copilot · Code · Cowork · Autopilot · Copilot Studio),
   and a wrong answer that shows the right choice and an easy explanation at once (like challenge 12). Same server rules as challenge 12 (docs/game-challenge.md); the pieces below are what is new. */
const GAME = 'ch-copilot-quiz-space';
const key = GAME_KEYS.get(GAME)!;
const IDS = key.questions.map((q) => q.id);
const BANK_SIZE = IDS.length;
const FIRST_ID = 91; // the first version of this challenge used 1–30, challenge 13 uses 31–60, challenge 15 61–90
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

describe('space quiz: manifest and key', () => {
  it('is a published 150-point game challenge of 10 rounds, 3 s per round, order 15', async () => {
    expect(await entry()).toMatchObject({ kind: 'challenge', status: 'published', challenge: { points: 150, order: 15, minSecondsPerAction: 3, game: true } });
    expect(await FLOW()).toHaveLength(10);
  });

  it('has a bank of concept questions (ids from 91, at least 15, each choice has enough for 2 per attempt), 10 per attempt; the answer and the easy explanation are sent after every answer, right or wrong', () => {
    expect(key.choices).toBe(5);
    expect(key.rounds).toBe(10);
    expect(key.reveal).toBeUndefined(); // the default ('immediate'): a miss shows the right choice and the explanation too
    expect(key.shuffleChoices).toBeUndefined(); // the five names keep their fixed numbers 0..4; only the place of the meteors is shuffled by the game
    expect(roundsOf(key)).toBe(10);
    expect(BANK_SIZE).toBeGreaterThanOrEqual(15);
    expect(IDS).toEqual(Array.from({ length: BANK_SIZE }, (_, i) => FIRST_ID + i));
    for (let choice = 0; choice < 5; choice++) expect(key.questions.filter((q) => q.answer === choice).length, `choice ${choice}`).toBeGreaterThanOrEqual(3);
    for (const q of key.questions) {
      const lines = q.explanation.split('\n');
      expect(lines.length, `question ${q.id}: 2–3 short lines`).toBeGreaterThanOrEqual(2);
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const line of lines) expect(line.length, `question ${q.id}: "${line}"`).toBeLessThanOrEqual(75);
    }
  });

  it('draws 10 of the bank, two of each choice, never the same choice twice in a row — and a different set every time', () => {
    const sets = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const order = newOrder(key);
      expect(order).toHaveLength(10);
      expect(new Set(order).size).toBe(10);
      expect(order.every((id) => IDS.includes(id))).toBe(true);
      for (let choice = 0; choice < 5; choice++) expect(order.filter((id) => answerOf(id) === choice), `choice ${choice}`).toHaveLength(2);
      expect(order.some((id, k) => k > 0 && answerOf(id) === answerOf(order[k - 1]!))).toBe(false);
      sets.add([...order].sort((a, b) => a - b).join(','));
    }
    expect(sets.size).toBeGreaterThan(30);
    // every question of the bank can come up
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) newOrder(key).forEach((id) => seen.add(id));
    expect(seen.size).toBe(BANK_SIZE);
  });

  it('a bank without `rounds` still asks everything (challenge 12 behaviour); a miss shows the answer and the explanation of THAT question (the key policy `reveal: after` would keep them back)', () => {
    const surfer = GAME_KEYS.get('ch-copilot-quiz-surfer')!;
    expect(roundsOf(surfer)).toBe(surfer.questions.length);
    expect([...newOrder(surfer)].sort((a, b) => a - b)).toEqual(surfer.questions.map((q) => q.id));
    const q = surfer.questions[0]!;
    expect(disclose(surfer, judgeRound(surfer, q.id, (q.answer + 1) % surfer.choices))).toEqual({ correct: false, answer: q.answer, explanation: q.explanation });

    const first = IDS[0]!;
    const wrong = judgeRound(key, first, (answerOf(first) + 1) % 5);
    expect(disclose(key, wrong)).toEqual({ correct: false, answer: answerOf(first), explanation: explanationOf(first) });
    expect(disclose(key, judgeRound(key, first, answerOf(first)))).toEqual({ correct: true, answer: answerOf(first), explanation: explanationOf(first) });
    expect(disclose({ ...key, reveal: 'after' }, wrong)).toEqual({ correct: false });
  });

  it('the attempt of a plain key with a bigger bank carries no choice layout (the five names keep their numbers)', () => {
    expect(newAttempt(key).layout).toBeUndefined();
    expect(newAttempt(key).order).toHaveLength(10);
  });

  it('rejects a signed attempt whose question list is not the size of one run, has repeats or foreign ids', () => {
    const user = guid(1);
    const now = Date.now();
    const check = (order: number[]) => () => readAttempt(issueAttempt(TOKEN_SECRET, GAME, user, order, now), TOKEN_SECRET, { challengeId: GAME, userId: user, key, nowMs: now });
    expect(check(newOrder(key))().order).toHaveLength(10);
    // the ids of the first version (1–30) are not in the key any more: an old token or an old screen can never be judged by the new key
    for (const order of [IDS, newOrder(key).slice(0, 9), [...newOrder(key).slice(0, 9), IDS[0]!, IDS[0]!], [...newOrder(key).slice(0, 9), 1], Array.from({ length: 10 }, (_, i) => i + 1), []]) {
      expect(check(order), order.join()).toThrow(/문제 정보/);
    }
  });
});

describe.each(storeKinds)('space quiz, judged by the server (%s)', (kind) => {
  const setup = async () => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await entry()]) });
  const attemptOf = async (h: Harness, token: string): Promise<Attempt> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
    expect(res.status).toBe(200);
    return res.body as Attempt;
  };
  const round = async (h: Harness, token: string, a: Attempt, i: number, lane?: number, extra: Record<string, unknown> = {}) => {
    const flow = await FLOW();
    // the game has a time limit: the countdown of the round starts with a ticket, which the judged request carries (what the page does when the game says `round`)
    const ticket = (await h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: a.attempt, round: i + 1, question: a.order[i] } })).body.ticket;
    return h.call('POST', `/api/challenges/${GAME}/progress`, {
      token,
      body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], lane: lane ?? answerOf(a.order[i]!), ticket, ...extra },
    });
  };
  const wrongLane = (qid: number) => (answerOf(qid) + 2) % 5;

  it('hands out 10 questions of the bank (no answers, no explanations) and pays 15 per right answer, 150 for the 10 (not 5 per round of the whole bank)', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    expect(a.order).toHaveLength(10);
    expect(new Set(a.order).size).toBe(10);
    expect(JSON.stringify(a)).not.toContain('explanation');
    expect(Buffer.from(a.attempt.split('.')[0]!, 'base64url').toString()).not.toMatch(/answer|explanation/);

    const results = [];
    for (let i = 0; i < 10; i++) {
      results.push(await round(h, token, a, i));
      h.clock.advance(4000);
    }
    results.forEach((res, i) => {
      expect(res.status).toBe(200);
      expect(res.body.judge).toEqual({ correct: true, answer: answerOf(a.order[i]!), explanation: explanationOf(a.order[i]!) });
      expect(res.body.challenge.state).toMatchObject({ bestRounds: i + 1, bestPoints: (i + 1) * 15 });
    });
    expect(results[9]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 15, totalPoints: 150 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 150, bestRounds: 10 })]);
  });

  it('a wrong answer shows the right choice and the easy explanation of THAT question only, counts a miss, sends the run back to round 1 and keeps the best score of the rounds before it', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      expect((await round(h, token, a, i)).status).toBe(200);
      h.clock.advance(4000);
    }
    const wrong = await round(h, token, a, 3, wrongLane(a.order[3]!));
    expect(wrong.status).toBe(200);
    expect(wrong.body.judge).toEqual({ correct: false, answer: answerOf(a.order[3]!), explanation: explanationOf(a.order[3]!) });
    // only the explanation of the question that was answered goes out — not of the others (they come one by one, each after its own answer)
    for (const q of key.questions) if (q.id !== a.order[3]) expect(JSON.stringify(wrong.body)).not.toContain(q.explanation);
    expect(wrong.body.challenge.state).toMatchObject({ doneActions: 0, status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 45 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1, runStartedAt: '' });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 45, bestRounds: 3 })]);
  });

  it('best score of a bank game: it counts the 10 rounds of a run, not the questions of the bank — a worse run changes nothing, a better one adds the difference, a full one completes it', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const ledgerOf = async () => (await h.store.getLedger(guid(1), GAME))!;
    const account = async () => (await h.call('GET', '/api/account', { token })).body.points;
    const stateOf = async () => (await h.call('GET', `/api/challenges/${GAME}`, { token })).body.challenge.state;
    const attempt = async (right: number) => {
      await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
      const a = await attemptOf(h, token);
      for (let i = 0; i < right; i++) {
        expect((await round(h, token, a, i)).status).toBe(200);
        h.clock.advance(4000);
      }
      if (right < 10) expect((await round(h, token, a, right, wrongLane(a.order[right]!))).body.judge.correct).toBe(false);
      h.clock.advance(4000);
    };

    expect(await stateOf()).toMatchObject({ status: 'not_started', bestRounds: 0, bestPoints: 0, completed: false });
    await attempt(3);
    expect(await ledgerOf()).toMatchObject({ points: 45, bestRounds: 3 });
    expect(await stateOf()).toMatchObject({ status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 45, percent: 30 });
    const firstAt = (await ledgerOf()).awardedAt;
    await attempt(2);
    await attempt(3);
    await attempt(0);
    expect(await ledgerOf()).toMatchObject({ points: 45, bestRounds: 3, awardedAt: firstAt });
    expect(await account()).toEqual({ total: 45, challengesCompleted: 0 });

    await attempt(6);
    expect(await ledgerOf()).toMatchObject({ points: 90, bestRounds: 6 });
    expect(await account()).toEqual({ total: 90, challengesCompleted: 0 });

    await attempt(10);
    expect(await ledgerOf()).toMatchObject({ points: 150, bestRounds: 10 });
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
    expect(await stateOf()).toMatchObject({ status: 'completed', completed: true, bestRounds: 10, bestPoints: 150, percent: 100 });
    const doneAt = (await ledgerOf()).awardedAt;
    await attempt(4);
    await attempt(10);
    expect(await ledgerOf()).toMatchObject({ points: 150, bestRounds: 10, awardedAt: doneAt });
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
    expect(await h.store.listLedger(guid(1))).toHaveLength(1);
  });

  it('a wrong answer never gets past round 1: the run restarts (the attempt hands out the answer of that one question each time — collecting answers is easier, a documented limit)', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (const lane of [0, 1, 2, 3, 4].filter((l) => l !== answerOf(a.order[0]!))) {
      const res = await round(h, token, a, 0, lane);
      expect(res.body.judge).toEqual({ correct: false, answer: answerOf(a.order[0]!), explanation: explanationOf(a.order[0]!) });
      h.clock.advance(4000);
    }
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 4 });
    expect(await h.store.listLedger(guid(1))).toEqual([]);
  });

  it('rejects a lane outside the five choices, an order from a forged token and the plain-action way', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (const lane of [-1, 5, 1.5, '0']) expect((await round(h, token, a, 0, lane as number)).status, String(lane)).toBe(400);
    const full = issueAttempt(TOKEN_SECRET, GAME, guid(1), IDS, h.clock.now);
    const flow = await FLOW();
    const forged = await h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]![0], actionIndex: 0, event: 'action', attempt: full, question: IDS[0], lane: 0 } });
    expect([forged.status, forged.body.code]).toEqual([400, 'attempt_invalid']);
    const plain = await h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]![0], actionIndex: 0, event: 'action' } });
    expect([plain.status, plain.body.code]).toEqual([400, 'judge_required']);
    expect(await h.store.getProgress(guid(1), GAME)).toBeNull();
  });

  it('keeps the floor of 3 s per round: faster than that is not credited (only the first round counts); at 3 s per round the score is raised round by round', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    let last;
    for (let i = 0; i < 10; i++) {
      last = await round(h, token, a, i);
      h.clock.advance(2999);
    }
    expect(last?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast', totalPoints: 15 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 15, bestRounds: 1 })]);
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    for (let i = 0; i < 10; i++) {
      last = await round(h, token, b, i);
      h.clock.advance(3000);
    }
    expect(last?.body.completion).toMatchObject({ awarded: true, pointsAwarded: 15, totalPoints: 150 });
  });
});

describe('space quiz: 12 s per question, kept by the server', () => {
  it('the manifest says 12 s (the game counts the same 12 s down) — an integer the page and the game read from lab.json', async () => {
    expect((await entry()).challenge).toMatchObject({ game: true, maxSecondsPerRound: 12 });
    const lab = JSON.parse(readFileSync(resolve(__dirname, '..', '..', 'labs', GAME, 'lab.json'), 'utf8'));
    expect(lab.game.maxSecondsPerRound).toBe(12);
  });

  describe.each(storeKinds)('(%s)', (kind) => {
    const setup = async () => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await entry()]) });
    const attemptOf = async (h: Harness, token: string): Promise<Attempt> => (await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token })).body as Attempt;
    const ticketOf = async (h: Harness, token: string, a: Attempt, i: number) => {
      const res = await h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: a.attempt, round: i + 1, question: a.order[i] } });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ maxSeconds: 12 });
      return res.body.ticket as string;
    };
    const judge = async (h: Harness, token: string, a: Attempt, i: number, body: Record<string, unknown>) => {
      const flow = await FLOW();
      return h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], ...body } });
    };
    const rightLane = (a: Attempt, i: number) => answerOf(a.order[i]!);

    it('a right heal pack eaten within the 12 s (and the 4 s grace) counts; the same pack eaten later is wrong with `timeout`: the right answer and the explanation of THAT question, a miss, back to round 1', async () => {
      const h = await setup();
      const token = h.userToken(1);
      const a = await attemptOf(h, token);
      // round 1: 12.0 s after the countdown started — right; round 2: 16.0 s (12 + 4) — still right
      let ticket = await ticketOf(h, token, a, 0);
      h.clock.advance(12_000);
      expect((await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket })).body.judge).toEqual({ correct: true, answer: answerOf(a.order[0]!), explanation: explanationOf(a.order[0]!) });
      ticket = await ticketOf(h, token, a, 1);
      h.clock.advance(16_000);
      expect((await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket })).body.judge.correct).toBe(true);
      // round 3: 16.001 s — late: wrong although the pack was the right one; the answer and the explanation of this question only
      ticket = await ticketOf(h, token, a, 2);
      h.clock.advance(16_001);
      const late = await judge(h, token, a, 2, { lane: rightLane(a, 2), ticket });
      expect(late.status).toBe(200);
      expect(late.body.judge).toEqual({ correct: false, timeout: true, answer: answerOf(a.order[2]!), explanation: explanationOf(a.order[2]!) });
      for (const q of key.questions) if (q.id !== a.order[2]) expect(JSON.stringify(late.body)).not.toContain(q.explanation);
      expect(late.body.challenge.state).toMatchObject({ doneActions: 0, completed: false, bestRounds: 2, bestPoints: 30 });
      expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 30, bestRounds: 2 })]);
    });

    it('no pack eaten when the time is up: the game sends `timeout: true` without a lane — the same wrong answer (not a 400) with the right choice and the explanation', async () => {
      const h = await setup();
      const token = h.userToken(1);
      const a = await attemptOf(h, token);
      for (let i = 0; i < 2; i++) {
        const ticket = await ticketOf(h, token, a, i);
        h.clock.advance(4000);
        expect((await judge(h, token, a, i, { lane: rightLane(a, i), ticket })).status).toBe(200);
      }
      const ticket = await ticketOf(h, token, a, 2);
      h.clock.advance(12_000);
      const res = await judge(h, token, a, 2, { timeout: true, ticket });
      expect(res.status).toBe(200);
      expect(res.body.judge).toEqual({ correct: false, timeout: true, answer: answerOf(a.order[2]!), explanation: explanationOf(a.order[2]!) });
      expect(res.body.challenge.state).toMatchObject({ doneActions: 0, bestRounds: 2, bestPoints: 30 });
      expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1, runStartedAt: '' });
    });

    it('a judged request needs the ticket of that round: none, a forged one, one of another round or an already used one is a 400 round_invalid and records nothing', async () => {
      const h = await setup();
      const token = h.userToken(1);
      const a = await attemptOf(h, token);
      const code = (res: { status: number; body: { code?: string } }) => [res.status, res.body.code];
      expect(code(await judge(h, token, a, 0, { lane: rightLane(a, 0) }))).toEqual([400, 'round_invalid']);
      const ticket = await ticketOf(h, token, a, 0);
      expect(code(await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket: `${ticket}x` }))).toEqual([400, 'round_invalid']);
      h.clock.advance(3000);
      expect((await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket })).status).toBe(200);
      h.clock.advance(3000);
      expect(code(await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket }))).toEqual([400, 'round_invalid']); // the ticket of round 1 is not the ticket of round 2
      expect(code(await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket: await ticketOf(h, token, a, 0) }))).toEqual([400, 'round_invalid']); // a ticket of another round
      const second = await ticketOf(h, token, a, 1);
      expect((await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket: second })).status).toBe(200);
      expect(code(await judge(h, token, a, 2, { lane: rightLane(a, 2), ticket: second }))).toEqual([400, 'round_invalid']);
      expect((await h.call('POST', `/api/challenges/${GAME}/game/round`, { body: { attempt: a.attempt, round: 1, question: a.order[0] } })).status).toBe(401);
    });

    it('a newer ticket of the same round replaces the older one (shared rule: only a new ticket restarts the clock — this game asks for ONE ticket per question and never again, no pause in a question); the 3 s floor and the points are the same as without a time limit', async () => {
      const h = await setup();
      const token = h.userToken(1);
      const a = await attemptOf(h, token);
      const old = await ticketOf(h, token, a, 0);
      h.clock.advance(60_000); // the old clock ran out meanwhile
      const fresh = await ticketOf(h, token, a, 0);
      h.clock.advance(3000);
      expect((await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket: fresh })).body.judge.correct).toBe(true);
      expect(old).not.toBe(fresh);
      // faster than 3 s per round is still not credited
      const quick = await ticketOf(h, token, a, 1);
      h.clock.advance(100);
      const res = await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket: quick });
      expect(res.body.judge.correct).toBe(true);
      expect(res.body.challenge.state.bestRounds).toBe(1);
    });
  });
});

describe('the public files of the space quiz match the key and hold no answer', () => {
  const dir = resolve(__dirname, '../../labs', GAME, 'game');
  it('questions.js lists exactly the ids of the key, five named choices, and no answer or explanation', () => {
    const text = readFileSync(resolve(dir, 'questions.js'), 'utf8');
    const win: Record<string, { choices: { name: string; means: string }[]; questions: { id: number; question: string }[] }> = {};
    new Function('window', text)(win);
    const data = win.SPACE_DATA!;
    expect(data.questions.map((q) => q.id)).toEqual(key.questions.map((q) => q.id));
    expect(data.choices.map((c) => c.name)).toEqual(['Copilot', 'Code', 'Cowork', 'Autopilot', 'Copilot Studio']);
    expect(data.choices).toHaveLength(key.choices);
    expect(text).not.toMatch(/\banswer\b\s*:/);
    for (const q of key.questions) expect(text).not.toContain(q.explanation);
  });
});
