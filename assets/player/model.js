/*
 * Pure lab model: validation (friendly Korean messages), flattening to a linear action list,
 * and input matching. No DOM access, so it can be unit-tested in Node.
 */

export const KINDS = ['click', 'input', 'filepick', 'folderpick', 'scroll'];
export const MATCHES = ['exact', 'contains', 'normalized'];
export const BLOCK_TYPES = ['p', 'ul', 'note', 'copy', 'compare', 'cards', 'flow'];
export const KIND_LABEL = { click: '클릭', input: '입력', filepick: '파일 선택', folderpick: '폴더 선택', scroll: '스크롤' };
/** The kinds that may carry an action.scroll region (click inside it, or kind "scroll" itself). */
const SCROLL_KINDS = ['click', 'scroll'];
export const MAX_TOLERANCE = 64;

export class LabError extends Error {
  constructor(problems) {
    super(problems[0] || '랩 데이터가 올바르지 않아요.');
    this.name = 'LabError';
    this.problems = problems;
  }
}

const isBox = (b) => Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(n) && n >= 0) && b[2] > 0 && b[3] > 0;
const isStr = (v) => typeof v === 'string' && v.length > 0;

/** Structural problems of a scroll region (the authoring validator, tools/build, is stricter: image size, viewport bounds, limits). */
function scrollProblems(scroll, aName) {
  if (!scroll || typeof scroll !== 'object') return [`${aName}: scroll 은 { box, img, contentHeight } 객체여야 해요.`];
  const out = [];
  if (!isBox(scroll.box)) out.push(`${aName}: scroll.box 는 [x, y, w, h] 숫자 4개여야 해요.`);
  if (!isStr(scroll.img)) out.push(`${aName}: scroll.img(긴 캡처 이미지)가 없어요.`);
  if (!Number.isFinite(scroll.contentHeight) || scroll.contentHeight <= 0 || (isBox(scroll.box) && scroll.contentHeight < scroll.box[3])) out.push(`${aName}: scroll.contentHeight 는 창 높이(box 의 h) 이상의 숫자여야 해요.`);
  else if (isBox(scroll.box) && scroll.startAt != null && !(scroll.startAt >= 0 && scroll.startAt <= scroll.contentHeight - scroll.box[3])) out.push(`${aName}: scroll.startAt 은 0 이상, contentHeight − 창 높이 이하여야 해요.`);
  return out;
}

/** Structural problems of explanatory blocks (the authoring validator, tools/build, is stricter); unknown block types are ignored by the renderer. */
function blockProblems(blocks, name) {
  const out = [];
  if (blocks == null) return out;
  if (!Array.isArray(blocks)) return [`${name}: 설명 블록(body/blocks)은 목록이어야 해요.`];
  blocks.forEach((b, i) => {
    const at = `${name} · 블록 ${i + 1}`;
    if (!b || typeof b !== 'object' || !BLOCK_TYPES.includes(b.t)) return;
    if (b.t === 'compare' && (!Array.isArray(b.columns) || b.columns.length < 2 || b.columns.some((c) => !isStr(c?.label) || !Array.isArray(c?.points)))) out.push(`${at}: compare 에는 label 과 points 가 있는 열이 2개 이상 필요해요.`);
    if ((b.t === 'cards' || b.t === 'flow') && (!Array.isArray(b.items) || !b.items.length || b.items.some((it) => !isStr(it?.title)))) out.push(`${at}: ${b.t} 에는 title 이 있는 items 가 필요해요.`);
  });
  return out;
}

