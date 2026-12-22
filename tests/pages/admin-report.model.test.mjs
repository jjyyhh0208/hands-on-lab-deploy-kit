import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ROOT } from '../../tools/build/lib.mjs';
import { buildReport, periodOf } from '../../assets/js/shared/mock-report.js';
import { demoReportData } from '../../assets/js/shared/mock-report-seed.js';
import { parseExamQuestions, parseGameQuestions } from '../../assets/js/shared/question-labels.js';
import { bucketLabel, categoriesOf, categoryChallenges, categoryName, completionRanking, csvCell, csvFile, dayLabel, defaultHourlyDate, donutSvg, eventsSinceText, formatDuration, hasScoredKinds, hourlyChartOptions, hourlyRows, hourlyTitle, kindLabel, noEventsText, periodText, pointsForRounds, quizCard, quizChallenges, rankedChallenges, rateText, resolveHourly, stamp, summaryCsv, summaryNotes, summaryOf, summaryTiers, summaryTiles, timelineSvg, unlistedCompletions, usersCsv } from '../../admin/report-model.js';
import { SHARE_TITLE, shareHtml } from '../../admin/report-share.js';

/* The report's pure parts (CSV, labels, SVG chart, share page) — no browser. */

const kst = (text) => Date.parse(`${text.replace(' ', 'T')}:00+09:00`);
const iso = (text) => new Date(kst(text)).toISOString();
const NOW = kst('2026-12-16 18:00');

/** Rows that carry personal data in the input (ids, titles); the report must keep all of it out. */
const CANARIES = { ids: ['7f3a-canary-user-1', '7f3a-canary-user-2'], emails: ['canary.one@example.com', 'canary.two@example.com'], names: ['카나리아원', '카나리아투'] };
const specs = [
  { id: 'a', title: '첫 프롬프트 보내기', points: 50, total: 4, published: true, kind: 'click', version: '1', category: 'copilot-cowork' },
  { id: 'g', title: '블록 러너 퀴즈', points: 100, total: 5, published: true, kind: 'game', version: '1', category: 'quiz' },
  { id: 'x', title: '시험 <b>굵게</b> & "따옴표"', points: 100, total: 10, published: true, kind: 'exam', version: '1', category: 'quiz' },
];
const [u1, u2] = CANARIES.ids;
const run = (userId, challengeId, done, at) => ({ userId, challengeId, done, version: '1', firstStartedAt: iso(at) });
const row = (userId, challengeId, points, at, durationSec, bestRounds) => ({ userId, challengeId, points, awardedAt: iso(at), durationSec, ...(bestRounds === undefined ? {} : { bestRounds }) });
const ev = (userId, type, at, extra = {}) => ({ userId, type, at: iso(at), challengeId: '', qid: null, correct: null, value: null, seconds: null, result: '', ...extra });

const input = (events = []) => ({
  nowMs: NOW,
  period: periodOf(null, null),
  challenges: specs,
  users: [
    { id: u1, createdAt: iso('2026-12-15 10:00') },
    { id: u2, createdAt: iso('2026-12-15 10:30') },
  ],
  progress: [run(u1, 'a', 4, '2026-12-15 10:05'), run(u2, 'a', 2, '2026-12-15 10:35'), run(u1, 'g', 0, '2026-12-15 10:20')],
  ledger: [row(u1, 'a', 50, '2026-12-15 10:15', 600), row(u1, 'g', 60, '2026-12-15 10:30', 30, 3)],
  prizes: [{ userId: u1, received: true, receivedAt: iso('2026-12-15 12:00') }],
  events,
});
const EVENTS = [
  ev(u1, 'login', '2026-12-15 10:00'),
  ev(u2, 'login', '2026-12-16 10:00'),
  ev(u1, 'answer', '2026-12-15 10:21', { challengeId: 'g', qid: 61, correct: false }),
  ev(u2, 'answer', '2026-12-15 10:36', { challengeId: 'g', qid: 61, correct: true }),
  ev(u1, 'run_start', '2026-12-15 10:05', { challengeId: 'a' }),
  ev(u1, 'game_end', '2026-12-15 10:30', { challengeId: 'g', value: 3, result: 'over' }),
];
const withData = () => buildReport(input(EVENTS));
const withoutEvents = () => buildReport(input());

/** Anything that would identify a person. */
function leaks(text) {
  const found = [];
  for (const needle of [...CANARIES.ids, ...CANARIES.emails, ...CANARIES.names]) if (text.includes(needle)) found.push(needle);
  const email = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(text);
  if (email) found.push(email[0]);
  return found;
}

