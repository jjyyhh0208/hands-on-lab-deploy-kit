import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withClassMode } from '../../../tools/build/build-site.mjs';

export const ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
export const FIXTURE_LABS = join(ROOT, 'tests', 'fixtures', 'labs');
export const FIXTURE_LAB_IDS = ['e2e-multi', 'e2e-intro'];
/** Contract fixtures (scrollable captures, a challenge): kept apart so suites that walk every merged lab are unaffected — opt in with { ext: true }. */
export const FIXTURE_LABS_EXT = join(ROOT, 'tests', 'fixtures', 'labs-ext');
export const FIXTURE_EXT_IDS = ['ch-ok', 'e2e-scroll'];

/** Directory that holds <labId>/lab.json: the published labs, or one of the fixture folders. */
export const labsDirOf = (labId) => (FIXTURE_LAB_IDS.includes(labId) ? FIXTURE_LABS : FIXTURE_EXT_IDS.includes(labId) ? FIXTURE_LABS_EXT : join(ROOT, 'labs'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

/** labs/index.json of the site + the synthetic fixture labs (kept out of /labs so they are never published). `ext` adds the labs-ext fixtures (ch-ok, e2e-scroll). */
export function mergedManifest(siteRoot = ROOT, { ext = false } = {}) {
  const site = JSON.parse(readFileSync(join(siteRoot, 'labs', 'index.json'), 'utf8'));
  const sources = [FIXTURE_LABS, ...(ext ? [FIXTURE_LABS_EXT] : [])];
  const fixtures = sources.flatMap((dir) => JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')).labs);
  return { schemaVersion: site.schemaVersion, labs: [...site.labs, ...fixtures.filter((lab) => !site.labs.some((l) => l.id === lab.id))] };
}

/**
 * Static server for tests. `prefix` mounts the site under a sub-path (like a GitHub project page, /<repo>/);
 * requests outside the prefix 404 and are recorded in `misses`, which exposes any absolute "/assets/..." URL.
 * With `fixtures`, /labs/index.json is the merged manifest and /labs/e2e-multi/** comes from tests/fixtures (`ext: true`: also labs-ext's ch-ok, e2e-scroll).
 * `classMode` (default on for the repository's own files): written into the served config.js so the class/solo screens these suites audit are visible;
 * the shipped default is off, and a built site (root ≠ ROOT) carries its own value.
 */
export async function startSite({ root = ROOT, prefix = '', fixtures = true, ext = false, port = 0, classMode = true } = {}) {
  const mount = prefix ? `/${prefix.replace(/^\/+|\/+$/g, '')}` : '';
  const misses = [];
  const requests = [];

  const send = (res, status, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push(url.pathname);
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'bad request');
    }
    if (mount && path !== mount && !path.startsWith(`${mount}/`)) {
      misses.push(url.pathname);
      return send(res, 404, 'Not found (outside the mounted sub-path)');
    }
    if (mount && path === mount) {
      res.writeHead(301, { Location: `${mount}/` });
      return res.end();
    }
    const rel = normalize(path.slice(mount.length)).replace(/^([/\\])+/, '');

    if (fixtures && rel.replaceAll('\\', '/') === 'labs/index.json') {
      return send(res, 200, JSON.stringify(mergedManifest(root, { ext })), MIME['.json']);
    }
    if (root === ROOT && typeof classMode === 'boolean' && rel.replaceAll('\\', '/') === 'assets/js/shared/config.js') {
      return send(res, 200, withClassMode(readFileSync(join(root, rel), 'utf8'), classMode), MIME['.js']);
    }
    let base = root;
    let sub = rel;
    const relUnix = rel.replaceAll('\\', '/');
    const fixtureMatch = fixtures && FIXTURE_LAB_IDS.find((id) => relUnix.startsWith(`labs/${id}/`));
    const extMatch = fixtures && ext && FIXTURE_EXT_IDS.find((id) => relUnix.startsWith(`labs/${id}/`));
    if (fixtureMatch || extMatch) {
      base = fixtureMatch ? FIXTURE_LABS : FIXTURE_LABS_EXT;
      sub = rel.slice('labs/'.length);
    }

    let file = resolve(base, sub);
    if (!(file === base || file.startsWith(base + sep)) || /(^|[/\\])(node_modules|\.git|\.env)/.test(sub)) return send(res, 403, 'Forbidden');
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      misses.push(url.pathname);
      return send(res, 404, 'Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  });

  await new Promise((done) => server.listen(port, done));
  const origin = `http://localhost:${server.address().port}`;
  return {
    origin,
    base: `${origin}${mount}`,
    misses,
    requests,
    close: () => {
      server.closeAllConnections?.();
      server.close();
    },
  };
}
