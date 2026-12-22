import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { disclose, issueAttempt, newAttempt, readAttempt, roundsOf, judgeRound } from '../src/game';
import { GAME_KEYS, type GameKey } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* The whack-a-mole quiz (challenge 13, labs/ch-copilot-quiz-whack): a bank of 30 questions (ids 31..60) of which every attempt draws 10, the choices of every
   question shuffled per attempt (the signed attempt carries the layout), a time limit of 10 seconds per question kept by the server (game-timer.test.ts has the
   rule itself), and a wrong answer that is explained at once: the right choice, the explanation and why the picked choice is not it — for that one question only.
   The rules every game challenge shares (signed attempt, serial rounds, 150 points once, the floor, 503 without a key …) are in game-challenge.test.ts. */
const GAME = 'ch-copilot-quiz-whack';
const key = GAME_KEYS.get(GAME)!;
const byId = (qid: number) => key.questions.find((q) => q.id === qid)!;
const FIRST_ID = 31; // the bank was renumbered (it was 1..30): an attempt or a page from before can never be judged against the new answers
const IDS = Array.from({ length: 30 }, (_, i) => FIRST_ID + i);

/** The public question file (labs/<id>/game/questions.js), read the way a browser reads it. */
function publicQuestions(): { id: number; question: string; choices: string[] }[] {
  const text = readFileSync(resolve(__dirname, '../../labs', GAME, 'game/questions.js'), 'utf8');
  const win: { WHACK_QUESTIONS?: { id: number; question: string; choices: string[] }[] } = {};
  new Function('window', text)(win);
  return win.WHACK_QUESTIONS!;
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

describe('whack quiz: manifest, key and public question file', () => {
  it('is a published 150-point game challenge, order 14, of 10 rounds with a floor of 3 and a limit of 10 seconds per round', async () => {
    expect(await entry()).toMatchObject({ kind: 'challenge', status: 'published', challenge: { points: 150, order: 14, estMinutes: 10, minSecondsPerAction: 3, maxSecondsPerRound: 10, game: true } });
    expect(await FLOW()).toHaveLength(10);
  });

  it('is a bank of 30 questions, 10 per attempt, 4 choices each, shuffled, and explains a wrong tap at once (no `reveal: after`, no "read more" pointers)', () => {
    expect(key).toMatchObject({ choices: 4, rounds: 10, shuffleChoices: true });
    expect(key.reveal).toBeUndefined();
    expect(key.questions.map((q) => q.id)).toEqual(IDS);
    expect(roundsOf(key)).toBe(10);
    for (const q of key.questions) {
      expect(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices).toBe(true);
      expect(q.study, `Q${q.id} study`).toBeUndefined(); // the game stands on its own: no "더 자세히 보기: 챌린지 N"
    }
    const spread = [0, 1, 2, 3].map((i) => key.questions.filter((q) => q.answer === i).length);
    for (const n of spread) expect(n, `answers per position ${spread}`).toBeGreaterThanOrEqual(7);
  });

  it('presumes nothing: no word about other challenges, no "learned in" claim, in the questions, the choices, the explanations or the why-not lines', () => {
    const shown = readFileSync(resolve(__dirname, '../../labs', GAME, 'game/questions.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//, '');
    const everything = [shown, ...key.questions.flatMap((q) => [q.explanation, ...(q.notWhy ?? [])])].join('\n');
    expect(everything).not.toMatch(/챌린지|배운|1~11|앞에서|지난번/);
  });

  it('has no made-up, off-topic choice: every choice is a Copilot product, feature, app or term (the old filler answers are gone)', () => {
    const filler = /식당|예약 앱|프린터|메모장|사진|압축|인터넷|전화|우리 집|휴대폰|광고|배경 화면|음악|길을 찾|상상한|파일 공유|채팅 창/;
    for (const q of publicQuestions()) {
      for (const c of q.choices) expect(c, `Q${q.id} choice "${c}"`).not.toMatch(filler);
    }
  });

  it('writes each explanation for a first-time reader: 2–3 short lines, one thing per line, no metaphors', () => {
    for (const q of key.questions) {
      const lines = q.explanation.split('\n');
      expect(lines.length, `Q${q.id} lines`).toBeGreaterThanOrEqual(2);
      expect(lines.length, `Q${q.id} lines`).toBeLessThanOrEqual(3);
      for (const line of lines) {
        expect(line.trim(), `Q${q.id} empty line`).not.toBe('');
        expect(line.length, `Q${q.id} too long: ${line}`).toBeLessThanOrEqual(90);
      }
      expect(q.explanation, `Q${q.id}`).not.toMatch(/처럼 생각|비유|마치 /);
    }
  });

  it('has a “why not” line for every wrong choice that names the choice, and none for the right one', () => {
    const shown = new Map(publicQuestions().map((q) => [q.id, q]));
    for (const q of key.questions) {
      const choices = shown.get(q.id)!.choices;
      expect(q.notWhy, `Q${q.id} notWhy`).toHaveLength(4);
      q.notWhy!.forEach((line, i) => {
        if (i === q.answer) return expect(line, `Q${q.id} right choice has no why-not`).toBe('');
        expect(line.startsWith(`‘${choices[i]}’`), `Q${q.id} choice ${i}: ${line}`).toBe(true);
        expect(line.length, `Q${q.id} choice ${i} too long`).toBeLessThanOrEqual(110);
      });
    }
  });

  it('has exactly the key ids in the public file: short plain questions, 4 different short choices, and nothing that is in the key', () => {
    const shown = publicQuestions();
    expect(shown.map((q) => q.id)).toEqual(key.questions.map((q) => q.id));
    const text = readFileSync(resolve(__dirname, '../../labs', GAME, 'game/questions.js'), 'utf8');
    expect(text).not.toMatch(/\b(answer|explanation|study|notWhy)\b\s*:/);
    for (const q of shown) {
      expect(q.question.length, `Q${q.id}`).toBeLessThanOrEqual(80);
      expect(q.choices, `Q${q.id}`).toHaveLength(4);
      expect(new Set(q.choices).size, `Q${q.id} distinct`).toBe(4);
      for (const c of q.choices) expect(c.length, `Q${q.id} ${c}`).toBeLessThanOrEqual(24);
      const k = byId(q.id);
      expect(text).not.toContain(k.explanation);
      for (const line of k.notWhy!.filter(Boolean)) expect(text).not.toContain(line);
    }
  });

  it('every right answer is in the question’s explanation (so the player reads what was right) and the answers are spread over the four positions', () => {
    const shown = new Map(publicQuestions().map((q) => [q.id, q]));
    const spread = [0, 0, 0, 0];
    for (const k of key.questions) {
      const right = shown.get(k.id)!.choices[k.answer]!;
      spread[k.answer]! += 1;
      // the explanation names what is right (the choice's key words), e.g. "작업 영역", "자동화", "Cowork"
      const words = right.replace(/[()]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
      expect(words.some((w) => k.explanation.includes(w)), `Q${k.id} explanation should mention "${right}"`).toBe(true);
    }
    for (const n of spread) expect(n).toBeGreaterThanOrEqual(5);
  });
});

describe('whack quiz: drawing, signing and judging an attempt', () => {
  it('draws 10 different questions of the 30 in random order, with a random layout of the 4 choices for each', () => {
    const seen = new Set<number>();
    const orders = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const { order, layout } = newAttempt(key);
      expect(order).toHaveLength(10);
      expect(new Set(order).size).toBe(10);
      expect(order.every((id) => id >= FIRST_ID && id < FIRST_ID + 30)).toBe(true);
      expect(layout).toHaveLength(10);
      for (const row of layout!) expect([...row].sort()).toEqual([0, 1, 2, 3]);
      // the right choice is not in the same place on screen twice in a row
      const shown = order.map((id, k) => layout![k]!.indexOf(byId(id).answer));
      expect(shown.some((p, k) => k > 0 && p === shown[k - 1])).toBe(false);
      order.forEach((id) => seen.add(id));
      orders.add(order.join());
    }
    expect(seen.size).toBe(30); // every question comes up
    expect(orders.size).toBeGreaterThan(100);
  });

  it('puts the right choice at every position on screen (about evenly)', () => {
    const count = [0, 0, 0, 0];
    for (let i = 0; i < 400; i++) {
      const { order, layout } = newAttempt(key);
      order.forEach((id, k) => (count[layout![k]!.indexOf(byId(id).answer)]! += 1));
    }
    for (const n of count) expect(n).toBeGreaterThan(800); // 4000 draws → ~1000 each
  });

  it('signs the layout with the order: a token reads back its order and layout; an edited layout, a missing one or a foreign user is refused', () => {
    const { order, layout } = newAttempt(key);
    const secret = 'secret-for-tests';
    const expectFor = (userId: string, nowMs: number) => ({ challengeId: GAME, userId, key, nowMs });
    const token = issueAttempt(secret, GAME, 'u1', order, 1000, layout);
    expect(readAttempt(token, secret, expectFor('u1', 2000))).toEqual({ order, layout });
    expect(() => readAttempt(token, secret, expectFor('u2', 2000))).toThrow(/문제 정보/);

    const [body, sig] = token.split('.') as [string, string];
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString());
    const forge = (patch: object) => `${Buffer.from(JSON.stringify({ ...parsed, ...patch })).toString('base64url')}.${sig}`;
    expect(() => readAttempt(forge({ p: layout!.map((row) => [...row].reverse()) }), secret, expectFor('u1', 2000))).toThrow(); // signature no longer fits
    // a correctly signed token that does not fit the key is refused too
    const missing = issueAttempt(secret, GAME, 'u1', order, 1000);
    expect(() => readAttempt(missing, secret, expectFor('u1', 2000))).toThrow(/문제 정보/);
    const short = issueAttempt(secret, GAME, 'u1', order.slice(0, 9), 1000, layout!.slice(0, 9));
    expect(() => readAttempt(short, secret, expectFor('u1', 2000))).toThrow(/문제 정보/);
    const repeated = issueAttempt(secret, GAME, 'u1', [order[0]!, ...order.slice(0, 9)], 1000, layout!);
    expect(() => readAttempt(repeated, secret, expectFor('u1', 2000))).toThrow(/문제 정보/);
    const badRow = issueAttempt(secret, GAME, 'u1', order, 1000, layout!.map((row, i) => (i === 0 ? [0, 0, 1, 2] : row)));
    expect(() => readAttempt(badRow, secret, expectFor('u1', 2000))).toThrow(/문제 정보/);
    const outside = issueAttempt(secret, GAME, 'u1', [...order.slice(0, 9), FIRST_ID + 30], 1000, layout!);
    expect(() => readAttempt(outside, secret, expectFor('u1', 2000))).toThrow(/문제 정보/);
    expect(() => readAttempt(token, secret, expectFor('u1', 1000 + 25 * 3_600_000))).toThrow(/너무 오래/);
  });

  it('refuses an attempt from before the new bank (ids 1..30): a stale page or an old token is never judged against the new answers', () => {
    const secret = 'secret-for-tests';
    const old = Array.from({ length: 10 }, (_, i) => i + 1);
    const layout = old.map(() => [0, 1, 2, 3]);
    const token = issueAttempt(secret, GAME, 'u1', old, 1000, layout);
    expect(() => readAttempt(token, secret, { challengeId: GAME, userId: 'u1', key, nowMs: 2000 })).toThrow(/문제 정보/);
    expect(key.questions.some((q) => q.id <= 30)).toBe(false);
  });

  it('judges the position on screen through the layout: a lane is right only where the shuffled right choice stands', () => {
    const row = [2, 0, 3, 1]; // screen position → the question's own choice
    const q = key.questions[0]!;
    const onScreen = row.indexOf(q.answer);
    for (let lane = 0; lane < 4; lane++) {
      const judge = judgeRound(key, q.id, lane, row);
      expect(judge.correct).toBe(lane === onScreen);
      expect(judge.answer).toBe(onScreen);
    }
  });

  it('explains a wrong answer at once: the right choice and the explanation ending with why the picked choice is not it — a right answer just the explanation', () => {
    const q = key.questions[3]!; // the right choice is the 4th of its own order
    const right = judgeRound(key, q.id, q.answer);
    const pick = (q.answer + 1) % 4;
    const wrong = judgeRound(key, q.id, pick);
    expect(disclose(key, right)).toEqual({ correct: true, answer: q.answer, explanation: q.explanation });
    expect(disclose(key, wrong)).toEqual({ correct: false, answer: q.answer, explanation: `${q.explanation}\n${q.notWhy![pick]}` });
  });

  it('still supports a key that keeps the answer back (`reveal: after`) and a key with `study` pointers: a wrong tap gets just `study`, whoever asks; a key without notWhy/study (the surfer) is unchanged', () => {
    const withStudy: GameKey = { ...key, reveal: 'after', questions: key.questions.map((q) => ({ ...q, study: '더 자세히 보기: 시험용' })) };
    const q = withStudy.questions[3]!;
    const wrong = judgeRound(withStudy, q.id, (q.answer + 1) % 4);
    expect(disclose(withStudy, wrong)).toEqual({ correct: false, study: q.study });
    expect(disclose(withStudy, judgeRound(withStudy, q.id, q.answer))).toMatchObject({ correct: true, answer: q.answer });
    const plain: GameKey = { choices: 4, questions: [{ id: 1, answer: 2, explanation: 'x' }] };
    expect(disclose(plain, judgeRound(plain, 1, 0))).toEqual({ correct: false, answer: 2, explanation: 'x' });
  });
});

describe.each(storeKinds)('whack quiz, judged by the server (%s)', (kind) => {
  const setup = async (options: { env?: Record<string, string> } = {}) => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await entry()]), env: options.env });

  const attemptOf = async (h: Harness, token: string): Promise<Attempt> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
    expect(res.status).toBe(200);
    return res.body as Attempt;
  };
  /** The position on screen where round i of the attempt shows the right choice. */
  const rightLane = (a: Attempt, i: number) => a.layout[i]!.indexOf(byId(a.order[i]!).answer);
  const wrongLane = (a: Attempt, i: number) => (rightLane(a, i) + 1) % 4;
  /** The game has a time limit: every round starts with the server's clock (the ticket), the way the page does it when the countdown starts. */
  const ticketOf = async (h: Harness, token: string, a: Attempt, i: number): Promise<string | undefined> => {
    const res = await h.call('POST', `/api/challenges/${GAME}/game/round`, { token, body: { attempt: a.attempt, round: i + 1, question: a.order[i] } });
    return res.status === 200 ? (res.body.ticket as string) : undefined;
  };
  const round = async (h: Harness, token: string, a: Attempt, i: number, lane?: number, patch: Record<string, unknown> = {}) => {
    const flow = await FLOW();
    const ticket = 'ticket' in patch ? patch.ticket : await ticketOf(h, token, a, i);
    return h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: a.attempt, question: a.order[i], lane: lane ?? rightLane(a, i), ticket, ...patch } });
  };
  const play = async (h: Harness, token: string, a: Attempt, gapMs: number, count = 10) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push(await round(h, token, a, i));
      h.clock.advance(gapMs);
    }
    return out;
  };

  it('hands out the order of 10 questions and a layout of 10 rows; the response and the token carry no answer, explanation or study', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    expect(a.rounds).toBe(10);
    expect(a.order).toHaveLength(10);
    expect(new Set(a.order).size).toBe(10);
    expect(a.layout).toHaveLength(10);
    const text = JSON.stringify(a);
    const payload = Buffer.from(a.attempt.split('.')[0]!, 'base64url').toString();
    for (const q of key.questions) {
      for (const part of [q.explanation, q.study!, ...q.notWhy!.filter(Boolean)]) {
        expect(text).not.toContain(part);
        expect(payload).not.toContain(part);
      }
    }
    expect(payload).not.toMatch(/answer|explanation|study|notWhy/);
    expect(JSON.stringify(await attemptOf(h, token))).not.toBe(text); // a new draw every time
  });

  it('pays 150 for 10 right answers at game pace (15 per round, raised round by round); every right round returns its explanation and the position that was tapped', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const results = await play(h, token, a, 4000);
    results.forEach((res, i) => {
      expect(res.status).toBe(200);
      expect(res.body.judge).toEqual({ correct: true, answer: rightLane(a, i), explanation: byId(a.order[i]!).explanation });
      expect(res.body.challenge.state).toMatchObject({ bestRounds: i + 1, bestPoints: (i + 1) * 15, pointsAwarded: (i + 1) * 15 });
      expect(res.body.completion === undefined).toBe(i < 9); // only the last round of a run carries `completion`
    });
    expect(results[9]?.body.completion).toEqual({ completed: true, firstTime: true, awarded: true, pointsAwarded: 15, totalPoints: 150 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ challengeId: GAME, points: 150, bestRounds: 10 })]);

    // played again: nothing changes (the best score never goes down, a full score cannot go up)
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const again = await play(h, token, await attemptOf(h, token), 4000);
    expect(again[9]?.body.completion).toMatchObject({ awarded: false, pointsAwarded: 0, totalPoints: 150, reason: 'already_completed' });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 150, bestRounds: 10 })]);
  });

  it('best score by rounds (10 of a bank of 30): every right round raises it, a worse attempt changes nothing, a better one adds only the difference; completed only at a full score', async () => {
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
        h.clock.advance(4000);
      }
      if (right < 10) expect((await round(h, token, a, right, wrongLane(a, right))).body.judge.correct).toBe(false);
      h.clock.advance(4000);
    };

    expect(await stateOf()).toMatchObject({ status: 'not_started', bestRounds: 0, bestPoints: 0, completed: false });
    await attempt(3);
    expect(await ledgerOf()).toMatchObject({ points: 45, bestRounds: 3 }); // floor(150 × 3 / 10): the rounds of the attempt, not the 30 questions of the bank
    expect(await account()).toEqual({ total: 45, challengesCompleted: 0 });
    expect(await stateOf()).toMatchObject({ status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 45, percent: 30, pointsAwarded: 45 });
    const firstAt = (await ledgerOf()).awardedAt;

    await attempt(2); // worse: nothing changes
    expect(await ledgerOf()).toMatchObject({ points: 45, bestRounds: 3, awardedAt: firstAt });
    await attempt(3); // the same: nothing changes
    await attempt(0); // wrong at once: still 45
    expect(await account()).toEqual({ total: 45, challengesCompleted: 0 });

    await attempt(7); // better: 105 — the total grows by the difference
    expect(await ledgerOf()).toMatchObject({ points: 105, bestRounds: 7 });
    expect(await account()).toEqual({ total: 105, challengesCompleted: 0 });
    expect(await h.store.listLedger(guid(1))).toHaveLength(1);

    await attempt(10); // a full score completes it: 150 in all, one row
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
    expect(await stateOf()).toMatchObject({ status: 'completed', completed: true, bestRounds: 10, bestPoints: 150, percent: 100 });
    const doneAt = (await ledgerOf()).awardedAt;
    await attempt(4); // nothing can lower it any more
    await attempt(10);
    expect(await ledgerOf()).toMatchObject({ points: 150, bestRounds: 10, awardedAt: doneAt });
    expect(await account()).toEqual({ total: 150, challengesCompleted: 1 });
  });

  it('a wrong answer is a miss, the run goes back to round 1 (the rounds before it stay as the best score) — and the response explains that one question: the right choice, the explanation, why the picked choice is not it, where to read more', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    for (let i = 0; i < 3; i++) {
      expect((await round(h, token, a, i)).status).toBe(200);
      h.clock.advance(4000);
    }
    const lane = wrongLane(a, 3);
    const wrong = await round(h, token, a, 3, lane);
    expect(wrong.status).toBe(200);
    const q = byId(a.order[3]!);
    const picked = a.layout[3]![lane]!; // the choice's own index
    expect(wrong.body.judge).toEqual({ correct: false, answer: rightLane(a, 3), explanation: `${q.explanation}\n${q.notWhy![picked]}`, study: q.study });
    expect(wrong.body.challenge.state).toMatchObject({ doneActions: 0, status: 'in_progress', completed: false, bestRounds: 3, bestPoints: 45, pointsAwarded: 45 });
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 1, runStartedAt: '' });
    // the lanes of one round cannot be tried one after another: the next try is already round 1
    const retry = await round(h, token, a, 3, rightLane(a, 3));
    expect([retry.status, retry.body.code]).toEqual([409, 'cursor_mismatch']);
  });

  it('a wrong tap explains only the question it was for: no other question’s explanation, and the misses never pay', async () => {
    const h = await setup();
    const token = h.userToken(1);
    for (let k = 0; k < 8; k++) {
      const a = await attemptOf(h, token);
      const res = await round(h, token, a, 0, wrongLane(a, 0));
      const q = byId(a.order[0]!);
      expect(res.body.judge.answer).toBe(rightLane(a, 0));
      const raw = JSON.stringify(res.body);
      expect(raw).toContain(JSON.stringify(q.explanation).slice(1, -1));
      for (const other of key.questions.filter((o) => o.id !== q.id)) expect(raw, `Q${other.id}`).not.toContain(JSON.stringify(other.explanation).slice(1, -1));
      h.clock.advance(4000);
    }
    expect(await h.store.listLedger(guid(1))).toEqual([]);
    expect((await h.store.getProgress(guid(1), GAME))?.value).toMatchObject({ done: 0, misses: 8 });
  });

  it('a learner with the full score (or with only a partial one) gets the same explanation for a wrong tap: nothing about the score changes what is explained', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const wrongAfter = async () => {
      await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
      const a = await attemptOf(h, token);
      const lane = wrongLane(a, 0);
      const wrong = await round(h, token, a, 0, lane);
      const q = byId(a.order[0]!);
      expect(wrong.body.judge).toEqual({ correct: false, answer: rightLane(a, 0), explanation: `${q.explanation}\n${q.notWhy![a.layout[0]![lane]!]}`, study: q.study });
    };
    await wrongAfter(); // no score at all yet
    await play(h, token, await attemptOf(h, token), 4000);
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 150, bestRounds: 10 })]);
    await wrongAfter(); // a full score
  });

  it('judges the position on screen, not the question’s own choice index: the same lane is right in one attempt and wrong in another', async () => {
    const h = await setup();
    const token = h.userToken(1);
    let sawDifferent = false;
    for (let k = 0; k < 12 && !sawDifferent; k++) {
      const a = await attemptOf(h, token);
      const own = byId(a.order[0]!).answer;
      if (own === rightLane(a, 0)) continue; // layout happens to keep it in place
      sawDifferent = true;
      const res = await round(h, token, a, 0, own); // the choice's own index is the wrong place on screen
      expect(res.body.judge.correct).toBe(false);
      h.clock.advance(4000);
    }
    expect(sawDifferent).toBe(true);
  });

  it('refuses a layout that was not signed, a token without a layout, another user’s token and a lane outside 0..3', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const a = await attemptOf(h, token);
    const code = async (pending: ReturnType<typeof round>) => {
      const r = await pending;
      return [r.status, r.body.code];
    };
    const other = await attemptOf(h, h.userToken(2));
    expect(await code(round(h, token, other, 0))).toEqual([400, 'attempt_invalid']);
    const [body, sig] = a.attempt.split('.') as [string, string];
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString());
    const noLayout = Buffer.from(JSON.stringify({ ...parsed, p: undefined })).toString('base64url');
    expect(await code(round(h, token, a, 0, undefined, { attempt: `${noLayout}.${sig}` }))).toEqual([400, 'attempt_invalid']);
    for (const lane of [-1, 4, 1.5, '0']) expect((await round(h, token, a, 0, undefined, { lane })).status, String(lane)).toBe(400);
    expect(await code(round(h, token, a, 0, undefined, { question: a.order[1] }))).toEqual([400, 'question_mismatch']);
    expect(await h.store.getProgress(guid(1), GAME)).toBeNull();
    // no lane at all is "no choice in time" for this game (it has a time limit): a wrong answer with `timeout`, not a mistake of the page (game-timer.test.ts)
    const none = await round(h, token, a, 0, undefined, { lane: null });
    expect([none.status, none.body.judge?.correct, none.body.judge?.timeout]).toEqual([200, false, true]);
  });

  it('keeps the floor of 3 seconds per round: a run faster than that is not credited beyond round 1; exactly 3 s is fine', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const quick = await play(h, token, await attemptOf(h, token), 2999);
    // only round 1 (no gap before it) is credited: 15 points; the whole run at 2.999 s per round is "too fast" for a score
    expect(quick[9]?.body.completion).toMatchObject({ awarded: false, reason: 'too_fast', totalPoints: 15 });
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 15, bestRounds: 1 })]);
    await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
    const exact = await play(h, token, await attemptOf(h, token), 3000);
    expect(exact[9]?.body.completion).toMatchObject({ awarded: true, pointsAwarded: 15, totalPoints: 150 });
  });

  it('refuses the old way: a plain action, miss or hint without a judged round', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const flow = await FLOW();
    for (const event of ['action', 'miss', 'hint']) {
      const res = await h.call('POST', `/api/challenges/${GAME}/progress`, { token, body: { stepId: flow[0]![0], actionIndex: 0, event } });
      expect([res.status, res.body.code]).toEqual([400, 'judge_required']);
    }
    expect(await h.store.getProgress(guid(1), GAME)).toBeNull();
  });
});
