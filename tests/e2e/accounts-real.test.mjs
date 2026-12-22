/*
 * Accounts + challenges + points against the REAL handlers (`npm run dev:local` machinery) with AUTH_MODE=dev, over HTTP:
 * user tokens are RS256 JWTs signed in this test with a throw-away key (the server only knows the public key).
 * Covers: JIT account → strict challenge cursor (409) → points exactly once (retry, restart, concurrent finish, too_fast)
 * → admin stats / users / detail / reset (revoke) / delete → role matrix (401/403) → AUTH_MODE unset (404 accounts_disabled) → dev-mode safety refusals.
 * Challenge fixture: tests/fixtures/labs-ext/ch-ok (5 actions, 50 points). Ports are picked by the OS; nothing here touches :8080.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { buildModel } from '../../assets/player/model.js';
import { apiJson, startRealApi } from './lib/api.mjs';
import { DEV, devAuthEnv, makeDevKeys, mintUser, signUserToken } from './lib/devauth.mjs';
import { mergedManifest, startSite } from './lib/site.mjs';
import { loadLabFile, sleep } from './lib/ui.mjs';

const REAL = (process.env.E2E_API ?? 'real').split(',').includes('real');
const CH = 'ch-ok';
const POINTS = 50;
/** What the server must list: every published challenge of the manifest the API reads (the site's real challenges + the synthetic ch-ok), order asc → id. */
const PUBLISHED = mergedManifest(undefined, { ext: true })
  .labs.filter((lab) => lab.kind === 'challenge' && lab.status === 'published')
  .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.id < b.id ? -1 : 1))
  .map((lab) => lab.id);
/** ch-ok's actions in order (1 section, 4 steps, 5 actions); the server's minimum run time is 0.8 s × (5 − 1) = 3.2 s. */
const SEQ = [['1-1-01', 0], ['1-1-02', 0], ['1-1-02', 1], ['1-1-03', 0], ['1-1-04', 0]];
const MIN_RUN_MS = 3400;

