// 지역 레지스트리: 전국 16개 시도 · 시군구 256개.
// 검색 지역·계산 전제(규제·방공제)·지도 중심이 이 표 하나를 공유한다.
// 백엔드(functions/_lib/api.ts)도 이 파일을 import해 같은 표를 쓴다 —
// 코드표를 복제하지 않으므로 프론트/백엔드가 어긋날 수 없다.
//
// 출처(확인일 2026-12-15):
// - 시군구 코드(LAWD_CD): 행정안전부 행정표준코드관리시스템
//   https://www.code.go.kr/stdcode/regCodeL.do
//   시도별 시군구 목록(sggCodeIL.do)에서 2026-12-15에 확보했다.
//   전체자료 파일 다운로드는 승인 대기로 받지 못해 조회 화면의 공식
//   목록을 썼다. 구 있는 시의 시 자체 코드(예: 수원시 41110), 폐지된
//   청원군·인천 중구/동구/서구 코드는 제외했다. 화성 4개 구
//   (2026-02-01 신설)·인천 제물포/영종/서해/검단구(2026-07-01 신설)·
//   전남광주통합특별시(2026-07-01 신설, 시도 코드 12) 코드를 포함한다.
//   세종은 시군구가 없어 세종시 36110 단일 항목이다.
// - 규제지역(투기과열지구+조정대상지역 동시 지정): 국토교통부·정책브리핑
//   https://www.korea.kr/briefing/pressReleaseView.do?newsId=156768715
//   서울 25개 구 전역 + 경기 15곳(과천·광명·의왕·하남·성남 분당/수정/중원·
//   수원 영통/장안/팔달·안양 동안·용인 수지 + 화성 동탄·용인 기흥·구리)뿐이다.
//   인천과 지방은 규제지역이 없다.
// - 방공제(최우선변제금): 주택임대차보호법 시행령 제10조(2023-02-21 개정 현행)
//   https://www.law.go.kr/lsInfoP.do?lsiSeq=280995
//   서울 5,500만 / 과밀억제권역(서울 제외)·세종·용인·화성·김포 4,800만 /
//   광역시(과밀 포함 지역·군 제외)·안산·경기 광주·파주·이천·평택 2,800만 /
//   그 밖 2,500만. 남양주·시흥·인천 서해구/검단구는 과밀억제권역에 일부
//   동만 포함돼 금액을 확정하지 않는다(null = 구간/확인 필요).
//   전남광주 옛 광주 5개 자치구는 종전 광역시 기준 2,800만으로 보되,
//   통합특별시 출범 후 소관기관 고시 여부는 확인이 필요하다(bangNote).
// - LTV·가격별 대출상한: 금융위원회 https://www.fsc.go.kr/no010101/85432
//   가격별 상한(15억↓6억/15~25억 4억/25억↑2억)은 수도권(서울·경기·인천)·
//   규제지역만 적용되고 지방 비규제에는 없다. LTV 규제 40%(행정지도),
//   수도권 비규제·지방 70%, 생애최초 수도권·규제 70%·지방 80%
//   (생애최초 대출 6억 상한 별도). calc.ts가 region 값으로 반영한다.
// - 토지거래허가구역: 서울 전역+경기 12곳 2027-01-01~2027-06-30
//   연장·재지정(국토부 2026-12-18 발표, 투기과열·조정 유지), 경기
//   3곳(화성 동탄·용인 기흥·구리) 2026-07-05~2027-12-31.
//   지방에도 국지 지정이 많아 지역 플래그로 단정하지 않는다 — 계약 전
//   토지이음에서 지번 단위 확인이 필요하다는 공통 문구로만 안내한다.
// - 스트레스 금리: 2027년 상반기 최종값은 12월말 은행연합회 고시 예정이라
//   고시 후 재확인이 필요하다.

import { FACTS, fillFactPlaceholders } from "./ontology/facts.ts";
import { formatMan } from "./format.ts";

// 지역별 방공제(최우선변제금)는 사실 레지스트리 값을 쓴다. 숫자 사본 금지.
const BANG_OVERCROWDED = FACTS["fact:bang-gongje.overcrowded"].value;
const BANG_METRO = FACTS["fact:bang-gongje.metro"].value;
const BANG_OTHER = FACTS["fact:bang-gongje.other"].value;

export type Sido =
  | "seoul"
  | "incheon"
  | "gyeonggi"
  | "busan"
  | "daegu"
  | "daejeon"
  | "ulsan"
  | "sejong"
  | "gangwon"
  | "chungbuk"
  | "chungnam"
  | "jeonbuk"
  | "jeonnamgwangju"
  | "gyeongbuk"
  | "gyeongnam"
  | "jeju";

/** 시도 표시 순서: 수도권 → 광역·특별 → 도. */
export const SIDO_ORDER: Sido[] = [
  "seoul", "gyeonggi", "incheon",
  "busan", "daegu", "daejeon", "ulsan", "sejong", "jeonnamgwangju",
  "gangwon", "chungbuk", "chungnam", "jeonbuk", "gyeongbuk", "gyeongnam", "jeju",
];

/** 시도 선택 UI 그룹. */
export const SIDO_GROUPS: { label: string; sidos: Sido[] }[] = [
  { label: "수도권", sidos: ["seoul", "gyeonggi", "incheon"] },
  { label: "광역시·특별시", sidos: ["busan", "daegu", "daejeon", "ulsan", "sejong", "jeonnamgwangju"] },
  { label: "도", sidos: ["gangwon", "chungbuk", "chungnam", "jeonbuk", "gyeongbuk", "gyeongnam", "jeju"] },
];

