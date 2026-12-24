// 후보 상세: 결론 → 가격 근거 → 리스크 → 다음 행동 → 동네(원격 임장, 접힘 깊이).
// 실거래·임장 데이터 출처: seoul-home-inspection/report.md (확인일 2026-12-13,
// 국토교통부 실거래 신고자료를 재게시한 공개 페이지 교차 확인),
// 센텀은 seoul-home-intel/weekly_2026-12-14.md (2026-12-14, eolith·집품 교차).
// 금액은 예시 프로필 기준이며 개인 재무값이 아니다.

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  candidateSourceLine,
  hasKnownGap,
  isCandidateExpired,
  isDiscoverCandidateId,
  isExampleCandidateId,
  isCandidateStale,
  type Candidate,
} from "./data";
import {
  DEFAULT_CONDITIONS,
  diagnose,
  evaluateCandidate,
  formatMan,
  type Conditions,
  type PathId,
} from "./calc";
import { PriceBar } from "./candidateCard";
import { candidateFitAxes, type FitAxis, type FitInput } from "./fit";
import { AxesList } from "./fitUi";
import type { StationTuple } from "./transport";
import { TradeLookup } from "./tradeLookup";
import { RentLookup } from "./rentLookup";
import { ExcludeButton, JourneyChecklist, loadMarks, SaveIconButton, setCandidateMark } from "./compare";
import { formatGapPct, type TradesResult } from "./trades";
import {
  classifyHousingType,
  housingTypeChipText,
  needsNonApartmentCaution,
} from "./housingType";
import { resolveCoordPrecision } from "./transport";
import { TransportLine } from "./transportSection";
import { focusInputField, Fold } from "./ui";
import { ComplexSpecRows } from "./specRows";
import { ReasonChips } from "./reasonChips";
import type { Reason } from "./ontology/reasons";
import { SchoolLine } from "./schoolSection";
import { ViewPanel } from "./viewPanel";

interface DetailTrade {
  date: string;
  floor: string;
  priceMan: number;
  /** 후보와 같은 면적 타입인지. 다르면 괴리를 계산하지 않는다. */
  sameType: boolean;
  areaSqm?: number;
  note?: string;
}

interface DetailExtra {
  trades: DetailTrade[];
  priceNotes: string[];
  neighborhood: string[];
  risks: string[];
  brokerQuestions: string[];
  sourceNote: string;
}

const REPORT_SOURCE = "출처: 국토교통부 신고자료 교차 확인 · 2026-12-13";

