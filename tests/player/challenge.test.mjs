/*
 * Challenge mode (lab/?challenge=<id>) against the in-browser mock API (assets/js/shared/mock-api.js: JIT accounts, points once, too_fast, 409)
 * with the contract fixture tests/fixtures/labs-ext/ch-ok (5 actions: click, input, click, SCROLL, click; 50 points).
 * Network trouble (offline, 429) is injected through the request wrapper in helpers.mjs.
 */
import { after, before, describe, it } from 'node:test';
import { finishLab, loadLabFile, missClick, playAction } from '../e2e/lib/ui.mjs';
import { assert, apiCall, counters, dataset, hit, newContext, newPage, open, readyHotspot, reqLog, startEnv, waitDone, waitPhase } from './helpers.mjs';

const LAB = loadLabFile('ch-ok');
const TOTAL = 5;
const EMAIL = 'minji@example.com';
let env;
before(async () => {
  env = await startEnv();
});
after(async () => env?.stop());

async function withPage(options, fn, { ignoreErrors = false } = {}) {
  const context = await newContext(env, { viewport: { width: 1440, height: 900 }, config: { mockChallengeMinSecondsPerAction: 0 }, ...options });
  const page = await newPage(context);
  try {
    await fn(page, context);
    if (!ignoreErrors) assert.deepEqual(page.errors, [], `console/page errors: ${page.errors.join(' | ')}`);
  } finally {
    await context.close();
  }
}

/** Mock sign-in (email only) in this tab: the session lives in sessionStorage (per tab), like the real MSAL cache. */
async function signIn(page, email = EMAIL) {
  await open(page, env, '/lab/');
  await page.locator('.pl-error, .hl-list').first().waitFor();
  await page.evaluate(async (e) => (await import('/assets/js/shared/auth.js')).auth.signIn({ email: e }), email);
}

const openChallenge = async (page, id = 'ch-ok') => {
  await open(page, env, `/lab/?challenge=${encodeURIComponent(id)}`);
  await page.waitForSelector('.pl[data-mode="challenge"]');
};

const mock = (page, email = EMAIL) =>
  page.evaluate(async (e) => {
    const m = await import('/assets/js/shared/mock-api.js');
    const db = m.dump();
    const uid = m.userIdFor(e);
    return { run: db.challengeProgress[uid]?.['ch-ok'] ?? null, ledger: db.pointLedger[uid]?.['ch-ok'] ?? null, uid };
  }, email);

const header = (page) => page.locator('#topTitle');
const card = (page) => page.locator('.pl-screen__card[data-kind="labDone"]');
const award = (page) => page.locator('[data-pl="award"]');
const progressCalls = async (page) => (await reqLog(page)).list.filter((r) => /\/api\/challenges\/[^/]+\/progress$/.test(r.path));

describe('login', () => {
  it('without a signed-in user the page goes to login/?next=<this url> (trailing slash) and renders no player', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/lab/?challenge=ch-ok');
      await page.waitForURL(/\/login\/\?/);
      const url = new URL(page.url());
      assert.ok(url.pathname.endsWith('/login/'), url.pathname);
      assert.equal(url.searchParams.get('next'), 'lab/?challenge=ch-ok');
      assert.equal(url.searchParams.get('reason'), null, 'nobody was signed in: a plain login, not an "expired" notice');
      assert.equal(await page.locator('.pl[data-mode="challenge"]').count(), 0);
    }, { ignoreErrors: true });
  });

  it('a token that stops working mid-run (signed out in another tab) sends the learner to login instead of losing the click silently', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await page.evaluate(() => sessionStorage.removeItem('hl.auth.mock'));
      await readyHotspot(page);
      await page.locator('.pl [data-pl="hotspot"]').first().click();
      await page.waitForURL(/\/login\/\?/);
      const url = new URL(page.url());
      assert.equal(url.searchParams.get('next'), 'lab/?challenge=ch-ok');
      assert.equal(url.searchParams.get('reason'), 'expired', 'the session we had stopped working: the login page says so and clears the stale one');
    }, { ignoreErrors: true });
  });
});

