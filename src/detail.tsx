// 후보 상세: 결론 → 가격 근거(실거래 표) → 동네(원격 임장) → 리스크 → 다음 행동.
// 실거래·임장 데이터 출처: seoul-home-inspection/report.md (확인일 2026-12-13,
// 국토교통부 실거래 신고자료를 재게시한 공개 페이지 교차 확인),
// 센텀은 seoul-home-intel/weekly_2026-12-14.md (2026-12-14, eolith·집품 교차).
// 금액은 예시 프로필 기준이며 개인 재무값이 아니다.

import { useState, type CSSProperties } from "react";
import type { Candidate } from "./data";
import { Fold } from "./ui";
import {
  DEFAULT_CONDITIONS,
  evaluateCandidate,
  formatMan,
  type Conditions,
} from "./calc";
import { TradeLookup } from "./tradeLookup";
import { SaveExcludeButtons } from "./compare";
import { formatGapPct, type TradesResult } from "./trades";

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

const REPORT_SOURCE =
  "실거래·원격 임장: 2026-12-13 확인, 국토교통부 신고자료 재게시 페이지(집품·집감·KB부동산 등) 교차 확인. 최근 1개월 거래는 신고 지연으로 빠질 수 있음.";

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
      "5억 5,000만원 매물과 후보의 동일 세대 여부 미확인 (관리비 표기 23만원 vs 16만원).",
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
      "급경사 입지 — 언덕 기피 조건과 정면 충돌.",
      "33년차 복도식, 용적률 327%로 재건축 기대 낮음 (추정). 거래량 적어 환금성 낮음.",
      "2층 복도·놀이터 소음, 일조 차폐, 습기·결로는 현장 확인 필요.",
    ],
    brokerQuestions: [
      "5억 5,000만원 매물과 같은 세대인가요? 관리비 차이(23만원 vs 16만원) 이유는요?",
      "실거래(최근 5억, 3년 최고 5억 1,700만원) 대비 호가 근거와 수리 내역은요?",
      "샷시·보일러 교체 이력과 베란다 확장 양성화 여부는요?",
      "관리비 16만원 포함 항목과 장기수선충당금 잔액은요?",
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
      "75타입 2세대라 시세 검증·환금성 약함. 29년차 81세대 나홀로 단지.",
      "주차 0.8대, 동향 채광 시간, 병원 구급차 소음은 현장 확인 필요.",
    ],
    brokerQuestions: [
      "리모델링 범위·시점은요? 샷시 포함인가요?",
      "배관·보일러 교체 이력, 누수·결로 이력은요?",
      "등기부로 융자 없음을 확인할 수 있나요? 발코니 확장 신고 여부는요?",
      "관리비 23만원 내역과 장기수선 적립, 대지지분은요?",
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
      "28년차 복도식 욕실1, 주차 공식 0.51대, 임대 150세대 혼합 단지.",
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
      "실거래: 2026-12-14 확인, eolith·집품 교차 (국토교통부 연립다세대 신고자료 기준 명시). 매물 출처 당근부동산.",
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
  color: "#d7dee8",
};
const mutedStyle: CSSProperties = { ...bodyStyle, fontSize: 13, color: "var(--muted)" };
const listStyle: CSSProperties = { margin: 0, paddingLeft: 18 };
const liStyle: CSSProperties = { ...bodyStyle, margin: "0 0 6px" };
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
  padding: "10px 8px 10px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
};

export interface CandidateDetailProps {
  candidate: Candidate;
  onClose: () => void;
  /** 생략하면 예시 프로필(DEFAULT_CONDITIONS)로 계산한다. */
  conditions?: Conditions;
  /**
   * 자동 조회 결과 저장 콜백. 직접 추가한 후보만 받는다.
   * 없으면(시드 후보) 조회 결과는 이 화면에서만 보이는 임시 상태다.
   */
  onTradesUpdate?: (result: TradesResult) => void;
  onMarkChange?: () => void;
}

