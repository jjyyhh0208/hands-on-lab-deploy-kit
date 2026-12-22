// Challenge 14 (ch-copilot-quiz-space): turns tools/game/space-quiz-bank.mjs into the public questions, the server-only answer key and the maintainers' table.
//   node tools/game/build-space-quiz.mjs          write the three files
//   node tools/game/build-space-quiz.mjs --check   fail when a file on disk differs from the bank (what tests/build/space-quiz.test.mjs does)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, CHOICES, DEFINITIONS, DROPPED, ID_BASE, SCOPES, SOURCES } from './space-quiz-bank.mjs';
import { STAMP_FILE } from './verify-space-sources.mjs';

export const ID = 'ch-copilot-quiz-space';
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = {
  questions: join(ROOT, 'labs', ID, 'game', 'questions.js'),
  key: join(ROOT, 'api', 'src', 'game-keys', `${ID}.json`),
  docs: join(ROOT, 'docs', 'game-space-quiz-questions.md'),
};
export const ROUNDS = 10;

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', '<br>');
const link = (key) => `[${cell(SOURCES[key].title)}](${SOURCES[key].url}) (${SOURCES[key].date})`;
/** How strong the "it is not this name" evidence is: a sentence that says the opposite · the docs give that name a different role/behaviour (a quoted sentence) · the docs never list it (checked word by word). */
export const strengthOf = (no) => (no.direct ? '직접 "아니다"' : no.src && no.quote ? '역할 정의가 다름' : (no.absent ?? []).length ? '지원 목록에 없음' : '역할 정의가 다름');

