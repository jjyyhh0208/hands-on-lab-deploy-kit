import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http';
import type { GameKey } from './game-keys';

/**
 * Server-side judging of game challenges (docs/game-challenge.md).
 *
 * The answers live only here. A play-through is: the page asks for an *attempt* (POST /api/challenges/{id}/game/attempt) — the server draws the
 * question order and signs it together with the user and the challenge — and then sends every round with that attempt, the question it
 * shows and the lane the player is on. The server looks the answer up, so points need real answers: a right answer is the normal strict
 * `action`; a wrong one counts a miss and sends the run back to round 1 — except in a game with `game.lives` ≥ 2 (the block runner): there the first
 * `lives − 1` wrong answers of a run are forgiven (the run moves on to the next question, which is never asked again), the `lives`-th ends it.
 * The signed attempt carries the order, so no extra state is stored.
 *
 * A key may hold more questions than rounds (`rounds`): each attempt then draws that many at random. It may also shuffle the choices of every
 * question per attempt (`shuffleChoices`): the signed attempt carries the layout and the lane the page sends is the position on screen.
 * What a wrong answer tells the browser is the key's `reveal` policy (see `disclose`).
 */

export const ATTEMPT_TTL_MS = 24 * 3_600_000;
const MAX_TOKEN_LENGTH = 2048;
const PART = /^[A-Za-z0-9_-]+$/;

interface AttemptPayload {
  v: 1;
  /** challenge id */
  c: string;
  /** user id */
  u: string;
  /** question ids in the order of the rounds */
  o: number[];
  /** choice layout per round (`shuffleChoices` keys only): p[round][position on screen] = index of the choice in the question's own order */
  p?: number[][];
  /** issued at (ms) */
  t: number;
}

/** A signed attempt, read back: the question ids in round order and the choice layout of each round (null unless the key shuffles). */
export interface Attempt {
  order: number[];
  layout: number[][] | null;
}

export interface Judgement {
  correct: boolean;
  /** True when the round was lost to the clock (`game.maxSecondsPerRound`): no choice was made in time, or the judged request came too late. `correct` is then false whatever was picked. */
  timeout?: boolean;
  /** Position of the right choice on the player's screen (the lane for a plain key). */
  answer: number;
  explanation: string;
  /** A wrong answer only: why the choice the player picked is not the answer (the key's `notWhy` of that choice). */
  notWhy?: string;
  study?: string;
}

/** What a judged round may tell the browser. */
export interface Disclosed {
  correct: boolean;
  timeout?: true;
  answer?: number;
  explanation?: string;
  study?: string;
  /** Games with `game.lives` ≥ 2 only (added by the handler): the wrong answers of this run so far (this one included) and whether this one ended the run. */
  wrong?: number;
  ended?: boolean;
}

const hmac = (secret: string, body: string) => createHmac('sha256', secret).update(`game-attempt:${body}`).digest();

/** Questions drawn per attempt (every question unless the key says fewer). */
export const roundsOf = (key: GameKey): number => key.rounds ?? key.questions.length;

