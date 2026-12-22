/*
 * labs/index.json is the single source for (1) the portal, (2) the server's frozen class structure and (3) the mock API.
 * It must agree with what the player derives from lab.json. Checked for every published lab, _example and the fixtures.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { buildModel, validateLab as validateForPlayer } from '../../assets/player/model.js';
import { FIXTURE_LABS, FIXTURE_LAB_IDS, ROOT, mergedManifest } from './lib/site.mjs';
import { loadLabFile } from './lib/ui.mjs';

const run = (script, env = {}, ...args) => spawnSync(process.execPath, [join(ROOT, 'tools', 'build', script), ...args], { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8' });

/** A game challenge has no screens for the click-through player to count (it opens as a game): the same counts, straight from its lab.json. */
function gameModel(lab) {
  const sections = lab.sections.map((s) => {
    const steps = s.steps.map((t) => ({ id: t.id, total: t.actions.length }));
    return { id: s.id, steps, total: steps.reduce((n, t) => n + t.total, 0) };
  });
  return { sections, steps: sections.flatMap((s) => s.steps), total: sections.reduce((n, s) => n + s.total, 0) };
}

describe('매니페스트 ↔ 플레이어 계산', () => {
  const labs = mergedManifest().labs;

  it('_example 과 합성 랩이 포함돼 있어요', () => {
    assert.ok(labs.some((lab) => lab.id === '_example'));
    assert.ok(labs.some((lab) => lab.id === 'e2e-multi'));
  });

  for (const entry of labs) {
    it(`${entry.id}: 섹션/스텝/액션 수와 id 순서가 플레이어와 같아요`, () => {
      const lab = loadLabFile(entry.id);
      const model = lab.game ? gameModel(lab) : buildModel(lab);
      assert.equal(entry.version, lab.version);
      assert.deepEqual(
        entry.sections.map((s) => [s.id, s.stepCount, s.actionCount, s.steps.map((t) => [t.id, t.actions])]),
        model.sections.map((s) => [s.id, s.steps.length, s.total, s.steps.map((t) => [t.id, t.total])]),
      );
      assert.deepEqual(entry.totals, {
        sections: model.sections.length,
        steps: model.steps.length,
        actions: model.total,
        estMinutes: lab.sections.reduce((n, s) => n + s.estMinutes, 0),
      });
      assert.ok(existsSync(join(FIXTURE_LAB_IDS.includes(entry.id) ? FIXTURE_LABS : join(ROOT, 'labs'), entry.id, entry.thumbnail.replace(`labs/${entry.id}/`, ''))), '썸네일 파일이 있어요');
    });
  }

  it('npm run validate / validate:manifest 가 사이트 랩과 합성 랩 모두 통과해요', () => {
    for (const env of [{}, { HL_LABS_DIR: 'tests/fixtures/labs' }]) {
      const validate = run('validate-lab.mjs', env);
      assert.equal(validate.status, 0, validate.stdout + validate.stderr);
      const manifest = run('build-manifest.mjs', env, '--check');
      assert.equal(manifest.status, 0, manifest.stdout + manifest.stderr);
    }
  });

  it('사이트의 labs/index.json 에는 합성(테스트) 랩이 섞여 있지 않아요', () => {
    const published = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8')).labs.map((lab) => lab.id);
    for (const id of FIXTURE_LAB_IDS) assert.ok(!published.includes(id), id);
  });
});

