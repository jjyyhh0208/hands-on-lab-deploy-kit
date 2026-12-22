// Builds the deployable static site (GitHub Pages / preview bundle) into a folder.
//   node tools/build/build-site.mjs --out dist/site [--api-base https://<app>.azurewebsites.net] [--design-system]
//        [--auth-authority <https url> --auth-client-id <guid> --auth-scopes <scope[,scope…]> [--auth-redirect-uri <url>] [--auth-post-logout-redirect-uri <url>]]
// Only the public site is copied (allow-list): never /api, /infra, /tests, /tools, /docs drafts or node_modules.
// Account login (window.HL_CONFIG.auth, public identifiers only) is written into the BUILT config.js only when it is given
// (flags or AUTH_AUTHORITY / AUTH_CLIENT_ID / AUTH_SCOPES / AUTH_REDIRECT_URI / AUTH_POST_LOGOUT_REDIRECT_URI); without it the file is untouched,
// class mode keeps working and the login page says that sign-in is not configured yet.
// The class ("핸즈온") screens are hidden by default (config.js features.classMode = false): `--class-mode on` (or CLASS_MODE=on) writes true into the
// BUILT config.js, `--class-mode off` / no value keeps the hidden default. The source file on disk is never changed.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib.mjs';

const SITE_FILES = ['index.html'];
const SITE_DIRS = ['admin', 'join', 'lab', 'login', 'challenges', 'portal', 'assets'];
// assets/vendor/msal (MSAL Browser + its MIT LICENSE) ships with `assets`; dotfiles and markdown notes stay out.
const JUNK = /(^|[/\\])(\.DS_Store|Thumbs\.db|\.gitattributes|\.gitignore)$|\.md$/i;

/** apiBase must be a bare origin: the client appends /api/... itself (the Functions app uses routePrefix ""). */
export function normalizeApiBase(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`API 주소가 URL 형식이 아니에요: ${raw}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('API 주소는 https:// 로 시작해야 해요 (localhost 제외).');
  if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash || url.username) {
    throw new Error(`API 주소는 경로 없이 오리진만 적어 주세요 (예: https://hands-on-lab-api.azurewebsites.net). 받은 값: ${raw}`);
  }
  return url.origin;
}

export function withApiBase(configSource, apiBase) {
  if (!/apiBase:\s*'[^']*'/.test(configSource)) throw new Error('assets/js/shared/config.js 에서 apiBase 줄을 찾지 못했어요.');
  return configSource.replace(/apiBase:\s*'[^']*'/, `apiBase: '${apiBase}'`);
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `--class-mode on|off` (or CLASS_MODE): null when not given (the config keeps its default, off), else true/false. */
export function normalizeClassMode(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return null;
  if (['on', 'true', '1', 'yes'].includes(text)) return true;
  if (['off', 'false', '0', 'no'].includes(text)) return false;
  throw new Error(`class-mode 는 on 또는 off 여야 해요: ${value}`);
}

/** Writes HL_CONFIG.features.classMode into the (built) config.js. */
export function withClassMode(configSource, on) {
  const feature = /features:\s*\{\s*classMode:\s*(?:true|false)\s*\}/;
  if (!feature.test(configSource)) throw new Error('assets/js/shared/config.js 에서 features: { classMode } 줄을 찾지 못했어요.');
  return configSource.replace(feature, `features: { classMode: ${on ? 'true' : 'false'} }`);
}

function redirectUrl(label, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} 이(가) URL 형식이 아니에요: ${value}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error(`${label} 은(는) https:// 로 시작해야 해요 (localhost 제외): ${value}`);
  if (url.hash || url.username || url.password) throw new Error(`${label} 에는 # 조각이나 계정 정보를 넣을 수 없어요: ${value}`);
  return url.href;
}

/**
 * HL_CONFIG.auth from build inputs. Returns null when nothing was given (→ the config stays as it is);
 * a partial input is an error, so that a half-configured login never ships silently.
 * Input: { authority, clientId, scopes (array | "a,b" | "a b"), redirectUri?, postLogoutRedirectUri? } — public identifiers only.
 */
