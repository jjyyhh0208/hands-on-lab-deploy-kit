// Visual review helper: npm run player-shots → .tmp/player-shots/<scheme>-<device>/NN-name.png
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apiCall, clickAt, hit, newContext, newPage, open, readyHotspot, startEnv, typeInto, waitDone, waitPhase, waitImg } from './helpers.mjs';

const EX = { w: 1280, h: 720 };
const out = fileURLToPath(new URL('../../.tmp/player-shots/', import.meta.url));
const env = await startEnv();
const devices = { desktop: { width: 1280, height: 860 }, mobile: { width: 390, height: 844 } };

async function run(scheme, device) {
  const dir = `${out}${scheme}-${device}/`;
  mkdirSync(dir, { recursive: true });
  const context = await newContext(env, { scheme, viewport: devices[device], pollMs: 500 });
  const page = await newPage(context);
  const shot = async (name) => {
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${dir}${name}.png` });
  };
  const sheet = async (open) => device === 'mobile' && (await page.locator('.pl-guide').getAttribute('data-sheet')) !== (open ? 'open' : 'peek') && page.locator('.pl-grab').click();

  await open(page, env, '/lab/?lab=_example');
  await readyHotspot(page);
  await shot('01-click');
  await sheet(true);
  await shot('01b-click-sheet-open');
  await sheet(false);

  await clickAt(page, 900, 200, EX);
  await clickAt(page, 700, 600, EX);
  await page.locator('.pl-hint__box:visible, .pl-peek-hint:visible').first().waitFor();
  await shot('02-miss-hint');

  await hit(page);
  await waitDone(page, 1);
  await readyHotspot(page);
  await shot('03-input');
  await page.locator('.pl [data-pl="input"]').fill('Hello Cop');
  await shot('04-typing');
  await typeInto(page, 'Hello Copilot');
  await waitDone(page, 2);
  await readyHotspot(page);
  await hit(page);
  await page.locator('.pl-busy').waitFor();
  await shot('05-wait');
  await waitDone(page, 3);
  await readyHotspot(page);
  await shot('06-share');
  await hit(page);
  await waitPhase(page, 'sectionDone');
  await shot('07-section-done');
  await page.locator('.pl-screen [data-act="continue"]').click();
  await waitDone(page, 4);
  await hit(page);
  await waitDone(page, 5);
  await waitImg(page, 'file-dialog.png');
  await readyHotspot(page);
  await shot('08-file-dialog');
  await clickAt(page, 500, 296, EX);
  await waitImg(page, 'file-dialog-selected');
  await shot('09-file-selected');
  await hit(page);
  await waitDone(page, 6);
  await hit(page);
  await waitDone(page, 7);
  await hit(page);
  await waitImg(page, 'folder-dialog-selected');
  await hit(page);
  await waitPhase(page, 'labDone');
  await shot('10-lab-done');
  await page.locator('.pl-screen [data-act="review-lab"]').click();
  await waitPhase(page, 'review');
  await shot('11-review');
  await sheet(true);
  await page.locator('.pl [data-act="outline"]').click();
  await shot('12-outline');

  const teacher = await newPage(context);
  await open(teacher, env, '/lab/');
  await teacher.locator('.hl-list').waitFor();
  const id = await apiCall(
    teacher,
    async (api) => {
      await api.admin.login('demo');
      const { class: cls } = await api.admin.createClass({ title: '11월 Copilot 교육', labId: '_example' });
      await api.admin.updateClass(cls.id, { enrollmentOpen: true });
      await api.classes.join(cls.id, '민지');
      return cls.id;
    },
    {},
  );
  await open(page, env, `/lab/?class=${id}`);
  await waitPhase(page, 'ready');
  await shot('13-class-ready');
  await apiCall(teacher, async (api, cid) => { await api.admin.updateClass(cid, { gates: { '1-1': true } }); }, id);
  await page.locator('.pl-screen [data-act="continue"]').waitFor();
  await shot('14-class-open');
  await page.locator('.pl-screen [data-act="continue"]').click();
  await hit(page);
  await waitDone(page, 1);
  await typeInto(page, 'Hello Copilot');
  await waitDone(page, 2);
  await readyHotspot(page);
  await hit(page);
  await waitDone(page, 3);
  await readyHotspot(page);
  await hit(page);
  await waitPhase(page, 'sectionDone');
  await shot('15-class-waiting');

  await open(page, env, '/lab/?lab=_broken');
  await page.locator('.pl-error').waitFor();
  await shot('16-error');
  await page.evaluate(() => sessionStorage.removeItem('hl.student.token'));
  await open(page, env, '/lab/');
  await page.locator('.hl-list .hl-row').first().waitFor();
  await shot('17-picker');

  await open(page, env, '/lab/?lab=_synthetic');
  await readyHotspot(page);
  await shot('18-portrait');
  await context.close();
}

try {
  for (const scheme of ['light', 'dark']) for (const device of ['desktop', 'mobile']) await run(scheme, device);
  console.log(`screenshots: ${out}`);
} finally {
  await env.stop();
}