describe('CSV', () => {
  it('starts with a BOM, ends lines with CRLF and quotes what needs quoting', () => {
    const text = csvFile([['a', 'b,c', 'd"e', 'f\ng'], [1, null, true]]);
    assert.equal(text.charCodeAt(0), 0xfeff);
    assert.equal(text.slice(1), 'a,"b,c","d""e","f\ng"\r\n1,,Y\r\n');
  });

  it('keeps spreadsheet formulas from running: text that starts with = + - @ gets a leading apostrophe, numbers stay numbers', () => {
    for (const bad of ['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tx', '\rx']) assert.ok(csvCell(bad).startsWith(`'`) || csvCell(bad).startsWith(`"'`), bad);
    assert.equal(csvCell(-5), '-5');
    assert.equal(csvCell(0.7), '0.7');
    assert.equal(csvCell('민지'), '민지');
    assert.equal(csvCell(Number.NaN), '');
  });

  it('the per-user table has one row per user with the e-mail, nickname, titles of the finished challenges, points, prize and the finished challenges per category', () => {
    const users = [
      { email: 'minji@example.com', nickname: '민지', createdAt: '2026-12-15T01:00:00.000Z', lastSeenAt: '2026-12-15T02:30:00.000Z', completedChallenges: ['a', 'g'], totalPoints: 150, prize: { received: true, receivedAt: '2026-12-15T03:00:00.000Z' } },
      { email: null, nickname: '=HYPERLINK("x")', createdAt: '2026-12-15T01:10:00.000Z', lastSeenAt: '', completedChallenges: [], totalPoints: 0, prize: { received: false, receivedAt: null } },
      { email: 'old@example.com', nickname: null, createdAt: '2026-12-15T01:20:00.000Z', lastSeenAt: '', completedChallenges: ['a', 'gone', 'g', 'g2'], totalPoints: 0, prize: { received: false, receivedAt: null } },
    ];
    const categoryOf = (id) => ({ a: 'copilot-cowork', g: 'quiz', g2: 'brand-new' })[id];
    const lines = usersCsv(users, (id) => ({ a: '첫 프롬프트', g: '블록 러너' })[id] ?? id, categoryOf).slice(1).trimEnd().split('\r\n');
    assert.equal(lines.length, 4);
    assert.equal(
      lines[0],
      '이메일,닉네임,가입 시각(KST),마지막 활동(KST),완주한 챌린지 수,완주한 챌린지,포인트,상품 수령,수령 시각(KST),완주 개수 - 코파일럿 · 코워크,완주 개수 - 코드 · Managed Runtime,완주 개수 - Copilot Studio · Agent 365,완주 개수 - 퀴즈,완주 개수 - 기타',
    );
    assert.equal(lines[1], 'minji@example.com,민지,2026-12-15 10:00,2026-12-15 11:30,2,첫 프롬프트 / 블록 러너,150,Y,2026-12-15 12:00,1,0,0,1,0');
    assert.match(lines[2], /^,"'=HYPERLINK\(""x""\)",2026-12-15 10:10,,0,,0,N,,0,0,0,0,0$/);
    // a challenge that is not in the manifest or has an unknown category counts as "기타"
    assert.match(lines[3], /,N,,1,0,0,1,2$/);
    assert.match(usersCsv(users).split('\r\n')[1], /,0,0,0,0,2$/, 'without a category lookup every finished challenge is "기타"');
  });

  it('the summary CSV is complete, readable and anonymous', () => {
    const text = summaryCsv(withData());
    assert.equal(text.charCodeAt(0), 0xfeff);
    for (const part of ['챌린지 랩 사용 현황 리포트', '보고 기간', '생성 시각(KST),2026-12-16 18:00', '[핵심 성과 요약', '[점수 구간별 인원', '[챌린지별 완료 인원', '[요약]', '[챌린지별]', '[시간 흐름', '[막히는 지점', '[게임·시험 점수 분포', '[문제별 오답률', '[완주 개수별 사용자 수]', '[포인트 구간별 사용자 수]', '[날짜별 접속', '[다시 시도]', '[게임 한 판 결과]']) {
      assert.ok(text.includes(part), `missing: ${part}`);
    }
    assert.ok(text.indexOf('[핵심 성과 요약') < text.indexOf('[요약]') && text.indexOf('[핵심 성과 요약') < text.indexOf('[챌린지별]'), 'the summary is the first section');
    // what the summary holds is not repeated in the overview rows: one number, one place
    assert.ok(text.includes('총 참여자 수(명),2'));
    for (const gone of ['총 사용자(명)', '참여한 사용자(명)', '참여율,', '사용자 1명당 평균 완주 개수', '사용자 1명당 평균 포인트']) assert.ok(!text.includes(gone), gone);
    assert.ok(text.includes('1,첫 프롬프트 보내기,따라 하기,2,1,50%,600,600'));
    assert.deepEqual(leaks(text), []);
  });

  it('the summary CSV starts with the six headline numbers, the score steps and every challenge by finished people', () => {
    const lines = summaryCsv(withData()).slice(1).split('\r\n');
    const section = (head) => {
      const at = lines.findIndex((l) => l.includes(head));
      assert.ok(at >= 0, `missing: ${head}`);
      return lines.slice(at + 1, lines.indexOf('', at));
    };
    const head = section('[핵심 성과 요약');
    assert.equal(head[0], '항목,값,설명');
    assert.equal(head[1], '총 참여자 수(명),2,가입한 2명 모두 참여');
    assert.equal(head[3], '평균 플레이 시간(초),600,10분 · 완주 기록이 있는 1명 기준');
    assert.equal(head[4], '챌린지 1개 완주당 평균 소요 시간(초),600,10분');
    assert.equal(head[5], '평균 점수(점),55,만점 250점 중');
    assert.equal(head[6], '최고 점수(점),110,만점 250점 중');
    assert.equal(head[8], '1인당 평균 완료 챌린지(개),0.5,총 3개 중');
    assert.ok(head.some((l) => l.startsWith('안내,') && l.includes('소요 시간') && l.includes('기다린 시간')), 'the play-time limits are written down');
    assert.deepEqual(section('[점수 구간별 인원'), ['구간,인원(명),참여자 대비 비율', '800점 이상,0,0%', '"1,600점 이상",0,0%', '"2,000점 이상",0,0%']);
    assert.ok(lines.some((l) => l.includes('[점수 구간별 인원') && l.includes('누적')), 'the steps say that they are cumulative');
    const done = section('[챌린지별 완료 인원');
    assert.equal(done[0], '순위,챌린지,유형,완료(명),시작(명)');
    assert.deepEqual(done.slice(1), ['1,첫 프롬프트 보내기,따라 하기,1,2', ',블록 러너 퀴즈,게임,0,1', ',"시험 <b>굵게</b> & ""따옴표""",시험,0,0']);
  });

  it('the summary CSV has the categories (with every challenge of each), the 24 hours of the chosen day, and the quiz scores', () => {
    const lines = summaryCsv(withData(), { hourChoice: '2026-12-15' }).slice(1).split('\r\n');
    const section = (head) => {
      const at = lines.findIndex((l) => l.includes(head));
      assert.ok(at >= 0, `missing: ${head}`);
      const end = lines.indexOf('', at);
      return lines.slice(at + 1, end);
    };
    const cats = section('[카테고리별 완주');
    assert.match(cats[0], /^카테고리,챌린지\(개\),완주 횟수\(회\),전체 완주 중 비중,완주한 사람\(명\),시작한 사람\(명\),완주율/);
    // 코파일럿 · 코워크: 1 challenge, 1 completion = 100 %, 1 of the 2 who started, 50 points
    assert.equal(cats[1], '코파일럿 · 코워크,1,1,100%,1,2,50%,1,50,1,50%');
    assert.equal(cats[2], '코드 · Managed Runtime,0,0,0%,0,0,,0,0,,'); // nothing counted: no rate, no average (blank cells, not a text that a spreadsheet could read as a formula)
    assert.equal(cats[4], '퀴즈,2,0,0%,0,1,0%,1,60,0,0%');
    assert.equal(cats.length, 5, 'the four categories, no "기타" without anything in it');
    // every category lists ALL of its challenges (also the quiz nobody played), whether the screen shows them folded or not
    const inside = section('[카테고리 안 챌린지별');
    assert.deepEqual(inside.slice(1).map((l) => l.split(',').slice(0, 1)[0]), ['코파일럿 · 코워크', '코드 · Managed Runtime', 'Copilot Studio · Agent 365', '퀴즈', '퀴즈']);
    assert.ok(inside.some((l) => l.startsWith('코드 · Managed Runtime') && l.includes('(챌린지 없음)')));
    assert.ok(inside.some((l) => l.startsWith('퀴즈') && l.includes('"시험 <b>굵게</b> & ""따옴표"""')));

    const day = section('[시간대별 24칸 — 12월 15일(화)');
    assert.equal(day[0], '시각(한국 시간),가입(명),시작(회),완주(회),접속한 사람(명)');
    assert.equal(day.length, 25, 'a header and 24 hours');
    assert.deepEqual(day.slice(1).map((l) => l.split(',')[0]), Array.from({ length: 24 }, (_, h) => `${h}시`));
    assert.equal(day[11], '10시,2,3,1,1');
    assert.equal(day[1], '0시,0,0,0,0');
    assert.equal(day[24], '23시,0,0,0,0');
    assert.equal(section('[시간대별 24칸 — 전체 기간 합산')[11], '10시,2,3,1,2', 'all days added up');

    const quiz = section('[퀴즈 점수 분포');
    assert.equal(quiz[0], '챌린지,참가(명),만점(명),만점률,평균 점수(점),만점(점),점수(점): 사람 수');
    assert.equal(quiz[1], '블록 러너 퀴즈,1,0,0%,60,100,0:0 20:0 40:0 60:1 80:0 100:0');
    assert.equal(quiz[2], '"시험 <b>굵게</b> & ""따옴표""",0,0,0%,,100,0:0 10:0 20:0 30:0 40:0 50:0 60:0 70:0 80:0 90:0 100:0'); // a quiz nobody played shows 0 people
    const total = section('[퀴즈 전체 합산 점수 분포');
    assert.deepEqual(total.slice(0, 6), ['점수 구간,사람(명)', '0점,0', '1~40점,0', '41~80점,1', '81~120점,0', '121~160점,0']);
    assert.ok(total.includes('퀴즈에 참가한 사람(명),1') && total.includes('평균 합산 점수(점),60'));
    assert.deepEqual(leaks(lines.join('\n')), []);
  });
});