export const SIDO_LABEL: Record<Sido, string> = {
  seoul: "서울",
  incheon: "인천",
  gyeonggi: "경기",
  busan: "부산",
  daegu: "대구",
  daejeon: "대전",
  ulsan: "울산",
  sejong: "세종",
  gangwon: "강원",
  chungbuk: "충북",
  chungnam: "충남",
  jeonbuk: "전북",
  jeonnamgwangju: "전남광주",
  gyeongbuk: "경북",
  gyeongnam: "경남",
  jeju: "제주",
};

export const SIDO_FULL: Record<Sido, string> = {
  seoul: "서울특별시",
  incheon: "인천광역시",
  gyeonggi: "경기도",
  busan: "부산광역시",
  daegu: "대구광역시",
  daejeon: "대전광역시",
  ulsan: "울산광역시",
  sejong: "세종특별자치시",
  gangwon: "강원특별자치도",
  chungbuk: "충청북도",
  chungnam: "충청남도",
  jeonbuk: "전북특별자치도",
  jeonnamgwangju: "전남광주통합특별시",
  gyeongbuk: "경상북도",
  gyeongnam: "경상남도",
  jeju: "제주특별자치도",
};

/** 시도 코드(법정동 코드 앞 2자리). */
export const SIDO_CODE: Record<Sido, string> = {
  seoul: "11", incheon: "28", gyeonggi: "41", busan: "26", daegu: "27",
  daejeon: "30", ulsan: "31", sejong: "36", gangwon: "51", chungbuk: "43",
  chungnam: "44", jeonbuk: "52", jeonnamgwangju: "12", gyeongbuk: "47",
  gyeongnam: "48", jeju: "50",
};

/** 지도 폴백 중심·줌 (후보 핀이 없을 때). */
export const SIDO_MAP_VIEW: Record<Sido, { center: [number, number]; zoom: number }> = {
  seoul: { center: [37.5665, 126.978], zoom: 11 },
  incheon: { center: [37.4563, 126.7052], zoom: 11 },
  gyeonggi: { center: [37.4138, 127.5183], zoom: 9 },
  busan: { center: [35.1796, 129.0756], zoom: 11 },
  daegu: { center: [35.8714, 128.6014], zoom: 11 },
  daejeon: { center: [36.3504, 127.3845], zoom: 11 },
  ulsan: { center: [35.5384, 129.3114], zoom: 11 },
  sejong: { center: [36.48, 127.289], zoom: 11 },
  gangwon: { center: [37.8228, 128.1555], zoom: 8 },
  chungbuk: { center: [36.8, 127.7], zoom: 9 },
  chungnam: { center: [36.5184, 126.8], zoom: 9 },
  jeonbuk: { center: [35.7175, 127.153], zoom: 9 },
  jeonnamgwangju: { center: [35.0, 126.9], zoom: 8 },
  gyeongbuk: { center: [36.4919, 128.8889], zoom: 8 },
  gyeongnam: { center: [35.4606, 128.2132], zoom: 9 },
  jeju: { center: [33.4996, 126.5312], zoom: 10 },
};

/**
 * 청약홈 공급지역명(SUBSCRPT_AREA_CODE_NM) 매핑. 시도당 복수일 수 있다.
 * 전남광주통합특별시는 통합(2026-07-01) 후에도 청약홈이 옛 광주 권역을
 * "광주", 옛 전남 권역을 "전남"으로 분리 유지한다 — 2026-12-15 운영 API
 * 실측: 주소가 "전남광주통합특별시 북구…"인 공고의 areaName 원문이
 * "광주"였고, "전남광주"·"전남광주통합특별시" 등 통합 명칭은 0건이었다.
 * 그래서 두 지역명을 모두 조회해 합친다(하나만 고르면 반대 권역 공고가
 * 통째로 빠진다). 공고 카드의 지역 표시는 원문(광주/전남)을 그대로 쓴다.
 */
export const APPLYHOME_AREA_BY_SIDO: Record<Sido, string[]> = {
  seoul: ["서울"], incheon: ["인천"], gyeonggi: ["경기"], busan: ["부산"],
  daegu: ["대구"], daejeon: ["대전"], ulsan: ["울산"], sejong: ["세종"],
  gangwon: ["강원"], chungbuk: ["충북"], chungnam: ["충남"], jeonbuk: ["전북"],
  jeonnamgwangju: ["광주", "전남"], gyeongbuk: ["경북"], gyeongnam: ["경남"],
  jeju: ["제주"],
};