const EXTRA: Record<string, DetailExtra> = {
  sindonga: {
    trades: [
      { date: "2026-08-30", floor: "8층", priceMan: 50_000, sameType: true, note: "최근 거래" },
      { date: "2026-03-31", floor: "8층", priceMan: 48_000, sameType: true },
      { date: "2025-04-22", floor: "11층", priceMan: 51_700, sameType: true, note: "최근 3년 최고" },
      { date: "2024-02-15", floor: "5층", priceMan: 48_200, sameType: true },
    ],
    priceNotes: [
      "전용 84.30㎡ 단일 평형. 최근 3년 매매 4건 평균 4억 9,475만원.",
      "같은 단지 다른 호가: 리모델링한 5층 5억 2,000만원, 2층 5억 6,000만원. 리모델링 5층보다 후보 2층이 비싼 구조라 협상 여지가 큼.",
      "후보가 비교 거래(5~11층)보다 저층이라 실제 괴리는 표기보다 클 수 있음 (추정).",
    ],
    neighborhood: [
      "관악산역 직선 630~658m. 도보 10분 표기가 있으나 같은 단지 매물 하나는 15분 표기, 리뷰는 “산꼭대기라 도보로 다니기 힘듦”, “급경사”.",
      "버스 5515 종점이 단지 앞(도보 4분)이라 착석 출근은 장점, 버스 한 대뿐이라 퇴근 혼잡 리뷰도 있음.",
      "배정 서울삼성초 직선 약 392~462m, 삼성중 약 402~432m, 어린이집 도보 5분권.",
      "1개 동 107세대, 1994년 준공, 복도식, 주차 세대당 1.13대.",
      "실거주 리뷰: 조용함, 관악산 조망, 주차 여유. 단점: 언덕(유모차 힘듦), 복도식 구축.",
    ],
    risks: [
      "급경사 입지 · 언덕 조건과 충돌.",
      "1994년 준공 복도식, 용적률 327%로 재건축 기대 낮음 (추정). 거래량 적어 환금성 낮음.",
      "2층 복도·놀이터 소음, 일조 차폐, 습기·결로는 현장 확인 필요.",
    ],
    brokerQuestions: [
      "같은 단지 다른 매물과 비교해 이 가격의 근거는요?",
      "실거래(최근 5억, 3년 최고 5억 1,700만원) 대비 호가 근거와 수리 내역은요?",
      "샷시·보일러 교체 이력과 베란다 확장 양성화 여부는요?",
      "관리비 포함 항목과 장기수선충당금 잔액은요?",
      "매도 사유와 가격 조정 폭은요?",
      "역까지 오르막 실제 도보 시간은요?",
    ],
    sourceNote: REPORT_SOURCE,
  },
  muhak: {
    trades: [
      { date: "2024-02-19", floor: "7층", priceMan: 59_000, sameType: true, areaSqm: 75.23, note: "동일 타입 마지막 거래" },
      { date: "2026-08-18", floor: "5층", priceMan: 57_000, sameType: false, areaSqm: 59.38, note: "단지 최근 매매" },
      { date: "2026-04-07", floor: "10층", priceMan: 54_800, sameType: false, areaSqm: 59.38 },
      { date: "2026-02-24", floor: "2층", priceMan: 55_000, sameType: false, areaSqm: 59.38 },
      { date: "2025-05-31", floor: "9층", priceMan: 49_000, sameType: false, areaSqm: 59.38 },
    ],
    priceNotes: [
      "전용 75.23㎡ 타입은 단지 내 2세대뿐이라 동일 타입 실거래 표본이 2024년 1건이 사실상 전부.",
      "그 사이 주력 59.38㎡가 +11.8% 올라, 같은 상승률 적용 시 추정 약 6억 5,900만원 — 호가는 이 추정치 대비 약 +1.1%.",
      "전용 평당가 호가 약 2,944만원/평 vs 59타입 최근 실거래 약 3,174만원/평. 큰 타입이 평당으로는 쌈.",
    ],
    neighborhood: [
      "봉천역 직선 약 290~300m, 도보 5~7분으로 출처별 상이. 단지가 역보다 약 20m 높음 (지형 추정).",
      "실거주 후기 8건 평균 2.7/5, 단점 1위가 언덕(5건). 장점 1위는 조용한 동네.",
      "배정 서울관악초 직선 340~390m, 봉림중 바로 옆(79~109m). 학군 평가는 낮음.",
      "81세대, 1998년 준공, 주차 세대당 0.8대, 복도식, 동향.",
      "편의점·슈퍼(116m) 가까움, 대형마트 도보권은 약함. 병원 약 623~625m.",
    ],
    risks: [
      "언덕 — 도보 5분은 내리막 기준일 가능성. 저녁 귀가 오르막 체감이 핵심 변수.",
      "75타입 2세대라 시세 검증·환금성 약함. 1998년 준공 81세대 나홀로 단지.",
      "주차 0.8대, 동향 채광 시간, 병원 구급차 소음은 현장 확인 필요.",
    ],
    brokerQuestions: [
      "리모델링 범위·시점은요? 샷시 포함인가요?",
      "배관·보일러 교체 이력, 누수·결로 이력은요?",
      "등기부로 융자 없음을 확인할 수 있나요? 발코니 확장 신고 여부는요?",
      "관리비 내역과 장기수선 적립, 대지지분은요?",
      "주차 등록 대수와 저녁 실제 주차 상황은요?",
      "매도 사유와 협상 여지는요? (근거선 약 6억 5,900만원)",
      "실제 입주 가능일은요?",
    ],
    sourceNote: REPORT_SOURCE,
  },
  coscosu: {
    trades: [
      { date: "2024-09-06", floor: "3층", priceMan: 51_500, sameType: true, areaSqm: 75.65, note: "후보와 같은 면적·같은 층" },
      { date: "2019-06-01", floor: "4층", priceMan: 49_500, sameType: true, areaSqm: 75.65, note: "같은 면적 이전 거래" },
      { date: "2026-08-05", floor: "6층", priceMan: 70_000, sameType: false, areaSqm: 95.54, note: "단지 최근 거래, 후보보다 19.89㎡ 큼" },
      { date: "2020-08-05", floor: "5층", priceMan: 50_500, sameType: false, areaSqm: 67.28 },
    ],
    priceNotes: [
      "호가 7억은 더 큰 평형(95.54㎡)의 최근 실거래가와 똑같은 가격. 가격 근거가 가장 약한 후보.",
      "KB시세 일반가 5억 7,600만원(2026-12-04) 대비 +21.5%.",
      "전세 실거래 2026-10-16, 같은 면적·층 전세 5억원 신규 계약 신고 — 이 매물에 전세 임차인이 들어간 갭 매물인지 확인 필요 (동일 호실 여부 미확인).",
    ],
    neighborhood: [
      "서울대입구역 도보 11분/700m 표기, 낙성대역 13분. 역 도보 10분 조건 이미 초과.",
      "실거주 리뷰: “경사가 있어서 오갈 때 꽤 힘들 수 있습니다. 거의 언덕 최고 높은 위치”.",
      "19세대 1개동, 2007년 준공, 주차 세대당 1.05~1.1대. 소규모라 관리 정보 공개 데이터 없음.",
      "샤로수길 외식 상권, 마트·시장·공원 도보권. 배정 초등학교 표기가 출처마다 엇갈림 (미확인).",
      "리뷰 2건 평점 3.0: 넓은 구조·주차 여유 긍정, 경사·인접 건물 근접 부정.",
    ],
    risks: [
      "호가 실거래 대비 +35.9% — 가격 근거 부족이 최대 문제.",
      "역 도보 11분 + 언덕 최상단으로 조건 2개 위반.",
      "전세 임차인 승계 가능성 미확인. 19세대 초소규모 환금성·관리 리스크.",
      "3층 일조·시선 간섭(인접 건물 근접), 누수·결로는 현장 확인 필요.",
    ],
    brokerQuestions: [
      "2026-10-16 전세 5억원 계약이 이 호실인가요? 임차인 만기와 입주 가능일은요?",
      "호가 7억 근거는요? 큰 평형(95.54㎡) 7억 거래를 알고 계신가요? 조정 폭은요?",
      "역 실제 도보 시간과 경사, 겨울 제설 주체는요?",
      "보일러·창호·누수 이력은요?",
      "관리비 구성과 장기수선 적립은요?",
      "매도 사유와 매물 등록 기간은요?",
    ],
    sourceNote: REPORT_SOURCE,
  },
  sinbong: {
    trades: [
      { date: "2025-11-13", floor: "15층", priceMan: 63_000, sameType: true, note: "최근 거래" },
      { date: "2025-10-03", floor: "8층", priceMan: 63_000, sameType: true },
      { date: "2025-04-08", floor: "11층", priceMan: 61_000, sameType: true },
      { date: "2025-03-22", floor: "5층", priceMan: 58_000, sameType: true, note: "저층 거래" },
      { date: "2025-03-08", floor: "9층", priceMan: 61_500, sameType: true },
      { date: "2024-10-11", floor: "4층", priceMan: 58_500, sameType: true, note: "저층 거래" },
    ],
    priceNotes: [
      "전용 59.75㎡. 최근 매매가 2025-11-13으로 최근 1년 매매 0건. 2025년 9건 중앙값 6억원.",
      "KB시세 일반가 6억 3,000만원, 상위 6억 5,000만원 (2026-12-11).",
      "대상은 저층인데 6억 3,000만원 거래는 15층·8층이었고, 저층 거래는 5억 8,000만~5억 8,500만원. 수리 상태가 프리미엄을 정당화하는지가 핵심.",
      "매물 만료 2026-12-18 표기 (2026-12-13 확인 기준).",
    ],
    neighborhood: [
      "서울대입구역 직선 약 490m, 도보 표기 7~10분(후기 13분 의견도 있음). 단지 평지 후기 반복 — 후보 중 유일한 평지.",
      "신봉초 직선 73~118m 도보 약 2분, 어린이집 97m. 시장·슈퍼·의원 밀집, 대형마트는 약함.",
      "277세대(전용 59㎡대 127세대 + 34~35㎡대 150세대 공공임대 성격), 1999년 준공, 복도식 방3/욕실1.",
      "주차 총 140대, 277세대 기준 세대당 0.51대. 다만 “자리가 남는다”는 후기가 반복돼 체감은 스펙보다 나을 가능성.",
      "후기 19건 평균 3.8점: 조용함·평지·초등 근접 긍정, 벌레·단열·층간소음 부정.",
    ],
    risks: [
      "최근 1년 매매 0건으로 가격 발견·환금성 약함. 호가 실거래 대비 +11.1%에 저층.",
      "1999년 준공 복도식 욕실1, 주차 공식 0.51대, 임대 150세대 혼합 단지.",
      "저층 채광·결로·외풍, 밤 주차 실태는 현장 확인 필요.",
    ],
    brokerQuestions: [
      "정확한 동·층·호수와 매물 만료 후 재등록·가격 조정 계획은요?",
      "7억 근거를 실거래·KB시세와 비교해 설명해 주실 수 있나요? 저층 할인 반영과 협상 하한은요?",
      "샤시 포함 수리 범위·연도·영수증은요? 보일러·주방·욕실·배관 교체 시점은요?",
      "누수·결로·벌레 이력은요?",
      "공실인가요, 임차인이 있나요? 입주 협의는요?",
      "최근 관리비와 겨울 가스비, 주차 등록 방식과 밤 실태는요?",
      "같은 단지 매물 14건 대비 이 매물의 선택 이유는요?",
    ],
    sourceNote: REPORT_SOURCE,
  },
  "namhyeon-centum": {
    trades: [
      { date: "2026-05-22", floor: "5층", priceMan: 67_000, sameType: true, areaSqm: 79.86, note: "최근 거래" },
      { date: "2026-05-19", floor: "4층", priceMan: 68_500, sameType: true, areaSqm: 79.86, note: "후보와 같은 층·같은 가격 — 같은 집 재매물 여부 확인 필요" },
      { date: "2025-06-05", floor: "5층", priceMan: 68_000, sameType: true, areaSqm: 79.4 },
    ],
    priceNotes: [
      "실거래 3건을 eolith·집품 두 곳에서 교차 확인 (2026-12-14). 괴리 +2.2%로 후보 중 최소.",
      "단, 2026-05-19 4층 6억 8,500만원 실거래와 후보(4층, 6억 8,500만원)가 같은 층·같은 가격이라 같은 집 재매물 여부 확인 필요.",
      "후보 전용 79.4㎡ 표기와 실거래 79.86㎡ 표기가 섞여 있어 면적 표기 확인 필요.",
    ],
    neighborhood: [
      "남현동 평지, 사당역 도보 3분 표기. 방3/욕실2, 주차 세대당 2대 표기.",
      "연립 12세대, 2012년 준공, 남동향 4층/7층.",
      "실거주 후기 집계(2025-06 작성): 교통 편리 vs 식당 소음·냄새·벌레.",
      "좌표 미확인 — 지도 위치는 검증 전.",
    ],
    risks: [
      "연립(아파트 아님) — 대출·보증 조건이 아파트와 다를 수 있어 확인 필요.",
      "세입자 거주 중, 임대차 만기 경과 표기 — 인도 일정 확인 필요.",
      "같은 층·같은 가격 실거래가 있어 재매물/단기 재거래 여부 미확인.",
    ],
    brokerQuestions: [
      "2026-05-19 4층 6억 8,500만원 실거래와 같은 집인가요? 재매물이라면 사유는요?",
      "세입자 퇴거·인도 일정은요? 임대차 계약 만기와 보증금 규모는요?",
      "전용면적 표기(79.4㎡ vs 79.86㎡) 중 정확한 값은요?",
      "연립이라 대출 한도·금리 조건이 어떻게 되나요?",
      "관리비와 장기수선 적립, 주차 실제 배정은요?",
      "누수·결로 이력과 수리 내역은요?",
    ],
    sourceNote:
      "출처: 국토교통부 신고자료 교차 확인 · 2026-12-14",
  },
};

