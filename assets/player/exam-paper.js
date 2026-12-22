/*
 * The paper of the exam challenge (docs/exam-challenge.md): builds the pages of "2027학년도 대학수학능력시험 문제지 — 코파일럿 영역" in the format of the original
 * paper — the cover, two-column pages with page number and round badge, the double rule, passage boxes, 〈보 기〉 boxes, ①～⑤ — from the PUBLIC question bank
 * (labs/<id>/exam/questions.json: texts only, no answers) and the bundles the server picked for this paper (api/src/exam.ts).
 *
 * Everything is drawn at the size of the paper (1 unit = 1 pt, assets/player/exam.css) and the page is scaled to the screen by the caller, so the lines
 * break the same way everywhere. The questions are renumbered 1…n in the order of the paper and the passage headers ([n～m]) are written again;
 * the choices keep the order of the original paper. Pure DOM, no network, no state: marks and results are put on by exam-session.js.
 */

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
/** Height of a column of text (from the top of the columns to the foot of the divider). */
export const COL_H = 699.9;
const BODY_H = 696;
export const CIRCLED = ['①', '②', '③', '④', '⑤'];
const TITLE = '코파일럿 영역';
const COPYRIGHT = '이 문제지에 관한 저작권은 Copilot 평가원에 있습니다.';

function h(tag, cls, ...kids) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

const TAG = /<(\/?)([bu])>|<(br)>|<(\/?)(h)>/g;
/**
 * The only markup of the bank: <b>…</b>, <u>…</u>, <h>…</h> (a punctuation mark that hangs out of the line like it does in the original paper — it takes no
 * room, so it stays at the end of its line) and <br> (a line break at a space the original paper breaks at) → nodes (no innerHTML, so a text can never bring a tag of its own).
 */
export function inline(text) {
  const frag = document.createDocumentFragment();
  const stack = [];
  let parent = frag;
  let last = 0;
  let m;
  TAG.lastIndex = 0;
  const source = String(text);
  while ((m = TAG.exec(source))) {
    if (m.index > last) parent.append(source.slice(last, m.index));
    const tag = m[2] ?? m[5];
    if (m[3]) parent.append(document.createElement('br'));
    else if (m[1] || m[4]) {
      if (stack.length && stack[stack.length - 1].tag === tag) {
        stack.pop();
        parent = stack.length ? stack[stack.length - 1].el : frag;
      }
    } else {
      const el = document.createElement(tag === 'h' ? 'span' : tag);
      if (tag === 'h') el.className = 'ex-hang';
      parent.append(el);
      stack.push({ tag, el });
      parent = el;
    }
    last = m.index + m[0].length;
  }
  if (last < source.length) parent.append(source.slice(last));
  return frag;
}

/* ───────────────────────── units of a paper ───────────────────────── */

function choiceRow(n, c, ...content) {
  const row = h('div', 'ex-ch');
  row.setAttribute('role', 'radio');
  row.setAttribute('aria-checked', 'false');
  row.tabIndex = -1;
  row.dataset.q = String(n);
  row.dataset.c = String(c);
  row.append(h('span', 'ex-mk', CIRCLED[c]), ...content);
  return row;
}

function questionUnit(q, n) {
  const sec = h('section', 'ex-unit ex-q');
  sec.dataset.n = String(n);
  sec.dataset.qid = String(q.id);
  sec.append(h('p', 'ex-stem', h('b', 'ex-no', `${n}.`), ' ', inline(q.stem)));
  if (q.box) {
    const box = h('div', 'ex-bogi');
    if (q.box.title) box.append(h('p', 'ex-bogi-t', q.box.title));
    for (const p of q.box.paras) {
      const para = h('p', 'ex-bp', inline(p.t));
      if (p.ind || p.hang) {
        para.style.paddingLeft = `${p.ind + p.hang}px`;
        para.style.textIndent = `${-p.hang}px`;
      }
      box.append(para);
    }
    sec.append(box);
  }
  const group = h('div', `ex-choices${q.grid ? ' ex-grid' : ''}${q.table ? ' ex-ct' : ''}`);
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', `${n}번 문항의 답`);
  if (q.table) {
    group.append(h('div', 'ex-cr ex-cr--head', h('span'), ...q.table.head.map((t) => h('span', '', t))));
    q.table.rows.forEach((cells, c) => {
      const row = choiceRow(n, c);
      row.classList.add('ex-cr');
      for (const cell of cells) row.append(h('span', '', cell));
      group.append(row);
    });
  } else {
    q.choices.forEach((text, c) => group.append(choiceRow(n, c, ' ', inline(text))));
  }
  sec.append(group);
  return sec;
}

