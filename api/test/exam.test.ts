import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/domain';
import { examMasks, examOrder, gradeExam, issueExamAttempt, maskOf, newExamAttempt, parseExamMark, readExamAttempt } from '../src/exam';
import { issueAttempt } from '../src/game';
import { EXAM_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, StaticLabCatalog, type LabEntry } from '../src/labs';
import { harness, storeKinds, TOKEN_SECRET, type Harness } from './helpers';
import { guid } from './support/fake-verifier';

/* The exam challenge (ch-copilot-exam, challenge 17): a paper of 10 multiple-choice questions made of whole passage bundles of a 20-question bank, handed in ONCE and
   graded as a whole by the server — 15 points per right answer (150 for 10), the best score is kept like a game's, a paper cannot be graded twice. The game challenges'
   rules (judging round by round) are in game-challenge.test.ts and are not touched: this file also checks that the exam is refused by their routes. */
const EXAM = 'ch-copilot-exam';
const key = EXAM_KEYS.get(EXAM)!;
const byId = (qid: number) => key.questions.find((q) => q.id === qid)!;

interface PublicBank {
  v: number;
  bundles: { id: string; head?: boolean; passage?: string[]; table?: unknown; questions: { id: number; stem: string; box?: unknown; choices?: string[]; table?: { head: string[]; rows: string[][] }; grid?: number }[] }[];
}
const bankPath = resolve(__dirname, '../../labs', EXAM, 'exam/questions.json');
const bankText = readFileSync(bankPath, 'utf8');
const bank = JSON.parse(bankText) as PublicBank;

const entry = async (): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === EXAM);
  if (!found) throw new Error(`${EXAM} is not in the bundled manifest`);
  return found;
};

interface Paper {
  attempt: string;
  bundles: string[];
  questions: number[];
  rounds: number;
}

const wrongOf = (qid: number) => (byId(qid).answer + 1) % key.choices;
/** An answer sheet with exactly `right` right answers (the first ones of the paper), the others wrong. */
const sheet = (paper: Paper, right: number): (number | null)[] => paper.questions.map((qid, i) => (i < right ? byId(qid).answer : wrongOf(qid)));
const TIME = 60_000; // longer than the floor of 5 s × 9

