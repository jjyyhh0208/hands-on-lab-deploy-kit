// 클래스 모드 API 수준 회귀(라이브) — 화면(UI) 없이 서버만으로. 사이트가 클래스 화면을 숨겨도(features.classMode=false) 서버의 클래스 기능은 그대로 살아 있는지 확인해요.
//   LIVE_ADMIN_KEY=<강사 키> node tests/live/class-api.mjs https://<사이트>
// 강사 키는 환경 변수로만 받아요(명령줄/파일/로그에 남기지 않음). 로그인은 1번만 써요(IP 당 1분 5회 제한).
// 임시 클래스(제목 "live-api <시각>")를 만들고, 끝나면 참가자를 모두 삭제하고 보관(archive)해요. 다른 클래스(진행 중인 실제 수업)는 읽기만 하고 바꾸지 않아요.
import { flatActions } from '../e2e/lib/ui.mjs';

const BASE = (process.argv.slice(2).find((a) => /^https:\/\//.test(a)) ?? '').replace(/\/+$/, '');
const KEY = process.env.LIVE_ADMIN_KEY;
if (!BASE || !KEY) {
  console.error('사용법: LIVE_ADMIN_KEY=<강사 키> node tests/live/class-api.mjs https://<사이트>');
  process.exit(2);
}

const problems = [];
let total = 0;
const check = (ok, message) => {
  total++;
  if (!ok) problems.push(message);
  console.log(`${ok ? '✔' : '✖'} ${message}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const configSource = await (await fetch(`${BASE}/assets/js/shared/config.js`)).text();
const API = /apiBase:\s*'(https:\/\/[^']+)'/.exec(configSource)?.[1];
if (!API) throw new Error('config.js 에서 apiBase 를 찾지 못했어요');
const LAB_ID = 'copilot-superapp';
const lab = await (await fetch(`${BASE}/labs/${LAB_ID}/lab.json`)).json();
const flat = flatActions(lab);
const sections = lab.sections.map((s) => s.id);

async function call(path, { method = 'GET', bearer, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, json, headers: res.headers };
}
const tag = new Date().toISOString().slice(5, 16).replace(/[-:T]/g, '');
const TITLE = `live-api ${tag}`;
const stage = (name) => console.log(`\n── ${name}`);

stage('1. 강사 로그인 · 진행 중인 실제 수업(읽기만) 기록');
const login = await call('/api/admin/login', { method: 'POST', body: { key: KEY } });
check(login.status === 200 && Boolean(login.json?.token), `강사 키 로그인 → ${login.status}`);
const admin = login.json.token;
const before = (await call('/api/admin/classes', { bearer: admin })).json?.classes ?? [];
const realBefore = before.filter((c) => !/^live-/.test(c.title)).map((c) => `${c.id}:${c.participantCount}:${c.enrollmentOpen}`);
console.log(`   진행 중(보관 안 된) 클래스 ${before.length}개 — 실제 수업 ${realBefore.length}개`);

let classId = null;
const students = {};
try {
  stage('2. 클래스 생성 → 참여 열기 → 수강생 3명 참여 (중복 닉네임 409)');
  const created = await call('/api/admin/classes', { method: 'POST', bearer: admin, body: { title: TITLE, labId: LAB_ID } });
  classId = created.json?.class?.id ?? created.json?.id;
  check(created.status === 201 || created.status === 200, `클래스 생성 → ${created.status} ${classId}`);
  const opened = await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { enrollmentOpen: true } });
  check(opened.status === 200 && (opened.json?.class?.enrollmentOpen ?? opened.json?.enrollmentOpen) === true, `참여 열기 → ${opened.status}`);
  const listed = await call('/api/classes/open');
  check(listed.json?.classes?.some((c) => c.id === classId), '공개 목록(로그인 없이)에 보여요');
  for (const name of ['완주', '일부', '손']) {
    const joined = await call(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: `${name}${tag}` } });
    students[name] = { token: joined.json?.token, id: joined.json?.participant?.id };
    check(joined.status === 200 || joined.status === 201, `수강생 "${name}" 참여 → ${joined.status}`);
  }
  const dup = await call(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: `완주${tag}` } });
  check(dup.status === 409 && dup.json?.code === 'nickname_taken', `중복 닉네임 → ${dup.status} ${dup.json?.code}`);
  const me0 = await call('/api/me', { bearer: students['완주'].token });
  check(me0.json?.participant?.status === 'waiting_gate' && me0.json?.participant?.progress?.totalActions === flat.length, `게이트가 닫혀 있으면 waiting_gate, 총 액션 ${me0.json?.participant?.progress?.totalActions}`);

  const play = (who, g, event = 'action') => call('/api/me/progress', { method: 'POST', bearer: students[who].token, body: { sectionId: flat[g].sectionId, stepId: flat[g].stepId, actionIndex: flat[g].ai, event } });

  stage('3. 게이트 · 손들기 · 건너뛰기 방지');
  const closedPlay = await play('완주', 0);
  check(closedPlay.status === 403 && closedPlay.json?.code === 'gate_closed', `게이트가 닫혀 있으면 진행 403 gate_closed (${closedPlay.status} ${closedPlay.json?.code})`);
  const raise = await call('/api/me/help', { method: 'POST', bearer: students['손'].token, body: { raised: true } });
  check(raise.status === 200 && raise.json?.help?.raised === true && raise.json.help.count === 1, `대기 중에도 손들기 → ${raise.status} count ${raise.json?.help?.count}`);
  const fast = await call('/api/me/help', { method: 'POST', bearer: students['손'].token, body: { raised: false } });
  check(fast.status === 429 && fast.json?.code === 'rate_limited' && fast.json?.retryAfterSec >= 1, `3초 안에 다시 바꾸면 429 (${fast.status} retryAfterSec=${fast.json?.retryAfterSec}), 상태 유지`);
  const roster1 = (await call(`/api/admin/classes/${classId}`, { bearer: admin })).json;
  check((roster1.class?.helpCount ?? 0) === 1 && roster1.roster?.find((p) => p.id === students['손'].id)?.help?.raised === true, `강사 상세: 손 든 학생 1명 (helpCount ${roster1.class?.helpCount})`);
  const resolved = await call(`/api/admin/classes/${classId}/participants/${students['손'].id}/help/resolve`, { method: 'POST', bearer: admin });
  check(resolved.status === 200 && resolved.json?.participant?.help?.raised === false, `강사 해결 → ${resolved.status}`);

  const gate = (id, on) => call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { gates: { [id]: on } } });
  check((await gate(sections[0], true)).status === 200, `게이트 ${sections[0]} 열기`);
  const missed = await play('완주', 0, 'miss');
  check(missed.status === 200, `오답(miss) 기록 → ${missed.status}`);
  const skip = await play('완주', 3);
  check(skip.status === 409 && skip.json?.code === 'cursor_mismatch', `건너뛰기 → ${skip.status} ${skip.json?.code}`);

  stage('4. 수강생 "완주": 전 구간 76액션 (게이트 3개를 순서대로 열기)');
  const bad = [];
  for (let g = 0; g < flat.length; g++) {
    if (g > 0 && flat[g].sectionId !== flat[g - 1].sectionId) {
      const open = await gate(flat[g].sectionId, true);
      if (open.status !== 200) bad.push(`게이트 ${flat[g].sectionId} → ${open.status}`);
    }
    const res = await play('완주', g);
    if (res.status !== 200) {
      bad.push(`#${g} ${flat[g].stepId}/${flat[g].ai} → ${res.status} ${res.json?.code ?? ''}`);
      break;
    }
  }
  check(bad.length === 0, `${flat.length}개 액션을 순서대로 전부 통과${bad.length ? ` — ${bad.join(', ')}` : ''}`);
  const done = (await call('/api/me', { bearer: students['완주'].token })).json?.participant;
  check(done?.status === 'finished' && done.progress.doneActions === flat.length && done.metrics.misses === 1 && done.cursor === null, `서버: finished ${done?.progress?.doneActions}/${flat.length}, 오답 ${done?.metrics?.misses}, 완료 섹션 ${done?.metrics?.completedSections?.join(',')}`);
  const sc = await call('/api/me/progress', { method: 'POST', bearer: students['완주'].token, body: { sectionId: sections[0], event: 'sectionComplete' } });
  check(sc.status === 200, `이미 끝난 섹션의 sectionComplete 는 멱등 200 (${sc.status})`);
  const extra = await play('완주', 0);
  check(extra.status === 409, `다 끝낸 뒤 더 보내면 409 (${extra.status})`);

  stage('5. 수강생 "일부": 6개 + 힌트 · 강사 명단 · 되돌리기');
  for (let g = 0; g < 6; g++) await play('일부', g);
  const hint = await play('일부', 6, 'hint');
  check(hint.status === 200, `힌트(hint) 기록 → ${hint.status}`);
  const detail = (await call(`/api/admin/classes/${classId}`, { bearer: admin })).json;
  const rowDone = detail.roster?.find((p) => p.id === students['완주'].id);
  const rowPart = detail.roster?.find((p) => p.id === students['일부'].id);
  check(rowDone?.status === 'finished' && rowPart?.progress?.doneActions === 6 && rowPart?.metrics?.hints === 1, `강사 명단: 완주 finished, 일부 6/${flat.length} 힌트 1`);
  const restart = await call('/api/me/restart', { method: 'POST', bearer: students['일부'].token });
  check(restart.status === 200 && restart.json?.participant?.progress?.doneActions === 0, `다시 시작 → 0 (${restart.status})`);

  stage('6. 권한 경계');
  const asStudentAdmin = await call('/api/admin/classes', { bearer: students['완주'].token });
  check([401, 403].includes(asStudentAdmin.status), `수강생 토큰으로 강사 API → ${asStudentAdmin.status}`);
  const asAdminStudent = await call('/api/me', { bearer: admin });
  check([401, 403].includes(asAdminStudent.status), `강사 토큰으로 수강생 API → ${asAdminStudent.status}`);
  check((await call('/api/me')).status === 401, '토큰 없이 /api/me → 401');
  const forged = await call('/api/me', { bearer: `${students['완주'].token.slice(0, -3)}abc` });
  check(forged.status === 401, `변조 토큰 → ${forged.status}`);

  stage('7. 참여 닫힘 · 종료(archive)');
  await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { enrollmentOpen: false } });
  const late = await call(`/api/classes/${classId}/join`, { method: 'POST', body: { nickname: `늦은${tag}` } });
  check(late.status === 403 && late.json?.code === 'enrollment_closed', `참여 닫힘 후 새 참여 → ${late.status} ${late.json?.code}`);
  const stillOk = await call('/api/me', { bearer: students['일부'].token });
  check(stillOk.status === 200, `이미 들어온 수강생은 계속 200 (${stillOk.status})`);
  const archived = await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { archived: true } });
  check(archived.status === 200, `클래스 보관 → ${archived.status}`);
  const afterProgress = await play('일부', 0);
  const afterHelp = await call('/api/me/help', { method: 'POST', bearer: students['일부'].token, body: { raised: true } });
  check(afterProgress.status === 403 && afterProgress.json?.code === 'class_archived' && afterHelp.status === 403 && afterHelp.json?.code === 'class_archived', `보관된 클래스: 진행 ${afterProgress.status} · 손들기 ${afterHelp.status} class_archived`);
  const meArchived = await call('/api/me', { bearer: students['일부'].token });
  check(meArchived.status === 200 && meArchived.json?.class?.archived === true, '/api/me 는 보관 뒤에도 200 (class.archived true)');
} finally {
  stage('8. 정리');
  if (classId) {
    const detail = (await call(`/api/admin/classes/${classId}`, { bearer: admin })).json;
    for (const p of detail?.roster ?? []) await call(`/api/admin/classes/${classId}/participants/${p.id}`, { method: 'DELETE', bearer: admin });
    await call(`/api/admin/classes/${classId}`, { method: 'PATCH', bearer: admin, body: { archived: true } });
    const gone = students['완주']?.token ? await call('/api/me', { bearer: students['완주'].token }) : { status: 401 };
    check(gone.status === 401, `삭제된 참가자 토큰 → ${gone.status}`);
  }
  const after = (await call('/api/admin/classes', { bearer: admin })).json?.classes ?? [];
  const realAfter = after.filter((c) => !/^live-/.test(c.title)).map((c) => `${c.id}:${c.participantCount}:${c.enrollmentOpen}`);
  check(JSON.stringify(realBefore) === JSON.stringify(realAfter), `진행 중인 실제 수업은 그대로 (${realAfter.join(', ') || '없음'})`);
  check(after.filter((c) => /^live-/.test(c.title)).length === 0, '보관 안 된 테스트 클래스 0개');
}
console.log(`\n${problems.length ? `실패 ${problems.length}건` : '모두 통과'} — 통과 ${total - problems.length}/${total}`);
if (problems.length) console.log(problems.map((p) => ` - ${p}`).join('\n'));
process.exit(problems.length ? 1 : 0);
