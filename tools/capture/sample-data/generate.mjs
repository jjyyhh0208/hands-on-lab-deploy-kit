// 핸즈온 데모용 가상 HR 데이터 생성기 (Contoso 가상 회사 — 실제 직원/개인 정보 없음)
// 만들어지는 곳: <바탕 화면>\핸즈온샘플\  — 레포 안에는 아무것도 만들지 않아요.
// 사용: node sample-data/generate.mjs [--out <폴더>] [--clean]
//
// 개인정보 원칙: 이름·주민번호·연락처 없음. 사번(E-0001)·부서·직급·날짜만 있는 익명 데이터이고, 시드가 고정이라 매번 같아요.
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopDir, SAMPLE_FOLDER_NAME } from '../lib/paths.mjs';
import { buildDocx } from './docx.mjs';

const argv = process.argv.slice(2);
const flag = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const OUT = resolve(flag('out') ?? join(desktopDir(), SAMPLE_FOLDER_NAME));
const here = resolve(dirname(fileURLToPath(import.meta.url)));
if (OUT.toLowerCase().startsWith(resolve(here, '..', '..', '..').toLowerCase())) throw new Error('샘플 데이터는 레포 밖에 만들어야 해요.');

// 고정 시드 난수
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const weighted = (r, items) => {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [v, w] of items) if ((x -= w) < 0) return v;
  return items.at(-1)[0];
};
const csv = (rows) => '\uFEFF' + rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\r\n') + '\r\n';
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// ───────────────────────── CSV ─────────────────────────
const DEPTS = [
  ['개발', 92],
  ['영업', 64],
  ['고객지원', 48],
  ['생산·품질', 56],
  ['마케팅', 26],
  ['재무', 18],
  ['경영지원', 22],
  ['인사', 14],
];
const GRADES = [
  ['사원', 38],
  ['대리', 30],
  ['과장', 18],
  ['차장', 9],
  ['부장', 5],
];
const LEAVE_REASONS = [
  ['이직', 46],
  ['개인 사정', 24],
  ['계약 만료', 14],
  ['정년·퇴직', 6],
  ['기타', 10],
];

// 인원현황: 재직/휴직/퇴사 + 퇴사일·퇴사사유 (월별 퇴사율은 이 파일 하나로 계산할 수 있어요)
function headcountCsv() {
  const r = rng(20261124);
  const rows = [['사번', '부서', '직급', '입사일', '재직상태', '퇴사일', '퇴사사유']];
  let n = 1;
  const emit = (dept, grade, hired, status, left = '', reason = '') => rows.push([`E-${String(n++).padStart(4, '0')}`, dept, grade, hired, status, left, reason]);
  const minYear = { 사원: 2023, 대리: 2020, 과장: 2016, 차장: 2012, 부장: 2008 };

  for (const [dept, count] of DEPTS) {
    for (let i = 0; i < count; i++) {
      const grade = weighted(r, GRADES);
      // 기존 직원: 2026-06-30 이전 입사 (하반기 입사자는 아래에서 따로 12명만 추가)
      const hired = ymd(minYear[grade] + Math.floor(r() * (2025 - minYear[grade] + 1)), 1 + Math.floor(r() * 12), 1 + Math.floor(r() * 28));
      const roll = r();
      if (roll < 0.07) {
        const left = ymd(2026, 1 + Math.floor(r() * 10), 1 + Math.floor(r() * 28));
        emit(dept, grade, hired, '퇴사', left, weighted(r, LEAVE_REASONS));
      } else if (roll < 0.1) {
        emit(dept, grade, hired, '휴직');
      } else {
        emit(dept, grade, hired, '재직');
      }
    }
  }
  // 하반기 신규 입사자 12명 (온보딩 시나리오와 숫자를 맞춰요)
  const onboard = [
    ['개발', '사원', '2026-07-01'], ['개발', '사원', '2026-07-01'], ['개발', '대리', '2026-07-15'],
    ['영업', '사원', '2026-08-03'], ['영업', '대리', '2026-08-17'], ['고객지원', '사원', '2026-09-01'],
    ['고객지원', '사원', '2026-09-01'], ['생산·품질', '사원', '2026-09-14'], ['마케팅', '대리', '2026-10-05'],
    ['재무', '사원', '2026-10-12'], ['경영지원', '사원', '2026-11-02'], ['인사', '사원', '2026-11-16'],
  ];
  for (const [d, g, h] of onboard) emit(d, g, h, '재직');
  return csv(rows);
}

