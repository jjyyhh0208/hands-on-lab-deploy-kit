/* Instructor report: pure helpers (labels, CSV files, the SVG charts shared by the screen and the share page). No DOM, so tests/pages/report.model.test.mjs runs them in Node. */

import { escapeHtml } from '../assets/js/shared/dom.js';
import { CHALLENGE_CATEGORIES, OTHER_CATEGORY, categoryIdOf, categoryLabel } from '../assets/js/shared/challenge-categories.js';

export const KIND_LABELS = { click: '따라 하기', game: '게임', exam: '시험' };
export const kindLabel = (kind) => KIND_LABELS[kind] ?? '따라 하기';

export const formatNumber = (n) => (Number.isFinite(n) ? n.toLocaleString('ko-KR') : '-');
export const formatPercent = (ratio) => (Number.isFinite(ratio) ? `${Math.round(ratio * 1000) / 10}%` : '-');
export const formatDecimal = (n) => (Number.isFinite(n) ? (Math.round(n * 10) / 10).toLocaleString('ko-KR') : '-');

/** 45 → '45초', 742 → '12분 22초', 5400 → '1시간 30분'. '-' for a missing value. */
export function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '-';
  const s = Math.round(sec);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}분 ${s % 60}초` : `${m}분`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`;
}

/** '2026-12-15' → '12/15'; 'YYYY-MM-DDTHH' → '12/15 10시'. */
export function bucketLabel(t) {
  const [date, hour] = String(t).split('T');
  const md = `${date.slice(5, 7)}/${date.slice(8, 10)}`;
  return hour === undefined ? md : `${md} ${Number(hour)}시`;
}

const dateKo = (iso) => (iso ? `${iso.slice(0, 4)}년 ${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일` : '');

/** The reporting period as text: the chosen dates, else the first and last day with activity. */
export function periodText(report) {
  const { from, to, firstActivity, lastActivity } = report.period ?? {};
  if (from || to) {
    if (from && to) return from === to ? dateKo(from) : `${dateKo(from)} ~ ${dateKo(to)}`;
    return from ? `${dateKo(from)} 이후` : `${dateKo(to)}까지`;
  }
  if (firstActivity && lastActivity) return firstActivity === lastActivity ? `${dateKo(firstActivity)} (전체 기간)` : `${dateKo(firstActivity)} ~ ${dateKo(lastActivity)} (전체 기간)`;
  return '전체 기간';
}

/** Challenges for the tables: the most started first (rank 1 …), those nobody started last in the manifest order. */
export const rankedChallenges = (report) => [...report.challenges].sort((a, b) => (a.popularityRank ?? 9999) - (b.popularityRank ?? 9999));

/** 'YYYYMMDD-HHmm' of the report's KST generation time, for file names. */
export const stamp = (report) => String(report.generatedAtKst ?? '').replace(/[^0-9 ]/g, '').replace(' ', '-');

/** The hint of an event card without events. A chosen period means "nothing in that period", otherwise the recording has not started. */
export const noEventsText = (report) => (report.period?.from || report.period?.to ? '이 기간에는 기록이 없어요' : '기록 시작 전이라 데이터가 없어요');

/** One sentence when the activity log began after part of the period: what only the log knows (answers, logins, retries) is missing before that. */
export const eventsSinceText = (report) =>
  report.events?.available && report.events.incomplete ? `활동 기록은 ${report.events.since}(한국 시간)부터 쌓였어요. 그 전의 접속 · 오답 · 다시 시도는 기록이 없어요.` : '';

/* ───────── hourly time flow (always 24 slots of one KST day, or all days added up per hour) ───────── */

