/*
 * The block runner (challenge 15, docs/game-blocks.md): the shipped game folder labs/ch-copilot-quiz-blocks/game — a 2D pixel game on a canvas, every picture drawn by its own
 * code (pixel maps + a palette; no image file, no web font, no sound file, no library) — and the invariant that its answers, explanations and "why not" lines exist only in
 * the server key (api/src/game-keys/ch-copilot-quiz-blocks.json), never in labs/, the game files or the built site. The question source tools/game/questions/ch-copilot-quiz-blocks.json
 * is the one place to edit: the public question file, the key and the question table are built from it (tools/game/build-blocks-questions.mjs).
 * Run: node --test tests/build/game-blocks.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = mkdtempSync(join(tmpdir(), 'hl-blocks-'));
const { LIMITS, walkFiles } = await import('../../tools/build/lib.mjs');
const { buildSite } = await import('../../tools/build/build-site.mjs');
const { FIRST_ID, NAMES, OUTPUTS, QUESTIONS, SOURCE, build, readSource } = await import('../../tools/game/build-blocks-questions.mjs');

after(() => rmSync(TMP, { recursive: true, force: true }));

const ID = 'ch-copilot-quiz-blocks';
const DIR = join(ROOT, 'labs', ID);
const KEY_FILE = join(ROOT, 'api', 'src', 'game-keys', `${ID}.json`);

describe('블록 러너 게임 폴더 (labs/ch-copilot-quiz-blocks/game)', () => {
  const gameDir = join(DIR, 'game');
  const files = walkFiles(gameDir);
  const key = JSON.parse(readFileSync(KEY_FILE, 'utf8'));
  const read = (rel) => readFileSync(join(gameDir, rel), 'utf8');
  const OUR = ['index.html', 'questions.js', 'blocks.css', 'bridge.js', 'sprites.js', 'course.js', 'audio.js', 'game.js'];

  it('lab.json 이 검증을 통과하고, 파일은 하나도 1,000,000 바이트를 넘지 않고, 외부 주소·이미지·소리 파일·글꼴·라이브러리가 없어요', () => {
    // a child process: lib.mjs in this process is bound to the default labs folder of the test run
    const run = spawnSync(process.execPath, ['tools/build/validate-lab.mjs', ID], { cwd: ROOT, env: { ...process.env, HL_LABS_DIR: '' }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual([...files].sort(), [...OUR].sort(), '게임 폴더에는 이 파일들뿐이에요 (그림·소리·글꼴·라이브러리 파일이 없어요)');
    for (const rel of files) assert.ok(statSync(join(gameDir, rel)).size < LIMITS.gameFileMaxBytes, `${rel}: 파일 하나는 1 MB 이하예요`);
    for (const rel of OUR) {
      const text = read(rel);
      assert.doesNotMatch(text, /https?:\/\//, `${rel}: 외부 주소(CDN)가 있어요`);
      assert.doesNotMatch(text, /@import|<img\b|url\(\s*['"]?(?!#)|@font-face|new Image\(|\.(png|jpe?g|gif|webp|svg)\b/i, `${rel}: 이미지·글꼴·외부 자료를 불러와요`);
      assert.doesNotMatch(text, /new Audio\(|<audio\b|\.(mp3|wav|ogg|m4a)\b/i, `${rel}: 소리 파일을 써요 (WebAudio 로 만들어요)`);
      assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|\bimport\s*\(|\bimport\s+\w+\s+from/, `${rel}: 서버로 직접 보내거나 다른 곳에서 불러오지 않아요 (페이지가 대신 보내요)`);
      assert.doesNotMatch(text, /ontouch|touchstart|touchmove|pointermove.*swipe/i, `${rel}: 이 게임은 PC 전용이라 터치·스와이프 코드가 없어요`);
    }
    for (const rel of ['index.html', 'questions.js']) assert.doesNotMatch(read(rel), /챌린지|데모|제작자/, `${rel}: 다른 챌린지를 했다고 전제하는 말·제작자 시점의 말이 없어요`);
    for (const rel of ['game.js', 'bridge.js', 'audio.js', 'sprites.js', 'course.js']) {
      for (const [index, line] of read(rel).split('\n').entries()) {
        if (/^\s*(\/\*|\*|\/\/)/.test(line)) continue;
        assert.doesNotMatch(line, /챌린지|데모/, `${rel}:${index + 1} 화면에 나올 수 있는 글에 다른 챌린지·데모 이야기가 있어요`);
      }
    }
  });

  it('목숨(♥)은 하나의 풀이에요: lab.json 의 game.lives = 게임의 HP_MAX = 화면의 하트 수, 글 어디에도 "체력"이나 옛 목숨 수(♥ 2개)가 없고, 시작 카드 · 안내 · 도움말이 같은 규칙(장애물도 오답도 1개씩)을 말해요', () => {
    const lab = JSON.parse(readFileSync(join(DIR, 'lab.json'), 'utf8'));
    const lives = lab.game.lives;
    assert.equal(lives, 3, '목숨은 3개예요');
    assert.match(read('game.js'), new RegExp(`const HP_MAX = ${lives};`), '게임의 목숨(HP_MAX)이 lab.json 의 game.lives 와 같아요 (서버가 lives−1 번의 오답을 봐줘요)');
    assert.equal(read('index.html').match(/<svg class="heart"/g)?.length, lives, '화면의 하트 수');
    assert.match(read('bridge.js'), new RegExp(`hp: ${lives} \\}`), '시험용 기본 하트 수');
    assert.match(read('index.html'), new RegExp(`aria-label="목숨 ${lives} / ${lives}"`), '시작할 때의 목숨 표시');
    // the one thing that is a number of a text: ♥ 3
    const texts = { 'lab.json': JSON.stringify(lab), 'index.html': read('index.html'), 'game.js': read('game.js') };
    for (const [name, text] of Object.entries(texts)) assert.doesNotMatch(text, /체력|♥ ?2|2개예요|하트 2|목숨 2 \/ 2|두 번째로 틀려서/, `${name}: 옛 규칙(체력 · ♥ 2개)이 남아 있어요`);
    for (const text of [lab.subtitle, lab.summary, lab.game.tip, read('index.html')]) assert.match(text, /목숨\(♥\)/, '목숨(♥)이라고 같은 말로 불러요');
    for (const text of [lab.subtitle, lab.summary]) assert.match(text, new RegExp(`${lives}개`), `${text}`);
    assert.match(lab.game.tip, new RegExp(`목숨\\(♥\\)은 ${lives}개: 장애물에 부딪히거나 문제를 틀리면 1개씩 잃고, 다 잃으면 처음부터예요`));
    assert.match(read('index.html'), new RegExp(`목숨\\(♥\\)은 ${lives}개예요\\.</b> 장애물에 부딪히거나 문제를 틀리면 1개씩 잃어요\\.`));
    assert.match(read('index.html'), /다음 문제로 이어져요<\/b>\(같은 문제는 다시 안 나와요\)/);
    // the cards: a wrong answer that costs a ♥ says so, how many are left and that the next question follows
    assert.match(read('index.html'), /id="overlay-miss"/);
    assert.match(read('game.js'), /목숨\(♥\) 1개를 잃었어요 · 남은 목숨 ♥ \$\{state\.hp\}개/);
    for (const action of lab.sections[0].steps.flatMap((step) => step.actions)) assert.match(action.hint, /목숨\(♥\) 1개를 잃어요/, `${action.label}: 힌트`);
  });

  it('index.html 은 상대 경로만 쓰고 사이트 토큰(tokens.css)과 questions.js · bridge.js · sprites.js · course.js · audio.js · game.js 를 차례로 불러와요', () => {
    const index = read('index.html');
    assert.match(index, /<link rel="stylesheet" href="\.\.\/\.\.\/\.\.\/assets\/css\/tokens\.css" \/>/);
    assert.match(index, /<link rel="stylesheet" href="blocks\.css" \/>/);
    const scripts = [...index.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(scripts, ['questions.js', 'bridge.js', 'sprites.js', 'course.js', 'audio.js', 'game.js']);
    assert.doesNotMatch(index, /(href|src)="(\/|https?:)/);
    assert.match(index, /<canvas id="px"/);
    assert.ok(existsSync(join(ROOT, 'assets', 'css', 'tokens.css')));
    for (const rel of OUR.filter((f) => f.endsWith('.js'))) assert.doesNotThrow(() => new vm.Script(read(rel)), `${rel} 문법이 맞아요`);
  });

  it('게임은 페이지와 v2 메시지로만 이야기해요 (ready · start · round · judge · victory · error ↔ attempt · attempt-error · verdict · wait) 그리고 시간이 다 되면 judge 를 timeout:true 로 보내요', () => {
    const code = read('game.js') + read('bridge.js');
    for (const type of ['ready', 'start', 'round', 'judge', 'victory', 'pass', 'fail']) assert.ok(code.includes(`emit('${type}'`), `게임에 ${type} 이벤트가 없어요`);
    for (const type of ['attempt', 'attempt-error', 'verdict', 'wait']) assert.ok(code.includes(`'${type}'`), `게임이 ${type} 메시지를 받지 않아요`);
    assert.match(read('bridge.js'), /event\.source !== window\.parent/, '그 iframe 의 부모에서 온 메시지만 받아요');
    assert.match(read('game.js'), /timeout: true/);
    assert.match(read('game.js'), /HL\.config\.roundSeconds/, '제한 시간은 한 곳의 값이에요');
    assert.match(read('game.js'), /requestAnimationFrame/);
    assert.match(read('game.js'), /1 \/ 60/, '고정 시간 간격으로 갱신해요');
    assert.match(read('game.js'), /Math\.min\(window\.devicePixelRatio \|\| 1, 2\)/, 'devicePixelRatio 상한');
    assert.match(read('game.js'), /prefers-reduced-motion/);
    assert.match(read('blocks.css'), /image-rendering: pixelated/);
  });

  it('캐릭터 그림은 눈 표정 프레임(평소·점프·쓰러짐 X)을 코드의 픽셀 맵으로 갖고 있어요', () => {
    const sprites = read('sprites.js');
    const eyes = Object.fromEntries([...sprites.matchAll(/^\s{4}(\w+): \[((?:'[^']*',? ?)+)\],?$/gm)].map((m) => [m[1], [...m[2].matchAll(/'([^']*)'/g)].map((r) => r[1])]));
    for (const name of ['open', 'jump', 'dead']) {
      assert.equal(eyes[name]?.length, 3, `${name}: 눈은 3줄이에요`);
      for (const row of eyes[name]) assert.equal(row.length, 10, `${name}: 한 줄은 10칸이에요`);
    }
    assert.equal(eyes.dead.join('').split('x').length - 1, 10, '쓰러졌을 때의 눈은 X 모양 점 10개(양쪽 눈 5개씩)예요');
    assert.deepEqual(eyes.dead.map((row) => row.slice(0, 3)), ['xvx', 'vxv', 'xvx'], 'X 모양');
    assert.match(sprites, /dead: playerFrame\(\{ eyes: 'dead'/);
  });

  it('정답 · 해설 · 고른 블록이 왜 아닌지는 사이트로 가는 어떤 파일에도 없어요 (서버 전용 키에만): 게임 폴더 · labs · 빌드 산출물', () => {
    assert.deepEqual({ choices: key.choices, rounds: key.rounds, shuffle: key.shuffleChoices, reveal: key.reveal }, { choices: 4, rounds: 10, shuffle: true, reveal: undefined });
    const sandbox = { window: {} };
    vm.runInNewContext(read('questions.js'), sandbox);
    const shown = JSON.parse(JSON.stringify(sandbox.window.BLOCK_QUESTIONS));
    assert.deepEqual(shown.map((q) => q.id), key.questions.map((q) => q.id));
    assert.equal(shown.length, QUESTIONS);
    for (const q of shown) assert.deepEqual(Object.keys(q).sort(), ['choices', 'id', 'question'], `문제 ${q.id}: 화면 글(문제·보기)만 있어요`);
    for (const q of key.questions) {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices, `문제 ${q.id} 정답 범위`);
      assert.equal(q.explanation.split('\n').length, 3, `문제 ${q.id}: 해설은 3줄`);
      assert.equal(q.notWhy.filter(Boolean).length, key.choices - 1, `문제 ${q.id}: 틀린 보기마다 왜 아닌지 한 줄`);
    }
    const built = buildSite({ out: join(TMP, 'site-blocks-answers') });
    const roots = [{ dir: join(ROOT, 'labs'), rels: walkFiles(join(ROOT, 'labs')) }, { dir: built.dest, rels: walkFiles(built.dest) }];
    let scanned = 0;
    for (const { dir, rels } of roots) {
      for (const rel of rels) {
        if (/\.(png|jpe?g|webp|bin|woff2?|ico|gif)$/i.test(rel)) continue;
        const text = readFileSync(join(dir, rel), 'utf8');
        scanned++;
        for (const q of key.questions) {
          assert.ok(!text.includes(q.explanation), `${rel} 에 문제 ${q.id} 해설이 있어요`);
          for (const line of q.explanation.split('\n')) assert.ok(!text.includes(line), `${rel} 에 문제 ${q.id} 의 해설 줄이 있어요: ${line}`);
          for (const line of q.notWhy.filter(Boolean)) assert.ok(!text.includes(line), `${rel} 에 문제 ${q.id} 의 “왜 아닌지” 줄이 있어요: ${line}`);
        }
        if (/game\//.test(rel)) assert.doesNotMatch(text, /\banswer\s*:\s*\d/, `${rel} 에 answer: 숫자 가 있어요`);
      }
    }
    assert.ok(scanned > 100, `파일 ${scanned}개를 검사했어요`);
    assert.equal(walkFiles(built.dest).some((rel) => rel.startsWith('api/') || rel.includes('game-keys')), false);
  });

  it('문제 은행의 주제는 Copilot · Cowork · Code · Autopilot 을 가르는 개념: 18문제(번호 61~78), 보기는 늘 이 네 이름, 정답은 네 이름이 4~5개씩, 옛 번호(1~30)는 없어요', () => {
    assert.deepEqual(NAMES, ['Copilot', 'Cowork', 'Code', 'Autopilot']);
    const { questions: source, names } = readSource(SOURCE);
    assert.deepEqual(source.map((q) => q.id), Array.from({ length: QUESTIONS }, (_, i) => FIRST_ID + i));
    assert.equal(QUESTIONS, 18);
    assert.deepEqual(key.questions.map((q) => q.id), source.map((q) => q.id));
    assert.equal(key.questions.some((q) => q.id <= 30), false, '옛 번호(1~30)는 이미 공개돼 있어서 쓰지 않아요');
    const sandbox = { window: {} };
    vm.runInNewContext(read('questions.js'), sandbox);
    const shown = JSON.parse(JSON.stringify(sandbox.window.BLOCK_QUESTIONS));
    const counts = Object.fromEntries(NAMES.map((name) => [name, 0]));
    for (const q of shown) {
      assert.deepEqual(q.choices, NAMES, `문제 ${q.id}: 보기는 네 이름 그대로예요 (Copilot Studio·Word·Outlook 같은 다른 이름은 보기로 쓰지 않아요)`);
      counts[NAMES[key.questions.find((k) => k.id === q.id).answer]]++;
      assert.doesNotMatch(q.question, /\b(Copilot|Cowork|Code|Autopilot)\b/, `문제 ${q.id}: 문제 글에 네 이름이 하나도 나오지 않아요(정답을 알려 주지 않아요)`);
      assert.ok([...q.question].length >= 15 && [...q.question].length <= 60, `문제 ${q.id}: 문제 글은 15~60자예요 (${[...q.question].length})`);
      // a concept question, not "which tool fits this situation"
      assert.doesNotMatch(q.question, /무엇을 쓰나요|무엇을 쓸까요|써야 하나요|맡기고 싶어요|해 주세요|하고 싶어요/, `문제 ${q.id}: 상황에 맞는 도구를 고르는 문제가 아니라 개념을 묻는 문제예요`);
    }
    for (const name of NAMES) assert.ok(counts[name] >= 4 && counts[name] <= 5, `정답이 ${name} 인 문제가 ${counts[name]}개예요`);
    assert.equal(Object.values(counts).reduce((a, b) => a + b), QUESTIONS);
    // every wrong choice names itself in its "why not" line
    for (const q of key.questions) q.notWhy.forEach((line, choice) => assert.ok(choice === q.answer ? line === '' : line.startsWith(`‘${NAMES[choice]}’`), `문제 ${q.id}: “왜 아닌지” 줄은 그 보기 이름으로 시작해요`));
    // the 3rd line of the explanation tells what the right name is, in the words of the start card
    for (const q of key.questions) {
      const right = NAMES[q.answer];
      assert.ok(q.explanation.split('\n')[2].endsWith(names[right].definition), `문제 ${q.id}: 해설 3번째 줄은 ${right} 의 정의예요`);
      assert.ok(read('index.html').includes(`<dt>${right}</dt><dd>${names[right].definition}</dd>`), `시작 카드의 ${right} 뜻은 해설의 정의와 같아요`);
    }
    assert.match(read('questions.js'), /Copilot.*Cowork.*Code.*Autopilot/s);
    for (const rel of ['questions.js', 'index.html']) assert.doesNotMatch(read(rel), /Copilot Studio|Purview|Agent 365|Agent Builder/, `${rel}: 옛 주제(에이전트 관리·보호) 문제가 남아 있지 않아요`);
  });

  it('문제 원본에서 만든 결과(공개 문제 글 · 서버 키 · 문제 표)와 저장소의 파일이 같아요 — 원본만 고쳐요 (node tools/game/build-blocks-questions.mjs)', () => {
    const out = build(readSource(SOURCE));
    for (const name of ['questions', 'key', 'doc']) assert.equal(readFileSync(OUTPUTS[name], 'utf8'), out[name], `${OUTPUTS[name]} 이(가) 원본과 달라요`);
    const { questions: source, excluded } = JSON.parse(readFileSync(SOURCE, 'utf8'));
    assert.equal(source.length, QUESTIONS);
    // every question has its source (a Microsoft Learn / support page, the fact that was confirmed there and the sentence of the page) AND, for each of the three names
    // that are not the answer, the evidence that it is not: its page, what that page says, the sentence and how strong it is (직접 · 정의 · 목록)
    for (const q of source) {
      assert.match(q.source.url, /^https:\/\/(learn|support)\.microsoft\.com\//, `문제 ${q.id} 근거 주소`);
      assert.ok(q.source.fact.length > 15 && q.source.quote.length > 15, `문제 ${q.id}: 확인한 사실과 쪽의 원문`);
      const wrong = q.choices.filter((c) => c.answer !== true);
      assert.equal(wrong.length, 3, `문제 ${q.id}: 틀린 보기는 세 이름`);
      for (const c of wrong) {
        assert.match(c.evidence.url, /^https:\/\/(learn|support)\.microsoft\.com\//, `문제 ${q.id} ${c.text} 아님: 근거 주소`);
        assert.ok(['직접', '정의', '목록'].includes(c.evidence.strength), `문제 ${q.id} ${c.text} 아님: 근거 강도`);
        assert.ok(c.evidence.fact.length > 10 && c.evidence.quote.length > 10, `문제 ${q.id} ${c.text} 아님: 문서가 말하는 것과 원문`);
      }
    }
    const doc = readFileSync(OUTPUTS.doc, 'utf8');
    for (const q of source) {
      assert.ok(doc.includes(q.source.url), `문제 표에 문제 ${q.id} 의 근거가 있어요`);
      for (const c of q.choices.filter((choice) => choice.evidence)) assert.ok(doc.includes(c.evidence.quote), `문제 표에 문제 ${q.id} 의 ${c.text} 가 아닌 근거 원문이 있어요`);
    }
    assert.match(doc, /## 뺀 문제와 이유/);
    // the example the requester gave ("sandbox + cloud = Cowork") is not true of Cowork alone: the table says so instead of asking it
    assert.ok(excluded.some((item) => /샌드박스/.test(item.topic) && /Cowork/.test(item.who) && /Code/.test(item.who) && /Autopilot/.test(item.who)), '샌드박스+클라우드 예시를 뺀 이유가 있어요');
    assert.match(doc, /샌드박스에서 돌아가고 클라우드에서 돌아가며/);
  });

  it('build-site 는 게임 폴더의 모든 파일을 산출물에 복사해요 (바이트까지 같게)', () => {
    const built = buildSite({ out: join(TMP, 'site-blocks') });
    assert.ok(built.labs.includes(ID));
    const dest = join(built.dest, 'labs', ID);
    for (const rel of ['lab.json', 'shots/cover-names.png', ...files.map((f) => `game/${f}`)]) {
      const copy = join(dest, rel);
      assert.ok(existsSync(copy), `${rel} 이(가) 산출물에 없어요`);
      assert.ok(readFileSync(copy).equals(readFileSync(join(DIR, rel))), `${rel} 이(가) 달라요`);
    }
    assert.equal(walkFiles(built.dest).filter((f) => f.startsWith(`labs/${ID}/game/`)).length, files.length);
    assert.ok(existsSync(join(built.dest, 'assets', 'css', 'tokens.css')));
  });

  it('허브 매니페스트: 챌린지 15 · 150점 · 10 라운드(액션 10개) · 최소 3초 · 제한 20초(게임의 기본값과 시작 카드 · 안내 글이 같은 숫자) · 카드 그림은 shots/cover-names.png 한 장 (1280×720) · 글에 네 이름이 드러나요', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const entry = index.labs.find((lab) => lab.id === ID);
    assert.equal(entry.game.entry, 'game/index.html');
    assert.deepEqual([entry.game.rounds, entry.game.minSecondsPerRound, entry.game.maxSecondsPerRound], [10, 3, 20]);
    // the game's own default (when no test overrides it) is the lab's limit, and every text says the same number
    const limit = entry.game.maxSecondsPerRound;
    assert.match(read('bridge.js'), new RegExp(`roundSeconds: ${limit},`), '게임의 기본 제한 시간(bridge.js)이 매니페스트와 같아요');
    assert.match(read('game.js'), new RegExp(`Number\\(HL\\.config\\.roundSeconds\\) \\|\\| ${limit}\\)`), '게임의 기본 제한 시간(game.js)이 매니페스트와 같아요');
    assert.match(read('index.html'), new RegExp(`aria-valuemax="${limit}" aria-valuenow="${limit}"`));
    assert.match(read('index.html'), new RegExp(`data-seconds>${limit}<`));
    for (const text of [entry.subtitle, entry.summary, entry.game.tip]) assert.match(text, new RegExp(`${limit}초`), `제한 시간이 글에 있어요: ${text}`);
    assert.equal(entry.totals.actions, 10);
    assert.deepEqual([entry.points, entry.order, entry.kind, entry.status, entry.version], [150, 16, 'challenge', 'published', '1.0.0']);
    assert.ok(entry.estMinutes >= 5 && entry.estMinutes <= 30);
    // the topic is the four names: the hub card, the tip under the game and the start card say so
    const names = 'Copilot · Cowork · Code · Autopilot';
    for (const text of [entry.subtitle, entry.summary, entry.game.tip]) assert.ok(text.includes(names), `이름 네 가지가 글에 있어요: ${text}`);
    for (const text of [entry.subtitle, entry.summary, entry.game.tip]) {
      assert.ok(text.includes('개념을 구분해요'), `문제 유형(개념 구분)이 글에 드러나요: ${text}`);
      assert.doesNotMatch(text, /무엇을 쓸까요|이 일에는|알맞은/, `상황에 맞는 도구를 고르는 문제처럼 읽히는 말이 없어요: ${text}`);
    }
    assert.ok(read('index.html').includes(names), '시작 카드가 네 이름을 구분하는 문제라고 말해요');
    for (const name of NAMES) assert.match(read('index.html'), new RegExp(`<dt>${name}</dt>`), `시작 카드에 ${name} 의 뜻이 있어요`);
    assert.doesNotMatch(JSON.stringify(entry) + read('index.html'), /Microsoft 365 와 Copilot 에서 어떤 일에 어떤 기능/, '옛 주제 글이 남아 있지 않아요');
    assert.equal(readdirSync(join(DIR, 'shots')).join(), 'cover-names.png');
    assert.equal(entry.thumbnail, 'labs/ch-copilot-quiz-blocks/shots/cover-names.png');
    const png = readFileSync(join(DIR, 'shots', 'cover-names.png'));
    assert.ok(png.length <= LIMITS.gameFileMaxBytes);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 720], '카드 그림은 viewport 와 같은 크기예요');
  });
});