describe('계정 · 챌린지 · 포인트 — 실제 핸들러(AUTH_MODE=dev, HTTP)', { concurrency: false, skip: REAL ? false : 'E2E_API 에 real 이 없어요', timeout: 280000 }, () => {
  let site;
  let api;
  let keys;
  let adminToken;
  const completers = new Set(); // oids that were paid exactly once (the ledger the stats must agree with)
  const everyone = new Set();

  const call = (method, path, options = {}) => apiJson(api.base, method, path, { origin: site.origin, ...options });
  const asAdmin = (method, path, body) => call(method, path, { token: adminToken, body });
  const as = (user, method, path, body) => call(method, path, { token: user.token, body });
  const learner = (options) => {
    const user = mintUser(keys, options);
    everyone.add(user.oid);
    return user;
  };
  const progress = (user, stepId, actionIndex, event = 'action', id = CH) => as(user, 'POST', `/api/challenges/${id}/progress`, { stepId, actionIndex, event });

  /** Plays the first `count` actions of ch-ok; `slow` waits until the run is old enough before the LAST action so that it may be paid. */
  async function play(user, { count = SEQ.length, slow = false } = {}) {
    const out = [];
    let startedAt = 0;
    for (const [i, [stepId, index]] of SEQ.slice(0, count).entries()) {
      if (slow && i === SEQ.length - 1) await sleep(Math.max(0, MIN_RUN_MS - (Date.now() - startedAt)));
      const res = await progress(user, stepId, index);
      if (i === 0) startedAt = Date.now();
      assert.equal(res.status, 200, `#${i} ${stepId}/${index}: ${JSON.stringify(res.body)}`);
      out.push(res.body);
    }
    return out;
  }
  const account = async (user) => {
    const res = await as(user, 'GET', '/api/account');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const detail = async (oid) => {
    const res = await asAdmin('GET', `/api/admin/users/${oid}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };

  before(async () => {
    site = await startSite({ ext: true });
    keys = makeDevKeys();
    api = await startRealApi({ origins: [site.origin], ext: true, env: devAuthEnv(keys) });
    const login = await call('POST', '/api/admin/login', { body: { key: api.adminKey } });
    assert.equal(login.status, 200);
    adminToken = login.body.token;
  });
  after(async () => {
    await api?.stop();
    site?.close();
  });

  it('health 가 accounts: "dev" 를 알려요 (기존 필드는 그대로)', async () => {
    const res = await call('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.accounts, 'dev');
    assert.ok(res.body.ok ?? res.body.status ?? true);
  });

  describe('토큰 검증', () => {
    const bad = [
      ['헤더 없음', undefined, 401, 'unauthorized'],
      ['쓰레기 문자열', 'garbage', 401, 'unauthorized'],
      ['점 3개지만 내용 없음', 'a.b.c', 401, 'unauthorized'],
    ];
    for (const [name, token, status, code] of bad) {
      it(`${name} → ${status} ${code}`, async () => {
        const res = await call('GET', '/api/account', { token });
        assert.deepEqual([res.status, res.body.code], [status, code]);
      });
    }

    const mutate = [
      ['만료된 토큰', () => signUserToken(keys, { ttlSec: -600 }), 401, 'token_expired'],
      ['다른 키로 서명', () => signUserToken(makeDevKeys(), {}), 401, 'unauthorized'],
      ['aud 불일치', () => signUserToken(keys, { claims: { aud: 'someone-else' } }), 401, 'unauthorized'],
      ['iss 불일치', () => signUserToken(keys, { claims: { iss: 'https://evil.example/v2.0' } }), 401, 'unauthorized'],
      ['tid 불일치', () => signUserToken(keys, { claims: { tid: '11111111-2222-4333-8444-555555555555' } }), 401, 'unauthorized'],
      ['oid 없음', () => signUserToken(keys, { claims: { oid: undefined } }), 401, 'unauthorized'],
      ['oid 가 GUID 가 아님', () => signUserToken(keys, { oid: 'not-a-guid' }), 401, 'unauthorized'],
      ['v1 토큰(ver 1.0)', () => signUserToken(keys, { claims: { ver: '1.0' } }), 401, 'unauthorized'],
      ['아직 유효하지 않음(nbf 미래)', () => signUserToken(keys, { claims: { nbf: Math.floor(Date.now() / 1000) + 3600 } }), 401, 'unauthorized'],
      ['alg none', () => `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ iss: DEV.issuer, aud: DEV.audience, tid: DEV.tenantId, oid: '3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11', exp: 9999999999 })).toString('base64url')}.`, 401, 'unauthorized'],
      ['HS256 으로 위조(알고리즘 혼동)', () => signUserToken(keys, { header: { alg: 'HS256' } }), 401, 'unauthorized'],
      ['jku 헤더', () => signUserToken(keys, { header: { jku: 'https://evil.example/keys' } }), 401, 'unauthorized'],
    ];
    for (const [name, make, status, code] of mutate) {
      it(`${name} → ${status} ${code}`, async () => {
        const res = await call('GET', '/api/account', { token: make() });
        assert.deepEqual([res.status, res.body.code], [status, code]);
      });
    }

    it('위조 토큰으로는 계정이 만들어지지 않아요', async () => {
      const stats = await asAdmin('GET', '/api/admin/challenges/stats');
      assert.equal(stats.body.users.total, 0);
    });
  });

  describe('계정 (JIT · 닉네임 · 삭제)', () => {
    it('첫 호출이 계정을 만들어요: id = oid, 이메일은 토큰에서, 닉네임 null, 포인트 0', async () => {
      const user = learner({ email: 'MiNji@Example.com' });
      const body = await account(user);
      assert.equal(body.user.id, user.oid);
      assert.equal(body.user.email, 'minji@example.com', '이메일은 소문자로');
      assert.equal(body.user.nickname, null);
      assert.deepEqual(body.points, { total: 0, challengesCompleted: 0 });
      assert.match(body.user.createdAt, /^\d{4}-\d\d-\d\dT/);
      assert.equal((await account(user)).user.createdAt, body.user.createdAt, '두 번째 호출은 새로 만들지 않아요');
    });

    it('동시에 첫 호출 6개가 와도 계정은 하나예요 (조건부 삽입)', async () => {
      const user = learner();
      const results = await Promise.all(Array.from({ length: 6 }, () => as(user, 'GET', '/api/account')));
      assert.deepEqual(results.map((r) => r.status), Array(6).fill(200));
      assert.equal(new Set(results.map((r) => r.body.user.createdAt)).size, 1);
      const list = await asAdmin('GET', `/api/admin/users?query=${encodeURIComponent(user.email)}`);
      assert.equal(list.body.matched, 1);
    });

    it('이메일 클레임이 없으면 preferred_username 을, 그것도 없으면 null 을 써요', async () => {
      const a = learner();
      a.token = signUserToken(keys, { oid: a.oid, claims: { email: undefined, preferred_username: 'upn@example.com' } });
      assert.equal((await account(a)).user.email, 'upn@example.com');
      const b = learner();
      b.token = signUserToken(keys, { oid: b.oid, claims: { email: undefined, preferred_username: 'not-an-email' } });
      assert.equal((await account(b)).user.email, null);
    });

    it('닉네임: 1~20자, 꺾쇠/제어문자 거부, 같은 값은 멱등', async () => {
      const user = learner();
      const ok = await as(user, 'PATCH', '/api/account', { nickname: ' 민지 ' });
      assert.equal(ok.status, 200);
      assert.equal(ok.body.user.nickname, '민지', '앞뒤 공백 제거');
      assert.equal((await as(user, 'PATCH', '/api/account', { nickname: '민지' })).status, 200);
      assert.equal((await as(user, 'PATCH', '/api/account', { nickname: 'a'.repeat(20) })).status, 200);
      for (const nickname of ['a'.repeat(21), '', '   ', '<b>x</b>', 'a\u200Bb', 'bell\u0007', 123]) {
        const res = await as(user, 'PATCH', '/api/account', { nickname });
        assert.equal(res.status, 400, `${JSON.stringify(nickname)} → ${res.status}`);
        assert.equal(res.body.code, 'bad_request');
      }
      assert.equal((await account(user)).user.nickname, 'a'.repeat(20), '거부된 값은 저장되지 않아요');
    });

    it('닉네임은 유일: 다른 사람이 쓰는 이름(대소문자·전각·공백 차이 포함)은 409 nickname_taken, 내 이름 다시 저장·대소문자만 바꾸기는 OK, 바꾸거나 관리자가 계정을 지우면 이름이 풀려요', async () => {
      const [a, b] = [learner(), learner()];
      const save = (user, nickname) => as(user, 'PATCH', '/api/account', { nickname });
      assert.equal((await save(a, 'Dup Name')).status, 200);
      for (const typed of ['Dup Name', 'dup name', 'ＤＵＰ　ＮＡＭＥ', '  DUP   name ']) {
        const res = await save(b, typed);
        assert.deepEqual([res.status, res.body.code], [409, 'nickname_taken'], typed);
        assert.match(res.body.error, /이미 다른 분이 쓰고 있는 닉네임이에요/);
      }
      assert.equal((await account(b)).user.nickname, null, '거부되면 저장되지 않아요');
      assert.equal((await save(a, 'Dup Name')).status, 200, '내 이름을 다시 저장');
      assert.equal((await save(a, 'dup name')).body.user.nickname, 'dup name', '대소문자만 바꾸기');

      assert.equal((await save(a, 'Other Name')).status, 200);
      assert.equal((await save(b, 'DUP NAME')).status, 200, '바꾸면 예전 이름이 풀려요');
      assert.equal((await save(a, 'dup name')).status, 409);
      assert.equal((await asAdmin('DELETE', `/api/admin/users/${b.oid}`)).status, 204);
      assert.equal((await save(a, 'dup name')).status, 200, '계정이 지워지면 이름이 풀려요');
    });

    it('같은 이름을 동시에 저장하면 한 명만 성공해요', async () => {
      const users = Array.from({ length: 5 }, () => learner());
      const results = await Promise.all(users.map((user, i) => as(user, 'PATCH', '/api/account', { nickname: i % 2 ? 'RACE NICK' : 'race nick' })));
      assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)));
      assert.deepEqual([...new Set(results.filter((r) => r.status !== 200).map((r) => r.body.code))], ['nickname_taken']);
    });

    it('계정 쓰기(PATCH)는 사용자당 시간당 20번까지 — 넘으면 429 + Retry-After', async () => {
      const user = learner();
      const statuses = [];
      let limited;
      for (let i = 0; i < 24; i++) {
        const res = await as(user, 'PATCH', '/api/account', { nickname: `닉${i % 3}` });
        statuses.push(res.status);
        if (res.status === 429 && !limited) limited = res;
      }
      assert.equal(statuses.filter((s) => s === 200).length, 20);
      assert.equal(limited?.body.code, 'rate_limited');
      assert.ok(limited.body.retryAfterSec > 0);
      assert.ok(Number(limited.headers.get('retry-after')) > 0);
      assert.equal((await as(user, 'GET', '/api/account')).status, 200, '읽기 제한은 따로예요');
    });

    it('DELETE /api/account: 본인 삭제는 403 account_delete_disabled 이고 데이터는 그대로, 관리자 삭제는 계속 돼요', async () => {
      const user = learner();
      const first = await account(user);
      await as(user, 'PATCH', '/api/account', { nickname: '남을 사람' });
      for (let i = 0; i < 2; i++) {
        const res = await as(user, 'DELETE', '/api/account');
        assert.deepEqual([res.status, res.body.code, res.body.error], [403, 'account_delete_disabled', '계정 삭제는 운영자가 도와드려요.']);
      }
      const kept = await account(user);
      assert.equal(kept.user.nickname, '남을 사람', '막힌 삭제는 아무것도 지우지 않아요');
      assert.equal(kept.user.createdAt, first.user.createdAt, '새 계정이 아니라 그대로예요');
      assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).status, 200);

      const ghost = learner();
      assert.equal((await as(ghost, 'DELETE', '/api/account')).status, 403);
      assert.equal((await asAdmin('GET', `/api/admin/users/${ghost.oid}`)).status, 404, '막힌 삭제는 행을 만들지 않아요');

      assert.equal((await asAdmin('DELETE', `/api/admin/users/${user.oid}`)).status, 204, '관리자 삭제는 그대로 돼요');
      assert.equal((await asAdmin('GET', `/api/admin/users/${user.oid}`)).status, 404);
      await sleep(15);
      const again = await account(user);
      assert.equal(again.user.nickname, null, '같은 토큰으로 다시 부르면 빈 새 계정');
      assert.ok(again.user.createdAt >= first.user.createdAt);
    });
  });

  describe('챌린지 목록과 엄격한 진행', () => {
    let strict;

    it('목록에는 공개된 챌린지만 (예시 랩/수업용 랩/스크롤 합성 랩 제외), 정적 필드와 상태가 같이 와요', async () => {
      const user = learner();
      const res = await as(user, 'GET', '/api/challenges');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.challenges.map((c) => c.id), PUBLISHED, 'order 오름차순 → id (게시된 실제 챌린지 + 합성 ch-ok)');
      assert.ok(PUBLISHED.includes(CH) && !PUBLISHED.includes('e2e-scroll'));
      const item = res.body.challenges.find((c) => c.id === CH);
      assert.equal(item.points, POINTS);
      assert.equal(item.totalActions, SEQ.length);
      assert.deepEqual(item.state, { status: 'not_started', doneActions: 0, percent: 0, completed: false, pointsAwarded: 0, runFinished: false });
      assert.equal(res.body.points.total, 0);
      assert.ok(Array.isArray(item.tags) && typeof item.subtitle === 'string' && typeof item.order === 'number');
    });

    it('상세는 다음 액션(cursor)을 알려 주고, 없거나 챌린지가 아닌 id 는 모두 404', async () => {
      const user = learner();
      const res = await as(user, 'GET', `/api/challenges/${CH}`);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.cursor, { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
      for (const id of ['e2e-scroll', '_example', 'e2e-multi', 'nope']) {
        assert.equal((await as(user, 'GET', `/api/challenges/${id}`)).status, 404, id);
      }
    });

    it('틀린 위치로는 못 가요: 409 cursor_mismatch + expected + snapshot, 상태는 그대로', async () => {
      strict = learner();
      for (const [stepId, index] of [['1-1-02', 0], ['1-1-04', 0], ['1-1-01', 1]]) {
        const res = await progress(strict, stepId, index);
        assert.equal(res.status, 409, `${stepId}/${index}`);
        assert.equal(res.body.code, 'cursor_mismatch');
        assert.deepEqual(res.body.expected, { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 });
        assert.equal(res.body.snapshot.challenge.state.doneActions, 0);
      }
      const wrongMiss = await progress(strict, '1-1-03', 0, 'miss');
      assert.equal(wrongMiss.status, 409, 'miss 도 기대 위치에서만 받아요');
    });

    it('잘못된 요청은 400: 알 수 없는 이벤트 · sectionComplete · 다른 섹션 · 빈 본문', async () => {
      const bodies = [
        { stepId: '1-1-01', actionIndex: 0, event: 'teleport' },
        { stepId: '1-1-01', actionIndex: 0, event: 'sectionComplete' },
        { sectionId: '9-9', stepId: '1-1-01', actionIndex: 0, event: 'action' },
        { stepId: 7, actionIndex: 0, event: 'action' },
        { stepId: '1-1-01', actionIndex: -1, event: 'action' },
        {},
      ];
      for (const body of bodies) {
        const res = await as(strict, 'POST', `/api/challenges/${CH}/progress`, body);
        assert.equal(res.status, 400, JSON.stringify(body));
      }
      assert.equal((await as(strict, 'GET', `/api/challenges/${CH}`)).body.challenge.state.doneActions, 0);
    });

    it('miss/hint 는 세어지지만 진행은 올리지 않고, action 은 순서대로 하나씩만 올라가요', async () => {
      assert.equal((await progress(strict, '1-1-01', 0, 'miss')).body.challenge.state.doneActions, 0);
      assert.equal((await progress(strict, '1-1-01', 0, 'hint')).body.challenge.state.doneActions, 0);
      const a1 = await progress(strict, '1-1-01', 0);
      assert.equal(a1.status, 200);
      assert.deepEqual(a1.body.cursor, { sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 });
      assert.equal(a1.body.challenge.state.doneActions, 1);
      assert.equal(a1.body.challenge.state.status, 'in_progress');
      assert.equal(a1.body.challenge.state.percent, 20);
      const replay = await progress(strict, '1-1-01', 0);
      assert.equal(replay.status, 409, '같은 액션을 다시 보내면 거절');
      assert.deepEqual(replay.body.expected, { sectionId: '1-1', stepId: '1-1-02', actionIndex: 0 });
      const a2 = await progress(strict, '1-1-02', 0);
      assert.equal(a2.body.challenge.state.doneActions, 2);
      assert.deepEqual(a2.body.cursor, { sectionId: '1-1', stepId: '1-1-02', actionIndex: 1 });
      assert.equal(a2.body.completion, undefined, '완주 전에는 completion 이 없어요');
    });

    it('관리자 상세는 현재 실행의 오답/힌트와 진행을 보여 줘요', async () => {
      const d = await detail(strict.oid);
      const row = d.challenges.find((c) => c.id === CH);
      assert.equal(row.misses, 1, '틀린 위치의 409 는 오답으로 세지 않아요');
      assert.equal(row.hints, 1);
      assert.equal(row.state.doneActions, 2);
      assert.equal(row.state.completed, false);
      assert.equal(d.user.email, strict.email);
    });
  });

  describe('포인트는 한 번만', () => {
    let winner;

    it('끝까지 하면(충분히 천천히) 마지막 응답에만 completion 이 있고 50점이 한 번 들어와요', async () => {
      winner = learner({ email: 'winner@example.com' });
      const bodies = await play(winner, { slow: true });
      assert.ok(bodies.slice(0, -1).every((b) => b.completion === undefined));
      const last = bodies.at(-1);
      assert.deepEqual(last.completion, { completed: true, firstTime: true, awarded: true, pointsAwarded: POINTS, totalPoints: POINTS });
      assert.deepEqual(last.challenge.state, { ...last.challenge.state, status: 'completed', doneActions: 5, percent: 100, completed: true, pointsAwarded: POINTS, runFinished: true });
      assert.equal(last.cursor, null);
      assert.ok(last.challenge.state.completedAt);
      completers.add(winner.oid);
      const acct = await account(winner);
      assert.deepEqual(acct.points, { total: POINTS, challengesCompleted: 1 });
      assert.equal((await as(winner, 'GET', '/api/challenges')).body.points.total, POINTS);
    });

    it('마지막 액션을 한 번 더 보내면 409 + expected null, 스냅샷이 완주를 알려 줘요 (포인트 변화 없음)', async () => {
      const res = await progress(winner, '1-1-04', 0);
      assert.equal(res.status, 409);
      assert.equal(res.body.expected, null);
      assert.equal(res.body.snapshot.challenge.state.completed, true);
      assert.equal((await account(winner)).points.total, POINTS);
    });

    it('다시 하기(restart): 완주 기록과 포인트는 그대로, 다시 끝내도 0점(already_completed) — 빨리 해도 too_fast 가 아니에요', async () => {
      const restart = await as(winner, 'POST', `/api/challenges/${CH}/restart`);
      assert.equal(restart.status, 200);
      assert.equal(restart.body.challenge.state.doneActions, 0);
      assert.equal(restart.body.challenge.state.completed, true);
      assert.equal(restart.body.challenge.state.pointsAwarded, POINTS);
      assert.equal((await as(winner, 'POST', `/api/challenges/${CH}/restart`)).status, 200, '멱등');
      const second = await play(winner); // fast on purpose
      assert.deepEqual(second.at(-1).completion, { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: POINTS, reason: 'already_completed' });
      assert.equal((await account(winner)).points.total, POINTS);
    });

    it('같은 사용자가 마지막 액션을 동시에 6번 보내도 포인트는 정확히 한 번이에요 (사용자 3명 × 반복)', async () => {
      const racers = [learner(), learner(), learner()];
      const outcomes = await Promise.all(
        racers.map(async (user) => {
          await play(user, { count: SEQ.length - 1 });
          const first = Date.now();
          await sleep(MIN_RUN_MS);
          const [stepId, index] = SEQ.at(-1);
          const results = await Promise.all(Array.from({ length: 6 }, () => progress(user, stepId, index)));
          return { user, results, waited: Date.now() - first };
        }),
      );
      for (const { user, results } of outcomes) {
        const statuses = results.map((r) => r.status).sort();
        assert.ok(statuses.every((s) => s === 200 || s === 409), `예상 밖 상태: ${statuses}`);
        const paid = results.filter((r) => r.status === 200 && r.body.completion?.awarded === true);
        assert.equal(paid.length, 1, `지급 응답은 정확히 1개 (${JSON.stringify(results.map((r) => [r.status, r.body.completion?.awarded]))})`);
        assert.equal(results.filter((r) => r.status === 200).length, 1, '액션은 한 번만 받아들여요');
        assert.deepEqual((await account(user)).points, { total: POINTS, challengesCompleted: 1 });
        completers.add(user.oid);
      }
    });

    it('너무 빠른 완주(too_fast)는 0점이고 기록도 남기지 않으며, restart 후 천천히 하면 받아요', async () => {
      const rusher = learner();
      const bodies = await play(rusher);
      const last = bodies.at(-1);
      assert.deepEqual(last.completion, { completed: true, firstTime: false, awarded: false, pointsAwarded: 0, totalPoints: 0, reason: 'too_fast' });
      assert.deepEqual(last.challenge.state, { ...last.challenge.state, status: 'in_progress', completed: false, pointsAwarded: 0, runFinished: true, doneActions: 5 });
      assert.deepEqual((await account(rusher)).points, { total: 0, challengesCompleted: 0 });

      const restart = await as(rusher, 'POST', `/api/challenges/${CH}/restart`);
      assert.equal(restart.body.challenge.state.doneActions, 0);
      assert.equal(restart.body.challenge.state.runFinished, false);
      const slow = await play(rusher, { slow: true });
      assert.equal(slow.at(-1).completion.awarded, true);
      assert.equal(slow.at(-1).completion.totalPoints, POINTS);
      completers.add(rusher.oid);
    });

    it('두 사용자는 서로의 진행/포인트에 영향을 주지 않아요', async () => {
      const a = learner();
      const b = learner();
      await play(a, { count: 2 });
      assert.equal((await as(b, 'GET', `/api/challenges/${CH}`)).body.challenge.state.doneActions, 0);
      assert.equal((await account(b)).points.total, 0);
    });
  });

  describe('관리자: 통계 · 사용자 · 초기화 · 삭제', () => {
    const NEEDLE = 'needle-xyz';
    let needle;

    it('통계: 사용자 수, 챌린지별 시작/완주, 포인트 분포(고정 6구간)가 장부와 맞아요', async () => {
      needle = learner({ email: `${NEEDLE}@example.com` });
      await account(needle);
      const res = await asAdmin('GET', '/api/admin/challenges/stats');
      assert.equal(res.status, 200);
      const s = res.body;
      const live = (await Promise.all([...everyone].map((oid) => asAdmin('GET', `/api/admin/users/${oid}`)))).filter((r) => r.status === 200).length;
      assert.equal(s.users.total, live, '삭제된 사용자는 빠져요');
      assert.ok(s.users.activeLast7d >= 1 && s.users.activeLast7d <= s.users.total);
      const ch = s.challenges.find((c) => c.id === CH);
      assert.deepEqual([ch.title, ch.points, ch.published], ['합성 챌린지 (정상)', POINTS, true]);
      assert.equal(ch.completed, completers.size, '완주자 수 = 장부 행 수');
      assert.ok(ch.started >= ch.completed);
      assert.equal(ch.completionRate, Math.round((ch.completed / ch.started) * 1000) / 1000);
      assert.ok(Number.isInteger(ch.avgSeconds) && ch.avgSeconds >= 3, `avgSeconds=${ch.avgSeconds}`);
      assert.equal(s.pointsDistribution.totalPointsAwarded, completers.size * POINTS);
      assert.equal(s.pointsDistribution.buckets.length, 6);
      assert.equal(s.pointsDistribution.buckets.reduce((n, b) => n + b.users, 0), s.users.total);
      assert.equal(s.pointsDistribution.buckets.find((b) => b.label === '50-99').users, completers.size);
    });

    it('사용자 목록: 검색(부분 일치) · 정렬 · 페이지(cursor) · 잘못된 파라미터는 400', async () => {
      const found = await asAdmin('GET', `/api/admin/users?query=${NEEDLE.toUpperCase()}`);
      assert.equal(found.body.matched, 1, '대소문자 무시 부분 일치');
      assert.equal(found.body.users[0].id, needle.oid);
      assert.equal(found.body.users[0].email, needle.email);

      const byPoints = await asAdmin('GET', '/api/admin/users?sort=points&limit=3');
      assert.ok(byPoints.body.users.every((u, i, all) => i === 0 || all[i - 1].totalPoints >= u.totalPoints));
      assert.equal(byPoints.body.users[0].totalPoints, POINTS);
      assert.ok(byPoints.body.users[0].completedChallenges.includes(CH));

      const ids = [];
      let cursor = '';
      let pages = 0;
      let matched = 0;
      do {
        const page = await asAdmin('GET', `/api/admin/users?limit=2&sort=createdAt${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        assert.equal(page.status, 200);
        assert.ok(page.body.users.length <= 2);
        ids.push(...page.body.users.map((u) => u.id));
        matched = page.body.matched;
        cursor = page.body.nextCursor ?? '';
        pages += 1;
      } while (cursor && pages < 100);
      assert.equal(new Set(ids).size, ids.length, '중복 없음');
      assert.equal(ids.length, matched);
      assert.ok(pages > 2);

      for (const q of ['limit=0', 'limit=101', 'limit=abc', 'sort=bogus', 'cursor=@@@']) {
        assert.equal((await asAdmin('GET', `/api/admin/users?${q}`)).status, 400, q);
      }
    });

    it('상세: 공개 챌린지 전부 + 소요 시간, 없는 사용자는 404', async () => {
      const winnerOid = [...completers][0];
      const d = await detail(winnerOid);
      const row = d.challenges.find((c) => c.id === CH);
      assert.equal(row.state.completed, true);
      assert.equal(row.state.pointsAwarded, POINTS);
      assert.ok(row.durationSec >= 3);
      assert.deepEqual(d.points, { total: POINTS, challengesCompleted: 1 });
      assert.equal((await asAdmin('GET', '/api/admin/users/3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11')).status, 404);
    });

    it('초기화: 기본은 진행만(포인트 유지), revokePoints 는 포인트 회수 → 다시 받을 수 있어요', async () => {
      const victim = learner();
      await play(victim, { slow: true });
      completers.add(victim.oid);
      await progress(victim, '1-1-01', 0).catch(() => null);
      await as(victim, 'POST', `/api/challenges/${CH}/restart`);
      await play(victim, { count: 2 });

      const keep = await asAdmin('POST', `/api/admin/users/${victim.oid}/challenges/${CH}/reset`, {});
      assert.equal(keep.status, 200);
      const keptRow = keep.body.challenges.find((c) => c.id === CH);
      assert.equal(keptRow.state.doneActions, 0);
      assert.equal(keptRow.state.completed, true);
      assert.equal(keep.body.points.total, POINTS);

      const revoke = await asAdmin('POST', `/api/admin/users/${victim.oid}/challenges/${CH}/reset`, { revokePoints: true });
      assert.equal(revoke.status, 200);
      assert.deepEqual(revoke.body.points, { total: 0, challengesCompleted: 0 });
      const row = revoke.body.challenges.find((c) => c.id === CH);
      assert.equal(row.state.completed, false);
      assert.equal(row.state.pointsAwarded, 0);
      assert.equal((await asAdmin('POST', `/api/admin/users/${victim.oid}/challenges/${CH}/reset`, { revokePoints: true })).status, 200, '멱등');
      assert.deepEqual((await account(victim)).points, { total: 0, challengesCompleted: 0 });
      completers.delete(victim.oid);

      const again = await play(victim, { slow: true });
      assert.equal(again.at(-1).completion.awarded, true, '회수한 뒤에는 다시 받을 수 있어요');
      assert.equal(again.at(-1).completion.firstTime, true);
      completers.add(victim.oid);

      assert.equal((await asAdmin('POST', `/api/admin/users/${victim.oid}/challenges/no-such/reset`, {})).status, 404);
      assert.equal((await asAdmin('POST', `/api/admin/users/3f2c9a52-6d1e-4c1b-9d57-0a6c1f6f2a11/challenges/${CH}/reset`, {})).status, 404);
    });

    it('공개 여부 덮어쓰기: 숨기면 사용자 목록/상세/진행이 404, 이미 받은 포인트는 그대로 — 다시 공개하면 복구', async () => {
      const [oid] = completers;
      const user = { oid, token: signUserToken(keys, { oid }) };
      const hide = await asAdmin('PATCH', `/api/admin/challenges/${CH}`, { published: false });
      assert.equal(hide.status, 200);
      assert.equal(hide.body.challenge.published, false);
      try {
        assert.deepEqual((await as(user, 'GET', '/api/challenges')).body.challenges.map((c) => c.id), PUBLISHED.filter((id) => id !== CH), '숨긴 것만 빠져요');
        assert.equal((await as(user, 'GET', `/api/challenges/${CH}`)).status, 404);
        assert.equal((await progress(user, '1-1-01', 0)).status, 404);
        assert.equal((await account(user)).points.total, POINTS, '받은 포인트는 합계에 그대로');
        const stats = (await asAdmin('GET', '/api/admin/challenges/stats')).body.challenges.find((c) => c.id === CH);
        assert.equal(stats.published, false);
      } finally {
        await asAdmin('PATCH', `/api/admin/challenges/${CH}`, { published: true });
      }
      assert.equal((await as(user, 'GET', `/api/challenges/${CH}`)).status, 200);
      assert.equal((await asAdmin('PATCH', '/api/admin/challenges/e2e-multi', { published: false })).status, 404, '챌린지가 아닌 id');
      assert.equal((await asAdmin('PATCH', `/api/admin/challenges/${CH}`, { published: 'no' })).status, 400);
    });

    it('삭제: 204, 장부/진행까지 사라지고(통계 반영), 없는 사용자는 404, 같은 토큰으로 다시 오면 빈 계정', async () => {
      const gone = learner();
      await play(gone, { slow: true });
      const before = (await asAdmin('GET', '/api/admin/challenges/stats')).body;
      assert.equal((await asAdmin('DELETE', `/api/admin/users/${gone.oid}`)).status, 204);
      assert.equal((await asAdmin('GET', `/api/admin/users/${gone.oid}`)).status, 404);
      assert.equal((await asAdmin('DELETE', `/api/admin/users/${gone.oid}`)).status, 404);
      const after = (await asAdmin('GET', '/api/admin/challenges/stats')).body;
      assert.equal(after.users.total, before.users.total - 1);
      assert.equal(after.challenges.find((c) => c.id === CH).completed, before.challenges.find((c) => c.id === CH).completed - 1);
      const reborn = await account(gone);
      assert.deepEqual(reborn.points, { total: 0, challengesCompleted: 0 });
      assert.equal((await as(gone, 'GET', `/api/challenges/${CH}`)).body.challenge.state.doneActions, 0);
    });
  });

  describe('역할 구분: 401 / 403', () => {
    let student;
    let classId;
    let userLike;

    before(async () => {
      userLike = learner();
      const created = await asAdmin('POST', '/api/admin/classes', { title: '역할 확인', labId: 'e2e-multi' });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      classId = created.body.class.id;
      const sections = Object.fromEntries(created.body.class.sections.map((s) => [s.id, true]));
      assert.equal((await asAdmin('PATCH', `/api/admin/classes/${classId}`, { enrollmentOpen: true, gates: sections })).status, 200);
      const joined = await call('POST', `/api/classes/${classId}/join`, { body: { nickname: '수강생' } });
      assert.equal(joined.status, 201);
      student = { token: joined.body.token };
    });

    it('수강생/관리자 토큰으로 사용자 API(/api/account · /api/challenges*)는 403 forbidden', async () => {
      for (const [who, token] of [['수강생', student.token], ['관리자', adminToken]]) {
        for (const [method, path, body] of [
          ['GET', '/api/account'],
          ['PATCH', '/api/account', { nickname: '해킹' }],
          ['DELETE', '/api/account'],
          ['GET', '/api/challenges'],
          ['GET', `/api/challenges/${CH}`],
          ['POST', `/api/challenges/${CH}/progress`, { stepId: '1-1-01', actionIndex: 0, event: 'action' }],
          ['POST', `/api/challenges/${CH}/restart`],
        ]) {
          const res = await call(method, path, { token, body });
          assert.deepEqual([res.status, res.body.code], [403, 'forbidden'], `${who} ${method} ${path}`);
        }
      }
    });

    it('유효한 사용자 토큰으로 관리자/수강생 API 는 403 forbidden', async () => {
      for (const [method, path, body] of [
        ['GET', '/api/admin/classes'],
        ['POST', '/api/admin/classes', { title: 'x', labId: 'e2e-multi' }],
        ['GET', '/api/admin/users'],
        ['GET', `/api/admin/users/${userLike.oid}`],
        ['DELETE', `/api/admin/users/${userLike.oid}`],
        ['GET', '/api/admin/challenges/stats'],
        ['PATCH', `/api/admin/challenges/${CH}`, { published: false }],
        ['POST', `/api/admin/users/${userLike.oid}/challenges/${CH}/reset`, {}],
        ['GET', '/api/me'],
        ['POST', '/api/me/progress', { stepId: 'x', actionIndex: 0, event: 'action' }],
        ['POST', '/api/me/help', { raised: true }],
      ]) {
        const res = await call(method, path, { token: userLike.token, body });
        assert.deepEqual([res.status, res.body.code], [403, 'forbidden'], `${method} ${path}`);
      }
      assert.equal((await asAdmin('GET', '/api/admin/challenges/stats')).body.challenges.find((c) => c.id === CH).published, true, '거절된 PATCH 는 아무것도 바꾸지 않았어요');
    });

    it('수강생 토큰으로 관리자 API 는 403, 토큰이 없으면 모두 401', async () => {
      for (const path of ['/api/admin/users', '/api/admin/challenges/stats', '/api/admin/classes']) {
        assert.deepEqual((await call('GET', path, { token: student.token })).status, 403, path);
        assert.deepEqual((await call('GET', path)).status, 401, path);
      }
      for (const path of ['/api/account', '/api/challenges', '/api/me']) assert.equal((await call('GET', path)).status, 401, path);
    });

    it('챌린지는 클래스로 만들 수 없어요 (400)', async () => {
      const res = await asAdmin('POST', '/api/admin/classes', { title: '챌린지 클래스', labId: CH });
      assert.deepEqual([res.status, res.body.code], [400, 'bad_request']);
    });

    it('기존 클래스 모드는 AUTH_MODE=dev 에서도 그대로: 참여 → 스냅샷 → 첫 액션 → 손들기', async () => {
      const me = await call('GET', '/api/me', { token: student.token });
      assert.equal(me.status, 200);
      const cursor = { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0 }; // e2e-multi's first action
      const ok = await call('POST', '/api/me/progress', { token: student.token, body: { ...cursor, event: 'action' } });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.participant.progress.doneActions, 1);
      assert.equal((await call('POST', '/api/me/help', { token: student.token, body: { raised: true } })).status, 200);
      assert.equal((await call('GET', '/api/classes/open')).status, 200);
    });
  });
});

