import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { disclose, issueAttempt, judgeRound, newAttempt, readAttempt, roundsOf } from '../src/game';
import { GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, parseManifest, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* The block runner (challenge 15, labs/ch-copilot-quiz-blocks): a bank of 18 concept questions of which every attempt draws 10, the choices of every question shuffled per
   attempt, a clock of 20 seconds per round kept by the server (round tickets, challenge 13's shared rule), and a wrong answer — or no block before the time is up —
   that is explained at once: the right block and the 3 easy lines of explanation of that question, plus one line on why the hit block is not it.
   Three lives (`game.lives: 3`): the first two wrong answers of a run are forgiven (the run goes on with the next question), the third ends it; the score is the number of right
   blocks of the run. Every other game keeps "the first wrong answer ends the run" (their own tests).
   The rules every game challenge shares (signed attempt, serial rounds, 150 points once, the floor, 503 without a key …) are in game-challenge.test.ts,
   the time rule itself in game-timer.test.ts. This file checks that THIS game's key, manifest entry and public question file work with them. */
const GAME = 'ch-copilot-quiz-blocks';
const MAX = 20;
const LIVES = 3; // game.lives: the first LIVES − 1 wrong answers of a run are forgiven, the LIVES-th ends it
const FIRST_ID = 61; // the bank was renumbered (it was 1..30): an attempt or a page from before can never be judged against the new answers
const BANK = 18; // only the concepts that the documents make true for exactly one of the four names (docs/game-blocks-questions.md)
const NAMES = ['Copilot', 'Cowork', 'Code', 'Autopilot'];
const key = GAME_KEYS.get(GAME)!;
const byId = (qid: number) => key.questions.find((q) => q.id === qid)!;

/** The public question file (labs/<id>/game/questions.js), read the way a browser reads it. */
function publicQuestions(): { id: number; question: string; choices: string[] }[] {
  const text = readFileSync(resolve(__dirname, '../../labs', GAME, 'game/questions.js'), 'utf8');
  const win: { BLOCK_QUESTIONS?: { id: number; question: string; choices: string[] }[] } = {};
  new Function('window', text)(win);
  return win.BLOCK_QUESTIONS!;
}

const entry = async (): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === GAME);
  if (!found) throw new Error(`${GAME} is not in the bundled manifest`);
  return found;
};
const FLOW = async (): Promise<[string, number][]> => buildOutline((await entry()).outline).flat.map((a) => [a.stepId, a.actionIndex]);

interface Attempt {
  attempt: string;
  order: number[];
  layout: number[][];
  rounds: number;
}