describe('hourly time flow (24 KST slots)', () => {
  it('shows today when it has records, else the latest day; "all" adds the days up; a stale choice falls back', () => {
    const report = withData();
    assert.equal(report.generatedAtKst, '2026-12-16 18:00');
    assert.equal(defaultHourlyDate(report), '2026-12-16'); // today has a login line
    assert.equal(defaultHourlyDate({ ...report, generatedAtKst: '2026-12-20 09:00' }), '2026-12-16', 'today without records → the latest day');
    assert.equal(defaultHourlyDate({ ...report, hourly: { days: [] } }), null);
    assert.deepEqual(resolveHourly(report), { mode: 'day', date: '2026-12-16' });
    assert.deepEqual(resolveHourly(report, '2026-12-15'), { mode: 'day', date: '2026-12-15' });
    assert.deepEqual(resolveHourly(report, 'all'), { mode: 'all', date: null });
    assert.deepEqual(resolveHourly(report, '2025-01-01'), { mode: 'day', date: '2026-12-16' });
    assert.equal(dayLabel('2026-12-16'), '12월 16일(수)');
    assert.equal(dayLabel('2026-12-15'), '12월 15일(화)');
    assert.equal(hourlyTitle({ mode: 'all', date: null }), '전체 기간 합산');
  });

  it('always has 24 rows, also for a day without records and when nothing was recorded', () => {
    const report = withData();
    const rows = hourlyRows(report, { mode: 'day', date: '2026-12-15' });
    assert.equal(rows.length, 24);
    assert.deepEqual(rows.map((r) => r.hour), Array.from({ length: 24 }, (_, h) => h));
    assert.deepEqual(rows[10], { t: '10', hour: 10, signups: 2, starts: 3, completes: 1, access: 1 });
    assert.equal(hourlyRows(report, { mode: 'day', date: '2026-12-31' }).length, 24);
    assert.deepEqual(hourlyRows(report, { mode: 'all', date: null })[10], { t: '10', hour: 10, signups: 2, starts: 3, completes: 1, access: 2 });
    const none = { ...report, hourly: undefined };
    assert.equal(hourlyRows(none, { mode: 'all', date: null }).every((r) => r.signups + r.starts + r.completes + r.access === 0), true);
  });

  it('the chart draws the hours as 0시 … 23시, with the access line only when the activity log exists', () => {
    const report = withData();
    const rows = hourlyRows(report, resolveHourly(report, '2026-12-15'));
    const svg = timelineSvg({ buckets: rows }, hourlyChartOptions(report, '시간대별'));
    assert.equal((svg.match(/<polyline/g) ?? []).length, 4);
    assert.match(svg, />0시</);
    assert.match(svg, />23시</);
    assert.match(svg, /10시 · 가입 2명 · 시작 3회 · 완주 1회 · 접속한 사람 1명/);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    const quiet = withoutEvents();
    assert.equal((timelineSvg({ buckets: hourlyRows(quiet, resolveHourly(quiet)) }, hourlyChartOptions(quiet, '시간대별')).match(/<polyline/g) ?? []).length, 3);
  });
});

