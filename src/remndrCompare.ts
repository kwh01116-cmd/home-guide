// 무순위 분양가 비교 — 클라이언트 순수 로직 + 조회.
// 서버(POST /api/remndr-compare)가 같은 단지·인근 단지·전세 기준을
// 계산해 주고, 여기서는 배지 문구와 인근 신축 분양가(청약 목록에서
// 바로 계산, 추가 조회 없음)를 맡는다.
// 신청 가능한 무순위 카드는 목록에 오르면 스크롤 없이 조회를 시작한다
// (C1 — 검수 중요 3: 스크롤해야 판정이 시작되던 문제). 접수 끝난
// 공고는 카드가 보일 때 부른다. 동시 조회는 아래 상한으로 묶고, 같은
// 공고는 세션 안에서 재사용한다.

import { evaluateCandidate, formatMan, type Conditions } from "./calc.ts";
import type { ApplyhomeNotice } from "./rents";
import { entryFromAddress, premiseRegionForSido } from "./regions.ts";
import { serverErrorCode, userFacingErrorMessage } from "./userError.ts";

export interface RemndrCompareBasis {
  name: string;
  dong: string;
  buildYear: number | null;
  count: number;
  medianMan: number;
  minMan: number;
  maxMan: number;
  latestDate: string;
  months: number;
}

export interface RemndrCompare {
  areaSqm: number;
  priceMinMan: number;
  priceMaxMan: number;
  dong: string;
  same: RemndrCompareBasis | null;
  nearby: RemndrCompareBasis[];
  jeonse: (RemndrCompareBasis & { kind: "same" | "nearby" }) | null;
}

export interface RemndrCompareResult {
  compare: RemndrCompare | null;
  source: string;
  fetchedAt: string;
  district: string;
  /** 일부 달 조회 실패 시 빠진 달 수 */
  failedMonths: number;
}

/** 분양가와 기준 중앙값의 차이. 범위 분양가면 차이도 범위로 낸다. */
export interface PriceDiff {
  /** 분양가 - 기준 (만원). 음수면 분양가가 낮다 */
  diffMinMan: number;
  diffMaxMan: number;
  pctMin: number;
  pctMax: number;
}

export function priceDiff(
  priceMinMan: number,
  priceMaxMan: number,
  basisMan: number,
): PriceDiff {
  const pct = (price: number) =>
    Math.round(((price - basisMan) / basisMan) * 100);
  return {
    diffMinMan: priceMinMan - basisMan,
    diffMaxMan: priceMaxMan - basisMan,
    pctMin: pct(priceMinMan),
    pctMax: pct(priceMaxMan),
  };
}

/** "-37%" 또는 "+22~26%" 형태. 부호는 항상 붙인다. */
export function formatDiffPct(diff: PriceDiff): string {
  const signed = (pct: number) => `${pct > 0 ? "+" : ""}${pct}%`;
  if (diff.pctMin === diff.pctMax) return signed(diff.pctMin);
  // 양수 범위만 부호를 앞에 한 번: +22~26%. 음수·혼합은 각각 붙인다.
  if (diff.pctMin > 0) return `+${diff.pctMin}~${diff.pctMax}%`;
  return `${diff.pctMin}~${signed(diff.pctMax)}`;
}

/** "2.9억 싸요" / "3.2억~3.72억 비싸요" 형태의 쉬운 말 차이. */
export function formatDiffWords(diff: PriceDiff): string {
  const lo = Math.abs(diff.diffMinMan);
  const hi = Math.abs(diff.diffMaxMan);
  const amount =
    lo === hi ? formatMan(lo) : `${formatMan(Math.min(lo, hi))}~${formatMan(Math.max(lo, hi))}`;
  if (diff.diffMaxMan < 0) return `${amount} 싸요`;
  if (diff.diffMinMan > 0) return `${amount} 비싸요`;
  if (diff.diffMinMan === 0 && diff.diffMaxMan === 0) return "시세와 같아요";
  // 범위가 0에 걸치면(-20%~+20% 등) "비슷한 수준"이 아니다.
  // 낮은 값은 싸고 높은 값은 비싸다고 그대로 말한다.
  return `낮은 값은 ${formatMan(lo)} 싸고, 높은 값은 ${formatMan(hi)} 비싸요`;
}

