import Ajv from 'ajv';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categoryProblem } from '../../assets/js/shared/challenge-categories.js';
import { iconNames } from '../../assets/js/shared/icons.js';

/* Limits shared by the validator and docs/lab-contract.md ("스크롤 캡처", "챌린지"). */
export const LIMITS = {
  challengeMinMinutes: 5,
  challengeMaxMinutes: 30,
  challengeIdealMinMinutes: 5,
  challengeIdealMaxMinutes: 15,
  scrollMinBox: 64,
  scrollMaxContentHeight: 6000,
  scrollMaxPixels: 12_000_000,
  shotsWarnBytes: 40 * 1024 * 1024,
  shotsMaxBytes: 60 * 1024 * 1024,
  /* Game challenges (docs/game-challenge.md): no tracked file may be larger than 1 MB, so big assets are split into chunks (tools/game/pack-game.mjs). */
  gameFileMaxBytes: 1_000_000,
  gameWarnBytes: 30 * 1024 * 1024,
  gameMaxBytes: 60 * 1024 * 1024,
};

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/* HL_LABS_DIR lets tests validate/index a different labs folder (tests/fixtures/labs) with the very same tools. */
export const LABS_DIR = process.env.HL_LABS_DIR ? resolve(ROOT, process.env.HL_LABS_DIR) : join(ROOT, 'labs');
export const SCHEMA_PATH = join(ROOT, 'schema', 'lab.schema.json');

/** Every file below a folder (relative paths with forward slashes). */
export function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(full.slice(base.length + 1).replaceAll('\\', '/'));
  }
  return out;
}

export function listLabDirs() {
  return readdirSync(LABS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(LABS_DIR, d.name, 'lab.json')))
    .map((d) => d.name)
    .sort();
}

