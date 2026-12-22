/*
 * 챌린지 20(ch-code-cert-result-app)의 학습자에게 보이는 글에는 제작자 시점 표현("데모 환경", "이번 챌린지에서는", "실습에서는", "연습용", "가상" …)과
 * 동작 수·시간 절약 숫자 자랑이 없어야 해요. 입력 스텝의 복사 블록은 입력 기대값과 같아야 하고, 마지막 스텝은 타이머·스피너(wait)가 아니라
 * 멈춘 결과 화면(게시된 앱)에서 학습자가 직접 눌러 끝나요. 참고로 삼은 실제 회사의 이름·약칭은 글·제목·프롬프트·캡처 스크립트 어디에도 없어야 해요.
 * (meta 는 플레이어에 보이지 않는 제작 메모라 제외해요.)
 * Run: node --test tests/build/ch-code-cert-result-app-copy.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAB_ID = 'ch-code-cert-result-app';
const LAB_DIR = join(ROOT, 'labs', LAB_ID);
const LAB = JSON.parse(readFileSync(join(LAB_DIR, 'lab.json'), 'utf8'));

const MAKER_VOICE = /데모|이번 챌린지|이 챌린지|이번 실습|실습에서는|연습용|가상|시험용|테스트용|CDX|테넌트/;
const BOAST = /\d+\s*동작|동작\s*수|\d+\s*(분|초)\s*(만에|절약|단축)|\d+\s*배\s*(빠|쉬)/;
// 참고용 회사의 이름·약칭. 글자 사이 공백·대소문자를 달리 써도 걸리게 느슨하게 잡고, 이 파일에도 그 이름이 글자로 남지 않게 조각을 이어 만들어요.
const REAL_COMPANY = new RegExp(['\\bC\\s?J\\b', '\\bO\\s?N\\s?S\\b', 'o\\s?l\\s?i\\s?v\\s?e\\s?n\\s?e\\s?t\\s?w\\s?o\\s?r\\s?k\\s?s', '올\\s?리\\s?브\\s?네\\s?트\\s?웍\\s?스', '씨\\s?제\\s?이'].join('|'), 'i');

function visibleStrings(node, path = '', out = []) {
  if (typeof node === 'string') out.push([path, node.replace(/<[^>]*>/g, '')]);
  else if (Array.isArray(node)) node.forEach((v, i) => visibleStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) if (k !== 'meta' && k !== 'img' && k !== 'box') visibleStrings(v, `${path}.${k}`, out);
  return out;
}

describe(`${LAB_ID} 안내 글`, () => {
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

  it('앱을 만드는 프롬프트는 가상 회사 로고·이름을 직접 정해 주고, 여러 줄이 아닌 한 줄 값이에요', () => {
    const build = steps.flatMap((s) => s.actions).find((a) => a.kind === 'input' && /로고/.test(a.value));
    assert.ok(build, '로고를 정해 주는 입력이 있어요');
    assert.match(build.value, /Contoso/);
    assert.equal(/\n/.test(build.value), false);
  });

  it('마지막 액션은 타이머 없이 멈춘 게시된 앱 화면에서 눌러 끝나요(wait 없음, 표지 = 앱 화면)', () => {
    const last = steps.at(-1).actions.at(-1);
    assert.equal(last.kind, 'click');
    assert.equal(last.wait, undefined);
    assert.match(steps.at(-1).body.map((b) => b.html ?? '').join(' '), /재응시 접수/);
    assert.equal(LAB.thumbnail, last.img);
  });
});

describe(`${LAB_ID} 실제 회사 이름이 어디에도 없어요`, () => {
  it('lab.json 의 모든 문자열(meta 포함)에 참고용 회사의 이름·약칭이 없어요', () => {
    const all = [];
    const walk = (n, p = '') => {
      if (typeof n === 'string') all.push([p, n]);
      else if (Array.isArray(n)) n.forEach((v, i) => walk(v, `${p}[${i}]`));
      else if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) walk(v, `${p}.${k}`);
    };
    walk(LAB);
    assert.deepEqual(all.filter(([, t]) => REAL_COMPANY.test(t)), []);
  });

  it('랩 폴더의 텍스트 파일과 캡처 스크립트에도 없어요', () => {
    const files = [join(ROOT, 'tools', 'capture', 'scripts', `${LAB_ID}.mjs`), ...readdirSync(LAB_DIR).filter((f) => /\.(json|md|txt)$/.test(f)).map((f) => join(LAB_DIR, f))];
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => REAL_COMPANY.test(l));
      assert.deepEqual(lines, [], file);
    }
  });

  it('표지·단계 이미지는 모두 이 랩 폴더 안에 있고 1MB 미만이에요', () => {
    const imgs = new Set(LAB.sections[0].steps.flatMap((s) => s.actions.flatMap((a) => [a.img, a.wait?.img]).filter(Boolean)));
    assert.ok(imgs.size >= 20);
    for (const img of imgs) {
      assert.match(img, /^shots\/[\w.-]+\.png$/);
      assert.ok(existsSync(join(LAB_DIR, img)), img);
      assert.ok(statSync(join(LAB_DIR, img)).size < 1_000_000, `${img} 은 1MB 미만`);
    }
  });
});
