import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { ExamKey } from './game-keys';
import { ATTEMPT_TTL_MS, scoreFor } from './game';
import { HttpError } from './http';

/**
 * Server-side grading of EXAM challenges (docs/exam-challenge.md): a paper of `rounds` multiple-choice questions that is handed in once.
 *
 * The questions live in BUNDLES (a passage with its questions, or one question) that are never split. A paper is the questions of the bundles that
 * add up to `rounds`, in a random bundle order; the server draws it and signs it together with the user and the challenge (the "exam attempt" token,
 * stateless like the game attempt). The answers are sent once, all together, and graded in one go: right answers × (challenge points ÷ rounds) is the
 * score, which raises the best score in the ledger exactly like a game run does (handlers/challenges.ts `raiseBest`).
 *
 * A paper can be handed in ONCE: the graded result shows the right answers, so the same token must not be graded again with better answers. The
 * progress row remembers the last paper (`examMark`, store/types.ts): an older or different token is refused (409 attempt_used), the very same token
 * with the very same answers is answered again (a lost response can be retried), and the next paper never has the composition of the last one.
 */

const MAX_TOKEN_LENGTH = 2048;
const PART = /^[A-Za-z0-9_-]+$/;

interface ExamPayload {
  v: 1;
  /** challenge id */
  c: string;
  /** user id */
  u: string;
  /** bundle ids in the order of the paper */
  b: string[];
  /** issued at (ms) */
  t: number;
  /** random, so two papers drawn in the same millisecond still differ */
  n: string;
}

/** A signed paper, read back. */
export interface ExamAttempt {
  /** Bundle ids in paper order. */
  bundles: string[];
  /** Question ids in paper order (the bundles' questions one after the other). */
  order: number[];
  /** Which bundles the paper has (bit i = `key.bundles[i]`): the "composition". */
  mask: number;
  issuedAt: number;
  /** Start of the token's signature: tells papers apart. */
  mark: string;
}

const hmac = (secret: string, body: string) => createHmac('sha256', secret).update(`exam-attempt:${body}`).digest();

const invalid = () => new HttpError(400, 'attempt_invalid', '이번 시험지 정보가 올바르지 않아요. 새 시험지로 시작해 주세요.');

/** Every set of bundles that makes exactly `rounds` questions, as bit masks over `key.bundles`. */
export function examMasks(key: ExamKey): number[] {
  const sizes = key.bundles.map((b) => b.questions.length);
  const masks: number[] = [];
  for (let mask = 1; mask < 1 << sizes.length; mask++) {
    let total = 0;
    for (let i = 0; i < sizes.length; i++) if (mask & (1 << i)) total += sizes[i]!;
    if (total === key.rounds) masks.push(mask);
  }
  return masks;
}

export function maskOf(key: ExamKey, bundleIds: readonly string[]): number {
  return bundleIds.reduce((mask, id) => mask | (1 << key.bundles.findIndex((b) => b.id === id)), 0);
}