export const HOURLY_ALL = 'all';
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** '2026-12-16' → '12월 16일(수)'. */
export function dayLabel(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  if (!y || !m || !d) return String(date);
  return `${m}월 ${d}일(${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** The days that have something (newest first), for the date list. */
export const hourlyDays = (report) => [...(report.hourly?.days ?? [])].map((d) => d.date).sort().reverse();

/** Today (the report's own KST day) when it has records, else the latest day with records, else null. */
export function defaultHourlyDate(report) {
  const days = hourlyDays(report);
  const today = String(report.generatedAtKst ?? '').slice(0, 10);
  return days.includes(today) ? today : (days[0] ?? null);
}

/** What the card shows: the chosen day, or every day added up ('all'); an empty or stale choice falls back to the default day. */
export function resolveHourly(report, choice = '') {
  if (choice === HOURLY_ALL) return { mode: 'all', date: null };
  if (choice && hourlyDays(report).includes(choice)) return { mode: 'day', date: choice };
  return { mode: 'day', date: defaultHourlyDate(report) };
}

export const hourlyTitle = ({ mode, date }) => (mode === 'all' ? '전체 기간 합산' : date ? dayLabel(date) : '기록 없음');

/** 24 rows (hour 0 … 23, KST): the day's counts, or the counts of all days added up. `t` is the two-digit hour so the rows work as chart buckets. */
export function hourlyRows(report, { mode, date }) {
  const days = (report.hourly?.days ?? []).filter((d) => mode === 'all' || d.date === date);
  return Array.from({ length: 24 }, (_, hour) => {
    const sum = (key) => days.reduce((n, d) => n + (d[key]?.[hour] ?? 0), 0);
    return { t: String(hour).padStart(2, '0'), hour, signups: sum('signups'), starts: sum('starts'), completes: sum('completes'), access: sum('access') };
  });
}

export const hourlyHasData = (rows) => rows.some((r) => r.signups || r.starts || r.completes || r.access);

export const HOURLY_SERIES = [
  { key: 'signups', label: '가입', color: 'var(--rp-c1)', shape: 'circle', unit: '명' },
  { key: 'starts', label: '시작', color: 'var(--rp-c2)', shape: 'square', unit: '회' },
  { key: 'completes', label: '완주', color: 'var(--rp-c3)', shape: 'diamond', unit: '회' },
  { key: 'access', label: '접속한 사람', color: 'var(--rp-c4)', shape: 'triangle', unit: '명' },
];

/** The access line only exists with an activity log. */
export const hourlySeries = (report) => HOURLY_SERIES.filter((s) => s.key !== 'access' || report.events?.available);

/** Chart options that draw `hourlyRows` as the line chart: the x axis says "9시", the tooltip lists the counts of that hour. */
export function hourlyChartOptions(report, label) {
  const series = hourlySeries(report);
  return {
    label,
    series,
    labelOf: (b) => `${b.hour}시`,
    titleOf: (b) => `${b.hour}시 · ${series.map((s) => `${s.label} ${b[s.key]}${s.unit}`).join(' · ')}`,
  };
}

/* ───────── categories (hub sections) ───────── */

/** `report.categories`; an older server that does not send it gives []. */
export const categoriesOf = (report) => (Array.isArray(report?.categories) ? report.categories : []);
export const categoryName = (category) => categoryLabel(category.id);

const CATEGORY_COLORS = { 'copilot-cowork': 'var(--rp-k1)', 'code-runtime': 'var(--rp-k2)', 'studio-agent365': 'var(--rp-k3)', quiz: 'var(--rp-k4)', other: 'var(--rp-k5)' };
export const categoryColor = (id) => CATEGORY_COLORS[id] ?? CATEGORY_COLORS.other;

/** The challenge rows of a category in the order of the challenge table (most started first). */
export function categoryChallenges(report, category) {
  const ids = new Set(category.challengeIds ?? []);
  return rankedChallenges(report).filter((c) => ids.has(c.id));
}

/** Completions of the category that no listed challenge row explains (a challenge that is not in the manifest any more). */
export const unlistedCompletions = (report, category) => Math.max(0, category.completions - categoryChallenges(report, category).reduce((n, c) => n + c.completed, 0));

/** A category with a game or an exam: "score" (any points) differs from "finished" (full marks), so the people with a score are shown too. */
export const hasScoredKinds = (report, category) => categoryChallenges(report, category).some((c) => c.kind !== 'click');

/** Rates are '-' when nobody started (nothing to divide by). */
export const rateText = (value, base) => (base > 0 ? formatPercent(value) : '-');

/** Ring chart of the completions per category (SVG; colours are CSS variables of the page). */
export function donutSvg(categories, { label = '카테고리별 완주 횟수' } = {}) {
  const R = 70;
  const CIRC = 2 * Math.PI * R;
  const total = categories.reduce((n, c) => n + c.completions, 0);
  let offset = 0;
  const arcs = total
    ? categories
        .filter((c) => c.completions > 0)
        .map((c) => {
          const len = (c.completions / total) * CIRC;
          const arc = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="${categoryColor(c.id)}" stroke-width="26" stroke-dasharray="${len.toFixed(2)} ${(CIRC - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 100 100)"><title>${escapeHtml(`${categoryName(c)} · 완주 ${c.completions}회 · ${formatPercent(c.completionShare)}`)}</title></circle>`;
          offset += len;
          return arc;
        })
        .join('')
    : '';
  return `<svg class="rp-donut" viewBox="0 0 200 200" role="img" aria-label="${escapeHtml(`${label}: ${categories.map((c) => `${categoryName(c)} ${c.completions}회`).join(', ')}`)}" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--rp-grid)" stroke-width="26"/>${arcs}<text x="100" y="98" text-anchor="middle" font-size="30" font-weight="800" fill="var(--rp-ink)">${escapeHtml(formatNumber(total))}</text><text x="100" y="120" text-anchor="middle" font-size="13" font-weight="600" fill="var(--rp-ink3)">완주 합계(회)</text></svg>`;
}

