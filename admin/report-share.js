/*
 * The one-page summary to share: ONE self-contained HTML file built only from the anonymous report (GET /api/admin/report). No script, no link, no web font,
 * no image file and no request of any kind; the charts are inline SVG; printing it (Ctrl+P → PDF) gives A4 pages. Nothing personal can be in it — the report
 * itself has no e-mail, nickname or user id (tests/pages/report-share.test.mjs checks the file for exactly that).
 */

import { escapeHtml } from '../assets/js/shared/dom.js';
import {
  bucketLabel,
  categoriesOf,
  categoryChallenges,
  categoryColor,
  categoryName,
  completionRanking,
  donutSvg,
  eventsSinceText,
  formatDecimal,
  formatDuration,
  formatNumber,
  formatPercent,
  hasScoredKinds,
  hourlyChartOptions,
  hourlyDays,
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
  summaryNotes,
  summaryOf,
  summaryTiers,
  summaryTiles,
  timelineSvg,
  unlistedCompletions,
} from './report-model.js';

export const SHARE_TITLE = '챌린지 랩 사용 현황 리포트';
const TOP_QUESTIONS = 10;
const STUCK_COLORS = ['var(--rp-s1)', 'var(--rp-s2)', 'var(--rp-s3)', 'var(--rp-s4)'];

