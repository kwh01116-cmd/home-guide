// 후보 카드 메타 스펙 행의 순수 환산 (목업 B안).
// 면적은 ㎡+평 병기, 준공연도는 경과 연수로 번역한다.

/** 1평 = 3.3058㎡ (candidateAnalysis·find 환산과 동일) */
const SQM_PER_PYEONG = 3.3058;

/** 전용면적 평 환산 표기. 면적이 없으면 null. */
export function pyeongText(areaSqm: number): string | null {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) return null;
  return `${(areaSqm / SQM_PER_PYEONG).toFixed(1)}평`;
}

/** 준공연도를 경과 연수로 번역. 미래·미입력이면 null. */
export function buildElapsedText(
  buildYear: number | null | undefined,
  currentYear: number = new Date().getFullYear(),
): string | null {
  if (!buildYear || !Number.isFinite(buildYear)) return null;
  const elapsed = currentYear - buildYear;
  return elapsed > 0 ? `${elapsed}년 경과` : null;
}