/* ───────── quiz scores (the quiz category) ───────── */

export const QUIZ_CATEGORY_ID = 'quiz';

/** The challenges of the quiz category, also those nobody played (hub order). */
export function quizChallenges(report) {
  const category = categoriesOf(report).find((c) => c.id === QUIZ_CATEGORY_ID);
  const byId = new Map(report.challenges.map((c) => [c.id, c]));
  return (category?.challengeIds ?? []).map((id) => byId.get(id)).filter(Boolean);
}

/** Points that a best score of `rounds` right answers is worth (the server's rule: points × rounds ÷ total, rounded down). */
export const pointsForRounds = (challenge, rounds) => {
  const total = challenge.score?.total ?? 0;
  return total > 0 ? Math.floor((challenge.points * Math.min(Math.max(rounds, 0), total)) / total) : 0;
};

/** One quiz as the card shows it: people by best score in points (0 … full marks), people who started / got full marks, average points. */
export function quizCard(challenge) {
  const score = challenge.score;
  const bars = (score?.distribution ?? []).map((d) => ({ points: pointsForRounds(challenge, d.score), users: d.users }));
  const sum = bars.reduce((n, b) => n + b.points * b.users, 0);
  return {
    id: challenge.id,
    title: challenge.title,
    kind: challenge.kind,
    maxPoints: challenge.points,
    started: challenge.started,
    perfect: score ? score.perfect : challenge.completed,
    perfectRate: score ? score.perfectRate : challenge.completionRate,
    avgPoints: challenge.started > 0 && score ? Math.round((sum / challenge.started) * 10) / 10 : null,
    bars,
  };
}

/** `report.quiz` (the points of one person over all quizzes); an older server that does not send it gives an empty block. */
export const quizTotals = (report) => report.quiz ?? { maxPoints: 0, participants: 0, avgPoints: null, distribution: [] };
export const quizBucketText = (b) => (b.max === 0 ? '0점' : `${b.min}~${b.max}점`);

/* ───────── summary (the "핵심 성과 요약" card at the top: screen, summary CSV and share page all read these) ───────── */

/** `report.summary`; an older server that does not send it gives null (the screen then keeps the old overview tiles). */
export const summaryOf = (report) => {
  const s = report?.summary;
  return s && typeof s === 'object' && Array.isArray(s.tiers) ? s : null;
};

const unitOf = (value, unit) => (value === '-' ? '' : unit);

/** The five number tiles: `value` / `unit` are the big number, `subs` the small lines under it. A missing average shows '-'. */
export function summaryTiles(report) {
  const s = summaryOf(report);
  if (!s) return [];
  const playUsers = s.playUsers ?? 0;
  const maxText = s.maxPossiblePoints > 0 ? `만점 ${formatNumber(s.maxPossiblePoints)}점 중` : '';
  const tile = (id, label, value, unit, subs) => ({ id, label, value, unit: unitOf(value, unit), subs: subs.filter(Boolean) });
  return [
    tile('participants', '총 참여자 수', formatNumber(s.participants), '명', [s.signups > 0 ? (s.signups === s.participants ? `가입한 ${formatNumber(s.signups)}명 모두 참여` : `가입 ${formatNumber(s.signups)}명 중 참여 ${formatNumber(s.participants)}명`) : '']),
    tile('playTime', '평균 플레이 시간', formatDuration(s.avgPlaySeconds), '', [playUsers > 0 ? `완주 기록이 있는 ${formatNumber(playUsers)}명 기준` : '완주 기록이 아직 없어요', s.avgChallengeSeconds === null ? '' : `챌린지 1개 완주당 ${formatDuration(s.avgChallengeSeconds)}`]),
    tile('avgPoints', '평균 점수', formatDecimal(s.avgPoints), '점', [maxText]),
    tile('maxPoints', '최고 점수', formatNumber(s.maxPoints), '점', [maxText]),
    tile('avgCompleted', '1인당 평균 완료 챌린지', formatDecimal(s.avgCompletedPerUser), '개', [s.challengeCount > 0 ? `총 ${formatNumber(s.challengeCount)}개 중` : '']),
  ];
}