const CSS = `
:root { color-scheme: light; --ink: #0b1b3f; --ink2: #3a4a6e; --ink3: #5b6a90; --line: #dde3f0; --soft: #f4f6fb; --blue: #0f6cbd; --violet: #6b4fe0; --green: #0f8a4f; --warn: #b86e00;
  --rp-c1: #0f6cbd; --rp-c2: #6b4fe0; --rp-c3: #0f8a4f; --rp-c4: #b86e00; --rp-grid: #e3e8f3; --rp-ink: #0b1b3f; --rp-ink3: #5b6a90; --rp-s1: #c7d6f3; --rp-s2: #8fb0ea; --rp-s3: #4f86d9; --rp-s4: #1f56b8;
  --rp-k1: #0f6cbd; --rp-k2: #6b4fe0; --rp-k3: #0f8a4f; --rp-k4: #c24ab7; --rp-k5: #7a869f; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #eef1f8; color: var(--ink); font: 15px/1.6 'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', system-ui, sans-serif; word-break: keep-all; overflow-wrap: break-word; }
main { max-width: 960px; margin: 0 auto; padding: 36px 28px 56px; display: grid; gap: 22px; }
header.cover { display: grid; gap: 6px; padding: 28px 30px; border-radius: 24px; color: #fff; background: linear-gradient(110deg, #0f6cbd, #6b4fe0 62%, #c24ab7); }
header.cover h1 { margin: 0; font-size: 30px; line-height: 1.25; letter-spacing: -0.02em; }
header.cover p { margin: 0; font-size: 14px; opacity: 0.95; }
section { display: grid; gap: 14px; padding: 24px 26px; border-radius: 22px; background: #fff; box-shadow: 0 1px 3px rgb(14 30 70 / 0.08); break-inside: avoid; }
section h2 { margin: 0; font-size: 19px; letter-spacing: -0.01em; }
section .lead { margin: -6px 0 0; color: var(--ink3); font-size: 13.5px; }
.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.tile { display: grid; gap: 6px; padding: 16px 18px; border-radius: 16px; background: var(--soft); }
.tile span { font-size: 13px; font-weight: 600; color: var(--ink3); }
.tile b { font-size: 28px; line-height: 1.1; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.tile b small { font-size: 14px; font-weight: 700; color: var(--ink3); margin-left: 3px; }
.tile i { font-style: normal; font-size: 12.5px; color: var(--ink3); }
.tiles.five { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.tiles.five .tile { align-content: start; padding: 14px 14px 16px; }
.tiles.five .tile > span:first-child { min-height: 2.7em; line-height: 1.35; }
.tiles.five .tile b { font-size: 24px; }
.tiles.five .tile i { font-size: 12px; line-height: 1.4; }
.tiles.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.fine { margin: 0; color: var(--ink3); font-size: 12.5px; line-height: 1.55; }
.sumblock { display: grid; gap: 10px; }
.sumblock h3 { margin: 0; font-size: 14.5px; }
.tiers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.tier { display: grid; gap: 7px; padding: 14px 16px 15px; border-radius: 16px; background: var(--soft); }
.tier span { font-size: 13px; font-weight: 600; color: var(--ink3); }
.tier b { font-size: 26px; line-height: 1.1; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.tier b small { font-size: 14px; font-weight: 700; color: var(--ink3); margin-left: 3px; }
.tier .meter { display: block; width: 100%; margin: 0; }
.tier i { font-style: normal; font-size: 12.5px; color: var(--ink3); }
.rank { display: grid; grid-auto-flow: column; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 26px; margin: 0; padding: 0; list-style: none; }
.rank li { display: grid; grid-template-columns: 22px minmax(0, 2fr) minmax(30px, 0.7fr) auto; align-items: center; gap: 9px; min-height: 30px; padding: 3px 0; border-bottom: 1px solid var(--line); font-size: 13px; break-inside: avoid; }
.rank li > em { text-align: right; font-style: normal; font-weight: 800; color: var(--ink3); font-variant-numeric: tabular-nums; }
.rank li > span:first-of-type { font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.rank li .tag { display: inline-block; margin-left: 6px; padding: 0 7px; border-radius: 999px; background: var(--soft); color: var(--ink2); font-size: 11px; font-weight: 700; line-height: 1.6; white-space: nowrap; }
.rank li .track { display: block; height: 8px; border-radius: 999px; background: var(--rp-grid); overflow: hidden; }
.rank li .track > i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--blue), var(--violet)); }
.rank li > b { white-space: nowrap; font-variant-numeric: tabular-nums; text-align: right; }
.rank li > b small { margin-left: 6px; color: var(--ink3); font-size: 11.5px; font-weight: 600; }
table { width: 100%; border-collapse: collapse; font-size: 13.5px; font-variant-numeric: tabular-nums; }
th, td { padding: 9px 8px; text-align: right; border-bottom: 1px solid var(--line); vertical-align: middle; }
td { white-space: nowrap; }
th { font-size: 12.5px; font-weight: 700; color: var(--ink3); line-height: 1.3; }
th:first-child, td:first-child, th.l, td.l { text-align: left; }
td.name { text-align: left; font-weight: 600; white-space: normal; }
table.cat th, table.cat td { padding: 9px 6px; }
td small { color: var(--ink3); font-weight: 600; font-size: 11.5px; }
tr { break-inside: avoid; }
.chip { display: inline-block; padding: 1px 9px; border-radius: 999px; background: var(--soft); color: var(--ink2); font-size: 12px; font-weight: 700; white-space: nowrap; }
.meter { display: inline-block; width: 74px; height: 8px; margin-right: 8px; border-radius: 999px; background: var(--rp-grid); vertical-align: middle; overflow: hidden; }
.meter > i { display: block; height: 100%; border-radius: inherit; background: var(--blue); }
.rows { display: grid; gap: 9px; margin: 0; padding: 0; list-style: none; }
.row { display: grid; grid-template-columns: minmax(120px, 190px) minmax(0, 1fr) 104px; align-items: center; gap: 12px; font-size: 13.5px; }
.row > span:first-child { font-weight: 600; color: var(--ink2); overflow-wrap: anywhere; }
.row .track { height: 12px; border-radius: 999px; background: var(--rp-grid); overflow: hidden; }
.row .track > i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--blue), var(--violet)); }
.row.warn .track > i { background: var(--warn); }
.row > b { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.row small { color: var(--ink3); font-weight: 600; margin-left: 4px; }
.stack { display: flex; height: 22px; border-radius: 8px; overflow: hidden; background: var(--rp-grid); }
.stack > i { display: grid; place-items: center; min-width: 0; font-style: normal; font-size: 11.5px; font-weight: 700; color: #0b1b3f; }
.stack > i.dark { color: #fff; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12.5px; color: var(--ink2); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend em { width: 11px; height: 11px; border-radius: 3px; display: inline-block; }
.rp-legend { display: flex; gap: 16px; font-size: 13px; color: var(--ink2); }
.rp-legend__item { display: inline-flex; align-items: center; gap: 6px; }
.rp-svg { display: block; width: 100%; height: auto; }
.rp-donut { display: block; width: 100%; height: auto; max-width: 210px; }
.sub { margin: 4px 0 0; font-size: 14px; }
.cat-viz { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 24px; align-items: center; }
.cat-viz .row { grid-template-columns: minmax(150px, 230px) minmax(0, 1fr) 100px; }
.row .dot { display: inline-block; width: 11px; height: 11px; margin-right: 7px; border-radius: 3px; vertical-align: -1px; }
.catgrp { display: grid; gap: 8px; padding: 14px 0 0; border-top: 1px solid var(--line); break-inside: avoid; }
.catgrp h3 { margin: 0; font-size: 15px; }
.catgrp h3 small { margin-left: 8px; color: var(--ink3); font-size: 13px; font-weight: 600; }
.hist { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; height: 108px; }
.hist > span { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 3px; min-width: 0; }
.hist > span > em { align-self: end; min-height: 14px; text-align: center; font-style: normal; font-size: 11px; font-weight: 700; color: var(--ink2); }
.hist > span > i { align-self: end; display: block; width: 100%; border-radius: 4px 4px 1px 1px; background: linear-gradient(180deg, var(--violet), var(--blue)); }
.hist small { text-align: center; font-size: 10.5px; color: var(--ink3); }
.qz { display: grid; gap: 10px; padding: 14px 16px; border-radius: 16px; background: var(--soft); break-inside: avoid; }
.qz__top { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-weight: 700; }
.qz__nums { color: var(--ink2); font-size: 13px; }
.qzs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.stuck { display: grid; gap: 6px; }
.stuck > div:first-child { display: flex; justify-content: space-between; gap: 12px; font-size: 13.5px; font-weight: 600; }
.stuck small { color: var(--ink3); font-weight: 600; }
.cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; }
.note { margin: 0; padding: 12px 14px; border-radius: 12px; background: var(--soft); color: var(--ink3); font-size: 13.5px; }
footer { padding: 4px 6px; color: var(--ink3); font-size: 12.5px; text-align: center; }
@page { size: A4; margin: 12mm; }
@media print {
  body { background: #fff; font-size: 12.5px; }
  main { max-width: none; padding: 0; gap: 12px; }
  section { box-shadow: none; border: 1px solid var(--line); padding: 16px 18px; }
  header.cover { padding: 20px 22px; }
  header.cover h1 { font-size: 24px; }
  .tile b { font-size: 22px; }
  table { font-size: 12px; }
  th, td { padding: 7px 5px; }
  table.cat th, table.cat td { padding: 7px 4px; }
  .meter { width: 46px; margin-right: 6px; }
}
@media (max-width: 720px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .tiles.five, .tiers { grid-template-columns: repeat(2, minmax(0, 1fr)); } .rank { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr); } .cols, .qzs { grid-template-columns: minmax(0, 1fr); } .cat-viz { grid-template-columns: minmax(0, 1fr); } .row { grid-template-columns: minmax(0, 1fr) 90px; } .row .track { grid-column: 1 / -1; grid-row: 2; } }`;

