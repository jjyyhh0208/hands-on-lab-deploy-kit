// Usage: npm run validate [-- <labId> ...]
import { listLabDirs, countLab, validateLab } from './lib.mjs';

const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const dirs = requested.length ? requested : listLabDirs();
let failed = false;

if (!dirs.length) {
  console.error('labs/*/lab.json 을 찾지 못했어요.');
  process.exit(1);
}

for (const dir of dirs) {
  const { lab, errors, warnings } = validateLab(dir);
  if (errors.length) {
    failed = true;
    console.error(`✖ labs/${dir}`);
    for (const e of errors) console.error(`   - ${e}`);
  } else {
    const n = countLab(lab);
    console.log(`✔ labs/${dir}  (섹션 ${n.sections} · 스텝 ${n.steps} · 액션 ${n.actions})`);
  }
  for (const w of warnings) console.warn(`   ! ${w}`);
}

process.exit(failed ? 1 : 0);
