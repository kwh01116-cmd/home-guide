// 금액·날짜 표기 단일 창구 (D2, 검수 중요 11).
//
// 탭마다 갈라져 있던 포맷터 5종·날짜 표기 5종을 여기로 모은다.
// 화면 코드는 이 모듈만 쓰고, 옛 이름(formatManWon 등)은 각 모듈이
// 여기서 다시 내보내는 별칭이라 규칙이 형제끼리 갈라지지 않는다.
//
// ── 금액 규칙 (입력은 만원 단위, 숫자 값 자체는 바꾸지 않는다) ──
// 1. 기본형 formatMan — 가격·한도·예산처럼 바로 읽는 자리.
//    1억 이상은 소수 억(최대 2자리, 끝 0 제거): 55,000만 → "5.5억",
//    56,500만 → "5.65억", 50,000만 → "5억".
//    1억 미만은 천단위 콤마 + 만원: 5,000만 → "5,000만원".
// 2. 정확형 formatManExact — 계산 결과·합계·부족액처럼 만원 단위까지
//    정확해야 하는 자리. 억+만원 병기, 사이는 줄바꿈 방지 붙임 공백:
//    55,000만 → "5억 5,000만원", 50,000만 → "5억원", 5,000만 → "5,000만원".
// 3. 입력 환산 보조 formatManFull — 입력값 옆에서 만원 전체를 보여주는
//    보조 표기 전용: 70,000만 → "70,000만원". 본문 금액에는 쓰지 않는다.
// 4. 문구 속 생략형 formatManCompact — 가이드 문장 안에서 단위를 줄이는
//    자리(fact 치환) 전용: 5,500만 → "5,500만", 1억 이상은 기본형과 같다.
// 5. 소수 만원형 formatManDecimal — 월 이자·월세처럼 소수 1자리 만원이
//    뜻을 갖는 자리: 32.5 → "32.5만원", 60 → "60만원". 생략형은
//    formatManDecimalCompact("32.5만").
// 원 단위 입력(청약 보증금·월세)은 formatWonShort가 같은 규칙으로 바꾼다.
// 원 단위 계산 결과(월 이자 등)는 formatWonRounded로 만원 반올림한다.
//
// ── 날짜 규칙 ──
// - 본문: "12월 28일" (formatDateKo). 조회 시각은 B3 고정 문장과 같은
//   "12월 28일 14:30 조회" (freshness.ts가 이 모듈을 쓴다).
// - 연도가 뜻을 바꾸는 자리(기준일 고지·옛 거래일): "2026년 12월 28일"
//   (formatDateKoYear).
// - 칩·표·기간처럼 좁은 자리: "12.28", 기간 "12.22~12.26"
//   (formatDateShort / formatDateRangeShort). 앞자리 0은 붙이지 않는다.
// - 표에서 연도가 뜻을 바꾸는 계약일: "26.12.28" (formatDateShortYear).
// - D-day: 본문 라벨은 "오늘 마감·내일 마감·D-3"처럼 말로 풀고
//   (formatDdayLabel), 요약 숫자칸만 "D-0"까지 허용한다(formatDday).
// ISO 원문("2026-12-28")을 화면에 그대로 찍지 않는다.

const NBSP = "\u00a0";

/** 소수 억 문자열: 5.5 / 5.65 / 5 (끝 0·점 제거) */
function eokText(absMan: number): string {
  const eok = absMan / 10_000;
  if (Number.isInteger(eok)) return String(eok);
  return eok.toFixed(2).replace(/\.?0+$/, "");
}

/** 기본형: 70,000 → "7억", 56,500 → "5.65억", 5,000 → "5,000만원" */
export function formatMan(man: number): string {
  if (!Number.isFinite(man)) return "-";
  const sign = man < 0 ? "-" : "";
  const abs = Math.abs(Math.round(man));
  if (abs >= 10_000) return `${sign}${eokText(abs)}억`;
  return `${sign}${abs.toLocaleString("ko-KR")}만원`;
}

/** 정확형: 55,000 → "5억 5,000만원", 50,000 → "5억원", 5,000 → "5,000만원" */
export function formatManExact(man: number): string {
  if (!Number.isFinite(man)) return "-";
  const sign = man < 0 ? "-" : "";
  const abs = Math.abs(Math.round(man));
  const eok = Math.floor(abs / 10_000);
  const rest = abs % 10_000;
  if (!eok) return `${sign}${rest.toLocaleString("ko-KR")}만원`;
  if (!rest) return `${sign}${eok}억원`;
  return `${sign}${eok}억${NBSP}${rest.toLocaleString("ko-KR")}만원`;
}

/** 입력 환산 보조 전용: 70,000 → "70,000만원" */
export function formatManFull(man: number): string {
  if (!Number.isFinite(man)) return "-";
  return `${Math.round(man).toLocaleString("ko-KR")}만원`;
}

/** 문구 속 생략형(fact 치환 전용): 5,500 → "5,500만", 55,000 → "5.5억" */
export function formatManCompact(man: number): string {
  if (!Number.isFinite(man)) return "-";
  const sign = man < 0 ? "-" : "";
  const abs = Math.abs(Math.round(man));
  if (abs >= 10_000) return `${sign}${eokText(abs)}억`;
  return `${sign}${abs.toLocaleString("ko-KR")}만`;
}

