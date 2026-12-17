// 정보 연결층 ③: 어긋난 숫자 3건의 사실 레지스트리.
// 숫자는 여기 한 곳에만 두고 계산 상수와 카드 문장이 이 값을 참조한다.
// 값·법령은 공식 원문으로 확인한 것만 등록하고 출처 URL과 확인일을 남긴다.

export interface FactSource {
  id: string;
  name: string;
  url: string;
  checkedAt: string;
}

export interface Fact {
  id: string;
  value: number | [number, number];
  unit: "만원" | "%" | "%p" | "개월" | "년";
  about: string[];
  scope?: { region?: string[]; product?: string; when?: string };
  source: string[];
  checkedAt: string;
  validUntil?: string;
  supersedes?: string;
}

export const FACT_SOURCES: Record<string, FactSource> = {
  "source:hf.fee-regulation": {
    id: "source:hf.fee-regulation",
    name: "한국주택금융공사 보증료 등의 운용규정·운용세칙 (개정 2026-06-01, 시행 2026-06-22)",
    url: "https://www.hf.go.kr/ko/sub02/sub02_09_01.do?articleNo=600016&mode=view",
    checkedAt: "2026-12-17",
  },
  "source:hf.personal-guarantee-rules": {
    id: "source:hf.personal-guarantee-rules",
    name: "한국주택금융공사 개인보증시행세칙 (모기지신용보증의 일반구입자금보증 통합)",
    url: "https://www.hf.go.kr/ko/sub02/sub02_02_02.do",
    checkedAt: "2026-12-17",
  },
  "source:law.bank-supervision-appendix6": {
    id: "source:law.bank-supervision-appendix6",
    name: "은행업감독규정 별표 6 제13호 고액 신용대출 취급제한 (개정 2026-01-02)",
    url: "https://www.law.go.kr/LSW/flDownload.do?flSeq=169824033",
    checkedAt: "2026-12-17",
  },
  "source:fsc.credit-loan-faq": {
    id: "source:fsc.credit-loan-faq",
    name: "금융위원회 총대출액 산정·규제지역 판단 문답 (한도대출은 한도금액 기준)",
    url: "https://www.fsc.go.kr/po020201/76750",
    checkedAt: "2026-12-17",
  },
  "source:law.housing-fund-decree": {
    id: "source:law.housing-fund-decree",
    name: "주택도시기금법 시행령 제8조제2항 별표 제1종 국민주택채권 매입기준",
    url: "https://law.go.kr/lsLinkCommonInfo.do?lspttninfSeq=130332&chrClsCd=010202",
    checkedAt: "2026-12-17",
  },
  "source:kabl.fee-standard": {
    id: "source:kabl.fee-standard",
    name: "대한법무사협회 법무사 보수기준 (2024-09-12 시행)",
    url: "https://judir.kabl.kr/modules/kabl/html/bosupyo2024.html?v=20240920",
    checkedAt: "2026-12-17",
  },
  "source:law.stamp-tax": {
    id: "source:law.stamp-tax",
    name: "인지세법 제3조제1항제1호 (시행 2026-01-02)",
    url: "https://law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031596119",
    checkedAt: "2026-12-17",
  },
  "source:law.registration-fee": {
    id: "source:law.registration-fee",
    name: "등기사항증명서 등 수수료규칙 제5조의2·제5조의5 (시행 2026-11-23)",
    url: "https://law.go.kr/lsLinkCommonInfo.do?lspttninfSeq=112847",
    checkedAt: "2026-12-17",
  },
};

export const FACTS = {
  // HF 일반구입자금보증(구 MCG) 보증료율. 기준요율 아파트 연 0.15%·기타 주택
  // 연 0.20%에 신용등급 차등 최대 +0.10%p, 최저 연 0.05%라 전체 구간은
  // 연 0.05~0.30%다(아파트 상단은 연 0.25%). 종전 카드의 0.35%는 현행
  // 규정으로 산출되지 않아 폐기한다.
  "fact:mcg.fee-rate": {
    id: "fact:mcg.fee-rate",
    value: [0.05, 0.3],
    unit: "%",
    about: ["concept:mci-mcg"],
    scope: {
      product: "product:guarantee.mcg",
      when: "연 요율. 아파트 상단 연 0.25%, 기타 주택 상단 연 0.30%, 최저 연 0.05%",
    },
    source: ["source:hf.fee-regulation", "source:hf.personal-guarantee-rules"],
    checkedAt: "2026-12-17",
  },
  // 누적 신용대출이 이 금액을 초과하면 대출실행일로부터 1년간 규제지역 주택
  // 구입이 제한된다. 산정 기준은 일반 신용대출 잔액, 한도대출(마이너스통장)은
  // 사용액이 아닌 약정 한도금액이며 신규 신청액을 포함한다.
  "fact:credit-over-1eok.threshold": {
    id: "fact:credit-over-1eok.threshold",
    value: 10_000,
    unit: "만원",
    about: ["concept:credit-over-1eok"],
    scope: {
      when: "일반 신용대출은 잔액, 한도대출(마이너스통장)은 약정 한도금액, 신규 신청액 포함",
    },
    source: ["source:law.bank-supervision-appendix6", "source:fsc.credit-loan-faq"],
    checkedAt: "2026-12-17",
  },
  // 등기·채권 등 부대비용 추정 구간. 하단은 카드 상세 구성 항목 합계로
  // 다시 계산한 값이다: 4.5억 예시 이전등기 채권 즉시매도 부담 하단 109만 +
  // 법무사·인지·증지 약 94만 + 근저당 채권 약 43만 + 대출 인지세 절반 7.5만
  // = 약 253만. 상단 380만은 채권 할인율·공시가격 변동 여유를 둔 보수 구간이다.
  "fact:closing-costs.range": {
    id: "fact:closing-costs.range",
    value: [253, 380],
    unit: "만원",
    about: ["concept:closing-costs"],
    scope: {
      region: ["region:sido.seoul"],
      when: "4.5억~7억 예시, 공시=시세 65~70%, 채권 할인율 약 14.3%(2026-12-03 고시) 전제",
    },
    source: [
      "source:law.housing-fund-decree",
      "source:kabl.fee-standard",
      "source:law.stamp-tax",
      "source:law.registration-fee",
    ],
    checkedAt: "2026-12-17",
  },
} as const satisfies Record<string, Fact>;

export type FactId = keyof typeof FACTS;
