// 청년안심주택(서울 전용) 접힘 패널용 검수 정적 데이터 + 자격 3분 판정.
//
// 공식 API가 없어 soco.seoul.go.kr 청년안심주택 플랫폼 모집공고 게시판을
// 인덱스로 삼아 검수한 공고만 레포에 넣어 서빙한다. 금액(보증금·월세)은
// 첨부 공고문 PDF 안에 있어 검수 전이면 null로 두고 지어내지 않는다.
// 모집 종료일이 지난 공고는 클라이언트 날짜 기준으로 자동 숨김한다.

export interface YouthNotice {
  id: string;
  /** 단지·공고 이름 (예: "교대역 도무스서초 최초모집") */
  name: string;
  /** 공급 구분 배지 */
  kind: "민간임대" | "공공임대";
  /** 공급 형태 한 줄 (예: "공공지원민간임대") */
  supplyLabel: string;
  address: string;
  /** 가장 가까운 역·출구 */
  station: string;
  /** 이번 모집 세대수 */
  totalUnits: number;
  specialUnits: number;
  generalUnits: number;
  /** 청약신청 시작 (KST, "2026-12-16T09:00") */
  applyBegin: string;
  /** 청약신청 종료 (KST, "2026-12-20T23:00") */
  applyEnd: string;
  /** 접수처 (사업자 사이트) */
  applyUrl: string;
  /** soco 모집공고 원문 */
  sourceUrl: string;
  /** 사업주체. 미검수면 null */
  operator: string | null;
  /** 보증금(만원). 공고문 PDF 미검수면 null */
  depositMan: number | null;
  /** 월세(만원). 공고문 PDF 미검수면 null */
  monthlyMan: number | null;
  /** 검수한 날짜 ("2026-12-17") */
  verifiedAt: string;
}

/** soco 청년안심주택 모집공고 게시판 */
export const YOUTH_BOARD_URL =
  "https://soco.seoul.go.kr/youth/bbs/BMSR00015/list.do?menuNo=400008";

/**
 * 2026-12-17 검수 기준 살아있는 공고.
 * 금액은 첨부 공고문 PDF 안에 있어 미검수 — null 유지, 화면은
 * "금액은 공고문 확인"으로 표시한다.
 */
export const YOUTH_NOTICES: YouthNotice[] = [
  {
    id: "domus-seocho-6930",
    name: "교대역 도무스서초 최초모집",
    kind: "민간임대",
    supplyLabel: "공공지원민간임대",
    address: "서울 서초구 서초동 1673-3",
    station: "교대역 5번 출구",
    totalUnits: 42,
    specialUnits: 9,
    generalUnits: 33,
    applyBegin: "2026-12-16T09:00",
    applyEnd: "2026-12-20T23:00",
    applyUrl: "https://domussc.com",
    sourceUrl:
      "https://soco.seoul.go.kr/youth/bbs/BMSR00015/view.do?boardId=6930&menuNo=400008",
    operator: "세움그룹",
    depositMan: null,
    monthlyMan: null,
    verifiedAt: "2026-12-17",
  },
  {
    id: "hanyoung-stay-6931",
    name: "마장역 한영스테이 추가모집",
    kind: "민간임대",
    supplyLabel: "공공지원민간임대 추가공급",
    address: "서울 성동구 마장동 783-5",
    station: "마장역 3번 출구",
    totalUnits: 8,
    specialUnits: 3,
    generalUnits: 5,
    applyBegin: "2026-12-16T00:00",
    applyEnd: "2026-12-17T23:00",
    applyUrl: "https://hy-stay.com",
    sourceUrl:
      "https://soco.seoul.go.kr/youth/bbs/BMSR00015/view.do?boardId=6931&menuNo=400008&optn1=2026-12-10",
    operator: null,
    depositMan: null,
    monthlyMan: null,
    verifiedAt: "2026-12-17",
  },
];

/** 마감 임박으로 세는 기준 일수 */
export const YOUTH_CLOSING_SOON_DAYS = 7;