/** Fisher–Yates in place. */
function shuffle<T>(list: T[], pick: (max: number) => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/**
 * Which questions a plain key asks when its bank is bigger than a run: the same number per right choice (2 of each of the 5 names for 10 rounds), picked at
 * random. The groups are shuffled, then dealt out round-robin starting at a random group, so any `rounds` stays as balanced as the bank allows.
 */
function drawFromBank(key: GameKey, rounds: number, pick: (max: number) => number): number[] {
  const groups = new Map<number, number[]>();
  for (const q of key.questions) groups.set(q.answer, [...(groups.get(q.answer) ?? []), q.id]);
  const decks = shuffle([...groups.values()], pick).map((ids) => shuffle(ids, pick));
  const drawn: number[] = [];
  for (let round = 0; drawn.length < rounds; round++) {
    const deck = decks[round % decks.length]!;
    const id = deck.shift();
    if (id !== undefined) drawn.push(id);
    else if (decks.every((d) => d.length === 0)) break;
  }
  return drawn;
}

/** How often a level is shuffled looking for an order without the same right choice twice in a row. A whole bank of 15 questions with 4 right choices is clash-free in only about 4 of 100 shuffles, so a short limit would let a clash through now and then. */
const CLASH_DRAWS = 1000;

/**
 * The question order of a plain key (one without `shuffleChoices`: the surfer's and the space quiz's) over the questions `asked`. Questions with a `level`
 * come easy first (level 1, then 2 …), in random order inside a level, so the order itself tells nothing about the answers; without levels the whole list is
 * shuffled. Either way the same right choice never comes twice in a row when it can be avoided (each level is drawn up to `CLASH_DRAWS` times against the question before it).
 */
function orderByLevel(key: GameKey, asked: number[], pick: (max: number) => number): number[] {
  const answerOf = new Map(key.questions.map((q) => [q.id, q.answer]));
  const levelOf = new Map(key.questions.map((q) => [q.id, q.level ?? 0]));
  const levels = [...new Set(asked.map((id) => levelOf.get(id)!))].sort((a, b) => a - b);
  const clashes = (list: number[], before: number | undefined) => list.some((id, i) => (i === 0 ? before : answerOf.get(list[i - 1]!)) === answerOf.get(id));
  const order: number[] = [];
  for (const level of levels) {
    const group = asked.filter((id) => levelOf.get(id) === level);
    const before = order.length ? answerOf.get(order[order.length - 1]!) : undefined;
    let drawn = group;
    for (let attempt = 0; attempt < CLASH_DRAWS; attempt++) {
      drawn = shuffle([...group], pick);
      if (!clashes(drawn, before)) break;
    }
    order.push(...drawn);
  }
  return order;
}

/**
 * A new random attempt: `roundsOf(key)` distinct questions. A key that shuffles the choices gets a random draw of the bank and a random layout per round in
 * which the right choice is never in the same place on screen twice in a row (the place is drawn first, the other choices fill the rest). A plain key (the
 * surfer's, the space quiz's) draws the same number of questions per right choice when its bank is bigger than a run (`drawFromBank`) and asks them in the
 * order of `orderByLevel` (easy first when the questions have levels, never the same right choice twice in a row).
 */
export function newAttempt(key: GameKey, pick: (max: number) => number = (max) => randomInt(max)): { order: number[]; layout?: number[][] } {
  const answerOf = new Map(key.questions.map((q) => [q.id, q.answer]));
  const rounds = roundsOf(key);
  const ids = () => key.questions.map((q) => q.id);

  if (key.shuffleChoices && key.choices > 1) {
    const order = shuffle(ids(), pick).slice(0, rounds);
    let previous = -1;
    const layout = order.map((id) => {
      const right = answerOf.get(id)!;
      let position = pick(key.choices);
      if (position === previous) position = (position + 1 + pick(key.choices - 1)) % key.choices; // any other place, evenly
      previous = position;
      const others = shuffle(Array.from({ length: key.choices }, (_, i) => i).filter((i) => i !== right), pick);
      return Array.from({ length: key.choices }, (_, place) => (place === position ? right : others.pop()!));
    });
    return { order, layout };
  }
  const asked = rounds < key.questions.length ? drawFromBank(key, rounds, pick) : ids();
  return { order: orderByLevel(key, asked, pick) };
}

/** A random question order (the ids of `newAttempt`). */
export const newOrder = (key: GameKey, pick: (max: number) => number = (max) => randomInt(max)): number[] => newAttempt(key, pick).order;

export function issueAttempt(secret: string, challengeId: string, userId: string, order: number[], nowMs: number, layout?: number[][]): string {
  const payload: AttemptPayload = { v: 1, c: challengeId, u: userId, o: order, ...(layout ? { p: layout } : {}), t: nowMs };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(secret, body).toString('base64url')}`;
}

const invalid = () => new HttpError(400, 'attempt_invalid', '이번 도전의 문제 정보가 올바르지 않아요. 새로 시작해 주세요.');

const isPermutation = (row: unknown, size: number): row is number[] =>
  Array.isArray(row) && row.length === size && new Set(row).size === size && row.every((n) => Number.isInteger(n) && n >= 0 && n < size);

/** The question order (and layout) of a signed attempt. Throws 400 attempt_invalid / attempt_expired — a forged, foreign or mismatching token never passes. */
export function readAttempt(token: unknown, secret: string, expect: { challengeId: string; userId: string; key: GameKey; nowMs: number }): Attempt {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) throw invalid();
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((p) => p.length > 0 && PART.test(p))) throw invalid();
  const [body, signature] = parts as [string, string];
  const expected = hmac(secret, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();

  let payload: Partial<AttemptPayload>;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<AttemptPayload>;
  } catch {
    throw invalid();
  }
  if (payload.v !== 1 || payload.c !== expect.challengeId || payload.u !== expect.userId || !Array.isArray(payload.o) || !Number.isFinite(payload.t)) throw invalid();
  if (expect.nowMs - (payload.t as number) > ATTEMPT_TTL_MS) throw new HttpError(400, 'attempt_expired', '문제를 받은 지 너무 오래됐어요. 새로 시작해 주세요.');
  const { key } = expect;
  const ids = new Set(key.questions.map((q) => q.id));
  if (payload.o.length !== roundsOf(key) || new Set(payload.o).size !== payload.o.length || !payload.o.every((id) => ids.has(id))) throw invalid();
  let layout: number[][] | null = null;
  if (key.shuffleChoices) {
    if (!Array.isArray(payload.p) || payload.p.length !== payload.o.length || !payload.p.every((row) => isPermutation(row, key.choices))) throw invalid();
    layout = payload.p;
  } else if (payload.p !== undefined) throw invalid();
  return { order: payload.o, layout };
}

/**
 * Judges one round. `lane` is the position the player chose on screen; `layoutRow` (shuffling keys) maps it back to the question's own choice order.
 * `timedOut` (a game with `maxSecondsPerRound`: no choice in time, or the request came after max + ROUND_GRACE_MS) makes the round wrong whatever `lane` is, and says so.
 */
export function judgeRound(key: GameKey, questionId: number, lane: number, layoutRow: number[] | null = null, timedOut = false): Judgement {
  const question = key.questions.find((q) => q.id === questionId);
  if (!question) throw invalid();
  const chosen = layoutRow ? layoutRow[lane] : lane;
  const correct = !timedOut && chosen === question.answer;
  const why = correct || timedOut || chosen === undefined ? '' : (question.notWhy?.[chosen] ?? '');
  return {
    correct,
    ...(timedOut ? { timeout: true } : {}),
    answer: layoutRow ? layoutRow.indexOf(question.answer) : question.answer,
    explanation: question.explanation,
    ...(why ? { notWhy: why } : {}),
    ...(question.study ? { study: question.study } : {}),
  };
}

/**
 * What the browser may learn from a judged round.
 * 'immediate' keys (the default) tell the right choice and the explanation every time; after a WRONG answer the explanation ends with the reason the picked
 * choice is not the answer (`notWhy`) and `study` says where to read more — only for the one question just judged, whoever the player is (no score or
 * "already finished" state changes it). 'after' keys tell them only with a RIGHT answer (the player knows it already) — a wrong answer gets just `study`.
 * A round lost to the clock is a wrong answer for all of this, and says `timeout: true`.
 */
export function disclose(key: GameKey, judge: Judgement): Disclosed {
  const late = judge.timeout ? { timeout: true as const } : {};
  if (key.reveal === 'after' && !judge.correct) return { correct: false, ...late, ...(judge.study ? { study: judge.study } : {}) };
  return {
    correct: judge.correct,
    ...late,
    answer: judge.answer,
    explanation: judge.notWhy ? `${judge.explanation}\n${judge.notWhy}` : judge.explanation,
    ...(!judge.correct && judge.study && key.reveal !== 'after' ? { study: judge.study } : {}),
  };
}

/*
 * Time limit per round (`game.maxSecondsPerRound` in the manifest, docs/game-challenge.md "라운드 시간 제한"). A timer on the page alone could be paused or
 * stretched with the developer tools, and the score decides rankings and prizes, so the SERVER keeps the clock. It cannot know when a round was shown
 * (the question texts are static files; the attempt token is issued on the title screen; the previous judgement is followed by reading an explanation), so
 * the game tells it: when a round's countdown starts the page asks POST …/game/round and gets a ROUND TICKET — signed with the user, the challenge, the attempt,
 * the round and the question — stamped with the server's time. The judged request carries it back; the server compares ITS OWN time then with the stamp:
 * later than max + ROUND_GRACE_MS (the round trip and a slow phone) is a time-out, wrong even if the choice was right. Nothing is stored: the ticket is the
 * state. A ticket is used once because it has to be newer than the run's last judged event (`lastEventAt`), and a wrong answer or a restart moves that forward.
 */
export const ROUND_GRACE_MS = 4000;

interface RoundPayload {
  v: 1;
  c: string;
  u: string;
  /** which attempt: the start of its signature (the whole token is long) */
  a: string;
  /** round index, 0-based */
  i: number;
  /** question id */
  q: number;
  /** issued at (ms) */
  t: number;
}

const roundHmac = (secret: string, body: string) => createHmac('sha256', secret).update(`game-round:${body}`).digest();
const attemptMark = (attemptToken: string) => attemptToken.split('.')[1]?.slice(0, 22) ?? '';

export function issueRoundTicket(secret: string, challengeId: string, userId: string, attemptToken: string, index: number, question: number, nowMs: number): string {
  const payload: RoundPayload = { v: 1, c: challengeId, u: userId, a: attemptMark(attemptToken), i: index, q: question, t: nowMs };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${roundHmac(secret, body).toString('base64url')}`;
}