const tile = (label, value, unit = '', sub = '') => `<div class="tile"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}${unit ? `<small>${escapeHtml(unit)}</small>` : ''}</b>${sub ? `<i>${escapeHtml(sub)}</i>` : ''}</div>`;

/** The top section: the same five tiles, score steps and challenge bars as the screen's "핵심 성과 요약" card (the numbers come from report.summary through report-model.js). */
function summaryBlock(report) {
  const notes = summaryNotes(report);
  const ranking = completionRanking(report);
  const peak = Math.max(1, ...ranking.map((c) => c.completed));
  const tiles = summaryTiles(report)
    .map((t) => `<div class="tile" data-sum="${escapeHtml(t.id)}"><span>${escapeHtml(t.label)}</span><b>${escapeHtml(t.value)}${t.unit ? `<small>${escapeHtml(t.unit)}</small>` : ''}</b>${t.subs.map((line) => `<i>${escapeHtml(line)}</i>`).join('')}</div>`)
    .join('');
  const tiers = summaryTiers(report)
    .map((t) => `<div class="tier" data-tier="${t.min}"><span>${escapeHtml(t.label)}</span><b>${escapeHtml(formatNumber(t.users))}<small>명</small></b><span class="meter" aria-hidden="true"><i style="width:${Math.round(t.share * 100)}%"></i></span><i>${escapeHtml(t.shareText)}</i></div>`)
    .join('');
  const rows = ranking
    .map(
      (c) =>
        `<li><em>${c.rank ?? '-'}</em><span>${escapeHtml(c.title)}${c.kind !== 'click' ? '<span class="tag">만점</span>' : ''}</span><span class="track" aria-hidden="true"><i style="width:${c.completed ? Math.max(2, Math.round((c.completed / peak) * 100)) : 0}%"></i></span><b>${escapeHtml(formatNumber(c.completed))}명<small>시작 ${escapeHtml(formatNumber(c.started))}명</small></b></li>`,
    )
    .join('');
  return `<section><h2>핵심 성과 요약</h2><div class="tiles five">${tiles}</div><p class="fine">${escapeHtml(notes.playTime)}</p><p class="fine">${escapeHtml(notes.points)}</p>
<div class="sumblock"><h3>점수 구간별 인원</h3><div class="tiers">${tiers}</div><p class="fine">${escapeHtml(notes.tiers)}</p></div>
<div class="sumblock"><h3>챌린지별 완료 인원</h3><p class="fine">완료한 사람이 많은 순서예요. 막대는 가장 많이 완료한 챌린지를 기준으로 그렸고, 작은 글씨는 시작한 사람이에요. ${escapeHtml(notes.completion)}</p>${rows ? `<ol class="rank" style="grid-template-rows:repeat(${Math.ceil(ranking.length / 2)},auto)">${rows}</ol>` : '<p class="note">아직 챌린지가 없어요.</p>'}</div></section>`;
}

