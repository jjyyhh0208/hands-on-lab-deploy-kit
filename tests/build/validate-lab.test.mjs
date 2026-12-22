/*
 * Lab validator contract tests: challenge rules (kind/points/estMinutes/…), scroll regions and the manifest fields.
 * Run: node --test tests/build/validate-lab.test.mjs
 * Fixtures: tests/fixtures/labs-ext/{ch-ok,e2e-scroll} (regenerate PNGs with tests/fixtures/make-ext-shots.mjs).
 * Bad cases are mutated copies of those fixtures in the OS temp dir; the validator only reads PNG headers,
 * so size/budget cases use header-only "fake" PNGs.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = join(ROOT, 'tests', 'fixtures', 'labs-ext');
const TMP = mkdtempSync(join(tmpdir(), 'hl-validate-'));
process.env.HL_LABS_DIR = TMP;
const { validateLab, LIMITS } = await import('../../tools/build/lib.mjs');

after(() => rmSync(TMP, { recursive: true, force: true }));

/** A PNG whose IHDR says w×h (optionally padded to a given size); the validator reads only the header. */
function fakePng(w, h, padBytes = 0) {
  const buf = Buffer.alloc(33 + padBytes);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
}

let counter = 0;
/** Validates a mutated copy of a fixture lab; `shots` overrides files in its shots/ folder. */
function check(base, mutate = () => {}, shots = {}, id = `${base === 'ch-ok' ? 'ch-' : ''}case-${++counter}`) {
  const lab = JSON.parse(readFileSync(join(FIXTURES, base, 'lab.json'), 'utf8'));
  lab.id = id;
  mutate(lab);
  const dir = join(TMP, id);
  cpSync(join(FIXTURES, base, 'shots'), join(dir, 'shots'), { recursive: true });
  for (const [name, buf] of Object.entries(shots)) writeFileSync(join(dir, 'shots', name), buf);
  writeFileSync(join(dir, 'lab.json'), JSON.stringify(lab));
  const { errors, warnings } = validateLab(id);
  return { errors: errors.join('\n'), warnings: warnings.join('\n') };
}

const actionOf = (lab, id) => lab.sections.flatMap((s) => s.steps).flatMap((t) => t.actions).find((a) => a.id === id);
const SCROLL_ACTIONS = ['scroll-end', 'press-end', 'press-blue', 'scroll-top'];

describe('챌린지 규칙', () => {
  it('ch-ok 는 오류도 경고도 없어요', () => {
    const r = check('ch-ok');
    assert.equal(r.errors, '');
    assert.equal(r.warnings, '');
  });

  it('kind=challenge 인데 points 가 없으면 거부', () => {
    assert.match(check('ch-ok', (lab) => delete lab.points).errors, /required property 'points'/);
  });

  it('points 는 1~1000 정수', () => {
    for (const points of [0, 1001, 10.5]) assert.match(check('ch-ok', (lab) => (lab.points = points)).errors, /schema \/points/);
  });

  it('points/estMinutes 는 일반 랩(kind 생략)에서 쓸 수 없어요', () => {
    assert.match(check('e2e-scroll', (lab) => (lab.points = 10)).errors, /쓸 수 없는/);
    assert.match(check('e2e-scroll', (lab) => (lab.estMinutes = 10)).errors, /쓸 수 없는/);
    assert.equal(check('e2e-scroll', (lab) => (lab.kind = 'lab')).errors, '');
  });

  it('섹션은 정확히 1개', () => {
    const r = check('ch-ok', (lab) => {
      const second = structuredClone(lab.sections[0]);
      second.id = '1-2';
      second.steps = second.steps.map((step) => ({ ...step, id: `${step.id}b`, actions: step.actions.map((a) => ({ ...a, id: `${a.id}-b` })) }));
      lab.sections.push(second);
    });
    assert.match(r.errors, /섹션이 정확히 1개/);
  });

  it('섹션 estMinutes 는 5~30 (권장 5~15 밖이면 경고)', () => {
    const only = (minutes) => (lab) => {
      delete lab.estMinutes;
      lab.sections[0].estMinutes = minutes;
    };
    assert.match(check('ch-ok', only(4)).errors, /5~30/);
    assert.match(check('ch-ok', only(31)).errors, /5~30/);
    const ok = check('ch-ok', only(20));
    assert.equal(ok.errors, '');
    assert.match(ok.warnings, /5~15분/);
    assert.match(check('ch-ok', (lab) => (lab.estMinutes = 12)).errors, /같아야 해요/);
    assert.match(check('ch-ok', (lab) => (lab.estMinutes = 31)).errors, /schema \/estMinutes/);
  });

  it('lab.estMinutes 는 생략할 수 있어요', () => {
    assert.equal(check('ch-ok', (lab) => delete lab.estMinutes).errors, '');
  });

  it('order/tags/summary 한도', () => {
    assert.match(check('ch-ok', (lab) => (lab.tags = ['a', 'b', 'c', 'd', 'e', 'f'])).errors, /schema \/tags/);
    assert.match(check('ch-ok', (lab) => (lab.tags = ['x'.repeat(21)])).errors, /schema \/tags\/0/);
    assert.match(check('ch-ok', (lab) => (lab.summary = 'x'.repeat(141))).errors, /schema \/summary/);
    assert.match(check('ch-ok', (lab) => (lab.order = -1)).errors, /schema \/order/);
  });

  it('prerequisites 는 받아들이되 경고, 자기 참조는 거부', () => {
    const ok = check('ch-ok', (lab) => (lab.prerequisites = ['ch-other']));
    assert.equal(ok.errors, '');
    assert.match(ok.warnings, /prerequisites 는 아직 강제되지 않아요/);
    assert.match(check('ch-ok', (lab) => (lab.prerequisites = [lab.id])).errors, /자기 자신/);
  });

  it('challenge id 가 ch- 로 시작하지 않으면 경고만', () => {
    const r = check('ch-ok', () => {}, {}, 'quiz-one');
    assert.equal(r.errors, '');
    assert.match(r.warnings, /"ch-" 로 시작/);
  });

  it('category 는 챌린지에 꼭 있어야 하고, 허용된 구간 id 여야 해요', () => {
    for (const id of ['copilot-cowork', 'code-runtime', 'studio-agent365', 'quiz']) assert.equal(check('ch-ok', (lab) => (lab.category = id)).errors, '', id);
    assert.match(check('ch-ok', (lab) => delete lab.category).errors, /category 가 필요해요/);
    assert.match(check('ch-ok', (lab) => (lab.category = 'something-new')).errors, /category "something-new" 는 알 수 없는 값/);
    assert.match(check('ch-ok', (lab) => (lab.category = 'other')).errors, /알 수 없는 값/); // "기타" is only where the screens file a challenge without a category
    assert.match(check('ch-ok', (lab) => (lab.category = 'Quiz')).errors, /schema \/category/);
    assert.match(check('ch-ok', (lab) => (lab.category = 3)).errors, /schema \/category/);
  });

  it('일반 랩(kind 생략)은 category 가 없어도 되고, 쓸 수도 없어요', () => {
    assert.equal(check('e2e-scroll').errors, '');
    assert.match(check('e2e-scroll', (lab) => (lab.category = 'quiz')).errors, /쓸 수 없는/);
  });
});