/** The score steps ("800점 이상" …): cumulative, so a person with 2,000 points is counted in every step. */
export const summaryTiers = (report) => {
  const s = summaryOf(report);
  if (!s) return [];
  return s.tiers.map((t) => ({ min: t.min, label: `${formatNumber(t.min)}점 이상`, users: t.users, usersText: `${formatNumber(t.users)}명`, share: t.share, shareText: s.participants > 0 ? `참여자의 ${formatPercent(t.share)}` : '참여자가 아직 없어요' }));
};

/** The challenges as "who finished" bars: most finished first, then most started, then the manifest order. Tied counts share a rank; nobody finished → rank null (shown as "-"). */
export function completionRanking(report) {
  const rows = (report.challenges ?? [])
    .map((c, order) => ({ id: c.id, title: c.title, kind: c.kind, started: c.started, completed: c.completed, order }))
    .sort((a, b) => b.completed - a.completed || b.started - a.started || a.order - b.order);
  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || row.completed !== rows[i - 1].completed) rank = i + 1;
    return { ...row, rank: row.completed > 0 ? rank : null };
  });
}

/** The small print under the card: what each number means and what it leaves out. One entry per line. */
export function summaryNotes(report) {
  const s = summaryOf(report);
  if (!s) return { playTime: '', tiers: '', points: '', completion: '' };
  const top = Math.max(0, ...s.tiers.map((t) => t.min));
  return {
    playTime: '평균 플레이 시간은 사용자 1명이 완주한 챌린지들의 소요 시간을 모두 더한 값을, 완주 기록이 있는 사용자끼리 평균 낸 거예요. 완주하지 못한 시도와 기다린 시간은 들어 있지 않고, 게임은 점수를 낸 판의 시간이에요.',
    tiers: `점수 구간은 누적이에요. ${formatNumber(top)}점 이상인 사람은 ${s.tiers.length === 3 ? '세 칸' : '모든 칸'}에 모두 들어 있어요.`,
    points: '평균 · 최고 점수는 참여자 1명이 받은 포인트 합계 기준이고, 최고 점수는 숫자만 보여 줘요.',
    completion: '완료는 따라 하기는 끝까지 한 것, 게임 · 시험은 만점이에요.',
  };
}

/* ───────── CSV ───────── */

/** Spreadsheet formulas start with = + - @ (or a tab / CR): such text is printed with a leading ' so it stays text. Numbers are written as they are. */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Y' : 'N';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells) => cells.map(csvCell).join(',');
/** UTF-8 with a BOM so Excel opens the Korean text correctly; CRLF line ends. */
export const csvFile = (rows) => `\uFEFF${rows.map((r) => (Array.isArray(r) ? csvRow(r) : r)).join('\r\n')}\r\n`;

