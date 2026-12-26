// 부동산 정책·금융 뉴스 순수 로직 — 분야 분류·중요도 등급·영향 대상/방향·
// 신뢰도·중복 제거·필터. 화면(policyNewsPanel)과 서버(functions/_lib/
// policyNews)와 테스트가 공유한다.
// 분류체계 정의: ~/workspace/seoul-home-intel/cheongyak-news-20261221/
// classification.md (레포 밖 운영 문서). 판정 입력은 제목뿐이다 — 본문
// 복제·숫자 요약·자동 학습 금지, 사전은 아래 상수로만 관리한다.

export type PolicyNewsField =
  | "정책"
  | "청약·공급"
  | "대출·금리"
  | "세금"
  | "규제지역"
  | "전월세"
  | "시장·가격지표"
  | "은행·금융상품";

export type PolicyNewsGrade = "핵심" | "주요" | "참고";
export type PolicyNewsAudience =
  | "신혼"
  | "무주택"
  | "청년"
  | "전세 세입자"
  | "매수 예정자";
export type PolicyNewsDirection = "완화" | "강화" | "중립";
export type PolicyNewsTrust = "A" | "B";

export interface PolicyNewsItem {
  title: string;
  source: string;
  sourceId: string;
  trust: PolicyNewsTrust;
  /** YYYY-MM-DD 또는 null(파싱 실패 — 지어내지 않는다) */
  publishedAt: string | null;
  url: string;
  fields: PolicyNewsField[];
  grade: PolicyNewsGrade;
  /** 등급 판정 근거 키워드(제목에서 찾은 것만) */
  gradeReasons: string[];
  audiences: PolicyNewsAudience[];
  /** 제목에서 명백할 때만, 아니면 null(미표기) */
  direction: PolicyNewsDirection | null;
  /** 같은 발표를 전한 B등급 출처명 병기 */
  alsoFrom?: string[];
  /**
   * 정책브리핑 상세에서 건별로 확인한 공공누리 제1유형(텍스트 한정)
   * 표시 여부. true일 때만 자체 요약 표시 후보가 된다. false는 표시
   * 없음을 확인한 것, undefined는 판별 실패·대상 아님 — 둘 다 요약 없음.
   */
  koglType1?: boolean;
  /**
   * 공공누리 제1유형 확인 건의 자체 요약(2~3줄). 원문 문장을 그대로
   * 가져오지 않고 핵심 문장을 골라 압축·어미 변환한 것이다
   * (summarizePressBody). 본문 텍스트가 없거나 확신 있는 문장이
   * 없으면 undefined — 제목+링크만 보여준다.
   */
  summary?: string[];
  /** 요약 문장에서 뽑은 핵심 숫자(금액·호수·기간 등, 원문 표기 그대로) */
  keyNumbers?: string[];
}

export interface PolicyNewsResult {
  ok: boolean;
  status: "ok" | "error";
  items: PolicyNewsItem[];
  fetchedAt: string | null;
  refreshMinutes: number;
  stale: boolean;
  partial: boolean;
  /** 조회 실패·파싱 0건 출처명. 화면에는 note만 보여주고 이 값은 운영 확인용. */
  unavailableSources?: string[];
  note?: string;
}