function recruitingCsv() {
  const r = rng(77124);
  const positions = [
    ['백엔드 개발자', '개발', 4], ['프론트엔드 개발자', '개발', 3], ['QA 엔지니어', '개발', 2],
    ['법인 영업 담당', '영업', 3], ['고객지원 상담원', '고객지원', 6], ['품질관리 담당', '생산·품질', 2],
    ['퍼포먼스 마케터', '마케팅', 1], ['회계 담당', '재무', 1], ['총무 담당', '경영지원', 1], ['HR 비즈니스 파트너', '인사', 1],
  ];
  const stages = ['서류', '면접', '오퍼', '입사'];
  const rows = [['포지션', '부서', '채용단계', '지원자수', '목표인원']];
  for (const [name, dept, target] of positions) {
    let n = target * (6 + Math.floor(r() * 8));
    for (const stage of stages) {
      rows.push([name, dept, stage, stage === '입사' ? Math.min(n, target) : n, target]);
      n = stage === '서류' ? Math.max(target + 1, Math.round(n * (0.35 + r() * 0.15))) : stage === '면접' ? Math.max(target, Math.round(n * (0.4 + r() * 0.2))) : Math.max(0, Math.round(n * (0.6 + r() * 0.35)));
    }
  }
  return csv(rows);
}

function trainingCsv() {
  const r = rng(5124);
  const courses = [
    ['직장 내 괴롭힘 예방(법정)', 1.0, 0.97], ['직장 내 성희롱 예방(법정)', 1.0, 0.96], ['개인정보 보호(법정)', 1.0, 0.93],
    ['정보보안 기본', 1.0, 0.9], ['산업안전보건(법정)', 0.7, 0.88], ['신규 입사자 온보딩', 0.15, 0.78], ['팀장 리더십 과정', 0.2, 0.66],
  ];
  const rows = [['과정', '부서', '대상자수', '이수자수']];
  for (const [course, cover, rate] of courses) {
    for (const [dept, headcount] of DEPTS) {
      const target = Math.max(1, Math.round(headcount * cover * (0.9 + r() * 0.2)));
      const done = Math.min(target, Math.round(target * Math.min(1, Math.max(0.3, rate + (r() - 0.5) * 0.18))));
      rows.push([course, dept, target, done]);
    }
  }
  return csv(rows);
}