function passageUnit(b, from, to) {
  const wrap = h('section', 'ex-unit ex-pass');
  if (b.head) wrap.append(h('p', 'ex-head', `[${from}～${to}] 다음 글을 읽고 물음에 답하시오.`));
  const box = h('div', 'ex-passage');
  (b.passage ?? []).forEach((text, i) => {
    box.append(h('p', '', inline(text)));
    if (b.table && b.table.after === i) {
      const t = b.table;
      const table = h('table', 'ex-table');
      table.append(h('thead', '', h('tr', '', ...t.head.map((x) => h('th', '', x)))));
      table.append(h('tbody', '', ...t.rows.map(([name, ...cells]) => h('tr', '', h('th', '', name), ...cells.map((x) => h('td', '', x))))));
      box.append(h('div', 'ex-tw', h('p', 'ex-tcap', t.caption), table));
    }
  });
  wrap.append(box);
  return wrap;
}

function noticeUnit() {
  return h('div', 'ex-unit ex-notice', '* 확인 사항: 답안지의 해당란에 필요한 내용을 정확히 기입(표기)했는지 확인하시오.');
}

/**
 * The units of a paper in order: per bundle the passage (with its header) and the questions renumbered from 1, then the closing notice.
 * Resolves { units, questions: [{ n, id, bundle }] } — `bundleIds` are the ids the server signed, in paper order.
 */
export function composePaper(bank, bundleIds) {
  const byId = new Map(bank.bundles.map((b) => [b.id, b]));
  const units = [];
  const questions = [];
  let n = 0;
  for (const id of bundleIds) {
    const b = byId.get(id);
    if (!b) throw new Error(`unknown bundle ${id}`);
    const from = n + 1;
    const to = n + b.questions.length;
    if (b.passage?.length) units.push(passageUnit(b, from, to));
    for (const q of b.questions) {
      n += 1;
      questions.push({ n, id: q.id, bundle: id });
      units.push(questionUnit(q, n));
    }
  }
  units.push(noticeUnit());
  return { units, questions };
}

/* ───────────────────────── pages ───────────────────────── */

let measureHost = null;
function measurer() {
  if (!measureHost || !measureHost.isConnected) {
    measureHost = h('div', 'ex-page');
    measureHost.setAttribute('aria-hidden', 'true');
    measureHost.style.cssText = 'position:absolute;left:-12000px;top:0;visibility:hidden;pointer-events:none;overflow:visible;height:auto;';
    document.body.append(measureHost);
  }
  return measureHost;
}

/**
 * Greedy flow of units into two columns per page, the way the paper is set: a unit goes where it still fits, else to the top of the next
 * column (the right one, then the next page). Heights are measured at the size of the paper in a column of the same width.
 * Resolves [{ left: [unit], right: [unit] }].
 */
export function paginate(units) {
  const host = measurer();
  const col = h('div', 'ex-col ex-measure');
  host.append(col);
  const sizes = units.map((unit) => {
    col.append(unit);
    const height = unit.getBoundingClientRect().height / (host.getBoundingClientRect().width / PAGE_W || 1);
    const margin = parseFloat(getComputedStyle(unit).marginBottom) || 0;
    unit.remove();
    return { height, margin };
  });
  col.remove();
  const pages = [];
  let page = { left: [], right: [] };
  let side = 'left';
  let y = 0;
  units.forEach((unit, i) => {
    const { height, margin } = sizes[i];
    if (y > 0 && y + height > COL_H) {
      if (side === 'left') side = 'right';
      else {
        pages.push(page);
        page = { left: [], right: [] };
        side = 'left';
      }
      y = 0;
    }
    if (y === 0) unit.classList.add('ex-first');
    else unit.classList.remove('ex-first');
    page[side].push(unit);
    y += height + margin;
  });
  pages.push(page);
  return pages;
}

function chrome(no, { badge }) {
  const even = no % 2 === 0;
  const page = h('section', `ex-page ${even ? 'ex-page--even' : 'ex-page--odd'}`);
  page.dataset.page = String(no);
  page.append(h('span', 'ex-pn', String(no)));
  if (badge) page.append(h('span', 'ex-badge', '홀수형'));
  page.append(h('h2', 'ex-title', TITLE), h('i', 'ex-r1'), h('i', 'ex-r2'), h('i', 'ex-fr'), h('p', 'ex-foot', COPYRIGHT));
  return page;
}

/** A page of the paper: number, badge, title, rules, the two columns and the foot line. */
export function buildPage(no, cols) {
  const page = chrome(no, { badge: true });
  page.append(h('i', 'ex-div'), h('div', 'ex-col ex-col--l', ...cols.left), h('div', 'ex-col ex-col--r', ...cols.right));
  return page;
}

/* ───────────────────────── the cover ───────────────────────── */

