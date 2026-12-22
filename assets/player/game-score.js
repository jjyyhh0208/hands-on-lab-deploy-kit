/*
 * What a game attempt means for the BEST SCORE of a game challenge (docs/game-challenge.md "무제한 재도전 + 최고 점수").
 * Pure (no DOM, no network): the page's result strip and the line in the game's own end cards (hl-game.js, via the `best` of a verdict) use the same words.
 *   before  best points when the attempt began      after  best points now (from the server snapshot: state.bestPoints)
 *   reached rounds this attempt got right            total  rounds of the game      points  the points of a full score
 *   tooFast the server did not credit the attempt (completion.reason "too_fast")
 * Returns { kind, gain, text } — kind: 'full' (a full score for the first time) | 'improved' | 'max' (already full) | 'same' | 'none' | 'tooFast'.
 */
export function bestSummary({ before = 0, after = 0, reached = 0, total = 0, points = 0, tooFast = false }) {
  const full = points > 0 && after >= points;
  const gain = Math.max(0, after - before);
  const run = `이번 ${reached}/${total}문제`;
  if (tooFast) return { kind: 'tooFast', gain: 0, text: `너무 빨라서 이번 도전은 점수로 인정되지 않았어요 · 최고 점수 ${after}점` };
  if (gain > 0) {
    return full
      ? { kind: 'full', gain, text: `만점이에요! 최고 점수 ${after}점 달성 (+${gain}점)` }
      : { kind: 'improved', gain, text: `최고 점수가 올랐어요 · ${before}점 → ${after}점 (+${gain}점)` };
  }
  if (full) return { kind: 'max', gain: 0, text: `최고 점수 ${after}점 달성 · 다시 해도 점수는 줄지 않아요` };
  if (after > 0) return { kind: 'same', gain: 0, text: `${run} · 최고 점수 ${after}점은 그대로예요 · 더 높이면 올라가요` };
  return { kind: 'none', gain: 0, text: `${run} · 한 문제만 맞혀도 점수가 쌓여요` };
}

/** The best score (points) a snapshot of a game challenge holds. */
export const bestOf = (snapshot) => snapshot.challenge.state.bestPoints ?? snapshot.challenge.state.pointsAwarded ?? 0;

/** The most rounds one attempt got right, as the server knows it (state.bestRounds), a whole number from 0 to `total`; 0 when there is none. Sent to the game with every `attempt` message. */
export const bestRoundsOf = (snapshot, total = Number.MAX_SAFE_INTEGER) => {
  const n = Math.floor(Number(snapshot?.challenge?.state?.bestRounds));
  return Number.isFinite(n) && n > 0 ? Math.min(n, total) : 0;
};
