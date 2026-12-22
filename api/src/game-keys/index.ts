import surfer from './ch-copilot-quiz-surfer.json';
import space from './ch-copilot-quiz-space.json';
import whack from './ch-copilot-quiz-whack.json';
import blocks from './ch-copilot-quiz-blocks.json';
import exam from './ch-copilot-exam.json';

/**
 * Answer keys of the game challenges — SERVER ONLY. The browser never gets these (labs/<id>/game/questions.js has the question text only);
 * the API judges every round with them (api/src/game.ts). One JSON file per challenge id (the surfer's is written by
 * `npm run pack-game -- … --keys api/src/game-keys/<id>.json`, the whack quiz's is written by hand); add its import below. Ids must match
 * labs/<id>/game/questions.js (tests/build/game-challenge.test.mjs and api/test/game-challenge.test.ts check that).
 */
export interface GameQuestionKey {
  id: number;
  /** Index of the right choice in the question's own (public) choice order. With `shuffleChoices` the player sees them in another order. */
  answer: number;
  /** Shown after the round (`reveal: 'immediate'`, the default) or only after a RIGHT answer (`reveal: 'after'`). */
  explanation: string;
  /**
   * One line per choice (the question's own order) saying why THAT choice is not the answer ('' for the right one). A wrong answer gets the line of the
   * choice the player picked right after the explanation; an 'after' key keeps it back together with the explanation.
   */
  notWhy?: string[];
  /** Where to read more (a challenge and its step): small print under a wrong answer. With `reveal: 'after'` it is sent INSTEAD of the answer and must not give it away. */
  study?: string;
  /** Difficulty (1 easy … n hard), optional: each attempt of a plain key asks the questions level by level, in random order inside a level. Never sent to the browser. */
  level?: number;
}

export interface GameKey {
  /** Number of choices (lanes, holes) per question. */
  choices: number;
  /**
   * Questions per attempt = the number of rounds (default: every question in the key; the manifest `game.rounds` must equal it). A bigger bank than that is
   * drawn from at random, per attempt: a key that shuffles its choices draws any questions, a plain key draws the same number per right choice (the space quiz:
   * 2 of each of its 5 names).
   */
  rounds?: number;
  /** Every attempt shows each question's choices in a new random order (the attempt carries the layout; `lane` is then the position on screen). */
  shuffleChoices?: boolean;
  /**
   * What a wrong answer tells the browser. 'immediate' (default): the right choice and the explanation (+ `notWhy` of the picked choice and `study`, when the
   * question has them). 'after': neither — only `study`; the explanation comes with a right answer, and a learner who already owns the points of this
   * challenge (practice) is told everything. Docs: docs/game-challenge.md.
   */
  reveal?: 'immediate' | 'after';
  questions: GameQuestionKey[];
}

export const GAME_KEYS = new Map<string, GameKey>([
  ['ch-copilot-quiz-surfer', surfer as GameKey],
  ['ch-copilot-quiz-whack', whack as GameKey],
  ['ch-copilot-quiz-space', space as GameKey],
  ['ch-copilot-quiz-blocks', blocks as GameKey],
]);

/**
 * Answer key of an EXAM challenge (ch-copilot-exam: a paper of 10 multiple-choice questions that is handed in ONCE and graded as a whole —
 * api/src/exam.ts, docs/exam-challenge.md) — SERVER ONLY, like the game keys. It is not in GAME_KEYS on purpose: the per-round routes of the games
 * (/progress, /game/attempt, /game/round) refuse an exam challenge.
 * The bank is made of BUNDLES (a passage with its questions, or a single question); an attempt asks the questions of the bundles that add up to `rounds`.
 */
export interface ExamQuestionKey {
  /** Question id: the same id as in the public bank (labs/<id>/exam/questions.json). */
  id: number;
  /** Index of the right choice in the question's own (public, never shuffled) choice order. */
  answer: number;
  /** Plain-language explanation, sent only with the graded result. */
  explanation: string;
}

export interface ExamKey {
  /** Choices per question. */
  choices: number;
  /** Questions per paper (= the manifest `game.rounds` = the number of actions of the lab). */
  rounds: number;
  /** Where the questions come from (shown with the result): id → title. */
  sources: Record<string, string>;
  /** Passage groups that must stay together; `id` matches the public bank. */
  bundles: { id: string; questions: number[]; sources: string[] }[];
  questions: ExamQuestionKey[];
}

export const EXAM_KEYS = new Map<string, ExamKey>([['ch-copilot-exam', exam as ExamKey]]);