const COVER_NOTES = [
  '문제지의 해당란에 성명과 수험 번호를 정확히 쓰시오.',
  '답안지의 해당란에 성명과 수험 번호를 쓰고, 또 수험 번호와 답을 정확히 표시하시오.',
  '이 시험은 총 10문항이며, 맞힌 문항 하나당 15점, 만점은 150점입니다.',
  '번호를 누르면 답이 저장되고, 같은 번호를 다시 누르면 지워집니다. 시험 시간은 제한이 없고, 다시 풀어도 최고 점수는 줄지 않습니다.',
  '각 문항의 답은 ①～⑤ 중 가장 적절한 것 하나만 고르시오.',
  '문항의 내용은 Microsoft 365 Copilot의 공식 도움말(Microsoft 지원 문서)에 근거합니다. 기능의 이름과 화면 구성은 버전 및 조직 설정에 따라 다를 수 있습니다.',
];

/**
 * The cover (page 1): title, 제 1 교시 / 코파일럿 영역 / 홀수형, the boxes for name and examinee number (real inputs), the notice box.
 * `student` = { name, no } (no: up to 8 digits); `onChange(student)` is called as the learner writes.
 */
export function buildCover(student, onChange) {
  const page = h('section', 'ex-page ex-cover');
  page.dataset.page = '1';
  const abs = (tag, cls, ...kids) => h(tag, `ex-abs ${cls}`, ...kids);
  const value = { name: student.name ?? '', no: String(student.no ?? '').replace(/\D/g, '').slice(0, 8) };
  const emit = () => onChange?.({ ...value });

  const cell = (left, width, ...kids) => {
    // the border of a cell is centered on its edge, like the stroke of the original: neighbours share it
    const c = h('div', 'ex-c-cell', ...kids);
    c.style.left = `${left - 0.5}px`;
    c.style.width = `${width + 1}px`;
    return c;
  };
  const label = (left, width, text) => cell(left, width, h('span', 'ex-c-lab', text));
  const nameIn = h('input', 'ex-c-in');
  nameIn.type = 'text';
  nameIn.maxLength = 20;
  nameIn.autocomplete = 'off';
  nameIn.spellcheck = false;
  nameIn.value = value.name;
  nameIn.setAttribute('aria-label', '성명');
  nameIn.dataset.pl = 'exam-name';
  nameIn.addEventListener('input', () => {
    value.name = nameIn.value;
    emit();
  });

  const digits = [];
  const digitCells = [337.3, 360.6, 383.8, 407.1, 430.3, 470.6, 493.8, 517.0].map((left, i) => {
    const input = h('input', 'ex-c-in');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.maxLength = 1;
    input.autocomplete = 'off';
    input.value = value.no[i] ?? '';
    input.setAttribute('aria-label', `수험 번호 ${i + 1}번째 칸`);
    input.dataset.pl = 'exam-no';
    digits.push(input);
    const apply = () => {
      value.no = digits.map((d) => d.value.replace(/\D/g, '')).join('');
      emit();
    };
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(-1);
      apply();
      if (input.value && digits[i + 1]) digits[i + 1].focus();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace' && !input.value && digits[i - 1]) {
        digits[i - 1].value = '';
        digits[i - 1].focus();
        apply();
        event.preventDefault();
      }
    });
    return cell(left, 23.2, input);
  });

  const notes = h('ul', 'ex-c-list', ...COVER_NOTES.map((text) => h('li', '', `○ ${text}`)));
  const note = h('div', 'ex-c-note', abs('h3', 'ex-c-nt', '응시 유의 사항'), abs('i', 'ex-c-nr'), notes);

  page.append(
    abs('h2', 'ex-c-title', '2027학년도 대학수학능력시험 문제지'),
    abs('i', 'ex-c-rule'),
    h('div', 'ex-c-box ex-c-box--1', '제 1 교시'),
    abs('p', 'ex-c-big', TITLE),
    h('div', 'ex-c-box ex-c-box--2', '홀수형'),
    label(59.5, 51.1, '성 명'),
    cell(110.6, 136, nameIn),
    label(269.3, 68, '수험 번호'),
    ...digitCells,
    abs('span', 'ex-c-dash', '–'),
    note,
    abs('p', 'ex-c-after', '※ 시험이 시작되기 전까지 표지를 넘기지 마시오.'),
    abs('i', 'ex-c-frule'),
    abs('p', 'ex-c-foot', 'Copilot 평가원'),
  );
  return page;
}

/* ───────────────────────── the answers page ───────────────────────── */

const rangesOf = (numbers) => {
  const out = [];
  let from = null;
  let prev = null;
  for (const n of [...numbers].sort((a, b) => a - b)) {
    if (from === null) from = prev = n;
    else if (n === prev + 1) prev = n;
    else {
      out.push(from === prev ? `${from}` : `${from}～${prev}`);
      from = prev = n;
    }
  }
  if (from !== null) out.push(from === prev ? `${from}` : `${from}～${prev}`);
  return out.join(', ');
};