describe('a full run (strict click-through, serial events, server progress)', () => {
  it('wrong clicks are counted, hints too, the scroll action is one action, the card shows +50 and the header follows', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      assert.match(await header(page).innerText(), /합성 챌린지/);
      assert.match(await header(page).innerText(), /50점 획득 가능/);
      assert.match(await header(page).innerText(), /내 포인트 0점/);
      assert.equal(await page.locator('.pl-notice:not([hidden])').count(), 0, 'not completed yet: no "already completed" note');
      assert.equal(await page.getByText('건너뛰기').count(), 0, 'no skip');

      await readyHotspot(page);
      await missClick(page, LAB);
      await missClick(page, LAB); // 2 misses → the hint opens by itself
      assert.equal((await counters(page)).misses, 2);
      await finishLab(page, LAB);

      assert.equal(await card(page).count(), 1);
      assert.equal(await award(page).getAttribute('data-kind'), 'first');
      await page.waitForFunction(() => document.querySelector('[data-pl="award-points"]')?.textContent === '50' && document.querySelector('[data-pl="total-points"]')?.textContent === '50');
      assert.match(await card(page).locator('.pl-screen__title').innerText(), /해냈어요/);
      assert.match(await card(page).locator('[data-act="challenge-hub"]').getAttribute('href'), /\/challenges\/$/);
      assert.equal(await card(page).locator('[data-act="challenge-again"]').count(), 1);
      await page.waitForFunction(() => /완료/.test(document.querySelector('#topTitle')?.textContent ?? '') && /내 포인트 50점/.test(document.querySelector('#topTitle')?.textContent ?? ''));

      const { run, ledger } = await mock(page);
      assert.equal(run.done, TOTAL, 'five actions → five accepted events (the scroll action is one)');
      assert.equal(run.misses, 2, 'the strict misses reached the server');
      assert.equal(run.hints, 1, 'and the automatic hint');
      assert.equal(ledger.points, 50);

      const calls = await progressCalls(page);
      assert.deepEqual(calls.map((c) => c.event), ['miss', 'miss', 'hint', 'action', 'action', 'action', 'action', 'action']);
      assert.ok(calls.every((c) => c.status === 200));
      assert.equal((await reqLog(page)).max, 1, 'requests are never concurrent');
    });
  });

  it('server progress survives a reload: the learner continues at the step the server expects', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await hit(page);
      await waitDone(page, 1);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitDone(page, 1);
      assert.equal((await dataset(page)).stepId, '1-1-02');
      assert.equal(await page.locator('.pl-screen [data-act="continue"]').count(), 0, 'no resume prompt: the server owns progress');
    });
  });

  it('409 cursor_mismatch: another tab was ahead, the stale click is not double counted and the player resyncs', async () => {
    await withPage({}, async (page, context) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      const other = await newPage(context);
      await signIn(other); // a second tab is its own session: it signs in as the same user
      await apiCall(other, async (api) => {
        await api.challenges.progress('ch-ok', { stepId: '1-1-01', actionIndex: 0, event: 'action' });
        await api.challenges.progress('ch-ok', { stepId: '1-1-02', actionIndex: 0, event: 'action' });
      });
      await readyHotspot(page);
      await hit(page); // the stale first click
      await waitDone(page, 2);
      assert.equal((await dataset(page)).stepId, '1-1-02');
      assert.equal((await dataset(page)).actionIndex, '1');
      assert.equal((await mock(page)).run.done, 2, 'counted once, not three times');
      const calls = await progressCalls(page);
      assert.deepEqual(calls.map((c) => [c.event, c.status]), [['action', 409]]);
    });
  });

  it('the scroll action inside a challenge: only the learner\'s own scrolling completes it, and the server sees one event', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      for (let g = 0; g < 3; g++) await playAction(page, LAB, g);
      await waitDone(page, 3);
      await page.waitForSelector('[data-pl="scroll-win"]');
      await page.waitForTimeout(600);
      assert.equal((await dataset(page)).done, '3', 'it does not complete by itself');
      assert.equal((await mock(page)).run.done, 3);
      await playAction(page, LAB, 3);
      await waitDone(page, 4);
      assert.equal((await mock(page)).run.done, 4);
      assert.equal((await progressCalls(page)).filter((c) => c.event === 'action').length, 4);
    });
  });
});

