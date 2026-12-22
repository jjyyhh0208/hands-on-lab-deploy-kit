import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { disclose, isLate, issueRoundTicket, judgeRound, readRoundTicket, ROUND_GRACE_MS } from '../src/game';
import { GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, parseManifest, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* The time limit per round of a game challenge (manifest `game.maxSecondsPerRound`, docs/game-challenge.md "라운드 시간 제한"), kept by the SERVER: a round ticket
   (POST …/game/round) is stamped with the server's time when the countdown starts, the judged request is late when it comes more than max + 4 s after it.
   The tests run the real shuffling key of challenge 13 with the limit switched on here, so they do not depend on what the manifest says; a game without
   the setting must behave exactly as before (the last describe). */
const GAME = 'ch-copilot-quiz-whack';
const MAX = 10;
const key = GAME_KEYS.get(GAME)!;
const byId = (qid: number) => key.questions.find((q) => q.id === qid)!;

const baseEntry = async (): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === GAME);
  if (!found) throw new Error(`${GAME} is not in the bundled manifest`);
  return found;
};
const timedEntry = async (): Promise<LabEntry> => {
  const base = await baseEntry();
  return { ...base, challenge: { ...base.challenge!, maxSecondsPerRound: MAX } };
};
const untimedEntry = async (): Promise<LabEntry> => {
  const base = await baseEntry();
  const { maxSecondsPerRound: _ignored, ...challenge } = base.challenge!;
  return { ...base, challenge };
};
const FLOW = async (): Promise<[string, number][]> => buildOutline((await baseEntry()).outline).flat.map((a) => [a.stepId, a.actionIndex]);

interface Attempt {
  attempt: string;
  order: number[];
  layout: number[][];
}

