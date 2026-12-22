// Final-review screenshots of the integrated journey against the REAL handlers (light + dark):
//   instructor roster with 3 live students · student in the lab · student on the waiting-for-next-section screen.
// Usage: npm run e2e-shots [-- --lab <labId>] [--out <dir>]      (default lab: _example, default dir: .tmp/e2e-shots)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startEnv } from './lib/env.mjs';
import { ROOT } from './lib/site.mjs';
import { api, flatActions, instructorLogin, joinUi, loadLabFile, missClick, openLab, playUntil, readRow, until, waitDone, waitPhase, waitRow, sleep, continueFromScreen } from './lib/ui.mjs';

const at = process.argv.indexOf('--out');
const OUT = at > -1 ? process.argv[at + 1] : join(ROOT, '.tmp', 'e2e-shots');
mkdirSync(OUT, { recursive: true });

const labAt = process.argv.indexOf('--lab');
const LAB_ID = labAt > -1 ? process.argv[labAt + 1] : '_example';
const PREFIX = LAB_ID === '_example' ? '' : `${LAB_ID}-`;
const lab = loadLabFile(LAB_ID);
const flat = flatActions(lab);
const total = flat.length;
const firstSection = lab.sections[0].id;
const secondSection = lab.sections[1].id;
const firstEnd = flat.filter((f) => f.sectionId === firstSection).at(-1).g + 1;
/* student B is parked on the first real file dialog of the lab (the most telling screen); the sample lab has none in section 1 */
const bTarget = LAB_ID === '_example' ? 2 : flat.find((f) => f.action.kind === 'filepick').g;

async function run(scheme) {
  const env = await startEnv({ mode: 'real', pollMs: 800 });
  try {
    const instructorCtx = await env.newContext({ scheme, viewport: { width: 1440, height: 900 } });
    const instructor = await env.newPage(instructorCtx, { name: 'instructor' });
    await instructorLogin(instructor, env.base, env.adminKey);
    const cls = (await api(instructor, env.base, (c, labId) => c.admin.createClass({ title: '11월 Copilot 교육', labId }), LAB_ID)).class;
    await api(instructor, env.base, (c, a) => c.admin.updateClass(a.id, { enrollmentOpen: true, gates: { [a.section]: true } }), { id: cls.id, section: firstSection });

    const names = ['민지', 'Ethan', '서연'];
    const students = [];
    for (const nick of names) {
      const ctx = await env.newContext({ scheme, viewport: { width: 1280, height: 860 } });
      const page = await env.newPage(ctx, { name: nick });
      await joinUi(page, env.base, cls.id, nick);
      await page.waitForURL(/\/lab\/\?class=/);
      await waitPhase(page, 'play');
      students.push(page);
    }
    const [a, b, c] = students;

    await playUntil(a, lab, firstEnd); // 섹션 1 완료 → 대기 화면
    await waitPhase(a, 'sectionDone');
    await playUntil(b, lab, bTarget);
    await waitDone(b, bTarget);
    if (LAB_ID === '_example') {
      for (let i = 0; i < 2; i++) await missClick(b, lab);
      await b.locator('.pl-hint__box').waitFor();
    }
    for (let i = 0; i < 5; i++) await missClick(c, lab);
    await until(async () => (await api(a, env.base, (cl) => cl.me.get())).participant.metrics.misses >= 0, { message: '서버 응답' });

    await instructor.goto(`${env.base}/admin/?class=${cls.id}`);
    await waitRow(instructor, '민지', (r) => r.status === '대기 중' && r.online);
    await waitRow(instructor, 'Ethan', (r) => r.status === '진행 중' && r.online);
    await waitRow(instructor, '서연', (r) => r.stuck && r.online);
    await sleep(900);
    await instructor.screenshot({ path: join(OUT, `${PREFIX}instructor-roster-${scheme}.png`) });
    await instructor.screenshot({ path: join(OUT, `${PREFIX}instructor-roster-${scheme}-full.png`), fullPage: true });

    await sleep(500);
    await b.screenshot({ path: join(OUT, `${PREFIX}student-in-lab-${scheme}.png`) });
    await a.screenshot({ path: join(OUT, `${PREFIX}student-waiting-gate-${scheme}.png`) });

    // 강사가 다음 섹션을 열면 대기 화면이 "열려 있어요"로 바뀌는 모습
    await api(instructor, env.base, (cl, a) => cl.admin.updateClass(a.id, { gates: { [a.section]: true } }), { id: cls.id, section: secondSection });
    await a.locator('.pl-screen [data-act="continue"]:not([disabled])').waitFor();
    await sleep(400);
    await a.screenshot({ path: join(OUT, `${PREFIX}student-gate-opened-${scheme}.png`) });
    await continueFromScreen(a);
    console.log(`✔ ${scheme}: ${total} 액션 랩, 스크린샷 → ${OUT}`);
  } finally {
    await env.close();
  }
}

for (const scheme of ['light', 'dark']) await run(scheme);
process.exit(0);