/** Returns a list of human-readable problems (empty = playable). */
export function validateLab(lab) {
  const problems = [];
  const add = (msg) => problems.length < 30 && problems.push(msg);
  if (!lab || typeof lab !== 'object') return ['랩 파일(lab.json)을 읽을 수 없어요.'];
  if (!isStr(lab.id)) add('랩 id 가 없어요.');
  if (!isStr(lab.title)) add('랩 제목(title)이 없어요.');
  const vp = lab.viewport;
  if (!vp || !Number.isFinite(vp.w) || !Number.isFinite(vp.h) || vp.w <= 0 || vp.h <= 0) add('화면 크기(viewport.w/h)가 올바르지 않아요.');
  if (!Array.isArray(lab.sections) || !lab.sections.length) {
    add('섹션(sections)이 비어 있어요.');
    return problems;
  }

  const sectionIds = new Set();
  const stepIds = new Set();
  lab.sections.forEach((section, si) => {
    const sName = `섹션 ${section?.id ?? si + 1}`;
    if (!isStr(section?.id)) add(`${si + 1}번째 섹션에 id 가 없어요.`);
    else if (sectionIds.has(section.id)) add(`${sName}: id 가 겹쳐요.`);
    else sectionIds.add(section.id);
    if (!Array.isArray(section?.steps) || !section.steps.length) return add(`${sName}: 스텝(steps)이 비어 있어요.`);
    if (section.intro != null) {
      if (!isStr(section.intro.title) || !Array.isArray(section.intro.blocks)) add(`${sName}: intro 에는 title 과 blocks 가 필요해요.`);
      else blockProblems(section.intro.blocks, `${sName} 소개`).forEach(add);
    }

    section.steps.forEach((step, ti) => {
      const tName = `${sName} · 스텝 ${step?.id ?? ti + 1}`;
      blockProblems(step?.body, tName).forEach(add);
      if (!isStr(step?.id)) add(`${tName}: id 가 없어요.`);
      else if (stepIds.has(step.id)) add(`${tName}: id 가 겹쳐요.`);
      else stepIds.add(step.id);
      if (!Array.isArray(step?.actions) || !step.actions.length) return add(`${tName}: 수행할 액션(actions)이 없어요.`);

      step.actions.forEach((action, ai) => {
        const aName = `${tName} · 액션 ${ai + 1}`;
        if (!KINDS.includes(action?.kind)) return add(`${aName}: kind 는 ${KINDS.join('/')} 중 하나여야 해요.`);
        if (!isStr(action.img)) add(`${aName}: 캡처 이미지(img)가 없어요.`);
        // kind "scroll" has no box: its target is `reveal` (content coordinates of action.scroll.img) and the window is scroll.box
        if (action.kind !== 'scroll' && !isBox(action.box)) add(`${aName}: box 는 [x, y, w, h] 숫자 4개여야 해요.`);
        if (action.scroll != null) {
          if (!SCROLL_KINDS.includes(action.kind)) add(`${aName}: scroll 영역은 click 이나 scroll 액션에서만 쓸 수 있어요.`);
          scrollProblems(action.scroll, aName).forEach(add);
        }
        if (action.kind === 'scroll') {
          if (action.scroll == null) add(`${aName}: scroll 액션에는 scroll 영역이 필요해요.`);
          if (!isBox(action.reveal)) add(`${aName}: reveal 은 [x, y, w, h] 숫자 4개여야 해요.`);
          if (action.tolerancePx != null && !(action.tolerancePx >= 0 && action.tolerancePx <= MAX_TOLERANCE)) add(`${aName}: tolerancePx 는 0~${MAX_TOLERANCE} 이어야 해요.`);
        }
        if (action.match != null && !MATCHES.includes(action.match)) add(`${aName}: match 는 ${MATCHES.join('/')} 중 하나여야 해요.`);
        if (action.wait && (!isStr(action.wait.img) || !(action.wait.ms >= 0))) add(`${aName}: wait 에는 img 와 ms 가 필요해요.`);
        if (action.popup != null) {
          if (!isStr(action.popup.title) || !Array.isArray(action.popup.blocks) || !action.popup.blocks.length) add(`${aName}: popup 에는 title 과 blocks 가 필요해요.`);
          else blockProblems(action.popup.blocks, `${aName} 팝업`).forEach(add);
        }
        if (action.kind === 'filepick' || action.kind === 'folderpick') {
          const ch = action.choices;
          if (!ch || !isBox(ch.confirm?.box)) add(`${aName}: choices.confirm.box 가 필요해요.`);
          if (ch?.decoys && (!Array.isArray(ch.decoys) || ch.decoys.some((d) => !isBox(d?.box)))) add(`${aName}: choices.decoys[].box 가 올바르지 않아요.`);
        }
      });
    });
  });
  return problems;
}

/**
 * Validates and flattens a lab.
 * flat[g] = { g, si, ti, ai, sectionId, stepId, id, section, step, action }  (g = global action index)
 * section/step objects get { start, total } = their range in the flat list.
 */
export function buildModel(lab) {
  const problems = validateLab(lab);
  if (problems.length) throw new LabError(problems);

  const flat = [];
  const sections = lab.sections.map((s, si) => {
    const start = flat.length;
    const steps = s.steps.map((t, ti) => {
      const tStart = flat.length;
      const actions = t.actions.map((a, ai) => ({
        ...a,
        id: a.id || `${t.id}.${ai + 1}`,
        hint: a.hint || (a.kind === 'scroll' ? '반짝이는 영역 안을 스크롤해 보세요.' : '화면에서 반짝이는 곳을 찾아보세요.'),
        label: a.label || a.id || '표시된 곳',
        ...(a.scroll ? { scroll: { ...a.scroll, startAt: a.scroll.startAt ?? 0 } } : {}),
        ...(a.kind === 'scroll' ? { tolerancePx: a.tolerancePx ?? 0 } : {}),
      }));
      const step = { ...t, actions, si, ti, start: tStart, total: actions.length, body: Array.isArray(t.body) ? t.body : [] };
      actions.forEach((action, ai) => flat.push({ g: flat.length, si, ti, ai, sectionId: s.id, stepId: t.id, id: action.id, action, step, section: null }));
      return step;
    });
    const section = { ...s, steps, si, start, total: flat.length - start };
    steps.forEach((t) => (t.section = section));
    for (let g = start; g < flat.length; g++) flat[g].section = section;
    return section;
  });

  const indexOf = (cursor) => {
    if (cursor == null) return flat.length;
    if (typeof cursor === 'number') return Math.min(Math.max(0, Math.trunc(cursor)), flat.length);
    const hit = flat.findIndex((f) => f.sectionId === cursor.sectionId && f.stepId === cursor.stepId && f.ai === (cursor.actionIndex ?? 0));
    return hit < 0 ? 0 : hit;
  };

  const cursorAt = (g) => (flat[g] ? { sectionId: flat[g].sectionId, stepId: flat[g].stepId, actionIndex: flat[g].ai } : null);
  const stepList = sections.flatMap((s) => s.steps);

  return { lab, viewport: { w: lab.viewport.w, h: lab.viewport.h }, sections, steps: stepList, flat, total: flat.length, indexOf, cursorAt };
}

const normalizeCore = (s) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
export const normalizeText = (s) => normalizeCore(s).replace(/\s+/g, ' ').trim().toLowerCase();

/** exact/contains: NFC + LF only (case-sensitive). normalized: NFC, trim, collapse whitespace, case-insensitive. No value = any non-blank text. */
export function matchInput(action, raw) {
  const text = normalizeCore(raw);
  if (action.value == null || action.value === '') return text.trim().length > 0;
  const want = normalizeCore(action.value);
  switch (action.match || 'normalized') {
    case 'exact':
      return text === want;
    case 'contains':
      return text.includes(want);
    default:
      return normalizeText(text) === normalizeText(want);
  }
}

export const pct = (n, total) => Number(((n / total) * 100).toFixed(4));
