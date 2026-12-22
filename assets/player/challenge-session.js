import { ApiError, ERROR_MESSAGES, api } from '../js/shared/api-client.js';
import { auth, authLinks } from '../js/shared/auth.js';
import { sleep } from '../js/shared/dom.js';
import { labLinks, loadLab, pageLinks } from '../js/shared/registry.js';
import { toast } from '../js/shared/ui.js';
import { LabError, buildModel } from './model.js';
import { createPlayer } from './player.js';
import { clearChallengeStats, loadChallengeStats, saveChallengeStats } from './storage.js';

const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const ALREADY_DONE_NOTE = '이미 완료한 챌린지 · 다시 해도 포인트는 없어요';
const isTransient = (error) => !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
const isRateLimited = (error) => error instanceof ApiError && (error.status === 429 || error.code === 'rate_limited');

/** What the completion card shows, from the response of the request that finished the run — or, when that response is gone (reload, a re-sent last action), from the snapshot. */
export function outcomeOf(snapshot) {
  const { completion } = snapshot;
  const state = snapshot.challenge.state;
  if (completion) {
    if (completion.awarded) return { kind: 'first', points: completion.pointsAwarded, total: completion.totalPoints };
    if (completion.reason === 'too_fast') return { kind: 'tooFast', total: completion.totalPoints };
    return { kind: 'repeat', total: completion.totalPoints };
  }
  // the run is over and nobody told us how it went: completed → the record shows it; not completed → the only way is "too fast"
  if (state.completed) return { kind: 'done', pointsAwarded: state.pointsAwarded, total: snapshot.points.total };
  return { kind: 'tooFast', total: snapshot.points.total };
}

/** What the page header shows: the challenge, the points it gives, my total, and whether I have it. */
export const statusOf = (snapshot) => ({
  id: snapshot.challenge.id,
  title: snapshot.challenge.title,
  points: snapshot.challenge.points,
  totalPoints: snapshot.points.total,
  completed: Boolean(snapshot.challenge.state.completed),
  pointsAwarded: snapshot.challenge.state.pointsAwarded ?? 0,
  percent: snapshot.challenge.state.percent ?? 0,
  // game challenges only: the best score so far (docs/game-challenge.md)
  ...(Number.isFinite(snapshot.challenge.state.bestPoints) ? { bestPoints: snapshot.challenge.state.bestPoints } : {}),
});

/**
 * Challenge-mode controller (lab/?challenge=<id>): needs a signed-in user, loads GET /api/challenges/{id}, plays the challenge as a single strict section
 * (no gates, no waiting screens) and sends progress events one at a time, awaiting each answer. A 409 resyncs from the snapshot, a 429 waits out
 * Retry-After and re-sends the same event, a network error shows the reconnect banner and never lets the screen advance past an unconfirmed event.
 * The last action's `completion` becomes the completion card (+points / already completed / too fast).
 *
 * Resolves { player, snapshot, lab, model, stop }. Throws ApiError (401 → also redirects to the login page), LabError, or the loader's error.
 *   options.api        the challenge client (default api.challenges) — swappable in tests
 *   options.onStatus   called with statusOf(snapshot) after every answer from the server
 *   options.redirect   navigation (default location.replace)
 */
