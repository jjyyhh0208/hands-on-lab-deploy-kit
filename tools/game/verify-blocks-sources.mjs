#!/usr/bin/env node
/*
 * Checks the sources of the block runner's question bank (challenge 15) against the live Microsoft Learn pages: every quote of
 * tools/game/questions/ch-copilot-quiz-blocks.json must still be on its page —
 *   - the evidence that the answer is true      (question.source and source.also)
 *   - the evidence that the other three names are NOT the answer (every wrong choice's evidence)
 *   - the definition of each of the four names  (names.*)
 *   - the pages that show why a topic was left out (excluded[].quotes)
 * Needs the internet, so no test runs it — run it by hand before a bank change goes out:
 *   node tools/game/verify-blocks-sources.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = JSON.parse(readFileSync(join(ROOT, 'tools', 'game', 'questions', 'ch-copilot-quiz-blocks.json'), 'utf8'));

const plain = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&(#39|#x27|rsquo|lsquo);/g, "'")
    .replace(/&(quot|ldquo|rdquo);/g, '"');
/** Quotes and dashes are written in different ways on a page, and a tag between a word and a comma leaves a space before the comma; compare the words only. */
const normal = (text) =>
  text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s([,.;:)])/g, '$1')
    .replace(/\(\s/g, '(')
    .trim()
    .toLowerCase();

const pages = new Map();
let failed = 0;
let checked = 0;
async function check(label, url, quote) {
  if (!pages.has(url)) {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'en-US,en;q=0.9' } });
    pages.set(url, res.ok ? normal(plain(await res.text())) : null);
    if (!res.ok) console.log(`FAIL  ${url} → HTTP ${res.status}`);
  }
  const found = pages.get(url)?.includes(normal(quote));
  checked++;
  if (!found) failed++;
  console.log(`${found ? 'ok   ' : 'FAIL '} ${label}  ${quote.slice(0, 80)}${quote.length > 80 ? '…' : ''}`);
}

for (const [name, entry] of Object.entries(source.names)) {
  await check(`이름 ${name}`, entry.url, entry.quote);
  for (const [index, extra] of (entry.also ?? []).entries()) await check(`이름 ${name}+${index + 1}`, extra.url, extra.quote);
}
for (const q of source.questions) {
  await check(`${q.id} 정답 근거`, q.source.url, q.source.quote);
  for (const [index, extra] of (q.source.also ?? []).entries()) await check(`${q.id} 정답 근거+${index + 1}`, extra.url, extra.quote);
  for (const c of q.choices) if (c.evidence) await check(`${q.id} ${c.text} 아님(${c.evidence.strength})`, c.evidence.url, c.evidence.quote);
}
for (const item of source.excluded) for (const [index, q] of (item.quotes ?? []).entries()) await check(`뺀 소재 ${item.topic.slice(0, 12)}…#${index + 1}`, q.url, q.quote);

const evidence = source.questions.reduce((sum, q) => sum + q.choices.filter((c) => c.evidence).length, 0);
console.log(`\n${checked - failed}/${checked} quotes found on ${pages.size} pages (${source.questions.length} questions, ${evidence} "not this name" evidences)`);
process.exit(failed ? 1 : 0);