export const roundInvalid = () => new HttpError(400, 'round_invalid', '이번 라운드의 시간 정보가 올바르지 않아요. 새로 시작해 주세요.');

/** When a round ticket was issued (ms). Throws 400 round_invalid for a missing, forged, foreign, or other-round ticket. */
export function readRoundTicket(token: unknown, secret: string, expect: { challengeId: string; userId: string; attemptToken: string; index: number; question: number }): number {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) throw roundInvalid();
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((p) => p.length > 0 && PART.test(p))) throw roundInvalid();
  const [body, signature] = parts as [string, string];
  const expected = roundHmac(secret, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw roundInvalid();
  let payload: Partial<RoundPayload>;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<RoundPayload>;
  } catch {
    throw roundInvalid();
  }
  if (payload.v !== 1 || payload.c !== expect.challengeId || payload.u !== expect.userId || payload.a !== attemptMark(expect.attemptToken)) throw roundInvalid();
  if (payload.i !== expect.index || payload.q !== expect.question || !Number.isFinite(payload.t)) throw roundInvalid();
  return payload.t as number;
}

/** A judged request that arrives more than `maxSeconds` + ROUND_GRACE_MS after its ticket was issued is a time-out. */
export const isLate = (maxSeconds: number, issuedAtMs: number, nowMs: number): boolean => nowMs - issuedAtMs > maxSeconds * 1000 + ROUND_GRACE_MS;

