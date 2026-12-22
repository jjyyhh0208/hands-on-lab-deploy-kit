// 파일/폴더 선택 창의 핫스팟이 실제 대화상자(눈에 보이는 영역) 안에 있는지 검사해요.
// 이 검사가 없으면 UI Automation 이 주는 행 전체 폭(스크롤되는 목록)이 대화상자 밖 배경까지 늘어나
// 대화상자 밖을 눌러도 선택으로 인정되는 문제가 생겨요. (recorder 가 캡처할 때, build 가 finalize 할 때 모두 검사)

const inside = (box, frame, tol = 1) => {
  const [x, y, w, h] = box;
  const [fx, fy, fw, fh] = frame;
  return w > 0 && h > 0 && x >= fx - tol && y >= fy - tol && x + w <= fx + fw + tol && y + h <= fy + fh + tol;
};

/** action._dialog = { img: [x,y,w,h], selected: [x,y,w,h] } (캡처 픽셀). 벗어난 박스가 있으면 설명과 함께 던져요. */
export function assertInsideDialog(action, where = action.label) {
  const d = action._dialog;
  if (!d) return;
  const bad = [];
  if (!inside(action.box, d.img)) bad.push(`대상 box [${action.box.join(', ')}]`);
  (action.choices?.decoys ?? []).forEach((x, i) => {
    if (!inside(x.box, d.img)) bad.push(`decoys[${i}] box [${x.box.join(', ')}]`);
  });
  const cb = action.choices?.confirm?.box;
  if (cb && !inside(cb, d.selected ?? d.img)) bad.push(`confirm box [${cb.join(', ')}]`);
  if (bad.length) throw new Error(`${where}: 대화상자 영역 [${d.img.join(', ')}] 밖으로 나간 핫스팟이 있어요 → ${bad.join(' · ')}`);
}