describe('completion screens', () => {
  it('already completed: said up front, the card is "points are given once", the total stays', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await page.evaluate(async (e) => (await import('/assets/js/shared/mock-api.js')).completeChallenge({ email: e, challengeId: 'ch-ok', nickname: '민지' }), EMAIL);
      await openChallenge(page);
      // the run on the server is over: the page opens on the completion card of a finished challenge
      await waitPhase(page, 'labDone');
      assert.equal(await award(page).count(), 0, 'no +points for a record that exists');
      assert.match(await card(page).innerText(), /완료한 챌린지/);
      assert.match(await card(page).innerText(), /받은 포인트 50점/);
      assert.match(await card(page).innerText(), /다시 해도 포인트는 없어요/);
      assert.match(await header(page).innerText(), /완료/);

      await card(page).locator('[data-act="challenge-again"]').click();
      await waitDone(page, 0);
      assert.equal((await mock(page)).run.done, 0, 'restart is a server call');
      assert.equal((await mock(page)).ledger.points, 50, 'the record and its points stay');
      const note = page.locator('.pl-notice');
      await note.waitFor({ state: 'visible' });
      assert.equal((await note.innerText()).trim(), '이미 완료한 챌린지 · 다시 해도 포인트는 없어요');

      await finishLab(page, LAB);
      assert.equal(await award(page).count(), 0);
      assert.match(await card(page).locator('.pl-screen__title').innerText(), /다시 해도 멋져요/);
      assert.match(await card(page).innerText(), /한 번만 받아요/);
      assert.equal(await card(page).locator('[data-pl="total-points"]').innerText(), '50');
      assert.equal((await mock(page)).ledger.points, 50);
      assert.equal(await page.locator('.pl-notice:not([hidden])').count(), 0, 'the card says it; the note is gone');
    });
  });

  it('too fast: a friendly card with a restart button, nothing awarded, the record is not created; reload shows the same card', async () => {
    await withPage({ config: { mockChallengeMinSecondsPerAction: 10 } }, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await finishLab(page, LAB);
      assert.equal(await award(page).count(), 0);
      assert.match(await card(page).locator('.pl-screen__title').innerText(), /너무 빨라서 인정되지 않았어요/);
      assert.match(await card(page).innerText(), /다시 해 보면 포인트를 받을 수 있어요/);
      assert.equal((await mock(page)).ledger, null, 'no ledger row for a too-fast run');
      assert.match(await header(page).innerText(), /내 포인트 0점/);
      assert.match(await header(page).innerText(), /50점 획득 가능/, 'still not mine');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitPhase(page, 'labDone');
      assert.match(await card(page).locator('.pl-screen__title').innerText(), /너무 빨라서/, 'the finished run is shown the same way after a reload');

      await card(page).locator('[data-act="challenge-again"]').click();
      await waitDone(page, 0);
      assert.equal((await mock(page)).run.done, 0);
      assert.equal(await page.locator('.pl-notice:not([hidden])').count(), 0, 'not completed → no "already completed" note');
    });
  });

  it('first time, then a reload: the card is the "completed" one (the +points moment is not replayed)', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await finishLab(page, LAB);
      assert.equal(await award(page).getAttribute('data-kind'), 'first');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitPhase(page, 'labDone');
      assert.equal(await award(page).count(), 0);
      assert.match(await card(page).innerText(), /받은 포인트 50점/);
    });
  });

  it('restart in the middle: confirm dialog says points stay; the run goes back to 0 on the server', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await hit(page);
      await waitDone(page, 1);
      await page.locator('.pl [data-pl="guide"] [data-act="restart"]').click();
      const dialog = page.locator('.hl-modal');
      assert.match(await dialog.innerText(), /포인트와 완료 기록은 그대로/);
      await dialog.getByRole('button', { name: '처음부터' }).click();
      await waitDone(page, 0);
      assert.equal((await mock(page)).run.done, 0);
    });
  });
});

describe('+points count-up', () => {
  it('counts up to the awarded points and the new total; with reduced motion the final numbers are there at once and nothing animates', async () => {
    await withPage({}, async (page) => {
      await open(page, env, '/tests/player/challenge-embed.html?lab=ch-ok&outcome=first&points=50&total=170');
      await page.waitForSelector('[data-pl="award-points"]');
      const seen = new Set();
      for (let i = 0; i < 30; i++) {
        seen.add(await page.locator('[data-pl="award-points"]').innerText());
        await page.waitForTimeout(60);
      }
      assert.ok(seen.size > 2, `the number moves (${[...seen].join(',')})`);
      assert.equal(await page.locator('[data-pl="award-points"]').innerText(), '50');
      assert.equal(await page.locator('[data-pl="total-points"]').innerText(), '170');
      assert.equal(await award(page).getAttribute('aria-label'), '50점을 받았어요', 'screen readers get the sentence, not the ticking digits');
    });
    await withPage({ reducedMotion: 'reduce' }, async (page) => {
      await open(page, env, '/tests/player/challenge-embed.html?lab=ch-ok&outcome=first&points=50&total=170');
      await page.waitForSelector('[data-pl="award-points"]');
      assert.equal(await page.locator('[data-pl="award-points"]').innerText(), '50', 'no counting up');
      assert.equal(await page.locator('[data-pl="total-points"]').innerText(), '170');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-pl="award"]')).animationName), 'none');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.pl-confetti')).display), 'none', 'no confetti');
    });
  });
});

