/*
 * Game challenges (docs/game-challenge.md): the lab.json rules the validator enforces, the packer that splits a single-file game into
 * <= 1 MB files (tools/game/pack-game.mjs), and the invariants of the shipped game folder (labs/ch-copilot-quiz-surfer/game) —
 * including that build-site copies every one of its files.
 * Run: node --test tests/build/game-challenge.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = mkdtempSync(join(tmpdir(), 'hl-game-'));
process.env.HL_LABS_DIR = TMP;
const { validateLab, LIMITS, walkFiles } = await import('../../tools/build/lib.mjs');
const { HOOKS, hookGame, packGame, parseAssets, replaceQuestions, scriptBlocks, splitQuestions } = await import('../../tools/game/pack-game.mjs');
const { buildSite } = await import('../../tools/build/build-site.mjs');
const { compareChallenges } = await import('../../challenges/model.js');

after(() => rmSync(TMP, { recursive: true, force: true }));

const REAL_ID = 'ch-copilot-quiz-surfer';
const REAL_DIR = join(ROOT, 'labs', REAL_ID);
const gameLab = (id, patch = {}) => ({
  id,
  title: '테스트 게임',
  subtitle: '게임 챌린지',
  version: '1.0.0',
  capturedAt: '2026-11-30',
  kind: 'challenge',
  category: 'quiz',
  points: 100,
  game: { entry: 'game/index.html', rounds: 2, minSecondsPerRound: 4 },
  thumbnail: 'shots/cover.png',
  viewport: { w: 320, h: 240 },
  sections: [
    {
      id: '1-1',
      title: '게임',
      summary: '요약',
      estMinutes: 5,
      steps: [1, 2].map((n) => ({ id: `1-1-0${n}`, title: `라운드 ${n}`, url: 'game', body: [], actions: [{ kind: 'round', label: `라운드 ${n}`, hint: '힌트' }] })),
    },
  ],
  ...patch,
});

/** PNG header only (the validator reads just the size). */
function fakePng(w, h) {
  const buf = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
}

let n = 0;
function check(mutate = () => {}, { entryFile = true, bigFile = 0 } = {}) {
  const id = `ch-game-case-${++n}`;
  const lab = gameLab(id);
  mutate(lab);
  const dir = join(TMP, id);
  mkdirSync(join(dir, 'shots'), { recursive: true });
  mkdirSync(join(dir, 'game'), { recursive: true });
  writeFileSync(join(dir, 'shots', 'cover.png'), fakePng(320, 240));
  if (entryFile) writeFileSync(join(dir, 'game', 'index.html'), '<!doctype html><title>g</title>');
  if (bigFile) writeFileSync(join(dir, 'game', 'big.bin'), Buffer.alloc(bigFile));
  writeFileSync(join(dir, 'lab.json'), JSON.stringify(lab));
  const { errors, warnings } = validateLab(id);
  return { errors: errors.join('\n'), warnings: warnings.join('\n') };
}

