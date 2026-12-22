/*
 * Challenge 14 (ch-copilot-quiz-space), the arcade fighter quiz: the question bank (tools/game/space-quiz-bank.mjs) and what is generated from it, the shipped game folder
 * (labs/ch-copilot-quiz-space/game) and that no answer or explanation reaches the site. The server side is in api/test/game-space.test.ts.
 * Run: node --test tests/build/space-quiz.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = mkdtempSync(join(tmpdir(), 'hl-space-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
const { LIMITS, walkFiles } = await import('../../tools/build/lib.mjs');
const { buildSite } = await import('../../tools/build/build-site.mjs');
const { BANK, CHOICES, SOURCES, SCOPES, DEFINITIONS, DROPPED, ID_BASE } = await import('../../tools/game/space-quiz-bank.mjs');
const { FILES, ID, ROUNDS, render, strengthOf } = await import('../../tools/game/build-space-quiz.mjs');
const { STAMP_FILE, evidenceHash } = await import('../../tools/game/verify-space-sources.mjs');

const DIR = join(ROOT, 'labs', ID);
const GAME_DIR = join(DIR, 'game');
const key = JSON.parse(readFileSync(FILES.key, 'utf8'));
const NAMES = CHOICES.map((c) => c.name);

describe('문제 은행', () => {
  it('보기는 다섯 가지이고 이름이 정해진 순서예요', () => {
    assert.deepEqual(CHOICES.map((c) => c.name), ['Copilot', 'Code', 'Cowork', 'Autopilot', 'Copilot Studio']);
    for (const c of CHOICES) assert.ok(c.means.length > 15 && c.means.length < 80, `${c.name} 뜻풀이 길이`);
  });

  it('개념 문제만: 정답 하나에만 참인 것만 남겨서 15~30개, 이름마다 도전 한 번에 뽑는 수(2개) 이상, 도전마다 10개를 뽑을 수 있어요', () => {
    assert.ok(BANK.length >= 15 && BANK.length <= 30, `문제 ${BANK.length}개`);
    for (let choice = 0; choice < CHOICES.length; choice++) assert.ok(BANK.filter((item) => item.a === choice).length >= ROUNDS / CHOICES.length + 1, `${CHOICES[choice].name} 문제가 너무 적어요(도전마다 2개씩 뽑는데 같은 문제만 나와요)`);
    assert.ok(BANK.length > ROUNDS);
    assert.equal(ROUNDS, 10);
    assert.equal(new Set(BANK.map((item) => item.q)).size, BANK.length, '같은 문제 글이 없어요');
  });

  it('문제 id 만 봐서는 정답을 짐작할 수 없어요 (공개 파일에 id 가 보여요): 같은 정답이 연달아 없고, id % 5 가 정답을 정하지 않아요', () => {
    const answers = BANK.map((item) => item.a);
    for (let i = 1; i < answers.length; i++) assert.notEqual(answers[i], answers[i - 1], `id ${ID_BASE + i - 1}, ${ID_BASE + i} 의 정답이 같아요`);
    for (let choice = 0; choice < CHOICES.length; choice++) {
      const mods = new Set(answers.map((a, i) => (a === choice ? (ID_BASE + i) % 5 : null)).filter((m) => m !== null));
      assert.ok(mods.size > 1, `${CHOICES[choice].name} 의 id 가 한 나머지로 몰려 있어요`);
    }
  });

  it('새 id: 91부터 이어 붙여요 (옛 id 1~30 · 챌린지 13 의 31~60 · 챌린지 15 의 61~90 과 겹치지 않아요)', () => {
    assert.equal(ID_BASE, 91);
    assert.deepEqual(key.questions.map((q) => q.id), Array.from({ length: BANK.length }, (_, i) => ID_BASE + i));
    assert.ok(ID_BASE + BANK.length - 1 <= 120);
  });

  it('문제는 짧고 쉬운 개념 글(이름이 안 나와요), 해설은 쉬운 말 2~3줄(한 줄에 한 가지)이고 첫 줄이 정답 이름의 정의예요', () => {
    for (const [index, item] of BANK.entries()) {
      const where = `문제 ${ID_BASE + index}`;
      assert.ok(item.q.length >= 15 && item.q.length <= 70, `${where} 문제 길이 ${item.q.length}`);
      assert.doesNotMatch(item.q, /Copilot|Cowork|Autopilot|\bCode\b|Studio|코파일럿/i, `${where} 문제 글에 보기 이름이 나와요`);
      assert.doesNotMatch(item.q, /이번 챌린지|이 챌린지|싶어요|하려면|써야|쓸까/, `${where} 상황·제작자 시점 문구예요`);
      assert.match(item.q, /\?$/, `${where} 묻는 글로 끝나요`);
      const lines = item.e.split('\n');
      assert.ok(lines.length >= 2 && lines.length <= 3, `${where} 해설은 2~3줄이에요 (${lines.length}줄)`);
      for (const line of lines) assert.ok(line.length >= 10 && line.length <= 75, `${where} 해설 한 줄이 너무 짧거나 길어요: "${line}"`);
      assert.doesNotMatch(item.e, /https?:\/\//, `${where} 해설에 주소가 없어요 (근거 주소는 표에만)`);
      assert.ok(item.a >= 0 && item.a < CHOICES.length, `${where} 정답 범위`);
      // line 1 says what the right choice is (the explanation is shown after every answer, right or wrong): "<name> 은/는 …"
      assert.ok(lines[0].startsWith(`${NAMES[item.a]} 은 `) || lines[0].startsWith(`${NAMES[item.a]} 는 `), `${where} 해설 첫 줄이 정답 이름의 정의예요`);
    }
  });

  it('문제마다 근거가 있어요: 정답의 원문 인용, 그리고 다른 네 이름 모두에 대해 "아닌 이유" (인용 또는 문서에 없는 말)', () => {
    for (const name of NAMES) {
      assert.ok(DEFINITIONS[name] && SOURCES[DEFINITIONS[name].src], `${name} 정의`);
      assert.ok(SCOPES[name]?.length > 0 && SCOPES[name].every((page) => SOURCES[page]), `${name} 문서 범위`);
    }
    for (const [index, item] of BANK.entries()) {
      const where = `문제 ${ID_BASE + index}`;
      assert.ok(item.yes.length >= 1, `${where} 정답 근거`);
      for (const y of item.yes) assert.ok(SOURCES[y.src] && y.quote.length >= 12, `${where} 정답 근거 인용`);
      assert.deepEqual(Object.keys(item.no).sort(), NAMES.filter((_, i) => i !== item.a).sort(), `${where} 다른 네 이름 모두`);
      for (const [name, no] of Object.entries(item.no)) {
        assert.ok(no.why && no.why.length > 10, `${where} ${name} 이유`);
        const quoted = Boolean(no.src && no.quote);
        assert.ok(quoted || no.def === true || (no.absent ?? []).length > 0, `${where} ${name}: 인용 · 이름의 정의 · 문서에 없는 말 중 하나는 있어야 해요`);
        if (no.src) assert.ok(SOURCES[no.src] && no.quote, `${where} ${name} 인용`);
        assert.ok(['직접 "아니다"', '역할 정의가 다름', '지원 목록에 없음'].includes(strengthOf(no)), `${where} ${name} 근거 강도`);
      }
    }
    for (const [name, source] of Object.entries(SOURCES)) {
      assert.match(source.url, /^https:\/\/learn\.microsoft\.com\/en-us\//, `${name} 은 Microsoft Learn 주소예요`);
      assert.match(source.date, /^2026-/, `${name} 날짜`);
    }
    assert.ok(DROPPED.length >= 5);
  });

  it('근거 확인 도장: 근거(인용 · 문서에 없는 말)를 바꿨으면 node tools/game/verify-space-sources.mjs 로 Microsoft Learn 쪽을 다시 열어 확인해야 해요', () => {
    const stamp = JSON.parse(readFileSync(STAMP_FILE, 'utf8'));
    assert.equal(stamp.evidenceHash, evidenceHash(), '근거가 바뀌었는데 확인을 다시 안 했어요');
    assert.equal(stamp.questions, BANK.length);
    assert.equal(stamp.pages, Object.keys(SOURCES).length);
    assert.match(stamp.checkedAt, /^2026-/);
  });
});

describe('만들어지는 파일', () => {
  it('공개 questions.js · 서버 정답 키 · 문서 표가 문제 은행과 같아요 (node tools/game/build-space-quiz.mjs 로 다시 만들어요)', () => {
    const out = render();
    assert.equal(readFileSync(FILES.questions, 'utf8'), out.questionsJs);
    assert.equal(readFileSync(FILES.key, 'utf8'), out.keyJson);
    assert.equal(readFileSync(FILES.docs, 'utf8'), out.docsMd);
    const run = spawnSync(process.execPath, ['tools/game/build-space-quiz.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  });

  it('정답 키: 보기 5개, 한 도전 10문제, 틀려도 정답과 해설을 알려 주는 기본 설정(reveal · shuffleChoices 없음)', () => {
    assert.equal(key.choices, 5);
    assert.equal(key.rounds, 10);
    assert.equal('reveal' in key, false);
    assert.equal('shuffleChoices' in key, false);
    assert.equal(key.questions.length, BANK.length);
    assert.deepEqual(key.questions.map((q) => q.id), Array.from({ length: BANK.length }, (_, i) => ID_BASE + i));
  });

  it('공개 questions.js 에는 보기와 문제 글만 있어요 (정답 · 해설 없음)', () => {
    const sandbox = { window: {} };
    const text = readFileSync(join(GAME_DIR, 'questions.js'), 'utf8');
    vm.runInNewContext(text, sandbox);
    const data = JSON.parse(JSON.stringify(sandbox.window.SPACE_DATA));
    assert.deepEqual(Object.keys(data).sort(), ['choices', 'questions']);
    for (const q of data.questions) assert.deepEqual(Object.keys(q).sort(), ['id', 'question'], `문제 ${q.id}`);
    for (const c of data.choices) assert.deepEqual(Object.keys(c).sort(), ['means', 'name']);
    assert.deepEqual(data.questions.map((q) => q.id), key.questions.map((q) => q.id));
    assert.doesNotMatch(text, /\banswer\b\s*:|"answer"|"explanation"/);
  });
});

describe('배포되는 게임 폴더 (labs/ch-copilot-quiz-space/game)', () => {
  const files = walkFiles(GAME_DIR);

  it('lab.json 검증 통과, 파일마다 1,000,000바이트 이하(번들 분할 필요 없음), 표지는 1280×720', () => {
    const run = spawnSync(process.execPath, ['tools/build/validate-lab.mjs', ID], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const sizes = files.map((rel) => statSync(join(GAME_DIR, rel)).size);
    assert.ok(Math.max(...sizes) <= LIMITS.gameFileMaxBytes, `가장 큰 파일 ${Math.max(...sizes)} 바이트`);
    const cover = readFileSync(join(DIR, 'shots', 'cover.png'));
    assert.ok(cover.length <= LIMITS.gameFileMaxBytes);
    assert.deepEqual([cover.readUInt32BE(16), cover.readUInt32BE(20)], [1280, 720]);
  });

  it('게임 파일은 로컬 스크립트뿐이에요(CDN · three.js · 이미지 · 소리 파일 없음): 외부 주소 · 따로 요청 · 이미지/소리/모델 파일 이름이 없고, 모두 문법이 맞아요', () => {
    assert.deepEqual([...files].sort(), ['audio.js', 'bridge.js', 'game.js', 'index.html', 'questions.js', 'space.css', 'sprites.js']);
    for (const rel of files) {
      const text = readFileSync(join(GAME_DIR, rel), 'utf8');
      assert.doesNotMatch(text, /https?:\/\//, `${rel} 에 외부 주소가 있어요`);
      assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|\bimport\(|importScripts|new Worker\(|sendBeacon|new Image\(|new Audio\(/, `${rel} 이 파일을 따로 요청해요`);
      assert.doesNotMatch(text, /\.(mp3|wav|ogg|m4a|png|jpe?g|gif|webp|glb|gltf|hdr)\b/i, `${rel} 이 이미지·소리·모델 파일을 불러와요`);
      assert.doesNotMatch(text, /three\.js|THREE\.|WebGL|webgl/, `${rel} 에 three.js · WebGL 이 남아 있어요`);
    }
    const index = readFileSync(join(GAME_DIR, 'index.html'), 'utf8');
    assert.doesNotMatch(index, /(href|src)="(\/|https?:)/);
    assert.match(index, /<link rel="stylesheet" href="\.\.\/\.\.\/\.\.\/assets\/css\/tokens\.css" \/>/);
    // the scripts load in this order: data, bridge, pictures, sound, game
    const order = [...index.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(order, ['questions.js', 'bridge.js', 'sprites.js', 'audio.js', 'game.js']);
    assert.match(index, /<canvas id="screen"/);
    for (const id of ['quiz-card', 'quiz-streak', 'quiz-time', 'btn-start', 'btn-retry', 'btn-play-again', 'overlay-gameover', 'gameover-best', 'victory-best', 'victory-review', 'btn-bomb', 'btn-mute', 'btn-pause']) assert.ok(index.includes(`id="${id}"`), `#${id}`);
    for (const rel of ['bridge.js', 'sprites.js', 'audio.js', 'game.js']) assert.doesNotThrow(() => new vm.Script(readFileSync(join(GAME_DIR, rel), 'utf8')), `${rel} 문법`);
  });

  it('게임 코드: 챌린지 페이지와 같은 v2 메시지(ready · start · round · judge · pass · fail · victory)를 내보내고, 소리는 첫 입력 뒤에만 · 음소거 · 모션 줄이기 · 자동 품질 조절 · 정답은 없고 PC 조작(키보드 · 마우스)', () => {
    const main = readFileSync(join(GAME_DIR, 'game.js'), 'utf8');
    const sound = readFileSync(join(GAME_DIR, 'audio.js'), 'utf8');
    const art = readFileSync(join(GAME_DIR, 'sprites.js'), 'utf8');
    for (const type of ['ready', 'start', 'round', 'pass', 'fail', 'victory']) assert.ok(main.includes(`hl.emit('${type}'`), `${type} 이벤트`);
    assert.ok(main.includes('hl.judge('), '서버 판정 요청');
    assert.match(main, /timeout: true/, '시간이 다 되면 lane 없이 timeout 으로 판정을 요청해요');
    assert.match(main, /hl\.emit\('round', \{ round: state\.round, qid: item\.qid \}\)/, '카운트다운이 시작될 때 round 메시지');
    assert.ok(main.includes("window.addEventListener('pointerdown', () => sound.unlock(), true)") && main.includes("window.addEventListener('keydown', () => sound.unlock(), true)"), '소리는 첫 입력 뒤에');
    assert.match(sound, /if \(isMuted\(\)\) return/);
    assert.match(sound, /document\.hidden/, '숨겨진 탭에서는 소리가 안 나요');
    assert.match(main, /prefers-reduced-motion: reduce/);
    assert.match(main, /quality \+= 1/, '프레임이 낮으면 품질을 낮춰요');
    assert.match(main, /Math\.min\(window\.devicePixelRatio \|\| 1, 2\)/, '화면 배율 상한');
    assert.match(main, /imageSmoothingEnabled = false/, '도트가 뭉개지지 않게');
    assert.match(main, /ArrowLeft/);
    assert.match(main, /KeyA/);
    assert.match(main, /pointermove/);
    assert.doesNotMatch(main, /touchstart|touchmove|touchend/, 'PC 전용: 터치 이벤트 코드가 없어요');
    assert.doesNotMatch(main + art, /\banswer\s*:\s*\d/, '게임 코드에는 정답이 없어요');
    // the shipped pictures are code (no copied sprites): the fighter, the planes, the bomber, the heal packs and the font are drawn from rectangles
    for (const name of ['playerFrame', 'pinkFrame', 'bomber', 'meteor', 'pack', 'explosionFrames', 'seaPicture', 'GLYPHS']) assert.ok(art.includes(name), `sprites.js 의 ${name}`);
    // the arcade rules: a 240x320 screen, 5 s of battle, 12 s per question as in lab.json
    assert.match(art, /const W = 240;\s*const H = 320;/);
    assert.match(main, /battleSeconds: 5,/);
    const lab = JSON.parse(readFileSync(join(DIR, 'lab.json'), 'utf8'));
    assert.equal(lab.game.maxSecondsPerRound, 12);
    assert.ok(main.includes(`maxSeconds: ${lab.game.maxSecondsPerRound},`), '게임의 제한 시간 = lab.json game.maxSecondsPerRound');
    assert.ok(lab.game.tip.includes(`${lab.game.maxSecondsPerRound}초`), '조작 안내에 제한 시간이 있어요');
    const css = readFileSync(join(GAME_DIR, 'space.css'), 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /image-rendering: pixelated/);
    // no other challenge is assumed (this game may be the only one a customer plays)
    for (const rel of ['index.html', 'game.js']) assert.doesNotMatch(readFileSync(join(GAME_DIR, rel), 'utf8'), /챌린지 \d+[~-]\d+|챌린지 1~11|다른 챌린지를 먼저/, `${rel} 이 다른 챌린지를 전제로 해요`);
  });

  it('정답 해설은 사이트로 가는 어떤 파일에도 없어요: labs 전체와 빌드 산출물, 그리고 서버 키는 사이트에 안 가요', () => {
    const built = buildSite({ out: join(TMP, 'site') });
    assert.ok(built.labs.includes(ID));
    let scanned = 0;
    for (const { dir, rels } of [
      { dir: join(ROOT, 'labs'), rels: walkFiles(join(ROOT, 'labs')) },
      { dir: built.dest, rels: walkFiles(built.dest) },
    ]) {
      for (const rel of rels) {
        if (/\.(png|jpe?g|webp|bin|woff2?|ico|gif)$/i.test(rel)) continue;
        const text = readFileSync(join(dir, rel), 'utf8');
        scanned++;
        for (const q of key.questions) assert.ok(!text.includes(q.explanation), `${rel} 에 문제 ${q.id} 해설이 있어요`);
      }
    }
    assert.ok(scanned > 100);
    assert.equal(walkFiles(built.dest).some((rel) => rel.startsWith('api/') || rel.includes('game-keys') || rel.includes('space-quiz-bank')), false);
    for (const rel of files) assert.ok(readFileSync(join(built.dest, 'labs', ID, 'game', rel)).equals(readFileSync(join(GAME_DIR, rel))), `${rel} 이(가) 산출물에 같게 복사돼요`);
    assert.ok(readFileSync(join(built.dest, 'assets', 'css', 'tokens.css')).length > 0, '게임이 쓰는 토큰 CSS 가 산출물에 있어요');
  });

  it('허브 매니페스트: 챌린지 14, 150점, 10 라운드, 라운드당 3초, 조작 안내 문구', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const entry = index.labs.find((lab) => lab.id === ID);
    assert.equal(entry.order, 15);
    assert.equal(entry.points, 150);
    assert.equal(entry.totals.actions, 10);
    assert.equal(entry.status, 'published');
    assert.deepEqual({ ...entry.game, tip: undefined }, { entry: 'game/index.html', rounds: 10, minSecondsPerRound: 3, maxSecondsPerRound: 12, tip: undefined });
    assert.match(entry.game.tip, /방향키/);
    assert.equal(entry.thumbnail, `labs/${ID}/shots/cover.png`);
  });
});
