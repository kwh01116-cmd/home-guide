// D2 금액·날짜 표기 통일 (검수 중요 11): 규칙은 src/format.ts 한 곳.
// 같은 숫자가 화면마다 다르게 보이면 여기서 잡는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatMan,
  formatManExact,
  formatManFull,
  formatManCompact,
  formatWonShort,
  formatManDecimal,
  formatManDecimalCompact,
  formatWonRounded,
  formatDateKo,
  formatDateKoYear,
  formatDateShort,
  formatDateShortYear,
  formatDateRangeShort,
  formatDateTimeShort,
  formatYearMonthShort,
  formatDday,
  formatDdayLabel,
} from "../src/format.ts";
import { formatEokMan } from "../src/calc.ts";
import { formatManWon } from "../src/jeonseCalc.ts";
import { formatReceiptMan } from "../src/receipt.ts";
import { formatWonShort as rentsWonShort } from "../src/rents.ts";

test("기본형: 1억 이상 소수 억(최대 2자리·끝 0 제거), 미만 콤마 만원", () => {
  assert.equal(formatMan(55_000), "5.5억");
  assert.equal(formatMan(56_500), "5.65억");
  assert.equal(formatMan(50_000), "5억");
  assert.equal(formatMan(19_999), "2억"); // 1.9999억 → 2.00 → 끝 0 제거
  assert.equal(formatMan(5_000), "5,000만원");
  assert.equal(formatMan(0), "0만원");
  assert.equal(formatMan(-12_345), "-1.23억");
  assert.equal(formatMan(Number.NaN), "-");
});

test("정확형: 억+만원 병기(붙임 공백), 딱 떨어지면 억원", () => {
  assert.equal(formatManExact(55_000), "5억\u00a05,000만원");
  assert.equal(formatManExact(50_000), "5억원");
  assert.equal(formatManExact(5_000), "5,000만원");
  assert.equal(formatManExact(0), "0만원");
  assert.equal(formatManExact(-12_345), "-1억\u00a02,345만원");
});

test("옛 이름 별칭이 전부 같은 규칙이다 (형제 갈라짐 방지)", () => {
  for (const man of [0, 5_000, 18_724, 50_000, 55_000, 123_456]) {
    assert.equal(formatEokMan(man), formatManExact(man));
    assert.equal(formatManWon(man), formatManExact(man));
    assert.equal(formatReceiptMan(man), formatManExact(man));
  }
  assert.equal(rentsWonShort(34_700_000), formatWonShort(34_700_000));
});

test("입력 환산 보조·문구 생략형·원 단위", () => {
  assert.equal(formatManFull(70_000), "70,000만원");
  assert.equal(formatManCompact(5_500), "5,500만");
  assert.equal(formatManCompact(55_000), "5.5억");
  assert.equal(formatWonShort(34_700_000), "3,470만원");
  assert.equal(formatWonShort(149_000), "14.9만원");
  assert.equal(formatWonShort(550_000_000), "5.5억");
  assert.equal(formatWonShort(null), "공고문 원문 보기");
});

test("소수 만원형·원 반올림: 월 이자 자리, 값은 그대로", () => {
  assert.equal(formatManDecimal(32.5), "32.5만원");
  assert.equal(formatManDecimal(60), "60만원");
  assert.equal(formatManDecimal(1234.5), "1,234.5만원");
  assert.equal(formatManDecimalCompact(32.5), "32.5만");
  assert.equal(formatWonRounded(611_325), "61만원");
  assert.equal(formatWonRounded(8_500), "8,500원");
});

test("날짜: 본문형·연도형·좁은형·기간·연월", () => {
  assert.equal(formatDateKo("2026-12-28"), "12월 28일");
  assert.equal(formatDateKoYear("2026-12-28"), "2026년 12월 28일");
  assert.equal(formatDateShort("2026-01-05"), "1.5"); // 앞자리 0 없음
  assert.equal(formatDateRangeShort("2026-12-22", "2026-12-26"), "12.22~12.26");
  assert.equal(formatDateRangeShort("2026-12-22", "2026-12-22"), "12.22 하루");
  assert.equal(formatDateRangeShort(null, null), "일정 미확인");
  assert.equal(formatDateTimeShort("2026-12-20T23:00"), "12.20 23:00");
  assert.equal(formatYearMonthShort("2026-11-20"), "26.11");
  assert.equal(formatDateShortYear("2026-12-28"), "26.12.28");
  assert.equal(formatDateShortYear("2026-01-05"), "26.1.5");
  assert.equal(formatDateKo("깨진값"), "");
  assert.equal(formatDateKo(null), "");
});

test("D-day: 본문 라벨은 오늘/내일, 숫자칸은 D-0 허용", () => {
  assert.equal(formatDdayLabel(0, "접수 마감"), "오늘 접수 마감");
  assert.equal(formatDdayLabel(1, "접수 마감"), "내일 접수 마감");
  assert.equal(formatDdayLabel(3, "접수 마감"), "접수 마감 D-3");
  assert.equal(formatDday(0), "D-0");
  assert.equal(formatDday(-2), "D-0");
});
