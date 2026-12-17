// 후보 추가 시 자동 분석. 순수 함수만 — 저장·UI 없음.
// 금액 단위는 전부 만원. 미입력(0·null·undefined·NaN)은 지어내지 않고 null/unknown으로 둔다.
// 대출·필요현금·부족액은 calc.ts evaluateCandidate 재사용 (LTV 70% vs DSR 상한 중 작은 쪽).

import {
  evaluateCandidate,
  formatMan,
  type AffordabilityVerdict,
  type Conditions,
  type Reason,
} from "./calc";

export type { Conditions };

/** 1평 = 3.3058㎡ (find.ts parseListing 환산과 동일) */
export const SQM_PER_PYEONG = 3.3058;
/** 실거래 괴리가 이 값(%) 이상이면 의심 신호로 올린다 */
export const GAP_WARN_PCT = 10;
/** 실거래보다 이 값(%) 이상 싸면 급매 사유 확인 신호로 올린다 */
export const GAP_CHEAP_PCT = -5;

export interface CandidateDraft {
  name?: string | null;
  /** 호가(만원). 0/null = 미입력 */
  priceMan?: number | null;
  /** 전용면적(㎡). 0/null = 미입력 */
  areaSqm?: number | null;
  /** 방 수. 0/null = 미입력 */
  rooms?: number | null;
  /** 역 도보(분). 0/null = 미입력 */
  walkMin?: number | null;
  address?: string | null;
  orientation?: string | null;
  floor?: string | null;
  /** 언덕 여부. true=언덕, false=평지, null/undefined=미확인 */
  hill?: boolean | null;
  /** 최근 실거래가(만원). 0/null = 미입력 */
  lastTradeMan?: number | null;
  /** 붙여넣기 파싱 등에서 온 의심 신호 원문 */
  signals?: string[] | null;
}

export interface AnalysisPrefs {
  /** 예산 상한(만원). 0/null = 조건 없음 */
  budgetMan?: number | null;
  /** 희망 방 수(이상). 0/null = 조건 없음 */
  rooms?: number | null;
  /** 역 도보 상한(분). 0/null = 무관 (find.ts SearchPrefs와 동일) */
  walkMin?: number | null;
  /** 피할 것. "언덕" 포함 시 언덕 기피 체크가 켜진다 */
  avoids?: string[] | null;
}

/** 기존 후보는 이 최소 필드만 있으면 비교 가능 (data.ts Candidate가 그대로 맞는다) */
export interface ExistingCandidateLike {
  name: string;
  priceMan: number;
  areaSqm?: number | null;
  stationWalkMin?: number | null;
  gapPct?: number | null;
  lastTradeMan?: number | null;
}

export type CheckStatus = "pass" | "fail" | "unknown";

