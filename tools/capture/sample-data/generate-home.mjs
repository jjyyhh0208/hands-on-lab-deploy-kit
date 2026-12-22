// 챌린지 "Copilot 홈 브리핑" 용 가상 자료 (다온생활 — 모두 가상, 실제 회사/제품/수치 없음)
// 만들어지는 곳: <바탕 화면>\핸즈온샘플\다온생활홈\  — 레포 안에는 아무것도 만들지 않아요.
// 사용: node sample-data/generate-home.mjs [--out <폴더>]
//   → 만든 두 문서를 Microsoft 365 데모 테넌트 계정의 OneDrive 에 올려 두고, 채팅 첨부(고객 조사 요약)와 Cowork 감시 대상(사업 검토 문서)으로 써요.
//   파일 이름의 "[홈]" 은 같은 테넌트에서 병렬로 도는 다른 캡처와 섞이지 않게 하는 접두어예요.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopDir, SAMPLE_FOLDER_NAME } from '../lib/paths.mjs';
import { buildDocx } from './docx.mjs';

const argv = process.argv.slice(2);
const at = argv.indexOf('--out');
const OUT = resolve(at >= 0 ? argv[at + 1] : join(desktopDir(), SAMPLE_FOLDER_NAME, '다온생활홈'));
const here = resolve(dirname(fileURLToPath(import.meta.url)));
if (OUT.toLowerCase().startsWith(resolve(here, '..', '..', '..').toLowerCase())) throw new Error('샘플 데이터는 레포 밖에 만들어야 해요.');
mkdirSync(OUT, { recursive: true });

export const DOCS = {
  '[홈] 맑은숨 고객 조사 요약.docx': {
    title: '맑은숨 미니 고객 조사 요약',
    author: '다온생활 상품기획팀',
    blocks: [
      { p: '다온생활  |  가상 사내 자료  |  소형 공기청정기 "맑은숨 미니" 출시 전 고객 조사 결과' },
      { h1: '1. 조사 개요' },
      {
        table: [
          ['항목', '내용'],
          ['조사 대상', '20~50대 가정 고객 600명(온라인 설문) + 12명(1대1 인터뷰)'],
          ['조사 기간', '2026년 11월 2주~4주'],
          ['조사 목적', '출시 전에 고객이 가장 기대하는 점과 걱정하는 점을 확인하기'],
        ],
      },
      { h1: '2. 고객이 가장 많이 꼽은 3가지' },
      {
        table: [
          ['순위', '주제', '응답 비율', '고객 말'],
          ['1', '조용한 소리', '71%', '"침실에 두고 자도 방해되지 않으면 좋겠어요."'],
          ['2', '작은 크기', '64%', '"책상이나 침대 옆 협탁에 올라가는 크기였으면 해요."'],
          ['3', '쉬운 앱 연결', '52%', '"스마트폰으로 상태를 한눈에 보고 싶어요."'],
        ],
      },
      { h1: '3. 가장 큰 걱정' },
      {
        bullets: [
          '필터 교체 비용: 응답자의 58%가 "필터를 얼마나 자주, 얼마에 바꿔야 하는지 모르겠다"고 답했어요.',
          '정기 배송 구독: 42%는 "필터를 자동으로 보내 주면 편하지만 해지가 어려울까 걱정된다"고 답했어요.',
          '첫 구매 가격: 19만 원을 넘으면 구매를 망설인다는 응답이 47%였어요.',
        ],
      },
      { h1: '4. 인터뷰에서 나온 말' },
      {
        bullets: [
          '"필터 값이 본체 값만큼 들까 봐 선뜻 못 사겠어요." (30대, 신혼 가정)',
          '"밤에는 표시등이 꺼졌으면 좋겠어요. 불빛이 신경 쓰여요." (40대, 자녀 둘)',
          '"설치랑 앱 연결이 3분 안에 끝나면 선물하기도 좋을 것 같아요." (20대, 자취)',
        ],
      },
      { h1: '5. 조사 범위와 한계' },
      { p: '이번 조사는 수도권과 5대 광역시 거주 고객만 대상으로 했고, 사무실·학교 같은 업소용 사용은 포함하지 않았어요. 결과는 출시 전 판단용 참고 자료예요.' },
    ],
  },
  '[홈] 2026년 12월 사업 검토.docx': {
    title: '2026년 12월 사업 검토',
    author: '다온생활 제품팀',
    blocks: [
      { p: '다온생활  |  가상 사내 자료  |  "맑은숨 미니" 출시 준비 현황 (제품팀이 계속 고치는 문서)' },
      { h1: '1. 출시 일정' },
      {
        table: [
          ['단계', '예정일', '상태'],
          ['최종 시제품 확정', '2026년 12월 4일', '진행 중'],
          ['생산 시작', '2026년 12월 18일', '예정'],
          ['경영진 출시 검토 회의', '2026년 12월 9일', '예정'],
          ['온라인 판매 시작', '2027년 1월 12일', '예정'],
        ],
      },
      { h1: '2. 가격과 필터 정책' },
      {
        bullets: [
          '본체 권장 가격: 17만 9천 원(검토 중).',
          '필터 교체 주기: 6개월(소음 시험 결과에 따라 달라질 수 있어요).',
          '필터 정기 배송: 도입 여부를 12월 9일 회의에서 정해요.',
        ],
      },
      { h1: '3. 위험과 할 일' },
      {
        bullets: [
          '필터 부품 공급 일정이 2주 늦어질 수 있어요. 구매팀이 대체 공급처를 알아보고 있어요.',
          '앱 연결 안내 영상은 12월 11일까지 마케팅팀이 마무리해요.',
        ],
      },
      { h1: '4. 변경 기록' },
      { p: '2026년 11월 28일 — 문서를 처음 만들었어요.' },
    ],
  },
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, spec] of Object.entries(DOCS)) {
    writeFileSync(join(OUT, name), await buildDocx(spec));
    console.log(`  - ${name}`);
  }
  console.log(`\n다온생활 가상 자료를 만들었어요: ${OUT}`);
}
