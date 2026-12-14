// 주거 유형 분류: 실거래 응답에는 건물 유형 필드가 없어 단지명·전용면적으로만 추정한다.
// 근거가 약하면 지어내지 않고 "유형 미확인"으로 둔다. import 없는 순수 모듈이라
// tests/housing.test.mjs가 그대로 import해 검증한다.

export type HousingType =
  | "apartment"
  | "officetel"
  | "villa"
  | "multiplex"
  | "oneroom"
  | "unknown";

export const HOUSING_TYPE_LABELS: Record<HousingType, string> = {
  apartment: "아파트",
  officetel: "오피스텔",
  villa: "빌라/연립",
  multiplex: "다세대",
  oneroom: "원룸",
  unknown: "유형 미확인",
};

/** 조건에서 고를 수 있는 유형(미확인은 선택지가 아니라 항상 통과·표시). */
export const SELECTABLE_HOUSING_TYPES: HousingType[] = [
  "apartment",
  "officetel",
  "villa",
  "multiplex",
  "oneroom",
];

export interface HousingClassification {
  type: HousingType;
  label: string;
  /** 이름에 유형이 직접 적힌 경우 false, 면적·명칭 신호로 추정한 경우 true. */
  estimated: boolean;
  /** 분류 근거 한 줄. 화면에서 칩 옆·상세에 그대로 쓴다. */
  basis: string;
}

const result = (
  type: HousingType,
  estimated: boolean,
  basis: string,
): HousingClassification => ({
  type,
  label: HOUSING_TYPE_LABELS[type],
  estimated,
  basis,
});

/**
 * 단지명·전용면적(㎡)으로 주거 유형을 분류한다.
 * - 이름에 오피스텔/원룸/다세대/연립/빌라가 적혀 있으면 그 유형(확정 표기).
 * - 타워·레지던스·아파텔 명칭 + 전용 33㎡ 이하 → 오피스텔 추정.
 * - 전용 25㎡ 미만인데 명칭 신호가 없으면 소형 아파트일 수도 있어 미확인.
 * - 그 외는 아파트 실거래 자료에서 온 단지라 아파트로 본다(면적 미상 포함).
 */
export function classifyHousingType(
  name: string,
  areaSqm?: number | null,
): HousingClassification {
  const n = (name ?? "").replace(/\s+/g, "");
  const area =
    typeof areaSqm === "number" && Number.isFinite(areaSqm) && areaSqm > 0
      ? areaSqm
      : 0;

  if (/오피스텔/.test(n)) return result("officetel", false, "단지명에 오피스텔 표기");
  if (/원룸/.test(n)) return result("oneroom", false, "단지명에 원룸 표기");
  if (/다세대/.test(n)) return result("multiplex", false, "단지명에 다세대 표기");
  if (/연립|빌라|타운하우스|다가구/.test(n))
    return result("villa", false, "단지명에 연립·빌라 표기");

  const towerLike = /타워|레지던스|아파텔|스위트/.test(n);
  if (towerLike && area > 0 && area <= 33) {
    return result(
      "officetel",
      true,
      `타워형 명칭 + 전용 ${area}㎡ 소형이라 오피스텔로 추정`,
    );
  }
  if (area > 0 && area < 25) {
    return result(
      "unknown",
      true,
      `전용 ${area}㎡ 소형이라 오피스텔·소형 아파트 구분이 안 돼요`,
    );
  }
  if (towerLike && area === 0) {
    return result("unknown", true, "타워형 명칭이지만 면적을 몰라 구분이 안 돼요");
  }
  return result("apartment", false, "아파트 실거래 자료의 단지");
}

/** 칩 표기: "아파트" / "오피스텔 추정" / "유형 미확인". */
export function housingTypeChipText(c: HousingClassification): string {
  return c.estimated && c.type !== "unknown" ? `${c.label} 추정` : c.label;
}

/**
 * 유형 필터 통과 여부. 선택이 비어 있으면 전체 통과(기존 조건 호환 기본값).
 * 유형 미확인은 숨기지 않고 통과시키되 화면에 미확인으로 표시한다.
 */
export function housingTypeMatches(
  c: HousingClassification,
  selected: HousingType[] | undefined,
): boolean {
  if (!selected || selected.length === 0) return true;
  if (c.type === "unknown") return true;
  return selected.includes(c.type);
}

/** 오피스텔·원룸 등 아파트 전제(대출·세금)가 달라지는 유형인가. */
export function needsNonApartmentCaution(c: HousingClassification): boolean {
  return c.type === "officetel" || c.type === "oneroom";
}

export const NON_APARTMENT_CAUTION =
  "오피스텔·원룸은 아파트와 대출 한도·취득세·주택 수 산정 전제가 달라요. " +
  "필요현금·부족액은 아파트 전제 추정치라 실제와 다를 수 있어요.";
