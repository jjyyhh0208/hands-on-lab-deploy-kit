import { api } from '../assets/js/shared/api-client.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, $$, html, on, raw, render } from '../assets/js/shared/dom.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { challengeLabs, classLabs, labLinks, loadIndex, siteUrl } from '../assets/js/shared/registry.js';
import { formatMinutes } from '../assets/js/shared/format.js';
import { staticChallenges } from '../challenges/model.js';
import { banner, emptyState, labChip, mountChrome, sectionPills } from './kit.js';

mountChrome();

const labsEl = $('#labs');
const samplesEl = $('#samples');
const classMode = classModeOn();

/* Class ("핸즈온") screens are hidden unless HL_CONFIG.features.classMode: the markup carries both variants, the class-only ones start `hidden`. */
if (classMode) {
  for (const el of $$('[data-class-only]')) el.hidden = false;
  for (const el of $$('[data-class-text]')) el.textContent = el.dataset.classText;
  $('#entryCards').dataset.classMode = 'on';
  $('#openChallenges').hidden = true;
  $('#howChallenge').hidden = true;
}

const skeleton = html`${[0, 1].map(
  () => html`<div class="hl-card hl-topic" aria-hidden="true">
    <span class="hl-skeleton hl-skeleton--thumb"></span>
    <div class="hl-topic__body">
      <span class="hl-skeleton hl-skeleton--title"></span>
      <span class="hl-skeleton hl-skeleton--text"></span>
      <span class="hl-skeleton hl-skeleton--text" style="width: 70%"></span>
    </div>
  </div>`,
)}`;

const topicCard = (lab) => {
  const links = labLinks(lab.id);
  const blocked = lab.status === 'draft';
  const solo = blocked ? html`<span class="hl-btn hl-btn--primary" aria-disabled="true">혼자 해보기</span>` : html`<a class="hl-btn hl-btn--primary" href="${links.solo}">혼자 해보기</a>`;
  const join = blocked ? html`<span class="hl-btn hl-btn--secondary" aria-disabled="true">클래스 참여</span>` : html`<a class="hl-btn hl-btn--secondary" href="${links.join}">클래스 참여</a>`;
  return html`<article class="hl-card hl-topic ptl-topic" data-lab="${lab.id}">
    <div class="hl-topic__thumb">
      ${lab.thumbnail ? html`<img src="${siteUrl(lab.thumbnail)}" alt="" loading="lazy" />` : html`<span class="ptl-topic__thumb-empty">${raw(icon('layers'))}</span>`}
    </div>
    <div class="hl-topic__body">
      <div class="ptl-topic__status">${labChip(lab)}</div>
      <h3 class="hl-topic__title">${lab.title}</h3>
      <p class="hl-topic__sub">${lab.subtitle}</p>
      <div class="ptl-topic__pills">${sectionPills(lab)}</div>
      <div class="hl-topic__meta">
        <span class="hl-chip hl-chip--blue">${lab.totals.steps}단계 · ${lab.totals.actions}번 클릭</span>
        <span class="hl-chip">${raw(icon('clock'))}${formatMinutes(lab.totals.estMinutes)}</span>
        <span class="hl-chip hl-chip--green hl-chip--pulse ptl-open-chip" data-open-chip hidden><span class="hl-chip__dot"></span><span data-open-text></span></span>
      </div>
    </div>
    <div class="hl-topic__actions">${solo}${join}</div>
    <div class="ptl-topic__foot"><a class="kit-link-quiet" href="${links.admin}">${raw(icon('lock', { size: 16 }))} 강사 입장</a></div>
  </article>`;
};

function showChallengeCount(n) {
  const chip = $('#challengeCount');
  chip.hidden = n === 0;
  if (n) chip.textContent = `지금 ${n}개 열려 있어요`;
}

const challengeCard = (item) => html`<a class="hl-ch-card hl-ch-card--plain ptl-ch" href="${siteUrl('challenges/')}" data-challenge="${item.id}">
  <div class="hl-ch-card__thumb">
    <span class="hl-ch-card__thumb-empty">${raw(icon('layers'))}</span>
    ${item.thumbnail ? html`<img src="${siteUrl(item.thumbnail)}" alt="" loading="lazy" />` : ''}
    <span class="hl-chip hl-ch-card__badge">${raw(icon('sparkle'))}${Number(item.points ?? 0).toLocaleString('ko-KR')}점</span>
  </div>
  <div class="hl-ch-card__body">
    <h3 class="hl-ch-card__title">${item.title}</h3>
    ${item.summary || item.subtitle ? html`<p class="hl-ch-card__text">${item.summary || item.subtitle}</p>` : ''}
    <div class="hl-ch-card__meta">
      ${item.estMinutes ? html`<span class="hl-chip">${raw(icon('clock'))}${formatMinutes(item.estMinutes)}</span>` : ''}
      ${item.tags.slice(0, 3).map((tag) => html`<span class="hl-chip hl-chip--outline">${tag}</span>`)}
    </div>
  </div>
</a>`;