export interface RegionEntry {
  /**
   * 표시·칩 인코딩용 고유 이름. 서울·경기 기존 이름은 그대로 두고,
   * 동명 구·군은 시도 수식을 붙인다. 예: "관악구", "성남 분당구",
   * "부산 중구", "광주 동구", "경남 고성군", "과천시", "목포시"
   */
  name: string;
  sido: Sido;
  /** 시 이름(구 있는 시는 "성남시", 광역시 구는 "부산광역시", 군은 그 군 이름) */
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
  ["수원 장안구", "수원시", "장안구", "41111", true, BANG_OVERCROWDED],
  ["수원 권선구", "수원시", "권선구", "41113", false, BANG_OVERCROWDED],
  ["수원 팔달구", "수원시", "팔달구", "41115", true, BANG_OVERCROWDED],
  ["수원 영통구", "수원시", "영통구", "41117", true, BANG_OVERCROWDED],
  ["성남 수정구", "성남시", "수정구", "41131", true, BANG_OVERCROWDED],
  ["성남 중원구", "성남시", "중원구", "41133", true, BANG_OVERCROWDED],
  ["성남 분당구", "성남시", "분당구", "41135", true, BANG_OVERCROWDED],
  ["의정부시", "의정부시", null, "41150", false, BANG_OVERCROWDED],
  ["안양 만안구", "안양시", "만안구", "41171", false, BANG_OVERCROWDED],
  ["안양 동안구", "안양시", "동안구", "41173", true, BANG_OVERCROWDED],
  ["부천 원미구", "부천시", "원미구", "41192", false, BANG_OVERCROWDED],
  ["부천 소사구", "부천시", "소사구", "41194", false, BANG_OVERCROWDED],
  ["부천 오정구", "부천시", "오정구", "41196", false, BANG_OVERCROWDED],
  ["광명시", "광명시", null, "41210", true, BANG_OVERCROWDED],
  ["평택시", "평택시", null, "41220", false, BANG_METRO],
  ["동두천시", "동두천시", null, "41250", false, BANG_OTHER],
  ["안산 상록구", "안산시", "상록구", "41271", false, BANG_METRO],
  ["안산 단원구", "안산시", "단원구", "41273", false, BANG_METRO],
  ["고양 덕양구", "고양시", "덕양구", "41281", false, BANG_OVERCROWDED],
  ["고양 일산동구", "고양시", "일산동구", "41285", false, BANG_OVERCROWDED],
  ["고양 일산서구", "고양시", "일산서구", "41287", false, BANG_OVERCROWDED],
  ["과천시", "과천시", null, "41290", true, BANG_OVERCROWDED],
  ["구리시", "구리시", null, "41310", true, BANG_OVERCROWDED],
  // 남양주·시흥: 과밀억제권역 부분 포함이라 방공제가 동 단위로 갈린다.
  ["남양주시", "남양주시", null, "41360", false, null],
  ["오산시", "오산시", null, "41370", false, BANG_OTHER],
  ["시흥시", "시흥시", null, "41390", false, null],
  ["군포시", "군포시", null, "41410", false, BANG_OVERCROWDED],
  ["의왕시", "의왕시", null, "41430", true, BANG_OVERCROWDED],
  ["하남시", "하남시", null, "41450", true, BANG_OVERCROWDED],
  ["용인 처인구", "용인시", "처인구", "41461", false, BANG_OVERCROWDED],
  ["용인 기흥구", "용인시", "기흥구", "41463", true, BANG_OVERCROWDED],
  ["용인 수지구", "용인시", "수지구", "41465", true, BANG_OVERCROWDED],
  ["파주시", "파주시", null, "41480", false, BANG_METRO],
  ["이천시", "이천시", null, "41500", false, BANG_METRO],
  ["안성시", "안성시", null, "41550", false, BANG_OTHER],
  ["김포시", "김포시", null, "41570", false, BANG_OVERCROWDED],
  // 화성 구 신설(2026-02-01). 옛 화성시 코드 41590은 폐지됐고 실거래
  // API도 신설 구 코드를 직접 받는다(2026-12-15 운영 실측, 옛 코드는 0건).
  ["화성 만세구", "화성시", "만세구", "41591", false, BANG_OVERCROWDED],
  ["화성 효행구", "화성시", "효행구", "41593", false, BANG_OVERCROWDED],
  ["화성 병점구", "화성시", "병점구", "41595", false, BANG_OVERCROWDED],
  ["화성 동탄구", "화성시", "동탄구", "41597", true, BANG_OVERCROWDED],
  ["광주시", "광주시", null, "41610", false, BANG_METRO],
  ["양주시", "양주시", null, "41630", false, BANG_OTHER],
  ["포천시", "포천시", null, "41650", false, BANG_OTHER],
  ["여주시", "여주시", null, "41670", false, BANG_OTHER],
  ["연천군", "연천군", null, "41800", false, BANG_OTHER],
  ["가평군", "가평군", null, "41820", false, BANG_OTHER],
  ["양평군", "양평군", null, "41830", false, BANG_OTHER],
];