export function normalizeAuth(input) {
  const clean = (value) => String(value ?? '').trim();
  const scopes = (Array.isArray(input?.scopes) ? input.scopes : clean(input?.scopes).split(/[\s,]+/)).map(clean).filter(Boolean);
  const authority = clean(input?.authority);
  const clientId = clean(input?.clientId);
  const redirectUri = clean(input?.redirectUri);
  const postLogoutRedirectUri = clean(input?.postLogoutRedirectUri);
  if (!authority && !clientId && !scopes.length && !redirectUri && !postLogoutRedirectUri) return null;

  const missing = [!authority && 'authority(AUTH_AUTHORITY)', !clientId && 'clientId(AUTH_CLIENT_ID)', !scopes.length && 'scopes(AUTH_SCOPES)'].filter(Boolean);
  if (missing.length) throw new Error(`로그인(auth) 설정이 덜 채워졌어요. 빠진 값: ${missing.join(', ')}`);
  if (!GUID.test(clientId)) throw new Error(`auth clientId 는 SPA 앱의 클라이언트 ID(GUID)여야 해요: ${clientId}`);
  if (scopes.some((scope) => /["'`\\<>]/.test(scope))) throw new Error('auth scopes 에는 따옴표나 꺾쇠를 쓸 수 없어요. API 범위 이름만 적어 주세요 (예: api://<API 앱 클라이언트 ID>/access_as_user).');
  const url = redirectUrl('auth authority', authority);
  if (!url.startsWith('https://')) throw new Error(`auth authority 는 https:// 여야 해요: ${authority}`);

  return {
    mode: 'entra',
    authority: url,
    clientId: clientId.toLowerCase(),
    scopes,
    ...(redirectUri ? { redirectUri: redirectUrl('auth redirectUri', redirectUri) } : {}),
    ...(postLogoutRedirectUri ? { postLogoutRedirectUri: redirectUrl('auth postLogoutRedirectUri', postLogoutRedirectUri) } : {}),
  };
}

/** Replaces the commented `// auth: …` example line of config.js (or appends the key before the closing `};`) with the real, JSON-quoted object. */
export function withAuth(configSource, auth) {
  if (/^[ \t]*auth:/m.test(configSource)) throw new Error('assets/js/shared/config.js 에 auth 가 이미 켜져 있어요. 소스 파일에는 주석 예시만 두세요.');
  const body = JSON.stringify(auth, null, 2).replace(/\n/g, '\n  ');
  const line = `  auth: ${body},`;
  if (/^[ \t]*\/\/\s*auth:.*$/m.test(configSource)) return configSource.replace(/^[ \t]*\/\/\s*auth:.*$/m, () => line);
  const close = configSource.lastIndexOf('};');
  if (close < 0) throw new Error('assets/js/shared/config.js 에서 HL_CONFIG 의 끝을 찾지 못했어요.');
  return `${configSource.slice(0, close)}${line}\n${configSource.slice(close)}`;
}

export function buildSite({ out, apiBase = null, auth = null, classMode = null, designSystem = false, root = ROOT } = {}) {
  if (!out) throw new Error('out 폴더가 필요해요.');
  const authConfig = auth ? normalizeAuth(auth) : null;
  const classModeValue = typeof classMode === 'boolean' ? classMode : normalizeClassMode(classMode);
  if (authConfig && !normalizeApiBase(apiBase)) throw new Error('로그인(auth) 설정은 API 주소(apiBase)와 함께 써야 해요. API 주소가 비어 있으면 브라우저 mock 모드라서 Entra 로그인이 동작하지 않아요.');
  const dest = resolve(out);
  if (dest === root || root.startsWith(`${dest}\\`) || root.startsWith(`${dest}/`)) throw new Error('출력 폴더가 저장소 루트를 덮어쓸 수 없어요.');
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });

  const copy = (rel) => {
    const from = join(root, rel);
    if (!existsSync(from)) throw new Error(`사이트 파일이 없어요: ${rel}`);
    cpSync(from, join(dest, rel), { recursive: true, filter: (source) => !JUNK.test(source) });
  };
  SITE_FILES.forEach(copy);
  SITE_DIRS.forEach(copy);

  /* labs/: manifest + every lab folder it lists (never stray files) */
  const manifestPath = join(root, 'labs', 'index.json');
  if (!existsSync(manifestPath)) throw new Error('labs/index.json 이 없어요. npm run build-manifest 를 먼저 실행하세요.');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  mkdirSync(join(dest, 'labs'), { recursive: true });
  cpSync(manifestPath, join(dest, 'labs', 'index.json'));
  for (const lab of manifest.labs) copy(join('labs', lab.id));

  if (designSystem) {
    mkdirSync(join(dest, 'docs'), { recursive: true });
    for (const file of ['design-system.html', 'design-system.js']) copy(join('docs', file));
  }

  const configPath = join(dest, 'assets', 'js', 'shared', 'config.js');
  if (apiBase !== null) writeFileSync(configPath, withApiBase(readFileSync(configPath, 'utf8'), normalizeApiBase(apiBase)));
  if (authConfig) writeFileSync(configPath, withAuth(readFileSync(configPath, 'utf8'), authConfig));
  if (classModeValue !== null) writeFileSync(configPath, withClassMode(readFileSync(configPath, 'utf8'), classModeValue));
  writeFileSync(join(dest, '.nojekyll'), '');
  return { dest, labs: manifest.labs.map((lab) => lab.id), auth: Boolean(authConfig), classMode: classModeValue === true };
}

function main() {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const inline = args.find((arg) => arg.startsWith(`${flag}=`));
    if (inline) return inline.slice(flag.length + 1);
    const at = args.indexOf(flag);
    return at > -1 ? args[at + 1] : undefined;
  };
  const out = value('--out');
  if (!out) {
    console.error('사용법: node tools/build/build-site.mjs --out <폴더> [--api-base <https 오리진>] [--design-system] [--class-mode on|off] [--auth-authority <url> --auth-client-id <guid> --auth-scopes <범위[,범위]> [--auth-redirect-uri <url>] [--auth-post-logout-redirect-uri <url>]]');
    process.exit(2);
  }
  const apiBase = value('--api-base') ?? process.env.API_BASE_URL ?? null;
  const pick = (flag, envName) => value(flag) ?? process.env[envName] ?? '';
  const auth = {
    authority: pick('--auth-authority', 'AUTH_AUTHORITY'),
    clientId: pick('--auth-client-id', 'AUTH_CLIENT_ID'),
    scopes: pick('--auth-scopes', 'AUTH_SCOPES'),
    redirectUri: pick('--auth-redirect-uri', 'AUTH_REDIRECT_URI'),
    postLogoutRedirectUri: pick('--auth-post-logout-redirect-uri', 'AUTH_POST_LOGOUT_REDIRECT_URI'),
  };
  try {
    const classModeArg = value('--class-mode') ?? process.env.CLASS_MODE ?? '';
    const { dest, labs, auth: withLogin, classMode } = buildSite({ out, apiBase: apiBase || null, auth, classMode: classModeArg, designSystem: args.includes('--design-system') });
    console.log(`✔ 사이트 빌드 → ${dest}  (랩 ${labs.length}개: ${labs.join(', ')})`);
    console.log(apiBase ? `  API: ${normalizeApiBase(apiBase)}` : '  API: (비어 있음 — 브라우저 mock 모드)');
    console.log(withLogin ? '  로그인: Microsoft Entra (config.js 의 auth)' : '  로그인: (auth 없음 — 클래스 모드만, mock 모드면 이메일 모의 로그인)');
    console.log(`  클래스(핸즈온) 화면: ${classMode ? '켜짐 (features.classMode = true)' : '숨김 (기본, features.classMode = false) — 챌린지 전용'}`);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