export interface ConditionCheck {
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface RankInfo {
  /** 1부터. 비교 불가(내 값 미입력)면 null */
  rank: number | null;
  /** 비교에 들어간 전체 수(나 포함). 값 없는 기존 후보는 제외 */
  total: number;
  /** 같은 값인 기존 후보가 있으면 true */
  tied: boolean;
  /** 예: "부족액 적은 순 2위/6곳", "공동 1위/6곳", "비교 불가" */
  label: string;
}

export interface CandidateAnalysis {
  /** 대출 가능액(만원). 가격 미입력이면 null */
  loanMan: number | null;
  /** 필요현금 = 가격 - 대출 + 세금·중개 추정 (등기·채권 제외). 가격 미입력이면 null */
  requiredCashMan: number | null;
  /** 부족액 = max(0, 필요현금 - 보유현금). 가격 미입력이면 null */
  shortfallMan: number | null;
  /** 구간 상단까지 포함해 가능하면 true. 가격 미입력이면 null */
  affordable: boolean | null;
  /** 가능/경계·확인 필요/현금 부족. 가격 미입력이면 null */
  affordabilityVerdict: AffordabilityVerdict | null;
  /** 경계 사유(방공제·등기비용·기존대출 종류) */
  affordabilityReasons: Reason[];
  /** 전용 평수. 면적 미입력이면 null */
  pyeong: number | null;
  /** 평당가(만원/평, 반올림). 가격·면적 중 하나라도 없으면 null */
  pricePerPyeongMan: number | null;
  /** 실거래 괴리율(%, 소수 1자리). 양수면 호가가 실거래보다 높다. 미입력이면 null */
  gapPct: number | null;
  /** 호가 - 실거래(만원). 미입력이면 null */
  gapMan: number | null;
  checks: ConditionCheck[];
  passCount: number;
  failCount: number;
  unknownCount: number;
  /** checks.length (항상 5) */
  totalChecks: number;
  /** pass / (pass + fail). 미확인은 빼고 계산, 판정 가능한 게 없으면 null */
  fitRatio: number | null;
  /** 예: "조건 4/5 충족 · 미확인 1" */
  verdictLabel: string;
  /** 입력 신호 + 데이터에서 도출한 신호, 중복 제거 */
  signals: string[];
  ranks: {
    /** 부족액 적은 순 */
    shortfall: RankInfo;
    /** 평당가 낮은 순 */
    pricePerPyeong: RankInfo;
    /** 가격 낮은 순 */
    price: RankInfo;
  };
  /** 한 줄 결론 */
  conclusion: string;
}

/** 유효한 양수만 통과. 0·음수·NaN·null·undefined = 미입력(null) */
function positive(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function signedPct(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

/** 평당가(만원/평, 반올림 전 원값). 가격·면적 없으면 null */
function pricePerPyeongRaw(
  priceMan: number | null | undefined,
  areaSqm: number | null | undefined,
): number | null {
  const price = positive(priceMan);
  const area = positive(areaSqm);
  if (price === null || area === null) return null;
  return price / (area / SQM_PER_PYEONG);
}

export function pricePerPyeongMan(
  priceMan: number | null | undefined,
  areaSqm: number | null | undefined,
): number | null {
  const raw = pricePerPyeongRaw(priceMan, areaSqm);
  return raw === null ? null : Math.round(raw);
}

/** 실거래 괴리율(%, 소수 1자리). 가격·실거래 없으면 null */
export function gapPctOf(
  priceMan: number | null | undefined,
  lastTradeMan: number | null | undefined,
): number | null {
  const price = positive(priceMan);
  const last = positive(lastTradeMan);
  if (price === null || last === null) return null;
  return round1(((price - last) / last) * 100);
}

/** 낮은 값이 좋은 순위. 동점은 같은 순위(경쟁 순위), total은 비교 가능한 수 + 나 */
function rankOf(mine: number | null, others: (number | null)[], basis: string): RankInfo {
  const comparable = others.filter((v): v is number => v !== null);
  const total = comparable.length + 1;
  if (mine === null) return { rank: null, total, tied: false, label: "비교 불가" };
  const better = comparable.filter((v) => v < mine).length;
  const tied = comparable.some((v) => v === mine);
  const rank = better + 1;
  return {
    rank,
    total,
    tied,
    label: `${basis} ${tied ? "공동 " : ""}${rank}위/${total}곳`,
  };
}

export function analyzeDraft(
  draft: CandidateDraft,
  prefs: AnalysisPrefs,
  conditions: Conditions,
  existing: ExistingCandidateLike[] = [],
): CandidateAnalysis {
  const price = positive(draft.priceMan);
  const priceMan = price === null ? null : Math.round(price);
  const areaSqm = positive(draft.areaSqm);
  const rooms = positive(draft.rooms);
  const walkMin = positive(draft.walkMin);
  const lastTrade = positive(draft.lastTradeMan);
  const lastTradeMan = lastTrade === null ? null : Math.round(lastTrade);
  const avoids = (prefs.avoids ?? []).map((a) => a.trim()).filter(Boolean);
  const avoidsHill = avoids.some((a) => a.includes("언덕"));

  // --- 돈 ---
  const ev =
    priceMan === null
      ? null
      : evaluateCandidate(priceMan, conditions, {
          exclusiveAreaSqm: areaSqm ?? undefined,
        });
  const loanMan = ev?.loanMan ?? null;
  const requiredCashMan = ev?.requiredCashMan ?? null;
  const shortfallMan = ev?.shortfallMan ?? null;
  const affordable = ev?.affordable ?? null;
  const affordabilityVerdict = ev?.verdict ?? null;
  const affordabilityReasons = ev?.verdictReasons ?? [];

  // --- 평당가·괴리 ---
  const pyeong = areaSqm === null ? null : round1(areaSqm / SQM_PER_PYEONG);
  const perPyeongRaw = pricePerPyeongRaw(priceMan, areaSqm);
  const perPyeong = perPyeongRaw === null ? null : Math.round(perPyeongRaw);
  const gapPct = gapPctOf(priceMan, lastTradeMan);
  const gapMan =
    priceMan === null || lastTradeMan === null ? null : priceMan - lastTradeMan;

  // --- 조건 체크 5개: 예산 / 방 / 역 도보 / 언덕 기피 / 면적 정보 ---
  const budget = positive(prefs.budgetMan);
  const budgetCheck: ConditionCheck =
    budget === null
      ? { label: "예산", status: "pass", detail: "예산 조건 없음" }
      : priceMan === null
        ? { label: "예산", status: "unknown", detail: "가격 미입력" }
        : priceMan <= budget
          ? { label: "예산", status: "pass", detail: `${formatMan(priceMan)} ≤ 예산 ${formatMan(budget)}` }
          : {
              label: "예산",
              status: "fail",
              detail: `${formatMan(priceMan)} > 예산 ${formatMan(budget)} (+${formatMan(priceMan - budget)})`,
            };

  const wantRooms = positive(prefs.rooms);
  const roomsCheck: ConditionCheck =
    wantRooms === null
      ? { label: "방", status: "pass", detail: "방 수 조건 없음" }
      : rooms === null
        ? { label: "방", status: "unknown", detail: "방 수 미입력" }
        : rooms >= wantRooms
          ? { label: "방", status: "pass", detail: `방 ${rooms}개 ≥ 희망 ${wantRooms}개` }
          : { label: "방", status: "fail", detail: `방 ${rooms}개 < 희망 ${wantRooms}개` };

  const wantWalk = positive(prefs.walkMin);
  const walkCheck: ConditionCheck =
    wantWalk === null
      ? { label: "역 도보", status: "pass", detail: "도보 조건 없음" }
      : walkMin === null
        ? { label: "역 도보", status: "unknown", detail: "역 도보 미입력" }
        : walkMin <= wantWalk
          ? { label: "역 도보", status: "pass", detail: `역 도보 ${walkMin}분 ≤ ${wantWalk}분` }
          : { label: "역 도보", status: "fail", detail: `역 도보 ${walkMin}분 > ${wantWalk}분` };

  const hillCheck: ConditionCheck = !avoidsHill
    ? { label: "언덕 기피", status: "pass", detail: "언덕 기피 조건 없음" }
    : draft.hill === true
      ? { label: "언덕 기피", status: "fail", detail: "언덕 있음" }
      : draft.hill === false
        ? { label: "언덕 기피", status: "pass", detail: "평지" }
        : { label: "언덕 기피", status: "unknown", detail: "언덕 여부 미확인" };

  const areaCheck: ConditionCheck =
    areaSqm === null
      ? { label: "면적 정보", status: "unknown", detail: "면적 미입력" }
      : {
          label: "면적 정보",
          status: "pass",
          detail: `전용 ${areaSqm}㎡ (${pyeong}평)`,
        };

  const checks = [budgetCheck, roomsCheck, walkCheck, hillCheck, areaCheck];
  const passCount = checks.filter((c) => c.status === "pass").length;
  const failCount = checks.filter((c) => c.status === "fail").length;
  const unknownCount = checks.filter((c) => c.status === "unknown").length;
  const decided = passCount + failCount;
  const fitRatio = decided === 0 ? null : Math.round((passCount / decided) * 100) / 100;
  const verdictLabel =
    `조건 ${passCount}/${checks.length} 충족` +
    (unknownCount > 0 ? ` · 미확인 ${unknownCount}` : "");

  // --- 의심 신호: 입력 원문 유지 + 데이터에서 도출한 것만 추가 ---
  const signals: string[] = [];
  const pushSignal = (s: string) => {
    const text = s.trim();
    if (text && !signals.includes(text)) signals.push(text);
  };
  for (const s of draft.signals ?? []) pushSignal(s);

  if (priceMan === null) pushSignal("가격 미입력 — 호가 확인 필요");
  if (areaSqm === null) pushSignal("면적 미입력 — 평당가 계산 불가");
  if (lastTradeMan === null) pushSignal("실거래 미입력 — 괴리율 확인 불가");
  if (gapPct !== null && gapPct >= GAP_WARN_PCT)
    pushSignal(`실거래보다 ${signedPct(gapPct)} 높음 — 가격 근거 확인`);
  if (gapPct !== null && gapPct <= GAP_CHEAP_PCT)
    pushSignal(`실거래보다 ${signedPct(gapPct)} 낮음 — 급매 사유·하자 확인`);
  if (avoidsHill && (draft.hill === null || draft.hill === undefined))
    pushSignal("언덕 여부 미확인 — 임장·지도 확인");
  if (avoids.some((a) => a.includes("북향")) && (draft.orientation ?? "").includes("북"))
    pushSignal(`피할 조건 해당: ${draft.orientation}`);
  if (avoids.some((a) => a.includes("저층")) && /저층|^[12]층/.test((draft.floor ?? "").trim()))
    pushSignal(`피할 조건 해당: ${draft.floor}`);
  const draftName = (draft.name ?? "").trim();
  if (draftName && existing.some((c) => c.name.trim() === draftName))
    pushSignal("기존 후보와 같은 이름 — 중복 매물인지 확인");

  // --- 기존 후보와 순위 (전부 낮은 쪽이 앞) ---
  const ranks = {
    shortfall: rankOf(
      shortfallMan,
      existing.map((c) =>
        positive(c.priceMan) === null
          ? null
          : evaluateCandidate(Math.round(c.priceMan), conditions, {
              exclusiveAreaSqm: c.areaSqm ?? undefined,
            }).shortfallMan,
      ),
      "부족액 적은 순",
    ),
    pricePerPyeong: rankOf(
      perPyeongRaw,
      existing.map((c) => pricePerPyeongRaw(c.priceMan, c.areaSqm)),
      "평당가 낮은 순",
    ),
    price: rankOf(
      priceMan,
      existing.map((c) => {
        const p = positive(c.priceMan);
        return p === null ? null : Math.round(p);
      }),
      "가격 낮은 순",
    ),
  };

  // --- 한 줄 결론 ---
  const failedLabels = checks.filter((c) => c.status === "fail").map((c) => c.label);
  const unknownLabels = checks.filter((c) => c.status === "unknown").map((c) => c.label);
  let conclusion: string;
  if (priceMan === null) {
    conclusion = "가격 미입력 — 가격부터 입력하세요.";
  } else if (failedLabels.length > 0) {
    conclusion =
      `${verdictLabel} · ${failedLabels.join("·")} 미충족` +
      (shortfallMan !== null && shortfallMan > 0
        ? `, 부족액 ${formatMan(shortfallMan)}예요.`
        : "이에요.");
  } else if (unknownLabels.length > 0) {
    conclusion =
      `조건 ${passCount}/${checks.length} 충족 · ${unknownLabels.join("·")} 확인 필요` +
      (shortfallMan !== null && shortfallMan > 0
        ? `, 부족액 ${formatMan(shortfallMan)}예요.`
        : "해요.");
  } else if (gapPct !== null && gapPct >= GAP_WARN_PCT) {
    conclusion =
      `${verdictLabel}` +
      (shortfallMan !== null && shortfallMan > 0
        ? ` · 부족액 ${formatMan(shortfallMan)}, 실거래 괴리 ${signedPct(gapPct)}부터 확인하세요.`
        : ` · 실거래 괴리 ${signedPct(gapPct)}부터 확인하세요.`);
  } else if (affordable) {
    conclusion = `${verdictLabel} · 방공제·등기비용까지 반영해도 지금 현금으로 가능해요.`;
  } else if (affordabilityVerdict === "borderline") {
    conclusion = `${verdictLabel} · 경계예요 — 방공제 면제(MCI·MCG)·등기비용 확인 전에는 확정할 수 없어요.`;
  } else {
    conclusion = `${verdictLabel} · 부족액 ${formatMan(shortfallMan ?? 0)} 모으면 가능해요.`;
  }

  return {
    loanMan,
    requiredCashMan,
    shortfallMan,
    affordable,
    affordabilityVerdict,
    affordabilityReasons,
    pyeong,
    pricePerPyeongMan: perPyeong,
    gapPct,
    gapMan,
    checks,
    passCount,
    failCount,
    unknownCount,
    totalChecks: checks.length,
    fitRatio,
    verdictLabel,
    signals,
    ranks,
    conclusion,
  };
}