function shuffle<T>(list: T[], pick: (max: number) => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/**
 * A new paper: a random composition that is not one of `avoid` (the last paper's), its bundles in random order. Questions inside a bundle keep their
 * order and every question keeps its choices in the order of the bank.
 */
export function newExamAttempt(key: ExamKey, avoid: ReadonlySet<number> = new Set(), pick: (max: number) => number = (max) => randomInt(max)): { bundles: string[]; mask: number } {
  const all = examMasks(key);
  const fresh = all.filter((mask) => !avoid.has(mask));
  const pool = fresh.length > 0 ? fresh : all;
  const mask = pool[pick(pool.length)]!;
  const ids = key.bundles.filter((_, i) => mask & (1 << i)).map((b) => b.id);
  return { bundles: shuffle(ids, pick), mask };
}

export function issueExamAttempt(secret: string, challengeId: string, userId: string, bundles: string[], nowMs: number): string {
  const payload: ExamPayload = { v: 1, c: challengeId, u: userId, b: bundles, t: nowMs, n: randomBytes(6).toString('base64url') };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(secret, body).toString('base64url')}`;
}

/** The questions of a paper in order. */
export function examOrder(key: ExamKey, bundleIds: readonly string[]): number[] {
  return bundleIds.flatMap((id) => key.bundles.find((b) => b.id === id)?.questions ?? []);
}

/** The paper of a signed token. Throws 400 attempt_invalid / attempt_expired — a forged, foreign or mismatching token never passes. */
export function readExamAttempt(token: unknown, secret: string, expect: { challengeId: string; userId: string; key: ExamKey; nowMs: number }): ExamAttempt {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) throw invalid();
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((p) => p.length > 0 && PART.test(p))) throw invalid();
  const [body, signature] = parts as [string, string];
  const expected = hmac(secret, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw invalid();

  let payload: Partial<ExamPayload>;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<ExamPayload>;
  } catch {
    throw invalid();
  }
  if (payload.v !== 1 || payload.c !== expect.challengeId || payload.u !== expect.userId || !Array.isArray(payload.b) || !Number.isFinite(payload.t)) throw invalid();
  if (expect.nowMs - (payload.t as number) > ATTEMPT_TTL_MS) throw new HttpError(400, 'attempt_expired', '시험지를 받은 지 너무 오래됐어요. 새 시험지로 시작해 주세요.');
  const { key } = expect;
  const ids = new Set(key.bundles.map((b) => b.id));
  const bundles = payload.b;
  if (!bundles.every((id) => typeof id === 'string' && ids.has(id)) || new Set(bundles).size !== bundles.length) throw invalid();
  const order = examOrder(key, bundles);
  if (order.length !== key.rounds) throw invalid();
  return { bundles, order, mask: maskOf(key, bundles), issuedAt: payload.t as number, mark: signature.slice(0, 22) };
}

/** Choices of one answer sheet as the server needs them: one entry per question of the paper, null = left blank. */
export type ExamAnswers = (number | null)[];

/** `answers` of a submit request, or null when it is not a sheet for this key (wrong length, a choice out of range, not a whole number). */
export function parseExamAnswers(value: unknown, key: ExamKey): ExamAnswers | null {
  if (!Array.isArray(value) || value.length !== key.rounds) return null;
  if (!value.every((a) => a === null || (Number.isInteger(a) && (a as number) >= 0 && (a as number) < key.choices))) return null;
  return value as ExamAnswers;
}

export interface ExamItem {
  /** Number on the paper (1-based). */
  n: number;
  /** Question id in the bank. */
  qid: number;
  /** What the learner marked (0-based, own choice order), null when blank. */
  chosen: number | null;
  /** The right choice (0-based). */
  answer: number;
  correct: boolean;
  explanation: string;
}

export interface ExamGrade {
  items: ExamItem[];
  correct: number;
  total: number;
  /** Score of THIS paper (not the best score). */
  score: number;
  /** Where the questions come from: the sources of the paper's bundles with the paper numbers they cover. */
  sources: { title: string; questions: number[] }[];
}

export function gradeExam(key: ExamKey, attempt: ExamAttempt, answers: ExamAnswers, points: number): ExamGrade {
  const items = attempt.order.map((qid, i): ExamItem => {
    const question = key.questions.find((q) => q.id === qid);
    if (!question) throw invalid();
    const chosen = answers[i] ?? null;
    return { n: i + 1, qid, chosen, answer: question.answer, correct: chosen === question.answer, explanation: question.explanation };
  });
  const correct = items.filter((item) => item.correct).length;

  const numbers = new Map<string, number[]>();
  let next = 1;
  for (const id of attempt.bundles) {
    const bundle = key.bundles.find((b) => b.id === id)!;
    const covered = bundle.questions.map(() => next++);
    for (const source of bundle.sources) numbers.set(source, [...(numbers.get(source) ?? []), ...covered]);
  }
  const sources = Object.keys(key.sources)
    .filter((id) => numbers.has(id))
    .map((id) => ({ title: key.sources[id]!, questions: numbers.get(id)!.sort((a, b) => a - b) }));
  return { items, correct, total: items.length, score: scoreFor(points, correct, items.length), sources };
}

const digestOf = (secret: string, mark: string, answers: ExamAnswers) =>
  createHmac('sha256', secret).update(`exam-submit:${mark}:${answers.map((a) => (a === null ? '-' : String(a))).join('')}`).digest('base64url').slice(0, 22);

/** The `examMark` that remembers a handed-in paper. */
export const formatExamMark = (secret: string, attempt: ExamAttempt, answers: ExamAnswers): string => `${attempt.issuedAt}.${attempt.mask.toString(16)}.${attempt.mark}${digestOf(secret, attempt.mark, answers)}`;

interface ParsedMark {
  issuedAt: number;
  mask: number;
  /** token mark + answer digest */
  rest: string;
}

export function parseExamMark(value: string | undefined): ParsedMark | null {
  const m = /^(\d{1,16})\.([0-9a-f]{1,8})\.([A-Za-z0-9_-]{44})$/.exec(value ?? '');
  return m ? { issuedAt: Number(m[1]), mask: parseInt(m[2]!, 16), rest: m[3]! } : null;
}

/** How a paper stands against the last one that was handed in. */
export type ExamUse = 'fresh' | 'same' | 'used';

export function examUse(secret: string, last: string | undefined, attempt: ExamAttempt, answers: ExamAnswers): ExamUse {
  const mark = parseExamMark(last);
  if (!mark) return 'fresh';
  if (attempt.issuedAt > mark.issuedAt) return 'fresh';
  return attempt.issuedAt === mark.issuedAt && `${attempt.mark}${digestOf(secret, attempt.mark, answers)}` === mark.rest ? 'same' : 'used';
}
