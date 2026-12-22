import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ROOT } from '../../tools/build/lib.mjs';
import { startE2E } from './helpers.mjs';
import { emptyReportDb, EXAM_TITLE, GAME_TITLE, REPORT_TITLES, fetchReport, openReport, reportDb, reportManifest, reportReady } from './admin-report.helpers.mjs';
import { dayLabel, formatDecimal, formatDuration, formatNumber, formatPercent } from '../../admin/report-model.js';
import { buildReport, periodOf } from '../../assets/js/shared/mock-report.js';
import { json, openLiveChallengeAdmin } from './admin-challenges.helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);
const tileValue = (page, index) => page.locator('.rp-tile__value b').nth(index).innerText();
const EMPTY_TEXT = '기록 시작 전이라 데이터가 없어요';

/** Clicks a download button and resolves with the file's name and text. */
async function download(page, act) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-act="${act}"]`).click()]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}

describe('instructor report (리포트)', () => {
  it('opens from the top navigation, marks it as the current screen and shows the numbers, the graph and the tables', async () => {
    const manifest = reportManifest();
    const { page, errors } = await openReport(env, { manifest, path: '?mode=challenge', wait: '.adm-ch' });
    await page.locator('#nav-report').waitFor();
    assert.equal(await page.locator('#nav-status').getAttribute('aria-current'), 'page');
    await page.locator('#nav-report').click();
    await reportReady(page);
    assert.match(page.url(), /\?view=report$/);
    assert.equal(await page.locator('#nav-report').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#nav-status').getAttribute('aria-current'), null);
    assert.match(await page.title(), /리포트/);
    assert.equal(await page.locator('#modeBar').isHidden(), true, 'no [클래스|챌린지] switch on the report');

    const report = await fetchReport(page);
    // the top card holds the five headline numbers; the old overview tiles (users, rate, per-user averages) are merged into it
    assert.equal(await tileValue(page, 0), formatNumber(report.summary.participants));
    assert.equal(await tileValue(page, 1), formatDuration(report.summary.avgPlaySeconds));
    assert.equal(await tileValue(page, 2), formatDecimal(report.summary.avgPoints));
    assert.equal(await tileValue(page, 3), formatNumber(report.summary.maxPoints));
    assert.equal(await tileValue(page, 4), formatDecimal(report.summary.avgCompletedPerUser));
    assert.equal(await tileValue(page, 5), formatNumber(report.totals.pointsAwarded));
    assert.equal(await tileValue(page, 6), formatNumber(report.totals.prizesReceived));
    assert.equal(await page.locator('.rp-tile').count(), 7);
    assert.ok(report.totals.users === 40 && report.totals.participants > 0 && report.events.available);

    assert.equal(await page.locator('.rp-svg').count(), 1, 'the timeline graph');
    assert.equal(await page.locator('.rp-cat-table > .rp-cat').count(), report.categories.length, 'one folding row per category');
    assert.equal(await page.locator('.rp-cat__detail .rp-table tbody tr').count(), report.challenges.length, 'every challenge is inside exactly one category');
    assert.equal(await page.locator('.rp-cat__detail .rp-table td.rp-name', { hasText: REPORT_TITLES[0] }).count() >= 1, true);
    assert.equal(await page.locator('.rp-stuck__row').count() > 0, true, 'where runs stop');
    assert.equal(await page.locator('.rp-score', { hasText: GAME_TITLE }).count(), 1);
    assert.equal(await page.locator('.rp-score', { hasText: EXAM_TITLE }).count(), 1);
    assert.equal(await page.locator('.rp-quiz').count(), 2, 'both quiz challenges, also those nobody played');
    assert.equal(await page.locator('.rp-q').count(), Math.min(10, report.questions.length), 'wrong-answer ranking (top 10)');
    assert.equal(await page.getByText(EMPTY_TEXT).count(), 0, 'no empty-event hint while events exist');
    noErrors(errors);

    await page.locator('#nav-status').click();
    await page.locator('.adm-ch').waitFor();
    assert.equal(await page.locator('#nav-status').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#modeBar').isVisible(), true, 'the switch is back on the challenge screens');
  });

  it('the summary card is the first card: five tiles, three score steps and every challenge by finished people — all read from report.summary / challenges', async () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const db = reportDb({ manifest, users: 64, power: 14 });
    const people = Object.values(db.users);
    const { page, errors } = await openReport(env, { manifest, db, viewport: { width: 1440, height: 900 } });
    await reportReady(page);
    const report = await fetchReport(page);
    const s = report.summary;
    assert.ok(s.participants > 0 && s.tiers.every((t) => t.users > 0) && s.avgPlaySeconds > 0, 'the demo has people in every score step');
    const challenges = manifest.labs.filter((lab) => lab.kind === 'challenge');
    assert.deepEqual([s.challengeCount, s.maxPossiblePoints], [challenges.length, challenges.reduce((n, lab) => n + lab.points, 0)], 'the full score is the points of all published challenges');

    // the order: period row → summary card → downloads → the rest
    const order = await page.locator('[data-f="body"] > *').evaluateAll((els) => els.map((el) => el.getAttribute('aria-labelledby')));
    assert.deepEqual(order.slice(0, 2), ['rpSumTitle', 'rpExportTitle']);
    const box = (selector) => page.locator(selector).first().boundingBox();
    const [period, sum, exportBox] = [await box('[data-f="period"]'), await box('.rp-sum'), await box('.rp-export')];
    assert.ok(period.y + period.height <= sum.y + 1 && sum.y + sum.height <= exportBox.y + 1, 'period row, then the summary, then the downloads');

    // the first screen (1440×900) shows the tiles and the score steps without scrolling
    const [tilesBox, tiersBox] = [await box('.rp-sum__tiles'), await box('.rp-tiers')];
    assert.ok(tilesBox.y + tilesBox.height <= 900 && tiersBox.y + tiersBox.height <= 900, `tiles end at ${tilesBox.y + tilesBox.height}, steps at ${tiersBox.y + tiersBox.height}`);

    // ① the five tiles
    assert.deepEqual(await page.locator('.rp-sum-tile').evaluateAll((els) => els.map((el) => el.dataset.sum)), ['participants', 'playTime', 'avgPoints', 'maxPoints', 'avgCompleted']);
    const tile = (id) => page.locator(`.rp-sum-tile[data-sum="${id}"]`).innerText();
    const participants = await tile('participants');
    assert.ok(participants.includes(formatNumber(s.participants)) && (s.signups === s.participants ? participants.includes('모두 참여') : participants.includes(`가입 ${formatNumber(s.signups)}명 중 참여 ${formatNumber(s.participants)}명`)));
    const play = await tile('playTime');
    assert.ok(play.includes(formatDuration(s.avgPlaySeconds)) && play.includes(`완주 기록이 있는 ${formatNumber(s.playUsers)}명 기준`) && play.includes(`챌린지 1개 완주당 ${formatDuration(s.avgChallengeSeconds)}`), play);
    for (const id of ['avgPoints', 'maxPoints']) assert.ok((await tile(id)).includes(`만점 ${formatNumber(s.maxPossiblePoints)}점 중`), id);
    assert.ok((await tile('avgCompleted')).includes(`총 ${formatNumber(s.challengeCount)}개 중`));
    // what the play time means and what it leaves out is on the screen
    const fine = await page.locator('.rp-sum .rp-fine').first().innerText();
    assert.ok(fine.includes('완주한 챌린지들의 소요 시간을 모두 더한 값') && fine.includes('완주하지 못한 시도와 기다린 시간은 들어 있지 않고') && fine.includes('게임은 점수를 낸 판의 시간'));

    // ② the three score steps (cumulative)
    assert.deepEqual(await page.locator('.rp-tier__label').allTextContents(), ['800점 이상', '1,600점 이상', '2,000점 이상']);
    assert.deepEqual(await page.locator('.rp-tier__value b').allTextContents(), s.tiers.map((t) => formatNumber(t.users)));
    assert.deepEqual(await page.locator('.rp-tier__share').allTextContents(), s.tiers.map((t) => `참여자의 ${formatPercent(t.share)}`));
    assert.ok(s.tiers[0].users >= s.tiers[1].users && s.tiers[1].users >= s.tiers[2].users);
    assert.match(await page.locator('.rp-sum__block').first().innerText(), /누적이에요\. 2,000점 이상인 사람은 세 칸에 모두 들어 있어요/);

    // ③ every challenge, most finished first; the numbers are the ones of the category table below
    const rows = page.locator('.rp-rank__row');
    assert.equal(await rows.count(), report.challenges.length);
    assert.equal(await rows.count(), 20, 'all 20 of the real manifest');
    const completed = (await page.locator('.rp-rank__num b').allTextContents()).map((t) => Number(t.replace(/[^\d]/g, '')));
    assert.deepEqual(completed, [...completed].sort((a, b) => b - a), 'most finished first');
    assert.deepEqual([...completed].sort((a, b) => b - a), report.challenges.map((c) => c.completed).sort((a, b) => b - a));
    await page.locator('[data-act="toggle-all-cats"]').click();
    for (const c of report.challenges) {
      const text = await page.locator(`.rp-rank__row[data-id="${c.id}"]`).innerText();
      assert.ok(text.includes(`${formatNumber(c.completed)}명`) && text.includes(`시작 ${formatNumber(c.started)}명`), `${c.title}: ${text}`);
      const detail = await page.locator('.rp-cat__detail tbody tr', { hasText: c.title }).first().innerText();
      assert.ok(detail.includes(`${formatNumber(c.started)}명`) && detail.includes(`${formatNumber(c.completed)}명`), `${c.title} in the category table: ${detail}`);
    }
    assert.equal(await page.locator('.rp-rank__tag').count(), report.challenges.filter((c) => c.kind !== 'click').length, 'game and exam rows say "만점"');
    assert.match(await page.locator('.rp-sum__block').last().innerText(), /게임 · 시험은 만점이에요/);
    const list = await box('.rp-rank');
    assert.ok(list.height <= 560, `the list stays compact (${list.height}px for 20 rows)`);
    for (const h of await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) assert.ok(h <= 60, `row height ${h}`);

    // the old overview tiles that the card replaces are gone; points handed out and prizes stay
    assert.equal(await page.locator('.rp-tile__label', { hasText: /참여율|1명당 평균|총 사용자/ }).count(), 0);
    assert.deepEqual(await page.locator('.rp-tiles .rp-tile__label').allTextContents(), ['지급한 포인트', '상품 수령']);

    // nothing that names a person (the best score is a bare number)
    const text = await page.locator('.rp-sum').innerText();
    for (const person of people) assert.ok(!text.includes(person.email) && !text.includes(person.nickname) && !text.includes(person.id), person.email);
    assert.ok(!/@/.test(text));
    noErrors(errors);
  });

  it('the downloads start with the same summary as the card (6 numbers, the score steps, the challenges by finished people) — anonymous', async () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const db = reportDb({ manifest, users: 64, power: 14 });
    const people = Object.values(db.users);
    const { page, errors } = await openReport(env, { manifest, db });
    await reportReady(page);
    const s = (await fetchReport(page)).summary;

    const csv = await download(page, 'dl-summary');
    const lines = csv.text.slice(1).split('\r\n');
    const at = lines.findIndex((l) => l.startsWith('[핵심 성과 요약'));
    assert.ok(at > 0 && at < 8, 'right after the title, period and time lines');
    assert.ok(lines.indexOf('[요약]') > at && csv.text.indexOf('[챌린지별]') > csv.text.indexOf('[핵심 성과 요약'));
    for (const row of [`총 참여자 수(명),${s.participants},`, `평균 플레이 시간(초),${s.avgPlaySeconds},`, `챌린지 1개 완주당 평균 소요 시간(초),${s.avgChallengeSeconds},`, `평균 점수(점),${s.avgPoints},`, `최고 점수(점),${s.maxPoints},`, `1인당 평균 완료 챌린지(개),${s.avgCompletedPerUser},`]) assert.ok(lines.some((l) => l.startsWith(row)), row);
    for (const tier of s.tiers) assert.ok(lines.some((l) => (l.startsWith(`${formatNumber(tier.min)}점 이상,`) || l.startsWith(`"${formatNumber(tier.min)}점 이상",`)) && l.includes(`,${tier.users},`)), `step ${tier.min}`);
    const done = lines.slice(lines.findIndex((l) => l.includes('[챌린지별 완료 인원')) + 2);
    assert.equal(done.indexOf(''), (await fetchReport(page)).challenges.length, 'every challenge is in the completion list');
    assert.ok(csv.text.includes('완주하지 못한 시도와 기다린 시간은 들어 있지 않고'));

    const share = await download(page, 'dl-share');
    const top = share.text.slice(share.text.indexOf('<h2>핵심 성과 요약</h2>'), share.text.indexOf('<h2>포인트와 상품</h2>'));
    assert.ok(share.text.indexOf('<h2>핵심 성과 요약</h2>') > 0 && share.text.indexOf('<h2>핵심 성과 요약</h2>') < share.text.indexOf('<h2>시간 흐름'));
    assert.equal(top.split('data-sum=').length - 1, 5);
    assert.equal(top.split('data-tier=').length - 1, 3);
    assert.equal(top.split('<li><em>').length - 1, 20);
    for (const text of [csv.text, share.text]) {
      for (const person of people) assert.ok(!text.includes(person.email) && !text.includes(person.nickname) && !text.includes(person.id), person.email);
      assert.ok(!/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text));
    }
    noErrors(errors);
  });

  it('without any record every card still works and the event cards say that recording has not started', async () => {
    const { page, errors } = await openReport(env, { db: emptyReportDb() });
    await reportReady(page);
    for (const [i, value] of ['0', '-', '-', '-', '-', '0', '0'].entries()) assert.equal(await tileValue(page, i), value);
    assert.equal(await page.locator('.rp-tier__value b').allTextContents().then((l) => l.join(',')), '0,0,0', 'the three score steps with nobody');
    const none = await fetchReport(page);
    assert.equal(await page.locator('.rp-rank__row').count(), none.challenges.length, 'every challenge is listed, also with nobody');
    assert.ok((await page.locator('.rp-rank__num b').allTextContents()).every((t) => t === '0명'));
    assert.equal(await page.locator('.rp-svg').count(), 0);
    assert.equal(await page.getByText(EMPTY_TEXT).count(), 2, 'the wrong-answer ranking and the access / retry card');
    assert.equal(await page.locator('[data-act="dl-summary"]').isEnabled(), true);
    noErrors(errors);
  });

  it('users with records but no events show the numbers and only the event cards stay empty', async () => {
    const { page, errors } = await openReport(env, { db: reportDb({ events: false }) });
    await reportReady(page);
    assert.notEqual(await tileValue(page, 0), '0');
    assert.equal(await page.locator('.rp-svg').count(), 1);
    assert.equal(await page.getByText(EMPTY_TEXT).count(), 2);
    assert.equal(await page.locator('.rp-q').count(), 0);
    noErrors(errors);
  });

  it('the period chips and the date fields reload the report for that window (KST)', async () => {
    const { page, errors } = await openReport(env);
    await reportReady(page);
    const all = await fetchReport(page);
    const first = all.period.firstActivity;
    const last = all.period.lastActivity;
    assert.notEqual(first, last, 'the demo event spans two days');

    await page.locator('[name="from"]').fill(first);
    await page.locator('[name="to"]').fill(first);
    await page.waitForFunction((day) => document.querySelector('.rp-period-now')?.textContent.includes(`${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`), first);
    const one = await fetchReport(page, { from: first, to: first });
    assert.equal(await tileValue(page, 0), formatNumber(one.summary.participants));
    assert.equal(await tileValue(page, 5), formatNumber(one.totals.pointsAwarded));
    assert.deepEqual(await page.locator('.rp-tier__value b').allTextContents(), one.summary.tiers.map((t) => formatNumber(t.users)), 'the score steps follow the window too');
    assert.ok(one.totals.users <= all.totals.users);
    // the downloads are about the same window as the card
    const csv = await download(page, 'dl-summary');
    assert.ok(csv.text.includes(`총 참여자 수(명),${one.summary.participants}`) && csv.text.includes(`평균 점수(점),${one.summary.avgPoints}`) && csv.text.includes(`최고 점수(점),${one.summary.maxPoints}`), 'summary CSV of the chosen day');
    const html = await download(page, 'dl-share');
    assert.ok(html.text.includes('<h2>핵심 성과 요약</h2>') && html.text.includes(`data-tier="800"`) && html.text.includes(`<b>${formatNumber(one.summary.tiers[0].users)}<small>명</small></b>`), 'share page of the chosen day');

    await page.locator('[data-act="period"][data-range="all"]').click();
    await page.waitForFunction(() => /전체 기간/.test(document.querySelector('.rp-period-now')?.textContent ?? ''));
    assert.equal(await tileValue(page, 0), formatNumber(all.summary.participants));
    assert.equal(await page.locator('[name="from"]').inputValue(), '');

    await page.locator('[data-act="period"][data-range="today"]').click();
    await page.waitForFunction(() => /\d+월 \d+일/.test(document.querySelector('.rp-period-now')?.textContent ?? '') && !/전체 기간/.test(document.querySelector('.rp-period-now')?.textContent ?? ''));
    noErrors(errors);
  });

  it('the three downloads: summary CSV (BOM, no personal data), per-user CSV (with the warning beside its button), one-page share HTML (no personal data)', async () => {
    const db = reportDb();
    const people = Object.values(db.users);
    const { page, errors } = await openReport(env, { db });
    await reportReady(page);

    // ① summary CSV — anonymous
    const summary = await download(page, 'dl-summary');
    assert.match(summary.name, /^챌린지랩-사용현황-요약-\d{8}-\d{4}\.csv$/);
    assert.equal(summary.text.charCodeAt(0), 0xfeff, 'UTF-8 BOM so Excel reads the Korean text');
    assert.match(summary.text, /챌린지 랩 사용 현황 리포트/);
    assert.match(summary.text, /\[챌린지별\]/);
    assert.match(summary.text, /\[문제별 오답률/);
    assert.match(summary.text, /\[카테고리별 완주/);
    assert.match(summary.text, /\[시간대별 24칸/);
    assert.match(summary.text, /\[퀴즈 점수 분포/);
    // the category part lists every challenge, also when the screen shows the rows folded
    const inside = summary.text.slice(summary.text.indexOf('[카테고리 안 챌린지별'));
    for (const title of [...REPORT_TITLES, GAME_TITLE, EXAM_TITLE]) assert.ok(inside.includes(title), `${title} in the per-category list`);

    // ② per-user CSV — personal, with the warning right next to the button
    const warn = page.locator('.rp-act--private .rp-warn');
    assert.match(await warn.innerText(), /개인정보가 들어 있어요\. 보관만 하고 공유하지 마세요/);
    const buttonBox = await page.locator('[data-act="dl-users"]').boundingBox();
    const warnBox = await warn.boundingBox();
    assert.ok(Math.abs(warnBox.y + warnBox.height / 2 - (buttonBox.y + buttonBox.height / 2)) < 40 || warnBox.y - (buttonBox.y + buttonBox.height) < 24, 'the warning sits beside/under the button');
    const users = await download(page, 'dl-users');
    assert.match(users.name, /개인정보포함/);
    assert.equal(users.text.charCodeAt(0), 0xfeff);
    const lines = users.text.slice(1).trimEnd().split('\r\n');
    assert.equal(lines.length, people.length + 1, 'one row per user + the header');
    assert.match(lines[0], /^이메일,닉네임,/);
    assert.ok(lines[0].endsWith('완주 개수 - 코파일럿 · 코워크,완주 개수 - 코드 · Managed Runtime,완주 개수 - Copilot Studio · Agent 365,완주 개수 - 퀴즈,완주 개수 - 기타'), 'category columns');
    for (const line of lines.slice(1)) {
      const cells = line.split(',');
      const perCategory = cells.slice(-5).map(Number);
      assert.equal(perCategory.reduce((a, b) => a + b, 0), Number(cells[4]), 'the category counts add up to "완주한 챌린지 수"');
    }
    for (const person of people) assert.ok(users.text.includes(person.email), `${person.email} is in the per-user table`);

    // ③ share page — anonymous, one file
    const share = await download(page, 'dl-share');
    assert.match(share.name, /^챌린지랩-사용현황-리포트-\d{8}-\d{4}\.html$/);
    assert.match(share.text, /<title>챌린지 랩 사용 현황 리포트<\/title>/);
    for (const text of [summary.text, share.text]) {
      for (const person of people) {
        assert.ok(!text.includes(person.email), `${person.email} must not be in an anonymous file`);
        assert.ok(!text.includes(person.nickname), `${person.nickname} must not be in an anonymous file`);
        assert.ok(!text.includes(person.id), `the user id of ${person.email} must not be in an anonymous file`);
      }
      assert.ok(!/[\w.+-]+@[\w-]+\.[\w.-]+/.test(text), 'no e-mail address at all');
    }
    noErrors(errors);
  });

  it('the share preview opens a page that renders and makes no request', async () => {
    const { page, context, errors } = await openReport(env);
    await reportReady(page);
    const [preview] = await Promise.all([context.waitForEvent('page'), page.locator('[data-act="preview-share"]').click()]);
    const requests = [];
    preview.on('request', (r) => requests.push(r.url()));
    await preview.waitForLoadState('load');
    assert.match(await preview.title(), /챌린지 랩 사용 현황 리포트/);
    assert.equal(await preview.locator('h1').innerText(), '챌린지 랩 사용 현황 리포트');
    assert.ok((await preview.locator('svg.rp-svg').count()) >= 1, 'the hourly graph');
    assert.equal(await preview.locator('svg.rp-donut').count(), 1, 'the category ring');
    assert.equal(await preview.locator('.catgrp').count(), 4, 'every category with all of its challenges, nothing folded');
    assert.deepEqual(requests.filter((u) => !u.startsWith('blob:')), []);
    noErrors(errors);
  });

  it('the time flow is hourly (24 slots, KST): today by default, any day with records, or all days added up — and the downloads follow the choice', async () => {
    const { page, errors } = await openReport(env);
    await reportReady(page);
    const report = await fetchReport(page);
    const days = report.hourly.days.map((d) => d.date).sort().reverse();
    assert.ok(days.length >= 2, 'the demo event spans two days');
    const select = page.locator('[data-ctl="hourday"]');
    const today = report.generatedAtKst.slice(0, 10);
    assert.equal(await select.inputValue(), days.includes(today) ? today : days[0], 'today when it has records, else the latest day');
    assert.deepEqual(await select.locator('option').evaluateAll((os) => os.map((o) => o.value)), [...days, 'all']);
    assert.equal(await page.locator('.rp-svg title').count(), 24, '24 hourly slots, whatever the length of the period');
    assert.match((await page.locator('.rp-svg').getAttribute('aria-label')) ?? '', /^시간대별 그래프/);
    assert.equal(await page.locator('.rp-legend').first().locator('.rp-legend__item').count(), 4, '가입 · 시작 · 완주 · 접속한 사람');

    const sumOf = async (field) => {
      const titles = await page.locator('.rp-svg title').allTextContents();
      const re = field === 'signups' ? /가입 (\d+)명/ : /완주 (\d+)회/;
      return titles.reduce((n, t) => n + Number(re.exec(t)[1]), 0);
    };
    const total = (list, key) => list.reduce((n, d) => n + d[key].reduce((a, b) => a + b, 0), 0);

    const current = await select.inputValue();
    const other = days.find((d) => d !== current);
    await select.selectOption(other);
    await page.waitForFunction((label) => document.querySelector('.rp-svg')?.getAttribute('aria-label')?.includes(label), dayLabel(other));
    const picked = report.hourly.days.filter((d) => d.date === other);
    assert.equal(await sumOf('signups'), total(picked, 'signups'));
    assert.equal(await sumOf('completes'), total(picked, 'completes'));
    const summaryDay = await download(page, 'dl-summary');
    assert.ok(summaryDay.text.includes(`[시간대별 24칸 — ${dayLabel(other)}`), 'the CSV is about the chosen day');
    const section = summaryDay.text.split('\r\n').slice(summaryDay.text.split('\r\n').findIndex((l) => l.includes('[시간대별 24칸 — ' + dayLabel(other))) + 1);
    assert.deepEqual(section.slice(1, 25).map((l) => l.split(',')[0]), Array.from({ length: 24 }, (_, h) => `${h}시`), '24 rows');
    const shareDay = await download(page, 'dl-share');
    assert.ok(shareDay.text.includes(`>${dayLabel(other)}</h3>`));

    await select.selectOption('all');
    await page.waitForFunction(() => document.querySelector('.rp-svg')?.getAttribute('aria-label')?.includes('전체 기간 합산'));
    assert.equal(await page.locator('.rp-svg title').count(), 24);
    assert.equal(await sumOf('signups'), total(report.hourly.days, 'signups'));
    assert.match(await page.locator('.rp-note', { hasText: '날짜마다 센 값' }).innerText(), /시간대별로 더한/);
    const summaryAll = await download(page, 'dl-summary');
    assert.ok(summaryAll.text.includes('[시간대별 24칸 — 전체 기간 합산'));
    noErrors(errors);
  });

  it('categories: folded at first, the name button opens its row with ALL of its challenges (the same numbers as the server), by mouse and keyboard', async () => {
    const { page, errors } = await openReport(env);
    await reportReady(page);
    const report = await fetchReport(page);
    const buttons = page.locator('[data-act="toggle-cat"]');
    assert.equal(await buttons.count(), report.categories.length);
    assert.deepEqual(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('aria-expanded'))), report.categories.map(() => 'false'));
    assert.equal(await page.locator('.rp-cat__detail').evaluateAll((els) => els.filter((el) => el.offsetParent !== null).length), 0, 'every row starts folded');

    // the row numbers are the server's
    const first = report.categories[0];
    const rowText = await page.locator('.rp-cat__row').first().innerText();
    for (const part of [`${formatNumber(first.completions)}회`, formatPercent(first.completionShare), `${formatNumber(first.startedUsers)}명`, `${formatNumber(first.pointsAwarded)}점`, `${formatDecimal(first.avgPerChallenge)}명`]) assert.ok(rowText.includes(part), `${part} in "${rowText}"`);

    await buttons.first().click();
    assert.equal(await buttons.first().getAttribute('aria-expanded'), 'true');
    const detail = page.locator(`#rpCat-${first.id}`);
    assert.equal(await detail.isVisible(), true);
    assert.equal(await detail.locator('.rp-table tbody tr').count(), first.challengeIds.length, 'all the challenges of the category');
    for (const id of first.challengeIds) {
      const c = report.challenges.find((x) => x.id === id);
      const text = await detail.locator('tbody tr', { hasText: c.title }).innerText();
      assert.ok(text.includes(`${formatNumber(c.started)}명`) && text.includes(`${formatNumber(c.completed)}명`) && text.includes(formatPercent(c.completionRate)), `${c.title}: ${text}`);
    }
    const second = report.categories[1];
    await buttons.nth(1).focus();
    await page.keyboard.press('Enter');
    assert.equal(await buttons.nth(1).getAttribute('aria-expanded'), 'true', 'Enter opens');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.cat), second.id, 'the focus stays on the button');
    await page.keyboard.press('Space');
    assert.equal(await buttons.nth(1).getAttribute('aria-expanded'), 'false', 'Space folds');
    assert.equal(await page.locator(`#rpCat-${second.id}`).isVisible(), false);

    // a repaint (another day in the time flow) keeps what is open
    await page.locator('[data-ctl="hourday"]').selectOption('all');
    await page.waitForFunction(() => document.querySelector('.rp-svg')?.getAttribute('aria-label')?.includes('전체 기간 합산'));
    assert.equal(await page.locator(`#rpCat-${first.id}`).isVisible(), true);
    assert.equal(await page.locator('[data-act="toggle-cat"]').first().getAttribute('aria-expanded'), 'true');

    // open / fold all
    await page.locator('[data-act="toggle-all-cats"]').click();
    assert.equal(await page.locator('[data-act="toggle-all-cats"]').innerText(), '모두 접기');
    assert.deepEqual(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('aria-expanded'))), report.categories.map(() => 'true'));
    await page.locator('[data-act="toggle-all-cats"]').click();
    assert.deepEqual(await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('aria-expanded'))), report.categories.map(() => 'false'));
    noErrors(errors);
  });

  it('with the real manifest all 20 challenges are inside their category (9 · 4 · 2 · 5) and the quiz card has the five quizzes', async () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
    const { page, errors } = await openReport(env, { manifest, db: reportDb({ manifest, users: 60 }) });
    await reportReady(page);
    await page.locator('[data-act="toggle-all-cats"]').click();
    const counts = await page.locator('.rp-cat-table > .rp-cat').evaluateAll((els) => els.map((el) => [el.dataset.cat, el.querySelectorAll('.rp-cat__detail .rp-table tbody tr').length]));
    assert.deepEqual(counts, [['copilot-cowork', 9], ['code-runtime', 4], ['studio-agent365', 2], ['quiz', 5]]);
    assert.equal(await page.locator('.rp-cat__detail .rp-table tbody tr').evaluateAll((els) => els.filter((el) => el.offsetParent !== null).length), 20, 'all 20 are visible, none cut off');
    assert.equal(await page.locator('.rp-quiz').count(), 5);
    const report = await fetchReport(page);
    assert.deepEqual(report.categories.map((c) => c.challengeCount), [9, 4, 2, 5]);
    noErrors(errors);
  });

  it('a challenge without a (known) category is listed under "기타" and the numbers still add up', async () => {
    const manifest = reportManifest();
    manifest.labs = manifest.labs.map((lab) => {
      if (lab.id === 'ch-1') return Object.fromEntries(Object.entries(lab).filter(([key]) => key !== 'category'));
      return lab.id === 'ch-2' ? { ...lab, category: 'not-a-category' } : lab;
    });
    const { page, errors } = await openReport(env, { manifest, db: reportDb({ manifest }) });
    await reportReady(page);
    const report = await fetchReport(page);
    assert.deepEqual(report.categories.map((c) => c.id), ['copilot-cowork', 'code-runtime', 'studio-agent365', 'quiz', 'other']);
    assert.equal(report.categories.reduce((n, c) => n + c.completions, 0), report.totals.completions);
    const other = page.locator('.rp-cat[data-cat="other"]');
    assert.match(await other.locator('.rp-cat__row').innerText(), /기타/);
    await other.locator('[data-act="toggle-cat"]').click();
    assert.equal(await other.locator('.rp-cat__detail .rp-table tbody tr').count(), 2, 'ch-1 (no category) and ch-2 (unknown category)');
    noErrors(errors);
  });

  it('a category without records shows zeros (and "-" for what cannot be calculated) instead of breaking', async () => {
    const manifest = reportManifest();
    const db = reportDb({ manifest });
    // nobody did anything in the third category (the third click challenge → studio-agent365)
    const hidden = new Set(manifest.labs.filter((lab) => lab.category === 'studio-agent365').map((lab) => lab.id));
    for (const rows of Object.values(db.challengeProgress)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
    for (const rows of Object.values(db.pointLedger)) for (const id of Object.keys(rows)) if (hidden.has(id)) delete rows[id];
    const { page, errors } = await openReport(env, { manifest, db });
    await reportReady(page);
    const report = await fetchReport(page);
    const empty = report.categories.find((c) => c.id === 'studio-agent365');
    assert.deepEqual({ completions: empty.completions, startedUsers: empty.startedUsers, completionRate: empty.completionRate }, { completions: 0, startedUsers: 0, completionRate: 0 });
    const text = await page.locator('.rp-cat[data-cat="studio-agent365"] .rp-cat__row').innerText();
    assert.match(text, /0회/);
    assert.match(text, /-/, 'rates with nobody who started are "-"');
    assert.doesNotMatch(text, /NaN|undefined|Infinity/);
    noErrors(errors);
  });

  it('the quiz card: one card per quiz with people by score, and the added-up distribution of all quiz points', async () => {
    const { page, errors } = await openReport(env);
    await reportReady(page);
    const report = await fetchReport(page);
    assert.equal(await page.locator('#rpQuizTitle').innerText(), '퀴즈 점수 분포');
    const quizIds = report.categories.find((c) => c.id === 'quiz').challengeIds;
    assert.equal(await page.locator('.rp-quiz').count(), quizIds.length);
    for (const id of quizIds) {
      const c = report.challenges.find((x) => x.id === id);
      const text = await page.locator('.rp-quiz', { hasText: c.title }).innerText();
      assert.ok(text.includes(`${formatNumber(c.started)}명`), `${c.title} 참가`);
      assert.ok(text.includes(`${formatNumber(c.score.perfect)}명`), `${c.title} 만점`);
      assert.equal(await page.locator('.rp-quiz', { hasText: c.title }).locator('.rp-hist__col').count(), c.score.total + 1, 'one column per possible score');
    }
    const rows = page.locator('.rp-quiz-total .adm-ch-dist__row');
    assert.equal(await rows.count(), report.quiz.distribution.length);
    assert.deepEqual(
      await rows.locator('.adm-ch-dist__count b').allTextContents(),
      report.quiz.distribution.map((d) => `${formatNumber(d.users)}명`),
    );
    assert.equal(report.quiz.distribution.reduce((n, d) => n + d.users, 0), report.quiz.participants);
    assert.match(await page.locator('.rp-quiz-total .rp-sub').innerText(), new RegExp(`최대 ${formatNumber(report.quiz.maxPoints)}점`));
    noErrors(errors);
  });

  it('an older server (without categories, hourly and quiz) still gives a usable screen and downloads', async () => {
    const { page: source } = await openReport(env);
    await reportReady(source);
    const full = await fetchReport(source);
    const { summary: _s, categories: _c, hourly: _h, quiz: _q, ...old } = full;
    const manifest = reportManifest();
    const { page, errors } = await openLiveChallengeAdmin(env, {
      manifest,
      mode: null,
      routes: { '**/api/admin/report**': (route) => json(route, 200, old) },
    });
    await page.goto(`${env.base}/admin/?view=report`);
    await reportReady(page);
    assert.equal(await tileValue(page, 0), formatNumber(old.totals.users));
    assert.equal(await page.locator('.rp-sum').count(), 0, 'no summary card without report.summary');
    assert.equal(await page.locator('.rp-tile').count(), 6, 'the previous six overview tiles instead');
    assert.equal(await page.locator('.rp-period-now').count(), 1, 'the period line is still there');
    assert.equal(await page.locator('.rp-cat-table').count(), 0, 'no category table without data for it');
    assert.equal(await page.locator('#rpChTitle').innerText(), '챌린지별 현황', 'the plain challenge table instead');
    assert.equal(await page.locator('.rp-table').first().locator('tbody tr').count(), old.challenges.length);
    assert.equal(await page.locator('.rp-svg').count(), 1, 'the previous time chart');
    assert.equal(await page.locator('#rpScoreTitle').innerText(), '게임 · 시험 점수');
    assert.equal(await page.locator('[data-ctl="hourday"]').count(), 0);
    const summary = await download(page, 'dl-summary');
    assert.ok(summary.text.includes('[챌린지별]') && !summary.text.includes('[카테고리별') && !summary.text.includes('[핵심 성과 요약') && summary.text.includes('총 사용자(명),'));
    const share = await download(page, 'dl-share');
    assert.ok(share.text.includes('<h2>챌린지별 현황</h2>') && share.text.includes('<h2>게임·시험 점수</h2>') && share.text.includes('<h2>한눈에 보기</h2>') && !share.text.includes('핵심 성과 요약'));
    noErrors(errors);
  });

  it('keyboard: the downloads are reachable with Tab and show a focus ring', async () => {
    const { page } = await openReport(env);
    await reportReady(page);
    let reached = false;
    for (let i = 0; i < 30 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.dataset?.act === 'dl-summary');
    }
    assert.equal(reached, true, 'Tab reaches 요약 CSV');
    const outline = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    assert.notEqual(outline.style, 'none');
    assert.ok(outline.width >= 2);
  });

  it('server errors: "accounts off" is explained, a failing request shows a banner and the retry button brings the report back', async () => {
    let state = 'off';
    const empty = buildReport({ users: [], progress: [], ledger: [], prizes: [], challenges: [], events: [], period: periodOf(null, null), nowMs: Date.now() });
    const { page, errors } = await openLiveChallengeAdmin(env, {
      manifest: reportManifest(),
      mode: null,
      routes: {
        '**/api/admin/report**': (route) =>
          state === 'off' ? json(route, 404, { error: '아직 계정 기능이 준비되지 않았어요.', code: 'accounts_disabled' }) : state === 'fail' ? json(route, 500, { error: '서버에 문제가 생겼어요.', code: 'server_error' }) : json(route, 200, empty),
      },
    });
    await page.goto(`${env.base}/admin/?view=report`);
    await page.locator('.kit-banner').getByText('계정 기능이 아직 꺼져 있어요').waitFor();
    assert.equal(await page.locator('.rp-tile').count(), 0, 'nothing to show before the first report');
    assert.equal(await page.locator('[data-f="body"]').getAttribute('aria-busy'), 'false');

    state = 'fail';
    await page.locator('.kit-banner [data-act="refresh"]').click();
    await page.locator('.kit-banner').getByText('정보를 불러오지 못했어요').waitFor();

    state = 'ok';
    await page.locator('.kit-banner [data-act="refresh"]').click();
    await page.locator('.rp-tile').first().waitFor();
    assert.equal(await page.locator('.kit-banner').count(), 0);
    assert.equal(await tileValue(page, 0), '0');
    assert.equal(await page.locator('.rp-sum').count(), 1, 'the summary card is there for an (empty) answer of the new server');
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  });

  it('the admin API refuses the report without the instructor token and rejects a bad period', async () => {
    const { page } = await openReport(env);
    await reportReady(page);
    const result = await page.evaluate(async () => {
      const { handle } = await import('/assets/js/shared/mock-api.js');
      const { api } = await import('/assets/js/shared/api-client.js');
      const none = await handle({ method: 'GET', path: '/api/admin/report', query: {}, token: null });
      const user = await handle({ method: 'GET', path: '/api/admin/report', query: {}, token: window.HL_MOCK.userTokenFor('minji@example.com').token });
      const bad = await api.admin.report({ from: '2026-12-16', to: '2026-12-15' }).then(
        () => 0,
        (error) => error.status,
      );
      const garbage = await api.admin.report({ from: '15.12.2026' }).then(
        () => 0,
        (error) => error.status,
      );
      return { none: none.status, user: user.status, bad, garbage };
    });
    assert.equal(result.none, 401);
    assert.ok([401, 403].includes(result.user), `a user token is not an instructor token (got ${result.user})`);
    assert.equal(result.bad, 400);
    assert.equal(result.garbage, 400);
  });
});