describe('categories and quiz scores (screen helpers)', () => {
  it('lists the challenges of a category (most started first), the unexplained rest, and where scores matter', () => {
    const report = withData();
    const [cowork, code, , quiz] = categoriesOf(report);
    assert.equal(categoryName(cowork), '코파일럿 · 코워크');
    assert.equal(categoryName(code), '코드 · Managed Runtime');
    assert.deepEqual(categoryChallenges(report, cowork).map((c) => c.id), ['a']);
    assert.deepEqual(categoryChallenges(report, quiz).map((c) => c.id), ['g', 'x']);
    assert.deepEqual(categoryChallenges(report, code), []);
    assert.equal(unlistedCompletions(report, quiz), 0);
    assert.equal(unlistedCompletions(report, { ...quiz, completions: 3 }), 3, 'completions of a challenge that left the manifest');
    assert.equal(hasScoredKinds(report, quiz), true);
    assert.equal(hasScoredKinds(report, cowork), false);
    assert.equal(rateText(0.5, 2), '50%');
    assert.equal(rateText(0, 0), '-');
    assert.deepEqual(categoriesOf({}), []);
  });

  it('the ring chart is drawn from the completions and is safe without any', () => {
    const svg = donutSvg(categoriesOf(withData()));
    assert.match(svg, /^<svg class="rp-donut"/);
    assert.equal((svg.match(/<circle /g) ?? []).length, 2, 'the track and the one category with completions');
    assert.match(svg, /코파일럿 · 코워크 · 완주 1회 · 100%/);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    const empty = donutSvg(categoriesOf(buildReport({ ...input(), users: [], progress: [], ledger: [], prizes: [], events: [] })));
    assert.equal((empty.match(/<circle /g) ?? []).length, 1, 'only the empty track');
    assert.ok(!/NaN|undefined|Infinity/.test(empty));
  });

  it('a quiz card shows points (not rounds) per score, also for a quiz nobody played', () => {
    const report = withData();
    const [game, exam] = quizChallenges(report);
    assert.deepEqual([game.id, exam.id], ['g', 'x']);
    assert.equal(pointsForRounds(game, 3), 60);
    assert.equal(pointsForRounds(exam, 7), 70);
    assert.equal(pointsForRounds(exam, 99), 100, 'never above full marks');
    const card = quizCard(game);
    assert.deepEqual(card.bars.map((b) => b.points), [0, 20, 40, 60, 80, 100]);
    assert.deepEqual(card.bars.map((b) => b.users), [0, 0, 0, 1, 0, 0]);
    assert.deepEqual({ started: card.started, perfect: card.perfect, avgPoints: card.avgPoints, maxPoints: card.maxPoints }, { started: 1, perfect: 0, avgPoints: 60, maxPoints: 100 });
    const nobody = quizCard(exam);
    assert.deepEqual({ started: nobody.started, perfect: nobody.perfect, avgPoints: nobody.avgPoints }, { started: 0, perfect: 0, avgPoints: null });
    assert.equal(nobody.bars.length, 11);
    assert.ok(nobody.bars.every((b) => b.users === 0));
  });
});

