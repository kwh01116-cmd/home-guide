// 상황적합 판정 — 돈·두 직장·시기·경로·지역 5축.
// 계산 규칙은 calc.ts가 단일 원천이고, 여기는 그 결과를 상황 판정으로
// 번역만 한다. 입력이 없으면 지어내지 않고 "?"(확인 필요)로 남긴다.
// 직장 거리는 직선거리만 쓴다. 소요시간은 노선·환승·배차로 달라져
// 단정하지 않고, 환승은 같은 노선인지 여부까지만 말한다(역 데이터에
// 노선 순서가 없어 환승 횟수는 계산할 수 없다).

import {
  combinedIncomeOf,
  effectiveCashMan,
  evaluateCandidate,
  evaluatePaths,
  formatMan,
  recommendPath,
  resolveConditions,
  type AffordabilityVerdict,
  type Conditions,
  type JeonseQual,
  type PathId,
  type PathRecommendation,
  type PathVerdict,
} from "./calc.ts";
import { FACTS } from "./ontology/facts.ts";
import {
  canComputeStationDistance,
  formatDistanceM,
  haversineM,
  nearestStation,
  resolveCoordPrecision,
  stationDisplayName,
  type CoordPrecision,
  type StationTuple,
} from "./transport.ts";

export interface WorkStation {
  name: string;
  lines: string[];
  lat: number;
  lng: number;
}

/** 처음 입력(상황·지역·현금·소득)만으로 모르는 값들. 전부 선택 입력. */
export interface FitInput {
  workMine?: WorkStation;
  workSpouse?: WorkStation;
  /** 혼인신고 완료 여부. 결혼 예정이면 false. */
  marriageRegistered?: boolean;
  /** 전세 만기 YYYY-MM */
  jeonseExpiry?: string;
  childbirthPlan?: "soon" | "later" | "none";
}

export const FIT_STORAGE_KEY = "home-guide:fit:v1";

function parseWorkStation(value: unknown): WorkStation | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (
    typeof v.name !== "string" ||
    !v.name.trim() ||
    typeof v.lat !== "number" ||
    !Number.isFinite(v.lat) ||
    typeof v.lng !== "number" ||
    !Number.isFinite(v.lng)
  ) {
    return undefined;
  }
  return {
    name: v.name.trim(),
    lines: Array.isArray(v.lines)
      ? v.lines.filter((l): l is string => typeof l === "string")
      : [],
    lat: v.lat,
    lng: v.lng,
  };
}

export function parseFitInput(raw: unknown): FitInput {
  if (!raw || typeof raw !== "object") return {};
  const v = raw as Record<string, unknown>;
  return {
    workMine: parseWorkStation(v.workMine),
    workSpouse: parseWorkStation(v.workSpouse),
    marriageRegistered:
      typeof v.marriageRegistered === "boolean" ? v.marriageRegistered : undefined,
    jeonseExpiry:
      typeof v.jeonseExpiry === "string" && /^\d{4}-\d{2}$/.test(v.jeonseExpiry)
        ? v.jeonseExpiry
        : undefined,
    childbirthPlan:
      v.childbirthPlan === "soon" || v.childbirthPlan === "later" || v.childbirthPlan === "none"
        ? v.childbirthPlan
        : undefined,
  };
}