/**
 * The pages "코파일럿 영역 정답 및 해설" (same format as the answer pages of the original paper): the score line, 정답표, 문항별 해설 and 근거 자료.
 * `result` is what the server sent (api/src/exam.ts: items, correct, total, score, sources); `info` = { best (points), points (a full score), perPoint }.
 * Resolves the page elements, numbered from `firstNo`.
 */
export function buildAnswerPages(result, info, firstNo) {
  const rows = (cells, cls) => h('tr', cls, ...cells);
  const th = (text) => h('th', '', text);
  const td = (text, cls) => h('td', cls, text);
  const items = result.items;

  const table = h('table', 'ex-ans');
  const colgroup = h('colgroup', '', h('col'), ...items.map(() => h('col')));
  colgroup.firstChild.style.width = '60.3px';
  table.append(colgroup);
  table.append(
    rows([th('문항'), ...items.map((i) => th(String(i.n)))]),
    rows([th('내 답'), ...items.map((i) => td(i.chosen === null ? '–' : CIRCLED[i.chosen]))]),
    rows([th('정답'), ...items.map((i) => td(CIRCLED[i.answer]))]),
    rows([th('채점'), ...items.map((i) => td(i.correct ? '○' : '×', i.correct ? '' : 'is-no'))]),
  );

  const blocks = [];
  blocks.push([h('p', 'ex-res-note', `채점 결과 ― 맞힌 문항 ${result.correct}개 · 이번 점수 ${result.score}점 · 최고 점수 ${info.best}점`), h('h3', 'ex-res-h', '■ 정답표'), table, h('p', 'ex-ans-cap', `총 ${result.total}문항 · 맞힌 문항 ${result.correct}개 · 맞힌 문항 하나당 ${info.perPoint}점 · 만점 ${info.points}점`)]);
  const explanations = items.map((i, k) => {
    const mine = i.correct ? null : h('span', 'ex-exp-mine', ` (내 답: ${i.chosen === null ? '풀지 않음' : CIRCLED[i.chosen]})`);
    const p = h('p', 'ex-exp', h('b', '', `${i.n}번 ${CIRCLED[i.answer]}`), ' ', i.explanation, mine);
    return k === 0 ? [h('h3', 'ex-res-h ex-res-h--2', '■ 문항별 해설'), p] : [p];
  });
  blocks.push(...explanations);
  const sources = h('div', '', h('h3', 'ex-res-h ex-res-h--2', '■ 근거 자료 (Microsoft 공식 지원 문서, 2026년 12월 확인)'));
  for (const s of result.sources) sources.append(h('p', 'ex-src', `· ${s.title} - 문항 ${rangesOf(s.questions)}`));
  sources.append(h('p', 'ex-src-note', '※ 지문과 문항은 위 자료의 내용을 바탕으로 새로 작성한 것입니다. Copilot의 기능과 화면 이름은 업데이트, 라이선스, 조직 설정에 따라 달라질 수 있습니다.'));
  blocks.push([sources]);

  // flow the blocks into pages (the body of an answers page is one column of 502 pt)
  const host = measurer();
  const measure = h('div', 'ex-res ex-res-body');
  measure.style.cssText = 'position:static;visibility:hidden';
  host.append(measure);
  const groups = blocks.map((els) => {
    const g = h('div', 'ex-res-group', ...els);
    measure.append(g);
    const height = g.getBoundingClientRect().height / (host.getBoundingClientRect().width / PAGE_W || 1);
    g.remove();
    return { g, height };
  });
  measure.remove();
  const pages = [];
  let current = [];
  let used = 0;
  for (const { g, height } of groups) {
    if (current.length && used + height > BODY_H) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(g);
    used += height;
  }
  pages.push(current);
  return pages.map((groupsOfPage, i) => {
    const no = firstNo + i;
    const page = chrome(no, { badge: false });
    page.classList.add('ex-res');
    page.querySelector('.ex-title').textContent = `${TITLE} 정답 및 해설`;
    const body = h('div', 'ex-res-body', ...groupsOfPage);
    page.append(body);
    return page;
  });
}

/* ───────────────────────── fonts ───────────────────────── */

/** Waits for the faces of the paper (the measuring needs them), but never longer than `ms` — a paper in a fallback font is still a paper. */
export async function paperFontsReady(ms = 5000) {
  if (!document.fonts?.load) return;
  const loads = Promise.all(['400 9.2px "HL Exam Serif"', '700 9.4px "HL Exam Serif"', '700 26px "HL Exam Sans"'].map((face) => document.fonts.load(face, '코파일럿 영역 123')))
    .then(() => document.fonts.ready)
    .catch(() => {});
  await Promise.race([loads, new Promise((resolve) => setTimeout(resolve, ms))]);
}