describe('summary card (screen helpers)', () => {
  it('has the five number tiles with the numbers of report.summary, in the order of the card', () => {
    const tiles = summaryTiles(withData());
    assert.deepEqual(tiles.map((t) => t.id), ['participants', 'playTime', 'avgPoints', 'maxPoints', 'avgCompleted']);
    assert.deepEqual(tiles.map((t) => t.label), ['총 참여자 수', '평균 플레이 시간', '평균 점수', '최고 점수', '1인당 평균 완료 챌린지']);
    assert.deepEqual(
      tiles.map((t) => [t.value, t.unit, t.subs]),
      [
        ['2', '명', ['가입한 2명 모두 참여']],
        ['10분', '', ['완주 기록이 있는 1명 기준', '챌린지 1개 완주당 10분']],
        ['55', '점', ['만점 250점 중']],
        ['110', '점', ['만점 250점 중']],
        ['0.5', '개', ['총 3개 중']],
      ],
    );
  });

  it('shows "가입 N명 중 참여 M명" when not everybody took part, and "-" (no unit) where nothing can be averaged', () => {
    const more = buildReport({ ...input(EVENTS), users: [...input().users, { id: 'u3-canary', createdAt: iso('2026-12-15 11:00') }] });
    assert.deepEqual(summaryTiles(more)[0].subs, ['가입 3명 중 참여 2명']);
    const none = summaryTiles(buildReport({ ...input(), users: [], progress: [], ledger: [], prizes: [], events: [] }));
    assert.deepEqual(none[0], { id: 'participants', label: '총 참여자 수', value: '0', unit: '명', subs: [] });
    assert.deepEqual(
      none.slice(1).map((t) => [t.value, t.unit]),
      [['-', ''], ['-', ''], ['-', ''], ['-', '']],
    );
    assert.deepEqual(none[1].subs, ['완주 기록이 아직 없어요']);
    assert.deepEqual(summaryTiers(buildReport({ ...input(), users: [], progress: [], ledger: [], prizes: [], events: [] })).map((t) => [t.label, t.usersText, t.shareText]), [
      ['800점 이상', '0명', '참여자가 아직 없어요'],
      ['1,600점 이상', '0명', '참여자가 아직 없어요'],
      ['2,000점 이상', '0명', '참여자가 아직 없어요'],
    ]);
  });

  it('the three score steps carry the people and their share of the participants', () => {
    const report = withData();
    const stepped = { ...report, summary: { ...report.summary, tiers: [{ min: 800, users: 3, share: 0.5 }, { min: 1600, users: 1, share: 0.167 }, { min: 2000, users: 1, share: 0.167 }] } };
    assert.deepEqual(
      summaryTiers(stepped).map((t) => [t.min, t.label, t.usersText, t.shareText]),
      [
        [800, '800점 이상', '3명', '참여자의 50%'],
        [1600, '1,600점 이상', '1명', '참여자의 16.7%'],
        [2000, '2,000점 이상', '1명', '참여자의 16.7%'],
      ],
    );
    assert.match(summaryNotes(stepped).tiers, /누적이에요. 2,000점 이상인 사람은 세 칸에 모두 들어 있어요/);
  });

  it('ranks every challenge by finished people (then started, then manifest order); tied counts share a rank', () => {
    const report = withData();
    assert.deepEqual(completionRanking(report).map((c) => [c.id, c.rank, c.completed, c.started]), [['a', 1, 1, 2], ['g', null, 0, 1], ['x', null, 0, 0]], 'nobody finished → no rank');
    const tied = { challenges: [{ id: 'p', title: 'p', kind: 'click', started: 5, completed: 3 }, { id: 'q', title: 'q', kind: 'click', started: 9, completed: 3 }, { id: 'r', title: 'r', kind: 'game', started: 1, completed: 7 }, { id: 's', title: 's', kind: 'click', started: 1, completed: 3 }] };
    assert.deepEqual(completionRanking(tied).map((c) => [c.id, c.rank]), [['r', 1], ['q', 2], ['p', 2], ['s', 2]]);
    assert.deepEqual(completionRanking({ challenges: [] }), []);
  });

  it('the notes say what the play time is made of and what it leaves out', () => {
    const notes = summaryNotes(withData());
    assert.match(notes.playTime, /사용자 1명이 완주한 챌린지들의 소요 시간을 모두 더한 값/);
    assert.match(notes.playTime, /완주 기록이 있는 사용자끼리 평균/);
    assert.match(notes.playTime, /완주하지 못한 시도와 기다린 시간은 들어 있지 않고/);
    assert.match(notes.playTime, /게임은 점수를 낸 판의 시간/);
    assert.match(notes.completion, /게임 · 시험은 만점/);
  });

  it('an older server without report.summary gives nothing (the screen then keeps the old overview tiles)', () => {
    const { summary: _s, ...old } = withData();
    assert.equal(summaryOf(old), null);
    assert.deepEqual(summaryTiles(old), []);
    assert.deepEqual(summaryTiers(old), []);
    assert.equal(summaryNotes(old).playTime, '');
    assert.equal(summaryOf({ summary: 'x' }), null);
    assert.equal(summaryOf({ summary: { participants: 1 } }), null, 'without the steps it is not a usable summary');
  });
});

