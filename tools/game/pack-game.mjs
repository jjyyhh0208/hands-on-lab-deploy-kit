// Splits a single-file HTML game (code + base64 assets inline) into a folder the site can host with every file <= 1 MB.
//   node tools/game/pack-game.mjs --in <game.html> --out labs/<challenge>/game --keys api/src/game-keys/<challenge>.json [--chunk-kb 768]
// Output (the folder is wiped first; --out must end with /game):
//   index.html        the page without its big scripts + <link hl-game.css> + <script src="hl-game.js">; small data scripts stay in place as own files
//   questions.js      the questions WITHOUT answers/explanations/levels (readable, editable). The answers go to --keys, a server-only file.
// --questions <file>  the authoring file of the questions (answers, explanations, level, source); replaces the list inside the game before packing.
//   hl-game.js        bridge: loads assets/, talks to the challenge page, asks the server to judge every round (tools/game/hl-game.js)
//   hl-game.css       small-screen fixes + the bridge's own overlays (tools/game/hl-game.css)
//   game.js           the game code (event hooks added when the game does not have them yet — see HOOKS)
//   assets/manifest.json + assets/<key>.<hash>.<ext|n.bin>   every embedded asset, big ones cut into chunks
// File names carry a content hash, so a replaced asset never hits a stale browser/CDN copy.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Where the minified game code gets its HL_GAME hooks (COPILOT SURFER v6 original and its readable re-build both match: only the minified
 * names differ, so they are captured). Each `find` must occur exactly once. A game that already calls HL_GAME (a build with the hooks in
 * its own source) is left alone.
 *
 * The answers are NOT in the browser: the server judges every round (docs/game-challenge.md). So the hooks
 *   - gate starting until the host (the challenge page) has handed over this attempt's question order ('start-gate', 'start'),
 *   - build each quiz gate without showing its outcome ('gate'), and
 *   - ask the server shortly BEFORE a gate arrives ('resolve' also calls HL_GAME.tick every frame: at the commit lead the lane is final and the
 *     judge request goes out) and resolve the gate only with the server's verdict ('resolve') — the gate is rebuilt with the real answer.
 * 'ready', 'pass', 'fail' and 'victory' only report what happens (tests and the page read them).
 */