/** 분야별 판정 키워드 사전. 새 정책 용어는 여기에 수동 추가한다. */
export const FIELD_KEYWORDS: Record<PolicyNewsField, string[]> = {
  정책: [
    "부동산 대책", "주택정책", "주거정책", "부동산 정책", "대책 발표",
    "제도 개선", "주택 제도",
    // 보건복지부 출처 선행 조건(2026-12-23 계획): 출산·혼인·아동 범위만.
    // "아동" 단독은 학대·안전 발표까지 끌어와 아동수당으로 좁힌다.
    "출산", "혼인", "아동수당",
    // 부처 3곳 추가(2026-12-24): 고용노동부 육아휴직·출산휴가,
    // 성평등가족부 양육 지원, 국무조정실 부동산 불법행위 대응.
    "육아휴직", "출산휴가", "양육수당", "부모급여", "아이돌봄",
    "부동산 불법", "신혼",
  ],
  "청약·공급": [
    "청약", "특별공급", "신혼특공", "무순위", "잔여세대", "가점",
    "분양가상한제", "공공분양", "공공임대", "청년주택", "청년안심주택",
    "신혼희망타운", "공급계획", "주택공급", "입주자모집",
    // 실측 누락(2026-12-23): 공공주택 첫삽 발표가 버려졌고, SH 모집공고
    // 핵심 유형(미리내집·행복주택·매입임대)이 모집 단어 없으면 빠졌다.
    "공공주택", "미리내집", "행복주택", "매입임대",
  ],
  "대출·금리": [
    "DSR", "LTV", "DTI", "주택담보대출", "주담대", "신용대출", "정책대출",
    "디딤돌", "보금자리론", "신생아 특례", "신생아특례", "기준금리", "코픽스",
    "COFIX", "대출금리", "금리 동결", "금리 인상", "금리 인하", "금리 조정",
    "전세자금대출",
    // 실측 누락: 서울시 신혼 보증금 이자 지원 발표가 참고로 밀렸다.
    "이자 지원",
  ],
  세금: [
    "취득세", "양도세", "양도소득세", "종부세", "종합부동산세", "재산세",
    "비과세", "보유세", "세제개편", "기준시가",
  ],
  규제지역: [
    "투기과열지구", "조정대상지역", "토지거래허가", "토허", "규제지역",
    "전매제한", "실거주의무",
  ],
  전월세: ["전세", "월세", "임대차", "보증금", "반환보증", "전월세", "임대료"],
  "시장·가격지표": [
    "주택가격동향", "아파트가격동향", "가격동향", "실거래", "거래량",
    "미분양", "매매가격", "전세가격", "가격지수", "주택시장",
  ],
  "은행·금융상품": [
    "은행 대출", "은행 금리", "예금", "적금", "주택연금", "전세보증", "보증보험", "금융상품",
    "우대금리",
  ],
};

/** 핵심 등급 키워드 — 자금·자격·규제 조건이 직접 바뀌는 발표. */
export const CORE_KEYWORDS = [
  "신생아 특례", "신생아특례", "디딤돌", "보금자리론 금리", "정책대출",
  "DSR", "LTV", "규제지역 지정", "규제지역 해제", "투기과열지구 지정",
  "투기과열지구 해제", "조정대상지역 지정", "조정대상지역 해제",
  "토지거래허가구역", "기준금리", "청약제도", "특별공급", "신혼특공",
  "소득기준", "대출한도", "한도 상향", "한도 하향",
];

/** 주요 등급 키워드 — 선택지·비용에 영향이 큰 발표. */
export const MAJOR_KEYWORDS = [
  "공급계획", "주택공급", "공공분양", "공공임대", "입주자모집", "세제개편",
  "취득세", "양도세", "양도소득세", "종부세", "종합부동산세", "임대차",
  "청년안심주택", "분양가상한제", "전매제한", "실거주의무",
  "전세자금대출", "주택담보대출", "주담대",
];

export const AUDIENCE_KEYWORDS: Record<PolicyNewsAudience, string[]> = {
  신혼: ["신혼", "신생아", "결혼", "혼인"],
  무주택: ["무주택", "생애최초"],
  청년: ["청년"],
  "전세 세입자": ["전세", "임대차", "세입자", "임차인"],
  "매수 예정자": ["청약", "분양", "매수", "주택구입", "내 집 마련"],
};

/** 자극어 — 포함 제목은 등급·출처와 무관하게 제외한다. */
export const SENSATIONAL_WORDS = [
  "충격", "대박", "반드시", "지금 사야", "폭등", "폭락", "난리", "비상",
];

/** 정책 내용 없는 제목 패턴(동정·인사·행사 등). */
export const EXCLUDE_PATTERNS = [
  "장관동정", "차관동정", "동정자료", "인사발령", "채용", "간담회", "포상",
  "시상식", "캠페인", "협약 체결", "업무협약",
];

const DIRECTION_KEYWORDS: Record<PolicyNewsDirection, string[]> = {
  완화: ["완화", "확대", "한도 상향", "금리 인하", "인하", "해제", "폐지", "지원 강화"],
  강화: ["규제 강화", "강화", "축소", "한도 하향", "금리 인상", "인상", "규제지역 지정", "제한"],
  중립: ["동결", "유지", "현행 연장"],
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&middot;/g, "·")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * 공공누리 제1유형(텍스트 한정) 표시 판별 — 정책브리핑 상세 HTML 전용.
 * 실측 구조(2026-12-24, newsId=156795349): kogl 블록 안에
 * open_type_01.png(alt "공공누리 공공저작물 자유이용허락 1유형 출처표시")와
 * "텍스트에 한하여 공공누리 제1유형(출처표시)의 조건" 문구가 함께 온다.
 * 오판 방지를 위해 마크와 문구가 둘 다 있어야 true다. HTML 주석 속
 * 문구(미부착 자료 협의 안내가 주석으로 남아 있는 실례 확인)는 세지
 * 않는다. 제2~4유형·미부착·판별 불가면 false — 요약 없이 제목+링크만.
 */