// ───────────────────────── 문서 ─────────────────────────
const onboardingChecklist = () =>
  buildDocx({
    title: '신규 입사자 온보딩 체크리스트',
    author: 'Contoso 인사팀',
    blocks: [
      { p: 'Contoso 인사팀  |  개정 2026-11-16  |  적용 대상: 2026년 하반기 신규 입사자' },
      { h1: '1. 목적과 원칙' },
      { p: '신규 입사자가 입사 첫날부터 업무에 필요한 계정·장비·교육을 빠짐없이 받고, 3개월 안에 소속 팀에서 독립적으로 일할 수 있도록 담당 부서별 해야 할 일과 기한을 정리합니다.' },
      { bullets: ['모든 항목은 담당 부서가 완료 기준을 충족했을 때 체크합니다.', '지연이 예상되면 기한 전에 인사팀에 알리고 대체 일정을 정합니다.', '개인정보가 담긴 서류는 인사팀 지정 폴더에서만 다룹니다.'] },
      { h1: '2. 시점별 체크리스트' },
      {
        table: [
          ['시점', '할 일', '담당 부서', '기한', '완료 기준'],
          ['입사 전', '입사 서류 수령 및 확인(근로계약서, 4대 보험 신고 서류)', '인사팀', '입사 3영업일 전', '서류 누락 0건'],
          ['입사 전', '사번 부여 및 인사 시스템 등록', '인사팀', '입사 3영업일 전', '시스템에 사번 조회됨'],
          ['입사 전', '메일·메신저·그룹웨어 계정 발급, 보안 계정 설정', 'IT운영팀', '입사 2영업일 전', '계정 로그인 확인 완료'],
          ['입사 전', '노트북·모니터 등 장비 준비, 좌석 배정', '총무팀', '입사 2영업일 전', '장비 인수 체크'],
          ['첫날', '환영 안내(사무실, 출입증 발급, 근무 규칙 설명)', '인사팀', '입사 당일', '출입증 수령'],
          ['첫날', '보안 서약서 서명, 정보보안 기본 안내', '보안팀', '입사 당일', '서약서 보관'],
          ['첫날', '소속 팀 소개, 멘토(버디) 지정', '소속 팀(팀장)', '입사 당일', '멘토 지정 완료'],
          ['첫 주', '법정 의무교육 안내(개인정보 보호, 직장 내 괴롭힘 예방)', '인사팀', '입사 후 5영업일', '수강 신청 완료'],
          ['첫 주', '업무 도구 사용법 오리엔테이션', 'IT운영팀', '입사 후 5영업일', '참석 확인'],
          ['첫 주', '30-60-90일 목표 초안 작성', '소속 팀(팀장)', '입사 후 5영업일', '초안 공유됨'],
          ['첫 달', '법정 의무교육 이수', '인사팀', '입사 후 30일', '이수율 100%'],
          ['첫 달', '급여·복리후생 안내 및 신청(식대, 복지 포인트)', '재무팀', '입사 후 30일', '신청 내역 확인'],
          ['첫 달', '1:1 면담(적응 상황, 필요한 지원 확인)', '소속 팀(팀장)', '입사 후 30일', '면담 기록 보관'],
          ['3개월', '수습 평가 기준 안내 및 중간 점검', '인사팀', '입사 후 60일', '점검 완료'],
          ['3개월', '온보딩 만족도 설문 및 개선 사항 수렴', '인사팀', '입사 후 90일', '응답률 80% 이상'],
          ['3개월', '수습 종료 면담 및 정규 전환 의견 제출', '소속 팀(팀장)', '입사 후 90일', '의견서 제출'],
        ],
      },
      { h1: '3. 문의' },
      { p: '온보딩 일정과 담당 부서 관련 문의는 인사팀 온보딩 담당 메일함으로 보내 주세요.' },
    ],
  });

const rulesSummary = () =>
  buildDocx({
    title: '취업규칙 개정안 요약',
    author: 'Contoso 인사팀',
    blocks: [
      { p: '작성: Contoso 인사팀  |  검토 중인 개정안 요약 (확정 전)' },
      { h1: '주요 개정 사항' },
      { bullets: ['유연근무제: 코어타임(10~15시) 외 출퇴근 시간 선택 허용', '연차 사용 촉진: 분기별 사용 현황 안내 및 미사용 연차 계획서 제출', '재택근무: 주 2일 한도, 팀장 사전 승인', '징계 절차: 소명 기회 보장 및 처리 기한 명시'] },
      { h1: '시행 일정' },
      { table: [['단계', '내용', '시기'], ['의견 수렴', '전 직원 대상 설문', '12월 1주'], ['노사협의회', '개정안 협의', '12월 3주'], ['시행', '개정 취업규칙 공지', '내년 1월']] },
    ],
  });

const interviewSchedule = () =>
  buildDocx({
    title: '채용 면접 일정',
    author: 'Contoso 인사팀',
    blocks: [
      { p: '2026년 하반기 2차 채용 면접 일정  |  면접관은 직책 기준으로만 표기합니다.' },
      {
        table: [
          ['일자', '포지션', '면접 유형', '면접관 구성', '장소'],
          ['12/02(수)', '백엔드 개발자', '실무 면접', '개발팀장, 인사팀 담당자', '본사 5층 회의실 A'],
          ['12/03(목)', '고객지원 상담원', '1차 면접', '고객지원팀장, 인사팀 담당자', '본사 4층 회의실 B'],
          ['12/08(화)', '법인 영업 담당', '임원 면접', '영업본부장, 인사팀장', '본사 6층 대회의실'],
          ['12/10(목)', '회계 담당', '실무 면접', '재무팀장, 인사팀 담당자', '본사 5층 회의실 A'],
        ],
      },
      { p: '※ 일정은 지원자 사정에 따라 조정될 수 있습니다.' },
    ],
  });

