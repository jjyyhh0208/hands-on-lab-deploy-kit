/*
 * Question texts of the game and exam challenges, for the instructor report ("문제 61 · …"). They are read from the PUBLIC lab files (the text only — the
 * answers live on the server and are never in these files). Best effort: a missing or odd file just gives an empty map and the report shows "문제 N".
 */

const ROOT = new URL('../../../', import.meta.url);
const clip = (text, max = 60) => {
  const plain = String(text).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return [...plain].length > max ? `${[...plain].slice(0, max - 1).join('')}…` : plain;
};

/** `"id": 61, "question": "…"` pairs of a game's questions.js. */
export function parseGameQuestions(source) {
  const out = new Map();
  for (const m of String(source).matchAll(/"id"\s*:\s*(\d+)\s*,\s*"question"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    try {
      out.set(Number(m[1]), clip(JSON.parse(m[2])));
    } catch {
      // an odd string is left out
    }
  }
  return out;
}

/** bundles[].questions[] of an exam's questions.json. */
export function parseExamQuestions(json) {
  const out = new Map();
  for (const bundle of json?.bundles ?? []) for (const q of bundle.questions ?? []) if (Number.isInteger(q.id) && q.stem) out.set(q.id, clip(q.stem));
  return out;
}

/** Map(qid → short question text) of one challenge; empty when it has none or the files cannot be read. */
export async function loadQuestionTexts(labId, kind) {
  if (kind !== 'game' && kind !== 'exam') return new Map();
  try {
    const url = new URL(kind === 'exam' ? `labs/${labId}/exam/questions.json` : `labs/${labId}/game/questions.js`, ROOT);
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok) return new Map();
    return kind === 'exam' ? parseExamQuestions(await res.json()) : parseGameQuestions(await res.text());
  } catch {
    return new Map();
  }
}