/*
 * Best score (docs/game-challenge.md "무제한 재도전 + 최고 점수"). A game challenge can be tried again and again; the ledger row keeps the BEST run:
 * `points` = floor(challenge points × rounds reached in one run ÷ rounds), raised (never lowered) as soon as a run reaches a higher round.
 * Only rounds the server judged right count — never a score the game reports — so the score cannot be higher than what the answers earned.
 * "Rounds reached" is the number of RIGHT answers of the run: with `lives` 1 that is the rounds before the first wrong one; a game with `lives` ≥ 2 also counts the right
 * answers after a forgiven wrong one (a full score still needs every round right).
 */

/** The score of a run that got `reached` rounds right in a row (0..rounds). */
export function scoreFor(points: number, reached: number, rounds: number): number {
  if (!(rounds > 0)) return 0;
  return Math.floor((points * Math.min(Math.max(reached, 0), rounds)) / rounds);
}

interface ScoreInfo {
  total: number;
  entry: { challenge: { points: number } };
}

/**
 * How many rounds the best run of this ledger row stands for. A row at the challenge's full points — or one written before best scores existed
 * (no `bestRounds`: those were only ever written for a finished run) — is a FULL score, whatever the number of rounds is now, so growing a
 * game from 10 to 15 questions never turns an earned full score into a partial one. A partial row whose `bestRounds` no longer matches its points
 * (the number of rounds changed after it was written) stands for the fewest rounds that earn those points now: the points never move.
 */
export function bestRoundsOf(info: ScoreInfo, ledger: { points: number; bestRounds?: number } | null | undefined): number {
  if (!ledger) return 0;
  const { points: full } = info.entry.challenge;
  if (ledger.bestRounds === undefined || ledger.points >= full) return info.total;
  const stored = Math.min(info.total, Math.max(0, ledger.bestRounds));
  if (scoreFor(full, stored, info.total) === ledger.points) return stored;
  for (let reached = 0; reached <= info.total; reached++) if (scoreFor(full, reached, info.total) >= ledger.points) return reached;
  return info.total;
}
