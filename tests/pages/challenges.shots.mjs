// Screenshots of the login page and the challenge hub (mock mode, fixture manifest). Usage: node tests/pages/challenges.shots.mjs <outDir>
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fastMockConfig, seedUser, signIn, skipNicknamePrompt, startE2E } from './helpers.mjs';

const out = process.argv[2] || join(process.cwd(), '.tmp', 'challenge-shots');
mkdirSync(out, { recursive: true });
const env = await startE2E();

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const shot = (page, name, fullPage = true) => page.screenshot({ path: join(out, `${name}.png`), fullPage });

try {
  for (const scheme of ['light', 'dark']) {
    for (const [sizeName, viewport] of Object.entries(SIZES)) {
      const tag = `${scheme}-${sizeName}`;

      // login (signed out)
      {
        const { page, context } = await env.newPage({ viewport, colorScheme: scheme, challenges: 8 });
        await fastMockConfig(context);
        await page.goto(`${env.base}/login/`);
        await page.locator('#email').waitFor();
        await shot(page, `login-${tag}`);
        await page.locator('#email').fill('nope');
        await page.locator('#signInBtn').click();
        await page.locator('#formError:not([hidden])').waitFor();
        await shot(page, `login-error-${tag}`);
      }

      // hub: guest + mixed states + modals
      {
        const { page, context } = await env.newPage({ viewport, colorScheme: scheme, challenges: 8 });
        await fastMockConfig(context);
        await skipNicknamePrompt(context);
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card').first().waitFor();
        await shot(page, `hub-guest-${tag}`);

        await signIn(page, 'minji.longaddress.for.layout@example.com');
        await seedUser(page, {
          email: 'minji.longaddress.for.layout@example.com',
          nickname: '닉네임이정말정말정말길어요스무자',
          completed: ['ch-first-prompt', 'ch-long-title'],
          progress: { 'ch-excel-pivot': 5, 'ch-agent-build': 2 },
        });
        await page.goto(`${env.base}/challenges/`);
        await page.locator('.hl-ch-card[data-state="completed"]').first().waitFor();
        await shot(page, `hub-mixed-${tag}`);

        await page.locator('#userBtn').click();
        await page.locator('#userMenu').waitFor({ state: 'visible' });
        await shot(page, `hub-menu-${tag}`, false);
      }
    }
  }
  console.log(`screenshots → ${out}`);
} finally {
  await env.close();
}
