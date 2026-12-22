import { api } from '../assets/js/shared/api-client.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { hasToken } from '../assets/js/shared/token-store.js';
import { $, $$, on, param, render, html } from '../assets/js/shared/dom.js';
import { icon } from '../assets/js/shared/icons.js';
import { toast } from '../assets/js/shared/ui.js';
import { loadLabMap, mountChrome } from '../portal/kit.js';
import { mountLogin } from './login.js';
import { readExpiry, startSessionClock } from './session.js';
import { mountHome } from './home.js';
import { mountClassView } from './classview.js';
import { mountChallengeAdmin } from './challenges.js';
import { mountReport } from './report.js';
import { MODES, MODE_LABELS, classSearchOf, isMode, modeForKey, readStoredMode, resolveMode, searchForMode, writeStoredMode } from './mode.js';

mountChrome();

const BASE_TITLE = '강사 전용 · 핸즈온 랩';
const app = $('#app');
const modeBar = $('#modeBar');
const modeTabs = $('#modeTabs');
/* Class mode hidden (HL_CONFIG.features.classMode off, the default): the instructor page is the challenge status only — no [클래스|챌린지] switch,
   and ?mode=class / ?class= / ?lab= addresses open the challenge status too. The class code below stays for when the flag is turned on. */
const classMode = classModeOn();
let view = null;
let stopClock = null;
let authed = false;
let routeSeq = 0;
let mode = classMode ? 'class' : 'challenge';
let lastClassSearch = '';

/* [클래스 | 챌린지] segmented control (role=tablist, roving tabindex). #app is its tabpanel while signed in. */
const MODE_ICONS = { class: 'users', challenge: 'sparkle' };
for (const m of MODES) $(`#mode-${m}`).innerHTML = `${icon(MODE_ICONS[m])}<span>${MODE_LABELS[m]}</span>`;

function paintMode(next) {
  mode = next;
  if (!classMode) return;
  for (const tab of $$('[data-mode]', modeTabs)) {
    const selected = tab.dataset.mode === next;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  app.setAttribute('role', 'tabpanel');
  app.setAttribute('aria-labelledby', `mode-${next}`);
}

function showModeBar(visible) {
  modeBar.hidden = !visible || !classMode;
  if (!visible || !classMode) {
    app.removeAttribute('role');
    app.removeAttribute('aria-labelledby');
  }
}

/** Switches the mode: remembered, address replaced (no history entry), the old view destroyed (its timers stop) before the new one starts. */
function setMode(next) {
  if (!classMode || !authed || !isMode(next) || next === mode) return;
  writeStoredMode(next);
  history.replaceState(null, '', location.pathname + searchForMode(next, lastClassSearch));
  window.scrollTo(0, 0);
  return route();
}

on(modeTabs, 'click', '[data-mode]', (event, tab) => setMode(tab.dataset.mode));
modeTabs.addEventListener('keydown', (event) => {
  const next = modeForKey(event.key, mode);
  if (!next) return;
  event.preventDefault();
  setMode(next);
  $(`#mode-${next}`).focus();
});

const unmount = () => {
  view?.destroy?.();
  view = null;
};

function setSessionUi(visible) {
  $('#sessionRow').hidden = !visible;
  if (!visible) {
    $('#session').hidden = true;
    stopClock?.();
    stopClock = null;
  }
}

/** Marks the current screen in the top navigation (챌린지 현황 | 리포트). */
function paintNav(report) {
  $('#nav-status').removeAttribute('aria-current');
  $('#nav-report').removeAttribute('aria-current');
  $(report ? '#nav-report' : '#nav-status').setAttribute('aria-current', 'page');
}

function showLogin(reason = '') {
  authed = false;
  routeSeq += 1;
  unmount();
  setSessionUi(false);
  showModeBar(false);
  document.title = BASE_TITLE;
  view = mountLogin({ root: app, reason, onSuccess: (expiresAt) => showApp(expiresAt) });
}

function showApp(expiresAt = readExpiry()) {
  authed = true;
  showModeBar(true);
  $('#sessionRow').hidden = false;
  stopClock?.();
  stopClock = startSessionClock({
    chip: $('#session'),
    textEl: $('#sessionLong'),
    expiresAt,
    onExpire: () => {
      api.admin.logout();
      showLogin('로그인 시간이 끝났어요. 다시 로그인해 주세요.');
    },
  });
  return route();
}

async function route() {
  const seq = ++routeSeq;
  unmount();
  /* ?view=report: the instructor report, a challenge-side screen in either mode (no [클래스|챌린지] switch there) */
  const report = param('view') === 'report';
  paintNav(report);
  if (report) {
    showModeBar(false);
    render(app, html`<div class="adm-stack" aria-busy="true"><span class="hl-skeleton" style="height: 120px; border-radius: 28px"></span><span class="hl-skeleton" style="height: 240px; border-radius: 24px"></span></div>`);
    const labMap = await loadLabMap({ includeChallenges: true });
    if (seq !== routeSeq || !authed) return;
    document.title = '리포트 · 강사 · 핸즈온 랩';
    view = mountReport({ root: app, labMap });
    return;
  }
  showModeBar(true);
  let next = 'challenge';
  if (classMode) {
    const resolved = resolveMode(location.search, readStoredMode());
    next = resolved.mode;
    if (resolved.source !== 'stored') writeStoredMode(next);
    else if (next === 'challenge') history.replaceState(null, '', location.pathname + searchForMode(next));
    if (next === 'class') lastClassSearch = classSearchOf(location.search);
  } else if (location.search) {
    history.replaceState(null, '', location.pathname); // ?mode=class, ?class=…, ?lab=… all mean the challenge status now
  }
  paintMode(next);
  render(app, html`<div class="adm-stack" aria-busy="true"><span class="hl-skeleton" style="height: 120px; border-radius: 28px"></span><span class="hl-skeleton" style="height: 240px; border-radius: 24px"></span></div>`);
  /* class screens never list challenges; the challenge screens need their titles */
  const labMap = await loadLabMap({ includeChallenges: next === 'challenge' });
  if (seq !== routeSeq || !authed) return;
  document.title = next === 'challenge' ? '챌린지 · 강사 · 핸즈온 랩' : BASE_TITLE;
  if (next === 'challenge') {
    view = mountChallengeAdmin({ root: app, labMap, setMode });
    return;
  }
  const classId = param('class');
  const wantedLab = param('lab');
  view = classId
    ? mountClassView({ root: app, classId, labMap, navigate })
    : mountHome({ root: app, labMap, focusLab: wantedLab && labMap.has(wantedLab) ? wantedLab : null, navigate });
}

function navigate(search = '') {
  history.pushState(null, '', location.pathname + search);
  window.scrollTo(0, 0);
  return route();
}

on(document, 'click', 'a[data-nav]', (event, link) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === '_blank') return;
  event.preventDefault();
  navigate(new URL(link.href).search);
});
window.addEventListener('popstate', () => authed && route());
window.addEventListener('hl:unauthorized', (event) => {
  if (event.detail?.role === 'admin' && authed) showLogin('로그인이 만료됐어요. 다시 로그인해 주세요.');
});
$('#logout').addEventListener('click', () => {
  api.admin.logout();
  showLogin();
  toast('로그아웃했어요', { tone: 'info' });
});

if (hasToken('admin')) showApp();
else showLogin();