const bar = (label, share, valueText, { warn = false, sub = '' } = {}) =>
  `<li class="row${warn ? ' warn' : ''}"><span>${escapeHtml(label)}</span><span class="track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round(share * 100)))}%"></i></span><b>${escapeHtml(valueText)}${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</b></li>`;

function challengeTable(report) {
  const rows = rankedChallenges(report).filter((c) => c.started > 0 || c.published);
  if (!rows.length) return '<p class="note">아직 챌린지 기록이 없어요.</p>';
  return `<table><thead><tr><th>순위</th><th class="l">챌린지</th><th class="l">유형</th><th>시작</th><th>완주·만점</th><th>완주율</th><th>평균 시간</th></tr></thead><tbody>${rows
    .map(
      (c) =>
        `<tr><td>${c.popularityRank ?? '-'}</td><td class="name">${escapeHtml(c.title)}</td><td class="l"><span class="chip">${escapeHtml(kindLabel(c.kind))}</span></td><td>${formatNumber(c.started)}명</td><td>${formatNumber(c.completed)}명</td><td><span class="meter" aria-hidden="true"><i style="width:${Math.round(c.completionRate * 100)}%"></i></span>${escapeHtml(formatPercent(c.completionRate))}</td><td>${escapeHtml(formatDuration(c.avgSeconds))}</td></tr>`,
    )
    .join('')}</tbody></table>`;
}

function stuckBlock(report) {
  const rows = report.challenges.filter((c) => c.dropoff && c.dropoff.reduce((s, d) => s + d.users, 0) > 0);
  if (!rows.length) return '<p class="note">끝내지 못한 사람이 아직 없어요.</p>';
  const labels = rows[0].dropoff.map((d) => d.label);
  return `<div class="legend">${labels.map((l, i) => `<span><em style="background:${STUCK_COLORS[i]}"></em>${escapeHtml(l)}까지 진행</span>`).join('')}</div>${rows
    .map((c) => {
      const total = c.dropoff.reduce((s, d) => s + d.users, 0);
      return `<div class="stuck"><div><span>${escapeHtml(c.title)}</span><small>끝내지 못한 ${formatNumber(total)}명</small></div><div class="stack" role="img" aria-label="${escapeHtml(`${c.title}: ${c.dropoff.map((d) => `${d.label} ${d.users}명`).join(', ')}`)}">${c.dropoff
        .map((d, i) => (d.users ? `<i class="${i >= 2 ? 'dark' : ''}" style="width:${(d.users / total) * 100}%;background:${STUCK_COLORS[i]}">${d.users}</i>` : ''))
        .join('')}</div></div>`;
    })
    .join('')}`;
}