/** The anonymous summary: counts only (nothing from the user table). Sections are separated by a blank line. `hourChoice` is the day the screen shows in the hourly card ('' = today / the latest day). */
export function summaryCsv(report, { hourChoice = '' } = {}) {
  const t = report.totals;
  const hourly = resolveHourly(report, hourChoice);
  const hourlySection = (title, view) => [
    [title],
    ['시각(한국 시간)', '가입(명)', '시작(회)', '완주(회)', '접속한 사람(명)'],
    ...hourlyRows(report, view).map((r) => [`${r.hour}시`, r.signups, r.starts, r.completes, r.access]),
    [],
  ];
  const categories = categoriesOf(report);
  const quiz = quizChallenges(report).map(quizCard);
  const totals = quizTotals(report);
  const sum = summaryOf(report);
  const notes = summaryNotes(report);
  const maxNote = sum && sum.maxPossiblePoints > 0 ? `만점 ${formatNumber(sum.maxPossiblePoints)}점 중` : '';
  const summarySection = sum
    ? [
        ['[핵심 성과 요약 — 참여자는 기간 안에 챌린지를 한 번이라도 시작한 사람이에요]'],
        ['항목', '값', '설명'],
        ['총 참여자 수(명)', sum.participants, sum.signups === sum.participants ? `가입한 ${sum.signups}명 모두 참여` : `가입 ${sum.signups}명 중 참여 ${sum.participants}명 (${formatPercent(t.participationRate)})`],
        ['가입한 사용자(명)', sum.signups, '창이 끝나기 전에 가입한 전체 사용자'],
        ['평균 플레이 시간(초)', sum.avgPlaySeconds, sum.avgPlaySeconds === null ? '완주 기록이 아직 없어요' : `${formatDuration(sum.avgPlaySeconds)} · 완주 기록이 있는 ${sum.playUsers}명 기준`],
        ['챌린지 1개 완주당 평균 소요 시간(초)', sum.avgChallengeSeconds, sum.avgChallengeSeconds === null ? '' : formatDuration(sum.avgChallengeSeconds)],
        ['평균 점수(점)', sum.avgPoints, maxNote],
        ['최고 점수(점)', sum.maxPoints, maxNote],
        ['만점(점)', sum.maxPossiblePoints, `게시된 챌린지 ${sum.challengeCount}개의 점수 합`],
        ['1인당 평균 완료 챌린지(개)', sum.avgCompletedPerUser, sum.challengeCount > 0 ? `총 ${sum.challengeCount}개 중` : ''],
        ['총 챌린지(개)', sum.challengeCount, ''],
        ['안내', notes.playTime],
        ['안내', notes.points],
        [],
        [`[점수 구간별 인원 — ${notes.tiers}]`],
        ['구간', '인원(명)', '참여자 대비 비율'],
        ...summaryTiers(report).map((x) => [x.label, x.users, sum.participants > 0 ? formatPercent(x.share) : '']),
        [],
        [`[챌린지별 완료 인원 — 많은 순. ${notes.completion}]`],
        ['순위', '챌린지', '유형', '완료(명)', '시작(명)'],
        ...completionRanking(report).map((c) => [c.rank, c.title, kindLabel(c.kind), c.completed, c.started]),
        [],
      ]
    : [];
  const rows = [
    ['챌린지 랩 사용 현황 리포트'],
    ['보고 기간', periodText(report)],
    ['생성 시각(KST)', report.generatedAtKst],
    ...(report.events?.since ? [['활동 기록 시작(KST)', report.events.since]] : []),
    ...(eventsSinceText(report) ? [['안내', eventsSinceText(report)]] : []),
    [],
    ...summarySection,
    ['[요약]'],
    ['항목', '값'],
    // the headline numbers that the summary above already holds (participants, rate, per-person averages) are not repeated: one number, one place
    ...(sum
      ? [['기간 안에 가입한 사용자(명)', t.joined]]
      : [
          ['총 사용자(명)', t.users],
          ['기간 안에 가입한 사용자(명)', t.joined],
          ['참여한 사용자(명)', t.participants],
          ['참여율', formatPercent(t.participationRate)],
        ]),
    ['완주 합계(회)', t.completions],
    ...(sum ? [] : [['사용자 1명당 평균 완주 개수', t.avgCompleted], ['사용자 1명당 평균 포인트', t.avgPoints]]),
    ['지급한 포인트 합계', t.pointsAwarded],
    ['상품 수령(명)', t.prizesReceived],
    ['상품 미수령(명)', t.prizesPending],
    [],
    ['[챌린지별]'],
    ['인기 순위', '챌린지', '유형', '시작(명)', '완주 또는 만점(명)', '완주율', '평균 소요(초)', '중앙값 소요(초)'],
    ...rankedChallenges(report).map((c) => [c.popularityRank, c.title, kindLabel(c.kind), c.started, c.completed, formatPercent(c.completionRate), c.avgSeconds, c.p50Seconds]),
    [],
    ...(categories.length
      ? [
          ['[카테고리별 완주 — 완주는 따라 하기는 끝까지 한 것, 게임·시험(퀴즈)은 만점이에요. 챌린지 개수가 달라서 1개당 수치도 함께 있어요]'],
          ['카테고리', '챌린지(개)', '완주 횟수(회)', '전체 완주 중 비중', '완주한 사람(명)', '시작한 사람(명)', '완주율(완주한 사람÷시작한 사람)', '점수 있는 사람(참여, 명)', '지급 포인트', '챌린지 1개당 평균 완주(명)', '평균 완주 비율(완주 횟수÷(챌린지 수×시작한 사람))'],
          ...categories.map((c) => [categoryName(c), c.challengeCount, c.completions, formatPercent(c.completionShare), c.completedUsers, c.startedUsers, c.startedUsers > 0 ? formatPercent(c.completionRate) : '', c.scoredUsers, c.pointsAwarded, c.avgPerChallenge, c.startedUsers > 0 ? formatPercent(c.avgCompletionRate) : '']),
          [],
          ['[카테고리 안 챌린지별 — 카테고리마다 모든 챌린지]'],
          ['카테고리', '인기 순위', '챌린지', '유형', '시작(명)', '완주 또는 만점(명)', '완주율', '평균 소요(초)', '중앙값 소요(초)'],
          ...categories.flatMap((cat) => {
            const list = categoryChallenges(report, cat);
            const missing = unlistedCompletions(report, cat);
            return [
              ...list.map((c) => [categoryName(cat), c.popularityRank, c.title, kindLabel(c.kind), c.started, c.completed, formatPercent(c.completionRate), c.avgSeconds, c.p50Seconds]),
              ...(missing ? [[categoryName(cat), '', '목록에 없는 챌린지의 기록', '', '', missing, '', '', '']] : []),
              ...(list.length || missing ? [] : [[categoryName(cat), '', '(챌린지 없음)', '', 0, 0, '', '', '']]),
            ];
          }),
          [],
        ]
      : []),
    [`[시간 흐름 — ${report.timeline.unit === 'hour' ? '시간대별' : '날짜별'}, 한국 시간]`],
    ['시각', '가입', '시작', '완주'],
    ...report.timeline.buckets.map((b) => [b.t.replace('T', ' ') + (b.t.includes('T') ? '시' : ''), b.signups, b.starts, b.completes]),
    [],
    ...(report.hourly ? hourlySection(`[시간대별 24칸 — ${hourlyTitle(hourly)}, 한국 시간]`, hourly) : []),
    ...(report.hourly?.days?.length > 1 && hourly.mode === 'day' ? hourlySection('[시간대별 24칸 — 전체 기간 합산(날짜마다 센 값을 더한 값, 한국 시간)]', { mode: 'all', date: null }) : []),
    ['[막히는 지점 — 끝내지 못한 사람이 어디까지 갔는지(명)]'],
    ['챌린지', ...(report.challenges.find((c) => c.dropoff)?.dropoff.map((d) => d.label) ?? [])],
    ...report.challenges.filter((c) => c.dropoff).map((c) => [c.title, ...c.dropoff.map((d) => d.users)]),
    [],
    ['[게임·시험 점수 분포 — 점수별 사용자 수(명)]'],
    ['챌린지', '만점(명)', '만점률', '평균 점수', '점수: 사람 수 (0점부터)'],
    ...report.challenges.filter((c) => c.score).map((c) => [c.title, c.score.perfect, formatPercent(c.score.perfectRate), c.score.avg, c.score.distribution.map((d) => `${d.score}:${d.users}`).join(' ')]),
    [],
    ...(categories.length
      ? [
          ['[퀴즈 점수 분포 — 퀴즈 카테고리 챌린지마다, 사람별 최고 점수(점)별 사람 수]'],
          ['챌린지', '참가(명)', '만점(명)', '만점률', '평균 점수(점)', '만점(점)', '점수(점): 사람 수'],
          ...quiz.map((q) => [q.title, q.started, q.perfect, formatPercent(q.perfectRate), q.avgPoints, q.maxPoints, q.bars.map((b) => `${b.points}:${b.users}`).join(' ')]),
          [],
          [`[퀴즈 전체 합산 점수 분포 — 사람별로 퀴즈 점수를 모두 더한 값(최대 ${totals.maxPoints}점)]`],
          ['점수 구간', '사람(명)'],
          ...totals.distribution.map((d) => [quizBucketText(d), d.users]),
          ['퀴즈에 참가한 사람(명)', totals.participants],
          ['평균 합산 점수(점)', totals.avgPoints],
          [],
        ]
      : []),
    ['[문제별 오답률 — 높은 순]'],
    ['순위', '챌린지', '문제 번호', '시도', '오답', '오답률'],
    ...report.questions.map((q) => [q.rank, q.challengeTitle, q.qid, q.attempts, q.wrong, formatPercent(q.wrongRate)]),
    [],
    ['[완주 개수별 사용자 수]'],
    ['완주 개수', '사용자(명)'],
    ...report.distributions.completed.map((d) => [d.count, d.users]),
    [],
    ['[포인트 구간별 사용자 수]'],
    ['포인트 구간', '사용자(명)'],
    ...report.distributions.points.map((d) => [pointBucketText(d), d.users]),
    [],
    ['[날짜별 접속(한국 시간)]'],
    ['날짜', '접속한 사용자(명)', '로그인 횟수'],
    ...report.events.dailyAccess.map((d) => [d.date, d.users, d.logins]),
    ['2일 이상 접속한 사용자(명)', report.events.returning.returningUsers],
    [],
    ['[다시 시도]'],
    ['챌린지', '시작 횟수', '시작한 사용자(명)', '2번 이상 시작한 사용자(명)'],
    ...report.events.retries.map((r) => [r.challengeTitle, r.runStarts, r.users, r.retryUsers]),
    [],
    ['[게임 한 판 결과]'],
    ['챌린지', '판 수', '평균 맞힌 수', '만점', '실패', '시험 제출'],
    ...report.events.plays.map((p) => [p.challengeTitle, p.plays, p.avgScore, p.perfect, p.over, p.examDone]),
  ];
  return csvFile(rows);
}