const performanceGuide = () =>
  buildDocx({
    title: '2026 하반기 성과평가 운영 가이드',
    author: 'Contoso 인사팀',
    blocks: [
      { p: 'Contoso 인사팀  |  2026-11-16 공지  |  대상: 전 직원(수습 제외)' },
      { h1: '1. 운영 원칙' },
      { bullets: ['평가는 사전에 합의한 목표와 업무 결과를 기준으로 합니다.', '모든 단계는 아래 일정과 담당 부서를 따릅니다.', '평가 내용은 비공개이며, 시스템 밖에서 공유하지 않습니다.'] },
      { h1: '2. 일정과 담당 부서' },
      {
        table: [
          ['단계', '내용', '기간', '담당'],
          ['목표 설정 확인', '상반기 합의 목표 변경 여부 확인', '11/16(월) ~ 11/27(금)', '소속 팀(팀장)'],
          ['자기평가', '구성원이 성과와 역량을 스스로 작성', '12/01(화) ~ 12/07(월)', '구성원'],
          ['상호 피드백', '동료 피드백 요청 및 작성', '12/08(화) ~ 12/14(월)', '구성원'],
          ['평가자 평가', '팀장이 평가 의견 작성', '12/15(화) ~ 12/21(월)', '소속 팀(팀장)'],
          ['캘리브레이션', '부서 간 평가 기준 조율', '12/22(화) ~ 12/24(목)', '인사팀, 부서장'],
          ['결과 통보', '결과 확정 및 면담 진행', '01/12(화) ~ 01/16(금)', '소속 팀(팀장), 인사팀'],
        ],
      },
      { h1: '3. 인사팀 점검 항목' },
      { bullets: ['단계 시작 3영업일 전 구성원 안내 메일 발송', '기한 하루 전 미제출자 현황 확인 및 리마인드', '이의 신청 접수 창구 운영(결과 통보 후 5영업일)'] },
      { h1: '4. 문의' },
      { p: '성과평가 절차와 일정은 인사팀 성과평가 담당 메일함으로 문의하세요. 개인별 평가 내용은 문의 대상이 아닙니다.' },
    ],
  });

// ───────────────────────── 쓰기 ─────────────────────────
const FIXED = new Date('2026-11-20T10:00:00+09:00');
const touch = (p) => utimesSync(p, FIXED, FIXED);

if (argv.includes('--clean')) rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, '내부데이터'), { recursive: true });
mkdirSync(join(OUT, '참고자료'), { recursive: true });
mkdirSync(join(OUT, '보관함'), { recursive: true });

const files = [
  ['신규입사자 온보딩 체크리스트.docx', await onboardingChecklist()],
  ['취업규칙 개정안 요약.docx', await rulesSummary()],
  ['채용 면접 일정.docx', await interviewSchedule()],
  ['하반기 성과평가 운영 가이드.docx', await performanceGuide()],
  ['내부데이터/인원현황.csv', headcountCsv()],
  ['내부데이터/채용현황.csv', recruitingCsv()],
  ['내부데이터/교육이수.csv', trainingCsv()],
  ['참고자료/회사 소개.txt', 'Contoso는 스마트홈 기기를 만드는 가상의 회사입니다. (핸즈온 데모용)\r\n'],
  ['보관함/2025 하반기 교육 운영 결과.txt', '2025 하반기 교육 운영 결과 보관본 (데모용)\r\n'],
];
for (const [rel, data] of files) {
  const p = join(OUT, ...rel.split('/'));
  writeFileSync(p, data);
  touch(p);
}
for (const d of ['내부데이터', '참고자료', '보관함']) touch(join(OUT, d));
touch(OUT);
console.log(`샘플 데이터를 만들었어요: ${OUT}`);
for (const [rel] of files) console.log('  -', rel);