describe('block runner: manifest, key and public question file', () => {
  it('is a published 150-point game challenge, order 16, of 10 rounds with a floor of 3 seconds and a limit of 20 seconds per round', async () => {
    expect(await entry()).toMatchObject({ kind: 'challenge', status: 'published', challenge: { points: 150, order: 16, estMinutes: 10, minSecondsPerAction: 3, maxSecondsPerRound: MAX, lives: LIVES, game: true } });
    expect(await FLOW()).toHaveLength(10);
  });

  it('reads `game.lives` (1..5) from the manifest; a game or a challenge without it keeps the old rule (the first wrong answer ends the run)', () => {
    const base = { id: 'g', title: 'G', version: '1.0.0', kind: 'challenge', points: 10, sections: [{ id: '1-1', title: 'S', estMinutes: 5, steps: [{ id: '1-1-01', actions: 2 }] }] };
    const parse = (lives?: unknown) => parseManifest({ labs: [{ ...base, game: { entry: 'game/index.html', rounds: 2, ...(lives === undefined ? {} : { lives }) } }] })[0]?.challenge;
    expect(parse()?.lives).toBeUndefined();
    expect(parse(1)?.lives).toBe(1);
    expect(parse(5)?.lives).toBe(5);
    for (const bad of [0, 6, 2.5, '2', null]) expect(() => parse(bad), String(bad)).toThrow(/game\.lives/);
    expect(parseManifest({ labs: [base] })[0]?.challenge?.lives).toBeUndefined();
  });

  it('is a bank of 18 questions (ids 61..78 — the topic changed, so the live ids 1..30 are never reused), 10 per attempt, 4 choices each, shuffled, and explains a wrong block at once (no `reveal: after`)', () => {
    expect(key).toMatchObject({ choices: 4, rounds: 10, shuffleChoices: true });
    expect(key.reveal).toBeUndefined();
    expect(key.questions.map((q) => q.id)).toEqual(Array.from({ length: BANK }, (_, i) => FIRST_ID + i));
    expect(roundsOf(key)).toBe(10);
    for (const q of key.questions) {
      expect(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices).toBe(true);
      expect(q.study, `Q${q.id}: no "where to read more" that points at another challenge`).toBeUndefined();
    }
  });

  it('writes each explanation for a first-time reader: exactly 3 short lines (the game shows a 4th line after a wrong block as the "why not" of the hit block), no metaphors', () => {
    for (const q of key.questions) {
      const lines = q.explanation.split('\n');
      expect(lines, `Q${q.id} lines`).toHaveLength(3);
      for (const line of lines) {
        expect(line.trim(), `Q${q.id} empty line`).not.toBe('');
        expect(line.length, `Q${q.id} too long: ${line}`).toBeLessThanOrEqual(60);
      }
      expect(q.explanation, `Q${q.id}`).not.toMatch(/처럼 생각|비유|마치 |챌린지|데모/);
    }
  });

  it('has a one-line “why not” for every wrong choice (naming the choice) and none for the right one', () => {
    for (const q of key.questions) {
      expect(q.notWhy, `Q${q.id} notWhy`).toHaveLength(4);
      q.notWhy!.forEach((line, i) => {
        if (i === q.answer) return expect(line, `Q${q.id} right choice has no why-not`).toBe('');
        expect(line.startsWith('‘'), `Q${q.id} choice ${i}: ${line}`).toBe(true);
        expect(line.includes('\n'), `Q${q.id} choice ${i} is one line`).toBe(false);
        expect(line.length, `Q${q.id} choice ${i} too long`).toBeLessThanOrEqual(70);
      });
    }
  });

  it('has exactly the key ids in the public file: short plain questions, 4 different choices, and nothing that is in the key', () => {
    const shown = publicQuestions();
    expect(shown.map((q) => q.id)).toEqual(key.questions.map((q) => q.id));
    const text = readFileSync(resolve(__dirname, '../../labs', GAME, 'game/questions.js'), 'utf8');
    expect(text).not.toMatch(/\b(answer|explanation|study|notWhy)\b\s*:/);
    for (const q of shown) {
      expect(Object.keys(q).sort()).toEqual(['choices', 'id', 'question']);
      expect(q.question.length, `Q${q.id}`).toBeGreaterThanOrEqual(15);
      expect(q.question.length, `Q${q.id}`).toBeLessThanOrEqual(60);
      expect(q.question, `Q${q.id}: a concept question names none of the four, so it does not give the answer away`).not.toMatch(/\b(Copilot|Cowork|Code|Autopilot)\b/);
      expect(q.choices, `Q${q.id}`).toHaveLength(4);
      expect(new Set(q.choices).size, `Q${q.id} distinct`).toBe(4);
      for (const c of q.choices) expect(c.length, `Q${q.id} ${c}`).toBeLessThanOrEqual(24);
      const k = byId(q.id);
      expect(text).not.toContain(k.explanation);
      for (const line of k.explanation.split('\n')) expect(text).not.toContain(line);
      for (const line of k.notWhy!.filter(Boolean)) expect(text).not.toContain(line);
    }
  });

  it('every question has the same four choices — Copilot, Cowork, Code, Autopilot — and the right one is each of them 4 or 5 times of 18', () => {
    const shown = publicQuestions();
    for (const q of shown) expect(q.choices, `Q${q.id}`).toEqual(NAMES);
    const spread = [0, 0, 0, 0];
    for (const k of key.questions) spread[k.answer]! += 1;
    expect(spread.reduce((a, b) => a + b, 0)).toBe(BANK);
    for (const n of spread) {
      expect(n).toBeGreaterThanOrEqual(4);
      expect(n).toBeLessThanOrEqual(5);
    }
    // the 3rd line of every explanation tells what the right name is (its one-line definition)
    key.questions.forEach((k) => expect(k.explanation.split('\n')[2], `Q${k.id}`).toMatch(new RegExp(`^${NAMES[k.answer]} (은|는) `)));
    // the public file lists the choices in one fixed order, so it says nothing about the answer; the server shuffles the places of the blocks
    key.questions.forEach((k) => k.notWhy!.forEach((line, i) => i === k.answer || expect(line.startsWith(`‘${NAMES[i]}’`), `Q${k.id} choice ${i}`).toBe(true)));
  });
});

