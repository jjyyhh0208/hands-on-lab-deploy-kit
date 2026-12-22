/*
 * Exam challenge (docs/exam-challenge.md): the shape of the shipped lab, the public question bank, the Korean serif font subset and — above all —
 * that no answer and no explanation reaches anything that is published (labs/ and the built site). The key lives in api/src/game-keys only.
 * Run: node --test tests/build/exam-challenge.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = mkdtempSync(join(tmpdir(), 'hl-exam-'));
const { LIMITS, walkFiles } = await import('../../tools/build/lib.mjs');
const { buildSite } = await import('../../tools/build/build-site.mjs');

after(() => rmSync(TMP, { recursive: true, force: true }));

const ID = 'ch-copilot-exam';
const DIR = join(ROOT, 'labs', ID);
const read = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));
const key = read(ROOT, 'api', 'src', 'game-keys', `${ID}.json`);
const bank = read(DIR, 'exam', 'questions.json');
const lab = read(DIR, 'lab.json');
const bankQuestions = bank.bundles.flatMap((b) => b.questions);

describe('코파일럿 수능: 챌린지 메타와 문제 은행', () => {
  it('lab.json: 마지막(17번) 시험 챌린지, 150점, 10문항, quiz 구간', () => {
    assert.equal(lab.id, ID);
    assert.equal(lab.kind, 'challenge');
    assert.equal(lab.order, 17);
    assert.equal(lab.points, 150);
    assert.equal(lab.category, 'quiz');
    assert.deepEqual({ kind: lab.game.kind, rounds: lab.game.rounds }, { kind: 'exam', rounds: 10 });
    assert.equal('entry' in lab.game, false, '시험에는 게임 폴더가 없어요');
    assert.equal(lab.sections.flatMap((s) => s.steps).length, 10);
  });

  it('허브 매니페스트에 시험으로 들어 있어요', () => {
    const entry = read(ROOT, 'labs', 'index.json').labs.find((l) => l.id === ID);
    assert.equal(entry.game.kind, 'exam');
    assert.equal(entry.totals.actions, 10);
    assert.equal(entry.points, 150);
    assert.equal(entry.order, 17);
  });

  it('문제 은행: 20문항, 8개 묶음, 공개 글에는 화면에 보이는 키만 있어요 (정답·해설 없음)', () => {
    assert.equal(bankQuestions.length, 20);
    assert.deepEqual(bank.bundles.map((b) => b.questions.length), [4, 3, 3, 3, 3, 2, 1, 1]);
    assert.deepEqual(bankQuestions.map((q) => q.id), Array.from({ length: 20 }, (_, i) => i + 1));
    for (const q of bankQuestions) {
      for (const k of Object.keys(q)) assert.ok(['id', 'stem', 'choices', 'box', 'table', 'grid'].includes(k), `문항 ${q.id}: 공개 글에 ${k} 가 있어요`);
      if (q.choices) assert.equal(q.choices.length, 5, `문항 ${q.id}: 보기는 ①～⑤ 다섯 개`);
      else assert.equal(q.id, 12, `문항 ${q.id}: 보기가 표(table)인 문항은 12번뿐이에요`);
    }
  });

  it('서버 키와 공개 은행은 같은 묶음·문항을 가리켜요 (정답은 0~4)', () => {
    assert.equal(key.choices, 5);
    assert.deepEqual(key.questions.map((q) => q.id), bankQuestions.map((q) => q.id));
    assert.deepEqual(key.bundles.map((b) => ({ id: b.id, questions: b.questions })), bank.bundles.map((b) => ({ id: b.id, questions: b.questions.map((q) => q.id) })));
    for (const q of key.questions) {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 5, `문항 ${q.id} 정답 범위`);
      assert.ok(q.explanation.length > 20, `문항 ${q.id} 해설`);
      assert.deepEqual(Object.keys(q).sort(), ['answer', 'explanation', 'id']);
    }
  });
});

describe('코파일럿 수능: 글꼴', () => {
  it('글꼴 파일은 1MB 아래이고 라이선스(OFL)가 같이 있어요', () => {
    for (const rel of ['noto-serif-kr/NotoSerifKR-400.woff2', 'noto-serif-kr/NotoSerifKR-700.woff2', 'noto-sans-kr/NotoSansKR-700.woff2']) {
      assert.ok(statSync(join(ROOT, 'assets', 'fonts', rel)).size < LIMITS.gameFileMaxBytes, rel);
    }
    for (const dir of ['noto-serif-kr', 'noto-sans-kr']) assert.match(readFileSync(join(ROOT, 'assets', 'fonts', dir, 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/i);
  });
});

describe('코파일럿 수능: 정답·해설 누출 검사', () => {
  it('정답표와 해설 문장은 labs 와 빌드 산출물 어디에도 없어요', () => {
    const built = buildSite({ out: join(TMP, 'site') });
    assert.ok(built.labs.includes(ID));
    const roots = [{ dir: join(ROOT, 'labs'), rels: walkFiles(join(ROOT, 'labs')) }, { dir: built.dest, rels: walkFiles(built.dest) }];
    const answerRow = key.questions.map((q) => q.answer).join(',');
    let scanned = 0;
    for (const { dir, rels } of roots) {
      for (const rel of rels) {
        if (/\.(png|jpe?g|webp|bin|woff2?|ico|gif)$/i.test(rel)) continue;
        const text = readFileSync(join(dir, rel), 'utf8');
        scanned++;
        for (const q of key.questions) assert.ok(!text.includes(q.explanation), `${rel} 에 문항 ${q.id} 해설이 있어요`);
        assert.ok(!text.includes(answerRow), `${rel} 에 정답표가 있어요`);
      }
    }
    assert.ok(scanned > 100, `파일 ${scanned}개를 검사했어요`);
    assert.equal(walkFiles(built.dest).some((rel) => rel.startsWith('api/') || rel.includes('game-keys')), false);
  });

  it('플레이어 코드에도 정답·해설 문구가 없어요 (서버 응답으로만 받아요)', () => {
    const files = ['assets/player/exam-paper.js', 'assets/player/exam-session.js', 'assets/player/exam.css'];
    for (const rel of files) {
      const text = readFileSync(join(ROOT, rel), 'utf8');
      for (const q of key.questions) assert.ok(!text.includes(q.explanation), `${rel} 에 문항 ${q.id} 해설이 있어요`);
    }
  });
});