export function detectKoglType1(html: string): boolean {
  const visible = html.replace(/<!--[\s\S]*?-->/g, " ");
  const hasMark =
    visible.includes("open_type_01.png") ||
    visible.includes("공공저작물 자유이용허락 1유형");
  const hasText = /텍스트에 한하여\s*공공누리\s*제1유형/.test(
    visible.replace(/<[^>]+>/g, " "),
  );
  return hasMark && hasText;
}

export function cleanTitle(raw: string): string {
  return decodeEntities(
    raw.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .replace(/^\[(보도자료|보도참고자료|설명자료|참고)\]\s*/, "")
    .trim()
    .slice(0, 200);
}

/**
 * 띄어쓰기 정규화 매칭: "제도개선"과 "제도 개선", "입주자 모집공고"와
 * "입주자모집"을 같은 것으로 본다(2026-12-23 실측 누락 원인).
 * 공백·가운뎃점을 지우고 소문자로 맞춰 부분 문자열로 찾는다.
 */
function normalizeForMatch(text: string): string {
  return text.replace(/[\s·]/g, "").toLowerCase();
}

function matchedKeywords(title: string, keywords: string[]): string[] {
  const normalized = normalizeForMatch(title);
  return keywords.filter((k) => normalized.includes(normalizeForMatch(k)));
}

/** 제목이 키워드 중 하나라도 포함하는지(출처별 좁은 게이트용). */
export function titleMatchesAny(title: string, keywords: string[]): boolean {
  return matchedKeywords(title, keywords).length > 0;
}

export function fieldsForTitle(title: string): PolicyNewsField[] {
  return (Object.keys(FIELD_KEYWORDS) as PolicyNewsField[]).filter(
    (f) => matchedKeywords(title, FIELD_KEYWORDS[f]).length > 0,
  );
}

/** 변화 없는 월례 금리 발표 신호 — 핵심에서 주요로 강등한다. */
const FREEZE_KEYWORDS = ["동결", "유지"];
/** 대상이 명시된 지원·확대 발표 신호 — 참고에서 주요로 승격한다. */
const SUPPORT_KEYWORDS = ["지원", "확대"];

export function gradeForTitle(title: string): {
  grade: PolicyNewsGrade;
  reasons: string[];
} {
  const core = matchedKeywords(title, CORE_KEYWORDS);
  if (core.length > 0) {
    // "12월 보금자리론 금리 동결"처럼 변화 없는 월례 금리 발표는 핵심이
    // 아니다(2026-12-23 오판). 인상·인하가 함께 있으면 변화 발표로 본다.
    const freeze = matchedKeywords(title, FREEZE_KEYWORDS);
    if (
      freeze.length > 0 &&
      titleMatchesAny(title, ["금리"]) &&
      !titleMatchesAny(title, ["인상", "인하"])
    ) {
      return { grade: "주요", reasons: [...core, ...freeze] };
    }
    return { grade: "핵심", reasons: core };
  }
  const major = matchedKeywords(title, MAJOR_KEYWORDS);
  if (major.length > 0) return { grade: "주요", reasons: major };
  // "신혼부부 … 보증금 이자 지원"처럼 대상+지원이 명시된 발표는 주요다
  // (2026-12-23 오판: 참고로 밀려 숏텐츠 풀 뒤에 붙었다).
  const support = matchedKeywords(title, SUPPORT_KEYWORDS);
  if (support.length > 0 && audiencesForTitle(title).length > 0) {
    return { grade: "주요", reasons: support };
  }
  return { grade: "참고", reasons: [] };
}

export function audiencesForTitle(title: string): PolicyNewsAudience[] {
  return (Object.keys(AUDIENCE_KEYWORDS) as PolicyNewsAudience[]).filter(
    (a) => matchedKeywords(title, AUDIENCE_KEYWORDS[a]).length > 0,
  );
}

/** 방향은 제목에서 한쪽만 명백할 때만. 양쪽 신호가 있으면 미표기(null). */
export function directionForTitle(
  title: string,
): PolicyNewsDirection | null {
  const hits = (Object.keys(DIRECTION_KEYWORDS) as PolicyNewsDirection[])
    .filter((d) => matchedKeywords(title, DIRECTION_KEYWORDS[d]).length > 0);
  // "금리 동결"처럼 중립 신호가 있으면 완화/강화 단어와 겹쳐도 중립 우선은
  // 하지 않는다 — 확정할 수 없으면 미표기가 규칙이다.
  return hits.length === 1 ? hits[0] : null;
}

export function hasSensationalWord(title: string): boolean {
  return SENSATIONAL_WORDS.some((w) => title.includes(w));
}

export function isExcludedTitle(title: string): boolean {
  return EXCLUDE_PATTERNS.some((p) => title.includes(p));
}

/** 게시 가능 판정: 분야 1개 이상 + 자극어·동정류 제외. */
export function isPolicyNewsTitle(title: string): boolean {
  if (!title || hasSensationalWord(title) || isExcludedTitle(title)) {
    return false;
  }
  return fieldsForTitle(title).length > 0;
}

/**
 * 날짜 파싱. 2026-12-21 / 2026.12.21 / 2026/12/21 / RFC822 / ISO를
 * YYYY-MM-DD로. 실패·비실재 날짜는 null(지어내지 않는다).
 */
export function parsePolicyDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const ymd = text.match(/(20\d\d)[-./](\d{1,2})[-./](\d{1,2})/);
  if (ymd) {
    const [, y, m, d] = ymd;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      date.getUTCFullYear() !== Number(y) ||
      date.getUTCMonth() !== Number(m) - 1 ||
      date.getUTCDate() !== Number(d)
    ) {
      return null;
    }
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  // 시간대 있는 표기는 KST 날짜로 환산한다.
  return new Date(parsed + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 1차 중복 키: 추적 파라미터를 뺀 정규화 URL. */
export function normalizeUrlKey(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref$|pageIndex$|curPage$|article\.offset$|articleLimit$)/.test(key)) {
        u.searchParams.delete(key);
      }
    }
    u.hash = "";
    return u.toString();
  } catch {
    return url;
  }
}