describe('block runner: drawing and judging an attempt', () => {
  it('draws 10 different questions of the 18 in random order, with a random layout of the 4 blocks for each; the right block is never in the same place twice in a row', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const { order, layout } = newAttempt(key);
      expect(order).toHaveLength(10);
      expect(new Set(order).size).toBe(10);
      for (const row of layout!) expect([...row].sort()).toEqual([0, 1, 2, 3]);
      const places = order.map((id, k) => layout![k]!.indexOf(byId(id).answer));
      expect(places.some((p, k) => k > 0 && p === places[k - 1])).toBe(false);
      order.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBe(BANK); // every question comes up
  });

  it('refuses an attempt from before the new bank (ids 1..30): a stale page or an old token is never judged against the new answers', () => {
    const secret = 'secret-for-tests';
    const old = Array.from({ length: 10 }, (_, i) => i + 1);
    const token = issueAttempt(secret, GAME, 'u1', old, 1000, old.map(() => [0, 1, 2, 3]));
    expect(() => readAttempt(token, secret, { challengeId: GAME, userId: 'u1', key, nowMs: 2000 })).toThrow(/문제 정보/);
    // …while a token of the new bank is fine
    const fresh = newAttempt(key);
    const good = issueAttempt(secret, GAME, 'u1', fresh.order, 1000, fresh.layout!);
    expect(readAttempt(good, secret, { challengeId: GAME, userId: 'u1', key, nowMs: 2000 }).order).toEqual(fresh.order);
    expect(key.questions.some((q) => q.id <= 30)).toBe(false);
  });

  it('after a wrong block the explanation ends with why that block is not the answer; for a time-out it is only the 3 lines', () => {
    const q = key.questions[5]!;
    const pick = (q.answer + 1) % 4;
    expect(disclose(key, judgeRound(key, q.id, q.answer))).toEqual({ correct: true, answer: q.answer, explanation: q.explanation });
    const wrong = disclose(key, judgeRound(key, q.id, pick));
    expect(wrong).toEqual({ correct: false, answer: q.answer, explanation: `${q.explanation}\n${q.notWhy![pick]}` });
    expect(wrong.explanation!.split('\n')).toHaveLength(4);
    const late = disclose(key, judgeRound(key, q.id, q.answer, null, true));
    expect(late).toEqual({ correct: false, timeout: true, answer: q.answer, explanation: q.explanation });
    expect(late.explanation!.split('\n')).toHaveLength(3);
  });
});