describe('exam: manifest, key and public bank', () => {
  it('is a published 150-point challenge, order 17, of 10 rounds with a floor of 5 seconds — no iframe entry, no round time limit', async () => {
    const e = await entry();
    expect(e).toMatchObject({ kind: 'challenge', status: 'published', challenge: { points: 150, order: 17, estMinutes: 15, minSecondsPerAction: 5, game: true } });
    expect(e.challenge!.maxSecondsPerRound).toBeUndefined();
    expect(buildOutline(e.outline).flat).toHaveLength(10);
  });

  it('has 20 questions in 8 bundles that cover each question once, 5 choices each, and every source is named', () => {
    expect(key).toMatchObject({ choices: 5, rounds: 10 });
    expect(key.questions.map((q) => q.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const q of key.questions) {
      expect(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 5, `Q${q.id} answer`).toBe(true);
      expect(q.explanation.trim().length, `Q${q.id}`).toBeGreaterThan(20);
      expect(q.explanation, `Q${q.id}: easy words, no metaphors or maker's talk`).not.toMatch(/비유|마치 |챌린지|데모|이번 챌린지/);
    }
    expect(key.bundles.map((b) => b.questions)).toEqual([[1, 2, 3, 4], [5, 6, 7], [8, 9, 10], [11, 12, 13], [14, 15, 16], [17, 18], [19], [20]]);
    for (const b of key.bundles) for (const s of b.sources) expect(key.sources[s], `${b.id} source ${s}`).toBeTruthy();
  });

  it('can compose 28 different papers of exactly 10 questions out of whole bundles (at least 4 are needed)', () => {
    const masks = examMasks(key);
    expect(masks).toHaveLength(28);
    for (const mask of masks) {
      const ids = key.bundles.filter((_, i) => mask & (1 << i)).map((b) => b.id);
      expect(examOrder(key, ids)).toHaveLength(10);
      expect(maskOf(key, ids)).toBe(mask);
    }
  });

  it('has exactly the key ids in the public bank, with five choices each, and nothing of the key in the file (no answer, no explanation, no mark of a right choice)', () => {
    expect(bank.bundles.map((b) => [b.id, b.questions.map((q) => q.id)])).toEqual(key.bundles.map((b) => [b.id, b.questions]));
    for (const b of bank.bundles) {
      expect(Object.keys(b).every((k) => ['id', 'head', 'passage', 'table', 'questions'].includes(k)), `${b.id} keys`).toBe(true);
      for (const q of b.questions) {
        expect(Object.keys(q).every((k) => ['id', 'stem', 'box', 'choices', 'table', 'grid'].includes(k)), `Q${q.id} keys`).toBe(true);
        expect(q.choices?.length ?? q.table?.rows.length, `Q${q.id} choices`).toBe(5);
      }
    }
    expect(bankText).not.toMatch(/"(answer|explanation|correct|solution|notWhy)"/);
    for (const q of key.questions) {
      expect(bankText, `Q${q.id} explanation`).not.toContain(q.explanation);
      for (const sentence of q.explanation.split(/(?<=[.!?])\s+/)) expect(bankText, `Q${q.id}: ${sentence}`).not.toContain(sentence);
    }
    expect(bankText).not.toMatch(/\[3점\]/); // the points per question of the original paper are not used
  });

  it('keeps the choice order of the original paper in the bank (a paper never shuffles the choices): ① of Q12’s table is 편집·채팅·계획', () => {
    const q12 = bank.bundles.flatMap((b) => b.questions).find((q) => q.id === 12)!;
    expect(q12.table!.rows[0]).toEqual(['편집', '채팅', '계획']);
    expect(byId(12).answer).toBe(1); // ② 채팅·계획·편집
    expect(q12.table!.rows[byId(12).answer]).toEqual(['채팅', '계획', '편집']);
  });
});

describe('exam: drawing a paper', () => {
  it('always has 10 questions of whole bundles (in bundle order inside a bundle), every bundle at most once; all 28 compositions come up; the bundle order is random', () => {
    const seen = new Set<number>();
    const firsts = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const { bundles, mask } = newExamAttempt(key);
      const order = examOrder(key, bundles);
      expect(order).toHaveLength(10);
      expect(new Set(order).size).toBe(10);
      expect(new Set(bundles).size).toBe(bundles.length);
      for (const id of bundles) {
        const own = key.bundles.find((b) => b.id === id)!.questions;
        const at = order.indexOf(own[0]!);
        expect(order.slice(at, at + own.length), `${id} stays together and in order`).toEqual(own);
      }
      expect(maskOf(key, bundles)).toBe(mask);
      seen.add(mask);
      firsts.add(bundles[0]!);
    }
    expect(seen.size).toBe(28);
    expect(firsts.size).toBeGreaterThan(4);
  });

  it('never draws a composition it is told to avoid, and still draws one when everything is avoided', () => {
    const masks = examMasks(key);
    for (let i = 0; i < 100; i++) {
      const avoid = new Set([masks[i % masks.length]!]);
      expect(avoid.has(newExamAttempt(key, avoid).mask)).toBe(false);
    }
    expect(masks).toContain(newExamAttempt(key, new Set(masks)).mask);
  });

  it('numbers the sources of a paper with the numbers of the paper (1–10), not of the bank', () => {
    const paper = ['b8', 'b4', 'b1', 'b6'];
    const sources = gradeExam(key, { bundles: paper, order: examOrder(key, paper), mask: maskOf(key, paper), issuedAt: 0, mark: 'x' }, Array(10).fill(null), 150).sources;
    expect(sources).toEqual([
      { title: key.sources.prompts, questions: [1, 5, 6, 7, 8, 9, 10] },
      { title: key.sources.excel, questions: [2, 3, 4] },
      { title: key.sources.chat, questions: [1] },
      { title: key.sources.refer, questions: [5, 6, 7, 8] },
    ]);
  });
});

