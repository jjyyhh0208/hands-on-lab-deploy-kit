// Live smoke test against a running API (func start, npm run dev:local, or a deployed Function App).
//   LAB_ADMIN_KEY=<key> node scripts/live-smoke.mjs [baseUrl] [labId]
// Creates one class, walks a student through the whole lab, then archives the class (it stays in the archived list).
const base = (process.argv[2] ?? process.env.API_BASE ?? 'http://localhost:7071').replace(/\/$/, '');
const adminKey = process.env.LAB_ADMIN_KEY;
if (!adminKey) {
  console.error('LAB_ADMIN_KEY 환경 변수를 설정하세요 (명령줄 인자로 키를 넘기지 마세요).');
  process.exit(2);
}

const failures = [];
const check = (name, ok, extra) => {
  if (!ok) failures.push(extra === undefined ? name : `${name} → ${JSON.stringify(extra)}`);
};

async function call(method, path, { token, body, query } = {}) {
  const url = new URL(path, `${base}/`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const health = await call('GET', '/api/health');
check('health ok', health.status === 200 && health.body?.status === 'ok', health);

const wrong = await call('POST', '/api/admin/login', { body: { key: 'definitely-not-the-key' } });
check('wrong key → 401 invalid_key', wrong.status === 401 && wrong.body?.code === 'invalid_key', wrong);
check('admin route needs token', (await call('GET', '/api/admin/classes')).status === 401);

const login = await call('POST', '/api/admin/login', { body: { key: adminKey } });
check('login', login.status === 200 && !!login.body?.token, { status: login.status, code: login.body?.code });
const admin = login.body?.token;
if (!admin) finish();

const labId = process.argv[3] ?? process.env.LAB_ID ?? '_example';

const created = await call('POST', '/api/admin/classes', { token: admin, body: { title: `live-smoke ${new Date().toISOString().slice(0, 19)}`, labId } });
check('create class', created.status === 201, { status: created.status, code: created.body?.code });
const cls = created.body?.class;
if (!cls) finish();
check('defaults closed', cls.enrollmentOpen === false && Object.values(cls.gates).every((g) => g === false));

const nick = `smoke-${Math.random().toString(36).slice(2, 7)}`;
check('join refused while closed', (await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: nick } })).body?.code === 'enrollment_closed');
await call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { enrollmentOpen: true } });
check('listed as open', (await call('GET', '/api/classes/open')).body?.classes?.some((c) => c.id === cls.id));

const joined = await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: nick } });
check('join', joined.status === 201 && joined.body?.participant?.status === 'waiting_gate', { status: joined.status, code: joined.body?.code });
check('duplicate nickname', (await call('POST', `/api/classes/${cls.id}/join`, { body: { nickname: nick.toUpperCase() } })).body?.code === 'nickname_taken');
const student = joined.body?.token;
if (!student) finish();

const raised = await call('POST', '/api/me/help', { token: student, body: { raised: true } });
check('raise hand (even while gates are closed)', raised.status === 200 && raised.body?.help?.raised === true && raised.body.help.count === 1, raised);
check('raise is idempotent', (await call('POST', '/api/me/help', { token: student, body: { raised: true } })).body?.help?.count === 1);
const withHand = await call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
check('roster shows the raised hand', withHand.body?.roster?.[0]?.help?.raised === true && withHand.body.class?.helpCount === 1, withHand.body?.class?.helpCount);
const resolved = await call('POST', `/api/admin/classes/${cls.id}/participants/${joined.body.participant.id}/help/resolve`, { token: admin });
check('instructor resolves the hand', resolved.status === 200 && resolved.body?.participant?.help?.raised === false && !!resolved.body.participant.help.lastResolvedAt, resolved);
check('student sees the resolution', (await call('GET', '/api/me', { token: student })).body?.participant?.help?.lastResolvedAt !== undefined);

const gates = Object.fromEntries(cls.sections.map((s) => [s.id, true]));
const first = (await call('GET', '/api/me', { token: student })).body;
check('gate closed → waiting_gate', first?.participant?.status === 'waiting_gate');
const blocked = await call('POST', '/api/me/progress', { token: student, body: { ...first.participant.cursor, event: 'action' } });
check('closed gate → 403', blocked.status === 403 && blocked.body?.code === 'gate_closed', blocked);
await call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { gates } });

let snap = (await call('GET', '/api/me', { token: student })).body;
const skip = { ...snap.participant.cursor, actionIndex: snap.participant.cursor.actionIndex + 7 };
const skipped = await call('POST', '/api/me/progress', { token: student, body: { ...skip, event: 'action' } });
check('skip → 409 cursor_mismatch', skipped.status === 409 && skipped.body?.code === 'cursor_mismatch', skipped);

let guard = 0;
while (snap.participant.cursor && guard++ < 1000) {
  const res = await call('POST', '/api/me/progress', { token: student, body: { ...snap.participant.cursor, event: 'action' } });
  if (res.status !== 200) {
    check('progress step', false, { status: res.status, code: res.body?.code });
    break;
  }
  snap = res.body;
}
check('finished', snap.participant.status === 'finished' && snap.participant.progress.percent === 100, snap.participant.status);

const detail = await call('GET', `/api/admin/classes/${cls.id}`, { token: admin });
check('roster shows the student', detail.body?.roster?.length === 1 && detail.body.class.statusCounts.finished === 1);

await call('PATCH', `/api/admin/classes/${cls.id}`, { token: admin, body: { archived: true } });
check('archived blocks progress', (await call('POST', '/api/me/restart', { token: student })).body?.code === 'class_archived');

function finish() {
  if (failures.length) {
    console.error(`✖ live smoke: ${failures.length}건 실패 (${base})`);
    for (const f of failures) console.error(`   - ${f}`);
    process.exit(1);
  }
  console.log(`✔ live smoke 통과 (${base}, lab=${labId})`);
}
finish();