function scoreTable(report) {
  const rows = report.challenges.filter((c) => c.score && c.started > 0);
  if (!rows.length) return '<p class="note">게임·시험 기록이 아직 없어요.</p>';
  return `<table><thead><tr><th class="l">챌린지</th><th class="l">유형</th><th>참가</th><th>만점</th><th>만점률</th><th>평균 점수</th><th>평균 시간</th></tr></thead><tbody>${rows
    .map(
      (c) =>
        `<tr><td class="name">${escapeHtml(c.title)}</td><td class="l"><span class="chip">${escapeHtml(kindLabel(c.kind))}</span></td><td>${formatNumber(c.started)}명</td><td>${formatNumber(c.score.perfect)}명</td><td>${escapeHtml(formatPercent(c.score.perfectRate))}</td><td>${escapeHtml(formatDecimal(c.score.avg))} / ${c.score.total}</td><td>${escapeHtml(formatDuration(c.avgSeconds))}</td></tr>`,
    )
    .join('')}</tbody></table>`;
}

function questionBlock(report) {
  if (!report.events.available || !report.questions.length) return `<p class="note">${escapeHtml(noEventsText(report))}</p>`;
  const since = eventsSinceText(report);
  return `${since ? `<p class="note">${escapeHtml(since)}</p>` : ''}<ul class="rows">${report.questions
    .slice(0, TOP_QUESTIONS)
    .map((q) => bar(`${q.challengeTitle} · 문제 ${q.qid}`, q.wrongRate, formatPercent(q.wrongRate), { warn: true, sub: `${q.wrong}/${q.attempts}` }))
    .join('')}</ul>`;
}

function distBlock(report) {
  const dist = report.distributions;
  const max = (list) => Math.max(1, ...list.map((d) => d.users));
  const completed = dist.completed.map((d) => bar(`${d.count}개${d.count === dist.completed.length - 1 && dist.completed.length > 1 ? ' 이상' : ''}`, d.users / max(dist.completed), `${formatNumber(d.users)}명`)).join('');
  const points = dist.points.map((d) => bar(pointBucketText(d), d.users / max(dist.points), `${formatNumber(d.users)}명`)).join('');
  return `<div class="cols"><div><h3 style="margin:0 0 10px;font-size:14px">완주 개수별 사용자</h3><ul class="rows">${completed}</ul></div><div><h3 style="margin:0 0 10px;font-size:14px">포인트 구간별 사용자</h3><ul class="rows">${points}</ul></div></div>`;
}

function activityBlock(report) {
  const e = report.events;
  if (!e.available) return `<p class="note">${escapeHtml(noEventsText(report))}</p>`;
  const max = Math.max(1, ...e.dailyAccess.map((d) => d.users));
  const days = e.dailyAccess.length ? `<ul class="rows">${e.dailyAccess.map((d) => bar(bucketLabel(d.date), d.users / max, `${formatNumber(d.users)}명`, { sub: `${d.logins}회` })).join('')}</ul>` : '';
  const again = e.returning.loginUsers ? `<p class="note">접속한 ${formatNumber(e.returning.loginUsers)}명 중 ${formatNumber(e.returning.returningUsers)}명(${escapeHtml(formatPercent(e.returning.returningUsers / e.returning.loginUsers))})이 이틀 이상 접속했어요.</p>` : '';
  const retries = e.retries.length
    ? `<table><thead><tr><th class="l">다시 시도한 챌린지</th><th>시작 횟수</th><th>시작한 사람</th><th>2번 이상 시작한 사람</th></tr></thead><tbody>${e.retries
        .slice(0, 8)
        .map((r) => `<tr><td class="name">${escapeHtml(r.challengeTitle)}</td><td>${formatNumber(r.runStarts)}회</td><td>${formatNumber(r.users)}명</td><td>${formatNumber(r.retryUsers)}명</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  return `${eventsSinceText(report) ? `<p class="note">${escapeHtml(eventsSinceText(report))}</p>` : ''}${days}${again}${retries}`;
}

