// Screenshots of the challenge hub and the instructor challenge page with the REAL labs/index.json (mock API), to compare the list before/after the category sections.
// Usage: node tests/pages/challenge-categories.shots.mjs <outDir> [tag]   → <outDir>/<tag>/<scene>-<width>-<scheme>.png (tag defaults to "after")
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/build/lib.mjs';
import { fastMockConfig, seedUser, signIn, skipNicknamePrompt, startE2E } from './helpers.mjs';
import { openChallengeAdmin } from './admin-challenges.helpers.mjs';

const out = join(process.argv[2] || join(process.cwd(), '.tmp', 'category-shots'), process.argv[3] || 'after');
mkdirSync(out, { recursive: true });

const WIDTHS = (process.env.HL_SHOT_WIDTHS || '1920,1440,1280,1024').split(',').map(Number);
const SCHEMES = (process.env.HL_SHOT_SCHEMES || 'light,dark').split(',');
const SCENES = (process.env.HL_SHOT_SCENES || 'hub-guest,hub-user,hub-folded,admin').split(',');
const manifest = JSON.parse(readFileSync(join(ROOT, 'labs', 'index.json'), 'utf8'));
const env = await startE2E({ classMode: false });
const settle = (page, ms = 800) => page.waitForTimeout(ms);
const file = (scene, width, scheme) => join(out, `${scene}-${width}-${scheme}.png`);

try {
  for (const scheme of SCHEMES) {
    for (const width of WIDTHS) {
      const viewport = { width, height: 900 };

      // hub, signed out: the list as everybody sees it first
      if (SCENES.includes('hub-guest')) {
        const { page, context } = await env.newPage({ viewport, colorScheme: scheme, fixture: false });
        await fastMockConfig(context);
        await skipNicknamePrompt(context);
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card').first().waitFor();
        await settle(page);
        await page.screenshot({ path: file('hub-guest', width, scheme), fullPage: true });
      }

      // hub, signed in with a mix of finished / running challenges
      if (SCENES.includes('hub-user')) {
        const { page, context } = await env.newPage({ viewport, colorScheme: scheme, fixture: false });
        await fastMockConfig(context);
        await skipNicknamePrompt(context);
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card').first().waitFor();
        await signIn(page, 'minji@example.com');
        await seedUser(page, {
          email: 'minji@example.com',
          nickname: '민지',
          completed: ['ch-workspace-doc', 'ch-automation-daily', 'ch-code-managed-app', 'ch-copilot-studio-agent', 'ch-copilot-quiz-surfer'],
          progress: { 'ch-cowork-name-contest': 9, 'ch-agent-builder-onboarding': 4 },
          best: { 'ch-copilot-quiz-whack': 6 },
        });
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
        await settle(page);
        await page.screenshot({ path: file('hub-user', width, scheme), fullPage: true });
      }

      // hub with every section folded (what the "모두 접기" switch gives)
      if (SCENES.includes('hub-folded') && width >= 1024) {
        const { page, context } = await env.newPage({ viewport, colorScheme: scheme, fixture: false });
        await fastMockConfig(context);
        await skipNicknamePrompt(context);
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card').first().waitFor();
        await signIn(page, 'minji@example.com');
        await seedUser(page, {
          email: 'minji@example.com',
          nickname: '민지',
          completed: ['ch-workspace-doc', 'ch-automation-daily', 'ch-code-managed-app', 'ch-copilot-studio-agent', 'ch-copilot-quiz-surfer'],
          progress: { 'ch-cowork-name-contest': 9, 'ch-agent-builder-onboarding': 4 },
          best: { 'ch-copilot-quiz-whack': 6 },
        });
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
        await page.locator('.hl-ch-jump__all').click();
        await settle(page);
        await page.screenshot({ path: file('hub-folded', width, scheme), fullPage: true });
      }

      // instructor page with demo data
      if (SCENES.includes('admin')) {
        const { page } = await openChallengeAdmin(env, { manifest, mode: null, viewport, colorScheme: scheme });
        await page.evaluate(async () => (await (await import('/assets/js/shared/api-client.js')).api.devtools()).seedChallengeDemo());
        await page.goto(`${env.base}/admin/?mode=challenge`);
        await page.locator('.adm-ch-card').first().waitFor();
        await settle(page, 1000);
        await page.screenshot({ path: file('admin', width, scheme), fullPage: true });
      }
      console.log('done', width, scheme);
    }
  }
} finally {
  await env.close();
}
console.log('screenshots →', out);