/** Challenge-only portal: the open challenges as a preview (the hub has the states and the login). */
function showChallengePreview(labs) {
  const items = staticChallenges(labs);
  const list = $('#challengeList');
  list.setAttribute('aria-busy', 'false');
  $('#openCount').hidden = !items.length;
  $('#openCount').textContent = `${items.length}개`;
  if (!items.length) {
    render(list, html`<div style="grid-column: 1 / -1">${emptyState({ iconName: 'sparkle', title: '아직 열린 챌린지가 없어요', text: '곧 새로운 챌린지가 열릴 거예요. 조금만 기다려 주세요.' })}</div>`);
    return;
  }
  render(list, html`${items.map(challengeCard)}`);
}

function showOpenCounts(classes) {
  const counts = new Map();
  for (const c of classes) counts.set(c.labId, (counts.get(c.labId) ?? 0) + 1);
  for (const card of $$('.ptl-topic')) {
    const n = counts.get(card.dataset.lab) ?? 0;
    const chip = $('[data-open-chip]', card);
    if (!chip) continue;
    chip.hidden = n === 0;
    if (n) $('[data-open-text]', card).textContent = `지금 열린 클래스 ${n}개`;
  }
}

async function load() {
  if (classMode) {
    labsEl.setAttribute('aria-busy', 'true');
    samplesEl.hidden = true;
    $('#notice').replaceChildren();
    $('#topicCount').hidden = true;
    render(labsEl, skeleton);
  } else {
    render($('#challengeList'), html`${[0, 1, 2].map(
      () => html`<div class="hl-ch-card hl-ch-card--skeleton" aria-hidden="true"><span class="hl-skeleton hl-ch-card__thumb"></span><div class="hl-ch-card__body"><span class="hl-skeleton hl-skeleton--title"></span><span class="hl-skeleton hl-skeleton--text"></span></div></div>`,
    )}`);
  }
  let labs;
  try {
    ({ labs } = await loadIndex({ force: true }));
  } catch (error) {
    console.error(error);
    const failed = html`<div style="grid-column: 1 / -1">${emptyState({
      iconName: 'alert',
      title: classMode ? '주제 목록을 불러오지 못했어요' : '챌린지 목록을 불러오지 못했어요',
      text: '네트워크 연결을 확인하고 다시 시도해 주세요.',
      action: html`<button class="hl-btn hl-btn--secondary" type="button" data-retry>다시 시도</button>`,
    })}</div>`;
    if (classMode) {
      render(labsEl, failed);
      labsEl.setAttribute('aria-busy', 'false');
    } else {
      render($('#challengeList'), failed);
      $('#challengeList').setAttribute('aria-busy', 'false');
    }
    return;
  }

  // challenges (kind: "challenge") live in the same index but are never class/solo-lab topics: they have their own hub
  const openChallenges = challengeLabs(labs).filter((lab) => lab.status === 'published').length;
  showChallengeCount(openChallenges);
  if (!classMode) return showChallengePreview(labs);

  const classTopics = classLabs(labs);
  const real = classTopics.filter((lab) => lab.status !== 'example');
  const samples = classTopics.filter((lab) => lab.status === 'example');
  const shown = real.length ? real : samples;
  labsEl.setAttribute('aria-busy', 'false');

  if (!shown.length) {
    render(labsEl, html`<div style="grid-column: 1 / -1">${emptyState({
      iconName: 'layers',
      title: '아직 준비된 주제가 없어요',
      text: '곧 새로운 핸즈온이 올라올 거예요. 조금만 기다려 주세요.',
    })}</div>`);
    return;
  }

  $('#topicCount').textContent = `${shown.length}개 주제`;
  $('#topicCount').hidden = false;
  render(labsEl, html`${shown.map(topicCard)}`);
  if (!real.length) {
    render('#notice', banner({ icon: 'info', title: '지금은 예시 주제만 있어요', text: '실제 주제는 준비되는 대로 이곳에 추가돼요. 예시로 흐름을 미리 체험해 보세요.' }));
  } else if (samples.length) {
    $('#samplesTitle').textContent = `예시 주제 ${samples.length}개 보기`;
    render('#sampleLabs', html`${samples.map(topicCard)}`);
    samplesEl.hidden = false;
  }

  api.classes
    .listOpen()
    .then(({ classes }) => showOpenCounts(classes))
    .catch(() => {});
}

on(document, 'click', '[data-retry]', load);
load();