/** 2차 중복 키: 날짜(일) + 제목 핵심 토큰. */
export function titleDedupKey(
  publishedAt: string | null,
  title: string,
): string {
  const tokens = title
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^0-9a-zA-Z가-힣 ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  return `${publishedAt ?? "날짜미확인"}|${tokens.join(" ")}`;
}

const GRADE_RANK: Record<PolicyNewsGrade, number> = {
  핵심: 0,
  주요: 1,
  참고: 2,
};

/** KST 오늘(YYYY-MM-DD). 신선도 판정 기준일. */
export function kstTodayString(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

/** 발표 후 지난 일수. 날짜 미확인이면 null(지어내지 않는다). */
export function policyNewsAgeDays(
  publishedAt: string | null,
  today: string,
): number | null {
  if (!publishedAt) return null;
  return Math.round(
    (Date.parse(`${today}T00:00:00Z`) -
      Date.parse(`${publishedAt}T00:00:00Z`)) /
      86400000,
  );
}

/**
 * 정렬·풀 선정용 유효 등급 순위(신선도 감쇠, 2026-12-23).
 * 오래된 핵심이 숏텐츠 풀·홈 카드에 고정되지 않게 한다:
 * 핵심은 14일까지 핵심급, 30일까지 주요급, 그 뒤는 참고급으로 내려간다.
 * 주요는 30일까지 주요급. 날짜 미확인은 참고급(신선함을 증명 못 함).
 * 등급 자체(화면 칩)는 바꾸지 않고 순서에만 쓴다.
 */
export function effectiveGradeRank(
  item: Pick<PolicyNewsItem, "grade" | "publishedAt">,
  today: string,
): number {
  const age = policyNewsAgeDays(item.publishedAt, today);
  if (age === null) return GRADE_RANK["참고"];
  if (item.grade === "핵심") {
    if (age <= 14) return GRADE_RANK["핵심"];
    if (age <= 30) return GRADE_RANK["주요"];
    return GRADE_RANK["참고"];
  }
  if (item.grade === "주요") {
    return age <= 30 ? GRADE_RANK["주요"] : GRADE_RANK["참고"];
  }
  return GRADE_RANK["참고"];
}

/**
 * 기본 정렬: 유효 등급(신선도 감쇠) → 신뢰도(A 먼저) → 날짜 최신순.
 * today를 안 주면 감쇠 없이 등급만으로 정렬한다.
 */
export function sortPolicyNews(
  items: PolicyNewsItem[],
  today?: string,
): PolicyNewsItem[] {
  const rank = (item: PolicyNewsItem) =>
    today ? effectiveGradeRank(item, today) : GRADE_RANK[item.grade];
  return [...items].sort((a, b) => {
    const grade = rank(a) - rank(b);
    if (grade !== 0) return grade;
    if (a.trust !== b.trust) return a.trust === "A" ? -1 : 1;
    if (a.publishedAt && b.publishedAt) {
      return b.publishedAt.localeCompare(a.publishedAt);
    }
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return GRADE_RANK[a.grade] - GRADE_RANK[b.grade];
  });
}

/**
 * 중복 제거. 같은 발표의 A/B 중복은 A를 대표로 남기고 B 출처를 병기한다.
 * B 단독 항목은 게시하지 않는다(공식 원문 확인 전 게시 금지).
 */
export function dedupePolicyNews(items: PolicyNewsItem[]): PolicyNewsItem[] {
  const byUrl = new Map<string, PolicyNewsItem>();
  const byTitle = new Map<string, PolicyNewsItem>();
  const kept: PolicyNewsItem[] = [];
  // A를 먼저 처리해 대표가 되게 한다.
  const ordered = [...items].sort((a, b) =>
    a.trust === b.trust ? 0 : a.trust === "A" ? -1 : 1,
  );
  for (const item of ordered) {
    const urlKey = normalizeUrlKey(item.url);
    const titleKey = titleDedupKey(item.publishedAt, item.title);
    const existing = byUrl.get(urlKey) ?? byTitle.get(titleKey);
    if (existing) {
      if (item.trust === "B" && existing.trust === "A") {
        existing.alsoFrom = [
          ...new Set([...(existing.alsoFrom ?? []), item.source]),
        ];
      }
      continue;
    }
    if (item.trust === "B") continue; // B 단독 게시 금지
    byUrl.set(urlKey, item);
    byTitle.set(titleKey, item);
    kept.push(item);
  }
  return kept;
}

export interface PolicyNewsFilter {
  field: PolicyNewsField | "전체";
  /** 표시할 등급. 기본값 핵심+주요. */
  grades: PolicyNewsGrade[];
  /** true면 A등급(공식)만. 기본값 true. */
  officialOnly: boolean;
  /** 내 상황 영향 대상. 비어 있으면 상황 필터 꺼짐. */
  audiences?: PolicyNewsAudience[];
}

export const DEFAULT_POLICY_NEWS_FILTER: PolicyNewsFilter = {
  field: "전체",
  grades: ["핵심", "주요"],
  officialOnly: true,
};

export function filterPolicyNews(
  items: PolicyNewsItem[],
  filter: PolicyNewsFilter,
): PolicyNewsItem[] {
  return items.filter((item) => {
    if (filter.officialOnly && item.trust !== "A") return false;
    if (!filter.grades.includes(item.grade)) return false;
    if (filter.field !== "전체" && !item.fields.includes(filter.field)) {
      return false;
    }
    if (
      filter.audiences &&
      filter.audiences.length > 0 &&
      !item.audiences.some((a) => filter.audiences?.includes(a))
    ) {
      return false;
    }
    return true;
  });
}

/** 제목 하나로 분류 전체를 만든다(서버 파서가 사용). */
export function classifyTitle(title: string): {
  fields: PolicyNewsField[];
  grade: PolicyNewsGrade;
  gradeReasons: string[];
  audiences: PolicyNewsAudience[];
  direction: PolicyNewsDirection | null;
} {
  const { grade, reasons } = gradeForTitle(title);
  return {
    fields: fieldsForTitle(title),
    grade,
    gradeReasons: reasons,
    audiences: audiencesForTitle(title),
    direction: directionForTitle(title),
  };
}

export async function fetchPolicyNews(): Promise<PolicyNewsResult> {
  const res = await fetch("/api/policy-news", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!res.ok) throw new Error(`policy-news ${res.status}`);
  return (await res.json()) as PolicyNewsResult;
}

/**
 * 못 받으면 잠시 뒤 한 번만 더 받아 본다. 새 버전을 올린 직후 몇 초 동안
 * 조회가 한 번 실패하고 바로 다음에는 되는 일이 있었다(2026-12-27 시험판).
 */
export async function fetchPolicyNewsWithRetry(
  load: () => Promise<PolicyNewsResult> = fetchPolicyNews,
  wait: () => Promise<void> = () =>
    new Promise((resolve) => setTimeout(resolve, 2_500)),
): Promise<PolicyNewsResult> {
  try {
    const first = await load();
    if (first.ok) return first;
  } catch {
    // 아래에서 한 번 더 받는다.
  }
  await wait();
  return load();
}

/**
 * 내 정보 상황(userType) → 소식 영향 대상 태그.
 * 제목에 대상이 명시된 발표만 걸린다(분야 기반 보조 매칭은 하지 않음 —
 * 규제·금리처럼 전원에게 중요한 발표가 걸러질 수 있어 화면에서 그 한계를
 * 그대로 안내한다).
 */
export function audiencesForSituation(
  userType: string | undefined,
): PolicyNewsAudience[] {
  switch (userType) {
    case "newlywed-buy":
      return ["신혼", "무주택", "매수 예정자"];
    case "jeonse":
      return ["전세 세입자", "무주택"];
    case "wolse":
      return ["무주택", "전세 세입자"];
    case "owner":
      return ["매수 예정자"];
    default:
      return [];
  }
}

export interface PolicyNewsDateGroup {
  label: "오늘" | "이번 주" | "이전";
  items: PolicyNewsItem[];
}

/**
 * 날짜 그룹핑: 오늘 / 이번 주(최근 7일, 오늘 제외) / 이전.
 * 날짜 미확인은 지어내지 않고 "이전" 맨 뒤에 둔다. 빈 그룹은 뺀다.
 * 그룹 안 순서는 입력 순서(등급 정렬)를 유지한다.
 */
export function groupPolicyNewsByDate(
  items: PolicyNewsItem[],
  today: string,
): PolicyNewsDateGroup[] {
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const groups: Record<PolicyNewsDateGroup["label"], PolicyNewsItem[]> = {
    오늘: [],
    "이번 주": [],
    이전: [],
  };
  for (const item of items) {
    if (!item.publishedAt) {
      groups["이전"].push(item);
      continue;
    }
    const diffDays = Math.round(
      (todayMs - Date.parse(`${item.publishedAt}T00:00:00Z`)) / 86400000,
    );
    if (diffDays <= 0) groups["오늘"].push(item);
    else if (diffDays <= 7) groups["이번 주"].push(item);
    else groups["이전"].push(item);
  }
  return (Object.keys(groups) as PolicyNewsDateGroup["label"][])
    .filter((label) => groups[label].length > 0)
    .map((label) => ({ label, items: groups[label] }));
}

/** 핵심 소식의 안정 키(추적 파라미터 제거 URL). 본 적 있음 기록용. */
export function coreNewsKey(item: PolicyNewsItem): string {
  return normalizeUrlKey(item.url);
}

/**
 * 마지막으로 전용 소식 화면을 열었을 때 없던 핵심 소식.
 * seenKeys가 비어 있으면(첫 방문) 지금 핵심이 전부 새 소식이다.
 */
export function newCoreItems(
  items: PolicyNewsItem[],
  seenKeys: string[],
  today?: string,
): PolicyNewsItem[] {
  const seen = new Set(seenKeys);
  return items.filter((item) => {
    if (item.grade !== "핵심" || seen.has(coreNewsKey(item))) return false;
    // 30일 지난 핵심은 새 소식 점 대상이 아니다(홈 고정 방지).
    if (today) {
      const age = policyNewsAgeDays(item.publishedAt, today);
      if (age === null || age > 30) return false;
    }
    return true;
  });
}

/* ── 공공누리 1유형 자체 요약 (블록 ②, 2026-12-24) ──────────────────
 * 방식: 추출식 압축. 정책브리핑 모바일 상세의 본문 문단(fr-view)에서
 * 숫자·대상·기간 신호가 있는 문장을 골라, 괄호 부연과 앞머리 상투구를
 * 걷어내고 어미를 해요체로 바꿔 2~3줄로 만든다. 원문 문장을 그대로
 * 복사하지 않으며, 숫자는 원문 표기를 그대로 옮겨 대조 가능하게 둔다.
 * 본문이 첨부파일에만 있는 건(fr-view 없음)은 요약하지 않는다 —
 * 첨부파일·문서뷰어 내부 경로를 파고드는 우회는 하지 않는다.
 * 담당자·연락처 등 개인정보 문장은 제외한다. */

const PRESS_BOILERPLATE = [
  "전재하여 제공", "첨부파일을 참고", "자세한 내용은 첨부",
  "담당자", "문의", "연락처", "보도자료 내용입니다",
];
const PHONE_PATTERN = /\d{2,4}-\d{3,4}-\d{4}/;
const NUMBER_UNIT_PATTERN =
  /\d[\d,]*\.?\d*\s*(?:억\s*원|만\s*원|원|%|퍼센트|호|가구|명|개월|년|일|배|평|㎡|건|곳|개)/g;
const SUMMARY_SIGNAL_WORDS = [
  "신혼", "청년", "무주택", "전세", "월세", "청약", "분양", "대출",
  "금리", "신청", "시행", "대상", "지원", "확대", "연장", "유지",
  "인상", "인하", "완화", "강화", "기간", "부터", "까지", "마감",
];

/** 모바일 상세 HTML에서 본문 문단 텍스트만 뽑는다. 없으면 빈 배열. */
export function extractPressParagraphs(html: string): string[] {
  const start = html.indexOf('class="fr-view"');
  if (start < 0) return [];
  const end = html.indexOf("law_copy_wrap", start);
  const segment = html.slice(start, end > start ? end : undefined);
  const paragraphs: string[] = [];
  for (const m of segment.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
    const text = decodeEntities(m[1].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .replace(/^[□○●■▶▷ㅇ·\-–—\s]+/, "")
      .trim();
    if (text.length < 20) continue;
    if (PRESS_BOILERPLATE.some((w) => text.includes(w))) continue;
    if (PHONE_PATTERN.test(text)) continue;
    paragraphs.push(text);
  }
  return paragraphs;
}

function splitSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 18 && s.length <= 220 && /(?:다|요|음|함|됨)\.?$/.test(s),
    );
}

