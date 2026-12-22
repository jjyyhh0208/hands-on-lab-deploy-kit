// Runs the e2e suite:  node tests/e2e/run.mjs [all|mock|real|accounts|subpath|bundle] [-- extra node --test args]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const target = process.argv[2] ?? 'all';
// accounts-real / accounts-ui-real start their own API (AUTH_MODE=dev) and only run against the real handlers.
const files = {
  all: ['manifest', 'mockrace', 'labaudit', 'overflow', 'review', 'popup', 'help', 'journey', 'lab1', 'contract', 'heartbeat', 'devreal', 'accounts-real', 'accounts-ui-real', 'accounts-player-real', 'exam-real', 'subpath', 'bundle'],
  mock: ['manifest', 'mockrace', 'labaudit', 'overflow', 'review', 'popup', 'help', 'journey', 'lab1', 'subpath', 'bundle'],
  real: ['review', 'popup', 'help', 'journey', 'lab1', 'contract', 'heartbeat', 'devreal', 'accounts-real', 'accounts-ui-real', 'accounts-player-real', 'exam-real', 'subpath'],
  accounts: ['accounts-real', 'accounts-ui-real', 'accounts-player-real', 'exam-real'],
  subpath: ['subpath'],
  bundle: ['bundle'],
};
if (!files[target]) {
  console.error(`알 수 없는 대상: ${target} (all | mock | real | accounts | subpath | bundle)`);
  process.exit(2);
}

const env = { ...process.env };
if (target === 'mock' || target === 'real') env.E2E_API = target;
const cwd = fileURLToPath(new URL('../../', import.meta.url));
const args = ['--test', '--test-concurrency=1', '--test-timeout=300000', ...files[target].map((name) => `tests/e2e/${name}.test.mjs`), ...process.argv.slice(3)];
const result = spawnSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
process.exit(result.status ?? 1);