describe('lab.json 게임 규칙', () => {
  it('올바른 게임 챌린지는 오류가 없어요 (액션에 이미지가 필요 없어요)', () => {
    assert.equal(check().errors, '');
  });

  it('game.rounds 는 액션 수와 같아야 해요', () => {
    assert.match(check((lab) => (lab.game.rounds = 3)).errors, /game\.rounds 3 .* 2/);
  });

  it('thumbnail(허브 카드 그림)과 game.entry 파일이 있어야 해요', () => {
    assert.match(check((lab) => delete lab.thumbnail).errors, /thumbnail/);
    assert.match(check(() => {}, { entryFile: false }).errors, /game\.entry 파일이 없어요/);
  });

  it('game 은 challenge 에서만, 액션은 모두 round 여야 해요 (round 는 game 에서만)', () => {
    assert.match(check((lab) => delete lab.kind && delete lab.points).errors, /쓸 수 없는/);
    assert.match(
      check((lab) => {
        lab.sections[0].steps[0].actions[0] = { kind: 'click', img: 'shots/cover.png', box: [0, 0, 10, 10], label: 'x', hint: 'y' };
      }).errors,
      /모두 kind "round"/,
    );
    assert.match(check((lab) => delete lab.game).errors, /kind "round" 는 game 챌린지/);
  });

  it('round 액션에는 화면 필드(img · box · popup …)를 쓸 수 없어요', () => {
    assert.match(check((lab) => (lab.sections[0].steps[0].actions[0].img = 'shots/cover.png')).errors, /쓸 수 없는/);
    assert.match(check((lab) => (lab.sections[0].steps[0].actions[0].box = [0, 0, 5, 5])).errors, /쓸 수 없는/);
  });

  it('minSecondsPerRound 는 0~60, entry 는 game/ 아래 .html', () => {
    for (const bad of [-1, 61]) assert.match(check((lab) => (lab.game.minSecondsPerRound = bad)).errors, /minSecondsPerRound/);
    assert.match(check((lab) => (lab.game.entry = 'index.html')).errors, /game\/entry|entry/);
    assert.match(check((lab) => (lab.game.entry = 'game/../x.html')).errors, /entry/);
  });

  it('maxSecondsPerRound(문제당 제한 시간)는 선택 항목이고 3~120 정수예요', () => {
    for (const ok of [3, 10, 120]) assert.equal(check((lab) => (lab.game.maxSecondsPerRound = ok)).errors, '', String(ok));
    for (const bad of [2, 121, 10.5, '10']) assert.match(check((lab) => (lab.game.maxSecondsPerRound = bad)).errors, /maxSecondsPerRound/, String(bad));
  });

  it('game/ 안의 파일은 하나가 1 MB 를 넘으면 안 돼요 (저장소 정책) — 조각내는 방법을 알려 줘요', () => {
    const r = check(() => {}, { bigFile: LIMITS.gameFileMaxBytes + 1 });
    assert.match(r.errors, /game\/big\.bin.*1 MB 이하/);
    assert.match(r.errors, /pack-game/);
    assert.equal(check(() => {}, { bigFile: LIMITS.gameFileMaxBytes }).errors, '');
  });

  it('일반 랩의 이미지 필수 규칙은 그대로예요 (img 없는 click 은 거부)', () => {
    const r = check((lab) => {
      delete lab.game;
      lab.sections[0].steps[0].actions[0] = { kind: 'click', box: [0, 0, 10, 10], label: 'x', hint: 'y' };
    });
    assert.match(r.errors, /required property 'img'/);
  });
});