describe('round time limit: manifest and pure rules', () => {
  const base = { id: 'g', title: 'G', version: '1.0.0', kind: 'challenge', points: 10, sections: [{ id: '1-1', title: 'S', estMinutes: 5, steps: [{ id: '1-1-01', actions: 2 }] }] };
  const parse = (max: unknown) => parseManifest({ labs: [{ ...base, game: { entry: 'game/index.html', rounds: 2, ...(max === undefined ? {} : { maxSecondsPerRound: max }) } }] })[0]?.challenge;

  it('takes an integer of 3..120 as the limit; without it there is none; anything else is refused', () => {
    expect(parse(undefined)?.maxSecondsPerRound).toBeUndefined();
    expect(parse(3)).toMatchObject({ game: true, maxSecondsPerRound: 3 });
    expect(parse(10)?.maxSecondsPerRound).toBe(10);
    expect(parse(120)?.maxSecondsPerRound).toBe(120);
    for (const bad of [2, 121, 0, -5, 10.5, '10', null, Number.NaN]) expect(() => parse(bad), String(bad)).toThrow(/maxSecondsPerRound/);
  });

  it('is late only after max + 4 s; a timed-out round is wrong whatever was picked, and tells why without naming the picked choice', () => {
    expect(ROUND_GRACE_MS).toBe(4000);
    expect(isLate(10, 1000, 1000 + 14_000)).toBe(false);
    expect(isLate(10, 1000, 1000 + 14_001)).toBe(true);
    const q = key.questions[0]!;
    const late = judgeRound(key, q.id, q.answer, null, true);
    expect(late).toMatchObject({ correct: false, timeout: true, answer: q.answer, explanation: q.explanation });
    expect(late.notWhy).toBeUndefined();
    expect(disclose(key, late)).toEqual({ correct: false, timeout: true, answer: q.answer, explanation: q.explanation, ...(q.study ? { study: q.study } : {}) });
    expect(disclose({ ...key, reveal: 'after' }, late)).toEqual({ correct: false, timeout: true, ...(q.study ? { study: q.study } : {}) });
    // a normal wrong answer does not say `timeout`
    expect(disclose(key, judgeRound(key, q.id, (q.answer + 1) % 4))).not.toHaveProperty('timeout');
  });

  it('signs a ticket with user, challenge, attempt, round and question: any change is refused', () => {
    const secret = 'secret-for-tests';
    const expectFor = (patch: Record<string, unknown> = {}) => ({ challengeId: GAME, userId: 'u1', attemptToken: 'body.signature-of-the-attempt', index: 2, question: 7, ...patch });
    const ticket = issueRoundTicket(secret, GAME, 'u1', 'body.signature-of-the-attempt', 2, 7, 5000);
    expect(readRoundTicket(ticket, secret, expectFor())).toBe(5000);
    for (const patch of [{ userId: 'u2' }, { challengeId: 'other' }, { attemptToken: 'body.another-attempt' }, { index: 3 }, { question: 8 }]) {
      expect(() => readRoundTicket(ticket, secret, expectFor(patch)), JSON.stringify(patch)).toThrow(/시간 정보/);
    }
    expect(() => readRoundTicket(ticket, 'another-secret', expectFor())).toThrow(/시간 정보/);
    expect(() => readRoundTicket(undefined, secret, expectFor())).toThrow(/시간 정보/);
    const [body, sig] = ticket.split('.') as [string, string];
    const forged = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), t: 9000 })).toString('base64url')}.${sig}`;
    expect(() => readRoundTicket(forged, secret, expectFor())).toThrow(/시간 정보/);
  });
});

describe.each(storeKinds)('round time limit, kept by the server (%s)', (kind) => {
  const setup = async () => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await timedEntry()]) });

  const attemptOf = async (h: Harness, token: string): Promise<Attempt> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
    expect(res.status).toBe(200);
    return res.body as Attempt;
  };
  const rightLane = (a: Attempt, i: number) => a.layout[i]!.indexOf(byId(a.order[i]!).answer);
  const wrongLane = (a: Attempt, i: number) => (rightLane(a, i) + 1) % 4;
  /** The countdown of round i starts: the ticket of the server's clock. */
  const startRound = (h: Harness, token: string, a: Attempt, i: number, patch: Record<string, unknown> = {}) =>
    h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: a.attempt, round: i + 1, question: a.order[i], ...patch } });
  const ticketOf = async (h: Harness, token: string, a: Attempt, i: number) => {
    const res = await startRound(h, token, a, i);
    expect(res.status).toBe(200);
    return res.body.ticket as string;
  };
  const judge = async (h: Harness, token: string, a: Attempt, i: number, body: Record<string, unknown>) => {
    const flow = await FLOW();
    return h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], ...body } });
  };
  /** Round i the way the page plays it: ticket when the countdown starts, `thinkMs` later the tap on `lane` (the right one by default). */
  const play = async (h: Harness, token: string, a: Attempt, i: number, thinkMs: number, lane = rightLane(a, i)) => {
    const ticket = await ticketOf(h, token, a, i);
    h.clock.advance(thinkMs);
    return judge(h, token, a, i, { lane, ticket });
  };
  const code = (res: { status: number; body: { code?: string } }) => [res.status, res.body.code];

  it('hands out a ticket for the round with the limit; the ticket and the response carry no answer', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const res = await startRound(h, token, a, 0);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ maxSeconds: MAX, serverTime: expect.any(String) });
    expect(res.body.ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(JSON.stringify(res.body)).not.toMatch(/answer|explanation/);
    expect(Buffer.from(res.body.ticket.split('.')[0], 'base64url').toString()).not.toMatch(/answer|explanation|lane/);
  });

  it('asks for sign-in, a known round of the attempt and its question; a forged or another user’s attempt is refused', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    expect((await h.call('POST', `/api/challenges/${GAME}/game/round`, { body: { attempt: a.attempt, round: 1, question: a.order[0] } })).status).toBe(401);
    expect(code(await startRound(h, token, a, 0, { question: a.order[1] }))).toEqual([400, 'question_mismatch']);
    for (const round of [0, 11, 1.5, '1', undefined]) expect((await startRound(h, token, a, 0, { round })).status, String(round)).toBe(400);
    expect((await startRound(h, token, a, 0, { question: undefined })).status).toBe(400);
    expect(code(await startRound(h, token, a, 0, { attempt: `${a.attempt}x` }))).toEqual([400, 'attempt_invalid']);
    expect(code(await startRound(h, h.userToken(2), a, 0))).toEqual([400, 'attempt_invalid']);
    expect((await h.call('POST', '/api/challenges/nope/game/round', { token, body: { attempt: a.attempt, round: 1, question: a.order[0] } })).status).toBe(404);
  });

  it('counts a round answered within the limit — and within the 4 s of grace — as right; both pay the same as before', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const first = await play(h, token, a, 0, 9_000);
    expect(first.status).toBe(200);
    expect(first.body.judge).toEqual({ correct: true, answer: rightLane(a, 0), explanation: byId(a.order[0]!).explanation });
    h.clock.advance(3_000);
    const edge = await play(h, token, a, 1, MAX * 1000 + ROUND_GRACE_MS); // exactly at the end of the grace: still right
    expect(edge.body.judge).toMatchObject({ correct: true });
    expect(edge.body.challenge.state).toMatchObject({ doneActions: 2, bestRounds: 2, bestPoints: 30 });
  });

  it('turns a late answer into a wrong one even when the choice was right: miss + 1, back to round 1, the answer and the explanation are told, the earlier best score stays', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      expect((await play(h, token, a, i, 5_000)).status).toBe(200);
      h.clock.advance(3_000);
    }
    const late = await play(h, token, a, 3, MAX * 1000 + ROUND_GRACE_MS + 1); // the RIGHT lane, one millisecond too late
    expect(late.status).toBe(200);
    const q = byId(a.order[3]!);
    expect(late.body.judge).toEqual({ correct: false, timeout: true, answer: rightLane(a, 3), explanation: q.explanation, ...(q.study ? { study: q.study } : {}) });
    expect(late.body.challenge.state).toMatchObject({ doneActions: 0, status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 45 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1, runStartedAt: '' });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 45, bestRounds: 3 })]);
  });

  it('takes “no choice in time” — a `timeout` flag or no lane at all, with or without a ticket — as the same wrong answer, not a 400', async () => {
    const h = await setup();
    const token = h.userToken(1);
    for (const body of [{ timeout: true }, { lane: null }, {}, { timeout: true, lane: 2, ticket: 'x' }]) {
      const a = await attemptOf(h, token);
      expect((await play(h, token, a, 0, 3_000)).status).toBe(200);
      h.clock.advance(3_000);
      const none = await judge(h, token, a, 1, body);
      expect(none.status, JSON.stringify(body)).toBe(200);
      expect(none.body.judge).toEqual({ correct: false, timeout: true, answer: rightLane(a, 1), explanation: byId(a.order[1]!).explanation, ...(byId(a.order[1]!).study ? { study: byId(a.order[1]!).study } : {}) }); // nothing was picked: no “why that choice is not it”
      expect(none.body.challenge.state).toMatchObject({ doneActions: 0, bestRounds: 1 });
      expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1 });
      await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    }
    // a lane that is no position at all is still a mistake of the page
    const a = await attemptOf(h, token);
    expect((await judge(h, token, a, 0, { lane: 7, ticket: await ticketOf(h, token, a, 0) })).status).toBe(400);
    expect((await judge(h, token, a, 0, { lane: 'left' })).status).toBe(400);
  });

  it('needs a ticket for the round: none, a forged one, one of another round / question / attempt / user is a 400 round_invalid that changes nothing', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const b = await attemptOf(h, token);
    const lane = rightLane(a, 0);
    expect(code(await judge(h, token, a, 0, { lane }))).toEqual([400, 'round_invalid']);
    expect(code(await judge(h, token, a, 0, { lane, ticket: 'abc.def' }))).toEqual([400, 'round_invalid']);
    expect(code(await judge(h, token, a, 0, { lane, ticket: await ticketOf(h, token, a, 1) }))).toEqual([400, 'round_invalid']); // the ticket of round 2
    expect(code(await judge(h, token, a, 0, { lane, ticket: await ticketOf(h, token, b, 0) }))).toEqual([400, 'round_invalid']); // another attempt
    expect((await h.store.getProgress(guid(1), GAME))?.value ?? null).toBeNull(); // nothing was written
    expect((await judge(h, token, a, 0, { lane, ticket: await ticketOf(h, token, a, 0) })).status).toBe(200);
  });

  it('uses a ticket once: after a judged round (right or wrong) the ticket is older than the run’s last event, so it cannot buy another try', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const ticket = await ticketOf(h, token, a, 0);
    h.clock.advance(1_000);
    const wrong = await judge(h, token, a, 0, { lane: wrongLane(a, 0), ticket });
    expect(wrong.body.judge).toMatchObject({ correct: false });
    h.clock.advance(1_000);
    // the same ticket again, now with the lane that would be right: refused — a wrong answer used it up
    expect(code(await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket }))).toEqual([400, 'round_invalid']);
    // a new ticket gives a new clock
    expect((await judge(h, token, a, 0, { lane: rightLane(a, 0), ticket: await ticketOf(h, token, a, 0) })).body.judge).toMatchObject({ correct: true });
  });

  it('does not let a ticket asked for the next round BEFORE the previous one was judged start its clock early', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const ahead = await ticketOf(h, token, a, 1); // asked while round 1 is still open
    h.clock.advance(2_000);
    expect((await play(h, token, a, 0, 1_000)).status).toBe(200);
    h.clock.advance(3_000);
    expect(code(await judge(h, token, a, 1, { lane: rightLane(a, 1), ticket: ahead }))).toEqual([400, 'round_invalid']);
  });

  it('keeps the other rules: 150 points for 10 right rounds, the 3 s floor, and a restart starts the clock again from its own ticket', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const results = [];
    for (let i = 0; i < 10; i++) {
      results.push(await play(h, token, a, i, 4_000));
      h.clock.advance(2_500);
    }
    expect(results[9]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 15, totalPoints: 150 });
    expect(results.every((res) => res.body.judge.correct === true && res.body.judge.timeout === undefined)).toBe(true);

    // faster than 3 s per round: not a score (the floor), also with tickets
    const h2 = await setup();
    const t2 = h2.userToken(1);
    const b = await attemptOf(h2, t2);
    let last;
    for (let i = 0; i < 10; i++) {
      last = await play(h2, t2, b, i, 100);
      h2.clock.advance(100);
    }
    expect(last?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast' });

    // a restart in between (the run was dirty): the ticket from before it is older than the run's last event, a new one works
    const h3 = await setup();
    const t3 = h3.userToken(1);
    const c = await attemptOf(h3, t3);
    const before = await ticketOf(h3, t3, c, 0);
    h3.clock.advance(500);
    expect((await judge(h3, t3, c, 0, { lane: rightLane(c, 0), ticket: before })).status).toBe(200);
    h3.clock.advance(500);
    await h3.call('POST', `/api/challenges/${GAME}/restart`, { token: t3 });
    expect(code(await judge(h3, t3, c, 0, { lane: rightLane(c, 0), ticket: before }))).toEqual([400, 'round_invalid']);
    expect((await judge(h3, t3, c, 0, { lane: rightLane(c, 0), ticket: await ticketOf(h3, t3, c, 0) })).status).toBe(200);
  });
});

describe.each(storeKinds)('a game without maxSecondsPerRound is unchanged (%s)', (kind) => {
  const setup = async () => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await untimedEntry()]) });

  it('has no round endpoint (404), needs a lane (400 without it) and ignores a ticket or a timeout flag it does not know', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const attempt = (await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token })).body as Attempt;
    expect((await h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: attempt.attempt, round: 1, question: attempt.order[0] } })).status).toBe(404);
    const flow = await FLOW();
    const send = (body: Record<string, unknown>) =>
      h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]![0], actionIndex: flow[0]![1], event: 'action', attempt: attempt.attempt, question: attempt.order[0], ...body } });
    for (const body of [{}, { lane: null }, { timeout: true }]) {
      const res = await send(body);
      expect([res.status, res.body.code], JSON.stringify(body)).toEqual([400, 'bad_request']);
    }
    const right = attempt.layout[0]!.indexOf(byId(attempt.order[0]!).answer);
    h.clock.advance(60 * 60 * 1000); // an hour: no clock at all
    const res = await send({ lane: right, ticket: 'ignored', timeout: false });
    expect(res.status).toBe(200);
    expect(res.body.judge).toEqual({ correct: true, answer: right, explanation: byId(attempt.order[0]!).explanation });
  });
});