const challengeRowsHtml = (list) =>
  list
    .map(
      (c) =>
        `<tr><td>${c.popularityRank ?? '-'}</td><td class="name">${escapeHtml(c.title)}</td><td class="l"><span class="chip">${escapeHtml(kindLabel(c.kind))}</span></td><td>${formatNumber(c.started)}명</td><td>${formatNumber(c.completed)}명</td><td><span class="meter" aria-hidden="true"><i style="width:${Math.round(c.completionRate * 100)}%"></i></span>${escapeHtml(formatPercent(c.completionRate))}</td><td>${escapeHtml(formatDuration(c.avgSeconds))}</td><td>${escapeHtml(formatDuration(c.p50Seconds))}</td></tr>`,
    )
    .join('');

const CHALLENGE_HEAD = '<thead><tr><th>순위</th><th class="l">챌린지</th><th class="l">유형</th><th>시작</th><th>완주·만점</th><th>완주율</th><th>평균 시간</th><th>중앙값</th></tr></thead>';

const catBar = (category, share, valueText) =>
  `<li class="row"><span><em class="dot" style="background:${categoryColor(category.id)}"></em>${escapeHtml(categoryName(category))}</span><span class="track" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round(share * 100)))}%;background:${categoryColor(category.id)}"></i></span><b>${escapeHtml(valueText)}</b></li>`;

/** Hourly flow: the chosen day (as on the screen) and, when there is more than one day, every day added up. Always 24 slots, KST. */
function hourlyBlock(report, hourChoice) {
  if (!report.hourly) {
    // an older server without `hourly`: the previous day / hour line chart
    return report.timeline.buckets.length ? `<div class="rp-legend">${legendHtml()}</div>${timelineSvg(report.timeline)}` : '<p class="note">아직 기록이 없어요.</p>';
  }
  if (!hourlyDays(report).length) return '<p class="note">아직 기록이 없어요.</p>';
  const view = resolveHourly(report, hourChoice);
  const chart = (v, note = '') => {
    const options = hourlyChartOptions(report, `시간대별 그래프 — ${hourlyTitle(v)}`);
    return `<div><h3 style="margin:0 0 6px;font-size:14px">${escapeHtml(hourlyTitle(v))}</h3>${note ? `<p class="lead" style="margin:0 0 8px">${escapeHtml(note)}</p>` : ''}<div class="rp-legend">${legendHtml(options.series)}</div>${timelineSvg({ buckets: hourlyRows(report, v) }, options)}</div>`;
  };
  const all = { mode: 'all', date: null };
  return `${chart(view, view.mode === 'all' ? '날짜마다 센 값을 시간대별로 더했어요. 접속한 사람은 날짜마다 센 사람 수의 합이에요.' : '')}${hourlyDays(report).length > 1 && view.mode === 'day' ? chart(all, '모든 날짜를 시간대별로 더했어요. 접속한 사람은 날짜마다 센 사람 수의 합이에요.') : ''}`;
}