export function CandidateDetail({ candidate: c, onClose, conditions, onTradesUpdate, onMarkChange }: CandidateDetailProps) {
  const [copied, setCopied] = useState<"idle" | "done" | "fail">("idle");
  const cond = conditions ?? DEFAULT_CONDITIONS;
  const isExample = conditions === undefined;
  const ev = evaluateCandidate(c.priceMan, cond);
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
    priceNotes: [c.detail.priceBasis],
    neighborhood: [c.detail.neighborhood],
    risks: [c.detail.risk],
    brokerQuestions: GENERIC_QUESTIONS,
    sourceNote: `매물 출처: ${c.source} ${c.sourceId}. 실거래 상세는 아직 수집 전.`,
  };

  const questionText = [
    `[${c.name}] 중개사 확인 질문`,
    `호가 ${formatMan(c.priceMan)}${c.areaSqm > 0 ? ` · 전용 ${c.areaSqm}㎡` : ""}${c.floor ? ` · ${c.floor}` : ""}${c.orientation ? ` · ${c.orientation}` : ""}`,
    "",
    ...extra.brokerQuestions.map((q, i) => `${i + 1}. ${q}`),
  ].join("\n");

  return (
    <section aria-label={`${c.name} 상세`}>
      {/* 시트 헤더: 단지명 + 닫기. 카드 정보는 아래 숫자 3열에서 한 번만 */}
      <div className="sheet-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="sheet-title">{c.name}</h2>
          <p className="card-meta">
            {c.address}
            {c.areaSqm > 0 ? ` · 전용 ${c.areaSqm}㎡` : " · 면적 미입력"}
            {c.rooms ? ` · 방${c.rooms}${c.baths ? `/욕실${c.baths}` : ""}` : ""}
            {c.floor ? ` · ${c.floor}` : ""}{c.orientation ? ` · ${c.orientation}` : ""}
            {c.builtYear > 0 ? ` · ${c.builtYear}년` : ""}
            {c.households ? ` · ${c.households}세대` : ""}
            {c.maintenanceFeeMan ? ` · 관리비 ${c.maintenanceFeeMan}만원` : ""}
          </p>
          <p className="card-meta">
            출처 {c.source}{c.sourceId && !c.sourceId.startsWith("http") ? ` ${c.sourceId}` : ""}
            {c.addedAt ? ` · ${c.addedAt} 추가` : ""}
            {c.coordApprox ? " · 좌표 근사" : c.lat ? "" : " · 좌표 미확인"}
            {c.memo ? ` · 메모: ${c.memo}` : ""}
          </p>
        </div>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="상세 닫기">
          ✕
        </button>
      </div>

      {/* 결론 1줄 + 숫자 3열 1번만 */}
      <p className="sheet-verdict">{c.detail.verdict}</p>
      <div className="stat-3col sheet-stats">
        <div>
          <p className="stat-label">가격</p>
          <p className="stat-num nowrap">{formatMan(c.priceMan)}</p>
        </div>
        <div>
          <p className="stat-label">실거래 괴리</p>
          <p className="stat-num warn nowrap">
            {c.lastTradeMan > 0 ? `${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "미입력"}
          </p>
        </div>
        <div>
          <p className="stat-label">{c.stationName ?? "역"} 도보</p>
          <p className="stat-num nowrap">{c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "미입력"}</p>
        </div>
      </div>
      <p className="cash-line">
        <span className="nowrap">필요현금 {formatMan(ev.requiredCashMan)}</span>
        {" · "}
        <strong className="nowrap">부족 {formatMan(ev.shortfallMan)}</strong>
        {" · "}
        <span className="nowrap">대출 {formatMan(ev.loanMan)}</span>
      </p>
      <p style={mutedStyle}>
        {isExample
          ? `예시 프로필 기준 (현금 ${formatMan(cond.cashMan)} · 소득 ${formatMan(cond.incomeMan)} 예시값, LTV 70%·DSR 상한, 세금·수수료 제외)`
          : "내 조건 입력값 기준 (LTV 70%·DSR 상한, 세금·수수료 제외)"}
      </p>
      <p className="strength">
        <span>강점</span> {c.strength}
      </p>
      <p className="weakness">
        <span>약점</span> {c.weakness}
      </p>
      <div className="sheet-actions">
        <SaveExcludeButtons candidateId={c.id} compact onChange={onMarkChange} />
      </div>

      {/* 2. 가격 근거 */}
      <Fold title="가격 근거" summary={c.lastTradeMan > 0 ? `괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "실거래 미입력"}>
        <p style={bodyStyle}>{c.detail.priceBasis}</p>
        {extra.trades.length === 0 && !(c.trades && c.trades.length > 0) && (
          <p style={mutedStyle}>
            아직 실거래가 없어요. 아래 자동 조회로 국토교통부 신고자료를
            확인하거나, 후보를 다시 추가할 때 직접 입력해 주세요.
          </p>
        )}
        {extra.trades.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 420 }}>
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
                          {" "}
                          · {t.areaSqm}㎡
                        </span>
                      ) : null}
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 700 }}>{formatMan(t.priceMan)}</td>
                    <td
                      style={{
                        ...tdStyle,
                        color:
                          gapPct !== null && gapPct > 0
                            ? "var(--red)"
                            : "var(--muted)",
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
        )}
        <ul style={{ ...listStyle, marginTop: 12 }}>
          {extra.priceNotes.map((n) => (
            <li key={n} style={liStyle}>
              {n}
            </li>
          ))}
        </ul>
        <p className="stat-label" style={{ marginTop: 16 }}>
          실거래 자동 조회로 다시 확인
        </p>
        <TradeLookup
          key={c.id}
          name={c.name}
          address={c.address}
          priceMan={c.priceMan}
          areaSqm={c.areaSqm}
          initialTrades={c.trades}
          initialFetchedAt={c.tradesFetchedAt}
          temporaryNote={!onTradesUpdate}
          onResult={onTradesUpdate ? (result) => onTradesUpdate(result) : undefined}
        />
      </Fold>

      {/* 3. 동네 */}
      <Fold title="동네" summary={c.stationWalkMin > 0 ? `${c.stationName ?? "역"} ${c.stationWalkMin}분` : "역 도보 미입력"}>
        <ul style={listStyle}>
          {extra.neighborhood.map((n) => (
            <li key={n} style={liStyle}>
              {n}
            </li>
          ))}
        </ul>
        <p style={{ ...mutedStyle, marginBottom: 0 }}>
          원격 확인값이라 경사·소음·채광 체감은 현장 임장에서 다시 확인해야 함.
        </p>
      </Fold>

      {/* 4. 리스크 */}
      <Fold title="리스크" summary={extra.risks[0] ?? "확인 필요"}>
        <ul style={listStyle}>
          {extra.risks.map((n) => (
            <li key={n} style={liStyle}>
              {n}
            </li>
          ))}
        </ul>
        <p style={{ ...mutedStyle, marginBottom: 0 }}>
          현장에서만 확인 가능: 층간소음, 수압, 결로·곰팡이, 실제 주차난, 누수.
        </p>
      </Fold>

      {/* 5. 다음 행동 */}
      <Fold title="다음 행동" summary="중개사 질문 포함">
        <p style={{ ...bodyStyle, fontWeight: 600, color: "var(--ink)" }}>{c.detail.nextAction}</p>
        <p className="stat-label" style={{ marginTop: 16 }}>
          중개사 질문
        </p>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          {extra.brokerQuestions.map((q) => (
            <li key={q} style={liStyle}>
              {q}
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="btn primary"
          style={{ width: "100%", marginTop: 14 }}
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
      </Fold>

      <p style={{ ...mutedStyle, margin: "0 4px" }}>{extra.sourceNote}</p>
    </section>
  );
}
