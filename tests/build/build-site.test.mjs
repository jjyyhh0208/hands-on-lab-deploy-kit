// build-site: the public site allow-list (login/ + challenges/ + the vendored MSAL) and the optional window.HL_CONFIG.auth written into the BUILT config.js.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, describe, it } from 'node:test';
import vm from 'node:vm';
import { buildSite, normalizeAuth, normalizeClassMode, withAuth, withClassMode } from '../../tools/build/build-site.mjs';

// 시험용 가짜 ID (실제 환경 값 아님)
const CLIENT = '00000000-0000-4000-8000-000000000001';
const API_SCOPE = 'api://00000000-0000-4000-8000-000000000002/access_as_user';
const AUTH = { authority: 'https://example-tenant.ciamlogin.com/', clientId: CLIENT, scopes: API_SCOPE, redirectUri: 'https://site.example/hands-on-lab/login/' };
const API = 'https://api.example.net';

const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const hlConfig = (dest) => {
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(join(dest, 'assets', 'js', 'shared', 'config.js'), 'utf8'), sandbox);
  return sandbox.window.HL_CONFIG;
};

describe('build-site: 공개 파일 목록', () => {
  const work = mkdtempSync(join(tmpdir(), 'hl-build-'));
  after(() => rmSync(work, { recursive: true, force: true }));
  let built;
  before(() => {
    built = buildSite({ out: join(work, 'plain') });
  });

  it('login/ · challenges/ · MSAL(+라이선스)이 들어가고 메모/점 파일/개발용 파일은 빠져요', () => {
    const files = walk(built.dest).map((f) => relative(built.dest, f).replaceAll('\\', '/'));
    for (const must of ['index.html', 'login/index.html', 'login/main.js', 'challenges/index.html', 'challenges/main.js', 'admin/mode.js', 'assets/vendor/msal/msal-browser.min.js', 'assets/vendor/msal/LICENSE', 'assets/js/shared/auth.js', 'labs/index.json']) {
      assert.ok(files.includes(must), `${must} 이(가) 산출물에 없어요`);
    }
    assert.deepEqual(files.filter((f) => /\.md$/i.test(f) || /(^|\/)\.git/.test(f)), [], '메모/점 파일은 공개하지 않아요');
    assert.deepEqual(files.filter((f) => /(^|\/)(api|infra|tests|tools|node_modules)\//.test(f)), []);
  });

  it('auth 를 주지 않으면 config.js 는 그대로예요 (로그인 미설정 안내), 클래스(핸즈온) 화면은 기본으로 숨김이에요', () => {
    const config = hlConfig(built.dest);
    assert.equal(config.apiBase, '');
    assert.equal('auth' in config, false);
    assert.equal(built.auth, false);
    assert.equal(config.features.classMode, false, '라이브 기본값은 숨김');
    assert.equal(built.classMode, false);
  });
});

describe('build-site: HL_CONFIG.features.classMode (--class-mode on|off)', () => {
  const work = mkdtempSync(join(tmpdir(), 'hl-build-class-'));
  after(() => rmSync(work, { recursive: true, force: true }));

  it('on 이면 산출물 config.js 에만 true 를 써요 — 소스 파일은 그대로 false', () => {
    const { dest, classMode } = buildSite({ out: join(work, 'on'), classMode: 'on' });
    assert.equal(classMode, true);
    assert.equal(hlConfig(dest).features.classMode, true);
    assert.match(readFileSync(join(import.meta.dirname, '..', '..', 'assets', 'js', 'shared', 'config.js'), 'utf8'), /features:\s*\{\s*classMode:\s*false\s*\}/);
  });

  it('off · 값 없음 · CLASS_MODE 같은 빈 문자열은 모두 숨김(false)이에요', () => {
    for (const classMode of ['off', '', null, undefined, false]) assert.equal(hlConfig(buildSite({ out: join(work, 'off'), classMode }).dest).features.classMode, false);
  });

  it('값 해석: on/true/1 · off/false/0 · 그 밖은 오류', () => {
    for (const v of ['on', 'ON', 'true', '1', 'yes']) assert.equal(normalizeClassMode(v), true);
    for (const v of ['off', 'false', '0', 'no']) assert.equal(normalizeClassMode(v), false);
    assert.equal(normalizeClassMode(''), null);
    assert.throws(() => normalizeClassMode('maybe'), /on 또는 off/);
  });

  it('auth 와 함께 써도 서로의 키를 건드리지 않아요', () => {
    const { dest } = buildSite({ out: join(work, 'both'), apiBase: API, auth: AUTH, classMode: true });
    const config = hlConfig(dest);
    assert.equal(config.features.classMode, true);
    assert.equal(config.auth.clientId, CLIENT);
    assert.equal(config.apiBase, API);
  });

  it('features 줄이 없는 config.js 는 조용히 넘어가지 않고 오류예요', () => {
    assert.throws(() => withClassMode('window.HL_CONFIG = { apiBase: "" };', true), /classMode/);
  });
});

describe('build-site: HL_CONFIG.auth', () => {
  const work = mkdtempSync(join(tmpdir(), 'hl-build-auth-'));
  after(() => rmSync(work, { recursive: true, force: true }));

  it('주어진 값만 JSON 으로 따옴표 처리해 config.js 에 넣고, 나머지 키(apiBase 등)는 유지해요', () => {
    const { dest, auth } = buildSite({ out: join(work, 'a'), apiBase: API, auth: AUTH });
    assert.equal(auth, true);
    const config = hlConfig(dest);
    assert.equal(config.apiBase, API);
    assert.deepEqual(JSON.parse(JSON.stringify(config.auth)), {
      mode: 'entra',
      authority: 'https://example-tenant.ciamlogin.com/',
      clientId: CLIENT,
      scopes: [API_SCOPE],
      redirectUri: 'https://site.example/hands-on-lab/login/',
    });
    assert.equal(config.timeoutMs, 10000);
    const source = readFileSync(join(dest, 'assets', 'js', 'shared', 'config.js'), 'utf8');
    assert.equal((source.match(/^\s*auth:/gm) ?? []).length, 1);
  });

  it('소스 config.js(저장소)에는 auth 를 쓰지 않아요 — 주석 예시뿐', () => {
    const source = readFileSync(join(import.meta.dirname, '..', '..', 'assets', 'js', 'shared', 'config.js'), 'utf8');
    assert.doesNotMatch(source, /^\s*auth:/m);
  });

  it('범위는 배열 · 쉼표 · 공백 구분을 모두 받아요', () => {
    for (const scopes of [['a/b', 'c/d'], 'a/b,c/d', 'a/b c/d']) assert.deepEqual(normalizeAuth({ ...AUTH, scopes }).scopes, ['a/b', 'c/d']);
  });

  it('아무 값도 없으면 null, 일부만 있으면 빠진 값을 알려 줘요', () => {
    assert.equal(normalizeAuth({ authority: '', clientId: '', scopes: '' }), null);
    assert.equal(normalizeAuth(undefined), null);
    assert.throws(() => normalizeAuth({ clientId: CLIENT }), /authority.*scopes|scopes.*authority/);
    assert.throws(() => normalizeAuth({ authority: AUTH.authority, scopes: AUTH.scopes }), /clientId/);
  });

  it('잘못된 값은 거절해요 (GUID 아님 · http · 따옴표/꺾쇠 · # 조각)', () => {
    assert.throws(() => normalizeAuth({ ...AUTH, clientId: 'not-a-guid' }), /GUID/);
    assert.throws(() => normalizeAuth({ ...AUTH, authority: 'http://x.ciamlogin.com/' }), /https/);
    assert.throws(() => normalizeAuth({ ...AUTH, scopes: "a'};alert(1);//" }), /따옴표/);
    assert.throws(() => normalizeAuth({ ...AUTH, redirectUri: 'https://site.example/login/#frag' }), /조각/);
    assert.throws(() => normalizeAuth({ ...AUTH, redirectUri: 'http://site.example/login/' }), /https/);
    assert.equal(normalizeAuth({ ...AUTH, redirectUri: 'http://localhost:8080/login/' }).redirectUri, 'http://localhost:8080/login/');
  });

  it('API 주소 없이 auth 만 주면 거절해요 (mock 모드에서는 Entra 가 동작하지 않아요)', () => {
    assert.throws(() => buildSite({ out: join(work, 'b'), auth: AUTH }), /apiBase|API 주소/);
    assert.equal(existsSync(join(work, 'b')), false, '잘못된 설정이면 산출물도 만들지 않아요');
  });

  it('config.js 에 auth 가 이미 켜져 있으면 덮어쓰지 않고 거절해요', () => {
    assert.throws(() => withAuth("window.HL_CONFIG = {\n  apiBase: '',\n  auth: {},\n};\n", normalizeAuth(AUTH)), /이미/);
  });

  it('주석 예시가 없는 config.js 에는 닫는 괄호 앞에 넣어요', () => {
    const out = withAuth("window.HL_CONFIG = {\n  apiBase: '',\n};\n", normalizeAuth(AUTH));
    const sandbox = { window: {} };
    vm.runInNewContext(out, sandbox);
    assert.equal(sandbox.window.HL_CONFIG.auth.clientId, CLIENT);
  });
});
