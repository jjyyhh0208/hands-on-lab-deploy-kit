// 챌린지 ch-code-equipment-booking 캡처용 가상 데이터: 장비 3종(빔프로젝터·노트북·촬영 카메라)의 예약 현황 통합문서. 이름·시간은 모두 가상이에요.
// 실행: node sample-data/equipment-booking.mjs → 바탕 화면\핸즈온샘플\ 에 xlsx 저장 (OneDrive 에 올리고 Code 에 첨부해요)
import { mkdirSync, writeFileSync } from 'node:fs';
import { sampleDir } from '../lib/paths.mjs';
import { buildXlsx } from './xlsx.mjs';

export const WORKBOOK_NAME = '[장비예약] 장비 예약 현황.xlsx';
export const HEAD = ['날짜', '시작', '종료', '예약자'];

// 날짜·시간은 모두 "텍스트" 서식이에요(새로 입력한 값이 날짜·시간 값으로 바뀌지 않게)
export const SHEETS = {
  빔프로젝터: [
    ['12/9(수)', '09:00', '11:00', '박서윤'],
    ['12/9(수)', '14:00', '16:00', '최도윤'],
    ['12/10(목)', '09:00', '10:00', '이준호'],
    ['12/10(목)', '10:00', '12:00', '정민지'],
    ['12/10(목)', '14:00', '16:00', '한지우'],
    ['12/11(금)', '09:00', '12:00', '오세훈'],
    ['12/11(금)', '13:00', '15:00', '윤서아'],
  ],
  노트북: [
    ['12/9(수)', '10:00', '12:00', '강하준'],
    ['12/9(수)', '13:00', '17:00', '신유나'],
    ['12/10(목)', '09:00', '11:00', '김서준'],
    ['12/10(목)', '15:00', '17:00', '박민재'],
    ['12/11(금)', '09:00', '11:00', '조은서'],
    ['12/11(금)', '11:00', '13:00', '임도현'],
    ['12/11(금)', '14:00', '18:00', '배지안'],
  ],
  '촬영 카메라': [
    ['12/9(수)', '09:00', '12:00', '홍성민'],
    ['12/9(수)', '14:00', '15:00', '노승아'],
    ['12/10(목)', '09:00', '10:00', '문다은'],
    ['12/10(목)', '10:00', '12:00', '송재윤'],
    ['12/10(목)', '14:00', '17:00', '장예린'],
    ['12/11(금)', '10:00', '12:00', '권태양'],
    ['12/11(금)', '13:00', '16:00', '류지아'],
  ],
};

export async function buildWorkbook() {
  return buildXlsx({
    title: '장비 예약 현황',
    sheets: Object.entries(SHEETS).map(([name, rows]) => ({ name, rows: [HEAD, ...rows], widths: [14, 10, 10, 14], textCols: true })),
  });
}

// 파일 선택 창에서 방해 항목(decoys)이 되는 다른 엑셀 파일 2개 (가상)
const DECOYS = {
  '회의실 이용 현황.xlsx': [['날짜', '시간', '회의실', '예약자'], ['12/9(수)', '10:00~11:00', 'A회의실', '강하준'], ['12/10(목)', '14:00~15:00', 'B회의실', '신유나']],
  '비품 재고 목록.xlsx': [['품목', '수량', '위치'], ['A4 용지', 12, '2층 창고'], ['보드 마커', 30, '2층 창고']],
};

if (process.argv[1]?.endsWith('equipment-booking.mjs')) {
  const dir = sampleDir('장비예약');
  mkdirSync(dir, { recursive: true });
  const file = `${dir}\\${WORKBOOK_NAME}`;
  writeFileSync(file, await buildWorkbook());
  console.log(`저장: ${file}`);
  for (const [name, rows] of Object.entries(DECOYS)) {
    writeFileSync(`${dir}\\${name}`, await buildXlsx({ title: name.replace('.xlsx', ''), sheets: [{ name: '시트1', rows, widths: [14, 14, 14, 14] }] }));
    console.log(`저장: ${dir}\\${name}`);
  }
}