describe.each(storeKinds)('exam, graded by the server (%s)', (kind) => {
  const setup = async (env: Record<string, string> = {}) => harness({ kind, accounts: true, catalog: new StaticLabCatalog([await entry()]), env });

  const paperOf = async (h: Harness, token: string, previous?: string): Promise<Paper> => {
    const res = await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token, ...(previous ? { body: { previous } } : {}) });
    expect(res.status).toBe(200);
    return res.body as Paper;
  };
  const submit = (h: Harness, token: string, paper: Paper, answers: unknown) => h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt: paper.attempt, answers } });
  /** A paper handed in after a fair time: the clock moves on first. */
  const handIn = async (h: Harness, token: string, right: number) => {
    const paper = await paperOf(h, token);
    h.clock.advance(TIME);
    return { paper, res: await submit(h, token, paper, sheet(paper, right)) };
  };

  it('gives a paper of 10 questions with the questions in bundle order — and nothing that is in the key', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const paper = await paperOf(h, token);
    expect(paper.rounds).toBe(10);
    expect(paper.questions).toEqual(examOrder(key, paper.bundles));
    expect(paper.questions).toHaveLength(10);
    expect(Object.keys(paper).sort()).toEqual(['attempt', 'bundles', 'questions', 'rounds', 'serverTime']);
    const text = JSON.stringify(paper);
    for (const q of key.questions) expect(text).not.toContain(q.explanation);
    expect(text).not.toMatch(/answer|explanation/);
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`)).status).toBe(401); // sign-in needed
    expect((await h.call('POST', `/api/challenges/nope/exam/attempt`, { token })).status).toBe(404);
  });

  it('pays 15 points per right answer: 0, 1, 5, 9 and 10 right — the score of the paper, the best score and the ledger agree; only 10 right is "completed"', async () => {
    const h = await setup();
    for (const [n, right] of [[1, 0], [2, 1], [3, 5], [4, 9], [5, 10]] as const) {
      const token = h.userToken(n);
      const { paper, res } = await handIn(h, token, right);
      expect(res.status).toBe(200);
      expect(res.body.result).toMatchObject({ correct: right, total: 10, score: right * 15, credit: { awarded: right > 0, pointsAwarded: right * 15, totalPoints: right * 15 } });
      expect(res.body.result.items).toHaveLength(10);
      expect(res.body.result.items.map((i: { qid: number }) => i.qid)).toEqual(paper.questions);
      expect(res.body.challenge.state).toMatchObject({ bestRounds: right, bestPoints: right * 15, pointsAwarded: right * 15, completed: right === 10, doneActions: 0, runFinished: false });
      expect(res.body.points.total).toBe(right * 15);
      const ledger = await h.store.listLedger(guid(n));
      expect(ledger).toEqual(right === 0 ? [] : [expect.objectContaining({ challengeId: EXAM, points: right * 15, bestRounds: right })]);
    }
  });

  it('answers each question with the right choice, the explanation and whether it was right — numbered 1–10 — and a blank question is wrong with `chosen: null`', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const paper = await paperOf(h, token);
    const answers = sheet(paper, 10);
    answers[2] = null; // left blank
    answers[7] = wrongOf(paper.questions[7]!);
    h.clock.advance(TIME);
    const res = await submit(h, token, paper, answers);
    expect(res.body.result.correct).toBe(8);
    expect(res.body.result.score).toBe(120);
    res.body.result.items.forEach((item: any, i: number) => {
      const q = byId(paper.questions[i]!);
      expect(item).toEqual({ n: i + 1, qid: q.id, chosen: answers[i], answer: q.answer, correct: answers[i] === q.answer, explanation: q.explanation });
    });
    expect(res.body.result.items[2]).toMatchObject({ chosen: null, correct: false });
  });

  it('keeps the best score — a lower paper does not lower it, a higher one adds only the difference, 10 right completes it, and nothing is paid twice', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const total = async () => (await h.call('GET', '/api/challenges', { token })).body.points.total;
    expect((await handIn(h, token, 4)).res.body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 60 });
    const lower = (await handIn(h, token, 2)).res;
    expect(lower.body.result).toMatchObject({ correct: 2, score: 30, credit: { awarded: false, pointsAwarded: 0, reason: 'already_completed' } });
    expect(lower.body.challenge.state).toMatchObject({ bestPoints: 60, bestRounds: 4, completed: false });
    expect(await total()).toBe(60);
    const same = (await handIn(h, token, 4)).res;
    expect(same.body.result.credit).toMatchObject({ awarded: false, pointsAwarded: 0, reason: 'already_completed' });
    const higher = (await handIn(h, token, 7)).res;
    expect(higher.body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 45, totalPoints: 105 });
    expect((await handIn(h, token, 10)).res.body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 45, totalPoints: 150 });
    const after = (await handIn(h, token, 3)).res;
    expect(after.body.challenge.state).toMatchObject({ bestPoints: 150, completed: true });
    expect(after.body.result.credit.pointsAwarded).toBe(0);
    expect(await total()).toBe(150);
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 150, bestRounds: 10 })]);
  });

  it('a paper handed in faster than 5 s × 9 is graded (the answers are shown) but earns nothing — `too_fast`', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const paper = await paperOf(h, token);
    h.clock.advance(20_000);
    const res = await submit(h, token, paper, sheet(paper, 10));
    expect(res.status).toBe(200);
    expect(res.body.result).toMatchObject({ correct: 10, score: 150, credit: { awarded: false, pointsAwarded: 0, reason: 'too_fast' } });
    expect(await h.store.listLedger(guid(1))).toEqual([]);
    expect(res.body.challenge.state).toMatchObject({ bestPoints: 0, completed: false });
    // the server-wide switch (CHALLENGE_MIN_SECONDS_PER_ACTION=0) turns the floor off for every challenge
    const off = await setup({ CHALLENGE_MIN_SECONDS_PER_ACTION: '0' });
    const t2 = off.userToken(2);
    const paper2 = await paperOf(off, t2);
    off.clock.advance(1000);
    expect((await submit(off, t2, paper2, sheet(paper2, 3))).body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 45 });
  });

  it('refuses a forged, foreign, mixed-up or expired paper token (400), and a wrong answer sheet (400) — nothing is graded or paid', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const paper = await paperOf(h, token);
    h.clock.advance(TIME);
    const answers = sheet(paper, 10);
    const [body, signature] = paper.attempt.split('.') as [string, string];
    const forged = [
      `${body}.${signature.slice(0, -2)}AA`,
      `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), b: ['b1', 'b2', 'b3'] })).toString('base64url')}.${signature}`, // another composition, old signature
      'x.y',
      '',
      `${body}.${signature}.extra`,
    ];
    for (const attempt of forged) {
      const res = await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt, answers } });
      expect(res.status, attempt.slice(0, 30)).toBe(400);
      expect(res.body.code).toBe('attempt_invalid');
    }
    // somebody else's paper
    const other = h.userToken(2);
    expect((await submit(h, other, paper, answers)).body.code).toBe('attempt_invalid');
    // the token of a game round (same secret, other domain) or of another kind of paper is not an exam paper
    const gameToken = issueAttempt(TOKEN_SECRET, EXAM, guid(1), paper.questions, h.clock.now);
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt: gameToken, answers } })).body.code).toBe('attempt_invalid');
    const own = issueExamAttempt(TOKEN_SECRET, 'ch-other', guid(1), paper.bundles, h.clock.now);
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token, body: { attempt: own, answers } })).body.code).toBe('attempt_invalid');
    // a wrong answer sheet
    for (const bad of [undefined, null, 'abc', answers.slice(0, 9), [...answers, 1], answers.map((a, i) => (i === 3 ? 5 : a)), answers.map((a, i) => (i === 3 ? -1 : a)), answers.map((a, i) => (i === 3 ? 1.5 : a)), answers.map((a, i) => (i === 3 ? '2' : a))]) {
      const res = await submit(h, token, paper, bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.code).toBe('bad_request');
    }
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/submit`, { token })).status).toBe(400);
    expect(await h.store.listLedger(guid(1))).toEqual([]);
    // an expired paper (24 h)
    h.clock.advance(25 * 3_600_000);
    const late = await submit(h, token, paper, answers);
    expect(late.status).toBe(400);
    expect(late.body.code).toBe('attempt_expired');
    expect(await h.store.listLedger(guid(1))).toEqual([]);
  });

  it('a paper can be handed in once: the same paper with other answers (after the right ones were shown), an older paper, and a paper that is no longer the latest are refused (409) — the same answers again are just answered again', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const first = await paperOf(h, token);
    h.clock.advance(1000);
    const older = await paperOf(h, token); // drawn later, so it is the newer one
    h.clock.advance(TIME);
    const res = await submit(h, token, older, sheet(older, 3));
    expect(res.body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 45 });
    // the right answers were shown — better answers on the same paper do not count
    const again = await submit(h, token, older, sheet(older, 10));
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('attempt_used');
    // the older paper is dead too
    const dead = await submit(h, token, first, sheet(first, 10));
    expect(dead.status).toBe(409);
    expect(dead.body.code).toBe('attempt_used');
    expect((await h.call('GET', `/api/challenges/${EXAM}`, { token })).body.challenge.state).toMatchObject({ bestPoints: 45, bestRounds: 3 });
    // a lost response: the very same request is answered again with the very same result, and nothing is paid again
    const retry = await submit(h, token, older, sheet(older, 3));
    expect(retry.status).toBe(200);
    expect(retry.body.result).toMatchObject({ correct: 3, score: 45, replayed: true, credit: { awarded: false, pointsAwarded: 0, reason: 'already_completed' } });
    expect(retry.body.result.items).toEqual(res.body.result.items);
    expect(retry.body.points.total).toBe(45);
    // the next paper works
    h.clock.advance(1000);
    const fresh = await paperOf(h, token);
    h.clock.advance(TIME);
    expect((await submit(h, token, fresh, sheet(fresh, 8))).body.result.credit).toMatchObject({ awarded: true, pointsAwarded: 75, totalPoints: 120 });
  });

  it('the same paper sent twice at the same time pays once; both requests get an answer', async () => {
    const h = await setup();
    const token = h.userToken(1);
    const paper = await paperOf(h, token);
    h.clock.advance(TIME);
    const results = await Promise.all([submit(h, token, paper, sheet(paper, 6)), submit(h, token, paper, sheet(paper, 6)), submit(h, token, paper, sheet(paper, 6))]);
    for (const res of results) expect([200, 409]).toContain(res.status);
    expect(results.some((res) => res.status === 200)).toBe(true);
    expect(await h.store.listLedger(guid(1))).toEqual([expect.objectContaining({ points: 90, bestRounds: 6 })]);
    expect((await h.call('GET', '/api/challenges', { token })).body.points.total).toBe(90);
  });

  it('the next paper never has the composition of the last one handed in, nor of the `previous` paper that the page names', async () => {
    const h = await setup();
    const token = h.userToken(1);
    let last = await paperOf(h, token);
    for (let i = 0; i < 40; i++) {
      h.clock.advance(TIME);
      await submit(h, token, last, sheet(last, 2));
      h.clock.advance(1000);
      const next = await paperOf(h, token);
      expect(maskOf(key, next.bundles), `paper ${i}`).not.toBe(maskOf(key, last.bundles));
      last = next;
    }
    // a paper that was never handed in: only the `previous` the page sends keeps its composition away
    const t2 = h.userToken(2);
    let p = await paperOf(h, t2);
    for (let i = 0; i < 40; i++) {
      h.clock.advance(1000);
      const next = await paperOf(h, t2, p.attempt);
      expect(maskOf(key, next.bundles)).not.toBe(maskOf(key, p.bundles));
      p = next;
    }
    // a `previous` that is not a paper of this user is ignored (it must not break the request)
    expect((await paperOf(h, t2, 'not-a-token')).rounds).toBe(10);
    expect((await paperOf(h, h.userToken(3), p.attempt)).rounds).toBe(10);
  });

  it('is limited like the other challenge calls (120 a minute per user): the 121st call of a minute is 429 with Retry-After, and another user is not affected', async () => {
    const h = await setup();
    const token = h.userToken(1);
    for (let i = 0; i < 120; i++) expect((await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token })).status).toBe(200);
    const limited = await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['Retry-After'] ?? limited.headers['retry-after'])).toBeGreaterThan(0);
    const paper = { attempt: 'x', bundles: [], questions: [], rounds: 10 } as Paper;
    expect((await submit(h, token, paper, [])).status).toBe(429);
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token: h.userToken(2) })).status).toBe(200);
    h.clock.advance(61_000);
    expect((await h.call('POST', `/api/challenges/${EXAM}/exam/attempt`, { token })).status).toBe(200);
  });

  it('is not playable through the game routes, nor as a plain click-through: /progress, /game/attempt and /game/round refuse it', async () => {
    const h = await setup();
    const token = h.userToken(1);
    for (const [path, body] of [
      [`/api/challenges/${EXAM}/progress`, { stepId: '1-1-01', actionIndex: 0, event: 'action' }],
      [`/api/challenges/${EXAM}/progress`, { stepId: '1-1-01', actionIndex: 0, event: 'action', attempt: 'x', question: 1, lane: 0 }],
      [`/api/challenges/${EXAM}/game/attempt`, {}],
      [`/api/challenges/${EXAM}/game/round`, { attempt: 'x', round: 1, question: 1 }],
    ] as const) {
      const res = await h.call('POST', path, { token, body });
      expect(res.status, path).toBe(400);
      expect(res.body.code).toBe('exam_submit_required');
    }
    expect(await h.store.listLedger(guid(1))).toEqual([]);
    expect(await h.store.getProgress(guid(1), EXAM)).toBeNull();
  });

  it('keeps the state of a challenge in progress in the list: partial best = in progress, "best N", nothing in the run; the paper marker survives a restart', async () => {
    const h = await setup();
    const token = h.userToken(1);
    await handIn(h, token, 6);
    const list = (await h.call('GET', '/api/challenges', { token })).body;
    expect(list.challenges).toHaveLength(1);
    expect(list.challenges[0]).toMatchObject({ id: EXAM, points: 150, state: { status: 'in_progress', bestRounds: 6, bestPoints: 90, percent: 60, completed: false, doneActions: 0, runFinished: false } });
    const row = await h.store.getProgress(guid(1), EXAM);
    expect(row?.value).toMatchObject({ done: 0, runResult: '' });
    expect(parseExamMark(row?.value.examMark)).not.toBeNull();
    expect((await h.call('POST', `/api/challenges/${EXAM}/restart`, { token })).status).toBe(200);
    expect(parseExamMark((await h.store.getProgress(guid(1), EXAM))?.value.examMark)).not.toBeNull();
  });
});