// 서울·경기 외 시도. 전부 비규제지역이다.
// [표시이름, 시, 구|null, 코드, 방공제만원|null, 방공제 주석?]
type OtherRow = [string, string, string | null, string, number | null, string?];
const OTHER_ROWS: Record<Exclude<Sido, "seoul" | "gyeonggi">, OtherRow[]> = {
  incheon: [
    ["인천 제물포구", "인천광역시", "제물포구", "28125", BANG_OVERCROWDED], ["인천 영종구", "인천광역시", "영종구", "28155", BANG_OVERCROWDED],
    ["인천 미추홀구", "인천광역시", "미추홀구", "28177", BANG_OVERCROWDED], ["인천 연수구", "인천광역시", "연수구", "28185", BANG_OVERCROWDED],
    ["인천 남동구", "인천광역시", "남동구", "28200", BANG_OVERCROWDED], ["인천 부평구", "인천광역시", "부평구", "28237", BANG_OVERCROWDED],
    ["인천 계양구", "인천광역시", "계양구", "28245", BANG_OVERCROWDED], ["인천 서해구", "인천광역시", "서해구", "28275", null, "옛 인천 서구 중 과밀억제권역 제외 동이 섞여 동에 따라 2,800만~4,800만으로 구분"],
    ["인천 검단구", "인천광역시", "검단구", "28290", null, "옛 인천 서구 중 과밀억제권역 제외 동이 섞여 동에 따라 2,800만~4,800만으로 구분"], ["강화군", "강화군", null, "28710", BANG_OTHER],
    ["옹진군", "옹진군", null, "28720", BANG_OTHER],
  ],
  busan: [
    ["부산 중구", "부산광역시", "중구", "26110", BANG_METRO], ["부산 서구", "부산광역시", "서구", "26140", BANG_METRO],
    ["부산 동구", "부산광역시", "동구", "26170", BANG_METRO], ["부산 영도구", "부산광역시", "영도구", "26200", BANG_METRO],
    ["부산 부산진구", "부산광역시", "부산진구", "26230", BANG_METRO], ["부산 동래구", "부산광역시", "동래구", "26260", BANG_METRO],
    ["부산 남구", "부산광역시", "남구", "26290", BANG_METRO], ["부산 북구", "부산광역시", "북구", "26320", BANG_METRO],
    ["부산 해운대구", "부산광역시", "해운대구", "26350", BANG_METRO], ["부산 사하구", "부산광역시", "사하구", "26380", BANG_METRO],
    ["부산 금정구", "부산광역시", "금정구", "26410", BANG_METRO], ["부산 강서구", "부산광역시", "강서구", "26440", BANG_METRO],
    ["부산 연제구", "부산광역시", "연제구", "26470", BANG_METRO], ["부산 수영구", "부산광역시", "수영구", "26500", BANG_METRO],
    ["부산 사상구", "부산광역시", "사상구", "26530", BANG_METRO], ["기장군", "기장군", null, "26710", BANG_OTHER],
  ],
  daegu: [
    ["대구 중구", "대구광역시", "중구", "27110", BANG_METRO], ["대구 동구", "대구광역시", "동구", "27140", BANG_METRO],
    ["대구 서구", "대구광역시", "서구", "27170", BANG_METRO], ["대구 남구", "대구광역시", "남구", "27200", BANG_METRO],
    ["대구 북구", "대구광역시", "북구", "27230", BANG_METRO], ["대구 수성구", "대구광역시", "수성구", "27260", BANG_METRO],
    ["대구 달서구", "대구광역시", "달서구", "27290", BANG_METRO], ["달성군", "달성군", null, "27710", BANG_OTHER],
    ["군위군", "군위군", null, "27720", BANG_OTHER],
  ],
  daejeon: [
    ["대전 동구", "대전광역시", "동구", "30110", BANG_METRO], ["대전 중구", "대전광역시", "중구", "30140", BANG_METRO],
    ["대전 서구", "대전광역시", "서구", "30170", BANG_METRO], ["대전 유성구", "대전광역시", "유성구", "30200", BANG_METRO],
    ["대전 대덕구", "대전광역시", "대덕구", "30230", BANG_METRO],
  ],
  ulsan: [
    ["울산 중구", "울산광역시", "중구", "31110", BANG_METRO], ["울산 남구", "울산광역시", "남구", "31140", BANG_METRO],
    ["울산 동구", "울산광역시", "동구", "31170", BANG_METRO], ["울산 북구", "울산광역시", "북구", "31200", BANG_METRO],
    ["울주군", "울주군", null, "31710", BANG_OTHER],
  ],
  sejong: [
    ["세종시", "세종특별자치시", null, "36110", BANG_OVERCROWDED],
  ],
  gangwon: [
    ["춘천시", "춘천시", null, "51110", BANG_OTHER], ["원주시", "원주시", null, "51130", BANG_OTHER],
    ["강릉시", "강릉시", null, "51150", BANG_OTHER], ["동해시", "동해시", null, "51170", BANG_OTHER],
    ["태백시", "태백시", null, "51190", BANG_OTHER], ["속초시", "속초시", null, "51210", BANG_OTHER],
    ["삼척시", "삼척시", null, "51230", BANG_OTHER], ["홍천군", "홍천군", null, "51720", BANG_OTHER],
    ["횡성군", "횡성군", null, "51730", BANG_OTHER], ["영월군", "영월군", null, "51750", BANG_OTHER],
    ["평창군", "평창군", null, "51760", BANG_OTHER], ["정선군", "정선군", null, "51770", BANG_OTHER],
    ["철원군", "철원군", null, "51780", BANG_OTHER], ["화천군", "화천군", null, "51790", BANG_OTHER],
    ["양구군", "양구군", null, "51800", BANG_OTHER], ["인제군", "인제군", null, "51810", BANG_OTHER],
    ["강원 고성군", "고성군", null, "51820", BANG_OTHER], ["양양군", "양양군", null, "51830", BANG_OTHER],
  ],
  chungbuk: [
    ["청주 상당구", "청주시", "상당구", "43111", BANG_OTHER], ["청주 서원구", "청주시", "서원구", "43112", BANG_OTHER],
    ["청주 흥덕구", "청주시", "흥덕구", "43113", BANG_OTHER], ["청주 청원구", "청주시", "청원구", "43114", BANG_OTHER],
    ["충주시", "충주시", null, "43130", BANG_OTHER], ["제천시", "제천시", null, "43150", BANG_OTHER],
    ["보은군", "보은군", null, "43720", BANG_OTHER], ["옥천군", "옥천군", null, "43730", BANG_OTHER],
    ["영동군", "영동군", null, "43740", BANG_OTHER], ["증평군", "증평군", null, "43745", BANG_OTHER],
    ["진천군", "진천군", null, "43750", BANG_OTHER], ["괴산군", "괴산군", null, "43760", BANG_OTHER],
    ["음성군", "음성군", null, "43770", BANG_OTHER], ["단양군", "단양군", null, "43800", BANG_OTHER],
  ],
  chungnam: [
    ["천안 동남구", "천안시", "동남구", "44131", BANG_OTHER], ["천안 서북구", "천안시", "서북구", "44133", BANG_OTHER],
    ["공주시", "공주시", null, "44150", BANG_OTHER], ["보령시", "보령시", null, "44180", BANG_OTHER],
    ["아산시", "아산시", null, "44200", BANG_OTHER], ["서산시", "서산시", null, "44210", BANG_OTHER],
    ["논산시", "논산시", null, "44230", BANG_OTHER], ["계룡시", "계룡시", null, "44250", BANG_OTHER],
    ["당진시", "당진시", null, "44270", BANG_OTHER], ["금산군", "금산군", null, "44710", BANG_OTHER],
    ["부여군", "부여군", null, "44760", BANG_OTHER], ["서천군", "서천군", null, "44770", BANG_OTHER],
    ["청양군", "청양군", null, "44790", BANG_OTHER], ["홍성군", "홍성군", null, "44800", BANG_OTHER],
    ["예산군", "예산군", null, "44810", BANG_OTHER], ["태안군", "태안군", null, "44825", BANG_OTHER],
  ],
  jeonbuk: [
    ["전주 완산구", "전주시", "완산구", "52111", BANG_OTHER], ["전주 덕진구", "전주시", "덕진구", "52113", BANG_OTHER],
    ["군산시", "군산시", null, "52130", BANG_OTHER], ["익산시", "익산시", null, "52140", BANG_OTHER],
    ["정읍시", "정읍시", null, "52180", BANG_OTHER], ["남원시", "남원시", null, "52190", BANG_OTHER],
    ["김제시", "김제시", null, "52210", BANG_OTHER], ["완주군", "완주군", null, "52710", BANG_OTHER],
    ["진안군", "진안군", null, "52720", BANG_OTHER], ["무주군", "무주군", null, "52730", BANG_OTHER],
    ["장수군", "장수군", null, "52740", BANG_OTHER], ["임실군", "임실군", null, "52750", BANG_OTHER],
    ["순창군", "순창군", null, "52770", BANG_OTHER], ["고창군", "고창군", null, "52790", BANG_OTHER],
    ["부안군", "부안군", null, "52800", BANG_OTHER],
  ],
  jeonnamgwangju: [
    ["목포시", "목포시", null, "12110", BANG_OTHER], ["여수시", "여수시", null, "12130", BANG_OTHER],
    ["순천시", "순천시", null, "12150", BANG_OTHER], ["나주시", "나주시", null, "12170", BANG_OTHER],
    ["광양시", "광양시", null, "12190", BANG_OTHER], ["광주 동구", "전남광주통합특별시", "동구", "12210", BANG_METRO, "옛 광주 자치구 기준 2,800만원으로 보되, 전남광주통합특별시 출범 후 소관기관 고시 여부 확인 필요"],
    ["광주 서구", "전남광주통합특별시", "서구", "12240", BANG_METRO, "옛 광주 자치구 기준 2,800만원으로 보되, 전남광주통합특별시 출범 후 소관기관 고시 여부 확인 필요"], ["광주 남구", "전남광주통합특별시", "남구", "12270", BANG_METRO, "옛 광주 자치구 기준 2,800만원으로 보되, 전남광주통합특별시 출범 후 소관기관 고시 여부 확인 필요"],
    ["광주 북구", "전남광주통합특별시", "북구", "12300", BANG_METRO, "옛 광주 자치구 기준 2,800만원으로 보되, 전남광주통합특별시 출범 후 소관기관 고시 여부 확인 필요"], ["광주 광산구", "전남광주통합특별시", "광산구", "12330", BANG_METRO, "옛 광주 자치구 기준 2,800만원으로 보되, 전남광주통합특별시 출범 후 소관기관 고시 여부 확인 필요"],
    ["담양군", "담양군", null, "12710", BANG_OTHER], ["곡성군", "곡성군", null, "12720", BANG_OTHER],
    ["구례군", "구례군", null, "12730", BANG_OTHER], ["고흥군", "고흥군", null, "12740", BANG_OTHER],
    ["보성군", "보성군", null, "12750", BANG_OTHER], ["화순군", "화순군", null, "12760", BANG_OTHER],
    ["장흥군", "장흥군", null, "12770", BANG_OTHER], ["강진군", "강진군", null, "12780", BANG_OTHER],
    ["해남군", "해남군", null, "12790", BANG_OTHER], ["영암군", "영암군", null, "12800", BANG_OTHER],
    ["무안군", "무안군", null, "12810", BANG_OTHER], ["함평군", "함평군", null, "12820", BANG_OTHER],
    ["영광군", "영광군", null, "12830", BANG_OTHER], ["장성군", "장성군", null, "12840", BANG_OTHER],
    ["완도군", "완도군", null, "12850", BANG_OTHER], ["진도군", "진도군", null, "12860", BANG_OTHER],
    ["신안군", "신안군", null, "12870", BANG_OTHER],
  ],
  gyeongbuk: [
    ["포항 남구", "포항시", "남구", "47111", BANG_OTHER], ["포항 북구", "포항시", "북구", "47113", BANG_OTHER],
    ["경주시", "경주시", null, "47130", BANG_OTHER], ["김천시", "김천시", null, "47150", BANG_OTHER],
    ["안동시", "안동시", null, "47170", BANG_OTHER], ["구미시", "구미시", null, "47190", BANG_OTHER],
    ["영주시", "영주시", null, "47210", BANG_OTHER], ["영천시", "영천시", null, "47230", BANG_OTHER],
    ["상주시", "상주시", null, "47250", BANG_OTHER], ["문경시", "문경시", null, "47280", BANG_OTHER],
    ["경산시", "경산시", null, "47290", BANG_OTHER], ["의성군", "의성군", null, "47730", BANG_OTHER],
    ["청송군", "청송군", null, "47750", BANG_OTHER], ["영양군", "영양군", null, "47760", BANG_OTHER],
    ["영덕군", "영덕군", null, "47770", BANG_OTHER], ["청도군", "청도군", null, "47820", BANG_OTHER],
    ["고령군", "고령군", null, "47830", BANG_OTHER], ["성주군", "성주군", null, "47840", BANG_OTHER],
    ["칠곡군", "칠곡군", null, "47850", BANG_OTHER], ["예천군", "예천군", null, "47900", BANG_OTHER],
    ["봉화군", "봉화군", null, "47920", BANG_OTHER], ["울진군", "울진군", null, "47930", BANG_OTHER],
    ["울릉군", "울릉군", null, "47940", BANG_OTHER],
  ],
  gyeongnam: [
    ["창원 의창구", "창원시", "의창구", "48121", BANG_OTHER], ["창원 성산구", "창원시", "성산구", "48123", BANG_OTHER],
    ["창원 마산합포구", "창원시", "마산합포구", "48125", BANG_OTHER], ["창원 마산회원구", "창원시", "마산회원구", "48127", BANG_OTHER],
    ["창원 진해구", "창원시", "진해구", "48129", BANG_OTHER], ["진주시", "진주시", null, "48170", BANG_OTHER],
    ["통영시", "통영시", null, "48220", BANG_OTHER], ["사천시", "사천시", null, "48240", BANG_OTHER],
    ["김해시", "김해시", null, "48250", BANG_OTHER], ["밀양시", "밀양시", null, "48270", BANG_OTHER],
    ["거제시", "거제시", null, "48310", BANG_OTHER], ["양산시", "양산시", null, "48330", BANG_OTHER],
    ["의령군", "의령군", null, "48720", BANG_OTHER], ["함안군", "함안군", null, "48730", BANG_OTHER],
    ["창녕군", "창녕군", null, "48740", BANG_OTHER], ["경남 고성군", "고성군", null, "48820", BANG_OTHER],
    ["남해군", "남해군", null, "48840", BANG_OTHER], ["하동군", "하동군", null, "48850", BANG_OTHER],
    ["산청군", "산청군", null, "48860", BANG_OTHER], ["함양군", "함양군", null, "48870", BANG_OTHER],
    ["거창군", "거창군", null, "48880", BANG_OTHER], ["합천군", "합천군", null, "48890", BANG_OTHER],
  ],
  jeju: [
    ["제주시", "제주시", null, "50110", BANG_OTHER], ["서귀포시", "서귀포시", null, "50130", BANG_OTHER],
  ],
};