describe('labels and formats', () => {
  it('reads the question texts of the real lab files (ids → text, no answers)', () => {
    const blocks = parseGameQuestions(readFileSync(join(ROOT, 'labs', 'ch-copilot-quiz-blocks', 'game', 'questions.js'), 'utf8'));
    assert.equal(blocks.size, 18);
    assert.match(blocks.get(61), /^한 대화 안에서 답과 글만 만들고/);
    for (const id of ['surfer', 'space', 'whack']) {
      const map = parseGameQuestions(readFileSync(join(ROOT, 'labs', `ch-copilot-quiz-${id}`, 'game', 'questions.js'), 'utf8'));
      assert.ok(map.size >= 10 && [...map.values()].every((t) => t.length > 3), id);
    }
    const exam = parseExamQuestions(JSON.parse(readFileSync(join(ROOT, 'labs', 'ch-copilot-exam', 'exam', 'questions.json'), 'utf8')));
    assert.ok(exam.size >= 20 && exam.has(5));
    assert.ok([...exam.values()].every((t) => !/<[a-z]/.test(t) && [...t].length <= 60));
  });

  it('formats durations, buckets, periods and kinds', () => {
    assert.deepEqual([45, 60, 742, 5400, 3600, null].map(formatDuration), ['45초', '1분', '12분 22초', '1시간 30분', '1시간', '-']);
    assert.equal(bucketLabel('2026-12-15'), '12/15');
    assert.equal(bucketLabel('2026-12-15T09'), '12/15 9시');
    assert.equal(kindLabel('exam'), '시험');
    assert.equal(stamp({ generatedAtKst: '2026-12-16 18:05' }), '20261216-1805');
    assert.equal(periodText(withData()), '2026년 12월 15일 (전체 기간)');
    assert.equal(periodText({ period: { from: '2026-12-15', to: '2026-12-16' } }), '2026년 12월 15일 ~ 2026년 12월 16일');
    assert.equal(periodText({ period: { from: '2026-12-15', to: '2026-12-15' } }), '2026년 12월 15일');
    assert.equal(periodText({ period: { from: null, to: null, firstActivity: null } }), '전체 기간');
    assert.equal(noEventsText({ period: {} }), '기록 시작 전이라 데이터가 없어요');
    assert.equal(noEventsText({ period: { from: '2026-12-15' } }), '이 기간에는 기록이 없어요');
  });

  it('says that the log began later than the records of the period, in the screen text, the share page and the summary CSV', () => {
    const late = buildReport(input([ev(u1, 'login', '2026-12-15 11:00'), ev(u1, 'answer', '2026-12-15 11:05', { challengeId: 'g', qid: 61, correct: false })]));
    assert.equal(late.events.incomplete, true);
    const sentence = '활동 기록은 2026-12-15 11:00(한국 시간)부터 쌓였어요. 그 전의 접속 · 오답 · 다시 시도는 기록이 없어요.';
    assert.equal(eventsSinceText(late), sentence);
    assert.equal(eventsSinceText(withData()), '');
    assert.equal(eventsSinceText(withoutEvents()), '');
    assert.ok(shareHtml(late).split(sentence).length - 1 === 2, 'under the wrong-answer ranking and the access card');
    assert.ok(!shareHtml(withData()).includes('쌓였어요'));
    const csv = summaryCsv(late);
    assert.ok(csv.includes('활동 기록 시작(KST),2026-12-15 11:00') && csv.includes(`안내,${sentence}`));
    assert.deepEqual(leaks(shareHtml(late) + csv), []);
  });

  it('lists the most started challenge first and the ones nobody started last', () => {
    const order = rankedChallenges({ challenges: [{ id: 'z', popularityRank: null }, { id: 'b', popularityRank: 2 }, { id: 'a', popularityRank: 1 }] });
    assert.deepEqual(order.map((c) => c.id), ['a', 'b', 'z']);
  });
});

describe('timeline chart (SVG)', () => {
  it('draws the three series with round axis numbers and never prints NaN', () => {
    const svg = timelineSvg(withData().timeline);
    assert.match(svg, /^<svg class="rp-svg" viewBox="0 0 880 300" role="img"/);
    assert.equal((svg.match(/<polyline/g) ?? []).length, 3);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    assert.match(svg, /12\/15 10시/);
  });

  it('copes with a single bucket, no data and thousands of hours', () => {
    const one = timelineSvg({ unit: 'hour', buckets: [{ t: '2026-12-15T10', signups: 1, starts: 0, completes: 0 }] });
    assert.ok(!/NaN/.test(one));
    assert.ok(!/NaN/.test(timelineSvg({ unit: 'day', buckets: [] })));
    const many = timelineSvg({ unit: 'hour', buckets: Array.from({ length: 300 }, (_, i) => ({ t: `2026-12-${String(1 + Math.floor(i / 24)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}`, signups: i % 7, starts: i % 5, completes: i % 3 })) });
    assert.ok(!/NaN/.test(many));
    assert.ok(!many.includes('<title>'), 'no per-hour hit areas beyond 200 buckets');
  });
});

