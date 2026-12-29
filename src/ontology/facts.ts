// 정보 연결층 ③⑥: 어긋난 숫자 3건 + 두 파일 이상에 나오는 숫자의 사실 레지스트리.
// 숫자는 여기 한 곳에만 두고 계산 상수와 카드 문장이 이 값을 참조한다.
// 값·법령은 공식 원문으로 확인한 것만 등록하고 출처 URL과 확인일을 남긴다.

import { formatManCompact } from "../format.ts";

export interface FactSource {
  id: string;
  name: string;
  url: string;
  checkedAt: string;
  /**
   * 값이 적힌 공고·안내 원문 주소를 확인하지 못한 출처. true면 화면에
   * "원문 링크 확인 필요"를 표시하고, url은 기관 첫 화면 등 임시 주소다.
   * 원문을 확인해 url을 교체하면 이 필드를 지운다.
   */
  needsOriginalLink?: boolean;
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
  /**
   * 공식 원문으로 확인되지 않은 사실. when 문장이 아니라 이 필드가
   * 단일 표시라 테스트가 목록을 고정할 수 있다. 원문 확인 전까지
   * 확정 표기 금지·기존 계산 유지.
   */
  unconfirmed?: boolean;
  /**
   * validUntil이 지나면 제도가 끝나 후속 제도로 전환되는 사실.
   * 끝난 제도라 기한 뒤에도 '재확인 필요'를 붙이지 않는다
   * (결혼세액공제 → 2027 혼인지원금, step9-fix).
   */
  ended?: boolean;
}

