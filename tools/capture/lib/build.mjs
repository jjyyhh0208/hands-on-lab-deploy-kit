// 캡처 조각(out/<lab>/sections/*.json + raw PNG)을 labs/<lab>/lab.json + shots/ 로 조립합니다.
// - 같은 픽셀의 프레임은 한 장으로 합치고(중복 제거), 모든 PNG 를 팔레트 양자화로 줄여요.
// - 사용되지 않는 shots 는 지웁니다.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABS_DIR, OUT_DIR, VIEWPORT } from './config.mjs';
import { hashFile, optimizePng } from './images.mjs';
import { assertInsideDialog } from './dialogcheck.mjs';

const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });

function collectImgRefs(section) {
  const refs = [];
  for (const step of section.steps) {
    for (const a of step.actions) {
      refs.push({ obj: a, key: 'img' });
      if (a.wait) refs.push({ obj: a.wait, key: 'img' });
      if (a.choices?.selectedImg) refs.push({ obj: a.choices, key: 'selectedImg' });
      if (a.scroll?.img) refs.push({ obj: a.scroll, key: 'img' }); // 스크롤 영역의 긴 이미지
    }
  }
  return refs;
}

function formatJson(lab) {
  return JSON.stringify(lab, null, 2).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+),\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2, $3, $4]') + '\n';
}