const emit = (type, fields) => `window.HL_GAME&&HL_GAME.emit("${type}",{${fields}})`;
export const HOOKS = [
  { name: 'ready', find: /(\w+)\.ready=!0,/g, replace: (m, s) => `${s}.ready=!0,${emit('ready', '')},` },
  {
    name: 'start-gate',
    find: /function (\w+)\(\)\{(\w+)\.ready&&\((\w+)\.init\(\),/g,
    replace: (m, fn, s, audio) => `function ${fn}(){if(window.HL_GAME&&!HL_GAME.canStart())return;${s}.ready&&(${audio}.init(),`,
  },
  {
    name: 'start',
    find: /(\w+)\.quizList=(\w+)\(\),\1\.phase="running",/g,
    replace: (m, s, shuffle) => `${s}.quizList=window.HL_GAME?HL_GAME.begin(${shuffle}):${shuffle}(),${s}.phase="running",window.HL_GAME&&(HL_GAME.attach(${s}),HL_GAME.emit("start",{rounds:${s}.quizList.length})),`,
  },
  {
    name: 'gate',
    find: /(\w+)\.activeGate=(\w+)\((\w+),(\w+)\),/g,
    replace: (m, s, create, quiz, z) => `${s}.activeGate=${create}(${quiz},${z}),window.HL_GAME&&HL_GAME.gate(${s}.activeGate,${create}),`,
  },
  {
    name: 'resolve',
    find: /!([\w.]+)\.resolved&&(\w+)\.quizTimeLeft<=0&&(\w+)\(\1\)/g,
    replace: (m, gate, s, resolve) => `(window.HL_GAME&&HL_GAME.tick(${gate}),!${gate}.resolved&&${s}.quizTimeLeft<=0&&(window.HL_GAME?HL_GAME.resolve(${gate},${resolve}):${resolve}(${gate})))`,
  },
  {
    name: 'pass',
    find: /(\w+)\.quizIndex\+\+,/g,
    replace: (m, s) => `${emit('pass', `round:${s}.quizIndex+1,rounds:${s}.quizList.length,score:${s}.score,streak:${s}.streak,bestStreak:${s}.bestStreak`)},${m}`,
  },
  {
    name: 'fail',
    find: /(\w+)\.phase="gameover",/g,
    replace: (m, s) => `${m}${emit('fail', `round:${s}.quizIndex+1,rounds:${s}.quizList.length,cleared:${s}.clearedCount,score:${s}.score,bestStreak:${s}.bestStreak`)},`,
  },
  {
    name: 'victory',
    find: /(\w+)\.phase="victory",/g,
    replace: (m, s) => `${m}${emit('victory', `rounds:${s}.quizList.length,correct:${s}.correctCount,score:Math.floor(${s}.score),bestStreak:${s}.bestStreak`)},`,
  },
];

/** Adds the HL_GAME hooks; throws (naming the missing anchor) when this is a different build of the game. */
export function hookGame(code) {
  if (code.includes('HL_GAME')) return { code, hooked: false };
  if (/\banswer\s*:\s*\d/.test(code)) throw new Error('게임 코드 안에 문제 정답(answer: 숫자)이 들어 있어요. 정답이 브라우저에 남지 않게 문제 목록을 별도 <script> 로 빼 주세요. docs/game-challenge.md');
  let out = code;
  for (const hook of HOOKS) {
    const count = [...out.matchAll(hook.find)].length;
    if (count !== 1) {
      throw new Error(`이 게임에서 '${hook.name}' 훅을 걸 자리를 찾지 못했어요(${count}곳). 게임 소스가 바뀌었다면 HL_GAME 호출을 소스에 직접 넣거나 HOOKS 를 고치세요. docs/game-challenge.md`);
    }
    out = out.replace(hook.find, hook.replace);
  }
  return { code: out, hooked: true };
}

/**
 * Splits a questions script (`window.X = { questions: [{ id, question, answer, explanation }] }`) into what the browser may see
 * (everything except `answer` and `explanation`) and the answer key the server keeps. Returns null when the script has no answers.
 */
export function splitQuestions(body) {
  const sandbox = { window: {} };
  try {
    vm.runInNewContext(body, sandbox, { timeout: 1000 });
  } catch {
    return null;
  }
  for (const [global, value] of Object.entries(sandbox.window)) {
    const list = value?.questions;
    if (!Array.isArray(list) || !list.some((q) => q && typeof q === 'object' && 'answer' in q)) continue;
    const ids = new Set();
    const key = [];
    const shown = list.map((q, i) => {
      // `level` (difficulty order) stays with the answers on the server; `source` is only a note for whoever reviews the questions
      const { answer, explanation, level, source, ...rest } = q;
      const id = rest.id ?? i + 1;
      if (!Number.isInteger(id) || id < 1 || ids.has(id)) throw new Error(`문제 ${i + 1}번의 id(${id})가 올바르지 않거나 겹쳐요.`);
      ids.add(id);
      if (!Number.isInteger(answer) || answer < 0) throw new Error(`문제 ${id}번의 answer 는 0 이상의 정수여야 해요.`);
      if (level !== undefined && (!Number.isInteger(level) || level < 1)) throw new Error(`문제 ${id}번의 level 은 1 이상의 정수여야 해요.`);
      key.push({ id, answer, explanation: String(explanation ?? ''), ...(level === undefined ? {} : { level }) });
      return { ...rest, id };
    });
    return { global, data: { ...value, questions: shown }, key };
  }
  return null;
}

/**
 * Puts the questions of an authoring file (`{ questions: [{ id, question, answer, explanation, level?, source? }] }`) into the game's questions
 * script, keeping the script's global name and its other fields. Used before packing, so the readable questions file and the answer key come from
 * one place (tools/game/questions/<challenge id>.json) and a re-pack never brings the old questions back.
 */
export function replaceQuestions(html, list) {
  if (!Array.isArray(list) || !list.length) throw new Error('문제 목록(questions)이 비어 있어요.');
  for (const block of scriptBlocks(html)) {
    const sandbox = { window: {} };
    try {
      vm.runInNewContext(block.body, sandbox, { timeout: 1000 });
    } catch {
      continue;
    }
    for (const [global, value] of Object.entries(sandbox.window)) {
      if (!Array.isArray(value?.questions)) continue;
      const body = `window.${global} = ${JSON.stringify({ ...value, questions: list }, null, 2)};\n`;
      return `${html.slice(0, block.start)}<script>\n${body}</script>${html.slice(block.stop)}`;
    }
  }
  throw new Error('게임에서 문제 목록(window.X = { questions: [...] })을 가진 <script> 를 찾지 못했어요.');
}

const QUESTIONS_HEADER = `/*
  문제 목록 — 화면에 보이는 부분(문제 글)만 있어요. 여기를 고치면 문제 글이 바뀌어요.
  정답(answer)과 해설(explanation)은 일부러 여기에 두지 않았어요. 누구나 볼 수 있는 파일에 있으면 정답이 새기 때문에,
  서버(API)에만 있어요 → api/src/game-keys/<챌린지 id>.json (문제 id 가 서로 짝이 맞아야 해요). 자세히: docs/game-challenge.md
*/
`;

/** The <script> blocks of an HTML document, in order. Only inline scripts are supported. */
export function scriptBlocks(html) {
  const blocks = [];
  let pos = 0;
  for (;;) {
    const start = html.indexOf('<script', pos);
    if (start < 0) return blocks;
    const open = html.indexOf('>', start);
    const end = html.indexOf('</script>', open);
    if (open < 0 || end < 0) throw new Error('닫히지 않은 <script> 가 있어요.');
    const tag = html.slice(start, open + 1);
    if (/\ssrc\s*=/i.test(tag)) throw new Error(`바깥 스크립트(${tag})는 지원하지 않아요. 단일 HTML 로 합쳐 주세요.`);
    blocks.push({ start, stop: end + '</script>'.length, body: html.slice(open + 1, end) });
    pos = end + '</script>'.length;
  }
}

const ASSETS_PREFIX = /^\s*window\.__EMBEDDED_ASSETS__\s*=/;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

/** `window.__EMBEDDED_ASSETS__={key: "data:<mime>;base64,…" | "<raw base64>"}` → [{ key, kind, mime?, bytes }]. */
export function parseAssets(body) {
  const json = body.replace(ASSETS_PREFIX, '').trim().replace(/;$/, '');
  const object = JSON.parse(json);
  return Object.entries(object).map(([key, value]) => {
    if (typeof value !== 'string') throw new Error(`자료 ${key} 가 문자열이 아니에요.`);
    if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error(`자료 이름이 파일 이름으로 쓰기에 안전하지 않아요: ${key}`);
    if (value.startsWith('data:')) {
      const comma = value.indexOf(',');
      const head = value.slice(5, comma);
      if (!head.endsWith(';base64')) throw new Error(`자료 ${key}: base64 데이터 URL 만 지원해요.`);
      return { key, kind: 'dataurl', mime: head.slice(0, -';base64'.length), bytes: Buffer.from(value.slice(comma + 1), 'base64') };
    }
    return { key, kind: 'raw', bytes: Buffer.from(value, 'base64') };
  });
}

/** Pure part of the pack: { index, code, extras, files: [{ name, bytes }], manifest, hooked } — no disk access. */
export function packGame(html, { chunkBytes = 768 * 1024 } = {}) {
  const blocks = scriptBlocks(html);
  const assetsBlock = blocks.find((b) => ASSETS_PREFIX.test(b.body));
  if (!assetsBlock) throw new Error('window.__EMBEDDED_ASSETS__ 를 찾지 못했어요. 자료가 인라인으로 들어 있지 않은 게임이에요.');
  const codeBlocks = blocks.filter((b) => b !== assetsBlock);
  if (!codeBlocks.length) throw new Error('게임 코드 <script> 를 찾지 못했어요.');

  // The biggest inline script is the game. Small scripts before it are data/config (e.g. the quiz questions): each becomes its own readable
  // file, loaded in the same place, so it can be edited without touching the 850 KB game file.
  const main = codeBlocks.reduce((a, b) => (b.body.length > a.body.length ? b : a));
  if (codeBlocks.some((b) => b !== main && b.start > main.start)) throw new Error('게임 코드 <script> 뒤에 또 다른 <script> 가 있어요. 지원하지 않아요.');
  const extras = [];
  const used = new Set();
  const replacements = new Map();
  let keys = null;
  let questionsRef = null;
  for (const block of codeBlocks.filter((b) => b !== main)) {
    const global = /window\.([A-Za-z_]\w*)\s*=/.exec(block.body)?.[1];
    let name = /window\.\w+\s*=\s*\{[\s\S]*?\bquestions["']?\s*:/.test(block.body) ? 'questions.js' : `${(global ?? `data-${extras.length + 1}`).toLowerCase().replaceAll('_', '-')}.js`;
    while (used.has(name)) name = `x-${name}`;
    used.add(name);
    const split = splitQuestions(block.body);
    if (split) {
      if (keys) throw new Error('정답이 들어 있는 문제 목록이 둘 이상이에요. 하나만 지원해요.');
      keys = split.key;
      questionsRef = `${split.global}.questions`;
      extras.push({ name, text: `${QUESTIONS_HEADER}window.${split.global} = ${JSON.stringify(split.data, null, 2)};\n` });
    } else {
      extras.push({ name, text: `${block.body.trim()}\n` });
    }
    replacements.set(block, `<script src="${name}"></script>`);
  }
  if (!keys) throw new Error('문제 목록(window.X = { questions: [{ id, question, answer, explanation }] })을 가진 <script> 를 찾지 못했어요. 서버가 정답을 판정하려면 문제 목록이 필요해요.');

  const hooked = hookGame(main.body.trim());
  let index = '';
  let at = 0;
  for (const b of blocks) {
    index += html.slice(at, b.start) + (replacements.get(b) ?? '');
    at = b.stop;
  }
  index += html.slice(at);
  if (!/<\/body>/i.test(index) || !/<\/head>/i.test(index)) throw new Error('</head> 또는 </body> 를 찾지 못했어요.');
  index = index.replace(/<\/head>/i, () => '  <link rel="stylesheet" href="hl-game.css" />\n</head>');
  index = index.replace(/<\/body>/i, () => '  <script src="hl-game.js"></script>\n</body>');

  const files = [];
  const manifest = { v: 2, questions: questionsRef, assets: {} };
  for (const asset of parseAssets(assetsBlock.body)) {
    const hash = sha(asset.bytes);
    const ext = asset.kind === 'dataurl' ? (MIME_EXT[asset.mime] ?? 'bin') : 'bin';
    const parts = [];
    if (asset.bytes.length <= chunkBytes) {
      parts.push(`${asset.key}.${hash}.${ext}`);
      files.push({ name: parts[0], bytes: asset.bytes });
    } else {
      for (let i = 0, n = 0; i < asset.bytes.length; i += chunkBytes, n++) {
        const name = `${asset.key}.${hash}.${n}.bin`;
        parts.push(name);
        files.push({ name, bytes: asset.bytes.subarray(i, i + chunkBytes) });
      }
    }
    manifest.assets[asset.key] = { kind: asset.kind, ...(asset.mime ? { mime: asset.mime } : {}), size: asset.bytes.length, parts };
  }
  return { index, code: hooked.code, extras, keys, hooked: hooked.hooked, files, manifest };
}

function main() {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const at = args.indexOf(flag);
    return at > -1 ? args[at + 1] : undefined;
  };
  const input = value('--in');
  const out = value('--out');
  const keysOut = value('--keys');
  const questionsFile = value('--questions');
  if (!input || !out || !keysOut) {
    console.error('사용법: node tools/game/pack-game.mjs --in <game.html> --out labs/<챌린지 id>/game --keys api/src/game-keys/<챌린지 id>.json [--questions tools/game/questions/<챌린지 id>.json] [--choices 4] [--chunk-kb 768]');
    console.error('  --keys: 정답 키(정답·해설)를 쓸 서버 전용 파일. 정답은 브라우저로 가는 파일(labs/…)에 남기지 않아요.');
    console.error('  --questions: 문제 원본 파일(정답·해설·난이도 level 포함). 주면 게임 안의 문제 목록 대신 이 파일을 써요.');
    process.exit(2);
  }
  const dest = resolve(out);
  if (basename(dest) !== 'game') {
    console.error('--out 폴더 이름은 game 이어야 해요(폴더를 통째로 지워요).');
    process.exit(2);
  }
  const chunkBytes = Number(value('--chunk-kb') ?? 768) * 1024;
  if (!(chunkBytes >= 64 * 1024 && chunkBytes <= 900 * 1024)) {
    console.error('--chunk-kb 는 64~900 사이여야 해요(파일 하나는 1 MB 이하).');
    process.exit(2);
  }
  const choices = Number(value('--choices') ?? 4);
  if (!Number.isInteger(choices) || choices < 2 || choices > 8) {
    console.error('--choices 는 2~8 사이 정수여야 해요(선택지 = 트랙 수).');
    process.exit(2);
  }

  let html = readFileSync(resolve(input), 'utf8');
  if (questionsFile) {
    const authored = JSON.parse(readFileSync(resolve(questionsFile), 'utf8'));
    html = replaceQuestions(html, Array.isArray(authored) ? authored : authored.questions);
  }
  const packed = packGame(html, { chunkBytes });
  const bad = packed.keys.find((q) => q.answer >= choices);
  if (bad) {
    console.error(`✖ 문제 ${bad.id}번의 answer(${bad.answer})가 선택지 수(${choices})를 넘어요.`);
    process.exit(1);
  }
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(join(dest, 'assets'), { recursive: true });
  mkdirSync(dirname(resolve(keysOut)), { recursive: true });
  writeFileSync(resolve(keysOut), `${JSON.stringify({ choices, questions: packed.keys }, null, 2)}\n`);
  writeFileSync(join(dest, 'index.html'), packed.index);
  writeFileSync(join(dest, 'game.js'), `${packed.code}\n`);
  for (const extra of packed.extras) writeFileSync(join(dest, extra.name), extra.text);
  copyFileSync(join(HERE, 'hl-game.js'), join(dest, 'hl-game.js'));
  copyFileSync(join(HERE, 'hl-game.css'), join(dest, 'hl-game.css'));
  for (const file of packed.files) writeFileSync(join(dest, 'assets', file.name), file.bytes);
  writeFileSync(join(dest, 'assets', 'manifest.json'), `${JSON.stringify(packed.manifest, null, 2)}\n`);

  const sizes = ['index.html', 'game.js', ...packed.extras.map((e) => e.name), 'hl-game.js', 'hl-game.css', ...packed.files.map((f) => join('assets', f.name))].map((name) => [name, statSync(join(dest, name)).size]);
  const total = sizes.reduce((sum, [, size]) => sum + size, 0);
  const biggest = sizes.reduce((a, b) => (b[1] > a[1] ? b : a));
  console.log(`✔ ${dest}`);
  console.log(`  파일 ${sizes.length + 1}개 · 합계 ${(total / 1024 / 1024).toFixed(2)} MB · 가장 큰 파일 ${biggest[0]} ${(biggest[1] / 1024).toFixed(0)} KB`);
  console.log(`  자료 ${Object.keys(packed.manifest.assets).length}개 · 데이터 파일 ${packed.extras.map((e) => e.name).join(', ') || '없음'} · 이벤트 훅 ${packed.hooked ? '추가함' : '이미 있어서 그대로 둠'}`);
  console.log(`  정답 키 ${packed.keys.length}문제 → ${resolve(keysOut)} (서버 전용: labs/ 에는 정답·해설이 없어요)`);
  if (biggest[1] > 1_000_000) {
    console.error(`✖ ${biggest[0]} 가 1 MB 를 넘어요. 게임 코드(game.js)가 크면 코드도 나눠야 해요.`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
