// Static quality checks for a published lab (no browser): file/size/box sanity, hints, copy-paste text vs. the player's own input matcher,
// invisible/odd characters and tone. Used by tests/e2e/labaudit.test.mjs and `npm run lab-audit`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { matchInput } from '../../../assets/player/model.js';
import { ROOT } from './site.mjs';

const pngSize = (file) => {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

const inside = (box, w, h) => box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0 && box[0] >= 0 && box[1] >= 0 && box[0] + box[2] <= w && box[1] + box[3] <= h;
const overlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** Characters that break copy/paste or look wrong: zero-width/bidi/NBSP, curly quotes, full-width ASCII, emoji. */
export const ODD_CHARS = /[\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff\u00a0\u2018\u2019\u201c\u201d\uff01-\uff5e]|\p{Extended_Pictographic}/u;

export function textFields(lab) {
  const out = [];
  const walk = (v, path) => {
    if (typeof v === 'string') out.push({ path, text: v });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'meta') walk(x, `${path}.${k}`);
  };
  walk(lab.sections, 'sections');
  walk(lab.title, 'title');
  walk(lab.subtitle, 'subtitle');
  return out;
}

/** Every way a learner may paste the copy block: the clipboard often adds a trailing newline, CRLF, or surrounding blanks. */
export const pasteVariants = (text) => [text, `${text}\n`, `${text}\r\n`, ` ${text} `, `\n${text}`, text.replace(/ /g, '  ')];