/** 특별공급 순자산 기준(만원). 브릭스 방배 공고문 확인값. */
export const YOUTH_ASSET_CAP_MAN = {
  /** 청년 */
  youth: 25_100,
  /** 신혼 */
  newlywed: 34_500,
} as const;

function dateOnly(isoDateTime: string): string {
  return isoDateTime.slice(0, 10);
}

/** 오늘(KST 날짜 "YYYY-MM-DD") 기준 마감까지 남은 일수. 마감 당일 0. */
export function youthDDay(applyEnd: string, today: string): number {
  const end = Date.parse(`${dateOnly(applyEnd)}T00:00:00Z`);
  const now = Date.parse(`${dateOnly(today)}T00:00:00Z`);
  return Math.round((end - now) / 86_400_000);
}

export function youthDDayLabel(applyEnd: string, today: string): string {
  const d = youthDDay(applyEnd, today);
  return d <= 0 ? "오늘 마감" : `D-${d}`;
}

/** 요약 행·핵심 숫자용 D-n 표기 (마감 당일 D-0) */
export function youthDDayShort(applyEnd: string, today: string): string {
  return `D-${Math.max(0, youthDDay(applyEnd, today))}`;
}

/**
 * 모집 종료일이 지나지 않은 공고만, 마감 임박 순으로.
 * 종료일이 지난 공고는 낡은 데이터가 거짓말하지 않게 자동 숨김한다.
 */
export function liveYouthNotices(
  notices: YouthNotice[],
  today: string,
): YouthNotice[] {
  return notices
    .filter((n) => youthDDay(n.applyEnd, today) >= 0)
    .sort((a, b) => a.applyEnd.localeCompare(b.applyEnd));
}

/** 보증금 대비 본인 현금 부족액(만원). 금액 미검수면 null. */
export function youthDepositShortageMan(
  depositMan: number | null,
  cashMan: number,
): number | null {
  if (depositMan === null) return null;
  return Math.max(0, depositMan - Math.max(0, cashMan));
}

export interface YouthEligibilityInput {
  /** 만 나이 */
  ageYears?: number;
  /** 보유 주택 수 */
  homeCount?: number;
  /** 순자산(만원) */
  netAssetsMan?: number;
  /** 신혼 여부. 판단 재료가 없으면 undefined */
  newlywed?: boolean;
}

export type YouthVerdictKind =
  | "special-possible"
  | "general-only"
  | "basic-ineligible"
  | "check";

export interface YouthVerdict {
  kind: YouthVerdictKind;
  /** 결론 1줄. 자격 확정 선언은 하지 않는다. */
  headline: string;
  /** 근거 한 줄 */
  detail: string;
  /** 비어 있어 판정을 보류한 입력 라벨 */
  missing: string[];
  /** 적용한 순자산 기준(만원). 기준을 정할 수 없으면 null */
  assetCapMan: number | null;
  /** 자산 기준 구분 ("청년" | "신혼" | null) */
  assetBasis: "청년" | "신혼" | null;
}

/**
 * 자격 3분 판정: 특별 가능권 / 특별 불가·일반 가능 쪽 / 기본자격 불가 쪽.
 * 기본자격은 만 19~39세·무주택, 특별공급만 소득·자산 기준이 붙는다.
 * 소득 120% 기준 금액은 확정값이 없어 판정에 쓰지 않고 공고문 확인으로
 * 남긴다. 미입력 항목이 있으면 해당 판정은 "확인 필요"로 보류한다.
 */
