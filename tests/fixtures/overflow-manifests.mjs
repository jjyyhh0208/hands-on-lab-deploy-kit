// Synthetic labs/index.json variants for the layout/overflow audit (tests/e2e/overflow.test.mjs). They only ever exist in the tests:
// built from the REAL index so thumbnails and sections are real files, and never written under /labs (nothing here is published).

const clone = (value) => JSON.parse(JSON.stringify(value));

/** Another published topic made from `lab` (same real thumbnail), with its own id/title and optionally fewer sections. */
function topicLike(lab, id, { title, subtitle, sections = lab.sections.length, sectionTitles = {} }) {
  const copy = clone(lab);
  const kept = copy.sections.slice(0, sections).map((s, i) => ({ ...s, title: sectionTitles[i] ?? s.title }));
  return {
    ...copy,
    id,
    title,
    subtitle,
    path: `labs/${id}/lab.json`,
    sections: kept,
    totals: {
      ...copy.totals,
      sections: kept.length,
      steps: kept.reduce((n, s) => n + s.stepCount, 0),
      actions: kept.reduce((n, s) => n + s.actionCount, 0),
      estMinutes: kept.reduce((n, s) => n + s.estMinutes, 0),
    },
  };
}

/** { real, two, three, five } — every variant keeps the real example lab (portal shows it in the collapsed "예시 주제" group). */
export function overflowManifests(real) {
  const hr = real.labs.find((l) => l.status === 'published' && l.kind !== 'challenge'); // the class lab; challenges are not class topics
  const example = real.labs.filter((l) => l.status === 'example');
  if (!hr) throw new Error('labs/index.json has no published lab to build the audit variants from');

  const foundry = topicLike(hr, 'azure-foundry', { title: 'Azure AI Foundry 둘러보기', subtitle: '모델을 고르고 배포하는 흐름을 가볍게 체험해요.', sections: 2 });
  const security = topicLike(hr, 'm365-security', { title: 'Microsoft 365 보안 기본기', subtitle: '조직 계정을 안전하게 지키는 설정을 직접 눌러 보며 익혀요.', sections: 1 });
  const long = topicLike(hr, 'long-names', {
    title: 'Azure AI Foundry 와 Microsoft 365 Copilot 을 함께 쓰는 엔터프라이즈 거버넌스·보안 실무 심화 과정 (확장판)',
    subtitle: `띄어쓰기없이아주길게이어지는설명도카드밖으로삐져나오면안돼요_${'x'.repeat(60)} 그리고 보통의 긴 문장도 자연스럽게 줄바꿈돼야 해요.`,
    sectionTitles: { 0: 'VeryLongSectionTitleWithoutAnySpacesThatCouldOverflowThePillInsideTheCard', 1: '두 번째 섹션 제목도 꽤 길어서 한 줄에 다 들어가지 않을 수 있어요' },
  });
  const minimal = topicLike(hr, 'tiny', { title: '5분 맛보기', subtitle: '', sections: 1 });
  delete minimal.thumbnail;

  const make = (labs) => ({ schemaVersion: real.schemaVersion ?? 1, labs: [...labs, ...example] });
  return {
    real: make([hr]),
    two: make([hr, foundry]),
    three: make([hr, foundry, security]),
    five: make([hr, long, foundry, security, minimal]),
  };
}
