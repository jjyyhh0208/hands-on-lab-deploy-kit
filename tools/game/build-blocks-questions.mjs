#!/usr/bin/env node
/*
 * Builds everything the block runner (challenge 15) needs from ONE source file, tools/game/questions/ch-copilot-quiz-blocks.json:
 *   labs/ch-copilot-quiz-blocks/game/questions.js          the question texts the browser gets (no answer, no explanation)
 *   api/src/game-keys/ch-copilot-quiz-blocks.json          the answer key of the server (answers, explanations, "why not" lines)
 *   docs/game-blocks-questions.md                          the table of questions with their sources and the evidence that the other three names are not the answer (for reviewers)
 * The questions ask for CONCEPTS that split the four names (where it runs, how an action is approved, whose identity it uses, what it builds), never "which tool fits this situation":
 * a question is only kept when the Microsoft Learn pages say it is true for exactly one of Copilot · Cowork · Code · Autopilot.
 * Usage: node tools/game/build-blocks-questions.mjs [--check]   (--check only says whether the three files are up to date)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SOURCE = join(ROOT, 'tools', 'game', 'questions', 'ch-copilot-quiz-blocks.json');
export const OUTPUTS = {
  questions: join(ROOT, 'labs', 'ch-copilot-quiz-blocks', 'game', 'questions.js'),
  key: join(ROOT, 'api', 'src', 'game-keys', 'ch-copilot-quiz-blocks.json'),
  doc: join(ROOT, 'docs', 'game-blocks-questions.md'),
};
export const CHOICES = 4;
export const ROUNDS = 10;
/** Lines of the explanation the source writes; the build adds a 3rd line, the definition of the right name (see `names` in the source). */
export const SOURCE_LINES = 2;
export const EXPLANATION_LINES = 3;
/** The bank was renumbered when its topic changed (it was 1..30, already live): an attempt or a page from before can never be judged against the new answers. */
export const FIRST_ID = 61;
/** How many questions are kept: only the concepts the documents make true for exactly one name (the rest were left out, see `excluded` in the source). */
export const QUESTIONS = 18;
/** The right choice is each name at least this often (and at most one more than the least often): the names are not equally rich in concepts that only they have. */
export const MIN_PER_NAME = 4;
/** Every question has exactly these four choices, in this order; the answer of every question is one of them. The server shuffles the places of the blocks. */
export const NAMES = ['Copilot', 'Cowork', 'Code', 'Autopilot'];
/** How strong the evidence is that a name is NOT the answer: the page says it about that name (직접) · the page defines that name differently (정의) · the page's list of places/features has no such thing (목록). */
export const STRENGTHS = ['직접', '정의', '목록'];
/** Korean topic particle after each name (은 after a final consonant, 는 after a vowel): ‘Copilot’은 · ‘Cowork’는 · ‘Code’는 · ‘Autopilot’은 */
const TOPIC = { Copilot: '은', Cowork: '는', Code: '는', Autopilot: '은' };

const LIMITS = { questionMin: 15, question: 60, choice: 24, line: 60, notWhy: 70, definition: 50 };
const length = (text) => [...text].length;
const LEARN = /^https:\/\/(learn|support)\.microsoft\.com\//;
const evidenceOk = (e) => e && LEARN.test(e.url ?? '') && typeof e.fact === 'string' && e.fact.trim() && typeof e.quote === 'string' && e.quote.trim();

/** The explanation line that tells what the right name is, e.g. "Cowork 는 여러 단계의 일을 내 대신 해 주는 AI예요." */
export const definitionLine = (names, name) => `${name} ${TOPIC[name]} ${names[name].definition}`;

