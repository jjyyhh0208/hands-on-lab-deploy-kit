// 클래스(핸즈온) 화면 스위치 확인 — 라이브 사이트 config.js 의 features.classMode.
// 클래스 화면이 닫힌 배포(기본)에서는 클래스 화면을 여는 시험(live-e2e · player-states · topbar-probe · portal-layout)이 의미가 없어서 건너뛰어요.
//   node tests/live/<시험>.mjs https://<사이트> [--class-ui]   (--class-ui: 켜져 있다고 보고 그대로 실행)
export async function classUiOn(base) {
  const source = await (await fetch(`${base.replace(/\/+$/, '')}/assets/js/shared/config.js`)).text();
  return /features:\s*\{\s*classMode:\s*true\s*\}/.test(source);
}

/** 닫혀 있으면 안내를 찍고 종료 코드 0 으로 끝내요(--class-ui 가 있으면 계속). */
export async function skipUnlessClassUi(base, name) {
  if (process.argv.includes('--class-ui') || (await classUiOn(base))) return;
  console.log(`건너뜀 — ${name}: 이 사이트는 클래스(핸즈온) 화면이 닫혀 있어요(features.classMode=false). 클래스 서버 기능은 live-qa.mjs 의 "클래스 API 회귀"(class-api.mjs)가, 닫힌 화면은 phase2-live.mjs 가 점검해요.`);
  process.exit(0);
}