export function auditLab(lab, labId, { root = join(ROOT, 'labs') } = {}) {
  const problems = [];
  const bad = (where, what) => problems.push(`${where}: ${what}`);
  const dir = join(root, labId);
  const { w, h } = lab.viewport;
  const referenced = new Set();
  const stat = { actions: 0, inputs: 0, copyBlocks: 0, filepicks: 0, waits: 0, scrolls: 0, scrollRegions: 0, images: 0, minBox: 999 };

  const checkImage = (img, where, expect = { w, h }) => {
    if (!img) return bad(where, '이미지 경로가 없어요');
    referenced.add(img);
    const file = join(dir, img);
    if (!existsSync(file)) return bad(where, `이미지 파일이 없어요 (${img})`);
    const size = pngSize(file);
    if (!size) bad(where, `PNG 가 아니에요 (${img})`);
    else if (size.w !== expect.w || size.h !== expect.h) bad(where, `이미지 크기 ${size.w}x${size.h} ≠ 기대 ${expect.w}x${expect.h} (${img})`);
  };

  // 스크롤 영역: 긴 이미지 크기 · 상한 · 이음새 메타, 영역 안 좌표는 "콘텐츠 좌표"
  const checkScroll = (a, where) => {
    const sc = a.scroll;
    if (!sc) return bad(where, 'scroll 영역이 없어요');
    stat.scrollRegions++;
    const [bx, by, bw, bh] = sc.box ?? [];
    if (!inside(sc.box ?? [], w, h) || sc.box.some((n) => !Number.isInteger(n)) || bw < 64 || bh < 64) bad(where, `scroll.box [${sc.box}] 는 뷰포트(${w}x${h}) 안의 정수여야 하고 가로세로 64px 이상이어야 해요`);
    if (!(sc.contentHeight >= bh && sc.contentHeight <= 6000)) bad(where, `scroll.contentHeight ${sc.contentHeight} 는 창 높이(${bh}) 이상 6000 이하여야 해요`);
    if (sc.startAt != null && !(sc.startAt >= 0 && sc.startAt <= sc.contentHeight - bh)) bad(where, `scroll.startAt ${sc.startAt} 가 범위 밖이에요`);
    checkImage(sc.img, `${where} scroll.img`, { w: bw, h: sc.contentHeight });
    if (sc.img && existsSync(join(dir, sc.img))) {
      const bytes = statSync(join(dir, sc.img)).size;
      if (bytes > 6 * 1024 * 1024) bad(where, `스크롤 이미지가 너무 커요 (${(bytes / 1024 / 1024).toFixed(1)} MB, ${sc.img})`);
    }
    const cap = sc.meta?.capture;
    if (cap && cap.seamMaxDiff > 2) bad(where, `이음새 오차 ${cap.seamMaxDiff} > 2 — 다시 캡처하세요`);
    return { bw, ch: sc.contentHeight, bh };
  };

  for (const section of lab.sections) {
    for (const step of section.steps) {
      const copies = step.body.filter((b) => b.t === 'copy');
      const inputs = step.actions.filter((a) => a.kind === 'input');
      stat.copyBlocks += copies.length;

      step.actions.forEach((a, ai) => {
        const where = `${step.id}/${ai} ${a.kind} "${a.label}"`;
        stat.actions++;
        checkImage(a.img, where);
        const region = a.scroll ? checkScroll(a, where) : null;
        if (a.kind === 'scroll') {
          stat.scrolls++;
          if (a.box) bad(where, 'kind "scroll" 은 box 를 쓰지 않아요 (reveal 사용)');
          if (!region) return;
          if (!Array.isArray(a.reveal) || !inside(a.reveal, region.bw, region.ch)) bad(where, `reveal [${a.reveal}] 가 스크롤 콘텐츠(${region.bw}x${region.ch}) 밖이에요`);
          else if (a.reveal[3] > region.bh) bad(where, `reveal 높이(${a.reveal[3]})가 창 높이(${region.bh})보다 커요`);
          if (a.reveal?.some((n) => !Number.isInteger(n))) bad(where, `reveal 에 소수가 있어요 [${a.reveal}]`);
        } else if (region) {
          // 클릭 + 스크롤: box 는 스크롤 이미지의 콘텐츠 좌표
          if (!inside(a.box, region.bw, region.ch)) bad(where, `box [${a.box}] 가 스크롤 콘텐츠(${region.bw}x${region.ch}) 밖이거나 크기가 0 이에요 (콘텐츠 좌표)`);
          else stat.minBox = Math.min(stat.minBox, a.box[2], a.box[3]);
          if (a.box.some((n) => !Number.isInteger(n))) bad(where, `box 에 소수가 있어요 [${a.box}]`);
        } else {
          if (!inside(a.box, w, h)) bad(where, `box [${a.box}] 가 이미지(${w}x${h}) 밖이거나 크기가 0 이에요`);
          else stat.minBox = Math.min(stat.minBox, a.box[2], a.box[3]);
          if (a.box.some((n) => !Number.isInteger(n))) bad(where, `box 에 소수가 있어요 [${a.box}]`);
        }
        if (!a.label?.trim()) bad(where, 'label 이 비어 있어요');
        if (!a.hint?.trim()) bad(where, 'hint 가 없어요');

        if (a.wait) {
          stat.waits++;
          checkImage(a.wait.img, `${where} wait`);
          if (!(a.wait.ms >= 500 && a.wait.ms <= 15000)) bad(where, `wait.ms ${a.wait.ms} 는 0.5~15초 밖이에요`);
          if (!a.wait.label?.trim()) bad(where, 'wait.label 이 비어 있어요');
        }

        if (a.kind === 'filepick') {
          stat.filepicks++;
          const c = a.choices ?? {};
          checkImage(c.selectedImg, `${where} selectedImg`);
          if (!c.confirm || !inside(c.confirm.box, w, h)) bad(where, 'confirm box 가 없거나 이미지 밖이에요');
          if (!c.target?.trim()) bad(where, 'choices.target 이 없어요');
          if ((c.decoys ?? []).length < 2) bad(where, `방해 항목(decoys)이 ${(c.decoys ?? []).length}개뿐이에요 (2개 이상 필요)`);
          const decoys = c.decoys ?? [];
          decoys.forEach((d, i) => {
            if (!inside(d.box, w, h)) bad(where, `decoys[${i}] "${d.label}" box 가 이미지 밖이에요`);
            if (overlap(a.box, d.box)) bad(where, `decoys[${i}] "${d.label}" 가 정답 box 와 겹쳐요`);
            decoys.slice(i + 1).forEach((e, j) => overlap(d.box, e.box) && bad(where, `decoys[${i}] 와 decoys[${i + 1 + j}] 가 겹쳐요`));
          });
          if (c.confirm && overlap(c.confirm.box, a.box)) bad(where, 'confirm box 가 같은 프레임의 정답 box 와 겹쳐요');
        }

        if (a.kind === 'input') {
          stat.inputs++;
          if (!a.value?.trim()) bad(where, 'value 가 비어 있어요');
          if (a.value && !['exact', 'contains', 'normalized'].includes(a.match ?? 'normalized')) bad(where, `알 수 없는 match "${a.match}"`);
          if (a.match === 'exact') bad(where, 'match "exact" 는 붙여넣기 때 줄바꿈/공백 하나로 실패해요 — normalized 를 쓰세요');
          if (a.value !== a.value?.trim()) bad(where, `value 앞뒤에 공백이 있어요 ${JSON.stringify(a.value)} — 복사 문구와 달라져 붙여넣어도 통과하지 못해요`);
          if (a.value && ODD_CHARS.test(a.value)) bad(where, `value 에 보이지 않는/이상한 문자가 있어요 ${JSON.stringify(a.value)}`);

          const passing = copies.filter((c) => matchInput(a, c.text));
          if (!passing.length) bad(where, `이 스텝의 복사 문구 ${JSON.stringify(copies.map((c) => c.text))} 중 아무것도 입력 판정(${a.match ?? 'normalized'}: ${JSON.stringify(a.value)})을 통과하지 못해요`);
          for (const c of passing.slice(0, 1)) {
            for (const variant of pasteVariants(c.text)) {
              if ((a.match ?? 'normalized') !== 'normalized') break;
              if (!matchInput(a, variant)) bad(where, `붙여넣기 변형 ${JSON.stringify(variant)} 이 통과하지 못해요`);
            }
          }
          const mode = a.match ?? 'normalized';
          if (mode !== 'contains' && a.value && matchInput(a, a.value.slice(0, -2))) bad(where, '값의 끝 2글자를 빼도 통과해요 (판정이 너무 느슨해요)');
          if (a.value && matchInput(a, `${a.value.slice(0, 3)}틀림${a.value.slice(5)}`) && mode !== 'contains') bad(where, '값의 일부를 바꿔도 통과해요');
          if (matchInput(a, '')) bad(where, '빈 입력이 통과해요');
        }
      });

      for (const c of copies) {
        if (!inputs.some((a) => matchInput(a, c.text))) bad(`${step.id} copy "${c.label}"`, `복사 문구 ${JSON.stringify(c.text)} 가 이 스텝의 어떤 입력 액션도 통과하지 못해요`);
        if (!c.text || c.text !== c.text.trim()) bad(`${step.id} copy "${c.label}"`, `복사 문구 앞뒤에 공백이 있거나 비어 있어요 ${JSON.stringify(c.text)}`);
        if (/\n/.test(c.text)) bad(`${step.id} copy "${c.label}"`, '복사 문구에 줄바꿈이 있어요(한 줄 입력칸에는 붙여넣을 수 없어요)');
      }
      if (inputs.length && !copies.length) bad(step.id, '입력 액션이 있는데 복사 블록이 없어요');
    }
  }

  for (const { path, text } of textFields(lab)) {
    if (ODD_CHARS.test(text)) bad(path, `이모지/보이지 않는/전각/둥근 따옴표 문자가 있어요 → ${[...text].filter((c) => ODD_CHARS.test(c)).map((c) => `U+${c.codePointAt(0).toString(16)}`).join(',')} in ${JSON.stringify(text.slice(0, 50))}`);
    if (text !== text.normalize('NFC')) bad(path, 'NFC 가 아니에요');
    if (/(^|[^가-힣])(합니다|입니다|습니다)(?=[.\s]|$)/.test(text.replace(/<[^>]+>/g, '')) || /(합니다|입니다|습니다)[.!]?\s*$/.test(text.replace(/<[^>]+>/g, ''))) bad(path, `해요체가 아니에요 → ${JSON.stringify(text.slice(0, 60))}`);
    if (/  /.test(text.replace(/<[^>]+>/g, ''))) bad(path, `연속 공백이 있어요 ${JSON.stringify(text.slice(0, 60))}`);
  }

  const synthesized = lab.meta?.synthesized ?? [];
  for (const s of synthesized) {
    if (!referenced.has(s.img)) bad(`meta.synthesized ${s.img}`, '랩에서 쓰이지 않는 이미지예요');
    if (!s.reason?.trim()) bad(`meta.synthesized ${s.img}`, 'reason 이 없어요');
  }

  const files = existsSync(join(dir, 'shots')) ? readdirSync(join(dir, 'shots')).map((f) => `shots/${f}`) : [];
  stat.images = referenced.size;
  const unused = files.filter((f) => !referenced.has(f));
  const missing = [...referenced].filter((f) => !files.includes(f));
  return { problems, stat, unused, missing, referenced: [...referenced], synthesized };
}