/** Reads and checks the source; returns { questions, names, excluded }. Throws a list of problems. */
export function readSource(file = SOURCE) {
  const source = JSON.parse(readFileSync(file, 'utf8'));
  const problems = [];
  const questions = source.questions ?? [];
  const names = source.names ?? {};
  const excluded = source.excluded ?? [];
  for (const name of NAMES) {
    const n = names[name];
    if (!n || !n.definition || length(n.definition) > LIMITS.definition || !evidenceOk(n)) problems.push(`names.${name}: definition(${LIMITS.definition}자 이하)과 근거(url·fact·quote)가 필요해요`);
    for (const extra of n?.also ?? []) if (!LEARN.test(extra.url ?? '') || !extra.quote) problems.push(`names.${name}.also 는 url 과 quote 가 필요해요`);
  }
  if (questions.length !== QUESTIONS) problems.push(`문제가 ${questions.length}개예요 (${QUESTIONS}개여야 해요)`);
  const answers = Object.fromEntries(NAMES.map((name) => [name, 0]));
  questions.forEach((q, index) => {
    const where = `문제 ${q.id}`;
    if (q.id !== FIRST_ID + index) problems.push(`${where}: id 는 ${FIRST_ID} 부터 차례로 써요 (${FIRST_ID + index} 이어야 해요)`);
    if (!q.question || length(q.question) < LIMITS.questionMin || length(q.question) > LIMITS.question) problems.push(`${where}: 문제 글은 ${LIMITS.questionMin}~${LIMITS.question}자예요 (${length(q.question ?? '')})`);
    if (!Array.isArray(q.choices) || q.choices.length !== CHOICES) return problems.push(`${where}: 보기는 ${CHOICES}개예요`);
    if (q.choices.map((c) => c.text).join('|') !== NAMES.join('|')) problems.push(`${where}: 보기는 늘 ${NAMES.join(' · ')} 순서의 네 이름 그대로예요`);
    const right = q.choices.filter((c) => c.answer === true);
    if (right.length !== 1) problems.push(`${where}: 정답은 정확히 1개예요`);
    else answers[right[0].text]++;
    for (const c of q.choices) {
      if (!c.text || length(c.text) > LIMITS.choice) problems.push(`${where}: 보기 “${c.text}” 는 ${LIMITS.choice}자 이하예요 (${length(c.text ?? '')})`);
      if (c.answer === true && (c.notWhy !== undefined || c.evidence !== undefined)) problems.push(`${where}: 정답 보기에는 notWhy·evidence 가 없어요`);
      if (c.answer !== true) {
        if (typeof c.notWhy !== 'string' || !c.notWhy.trim() || c.notWhy.includes('\n') || length(c.notWhy) > LIMITS.notWhy) problems.push(`${where}: “${c.text}” 의 notWhy 는 ${LIMITS.notWhy}자 이하 한 줄이에요`);
        else if (!c.notWhy.startsWith(`‘${c.text}’${TOPIC[c.text]} 아니에요.`)) problems.push(`${where}: “${c.text}” 의 notWhy 는 ‘${c.text}’${TOPIC[c.text]} 아니에요. 로 시작해요`);
        // the evidence that this name is not the answer: the page, what it says, its sentence and how strong it is
        if (!evidenceOk(c.evidence) || !STRENGTHS.includes(c.evidence.strength)) problems.push(`${where}: “${c.text}” 가 아니라는 근거(evidence: strength ${STRENGTHS.join('/')} · url · fact · quote)가 필요해요`);
      }
    }
    if (!Array.isArray(q.lines) || q.lines.length !== SOURCE_LINES) problems.push(`${where}: 원본의 해설은 ${SOURCE_LINES}줄이에요 (3번째 줄은 정답 이름의 정의가 자동으로 붙어요)`);
    else for (const line of [...q.lines, ...(right.length === 1 && names[right[0].text] ? [definitionLine(names, right[0].text)] : [])]) if (!line.trim() || line.includes('\n') || length(line) > LIMITS.line) problems.push(`${where}: 해설 줄은 ${LIMITS.line}자 이하예요: ${line}`);
    const s = q.source ?? {};
    if (!LEARN.test(s.url ?? '') || !s.fact || !s.quote) problems.push(`${where}: source(url·fact·quote)가 필요해요`);
    for (const extra of s.also ?? []) if (!LEARN.test(extra.url ?? '') || !extra.quote) problems.push(`${where}: source.also 는 url 과 quote 가 필요해요`);
    const shown = [q.question, ...q.choices.map((c) => c.text), ...q.choices.map((c) => c.notWhy ?? ''), ...(q.lines ?? [])].join('\n');
    if (/챌린지|데모|제작자|위에서 배운|앞에서 배운/.test(shown)) problems.push(`${where}: 다른 챌린지를 했다고 전제하거나 제작자 시점인 말이 있어요`);
    // the question asks for a concept and must not name any of the four (the answer would be a gift) nor another Copilot product
    const named = q.question?.match(/\b(Copilot|Cowork|Code|Autopilot|Studio|Agent 365|Purview)\b/);
    if (named) problems.push(`${where}: 문제 글에 제품 이름(${named[0]})이 그대로 있어요`);
  });
  const least = Math.min(...Object.values(answers));
  for (const name of NAMES) {
    if (answers[name] < MIN_PER_NAME || answers[name] > least + 1) problems.push(`정답이 ${name} 인 문제가 ${answers[name]}개예요 (${MIN_PER_NAME}개 이상이고 가장 적은 이름과 1개 넘게 차이 나면 안 돼요)`);
  }
  if (excluded.length < 3) problems.push('excluded: 문제로 쓰지 않은 소재와 이유가 필요해요');
  for (const item of excluded) {
    if (!item.topic || !item.why || !item.who) problems.push(`excluded: topic·why·who 가 필요해요: ${item.topic}`);
    for (const quote of item.quotes ?? []) if (!LEARN.test(quote.url ?? '') || !quote.quote) problems.push(`excluded(${item.topic}): quotes 는 url 과 quote 가 필요해요`);
  }
  if (problems.length) throw new Error(`문제 원본 검사 실패:\n- ${problems.join('\n- ')}`);
  return { questions, names, excluded };
}