/** Categories: ring + bars of the completions, the numbers per category (also per challenge), and every category with ALL of its challenges (nothing is folded away). */
function categoryBlock(report) {
  const cats = categoriesOf(report);
  const total = cats.reduce((n, c) => n + c.completions, 0);
  const maxAvg = Math.max(0, ...cats.map((c) => c.avgPerChallenge ?? 0));
  const table = `<table class="cat"><thead><tr><th class="l">카테고리</th><th>챌린지</th><th>완주 횟수</th><th>비중</th><th>완주한 사람</th><th>시작한 사람</th><th>완주율</th><th>1개당 평균 완주</th><th>평균 완주 비율</th><th>지급 포인트</th></tr></thead><tbody>${cats
    .map(
      (c) =>
        `<tr><td class="name"><em class="dot" style="display:inline-block;width:11px;height:11px;margin-right:7px;border-radius:3px;background:${categoryColor(c.id)}"></em>${escapeHtml(categoryName(c))}</td><td>${formatNumber(c.challengeCount)}개</td><td>${formatNumber(c.completions)}회</td><td>${escapeHtml(formatPercent(c.completionShare))}</td><td>${formatNumber(c.completedUsers)}명${hasScoredKinds(report, c) ? `<br><small>점수 있는 사람 ${formatNumber(c.scoredUsers)}명</small>` : ''}</td><td>${formatNumber(c.startedUsers)}명</td><td>${escapeHtml(rateText(c.completionRate, c.startedUsers))}</td><td>${c.avgPerChallenge === null ? '-' : `${escapeHtml(formatDecimal(c.avgPerChallenge))}명`}</td><td>${escapeHtml(rateText(c.avgCompletionRate, c.startedUsers))}</td><td>${formatNumber(c.pointsAwarded)}점</td></tr>`,
    )
    .join('')}</tbody></table>`;
  const groups = cats
    .map((c) => {
      const list = categoryChallenges(report, c);
      const missing = unlistedCompletions(report, c);
      const body = list.length ? `<table>${CHALLENGE_HEAD}<tbody>${challengeRowsHtml(list)}</tbody></table>` : '<p class="note">이 카테고리에는 아직 챌린지가 없어요.</p>';
      return `<div class="catgrp"><h3>${escapeHtml(categoryName(c))}<small>챌린지 ${formatNumber(c.challengeCount)}개 · 완주 ${formatNumber(c.completions)}회</small></h3>${body}${missing ? `<p class="note">지금 목록에 없는 챌린지의 완주 ${formatNumber(missing)}회가 이 카테고리에 들어 있어요.</p>` : ''}</div>`;
    })
    .join('');
  return `<div class="cat-viz"><div>${donutSvg(cats)}</div><div style="display:grid;gap:16px"><div><h3 style="margin:0 0 10px;font-size:14px">완주 횟수와 비중</h3><ul class="rows">${cats
    .map((c) => catBar(c, total ? c.completions / total : 0, `${formatNumber(c.completions)}회 · ${formatPercent(c.completionShare)}`))
    .join('')}</ul></div><div><h3 style="margin:0 0 10px;font-size:14px">챌린지 1개당 평균 완주 인원</h3><ul class="rows">${cats
    .map((c) => catBar(c, maxAvg > 0 ? (c.avgPerChallenge ?? 0) / maxAvg : 0, c.avgPerChallenge === null ? '-' : `${formatDecimal(c.avgPerChallenge)}명`))
    .join('')}</ul></div></div></div>${table}${groups}`;
}

/** Quiz scores of the quiz category: every quiz (also with nobody), the best score per person, and the points of one person added over all quizzes. */
function quizBlock(report) {
  const cards = quizChallenges(report).map(quizCard);
  if (!cards.length) return '<p class="note">퀴즈 챌린지가 아직 없어요.</p>';
  const totals = quizTotals(report);
  const max = Math.max(1, ...totals.distribution.map((d) => d.users));
  const card = (q) => {
    const peak = Math.max(1, ...q.bars.map((b) => b.users));
    const hist = q.bars.length
      ? `<div class="hist" role="img" aria-label="${escapeHtml(`${q.title} 점수 분포: ${q.bars.map((b) => `${b.points}점 ${b.users}명`).join(', ')}`)}">${q.bars
          .map((b) => `<span title="${escapeHtml(`${b.points}점 · ${b.users}명`)}"><em>${b.users || ''}</em><i style="height:${b.users ? Math.max(6, Math.round((b.users / peak) * 100)) : 0}%"></i><small>${b.points}</small></span>`)
          .join('')}</div>`
      : '';
    return `<article class="qz"><div class="qz__top"><span>${escapeHtml(q.title)}</span><span class="chip">${escapeHtml(kindLabel(q.kind))}</span></div><div class="qz__nums">참가 ${formatNumber(q.started)}명 · 만점 ${formatNumber(q.perfect)}명 (${escapeHtml(formatPercent(q.perfectRate))}) · 평균 ${escapeHtml(formatDecimal(q.avgPoints))} / ${q.maxPoints}점</div>${hist}</article>`;
  };
  return `<div class="qzs">${cards.map(card).join('')}</div><div><h3 style="margin:0 0 10px;font-size:14px">퀴즈 전체 합산 — 사람별로 퀴즈 점수를 모두 더한 값 (최대 ${formatNumber(totals.maxPoints)}점)</h3><ul class="rows">${totals.distribution
    .map((d) => bar(quizBucketText(d), d.users / max, `${formatNumber(d.users)}명`))
    .join('')}</ul><p class="note" style="margin-top:12px">퀴즈에 참가한 ${formatNumber(totals.participants)}명의 평균 합산 점수는 ${escapeHtml(formatDecimal(totals.avgPoints))}점이에요.</p></div>`;
}