export async function startChallengeSession(root, { challengeId, redirect = (url) => location.replace(url), onStatus = () => {}, client = api.challenges } = {}) {
  /* login/?next=<this page>; `reason=expired` tells the login page that the session we had stopped working (it clears the stale one first) */
  const loginUrl = (expired) => authLinks.login(labLinks(challengeId).challenge, expired ? { reason: 'expired' } : {});
  let redirected = false;
  const toLogin = ({ expired = true } = {}) => {
    if (redirected) return;
    redirected = true;
    redirect(loginUrl(expired));
  };
  let live = false; // the first answer is judged by the catch below (signed out vs. expired); only a running session treats `hl:unauthorized` as "expired"
  const onUnauthorized = (event) => live && event.detail?.role === 'user' && toLogin();

  window.addEventListener('hl:unauthorized', onUnauthorized);

  let snapshot;
  try {
    snapshot = await client.get(challengeId);
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    if (error instanceof ApiError && error.status === 401) {
      // nobody signed in → plain login; an account whose token was just refused → "expired"
      let known = false;
      try {
        known = Boolean(auth.getAccount());
      } catch {}
      toLogin({ expired: known });
    }
    throw error;
  }

  let model;
  let lab;
  try {
    lab = await loadLab(challengeId);
    model = buildModel(lab);
    if (model.sections.length !== 1 || snapshot.challenge.totalActions !== model.total) {
      throw new LabError(['챌린지 내용이 바뀌어서 저장된 진행 정보와 맞지 않아요. 잠시 후 다시 시도해 주세요.']);
    }
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    throw error;
  }
  live = true;

  const stopped = { value: false };
  let player;
  let lastNotice = 0;
  const notify = (message, tone = 'info') => {
    if (Date.now() - lastNotice < 1500) return;
    lastNotice = Date.now();
    toast(message, { tone });
  };

  /* one place that folds a server answer into the player */
  const applyStatus = (snap) => {
    if (!player) return;
    const state = snap.challenge.state;
    if (snap.completion || state.runFinished) player.setOutcome(outcomeOf(snap));
    player.setNotice(state.completed && !state.runFinished && !snap.completion ? ALREADY_DONE_NOTE : null);
    onStatus(statusOf(snap));
  };
  const apply = (snap) => {
    player?.sync({ done: snap.challenge.state.doneActions });
    applyStatus(snap);
  };

  /* strictly serial request queue; transient failures and 429s keep the head task and send it again */
  const queue = [];
  let draining = false;
  let banner = ''; // what the reconnect banner currently says ('' = not shown)
  const showBanner = (message) => {
    if (banner === message) return;
    banner = message;
    player?.setConnection('offline', message || undefined);
  };
  const clearBanner = () => {
    if (!banner) return;
    banner = '';
    player?.setConnection('online');
  };

  async function runTask(task) {
    for (let attempt = 0; !stopped.value; attempt++) {
      try {
        const result = await task.run();
        clearBanner();
        return task.resolve(result);
      } catch (error) {
        if (redirected) return task.reject(error);
        if (isRateLimited(error)) {
          // not processed: wait as told (non-blocking notice), then send the very same event again
          const wait = Math.min(60, Math.max(1, Number(error.retryAfterSec ?? error.data?.retryAfterSec) || 2));
          showBanner(`요청이 많아서 잠깐 쉬어 가요. ${wait}초 뒤에 이어서 저장할게요.`);
          await sleep(wait * 1000 + 50);
          continue;
        }
        if (isTransient(error) && task.retry) {
          showBanner('연결이 불안정해요. 다시 연결하는 중이에요… 진행 상황은 연결되면 저장돼요.');
          await sleep(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]);
          continue;
        }
        if (isTransient(error)) showBanner('연결이 불안정해요. 다시 연결하는 중이에요… 진행 상황은 연결되면 저장돼요.');
        return task.reject(error);
      }
    }
    task.reject(new Error('stopped'));
  }

  async function drain() {
    if (draining) return;
    draining = true;
    while (queue.length && !stopped.value) await runTask(queue.shift());
    draining = false;
  }

  const enqueue = (run, { retry = true } = {}) =>
    new Promise((resolve, reject) => {
      queue.push({ run, retry, resolve, reject });
      drain();
    });

  async function recover(error, event) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      toLogin();
      throw error;
    }
    if (error.code === 'cursor_mismatch') {
      const snap = error.snapshot;
      if (snap) apply(snap);
      // the server already counted this very action (a re-send, or another tab): that is fine, go on from its snapshot
      const idx = event?.type === 'action' ? model.indexOf({ sectionId: model.sections[0].id, stepId: event.stepId, actionIndex: event.actionIndex }) : -1;
      const alreadyCounted = snap && idx >= 0 && snap.challenge.state.doneActions > idx;
      if (alreadyCounted) return snap;
      notify(ERROR_MESSAGES.cursor_mismatch);
      throw error;
    }
    notify(error.message, 'error');
    throw error;
  }

  const onEvent = (ev) => {
    if (ev.type === 'labComplete' || ev.type === 'sectionComplete') return undefined; // a challenge has one section: its last action is the finish line
    const body = { stepId: ev.stepId, actionIndex: ev.actionIndex, event: ev.type };
    return enqueue(async () => {
      try {
        const snap = await client.progress(challengeId, body);
        apply(snap);
        return snap;
      } catch (error) {
        if (isTransient(error) || isRateLimited(error)) throw error;
        return recover(error, ev);
      }
    });
  };

  const resumed = snapshot.challenge.state.doneActions > 0 && !snapshot.challenge.state.runFinished;
  const saved = snapshot.challenge.state.doneActions > 0 ? loadChallengeStats(challengeId) : undefined;
  if (!snapshot.challenge.state.doneActions) clearChallengeStats(challengeId);

  player = createPlayer(root, {
    lab,
    mode: 'challenge',
    startCursor: snapshot.challenge.state.doneActions,
    stats: saved,
    hubUrl: pageLinks.hub(),
    // the completion card needs the server's words when the run was already over on arrival
    outcome: snapshot.challenge.state.runFinished ? outcomeOf(snapshot) : null,
    onEvent,
    onPersist: ({ stats }) => saveChallengeStats(challengeId, stats),
    onRestart: async () => {
      const snap = await enqueue(() => client.restart(challengeId), { retry: false });
      clearChallengeStats(challengeId);
      applyStatus(snap); // the player resets itself right after this resolves
    },
  });
  player.setNotice(snapshot.challenge.state.completed && !snapshot.challenge.state.runFinished ? ALREADY_DONE_NOTE : null);
  onStatus(statusOf(snapshot));
  if (resumed) notify('저장된 진행 상황에서 이어서 해요', 'info');

  const stop = () => {
    stopped.value = true;
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    player.destroy();
  };
  return { player, snapshot, lab, model, stop };
}