export function evaluateYouthEligibility(
  input: YouthEligibilityInput,
): YouthVerdict {
  const { ageYears, homeCount, netAssetsMan, newlywed } = input;

  if (ageYears !== undefined && (ageYears < 19 || ageYears > 39)) {
    return {
      kind: "basic-ineligible",
      headline: "기본자격 불가 쪽이에요",
      detail: `만 ${ageYears}세 — 청년안심주택 기본자격은 만 19~39세예요.`,
      missing: [],
      assetCapMan: null,
      assetBasis: null,
    };
  }
  if (homeCount !== undefined && homeCount > 0) {
    return {
      kind: "basic-ineligible",
      headline: "기본자격 불가 쪽이에요",
      detail: "보유 주택이 있으면 무주택 요건에 걸려요.",
      missing: [],
      assetCapMan: null,
      assetBasis: null,
    };
  }

  const missingBasic: string[] = [];
  if (ageYears === undefined) missingBasic.push("만 나이");
  if (homeCount === undefined) missingBasic.push("보유 주택 수");
  if (missingBasic.length > 0) {
    return {
      kind: "check",
      headline: "자격 확인 필요",
      detail: `${missingBasic.join("·")} 입력이 비어 있어요. 기본자격은 만 19~39세·무주택이에요.`,
      missing: missingBasic,
      assetCapMan: null,
      assetBasis: null,
    };
  }

  // 기본자격은 통과권. 특별공급 자산 기준은 신혼 여부에 따라 갈린다.
  if (netAssetsMan === undefined) {
    const missing = ["순자산"];
    if (newlywed === undefined) missing.push("혼인 상태");
    return {
      kind: "check",
      headline: "기본자격은 가능권, 특별공급은 확인 필요",
      detail: `${missing.join("·")} 입력이 비어 있어요. 특별공급만 소득·자산 기준이 붙고, 일반공급은 기본자격으로 신청할 수 있어요.`,
      missing,
      assetCapMan:
        newlywed === undefined
          ? null
          : newlywed
            ? YOUTH_ASSET_CAP_MAN.newlywed
            : YOUTH_ASSET_CAP_MAN.youth,
      assetBasis:
        newlywed === undefined ? null : newlywed ? "신혼" : "청년",
    };
  }

  // 신혼 여부를 몰라도 양쪽 기준 모두 같은 결론이면 판정할 수 있다.
  if (newlywed === undefined) {
    if (netAssetsMan <= YOUTH_ASSET_CAP_MAN.youth) {
      return specialPossible(YOUTH_ASSET_CAP_MAN.youth, "청년");
    }
    if (netAssetsMan > YOUTH_ASSET_CAP_MAN.newlywed) {
      return generalOnly(YOUTH_ASSET_CAP_MAN.newlywed, "신혼");
    }
    return {
      kind: "check",
      headline: "기본자격은 가능권, 특별공급은 확인 필요",
      detail:
        "혼인 상태 입력이 비어 있어요. 순자산 기준이 청년과 신혼에서 달라요.",
      missing: ["혼인 상태"],
      assetCapMan: null,
      assetBasis: null,
    };
  }

  const assetBasis = newlywed ? "신혼" : "청년";
  const assetCapMan = newlywed
    ? YOUTH_ASSET_CAP_MAN.newlywed
    : YOUTH_ASSET_CAP_MAN.youth;
  return netAssetsMan <= assetCapMan
    ? specialPossible(assetCapMan, assetBasis)
    : generalOnly(assetCapMan, assetBasis);
}

function specialPossible(
  assetCapMan: number,
  assetBasis: "청년" | "신혼",
): YouthVerdict {
  return {
    kind: "special-possible",
    headline: "특별공급 가능권이에요",
    detail: `순자산이 ${assetBasis} 기준 안쪽이에요. 소득 기준은 공고문 확인 필요해요.`,
    missing: [],
    assetCapMan,
    assetBasis,
  };
}

function generalOnly(
  assetCapMan: number,
  assetBasis: "청년" | "신혼",
): YouthVerdict {
  return {
    kind: "general-only",
    headline: "특별은 어렵고 일반공급 가능 쪽이에요",
    detail: `순자산이 ${assetBasis} 특별공급 기준을 넘어요. 일반공급은 소득·자산 기준 없이 기본자격으로 신청할 수 있어요.`,
    missing: [],
    assetCapMan,
    assetBasis,
  };
}