describe('network trouble', () => {
  it('offline: a banner, no local advancement past an unconfirmed event, then it goes through once the network is back', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await page.evaluate(() => (window.__hlFault = true));
      await readyHotspot(page);
      await page.locator('.pl [data-pl="hotspot"]').first().click();
      await page.locator('.pl-banner--warn').waitFor();
      await page.waitForTimeout(1500);
      assert.equal((await dataset(page)).done, '0', 'the screen never moved on without the server\'s yes');
      assert.equal((await mock(page)).run, null, 'nothing reached the server');
      await page.evaluate(() => (window.__hlFault = false));
      await waitDone(page, 1);
      await page.locator('.pl-banner--ok').waitFor();
      assert.equal((await mock(page)).run.done, 1);
      assert.equal((await reqLog(page)).max, 1, 'still one request at a time');
    });
  });

  it('429 rate_limited: a non-blocking notice, the same event is sent again after Retry-After, never concurrently', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      await openChallenge(page);
      await waitDone(page, 0);
      await page.evaluate(() => (window.__hlRate = { n: 2, retryAfterSec: 1 }));
      await readyHotspot(page);
      await page.locator('.pl [data-pl="hotspot"]').first().click();
      await page.locator('.pl-banner--warn').waitFor();
      assert.match(await page.locator('.pl-banner').innerText(), /요청이 많아서 잠깐 쉬어 가요/);
      assert.equal((await dataset(page)).done, '0', 'not advanced while the server has not said yes');
      assert.equal(await page.locator('.hl-modal').count(), 0, 'nothing blocks the page');
      await waitDone(page, 1);
      const calls = (await progressCalls(page)).map((c) => [c.event, c.status]);
      assert.deepEqual(calls, [['action', 429], ['action', 429], ['action', 200]]);
      assert.equal((await reqLog(page)).max, 1);
      assert.equal((await mock(page)).run.done, 1, 'counted once');
    });
  });
});

describe('invalid, unknown and unavailable states are friendly cards', () => {
  const cardText = (page) => page.locator('.pl-error').innerText();

  it('unknown id, a lab that is not a challenge, an empty id', async () => {
    await withPage({}, async (page) => {
      await signIn(page);
      for (const id of ['does-not-exist', '_example']) {
        await open(page, env, `/lab/?challenge=${id}`);
        await page.locator('.pl-error').waitFor();
        assert.match(await cardText(page), /챌린지를 찾을 수 없어요/);
        assert.match(await page.locator('.pl-error a.hl-btn--primary').getAttribute('href'), /\/challenges\/$/);
      }
      await open(page, env, '/lab/?challenge=');
      await page.locator('.pl-error').waitFor();
      assert.match(await cardText(page), /어떤 챌린지인지/);
    }, { ignoreErrors: true });
  });

  it('accounts switched off on the server (404 accounts_disabled)', async () => {
    await withPage({ config: { mockAccounts: 'off' } }, async (page) => {
      await signIn(page);
      await open(page, env, '/lab/?challenge=ch-ok');
      await page.locator('.pl-error').waitFor();
      assert.match(await cardText(page), /아직 챌린지를 열지 않았어요/);
    }, { ignoreErrors: true });
  });

  it('the server cannot be reached when the page opens: a retry card (no stack traces)', async () => {
    await withPage({}, async (page, context) => {
      await signIn(page);
      await context.addInitScript(() => {
        window.__hlFault = true;
      });
      await open(page, env, '/lab/?challenge=ch-ok');
      await page.locator('.pl-error').waitFor();
      // a live server error is an ApiError (status 0 → "서버에 연결하지 못했어요"); the mock's thrown TypeError falls to the generic retry card — both offer "다시 시도"
      assert.match(await cardText(page), /불러오지 못했어요|연결하지 못했어요/);
      assert.equal(await page.locator('.pl-error [data-reload]').count(), 1);
      assert.doesNotMatch(await cardText(page), /TypeError|Failed to fetch|at \w+/);
    }, { ignoreErrors: true });
  });
});
