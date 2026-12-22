import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { GAME_KEYS } from '../src/game-keys';
import { defaultManifestPath, loadManifestFile, StaticLabCatalog, type LabEntry } from '../src/labs';
import type { Store } from '../src/store/types';
import { buildOutline } from '../src/domain';
import { harness, makeStore, storeKinds } from './helpers';

/*
 * How long the server takes to judge a round (docs/game-challenge.md "지연"). Every storage call is a network round trip in Azure, so the number of
 * SEQUENTIAL round trips is what matters: the store is wrapped to count calls and to add a fixed delay per round trip (latency injection) — the
 * Tables adapter reads and then writes a rate counter (2 trips), everything else is 1. Azurite adds its own few ms on top for the `tables` kind.
 * Run alone with the numbers printed:  npx vitest run test/game-latency.test.ts
 */
const GAME = 'ch-copilot-quiz-surfer';
const key = GAME_KEYS.get(GAME)!;
const answerOf = (qid: number) => key.questions.find((q) => q.id === qid)!.answer;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const entry = async (): Promise<LabEntry> => {
  const found = (await loadManifestFile(defaultManifestPath())).find((e) => e.id === GAME);
  if (!found) throw new Error(`${GAME} is not in the bundled manifest`);
  return found;
};

const ROUND_TRIPS: Record<string, number> = { mutateRate: 2 };

/** Counts store calls and sleeps `latencyMs` per round trip before each one. */
function instrument(inner: Store, latencyMs: number) {
  const calls: string[] = [];
  const store = new Proxy(inner, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown;
      if (typeof value !== 'function') return value;
      if (prop === 'init' || prop === 'ping') return value.bind(target);
      return async (...args: unknown[]) => {
        calls.push(String(prop));
        if (latencyMs > 0) await sleep(latencyMs * (ROUND_TRIPS[String(prop)] ?? 1));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as Store;
  return { store, calls };
}

export interface Measured {
  attemptMs: number;
  attemptOps: number;
  roundMs: number;
  roundOps: number;
  finalMs: number;
  wrongMs: number;
}

/** One user plays a run against a store with `latencyMs` per round trip: /game/attempt, 9 right rounds, a wrong round, then a full run's last round. */
export async function measure(kind: (typeof storeKinds)[number], latencyMs: number): Promise<Measured> {
  const { store, calls } = instrument(makeStore(kind), latencyMs);
  const flow = buildOutline((await entry()).outline).flat.map((a) => [a.stepId, a.actionIndex] as const);
  // the default LAST_SEEN_MIN_INTERVAL_MS (2 s): a judged round is 4+ seconds after the previous one, so the user row is touched every time, like in production
  const h = harness({ accounts: true, catalog: new StaticLabCatalog([await entry()]), store, env: { LAST_SEEN_MIN_INTERVAL_MS: '2000' } });
  const token = h.userToken(1);
  const timed = async <T>(fn: () => Promise<T>) => {
    const before = calls.length;
    const t0 = performance.now();
    const result = await fn();
    return { ms: performance.now() - t0, ops: calls.length - before, result };
  };
  const attemptCall = () => h.call('POST', `/api/challenges/${GAME}/game/attempt`, { token });
  const roundCall = (attempt: { attempt: string; order: number[] }, i: number, lane?: number) =>
    h.call('POST', `/api/challenges/${GAME}/progress`, {
      token,
      body: { stepId: flow[i]![0], actionIndex: flow[i]![1], event: 'action', attempt: attempt.attempt, question: attempt.order[i], lane: lane ?? answerOf(attempt.order[i]!) },
    });

  await attemptCall(); // the user row and the tables exist from here on (the page's first call does this at page load)
  h.clock.advance(5000);
  const att = await timed(attemptCall);
  expect(att.result.status).toBe(200);
  const attempt = att.result.body as { attempt: string; order: number[] };

  const rounds: { ms: number; ops: number }[] = [];
  let finalMs = 0;
  for (let i = 0; i < 10; i++) {
    h.clock.advance(5000);
    const r = await timed(() => roundCall(attempt, i));
    expect(r.result.status, JSON.stringify(r.result.body)).toBe(200);
    expect(r.result.body.judge.correct).toBe(true);
    if (i < 9) rounds.push(r);
    else finalMs = r.ms;
  }
  // a wrong answer on round 1 of a new attempt (the finished run is reset first, like the page does at `start`)
  h.clock.advance(5000);
  const second = ((await attemptCall()).body as typeof attempt);
  await h.call('POST', `/api/challenges/${GAME}/restart`, { token });
  h.clock.advance(5000);
  const wrong = await timed(() => roundCall(second, 0, (answerOf(second.order[0]!) + 1) % key.choices));
  expect(wrong.result.body.judge.correct).toBe(false);
  return { attemptMs: att.ms, attemptOps: att.ops, roundMs: median(rounds.map((r) => r.ms)), roundOps: median(rounds.map((r) => r.ops)), finalMs, wrongMs: wrong.ms };
}

const LATENCIES = [0, 10, 25, 60];

describe.each(storeKinds)('server time to judge a round (%s store)', (kind) => {
  it('prints the numbers and stays within the sequential round-trip budget', async () => {
    const rows: Record<string, Measured> = {};
    for (const latency of LATENCIES) rows[`${latency} ms/trip`] = await measure(kind, latency);
    // eslint-disable-next-line no-console
    console.log(`\n[${kind}] store calls and wall time per request (median of 9 rounds)\n${Object.entries(rows).map(([name, m]) => `  ${name.padEnd(12)} attempt ${m.attemptMs.toFixed(0).padStart(4)} ms (${m.attemptOps} calls)  round ${m.roundMs.toFixed(0).padStart(4)} ms (${m.roundOps} calls)  last ${m.finalMs.toFixed(0).padStart(4)} ms  wrong ${m.wrongMs.toFixed(0).padStart(4)} ms`).join('\n')}`);
    const slow = rows['60 ms/trip']!;
    // the budget: a judged round is at most 4 sequential trips (reads together: the rate counter is 2 trips; then the writes together),
    // /game/attempt at most 3 — with slack for scheduling noise
    expect(slow.roundMs).toBeLessThan(60 * 4 + 90);
    expect(slow.attemptMs).toBeLessThan(60 * 3 + 90);
    expect(slow.wrongMs).toBeLessThan(60 * 4 + 90);
  });
});
