// Challenge 14 (ch-copilot-quiz-space): opens every Microsoft Learn page the question bank cites and checks the evidence.
//   node tools/game/verify-space-sources.mjs             check and write tools/game/space-quiz-sources-checked.json (needs internet)
//   node tools/game/verify-space-sources.mjs --no-write   check only
//
// For every question (tools/game/space-quiz-bank.mjs) it checks, against the LIVE page text:
//   - each `yes` quote is on the page it names (the sentence that says the fact about the right answer),
//   - each `no` quote is on the page it names (the sentence that says something different about the other name),
//   - each `absent` word does NOT appear on any page of that product (SCOPES) — "the docs never say the other name can do this",
//   - the definition quotes of the names (DEFINITIONS) that `def: true` points at.
// A quote may differ from the page only in spaces, capital letters and curly quotes/dashes. The stamp file keeps a hash of the evidence: tests/build/space-quiz.test.mjs fails
// when the bank's evidence changed after the last run, so a changed or new quote cannot go in without being checked here.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, CHOICES, DEFINITIONS, SCOPES, SOURCES } from './space-quiz-bank.mjs';

export const STAMP_FILE = join(dirname(fileURLToPath(import.meta.url)), 'space-quiz-sources-checked.json');

const dashes = /[\u2010-\u2015]/g;
const quotes = /[\u2018\u2019\u201B]/g;
const dquotes = /[\u201C\u201D]/g;
const clean = (text) => text.replace(/\u00a0/g, ' ').replace(quotes, "'").replace(dquotes, '"').replace(dashes, '-').toLowerCase();
/** For quotes: no spaces at all (links add stray spaces around punctuation when a page is turned into text). */
export const squash = (text) => clean(text).replace(/\s+/g, '');
/** For words that must be absent: single spaces. */
export const words = (text) => clean(text).replace(/\s+/g, ' ');

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
export function pageText(html) {
  const main = /<main[\s\S]*?<\/main>/i.exec(html)?.[0] ?? html;
  return decode(main.replace(/<(script|style|nav|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/(p|div|h\d|li|tr|table|ul|ol|section|blockquote|pre)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
}

/** The evidence of the bank as it is hashed: everything the check reads. */
export function evidenceOf() {
  return { sources: SOURCES, scopes: SCOPES, definitions: DEFINITIONS, evidence: BANK.map((item) => ({ a: item.a, yes: item.yes, no: item.no })) };
}
export const evidenceHash = () => createHash('sha256').update(JSON.stringify(evidenceOf())).digest('hex');

/** Every check the bank asks for, as a flat list. */
export function checksOf() {
  const list = [];
  const names = CHOICES.map((choice) => choice.name);
  for (const [name, def] of Object.entries(DEFINITIONS)) list.push({ kind: 'quote', where: `정의 · ${name}`, src: def.src, text: def.quote });
  BANK.forEach((item, index) => {
    const where = `문제 ${index + 1}`;
    for (const y of item.yes) list.push({ kind: 'quote', where: `${where} · 정답 ${names[item.a]}`, src: y.src, text: y.quote });
    for (const [name, no] of Object.entries(item.no)) {
      if (no.src && no.quote) list.push({ kind: 'quote', where: `${where} · ${name} 이 아닌 이유`, src: no.src, text: no.quote });
      for (const term of no.absent ?? []) list.push({ kind: 'absent', where: `${where} · ${name} 이 아닌 이유`, scope: name, text: term });
    }
  });
  return list;
}

async function fetchPage(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (verify-space-sources)' }, redirect: 'follow' });
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw new Error(`${url}: ${last.message}`);
}

export async function verify({ log = console.log } = {}) {
  const keys = Object.keys(SOURCES);
  const pages = new Map();
  const problems = [];
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < keys.length) {
      const key = keys[next++];
      const source = SOURCES[key];
      try {
        const html = await fetchPage(source.url);
        const date = /<meta name="ms\.date" content="(\d{4}-\d{2}-\d{2})/i.exec(html)?.[1];
        const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
        const text = pageText(html);
        if (text.length < 1500) problems.push(`${key}: 페이지 글이 너무 짧아요(${text.length}자) — 열리지 않았거나 로그인 화면일 수 있어요`);
        if (date && date !== source.date) problems.push(`${key}: 페이지 날짜가 ${date} 로 바뀌었어요(은행에는 ${source.date}) — 내용을 다시 읽고 날짜를 고치세요`);
        pages.set(key, { squashed: squash(text), words: words(text), title, date });
      } catch (error) {
        problems.push(`${key}: ${error.message}`);
      }
    }
  }));

  const checks = checksOf();
  let quoteCount = 0;
  let absentCount = 0;
  for (const check of checks) {
    if (check.kind === 'quote') {
      quoteCount += 1;
      const page = pages.get(check.src);
      if (!page) { problems.push(`${check.where}: 페이지 ${check.src} 를 열지 못했어요`); continue; }
      if (!page.squashed.includes(squash(check.text))) problems.push(`${check.where}: ${check.src} 에 이 문장이 없어요 → "${check.text}"`);
    } else {
      absentCount += 1;
      for (const key of SCOPES[check.scope]) {
        const page = pages.get(key);
        if (!page) { problems.push(`${check.where}: 페이지 ${key} 를 열지 못했어요`); continue; }
        if (page.words.includes(words(check.text))) problems.push(`${check.where}: ${check.scope} 문서(${key})에 "${check.text}" 가 있어요 — 다른 이름도 해당할 수 있어요`);
      }
    }
  }
  log(`페이지 ${pages.size}/${keys.length}개 열림 · 인용 ${quoteCount}개 확인 · "문서에 없음" ${absentCount}개 확인 · 문제 ${problems.length}건`);
  return { problems, pages: pages.size, quotes: quoteCount, absent: absentCount };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await verify();
  if (result.problems.length) {
    for (const problem of result.problems) console.error(`✖ ${problem}`);
    process.exit(1);
  }
  if (!process.argv.includes('--no-write')) {
    const stamp = { checkedAt: new Date().toISOString().slice(0, 10), evidenceHash: evidenceHash(), questions: BANK.length, pages: result.pages, quotes: result.quotes, absentChecks: result.absent };
    writeFileSync(STAMP_FILE, `${JSON.stringify(stamp, null, 2)}\n`);
    console.log(`✔ ${STAMP_FILE}`);
  }
}
