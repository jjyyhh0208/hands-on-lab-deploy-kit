import { api } from '../assets/js/shared/api-client.js';
import { classModeOn } from '../assets/js/shared/features.js';
import { icon } from '../assets/js/shared/icons.js';
import { $, html, on, raw, render } from '../assets/js/shared/dom.js';
import { loadQuestionTexts } from '../assets/js/shared/question-labels.js';
import { toast } from '../assets/js/shared/ui.js';
import { banner } from '../portal/kit.js';
import { errorView as errorViewOf } from './challenge-model.js';
import {
  HOURLY_ALL,
  bucketLabel,
  categoriesOf,
  categoryChallenges,
  categoryColor,
  categoryName,
  completionRanking,
  dayLabel,
  donutSvg,
  eventsSinceText,
  formatDecimal,
  formatDuration,
  formatNumber,
  formatPercent,
  hasScoredKinds,
  hourlyChartOptions,
  hourlyDays,
  hourlyHasData,
  hourlyRows,
  hourlyTitle,
  kindLabel,
  legendHtml,
  noEventsText,
  periodText,
  pointBucketText,
  quizBucketText,
  quizCard,
  quizChallenges,
  quizTotals,
  rankedChallenges,
  rateText,
  resolveHourly,
  stamp,
  summaryCsv,
  summaryNotes,
  summaryOf,
  summaryTiers,
  summaryTiles,
  timelineSvg,
  unlistedCompletions,
  usersCsv,
} from './report-model.js';
import { SHARE_TITLE, shareHtml } from './report-share.js';

const TOP_QUESTIONS = 10;
const STUCK_TONES = ['s1', 's2', 's3', 's4'];
const KST_MS = 9 * 3_600_000;
const kstToday = (offsetDays = 0) => new Date(Date.now() + KST_MS - offsetDays * 86_400_000).toISOString().slice(0, 10);

/** Hands a text to the browser as a file (CSV with BOM / HTML). */
function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * The report of the instructor page (`?view=report`): participation numbers as tiles, graphs and tables, and the three downloads (anonymous summary CSV,
 * per-user CSV, one-page share summary). Everything on the screen comes from GET /api/admin/report (api.admin.report); the per-user CSV additionally reads
 * the instructor's user list. Counts only — the share page and the summary CSV are built from the same anonymous response.
 */
