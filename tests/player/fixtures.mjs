/*
 * Synthetic lab for player e2e tests: portrait viewport (900x1200) so it differs from the 16:9 `_example` lab,
 * every input match mode, file + folder pick (decoys), wait frames, 3 sections (for gate tests).
 * Shots are SVGs served by test routes at labs/_synthetic/shots/*.png — nothing is written to the repo.
 */

export const VP = { w: 900, h: 1200 };
export const SYNTH_ID = '_synthetic';

const hint = (text) => `${text} (힌트)`;
const click = (id, box, label, extra = {}) => ({ id, kind: 'click', img: 'shots/base.png', box, label, hint: hint(label), ...extra });
const input = (id, box, label, extra = {}) => ({ id, kind: 'input', img: 'shots/base.png', box, label, hint: hint(label), ...extra });

export const syntheticLab = {
  id: SYNTH_ID,
  title: '합성 테스트 랩',
  subtitle: '플레이어 e2e 용 세로 화면 랩',
  version: '1.0.0',
  capturedAt: '2026-11-23',
  status: 'example',
  viewport: VP,
  sections: [
    {
      id: 'a-1',
      title: '입력과 선택',
      summary: '모든 액션 종류',
      estMinutes: 2,
      steps: [
        {
          id: 'a-1-01',
          title: '큰 버튼 누르기',
          url: 'synthetic.app/home',
          body: [
            { t: 'p', html: '큰 버튼을 <b>직접</b> 눌러요. <script>window.__xss = 1</script>' },
            { t: 'ul', items: ['첫째', '둘째'] },
            { t: 'note', tone: 'warn', html: '주의하세요' },
          ],
          actions: [click('big', [100, 200, 300, 120], '큰 버튼')],
        },
        {
          id: 'a-1-02',
          title: '입력 모드 확인',
          url: 'synthetic.app/forms',
          body: [{ t: 'copy', label: '입력할 문장', text: 'Hello Copilot' }],
          actions: [
            input('exact', [100, 400, 600, 80], '정확히 일치', { value: 'Hello Copilot', match: 'exact' }),
            input('contains', [100, 500, 600, 80], '포함', { value: 'cop', match: 'contains' }),
            input('norm', [100, 600, 600, 80], '정규화', { value: 'Hello  World' }),
            input('any', [100, 700, 600, 80], '아무 글자'),
            input('multi', [100, 800, 600, 220], '여러 줄', { value: 'line1\nline2', match: 'exact' }),
          ],
        },
        {
          id: 'a-1-03',
          title: '파일과 폴더 고르기',
          url: 'synthetic.app/upload',
          body: [{ t: 'p', html: '대화상자에서 고르세요' }],
          actions: [
            {
              id: 'file',
              kind: 'filepick',
              img: 'shots/dialog.png',
              box: [100, 300, 600, 60],
              label: 'data.csv 파일',
              hint: hint('파일'),
              choices: {
                target: 'data.csv',
                selectedImg: 'shots/dialog-selected.png',
                confirm: { box: [600, 1000, 120, 50], label: '열기' },
                decoys: [
                  { box: [100, 220, 600, 60], label: '위쪽 파일' },
                  { box: [100, 380, 600, 60], label: '아래쪽 파일' },
                ],
              },
            },
            {
              id: 'folder',
              kind: 'folderpick',
              img: 'shots/dialog.png',
              box: [100, 460, 600, 60],
              label: 'reports 폴더',
              hint: hint('폴더'),
              choices: { target: 'C:\\data\\reports', confirm: { box: [600, 1000, 120, 50], label: '폴더 선택' } },
            },
          ],
        },
        {
          id: 'a-1-04',
          title: '기다리기',
          url: 'synthetic.app/wait',
          body: [],
          actions: [click('gen', [100, 200, 300, 120], '생성 버튼', { wait: { img: 'shots/loading.png', ms: 700, label: '만드는 중…' } })],
        },
      ],
    },
    {
      id: 'a-2',
      title: '둘째 섹션',
      summary: '게이트 테스트',
      estMinutes: 1,
      steps: [{ id: 'a-2-01', title: '둘째 클릭', url: 'synthetic.app/two', body: [], actions: [click('two', [100, 200, 300, 120], '둘째 버튼')] }],
    },
    {
      id: 'a-3',
      title: '셋째 섹션',
      summary: '마지막',
      estMinutes: 1,
      steps: [{ id: 'a-3-01', title: '셋째 클릭', url: 'synthetic.app/three', body: [], actions: [click('three', [100, 200, 300, 120], '셋째 버튼')] }],
    },
  ],
};

export const brokenLab = { id: '_broken', title: '깨진 랩', subtitle: '', version: '1.0.0', capturedAt: '2026-11-23', viewport: VP, sections: [{ id: 'x-1', title: 't', summary: '', estMinutes: 1, steps: [{ id: 'x-1-01', title: 's', url: 'u', body: [], actions: [{ kind: 'click', img: 'shots/base.png', box: [1, 2, 3], label: 'l', hint: 'h' }] }] }] };

const palette = { 'base.png': ['#eef4ff', '기본 화면'], 'dialog.png': ['#e9e6ff', '파일 대화상자'], 'dialog-selected.png': ['#d6f2e4', '대화상자 · 선택됨'], 'loading.png': ['#ffe9f4', '만드는 중'] };

export function shotSvg(name) {
  const [fill, label] = palette[name] ?? ['#eee', name];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${VP.w}" height="${VP.h}" viewBox="0 0 ${VP.w} ${VP.h}"><rect width="100%" height="100%" fill="${fill}"/><rect x="0" y="0" width="${VP.w}" height="90" fill="#0f6cbd" opacity=".12"/><text x="40" y="60" font-size="36" font-family="sans-serif" fill="#0b1b3f">${label}</text><rect x="100" y="200" width="300" height="120" rx="24" fill="#0f6cbd"/></svg>`;
}

export function manifestEntry(lab) {
  const sections = lab.sections.map((s) => ({
    id: s.id,
    title: s.title,
    summary: s.summary,
    estMinutes: s.estMinutes,
    stepCount: s.steps.length,
    actionCount: s.steps.reduce((n, t) => n + t.actions.length, 0),
    steps: s.steps.map((t) => ({ id: t.id, title: t.title, actions: t.actions.length })),
  }));
  return {
    id: lab.id,
    title: lab.title,
    subtitle: lab.subtitle,
    version: lab.version,
    capturedAt: lab.capturedAt,
    status: lab.status,
    path: `labs/${lab.id}/lab.json`,
    thumbnail: `labs/${lab.id}/shots/base.png`,
    viewport: lab.viewport,
    totals: { sections: sections.length, steps: sections.reduce((n, s) => n + s.stepCount, 0), actions: sections.reduce((n, s) => n + s.actionCount, 0), estMinutes: sections.reduce((n, s) => n + s.estMinutes, 0) },
    sections,
  };
}