export function shareHtml(report, { hourChoice = '' } = {}) {
  const t = report.totals;
  const title = SHARE_TITLE;
  const hasCategories = categoriesOf(report).length > 0;
  const hasSummary = summaryOf(report) !== null;
  // with the summary on top, only what it does not hold stays in the overview (points handed out, prizes); an older server's response keeps all six tiles
  const overview = hasSummary
    ? `<section><h2>포인트와 상품</h2><div class="tiles two">${[tile('지급한 포인트', formatNumber(t.pointsAwarded), '점'), tile('상품 수령', formatNumber(t.prizesReceived), '명', `아직 ${formatNumber(t.prizesPending)}명`)].join('')}</div></section>`
    : `<section><h2>한눈에 보기</h2><div class="tiles">${[
        tile('총 사용자', formatNumber(t.users), '명'),
        tile('참여율', formatPercent(t.participationRate), '', `${formatNumber(t.participants)}명이 챌린지를 시작했어요`),
        tile('1명당 평균 완주', formatDecimal(t.avgCompleted), '개', `완주 합계 ${formatNumber(t.completions)}회`),
        tile('1명당 평균 포인트', formatDecimal(t.avgPoints), '점'),
        tile('지급한 포인트', formatNumber(t.pointsAwarded), '점'),
        tile('상품 수령', formatNumber(t.prizesReceived), '명', `아직 ${formatNumber(t.prizesPending)}명`),
      ].join('')}</div></section>`;
  const body = `<main>
<header class="cover"><h1>${escapeHtml(title)}</h1><p>보고 기간 · ${escapeHtml(periodText(report))}</p><p>생성 시각 · ${escapeHtml(report.generatedAtKst)} (한국 시간)</p></header>

${hasSummary ? summaryBlock(report) : ''}

${overview}

<section><h2>시간 흐름 (시간대별)</h2><p class="lead">${
    report.hourly
      ? `하루를 0시~23시 24칸으로 나눠서 가입한 사람, 시작한 횟수, 완주한 횟수${report.events?.available ? ', 접속한 사람' : ''}을 보여 줘요. (한국 시간)`
      : `${report.timeline.unit === 'hour' ? '시간대별' : '날짜별'}로 가입한 사람, 시작한 사람, 완주한 횟수예요. (한국 시간)`
  }</p>${hourlyBlock(report, hourChoice)}</section>

${
  hasCategories
    ? `<section><h2>챌린지 카테고리별 완주</h2><p class="lead">완주는 따라 하기는 끝까지 한 것, 게임·시험(퀴즈)은 만점이에요. 챌린지 개수가 다르니 1개당 수치로도 보세요.</p>${categoryBlock(report)}</section>`
    : `<section><h2>챌린지별 현황</h2><p class="lead">시작한 사람이 많은 순서예요. 게임과 시험은 만점을 받은 사람을 완주로 세요.</p>${challengeTable(report)}</section>`
}

<section><h2>끝내지 못한 사람은 어디까지 갔을까요</h2><p class="lead">따라 하기 챌린지를 시작했지만 끝내지 못한 사람이 전체 진행의 어느 구간에 있는지 보여 줘요.</p>${stuckBlock(report)}</section>

${
  hasCategories
    ? `<section><h2>퀴즈 점수 분포</h2><p class="lead">퀴즈 카테고리의 챌린지마다, 사람별 가장 높은 점수를 기준으로 점수별 사람 수를 보여 줘요.</p>${quizBlock(report)}</section>`
    : `<section><h2>게임·시험 점수</h2>${scoreTable(report)}</section>`
}

<section><h2>오답이 많은 문제</h2><p class="lead">게임·시험 문제별 오답률이 높은 순서예요. 문제 번호만 보여 줘요.</p>${questionBlock(report)}</section>

<section><h2>사용자 분포</h2>${distBlock(report)}</section>

<section><h2>접속과 다시 시도</h2>${activityBlock(report)}</section>

<footer>이 문서에는 이메일이나 닉네임 같은 개인 정보가 없고, 집계한 숫자만 들어 있어요. 인쇄하면 PDF 로 저장할 수 있어요.</footer>
</main>`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
