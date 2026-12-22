import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { buildDb, exampleOnlyManifest, fixtureManifest, seedDb, startE2E } from './helpers.mjs';

let env;
before(async () => {
  env = await startE2E();
});
after(async () => env?.close());

const noErrors = (errors) => assert.deepEqual(errors, [], `콘솔/페이지 오류: ${errors.join(' | ')}`);

describe('portal', () => {
  it('shows one hero message, topic cards with chips and the three entry links; example labs are tucked away', async () => {
    const { page, errors } = await env.newPage();
    await page.goto(`${env.base}/`);
    await page.locator('.ptl-topic').first().waitFor();
    assert.equal(await page.locator('h1').count(), 1);
    assert.equal(await page.locator('#labs .ptl-topic').count(), 2);

    const card = page.locator('#labs .ptl-topic[data-lab="copilot-superapp"]');
    assert.match(await card.innerText(), /Copilot 슈퍼앱 시작하기/);
    assert.equal(await card.locator('.kit-sec').count(), 4);
    assert.match(await card.locator('.kit-sec').first().innerText(), /1\s*Copilot 열고 첫 질문하기\s*3분/);
    assert.match(await card.innerText(), /7단계 · 17번 클릭/);
    assert.match(await card.innerText(), /약 14분/);
    assert.match(await card.innerText(), /바로 시작/);
    assert.match(await card.getByRole('link', { name: '혼자 해보기' }).getAttribute('href'), /\/lab\/\?lab=copilot-superapp$/);
    assert.match(await card.getByRole('link', { name: '클래스 참여' }).getAttribute('href'), /\/join\/\?lab=copilot-superapp$/);
    assert.match(await card.getByRole('link', { name: /강사 입장/ }).getAttribute('href'), /\/admin\/\?lab=copilot-superapp$/);

    assert.equal(await page.locator('#samples').isVisible(), true);
    assert.equal(await page.locator('#samples').evaluate((d) => d.open), false);
    await page.locator('#samplesTitle').click();
    const sample = page.locator('#sampleLabs .ptl-topic');
    assert.match(await sample.innerText(), /예시/);
    noErrors(errors);
  });

  it('with only the example lab it says so instead of looking empty', async () => {
    const { page, context, errors } = await env.newPage({ fixture: false });
    await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(exampleOnlyManifest()) }));
    await page.goto(`${env.base}/`);
    await page.locator('.ptl-topic').waitFor();
    assert.equal(await page.locator('.ptl-topic').count(), 1);
    assert.match(await page.locator('#notice').innerText(), /예시 주제만 있어요/);
    assert.match(await page.locator('.ptl-topic').innerText(), /예시/);
    assert.equal(await page.locator('#samples').isHidden(), true);
    noErrors(errors);
  });

  it('has an error state with retry', async () => {
    const { page, context } = await env.newPage({ fixture: false });
    await context.route('**/labs/index.json', (route) => route.fulfill({ status: 500, body: 'nope' }));
    await page.goto(`${env.base}/`);
    await page.locator('#labs .hl-empty').waitFor();
    assert.match(await page.locator('#labs').innerText(), /주제 목록을 불러오지 못했어요/);
    await context.unroute('**/labs/index.json');
    await page.getByRole('button', { name: '다시 시도' }).click();
    await page.locator('.ptl-topic').first().waitFor();
  });

  it('has an empty state when no lab exists', async () => {
    const { page, context } = await env.newPage({ fixture: false });
    await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 1, labs: [] }) }));
    await page.goto(`${env.base}/`);
    await page.locator('#labs .hl-empty').waitFor();
    assert.match(await page.locator('#labs').innerText(), /아직 준비된 주제가 없어요/);
  });

  it('flags topics that currently have open classes', async () => {
    const { page } = await env.newPage();
    await page.goto(`${env.base}/`);
    await seedDb(page, buildDb({ classes: [{ id: 'c_a', title: '열린 반', labId: 'azure-foundry', students: [] }, { id: 'c_b', title: '또 다른 반', labId: 'azure-foundry', students: [] }] }));
    await page.reload();
    const chip = page.locator('.ptl-topic[data-lab="azure-foundry"] [data-open-chip]');
    await chip.waitFor({ state: 'visible' });
    assert.match(await chip.innerText(), /지금 열린 클래스 2개/);
    assert.equal(await page.locator('.ptl-topic[data-lab="copilot-superapp"] [data-open-chip]').isHidden(), true);
  });

  for (const scheme of ['light', 'dark']) {
    it(`390px ${scheme}: no horizontal overflow`, async () => {
      const { page, errors } = await env.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
      await page.goto(`${env.base}/`);
      await page.locator('.ptl-topic').first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      noErrors(errors);
    });
  }

  it('makes challenges the first way in (hero + entry cards) and keeps class join and instructor entries', async () => {
    const { page, errors } = await env.newPage();
    await page.goto(`${env.base}/`);
    await page.locator('.ptl-entry').first().waitFor();
    assert.equal(await page.locator('h1').count(), 1);
    assert.match(await page.locator('#startChallenges').getAttribute('href'), /^challenges\/$/);
    assert.match(await page.locator('#startChallenges').innerText(), /챌린지 시작하기/);
    assert.deepEqual(await page.locator('.ptl-entry').evaluateAll((els) => els.map((e) => e.dataset.entry)), ['challenges', 'join', 'admin']);
    assert.match(await page.locator('.ptl-entry[data-entry="challenges"]').getAttribute('href'), /^challenges\/$/);
    assert.match(await page.locator('.ptl-entry[data-entry="join"]').getAttribute('href'), /^join\/$/);
    assert.match(await page.locator('.ptl-entry[data-entry="admin"]').getAttribute('href'), /^admin\/$/);
    await page.locator('#challengeCount').waitFor({ state: 'visible' });
    assert.match(await page.locator('#challengeCount').innerText(), /지금 3개 열려 있어요/);
    assert.match(await page.locator('#howChallenge .ptl-step').first().innerText(), /개인 메일, 회사 메일 모두 사용할 수 있어요/, 'the how-it-works step says any email works');
    noErrors(errors);
  });

  it('never lists challenges as class/solo topics, in the portal or in the shared class lab map (join, admin)', async () => {
    const { page } = await env.newPage({ challenges: 5 });
    await page.goto(`${env.base}/`);
    await page.locator('.ptl-topic').first().waitFor();
    const topics = await page.locator('.ptl-topic').evaluateAll((els) => els.map((e) => e.dataset.lab));
    assert.deepEqual(topics.filter((id) => id.startsWith('ch-')), []);
    assert.equal(topics.length, 3); // 2 labs + the example (tucked away)
    const ids = await page.evaluate(async () => [...(await (await import('/portal/kit.js')).loadLabMap()).keys()]);
    assert.deepEqual(ids.filter((id) => id.startsWith('ch-')), []);
    const withChallenges = await page.evaluate(async () => [...(await (await import('/portal/kit.js')).loadLabMap({ includeChallenges: true })).keys()].filter((id) => id.startsWith('ch-')).length);
    assert.equal(withChallenges, 5);
    assert.match(await page.locator('#challengeCount').innerText(), /지금 5개 열려 있어요/);
  });

  it('with only challenges published there are no class topics yet, and the challenge entry still works', async () => {
    const { page, context } = await env.newPage({ fixture: false });
    await context.route('**/labs/index.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ schemaVersion: 1, labs: fixtureManifest().labs.filter((lab) => lab.kind === 'challenge') }) }));
    await page.goto(`${env.base}/`);
    await page.locator('#labs .hl-empty').waitFor();
    assert.match(await page.locator('#labs').innerText(), /아직 준비된 주제가 없어요/);
    assert.match(await page.locator('#challengeCount').innerText(), /3개/);
    assert.match(await page.locator('.ptl-entry[data-entry="challenges"]').getAttribute('href'), /challenges\/$/);
  });

  for (const scheme of ['light', 'dark']) {
    it(`${scheme}: nothing leaves its card at 1920/1440/1024/820/390/360px (topic cards and entry cards)`, async () => {
      const { page, errors } = await env.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
      await page.goto(`${env.base}/`);
      await page.locator('.ptl-topic').first().waitFor();
      await page.locator('#challengeCount').waitFor({ state: 'visible' });
      for (const width of [1920, 1440, 1024, 820, 390, 360]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(60);
        const problems = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const out = [];
          if (document.documentElement.scrollWidth > vw) out.push(`page scrolls horizontally (${document.documentElement.scrollWidth} > ${vw})`);
          for (const box of document.querySelectorAll('.ptl-topic, .ptl-entry, .hl-hero, .hl-topbar__inner')) {
            const r = box.getBoundingClientRect();
            if (r.right > vw + 0.5) out.push(`${box.className} leaves the viewport`);
            for (const child of box.querySelectorAll('*')) {
              const c = child.getBoundingClientRect();
              if ((!c.width && !c.height) || child.closest('svg') || child.closest('.ptl-hero__art') || child.closest('.hl-hero') && !box.matches('.hl-hero')) continue;
              if (c.right > r.right + 0.5 || c.left < r.left - 0.5) out.push(`${box.className} > ${child.tagName}.${child.className} sticks out`);
            }
          }
          return out;
        });
        assert.deepEqual(problems, [], `${scheme} @${width}`);
      }
      noErrors(errors);
    });
  }
});