/** 소수 만원형: 32.5 → "32.5만원", 60 → "60만원", 1234.5 → "1,234.5만원" */
export function formatManDecimal(man: number | null): string {
  if (man === null || !Number.isFinite(man)) return "-";
  const rounded = Math.round(man * 10) / 10;
  return `${rounded.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만원`;
}

/** 소수 만원 생략형: 32.5 → "32.5만", 60 → "60만" */
export function formatManDecimalCompact(man: number | null): string {
  if (man === null || !Number.isFinite(man)) return "-";
  const rounded = Math.round(man * 10) / 10;
  return `${rounded.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만`;
}

/** 원 단위 계산 결과: 만원 반올림. 611325 → "61만원", 8500 → "8,500원" */
export function formatWonRounded(won: number): string {
  if (!Number.isFinite(won)) return "-";
  if (Math.abs(won) < 10_000) return `${Math.round(won).toLocaleString("ko-KR")}원`;
  return `${Math.round(won / 10_000).toLocaleString("ko-KR")}만원`;
}

/** 원 단위 짧은 표기: 34700000 → "3,470만원", 149000 → "14.9만원", 550000000 → "5.5억" */
export function formatWonShort(won: number | null): string {
  if (won === null || !Number.isFinite(won) || won <= 0) return "공고문 원문 보기";
  const man = won / 10_000;
  if (man >= 10_000) return formatMan(man);
  const rounded = Math.round(man * 10) / 10;
  return `${rounded.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만원`;
}

// ── 날짜 ──

interface DateParts {
  year: number;
  month: number;
  day: number;
}

/** "2026-12-28" 또는 ISO 일시 앞부분에서 날짜를 뽑는다. 깨진 값이면 null. */
function dateParts(iso: string | null | undefined): DateParts | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** 본문형: "2026-12-28" → "12월 28일". 깨진 값이면 빈 문자열. */
export function formatDateKo(iso: string | null | undefined): string {
  const p = dateParts(iso);
  return p ? `${p.month}월 ${p.day}일` : "";
}

/** 연도 포함형: "2026-12-28" → "2026년 12월 28일". 깨진 값이면 빈 문자열. */
export function formatDateKoYear(iso: string | null | undefined): string {
  const p = dateParts(iso);
  return p ? `${p.year}년 ${p.month}월 ${p.day}일` : "";
}

/** 좁은 자리형: "2026-12-28" → "12.28". 깨진 값이면 빈 문자열. */
export function formatDateShort(iso: string | null | undefined): string {
  const p = dateParts(iso);
  return p ? `${p.month}.${p.day}` : "";
}

/**
 * 기간 짧은 표기: "12.22~12.26" / 같은 날 "12.22 하루" /
 * 시작만 "12.22부터" / 마감만 "~12.26" / 둘 다 없으면 "일정 미확인".
 */
export function formatDateRangeShort(
  begin: string | null | undefined,
  end: string | null | undefined,
): string {
  const b = formatDateShort(begin);
  const e = formatDateShort(end);
  if (b && e) return begin === end ? `${b} 하루` : `${b}~${e}`;
  if (b) return `${b}부터`;
  if (e) return `~${e}`;
  return "일정 미확인";
}

/** 표 계약일형: "2026-12-28" → "26.12.28". 깨진 값이면 빈 문자열. */
export function formatDateShortYear(iso: string | null | undefined): string {
  const p = dateParts(iso);
  return p ? `${String(p.year).slice(2)}.${p.month}.${p.day}` : "";
}

/** 연·월 좁은형(카드): "2026-11-20" → "26.11". 깨진 값이면 빈 문자열. */
export function formatYearMonthShort(iso: string | null | undefined): string {
  const p = dateParts(iso);
  return p ? `${String(p.year).slice(2)}.${String(p.month).padStart(2, "0")}` : "";
}

/** 일시 짧은 표기: "2026-12-20T23:00" → "12.20 23:00". 시각이 없으면 날짜만. */
export function formatDateTimeShort(iso: string | null | undefined): string {
  const date = formatDateShort(iso);
  if (!date) return "";
  const m = /T(\d{2}):(\d{2})/.exec(iso ?? "");
  return m ? `${date} ${m[1]}:${m[2]}` : date;
}

/** 요약 숫자칸용 D-day: 3 → "D-3", 당일 0 → "D-0", 지난 날도 D-0으로 막는다. */
export function formatDday(daysLeft: number): string {
  return `D-${Math.max(0, Math.round(daysLeft))}`;
}

/**
 * 본문 라벨용 D-day: 당일 "오늘 {noun}", 전날 "내일 {noun}", 그 외 "{noun} D-3".
 * 지난 날(음수)은 호출부가 따로 처리한다.
 */
export function formatDdayLabel(daysLeft: number, noun: string): string {
  if (daysLeft === 0) return `오늘 ${noun}`;
  if (daysLeft === 1) return `내일 ${noun}`;
  return `${noun} D-${daysLeft}`;
}
