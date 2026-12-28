// 조회 신선도 표기 단일 창구 (B3 데이터 신뢰 다듬기).
//
// 화면마다 달랐던 stale 표기를 하나로 맞춘다:
// - 신선한 결과: "12월 28일 14:30 조회" (데이터 층 명사형)
// - 이전 결과:   "이전 조회 결과 · 12월 28일 14:30 조회"
// 시각을 모르면 "조회 시각 확인 필요"로 명시한다(빈칸·미확인으로 뭉개지 않음).
// 날짜 표기 규칙 자체는 src/format.ts가 단일 창구다(D2).

import { formatDateKo } from "./format.ts";

function kstParts(iso: string | null | undefined): {
  month: number;
  day: number;
  hh: string;
  mm: string;
} | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const kst = new Date(ms + 9 * 60 * 60 * 1000);
  return {
    month: kst.getUTCMonth() + 1,
    day: kst.getUTCDate(),
    hh: String(kst.getUTCHours()).padStart(2, "0"),
    mm: String(kst.getUTCMinutes()).padStart(2, "0"),
  };
}

/** "12월 28일 14:30 조회". 시각을 모르면 "조회 시각 확인 필요". */
export function fetchedAtLabel(iso: string | null | undefined): string {
  const parts = kstParts(iso);
  if (!parts) return "조회 시각 확인 필요";
  return `${parts.month}월 ${parts.day}일 ${parts.hh}:${parts.mm} 조회`;
}

/** stale면 "이전 조회 결과 · …", 아니면 조회 시각만. */
export function freshnessLabel(
  iso: string | null | undefined,
  stale: boolean | undefined,
): string {
  return stale
    ? `이전 조회 결과 · ${fetchedAtLabel(iso)}`
    : fetchedAtLabel(iso);
}

/** 날짜만 필요한 자리용 "12월 28일 조회" / stale 접두 포함 (D2 날짜 규칙). */
export function fetchedDateLabel(
  iso: string | null | undefined,
  stale?: boolean,
): string {
  // fetchedAtLabel과 같은 KST 기준 날짜를 쓴다(UTC 원문 날짜와 어긋나지 않게).
  const parts = kstParts(iso);
  if (!parts) return stale ? "이전 조회 결과" : "";
  const date = formatDateKo(
    `2000-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`,
  );
  return stale ? `이전 조회 결과 · ${date} 조회` : `${date} 조회`;
}