export const pointBucketText = (b) => (b.max === null || b.max === undefined ? `${b.min}점 이상` : b.min === b.max ? `${b.min}점` : `${b.min}~${b.max}점`);

const kst = (iso) => {
  const ms = Date.parse(iso ?? '');
  return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '';
};

/** Header of the per-user category columns: the four hub categories and "기타". */
export const USER_CATEGORY_IDS = [...CHALLENGE_CATEGORIES.map((c) => c.id), OTHER_CATEGORY.id];

/**
 * Per-user table (WITH e-mail and nickname — for the instructor's own records only). `users` are the rows of GET /api/admin/users.
 * `categoryOf(challengeId)` gives the manifest category of a challenge (unknown / missing → "기타"); each user gets the number of finished challenges per category.
 */
export function usersCsv(users, titleOf = (id) => id, categoryOf = () => undefined) {
  const countsOf = (user) => {
    const counts = Object.fromEntries(USER_CATEGORY_IDS.map((id) => [id, 0]));
    for (const challengeId of user.completedChallenges ?? []) counts[categoryIdOf(categoryOf(challengeId))] += 1;
    return USER_CATEGORY_IDS.map((id) => counts[id]);
  };
  const rows = [
    ['이메일', '닉네임', '가입 시각(KST)', '마지막 활동(KST)', '완주한 챌린지 수', '완주한 챌린지', '포인트', '상품 수령', '수령 시각(KST)', ...USER_CATEGORY_IDS.map((id) => `완주 개수 - ${categoryLabel(id)}`)],
    ...users.map((u) => [
      u.email ?? '',
      u.nickname ?? '',
      kst(u.createdAt),
      kst(u.lastSeenAt),
      (u.completedChallenges ?? []).length,
      (u.completedChallenges ?? []).map(titleOf).join(' / '),
      u.totalPoints ?? 0,
      u.prize?.received === true,
      kst(u.prize?.receivedAt),
      ...countsOf(u),
    ]),
  ];
  return csvFile(rows);
}