export function build({ questions, names, excluded }) {
  const rightOf = (q) => q.choices.find((c) => c.answer === true).text;
  const explanationOf = (q) => [...q.lines, definitionLine(names, rightOf(q))];
  const publicText = questions.map((q) => ({ id: q.id, question: q.question, choices: q.choices.map((c) => c.text) }));
  const questionsJs = `/*
 * Question bank of the block runner (challenge 15) — TEXT ONLY. The right answers, the explanations and the "why not" lines are NOT here: they live in
 * api/src/game-keys/ch-copilot-quiz-blocks.json and the server judges every block that is hit (docs/game-challenge.md). Do not edit by hand: this file and the
 * key are written by tools/game/build-blocks-questions.mjs from tools/game/questions/ch-copilot-quiz-blocks.json.
 * Each attempt the server draws ${ROUNDS} of these ${questions.length} questions in random order and puts the four names on the four blocks in a random order (the choices below are always ${NAMES.join(' · ')}).
 * Every choice is short: it is printed on the sign above a block.
 */
window.BLOCK_QUESTIONS = ${JSON.stringify(publicText, null, 2)};
`;
  const key = {
    choices: CHOICES,
    rounds: ROUNDS,
    shuffleChoices: true,
    questions: questions.map((q) => ({
      id: q.id,
      answer: q.choices.findIndex((c) => c.answer === true),
      explanation: explanationOf(q).join('\n'),
      notWhy: q.choices.map((c) => (c.answer === true ? '' : c.notWhy)),
    })),
  };
  const keyJson = `${JSON.stringify(key, null, 2)}\n`;
  const cell = (text) => String(text).replaceAll('|', '\\|');
  const counts = NAMES.map((name) => `${name} ${questions.filter((q) => rightOf(q) === name).length}`).join(' · ');
  const strengthCount = (strength) => questions.reduce((sum, q) => sum + q.choices.filter((c) => c.evidence?.strength === strength).length, 0);
  const overview = questions.map((q) => {
    const marks = q.choices.filter((c) => c.evidence).map((c) => `${c.text} ${c.evidence.strength}`).join(' · ');
    return `| ${q.id} | ${cell(q.question)} | **${rightOf(q)}** | ${marks} |`;
  });
  const detail = questions
    .map((q) => {
      const right = rightOf(q);
      const lines = explanationOf(q);
      const trueFacts = [q.source, ...(q.source.also ?? [])];
      const evidenceRows = q.choices
        .filter((c) => c.evidence)
        .map((c) => `| ${c.text} | ${c.evidence.strength} | ${cell(c.evidence.fact)} | “${cell(c.evidence.quote)}” | <${c.evidence.url}> |`);
      return `### ${q.id}. ${q.question}

**정답: ${right}**

- 화면에 나오는 해설: ${lines.map(cell).join(' / ')}
- 정답(${right}) 근거: ${cell(q.source.fact)}
${trueFacts.map((t) => `  - “${cell(t.quote)}” <${t.url}>`).join('\n')}

| 아닌 이름 | 근거 강도 | 문서가 말하는 것 | 원문 | 쪽 |
| --- | --- | --- | --- | --- |
${evidenceRows.join('\n')}
`;
    })
    .join('\n');
  const nameRows = NAMES.map((name) => `| ${name} | ${cell(names[name].definition)} | ${cell(names[name].fact)} | “${cell(names[name].quote)}” <${names[name].url}> |`).join('\n');
  const excludedRows = excluded
    .map((item) => `| ${cell(item.topic)} | ${cell(item.who)} | ${cell(item.why)} | ${(item.quotes ?? []).map((q) => `“${cell(q.quote)}” <${q.url}>`).join('<br>')} |`)
    .join('\n');
  const doc = `# 블록 러너 퀴즈 문제 은행 (챌린지 15)

> 이 표는 \`tools/game/questions/ch-copilot-quiz-blocks.json\` 에서 \`node tools/game/build-blocks-questions.mjs\` 가 만들어요. 직접 고치지 마세요.
> 근거는 2026-12-02 에 Microsoft Learn 쪽을 직접 열어 확인했어요. 쪽에 적힌 영어 원문은 원본 파일에 있고, \`node tools/game/verify-blocks-sources.mjs\` 가 인터넷에서 다시 대조해요(정답 근거 + 다른 세 이름이 아닌 근거 + 뺀 소재의 원문).
> 정답·해설은 서버 키(\`api/src/game-keys/ch-copilot-quiz-blocks.json\`)에만 있고 사이트에는 나가지 않아요. 이 문서는 저장소 안에서만 봐요.

- 문제 ${questions.length}개 중 도전마다 서버가 ${ROUNDS}개를 무작위로 뽑아요. 문제 번호는 ${FIRST_ID}~${FIRST_ID + questions.length - 1} 이에요(옛 은행 1~30 은 이미 공개돼 있어서, 옛 도전·옛 화면이 새 정답으로 판정되지 않게 새 번호를 써요).
- 모든 문제의 보기는 늘 **${NAMES.join(' · ')}** 네 가지예요. 블록 네 개에 이 이름이 적히고 자리만 도전마다·문제마다 섞여요. 오답 3개는 항상 나머지 세 이름이에요.
- 정답 수: ${counts}. Cowork 는 문서가 다른 이름과 가르는 개념이 적어서 4개예요(억지로 늘리지 않았어요).
- 문제는 "이런 상황에 무엇을 쓰나요?"가 아니라 **이름을 가르는 개념**(어디서 돌아가나 · 어떻게 승인받나 · 누구의 신원인가 · 무엇을 만드나)을 물어요. 다른 이름도 할 수 있는 일은 문제로 쓰지 않았어요(아래 "뺀 문제와 이유").
- Code · Autopilot 은 2026년 12월 기준 Frontier(미리 보기)예요. 이름과 기능이 바뀔 수 있어서 시작 화면에 적었어요.

## 모호성 검사 (문제마다 했어요)

1. 문제의 문장이 네 이름 각각에 대해 참인지 Microsoft Learn 쪽으로 확인해요.
2. **정답 하나에서만 참**이고 다른 세 이름은 아니라는 근거가 있을 때만 써요. 다른 이름도 할 수 있거나 "상황에 따라 다르다"면 뺐어요.
3. 문제 글에는 네 이름(정답 포함)이 나오지 않아요.
4. 아래 표의 **근거 강도**는 다른 세 이름이 왜 아닌지에 대한 증거의 세기예요.

| 강도 | 뜻 | 개수 |
| --- | --- | --- |
| 직접 | 문서가 그 이름에 대해 "그렇지 않다 / 못한다 / 다르다"고 직접 적었어요 | ${strengthCount('직접')} |
| 정의 | 문서가 그 이름의 역할을 다르게 정의해요(그 일이 그 이름의 일이 아니에요) | ${strengthCount('정의')} |
| 목록 | 문서가 그 이름을 쓰는 곳·기능을 목록으로 적었는데 거기에 없어요(문서에 없다는 근거라서 실제 제품에서 생길 수 있어요) | ${strengthCount('목록')} |

## 네 가지 이름의 뜻 (시작 화면 · 해설 3번째 줄)

| 이름 | 한 줄 뜻 | 문서가 말하는 것 | 원문 · 쪽 |
| --- | --- | --- | --- |
${nameRows}

## 문제 한눈에

| # | 문제 | 정답 | 아닌 이름과 근거 강도 |
| --- | --- | --- | --- |
${overview.join('\n')}

## 문제마다 근거 (정답 근거 · 다른 세 이름이 아닌 근거)

${detail}
## 뺀 문제와 이유

문서가 이름을 가르지 못하는 소재(둘 이상의 이름이 해요)와 근거가 약한 것은 문제로 쓰지 않았어요.

| 소재 | 해당하는 이름 | 뺀 이유 | 원문 · 쪽 |
| --- | --- | --- | --- |
${excludedRows}
| 사용량 과금·크레딧·요금·라이선스 | 모두 | 이름마다 달라도 자주 바뀌고, Cowork·Code·Autopilot 이 모두 사용량 기준이에요 | |
| 출시 단계(GA·Frontier)·지원 지역·숫자 한도 | 모두 | 자료마다 날짜별로 달라서 시간이 지나면 틀려요. 해설에도 쓰지 않았어요 | |
| 바탕화면에 계속 떠 있는 작은 위젯 | Autopilot | 공식 블로그에만 적혀 있어요(Learn 쪽에는 없음). 원문을 자동으로 대조할 수 없어서 뺐어요 | |
`;
  return { questions: questionsJs, key: keyJson, doc };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const outputs = build(readSource());
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const [name, text] of Object.entries(outputs)) {
    const file = OUTPUTS[name];
    const same = existsSync(file) && readFileSync(file, 'utf8') === text;
    if (check) {
      if (!same) stale++;
      console.log(`${same ? 'ok   ' : 'STALE'} ${file}`);
    } else {
      if (!same) writeFileSync(file, text);
      console.log(`${same ? 'same ' : 'wrote'} ${file}`);
    }
  }
  if (check && stale) process.exit(1);
}