describe('the one-page share summary', () => {
  const page = shareHtml(withData());

  it('is one self-contained file: no script, no link, no import, no url(), no address, nothing that makes a request', () => {
    assert.match(page, /^<!doctype html>/i);
    assert.match(page, /<html lang="ko">/);
    assert.equal(page.match(/<style>/g).length, 1);
    for (const forbidden of [/<script/i, /<link\b/i, /<img\b/i, /<iframe/i, /<object/i, /<embed/i, /<form/i, /@import/i, /url\(/i, /\bsrc\s*=/i, /\bhref\s*=/i, /\bon[a-z]+\s*=/i, /<base/i, /<meta[^>]+http-equiv/i]) {
      assert.doesNotMatch(page, forbidden, String(forbidden));
    }
    // the only address in the file is the SVG namespace, which is never fetched
    assert.deepEqual([...page.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]), [...page.matchAll(/xmlns="(http:\/\/www\.w3\.org\/2000\/svg)"/g)].map((m) => m[1]));
  });

  it('has the title, the period, the generation time, the charts and a print style', () => {
    assert.ok(SHARE_TITLE === '챌린지 랩 사용 현황 리포트' && page.includes(`<title>${SHARE_TITLE}</title>`) && page.includes(`<h1>${SHARE_TITLE}</h1>`));
    assert.match(page, /보고 기간 · 2026년 12월 15일/);
    assert.match(page, /생성 시각 · 2026-12-16 18:00 \(한국 시간\)/);
    assert.match(page, /<svg class="rp-svg"/);
    assert.match(page, /@page \{ size: A4/);
    assert.match(page, /@media print/);
    assert.match(page, /print-color-adjust: exact/);
    for (const heading of ['핵심 성과 요약', '포인트와 상품', '시간 흐름 (시간대별)', '챌린지 카테고리별 완주', '끝내지 못한 사람은 어디까지 갔을까요', '퀴즈 점수 분포', '오답이 많은 문제', '사용자 분포', '접속과 다시 시도']) assert.ok(page.includes(`<h2>${heading}</h2>`), heading);
    assert.ok(!page.includes('<h2>한눈에 보기</h2>'), 'the old overview tiles are merged into the summary');
  });

  it('starts with the summary: the five tiles, the three score steps and every challenge by finished people, before anything else', () => {
    assert.ok(page.indexOf('<h2>핵심 성과 요약</h2>') < page.indexOf('<h2>포인트와 상품</h2>') && page.indexOf('<h2>핵심 성과 요약</h2>') < page.indexOf('<h2>시간 흐름'));
    const summary = page.slice(page.indexOf('<h2>핵심 성과 요약</h2>'), page.indexOf('<h2>포인트와 상품</h2>'));
    for (const label of ['총 참여자 수', '평균 플레이 시간', '평균 점수', '최고 점수', '1인당 평균 완료 챌린지']) assert.ok(summary.includes(`<span>${label}</span>`), label);
    assert.equal(summary.split('class="tile" data-sum=').length - 1, 5);
    assert.ok(summary.includes('가입한 2명 모두 참여') && summary.includes('만점 250점 중') && summary.includes('총 3개 중') && summary.includes('챌린지 1개 완주당 10분'));
    assert.equal(summary.split('class="tier" data-tier=').length - 1, 3);
    for (const label of ['800점 이상', '1,600점 이상', '2,000점 이상']) assert.ok(summary.includes(`<span>${label}</span>`), label);
    assert.ok(summary.includes('누적이에요. 2,000점 이상인 사람은 세 칸에 모두 들어 있어요'));
    assert.ok(summary.includes('완주하지 못한 시도와 기다린 시간은 들어 있지 않고'), 'the play-time limits are on the page');
    assert.equal(summary.split('<li><em>').length - 1, 3, 'one bar row per challenge');
    assert.ok(summary.includes('시험 &lt;b&gt;굵게&lt;/b&gt;') && summary.includes('<span class="tag">만점</span>'), 'game and exam rows say that full marks count');
    assert.ok(summary.includes('게임 · 시험은 만점이에요'));
    // the overview keeps only what the summary does not hold
    const overview = page.slice(page.indexOf('<h2>포인트와 상품</h2>'), page.indexOf('<h2>시간 흐름'));
    assert.ok(overview.includes('지급한 포인트') && overview.includes('상품 수령') && !overview.includes('참여율') && !overview.includes('1명당 평균'));
  });

  it('has the categories with every challenge of each (nothing folded), the 24 hours, the ring and the quiz scores', () => {
    assert.match(page, /<svg class="rp-donut"/);
    assert.match(page, /완주 횟수와 비중/);
    assert.match(page, /챌린지 1개당 평균 완주 인원/);
    assert.match(page, /챌린지 개수가 다르니 1개당 수치로도 보세요/);
    assert.match(page, /완주는 따라 하기는 끝까지 한 것, 게임·시험\(퀴즈\)은 만점이에요/);
    // one block per category, each with its own challenge table; the quiz nobody played is there too
    assert.equal(page.split('<div class="catgrp">').length - 1, 4);
    for (const name of ['코파일럿 · 코워크', '코드 · Managed Runtime', 'Copilot Studio · Agent 365', '퀴즈']) assert.ok(page.includes(`<h3>${name}<small>`), name);
    assert.ok(page.includes('이 카테고리에는 아직 챌린지가 없어요'));
    const quizGroup = page.slice(page.indexOf('<h3>퀴즈<small>'));
    assert.ok(quizGroup.includes('블록 러너 퀴즈') && quizGroup.includes('시험 &lt;b&gt;굵게'));
    assert.match(page, /점수 있는 사람 1명/);
    // time flow: the chosen day (today by default) and all days added up, each with the four series
    assert.match(page, /<h3 style="[^"]*">12월 16일\(수\)<\/h3>/);
    assert.match(page, /<h3 style="[^"]*">전체 기간 합산<\/h3>/);
    assert.match(page, /접속한 사람/);
    assert.equal(page.split('<svg class="rp-svg"').length - 1, 2);
    const chosen = shareHtml(withData(), { hourChoice: '2026-12-15' });
    assert.match(chosen, /<h3 style="[^"]*">12월 15일\(화\)<\/h3>/);
    assert.equal(chosen.split('<svg class="rp-svg"').length - 1, 2);
    assert.equal(shareHtml(withData(), { hourChoice: 'all' }).split('<svg class="rp-svg"').length - 1, 1, 'all days chosen: one chart');
    // quiz scores: every quiz card, the histogram labels are points, and the added-up distribution
    assert.match(page, /퀴즈 전체 합산 — 사람별로 퀴즈 점수를 모두 더한 값 \(최대 200점\)/);
    assert.match(page, /참가 1명 · 만점 0명 \(0%\) · 평균 60 \/ 100점/);
    assert.match(page, /참가 0명 · 만점 0명 \(0%\) · 평균 - \/ 100점/);
    assert.match(page, /41~80점/);
  });

  it('an older server (no summary, categories, hourly or quiz yet) still gives the previous page', () => {
    const { summary: _s, categories: _c, hourly: _h, quiz: _q, ...old } = withData();
    const legacy = shareHtml(old);
    for (const heading of ['한눈에 보기', '챌린지별 현황', '게임·시험 점수']) assert.ok(legacy.includes(`<h2>${heading}</h2>`), heading);
    assert.ok(!legacy.includes('핵심 성과 요약') && legacy.includes('<span>참여율</span>'), 'the old overview tiles, no summary card');
    assert.ok(!legacy.includes('<svg class="rp-donut"') && !/NaN|undefined/.test(legacy));
    const csv = summaryCsv(old);
    assert.ok(csv.includes('[챌린지별]') && !csv.includes('[카테고리별') && !csv.includes('[시간대별 24칸') && csv.includes('[시간 흐름'));
    assert.ok(!csv.includes('[핵심 성과 요약') && csv.includes('총 사용자(명),2') && csv.includes('참여율,100%') && csv.includes('사용자 1명당 평균 포인트'), 'the previous summary rows');
    assert.match(legacy, /<svg class="rp-svg"/, 'the previous time chart');
    assert.deepEqual(leaks(legacy + csv), []);
  });

  it('has no e-mail, nickname, user id or address of a person anywhere', () => {
    assert.deepEqual(leaks(page), []);
    assert.deepEqual(leaks(shareHtml(withoutEvents())), []);
    assert.doesNotMatch(page, /개인 메모/);
  });

  it('shows only question numbers and wrong rates (no question text, no answers)', () => {
    assert.match(page, /블록 러너 퀴즈 · 문제 61/);
    assert.match(page, /50%/);
    assert.doesNotMatch(page, /explanation|정답은|해설/);
  });

  it('escapes challenge names (a title can never inject markup)', () => {
    assert.ok(!page.includes('<b>굵게</b>'));
    assert.ok(page.includes('시험 &lt;b&gt;굵게&lt;/b&gt; &amp; &quot;따옴표&quot;'));
  });

  it('without events it says that recording has not started, and still shows every other section', () => {
    const quiet = shareHtml(withoutEvents());
    assert.equal(quiet.split('기록 시작 전이라 데이터가 없어요').length - 1, 2, 'wrong-answer ranking and access card');
    assert.match(quiet, /<h2>핵심 성과 요약<\/h2>/);
    assert.match(quiet, /<svg class="rp-svg"/);
  });

  it('is complete and clean for an empty database', () => {
    const empty = shareHtml(buildReport({ ...input(), users: [], progress: [], ledger: [], prizes: [], events: [] }));
    assert.match(empty, /아직 기록이 없어요/);
    assert.ok(!/NaN|undefined|Infinity/.test(empty));
  });

  it('uses plain Korean: no maker-side wording', () => {
    for (const word of ['데모', '이번 챌린지에서는', '제작자', '샘플 데이터', 'Lorem']) assert.ok(!page.includes(word), word);
  });
});

describe('demo data of the mock API', () => {
  const idFor = (email) => `id-${email}`;
  const labs = [
    { id: 'a', kind: 'click', points: 50, total: 5, version: '1' },
    { id: 'g', kind: 'game', points: 100, total: 5, version: '1' },
    { id: 'x', kind: 'exam', points: 100, total: 5, version: '1' },
  ];
  it('is deterministic and every row hangs together (users, runs, scores, prizes, events)', () => {
    const base = kst('2026-12-16 12:00');
    const one = demoReportData({ labs, idFor, base, users: 30 });
    const two = demoReportData({ labs, idFor, base, users: 30 });
    assert.deepEqual(one, two);
    assert.equal(Object.keys(one.users).length, 30);
    assert.ok(Object.keys(one.userPrizes).length >= 5);
    assert.ok(one.activity.length > 100);
    for (const id of Object.keys(one.challengeProgress)) assert.ok(one.users[id]);
    for (const e of one.activity) assert.ok(Date.parse(e.at) <= base, 'no event in the future');
    for (const [id, rows] of Object.entries(one.pointLedger)) for (const l of Object.values(rows)) assert.ok(l.awardedAt <= base && l.points > 0 && one.users[id]);
    assert.ok(one.activity.some((e) => e.type === 'answer' && e.correct === false) && one.activity.some((e) => e.type === 'run_start'));
  });

  it('heavy players (`power`) reach the high score steps and leave everybody else\'s data as it was', () => {
    const base = kst('2026-12-16 12:00');
    const realLabs = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8')).labs.filter((lab) => lab.kind === 'challenge').map((lab) => ({ id: lab.id, kind: lab.game?.kind === 'exam' ? 'exam' : lab.game ? 'game' : 'click', points: lab.points, total: lab.totals.actions, version: lab.version }));
    const plain = demoReportData({ labs: realLabs, idFor, base, users: 64 });
    const heavy = demoReportData({ labs: realLabs, idFor, base, users: 64, power: 14 });
    const firstUsers = Object.keys(plain.users).slice(0, 50);
    for (const id of firstUsers) assert.deepEqual(heavy.pointLedger[id], plain.pointLedger[id], 'the first 50 players are the same with or without heavy players');
    const totalOf = (data, id) => Object.values(data.pointLedger[id] ?? {}).reduce((sum, l) => sum + l.points, 0);
    const reached = (data, min) => Object.keys(data.users).filter((id) => totalOf(data, id) >= min).length;
    assert.equal(reached(plain, 800), 0, 'without heavy players nobody gets near 800 points');
    assert.ok(reached(heavy, 800) >= 8 && reached(heavy, 1600) >= 3 && reached(heavy, 2000) >= 1, 'with them every step has people');
  });
});