const GENERIC_QUESTIONS = [
  "등기부등본상 융자·권리관계는요?",
  "임차인 거주 여부와 입주 가능일은요?",
  "수리 내역(샷시·보일러·주방·욕실)과 시점은요?",
  "누수·결로 이력은요?",
  "관리비 내역과 장기수선충당금 잔액은요?",
  "매도 사유와 가격 조정 폭은요?",
];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

const bodyStyle: CSSProperties = {
  margin: "0 0 8px",
  fontSize: 15,
  lineHeight: 1.6,
  wordBreak: "keep-all",
  color: "var(--ink-soft)",
};
const mutedStyle: CSSProperties = { ...bodyStyle, fontSize: 13, color: "var(--muted)" };
const listStyle: CSSProperties = { margin: 0, paddingLeft: 20 };
const liStyle: CSSProperties = { ...bodyStyle, margin: "0 0 8px" };
const thStyle: CSSProperties = {
  textAlign: "left",
  fontSize: 12,
  color: "var(--muted)",
  fontWeight: 600,
  padding: "8px 8px 8px 0",
  borderBottom: "1px solid var(--line)",
  whiteSpace: "nowrap",
};
const tdStyle: CSSProperties = {
  fontSize: 14,
  padding: "12px 8px 12px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
};

export interface CandidateDetailProps {
  candidate: Candidate;
  onClose: () => void;
  /** 생략하면 예시 프로필(DEFAULT_CONDITIONS)로 계산한다. */
  conditions?: Conditions;
  /** 자동 조회 결과 저장 콜백. 시드·직접 추가 후보 모두 저장된다. */
  onTradesUpdate?: (result: TradesResult) => void;
  onMarkChange?: () => void;
  onDelete?: () => void;
  onJourneyChange?: () => void;
  /** 상황적합 입력(두 직장역·혼인신고 등). 없으면 ? 확인 필요로 판정한다. */
  fitInput?: FitInput;
  stations?: StationTuple[];
  recommendedPathId?: PathId | null;
  inChosenRegion?: boolean;
  regionLabel?: string;
  /** ? 축 입력 유도 칩을 눌렀을 때(축이 가리키는 입력칸 주소로 이동) */
  onFitAction?: (axis: FitAxis) => void;
  /** 주소가 지정한 후보 속성(#/find/<후보>/areaSqm). 표시 위치로 포커스한다. */
  focusField?: "areaSqm" | null;
  /** 사유 '해결' 칩: input ID가 가리키는 입력칸 주소로 이동한다. */
  onSolveInput?: (inputId: string) => void;
  /** 헤더(단지명+닫기) 바로 아래에 끼우는 블록. 덱 상세의 괴리·리스크 근거용. */
  afterHead?: ReactNode;
}