/** 어미를 해요체로 바꾸고 괄호 부연을 걷어낸 압축 문장. */
export function compressSentence(sentence: string): string {
  let s = sentence
    .replace(/\([^)]*(?:담당|문의|전화|연락)[^)]*\)/g, "")
    .replace(/^[□○●■▶▷ㅇ·\-–—\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  // 너무 길면 쉼표 절 경계에서 앞부분만 남긴다(숫자가 든 절은 유지).
  if (s.length > 115) {
    const clauses = s.split(/,\s*/);
    let acc = "";
    for (const clause of clauses) {
      if (acc && acc.length + clause.length > 115) break;
      acc = acc ? `${acc}, ${clause}` : clause;
    }
    // 절 경계에서 끊긴 조각("…검토 중이며.")은 문장이 아니다.
    // 서술 어미로 끝날 때만 압축본을 쓰고, 아니면 원문을 유지한다.
    if (acc.length >= 30 && /(?:다|요|음|함|됨)\.?$/.test(acc)) s = acc;
  }
  const endings: Array<[RegExp, string]> = [
    [/예정이다\.?$/, "예정이에요."],
    [/계획이다\.?$/, "계획이에요."],
    [/것이다\.?$/, "것이에요."],
    [/한다\.?$/, "해요."],
    [/된다\.?$/, "돼요."],
    [/이다\.?$/, "예요."],
    [/있다\.?$/, "있어요."],
    [/없다\.?$/, "없어요."],
    [/했다\.?$/, "했어요."],
    [/됐다\.?$/, "됐어요."],
    [/였다\.?$/, "였어요."],
    [/겠다\.?$/, "겠어요."],
    [/밝혔다\.?$/, "밝혔어요."],
    // 그 밖의 어미는 억지로 바꾸지 않는다("회의다"→"회의요" 같은
    // 오변환 방지). 압축·선별 자체가 자체 문장화의 일부다.
  ];
  for (const [re, replacement] of endings) {
    if (re.test(s)) {
      s = s.replace(re, replacement);
      break;
    }
  }
  if (!/[.!?]$/.test(s)) s += ".";
  return s;
}

/**
 * 본문 문단에서 자체 요약 2~3줄 + 핵심 숫자를 만든다.
 * 숫자나 대상·기간 신호가 있는 문장이 하나도 없으면 null(요약 없음).
 */
export function summarizePressBody(
  paragraphs: string[],
  title: string,
): { summary: string[]; keyNumbers: string[] } | null {
  const titleWords = title
    .replace(/[^0-9a-zA-Z가-힣 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const scored: Array<{ sentence: string; score: number; index: number }> = [];
  let index = 0;
  for (const paragraph of paragraphs) {
    for (const sentence of splitSentences(paragraph)) {
      if (PHONE_PATTERN.test(sentence)) continue;
      if (PRESS_BOILERPLATE.some((w) => sentence.includes(w))) continue;
      const numbers = sentence.match(NUMBER_UNIT_PATTERN) ?? [];
      const signals = SUMMARY_SIGNAL_WORDS.filter((w) =>
        sentence.includes(w),
      ).length;
      const titleHits = titleWords.filter((w) =>
        sentence.includes(w),
      ).length;
      const score = numbers.length * 3 + signals + titleHits * 2;
      // 숫자도 신호도 없는 문장은 요약 재료로 쓰지 않는다.
      if (numbers.length === 0 && signals === 0) continue;
      scored.push({ sentence, score, index: index++ });
    }
  }
  if (scored.length === 0) return null;
  const picked = [...scored]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index);
  const summary = picked.map((p) => compressSentence(p.sentence));
  // 압축 결과가 원문과 완전히 같으면(변환 실패) 그 줄은 버린다.
  const own = summary.filter(
    (line, i) => line !== picked[i].sentence.trim(),
  );
  if (own.length === 0) return null;
  const keyNumbers: string[] = [];
  for (const line of own) {
    for (const m of line.matchAll(NUMBER_UNIT_PATTERN)) {
      const value = m[0].replace(/\s+/g, "");
      // 연도·날짜 단독(2026년·24일)은 핵심 숫자로 치지 않는다.
      if (
        /^\d{2,4}년$/.test(value) ||
        /^\d{1,2}일$/.test(value) ||
        /^\d{1,2}\.\d{1,2}일$/.test(value)
      ) {
        continue;
      }
      if (!keyNumbers.includes(value)) keyNumbers.push(value);
    }
  }
  return { summary: own.slice(0, 3), keyNumbers: keyNumbers.slice(0, 4) };
}

/**
 * HWPX 첨부파일에서 본문 문단을 뽑는다(블록 ②b, 2026-12-24).
 * 정책브리핑 보도자료 상당수는 본문이 첨부파일에만 있고, 공공누리
 * 제1유형은 텍스트 이용을 허락하므로 첨부 HWPX의 본문 XML
 * (Contents/section*.xml) 텍스트만 읽어 요약 재료로 쓴다.
 * 이미지(BinData)는 열지 않는다. 크기 상한을 넘거나 구조가 다르면
 * 빈 배열 — 요약 없이 제목+링크로 돌아간다.
 */
export async function extractHwpxParagraphs(
  data: ArrayBuffer,
): Promise<string[]> {
  const MAX_SECTION_BYTES = 2_000_000;
  try {
    const bytes = new Uint8Array(data);
    const view = new DataView(data);
    // EOCD(End of Central Directory) 찾기
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return [];
    const count = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder();
    const paragraphs: string[] = [];
    for (let n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const uncompressedSize = view.getUint32(offset + 24, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(
        bytes.slice(offset + 46, offset + 46 + nameLen),
      );
      offset += 46 + nameLen + extraLen + commentLen;
      if (!/^Contents\/section\d+\.xml$/.test(name)) continue;
      if (uncompressedSize > MAX_SECTION_BYTES) continue;
      if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const compressed = bytes.slice(dataStart, dataStart + compressedSize);
      let xmlBytes: Uint8Array;
      if (method === 0) {
        xmlBytes = compressed;
      } else if (method === 8) {
        const stream = new Blob([compressed as BlobPart])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"));
        xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else {
        continue;
      }
      const xml = decoder.decode(xmlBytes);
      for (const p of xml.matchAll(/<hp:p[ >][\s\S]*?<\/hp:p>/g)) {
        const text = decodeEntities(
          [...p[0].matchAll(/<hp:t[^>]*>([\s\S]*?)<\/hp:t>/g)]
            .map((t) => t[1].replace(/<[^>]+>/g, ""))
            .join(""),
        )
          .replace(/\s+/g, " ")
          .replace(/^[□○●■▶▷ㅇ·\-–—※*\s]+/, "")
          .trim();
        if (text.length < 20) continue;
        if (PRESS_BOILERPLATE.some((w) => text.includes(w))) continue;
        if (PHONE_PATTERN.test(text)) continue;
        paragraphs.push(text);
      }
    }
    return paragraphs;
  } catch {
    return [];
  }
}

/** 상세 HTML에서 HWPX 첨부 다운로드 주소만 뽑는다(공식 호스트 한정). */
export function findHwpxAttachmentUrl(html: string): string | null {
  for (const m of html.matchAll(
    /href="(https:\/\/www\.korea\.kr\/common\/download\.do\?fileId=\d+&(?:amp;)?tblKey=[A-Za-z0-9]+)"[^>]*>([\s\S]{0,1200}?)<\/a>/g,
  )) {
    if (/\.hwpx/i.test(m[2])) return m[1].replace(/&amp;/g, "&");
  }
  return null;
}

/** 소식 화면 마감 임박 공고 선별용 최소 모양(청약홈 API 응답). */
export interface ClosingNoticeLike {
  status: string;
  receiptEnd: string | null;
  name: string;
}

/**
 * 마감 임박 공고 선별: 접수 중 마감 임박(closing) 먼저, 다음 접수 중
 * (open), 마감일 빠른 순. 소식은 선별만 하고 상세는 청약 탭·원문이 맡는다.
 */
export function selectClosingNotices<T extends ClosingNoticeLike>(
  notices: T[],
  limit = 3,
): T[] {
  const rank = (n: T) => (n.status === "closing" ? 0 : n.status === "open" ? 1 : 2);
  return notices
    .filter((n) => n.status === "closing" || n.status === "open")
    .sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r !== 0) return r;
      return (a.receiptEnd ?? "9999").localeCompare(b.receiptEnd ?? "9999");
    })
    .slice(0, limit);
}