describe('AUTH_MODE 미설정 · 개발 모드 안전장치 (HTTP)', { concurrency: false, skip: REAL ? false : 'E2E_API 에 real 이 없어요', timeout: 120000 }, () => {
  let site;
  let api;
  const keys = makeDevKeys();
  const call = (method, path, options = {}) => apiJson(api.base, method, path, { origin: site.origin, ...options });

  before(async () => {
    site = await startSite({ ext: true });
    api = await startRealApi({ origins: [site.origin], ext: true });
  });
  after(async () => {
    await api?.stop();
    site?.close();
  });

  it('계정 기능이 꺼져 있으면 health 는 accounts: "off", 사용자/챌린지/관리자 사용자 API 는 404 accounts_disabled', async () => {
    assert.equal((await call('GET', '/api/health')).body.accounts, 'off');
    const user = mintUser(keys);
    const admin = (await call('POST', '/api/admin/login', { body: { key: api.adminKey } })).body.token;
    for (const [method, path, token] of [
      ['GET', '/api/account', user.token],
      ['PATCH', '/api/account', user.token],
      ['DELETE', '/api/account', user.token],
      ['GET', '/api/challenges', user.token],
      ['GET', `/api/challenges/${CH}`, user.token],
      ['POST', `/api/challenges/${CH}/progress`, user.token],
      ['POST', `/api/challenges/${CH}/restart`, user.token],
      ['GET', '/api/account', undefined],
      ['GET', '/api/admin/challenges/stats', admin],
      ['GET', '/api/admin/users', admin],
      ['GET', `/api/admin/users/${user.oid}`, admin],
      ['DELETE', `/api/admin/users/${user.oid}`, admin],
      ['PATCH', `/api/admin/challenges/${CH}`, admin],
    ]) {
      const res = await call(method, path, { token, body: method === 'GET' || method === 'DELETE' ? undefined : {} });
      assert.deepEqual([res.status, res.body.code], [404, 'accounts_disabled'], `${method} ${path}`);
    }
  });

  it('기존 클래스 모드는 설정 변경 없이 그대로 동작해요 (참여 → 진행)', async () => {
    const admin = (await call('POST', '/api/admin/login', { body: { key: api.adminKey } })).body.token;
    const created = await call('POST', '/api/admin/classes', { token: admin, body: { title: '계정 꺼짐', labId: 'e2e-multi' } });
    assert.equal(created.status, 201);
    const id = created.body.class.id;
    const gates = Object.fromEntries(created.body.class.sections.map((s) => [s.id, true]));
    await call('PATCH', `/api/admin/classes/${id}`, { token: admin, body: { enrollmentOpen: true, gates } });
    const joined = await call('POST', `/api/classes/${id}/join`, { body: { nickname: '그대로' } });
    assert.equal(joined.status, 201);
    const me = await call('GET', '/api/me', { token: joined.body.token });
    const ok = await call('POST', '/api/me/progress', { token: joined.body.token, body: { sectionId: '1-1', stepId: '1-1-01', actionIndex: 0, event: 'action' } });
    assert.equal(ok.status, 200);
  });

  it('AUTH_MODE=dev 는 운영처럼 보이는 설정에서 서버가 시작을 거부해요 (localhost 가 아닌 오리진 · NODE_ENV=production · Azure 환경 변수)', async () => {
    const attempts = [
      [{ origins: ['https://example.com'] }, /localhost|ALLOWED_ORIGIN/],
      [{ origins: [site.origin], env: { NODE_ENV: 'production' } }, /production/],
      [{ origins: [site.origin], env: { WEBSITE_SITE_NAME: 'my-func' } }, /Azure|WEBSITE_SITE_NAME/],
      [{ origins: [site.origin], env: { DEV_AUTH_PUBLIC_KEY: '' } }, /DEV_AUTH_PUBLIC_KEY/],
    ];
    for (const [options, pattern] of attempts) {
      await assert.rejects(startRealApi({ ext: true, ...options, env: { ...devAuthEnv(keys), ...options.env } }), pattern, JSON.stringify(Object.keys(options.env ?? {})));
    }
  });

  it('AUTH_MODE=entra 에서는 테스트 키(DEV_AUTH_PUBLIC_KEY)가 있으면 시작을 거부해요', async () => {
    await assert.rejects(
      startRealApi({
        origins: [site.origin],
        ext: true,
        env: { ...devAuthEnv(keys), AUTH_MODE: 'entra', ENTRA_ISSUER: 'https://11111111-2222-4333-8444-555555555555.ciamlogin.com/11111111-2222-4333-8444-555555555555/v2.0', ENTRA_AUDIENCE: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', ENTRA_TENANT_ID: '11111111-2222-4333-8444-555555555555' },
      }),
      /DEV_AUTH_PUBLIC_KEY/,
    );
  });
});

describe('게시된 모든 챌린지: 서버가 고정한 구조 = 매니페스트 = 플레이어 계산, cursor 순서대로 끝까지 → 포인트 (HTTP)', { concurrency: false, skip: REAL ? false : 'E2E_API 에 real 이 없어요', timeout: 180000 }, () => {
  /** model-shaped structure of a game challenge: the manifest's steps/actions; lab.json must agree (every action a `round`, game.rounds = the count). */
  const gameModel = (entry, lab) => {
    const flat = entry.sections.flatMap((s) => s.steps.flatMap((st) => Array.from({ length: st.actions }, (_, ai) => ({ sectionId: s.id, stepId: st.id, ai }))));
    assert.equal(lab.game.rounds, flat.length, `${entry.id}: game.rounds = 액션 수`);
    assert.ok(lab.sections.flatMap((s) => s.steps.flatMap((st) => st.actions)).every((a) => a.kind === 'round'), `${entry.id}: 모든 액션이 round`);
    return { sections: entry.sections, flat, total: flat.length };
  };
  let site;
  let api;
  let keys;
  const call = (method, path, options = {}) => apiJson(api.base, method, path, { origin: site.origin, ...options });

  before(async () => {
    keys = makeDevKeys();
    site = await startSite({ ext: true });
    // speed floor and per-user event limit (120/min) off: one user sends every action of every published challenge within seconds
    // (more than 120 once the published set grows); this test is about structure and strict order, the limits are covered above
    api = await startRealApi({ origins: [site.origin], ext: true, env: devAuthEnv(keys, { CHALLENGE_MIN_SECONDS_PER_ACTION: '0', USER_EVENT_RATE_PER_MIN: '100000' }) });
  });
  after(async () => {
    await api?.stop();
    site?.close();
  });

  it(`챌린지 ${PUBLISHED.length}개 전부 (실제 게시 챌린지 + 합성 ch-ok)`, async () => {
    assert.ok(PUBLISHED.length >= 2, '실제 챌린지가 매니페스트에 있어요');
    const user = mintUser(keys);
    const list = (await call('GET', '/api/challenges', { token: user.token })).body.challenges;
    let expectedTotal = 0;
    for (const id of PUBLISHED) {
      const entry = mergedManifest(undefined, { ext: true }).labs.find((lab) => lab.id === id);
      const lab = loadLabFile(id);
      // a game challenge has no screens for the click-through player to count: its structure is the manifest's own (one `round` action per step)
      const model = entry.game ? gameModel(entry, lab) : buildModel(lab);
      const item = list.find((c) => c.id === id);
      assert.equal(model.sections.length, 1, `${id}: 챌린지는 섹션 하나`);
      assert.equal(item.totalActions, model.total, `${id}: 서버 총 액션 수 = 플레이어 계산`);
      assert.equal(item.totalActions, entry.totals.actions, `${id}: = 매니페스트`);
      assert.equal(item.points, entry.points, `${id}: 포인트`);

      const snapshot = (await call('GET', `/api/challenges/${id}`, { token: user.token })).body;
      assert.deepEqual(snapshot.cursor, { sectionId: model.flat[0].sectionId, stepId: model.flat[0].stepId, actionIndex: model.flat[0].ai }, `${id}: 첫 cursor`);

      let last;
      // an exam is not judged round by round: ask for a paper, hand it in with every right answer (one request), the full score is paid once
      if (entry.game?.kind === 'exam') {
        const exam = JSON.parse(readFileSync(new URL(`../../api/src/game-keys/${id}.json`, import.meta.url), 'utf8'));
        const paper = (await call('POST', `/api/challenges/${id}/exam/attempt`, { token: user.token })).body;
        assert.equal(paper.rounds, model.total, `${id}: 서버가 준 문항 수`);
        assert.equal(paper.questions.length, model.total, `${id}: 시험지 문항 수`);
        assert.ok(!JSON.stringify(paper).includes(exam.questions[0].explanation), `${id}: 시험지에는 정답·해설이 없어요`);
        const handed = await call('POST', `/api/challenges/${id}/exam/submit`, { token: user.token, body: { attempt: paper.attempt, answers: paper.questions.map((qid) => exam.questions.find((q) => q.id === qid).answer) } });
        assert.equal(handed.status, 200, `${id}: ${JSON.stringify(handed.body)}`);
        assert.deepEqual([handed.body.result.correct, handed.body.result.score], [model.total, entry.points], `${id}: 모두 맞히면 만점`);
        assert.deepEqual(handed.body.result.credit, { awarded: true, pointsAwarded: entry.points, totalPoints: expectedTotal + entry.points }, `${id}: 완주`);
        assert.equal(handed.body.challenge.state.completed, true, `${id}: 만점이면 완료`);
        expectedTotal += entry.points;
        const stepwise = await call('POST', `/api/challenges/${id}/progress`, { token: user.token, body: { stepId: model.flat[0].stepId, actionIndex: 0, event: 'action' } });
        assert.deepEqual([stepwise.status, stepwise.body.code], [400, 'exam_submit_required'], `${id}: 한 문제씩 판정하는 길은 막혀 있어요`);
        continue;
      }
      // a game challenge is judged by the server: ask for the question order, then answer every round with the key's lane (the answers live only in the API)
      const key = entry.game ? JSON.parse(readFileSync(new URL(`../../api/src/game-keys/${id}.json`, import.meta.url), 'utf8')) : null;
      const attempt = key ? (await call('POST', `/api/challenges/${id}/game/attempt`, { token: user.token })).body : null;
      if (key) {
        assert.equal(attempt.rounds, model.total, `${id}: 서버가 준 라운드 수`);
        const ids = key.questions.map((q) => q.id).sort((a, b) => a - b);
        // a key may hold more questions than rounds (each attempt draws `rounds` of them); otherwise every question once
        if (key.rounds) {
          assert.equal(attempt.order.length, key.rounds, `${id}: 뽑은 문제 수`);
          assert.equal(new Set(attempt.order).size, key.rounds, `${id}: 같은 문제는 한 번만`);
          assert.ok(attempt.order.every((qid) => ids.includes(qid)), `${id}: 문제 은행 안의 문제만`);
        } else assert.deepEqual([...attempt.order].sort((a, b) => a - b), ids, `${id}: 문제 순서는 모든 문제를 한 번씩`);
        assert.equal(Boolean(attempt.layout), Boolean(key.shuffleChoices), `${id}: 보기 순서(layout)는 섞는 게임에만`);
        assert.ok(!('answer' in attempt) && !JSON.stringify(attempt).includes(key.questions[0].explanation), `${id}: 문제 순서에는 정답·해설이 없어요`);
      }
      // the lane is the position on screen: where the (shuffled) right choice stands
      const laneOf = (index) => {
        const right = key.questions.find((q) => q.id === attempt.order[index]).answer;
        return attempt.layout ? attempt.layout[index].indexOf(right) : right;
      };
      const judged = (index, ticket) => (key ? { attempt: attempt.attempt, question: attempt.order[index], lane: laneOf(index), ...(ticket ? { ticket } : {}) } : {});
      // a game with a time limit (`game.maxSecondsPerRound`) wants the round's ticket, got when its countdown starts (POST …/game/round)
      const ticketFor = async (index) => (key && entry.game.maxSecondsPerRound ? (await call('POST', `/api/challenges/${id}/game/round`, { token: user.token, body: { attempt: attempt.attempt, round: index + 1, question: attempt.order[index] } })).body.ticket : undefined);
      for (const [index, f] of model.flat.entries()) {
        const sent = await call('POST', `/api/challenges/${id}/progress`, { token: user.token, body: { sectionId: f.sectionId, stepId: f.stepId, actionIndex: f.ai, event: 'action', ...judged(index, await ticketFor(index)) } });
        assert.equal(sent.status, 200, `${id}: ${f.stepId}#${f.ai} → ${JSON.stringify(sent.body)}`);
        if (key) assert.equal(sent.body.judge.correct, true, `${id}: ${f.stepId} 서버 판정`);
        last = sent.body;
      }
      // a game challenge keeps the best score: the last right round adds the last share of the points (the earlier rounds added theirs), the total is the full score
      const lastGain = key ? entry.points - Math.floor((entry.points * (model.total - 1)) / model.total) : entry.points;
      assert.deepEqual(last.completion, { completed: true, firstTime: true, awarded: true, pointsAwarded: lastGain, totalPoints: expectedTotal + entry.points }, `${id}: 완주`);
      assert.equal(last.cursor, null);
      expectedTotal += entry.points;
      const extra = await call('POST', `/api/challenges/${id}/progress`, { token: user.token, body: { stepId: model.flat[0].stepId, actionIndex: 0, event: 'action', ...judged(0) } });
      assert.deepEqual([extra.status, extra.body.code, extra.body.expected], [409, 'cursor_mismatch', null], `${id}: 끝난 뒤에는 409`);
    }
    const acct = (await call('GET', '/api/account', { token: user.token })).body;
    assert.deepEqual(acct.points, { total: expectedTotal, challengesCompleted: PUBLISHED.length });
  });
});
