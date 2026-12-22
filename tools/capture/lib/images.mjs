// PNG 후처리: OS 대화상자 영역 blur, 페이지 캡처와 대조 검증, 무손실 양자화(최적화), 중복 제거
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const clampRect = (r, W, H) => {
  const x = Math.max(0, Math.round(r.x));
  const y = Math.max(0, Math.round(r.y));
  const w = Math.min(W - x, Math.round(r.w));
  const h = Math.min(H - y, Math.round(r.h));
  return w > 0 && h > 0 ? { x, y, w, h } : null;
};

/** regions: [{x,y,w,h}] (이미지 좌표). 해당 영역을 강하게 blur 해서 덮어씁니다. */
export async function blurRegions(file, regions, sigma = 9) {
  const img = sharp(file);
  const { width: W, height: H } = await img.metadata();
  const base = await img.png().toBuffer();
  const overlays = [];
  for (const raw of regions) {
    const r = clampRect(raw, W, H);
    if (!r) continue;
    const piece = await sharp(base).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).blur(sigma).png().toBuffer();
    overlays.push({ input: piece, left: r.x, top: r.y });
  }
  if (!overlays.length) return;
  writeFileSync(file, await sharp(base).composite(overlays).png().toBuffer());
}

/** 두 이미지에서 exclude 영역을 뺀 나머지의 평균 절대 오차(0~255). 방해 창/오버레이가 끼었는지 확인하는 용도 */
export async function meanDiffOutside(fileA, fileB, exclude = []) {
  const [a, b] = await Promise.all([sharp(fileA).removeAlpha().raw().toBuffer({ resolveWithObject: true }), sharp(fileB).removeAlpha().raw().toBuffer({ resolveWithObject: true })]);
  const { width: W, height: H, channels: C } = a.info;
  if (b.info.width !== W || b.info.height !== H) return Infinity;
  let sum = 0;
  let count = 0;
  const step = 3;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (exclude.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) continue;
      const i = (y * W + x) * C;
      sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      count += 3;
    }
  }
  return count ? sum / count : 0;
}

export function hashFile(file) {
  return createHash('sha1').update(readFileSync(file)).digest('hex');
}

/** 8비트 팔레트 양자화(손실이 거의 없는 UI 캡처용). 텍스트가 뭉개지는지 확인하려면 colours 를 올리세요. */
export async function optimizePng(src, dest, { colours = 256, quality = 100, dither = 0.5 } = {}) {
  const out = await sharp(src).png({ palette: true, colours, quality, dither, effort: 10, compressionLevel: 9 }).toBuffer();
  writeFileSync(dest, out);
  return out.length;
}

export async function pngSize(file) {
  const m = await sharp(file).metadata();
  return { w: m.width, h: m.height };
}