export const SEOUL_ENTRIES: RegionEntry[] = SEOUL_ROWS.map(([name, code]) => ({
  name,
  sido: "seoul" as const,
  city: "서울특별시",
  gu: name,
  code,
  regulated: true,
  bangGongjeMan: FACTS["fact:bang-gongje.seoul"].value,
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
      ? { bangNote: "과밀억제권역 부분 포함이라 동에 따라 2,800만~4,800만으로 구분" }
      : {}),
  }),
);

function otherEntries(sido: Exclude<Sido, "seoul" | "gyeonggi">): RegionEntry[] {
  return OTHER_ROWS[sido].map(([name, city, gu, code, bangGongjeMan, bangNote]) => ({
    name,
    sido,
    city,
    ...(gu ? { gu } : {}),
    code,
    regulated: false,
    bangGongjeMan,
    ...(bangNote ? { bangNote } : {}),
  }));
}

const ENTRIES_BY_SIDO: Record<Sido, RegionEntry[]> = {
  seoul: SEOUL_ENTRIES,
  gyeonggi: GYEONGGI_ENTRIES,
  incheon: otherEntries("incheon"),
  busan: otherEntries("busan"),
  daegu: otherEntries("daegu"),
  daejeon: otherEntries("daejeon"),
  ulsan: otherEntries("ulsan"),
  sejong: otherEntries("sejong"),
  gangwon: otherEntries("gangwon"),
  chungbuk: otherEntries("chungbuk"),
  chungnam: otherEntries("chungnam"),
  jeonbuk: otherEntries("jeonbuk"),
  jeonnamgwangju: otherEntries("jeonnamgwangju"),
  gyeongbuk: otherEntries("gyeongbuk"),
  gyeongnam: otherEntries("gyeongnam"),
  jeju: otherEntries("jeju"),
};

