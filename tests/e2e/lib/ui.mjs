import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { labsDirOf } from './site.mjs';
import { clickAt, counters, dataset, hit, readyHotspot, scrollInto, typeInto, waitDone, waitImg, waitPhase } from '../../player/helpers.mjs';

export { assert, clickAt, counters, dataset, hit, readyHotspot, scrollInto, typeInto, waitDone, waitImg, waitPhase };

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls an async predicate on the Node side. Resolves with the truthy value. */
export async function until(predicate, { timeout = 15000, interval = 120, message = 'until() timed out' } = {}) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await predicate();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    if (Date.now() > end) throw new Error(`${message}${last instanceof Error ? ` (${last.message})` : ''}`);
    await sleep(interval);
  }
}

/* ───────── labs on disk (what the player and the manifest are built from) ───────── */

export function loadLabFile(labId) {
  return JSON.parse(readFileSync(join(labsDirOf(labId), labId, 'lab.json'), 'utf8'));
}

/** [{ g, sectionId, stepId, ai, action }] — the same flat order the player and the server use. */
export function flatActions(lab) {
  const flat = [];
  for (const section of lab.sections) {
    for (const step of section.steps) step.actions.forEach((action, ai) => flat.push({ g: flat.length, sectionId: section.id, stepId: step.id, ai, action }));
  }
  return flat;
}

export const sectionRange = (lab, sectionId) => {
  const flat = flatActions(lab).filter((f) => f.sectionId === sectionId);
  return { start: flat[0].g, end: flat.at(-1).g + 1 };
};

/* ───────── in-page API access (same ApiClient the app uses, so tokens/config match the page) ───────── */

export async function callApi(page, base, fn, arg) {
  return page.evaluate(
    async ({ url, src, arg }) => {
      const { api, ApiError } = await import(url);
      try {
        // eslint-disable-next-line no-new-func
        return { ok: true, value: await new Function('api', 'arg', `return (${src})(api, arg)`)(api, arg) };
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return { ok: false, status: error.status, code: error.code, data: error.data };
      }
    },
    { url: `${base}/assets/js/shared/api-client.js`, src: fn.toString(), arg },
  );
}

/** Like callApi but unwraps and throws on failure. */
export async function api(page, base, fn, arg) {
  const result = await callApi(page, base, fn, arg);
  if (!result.ok) throw new Error(`API ${result.status} ${result.code} ${JSON.stringify(result.data)}`);
  return result.value;
}

/* ───────── instructor UI ───────── */

export async function instructorLogin(page, base, key, { expectOk = true } = {}) {
  await page.goto(`${base}/admin/`);
  await page.locator('#adminKey').fill(key);
  await page.locator('#loginSubmit').click();
  if (expectOk) await page.locator('#newClass').waitFor();
}

export async function createClassUi(page, { title, labTitle }) {
  await page.locator('#newClass').click();
  const modal = page.locator('.kit-modal');
  await modal.locator('#newTitle').fill(title);
  await modal.locator('label.kit-choice', { hasText: labTitle }).click();
  await modal.getByRole('button', { name: '만들기' }).click();
  await page.locator('.adm-head__title').waitFor();
  await page.waitForURL(/[?&]class=/);
  return new URL(page.url()).searchParams.get('class');
}

export const setEnrollmentUi = async (page, on) => {
  const toggle = page.locator('#enrollToggle');
  await (on ? toggle.check() : toggle.uncheck());
};

export const gateSwitch = (page, sectionId) => page.locator(`[data-gate="${sectionId}"]`);

export async function setGateUi(page, sectionId, on) {
  const toggle = gateSwitch(page, sectionId);
  await (on ? toggle.check() : toggle.uncheck());
  if (!on) {
    const confirm = page.locator('.hl-modal').getByRole('button', { name: '닫기', exact: true });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
  }
}

export const rowOf = (page, nick) => page.locator('.adm-row', { hasText: nick });
export const dialog = (page) => page.locator('.hl-modal');

export async function readRow(page, nick) {
  const row = rowOf(page, nick).first();
  if (!(await row.count())) return null;
  return {
    status: (await row.locator('[data-f="status"]').innerText()).trim(),
    pct: (await row.locator('[data-f="pct"]').innerText()).trim(),
    section: (await row.locator('[data-f="section"]').innerText()).trim(),
    step: (await row.locator('[data-f="step"]').innerText()).trim(),
    online: await row.locator('[data-f="presence"].is-online').count().then((n) => n > 0),
    stuck: await row.locator('[data-f="stuck"]:not([hidden])').count().then((n) => n > 0),
    stuckTip: (await row.locator('[data-f="stuck"]').getAttribute('data-tip')) ?? '',
    doneSections: await row.locator('.adm-sec-pill.is-done').count(),
  };
}

/** Waits until the roster row of `nick` satisfies `check(row)`; reports the last row on timeout. */
export async function waitRow(page, nick, check, { timeout = 15000, message = '' } = {}) {
  let last = null;
  await until(
    async () => {
      last = await readRow(page, nick);
      return last && check(last);
    },
    { timeout, message: `${message || `roster ${nick}`}: ${JSON.stringify(last)}` },
  );
  return last;
}

/* ───────── student UI ───────── */

