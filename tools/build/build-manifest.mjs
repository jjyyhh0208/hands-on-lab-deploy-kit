// Generates labs/index.json from labs/*/lab.json.  Usage: npm run build-manifest [-- --check]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { LABS_DIR, listLabDirs, validateLab } from './lib.mjs';

const check = process.argv.includes('--check');
const OUT = join(LABS_DIR, 'index.json');

const entries = [];
let failed = false;

for (const dir of listLabDirs()) {
  const { lab, errors } = validateLab(dir);
  if (errors.length) {
    failed = true;
    console.error(`✖ labs/${dir} 검증 실패 — npm run validate 로 자세히 확인하세요.`);
    continue;
  }
  const sections = lab.sections.map((s) => ({
    id: s.id,
    title: s.title,
    summary: s.summary,
    estMinutes: s.estMinutes,
    stepCount: s.steps.length,
    actionCount: s.steps.reduce((n, step) => n + step.actions.length, 0),
    steps: s.steps.map((step) => ({ id: step.id, title: step.title, actions: step.actions.length })),
  }));
  const firstImg = lab.sections[0].steps[0].actions[0].img;
  const isChallenge = lab.kind === 'challenge';
  /* Additive fields appear only when the lab declares them, so existing labs keep a byte-identical manifest entry.
     `kind` is omitted for the default 'lab'; readers use `entry.kind ?? 'lab'`. */
  const extra = {
    ...(isChallenge ? { kind: 'challenge', points: lab.points, estMinutes: lab.estMinutes ?? lab.sections[0].estMinutes } : {}),
    ...(lab.order !== undefined ? { order: lab.order } : {}),
    ...(lab.category ? { category: lab.category } : {}),
    ...(lab.tags?.length ? { tags: lab.tags } : {}),
    ...(lab.summary ? { summary: lab.summary } : {}),
    ...(lab.game ? { game: lab.game } : {}),
  };
  entries.push({
    id: lab.id,
    title: lab.title,
    subtitle: lab.subtitle,
    version: lab.version,
    capturedAt: lab.capturedAt,
    status: lab.status ?? 'published',
    ...extra,
    path: `labs/${lab.id}/lab.json`,
    thumbnail: `labs/${lab.id}/${lab.thumbnail ?? firstImg}`,
    viewport: lab.viewport,
    totals: {
      sections: sections.length,
      steps: sections.reduce((n, s) => n + s.stepCount, 0),
      actions: sections.reduce((n, s) => n + s.actionCount, 0),
      estMinutes: sections.reduce((n, s) => n + s.estMinutes, 0),
    },
    sections,
  });
}

if (failed) process.exit(1);

const rank = (l) => (l.status === 'example' ? 1 : 0);
entries.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
const output = `${JSON.stringify({ schemaVersion: 1, labs: entries }, null, 2)}\n`;

if (check) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (current !== output) {
    console.error('labs/index.json 이 최신이 아니에요. npm run build-manifest 를 실행하세요.');
    process.exit(1);
  }
  console.log(`✔ labs/index.json 최신 (랩 ${entries.length}개)`);
} else {
  writeFileSync(OUT, output);
  console.log(`✔ labs/index.json 생성 (랩 ${entries.length}개)`);
}