export function CandidateDetail({ candidate: c, onClose, conditions, onTradesUpdate, onMarkChange, onDelete, onJourneyChange, fitInput, stations, recommendedPathId, inChosenRegion, regionLabel, onFitAction, focusField, onSolveInput, afterHead }: CandidateDetailProps) {
  const [copied, setCopied] = useState<"idle" | "done" | "fail">("idle");
  const [kept, setKept] = useState(false);
  useEffect(() => {
    setKept(loadMarks()[c.id] === "saved");
  }, [c.id]);
  const [detailTab, setDetailTab] = useState<"summary" | "money" | "basis" | "area" | "progress">("summary");
  // 전용면적 주소 착지: 편집 UI를 새로 만들지 않고 표시 위치로 이동한다.
  useEffect(() => {
    if (focusField === "areaSqm") focusInputField("areaSqm");
  }, [focusField, c.id]);
  const cond = conditions ?? DEFAULT_CONDITIONS;
  const isExample = conditions === undefined;
  const ev = evaluateCandidate(c.priceMan, cond, { exclusiveAreaSqm: c.areaSqm });
  // 대시보드 스타일 시도(표시 전용): 가격 막대 기준 상한과 만료 D-day.
  // 상한은 기존 diagnose 결과를 그대로 읽을 뿐 계산을 바꾸지 않는다.
  const ceilingMan = diagnose(cond).ceilingMan;
  const expiryDays =
    c.expiresAt && !isCandidateExpired(c)
      ? Math.round(
          (Date.parse(`${c.expiresAt}T00:00:00Z`) -
            Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) /
            86_400_000,
        )
      : null;
  const housingCls = classifyHousingType(c.name, c.areaSqm);
  const nonApartmentCaution = needsNonApartmentCaution(housingCls);
  // 자격 제한은 사유 코드로 가른다: 토허 일반 안내(reason:land-permit)만
  // 접고, 실제 자격 제한(신용대출 1억 초과·전세대출 보유)은 경고로
  // 보이게 유지한다. 새 제한 사유가 생겨도 접히지 않도록 토허 안내가
  // 아닌 것은 전부 실제 제한으로 취급한다.
  const eligibility = ev.eligibilityRestrictions ?? [];
  const generalEligibility = eligibility.filter(
    (r) => r.code === "reason:land-permit",
  );
  const hardRestrictions = eligibility.filter(
    (r) => r.code !== "reason:land-permit",
  );
  const extra: DetailExtra = EXTRA[c.id] ?? {
    // 자동 조회 결과가 저장돼 있으면 아래 조회 표가 본표라 중복 행을 만들지 않는다.
    trades: c.trades && c.trades.length > 0 ? [] : c.lastTradeMan > 0 ? [
      {
        date: c.lastTradeDate,
        floor: "-",
        priceMan: c.lastTradeMan,
        sameType: true,
        note: "직접 입력한 실거래",
      },
    ] : [],
    priceNotes: [],
    neighborhood: [c.detail.neighborhood],
    risks: [c.detail.risk],
    brokerQuestions: GENERIC_QUESTIONS,
    sourceNote: `출처: ${c.source}${c.sourceId ? ` ${c.sourceId}` : ""}`,
  };

  const questionText = [
    `[${c.name}] 중개사 확인 질문`,
    `호가 ${formatMan(c.priceMan)}${c.areaSqm > 0 ? ` · 전용 ${c.areaSqm}㎡` : ""}${c.floor ? ` · ${c.floor}` : ""}${c.orientation ? ` · ${c.orientation}` : ""}`,
    "",
    ...extra.brokerQuestions.map((q, i) => `${i + 1}. ${q}`),
  ].join("\n");

  const tabs = [
    ["summary", "요약"],
    ["money", "돈"],
    ["basis", "근거"],
    ["area", "동네"],
    ["progress", "진행"],
  ] as const;
  // 계약 전 확인 줄마다 사유 코드를 함께 들고 다녀 '왜?'·'해결' 칩을
  // 붙인다(브리프 4.7). 다음 행동 줄은 사유가 아니라 칩이 없다.
  const checkItems: { key: string; text: string; reason?: Reason }[] = [
    { key: "next-action", text: c.detail.nextAction },
    ...[...hardRestrictions, ...generalEligibility, ...ev.verdictReasons].map(
      (reason) => ({
        key: `${reason.code}:${reason.text}`,
        text: reason.text,
        reason,
      }),
    ),
  ];
  const reasonChipsFor = (reason: Reason) => (
    <ReasonChips
      reason={reason}
      backLabel="상세로"
      onSolveInput={onSolveInput}
    />
  );

  return (
    <section aria-label={`${c.name} 상세`}>
      <div className="sheet-head">
        <div className="sheet-title-row" style={{ flex: 1, minWidth: 0 }}>
          <h2 className="sheet-title">{c.name}</h2>
          {isExampleCandidateId(c.id) && (
            <span className="example-tag">예시 후보</span>
          )}
        </div>
        <SaveIconButton candidateId={c.id} candidateName={c.name} onChange={onMarkChange} />
        <button type="button" className="sheet-close" onClick={onClose} aria-label="상세 닫기">
          ✕
        </button>
      </div>
      {afterHead}
      {/* 스펙 행(목업 B안)은 시트 폭 전체를 쓴다. 방·층·향·세대는 아래
          접힘 안 메타 줄(삭제 아님). 전용면적 착지 앵커 유지. */}
      <div className="detail-spec-full">
        <ComplexSpecRows
          location={c.address.split(/\s+/).slice(0, 2).join(" ")}
          areaSqm={c.areaSqm}
          buildYear={c.builtYear > 0 ? c.builtYear : null}
          areaAnchor={{ "data-input-field": "areaSqm", tabIndex: -1 }}
        />
      </div>

      <p className="sheet-verdict">
        {isCandidateExpired(c) && (
          <span className="verdict expired-badge" style={{ marginRight: 8 }}>
            매물 만료 · 재확인 필요
          </span>
        )}
        {expiryDays !== null && expiryDays >= 0 && expiryDays <= 7 && (
          <span className="verdict expired-badge" style={{ marginRight: 8 }}>
            만료 D-{expiryDays}
          </span>
        )}
        {c.detail.verdict}
      </p>
      <div className="stat-3col sheet-stats">
        <div>
          <p className="stat-label">가격</p>
          <p className="stat-num nowrap">{formatMan(c.priceMan)}</p>
        </div>
        <div>
          <p className="stat-label">필요현금</p>
          <p className="stat-num nowrap">{formatMan(ev.requiredCashMan)}</p>
        </div>
        <div>
          <p className="stat-label">부족</p>
          <p className="stat-num warn nowrap">{formatMan(ev.shortfallMan)}</p>
        </div>
      </div>
      <div className="detail-price-bar">
        <PriceBar priceMan={c.priceMan} ceilingMan={ceilingMan} />
      </div>
      {/* 핵심 경고는 접지 않는다 */}
      {nonApartmentCaution && (
        <p style={{ ...mutedStyle, color: "var(--warn)", fontWeight: 700 }} role="note">
          주의: 비아파트({housingTypeChipText(housingCls)})라 아파트 전제 숫자와
          다를 수 있습니다
        </p>
      )}
      {hardRestrictions.map((r) => (
        <p
          key={`${r.code}:${r.text}`}
          style={{ ...mutedStyle, color: "var(--warn)", fontWeight: 700 }}
          role="note"
        >
          자격 제한: {r.text}
          {reasonChipsFor(r)}
        </p>
      ))}

      {ev.shortfallMan > 0 && !ev.affordable ? (
        <>
          <p className="detail-shortfall-note" role="note">
            지금 현금 기준 필요현금 {formatMan(ev.shortfallMan)} 부족.
            중개사 질문보다 담아두고 가격·조건 변화를 지켜보는 편이 먼저입니다.
          </p>
          <button
            type="button"
            className="btn primary conclusion-primary detail-cta"
            aria-pressed={kept}
            onClick={() => {
              const next = kept ? null : "saved";
              setCandidateMark(c.id, next);
              setKept(!kept);
              onMarkChange?.();
            }}
          >
            {kept ? "담은 집 · 담기 취소" : "담아두고 지켜보기"}
          </button>
          <button
            type="button"
            className="btn detail-cta-secondary"
            onClick={async () => {
              setCopied((await copyText(questionText)) ? "done" : "fail");
            }}
          >
            {copied === "done"
              ? "복사됨"
              : copied === "fail"
                ? "복사 실패 — 길게 눌러 직접 복사"
                : "중개사 질문 복사"}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="btn primary conclusion-primary detail-cta"
          onClick={async () => {
            setCopied((await copyText(questionText)) ? "done" : "fail");
          }}
        >
          {copied === "done"
            ? "복사됨"
            : copied === "fail"
              ? "복사 실패 — 길게 눌러 직접 복사"
              : "중개사 질문 복사"}
        </button>
      )}
      <p className="detail-exclude-row">
        <ExcludeButton candidateId={c.id} onChange={onMarkChange} variant="text" />
      </p>

      {/* 상황적합 5축: 돈·두 직장·시기·경로·지역 */}
      <Fold
        title="상황 판정"
        summary={`돈·두 직장·시기·경로·지역${isExample ? " · 예시 프로필 기준" : ""}`}
      >
        <AxesList
          axes={candidateFitAxes({
            conditions: cond,
            candidate: c,
            fit: fitInput ?? {},
            stations,
            recommendedPathId: recommendedPathId ?? null,
            inChosenRegion: inChosenRegion ?? true,
            regionLabel: regionLabel ?? "고른 지역",
          })}
          onAction={onFitAction}
          backLabel="상세로"
        />
      </Fold>

      <ViewPanel
        key={c.id}
        orientationText={c.orientation || null}
        floorText={c.floor || null}
        households={c.households ?? null}
        stationWalkMin={c.stationWalkMin > 0 ? c.stationWalkMin : null}
        lat={c.lat ?? null}
        lng={c.lng ?? null}
        mapQuery={isExampleCandidateId(c.id) ? null : `${c.address} ${c.name}`.trim()}
      />

      <Fold
        title="돈 · 근거 · 동네 · 진행"
        summary={`대출 ${formatMan(ev.loanMan)} · 괴리 ${hasKnownGap(c) ? `${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : isDiscoverCandidateId(c.id) ? "미확인(호가 없음)" : "미입력"} · 계약 전 확인 ${checkItems.length}개`}
      >
      <p className="card-meta">
        {[
          c.address || null,
          c.rooms ? `방${c.rooms}${c.baths ? `/욕실${c.baths}` : ""}` : null,
          c.floor || null,
          c.orientation || null,
          c.households ? `${c.households}세대` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="cand-pros detail-pros">
        <span className="cand-plus" aria-hidden="true">＋</span> {c.strength}
        {"  "}
        <span className="cand-minus" aria-hidden="true">－</span> {c.weakness}
      </p>
      <p className="cash-line">
        대출 {formatMan(ev.loanMan)} · 실거래 괴리{" "}
        {hasKnownGap(c) ? `${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : isDiscoverCandidateId(c.id) ? "미확인(호가 없음)" : "미입력"} ·
        세금·중개 추정 {formatMan(ev.closingCostsMan)} 포함
        {ev.requiredCashRangeMan.highMan > ev.requiredCashMan
          ? ` · 필요현금 구간 상단 ${formatMan(ev.requiredCashRangeMan.highMan)}`
          : ""}
        {` · 판정 ${ev.verdictLabel}`}
        {isExample ? " · 예시 프로필 기준" : ""}
      </p>

      <div className="stage-tabs detail-tabs" role="group" aria-label="상세 탭">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={detailTab === id ? "stage-tab on" : "stage-tab"}
            aria-pressed={detailTab === id}
            onClick={() => setDetailTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {detailTab === "summary" && (
        <div>
          <h3 className="find-title">계약 전 확인할 것</h3>
          <ul className="check-list">
            {checkItems.map((item) => (
              <li key={item.key}>
                {item.text}
                {item.reason && reasonChipsFor(item.reason)}
              </li>
            ))}
          </ul>
          <h3 className="find-title">리스크</h3>
          <ul style={listStyle}>
            {extra.risks.map((n) => (
              <li key={n} style={liStyle}>{n}</li>
            ))}
          </ul>
          <h3 className="find-title">중개사 질문</h3>
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            {extra.brokerQuestions.map((q) => (
              <li key={q} style={liStyle}>{q}</li>
            ))}
          </ol>
        </div>
      )}

      {detailTab === "money" && (
        <div>
          <dl className="detail">
            <div><dt>가격</dt><dd>{formatMan(c.priceMan)}</dd></div>
            <div><dt>대출</dt><dd>{formatMan(ev.loanMan)}</dd></div>
            <div>
              <dt>필요현금</dt>
              <dd>
                {formatMan(ev.requiredCashMan)} (세금·중개 추정{" "}
                {formatMan(ev.closingCostsMan)} 포함)
                {ev.requiredCashRangeMan.highMan > ev.requiredCashMan
                  ? ` · 구간 상단 ${formatMan(ev.requiredCashRangeMan.highMan)}`
                  : ""}
              </dd>
            </div>
            <div><dt>부족</dt><dd>{formatMan(ev.shortfallMan)} · 판정 {ev.verdictLabel}</dd></div>
            {c.maintenanceFeeMan ? (
              <div><dt>관리비</dt><dd>{c.maintenanceFeeMan}만원</dd></div>
            ) : null}
          </dl>
          {ev.verdictReasons.length > 0 && (
            <>
              <h3 className="find-title">판정 근거</h3>
              <ul style={listStyle}>
                {ev.verdictReasons.map((r) => (
                  <li key={`${r.code}:${r.text}`} style={liStyle}>
                    {r.text}
                    {reasonChipsFor(r)}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className="find-title">전월세·전세가율</h3>
          <RentLookup
            key={`rent-${c.id}`}
            name={c.name}
            address={c.address}
            basePriceMan={c.priceMan}
            areaSqm={c.areaSqm}
          />
        </div>
      )}

      {detailTab === "basis" && (
        <div>
          <p style={bodyStyle}>{c.detail.priceBasis}</p>
          {extra.trades.length > 0 && (
          <>
          <p className="scroll-hint">표는 옆으로 밀어 보기 →</p>
          <div className="table-scroll">
            <table className="detail-table">
              <thead>
                <tr>
                  <th style={thStyle}>계약일</th>
                  <th style={thStyle}>층</th>
                  <th style={thStyle}>가격</th>
                  <th style={thStyle}>호가 괴리</th>
                  <th style={thStyle}>비고</th>
                </tr>
              </thead>
              <tbody>
                {extra.trades.map((t) => {
                  const gapPct = t.sameType
                    ? ((c.priceMan - t.priceMan) / t.priceMan) * 100
                    : null;
                  return (
                    <tr key={`${t.date}-${t.floor}-${t.priceMan}`}>
                      <td style={tdStyle}>{t.date}</td>
                      <td style={tdStyle}>
                        {t.floor}
                        {t.areaSqm ? (
                          <span style={{ color: "var(--muted)", fontSize: 12 }}>
                            {" "}· {t.areaSqm}㎡
                          </span>
                        ) : null}
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 700 }}>{formatMan(t.priceMan)}</td>
                      <td
                        style={{
                          ...tdStyle,
                          color: gapPct !== null && gapPct > 0 ? "var(--red)" : "var(--muted)",
                          fontWeight: gapPct !== null ? 700 : 400,
                        }}
                      >
                        {gapPct !== null ? formatGapPct(gapPct) : "타입 다름"}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "normal", color: "var(--muted)", fontSize: 13 }}>
                        {t.note ?? ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
          )}
          <ul style={{ ...listStyle, marginTop: 12 }}>
            {extra.priceNotes.map((n) => (
              <li key={n} style={liStyle}>{n}</li>
            ))}
          </ul>
          <TradeLookup
            key={c.id}
            name={c.name}
            address={c.address}
            priceMan={c.priceMan}
            areaSqm={c.areaSqm}
            initialTrades={c.trades}
            initialFetchedAt={c.tradesFetchedAt}
            initialMatch={c.tradesMatch}
            onResult={onTradesUpdate ? (result) => onTradesUpdate(result) : undefined}
          />
          <p style={{ ...mutedStyle, marginTop: 16 }}>
            {candidateSourceLine(c)}
            {isCandidateStale(c) && !isCandidateExpired(c) ? " · 확인한 지 오래됨" : ""}
            {c.addedAt ? ` · ${c.addedAt} 추가` : ""}
            {c.coordApprox ? " · 좌표 근사" : c.lat ? "" : " · 좌표 미확인"}
            {c.memo ? ` · 메모: ${c.memo}` : ""}
            {` · ${housingTypeChipText(housingCls)}`}
          </p>
          {(c.sourceUrl || c.url) && (
            <p className="card-meta">
              <a href={c.sourceUrl ?? c.url} target="_blank" rel="noreferrer">
                매물 원본 보기
              </a>
            </p>
          )}
          <p style={mutedStyle}>{extra.sourceNote}</p>
        </div>
      )}

      {detailTab === "area" && (
        <div>
          <TransportLine lat={c.lat} lng={c.lng} precision={resolveCoordPrecision(c)} />
          <SchoolLine lat={c.lat} lng={c.lng} precision={resolveCoordPrecision(c)} />
          <ul style={listStyle}>
            {extra.neighborhood.map((n) => (
              <li key={n} style={liStyle}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      {detailTab === "progress" && (
        <div>
          <JourneyChecklist
            candidateId={c.id}
            candidateName={c.name}
            onChange={() => onJourneyChange?.()}
          />
          {onDelete && (
            <button
              type="button"
              className="btn danger-outline"
              style={{ width: "100%", marginTop: 12 }}
              onClick={onDelete}
            >
              후보 삭제
            </button>
          )}
        </div>
      )}

      </Fold>
    </section>
  );
}
