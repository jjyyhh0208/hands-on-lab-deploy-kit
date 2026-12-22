/*
 * Challenge categories ("구간"): the shared model (ids, labels, order, grouping) and the real labs/ mapping.
 * Run: node --test tests/build/challenge-categories.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CATEGORY_IDS, CHALLENGE_CATEGORIES, OTHER_CATEGORY, categoryIdOf, categoryLabel, categoryProblem, groupByCategory, isCategoryId, loadCollapsed, saveCollapsed } from '../../assets/js/shared/challenge-categories.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const index = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const challenges = index.labs.filter((lab) => lab.kind === 'challenge');

describe('공용 모델', () => {
  it('구간 4개가 이 순서·이 라벨로 고정돼 있어요', () => {
    assert.deepEqual(
      CHALLENGE_CATEGORIES.map(({ id, label }) => [id, label]),
      [
        ['copilot-cowork', '코파일럿 · 코워크'],
        ['code-runtime', '코드 · Managed Runtime'],
        ['studio-agent365', 'Copilot Studio · Agent 365'],
        ['quiz', '퀴즈'],
      ],
    );
    assert.deepEqual(CATEGORY_IDS, ['copilot-cowork', 'code-runtime', 'studio-agent365', 'quiz']);
    assert.deepEqual([OTHER_CATEGORY.id, OTHER_CATEGORY.label], ['other', '기타']);
  });

  it('알려진 id 만 구간으로 인정하고, 나머지는 기타로 보내요', () => {
    assert.equal(isCategoryId('quiz'), true);
    for (const value of [undefined, null, '', 'Quiz', 'other', 'nope', 3]) {
      assert.equal(isCategoryId(value), false, String(value));
      assert.equal(categoryIdOf(value), 'other');
      assert.equal(categoryLabel(value), '기타');
    }
    assert.equal(categoryLabel('code-runtime'), '코드 · Managed Runtime');
  });

  it('categoryProblem: 없거나 모르는 값이면 문장을, 괜찮으면 null', () => {
    assert.equal(categoryProblem('quiz'), null);
    assert.match(categoryProblem(undefined), /category 가 필요해요/);
    assert.match(categoryProblem('x'), /"x" 는 알 수 없는 값/);
    assert.match(categoryProblem(undefined), /"copilot-cowork" · "code-runtime" · "studio-agent365" · "quiz"/);
  });

  it('groupByCategory: 구간 순서 고정, 구간 안은 들어온 순서 그대로, 빈 구간은 빠지고, 기타는 맨 뒤', () => {
    const items = [{ id: 'a', category: 'quiz' }, { id: 'b' }, { id: 'c', category: 'copilot-cowork' }, { id: 'd', category: 'quiz' }, { id: 'e', category: 'zzz' }];
    const groups = groupByCategory(items);
    assert.deepEqual(groups.map((g) => [g.id, g.items.map((i) => i.id)]), [
      ['copilot-cowork', ['c']],
      ['quiz', ['a', 'd']],
      ['other', ['b', 'e']],
    ]);
    assert.deepEqual(groupByCategory([]), []);
    assert.deepEqual(groupByCategory(null), []);
    assert.deepEqual(groupByCategory([{ id: 'x', c: 'code-runtime' }], (i) => i.c).map((g) => g.id), ['code-runtime']);
  });

  it('접어 둔 구간 목록: 저장소가 없거나 깨져도 "접힌 것 없음"', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    assert.deepEqual([...loadCollapsed('k', storage)], []);
    saveCollapsed('k', new Set(['quiz', 'code-runtime']), storage);
    assert.deepEqual([...loadCollapsed('k', storage)], ['quiz', 'code-runtime']);
    store.set('k', '{not json');
    assert.deepEqual([...loadCollapsed('k', storage)], []);
    store.set('k', JSON.stringify(['quiz', 7, { a: 1 }]));
    assert.deepEqual([...loadCollapsed('k', storage)], ['quiz']);
    assert.deepEqual([...loadCollapsed('k', null)], []);
    assert.doesNotThrow(() => saveCollapsed('k', new Set(['quiz']), { setItem: () => { throw new Error('full'); } }));
  });
});

describe('실제 챌린지 구간 지정', () => {
  const byId = Object.fromEntries(challenges.map((lab) => [lab.id, lab.category]));

  it('모든 챌린지에 알려진 category 가 있고, labs/index.json 에도 실려 있어요', () => {
    assert.ok(challenges.length >= 16);
    for (const lab of challenges) assert.equal(isCategoryId(lab.category), true, `${lab.id}: ${lab.category}`);
  });

  it('지금 있는 챌린지의 구간 지정표 (새 챌린지는 이 표 없이도 category 만 맞으면 돼요)', () => {
    const expected = {
      'ch-agent-builder-onboarding': 'copilot-cowork',
      'ch-agent-notice-image': 'copilot-cowork',
      'ch-agent365-admin': 'studio-agent365',
      'ch-automation-daily': 'copilot-cowork',
      'ch-code-business-report-app': 'code-runtime',
      'ch-code-cert-result-app': 'code-runtime',
      'ch-code-equipment-booking': 'code-runtime',
      'ch-code-managed-app': 'code-runtime',
      'ch-copilot-excel-shortlist': 'copilot-cowork',
      'ch-copilot-home-briefing': 'copilot-cowork',
      'ch-copilot-quiz-blocks': 'quiz',
      'ch-copilot-quiz-space': 'quiz',
      'ch-copilot-quiz-surfer': 'quiz',
      'ch-copilot-quiz-whack': 'quiz',
      'ch-copilot-studio-agent': 'studio-agent365',
      'ch-cowork-name-contest': 'copilot-cowork',
      'ch-planner-workweek': 'copilot-cowork',
      'ch-planner-workweek-2': 'copilot-cowork',
      'ch-workspace-doc': 'copilot-cowork',
    };
    for (const [id, category] of Object.entries(expected)) assert.equal(byId[id], category, id);
  });

  it('일반 랩(copilot-superapp·_example)에는 category 가 생기지 않아요', () => {
    for (const lab of index.labs.filter((l) => l.kind !== 'challenge')) assert.equal('category' in lab, false, lab.id);
  });

  it('구간 안 순서는 order 로 가려지고, 구간마다 챌린지가 1개 이상이에요', () => {
    const sorted = [...challenges].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const groups = groupByCategory(sorted, (lab) => lab.category);
    assert.deepEqual(groups.map((g) => g.id), CATEGORY_IDS);
    for (const group of groups) {
      assert.ok(group.items.length > 0, group.id);
      assert.deepEqual(group.items.map((l) => l.order), [...group.items.map((l) => l.order)].sort((a, b) => a - b), group.id);
    }
  });
});
