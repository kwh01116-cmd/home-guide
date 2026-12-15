// 지역 레지스트리: 서울 25개 구 + 경기 47개 시군구(구 신설 포함).
// 검색 지역·계산 전제(규제·방공제)·지도 중심이 이 표 하나를 공유한다.
// 백엔드(functions/_lib/api.ts)는 같은 코드표를 복제해 둔다 — 바꾸면 양쪽 다 바꿀 것.
//
// 출처(확인일 2026-12-15):
// - 시군구 코드(LAWD_CD): 행정안전부 행정표준코드
//   https://www.data.go.kr/data/15077871/openapi.do
// - 규제지역(투기과열지구+조정대상지역 동시 지정): 국토교통부
//   https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95091308
//   정책브리핑 https://www.korea.kr/briefing/pressReleaseView.do?newsId=156768715
//   경기 15곳: 과천·광명·의왕·하남·성남 분당/수정/중원·수원 영통/장안/팔달·
//   안양 동안·용인 수지(2025-10-16~) + 화성 동탄·용인 기흥·구리(2026-07-01~).
//   서울은 25개 구 전역 규제지역. 나머지 경기는 비규제.
// - 방공제(최우선변제금): 주택임대차보호법 시행령 제10조
//   https://www.law.go.kr/lsInfoP.do?lsiSeq=280995
//   서울 5,500만 / 과밀억제권역(서울 제외)+용인·화성·김포 4,800만 /
//   안산·광주·파주·이천·평택 2,800만 / 그 밖 경기 2,500만.
//   남양주·시흥은 과밀억제권역에 일부 동만 포함돼 동 단위로 갈리므로
//   금액을 확정하지 않는다(null = 구간/확인 필요).
// - LTV·가격별 대출상한: 금융위원회 https://www.fsc.go.kr/no010101/85432
//   https://fsc.go.kr/po010106/84824
//   생애최초 수도권·규제 70%, 일반 무주택 규제 40%/비규제 70%.
//   가격별 상한(15억↓6억/15~25억 4억/25억↑2억)은 수도권·규제 전체 적용이라
//   경기 비규제에도 적용된다.
// - 토지거래허가구역: 서울 전역+경기 12곳은 2026-12-31 만료·연장 미확정,
//   경기 3곳(화성 동탄·용인 기흥·구리)은 2027-12-31까지. 기간을
//   하드코딩하지 않고 확인 문구로만 안내한다.
// - 스트레스 금리: 2027년 상반기 최종값은 12월말 은행연합회 고시 예정이라
//   고시 후 재확인이 필요하다.

export type Sido = "seoul" | "gyeonggi";

export const SIDO_LABEL: Record<Sido, string> = {
  seoul: "서울",
  gyeonggi: "경기",
};

/** 지도 폴백 중심·줌 (후보 핀이 없을 때). */
export const SIDO_MAP_VIEW: Record<Sido, { center: [number, number]; zoom: number }> = {
  seoul: { center: [37.5665, 126.978], zoom: 11 },
  gyeonggi: { center: [37.4138, 127.5183], zoom: 9 },
};

export interface RegionEntry {
  /** 표시·칩 인코딩용 고유 이름. 예: "관악구", "성남 분당구", "과천시" */
  name: string;
  sido: Sido;
  /** 시 이름(구 있는 시는 "성남시", 서울은 "서울특별시") */
  city: string;
  /** 구 이름. 구 없는 시·군은 undefined */
  gu?: string;
  /** 시군구 코드 LAWD_CD 5자리 */
  code: string;
  /** 규제지역(투기과열+조정) 여부 */
  regulated: boolean;
  /** 방공제(만원). 동 단위로 갈리면 null(확인 필요) */
  bangGongjeMan: number | null;
  bangNote?: string;
}

const SEOUL_ROWS: [string, string][] = [
  ["종로구", "11110"], ["중구", "11140"], ["용산구", "11170"], ["성동구", "11200"],
  ["광진구", "11215"], ["동대문구", "11230"], ["중랑구", "11260"], ["성북구", "11290"],
  ["강북구", "11305"], ["도봉구", "11320"], ["노원구", "11350"], ["은평구", "11380"],
  ["서대문구", "11410"], ["마포구", "11440"], ["양천구", "11470"], ["강서구", "11500"],
  ["구로구", "11530"], ["금천구", "11545"], ["영등포구", "11560"], ["동작구", "11590"],
  ["관악구", "11620"], ["서초구", "11650"], ["강남구", "11680"], ["송파구", "11710"],
  ["강동구", "11740"],
];