function evidenceBlock(item, index) {
  const names = CHOICES.map((choice) => choice.name);
  const rows = names
    .filter((_, i) => i !== item.a)
    .map((name) => {
      const no = item.no[name];
      const quoted = [];
      if (no.src && no.quote) quoted.push(`"${no.quote}" — ${link(no.src)}`);
      if (no.def) quoted.push(`정의: "${DEFINITIONS[name].quote}" — ${link(DEFINITIONS[name].src)}`);
      const absent = (no.absent ?? []).length ? `${(no.absent ?? []).map((term) => `"${term}"`).join(' · ')} 없음 (${SCOPES[name].length}쪽 확인)` : '';
      return `| ${name} | ${strengthOf(no)} | ${cell(no.why)} | ${cell(quoted.join('<br>'))} | ${cell(absent)} |`;
    });
  return [
    `### ${ID_BASE + index} · 정답 ${names[item.a]}`,
    '',
    `- **문제**: ${item.q}`,
    `- **화면에 나오는 해설** (맞혀도 · 틀려도 서버가 보내요): ${item.e.replaceAll('\n', ' / ')}`,
    `- **정답이 되는 근거** (${names[item.a]})`,
    ...item.yes.map((y) => `  - "${y.quote}" — ${link(y.src)}`),
    '- **다른 네 이름이 아닌 근거**',
    '',
    '| 이름 | 근거 강도 | 이유 | 원문 인용 · 쪽 | 문서에 없음 (그 이름 문서 전체) |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

export function render() {
  const questions = BANK.map((item, index) => ({ id: ID_BASE + index, question: item.q }));
  const questionsJs = `/*
  오락실 전투기 퀴즈의 공개 데이터 — 화면에 보이는 것만 있어요: 보기 다섯 개(이름 + 한 줄 뜻풀이)와 문제 글.
  정답(answer)과 해설(explanation)은 일부러 여기에 두지 않았어요. 누구나 볼 수 있는 파일에 있으면 정답이 새기 때문에
  서버(API)에만 있어요 → api/src/game-keys/${ID}.json (문제 id 가 서로 짝이 맞아야 해요).
  이 파일은 직접 고치지 말고 tools/game/space-quiz-bank.mjs 를 고친 뒤 \`node tools/game/build-space-quiz.mjs\` 로 다시 만들어요.
*/
window.SPACE_DATA = ${JSON.stringify({ choices: CHOICES, questions }, null, 2)};
`;

  const key = {
    choices: CHOICES.length,
    rounds: ROUNDS,
    questions: BANK.map((item, index) => ({ id: ID_BASE + index, answer: item.a, explanation: item.e })),
  };
  const keyJson = `${JSON.stringify(key, null, 2)}\n`;

  const perChoice = CHOICES.map((choice, i) => `${choice.name} ${BANK.filter((item) => item.a === i).length}`).join(' · ');
  const stamp = existsSync(STAMP_FILE) ? JSON.parse(readFileSync(STAMP_FILE, 'utf8')) : null;
  const stampLine = stamp
    ? `- 근거 확인: ${stamp.checkedAt} 에 \`node tools/game/verify-space-sources.mjs\` 로 Microsoft Learn ${stamp.pages}쪽을 실제로 열어서, 원문 인용 ${stamp.quotes}개가 쪽에 그대로 있고 "문서에 없음" ${stamp.absentChecks}개가 그 이름 문서 전체에 없는 것을 확인했어요.`
    : '- 근거 확인: 아직 안 했어요. `node tools/game/verify-space-sources.mjs` 를 실행하세요.';
  const strength = { '직접 "아니다"': 0, '역할 정의가 다름': 0, '지원 목록에 없음': 0 };
  for (const item of BANK) for (const [, no] of Object.entries(item.no)) strength[strengthOf(no)] += 1;
  const overview = BANK.map((item, index) => {
    const counts = Object.fromEntries(Object.keys(strength).map((k) => [k, 0]));
    for (const no of Object.values(item.no)) counts[strengthOf(no)] += 1;
    return `| ${ID_BASE + index} | **${CHOICES[item.a].name}** | ${cell(item.q)} | ${counts['직접 "아니다"']} · ${counts['역할 정의가 다름']} · ${counts['지원 목록에 없음']} |`;
  });
  const docsMd = `# 챌린지 14 · 오락실 전투기 퀴즈 — 문제 은행 (개념 문제)

> 이 파일은 \`node tools/game/build-space-quiz.mjs\` 가 \`tools/game/space-quiz-bank.mjs\` 에서 만들어요. 직접 고치지 마세요.
> 사이트에는 올라가지 않아요(정답 표예요). 정답 키는 \`api/src/game-keys/${ID}.json\` 에만 있어요.

- 문제 ${BANK.length}개(id ${ID_BASE}~${ID_BASE + BANK.length - 1}) 중 도전마다 서버가 ${ROUNDS}개를 무작위로 뽑아요(보기마다 2개씩).
- 정답 수: ${perChoice}
- 문제는 "이런 일에는 무엇을 쓰나요"(여러 이름이 할 수 있는 일)가 아니라 **"이 개념·정의는 어느 이름인가요"** 예요. 다섯 이름 중 **정답 하나에만 참인 것**만 썼고, 문제마다 나머지 네 이름이 아닌 근거를 아래에 남겼어요.
- 근거는 Microsoft Learn 문서예요(2026년 11월~12월 확인, 각 쪽의 날짜는 쪽 자체의 \`ms.date\`). 우리 랩은 근거로 쓰지 않았어요.
${stampLine}
- 근거 강도 — **직접 "아니다"**: 문서가 그 이름은 못 한다/다르다고 직접 적었어요 · **역할 정의가 다름**: 문서가 그 이름을 다른 역할·방식으로 정의해요 · **지원 목록에 없음**: 그 이름 문서 전체(위 쪽들)에 그 기능이 없어요(문서에 없다는 뜻이지 못 한다고 적었다는 뜻은 아니에요). 이 문서의 "없음" 확인은 \`tools/game/space-quiz-bank.mjs\` 의 SCOPES 에 적은 쪽들 안에서만이에요.
- 전체 근거 강도 합계(문제 ${BANK.length}개 × 다른 이름 4개 = ${BANK.length * 4}개): 직접 "아니다" ${strength['직접 "아니다"']} · 역할 정의가 다름 ${strength['역할 정의가 다름']} · 지원 목록에 없음 ${strength['지원 목록에 없음']}
- Code · Autopilot 은 2026년 11월 기준 Frontier(미리 보기)예요. 이름과 기능이 바뀔 수 있어서 시작 화면에 기준 날짜를 적었어요.

## 한눈에 보기

| id | 정답 | 문제 | 근거 강도(직접 · 역할 · 없음) |
| --- | --- | --- | --- |
${overview.join('\n')}

## 문제별 근거

${BANK.map(evidenceBlock).join('\n')}
## 뺀 문제와 이유

| 후보 | 뺀 이유 |
| --- | --- |
${DROPPED.map(([topic, why]) => `| ${cell(topic)} | ${cell(why)} |`).join('\n')}
`;
  return { questionsJs, keyJson, docsMd };
}


const out = render();
const targets = [
  [FILES.questions, out.questionsJs],
  [FILES.key, out.keyJson],
  [FILES.docs, out.docsMd],
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const [file, text] of targets) {
    const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (current === text) continue;
    stale += 1;
    if (check) {
      console.error(`✖ ${file} 이 문제 은행과 달라요. node tools/game/build-space-quiz.mjs 를 실행하세요.`);
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    console.log(`✔ ${file}`);
  }
  if (check && stale) process.exit(1);
  if (!check && !stale) console.log('모두 최신이에요.');
}
