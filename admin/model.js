export const ONLINE_WINDOW_MS = 10_000;
export const STUCK = { misses: 5, hints: 3, score: 6 };

export const STATUS = {
  not_started: { label: '시작 전', tone: '' },
  working: { label: '진행 중', tone: 'blue' },
  waiting_gate: { label: '대기 중', tone: 'amber' },
  ready: { label: '이어서 가능', tone: 'violet' },
  finished: { label: '완료', tone: 'green' },
};

export const FILTERS = [
  { id: 'all', label: '전체' },
  { id: 'hand', label: '손 든 학생' },
  { id: 'working', label: '진행 중' },
  { id: 'waiting', label: '대기' },
  { id: 'stuck', label: '도움 필요' },
  { id: 'offline', label: '오프라인' },
  { id: 'finished', label: '완료' },
];

export const SORTS = [
  { id: 'joined:asc', key: 'joined', dir: 'asc', label: '들어온 순' },
  { id: 'name:asc', key: 'name', dir: 'asc', label: '이름 가나다순' },
  { id: 'name:desc', key: 'name', dir: 'desc', label: '이름 역순' },
  { id: 'progress:desc', key: 'progress', dir: 'desc', label: '진도 높은 순' },
  { id: 'progress:asc', key: 'progress', dir: 'asc', label: '진도 낮은 순' },
  { id: 'status:asc', key: 'status', dir: 'asc', label: '대기 먼저' },
  { id: 'status:desc', key: 'status', dir: 'desc', label: '완료 먼저' },
  { id: 'attention:desc', key: 'attention', dir: 'desc', label: '도움 필요한 순' },
  { id: 'seen:desc', key: 'seen', dir: 'desc', label: '최근 접속 순' },
];
export const DEFAULT_SORT = { key: 'joined', dir: 'asc' };

export const toMs = (value) => (typeof value === 'number' ? value : Date.parse(value));

export function isOnline(p, serverTime) {
  const seen = toMs(p?.metrics?.lastSeenAt);
  const now = toMs(serverTime);
  return Number.isFinite(seen) && Number.isFinite(now) && now - seen <= ONLINE_WINDOW_MS;
}

export const stuckScore = (p) => (p?.metrics?.misses ?? 0) + (p?.metrics?.hints ?? 0) * 2;

export function isStuck(p) {
  if (!p || p.status === 'finished') return false;
  const { misses = 0, hints = 0 } = p.metrics ?? {};
  return misses >= STUCK.misses || hints >= STUCK.hints || stuckScore(p) >= STUCK.score;
}

export const stuckReason = (p) => `오답 ${p.metrics?.misses ?? 0}번 · 힌트 ${p.metrics?.hints ?? 0}번 — 도움이 필요할 수 있어요`;

/** The student pressed "도움 요청" (raise hand) — a deliberate request, unlike isStuck() which is guessed from misses/hints. */
export const isHandUp = (p) => p?.help?.raised === true;

/** "방금" · "40초째" · "3분째" · "1시간째" — how long the hand has been up. */
export function waitedLabel(p, serverTime) {
  const sec = Math.max(0, Math.round((toMs(serverTime) - toMs(p?.help?.since)) / 1000));
  if (!Number.isFinite(sec)) return '';
  if (sec < 10) return '방금';
  if (sec < 60) return `${sec}초째`;
  const min = Math.floor(sec / 60);
  return min < 60 ? `${min}분째` : `${Math.floor(min / 60)}시간째`;
}

export function normalizeQuery(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase();
}

export function matchesQuery(p, query) {
  const q = normalizeQuery(query);
  return !q || normalizeQuery(p.nickname).includes(q);
}

export function matchesFilter(p, filter, serverTime) {
  switch (filter) {
    case 'working':
      return p.status === 'working' || p.status === 'ready' || p.status === 'not_started';
    case 'waiting':
      return p.status === 'waiting_gate';
    case 'finished':
      return p.status === 'finished';
    case 'stuck':
      return isStuck(p);
    case 'hand':
      return isHandUp(p);
    case 'offline':
      return !isOnline(p, serverTime);
    default:
      return true;
  }
}

export function summarize(roster, serverTime) {
  const out = { joined: roster.length, working: 0, waiting: 0, finished: 0, stuck: 0, hands: 0, online: 0, offline: 0 };
  for (const p of roster) {
    if (matchesFilter(p, 'working', serverTime)) out.working++;
    if (p.status === 'waiting_gate') out.waiting++;
    if (p.status === 'finished') out.finished++;
    if (isStuck(p)) out.stuck++;
    if (isHandUp(p)) out.hands++;
    if (isOnline(p, serverTime)) out.online++;
    else out.offline++;
  }
  return out;
}

export const filterCounts = (roster, serverTime) => {
  const s = summarize(roster, serverTime);
  return { all: s.joined, hand: s.hands, working: s.working, waiting: s.waiting, stuck: s.stuck, offline: s.offline, finished: s.finished };
};

const STATUS_RANK = { waiting_gate: 0, not_started: 1, ready: 2, working: 3, finished: 4 };
const COMPARE = {
  joined: (a, b) => toMs(a.joinedAt) - toMs(b.joinedAt),
  name: (a, b) => a.nickname.localeCompare(b.nickname, 'ko'),
  progress: (a, b) => a.progress.percent - b.progress.percent || a.progress.doneActions - b.progress.doneActions,
  status: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status],
  attention: (a, b) => stuckScore(a) - stuckScore(b),
  seen: (a, b) => toMs(a.metrics.lastSeenAt) - toMs(b.metrics.lastSeenAt),
};

/** Students with a raised hand come first whatever the sort is (the one waiting longest on top); the chosen sort orders the rest. */
export function sortRoster(roster, { key, dir } = DEFAULT_SORT) {
  const sign = dir === 'desc' ? -1 : 1;
  const compare = COMPARE[key] ?? COMPARE.joined;
  return [...roster].sort(
    (a, b) =>
      Number(isHandUp(b)) - Number(isHandUp(a)) ||
      (isHandUp(a) && isHandUp(b) ? toMs(a.help.since) - toMs(b.help.since) : 0) ||
      sign * compare(a, b) ||
      COMPARE.joined(a, b) ||
      a.id.localeCompare(b.id),
  );
}

/** Per-section counts used by the gate list. cls.sections = [{id,title}], cls.gates = { [id]: boolean }. */
export function sectionStats(cls, roster) {
  const sections = cls?.sections ?? [];
  const stats = sections.map((s, index) => {
    let completed = 0;
    let waiting = 0;
    let active = 0;
    for (const p of roster) {
      if (p.progress?.sections?.[s.id]?.completed) completed++;
      if (p.cursor?.sectionId !== s.id) continue;
      if (p.status === 'waiting_gate') waiting++;
      else active++;
    }
    return { id: s.id, title: s.title, index, open: Boolean(cls.gates?.[s.id]), completed, waiting, active, total: roster.length, allDone: roster.length > 0 && completed === roster.length, nudge: false };
  });
  stats.forEach((s, i) => {
    s.nudge = i > 0 && !s.open && stats[i - 1].allDone;
  });
  return stats;
}

export function relativeSeen(p, serverTime) {
  const sec = Math.max(0, Math.round((toMs(serverTime) - toMs(p.metrics?.lastSeenAt)) / 1000));
  if (!Number.isFinite(sec)) return '-';
  if (sec < 5) return '방금 전';
  if (sec < 60) return `${sec}초 전`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  return `${Math.floor(min / 60)}시간 전`;
}