export const REGION_ENTRIES: RegionEntry[] = SIDO_ORDER.flatMap(
  (sido) => ENTRIES_BY_SIDO[sido],
);

export function entriesForSido(sido: Sido): RegionEntry[] {
  return ENTRIES_BY_SIDO[sido] ?? SEOUL_ENTRIES;
}

export function entryByName(name: string): RegionEntry | undefined {
  return REGION_ENTRIES.find((e) => e.name === name);
}

export function entryByCode(code: string): RegionEntry | undefined {
  return REGION_ENTRIES.find((e) => e.code === code);
}

/** 문자열이 시도 id인가. 저장값·API 입력 검증용. */
export function isSido(value: unknown): value is Sido {
  return typeof value === "string" && (SIDO_ORDER as string[]).includes(value);
}

/** "부산 전역" 같은 전역 라벨 → 시도. 아니면 undefined. */
export function sidoFromRegionLabel(label: string): Sido | undefined {
  return SIDO_ORDER.find((sido) => label.trim() === `${SIDO_LABEL[sido]} 전역`);
}

/** "서울 전역" / "부산 전역" / 선택 이름 나열. */
export function regionLabel(sido: Sido, districts: string[]): string {
  return districts.length ? districts.join("·") : `${SIDO_LABEL[sido]} 전역`;
}