/** Reads only the 24 header bytes, so tall scroll images are not loaded into memory. */
export function readPngSize(file) {
  const buf = Buffer.alloc(24);
  const fd = openSync(file, 'r');
  let read = 0;
  try {
    read = readSync(fd, buf, 0, 24, 0);
  } finally {
    closeSync(fd);
  }
  const signature = '89504e470d0a1a0a';
  if (read < 24 || buf.subarray(0, 8).toString('hex') !== signature || buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

let validator;
function getValidator() {
  if (!validator) {
    const ajv = new Ajv({ allErrors: true, strict: true });
    validator = ajv.compile(JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')));
  }
  return validator;
}

const fmtBox = (b) => `[${b.join(', ')}]`;

const EMOJI = /\p{Extended_Pictographic}/u;
const ICONS = new Set(iconNames);
const stringsOf = (value, out = []) => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => stringsOf(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => stringsOf(v, out));
  return out;
};

/** Checks the explanatory blocks that JSON schema cannot: known icon names, no emoji, one picked column. */
function checkBlocks(blocks, path, errors) {
  blocks.forEach((b, bi) => {
    const at = `${path}[${bi}]`;
    const icons = [];
    if (b.t === 'compare') {
      b.columns.forEach((c, ci) => c.icon && icons.push([`${at}.columns[${ci}].icon`, c.icon]));
      if (b.columns.filter((c) => c.picked).length > 1) errors.push(`${at}: compare 에서 picked 는 한 열만 쓸 수 있어요.`);
    } else if (b.t === 'cards' || b.t === 'flow') {
      b.items.forEach((it, ii) => it.icon && icons.push([`${at}.items[${ii}].icon`, it.icon]));
    }
    for (const [path, name] of icons) if (!ICONS.has(name)) errors.push(`${path}: 알 수 없는 아이콘 "${name}" (사용 가능: ${[...ICONS].join(', ')})`);
    if (['compare', 'cards', 'flow'].includes(b.t) && stringsOf(b).some((s) => EMOJI.test(s))) errors.push(`${at}: 이모지는 쓰지 말고 icon 을 쓰세요.`);
  });
}

/**
 * Validates labs/<dirName>/lab.json: JSON schema + referenced images exist and match the viewport,
 * boxes stay inside the viewport, ids are unique. Returns { lab, errors, warnings }.
 */
export function validateLab(dirName) {
  const dir = join(LABS_DIR, dirName);
  const errors = [];
  const warnings = [];
  let lab = null;

  try {
    lab = JSON.parse(readFileSync(join(dir, 'lab.json'), 'utf8'));
  } catch (e) {
    return { lab: null, errors: [`lab.json: JSON 파싱 실패 — ${e.message}`], warnings };
  }

  const validate = getValidator();
  if (!validate(lab)) {
    for (const err of validate.errors) {
      if (err.keyword === 'if') continue;
      const message = err.message === 'boolean schema is false' ? '이 조건(kind)에서는 쓸 수 없는 필드예요' : err.message;
      errors.push(`schema ${err.instancePath || '/'}: ${message}${err.params?.additionalProperty ? ` (${err.params.additionalProperty})` : ''}`);
    }
    return { lab, errors, warnings };
  }

  if (lab.id !== dirName) errors.push(`id "${lab.id}" 는 폴더명 "${dirName}" 과 같아야 해요.`);

  const { w: VW, h: VH } = lab.viewport;
  const referenced = new Set();
  const sectionIds = new Set();
  const stepIds = new Set();
  const actionIds = new Set();

  const checkImg = (rel, where) => {
    referenced.add(rel);
    const file = join(dir, rel);
    if (!existsSync(file) || !statSync(file).isFile()) {
      errors.push(`${where}: 이미지가 없어요 → ${rel}`);
      return;
    }
    if (rel.toLowerCase().endsWith('.png')) {
      const size = readPngSize(file);
      if (!size) errors.push(`${where}: 올바른 PNG 가 아니에요 → ${rel}`);
      else if (size.w !== VW || size.h !== VH) errors.push(`${where}: 이미지 크기 ${size.w}x${size.h} 가 viewport ${VW}x${VH} 와 달라요 → ${rel}`);
    } else {
      warnings.push(`${where}: PNG 가 아니라서 크기 검사를 건너뛰었어요 → ${rel}`);
    }
  };

  const checkBox = (box, where) => {
    const [x, y, w, h] = box;
    if (w <= 0 || h <= 0) errors.push(`${where}: box 의 w/h 는 0보다 커야 해요 ${fmtBox(box)}`);
    if (x + w > VW || y + h > VH) errors.push(`${where}: box ${fmtBox(box)} 가 viewport ${VW}x${VH} 밖이에요.`);
  };

  /** Box in the content coordinates of a scroll image (width = scroll.box width, height = contentHeight). */
  const checkContentBox = (box, scroll, where) => {
    const [x, y, w, h] = box;
    const cw = scroll.box[2];
    if (w <= 0 || h <= 0) errors.push(`${where}: w/h 는 0보다 커야 해요 ${fmtBox(box)}`);
    if (x + w > cw || y + h > scroll.contentHeight) errors.push(`${where}: ${fmtBox(box)} 가 스크롤 콘텐츠(${cw}x${scroll.contentHeight}) 밖이에요. (scroll 이 있는 액션의 box/reveal 은 콘텐츠 좌표예요)`);
  };

  const scrollImgSizes = new Map();
  const checkScroll = (scroll, where) => {
    const [, , bw, bh] = scroll.box;
    checkBox(scroll.box, `${where}.scroll.box`);
    if (bw < LIMITS.scrollMinBox || bh < LIMITS.scrollMinBox) errors.push(`${where}.scroll.box: 스크롤 창은 가로·세로 ${LIMITS.scrollMinBox}px 이상이어야 해요 ${fmtBox(scroll.box)}`);
    if (scroll.contentHeight < bh) errors.push(`${where}.scroll.contentHeight: ${scroll.contentHeight} 는 창 높이 ${bh} 이상이어야 해요.`);
    if (bw * scroll.contentHeight > LIMITS.scrollMaxPixels) errors.push(`${where}.scroll: 이미지 픽셀 수 ${bw}x${scroll.contentHeight} 가 상한 ${LIMITS.scrollMaxPixels.toLocaleString('en-US')} 를 넘어요 (메모리 보호).`);
    if (scroll.startAt !== undefined && scroll.startAt > Math.max(0, scroll.contentHeight - bh)) errors.push(`${where}.scroll.startAt: ${scroll.startAt} 는 contentHeight − box.h = ${scroll.contentHeight - bh} 를 넘을 수 없어요.`);

    referenced.add(scroll.img);
    const file = join(dir, scroll.img);
    if (!existsSync(file) || !statSync(file).isFile()) return errors.push(`${where}.scroll.img: 이미지가 없어요 → ${scroll.img}`);
    if (!scrollImgSizes.has(scroll.img)) scrollImgSizes.set(scroll.img, readPngSize(file));
    const size = scrollImgSizes.get(scroll.img);
    if (!size) errors.push(`${where}.scroll.img: 올바른 PNG 가 아니에요 → ${scroll.img}`);
    else if (size.w !== bw) errors.push(`${where}.scroll.img: 너비 ${size.w} 가 scroll.box 너비 ${bw} 와 달라요 → ${scroll.img}`);
    else if (size.h !== scroll.contentHeight) errors.push(`${where}.scroll.img: 높이 ${size.h} 가 contentHeight ${scroll.contentHeight} 와 달라요 → ${scroll.img}`);
  };

  /** kind 'scroll': reveal must fit in the window, lie inside the content and NOT already be visible at the start position. */
  const checkReveal = (action, where) => {
    const { scroll, reveal } = action;
    const tol = action.tolerancePx ?? 0;
    const bh = scroll.box[3];
    checkContentBox(reveal, scroll, `${where}.reveal`);
    if (reveal[3] > bh) errors.push(`${where}.reveal: 높이 ${reveal[3]} 가 스크롤 창 높이 ${bh} 보다 커서 한 번에 다 보일 수 없어요.`);
    if (scroll.contentHeight <= bh) errors.push(`${where}.scroll: 스크롤할 내용이 없어요(contentHeight ${scroll.contentHeight} ≤ 창 높이 ${bh}).`);
    const top = scroll.startAt ?? 0;
    if (reveal[1] >= top - tol && reveal[1] + reveal[3] <= top + bh + tol) errors.push(`${where}.reveal: 시작 위치(${top})에서 이미 다 보여요 — 스크롤하지 않아도 끝나는 액션이에요.`);
  };

  if (lab.thumbnail) checkImg(lab.thumbnail, 'thumbnail');

  if (lab.kind === 'challenge') {
    if (lab.sections.length !== 1) errors.push(`challenge 는 섹션이 정확히 1개여야 해요 (지금 ${lab.sections.length}개).`);
    const only = lab.sections[0];
    if (only.estMinutes < LIMITS.challengeMinMinutes || only.estMinutes > LIMITS.challengeMaxMinutes) {
      errors.push(`section ${only.id}: challenge 의 estMinutes 는 ${LIMITS.challengeMinMinutes}~${LIMITS.challengeMaxMinutes} 분이어야 해요 (지금 ${only.estMinutes}).`);
    } else if (only.estMinutes < LIMITS.challengeIdealMinMinutes || only.estMinutes > LIMITS.challengeIdealMaxMinutes) {
      warnings.push(`challenge 는 ${LIMITS.challengeIdealMinMinutes}~${LIMITS.challengeIdealMaxMinutes}분 분량을 권장해요 (지금 ${only.estMinutes}분).`);
    }
    if (lab.estMinutes !== undefined && lab.estMinutes !== only.estMinutes) errors.push(`estMinutes ${lab.estMinutes} 는 섹션 ${only.id} 의 estMinutes ${only.estMinutes} 와 같아야 해요 (생략하면 섹션 값을 써요).`);
    if (!lab.id.startsWith('ch-')) warnings.push(`challenge id "${lab.id}" 는 "ch-" 로 시작하길 권장해요.`);
    const categoryError = categoryProblem(lab.category);
    if (categoryError) errors.push(categoryError);
  }
  if (lab.prerequisites?.length) {
    if (lab.prerequisites.includes(lab.id)) errors.push('prerequisites 에 자기 자신을 넣을 수 없어요.');
    warnings.push('prerequisites 는 아직 강제되지 않아요 (예약 필드).');
  }

  if (lab.game) {
    const rounds = lab.sections.reduce((n, s) => n + s.steps.reduce((m, step) => m + step.actions.length, 0), 0);
    if (lab.game.rounds !== rounds) errors.push(`game.rounds ${lab.game.rounds} 는 액션(라운드) 수 ${rounds} 와 같아야 해요.`);
    if (!lab.thumbnail) errors.push('game 챌린지는 thumbnail(허브 카드 그림)이 필요해요 — 액션에 이미지가 없어요.');
    const gameDir = join(dir, 'game');
    if (lab.game.kind === 'exam') {
      if (!existsSync(join(dir, 'exam', 'questions.json'))) errors.push('game.kind "exam" 챌린지는 exam/questions.json(문제 글)이 필요해요.');
    } else if (!existsSync(join(dir, lab.game.entry))) errors.push(`game.entry 파일이 없어요 → ${lab.game.entry}`);
    const examDir = join(dir, 'exam');
    if (existsSync(examDir)) {
      for (const rel of walkFiles(examDir)) {
        const bytes = statSync(join(examDir, rel)).size;
        if (bytes > LIMITS.gameFileMaxBytes) errors.push(`exam/${rel}: ${(bytes / 1024 / 1024).toFixed(2)} MB — 파일 하나는 1 MB 이하여야 해요.`);
      }
    }
    if (existsSync(gameDir)) {
      let total = 0;
      for (const rel of walkFiles(gameDir)) {
        const bytes = statSync(join(gameDir, rel)).size;
        total += bytes;
        if (bytes > LIMITS.gameFileMaxBytes) errors.push(`game/${rel}: ${(bytes / 1024 / 1024).toFixed(2)} MB — 파일 하나는 1 MB 이하여야 해요. 큰 에셋은 node tools/game/pack-game.mjs 로 조각을 내요.`);
      }
      const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
      if (total > LIMITS.gameMaxBytes) errors.push(`game 폴더 합계 ${mb(total)} 가 상한 ${mb(LIMITS.gameMaxBytes)} 를 넘어요.`);
      else if (total >= LIMITS.gameWarnBytes) warnings.push(`game 폴더 합계 ${mb(total)} — 상한 ${mb(LIMITS.gameMaxBytes)} 에 가까워요.`);
    }
  }

  lab.sections.forEach((section, si) => {
    if (sectionIds.has(section.id)) errors.push(`sections[${si}]: section id "${section.id}" 중복`);
    sectionIds.add(section.id);
    if (section.intro) {
      checkBlocks(section.intro.blocks, `section ${section.id} / intro.blocks`, errors);
      if (stringsOf(section.intro).some((s) => EMOJI.test(s))) errors.push(`section ${section.id} intro: 이모지는 쓰지 마세요.`);
    }

    section.steps.forEach((step, ti) => {
      const stepWhere = `section ${section.id} / step ${step.id}`;
      if (stepIds.has(step.id)) errors.push(`${stepWhere}: step id 중복`);
      stepIds.add(step.id);
      checkBlocks(step.body, `${stepWhere} / body`, errors);

      step.actions.forEach((action, ai) => {
        const where = `${stepWhere} / actions[${ai}]`;
        const effectiveId = action.id ?? `${step.id}.${ai + 1}`;
        if (actionIds.has(effectiveId)) errors.push(`${where}: action id "${effectiveId}" 중복`);
        actionIds.add(effectiveId);

        if (action.img) checkImg(action.img, `${where}.img`);
        if (action.kind === 'round' && !lab.game) errors.push(`${where}: kind "round" 는 game 챌린지(lab.game)에서만 쓸 수 있어요.`);
        if (lab.game && action.kind !== 'round') errors.push(`${where}: game 챌린지의 액션은 모두 kind "round" 여야 해요 (지금 "${action.kind}").`);
        if (action.box) {
          if (action.scroll) checkContentBox(action.box, action.scroll, `${where}.box`);
          else checkBox(action.box, `${where}.box`);
        }
        if (action.scroll) {
          checkScroll(action.scroll, where);
          if (action.kind === 'scroll') checkReveal(action, where);
        }

        if (action.kind !== 'input' && (action.value !== undefined || action.match !== undefined)) {
          errors.push(`${where}: value/match 는 input 액션에서만 쓸 수 있어요.`);
        }
        if (action.kind === 'input' && action.match && action.value === undefined) {
          errors.push(`${where}: match 를 쓰려면 value 도 있어야 해요.`);
        }
        if (action.wait) checkImg(action.wait.img, `${where}.wait.img`);
        if (action.popup) {
          checkBlocks(action.popup.blocks, `${where}.popup.blocks`, errors);
          if (stringsOf(action.popup).some((s) => EMOJI.test(s))) errors.push(`${where}.popup: 이모지는 쓰지 마세요.`);
        }
        if (action.choices) {
          const c = action.choices;
          if (c.selectedImg) checkImg(c.selectedImg, `${where}.choices.selectedImg`);
          checkBox(c.confirm.box, `${where}.choices.confirm.box`);
          (c.decoys ?? []).forEach((d, di) => checkBox(d.box, `${where}.choices.decoys[${di}].box`));
        }
      });
    });
  });

  const shotsDir = join(dir, 'shots');
  let referencedBytes = 0;
  for (const rel of referenced) {
    const file = join(dir, rel);
    if (existsSync(file) && statSync(file).isFile()) referencedBytes += statSync(file).size;
  }
  const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (referencedBytes > LIMITS.shotsMaxBytes) errors.push(`캡처 이미지 합계 ${mb(referencedBytes)} 가 상한 ${mb(LIMITS.shotsMaxBytes)} 를 넘어요.`);
  else if (referencedBytes >= LIMITS.shotsWarnBytes) warnings.push(`캡처 이미지 합계 ${mb(referencedBytes)} — 상한 ${mb(LIMITS.shotsMaxBytes)} 에 가까워요.`);
  if (existsSync(shotsDir)) {
    for (const file of readdirSync(shotsDir)) {
      if (!referenced.has(`shots/${file}`)) warnings.push(`shots/${file}: 어디에서도 참조되지 않아요.`);
    }
  }

  return { lab, errors, warnings };
}

export function countLab(lab) {
  const steps = lab.sections.flatMap((s) => s.steps);
  return { sections: lab.sections.length, steps: steps.length, actions: steps.reduce((n, s) => n + s.actions.length, 0) };
}