// [표시이름, 시, 구|null, 코드, 규제, 방공제만원|null]
type GyeonggiRow = [string, string, string | null, string, boolean, number | null];
const GYEONGGI_ROWS: GyeonggiRow[] = [
  ["수원 장안구", "수원시", "장안구", "41111", true, 4800],
  ["수원 권선구", "수원시", "권선구", "41113", false, 4800],
  ["수원 팔달구", "수원시", "팔달구", "41115", true, 4800],
  ["수원 영통구", "수원시", "영통구", "41117", true, 4800],
  ["성남 수정구", "성남시", "수정구", "41131", true, 4800],
  ["성남 중원구", "성남시", "중원구", "41133", true, 4800],
  ["성남 분당구", "성남시", "분당구", "41135", true, 4800],
  ["의정부시", "의정부시", null, "41150", false, 4800],
  ["안양 만안구", "안양시", "만안구", "41171", false, 4800],
  ["안양 동안구", "안양시", "동안구", "41173", true, 4800],
  ["부천 원미구", "부천시", "원미구", "41192", false, 4800],
  ["부천 소사구", "부천시", "소사구", "41194", false, 4800],
  ["부천 오정구", "부천시", "오정구", "41196", false, 4800],
  ["광명시", "광명시", null, "41210", true, 4800],
  ["평택시", "평택시", null, "41220", false, 2800],
  ["동두천시", "동두천시", null, "41250", false, 2500],
  ["안산 상록구", "안산시", "상록구", "41271", false, 2800],
  ["안산 단원구", "안산시", "단원구", "41273", false, 2800],
  ["고양 덕양구", "고양시", "덕양구", "41281", false, 4800],
  ["고양 일산동구", "고양시", "일산동구", "41285", false, 4800],
  ["고양 일산서구", "고양시", "일산서구", "41287", false, 4800],
  ["과천시", "과천시", null, "41290", true, 4800],
  ["구리시", "구리시", null, "41310", true, 4800],
  // 남양주·시흥: 과밀억제권역 부분 포함이라 방공제가 동 단위로 갈린다.
  ["남양주시", "남양주시", null, "41360", false, null],
  ["오산시", "오산시", null, "41370", false, 2500],
  ["시흥시", "시흥시", null, "41390", false, null],
  ["군포시", "군포시", null, "41410", false, 4800],
  ["의왕시", "의왕시", null, "41430", true, 4800],
  ["하남시", "하남시", null, "41450", true, 4800],
  ["용인 처인구", "용인시", "처인구", "41461", false, 4800],
  ["용인 기흥구", "용인시", "기흥구", "41463", true, 4800],
  ["용인 수지구", "용인시", "수지구", "41465", true, 4800],
  ["파주시", "파주시", null, "41480", false, 2800],
  ["이천시", "이천시", null, "41500", false, 2800],
  ["안성시", "안성시", null, "41550", false, 2500],
  ["김포시", "김포시", null, "41570", false, 4800],
  // 화성 구 신설(2026-02-01). 구 코드 41590은 실거래 API 폴백용으로 백엔드가 안다.
  ["화성 만세구", "화성시", "만세구", "41591", false, 4800],
  ["화성 효행구", "화성시", "효행구", "41593", false, 4800],
  ["화성 병점구", "화성시", "병점구", "41595", false, 4800],
  ["화성 동탄구", "화성시", "동탄구", "41597", true, 4800],
  ["광주시", "광주시", null, "41610", false, 2800],
  ["양주시", "양주시", null, "41630", false, 2500],
  ["포천시", "포천시", null, "41650", false, 2500],
  ["여주시", "여주시", null, "41670", false, 2500],
  ["연천군", "연천군", null, "41800", false, 2500],
  ["가평군", "가평군", null, "41820", false, 2500],
  ["양평군", "양평군", null, "41830", false, 2500],
];

export const SEOUL_ENTRIES: RegionEntry[] = SEOUL_ROWS.map(([name, code]) => ({
  name,
  sido: "seoul" as const,
  city: "서울특별시",
  gu: name,
  code,
  regulated: true,
  bangGongjeMan: 5500,
}));

export const GYEONGGI_ENTRIES: RegionEntry[] = GYEONGGI_ROWS.map(
  ([name, city, gu, code, regulated, bangGongjeMan]) => ({
    name,
    sido: "gyeonggi" as const,
    city,
    ...(gu ? { gu } : {}),
    code,
    regulated,
    bangGongjeMan,
    ...(bangGongjeMan === null
      ? { bangNote: "과밀억제권역 부분 포함이라 동에 따라 2,800만~4,800만으로 갈려요" }
      : {}),
  }),
);

export const REGION_ENTRIES: RegionEntry[] = [...SEOUL_ENTRIES, ...GYEONGGI_ENTRIES];

export function entriesForSido(sido: Sido): RegionEntry[] {
  return sido === "seoul" ? SEOUL_ENTRIES : GYEONGGI_ENTRIES;
}

export function entryByName(name: string): RegionEntry | undefined {
  return REGION_ENTRIES.find((e) => e.name === name);
}

/** "서울 전역" / "경기 전역" / 선택 이름 나열. */
export function regionLabel(sido: Sido, districts: string[]): string {
  return districts.length ? districts.join("·") : `${SIDO_LABEL[sido]} 전역`;
}

