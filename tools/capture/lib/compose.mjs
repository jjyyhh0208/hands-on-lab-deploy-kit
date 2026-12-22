// 캡처 이미지 합성(편집) 도구 — 사용자가 명시적으로 허용한 범위만: 문서 상단 "공동 작업자(프레즌스) 아바타" 와 선택적으로 협업자 커서/이름 라벨.
// 가상 이니셜만 쓰고(실제 사람 이름 금지), 나머지 화면은 실제 캡처 그대로 둬요.
// 항상 blur/개인정보 처리 이후 단계에서(= 프레임 PNG 가 만들어진 뒤) 적용하고, 어떤 프레임을 왜 합성했는지 recorder 가 기록해요(lab.json meta · EXPLORATION.md).
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

// Fluent/Office 페르소나 팔레트 (이니셜 아바타 배경색)
export const PERSONA_COLORS = ['#8764B8', '#0F6CBD', '#C239B3', '#038387', '#CA5010', '#986F0B'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 겹쳐 있는 원형 아바타 한 줄 SVG. 첫 번째 사람이 맨 위에 보이도록 뒤쪽부터 그려요. ring 은 배경색과 같게 해서 경계가 자연스럽게 보이게 해요. */
function avatarsSvg({ avatars, size, overlap, ring }) {
  const step = size - overlap;
  const w = size + step * (avatars.length - 1) + 4;
  const h = size + 4;
  const cx = (i) => 2 + size / 2 + i * step;
  const font = Math.round(size * 0.4);
  const parts = avatars
    .map((a, i) => {
      const color = a.color ?? PERSONA_COLORS[i % PERSONA_COLORS.length];
      return (
        `<circle cx="${cx(i)}" cy="${2 + size / 2}" r="${size / 2}" fill="${color}" stroke="${ring}" stroke-width="2"/>` +
        `<text x="${cx(i)}" y="${2 + size / 2}" text-anchor="middle" dominant-baseline="central" font-family="Segoe UI, Malgun Gothic, Arial, sans-serif" font-weight="600" font-size="${font}" fill="#ffffff">${esc(a.initials)}</text>`
      );
    })
    .reverse()
    .join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts}</svg>`, w, h };
}

/**
 * 이미지 위 (x, y) = 아바타 묶음의 왼쪽 위 모서리에 아바타를 그려 넣어요.
 *  options: { x, y, avatars:[{initials,color?}], size=26, overlap=7, ring='auto'|'#rrggbb', background?: {x,y,w,h,color} }
 *  ring 'auto': 아바타 왼쪽 가까운 픽셀의 색(헤더 배경)을 그대로 써요.
 *  background: 합성 자리에 원래 있던 빈 배경을 먼저 덮어야 할 때만 사용
 */
export async function addPresenceAvatars(file, { x, y, avatars, size = 26, overlap = 7, ring = 'auto', background }) {
  const base = readFileSync(file);
  if (ring === 'auto') {
    const { data, info } = await sharp(base).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = Math.max(0, Math.round(x) - 8);
    const py = Math.round(y + size / 2);
    const i = (py * info.width + px) * 3;
    ring = `rgb(${data[i]},${data[i + 1]},${data[i + 2]})`;
  }
  const layers = [];
  if (background) {
    layers.push({ input: { create: { width: background.w, height: background.h, channels: 3, background: background.color } }, left: background.x, top: background.y });
  }
  const { svg } = avatarsSvg({ avatars, size, overlap, ring });
  layers.push({ input: Buffer.from(svg), left: Math.round(x), top: Math.round(y) });
  writeFileSync(file, await sharp(base).composite(layers).png().toBuffer());
}

/** 협업자 커서(작은 색 막대 + 이름 라벨). 문서 본문 위 (x, y) 에 놓아요. */
export async function addCollaboratorCursor(file, { x, y, label, color = PERSONA_COLORS[0], height = 20 }) {
  const font = 11;
  const tw = Math.max(24, label.length * font * 1.1 + 10);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tw + 4}" height="${height + 22}">` +
    `<rect x="0" y="14" width="2" height="${height}" fill="${color}"/>` +
    `<rect x="0" y="0" width="${tw}" height="16" rx="2" fill="${color}"/>` +
    `<text x="5" y="8" dominant-baseline="central" font-family="Segoe UI, Malgun Gothic, Arial, sans-serif" font-size="${font}" fill="#fff">${esc(label)}</text></svg>`;
  writeFileSync(file, await sharp(readFileSync(file)).composite([{ input: Buffer.from(svg), left: Math.round(x), top: Math.round(y) }]).png().toBuffer());
}
