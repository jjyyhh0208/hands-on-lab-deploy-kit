import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LabError, buildModel, matchInput, validateLab } from '../../assets/player/model.js';
import { brokenLab, syntheticLab } from './fixtures.mjs';

test('validateLab accepts the synthetic lab and reports friendly problems for a broken one', () => {
  assert.deepEqual(validateLab(syntheticLab), []);
  const problems = validateLab(brokenLab);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /box/);
  assert.throws(() => buildModel(brokenLab), LabError);
  assert.ok(validateLab(null).length);
  assert.ok(validateLab({ id: 'x', title: 't', viewport: { w: 1, h: 1 }, sections: [] }).some((p) => /섹션/.test(p)));
});

test('buildModel flattens actions in order with section/step ranges and default action ids', () => {
  const model = buildModel(syntheticLab);
  assert.equal(model.total, 9 + 1 + 1);
  assert.deepEqual(model.sections.map((s) => [s.start, s.total]), [[0, 9], [9, 1], [10, 1]]);
  assert.equal(model.flat[0].id, 'big');
  assert.deepEqual(model.cursorAt(9), { sectionId: 'a-2', stepId: 'a-2-01', actionIndex: 0 });
  assert.equal(model.indexOf({ sectionId: 'a-1', stepId: 'a-1-03', actionIndex: 1 }), 7);
  assert.equal(model.indexOf(null), model.total);
  assert.equal(model.indexOf(4), 4);
  assert.equal(model.indexOf(999), model.total);

  const withoutIds = structuredClone(syntheticLab);
  delete withoutIds.sections[0].steps[0].actions[0].id;
  assert.equal(buildModel(withoutIds).flat[0].id, 'a-1-01.1');
});

test('matchInput: exact / contains / normalized / any text', () => {
  const exact = { value: 'Hello Copilot', match: 'exact' };
  assert.ok(matchInput(exact, 'Hello Copilot'));
  assert.ok(!matchInput(exact, 'hello copilot'));
  assert.ok(!matchInput(exact, 'Hello Copilot '));

  const contains = { value: 'cop', match: 'contains' };
  assert.ok(matchInput(contains, 'a copilot b'));
  assert.ok(!matchInput(contains, 'COP'));

  const normalized = { value: 'Hello  World' };
  assert.ok(matchInput(normalized, '  hello world '));
  assert.ok(matchInput(normalized, 'HELLO\tWORLD'));
  assert.ok(!matchInput(normalized, 'helloworld'));
  assert.ok(matchInput({ value: '한글', match: 'normalized' }, '한글'.normalize('NFD')));

  assert.ok(matchInput({}, 'x'));
  assert.ok(!matchInput({}, '   '));
  assert.ok(matchInput({ value: 'a\nb', match: 'exact' }, 'a\r\nb'));
});