export function mountReport({ root, labMap }) {
  const s = { report: null, err: null, loading: true, from: '', to: '', texts: new Map(), allQuestions: false, busy: new Set(), gen: 0, hourChoice: '', openCats: new Set() };
  let destroyed = false;
  const offs = [];

  render(
    root,
    html`<div class="adm-stack rp">
      <header class="rp-head">
        <div class="rp-head__copy">
          <span class="kit-eyebrow">리포트</span>
          <h1 class="kit-title">참여 현황 리포트</h1>
          <p class="kit-lead">참여 통계를 그래프와 표로 보고, 파일로 내려받고, 공유용 요약 한 장을 만들 수 있어요.</p>
        </div>
        <form class="rp-period" data-f="period" aria-label="보고 기간">
          <div class="rp-period__fields">
            <label class="rp-field"><span>시작일</span><input class="hl-input" type="date" name="from" data-f="from" /></label>
            <span class="rp-period__dash" aria-hidden="true">~</span>
            <label class="rp-field"><span>종료일</span><input class="hl-input" type="date" name="to" data-f="to" /></label>
          </div>
          <div class="rp-period__chips" role="group" aria-label="기간 빠르게 고르기">
            <button class="rp-chip" type="button" data-act="period" data-range="all">전체 기간</button>
            <button class="rp-chip" type="button" data-act="period" data-range="today">오늘</button>
            <button class="rp-chip" type="button" data-act="period" data-range="yesterday">어제</button>
            <button class="rp-chip rp-chip--icon" type="button" data-act="refresh" aria-label="다시 불러오기">${raw(icon('refresh'))}<span>다시 불러오기</span></button>
          </div>
        </form>
      </header>
      <div data-f="banners"></div>
      <div class="rp-body" data-f="body" aria-busy="true"></div>
    </div>`,
  );

  const f = (name) => $(`[data-f="${name}"]`, root);

  /* ───────── data ───────── */

  async function load() {
    const gen = ++s.gen;
    s.loading = true;
    s.err = null;
    paint();
    try {
      const report = await api.admin.report({ from: s.from, to: s.to });
      if (destroyed || gen !== s.gen) return;
      s.report = report;
      void loadTexts(report, gen);
    } catch (error) {
      if (destroyed || gen !== s.gen) return;
      s.err = error;
    }
    s.loading = false;
    paint();
  }

  /** Question texts (public lab files) for the wrong-answer ranking; a missing one leaves "문제 N". */
  async function loadTexts(report, gen) {
    const kinds = new Map(report.challenges.map((c) => [c.id, c.kind]));
    const ids = [...new Set(report.questions.map((q) => q.challengeId))].filter((id) => !s.texts.has(id));
    if (!ids.length) return;
    await Promise.all(ids.map(async (id) => s.texts.set(id, await loadQuestionTexts(id, kinds.get(id) ?? 'game'))));
    if (!destroyed && gen === s.gen) paint();
  }

  /* ───────── view ───────── */

  const tile = (label, value, unit = '', sub = '') =>
    html`<div class="rp-tile"><span class="rp-tile__label">${label}</span><span class="rp-tile__value"><b>${value}</b>${unit ? html`<small>${unit}</small>` : ''}</span>${sub ? html`<span class="rp-tile__sub">${sub}</span>` : ''}</div>`;

  const distRow = (label, users, max, extra = '') =>
    html`<li class="adm-ch-dist__row"><span class="adm-ch-dist__label">${label}</span><span class="adm-ch-dist__track" aria-hidden="true"><span class="adm-ch-dist__bar" style="width:${users ? Math.max(3, Math.round((users / max) * 100)) : 0}%"></span></span><span class="adm-ch-dist__count"><b>${formatNumber(users)}명</b>${extra ? html`<small>${extra}</small>` : ''}</span></li>`;

  const empty = (text) => html`<p class="rp-empty">${text}</p>`;
  const eventsEmpty = () => empty(noEventsText(s.report));
  const sinceNote = (r) => (eventsSinceText(r) ? html`<p class="rp-note rp-note--since">${raw(icon('info'))}<span>${eventsSinceText(r)}</span></p>` : '');
  const labelOf = (q) => {
    const text = s.texts.get(q.challengeId)?.get(q.qid);
    return text ? `문제 ${q.qid} · ${text}` : `문제 ${q.qid}`;
  };

  function exportCard() {
    const busy = (key) => s.busy.has(key);
    return html`<section class="hl-card rp-export" aria-labelledby="rpExportTitle">
      <div>
        <h2 id="rpExportTitle">내려받기 · 공유</h2>
        <p class="rp-sub">행사가 끝난 뒤에는 여기서 통계를 파일로 받을 수 있어요.</p>
      </div>
      <div class="rp-export__grid">
        <div class="rp-act">
          <div class="rp-act__copy"><b>요약 CSV</b><span>익명 집계 숫자만 있어요. 엑셀에서 한글이 깨지지 않아요.</span></div>
          <div class="rp-act__buttons"><button class="hl-btn hl-btn--secondary" type="button" data-act="dl-summary" ${s.report ? '' : 'disabled'}>${raw(icon('download'))}내려받기</button></div>
        </div>
        <div class="rp-act">
          <div class="rp-act__copy"><b>공유용 요약 한 장</b><span>${SHARE_TITLE} · 파일 하나로 열려요. 인쇄하면 PDF 로 저장돼요. 개인 정보는 없어요.</span></div>
          <div class="rp-act__buttons">
            <button class="hl-btn hl-btn--secondary" type="button" data-act="preview-share" ${s.report ? '' : 'disabled'}>${raw(icon('file'))}미리 보기</button>
            <button class="hl-btn hl-btn--primary" type="button" data-act="dl-share" ${s.report ? '' : 'disabled'}>${raw(icon('download'))}HTML 로 내려받기</button>
          </div>
        </div>
        <div class="rp-act rp-act--private">
          <div class="rp-act__copy"><b>사용자별 표 CSV</b><span>이메일 · 닉네임 · 완주 · 카테고리별 완주 개수 · 포인트 · 상품 수령이 들어 있어요.</span></div>
          <div class="rp-act__buttons">
            <button class="hl-btn hl-btn--secondary" type="button" data-act="dl-users" ${busy('users') ? 'disabled' : ''}>${raw(icon('download'))}${busy('users') ? '불러오는 중…' : '내려받기'}</button>
            <p class="rp-warn">${raw(icon('lock'))}<span>개인정보가 들어 있어요. 보관만 하고 공유하지 마세요.</span></p>
          </div>
        </div>
      </div>
    </section>`;
  }

  /** Overview tiles. With the summary card on top, only what the card does not hold is left here (points handed out, prizes); an older server keeps all six. */
  function tilesBlock(r) {
    const t = r.totals;
    if (summaryOf(r)) {
      return html`<section class="rp-tiles rp-tiles--two" aria-label="포인트와 상품">
        ${tile('지급한 포인트', formatNumber(t.pointsAwarded), '점')}
        ${tile('상품 수령', formatNumber(t.prizesReceived), '명', `아직 ${formatNumber(t.prizesPending)}명`)}
      </section>`;
    }
    return html`<section class="rp-tiles" aria-label="한눈에 보기">
      ${tile('총 사용자', formatNumber(t.users), '명', t.joined !== t.users ? `이 기간에 ${formatNumber(t.joined)}명 가입` : '')}
      ${tile('참여율', formatPercent(t.participationRate), '', `${formatNumber(t.participants)}명이 한 번 이상 시작`)}
      ${tile('1명당 평균 완주', formatDecimal(t.avgCompleted), '개', `완주 합계 ${formatNumber(t.completions)}회`)}
      ${tile('1명당 평균 포인트', formatDecimal(t.avgPoints), '점')}
      ${tile('지급한 포인트', formatNumber(t.pointsAwarded), '점')}
      ${tile('상품 수령', formatNumber(t.prizesReceived), '명', `아직 ${formatNumber(t.prizesPending)}명`)}
    </section>`;
  }

  const periodNow = (r) => html`<p class="rp-period-now" role="status">보고 기간 · <b>${periodText(r)}</b><span>마지막으로 만든 시각 ${r.generatedAtKst} (한국 시간)</span></p>`;

  /** "핵심 성과 요약": five number tiles, the three score steps and the challenges by finished people. Everything comes from report.summary / report.challenges. */
  function summaryCard(r) {
    const notes = summaryNotes(r);
    const ranking = completionRanking(r);
    const peak = Math.max(1, ...ranking.map((c) => c.completed));
    return html`<section class="hl-card rp-sum" aria-labelledby="rpSumTitle">
      <div class="rp-sum__head">
        <h2 id="rpSumTitle">핵심 성과 요약</h2>
        ${periodNow(r)}
      </div>
      <div class="rp-sum__tiles">
        ${summaryTiles(r).map(
          (t) => html`<div class="rp-tile rp-sum-tile" data-sum="${t.id}"><span class="rp-tile__label">${t.label}</span><span class="rp-tile__value"><b>${t.value}</b>${t.unit ? html`<small>${t.unit}</small>` : ''}</span>${t.subs.map((line) => html`<span class="rp-tile__sub">${line}</span>`)}</div>`,
        )}
      </div>
      <div class="rp-fine"><p>${notes.playTime}</p><p>${notes.points}</p></div>
      <div class="rp-sum__block">
        <h3>점수 구간별 인원</h3>
        <div class="rp-tiers" role="list" aria-label="점수 구간별 인원">
          ${summaryTiers(r).map(
            (t) => html`<div class="rp-tier" role="listitem" data-tier="${t.min}"><span class="rp-tier__label">${t.label}</span><span class="rp-tier__value"><b>${formatNumber(t.users)}</b><small>명</small></span><span class="rp-tier__meter" aria-hidden="true"><i style="width:${Math.round(t.share * 100)}%"></i></span><span class="rp-tier__share">${t.shareText}</span></div>`,
          )}
        </div>
        <p class="rp-fine">${notes.tiers}</p>
      </div>
      <div class="rp-sum__block">
        <h3>챌린지별 완료 인원</h3>
        <p class="rp-fine">완료한 사람이 많은 순서예요. 막대는 가장 많이 완료한 챌린지를 기준으로 그렸고, 작은 글씨는 시작한 사람이에요. ${notes.completion}</p>
        ${ranking.length
          ? html`<ol class="rp-rank" style="--rows:${Math.ceil(ranking.length / 2)}" aria-label="챌린지별 완료 인원">${ranking.map(
              (c) => html`<li class="rp-rank__row" data-id="${c.id}"><span class="rp-rank__no">${c.rank ?? '-'}</span><span class="rp-rank__name">${c.title}${c.kind !== 'click' ? html`<em class="rp-rank__tag">만점</em>` : ''}</span><span class="rp-rank__track" aria-hidden="true"><i style="width:${c.completed ? Math.max(2, Math.round((c.completed / peak) * 100)) : 0}%"></i></span><span class="rp-rank__num"><b>${formatNumber(c.completed)}명</b><small>시작 ${formatNumber(c.started)}명</small></span></li>`,
            )}</ol>`
          : empty('아직 챌린지가 없어요')}
      </div>
    </section>`;
  }

  function timelineBlock(r) {
    if (!r.hourly) {
      // an older server without `hourly`: the previous day / hour line chart
      const legacy = r.timeline.unit === 'hour';
      return html`<section class="hl-card rp-panel" aria-labelledby="rpTimeTitle">
        <div class="rp-panel__head">
          <div>
            <h2 id="rpTimeTitle">시간 흐름</h2>
            <p class="rp-sub">${legacy ? '시간대별' : '날짜별'}로 가입한 사람, 시작한 사람, 완주한 횟수예요. (한국 시간)</p>
          </div>
          ${r.timeline.buckets.length ? html`<div class="rp-legend">${raw(legendHtml())}</div>` : ''}
        </div>
        ${r.timeline.buckets.length ? raw(timelineSvg(r.timeline)) : empty(r.period.from || r.period.to ? '이 기간에는 아직 기록이 없어요' : '아직 기록이 없어요')}
      </section>`;
    }
    const days = hourlyDays(r);
    const view = resolveHourly(r, s.hourChoice);
    const rows = hourlyRows(r, view);
    const options = hourlyChartOptions(r, `시간대별 그래프 — ${hourlyTitle(view)}`);
    return html`<section class="hl-card rp-panel" aria-labelledby="rpTimeTitle">
      <div class="rp-panel__head">
        <div>
          <h2 id="rpTimeTitle">시간 흐름 · 시간대별</h2>
          <p class="rp-sub">하루를 0시~23시 24칸으로 나눠서 가입한 사람, 시작한 횟수, 완주한 횟수${r.events.available ? ', 접속한 사람' : ''}을 보여 줘요. (한국 시간)</p>
        </div>
        ${days.length
          ? html`<label class="rp-field rp-hourday"><span>날짜 고르기</span><select class="hl-select" data-ctl="hourday">${days.map((d) => html`<option value="${d}" ${view.mode === 'day' && view.date === d ? 'selected' : ''}>${dayLabel(d)}</option>`)}<option value="${HOURLY_ALL}" ${view.mode === 'all' ? 'selected' : ''}>전체 기간 합산</option></select></label>`
          : ''}
      </div>
      ${hourlyHasData(rows)
        ? html`<div class="rp-legend">${raw(legendHtml(options.series))}</div>${raw(timelineSvg({ buckets: rows }, options))}${view.mode === 'all' ? html`<p class="rp-note">날짜마다 센 값을 시간대별로 더한 그래프예요. 어느 시간대에 사람이 몰리는지 볼 때 쓰세요. 접속한 사람은 날짜마다 센 사람 수를 더한 값이에요.</p>` : ''}`
        : empty(r.period.from || r.period.to ? '이 기간에는 아직 기록이 없어요' : '아직 기록이 없어요')}
    </section>`;
  }

  /** One challenge table (the columns of the old 챌린지별 현황): the rows are the entries of `report.challenges`, so the numbers are the same wherever they are shown. */
  function challengeTable(list) {
    return html`<div class="rp-table-wrap"><table class="rp-table">
      <thead><tr><th scope="col">전체 순위</th><th scope="col" class="l">챌린지</th><th scope="col" class="l">유형</th><th scope="col">시작</th><th scope="col">완주·만점</th><th scope="col" class="rp-rate-col">완주율</th><th scope="col">평균 시간</th><th scope="col">중앙값</th></tr></thead>
      <tbody>${list.map(
        (c) => html`<tr>
          <td>${c.popularityRank ?? '-'}</td>
          <td class="l rp-name">${c.title}</td>
          <td class="l"><span class="hl-chip ${c.kind === 'click' ? 'hl-chip--outline' : 'hl-chip--violet'}">${kindLabel(c.kind)}</span></td>
          <td>${formatNumber(c.started)}명</td>
          <td>${formatNumber(c.completed)}명</td>
          <td class="rp-rate-col"><span class="rp-meter" aria-hidden="true"><i style="width:${Math.round(c.completionRate * 100)}%"></i></span><span>${formatPercent(c.completionRate)}</span></td>
          <td>${formatDuration(c.avgSeconds)}</td>
          <td>${formatDuration(c.p50Seconds)}</td>
        </tr>`,
      )}</tbody>
    </table></div>`;
  }

  const catBar = (c, share, num, sub = '') =>
    html`<li class="rp-cat-bar"><span class="rp-cat-bar__name"><em class="rp-dot" style="background:${categoryColor(c.id)}"></em>${categoryName(c)}</span><span class="rp-cat-bar__track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round(share * 100)))}%;background:${categoryColor(c.id)}"></i></span><span class="rp-cat-bar__num"><b>${num}</b>${sub ? html`<small>${sub}</small>` : ''}</span></li>`;

  function categoryRow(r, c) {
    const open = s.openCats.has(c.id);
    const list = categoryChallenges(r, c);
    const missing = unlistedCompletions(r, c);
    return html`<tbody class="rp-cat" data-cat="${c.id}">
      <tr class="rp-cat__row">
        <th scope="row" class="l"><button class="rp-cat__toggle" type="button" data-act="toggle-cat" data-cat="${c.id}" aria-expanded="${String(open)}" aria-controls="rpCat-${c.id}"><span class="rp-cat__chev" aria-hidden="true">${raw(icon('chevron-right'))}</span><em class="rp-dot" style="background:${categoryColor(c.id)}"></em><span class="rp-cat__name"><b>${categoryName(c)}</b><small>챌린지 ${formatNumber(c.challengeCount)}개</small></span></button></th>
        <td>${formatNumber(c.completions)}회</td>
        <td>${formatPercent(c.completionShare)}</td>
        <td>${formatNumber(c.completedUsers)}명${hasScoredKinds(r, c) ? html`<small class="rp-cat__sub">점수 있는 사람 ${formatNumber(c.scoredUsers)}명</small>` : ''}</td>
        <td>${formatNumber(c.startedUsers)}명</td>
        <td>${rateText(c.completionRate, c.startedUsers)}</td>
        <td>${c.avgPerChallenge === null ? '-' : `${formatDecimal(c.avgPerChallenge)}명`}</td>
        <td>${rateText(c.avgCompletionRate, c.startedUsers)}</td>
        <td>${formatNumber(c.pointsAwarded)}점</td>
      </tr>
      <tr class="rp-cat__detail" id="rpCat-${c.id}" ${open ? '' : 'hidden'}>
        <td colspan="9"><div class="rp-cat__body">
          ${list.length ? challengeTable(list) : empty('이 카테고리에는 아직 챌린지가 없어요')}
          ${hasScoredKinds(r, c) ? html`<p class="rp-note">완주는 만점이에요. 점수가 한 번이라도 있는 사람(참여)은 ${formatNumber(c.scoredUsers)}명이에요.</p>` : ''}
          ${missing ? html`<p class="rp-note">지금 목록에 없는 챌린지의 완주 ${formatNumber(missing)}회가 이 카테고리 숫자에 들어 있어요.</p>` : ''}
        </div></td>
      </tr>
    </tbody>`;
  }

  /** The categories: ring + bars of the completions, a per-challenge comparison and one folding row per category with ALL of its challenges inside. */
  function categoryBlock(r) {
    const cats = categoriesOf(r);
    if (!cats.length) {
      // a server that does not send `categories` yet: the plain challenge table
      return html`<section class="hl-card rp-panel" aria-labelledby="rpChTitle"><div><h2 id="rpChTitle">챌린지별 현황</h2><p class="rp-sub">시작한 사람이 많은 순서예요. 게임과 시험은 만점을 받은 사람을 완주로 세요.</p></div>${r.challenges.length ? challengeTable(rankedChallenges(r)) : empty('아직 챌린지 기록이 없어요')}</section>`;
    }
    const total = cats.reduce((n, c) => n + c.completions, 0);
    const maxAvg = Math.max(0, ...cats.map((c) => c.avgPerChallenge ?? 0));
    const allOpen = cats.every((c) => s.openCats.has(c.id));
    return html`<section class="hl-card rp-panel" aria-labelledby="rpCatTitle">
      <div class="rp-panel__head">
        <div>
          <h2 id="rpCatTitle">챌린지 카테고리별 완주</h2>
          <p class="rp-sub">사람들이 어느 카테고리를 주로 완주했는지 보여 줘요. 완주는 따라 하기는 끝까지 한 것, 게임 · 시험(퀴즈)은 만점이에요.</p>
          <p class="rp-sub">카테고리마다 챌린지 개수가 달라서 완주 횟수만 보면 개수가 많은 쪽이 유리해요. 챌린지 1개당 수치로도 비교해 보세요. 표에서 카테고리 이름을 누르면 그 안의 챌린지별 현황이 펼쳐져요.</p>
        </div>
        <button class="hl-btn hl-btn--ghost hl-btn--sm" type="button" data-act="toggle-all-cats">${allOpen ? '모두 접기' : '모두 펼치기'}</button>
      </div>
      <div class="rp-cat-viz">
        <div class="rp-cat-viz__a">
          <h3>완주 횟수와 비중</h3>
          <div class="rp-cat-viz__row">
            <div class="rp-donut-wrap">${raw(donutSvg(cats))}</div>
            <ul class="rp-cat-bars" aria-label="카테고리별 완주 횟수와 비중">${cats.map((c) => catBar(c, total ? c.completions / total : 0, `${formatNumber(c.completions)}회`, formatPercent(c.completionShare)))}</ul>
          </div>
          ${total === 0 ? html`<p class="rp-note">아직 완주한 기록이 없어요.</p>` : ''}
        </div>
        <div class="rp-cat-viz__b">
          <h3>챌린지 1개당 평균 완주 인원</h3>
          <ul class="rp-cat-bars" aria-label="챌린지 1개당 평균 완주 인원">${cats.map((c) => catBar(c, maxAvg > 0 ? (c.avgPerChallenge ?? 0) / maxAvg : 0, c.avgPerChallenge === null ? '-' : `${formatDecimal(c.avgPerChallenge)}명`, `챌린지 ${formatNumber(c.challengeCount)}개`))}</ul>
          <p class="rp-note">1개당 평균 완주 인원 = 완주 횟수 ÷ 챌린지 수예요. 평균 완주 비율 = 완주 횟수 ÷ (챌린지 수 × 시작한 사람)이라서, 시작한 사람이 챌린지를 평균 몇 %나 끝냈는지 알 수 있어요.</p>
        </div>
      </div>
      <div class="rp-table-wrap"><table class="rp-table rp-cat-table">
        <thead><tr><th scope="col" class="l">카테고리</th><th scope="col">완주 횟수</th><th scope="col">비중</th><th scope="col">완주한 사람</th><th scope="col">시작한 사람</th><th scope="col">완주율</th><th scope="col">1개당 평균 완주</th><th scope="col">평균 완주 비율</th><th scope="col">지급 포인트</th></tr></thead>
        ${cats.map((c) => categoryRow(r, c))}
      </table></div>
    </section>`;
  }

  function stuckList(r) {
    const rows = r.challenges.filter((c) => c.dropoff && c.dropoff.reduce((sum, d) => sum + d.users, 0) > 0);
    if (!rows.length) return empty('끝내지 못한 사람이 아직 없어요');
    const labels = rows[0].dropoff.map((d) => d.label);
    return html`<div class="rp-legend rp-legend--stuck">${labels.map((l, i) => html`<span class="rp-legend__item"><em class="rp-sw rp-sw--${STUCK_TONES[i]}"></em>${l}까지 진행</span>`)}</div>
      <ul class="rp-stuck">${rows.map((c) => {
        const total = c.dropoff.reduce((sum, d) => sum + d.users, 0);
        return html`<li class="rp-stuck__row">
          <div class="rp-stuck__top"><span class="rp-name">${c.title}</span><small>끝내지 못한 ${formatNumber(total)}명</small></div>
          <div class="rp-stack" role="img" aria-label="${`${c.title}: ${c.dropoff.map((d) => `${d.label} ${d.users}명`).join(', ')}`}">${c.dropoff.map((d, i) => (d.users ? html`<i class="rp-seg rp-seg--${STUCK_TONES[i]}" style="width:${(d.users / total) * 100}%">${d.users}</i>` : ''))}</div>
        </li>`;
      })}</ul>`;
  }

  function scoreCards(r) {
    const rows = r.challenges.filter((c) => c.score && c.started > 0);
    if (!rows.length) return empty('게임·시험 기록이 아직 없어요');
    return html`<div class="rp-scores">${rows.map((c) => {
      const max = Math.max(1, ...c.score.distribution.map((d) => d.users));
      return html`<article class="rp-score">
        <div class="rp-score__top"><span class="rp-name">${c.title}</span><span class="hl-chip hl-chip--violet">${kindLabel(c.kind)}</span></div>
        <dl class="rp-score__nums">
          <div><dt>참가</dt><dd>${formatNumber(c.started)}명</dd></div>
          <div><dt>만점</dt><dd>${formatNumber(c.score.perfect)}명 · ${formatPercent(c.score.perfectRate)}</dd></div>
          <div><dt>평균 점수</dt><dd>${formatDecimal(c.score.avg)} / ${c.score.total}</dd></div>
        </dl>
        <div class="rp-hist" role="img" aria-label="${`${c.title} 점수 분포: ${c.score.distribution.map((d) => `${d.score}점 ${d.users}명`).join(', ')}`}">
          ${c.score.distribution.map((d) => html`<span class="rp-hist__col" title="${`${d.score}점 · ${d.users}명`}"><i style="height:${d.users ? Math.max(6, Math.round((d.users / max) * 100)) : 0}%"></i><small>${d.score}</small></span>`)}
        </div>
      </article>`;
    })}</div>`;
  }

  /** The quiz category: every quiz challenge (also with nobody), people by best score in points, and the points of one person added over all quizzes. */
  function quizPanel(r) {
    if (!categoriesOf(r).length) {
      // a server that does not send `categories` yet: the old game / exam cards
      return html`<section class="hl-card rp-panel" aria-labelledby="rpScoreTitle"><div><h2 id="rpScoreTitle">게임 · 시험 점수</h2><p class="rp-sub">사람마다 가장 높은 점수를 기준으로 점수별 사람 수를 보여 줘요.</p></div>${scoreCards(r)}</section>`;
    }
    const cards = quizChallenges(r).map(quizCard);
    const totals = quizTotals(r);
    const maxTotal = Math.max(1, ...totals.distribution.map((d) => d.users));
    const card = (q) => {
      const peak = Math.max(1, ...q.bars.map((b) => b.users));
      return html`<article class="rp-score rp-quiz">
        <div class="rp-score__top"><span class="rp-name">${q.title}</span><span class="hl-chip hl-chip--violet">${kindLabel(q.kind)}</span></div>
        <dl class="rp-score__nums">
          <div><dt>참가</dt><dd>${formatNumber(q.started)}명</dd></div>
          <div><dt>만점</dt><dd>${formatNumber(q.perfect)}명 · ${formatPercent(q.perfectRate)}</dd></div>
          <div><dt>평균 점수</dt><dd>${formatDecimal(q.avgPoints)} / ${formatNumber(q.maxPoints)}점</dd></div>
        </dl>
        ${q.bars.length
          ? html`<div class="rp-hist" role="img" aria-label="${`${q.title} 점수 분포: ${q.bars.map((b) => `${b.points}점 ${b.users}명`).join(', ')}`}">
              ${q.bars.map((b) => html`<span class="rp-hist__col" title="${`${b.points}점 · ${b.users}명`}"><em class="rp-hist__n">${b.users || ''}</em><i style="height:${b.users ? Math.max(6, Math.round((b.users / peak) * 100)) : 0}%"></i><small>${b.points}</small></span>`)}
            </div>`
          : html`<p class="rp-sub">점수 분포가 없는 챌린지예요.</p>`}
      </article>`;
    };
    return html`<section class="hl-card rp-panel" aria-labelledby="rpQuizTitle">
      <div><h2 id="rpQuizTitle">퀴즈 점수 분포</h2><p class="rp-sub">퀴즈 카테고리의 챌린지마다, 사람별 가장 높은 점수를 기준으로 점수별 사람 수를 보여 줘요. 막대 밑의 숫자는 점수(점)예요. 아직 아무도 하지 않은 퀴즈는 0명으로 보여요.</p></div>
      ${cards.length ? html`<div class="rp-scores">${cards.map(card)}</div>` : empty('퀴즈 챌린지가 아직 없어요')}
      <div class="rp-quiz-total">
        <h3>퀴즈 전체 합산 점수 분포</h3>
        <p class="rp-sub">사람마다 퀴즈 점수를 모두 더한 값이에요${totals.maxPoints ? ` (최대 ${formatNumber(totals.maxPoints)}점)` : ''}. 퀴즈를 시작한 ${formatNumber(totals.participants)}명이 대상이고, 평균은 ${formatDecimal(totals.avgPoints)}점이에요.</p>
        ${totals.distribution.length ? html`<ul class="adm-ch-dist" aria-label="퀴즈 합산 점수 구간별 사람 수">${totals.distribution.map((d) => distRow(quizBucketText(d), d.users, maxTotal))}</ul>` : empty('퀴즈 챌린지가 아직 없어요')}
      </div>
    </section>`;
  }

  function questionList(r) {
    if (!r.events.available || !r.questions.length) return eventsEmpty();
    const shown = s.allQuestions ? r.questions : r.questions.slice(0, TOP_QUESTIONS);
    return html`${sinceNote(r)}<ol class="rp-qs">${shown.map(
      (q) => html`<li class="rp-q">
        <span class="rp-q__rank">${q.rank}</span>
        <span class="rp-q__text"><b>${labelOf(q)}</b><small>${q.challengeTitle}</small></span>
        <span class="rp-q__bar" aria-hidden="true"><i style="width:${Math.round(q.wrongRate * 100)}%"></i></span>
        <span class="rp-q__num"><b>${formatPercent(q.wrongRate)}</b><small>${q.wrong}/${q.attempts}</small></span>
      </li>`,
    )}</ol>${r.questions.length > TOP_QUESTIONS ? html`<button class="hl-btn hl-btn--ghost hl-btn--sm rp-more" type="button" data-act="toggle-questions" aria-expanded="${String(s.allQuestions)}">${s.allQuestions ? '상위 10개만 보기' : `전체 ${r.questions.length}개 보기`}</button>` : ''}`;
  }

  function distPanels(r) {
    const { completed, points } = r.distributions;
    const maxA = Math.max(1, ...completed.map((d) => d.users));
    const maxB = Math.max(1, ...points.map((d) => d.users));
    return html`<div class="rp-split">
      <section class="hl-card rp-panel" aria-labelledby="rpDistA">
        <div><h2 id="rpDistA">완주 개수별 사용자</h2><p class="rp-sub">챌린지를 몇 개 끝냈는지 사람 수로 나눠 봤어요.</p></div>
        <ul class="adm-ch-dist" aria-label="완주 개수별 사용자 수">${completed.map((d) => distRow(`${d.count}개${d.count === completed.length - 1 && completed.length > 1 ? ' 이상' : ''}`, d.users, maxA))}</ul>
      </section>
      <section class="hl-card rp-panel" aria-labelledby="rpDistB">
        <div><h2 id="rpDistB">포인트 구간별 사용자</h2><p class="rp-sub">가진 포인트를 구간별로 나눠 봤어요.</p></div>
        <ul class="adm-ch-dist" aria-label="포인트 구간별 사용자 수">${points.map((d) => distRow(pointBucketText(d), d.users, maxB))}</ul>
      </section>
    </div>`;
  }

  function activityPanel(r) {
    const e = r.events;
    if (!e.available) return eventsEmpty();
    const maxDay = Math.max(1, ...e.dailyAccess.map((d) => d.users));
    return html`${sinceNote(r)}<div class="rp-activity">
      <div class="rp-act-col">
        <h3>날짜별 접속</h3>
        ${e.dailyAccess.length ? html`<ul class="adm-ch-dist" aria-label="날짜별 접속한 사용자 수">${e.dailyAccess.map((d) => distRow(bucketLabel(d.date), d.users, maxDay, `${d.logins}회`))}</ul>` : empty('접속 기록이 아직 없어요')}
        ${e.returning.loginUsers ? html`<p class="rp-note">접속한 ${formatNumber(e.returning.loginUsers)}명 중 <b>${formatNumber(e.returning.returningUsers)}명</b>(${formatPercent(e.returning.returningUsers / e.returning.loginUsers)})이 이틀 이상 다시 접속했어요.</p>` : ''}
      </div>
      <div class="rp-act-col">
        <h3>다시 시도</h3>
        ${e.retries.length
          ? html`<div class="rp-table-wrap"><table class="rp-table rp-table--sm"><thead><tr><th scope="col" class="l">챌린지</th><th scope="col">시작 횟수</th><th scope="col">시작한 사람</th><th scope="col">2번 이상</th></tr></thead><tbody>${e.retries.map((x) => html`<tr><td class="l rp-name">${x.challengeTitle}</td><td>${formatNumber(x.runStarts)}회</td><td>${formatNumber(x.users)}명</td><td>${formatNumber(x.retryUsers)}명</td></tr>`)}</tbody></table></div>`
          : empty('다시 시도 기록이 아직 없어요')}
        <h3>게임 한 판 결과</h3>
        ${e.plays.length
          ? html`<div class="rp-table-wrap"><table class="rp-table rp-table--sm"><thead><tr><th scope="col" class="l">챌린지</th><th scope="col">판 수</th><th scope="col">평균 맞힌 수</th><th scope="col">만점</th><th scope="col">실패</th></tr></thead><tbody>${e.plays.map((x) => html`<tr><td class="l rp-name">${x.challengeTitle}</td><td>${formatNumber(x.plays)}판</td><td>${formatDecimal(x.avgScore)}</td><td>${formatNumber(x.perfect)}</td><td>${x.kind === 'exam' ? '-' : formatNumber(x.over)}</td></tr>`)}</tbody></table></div>`
          : empty('게임 기록이 아직 없어요')}
      </div>
    </div>`;
  }

  function bodyView() {
    const r = s.report;
    if (!r) {
      return html`<div class="adm-stack" aria-hidden="true"><span class="hl-skeleton" style="height: 150px; border-radius: 24px"></span><span class="hl-skeleton" style="height: 220px; border-radius: 24px"></span><span class="hl-skeleton" style="height: 320px; border-radius: 24px"></span></div>`;
    }
    return html`
      ${summaryOf(r) ? html`${summaryCard(r)}${exportCard()}` : html`${exportCard()}${periodNow(r)}`}
      ${tilesBlock(r)}
      ${timelineBlock(r)}
      ${categoryBlock(r)}
      <section class="hl-card rp-panel" aria-labelledby="rpStuckTitle"><div><h2 id="rpStuckTitle">끝내지 못한 사람은 어디까지 갔을까요</h2><p class="rp-sub">따라 하기 챌린지를 시작했지만 끝내지 못한 사람이 전체 진행의 어느 구간에 있는지 보여 줘요. 막히는 지점을 찾을 때 쓰세요.</p></div>${stuckList(r)}</section>
      ${quizPanel(r)}
      <section class="hl-card rp-panel" aria-labelledby="rpQTitle"><div><h2 id="rpQTitle">문제별 오답률 순위</h2><p class="rp-sub">게임 · 시험 문제 중 틀린 비율이 높은 순서예요.</p></div>${questionList(r)}</section>
      ${distPanels(r)}
      <section class="hl-card rp-panel" aria-labelledby="rpActTitle"><div><h2 id="rpActTitle">접속과 다시 시도</h2><p class="rp-sub">날짜별로 몇 명이 접속했는지, 같은 챌린지를 다시 시작한 사람이 얼마나 되는지 보여 줘요.</p></div>${activityPanel(r)}</section>
    `;
  }

  function paint() {
    if (destroyed) return;
    const err = s.err ? errorViewOf(s.err, { classMode: classModeOn() }) : null;
    render(
      f('banners'),
      err
        ? banner({
            tone: 'error',
            icon: 'alert',
            title: err.title,
            text: s.report ? `${err.text} 마지막으로 받은 리포트를 보여 드리고 있어요.` : err.text,
            action: html`<button class="hl-btn hl-btn--secondary hl-btn--sm" type="button" data-act="refresh">지금 다시 시도</button>`,
          })
        : '',
    );
    const body = f('body');
    body.setAttribute('aria-busy', String(s.loading));
    const active = document.activeElement;
    const focusKey =
      active instanceof HTMLElement && body.contains(active)
        ? active.dataset.ctl
          ? `[data-ctl="${active.dataset.ctl}"]`
          : active.dataset.act
            ? `[data-act="${active.dataset.act}"]${active.dataset.cat ? `[data-cat="${active.dataset.cat}"]` : ''}`
            : null
        : null;
    // an offline/off screen has nothing to show until the first report arrives
    if (!s.report && s.err) render(body, '');
    else render(body, bodyView());
    if (focusKey) $(focusKey, body)?.focus({ preventScroll: true });
  }

  /* ───────── actions ───────── */

  function applyPeriod() {
    f('from').value = s.from;
    f('to').value = s.to;
    return load();
  }

  async function allUsers() {
    const rows = [];
    let cursor;
    do {
      const page = await api.admin.listUsers({ sort: 'createdAt', limit: 100, cursor });
      rows.push(...page.users);
      cursor = page.nextCursor;
    } while (cursor && !destroyed);
    return rows;
  }

  async function act(name) {
    if (name === 'dl-summary' && s.report) {
      saveFile(`챌린지랩-사용현황-요약-${stamp(s.report)}.csv`, summaryCsv(s.report, { hourChoice: s.hourChoice }), 'text/csv;charset=utf-8');
      toast('요약 CSV 를 내려받았어요', { tone: 'success' });
    } else if (name === 'dl-share' && s.report) {
      saveFile(`챌린지랩-사용현황-리포트-${stamp(s.report)}.html`, shareHtml(s.report, { hourChoice: s.hourChoice }), 'text/html;charset=utf-8');
      toast('공유용 요약을 내려받았어요', { tone: 'success' });
    } else if (name === 'preview-share' && s.report) {
      const url = URL.createObjectURL(new Blob([shareHtml(s.report, { hourChoice: s.hourChoice })], { type: 'text/html;charset=utf-8' }));
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else if (name === 'dl-users') {
      s.busy.add('users');
      paint();
      try {
        const rows = await allUsers();
        saveFile(`챌린지랩-사용자별-개인정보포함-${stamp(s.report ?? { generatedAtKst: kstToday() })}.csv`, usersCsv(rows, (id) => labMap.get(id)?.title ?? id, (id) => labMap.get(id)?.category), 'text/csv;charset=utf-8');
        toast(`사용자 ${formatNumber(rows.length)}명을 내려받았어요. 개인정보가 들어 있어요`, { tone: 'success' });
      } catch (error) {
        toast(errorViewOf(error, { classMode: false }).title, { tone: 'error' });
      }
      s.busy.delete('users');
      if (!destroyed) paint();
    } else if (name === 'toggle-questions') {
      s.allQuestions = !s.allQuestions;
      paint();
    } else if (name === 'toggle-all-cats' && s.report) {
      const ids = categoriesOf(s.report).map((c) => c.id);
      const open = !ids.every((id) => s.openCats.has(id));
      for (const id of ids) setCatOpen(id, open);
      paint();
    } else if (name === 'refresh') {
      await load();
    }
  }

  /** Opens or folds one category row. Only the row itself is touched (no repaint), so the focus stays on its button. */
  function setCatOpen(id, open) {
    if (open) s.openCats.add(id);
    else s.openCats.delete(id);
    $(`[data-act="toggle-cat"][data-cat="${id}"]`, root)?.setAttribute('aria-expanded', String(open));
    const detail = $(`#rpCat-${id}`, root);
    if (detail) detail.hidden = !open;
  }

  offs.push(
    on(root, 'click', '[data-act]', (event, el) => {
      const name = el.dataset.act;
      if (name === 'period') {
        const range = el.dataset.range;
        s.from = range === 'today' ? kstToday() : range === 'yesterday' ? kstToday(1) : '';
        s.to = range === 'today' ? kstToday() : range === 'yesterday' ? kstToday(1) : '';
        void applyPeriod();
        return;
      }
      if (name === 'toggle-cat') {
        setCatOpen(el.dataset.cat, !s.openCats.has(el.dataset.cat));
        return;
      }
      void act(name);
    }),
    on(root, 'change', '[data-ctl="hourday"]', (event, el) => {
      s.hourChoice = el.value;
      paint();
    }),
  );
  const onDate = () => {
    s.from = f('from').value;
    s.to = f('to').value;
    if (s.from && s.to && s.from > s.to) {
      toast('시작일이 종료일보다 늦어요', { tone: 'error' });
      return;
    }
    void load();
  };
  f('from').addEventListener('change', onDate);
  f('to').addEventListener('change', onDate);
  f('period').addEventListener('submit', (event) => event.preventDefault());

  void load();

  return {
    destroy() {
      destroyed = true;
      for (const off of offs) off();
    },
  };
}
