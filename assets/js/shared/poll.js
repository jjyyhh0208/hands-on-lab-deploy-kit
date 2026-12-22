/**
 * Polls `fn` with exponential backoff on errors and pauses while the tab is hidden.
 * fn({ signal }) may return a promise; throwing counts as a failure.
 * Returns { stop, trigger, isRunning }.
 */
export function startPolling(fn, options = {}) {
  const {
    interval = 2000,
    maxInterval = 15000,
    backoff = 1.8,
    immediate = true,
    pauseWhenHidden = true,
    jitter = 0.1,
    onError = null,
  } = options;

  let timer = null;
  let running = true;
  let inflight = false;
  let delay = interval;
  let controller = null;

  const schedule = (ms) => {
    clearTimeout(timer);
    if (!running) return;
    const spread = ms * jitter * (Math.random() * 2 - 1);
    timer = setTimeout(tick, Math.max(0, ms + spread));
  };

  async function tick() {
    if (!running || inflight) return;
    if (pauseWhenHidden && document.hidden) return;
    inflight = true;
    controller = new AbortController();
    try {
      await fn({ signal: controller.signal });
      delay = interval;
    } catch (error) {
      if (!running) return;
      delay = Math.min(maxInterval, Math.round(delay * backoff));
      if (onError) onError(error, delay);
    } finally {
      inflight = false;
      controller = null;
      schedule(delay);
    }
  }

  const onVisibility = () => {
    if (!document.hidden && running) {
      delay = interval;
      tick();
    }
  };
  if (pauseWhenHidden) document.addEventListener('visibilitychange', onVisibility);

  if (immediate) tick();
  else schedule(interval);

  return {
    stop() {
      running = false;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    },
    trigger() {
      delay = interval;
      clearTimeout(timer);
      tick();
    },
    isRunning: () => running,
  };
}