/**
 * 시군구 다중 선택 정규화 — 전세 조회 선택기의 단일 규칙.
 * 빈 배열 = 시도 전역(전체). 시도 밖 이름·중복은 버리고, 전부를
 * 골랐으면 전역(빈 배열)으로 접는다. 순서는 시도 표 순서를 따른다.
 */
export function normalizeDistrictSelection(
  sido: Sido,
  selected: string[],
): string[] {
  const entries = entriesForSido(sido);
  const picked = new Set(selected);
  const normalized = entries
    .filter((entry) => picked.has(entry.name))
    .map((entry) => entry.name);
  return normalized.length === entries.length ? [] : normalized;
}

/** 선택 요약 라벨 — 전역이면 "서울 전역", 많으면 "관악구 외 4개". */
export function districtSelectionLabel(
  sido: Sido,
  selected: string[],
): string {
  const normalized = normalizeDistrictSelection(sido, selected);
  if (normalized.length === 0) return `${SIDO_LABEL[sido]} 전역`;
  if (normalized.length <= 2) return normalized.join("·");
  return `${normalized[0]} 외 ${normalized.length - 1}개`;
}

/** 선택에 실제로 포함되는 시군구 수 — 전역이면 시도 전체 개수. */
export function districtSelectionCount(
  sido: Sido,
  selected: string[],
): number {
  const normalized = normalizeDistrictSelection(sido, selected);
  return normalized.length === 0
    ? entriesForSido(sido).length
    : normalized.length;
}

/**
 * 넓은 지역 조회 개월 상한. 시군구·월 호출 총량을 약 50 이내로 묶는다
 * (서울 전역 25×2, 경기 전역 47×1). 3개 이하 지역은 상한을 그대로 쓴다.
 */
export function queryMonthsCap(districtCount: number, maxMonths: number): number {
  if (districtCount <= 3) return maxMonths;
  return Math.max(1, Math.min(2, Math.floor(50 / districtCount)));
}

// 주소 속 시도 표기 → 시도. 긴 표기부터 본다. 옛 표기(광주광역시·
// 전라남도·강원도 등)도 현재 시도로 읽는다. 맨 "광주"는 경기 광주시와
// 겹쳐 시도 판정에 쓰지 않는다.
const SIDO_ADDRESS_ALIASES: [string, Sido][] = [
  ["전남광주통합특별시", "jeonnamgwangju"],
  ["광주광역시", "jeonnamgwangju"],
  ["전라남도", "jeonnamgwangju"],
  ["세종특별자치시", "sejong"],
  ["강원특별자치도", "gangwon"],
  ["전북특별자치도", "jeonbuk"],
  ["제주특별자치도", "jeju"],
  ["서울특별시", "seoul"],
  ["인천광역시", "incheon"],
  ["부산광역시", "busan"],
  ["대구광역시", "daegu"],
  ["대전광역시", "daejeon"],
  ["울산광역시", "ulsan"],
  ["충청북도", "chungbuk"],
  ["충청남도", "chungnam"],
  ["전라북도", "jeonbuk"],
  ["경상북도", "gyeongbuk"],
  ["경상남도", "gyeongnam"],
  ["경기도", "gyeonggi"],
  ["강원도", "gangwon"],
  ["서울", "seoul"],
  ["인천", "incheon"],
  ["경기", "gyeonggi"],
  ["부산", "busan"],
  ["대구", "daegu"],
  ["대전", "daejeon"],
  ["울산", "ulsan"],
  ["세종", "sejong"],
  ["강원", "gangwon"],
  ["충북", "chungbuk"],
  ["충남", "chungnam"],
  ["전북", "jeonbuk"],
  ["전남", "jeonnamgwangju"],
  ["경북", "gyeongbuk"],
  ["경남", "gyeongnam"],
  ["제주", "jeju"],
];

/** 주소 문자열에서 시도를 읽는다. 표기가 없으면 undefined. */
export function sidoFromAddress(address: string): Sido | undefined {
  if (!address) return undefined;
  return SIDO_ADDRESS_ALIASES.find(([alias]) => address.includes(alias))?.[1];
}

/**
 * 주소 문자열이 이 지역을 가리키는가.
 * 표시이름("부산 중구")·행정주소("부산광역시 중구")·단독 시 이름 모두 본다.
 * 주소에 다른 시도가 명시되면 그 시도의 지역으로만 인정해 동명 구
 * (서울 중구 vs 부산 중구)가 섞이지 않는다. "광주광역시"는 경기
 * 광주시로 오인하지 않는다.
 */