export function loadFitInput(): FitInput {
  try {
    const raw = localStorage.getItem(FIT_STORAGE_KEY);
    return raw ? parseFitInput(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** 역 검색: 같은 역명의 환승 노선을 하나로 묶는다(동명 이역은 거리로 분리). */
export function searchStations(
  stations: readonly StationTuple[],
  query: string,
  limit = 8,
): WorkStation[] {
  const q = query.replace(/\s+/g, "").replace(/역$/, "");
  if (!q) return [];
  const groups: WorkStation[] = [];
  for (const [name, line, lat, lng] of stations) {
    if (!name.replace(/\s+/g, "").includes(q)) continue;
    const hit = groups.find(
      (g) => g.name === name && haversineM(g.lat, g.lng, lat, lng) <= 400,
    );
    if (hit) {
      if (!hit.lines.includes(line)) hit.lines.push(line);
    } else {
      groups.push({ name, lines: [line], lat, lng });
    }
  }
  const rank = (g: WorkStation) => {
    const n = g.name.replace(/\s+/g, "");
    return n === q ? 0 : n.startsWith(q) ? 1 : 2;
  };
  return groups.sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length).slice(0, limit);
}

export interface FitCandidate {
  id: string;
  name: string;
  address: string;
  priceMan: number;
  rooms?: number;
  builtYear: number;
  households?: number;
  lat?: number;
  lng?: number;
  coordApprox?: boolean;
  coordPrecision?: CoordPrecision;
}

export type AxisMark = "ok" | "no" | "q";

export interface FitAxis {
  id: "money" | "work" | "timing" | "path" | "region";
  name: string;
  mark: AxisMark;
  line: string;
  /** "?" 축에서 입력을 유도하는 칩 문구. */
  actionLabel?: string;
  /** 칩이 가리키는 입력칸 ID(ontology/inputs.ts). 문구로 분기하지 않는다. */
  actionInput?: string;
  /** 왜? 칩이 여는 대표 카드(⑨ 두 직장 거리). 거리를 잰 상태일 때만 */
  whyCard?: { cardId: string; label: string };
}

export interface FitTrigger {
  id: "cliff" | "order" | "veto" | "total-cost" | "exit";
  line: string;
  /** 왜? 칩이 여는 대표 카드(⑨ 혼인신고 순서 경고). 해당 상태일 때만 */
  whyCard?: { cardId: string; label: string };
}

export interface WorkLeg {
  who: "나" | "배우자";
  stationName: string;
  /** 직선거리(m). 후보 좌표가 부정확하면 null. */
  distanceM: number | null;
  /** 같은 노선 / 환승 필요 / 확인 필요 */
  relation: string;
}

/** 후보에서 두 직장역까지의 직선거리·노선 관계. 직장역 미입력이면 빈 배열. */
export function workLegs(
  candidate: FitCandidate,
  fit: FitInput,
  stations?: readonly StationTuple[],
): WorkLeg[] {
  const works: { who: WorkLeg["who"]; station?: WorkStation }[] = [
    { who: "나", station: fit.workMine },
    { who: "배우자", station: fit.workSpouse },
  ];
  const computable =
    candidate.lat !== undefined &&
    candidate.lng !== undefined &&
    canComputeStationDistance(resolveCoordPrecision(candidate));
  const nearest =
    computable && stations
      ? nearestStation(stations, candidate.lat as number, candidate.lng as number)
      : null;
  return works
    .filter((w) => w.station)
    .map(({ who, station }) => {
      const s = station as WorkStation;
      const sameLine =
        nearest !== null && nearest.lines.some((l) => s.lines.includes(l));
      return {
        who,
        stationName: stationDisplayName(s.name),
        distanceM: computable
          ? haversineM(candidate.lat as number, candidate.lng as number, s.lat, s.lng)
          : null,
        relation: !nearest
          ? "노선 확인 필요"
          : sameLine
            ? "같은 노선"
            : "환승 필요",
      };
    });
}

const FAR_M = 12_000;

function workAxis(
  reference: FitCandidate | null,
  fit: FitInput,
  stations?: readonly StationTuple[],
  referenceLabel?: string,
): FitAxis {
  const base = { id: "work" as const, name: "두 직장" };
  if (!fit.workMine && !fit.workSpouse) {
    return {
      ...base,
      mark: "q",
      line: "직장역을 넣으면 두 출퇴근을 같이 봐요",
      actionLabel: "직장역 2개 넣기",
      actionInput: "input:workMine",
    };
  }
  if (!fit.workMine || !fit.workSpouse) {
    const known = (fit.workMine ?? fit.workSpouse) as WorkStation;
    return {
      ...base,
      mark: "q",
      line: `${stationDisplayName(known.name)}만 입력됨 — 나머지 한쪽도 필요`,
      actionLabel: "나머지 직장역 넣기",
      actionInput: fit.workMine ? "input:workSpouse" : "input:workMine",
    };
  }
  if (!reference) {
    return { ...base, mark: "q", line: "비교할 후보가 없어 거리를 못 재요" };
  }
  const legs = workLegs(reference, fit, stations);
  if (legs.some((l) => l.distanceM === null)) {
    return {
      ...base,
      mark: "q",
      line: "후보 좌표가 정확하지 않아 거리를 못 재요",
    };
  }
  const far = legs.some((l) => (l.distanceM as number) > FAR_M);
  const text =
    (referenceLabel ? `${referenceLabel} 기준 · ` : "") +
    legs
    .map((l) => `${l.who} ${l.stationName} 직선 ${formatDistanceM(l.distanceM as number)}`)
    .join(" · ");
  return {
    ...base,
    mark: far ? "no" : "ok",
    line: far ? `${text} — 한쪽이 멀어요` : text,
    whyCard: { cardId: "work-parent-distance", label: "거리 읽는 법" },
  };
}

function monthsUntil(expiry: string, now: Date): number {
  const [y, m] = expiry.split("-").map(Number);
  return (y - now.getFullYear()) * 12 + (m - (now.getMonth() + 1));
}

function timingAxis(conditions: Conditions, fit: FitInput, now: Date): FitAxis {
  const c = resolveConditions(conditions);
  const base = { id: "timing" as const, name: "시기" };
  const childNote =
    fit.childbirthPlan === "soon" ? " · 출산하면 신생아 특례도 열려요" : "";
  if (fit.jeonseExpiry) {
    const left = monthsUntil(fit.jeonseExpiry, now);
    if (left <= 3) {
      return {
        ...base,
        mark: "no",
        line:
          left < 0
            ? `전세 만기(${fit.jeonseExpiry}) 경과 — 갱신·이사 결정 우선`
            : `전세 만기 ${fit.jeonseExpiry} — 갱신·이사 결정 우선`,
      };
    }
    if (left <= 6) {
      return {
        ...base,
        mark: "q",
        line: `전세 만기 ${fit.jeonseExpiry} — 만기 전 경로 확정 필요${childNote}`,
      };
    }
  }
  if (c.marriageStatus === "unmarried") {
    return { ...base, mark: "ok", line: "미혼 기준 — 혼인신고 시점과 무관" };
  }
  const registered =
    fit.marriageRegistered ??
    (c.marriageStatus === "married"
      ? true
      : c.marriageStatus === "planned"
        ? false
        : undefined);
  if (registered === undefined) {
    return {
      ...base,
      mark: "q",
      line: "혼인신고 여부 확인 필요",
      actionLabel: "혼인신고 여부 넣기",
      actionInput: "input:marriageRegistered",
    };
  }
  if (!registered) {
    return {
      ...base,
      mark: "q",
      line: `혼인신고 전 — 신혼 자격 순서 확인 필요${childNote}`,
    };
  }
  if (c.marriageYears !== undefined && c.marriageYears > 7) {
    return { ...base, mark: "no", line: `혼인 7년이 지나 신혼 자격은 끝났어요${childNote}` };
  }
  return {
    ...base,
    mark: "ok",
    line: `혼인신고 완료${c.marriageYears !== undefined ? ` · 혼인 ${c.marriageYears}년차` : ""} — 신혼 자격 구간${childNote}`,
  };
}

const PATH_HEADLINE: Record<PathId, string> = {
  now: "지금 사도 맞아요",
  save: "저축 후 사기가 맞아요",
  jeonse: "지금은 전세 먼저가 맞아요",
  cheongyak: "청약을 병행하는 게 맞아요",
};

/** 되는 전세대출을 다 봐도 가진 현금이 모자랄 때. 홈과 방법 탭이 같은 제목을 쓴다 */
export const CASH_SHORT_HEADLINE = "매수도 전세도 현금이 더 필요해요";

export function jeonseCashShort(cash: PathVerdict["jeonseCashMan"]): boolean {
  if (!cash) return false;
  const needs = [cash.newlywedMan, cash.bankMan, cash.seoulMan];
  return needs.every((man) => man === null || man > cash.cashMan);
}

/**
 * 전세 추천일 때 붙는 현금 문장. 가진 현금으로 되는 대출이 하나라도 있으면
 * 부족하다고 말하지 않는다. 자격을 알면 단정하고, 모르면 무엇을 모르는지 적는다.
 */
export function jeonseCashSentence(
  cash: NonNullable<PathVerdict["jeonseCashMan"]>,
  qual?: JeonseQual,
): string {
  const { newlywedMan, bankMan, seoulMan, cashMan } = cash;
  const loanMan = Math.min(newlywedMan ?? Number.POSITIVE_INFINITY, bankMan);
  const loanName = loanMan === newlywedMan ? "신혼 대출" : "은행 대출";
  const none =
    qual?.state === "ineligible" ? "넣은 조건으로 되는 정책대출은 없어요. " : "";
  const unknown = (missing: string[] | undefined) =>
    missing && missing.length > 0 ? ` ${missing.join("·")} 입력이 아직 없어요.` : "";
  if (loanMan <= cashMan)
    return (
      `${none}전세는 ${loanName} 기준으로 현금 ${formatMan(loanMan)}이 필요해요. 가진 현금 ${formatMan(cashMan)} 안에 들어요.` +
      (loanName === "신혼 대출" ? unknown(qual?.newlywed.missing) : "")
    );
  if (seoulMan !== null && seoulMan <= cashMan) {
    const seoul = qual?.seoul;
    const reach =
      seoul?.state === "eligible"
        ? `전세는 서울시 신혼 이자지원 기준으로 현금 ${formatMan(seoulMan)}이 필요해요. 가진 현금 ${formatMan(cashMan)} 안에 들어요.`
        : seoul?.state === "missing" && qual?.newlywedKnown
          ? `신혼이라 서울시 전세 이자지원을 볼 수 있어요. 현금 ${formatMan(seoulMan)}으로 닿아요.${unknown(seoul.missing)}`
          : `전세는 서울시 신혼 이자지원 자격이 되면 현금 ${formatMan(seoulMan)}으로 닿아요.${unknown(seoul?.missing)}`;
    return `${reach} ${loanName}만으로는 현금 ${formatMan(loanMan)}이 필요해서 부족해요.`;
  }
  return `${none}전세도 지금 현금으로는 부족해요. 필요현금이 최소 ${formatMan(Math.min(loanMan, seoulMan ?? loanMan))}인데 가진 현금은 ${formatMan(cashMan)}이에요.`;
}

/**
 * "지금 사기"와 "저축 후 사기"가 비길 때도 결론을 한 문장으로 말한다.
 * 돈은 닿는데 은행 확인이 남은 집이라 생기는 동률이다. 점수는 recommendPath가
 * 그대로 정하고, 여기는 비긴 두 길을 사람 말로 옮기기만 한다.
 */
export interface TieConclusion {
  headline: string;
  /** 제목에서 밑줄 칠 말 */
  mark: string;
  /** 방법 탭에서 쓰는 이유 한 줄 */
  reason: string;
}

const CHECK_NOW: TieConclusion = {
  headline: "지금 살 수 있는지 확인이 필요해요",
  mark: "확인이 필요",
  reason:
    "돈은 닿는데 은행 확인이 남았어요. 대출이 다 나오면 지금 사기, 덜 나오면 저축 후 사기예요.",
};

export const TIE_MARK = CHECK_NOW.mark;

export function tieConclusion(
  recommendation: Pick<PathRecommendation, "tiedIds">,
): TieConclusion | null {
  const ids = recommendation.tiedIds;
  return ids.length === 2 && ids.includes("now") && ids.includes("save")
    ? CHECK_NOW
    : null;
}

/** 결론 한 문장의 종류. 둘이 같이 보기 링크는 문장 대신 이 이름만 싣는다. */
export type ConclusionCode = PathId | "check" | "short" | "none";

export function conclusionCode(
  paths: PathVerdict[],
  recommendation: PathRecommendation,
): ConclusionCode {
  const id = recommendation.pathId;
  if (
    id === "jeonse" &&
    jeonseCashShort(paths.find((p) => p.id === "jeonse")?.jeonseCashMan)
  )
    return "short";
  return id ?? (tieConclusion(recommendation) ? "check" : "none");
}

export function headlineOfCode(code: ConclusionCode): string {
  if (code === "check") return CHECK_NOW.headline;
  if (code === "short") return CASH_SHORT_HEADLINE;
  if (code === "none") return "아직 한 경로로 정하기 어려워요";
  return PATH_HEADLINE[code];
}

/** 제목에서 밑줄 칠 말. 없으면 null */
export function headlineMark(headline: string): string | null {
  return (
    ["지금 사도", "저축 후 사기", "전세 먼저", "청약을 병행", TIE_MARK].find((m) =>
      headline.includes(m),
    ) ?? null
  );
}

/** 홈·방법·영수증 도장이 같이 쓰는 결론 한 문장 */
export function conclusionHeadline(
  paths: PathVerdict[],
  recommendation: PathRecommendation,
): string {
  return headlineOfCode(conclusionCode(paths, recommendation));
}

/** 결론의 기준 집 하나. 홈·영수증·저축 계산이 모두 이 집값에서 시작한다. */
export interface ConclusionBasis {
  candidateId: string;
  name: string;
  priceMan: number;
  /** "담은 집" | "예시 후보" */
  kindLabel: string;
}

export interface GuideFit {
  /** 결론의 기준 집. 비교할 집이 없으면 null */
  basis: ConclusionBasis | null;
  /** 두 길이 비긴 결론. 비기지 않았으면 null */
  tie: TieConclusion | null;
  headline: string;
  headlinePath: PathId | null;
  decisive: string;
  axes: FitAxis[];
  triggers: FitTrigger[];
  paths: PathVerdict[];
  recommendation: PathRecommendation;
}

export interface GuideFitArgs {
  conditions: Conditions;
  ceilingMan: number;
  regionLabel: string;
  candidateKind: string;
  /** 고른 지역 안 후보(홈 결론 기준) */
  candidates: FitCandidate[];
  /** 지역 비교용 전체 후보 */
  compareCandidates?: FitCandidate[];
  fit: FitInput;
  stations?: readonly StationTuple[];
  /** 계약검토 단계 후보 이름. 있으면 순서 트리거를 띄운다. */
  contractCandidateName?: string;
  now?: Date;
}

export function guideFit(args: GuideFitArgs): GuideFit {
  const now = args.now ?? new Date();
  const paths = evaluatePaths(
    args.conditions,
    args.candidates.map((c) => c.priceMan),
  );
  const recommendation = recommendPath(
    paths,
    resolveConditions(args.conditions).userType,
  );
  const evals = args.candidates.map((candidate) => ({
    candidate,
    ev: evaluateCandidate(candidate.priceMan, args.conditions),
  }));
  const affordable = evals.filter((e) => e.ev.affordable);
  const borderline = evals.filter((e) => e.ev.verdict === "borderline");
  const closest = [...evals].sort((a, b) => a.ev.shortfallMan - b.ev.shortfallMan)[0];
  const reference = (affordable[0] ?? closest)?.candidate ?? null;
  // 두 직장 축은 좌표가 정확한 후보로 잰다. 가장 가까운 후보 좌표가
  // 부정확하면 다음 후보를 쓰되 누구 기준인지 문구에 남긴다.
  const computable = (e: (typeof evals)[number]) =>
    e.candidate.lat !== undefined &&
    e.candidate.lng !== undefined &&
    canComputeStationDistance(resolveCoordPrecision(e.candidate));
  const workEntry =
    affordable.find(computable) ??
    [...evals].sort((a, b) => a.ev.shortfallMan - b.ev.shortfallMan).find(computable);
  const workReference = workEntry?.candidate ?? reference;
  const ceiling = formatMan(args.ceilingMan);

  const money: FitAxis =
    evals.length === 0
      ? { id: "money", name: "돈", mark: "q", line: `상한 ${ceiling} · 비교할 후보가 없어요` }
      : affordable.length > 0
        ? {
            id: "money",
            name: "돈",
            mark: "ok",
            line: `상한 ${ceiling} · 살 수 있는 후보 ${affordable.length}곳`,
          }
        : borderline.length > 0
          ? {
              id: "money",
              name: "돈",
              mark: "q",
              line: `상한 ${ceiling} · 경계 후보 ${borderline.length}곳, 확인 필요`,
            }
          : {
              id: "money",
              name: "돈",
              mark: "no",
              line: `상한 ${ceiling} · 가장 가까운 ${args.candidateKind === "예시 후보" ? "예시 후보" : "후보"}는 필요현금이 ${formatMan(closest.ev.shortfallMan)} 부족`,
            };

  const recommended = paths.find((p) => p.id === recommendation.pathId) ?? null;
  const pathAxis: FitAxis = recommended
    ? {
        id: "path",
        name: "경로",
        mark: recommendation.uncertain ? "q" : "ok",
        line: `${recommended.name} — ${recommended.numberLabel}`,
      }
    : { id: "path", name: "경로", mark: "q", line: "한 경로로 정하기 어려워요" };

  const region: FitAxis =
    evals.length === 0
      ? {
          id: "region",
          name: "지역",
          mark: "q",
          line: `${args.regionLabel}에 비교할 후보가 없어요`,
        }
      : affordable.length > 0
        ? {
            id: "region",
            name: "지역",
            mark: "ok",
            line: `${args.regionLabel} · ${args.candidateKind} ${evals.length}곳 중 ${affordable.length}곳 가능`,
          }
        : borderline.length > 0
          ? {
              id: "region",
              name: "지역",
              mark: "q",
              line: `${args.regionLabel} · ${args.candidateKind} ${evals.length}곳 중 경계 ${borderline.length}곳, 확인 필요`,
            }
          : {
              id: "region",
              name: "지역",
              mark: "no",
              line: `${args.regionLabel} 후보는 상한을 넘어요`,
            };

  const headlinePath = recommendation.pathId;
  const tie = tieConclusion(recommendation);
  // 부족액은 가격-상한이 아니라 필요현금-보유현금이다. 가격과 상한을
  // 나란히 놓고 부족액을 붙이면 뺄셈이 안 맞는 문장으로 읽히므로,
  // 필요현금 기준으로 풀어 쓴다(보유현금 = 필요현금 - 부족액).
  const closestKind = args.candidateKind === "예시 후보" ? "예시 후보" : "후보";
  // 전세 추천이면 전세 필요현금이 가진 현금을 넘는지 결론 문장에서도
  // 밝힌다. 서울시 이자지원으로 닿는 경우와 버팀목·은행만으로는
  // 부족한 경우를 구분해 말한다(자격 확인 전 확정 금지).
  const jeonseCash = recommended?.id === "jeonse" ? recommended.jeonseCashMan : undefined;
  const jeonseCashLine = jeonseCash
    ? ` ${jeonseCashSentence(jeonseCash, recommended?.jeonseQual)}`
    : "";
  const basisEntry = affordable[0] ?? closest;
  const basis: ConclusionBasis | null = basisEntry
    ? {
        candidateId: basisEntry.candidate.id,
        name: basisEntry.candidate.name,
        priceMan: basisEntry.candidate.priceMan,
        kindLabel: args.candidateKind === "예시 후보" ? "예시 후보" : "담은 집",
      }
    : null;
  const cashMan = effectiveCashMan(args.conditions);
  const decisive = tie && closest
    ? checkNowSentence(
        closest.candidate.priceMan,
        args.candidateKind === "예시 후보" ? "예시 후보는" : "담은 집은",
        closest.ev,
        cashMan,
      )
    : !recommended
    ? `${recommendation.reason}. 상한 ${ceiling}.`
    : recommended.id === "now"
      ? `상한 안에 드는 후보가 ${affordable.length}곳 있어요.`
      : closest && closest.ev.shortfallMan > 0
        ? `가장 가까운 ${closestKind}는 ${formatMan(closest.candidate.priceMan)}이에요. 대출을 받아도 필요현금이 ${formatMan(closest.ev.requiredCashMan)}인데 가진 현금은 ${formatMan(closest.ev.requiredCashMan - closest.ev.shortfallMan)}이라 ${formatMan(closest.ev.shortfallMan)} 모자라요.`
        : closest
          ? `가장 가까운 ${closestKind}는 ${formatMan(closest.candidate.priceMan)}이에요. 필요현금 ${formatMan(closest.ev.requiredCashMan)}은 닿지만 확정 전 확인이 남았어요.`
          : `상한 ${ceiling}. 비교할 후보부터 모을 수 있어요.`;

  return {
    basis,
    tie,
    decisive: decisive + jeonseCashLine,
    headline: conclusionHeadline(paths, recommendation),
    headlinePath,
    axes: [
      money,
      workAxis(
        workReference,
        args.fit,
        args.stations,
        workReference && reference && workReference.id !== reference.id
          ? workReference.name
          : undefined,
      ),
      timingAxis(args.conditions, args.fit, now),
      pathAxis,
      region,
    ],
    triggers: fitTriggers(args, closest, reference, now),
    paths,
    recommendation,
  };
}

/**
 * 경계인 집의 이유 한 줄. 필요한 현금이 두 값인 까닭(대출이 줄 수 있음)을
 * 같은 자리에서 밝힌다.
 */
function checkNowSentence(
  priceMan: number,
  kindWithParticle: string,
  ev: ReturnType<typeof evaluateCandidate>,
  cashMan: number,
): string {
  const { highMan } = ev.requiredCashRangeMan;
  const gap = highMan - cashMan;
  return (
    `가장 가까운 ${kindWithParticle} ${formatMan(priceMan)}이에요. 대출이 다 나오면 현금 ${formatMan(ev.requiredCashMan)}으로 살 수 있어요.` +
    (gap > 0
      ? ` 대출이 덜 나오면(방공제) 등기비용까지 최대 ${formatMan(highMan)}이 필요해서 ${formatMan(gap)} 모자라요.`
      : " 확정 전 확인이 남았어요.")
  );
}

/** 해당 상태일 때만 뜨는 한 줄 경고. 전 사용자 상시 노출 금지. */
function fitTriggers(
  args: GuideFitArgs,
  closest: { candidate: FitCandidate; ev: ReturnType<typeof evaluateCandidate> } | undefined,
  reference: FitCandidate | null,
  now: Date,
): FitTrigger[] {
  const triggers: FitTrigger[] = [];
  const c = resolveConditions(args.conditions);

  // 순서 비가역성: 계약 단계 / 혼인신고 전
  if (args.contractCandidateName) {
    triggers.push({
      id: "order",
      line: `※ 계약 단계 후보(${args.contractCandidateName})가 있습니다. 대출 사전심사와 배우자 확인 전 계약금 지급은 하지 마시기 바랍니다.`,
    });
  } else if (args.fit.marriageRegistered === false) {
    triggers.push({
      id: "order",
      line: "※ 혼인신고 순서가 자격을 바꿉니다. 신고 전 신혼특공·신혼 대출 자격 확인이 필요합니다.",
      whyCard: { cardId: "marriage-timing", label: "혼인신고 시점" },
    });
  }

  // 절벽 타이밍: 정책대출 소득 경계·혼인 7년 경계 근처
  const combined = combinedIncomeOf(c);
  // 정책대출 소득 경계는 사실 레지스트리 값을 쓴다(보금자리 기본·
  // 디딤돌 신혼 상향·신생아 특례 기본). 숫자 사본 금지.
  const cliffBoundaries = [
    FACTS["fact:bogeumjari.income-cap.base"].value,
    FACTS["fact:didimdol.income-cap.raised"].value,
    FACTS["fact:newborn.income-cap.base"].value,
  ];
  const cliffLimit =
    combined !== undefined
      ? cliffBoundaries.find(
          (limit) => Math.abs(combined - limit) <= limit * 0.07,
        )
      : undefined;
  if (cliffLimit !== undefined && combined !== undefined) {
    triggers.push({
      id: "cliff",
      line: `합산소득 ${formatMan(combined)} · 정책대출 경계 ${formatMan(cliffLimit)} 근처. 소득 상승 시 자격이 닫힐 수 있습니다.`,
    });
  } else if (c.marriageYears !== undefined && c.marriageYears >= 6 && c.marriageYears <= 7) {
    triggers.push({
      id: "cliff",
      line: "혼인 7년 경계 임박. 신혼 자격 종료 전 사용 여부 확정 필요.",
    });
  }

  // 다자 거부권: 한쪽 직장만 알거나 한쪽이 멀 때
  const legs = reference ? workLegs(reference, args.fit, args.stations) : [];
  const oneSided = Boolean(args.fit.workMine) !== Boolean(args.fit.workSpouse);
  const farLeg = legs.some(
    (l) => l.distanceM !== null && l.distanceM > FAR_M,
  );
  if (oneSided || farLeg) {
    triggers.push({
      id: "veto",
      line: "한쪽 출퇴근이 길면 배우자 반대 가능. 두 직장 거리 병기 확인.",
      whyCard: { cardId: "work-parent-distance", label: "거리 읽는 법" },
    });
  }

  // 총비용 착시: 점값은 닿는데 세금·중개·등기 구간에서 막힐 때
  if (
    closest &&
    closest.ev.affordablePointEstimate &&
    !closest.ev.affordable
  ) {
    triggers.push({
      id: "total-cost",
      line: `집값만으론 닿아 보여도 세금·중개·등기 포함 필요현금은 ${formatMan(closest.ev.requiredCashRangeMan.highMan)}입니다.`,
    });
  }

  // 출구 리스크: 오래됐거나 작은 단지
  if (reference && reference.builtYear > 0) {
    const age = now.getFullYear() - reference.builtYear;
    const small = reference.households !== undefined && reference.households < 100;
    if (age >= 25 || small) {
      triggers.push({
        id: "exit",
        line: `${reference.name} — ${age}년차${reference.households ? `·${reference.households}세대` : ""}라 팔 때 거래가 적을 수 있어요.`,
      });
    }
  }

  return triggers.slice(0, 3);
}

export interface CandidateFitArgs {
  conditions: Conditions;
  candidate: FitCandidate;
  fit: FitInput;
  stations?: readonly StationTuple[];
  recommendedPathId: PathId | null;
  inChosenRegion: boolean;
  regionLabel: string;
  now?: Date;
}

export function candidateFitAxes(args: CandidateFitArgs): FitAxis[] {
  const ev = evaluateCandidate(args.candidate.priceMan, args.conditions);
  const money: FitAxis = ev.affordable
    ? {
        id: "money",
        name: "돈",
        mark: "ok",
        line: `필요현금 ${formatMan(ev.requiredCashMan)} · 지금 가능`,
      }
    : ev.verdict === "borderline"
      ? {
          id: "money",
          name: "돈",
          mark: "q",
          line: `필요현금 ${formatMan(ev.requiredCashMan)} · 구간 상단 ${formatMan(ev.requiredCashRangeMan.highMan)} 확인 필요`,
        }
      : {
          id: "money",
          name: "돈",
          mark: "no",
          line: `필요현금 ${formatMan(ev.requiredCashMan)} · ${formatMan(ev.shortfallMan)} 부족`,
        };

  const legs = workLegs(args.candidate, args.fit, args.stations);
  const work: FitAxis =
    legs.length === 0
      ? {
          id: "work",
          name: "두 직장",
          mark: "q",
          line: "직장역을 넣으면 두 출퇴근을 같이 봐요",
          actionLabel: "직장역 2개 넣기",
      actionInput: "input:workMine",
        }
      : legs.length === 1
        ? {
            id: "work",
            name: "두 직장",
            mark: "q",
            line: `${legs[0].who} ${legs[0].stationName}만 입력됨 — 나머지 한쪽도 필요`,
            actionLabel: "나머지 직장역 넣기",
            actionInput: args.fit.workMine ? "input:workSpouse" : "input:workMine",
          }
        : legs.some((l) => l.distanceM === null)
          ? { id: "work", name: "두 직장", mark: "q", line: "좌표가 정확하지 않아 거리를 못 재요" }
          : {
              id: "work",
              name: "두 직장",
              mark: legs.some((l) => (l.distanceM as number) > FAR_M) ? "no" : "ok",
              line: legs
                .map(
                  (l) =>
                    `${l.who} 직선 ${formatDistanceM(l.distanceM as number)} ${l.relation}`,
                )
                .join(" · "),
            };

  const path: FitAxis =
    args.recommendedPathId === null
      ? { id: "path", name: "경로", mark: "q", line: "경로 판정 확정 전" }
      : args.recommendedPathId === "now" && ev.affordable
        ? { id: "path", name: "경로", mark: "ok", line: "지금 매수 판정과 맞아요" }
        : args.recommendedPathId === "now"
          ? { id: "path", name: "경로", mark: "no", line: "지금 매수 판정인데 이 집은 돈이 모자라요" }
          : { id: "path", name: "경로", mark: "no", line: "지금 매수는 판정과 어긋나요" };

  const district = args.candidate.address.split(/\s+/)[0] ?? "";
  const region: FitAxis = args.inChosenRegion
    ? {
        id: "region",
        name: "지역",
        mark: "ok",
        line: `${district} · 고른 지역(${args.regionLabel}) 안`,
      }
    : {
        id: "region",
        name: "지역",
        mark: "no",
        line: `${district} · 고른 지역(${args.regionLabel}) 밖`,
      };

  return [
    money,
    work,
    timingAxis(args.conditions, args.fit, args.now ?? new Date()),
    path,
    region,
  ];
}

export interface RegionCompare {
  columns: { label: string; sub: string }[];
  rows: { label: string; cells: [string, string] }[];
  conclusion: string;
}

/**
 * 지역 트레이드오프: 고른 지역 가장 가까운 후보 vs 다른 지역(없으면
 * 같은 지역 다음 후보). 실데이터만 쓰고, 모르는 값은 확인 필요로 둔다.
 */
export function regionCompare(args: GuideFitArgs): RegionCompare | null {
  const now = args.now ?? new Date();
  const focusIds = new Set(args.candidates.map((c) => c.id));
  const byShortfall = (list: FitCandidate[]) =>
    list
      .map((candidate) => ({
        candidate,
        ev: evaluateCandidate(candidate.priceMan, args.conditions),
      }))
      .sort((a, b) => a.ev.shortfallMan - b.ev.shortfallMan);
  const focus = byShortfall(args.candidates);
  if (focus.length === 0) return null;
  const outside = byShortfall(
    (args.compareCandidates ?? []).filter((c) => !focusIds.has(c.id)),
  );
  const a = focus[0];
  const b = outside[0] ?? focus.find((e) => e.candidate.id !== a.candidate.id);
  if (!b) return null;

  const legText = (
    entry: (typeof focus)[number],
    who: "나" | "배우자",
  ): string => {
    const leg = workLegs(entry.candidate, args.fit, args.stations).find(
      (l) => l.who === who,
    );
    if (!leg) return "직장역 입력 필요";
    if (leg.distanceM === null) return "좌표 확인 필요";
    return `직선 ${formatDistanceM(leg.distanceM)} · ${leg.relation}`;
  };
  const giveUp = (entry: (typeof focus)[number]): string => {
    const parts: string[] = [];
    if (entry.ev.shortfallMan > 0) parts.push(`현금 ${formatMan(entry.ev.shortfallMan)} 부족`);
    const legs = workLegs(entry.candidate, args.fit, args.stations);
    if (legs.some((l) => l.distanceM !== null && l.distanceM > FAR_M)) {
      parts.push("한쪽 출퇴근");
    }
    if (
      entry.candidate.builtYear > 0 &&
      now.getFullYear() - entry.candidate.builtYear >= 25
    ) {
      parts.push("수리·주차 확인");
    }
    return parts.length ? parts.join(" · ") : "뚜렷한 포기 없음";
  };
  const houseText = (entry: (typeof focus)[number]): string => {
    const age =
      entry.candidate.builtYear > 0
        ? `준공 ${now.getFullYear() - entry.candidate.builtYear}년차`
        : "준공연도 미입력";
    return `${age}${entry.candidate.rooms ? ` · 방 ${entry.candidate.rooms}개` : ""}`;
  };
  const moneyText = (entry: (typeof focus)[number]): string =>
    entry.ev.affordable
      ? `${formatMan(entry.candidate.priceMan)} · 지금 가능`
      : entry.ev.verdict === "borderline"
        ? `${formatMan(entry.candidate.priceMan)} · 경계, 확인 필요`
        : `${formatMan(entry.candidate.priceMan)} · ${formatMan(entry.ev.shortfallMan)} 부족`;

  return {
    columns: [
      { label: a.candidate.name, sub: a.candidate.address },
      { label: b.candidate.name, sub: b.candidate.address },
    ],
    rows: [
      { label: "돈", cells: [moneyText(a), moneyText(b)] },
      { label: "집", cells: [houseText(a), houseText(b)] },
      { label: "나 직장", cells: [legText(a, "나"), legText(b, "나")] },
      { label: "배우자 직장", cells: [legText(a, "배우자"), legText(b, "배우자")] },
      { label: "포기하는 것", cells: [giveUp(a), giveUp(b)] },
    ],
    conclusion: compareConclusion(a, b),
  };
}

/** 두 집 비교 한 줄. 판정(가능·경계·부족)이 다르면 그 차이를 그대로 말한다. */
function compareConclusion(
  a: { candidate: { name: string }; ev: { verdict: AffordabilityVerdict } },
  b: { candidate: { name: string }; ev: { verdict: AffordabilityVerdict } },
): string {
  const va = a.ev.verdict;
  const vb = b.ev.verdict;
  if (va === "affordable" && vb === "affordable")
    return "둘 다 현금 범위 안. 두 직장 거리로 구분.";
  if (va === "unaffordable" && vb === "unaffordable")
    return "어느 쪽도 지금 돈으론 닿지 않아요.";
  if (va === "borderline" && vb === "borderline")
    return "둘 다 경계예요. 자격과 비용 확인이 먼저예요.";
  if (va === "affordable" || vb === "affordable") {
    const ok = va === "affordable" ? a : b;
    const other = ok === a ? b : a;
    return other.ev.verdict === "borderline"
      ? `${ok.candidate.name} 쪽은 지금 돈으로 닿고, ${other.candidate.name} 쪽은 경계라 확인이 필요해요.`
      : `${ok.candidate.name} 쪽만 지금 돈으로 닿아요.`;
  }
  const near = va === "borderline" ? a : b;
  return `${near.candidate.name} 쪽은 경계라 확인이 필요하고, 다른 쪽은 현금이 모자라요.`;
}