/**
 * 시세 판정. 차이%는 분양가 최저값 기준, ±5% 이내는 비슷해요.
 * 싸요·비싸요는 같은 단지 거래가 있을 때만 말한다. 인근 단지만 있으면
 * "nearby"로 두고 실거래 범위만 보여준다: 2020년 이후 준공 65곳의 시세를
 * 인근 대표 단지로 맞혀 보니 54곳이 ±5%를 벗어났다(2026-12-25 확인).
 */
export type CompareVerdictKind =
  "expensive" | "cheap" | "similar" | "nearby" | "unknown";

export interface CompareVerdict {
  kind: CompareVerdictKind;
  /** (분양가 최저값-시세)/시세 %. 같은 단지 기준이 없으면 null */
  pct: number | null;
  /** 분양가 최저값-시세(만원). 같은 단지 기준이 없으면 null */
  diffMan: number | null;
  /** 판정에 쓴 같은 단지 기준 */
  basis: RemndrCompareBasis | null;
  /** kind가 nearby일 때 인근 단지들. 아니면 빈 배열 */
  nearby: RemndrCompareBasis[];
  /** 거래가 적은 게 아니라 주소에서 동네를 못 읽어 찾지 못한 경우 */
  dongMissing: boolean;
}

/** 거래 3건 미만 기준은 시세로 쓰지 않는다(서버도 거르지만 여기서도 막는다). */
export const REMNDR_MIN_TRADES = 3;

export function compareVerdict(compare: RemndrCompare | null): CompareVerdict {
  const unknown: CompareVerdict = {
    kind: "unknown", pct: null, diffMan: null, basis: null, nearby: [],
    dongMissing: compare !== null && !compare.dong,
  };
  if (!compare) return unknown;
  const usable = (b: RemndrCompareBasis) =>
    b.count >= REMNDR_MIN_TRADES && b.medianMan > 0;
  const basis = compare.same && usable(compare.same) ? compare.same : null;
  if (!basis) {
    const nearby = compare.nearby.filter(usable);
    return nearby.length > 0
      ? { ...unknown, kind: "nearby", nearby, dongMissing: false }
      : unknown;
  }
  const diffMan = compare.priceMinMan - basis.medianMan;
  const pct = Math.round((diffMan / basis.medianMan) * 100);
  const kind: CompareVerdictKind =
    pct > 5 ? "expensive" : pct < -5 ? "cheap" : "similar";
  return { kind, pct, diffMan, basis, nearby: [], dongMissing: false };
}

/** 인근 단지별 가운데값의 범위: "14.55억~19억". 한 곳이면 값 하나. */
export function nearbyRangeText(nearby: RemndrCompareBasis[]): string {
  const medians = nearby.map((b) => b.medianMan);
  const lo = Math.min(...medians);
  const hi = Math.max(...medians);
  return lo === hi ? formatMan(lo) : `${formatMan(lo)}~${formatMan(hi)}`;
}

/** 판정하지 못한 이유. 주소를 못 읽은 것을 거래 부족이라고 말하지 않는다. */
export function unknownReasonText(verdict: CompareVerdict): string {
  return verdict.dongMissing
    ? "공고 주소에서 동네를 읽지 못해 인근 거래를 견줄 수 없어요"
    : "비슷한 집의 거래가 3건이 안 돼요";
}

/** 목록 카드 오른쪽 위 알약 문구. 색만으로 구분하지 않게 ▲▼·글자를 함께 쓴다. */
export function verdictPillText(verdict: CompareVerdict): string {
  switch (verdict.kind) {
    case "expensive": return `▲ 비싸요 ${verdict.pct}%`;
    case "cheap": return `▼ 싸요 ${Math.abs(verdict.pct ?? 0)}%`;
    case "similar": return "비슷해요";
    case "nearby": return "인근 시세만 있어요";
    default: return "? 아직 몰라요";
  }
}

/**
 * 가로 막대 채움. 가운데가 시세(0%), 양끝이 -50%/+50%라
 * 1%포인트가 막대 너비 1%다. 범위를 넘으면 끝까지 채운다.
 */
export function verdictBar(pct: number): { leftPct: number; widthPct: number } {
  const clamped = Math.max(-50, Math.min(50, pct));
  return {
    leftPct: clamped < 0 ? 50 + clamped : 50,
    widthPct: Math.abs(clamped),
  };
}

/**
 * 필요한 현금(만원). calc.ts evaluateCandidate 기준(대출 상한·취득세 등
 * 포함)이되 분양이라 중개보수는 뺀다. 은행 승인 한도가 아니라 앱 계산
 * 기준이다. 분양가 최저값으로 계산한 "부터" 값으로 쓴다.
 */