describe('exam: reading a token', () => {
  it('reads back what was issued and nothing else', () => {
    const secret = 'unit-test-token-secret-0123456789abcdef-xyz';
    const user = guid(1);
    const bundles = ['b6', 'b1', 'b3', 'b7'];
    const token = issueExamAttempt(secret, EXAM, user, bundles, 1_000_000);
    const attempt = readExamAttempt(token, secret, { challengeId: EXAM, userId: user, key, nowMs: 1_000_500 });
    expect(attempt).toMatchObject({ bundles, order: [17, 18, 1, 2, 3, 4, 8, 9, 10, 19], issuedAt: 1_000_000 });
    expect(() => readExamAttempt(token, 'another-secret-0123456789abcdef-xyz-1', { challengeId: EXAM, userId: user, key, nowMs: 1_000_500 })).toThrow();
    expect(() => readExamAttempt(issueExamAttempt(secret, EXAM, user, ['b1', 'b1', 'b2'], 1), secret, { challengeId: EXAM, userId: user, key, nowMs: 2 })).toThrow(); // a bundle twice
    expect(() => readExamAttempt(issueExamAttempt(secret, EXAM, user, ['b1', 'b2'], 1), secret, { challengeId: EXAM, userId: user, key, nowMs: 2 })).toThrow(); // not 10 questions
    expect(() => readExamAttempt(issueExamAttempt(secret, EXAM, user, ['b1', 'zz', 'b3'], 1), secret, { challengeId: EXAM, userId: user, key, nowMs: 2 })).toThrow(); // an unknown bundle
  });
});