describe('pack-game', () => {
  /** The shape of the minified game code around the hook points; `S` is the (minified) name of the state object. */
  const SKELETON = (hooks = '', S = 'R') =>
    `(()=>{var ${S}={};function ms(){${S}.ready&&(cn.init(),${S}.quizList=ov(),${S}.phase="running",${S}.x=1)}function sp(){${S}.activeGate=mk(qz,zz),${S}.quizActive=!0}function lp(g){!g.resolved&&${S}.quizTimeLeft<=0&&rs(g)}function lv(){${S}.quizIndex++,jh()}function cv(){${S}.phase="gameover",${S}.crashTimer=1}function _p(){${S}.phase="victory",${S}.victoryOrbitAngle=0,${S}.y=1}async function boot(){${S}.ready=!0,Ff.classList.add("done")}${hooks}})();`;
  const QUESTIONS = `window.SURFER_DATA = {\n  questions: [{ id: 1, question: "Q1?", answer: 2, explanation: "E1" }, { id: 2, question: "Q2?", answer: 0, explanation: "E2" }],\n};`;
  const html = (assets, code, head = `<script>\n${QUESTIONS}\n</script>`) => `<!DOCTYPE html>\r\n<html><head><meta charset="utf-8">${head}<style>body{margin:0}</style></head>\r\n<body><div id="x"></div>\r\n<script>window.__EMBEDDED_ASSETS__=${JSON.stringify(assets)};</script>\r\n<script>\r\n${code}\r\n</script>\r\n</body></html>`;
  const bytes = (len, seed) => Buffer.from(Array.from({ length: len }, (_, i) => (i * 31 + seed) % 251));

  it('안 쪼개는 자료는 한 파일로, 큰 자료는 chunk 로 쪼개고 이어 붙이면 원본과 같아요 (파일 이름에 내용 해시)', () => {
    const small = bytes(1000, 1);
    const big = bytes(10_000, 2);
    const raw = bytes(9000, 3);
    const packed = packGame(
      html(
        {
          tex: `data:image/jpeg;base64,${small.toString('base64')}`,
          model: big.toString('base64'),
          sky: raw.toString('base64'),
        },
        SKELETON(''),
      ),
      { chunkBytes: 4096 },
    );
    const { assets } = packed.manifest;
    assert.equal(assets.tex.kind, 'dataurl');
    assert.equal(assets.tex.mime, 'image/jpeg');
    assert.equal(assets.tex.parts.length, 1);
    assert.match(assets.tex.parts[0], /^tex\.[0-9a-f]{10}\.jpg$/);
    assert.equal(assets.model.kind, 'raw');
    assert.equal(assets.model.parts.length, 3);
    assert.match(assets.model.parts[0], /^model\.[0-9a-f]{10}\.0\.bin$/);
    const byName = new Map(packed.files.map((f) => [f.name, f.bytes]));
    assert.ok(packed.files.every((f) => f.bytes.length <= 4096));
    assert.ok(Buffer.concat(assets.model.parts.map((p) => byName.get(p))).equals(big));
    assert.ok(Buffer.concat(assets.sky.parts.map((p) => byName.get(p))).equals(raw));
    assert.equal(assets.model.size, big.length);
    // same bytes → same names; different bytes → different names
    const again = packGame(html({ tex: `data:image/jpeg;base64,${small.toString('base64')}` }, SKELETON('')));
    assert.equal(again.manifest.assets.tex.parts[0], assets.tex.parts[0]);
    const other = packGame(html({ tex: `data:image/jpeg;base64,${bytes(1000, 9).toString('base64')}` }, SKELETON('')));
    assert.notEqual(other.manifest.assets.tex.parts[0], assets.tex.parts[0]);
  });

  it('index.html 에는 큰 스크립트가 없고 questions.js · hl-game.js 만 불러와요; 게임 코드는 game.js 가 돼요', () => {
    const packed = packGame(html({ a: bytes(10, 1).toString('base64') }, SKELETON('')));
    assert.doesNotMatch(packed.index, /__EMBEDDED_ASSETS__|\(\(\)=>\{var R/);
    assert.deepEqual([...packed.index.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]), ['questions.js', 'hl-game.js']);
    assert.equal((packed.index.match(/<script/g) ?? []).length, 2);
    assert.match(packed.index, /<link rel="stylesheet" href="hl-game\.css" \/>\n<\/head>/);
    assert.match(packed.index, /<script src="hl-game\.js"><\/script>\n<\/body>/);
    assert.match(packed.code, /^\(\(\)=>\{var R=\{\}/);
  });

  it('문제 목록에서 정답·해설을 떼어 내요: 공개 questions.js 에는 문제 글만, 정답 키는 따로 (manifest v2 가 문제 목록 위치를 알려 줘요)', () => {
    const packed = packGame(html({ a: bytes(10, 1).toString('base64') }, SKELETON('')));
    assert.deepEqual(packed.keys, [
      { id: 1, answer: 2, explanation: 'E1' },
      { id: 2, answer: 0, explanation: 'E2' },
    ]);
    assert.deepEqual(
      packed.extras.map((e) => e.name),
      ['questions.js'],
    );
    const [questions] = packed.extras;
    const body = questions.text.replace(/^\/\*[\s\S]*?\*\/\n/, ''); // the header comment explains where the answers went
    assert.doesNotMatch(body, /answer|explanation|E1|E2/);
    assert.match(questions.text, /^\/\*[\s\S]*정답\(answer\)과 해설\(explanation\)은 일부러 여기에 두지 않았어요/);
    const sandbox = { window: {} };
    vm.runInNewContext(questions.text, sandbox);
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.window.SURFER_DATA.questions)), [
      { id: 1, question: 'Q1?' },
      { id: 2, question: 'Q2?' },
    ]);
    assert.equal(packed.manifest.v, 2);
    assert.equal(packed.manifest.questions, 'SURFER_DATA.questions');
  });

  it('문제 목록이 없거나(정답을 판정할 수 없어요) 정답이 게임 코드에 있으면 멈춰요', () => {
    assert.throws(() => packGame(html({ a: 'QUJD' }, SKELETON(''), '')), /문제 목록.*찾지 못했어요/);
    assert.throws(() => packGame(html({ a: 'QUJD' }, SKELETON('var q={answer: 2};'))), /정답\(answer: 숫자\)이 들어 있어요/);
  });

  it('splitQuestions: id 와 answer 를 검사하고, 정답이 없는 스크립트는 null', () => {
    assert.equal(splitQuestions('window.X = { speed: 1 };'), null);
    assert.equal(splitQuestions('window.X = { questions: [{ id: 1, question: "a" }] };'), null);
    assert.equal(splitQuestions('this is not javascript ((('), null);
    assert.throws(() => splitQuestions('window.X = { questions: [{ id: 1, answer: 0 }, { id: 1, answer: 1 }] };'), /id\(1\)/);
    assert.throws(() => splitQuestions('window.X = { questions: [{ id: 1, answer: "a" }] };'), /answer 는 0 이상의 정수/);
    // without ids the position is the id
    const split = splitQuestions('window.X = { title: "t", questions: [{ question: "a", answer: 1, explanation: "x" }, { question: "b", answer: 3 }] };');
    assert.deepEqual(JSON.parse(JSON.stringify(split.key)), [
      { id: 1, answer: 1, explanation: 'x' },
      { id: 2, answer: 3, explanation: '' },
    ]);
    assert.equal(split.data.title, 't');
    assert.deepEqual(JSON.parse(JSON.stringify(split.data.questions)), [
      { question: 'a', id: 1 },
      { question: 'b', id: 2 },
    ]);
  });

  it('level 은 정답 키에만 가고(공개 문제 글에는 없어요), source 메모는 어디에도 복사되지 않아요; level 은 1 이상의 정수', () => {
    const split = splitQuestions('window.X = { questions: [{ id: 5, question: "a", answer: 1, explanation: "x", level: 2, source: "ch-x 1-1-01" }, { id: 6, question: "b", answer: 0, explanation: "y" }] };');
    assert.deepEqual(JSON.parse(JSON.stringify(split.key)), [
      { id: 5, answer: 1, explanation: 'x', level: 2 },
      { id: 6, answer: 0, explanation: 'y' },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(split.data.questions)), [
      { question: 'a', id: 5 },
      { question: 'b', id: 6 },
    ]);
    for (const level of ['0', '"1"', '1.5', '-1']) assert.throws(() => splitQuestions(`window.X = { questions: [{ id: 1, answer: 0, level: ${level} }] };`), /level 은 1 이상의 정수/, level);
  });

  it('replaceQuestions: 문제 원본으로 게임 안의 문제 목록만 바꾸고(이름·다른 값은 그대로), 팩에는 새 문제가 들어가요', () => {
    const page = html({ a: 'QUJD' }, SKELETON(''));
    const authored = [
      { id: 21, question: '새 문제?', answer: 3, explanation: '새 해설이에요.', level: 1, source: '메모' },
      { id: 22, question: '또 새 문제?', answer: 1, explanation: '또 새 해설이에요.', level: 2 },
    ];
    const replaced = replaceQuestions(page, authored);
    assert.doesNotMatch(replaced, /Q1\?|E1/);
    const packed = packGame(replaced);
    assert.deepEqual(packed.keys, [
      { id: 21, answer: 3, explanation: '새 해설이에요.', level: 1 },
      { id: 22, answer: 1, explanation: '또 새 해설이에요.', level: 2 },
    ]);
    assert.deepEqual(packed.extras.map((e) => e.name), ['questions.js'], '파일 이름은 그대로 questions.js');
    const sandbox = { window: {} };
    vm.runInNewContext(packed.extras[0].text, sandbox);
    assert.deepEqual(JSON.parse(JSON.stringify(sandbox.window.SURFER_DATA.questions)), [
      { id: 21, question: '새 문제?' },
      { id: 22, question: '또 새 문제?' },
    ]);
    assert.equal(packed.manifest.questions, 'SURFER_DATA.questions');
    assert.throws(() => replaceQuestions(page, []), /비어 있어요/);
    assert.throws(() => replaceQuestions('<html><script>var a=1</script></html>', authored), /문제 목록/);
  });

  it('게임 코드의 압축된 이름이 달라도(R / I) HL_GAME 훅 8개를 정확히 한 번씩, 문법이 맞게 넣어요', () => {
    for (const S of ['R', 'I']) {
      const { code, hooked } = hookGame(SKELETON('', S));
      assert.equal(hooked, true);
      assert.equal(HOOKS.length, 8);
      for (const type of ['ready', 'start', 'pass', 'fail', 'victory']) assert.equal((code.match(new RegExp(`HL_GAME\\.emit\\("${type}"`, 'g')) ?? []).length, 1, `${S}: ${type} 이벤트`);
      // the gates: start waits for the question order, the quiz list comes from the server's order, gates are built without the outcome and resolved by the verdict
      assert.ok(code.includes(`function ms(){if(window.HL_GAME&&!HL_GAME.canStart())return;${S}.ready&&(cn.init(),`), `${S}: start-gate`);
      assert.ok(code.includes(`${S}.quizList=window.HL_GAME?HL_GAME.begin(ov):ov(),`), `${S}: begin`);
      assert.ok(code.includes(`${S}.activeGate=mk(qz,zz),window.HL_GAME&&HL_GAME.gate(${S}.activeGate,mk),`), `${S}: gate`);
      assert.ok(code.includes(`!g.resolved&&${S}.quizTimeLeft<=0&&(window.HL_GAME?HL_GAME.resolve(g,rs):rs(g))`), `${S}: resolve`);
      assert.ok(code.includes(`HL_GAME.attach(${S})`) && code.includes(`round:${S}.quizIndex+1`), `${S}: 상태 객체 이름을 따라가요`);
      assert.doesNotThrow(() => new vm.Script(code), `${S}: 훅을 넣은 코드가 문법에 맞아요`);
    }
  });

  it('작은 데이터 스크립트(문제 목록 외)는 제자리에서 별도 파일이 되고, 가장 큰 스크립트가 game.js 가 돼요', () => {
    const config = 'window.MY_CONFIG = { speed: 3 };';
    const page = html({ a: 'QUJD' }, SKELETON('', 'I'), `<script>\n${config}\n</script><script>\n${QUESTIONS}\n</script>`);
    const packed = packGame(page);
    assert.deepEqual(
      packed.extras.map((e) => e.name),
      ['my-config.js', 'questions.js'],
    );
    assert.match(packed.extras[0].text, /window\.MY_CONFIG = \{ speed: 3 \};/);
    assert.match(packed.index, /<head><meta charset="utf-8"><script src="my-config\.js"><\/script><script src="questions\.js"><\/script>/, '같은 자리에서 불러와요');
    assert.doesNotMatch(packed.code, /SURFER_DATA|MY_CONFIG/);
    assert.throws(() => packGame(`${page}<script>var late=1</script>`), /뒤에 또 다른/);
    assert.throws(() => packGame(page.replace('</head>', `<script>\n${QUESTIONS.replace('SURFER_DATA', 'OTHER')}\n</script></head>`)), /둘 이상/);
  });

  it('이미 HL_GAME 을 부르는 게임은 건드리지 않고, 앵커를 못 찾으면 이유와 함께 멈춰요', () => {
    const own = `window.HL_GAME&&HL_GAME.emit("start");${SKELETON()}`;
    assert.deepEqual(hookGame(own), { code: own, hooked: false });
    assert.throws(() => hookGame('(()=>{console.log(1)})();'), /'ready' 훅을 걸 자리를 찾지 못했어요/);
    assert.throws(() => hookGame(`${SKELETON()}${SKELETON('', 'I')}`), /\(2곳\)/);
    // each hook point is needed on its own: a build that changed one of them stops with its name
    for (const hook of HOOKS) {
      const broken = SKELETON().replace(hook.find, 'XX');
      assert.throws(() => hookGame(broken), new RegExp(`'${hook.name}' 훅`), hook.name);
    }
  });

  it('바깥 스크립트·인라인이 아닌 자료·안전하지 않은 이름은 거부해요', () => {
    assert.throws(() => scriptBlocks('<script src="https://x/y.js"></script>'), /바깥 스크립트/);
    assert.throws(() => packGame('<html><body><script>var a=1</script></body></html>'), /__EMBEDDED_ASSETS__/);
    assert.throws(() => parseAssets('window.__EMBEDDED_ASSETS__={"../evil":"AAAA"}'), /안전하지 않아요/);
    assert.throws(() => parseAssets('window.__EMBEDDED_ASSETS__={"a":"data:image/png,xx"}'), /base64/);
  });

  it('명령줄: --keys 없이는 쓰지 않고, 쓰면 정답 키 파일은 따로 · 게임 폴더에는 정답이 없어요', () => {
    const input = join(TMP, 'cli-game.html');
    writeFileSync(input, html({ a: bytes(100, 1).toString('base64') }, SKELETON('')));
    const out = join(TMP, 'cli-out', 'game');
    const keysFile = join(TMP, 'cli-keys', 'k.json');
    const noKeys = spawnSync(process.execPath, ['tools/game/pack-game.mjs', '--in', input, '--out', out], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(noKeys.status, 2);
    assert.match(noKeys.stderr, /--keys/);
    assert.equal(existsSync(out), false, '아무것도 쓰지 않았어요');
    const run = spawnSync(process.execPath, ['tools/game/pack-game.mjs', '--in', input, '--out', out, '--keys', keysFile], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(readFileSync(keysFile, 'utf8')), {
      choices: 4,
      questions: [
        { id: 1, answer: 2, explanation: 'E1' },
        { id: 2, answer: 0, explanation: 'E2' },
      ],
    });
    for (const rel of walkFiles(out)) {
      const text = readFileSync(join(out, rel), 'utf8');
      assert.doesNotMatch(text, /E1|E2/, `${rel} 에 해설이 있어요`);
      if (!/^hl-game\./.test(rel)) assert.doesNotMatch(text.replace(/^\/\*[\s\S]*?\*\/\n/, ''), /\banswer\s*:\s*\d|"answer"/, `${rel} 에 정답이 있어요`);
    }
    const tooBig = spawnSync(process.execPath, ['tools/game/pack-game.mjs', '--in', input, '--out', out, '--keys', keysFile, '--choices', '2'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(tooBig.status, 1, 'answer 2 does not fit 2 choices');
    assert.match(tooBig.stderr, /선택지 수/);
  });
});

describe('배포되는 게임 폴더 (labs/ch-copilot-quiz-surfer/game)', () => {
  const gameDir = join(REAL_DIR, 'game');
  const files = walkFiles(gameDir);

  it('lab.json 이 검증을 통과하고 파일마다 1 MB 이하, 합계는 상한 안이에요', () => {
    // a child process: lib.mjs in this file is bound to the temp labs folder
    const run = spawnSync(process.execPath, ['tools/build/validate-lab.mjs', REAL_ID], { cwd: ROOT, env: { ...process.env, HL_LABS_DIR: '' }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const sizes = files.map((rel) => statSync(join(gameDir, rel)).size);
    assert.ok(Math.max(...sizes) <= LIMITS.gameFileMaxBytes, `가장 큰 파일 ${Math.max(...sizes)} 바이트`);
    assert.ok(sizes.reduce((a, b) => a + b, 0) <= LIMITS.gameMaxBytes);
  });

  it('manifest.json 의 조각이 모두 있고, 이어 붙인 크기가 자료 크기와 같아요 (v2: 문제 목록 위치도 알려 줘요)', () => {
    const manifest = JSON.parse(readFileSync(join(gameDir, 'assets', 'manifest.json'), 'utf8'));
    const { assets } = manifest;
    assert.equal(manifest.v, 2);
    assert.equal(manifest.questions, 'SURFER_DATA.questions');
    assert.ok(Object.keys(assets).length >= 20);
    const listed = new Set(['manifest.json']);
    for (const [key, asset] of Object.entries(assets)) {
      let total = 0;
      for (const part of asset.parts) {
        listed.add(part);
        total += statSync(join(gameDir, 'assets', part)).size;
      }
      assert.equal(total, asset.size, key);
    }
    assert.deepEqual(files.filter((f) => f.startsWith('assets/')).map((f) => f.slice('assets/'.length)).sort(), [...listed].sort(), '쓰이지 않는 자료 파일이 없어요');
  });

  it('index.html 은 상대 경로만 쓰고 hl-game.js 를 불러오며, game.js 에는 이벤트 훅이 모두 있어요', () => {
    const index = readFileSync(join(gameDir, 'index.html'), 'utf8');
    assert.match(index, /<script src="questions\.js"><\/script>/);
    assert.match(index, /<script src="hl-game\.js"><\/script>/);
    assert.doesNotMatch(index, /(href|src)="(\/|https?:)/);
    assert.ok(files.includes('questions.js'), '문제 목록은 따로 읽기 쉬운 파일이에요');
    assert.match(readFileSync(join(gameDir, 'questions.js'), 'utf8'), /window\.SURFER_DATA/);
    const code = readFileSync(join(gameDir, 'game.js'), 'utf8');
    assert.doesNotThrow(() => new vm.Script(code), 'game.js 문법이 맞아요');
    for (const type of ['ready', 'start', 'pass', 'fail', 'victory']) assert.ok(code.includes(`HL_GAME.emit("${type}"`), `game.js 에 ${type} 이벤트가 없어요`);
    for (const piece of ['HL_GAME.canStart()', 'HL_GAME.begin(', 'HL_GAME.gate(', 'HL_GAME.resolve(', 'HL_GAME.attach(']) assert.ok(code.includes(piece), `game.js 에 ${piece} 훅이 없어요`);
    assert.doesNotMatch(code, /\banswer\s*:\s*\d/, '게임 코드에는 정답이 없어요');
    assert.equal(readFileSync(join(gameDir, 'hl-game.js'), 'utf8'), readFileSync(join(ROOT, 'tools', 'game', 'hl-game.js'), 'utf8'), 'hl-game.js 는 tools/game/hl-game.js 와 같아요');
    assert.match(index, /<link rel="stylesheet" href="hl-game\.css" \/>/);
    assert.equal(readFileSync(join(gameDir, 'hl-game.css'), 'utf8'), readFileSync(join(ROOT, 'tools', 'game', 'hl-game.css'), 'utf8'), 'hl-game.css 는 tools/game/hl-game.css 와 같아요');
  });

  it('정답과 해설은 사이트로 가는 어떤 파일에도 없어요 (서버 전용 키에만): 게임 폴더 · labs · 빌드 산출물', () => {
    const key = JSON.parse(readFileSync(join(ROOT, 'api', 'src', 'game-keys', `${REAL_ID}.json`), 'utf8'));
    assert.equal(key.choices, 4);
    const sandbox = { window: {} };
    vm.runInNewContext(readFileSync(join(gameDir, 'questions.js'), 'utf8'), sandbox);
    const shown = JSON.parse(JSON.stringify(sandbox.window.SURFER_DATA.questions));
    // the public list and the server key describe the same questions (ids pair up, same count as the rounds)
    assert.deepEqual(shown.map((q) => q.id), key.questions.map((q) => q.id));
    assert.equal(shown.length, 15);
    for (const q of shown) assert.deepEqual(Object.keys(q).sort(), ['id', 'question'], `문제 ${q.id}: 화면 글만 있어요(정답·해설·난이도·근거 메모 없음)`);
    for (const q of key.questions) {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < key.choices, `문제 ${q.id} 정답 범위`);
      assert.ok(q.explanation.length > 10, `문제 ${q.id} 해설`);
      assert.deepEqual(Object.keys(q).sort(), ['answer', 'explanation', 'id'], `문제 ${q.id}: 키에는 난이도(level)도 근거 메모(source)도 없어요 — 순서는 난이도를 따르지 않아요`);
    }
    // the authoring file (tools/game/questions) and the shipped files are the same questions
    const authored = JSON.parse(readFileSync(join(ROOT, 'tools', 'game', 'questions', `${REAL_ID}.json`), 'utf8')).questions;
    assert.deepEqual(authored.map(({ id, question }) => ({ id, question })), shown, '문제 원본과 questions.js 가 같아요');
    assert.deepEqual(authored.map(({ id, answer, explanation }) => ({ id, answer, explanation })), key.questions, '문제 원본과 정답 키가 같아요');
    for (const q of authored) assert.equal('level' in q, false, `문제 ${q.id}: 원본에도 난이도(level)가 없어요`);
    for (const q of authored) assert.ok(String(q.source ?? '').length > 5, `문제 ${q.id}: 근거(source)가 적혀 있어요`);
    // no explanation and no `answer: <digit>` in anything that is published
    const built = buildSite({ out: join(TMP, 'site-answers') });
    const roots = [{ dir: join(ROOT, 'labs'), rels: walkFiles(join(ROOT, 'labs')) }, { dir: built.dest, rels: walkFiles(built.dest) }];
    let scanned = 0;
    for (const { dir, rels } of roots) {
      for (const rel of rels) {
        if (/\.(png|jpe?g|webp|bin|woff2?|ico|gif)$/i.test(rel)) continue;
        const text = readFileSync(join(dir, rel), 'utf8');
        scanned++;
        for (const q of key.questions) assert.ok(!text.includes(q.explanation), `${rel} 에 문제 ${q.id} 해설이 있어요`);
        if (/game\//.test(rel)) assert.doesNotMatch(text, /\banswer\s*:\s*\d/, `${rel} 에 answer: 숫자 가 있어요`);
      }
    }
    assert.ok(scanned > 100, `파일 ${scanned}개를 검사했어요`);
    // the key is part of the API package only: build-site never copies api/
    assert.equal(walkFiles(built.dest).some((rel) => rel.startsWith('api/') || rel.includes('game-keys')), false);
  });

  it('build-site 는 게임 폴더의 모든 파일을 산출물에 복사해요 (바이트까지 같게)', () => {
    const built = buildSite({ out: join(TMP, 'site') });
    assert.ok(built.labs.includes(REAL_ID));
    const dest = join(built.dest, 'labs', REAL_ID);
    for (const rel of ['lab.json', 'shots/cover.png', ...files.map((f) => `game/${f}`)]) {
      const copy = join(dest, rel);
      assert.ok(existsSync(copy), `${rel} 이(가) 산출물에 없어요`);
      assert.ok(readFileSync(copy).equals(readFileSync(join(REAL_DIR, rel))), `${rel} 이(가) 달라요`);
    }
    const all = walkFiles(built.dest).filter((f) => f.startsWith(`labs/${REAL_ID}/game/`));
    assert.equal(all.length, files.length);
    assert.deepEqual(
      all.filter((f) => /\.(md|map|ps1)$/i.test(f)),
      [],
    );
  });

  it('게임은 허브 매니페스트에 game 정보와 15 라운드(액션 15개)로 들어 있어요', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const entry = index.labs.find((lab) => lab.id === REAL_ID);
    assert.deepEqual(entry.game, { entry: 'game/index.html', rounds: 15, minSecondsPerRound: 4 });
    assert.equal(entry.totals.actions, 15);
    assert.equal(entry.version, '1.0.0', '문제를 늘려도 챌린지 version 은 그대로예요(진행 기록을 지키려고)');
    assert.equal(entry.points, 150);
    assert.equal(entry.order, 13);
    assert.equal(readdirSync(join(REAL_DIR, 'shots')).join(), 'cover.png');
    assert.ok(statSync(join(REAL_DIR, 'shots', 'cover.png')).size <= LIMITS.gameFileMaxBytes);
  });

  it('허브 순서: 장비 예약 클릭스루가 게임(서퍼 · 두더지 · 우주 · 블록) 바로 앞이에요', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const ids = index.labs.filter((lab) => lab.kind === 'challenge' && lab.status === 'published').sort(compareChallenges).map((lab) => lab.id);
    const from = ids.indexOf('ch-code-equipment-booking');
    assert.ok(from >= 0);
    assert.deepEqual(ids.slice(from, from + 5), ['ch-code-equipment-booking', REAL_ID, 'ch-copilot-quiz-whack', 'ch-copilot-quiz-space', 'ch-copilot-quiz-blocks']);
  });
});