/**
 * 필요한 현금 계산용 조건: 소득·현금 등은 내 조건 그대로, 지역 전제
 * (규제 여부·방공제 지역)만 공고 주소 기준으로 바꾼다. 평택 공고에
 * 서울 규제 전제를 씌우면 대출 상한이 잘못 줄어든다.
 */
export function conditionsForNoticeAddress(
  address: string,
  conditions: Conditions,
): Conditions {
  const entry = entryFromAddress(address);
  if (!entry) return conditions;
  return {
    ...conditions,
    region: premiseRegionForSido(entry.sido),
    regulated: entry.regulated,
    districtName: entry.name,
  };
}

export function neededCashMan(
  priceMan: number,
  conditions: Conditions,
  areaSqm?: number,
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  const ev = evaluateCandidate(priceMan, conditions, {
    exclusiveAreaSqm: areaSqm && areaSqm > 0 ? areaSqm : undefined,
  });
  return Math.max(0, ev.requiredCashMan - ev.closingCostBreakdown.brokerageMan);
}

/** 카드 한 줄 배지(호환용). 기준이 없으면 아직 몰라요. */
export interface CompareBadge {
  tone: "down" | "up" | "flat" | "none";
  text: string;
}

export function compareBadge(compare: RemndrCompare | null): CompareBadge {
  const verdict = compareVerdict(compare);
  const tone =
    verdict.kind === "cheap" ? "down"
    : verdict.kind === "expensive" ? "up"
    : verdict.kind === "similar" ? "flat" : "none";
  return { tone, text: verdictPillText(verdict) };
}

/** 기준 한 줄 근거: 어느 단지·언제 준공·몇 건·언제까지. */
export function basisLine(basis: RemndrCompareBasis, areaSqm: number): string {
  const parts = [
    `${basis.name}${basis.dong ? `(${basis.dong})` : ""}`,
    basis.buildYear ? `${basis.buildYear}년 준공` : "준공연도 미확인",
    `전용 ${Math.round(areaSqm)}㎡ 안팎`,
    `최근 ${basis.months}개월 거래 ${basis.count}건의 가운데값 ${formatMan(basis.medianMan)}`,
  ];
  return parts.join(" · ");
}

// ── 인근 신축 분양가 ─────────────────────────────────────────────────────
// 이미 불러온 청약 목록에서 같은 시군구·비슷한 면적의 다른 분양 공고를
// 찾는다. 추가 조회가 없고, 같은 청약홈 자료라 출처도 같다.

export interface NearbyNewPrice {
  name: string;
  address: string;
  recruitDate: string | null;
  areaSqm: number;
  priceMan: number;
}

/** 주소에서 시군구 토큰(영등포구·평택시·성남시 분당구 등)을 읽는다. */
export function districtTokenFromAddress(address: string): string {
  const tokens = address.split(/\s+/).filter(Boolean);
  const gu = tokens.find((t) => /^[가-힣]{1,6}구$/.test(t));
  if (gu) return gu;
  const si = tokens.find((t) => /^[가-힣]{1,6}시$/.test(t));
  if (si) return si;
  const gun = tokens.find((t) => /^[가-힣]{1,6}군$/.test(t));
  return gun ?? "";
}

function areaFromType(type: string): number {
  const match = type.trim().match(/^(\d+(?:\.\d+)?)/);
  const area = match ? Number.parseFloat(match[1] as string) : 0;
  return Number.isFinite(area) && area > 0 ? area : 0;
}

export function nearbyNewPrices(
  notice: ApplyhomeNotice,
  all: ApplyhomeNotice[],
  areaSqm: number,
  limit = 3,
): NearbyNewPrice[] {
  const district = districtTokenFromAddress(notice.address);
  if (!district || areaSqm <= 0) return [];
  const found: NearbyNewPrice[] = [];
  for (const other of all) {
    if (other.houseManageNo === notice.houseManageNo) continue;
    if (other.areaName !== notice.areaName) continue;
    if (districtTokenFromAddress(other.address) !== district) continue;
    for (const detail of other.houseTypeDetails ?? []) {
      const area = areaFromType(detail.type);
      if (
        area > 0 &&
        Math.abs(area - areaSqm) <= 3 &&
        detail.topAmountMan !== null &&
        detail.topAmountMan > 0
      ) {
        found.push({
          name: other.name,
          address: other.address,
          recruitDate: other.recruitDate,
          areaSqm: area,
          priceMan: detail.topAmountMan,
        });
        break; // 공고당 한 줄
      }
    }
  }
  return found
    .sort((a, b) => (b.recruitDate ?? "").localeCompare(a.recruitDate ?? ""))
    .slice(0, limit);
}