describe('스크롤 캡처 규칙', () => {
  it('e2e-scroll 은 오류도 경고도 없어요', () => {
    const r = check('e2e-scroll');
    assert.equal(r.errors, '');
    assert.equal(r.warnings, '');
  });

  it('scroll.img 가 없으면 거부, PNG 가 아니어도 거부', () => {
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').scroll.img = 'shots/nope.png')).errors, /이미지가 없어요/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').scroll.img = 'shots/feed-2400.jpg')).errors, /pattern/);
  });

  it('이미지 너비 ≠ box 너비, 높이 ≠ contentHeight 는 거부', () => {
    assert.match(check('e2e-scroll', () => {}, { 'feed-2400.png': fakePng(799, 2400) }).errors, /너비 799/);
    assert.match(check('e2e-scroll', () => {}, { 'feed-2400.png': fakePng(800, 2399) }).errors, /높이 2399/);
  });

  it('scroll.box 가 viewport 밖이거나 너무 작으면 거부', () => {
    const setBox = (box) => (lab) => SCROLL_ACTIONS.forEach((id) => (actionOf(lab, id).scroll.box = box));
    assert.match(check('e2e-scroll', setBox([800, 120, 800, 480])).errors, /viewport 1280x720 밖/);
    assert.match(check('e2e-scroll', setBox([240, 120, 40, 480])).errors, /64px 이상/);
  });

  it('contentHeight 는 창 높이 이상, 최대 6000', () => {
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').scroll.contentHeight = 400)).errors, /창 높이 480 이상/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').scroll.contentHeight = LIMITS.scrollMaxContentHeight + 1)).errors, /contentHeight/);
  });

  it('이미지 픽셀 수 상한(12 MP)', () => {
    const r = check(
      'e2e-scroll',
      (lab) => {
        lab.viewport = { w: 2560, h: 1440 };
        for (const id of SCROLL_ACTIONS) Object.assign(actionOf(lab, id).scroll, { box: [0, 0, 2560, 600], contentHeight: 5000 });
      },
      { 'base-a.png': fakePng(2560, 1440), 'base-b.png': fakePng(2560, 1440), 'feed-2400.png': fakePng(2560, 5000) },
    );
    assert.match(r.errors, /픽셀 수 2560x5000/);
  });

  it('startAt 은 contentHeight − box.h 이하', () => {
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-top').scroll.startAt = 1921)).errors, /startAt: 1921/);
    assert.equal(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-top').scroll.startAt = 1920)).errors, '');
  });

  it('click 의 box 는 콘텐츠 좌표 — 콘텐츠 밖이면 거부', () => {
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'press-end').box = [700, 2250, 200, 60])).errors, /스크롤 콘텐츠\(800x2400\) 밖/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'press-blue').box = [40, 2350, 720, 100])).errors, /스크롤 콘텐츠/);
    // viewport 좌표로 착각한 값(x 1040 > 콘텐츠 너비 800)도 걸러져요
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'press-blue').box = [1040, 90, 160, 52])).errors, /스크롤 콘텐츠/);
  });

  it('scroll 액션: reveal 은 콘텐츠 안, 창보다 작고, 시작 위치에서는 안 보여야 해요', () => {
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').reveal = [120, 2300, 680, 120])).errors, /reveal.*밖/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').reveal = [0, 1000, 800, 500])).errors, /창 높이 480 보다 커서/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').reveal = [120, 200, 680, 100])).errors, /이미 다 보여요/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-top').scroll.startAt = 0)).errors, /이미 다 보여요/);
  });

  it('tolerancePx 로 살짝 잘린 reveal 도 "이미 보임"으로 판단', () => {
    const withTolerance = (tolerancePx) => (lab) => {
      const a = actionOf(lab, 'scroll-end');
      a.reveal = [120, 420, 680, 100];
      if (tolerancePx) a.tolerancePx = tolerancePx;
    };
    assert.equal(check('e2e-scroll', withTolerance(0)).errors, '');
    assert.match(check('e2e-scroll', withTolerance(64)).errors, /이미 다 보여요/);
  });

  it('kind scroll 은 scroll+reveal 필수, box 금지', () => {
    assert.match(check('e2e-scroll', (lab) => delete actionOf(lab, 'scroll-end').reveal).errors, /required property 'reveal'/);
    assert.match(check('e2e-scroll', (lab) => delete actionOf(lab, 'scroll-end').scroll).errors, /required property 'scroll'/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'scroll-end').box = [0, 0, 10, 10])).errors, /쓸 수 없는/);
  });

  it('scroll 은 click/scroll 에서만, reveal/tolerancePx 는 scroll 에서만', () => {
    const inputWithScroll = check('ch-ok', (lab) => (actionOf(lab, 'type').scroll = { box: [240, 120, 800, 480], img: 'shots/feed-2400.png', contentHeight: 2400 }));
    assert.match(inputWithScroll.errors, /쓸 수 없는/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'finish').reveal = [0, 0, 10, 10])).errors, /쓸 수 없는/);
    assert.match(check('e2e-scroll', (lab) => (actionOf(lab, 'press-end').tolerancePx = 4)).errors, /쓸 수 없는/);
  });

  it('이미지 합계: 40 MB 경고, 60 MB 거부', () => {
    const MB = 1024 * 1024;
    const warn = check('e2e-scroll', () => {}, { 'feed-2400.png': fakePng(800, 2400, 41 * MB) });
    assert.equal(warn.errors, '');
    assert.match(warn.warnings, /가까워요/);
    assert.match(check('e2e-scroll', () => {}, { 'feed-2400.png': fakePng(800, 2400, 61 * MB) }).errors, /상한 60\.0 MB/);
  });
});

