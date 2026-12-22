// 캡처 파이프라인 점검: 중립 임시 폴더에서 창 크기 보정, 클릭/입력, 실제 파일·폴더 OS 대화상자 캡처를 끝까지 돌려 봅니다.
// 결과: out/calibrate/ (확인용). 레포나 사용자 폴더는 건드리지 않아요.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OUT_DIR, VIEWPORT } from '../lib/config.mjs';
import { pngSize } from '../lib/images.mjs';
import { assertInsideDialog } from '../lib/dialogcheck.mjs';
import { Recorder } from '../lib/recorder.mjs';

const html = `<!doctype html><meta charset=utf-8><title>캡처 점검</title>
<body style="font:20px 'Segoe UI',sans-serif;padding:40px;background:#f6f8fb">
<h1>캡처 점검 페이지</h1>
<p><input id=t placeholder="여기에 입력" style="font-size:22px;padding:12px;width:420px"> <button id=go style="font-size:22px;padding:12px 24px">보내기</button></p>
<p><button id=f style="font-size:22px;padding:14px 24px">파일 올리기</button> <button id=d style="font-size:22px;padding:14px 24px">폴더 올리기</button></p>
<input id=fi type=file style="display:none"><input id=di type=file webkitdirectory style="display:none">
<div id=o style="margin-top:24px;font-size:22px;color:#0f6"></div>
<script>
f.onclick=()=>fi.click();d.onclick=()=>di.click();
fi.onchange=()=>o.textContent='파일 선택됨: '+fi.files[0]?.name;
di.onchange=()=>o.textContent='폴더 선택됨: 파일 '+di.files.length+'개';
go.onclick=()=>o.textContent='입력값: '+t.value;
</script>`;

export async function runCalibration({ browser, page, pid, metrics }) {
  const root = join(tmpdir(), 'hol-calibrate');
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, '자료'), { recursive: true });
  mkdirSync(join(root, '보관함'), { recursive: true });
  for (const n of ['샘플 문서.txt', '메모.txt', '목록.txt']) writeFileSync(join(root, n), '점검용 파일', 'utf8');
  writeFileSync(join(root, '자료', 'a.txt'), 'a', 'utf8');

  await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  console.log('창 보정:', JSON.stringify(metrics));

  const rec = new Recorder({ labId: 'calibrate', browser, page, pid, windowMetrics: metrics });
  rec.dir = join(OUT_DIR, 'calibrate');
  await rec.lockWindow();
  try {
    rec.beginSection({ id: '0-1', title: '점검', summary: '캡처 도구 점검', estMinutes: 1 });
    const s1 = rec.step({ id: '0-1-01', title: '입력과 클릭', url: 'calibrate.local/page' });
    await s1.input('#t', '안녕 Copilot', { label: '입력칸', hint: '입력칸을 눌러 입력하세요.' });
    await s1.click('#go', { label: '보내기 버튼', hint: '보내기를 누르세요.', wait: { label: '처리 중…', afterMs: 300, ms: 800 } });
    const s2 = rec.step({ id: '0-1-02', title: '파일 고르기', url: 'calibrate.local/file' });
    await s2.pick({
      kind: 'file', trigger: '#f', triggerLabel: '파일 올리기 버튼', triggerHint: '파란 버튼',
      dir: root, name: '샘플 문서.txt', label: '샘플 문서 파일', hint: '첫 번째 줄이에요.',
    });
    const s3 = rec.step({ id: '0-1-03', title: '폴더 고르기', url: 'calibrate.local/folder' });
    await s3.pick({
      kind: 'folder', trigger: '#d', triggerLabel: '폴더 올리기 버튼', triggerHint: '두 번째 버튼',
      dir: root, name: '자료', label: '자료 폴더', hint: '목록에서 찾으세요.', targetText: '핸즈온샘플\\자료',
    });
    rec.endSection();
  } finally {
    await rec.unlockWindow();
  }

  // 검증: 모든 프레임이 뷰포트 크기인지, 파일/폴더 선택 창 핫스팟이 대화상자 안(이미지 끝까지 늘어나지 않음)인지
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = join(rec.dir, 'raw', '0-1');
  let ok = true;
  for (const f of readdirSync(dir)) {
    const s = await pngSize(join(dir, f));
    const good = s.w === VIEWPORT.w && s.h === VIEWPORT.h;
    ok &&= good;
    console.log(`${good ? '✔' : '✖'} ${f} ${s.w}x${s.h}`);
  }
  const saved = JSON.parse(readFileSync(join(rec.dir, 'sections', '0-1.json'), 'utf8'));
  for (const step of saved.steps) {
    for (const a of step.actions.filter((x) => x._dialog)) {
      let good = true;
      try {
        assertInsideDialog(a, `${step.id} "${a.label}"`);
      } catch (e) {
        good = false;
        console.log(`✖ ${e.message}`);
      }
      const notStretched = a.box[0] + a.box[2] < VIEWPORT.w - 4 && (a.choices.decoys ?? []).every((d) => d.box[0] + d.box[2] < VIEWPORT.w - 4);
      if (!notStretched) console.log(`✖ ${step.id}: 행 box 가 이미지 오른쪽 끝까지 늘어났어요`);
      good &&= notStretched;
      ok &&= good;
      if (good) console.log(`✔ ${step.id} ${a.kind} 핫스팟이 대화상자 [${a._dialog.img.join(', ')}] 안에 있어요 (행 box [${a.box.join(', ')}])`);
    }
  }
  rmSync(root, { recursive: true, force: true });
  if (rec.warnings.length) {
    ok = false;
    console.log(`✖ OS 대화상자 캡처 경고 ${rec.warnings.length}건 — 다른 창(알림 등)이 가렸거나 창 위치가 어긋났어요:\n  ${rec.warnings.join('\n  ')}`);
  }
  console.log(ok ? '\n점검 통과 — out/calibrate/raw/0-1 을 열어 대화상자 모습을 확인하세요.' : '\n점검 실패');
  if (!ok) process.exitCode = 1;
}
