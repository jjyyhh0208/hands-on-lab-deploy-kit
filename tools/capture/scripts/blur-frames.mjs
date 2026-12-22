// 저장된 캡처 프레임(raw)의 일부 영역을 이미지에서 blur 해요. cross-origin iframe(웹 Excel 등) 안의 계정 표시처럼 DOM 으로 가릴 수 없는 곳용 — rec.blurSaved 와 같은 효과예요.
//   node scripts/blur-frames.mjs <lab> <from>..<to> <x,y,w,h> [섹션=1-1]
//   예) node scripts/blur-frames.mjs ch-copilot-cowork-rfp 8..28 1552,4,48,40
// 프레임 번호는 out/<lab>/raw/<섹션>/<섹션>-NNN.png 의 NNN 이에요. finalize 전에 실행하고, lab.json 의 meta.capture.notes 에 어떤 화면을 가렸는지 적으세요.
import { join } from 'node:path';
import { blurRegions } from '../lib/images.mjs';
import { OUT_DIR } from '../lib/config.mjs';

const [lab, range, rectArg, section = '1-1'] = process.argv.slice(2);
if (!lab || !/^\d+\.\.\d+$/.test(range ?? '') || !/^\d+,\d+,\d+,\d+$/.test(rectArg ?? '')) {
  console.error('사용법: node scripts/blur-frames.mjs <lab> <from>..<to> <x,y,w,h> [섹션]');
  process.exit(1);
}
const [from, to] = range.split('..').map(Number);
const [x, y, w, h] = rectArg.split(',').map(Number);
for (let i = from; i <= to; i++) {
  await blurRegions(join(OUT_DIR, lab, 'raw', section, `${section}-${String(i).padStart(3, '0')}.png`), [{ x, y, w, h }]);
}
console.log(`${to - from + 1}개 프레임의 [${x},${y},${w},${h}] 를 blur 했어요.`);