describe('매니페스트', () => {
  const run = (env, ...args) => spawnSync(process.execPath, [join(ROOT, 'tools', 'build', 'build-manifest.mjs'), ...args], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });
  const entries = Object.fromEntries(JSON.parse(readFileSync(join(FIXTURES, 'index.json'), 'utf8')).labs.map((l) => [l.id, l]));

  it('labs/index.json 과 labs-ext/index.json 이 최신이에요', () => {
    for (const dir of [join(ROOT, 'labs'), FIXTURES]) {
      const r = run({ HL_LABS_DIR: dir }, '--check');
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
  });

  it('challenge 항목은 kind/points/estMinutes/order/category/tags/summary 를 담아요', () => {
    const { kind, points, estMinutes, order, category, tags, summary, totals } = entries['ch-ok'];
    assert.deepEqual({ kind, points, estMinutes, order, category, tags, summary }, { kind: 'challenge', points: 50, estMinutes: 10, order: 1, category: 'copilot-cowork', tags: ['copilot', '입문'], summary: '버튼을 누르고, 문장을 입력하고, 긴 화면을 끝까지 내려 봐요.' });
    assert.deepEqual(totals, { sections: 1, steps: 4, actions: 5, estMinutes: 10 });
  });

  it('선언하지 않은 랩에는 새 필드가 생기지 않고, scroll 액션도 1개로 세요', () => {
    const lab = entries['e2e-scroll'];
    for (const key of ['kind', 'points', 'estMinutes', 'order', 'category', 'tags', 'summary']) assert.equal(key in lab, false, key);
    assert.equal(lab.totals.actions, 5);
    assert.deepEqual(lab.sections[0].steps.map((s) => s.actions), [2, 1, 1, 1]);
  });
});