export async function joinUi(page, base, classId, nickname) {
  await page.goto(`${base}/join/?class=${encodeURIComponent(classId)}`);
  await page.locator('#nick').fill(nickname);
  await page.locator('#submit').click();
  await page.locator('.jn-card').waitFor();
}

export async function openLab(page, base, classId) {
  await page.goto(`${base}/lab/?class=${encodeURIComponent(classId)}`, { waitUntil: 'domcontentloaded' });
}

export const snapshot = (page, base) => api(page, base, (client) => client.me.get());

const screenButton = (page) => page.locator('.pl-screen [data-act="continue"]');

/** A section intro (phase "intro", live — not a review) waits for its start button. Returns true when it pressed it. */
export async function passIntro(page) {
  const state = await dataset(page).catch(() => ({}));
  if (state.phase !== 'intro' || state.review === 'true') return false;
  await page.locator('.pl-screen [data-act="start-section"]').click();
  return true;
}

/** An action popup (action.popup) is a modal: close it with its confirm button before the next click. Returns true when one was closed.
 *  expect: the previous action has a popup that should be coming up right now — wait a moment for it instead of racing it. */
export async function dismissPopup(page, { expect = false } = {}) {
  const popup = page.locator('[data-pl="popup"]');
  if (expect) await popup.waitFor({ state: 'attached', timeout: 4000 }).catch(() => {});
  if (!(await popup.count())) return false;
  await popup.locator('[data-popup="ok"]').click();
  await popup.waitFor({ state: 'detached' });
  return true;
}

/** Plays flat[g]: click / type / pick, then waits for the player to register it. */
export async function playAction(page, lab, g) {
  const flat = flatActions(lab);
  const { action, sectionId } = flat[g];
  await passIntro(page);
  await dismissPopup(page, { expect: Boolean(flat[g - 1]?.action.popup) });
  await waitPhase(page, 'play');
  if (action.kind === 'input') {
    await typeInto(page, action.value ?? 'hello');
  } else if (action.kind === 'scroll') {
    // the learner scrolls (mouse wheel) until the reveal rectangle is inside the window; the player completes it after the 150ms settle
    await scrollInto(page, action.scroll.box, action.reveal);
  } else if (action.kind === 'click') {
    if (action.scroll) await scrollInto(page, action.scroll.box, action.box);
    await readyHotspot(page);
    await hit(page);
  } else {
    await readyHotspot(page);
    const [x, y, w, h] = action.box;
    await clickAt(page, x + w / 2, y + h / 2, lab.viewport);
    if (action.choices?.selectedImg) await waitImg(page, action.choices.selectedImg.split('/').pop().replace(/\.\w+$/, ''));
    await readyHotspot(page);
    await hit(page);
  }
  const next = flat[g + 1];
  if (next && next.sectionId === sectionId) await waitDone(page, g + 1);
  else await page.waitForFunction((n) => document.querySelector('.pl')?.dataset.done === String(n) && document.querySelector('.pl')?.dataset.phase !== 'play', g + 1);
}

/** Plays actions until `done === target` (stops on the section-done screen at section ends). */
export async function playUntil(page, lab, target) {
  for (;;) {
    if (await passIntro(page)) await waitPhase(page, 'play');
    const state = await dataset(page);
    const done = Number(state.done);
    if (done >= target || state.phase !== 'play') return state;
    try {
      await playAction(page, lab, done);
    } catch (error) {
      const { stepId, ai, action } = flatActions(lab)[done];
      const now = await dataset(page).catch(() => ({}));
      error.message = `${error.message.split('\n')[0]}\n  while playing #${done} ${stepId}/${ai} (${action.kind}); player now ${JSON.stringify(now)}`;
      throw error;
    }
  }
}

export async function continueFromScreen(page, { timeout = 15000 } = {}) {
  await dismissPopup(page);
  const button = screenButton(page);
  await button.waitFor({ timeout });
  await page.waitForFunction(() => {
    const b = document.querySelector('.pl-screen [data-act="continue"]');
    return b && !b.disabled;
  }, undefined, { timeout });
  await button.click();
}

/** Drives the lab to the end: play, press "continue" when the next section is open. */
export async function finishLab(page, lab, { timeout = 30000 } = {}) {
  const total = flatActions(lab).length;
  const end = Date.now() + timeout;
  for (;;) {
    await dismissPopup(page);
    const state = await dataset(page);
    if (state.phase === 'labDone') return;
    if (Date.now() > end) throw new Error(`finishLab timed out at ${JSON.stringify(state)}`);
    if (state.phase === 'play') {
      if (Number(state.done) >= total) await sleep(100);
      else await playAction(page, lab, Number(state.done));
    } else if (['ready', 'sectionDone', 'paused', 'resume'].includes(state.phase)) {
      await continueFromScreen(page, { timeout: Math.max(1000, end - Date.now()) });
    } else if (state.phase === 'intro' && state.review !== 'true') {
      await passIntro(page);
    } else {
      await sleep(100);
    }
  }
}

/** A click on the captured screen that is guaranteed to be outside every hotspot (the stage's top-right corner area). */
export const missClick = (page, lab) => clickAt(page, lab.viewport.w - 20, lab.viewport.h - 20, lab.viewport);

export async function missCount(page) {
  return (await counters(page)).misses;
}
