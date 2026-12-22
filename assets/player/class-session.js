import { ApiError, api, ERROR_MESSAGES } from '../js/shared/api-client.js';
import { sleep } from '../js/shared/dom.js';
import { startPolling } from '../js/shared/poll.js';
import { labLinks, loadLab, siteUrl } from '../js/shared/registry.js';
import { toast } from '../js/shared/ui.js';
import { LabError, buildModel } from './model.js';
import { createPlayer } from './player.js';
import { loadClassStats, saveClassStats } from './storage.js';

export class ClassMismatchError extends Error {
  constructor(snapshot) {
    super('다른 클래스에 참여 중이에요.');
    this.name = 'ClassMismatchError';
    this.snapshot = snapshot;
  }
}

const RETRY_DELAYS = [1000, 2000, 4000, 8000];
const openIds = (gates) => Object.entries(gates || {}).filter(([, open]) => open).map(([id]) => id);
const isTransient = (error) => !(error instanceof ApiError) || error.status === 0 || error.status >= 500;

/**
 * Class-mode controller: loads GET /api/me, renders only gate-open sections, sends progress events one at a time
 * (awaiting each response), resyncs from snapshots, and polls ~2s for gates / heartbeat.
 * Resolves { player, snapshot, stop }. Throws ApiError (401 → also redirects), ClassMismatchError or LabError.
 */
export async function startClassSession(root, { classId, labHint = null, redirect = (url) => location.replace(url) }) {
  let labId = labHint;
  const joinUrl = () => {
    const base = new URL(labId ? labLinks(labId).join : siteUrl('join/'));
    base.searchParams.set('class', classId);
    return base.href;
  };
  let redirected = false;
  const toJoin = () => {
    if (redirected) return;
    redirected = true;
    redirect(joinUrl());
  };
  const onUnauthorized = (event) => event.detail?.role === 'student' && toJoin();
  window.addEventListener('hl:unauthorized', onUnauthorized);

  let snapshot;
  try {
    snapshot = await api.me.get();
  } catch (error) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    if (error instanceof ApiError && error.status === 401) {
      toJoin();
    }
    throw error;
  }
  labId = snapshot.class.labId;
  if (snapshot.class.id !== classId) {
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    throw new ClassMismatchError(snapshot);
  }

  const lab = await loadLab(labId);
  const model = buildModel(lab);
  const serverSections = snapshot.participant.progress.sections;
  const mismatch = model.sections.some((s) => serverSections[s.id]?.totalActions !== s.total) || Object.keys(serverSections).length !== model.sections.length;
  if (mismatch) throw new LabError(['랩 내용이 바뀌어서 이 클래스의 진행 정보와 맞지 않아요. 강사에게 알려 주세요.']);

  const pid = snapshot.participant.id;
  const saved = loadClassStats(pid) || undefined;
  const metrics = snapshot.participant.metrics;
  const stopped = { value: false };
  let lastNotice = 0;
  const notify = (message, tone = 'info') => {
    if (Date.now() - lastNotice < 1500) return;
    lastNotice = Date.now();
    toast(message, { tone });
  };

  let player;
  const apply = (snap) => {
    player?.sync({
      done: snap.participant.progress.doneActions,
      openSections: openIds(snap.class.gates),
      archived: snap.class.archived,
      stats: { misses: snap.participant.metrics.misses, hints: snap.participant.metrics.hints },
      ...(snap.participant.help ? { help: snap.participant.help, helpAt: snap.serverTime } : {}),
    });
  };

  /* strictly serial request queue; transient failures retry with backoff while keeping the head task */
  const queue = [];
  let draining = false;
  let offline = false;
  const setOffline = (value) => {
    if (offline === value) return;
    offline = value;
    player?.setConnection(value ? 'offline' : 'online');
  };

  async function runTask(task) {
    for (let attempt = 0; !stopped.value; attempt++) {
      try {
        const result = await task.run();
        setOffline(false);
        return task.resolve(result);
      } catch (error) {
        if (redirected) return task.reject(error);
        if (isTransient(error) && task.retry) {
          setOffline(true);
          await sleep(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]);
          continue;
        }
        if (isTransient(error)) setOffline(true);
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
      toJoin();
      throw error;
    }
    if (error.code === 'cursor_mismatch' || error.code === 'section_incomplete') {
      const snap = error.snapshot;
      if (snap) apply(snap);
      const idx = event?.type === 'action' ? model.indexOf({ sectionId: event.sectionId, stepId: event.stepId, actionIndex: event.actionIndex }) : -1;
      const alreadyCounted = snap && idx >= 0 && snap.participant.progress.doneActions > idx;
      if (event?.type === 'sectionComplete' || alreadyCounted) return snap;
      notify(ERROR_MESSAGES.cursor_mismatch);
      throw error;
    }
    if (error.code === 'gate_closed') {
      try {
        apply(await api.me.get());
      } catch {}
      notify(ERROR_MESSAGES.gate_closed, 'warn');
      throw error;
    }
    if (error.code === 'class_archived') {
      player?.sync({ archived: true });
      throw error;
    }
    notify(error.message, 'error');
    throw error;
  }

  const onEvent = (ev) => {
    if (ev.type === 'labComplete') return undefined;
    const body =
      ev.type === 'sectionComplete'
        ? { sectionId: ev.sectionId, event: 'sectionComplete' }
        : { sectionId: ev.sectionId, stepId: ev.stepId, actionIndex: ev.actionIndex, event: ev.type };
    return enqueue(async () => {
      try {
        const snap = await api.me.progress(body);
        apply(snap);
        return snap;
      } catch (error) {
        if (isTransient(error)) throw error;
        return recover(error, ev);
      }
    });
  };

  player = createPlayer(root, {
    lab,
    mode: 'class',
    startCursor: snapshot.participant.progress.doneActions,
    openSections: openIds(snapshot.class.gates),
    archived: snapshot.class.archived,
    stats: { ...(saved || {}), misses: Math.max(saved?.misses || 0, metrics.misses), hints: Math.max(saved?.hints || 0, metrics.hints) },
    onEvent,
    onPersist: ({ stats }) => saveClassStats(pid, stats),
    onRestart: () => enqueue(() => api.me.restart(), { retry: false }),
    help: snapshot.participant.help,
    onHelp: (raised) =>
      enqueue(() => api.me.help(raised), { retry: false }).catch((error) => {
        if (error instanceof ApiError && error.code === 'class_archived') player?.sync({ archived: true });
        throw error;
      }),
  });

  const pollMs = Number(window.HL_CONFIG?.pollMs) || 2000;
  const poller = startPolling(
    async () => {
      if (queue.length || draining) return;
      const snap = await enqueue(() => api.me.get(), { retry: false });
      apply(snap);
    },
    {
      interval: pollMs,
      immediate: false,
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) return toJoin();
        if (isTransient(error)) setOffline(true);
      },
    },
  );

  const stop = () => {
    stopped.value = true;
    poller.stop();
    window.removeEventListener('hl:unauthorized', onUnauthorized);
    player.destroy();
  };
  return { player, snapshot, stop, model };
}