export function addressMatchesEntry(address: string, entry: RegionEntry): boolean {
  if (!address) return false;
  const detected = sidoFromAddress(address);
  if (detected && detected !== entry.sido) return false;
  if (address.includes(entry.name)) return true;
  if (entry.gu) {
    // 서울 구는 구 이름만으로 충분하고(기존 저장 주소 호환), 그 외 구는
    // 시 이름이나 시도 맥락이 함께 있어야 동명 구와 섞이지 않는다.
    if (entry.sido === "seoul") return address.includes(entry.gu);
    const cityStem = entry.city.replace(/(특별시|광역시|특별자치시|시)$/, "");
    return (
      address.includes(entry.gu) &&
      (address.includes(entry.city) ||
        address.includes(cityStem) ||
        detected === entry.sido)
    );
  }
  if (address.includes(entry.city)) return true;
  // "경기도 광주 …"처럼 시를 뗀 표기는 시도 맥락이 있을 때만 인정한다.
  const stem = entry.city.replace(/(시|군)$/, "");
  return detected === entry.sido && stem.length >= 2 && address.includes(stem);
}

/** 주소에서 지역 항목을 찾는다. 긴 이름부터 봐서 부분 겹침을 피한다. */
export function entryFromAddress(address: string): RegionEntry | undefined {
  if (!address) return undefined;
  const detected = sidoFromAddress(address);
  const pool = detected ? entriesForSido(detected) : REGION_ENTRIES;
  const byName = [...pool]
    .sort((a, b) => b.name.length - a.name.length)
    .find((e) => address.includes(e.name));
  if (byName) return byName;
  // "성남시 분당구" / "부산광역시 해운대구" / "경기도 과천시" 형태
  return pool.find((e) => addressMatchesEntry(address, e));
}

export interface RegionPremise {
  /** calc Conditions.region 값 */
  region: "seoul" | "capital" | "other";
  /** 선택 지역이 규제/비규제로 갈리면 null(확정 불가) */
  regulated: boolean | null;
  /** 방공제(만원). 지역마다 다르거나 동 단위로 갈리면 null */
  bangGongjeMan: number | null;
  label: string;
  note: string;
}

/** 시도 → 계산 지역 구분. 인천은 수도권, 비수도권은 other. */
export function premiseRegionForSido(sido: Sido): RegionPremise["region"] {
  if (sido === "seoul") return "seoul";
  if (sido === "gyeonggi" || sido === "incheon") return "capital";
  return "other";
}

function premiseFromEntries(
  region: RegionPremise["region"],
  label: string,
  entries: RegionEntry[],
  wholeSido?: Sido,
): RegionPremise {
  const regulatedFlags = new Set(entries.map((e) => e.regulated));
  const regulated = regulatedFlags.size === 1 ? entries[0].regulated : null;
  const bangValues = new Set(entries.map((e) => e.bangGongjeMan));
  const bangGongjeMan = bangValues.size === 1 ? entries[0].bangGongjeMan : null;
  const bangNote = entries.find((e) => e.bangNote)?.bangNote;
  if (wholeSido === "seoul") {
    return {
      region, regulated, bangGongjeMan, label,
      note: fillFactPlaceholders("서울 전역 규제지역 · 방공제 {fact:bang-gongje.seoul}원"),
    };
  }
  if (wholeSido === "gyeonggi") {
    return {
      region, regulated, bangGongjeMan, label,
      note: "규제·비규제 섞임 — 시군구 선택 시 확정",
    };
  }
  if (wholeSido === "incheon") {
    return {
      region, regulated, bangGongjeMan, label,
      note: "비규제지역 · 방공제는 시군구마다 달라 선택 시 확정",
    };
  }
  const noteParts = [
    regulated === null
      ? "규제·비규제 지역 혼재"
      : regulated
        ? "규제지역"
        : "비규제지역",
    bangGongjeMan !== null
      ? `방공제 ${formatMan(bangGongjeMan)}` +
        (bangNote ? ` (${bangNote})` : "")
      : wholeSido
        ? "방공제는 시군구마다 달라 시군구 선택 시 확정"
        : bangNote ?? "방공제는 지역마다 달라 확인 필요",
  ];
  return { region, regulated, bangGongjeMan, label, note: noteParts.join(" · ") };
}

/**
 * 선택 지역 → 계산 전제. 전역/혼합 선택은 확정할 수 없는 항목을 null로
 * 돌려주고, 화면이 "지역을 좁히면 확정"으로 안내하게 한다.
 */
export function premiseForSelection(sido: Sido, districts: string[]): RegionPremise {
  const label = regionLabel(sido, districts);
  const region = premiseRegionForSido(sido);
  if (districts.length === 0) {
    return premiseFromEntries(region, label, entriesForSido(sido), sido);
  }
  const entries = districts
    .map((d) => entryByName(d))
    .filter((e): e is RegionEntry => Boolean(e));
  if (entries.length === 0) {
    return { region, regulated: null, bangGongjeMan: null, label, note: "지역 전제를 확정할 수 없습니다" };
  }
  return premiseFromEntries(region, label, entries);
}

/** 전제 출처·기준일 (코드 provenance용, 화면에는 표시하지 않는다). */
export const REGION_PREMISE_SOURCE =
  "국토교통부·금융위원회·주택임대차보호법 시행령 · 2026년 12월 15일 확인";