/* ───────── SVG charts (pure CSS variables for colours, so the screen follows light/dark and the share page prints in its own palette) ───────── */

const TICK_STEPS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 50, 100, 150, 200, 250, 300, 500, 1000, 2000, 5000];
/** Top of the y axis: four equal ticks of a round size that cover `max`. */
const niceMax = (max) => {
  if (max <= 4) return 4;
  return 4 * (TICK_STEPS.find((s) => s * 4 >= max) ?? Math.ceil(max / 4));
};

export const TIMELINE_SERIES = [
  { key: 'signups', label: '가입', color: 'var(--rp-c1)', shape: 'circle' },
  { key: 'starts', label: '시작', color: 'var(--rp-c2)', shape: 'square' },
  { key: 'completes', label: '완주', color: 'var(--rp-c3)', shape: 'diamond' },
];

const marker = (shape, x, y, color) => {
  if (shape === 'square') return `<rect x="${(x - 3.5).toFixed(1)}" y="${(y - 3.5).toFixed(1)}" width="7" height="7" rx="1.5" fill="${color}"/>`;
  if (shape === 'diamond') return `<path d="M${x.toFixed(1)} ${(y - 5).toFixed(1)}l5 5-5 5-5-5z" fill="${color}"/>`;
  if (shape === 'triangle') return `<path d="M${x.toFixed(1)} ${(y - 5).toFixed(1)}l5.2 9h-10.4z" fill="${color}"/>`;
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${color}"/>`;
};