/**
 * 주소 문자열이 이 지역을 가리키는가.
 * 표시이름("성남 분당구")·행정주소("경기도 성남시 분당구")·단독 시 이름 모두 본다.
 * "광주광역시"는 경기 광주시로 오인하지 않는다(부분 문자열이 겹치지 않음).
 */
export function addressMatchesEntry(address: string, entry: RegionEntry): boolean {
  if (!address) return false;
  if (address.includes(entry.name)) return true;
  if (entry.gu) {
    // 서울 구는 구 이름만으로 충분하고, 경기 구는 시 이름이 함께 있어야
    // 다른 시의 같은 구 이름(중구 등)과 섞이지 않는다.
    if (entry.sido === "seoul") return address.includes(entry.gu);
    const cityStem = entry.city.replace(/시$/, "");
    return address.includes(entry.gu) && (address.includes(entry.city) || address.includes(cityStem));
  }
  if (address.includes(entry.city)) return true;
  // "경기도 광주 …"처럼 시를 뗀 표기는 경기 맥락이 있을 때만 인정한다.
  const stem = entry.city.replace(/(시|군)$/, "");
  return /경기/.test(address) && stem.length >= 2 && address.includes(stem);
}

/** 주소에서 지역 항목을 찾는다. 긴 이름부터 봐서 부분 겹침을 피한다. */
export function entryFromAddress(address: string): RegionEntry | undefined {
  if (!address) return undefined;
  const byName = [...REGION_ENTRIES]
    .sort((a, b) => b.name.length - a.name.length)
    .find((e) => address.includes(e.name));
  if (byName) return byName;
  // "성남시 분당구" / "경기도 과천시" 형태
  return REGION_ENTRIES.find((e) => addressMatchesEntry(address, e));
}

export interface RegionPremise {
  /** calc Conditions.region 값 */
  region: "seoul" | "capital";
  /** 선택 지역이 규제/비규제로 갈리면 null(확정 불가) */
  regulated: boolean | null;
  /** 방공제(만원). 지역마다 다르거나 동 단위로 갈리면 null */
  bangGongjeMan: number | null;
  label: string;
  note: string;
}

/**
 * 선택 지역 → 계산 전제. 전역/혼합 선택은 확정할 수 없는 항목을 null로
 * 돌려주고, 화면이 "지역을 좁히면 확정돼요"로 안내하게 한다.
 */
export function premiseForSelection(sido: Sido, districts: string[]): RegionPremise {
  const label = regionLabel(sido, districts);
  const region = sido === "seoul" ? ("seoul" as const) : ("capital" as const);
  if (districts.length === 0) {
    return sido === "seoul"
      ? { region, regulated: true, bangGongjeMan: 5500, label, note: "서울 전역 규제지역 · 방공제 5,500만원" }
      : {
          region,
          regulated: null,
          bangGongjeMan: null,
          label,
          note: "경기는 규제 15곳·비규제가 섞여 있어요. 시군구를 고르면 규제·방공제가 확정돼요",
        };
  }
  const entries = districts
    .map((d) => entryByName(d))
    .filter((e): e is RegionEntry => Boolean(e));
  if (entries.length === 0) {
    return { region, regulated: null, bangGongjeMan: null, label, note: "지역 전제를 확정할 수 없어요" };
  }
  const regulatedFlags = new Set(entries.map((e) => e.regulated));
  const regulated = regulatedFlags.size === 1 ? entries[0].regulated : null;
  const bangValues = new Set(entries.map((e) => e.bangGongjeMan));
  const bangGongjeMan = bangValues.size === 1 ? entries[0].bangGongjeMan : null;
  const bangNote = entries.find((e) => e.bangNote)?.bangNote;
  const noteParts = [
    regulated === null
      ? "규제·비규제 지역이 섞여 있어요"
      : regulated
        ? "규제지역"
        : "비규제지역",
    bangGongjeMan !== null
      ? `방공제 ${bangGongjeMan.toLocaleString("ko-KR")}만원`
      : bangNote ?? "방공제는 지역마다 달라 확인 필요",
  ];
  return { region, regulated, bangGongjeMan, label, note: noteParts.join(" · ") };
}

/** 전제 출처·기준일 문구 (화면 공개용). */
export const REGION_PREMISE_SOURCE =
  "규제지역 국토교통부·정책브리핑, 방공제 주택임대차보호법 시행령 제10조, " +
  "LTV·가격별 상한 금융위원회, 시군구 코드 행정안전부 행정표준코드 · 2026-12-15 확인. " +
  "토지거래허가구역은 서울 전역+경기 12곳이 2026-12-31 만료·연장 미확정이고 " +
  "경기 3곳(화성 동탄·용인 기흥·구리)은 2027-12-31까지라 계약 전 확인이 필요해요. " +
  "스트레스 금리는 12월말 은행연합회 고시 후 재확인이 필요해요";