describe.each(storeKinds)('block runner, judged by the server with its clock (%s)', (kind) => {
  const setup = async () => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await entry()]) });

  const attemptOf = async (h: Harness, token: string): Promise<Attempt> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
    expect(res.status).toBe(200);
    return res.body as Attempt;
  };
  const rightLane = (a: Attempt, i: number) => a.layout[i]!.indexOf(byId(a.order[i]!).answer);
  /** The countdown of round i starts: the server's ticket. */
  const ticketOf = async (h: Harness, token: string, a: Attempt, i: number) => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: a.attempt, round: i + 1, question: a.order[i] } });
    expect(res.status).toBe(200);
    expect(res.body.maxSeconds).toBe(MAX);
    return res.body.ticket as string;
  };
  const round = async (h: Harness, token: string, a: Attempt, i: number, body: Record<string, unknown>) => {
    const flow = await FLOW();
    return h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], ...body } });
  };

  /** Round i of attempt `a` like a learner plays it: the countdown starts (ticket), 5 s pass, then the block is hit — 'right', 'wrong' (the place after the right one) or 'timeout' (no block). */
  const play = async (h: Harness, token: string, a: Attempt, i: number, how: 'right' | 'wrong' | 'timeout') => {
    const ticket = await ticketOf(h, token, a, i);
    h.clock.advance(5000);
    if (how === 'timeout') return round(h, token, a, i, { timeout: true, ticket });
    const right = rightLane(a, i);
    const res = await round(h, token, a, i, { lane: how === 'right' ? right : (right + 1) % 4, ticket });
    expect(res.status, `round ${i + 1} ${how}`).toBe(200);
    return res;
  };

  it('pays 150 for 10 right blocks, each hit with its own round ticket within the time; every right round returns its 3 lines', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 10; i++) {
      const ticket = await ticketOf(h, token, a, i);
      h.clock.advance(5000);
      const res = await round(h, token, a, i, { lane: rightLane(a, i), ticket });
      expect(res.status).toBe(200);
      expect(res.body.judge).toEqual({ correct: true, answer: rightLane(a, i), explanation: byId(a.order[i]!).explanation, wrong: 0, ended: false });
      expect(res.body.challenge.state).toMatchObject({ bestRounds: i + 1, bestPoints: (i + 1) * 15 });
      if (i === 9) expect(res.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 15, totalPoints: 150 });
    }
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ challengeId: GAME, points: 150, bestRounds: 10 })]);
  });

  it('lives 3: the first wrong block is forgiven — the 3 lines and the why-not of the hit block, nothing about the other questions, one miss — and the run goes on with the NEXT question; the second one is forgiven too; the third wrong block ends it', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const flow = await FLOW();
    const a = await attemptOf(h, token);
    const right = rightLane(a, 0);
    const lane = (right + 2) % 4;
    const ticket = await ticketOf(h, token, a, 0);
    h.clock.advance(4000);
    const res = await round(h, token, a, 0, { lane, ticket });
    const q = byId(a.order[0]!);
    expect(res.status).toBe(200);
    expect(res.body.judge).toEqual({ correct: false, answer: right, explanation: `${q.explanation}\n${q.notWhy![a.layout[0]![lane]!]}`, wrong: 1, ended: false });
    expect(res.body.challenge.state).toMatchObject({ doneActions: 1, runFinished: false, bestRounds: 0, bestPoints: 0 });
    expect(res.body.cursor).toMatchObject({ stepId: flow[1]![0], actionIndex: flow[1]![1] });
    for (const other of key.questions) if (other.id !== q.id) expect(JSON.stringify(res.body)).not.toContain(other.explanation);
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 1, misses: 1, wrongInRun: 1 });
    expect(await h.store.listLedger(guid(1))).toEqual([]); // a wrong answer pays nothing
    // the question that was told is not asked again: round 1 is over for this run, whatever lane is sent
    const again = await round(h, token, a, 0, { lane: right, ticket: await ticketOf(h, token, a, 0) });
    expect([again.status, again.body.code]).toEqual([409, 'cursor_mismatch']);
    // round 2 is a right one: 1 right block = 15 points
    const ok = await play(h, token, a, 1, 'right');
    expect(ok.body.judge).toMatchObject({ correct: true, wrong: 1, ended: false });
    expect(ok.body.challenge.state).toMatchObject({ doneActions: 2, bestRounds: 1, bestPoints: 15 });
    // the second wrong block is forgiven as well (2 of 3): a miss, the run goes on at round 4, the best score is still the right blocks only
    const forgiven2 = await play(h, token, a, 2, 'wrong');
    expect(forgiven2.body.judge).toMatchObject({ correct: false, wrong: 2, ended: false });
    expect(forgiven2.body.challenge.state).toMatchObject({ doneActions: 3, runFinished: false, bestRounds: 1, bestPoints: 15 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 3, misses: 2, wrongInRun: 2 });
    const ok2 = await play(h, token, a, 3, 'right');
    expect(ok2.body.judge).toMatchObject({ correct: true, wrong: 2, ended: false });
    expect(ok2.body.challenge.state).toMatchObject({ doneActions: 4, bestRounds: 2, bestPoints: 30 });
    // the third wrong block ends the run: back at round 1, three misses, no forgiven wrong left, the best score is what it was
    const out = await play(h, token, a, 4, 'wrong');
    expect(out.body.judge).toMatchObject({ correct: false, wrong: 3, ended: true });
    expect(out.body.challenge.state).toMatchObject({ doneActions: 0, runFinished: false, bestRounds: 2, bestPoints: 30 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 3, wrongInRun: 0, runStartedAt: '' });
  });

  it('the score is the number of RIGHT blocks of a run: 9 right + 1 forgiven wrong = 135 points, a finished run that is not a completion; a worse run never lowers it; a full run completes', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    let last = await play(h, token, a, 0, 'right');
    for (let i = 1; i < 10; i++) {
      last = await play(h, token, a, i, i === 5 ? 'wrong' : 'right');
      expect(last.body.judge).toMatchObject({ correct: i !== 5, wrong: i < 5 ? 0 : 1, ended: false });
    }
    expect(last.body.completion).toBeUndefined();
    expect(last.body.challenge.state).toMatchObject({ doneActions: 10, runFinished: true, completed: false, status: 'in_progress', bestRounds: 9, bestPoints: 135, pointsAwarded: 135 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ challengeId: GAME, points: 135, bestRounds: 9 })]);

    // a worse run (3 right, then three wrong blocks) leaves the 135 alone
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) await play(h, token, b, i, 'right');
    await play(h, token, b, 3, 'wrong');
    await play(h, token, b, 4, 'wrong');
    const end = await play(h, token, b, 5, 'wrong');
    expect(end.body.judge).toMatchObject({ wrong: 3, ended: true });
    expect(end.body.challenge.state).toMatchObject({ bestRounds: 9, bestPoints: 135 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 135, bestRounds: 9 })]);

    // a run with every block right is the full score: +15, completed
    const c = await attemptOf(h, token);
    for (let i = 0; i < 9; i++) await play(h, token, c, i, 'right');
    const full = await play(h, token, c, 9, 'right');
    expect(full.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 15, totalPoints: 150 });
    expect(full.body.challenge.state).toMatchObject({ completed: true, status: 'completed', bestRounds: 10, bestPoints: 150 });
  });

  it('a forgiven wrong block as the LAST round ends the run there (9 right = 135, two forgiven = 8 right = 120, not completed); a time-out is a wrong answer too and is forgiven the same way', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 9; i++) await play(h, token, a, i, 'right');
    const last = await play(h, token, a, 9, 'wrong');
    expect(last.body.judge).toMatchObject({ correct: false, wrong: 1, ended: false });
    expect(last.body.completion).toBeUndefined();
    expect(last.body.challenge.state).toMatchObject({ doneActions: 10, runFinished: true, completed: false, bestRounds: 9, bestPoints: 135 });

    // two forgiven wrong blocks (rounds 9 and 10) in a worse run: 8 right = 120, the 135 stays
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    for (let i = 0; i < 8; i++) await play(h, token, b, i, 'right');
    expect((await play(h, token, b, 8, 'wrong')).body.judge).toMatchObject({ wrong: 1, ended: false });
    const lastTwo = await play(h, token, b, 9, 'wrong');
    expect(lastTwo.body.judge).toMatchObject({ correct: false, wrong: 2, ended: false });
    expect(lastTwo.body.challenge.state).toMatchObject({ doneActions: 10, runFinished: true, completed: false, bestRounds: 9, bestPoints: 135 });

    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const c = await attemptOf(h, token);
    const timeout = await play(h, token, c, 0, 'timeout');
    expect(timeout.body.judge).toMatchObject({ correct: false, timeout: true, wrong: 1, ended: false });
    expect(timeout.body.challenge.state).toMatchObject({ doneActions: 1 });
    const second = await play(h, token, c, 1, 'timeout');
    expect(second.body.judge).toMatchObject({ timeout: true, wrong: 2, ended: false });
    expect(second.body.challenge.state).toMatchObject({ doneActions: 2 });
    const third = await play(h, token, c, 2, 'timeout');
    expect(third.body.judge).toMatchObject({ timeout: true, wrong: 3, ended: true });
    expect(third.body.challenge.state).toMatchObject({ doneActions: 0 });
  });

  it('only the server counts: a restart (or an admin reset) gives the next run its forgiven wrong blocks back, and a stale count on a run that has not started is never read', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    await play(h, token, a, 0, 'wrong'); // forgiven: done 1, wrongInRun 1
    await play(h, token, a, 1, 'wrong'); // forgiven: done 2, wrongInRun 2
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const b = await attemptOf(h, token);
    const first = await play(h, token, b, 0, 'wrong');
    expect(first.body.judge).toMatchObject({ wrong: 1, ended: false }); // not 3: the restart cleared the run
    // an admin reset only clears `done` — the old count on the row must not make the next wrong block the second or the third one
    await h.store.updateProgress(guid(1), GAME, { done: 0, runStartedAt: '', runResult: '' }, '*');
    expect((await h.store.getProgress(guid(1), GAME))?.value.wrongInRun).toBe(1);
    const c = await attemptOf(h, token);
    const again = await play(h, token, c, 0, 'wrong');
    expect(again.body.judge).toMatchObject({ wrong: 1, ended: false });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 1, wrongInRun: 1 });
  });

  it('no block before the time is up (`timeout: true`, no lane): wrong with the 3 lines and `timeout`, no 400; a RIGHT block hit later than 20 s + 4 s is a time-out too; no ticket is refused', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const q = byId(a.order[0]!);
    // nothing hit
    let ticket = await ticketOf(h, token, a, 0);
    h.clock.advance(MAX * 1000);
    let res = await round(h, token, a, 0, { timeout: true, ticket });
    expect(res.status).toBe(200);
    expect(res.body.judge).toEqual({ correct: false, timeout: true, answer: rightLane(a, 0), explanation: q.explanation, wrong: 1, ended: false });
    // a right block, but the request comes too late for the server's clock
    const b = await attemptOf(h, token);
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    ticket = await ticketOf(h, token, b, 0);
    h.clock.advance((MAX + 4) * 1000 + 100);
    res = await round(h, token, b, 0, { lane: rightLane(b, 0), ticket });
    expect(res.status).toBe(200);
    expect(res.body.judge).toMatchObject({ correct: false, timeout: true });
    // without a ticket the server cannot know the time: refused, nothing written
    const c = await attemptOf(h, token);
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    res = await round(h, token, c, 0, { lane: rightLane(c, 0) });
    expect([res.status, res.body.code]).toEqual([400, 'round_invalid']);
    expect((await h.store.getProgress(guid(1), GAME))?.value.misses ?? 0).toBe(0); // the refused request wrote nothing (the restart before it had cleared the earlier misses)
  });
});
