/*
 * The whack-a-mole quiz (challenge 13, docs/game-whack.md): the shipped game folder labs/ch-copilot-quiz-whack/game — a 3D game (three.js r187, a local
 * bundle of just the parts it uses, MIT licence file beside it) with HTML signs, no model files, no textures, no web fonts — and the invariant that its
 * answers, explanations, "why not" lines and "where to read more" pointers exist only in the server key (api/src/game-keys/ch-copilot-quiz-whack.json), never
 * in labs/, the game files or the built site.
 * Run: node --test tests/build/game-whack.test.mjs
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
const TMP = mkdtempSync(join(tmpdir(), 'hl-whack-'));
const { LIMITS, walkFiles } = await import('../../tools/build/lib.mjs');
const { buildSite } = await import('../../tools/build/build-site.mjs');

after(() => rmSync(TMP, { recursive: true, force: true }));

const WHACK_ID = 'ch-copilot-quiz-whack';
const WHACK_DIR = join(ROOT, 'labs', WHACK_ID);

describe('두더지 퀴즈 게임 폴더 (labs/ch-copilot-quiz-whack/game)', () => {
  const gameDir = join(WHACK_DIR, 'game');
  const files = walkFiles(gameDir);
  const key = JSON.parse(readFileSync(join(ROOT, 'api', 'src', 'game-keys', `${WHACK_ID}.json`), 'utf8'));
  const read = (rel) => readFileSync(join(gameDir, rel), 'utf8');

  it('lab.json 이 검증을 통과하고, 파일은 하나도 1,000,000 바이트를 넘지 않고, 외부 주소·이미지·소리 파일이 없어요 (three.js 는 로컬 번들)', () => {
    // a child process: lib.mjs in this process is bound to the default labs folder of the test run
    const run = spawnSync(process.execPath, ['tools/build/validate-lab.mjs', WHACK_ID], { cwd: ROOT, env: { ...process.env, HL_LABS_DIR: '' }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual([...files].sort(), ['THREE-LICENSE.txt', 'index.html', 'questions.js', 'three-lib.js', 'whack-scene.js', 'whack.css', 'whack.js']);
    for (const rel of files) assert.ok(statSync(join(gameDir, rel)).size < LIMITS.gameFileMaxBytes, `${rel}: 파일 하나는 1 MB 이하예요`);
    // our own files: no external address, no image, no sound file, no direct network call (the page talks to the server for the game)
    for (const rel of ['index.html', 'questions.js', 'whack.css', 'whack.js', 'whack-scene.js']) {
      const text = read(rel);
      assert.doesNotMatch(text, /https?:\/\//, `${rel}: 외부 주소(CDN)가 있어요`);
      assert.doesNotMatch(text, /@import|<img\b|url\(\s*['"]?(?!#)/, `${rel}: 이미지·외부 자료를 불러와요`);
      assert.doesNotMatch(text, /new Audio\(|<audio\b|\.(mp3|wav|ogg|m4a)\b/i, `${rel}: 소리 파일을 써요 (WebAudio 로 만들어요)`);
      assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|\bimport\s*\(|\bimport\s+\w+\s+from/, `${rel}: 서버로 직접 보내거나 다른 곳에서 불러오지 않아요 (페이지가 대신 보내요)`);
    }
  });

  it('three.js 는 r187(MIT) 의 필요한 부분만 묶은 로컬 파일이고, 라이선스 문서가 함께 있고, 장면 코드가 쓰는 이름이 모두 번들에 들어 있어요', () => {
    const lib = read('three-lib.js');
    assert.match(lib, /^\/\* three\.js r187 \(MIT\)/);
    assert.doesNotThrow(() => new vm.Script(lib), 'three-lib.js 문법이 맞아요');
    assert.match(read('THREE-LICENSE.txt'), /The MIT License/);
    const entry = readFileSync(join(ROOT, 'tools', 'game', 'whack-three-entry.mjs'), 'utf8');
    const bundled = new Set([...entry.matchAll(/^\s{2}([A-Za-z0-9_]+),?$/gm)].map((m) => m[1]));
    const used = new Set([...read('whack-scene.js').matchAll(/\bT\.([A-Za-z0-9_]+)/g)].map((m) => m[1]));
    assert.ok(bundled.size > 20 && used.size > 20, `${bundled.size} / ${used.size}`);
    for (const name of used) assert.ok(bundled.has(name), `whack-scene.js 가 쓰는 T.${name} 이(가) tools/game/whack-three-entry.mjs 에 없어요`);
    for (const name of bundled) assert.ok(used.has(name), `번들에 T.${name} 이(가) 있는데 장면 코드가 안 써요 (파일만 커져요)`);
  });

  it('index.html 은 상대 경로만 쓰고 사이트 토큰(tokens.css)과 three-lib.js · whack-scene.js · whack.js 를 차례로 불러와요 (CDN 없음)', () => {
    const index = read('index.html');
    assert.match(index, /<link rel="stylesheet" href="\.\.\/\.\.\/\.\.\/assets\/css\/tokens\.css" \/>/);
    assert.match(index, /<link rel="stylesheet" href="whack\.css" \/>/);
    const scripts = [...index.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(scripts, ['questions.js', 'three-lib.js', 'whack-scene.js', 'whack.js']);
    assert.doesNotMatch(index, /(href|src)="(\/|https?:)/);
    assert.match(index, /<canvas class="wk-canvas" id="scene"/);
    assert.ok(existsSync(join(ROOT, 'assets', 'css', 'tokens.css')));
    for (const rel of ['whack.js', 'whack-scene.js']) assert.doesNotThrow(() => new vm.Script(read(rel)), `${rel} 문법이 맞아요`);
  });

  it('게임은 WebGL 이 없으면 서버로 아무것도 안 보내요: ready 를 보내기 전에 안내 카드를 띄워요 (코드 순서)', () => {
    const code = read('whack.js');
    const init = code.indexOf('initScene();');
    const ready = code.search(/emit\('ready'[,)]/);
    assert.ok(init > 0 && ready > init, 'initScene 이 ready 보다 먼저예요');
    assert.match(code, /code: 'webgl'/);
    assert.match(code, /supported\(\)/);
  });

  it('게임은 페이지와 v2 메시지로만 이야기해요 (ready · start · round · judge · victory · error ↔ attempt · attempt-error · verdict · wait)', () => {
    const code = read('whack.js');
    for (const type of ['ready', 'start', 'round', 'judge', 'victory', 'error']) assert.ok(code.includes(`emit('${type}'`), `whack.js 에 ${type} 이벤트가 없어요`);
    for (const type of ['attempt', 'attempt-error', 'verdict', 'wait']) assert.ok(code.includes(`'${type}'`), `whack.js 가 ${type} 메시지를 받지 않아요`);
    assert.match(code, /event\.source !== window\.parent/, '그 iframe 의 부모에서 온 메시지만 받아요');
  });

  it('제한 시간: 게임의 막대 길이(SECONDS)가 lab.json 의 game.maxSecondsPerRound 와 같고, 화면 글(시작 카드 · 안내 줄)에 같은 숫자가 있어요 — "시간 제한이 없어요" 는 없어요', () => {
    const lab = JSON.parse(readFileSync(join(WHACK_DIR, 'lab.json'), 'utf8'));
    const seconds = lab.game.maxSecondsPerRound;
    assert.equal(seconds, 10);
    assert.match(read('whack.js'), new RegExp(`window\\.HL_WHACK_SECONDS\\) > 0 \\? Number\\(window\\.HL_WHACK_SECONDS\\) : ${seconds};`), 'whack.js 의 SECONDS 기본값이 매니페스트와 같아야 해요');
    const index = read('index.html');
    assert.match(index, new RegExp(`id="hint">[^<]*한 문제에 ${seconds}초예요`));
    assert.match(index, new RegExp(`<span data-seconds>${seconds}</span>초`));
    for (const text of [index, read('whack.js'), JSON.stringify(lab)]) assert.doesNotMatch(text, /시간 제한(은|이) 없어요/);
    // the bar: label, bar, seconds — visible in every motion setting (no motion-only information)
    assert.match(index, /id="timer"[\s\S]*id="timer-fill"[\s\S]*id="timer-sec"/);
  });

  it('다른 챌린지를 했다고 전제하는 글이 없어요 (이 게임만 해도 돼요): 게임 화면 · lab.json 의 어디에도 "챌린지 N 에서 배운" · "더 자세히 보기: 챌린지" 가 없어요', () => {
    const lab = readFileSync(join(WHACK_DIR, 'lab.json'), 'utf8');
    for (const [name, text] of [['index.html', read('index.html')], ['whack.js', read('whack.js')], ['questions.js', read('questions.js').replace(/\/\*[\s\S]*?\*\//, '')], ['lab.json', lab]]) {
      assert.doesNotMatch(text, /1~11|배운 내용|더 자세히 보기/, `${name}: 다른 챌린지를 전제하는 글이 있어요`);
    }
  });

  it('정답 · 해설 · 고른 보기가 왜 아닌지 · 더 자세히 보기는 사이트로 가는 어떤 파일에도 없어요 (서버 전용 키에만): 게임 폴더 · labs · 빌드 산출물', () => {
    assert.deepEqual({ choices: key.choices, rounds: key.rounds, shuffle: key.shuffleChoices, reveal: key.reveal }, { choices: 4, rounds: 10, shuffle: true, reveal: undefined });
    const sandbox = { window: {} };
    vm.runInNewContext(read('questions.js'), sandbox);
    const shown = JSON.parse(JSON.stringify(sandbox.window.WHACK_QUESTIONS));
    assert.deepEqual(shown.map((q) => q.id), key.questions.map((q) => q.id));
    assert.equal(shown.length, 30);
    for (const q of shown) assert.deepEqual(Object.keys(q).sort(), ['choices', 'id', 'question'], `문제 ${q.id}: 화면 글(문제·보기)만 있어요`);
    for (const q of key.questions) {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices, `문제 ${q.id} 정답 범위`);
      assert.ok(q.explanation.length > 20, `문제 ${q.id} 해설`);
      assert.equal(q.study, undefined, `문제 ${q.id}: 더 자세히 보기(study)는 없어요 — 이 게임만 해도 이해되게 해설이 스스로 완결돼요`);
      assert.equal(q.notWhy.filter(Boolean).length, key.choices - 1, `문제 ${q.id}: 틀린 보기마다 왜 아닌지 한 줄`);
    }
    const built = buildSite({ out: join(TMP, 'site-whack-answers') });
    const roots = [{ dir: join(ROOT, 'labs'), rels: walkFiles(join(ROOT, 'labs')) }, { dir: built.dest, rels: walkFiles(built.dest) }];
    let scanned = 0;
    for (const { dir, rels } of roots) {
      for (const rel of rels) {
        if (/\.(png|jpe?g|webp|bin|woff2?|ico|gif)$/i.test(rel)) continue;
        const text = readFileSync(join(dir, rel), 'utf8');
        scanned++;
        for (const q of key.questions) {
          assert.ok(!text.includes(q.explanation), `${rel} 에 문제 ${q.id} 해설이 있어요`);
          for (const line of q.notWhy.filter(Boolean)) assert.ok(!text.includes(line), `${rel} 에 문제 ${q.id} 의 “왜 아닌지” 줄이 있어요: ${line}`);
        }
        if (/game\//.test(rel)) assert.doesNotMatch(text, /\banswer\s*:\s*\d/, `${rel} 에 answer: 숫자 가 있어요`);
      }
    }
    assert.ok(scanned > 100, `파일 ${scanned}개를 검사했어요`);
    assert.equal(walkFiles(built.dest).some((rel) => rel.startsWith('api/') || rel.includes('game-keys')), false);
  });

  it('build-site 는 게임 폴더의 모든 파일을 산출물에 복사해요 (바이트까지 같게)', () => {
    const built = buildSite({ out: join(TMP, 'site-whack') });
    assert.ok(built.labs.includes(WHACK_ID));
    const dest = join(built.dest, 'labs', WHACK_ID);
    for (const rel of ['lab.json', 'shots/cover.png', ...files.map((f) => `game/${f}`)]) {
      const copy = join(dest, rel);
      assert.ok(existsSync(copy), `${rel} 이(가) 산출물에 없어요`);
      assert.ok(readFileSync(copy).equals(readFileSync(join(WHACK_DIR, rel))), `${rel} 이(가) 달라요`);
    }
    assert.equal(walkFiles(built.dest).filter((f) => f.startsWith(`labs/${WHACK_ID}/game/`)).length, files.length);
    // the page the game loads its tokens from is part of the site too
    assert.ok(existsSync(join(built.dest, 'assets', 'css', 'tokens.css')));
  });

  it('허브 매니페스트: 챌린지 13 · 150점 · 10 라운드(액션 10개) · 최소 3초 · 최대 10초 · 카드 그림은 shots/cover.png 한 장', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const entry = index.labs.find((lab) => lab.id === WHACK_ID);
    assert.equal(entry.game.entry, 'game/index.html');
    assert.equal(entry.game.rounds, 10);
    assert.equal(entry.game.minSecondsPerRound, 3);
    assert.equal(entry.game.maxSecondsPerRound, 10);
    assert.equal(entry.totals.actions, 10);
    assert.deepEqual([entry.points, entry.order, entry.kind, entry.status, entry.version], [150, 14, 'challenge', 'published', '1.0.0']);
    assert.ok(entry.estMinutes >= 5 && entry.estMinutes <= 30);
    assert.equal(readdirSync(join(WHACK_DIR, 'shots')).join(), 'cover.png');
    assert.ok(statSync(join(WHACK_DIR, 'shots', 'cover.png')).size <= LIMITS.gameFileMaxBytes);
  });
});