export function writeMeta(labId, meta) {
  const dir = join(OUT_DIR, labId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
}

export async function assembleLab(labId, { colours = 256, only = null, intros = null, texts = null } = {}) {
  const dir = join(OUT_DIR, labId);
  const metaFile = join(dir, 'meta.json');
  if (!existsSync(metaFile)) throw new Error(`${metaFile} 이 없어요. 먼저 캡처를 실행하세요.`);
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  const secDir = join(dir, 'sections');
  let files = existsSync(secDir) ? readdirSync(secDir).filter((f) => f.endsWith('.json') && !f.endsWith('.partial.json')).sort(natural) : [];
  if (only?.length) files = files.filter((f) => only.includes(f.replace(/\.json$/, '')));
  if (!files.length) throw new Error('캡처된 섹션이 없어요.');
  const sections = files.map((f) => JSON.parse(readFileSync(join(secDir, f), 'utf8')));

  // 스크립트의 stepTexts(스텝 id → { title, url, body, actions:[{label,hint,popup}] })가 있으면 캡처 때 적은 글을 덮어써요.
  // 화면을 다시 찍지 않고 안내 글만 다듬을 수 있어요(글의 원본은 항상 스크립트).
  if (texts) {
    for (const section of sections) {
      for (const step of section.steps) {
        const t = texts[step.id];
        if (!t) continue;
        for (const key of ['title', 'url', 'body']) if (t[key] !== undefined) step[key] = t[key];
        (t.actions ?? []).forEach((patch, i) => {
          if (patch && step.actions[i]) Object.assign(step.actions[i], patch);
        });
      }
    }
  }

  // --only: 이미 만들어진 lab.json 에서 지정한 섹션만 새 캡처로 바꾸고, 나머지 섹션(그리고 손으로 고친 부분)은 그대로 둬요.
  const labFile = join(LABS_DIR, labId, 'lab.json');
  const existing = only?.length ? JSON.parse(readFileSync(labFile, 'utf8')) : null;
  if (only?.length) {
    const missing = only.filter((id) => !sections.some((s) => s.id === id));
    if (missing.length) throw new Error(`out/${labId}/sections 에 ${missing.join(', ')} 섹션이 없어요.`);
  }

  // 파일/폴더 선택 창 핫스팟이 대화상자 안에 있는지 다시 검사하고, 검사용 필드(_dialog)는 lab.json 에서 뺍니다.
  for (const section of sections) {
    for (const step of section.steps) {
      for (const a of step.actions) {
        if (a._dialog) assertInsideDialog(a, `${step.id} "${a.label}"`);
        delete a._dialog;
      }
    }
  }

  const shotsDir = join(LABS_DIR, labId, 'shots');
  mkdirSync(shotsDir, { recursive: true });

  // 중복 제거: 같은 바이트의 프레임은 첫 번째 이름으로 통일
  const canonical = new Map(); // hash -> name
  const used = new Set();
  const finalName = new Map(); // `${sectionId}:${원본 이름}` -> 최종 이름 (합성 기록 갱신용)
  const rawPath = (sectionId, rel) => join(dir, 'raw', sectionId, rel.replace(/^shots\//, ''));
  // --only 일 때는 그대로 남기는 섹션이 쓰는 이미지를 미리 "사용 중" 으로 표시해 아래 정리에서 지워지지 않게 해요.
  if (existing) {
    for (const section of existing.sections) {
      if (only.includes(section.id)) continue;
      for (const ref of collectImgRefs(section)) used.add(ref.obj[ref.key]);
    }
  }
  const optimized = new Set();
  for (const section of sections) {
    for (const ref of collectImgRefs(section)) {
      const rawRel = ref.obj[ref.key];
      const src = rawPath(section.id, rawRel);
      if (!existsSync(src)) throw new Error(`원본 프레임이 없어요: ${src}`);
      const h = hashFile(src);
      const name = canonical.get(h) ?? rawRel;
      if (!canonical.has(h)) canonical.set(h, name);
      if (!optimized.has(name)) {
        optimized.add(name);
        used.add(name);
        await optimizePng(src, join(shotsDir, name.replace(/^shots\//, '')), { colours });
      }
      finalName.set(`${section.id}:${rawRel}`, name);
      ref.obj[ref.key] = name;
    }
  }

  // 합성(편집)한 프레임 목록: 섹션 JSON 의 _synth 를 lab.json meta.synthesized 로 옮기고, 섹션에서는 뺍니다.
  const synthesized = [];
  for (const section of sections) {
    for (const s of section._synth ?? []) {
      const img = finalName.get(`${section.id}:${s.img}`);
      if (img) synthesized.push({ section: section.id, img, kind: s.kind, reason: s.reason });
    }
    delete section._synth;
  }

  // 섹션 단위 파일명이 같은 이름(다른 섹션끼리)일 수 없어요 — 프레임 이름에 섹션 id 가 들어 있음
  for (const file of readdirSync(shotsDir)) {
    if (!used.has(`shots/${file}`)) rmSync(join(shotsDir, file));
  }

  // 섹션 목록: --only 면 기존 lab.json 의 섹션 자리에 새 섹션을 바꿔 넣고, 나머지는 그대로
  let finalSections = sections;
  if (existing) {
    finalSections = existing.sections.map((s) => sections.find((n) => n.id === s.id) ?? s);
    for (const s of sections) if (!finalSections.includes(s)) finalSections.push(s);
    finalSections.sort((a, b) => natural(a.id, b.id));
  }
  // 섹션 시작 설명(intro): 스크립트가 내보내는 문구를 모든 섹션에 적용해요(캡처하지 않은 섹션도 문구는 최신으로)
  finalSections = finalSections.map((section) => {
    const intro = intros?.[section.id];
    if (!intro) return section;
    const { steps, intro: _old, ...head } = section;
    return { ...head, intro, steps };
  });

  let thumbnail = existing?.thumbnail;
  if (meta.thumbnailFromStep) {
    const step = sections.flatMap((s) => s.steps).find((s) => s.id === meta.thumbnailFromStep);
    thumbnail = step?.actions?.[meta.thumbnailActionIndex ?? 0]?.img ?? thumbnail;
  }
  thumbnail ??= finalSections[0].steps[0].actions[0].img;

  const keptSynth = (existing?.meta?.synthesized ?? []).filter((s) => !only?.includes(s.section));
  const allSynth = [...keptSynth, ...synthesized];
  const labMeta = { ...(existing?.meta ?? {}), ...(meta.labMeta ?? {}) };
  delete labMeta.synthesized;
  if (allSynth.length) labMeta.synthesized = allSynth;

  const lab = {
    $schema: '../../schema/lab.schema.json',
    id: labId,
    title: meta.title,
    subtitle: meta.subtitle,
    version: meta.version ?? existing?.version ?? '1.0.0',
    capturedAt: meta.capturedAt,
    status: meta.status ?? 'published',
    ...(meta.labFields ?? {}), // 챌린지 필드 등: kind, points, estMinutes, order, tags, summary, prerequisites
    thumbnail,
    viewport: meta.viewport ?? existing?.viewport ?? { w: VIEWPORT.w, h: VIEWPORT.h },
    sections: finalSections,
    ...(Object.keys(labMeta).length ? { meta: labMeta } : {}),
  };
  writeFileSync(labFile, formatJson(lab), 'utf8');

  let bytes = 0;
  for (const f of readdirSync(shotsDir)) bytes += statSync(join(shotsDir, f)).size;
  return { frames: used.size, megabytes: bytes / 1024 / 1024, sections: finalSections.length, synthesized: allSynth };
}
