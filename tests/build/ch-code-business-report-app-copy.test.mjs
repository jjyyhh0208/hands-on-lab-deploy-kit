/*
 * 챌린지 19(ch-code-business-report-app)의 학습자에게 보이는 글에는 제작자 시점 표현("데모 환경", "이번 챌린지에서는", "실습에서는", "연습용", "가상" …)과
 * 동작 수·시간 절약 숫자 자랑이 없어야 해요. 입력 스텝의 복사 블록은 입력 기대값과 같아야 하고, 마지막 스텝은 타이머·스피너(wait)가 아니라
 * 멈춘 결과 화면(갱신된 6월 보고서 앱)에서 학습자가 직접 눌러 끝나요. (meta 는 플레이어에 보이지 않는 제작 메모라 제외해요.)
 * Run: node --test tests/build/ch-code-business-report-app-copy.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAB = JSON.parse(readFileSync(join(ROOT, 'labs', 'ch-code-business-report-app', 'lab.json'), 'utf8'));

const MAKER_VOICE = /데모|이번 챌린지|이 챌린지|이번 실습|실습에서는|연습용|가상|시험용|테스트용|CDX|테넌트/;
const BOAST = /\d+\s*동작|동작\s*수|\d+\s*(분|초)\s*(만에|절약|단축)|\d+\s*배\s*(빠|쉬)/;

function visibleStrings(node, path = '', out = []) {
  if (typeof node === 'string') out.push([path, node.replace(/<[^>]*>/g, '')]);
  else if (Array.isArray(node)) node.forEach((v, i) => visibleStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) if (k !== 'meta' && k !== 'img' && k !== 'box') visibleStrings(v, `${path}.${k}`, out);
  return out;
}

describe('ch-code-business-report-app 안내 글', () => {
  const texts = visibleStrings(LAB);
  const steps = LAB.sections[0].steps;

  it('제작자 시점 표현이 없어요', () => {
    assert.deepEqual(texts.filter(([, t]) => MAKER_VOICE.test(t)), []);
  });

  it('동작 수·시간 절약 숫자 자랑이 없어요', () => {
    assert.deepEqual(texts.filter(([, t]) => BOAST.test(t)), []);
  });

  it('입력 스텝의 복사 블록은 입력 기대값과 같아요', () => {
    for (const step of steps) {
      const inputs = step.actions.filter((a) => a.kind === 'input');
      const copies = step.body.filter((b) => b.t === 'copy');
      assert.equal(copies.length, inputs.length, `${step.id}: 입력 ${inputs.length} · 복사 블록 ${copies.length}`);
      inputs.forEach((a, i) => assert.equal(copies[i].text, a.value, step.id));
    }
  });

  it('마지막 액션은 타이머 없이 멈춘 6월 보고서 앱 화면에서 눌러 끝나요(wait 없음, 표지 = 그 화면)', () => {
    const last = steps.at(-1).actions.at(-1);
    assert.equal(last.kind, 'click');
    assert.equal(last.wait, undefined);
    assert.match(steps.at(-1).body.map((b) => b.html ?? '').join(' '), /2027년 6월 기준/);
    assert.equal(LAB.thumbnail, last.img);
  });
});