/** 접수 끝난 상태인가. 발표·계약 대기(waiting)와 접수 종료(closed). */
export function isEndedNoticeStatus(
  status: ApplyhomeNotice["status"],
): boolean {
  return status === "waiting" || status === "closed";
}

/**
 * 무순위 목록의 접수 상태 구분. 칩 건수는 전체를 세고(목록 길이와 같은
 * 숫자), 화면 안내가 신청 가능한 건수와 접수 끝난 건수를 나눠 말한다.
 * 일정 미확인(unknown)은 어느 쪽으로도 단정하지 않는다.
 */
export function remndrReceiptSplit(
  notices: Pick<ApplyhomeNotice, "category" | "status">[],
): { actionable: number; ended: number; unknown: number } {
  const split = { actionable: 0, ended: 0, unknown: 0 };
  for (const n of notices) {
    if (n.category !== "remndr") continue;
    if (isEndedNoticeStatus(n.status)) split.ended += 1;
    else if (n.status === "unknown") split.unknown += 1;
    else split.actionable += 1;
  }
  return split;
}

// ── 조회 (신청 가능 카드는 즉시, 접수 끝난 카드는 보일 때 + 세션 캐시) ──

/**
 * 동시 조회 상한. 신청 가능한 무순위를 한꺼번에 부르기 시작해도 서버
 * (공공데이터 월 단위 조회)가 한 번에 몰리지 않게 3건씩 나눠 부른다.
 * 순서는 부른 순서 그대로다 — 목록 위쪽(마감 임박·신청 가능)이 먼저다.
 */
export const REMNDR_COMPARE_CONCURRENCY = 3;

const cache = new Map<string, Promise<RemndrCompareResult>>();
let compareInFlight = 0;
const compareQueue: (() => void)[] = [];

function runCompareQueued<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      compareInFlight += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          compareInFlight -= 1;
          compareQueue.shift()?.();
        });
    };
    if (compareInFlight < REMNDR_COMPARE_CONCURRENCY) start();
    else compareQueue.push(start);
  });
}

export function fetchRemndrCompare(
  notice: ApplyhomeNotice,
  fetchFn: typeof fetch = fetch,
): Promise<RemndrCompareResult> {
  const key = `${notice.houseManageNo}:${notice.pblancNo}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const promise = runCompareQueued(async (): Promise<RemndrCompareResult> => {
    const res = await fetchFn("/api/remndr-compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: notice.name,
        address: notice.address,
        houseTypes: (notice.houseTypeDetails ?? []).map((d) => ({
          type: d.type,
          households: d.households,
          topAmountMan: d.topAmountMan,
        })),
      }),
    });
    const record = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!res.ok || !record || record.ok !== true) {
      // 서버 오류는 {error:{code}} 형태다. 원문은 내보내지 않는다(B3).
      throw new Error(
        userFacingErrorMessage(
          { code: serverErrorCode(record) },
          "실거래 비교를 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
        ),
      );
    }
    return {
      compare: (record.compare as RemndrCompare | null) ?? null,
      source: typeof record.source === "string" ? record.source : "",
      fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
      district: typeof record.district === "string" ? record.district : "",
      failedMonths:
        record.warnings !== null &&
        typeof record.warnings === "object" &&
        typeof (record.warnings as { failedMonths?: unknown }).failedMonths ===
          "number"
          ? ((record.warnings as { failedMonths: number }).failedMonths)
          : 0,
    };
  });
  cache.set(key, promise);
  // 실패는 캐시에 남기지 않는다. 다시 보이면 다시 시도한다.
  promise.catch(() => cache.delete(key));
  return promise;
}

/** 무순위 공고에만 비교를 붙인다. 주택형별 분양가가 있어야 한다. */
export function canCompareRemndr(notice: ApplyhomeNotice): boolean {
  return (
    notice.category === "remndr" &&
    (notice.houseTypeDetails ?? []).some(
      (d) => d.topAmountMan !== null && d.topAmountMan > 0,
    )
  );
}