/* section.intro and the compare/cards/flow blocks: what the authoring validator and the player's own check must accept and reject */
describe('섹션 소개 · 설명 블록 검증', () => {
  const base = JSON.parse(readFileSync(join(FIXTURE_LABS, 'e2e-intro', 'lab.json'), 'utf8'));
  const stash = join(ROOT, '.tmp', 'e2e');
  mkdirSync(stash, { recursive: true });

  /** Runs the real `npm run validate` on a mutated copy of the fixture lab. */
  const validateCopy = (mutate) => {
    const dir = mkdtempSync(join(stash, 'validate-'));
    try {
      const lab = structuredClone(base);
      mutate(lab);
      mkdirSync(join(dir, 'e2e-intro'));
      cpSync(join(FIXTURE_LABS, 'e2e-intro', 'shots'), join(dir, 'e2e-intro', 'shots'), { recursive: true });
      writeFileSync(join(dir, 'e2e-intro', 'lab.json'), JSON.stringify(lab));
      const result = run('validate-lab.mjs', { HL_LABS_DIR: dir });
      return { status: result.status, out: `${result.stdout}${result.stderr}` };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('합성 랩(소개 3종 블록)은 검증기와 플레이어 검사를 모두 통과해요', () => {
    const ok = validateCopy(() => {});
    assert.equal(ok.status, 0, ok.out);
    assert.deepEqual(validateForPlayer(base), []);
    const model = buildModel(base);
    assert.equal(model.sections.filter((s) => s.intro).length, 2, 'intro 는 모델에 그대로 남아요');
    assert.equal(model.total, 6, 'intro 는 액션/진행도 수에 들어가지 않아요');
  });

  const bad = [
    ['모르는 아이콘 이름', (l) => (l.sections[0].intro.blocks[1].items[0].icon = 'not-an-icon'), /알 수 없는 아이콘/],
    ['이모지', (l) => (l.sections[0].intro.blocks[1].items[0].title = '서버 없이 🚀'), /이모지/],
    ['intro 제목의 이모지', (l) => (l.sections[0].intro.title = '시작해요 😀'), /이모지/],
    ['picked 두 개', (l) => l.sections[1].intro.blocks[0].columns.forEach((c) => (c.picked = true)), /picked/],
    ['비교 열 1개', (l) => (l.sections[1].intro.blocks[0].columns = l.sections[1].intro.blocks[0].columns.slice(0, 1)), /schema/],
    ['비교 열 4개', (l) => (l.sections[1].intro.blocks[0].columns = [...l.sections[1].intro.blocks[0].columns, ...l.sections[1].intro.blocks[0].columns]), /schema/],
    ['흐름 칸 1개', (l) => (l.sections[0].intro.blocks[0].items = l.sections[0].intro.blocks[0].items.slice(0, 1)), /schema/],
    ['카드 7장', (l) => (l.sections[0].intro.blocks[1].items = Array.from({ length: 7 }, () => ({ title: '카드', text: '내용' }))), /schema/],
    ['intro 에 copy 블록', (l) => l.sections[0].intro.blocks.push({ t: 'copy', label: '복사', text: 'x' }), /schema/],
    ['intro 블록이 없음', (l) => (l.sections[0].intro.blocks = []), /schema/],
    ['긴 제목', (l) => (l.sections[0].intro.title = '가'.repeat(61)), /schema/],
    ['모르는 필드', (l) => (l.sections[0].intro.extra = 1), /schema/],
    ['포인트가 너무 김', (l) => (l.sections[1].intro.blocks[0].columns[0].points[0] = '가'.repeat(91)), /schema/],
    // action.popup (the "chat" action is the 1st action of section 2-1's step)
    ['팝업에 copy 블록', (l) => l.sections[1].steps[0].actions[0].popup.blocks.push({ t: 'copy', label: '복사', text: 'x' }), /schema/],
    ['팝업 블록 5개', (l) => (l.sections[1].steps[0].actions[0].popup.blocks = Array.from({ length: 5 }, () => ({ t: 'p', html: '내용' }))), /schema/],
    ['팝업 블록이 없음', (l) => (l.sections[1].steps[0].actions[0].popup.blocks = []), /schema/],
    ['팝업 제목 없음', (l) => delete l.sections[1].steps[0].actions[0].popup.title, /schema/],
    ['팝업 제목이 김', (l) => (l.sections[1].steps[0].actions[0].popup.title = '가'.repeat(61)), /schema/],
    ['팝업 lead 가 김', (l) => (l.sections[1].steps[0].actions[0].popup.lead = '가'.repeat(141)), /schema/],
    ['팝업 버튼 글자가 김', (l) => (l.sections[1].steps[0].actions[0].popup.confirmLabel = '가'.repeat(21)), /schema/],
    ['팝업의 모르는 필드', (l) => (l.sections[1].steps[0].actions[0].popup.extra = 1), /schema/],
    ['팝업 제목의 이모지', (l) => (l.sections[1].steps[0].actions[0].popup.title = '채팅 😀'), /이모지/],
    ['팝업 블록의 이모지', (l) => (l.sections[1].steps[0].actions[0].popup.blocks[1].items[0].title = '채팅 🚀'), /이모지/],
    ['팝업 블록의 모르는 아이콘', (l) => (l.sections[1].steps[0].actions[0].popup.blocks[1].items[0].icon = 'nope'), /알 수 없는 아이콘/],
  ];
  for (const [name, mutate, expected] of bad) {
    it(`거절: ${name}`, () => {
      const result = validateCopy(mutate);
      assert.notEqual(result.status, 0, '검증기가 막아야 해요');
      assert.match(result.out, expected);
    });
  }

  it('플레이어는 망가진 소개/블록을 불러올 수 없는 랩으로 알려 줘요', () => {
    const broken = structuredClone(base);
    broken.sections[0].intro = { title: '제목만' };
    assert.match(validateForPlayer(broken).join(' '), /intro/);
    const noColumns = structuredClone(base);
    noColumns.sections[1].intro.blocks[0].columns = [{ label: '하나', points: ['x'] }];
    assert.match(validateForPlayer(noColumns).join(' '), /compare/);
    const unknown = structuredClone(base);
    unknown.sections[0].steps[0].body.push({ t: 'future-block', anything: 1 });
    assert.deepEqual(validateForPlayer(unknown), [], '모르는 블록 종류는 건너뛰어요(앞으로의 호환)');
    const brokenPopup = structuredClone(base);
    brokenPopup.sections[1].steps[0].actions[0].popup = { title: '제목만' };
    assert.match(validateForPlayer(brokenPopup).join(' '), /popup/);
    assert.equal(buildModel(base).total, 6, '팝업은 액션/진행도 수에 들어가지 않아요');
  });
});