export const FACT_SOURCES: Record<string, FactSource> = {
  "source:hf.fee-regulation": {
    id: "source:hf.fee-regulation",
    name: "한국주택금융공사 보증료 등의 운용규정·운용세칙 (개정 2026년 6월 1일, 시행 2026년 6월 22일)",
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
    name: "은행업감독규정 별표 6 제13호 고액 신용대출 취급제한 (개정 2026년 1월 2일)",
    url: "https://www.law.go.kr/LSW/flDownload.do?flSeq=169824033",
    checkedAt: "2026-12-17",
  },
  // 종전 source:fsc.credit-loan-faq(2021 문답)는 차주단위 DSR 총대출액
  // 산정 문답이라 이 제한의 근거가 아니어서 교체했다. 아래는 규제지역
  // 지정 시 이 제한이 기존 규정에 따라 적용된다고 밝힌 금융위 자료다.
  "source:fsc.regulated-area-credit-loan": {
    id: "source:fsc.regulated-area-credit-loan",
    name: "금융위원회 규제지역 추가 지정 관련 긴급 가계부채 점검회의 (2026년 6월 30일, 1억원 초과 신용대출 대출실행일부터 1년간 규제지역 주택 구입 제한)",
    url: "https://fsc.go.kr/po010106/87222",
    checkedAt: "2026-12-29",
  },
  "source:law.housing-fund-decree": {
    id: "source:law.housing-fund-decree",
    name: "주택도시기금법 시행령 제8조제2항 별표 제1종 국민주택채권 매입기준",
    url: "https://law.go.kr/lsLinkCommonInfo.do?lspttninfSeq=130332&chrClsCd=010202",
    checkedAt: "2026-12-17",
  },
  "source:kabl.fee-standard": {
    id: "source:kabl.fee-standard",
    name: "대한법무사협회 법무사 보수기준 (2024년 9월 12일 시행)",
    url: "https://judir.kabl.kr/modules/kabl/html/bosupyo2024.html?v=20240920",
    checkedAt: "2026-12-29",
  },
  "source:law.stamp-tax": {
    id: "source:law.stamp-tax",
    name: "인지세법 제3조제1항제1호 (시행 2026년 1월 2일)",
    url: "https://law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031596119",
    checkedAt: "2026-12-29",
  },
  "source:law.registration-fee": {
    id: "source:law.registration-fee",
    name: "등기사항증명서 등 수수료규칙 제5조의2·제5조의5 (시행 2026년 11월 23일)",
    url: "https://law.go.kr/lsLinkCommonInfo.do?lspttninfSeq=112847",
    checkedAt: "2026-12-29",
  },

  // 아래 출처 URL은 가이드 카드 출처 링크로 2026-12-16 랜딩 확인한 공식
  // 포털이다(guideSources.ts). 딥링크를 지어내지 않고 문서명은 name에 남긴다.
  "source:law.lease-decree-10": {
    id: "source:law.lease-decree-10",
    name: "주택임대차보호법 시행령 제10조 최우선변제금 (시행 2026년 7월 1일, 금액은 2023년 2월 21일 개정 이후 무변경)",
    url: "https://www.law.go.kr/lsLinkCommonInfo.do?lspttninfSeq=130113&chrClsCd=010202",
    checkedAt: "2026-12-29",
  },
  "source:hf.bogeumjari-guide": {
    id: "source:hf.bogeumjari-guide",
    name: "한국주택금융공사 보금자리론 상품소개(업무처리기준 2026년 7월 20일 개정·신혼소득특례 2026년 9월 28일 발표 반영)",
    url: "https://www.hf.go.kr/ko/sub01/sub01_02_01.do",
    checkedAt: "2026-12-19",
  },
  "source:nhuf.didimdol": {
    id: "source:nhuf.didimdol",
    name: "마이홈포털 내집마련 디딤돌대출 안내(주택도시기금 상품, 신혼 1인 소득특례 포함)",
    url: "https://m.myhome.go.kr/hws/portal/cont/selectSteppingStoneLoanView.do",
    checkedAt: "2026-12-29",
  },
  "source:nhuf.newborn": {
    id: "source:nhuf.newborn",
    name: "마이홈포털 신생아 특례 디딤돌대출 안내",
    url: "https://www.myhome.go.kr/hws/portal/cont/selectBabySpecialCaseStepStoneLoneView.do",
    checkedAt: "2026-12-29",
  },
  "source:nhuf.youth-dream": {
    id: "source:nhuf.youth-dream",
    name: "마이홈포털 청년 주택드림 디딤돌대출 안내",
    url: "https://m.myhome.go.kr/hws/mbl/cont/selectYouthHousingStepStoneLoanView.do",
    checkedAt: "2026-12-29",
  },
  "source:seoul.newlywed-interest": {
    id: "source:seoul.newlywed-interest",
    name: "서울특별시공고 제2025-3067호 신혼부부 임차보증금 이자지원사업 변경계획 공고(2025년 10월 31일)",
    url: "https://housing.seoul.go.kr/site/main/file/download/uu/dd2ac64daadb47af88d851d41105b2b1",
    checkedAt: "2026-12-22",
  },
  "source:seoul.newlywed-interest-guide": {
    id: "source:seoul.newlywed-interest-guide",
    name: "서울특별시 신혼부부 임차보증금 이자지원 사업 안내",
    url: "https://news.seoul.go.kr/citybuild/archives/508747",
    checkedAt: "2026-12-29",
  },
  "source:kfb.cofix": {
    id: "source:kfb.cofix",
    name: "전국은행연합회 COFIX 공시 (2026년 11월, 2026년 12월 15일 공시)",
    url: "https://portal.kfb.or.kr/fingoods/cofix.php",
    checkedAt: "2026-12-29",
  },
  "source:nhuf.beotimmok": {
    id: "source:nhuf.beotimmok",
    name: "마이홈포털 버팀목 전세자금대출 안내(2026년 순자산 기준)",
    url: "https://m.myhome.go.kr/hws/mbl/cont/selectYouthPolicyCrutchLoanView.do",
    checkedAt: "2026-12-29",
  },
  "source:wolse-support.2026": {
    id: "source:wolse-support.2026",
    name: "복지로 2026년 청년월세 지원 신청 안내(국토교통부, 신청 2026년 3월 30일~5월 29일)",
    url: "https://www.bokjiro.go.kr/ssis-tbu/cms/pc/customer/notice/1309500_1141.html",
    checkedAt: "2026-12-29",
  },
  "source:wolse-support.seoul-2026": {
    id: "source:wolse-support.seoul-2026",
    name: "서울특별시공고 제2026-1440호 2026년 서울시 청년월세지원 사업 공고(신청 2026년 5월 6일~5월 19일)",
    url: "https://www.seoul.go.kr/news/news_notice.do?nttNo=457234&tr_code=snews",
    checkedAt: "2026-12-29",
  },
  "source:molit.land-permit": {
    id: "source:molit.land-permit",
    name: "국토교통부 서울 전역·경기 12곳 토지거래허가구역 지정 6개월 연장 발표(2026년 12월 18일, 정책브리핑 전재). 종전 지정 공고 제2025-1219호의 연장·재지정이며 새 공고 번호는 원문에서 확인되지 않음",
    url: "https://www.korea.kr/news/policyNewsView.do?newsId=148978329",
    checkedAt: "2026-12-29",
  },
  "source:law.special-tax-92": {
    id: "source:law.special-tax-92",
    name: "조세특례제한법 제92조 혼인에 대한 세액공제 (2024년 12월 31일 신설, 2026년 12월 31일 이전 혼인신고분)",
    url: "https://law.go.kr/LSW/lsLinkProc.do?joNo=009200&lsNm=%EC%A1%B0%EC%84%B8%ED%8A%B9%EB%A1%80%EC%A0%9C%ED%95%9C%EB%B2%95&mode=11",
    checkedAt: "2026-12-29",
  },
  "source:mogef.marriage-grant-2027": {
    id: "source:mogef.marriage-grant-2027",
    name: "성평등가족부 2027년 예산안 가칭 혼인지원금 (2027년 1월 1일 이후 혼인신고 부부 개인별 50만원, 2027 하반기 개시 예정). 예산안 안내라 신청 방법·최종 확정은 공고 전",
    url: "https://www.mogef.go.kr/nw/enw/nw_enw_s001d.do?bbtSn=714188",
    checkedAt: "2026-12-29",
  },
  "source:law.gift-deduction": {
    id: "source:law.gift-deduction",
    name: "상속세 및 증여세법 제53조 증여재산 공제·제53조의2 혼인·출산 증여재산 공제·제68조 신고기한",
    url: "https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1017648003",
    checkedAt: "2026-12-29",
  },
  "source:nts.gift-deduction": {
    id: "source:nts.gift-deduction",
    name: "국세청 증여재산공제 안내 (배우자는 혼인신고로 성립하는 법률혼 배우자, 사실혼 제외)",
    url: "https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7960&mi=6538",
    checkedAt: "2026-12-22",
  },
  "source:law.family-loan-interest": {
    id: "source:law.family-loan-interest",
    name: "상속세 및 증여세법 제41조의4 금전 무상대출 이익·시행령 제31조의4 기준금액 1천만원·시행규칙 제10조의5 적정 이자율(법인세법 시행규칙 제43조제2항 당좌대출이자율 연 1,000분의 46)",
    url: "https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1027435075",
    checkedAt: "2026-12-29",
  },
  "source:nhuf.net-asset-2027": {
    id: "source:nhuf.net-asset-2027",
    name: "주택도시기금 기금대출 순자산 기준 변경 안내(2026년 12월 15일, 2027년 1월 1일 신규 접수분부터 구입자금 5.39억원·전월세자금 3.74억원)",
    url: "https://nhuf.molit.go.kr/FP/FP08/FP0804/FP080402.jsp?id=3&mode=S&articleId=1325",
    checkedAt: "2026-12-22",
  },
  "source:fsc.jeonse-loan-restriction": {
    id: "source:fsc.jeonse-loan-restriction",
    name: "금융위원회 주요정책문답 전세대출 규제 세부내용 (투기·투과지역 시가 3억원 초과 APT 취득 시 전세대출 회수, 등기완료일·세입자 잔여기간 유예·실수요 예외)",
    url: "https://fsc.go.kr/po020201/85466",
    checkedAt: "2026-12-29",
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
  // 은행업감독규정 별표 6 제13호: 누적 1억원(대출 신청금액 포함)을 초과해
  // 신용대출을 보유한 차주에게 신규 취급할 수 없고, 예외는 대출실행일로부터
  // 1년간 규제지역 내 다른 신규 주택을 추가로 구입하지 않는 약정을 맺는
  // 경우뿐이다. 그래서 제한 기간은 상환 시점이 아니라 실행일부터 세고,
  // 그 안에 갚아도 약정 기간은 줄지 않는다.
  // 질문(미확인): 제13호 문언에는 한도대출(마이너스통장)을 약정 한도금액으로
  // 센다는 기준이 없다. 같은 별표의 총대출액 정의·DSR 조항은 한도금액으로
  // 세지만 그것은 DSR 산정 기준이라 이 제한의 근거로 쓰지 않는다. 공식
  // 원문으로 확인하지 못했으므로 기존 계산(잔액과 약정한도 중 큰 값)은
  // 바꾸지 않고 재확인 대상으로 남긴다.
  "fact:credit-over-1eok.threshold": {
    id: "fact:credit-over-1eok.threshold",
    value: 10_000,
    unit: "만원",
    about: ["concept:credit-over-1eok"],
    scope: {
      when: "누적 1억원(대출 신청금액 포함) 초과 상태로 받은 대출은 실행일부터 1년간 규제지역 주택 추가 구입 제한, 그 안에 갚아도 유지. 마이너스통장을 약정한도로 세는 기준은 공식 원문 미확인이라 기존 계산 유지·재확인 필요",
    },
    source: ["source:law.bank-supervision-appendix6", "source:fsc.regulated-area-credit-loan"],
    checkedAt: "2026-12-22",
    unconfirmed: true,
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
      when: "4.5억~7억 예시, 공시=시세 65~70%, 채권 할인율 약 14.3%(2026년 12월 3일 고시) 전제",
    },
    source: [
      "source:law.housing-fund-decree",
      "source:kabl.fee-standard",
      "source:law.stamp-tax",
      "source:law.registration-fee",
    ],
    checkedAt: "2026-12-17",
  },
  // 방공제 서울 상수 단일 원천: regions·calc·카드·대출 대시보드가 함께 쓴다.
  "fact:bang-gongje.seoul": {
    id: "fact:bang-gongje.seoul",
    value: 5_500,
    unit: "만원",
    about: ["concept:bang-gongje"],
    scope: {
      region: ["region:sido.seoul"],
      when: "서울 최우선변제금. LTV 한도에서만 차감하므로 DSR·DTI·가격상한이 먼저 막히면 필요현금 영향 없음(5.5억·DSR 상한이 먼저 막히는 예시)",
    },
    source: ["source:law.lease-decree-10"],
    checkedAt: "2026-12-29",
  },
  "fact:bang-gongje.overcrowded": {
    id: "fact:bang-gongje.overcrowded",
    value: 4_800,
    unit: "만원",
    about: ["concept:bang-gongje"],
    scope: {
      when: "과밀억제권역(서울 제외)·세종·용인·화성·김포",
    },
    source: ["source:law.lease-decree-10"],
    checkedAt: "2026-12-29",
  },
  "fact:bang-gongje.metro": {
    id: "fact:bang-gongje.metro",
    value: 2_800,
    unit: "만원",
    about: ["concept:bang-gongje"],
    scope: {
      when: "광역시 구(군 제외)·안산·경기 광주·파주·이천·평택",
    },
    source: ["source:law.lease-decree-10"],
    checkedAt: "2026-12-29",
  },
  "fact:bang-gongje.other": {
    id: "fact:bang-gongje.other",
    value: 2_500,
    unit: "만원",
    about: ["concept:bang-gongje"],
    scope: {
      when: "그 밖의 지역",
    },
    source: ["source:law.lease-decree-10"],
    checkedAt: "2026-12-29",
  },
  "fact:bogeumjari.income-cap.base": {
    id: "fact:bogeumjari.income-cap.base",
    value: 7_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "부부합산 기본",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.income-cap.newlywed": {
    id: "fact:bogeumjari.income-cap.newlywed",
    value: 8_500,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "신혼 무자녀 부부합산",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.income-cap.one-child": {
    id: "fact:bogeumjari.income-cap.one-child",
    value: 9_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "1자녀 부부합산",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.income-cap.two-children": {
    id: "fact:bogeumjari.income-cap.two-children",
    value: 10_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "2자녀 이상 부부합산",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.income-cap.single-exception": {
    id: "fact:bogeumjari.income-cap.single-exception",
    value: 7_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "신혼 1인 소득특례 채무자 1인 상한(2026년 10월 19일 신청분부터). 기본 상한과 값이 같아도 별개 사실",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.price-cap": {
    id: "fact:bogeumjari.price-cap",
    value: 60_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "주택가격 상한",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.loan-limit.base": {
    id: "fact:bogeumjari.loan-limit.base",
    value: 36_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "일반 대출한도",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:bogeumjari.loan-limit.first-home": {
    id: "fact:bogeumjari.loan-limit.first-home",
    value: 42_000,
    unit: "만원",
    about: ["concept:bogeumjari", "concept:combined-income"],
    scope: {
      product: "product:policy.bogeumjari",
      when: "생애최초 대출한도",
    },
    source: ["source:hf.bogeumjari-guide"],
    checkedAt: "2026-12-16",
  },
  "fact:didimdol.income-cap.first-home": {
    id: "fact:didimdol.income-cap.first-home",
    value: 7_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "생애최초 부부합산",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.income-cap.raised": {
    id: "fact:didimdol.income-cap.raised",
    value: 8_500,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "신혼 부부합산. 2자녀 이상 가구는 7,000만원(생애최초와 동일 상한)으로 별도",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.income-cap.single-exception": {
    id: "fact:didimdol.income-cap.single-exception",
    value: 6_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "신혼 1인 소득특례 신청인 1인 상한",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.loan-limit.base": {
    id: "fact:didimdol.loan-limit.base",
    value: 20_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "일반 대출한도",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.loan-limit.first-home": {
    id: "fact:didimdol.loan-limit.first-home",
    value: 24_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "생애최초 대출한도",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.loan-limit.raised": {
    id: "fact:didimdol.loan-limit.raised",
    value: 32_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "신혼·2자녀 이상 대출한도",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.price-cap": {
    id: "fact:didimdol.price-cap",
    value: 50_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "대상주택 가격 상한",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:didimdol.price-cap.raised": {
    id: "fact:didimdol.price-cap.raised",
    value: 60_000,
    unit: "만원",
    about: ["concept:didimdol", "concept:combined-income"],
    scope: {
      product: "product:policy.didimdol",
      when: "신혼가구 및 2자녀 이상 가구 대상주택 평가액 상한(마이홈 원문 명시, 2026년 12월 22일 확인)",
    },
    source: ["source:nhuf.didimdol"],
    checkedAt: "2026-12-29",
  },
  "fact:newborn.income-cap.base": {
    id: "fact:newborn.income-cap.base",
    value: 13_000,
    unit: "만원",
    about: ["concept:baby-special"],
    scope: {
      product: "product:policy.newborn",
      when: "부부합산",
    },
    source: ["source:nhuf.newborn"],
    checkedAt: "2026-12-29",
  },
  "fact:newborn.income-cap.dual-income": {
    id: "fact:newborn.income-cap.dual-income",
    value: 20_000,
    unit: "만원",
    about: ["concept:baby-special"],
    scope: {
      product: "product:policy.newborn",
      when: "맞벌이 부부합산",
    },
    source: ["source:nhuf.newborn"],
    checkedAt: "2026-12-29",
  },
  "fact:newborn.price-cap": {
    id: "fact:newborn.price-cap",
    value: 90_000,
    unit: "만원",
    about: ["concept:baby-special"],
    scope: {
      product: "product:policy.newborn",
      when: "주택가격 상한",
    },
    source: ["source:nhuf.newborn"],
    checkedAt: "2026-12-29",
  },
  "fact:newborn.loan-limit": {
    id: "fact:newborn.loan-limit",
    value: 40_000,
    unit: "만원",
    about: ["concept:baby-special"],
    scope: {
      product: "product:policy.newborn",
      when: "대출한도",
    },
    source: ["source:nhuf.newborn"],
    checkedAt: "2026-12-29",
  },
  "fact:newborn.rate-range": {
    id: "fact:newborn.rate-range",
    value: [1.8, 4.5],
    unit: "%",
    about: ["concept:baby-special"],
    scope: {
      product: "product:policy.newborn",
      when: "금리 구간",
    },
    source: ["source:nhuf.newborn"],
    checkedAt: "2026-12-29",
  },
  "fact:youth-dream.income-cap.single": {
    id: "fact:youth-dream.income-cap.single",
    value: 7_000,
    unit: "만원",
    about: ["concept:youth-dream-loan"],
    scope: {
      product: "product:policy.youth-dream",
      when: "미혼 본인 소득",
    },
    source: ["source:nhuf.youth-dream"],
    checkedAt: "2026-12-29",
  },
  "fact:youth-dream.income-cap.newlywed": {
    id: "fact:youth-dream.income-cap.newlywed",
    value: 10_000,
    unit: "만원",
    about: ["concept:youth-dream-loan"],
    scope: {
      product: "product:policy.youth-dream",
      when: "신혼 부부합산",
    },
    source: ["source:nhuf.youth-dream"],
    checkedAt: "2026-12-29",
  },
  "fact:youth-dream.price-cap": {
    id: "fact:youth-dream.price-cap",
    value: 60_000,
    unit: "만원",
    about: ["concept:youth-dream-loan"],
    scope: {
      product: "product:policy.youth-dream",
      when: "주택가격 상한",
    },
    source: ["source:nhuf.youth-dream"],
    checkedAt: "2026-12-29",
  },
  "fact:youth-dream.loan-limit": {
    id: "fact:youth-dream.loan-limit",
    value: 40_000,
    unit: "만원",
    about: ["concept:youth-dream-loan"],
    scope: {
      product: "product:policy.youth-dream",
      when: "신혼 대출한도",
    },
    source: ["source:nhuf.youth-dream"],
    checkedAt: "2026-12-29",
  },
  "fact:youth-dream.rate-range.newlywed": {
    id: "fact:youth-dream.rate-range.newlywed",
    value: [2.4, 4.15],
    unit: "%",
    about: ["concept:youth-dream-loan"],
    scope: {
      product: "product:policy.youth-dream",
      when: "신혼 금리 구간",
    },
    source: ["source:nhuf.youth-dream"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.loan-ratio": {
    id: "fact:seoul-newlywed-interest.loan-ratio",
    value: 90,
    unit: "%",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "보증금 대비 대출 비율",
    },
    source: ["source:seoul.newlywed-interest", "source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.loan-cap": {
    id: "fact:seoul-newlywed-interest.loan-cap",
    value: 30_000,
    unit: "만원",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "대출 최대액",
    },
    source: ["source:seoul.newlywed-interest", "source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.income-cap.combined": {
    id: "fact:seoul-newlywed-interest.income-cap.combined",
    value: 13_000,
    unit: "만원",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "부부합산 소득 상한",
    },
    source: ["source:seoul.newlywed-interest", "source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.example-rate": {
    id: "fact:seoul-newlywed-interest.example-rate",
    value: 2.7,
    unit: "%",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "본인부담 예시 금리. 실제 부담은 소득·지원 구간별 상이",
    },
    source: ["source:seoul.newlywed-interest"],
    checkedAt: "2026-12-15",
  },
  "fact:seoul-newlywed-interest.deposit-cap": {
    id: "fact:seoul-newlywed-interest.deposit-cap",
    value: 70_000,
    unit: "만원",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "임차보증금 상한",
    },
    source: ["source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.cofix": {
    id: "fact:seoul-newlywed-interest.cofix",
    value: 3.02,
    unit: "%",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "기준금리(신잔액 COFIX 6개월). 매달 바뀜",
    },
    source: ["source:kfb.cofix"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.spread": {
    id: "fact:seoul-newlywed-interest.spread",
    value: 1.45,
    unit: "%p",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "가산금리",
    },
    source: ["source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:seoul-newlywed-interest.min-rate": {
    id: "fact:seoul-newlywed-interest.min-rate",
    value: 1,
    unit: "%",
    about: ["concept:seoul-newlywed-interest"],
    scope: {
      region: ["region:sido.seoul"],
      product: "product:jeonse.seoul",
      when: "본인부담 최저 금리",
    },
    source: ["source:seoul.newlywed-interest-guide"],
    checkedAt: "2026-12-29",
  },
  "fact:beotimmok.net-asset-cap": {
    id: "fact:beotimmok.net-asset-cap",
    value: 34_500,
    unit: "만원",
    about: ["concept:beotimmok", "concept:net-assets"],
    scope: {
      product: "product:jeonse.beotimmok",
      when: "2026년 순자산 상한. 2027년 1월 1일 신규 접수분부터 3.74억원으로 상향(주택도시기금 공지 2026년 12월 15일). 청년안심주택 순자산 기준과 값이 같아도 별개 사실",
    },
    source: ["source:nhuf.beotimmok", "source:nhuf.net-asset-2027"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
  },
  // 상한은 해마다 바뀌어 2027년 말까지만 쓰고, 그 뒤에는 재확인 표시가 붙는다.
  "fact:beotimmok.net-asset-cap-2027": {
    id: "fact:beotimmok.net-asset-cap-2027",
    value: 37_400,
    unit: "만원",
    about: ["concept:beotimmok", "concept:net-assets"],
    scope: {
      product: "product:jeonse.beotimmok",
      when: "2027년 1월 1일 신규 접수분부터 적용하는 순자산 상한(주택도시기금 공지 2026년 12월 15일)",
    },
    source: ["source:nhuf.net-asset-2027"],
    checkedAt: "2026-12-22",
    validUntil: "2027-12-31",
  },
  "fact:wolse-support.national.monthly-cap": {
    id: "fact:wolse-support.national.monthly-cap",
    value: 20,
    unit: "만원",
    about: ["concept:youth-wolse-support"],
    scope: {
      when: "국토부 청년월세 월 지원 상한",
    },
    source: ["source:wolse-support.2026"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
  },
  "fact:wolse-support.national.months": {
    id: "fact:wolse-support.national.months",
    value: 24,
    unit: "개월",
    about: ["concept:youth-wolse-support"],
    scope: {
      when: "국토부 청년월세 지원 기간",
    },
    source: ["source:wolse-support.2026"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
  },
  "fact:wolse-support.seoul.monthly-cap": {
    id: "fact:wolse-support.seoul.monthly-cap",
    value: 20,
    unit: "만원",
    about: ["concept:youth-wolse-support"],
    scope: {
      when: "서울시 청년월세 월 지원 상한. 국토부와 값이 같아도 별개 사실",
    },
    source: ["source:wolse-support.seoul-2026"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
  },
  "fact:wolse-support.seoul.months": {
    id: "fact:wolse-support.seoul.months",
    value: 12,
    unit: "개월",
    about: ["concept:youth-wolse-support"],
    scope: {
      when: "서울시 청년월세 지원 기간",
    },
    source: ["source:wolse-support.seoul-2026"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
  },
  "fact:land-permit.seoul.valid-until": {
    id: "fact:land-permit.seoul.valid-until",
    value: 2027,
    unit: "년",
    about: ["concept:land-permit"],
    scope: {
      region: ["region:sido.seoul"],
      when: "서울 전역·경기 12곳 2027년 1월 1일~2027년 6월 30일 연장·재지정(국토부 2026년 12월 18일 발표), 투기과열지구·조정대상지역 유지. 화성 동탄·용인 기흥·구리는 2027년 12월 31일까지. 기한이 지나면 재확인 필요 표시",
    },
    source: ["source:molit.land-permit"],
    checkedAt: "2026-12-29",
    validUntil: "2027-06-30",
  },
  "fact:marriage-tax-credit.amount": {
    id: "fact:marriage-tax-credit.amount",
    value: 50,
    unit: "만원",
    about: ["concept:marriage-tax-credit", "concept:marriage-registration"],
    scope: {
      when: "2024년 1월 1일~2026년 12월 31일 혼인신고분, 1인 50만원·생애 1회, 신고한 해 종합소득산출세액에서 공제",
    },
    source: ["source:law.special-tax-92"],
    checkedAt: "2026-12-29",
    validUntil: "2026-12-31",
    // 2026-12-02 국회 통과 세법 개정(의안 2223419)에 제92조 연장 없음.
    // 2027-01-01부터는 혼인지원금(미확정)으로 전환돼 카드 문구가 바뀐다.
    ended: true,
  },
  "fact:marriage-grant.amount": {
    id: "fact:marriage-grant.amount",
    value: 50,
    unit: "만원",
    about: ["concept:marriage-tax-credit", "concept:marriage-registration"],
    scope: {
      when: "2027년 1월 1일 이후 혼인신고 부부 개인별 50만원·부부 100만원, 2027 하반기 개시 예정(2027 예산안). 신청 방법 공고 전이라 확정 아님",
    },
    source: ["source:mogef.marriage-grant-2027"],
    checkedAt: "2026-12-29",
    unconfirmed: true,
  },
  "fact:gift-deduction.parent": {
    id: "fact:gift-deduction.parent",
    value: 5_000,
    unit: "만원",
    about: ["concept:gift-family-loan", "concept:parent-support"],
    scope: { when: "직계존속으로부터 증여, 10년 합산 공제 한도" },
    source: ["source:law.gift-deduction"],
    checkedAt: "2026-12-29",
  },
  "fact:gift-deduction.marriage-birth": {
    id: "fact:gift-deduction.marriage-birth",
    value: 10_000,
    unit: "만원",
    about: ["concept:gift-family-loan", "concept:marriage-registration"],
    scope: {
      when: "직계존속으로부터 혼인신고 전후 2년 또는 출생·입양 후 2년 이내 증여, 기본공제와 별개, 혼인+출산 합산 1억원 한도",
    },
    source: ["source:law.gift-deduction"],
    checkedAt: "2026-12-29",
  },
  "fact:gift-deduction.spouse": {
    id: "fact:gift-deduction.spouse",
    value: 60_000,
    unit: "만원",
    about: ["concept:gift-family-loan", "concept:marriage-registration"],
    scope: { when: "법률혼 배우자로부터 증여, 10년 합산 공제 한도. 사실혼 제외" },
    source: ["source:law.gift-deduction", "source:nts.gift-deduction"],
    checkedAt: "2026-12-29",
  },
  "fact:gift-deduction.other-relatives": {
    id: "fact:gift-deduction.other-relatives",
    value: 1_000,
    unit: "만원",
    about: ["concept:gift-family-loan", "concept:parent-support"],
    scope: { when: "4촌 이내 혈족·3촌 이내 인척으로부터 증여, 10년 합산 공제 한도" },
    source: ["source:law.gift-deduction"],
    checkedAt: "2026-12-29",
  },
  "fact:family-loan.appropriate-rate": {
    id: "fact:family-loan.appropriate-rate",
    value: 4.6,
    unit: "%",
    about: ["concept:gift-family-loan", "concept:parent-support"],
    scope: { when: "금전 무상·저리 대출 이익 계산의 적정 이자율(당좌대출이자율)" },
    source: ["source:law.family-loan-interest"],
    checkedAt: "2026-12-29",
  },
  "fact:family-loan.benefit-threshold": {
    id: "fact:family-loan.benefit-threshold",
    value: 1_000,
    unit: "만원",
    about: ["concept:gift-family-loan", "concept:parent-support"],
    scope: { when: "무상·저리 대출 이익이 이 금액 미만이면 증여재산가액에서 제외" },
    source: ["source:law.family-loan-interest"],
    checkedAt: "2026-12-29",
  },
  "fact:jeonse-loan-holder.price-threshold": {
    id: "fact:jeonse-loan-holder.price-threshold",
    value: 30_000,
    unit: "만원",
    about: ["concept:jeonse-loan-holder-restriction"],
    scope: {
      when: "투기지역·투기과열지구 시가 3억원 초과 아파트(분양권·입주권 포함) 취득 시 전세대출 회수·제한",
    },
    source: ["source:fsc.jeonse-loan-restriction"],
    checkedAt: "2026-12-29",
  },
} as const satisfies Record<string, Fact>;

export type FactId = keyof typeof FACTS;

/**
 * 예시 인물(persona:example). 앱 기본값과 가이드 카드 예시가 함께 쓴다.
 * 월 저축은 Kim 결정(2026-12-19)으로 앱 기본값 월 200만 하나로 통일했다.
 * 종전 카드 예시 월 400만 기준 개월 수는 전부 다시 계산했다.
 */
export const EXAMPLE_PERSONA = {
  id: "persona:example",
  cashMan: 5_000,
  incomeMan: 6_000,
  existingDebtMan: 0,
  /** 앱 기본값(DEFAULT_CONDITIONS.monthlySavingMan)과 카드 예시 공통 */
  monthlySavingMan: 200,
} as const;

// 문구 속 생략형은 src/format.ts 하나로 통일(D2).
const formatManValue = formatManCompact;

/** 사실 값을 카드 문구 표기로 바꾼다. decimals는 % 소수 자릿수 고정용. */
export function formatFactValue(fact: Fact, decimals?: number): string {
  const one = (v: number): string => {
    if (fact.unit === "만원") return formatManValue(v);
    if (fact.unit === "%" || fact.unit === "%p") {
      return decimals === undefined ? `${v}` : v.toFixed(decimals);
    }
    return `${v.toLocaleString("ko-KR")}`;
  };
  if (Array.isArray(fact.value)) {
    const [lo, hi] = fact.value;
    if (fact.unit === "만원") {
      // 253~380만처럼 단위는 뒤에만 붙인다.
      return `${lo.toLocaleString("ko-KR")}~${formatManValue(hi)}`;
    }
    return `${one(lo)}~${one(hi)}${fact.unit}`;
  }
  return fact.unit === "%" || fact.unit === "%p"
    ? `${one(fact.value)}${fact.unit}`
    : fact.unit === "만원"
      ? one(fact.value)
      : `${one(fact.value)}${fact.unit}`;
}

const FACT_PLACEHOLDER = /\{(fact:[a-z0-9.-]+)(?::(\d))?\}/g;
const PERSONA_PLACEHOLDER = /\{persona:([a-zA-Z]+)\}/g;

const PERSONA_VALUES: Record<string, number> = {
  cash: EXAMPLE_PERSONA.cashMan,
  income: EXAMPLE_PERSONA.incomeMan,
  monthlySaving: EXAMPLE_PERSONA.monthlySavingMan,
};

/** 문구 속 사실 ID 목록(자리표시자 기준). 만료 표시 판정에 쓴다. */
export function factIdsInText(text: string): string[] {
  return [...text.matchAll(FACT_PLACEHOLDER)].map((m) => m[1]);
}

/**
 * 카드 문구 자리표시자를 사실 값으로 채운다.
 * 예: "{fact:bang-gongje.seoul}" → "5,500만", "{fact:mcg.fee-rate:2}" → "0.05~0.30%"
 * 등록되지 않은 사실은 지어내지 않되, 내부 식별자가 화면에 새지 않게
 * "확인 필요"로 바꾼다(B3). 등록 누락 자체는 테스트가 잡는다.
 */
export function fillFactPlaceholders(text: string): string {
  return text
    .replace(FACT_PLACEHOLDER, (_whole, id: string, decimals?: string) => {
      const fact = (FACTS as Record<string, Fact>)[id];
      return fact
        ? formatFactValue(fact, decimals === undefined ? undefined : Number(decimals))
        : "확인 필요";
    })
    .replace(PERSONA_PLACEHOLDER, (_whole, field: string) =>
      field in PERSONA_VALUES
        ? formatManValue(PERSONA_VALUES[field]!)
        : "확인 필요",
    );
}

/** 유효기한이 지난 사실인지. today는 YYYY-MM-DD. */
export function factNeedsRecheck(fact: Fact, today: string): boolean {
  if (fact.ended) return false;
  return fact.validUntil !== undefined && fact.validUntil < today;
}

/**
 * 만료된 사실을 쓰는 줄 뒤에 붙일 표시(⑧). 카드 시트 밖의 판정·패널·
 * 안내 줄도 같은 표시를 쓴다. 만료된 사실이 없으면 빈 문자열이다.
 * 예: validUntil 2026-12-31인 사실을 2027-01-02에 쓰면
 * "2026년 기준 · 재확인 필요".
 */
export function expiredFactNotice(
  factIds: string[],
  today: string = new Date().toISOString().slice(0, 10),
): string {
  const expiredYears = factIds
    .map((id) => (FACTS as Record<string, Fact>)[id])
    .filter((fact) => fact !== undefined && factNeedsRecheck(fact, today))
    .map((fact) => (fact.validUntil as string).slice(0, 4));
  if (expiredYears.length === 0) return "";
  return `${expiredYears.sort()[0]}년 기준 · 재확인 필요`;
}

/** 문장 뒤에 만료 표시를 괄호로 붙인다. 만료가 없으면 문장 그대로다. */
export function withExpiredFactNotice(
  text: string,
  factIds: string[],
  today?: string,
): string {
  const notice = expiredFactNotice(factIds, today);
  return notice ? `${text} (${notice})` : text;
}

/** 공식 원문 미확인으로 표시된 사실 ID 목록. 테스트가 목록을 고정한다. */
export function unconfirmedFactIds(): string[] {
  return Object.values(FACTS)
    .filter((fact) => (fact as Fact).unconfirmed === true)
    .map((fact) => fact.id);
}

/** 사실의 출처 중 원문 링크 미확인 출처가 있는지. 화면 표시 판정용. */
export function factNeedsOriginalLink(fact: Fact): boolean {
  return fact.source.some(
    (id) => FACT_SOURCES[id]?.needsOriginalLink === true,
  );
}

/**
 * 혼인신고 시점 카드 세금 줄(step9-fix). 결혼세액공제는 2026-12-31
 * 혼인신고분까지고(2026-12-02 국회 통과 세법 개정에 제92조 연장 없음),
 * 2027-01-01부터는 끝난 제도라 문구가 자동으로 바뀐다. 혼인지원금은
 * 확정 전이라 '원문 미확인' 표시를 그대로 둔다.
 */
export function marriageTaxLine(
  today: string = new Date().toISOString().slice(0, 10),
): string {
  if (today <= FACTS["fact:marriage-tax-credit.amount"].validUntil) {
    return "세금: 결혼세액공제는 2026년 12월 31일까지 혼인신고하면 1인 {fact:marriage-tax-credit.amount}·생애 1회, 신고한 해 종합소득산출세액에서 공제. 낼 세금이 적으면 전액 사용 불가. 2027년 신고분부터는 혼인지원금(개인별 {fact:marriage-grant.amount})이 예산안에 담겼지만 신청 방법은 공고 전이라 확정으로 볼 수 없습니다";
  }
  return "세금: 결혼세액공제는 2026년 혼인신고분까지(1인 {fact:marriage-tax-credit.amount}·생애 1회). 2027년 신고분부터는 혼인지원금(개인별 {fact:marriage-grant.amount})이 예산안에 담겼지만 신청 방법은 공고 전이라 확정으로 볼 수 없습니다";
}
