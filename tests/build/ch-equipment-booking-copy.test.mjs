/*
 * 챌린지 16(ch-code-equipment-booking)의 학습자에게 보이는 글에는 "7번 눈으로 확인", "19동작", "동작 수는 줄지 않았어요" 같은
 * 동작 수·확인 횟수 비교를 넣지 않아요. 결론은 "눈으로 하나씩 확인 → 한 화면에 보이고 겹침을 막아 줌 → 앱 하나로 모아 처리"만 말해요.
 * (meta 는 플레이어에 보이지 않는 제작 메모라 제외해요.)
 * Run: node --test tests/build/ch-equipment-booking-copy.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LAB_FILE = join(ROOT, 'labs', 'ch-code-equipment-booking', 'lab.json');
const SCRIPT_FILE = join(ROOT, 'tools', 'capture', 'scripts', 'ch-code-equipment-booking.mjs');

/** 숫자+동작, "동작 수", 숫자+번 눈으로/눈으로 … 숫자+번 */
const COUNT_COMPARISON = /\d+\s*동작|동작\s*수|\d+\s*번\s*눈으로|눈으로[^.]{0,30}\d+\s*번/;

function visibleStrings(node, path = '', out = []) {
  if (typeof node === 'string') out.push([path, node.replace(/<[^>]*>/g, '')]);
  else if (Array.isArray(node)) node.forEach((v, i) => visibleStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) if (k !== 'meta') visibleStrings(v, `${path}.${k}`, out);
  return out;
}

describe('ch-code-equipment-booking 안내 글', () => {
  it('학습자에게 보이는 글에 동작 수·확인 횟수 비교가 없어요', () => {
    const lab = JSON.parse(readFileSync(LAB_FILE, 'utf8'));
    const hits = visibleStrings(lab).filter(([, text]) => COUNT_COMPARISON.test(text));
    assert.deepEqual(hits, []);
  });

  it('캡처 스크립트가 동작 수 상수(COUNT)로 결론 글을 만들지 않아요', () => {
    assert.doesNotMatch(readFileSync(SCRIPT_FILE, 'utf8'), /\bCOUNT\b|\d+\s*동작/);
  });
});