/**
 * Line chart of the timeline buckets: one line per series. Returns an <svg> string; scales with its container (viewBox).
 * Options: `series` (default signups / starts / completes), `labelOf(bucket)` for the x axis and `titleOf(bucket)` for the tooltip (default: the bucket's date / hour).
 */
export function timelineSvg(timeline, { label = '시간 흐름 그래프', series = TIMELINE_SERIES, labelOf = (b) => bucketLabel(b.t), titleOf = (b) => `${bucketLabel(b.t)} · 가입 ${b.signups}명 · 시작 ${b.starts}명 · 완주 ${b.completes}회` } = {}) {
  const buckets = timeline?.buckets ?? [];
  const W = 880;
  const H = 300;
  const m = { l: 48, r: 20, t: 20, b: 52 };
  const innerW = W - m.l - m.r;
  const innerH = H - m.t - m.b;
  const peak = Math.max(0, ...buckets.flatMap((b) => series.map((s) => b[s.key] ?? 0)));
  const top = niceMax(peak);
  const x = (i) => m.l + (buckets.length <= 1 ? innerW / 2 : (i / (buckets.length - 1)) * innerW);
  const y = (v) => m.t + innerH - (v / top) * innerH;
  const ticks = [0, 1, 2, 3, 4].map((n) => (top / 4) * n);
  const grid = ticks
    .map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--rp-grid)" stroke-width="1"/><text x="${m.l - 10}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--rp-ink3)">${formatNumber(Math.round(v * 10) / 10)}</text>`)
    .join('');
  const step = Math.max(1, Math.ceil(buckets.length / 8));
  const xlabels = buckets
    .map((b, i) => (i % step === 0 || i === buckets.length - 1 ? `<text x="${x(i).toFixed(1)}" y="${H - 16}" text-anchor="${i === 0 ? 'start' : i === buckets.length - 1 ? 'end' : 'middle'}" font-size="12" fill="var(--rp-ink3)">${escapeHtml(labelOf(b))}</text>` : ''))
    .join('');
  const lines = series.map((s) => {
    const pts = buckets.map((b, i) => `${x(i).toFixed(1)},${y(b[s.key] ?? 0).toFixed(1)}`).join(' ');
    const dots = buckets.length <= 40 ? buckets.map((b, i) => `${marker(s.shape, x(i), y(b[s.key] ?? 0), s.color)}`).join('') : '';
    return `<g><polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${dots}</g>`;
  }).join('');
  const hits = buckets.length > 200 ? '' : buckets
    .map((b, i) => `<circle cx="${x(i).toFixed(1)}" cy="${m.t + innerH / 2}" r="${Math.max(6, innerW / Math.max(1, buckets.length) / 2).toFixed(1)}" fill="transparent"><title>${escapeHtml(titleOf(b))}</title></circle>`)
    .join('');
  return `<svg class="rp-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}" xmlns="http://www.w3.org/2000/svg">${grid}${lines}${xlabels}${hits}</svg>`;
}

export const legendHtml = (series = TIMELINE_SERIES) =>
  series
    .map(
      (s) =>
        `<span class="rp-legend__item"><svg viewBox="-8 -8 16 16" width="14" height="14" aria-hidden="true">${marker(s.shape, 0, 0, s.color)}</svg>${s.label}</span>`,
    )
    .join('');
