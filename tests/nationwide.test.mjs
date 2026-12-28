/**
 * 전국 확장 테스트: 16개 시도 코드표·동명 구·전제(인천 capital/지방 other)·
 * 방공제 구간·칩 왕복 하위호환·백엔드 전국 조회·호출량 상한.
 * 코드표 출처: 행정안전부 행정표준코드관리시스템 시도별 시군구 목록
 * (code.go.kr, 2026-12-15 확보). 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  entriesForSido,
  entryByName,
  entryFromAddress,
  premiseForSelection,
  queryMonthsCap,
  REGION_ENTRIES,
  SIDO_CODE,
  SIDO_ORDER,
} from "../src/regions.ts";
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  parseListing,
  platformSearches,
  prefsFromChips,
} from "../src/find.ts";
import {
  bangGongjeManFor,
  conditionsForRegionSelection,
  ltvFor,
  priceLoanCapMan,
} from "../src/calc.ts";
import { regionFromConsultText } from "../src/find.ts";
import {
  ALL_LAWD_CODES,
  handleApiRequest,
  LEGACY_TO_CURRENT_CODES,
  resolveLawdCd,
} from "../functions/_lib/api.ts";

const BASE = { cashMan: 5000, incomeMan: 6000, existingDebtMan: 0 };

test("코드표: 16개 시도 256개 시군구, 이름·코드 중복 없음, 백엔드와 일치", () => {
  assert.equal(SIDO_ORDER.length, 16);
  assert.equal(REGION_ENTRIES.length, 256);
  assert.equal(new Set(REGION_ENTRIES.map((e) => e.code)).size, 256);
  assert.equal(new Set(REGION_ENTRIES.map((e) => e.name)).size, 256);
  const counts = Object.fromEntries(
    SIDO_ORDER.map((sido) => [sido, entriesForSido(sido).length]),
  );
  assert.deepEqual(counts, {
    seoul: 25, gyeonggi: 47, incheon: 11, busan: 16, daegu: 9,
    daejeon: 5, ulsan: 5, sejong: 1, jeonnamgwangju: 27, gangwon: 18,
    chungbuk: 14, chungnam: 16, jeonbuk: 15, gyeongbuk: 23,
    gyeongnam: 22, jeju: 2,
  });
  for (const e of REGION_ENTRIES) {
    assert.equal(ALL_LAWD_CODES[e.name], e.code, e.name);
    assert.ok(e.code.startsWith(SIDO_CODE[e.sido]), `${e.name} ${e.code}`);
  }
  assert.equal(Object.keys(ALL_LAWD_CODES).length, 256);
});

test("신설 구·통합 시도 코드와 폐지 코드 제외", () => {
  assert.equal(entryByName("화성 동탄구").code, "41597");
  assert.equal(entryByName("인천 제물포구").code, "28125");
  assert.equal(entryByName("인천 영종구").code, "28155");
  assert.equal(entryByName("인천 서해구").code, "28275");
  assert.equal(entryByName("인천 검단구").code, "28290");
  assert.equal(entryByName("광주 동구").code, "12210");
  assert.equal(entryByName("목포시").code, "12110");
  assert.equal(entryByName("세종시").code, "36110");
  // 폐지된 인천 중구/동구/서구, 청원군, 구 있는 시의 시 자체 코드는 없다.
  for (const code of ["28110", "28140", "28260", "43710", "41110", "41590"]) {
    assert.ok(!REGION_ENTRIES.some((e) => e.code === code), code);
  }
  // 신설 코드는 실거래 API가 직접 수용한다(2026-12-15 운영 실측:
  // 강원 51·전북 52·화성 4구·인천 신설 구·전남광주 12 전부 sggCd 일치,
  // 옛 코드 직접 조회는 0건). 폴백 조회는 두지 않고, 1:1 대응하는
  // 전남광주 옛 코드 입력만 현행 코드로 해소한다.
  assert.equal(LEGACY_TO_CURRENT_CODES["29110"], "12210");
  assert.equal(LEGACY_TO_CURRENT_CODES["46110"], "12110");
  assert.equal(LEGACY_TO_CURRENT_CODES["41590"], undefined);
  assert.equal(LEGACY_TO_CURRENT_CODES["42110"], undefined);
});

test("규제지역은 서울 전역+경기 15곳뿐, 인천·지방 비규제", () => {
  const regulated = REGION_ENTRIES.filter((e) => e.regulated);
  assert.equal(regulated.length, 40);
  assert.ok(regulated.every((e) => e.sido === "seoul" || e.sido === "gyeonggi"));
  assert.equal(entryByName("인천 연수구").regulated, false);
  assert.equal(entryByName("부산 해운대구").regulated, false);
});

test("방공제 전국 구간: 5,500/4,800/2,800/2,500과 null 지역", () => {
  const bang = (districtName) => bangGongjeManFor({ ...BASE, districtName });
  assert.equal(bang("관악구"), 5500);
  assert.equal(bang("인천 연수구"), 4800); // 과밀억제권역
  assert.equal(bang("인천 제물포구"), 4800);
  assert.equal(bang("세종시"), 4800);
  assert.equal(bang("강화군"), 2500);
  assert.equal(bang("옹진군"), 2500);
  assert.equal(bang("인천 서해구"), null); // 옛 서구 제외 동 혼재
  assert.equal(bang("인천 검단구"), null);
  assert.equal(bang("부산 해운대구"), 2800); // 광역시 구
  assert.equal(bang("기장군"), 2500); // 광역시 군 제외
  assert.equal(bang("대구 수성구"), 2800);
  assert.equal(bang("달성군"), 2500);
  assert.equal(bang("대전 유성구"), 2800);
  assert.equal(bang("울산 남구"), 2800);
  assert.equal(bang("울주군"), 2500);
  assert.equal(bang("광주 서구"), 2800); // 옛 광주 자치구, 고시 확인 필요 주석
  assert.match(entryByName("광주 서구").bangNote, /확인 필요/);
  assert.equal(bang("목포시"), 2500);
  assert.equal(bang("청주 상당구"), 2500);
  assert.equal(bang("제주시"), 2500);
  assert.equal(bang("남양주시"), null);
  // 전역 선택은 금액이 하나로 확정될 때만 값을 돌려준다.
  assert.equal(bang("대전 전역"), 2800);
  assert.equal(bang("강원 전역"), 2500);
  assert.equal(bang("부산 전역"), null);
  assert.equal(bang("인천 전역"), null);
  assert.equal(bang("전남광주 전역"), null);
});

test("전제: 인천 capital, 비수도권 other, 가격상한·LTV 분기", () => {
  assert.equal(premiseForSelection("incheon", ["인천 연수구"]).region, "capital");
  assert.equal(premiseForSelection("incheon", []).regulated, false);
  assert.equal(premiseForSelection("busan", ["부산 해운대구"]).region, "other");
  assert.equal(premiseForSelection("busan", []).regulated, false);
  assert.equal(premiseForSelection("busan", []).bangGongjeMan, null);
  assert.equal(premiseForSelection("daejeon", []).bangGongjeMan, 2800);

  const incheon = conditionsForRegionSelection(BASE, "incheon", ["인천 연수구"]);
  assert.equal(incheon.region, "capital");
  assert.equal(incheon.regulated, false);
  // 가격별 상한은 수도권 비규제(인천)에도 적용, 지방 비규제에는 없다.
  assert.equal(priceLoanCapMan(200000, false, "capital"), 40000);
  assert.equal(priceLoanCapMan(200000, false, "other"), Infinity);
  // 생애최초 LTV: 수도권·규제 70%, 지방 비규제 80%.
  assert.equal(ltvFor({ ...BASE, region: "capital", regulated: false, firstHome: true }), 0.7);
  assert.equal(ltvFor({ ...BASE, region: "other", regulated: false, firstHome: true }), 0.8);
  assert.equal(ltvFor({ ...BASE, region: "other", regulated: false, firstHome: false }), 0.7);
});

test("동명 구: 주소 맥락으로 가르고, 맥락 없는 중구는 서울 호환", () => {
  assert.equal(entryFromAddress("부산광역시 중구 중앙동").name, "부산 중구");
  assert.equal(entryFromAddress("서울특별시 중구 명동").name, "중구");
  assert.equal(entryFromAddress("중구 명동").name, "중구");
  assert.equal(entryFromAddress("대구광역시 동구 신천동").name, "대구 동구");
  assert.equal(entryFromAddress("광주광역시 서구 치평동").name, "광주 서구");
  assert.equal(entryFromAddress("경기도 광주시 오포읍").name, "광주시");
  assert.equal(entryFromAddress("경상남도 고성군 고성읍").name, "경남 고성군");
  assert.equal(entryFromAddress("강원특별자치도 고성군 토성면").name, "강원 고성군");
  assert.equal(entryFromAddress("전라남도 목포시 상동").name, "목포시");
  assert.equal(entryFromAddress("인천광역시 서해구 청라동").name, "인천 서해구");
  assert.equal(entryFromAddress("청주시 상당구 용암동").name, "청주 상당구");
});

test("칩 왕복: 타 시도 전역·시군구와 기존 서울/경기 칩 하위호환", () => {
  const busanAll = {
    sido: "busan", districts: [], budgetMinMan: 0, budgetMan: 70000, rooms: 3,
    walkMin: 10, avoids: ["언덕"], housingTypes: [],
  };
  assert.ok(chipsFromPrefs(busanAll).includes("지역 부산 전역"));
  assert.deepEqual(prefsFromChips(chipsFromPrefs(busanAll)), busanAll);

  const busanGu = { ...busanAll, districts: ["부산 중구", "부산 동구"] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(busanGu)), busanGu);

  const jeonnam = { ...busanAll, sido: "jeonnamgwangju", districts: ["광주 서구", "목포시"] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(jeonnam)), jeonnam);

  // 기존 저장 칩은 그대로 읽힌다.
  assert.equal(prefsFromChips(["지역 서울 전역", "7억 이하"]).sido, "seoul");
  assert.equal(prefsFromChips(["지역 경기 전역", "7억 이하"]).sido, "gyeonggi");
  assert.deepEqual(
    prefsFromChips(["지역 동작구·관악구", "7억 이하"]).districts,
    ["동작구", "관악구"],
  );
  assert.deepEqual(
    prefsFromChips(["지역 성남 분당구·수원 영통구", "7억 이하"]).districts,
    ["성남 분당구", "수원 영통구"],
  );
});

test("후보 필터·플랫폼 링크·붙여넣기 파서 전국 반영", () => {
  const prefs = {
    sido: "busan", districts: ["부산 해운대구"], budgetMinMan: 0, budgetMan: 0,
    rooms: 0, walkMin: 0, avoids: [], housingTypes: [],
  };
  assert.equal(
    candidateMatchesPrefs({ address: "부산광역시 해운대구 우동" }, prefs).matches,
    true,
  );
  assert.equal(
    candidateMatchesPrefs({ address: "서울특별시 관악구 봉천동" }, prefs).matches,
    false,
  );
  const busanAll = { ...prefs, districts: [] };
  assert.equal(
    candidateMatchesPrefs({ address: "부산광역시 기장군 기장읍" }, busanAll).matches,
    true,
  );
  assert.equal(
    candidateMatchesPrefs({ address: "대구광역시 수성구 범어동" }, busanAll).matches,
    false,
  );

  const naver = platformSearches(busanAll)[0];
  assert.equal(naver.label, "네이버 매물 검색 부산 전역");
  assert.match(decodeURIComponent(naver.href), /부산 아파트/);

  const parsed = parseListing(
    "부산광역시 해운대구 우동 해운대아파트 매매 9억 전용 84㎡ 방3",
  );
  assert.equal(parsed.district, "부산 해운대구");
  assert.match(parsed.address, /부산광역시 해운대구/);
  const gwangju = parseListing("광주광역시 서구 치평동 아파트 매매 5억 전용 84㎡");
  assert.equal(gwangju.district, "광주 서구");
});

test("상담 파서: 전국 시도명·시군구 인식, 광주 오인 없음", () => {
  const busan = regionFromConsultText("부산 해운대구에서 방 3개, 예산 7억 이하로 찾고 있어요");
  assert.equal(busan.sido, "busan");
  assert.deepEqual(busan.districts, ["부산 해운대구"]);

  const busanAll = regionFromConsultText("부산 전체 무관, 방 2개");
  assert.equal(busanAll.sido, "busan");
  assert.equal(busanAll.regionAny, true);

  const mokpo = regionFromConsultText("목포시에서 전세 말고 매매, 예산 3억 이하");
  assert.equal(mokpo.sido, "jeonnamgwangju");
  assert.deepEqual(mokpo.districts, ["목포시"]);

  const gwangjuMetro = regionFromConsultText("광주광역시 서구 아파트 찾습니다");
  assert.equal(gwangjuMetro.sido, "jeonnamgwangju");
  assert.deepEqual(gwangjuMetro.districts, ["광주 서구"]);

  const seoul = regionFromConsultText("마포구 방 3개 예산 7억 이하");
  assert.equal(seoul.sido, "seoul");
  assert.deepEqual(seoul.districts, ["마포구"]);
});

test("백엔드 resolveLawdCd: 전국 이름·행정주소·코드·동명", () => {
  assert.deepEqual(resolveLawdCd("부산 해운대구"), { lawdCd: "26350", district: "부산 해운대구" });
  assert.deepEqual(
    resolveLawdCd(undefined, "부산광역시 중구 중앙동"),
    { lawdCd: "26110", district: "부산 중구" },
  );
  assert.deepEqual(resolveLawdCd("중구"), { lawdCd: "11140", district: "중구" });
  assert.equal(resolveLawdCd("동구"), null); // 동명 구, 맥락 없음
  assert.deepEqual(resolveLawdCd("26350"), { lawdCd: "26350", district: "부산 해운대구" });
  assert.deepEqual(resolveLawdCd("36110"), { lawdCd: "36110", district: "세종시" });
  assert.deepEqual(resolveLawdCd("목포시"), { lawdCd: "12110", district: "목포시" });
  assert.deepEqual(resolveLawdCd("29140"), { lawdCd: "12240", district: "광주 서구" }); // 옛 광주 코드 → 현행 코드로 해소
  assert.equal(resolveLawdCd("41590"), null); // 옛 화성시, 구와 1:1 아님
  assert.equal(resolveLawdCd("42110"), null); // 옛 강원 코드, 폐지
  assert.equal(resolveLawdCd("고성"), null); // 경남·강원 동명
  assert.deepEqual(resolveLawdCd("경남 고성군"), { lawdCd: "48820", district: "경남 고성군" });
  assert.equal(resolveLawdCd("없는구"), null);
});

test("호출량 상한: 시군구·월 총량 약 50 이내로 개월 축소", () => {
  assert.equal(queryMonthsCap(3, 12), 12);
  assert.equal(queryMonthsCap(25, 12), 2); // 서울 전역
  assert.equal(queryMonthsCap(47, 12), 1); // 경기 전역
  assert.equal(queryMonthsCap(27, 12), 1); // 전남광주 전역
  assert.equal(queryMonthsCap(16, 12), 2); // 부산 전역
  assert.equal(queryMonthsCap(5, 12), 2);
  for (const sido of SIDO_ORDER) {
    const count = entriesForSido(sido).length;
    assert.ok(count * queryMonthsCap(count, 12) <= 50, sido);
  }
});

function apiRequest(path, body) {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("백엔드 전국 조회: discover/wolse 타 시도 전역, 잘못된 지역만 400", async () => {
  const discover = await handleApiRequest(
    apiRequest("/api/discover", { sido: "busan", districts: [], budgetMinMan: 0, budgetMan: 70000 }), {},
  );
  assert.equal(discover.status, 503); // 지역 해소 성공 → 키 없음
  const discoverNamed = await handleApiRequest(
    apiRequest("/api/discover", { districts: ["부산 해운대구"], budgetMinMan: 0, budgetMan: 70000 }), {},
  );
  assert.equal(discoverNamed.status, 503);
  const discoverBad = await handleApiRequest(
    apiRequest("/api/discover", { districts: ["없는구"] }), {},
  );
  assert.equal(discoverBad.status, 400);

  const wolse = await handleApiRequest(
    apiRequest("/api/wolse", { sido: "gyeonggi", districts: [] }), {},
  );
  assert.equal(wolse.status, 200);
  const wolseBody = await wolse.json();
  assert.equal(wolseBody.districtCount, 47);
  assert.equal(wolseBody.months, 1); // 47개 시군구 × 1개월로 축소

  const wolseBusan = await handleApiRequest(
    apiRequest("/api/wolse", { sido: "busan", districts: [], months: 6 }), {},
  );
  const wolseBusanBody = await wolseBusan.json();
  assert.equal(wolseBusanBody.districtCount, 16);
  assert.equal(wolseBusanBody.months, 2);
  assert.equal(wolseBusanBody.requestedMonths, 6);

  const wolseCity = await handleApiRequest(
    apiRequest("/api/wolse", { districts: ["과천시"] }), {},
  );
  assert.deepEqual((await wolseCity.json()).districts, ["과천시"]);
});

test("청약홈: 시도 매핑, 전남광주는 광주·전남 합쳐 조회", async () => {
  const busan = await handleApiRequest(
    apiRequest("/api/applyhome", { sido: "busan" }), {},
  );
  const busanBody = await busan.json();
  assert.equal(busanBody.areaName, "부산");
  assert.equal(busanBody.status, "key_not_set");

  // 청약홈은 통합 후에도 "광주"·"전남"을 분리 유지한다(2026-12-15 실측).
  // 키가 없으면 다른 시도와 같은 key_not_set이고, 지역 표시는 광주·전남이다.
  const jeonnam = await handleApiRequest(
    apiRequest("/api/applyhome", { sido: "jeonnamgwangju" }), {},
  );
  const jeonnamBody = await jeonnam.json();
  assert.equal(jeonnamBody.status, "key_not_set");
  assert.equal(jeonnamBody.areaName, "광주·전남");
  assert.deepEqual(jeonnamBody.notices, []);
});

test("청약홈 전남광주: 광주·전남 두 지역을 조회해 합치고 중복을 지운다", async () => {
  const day = (offset) =>
    new Date(Date.now() + offset * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)
      .replaceAll("-", "");
  const item = (no, name, area, address) => ({
    HOUSE_MANAGE_NO: no,
    PBLANC_NO: no,
    HOUSE_NM: name,
    SUBSCRPT_AREA_CODE_NM: area,
    HSSPLY_ADRES: address,
    RCRIT_PBLANC_DE: day(-1),
    SPSPLY_RCEPT_BGNDE: day(7),
    SPSPLY_RCEPT_ENDDE: day(9),
    TOT_SUPLY_HSHLDCO: "100",
  });
  const gwangju = item("2026000001", "광주예시", "광주", "전남광주통합특별시 북구 용두동 1");
  const jeonnam = item("2026000002", "광양예시", "전남", "전남광주통합특별시 광양시 중동 1");
  const original = globalThis.fetch;
  const queried = [];
  globalThis.fetch = async (url) => {
    const text = decodeURIComponent(String(url));
    if (text.includes("LttotPblancMdl")) {
      return Response.json({ data: [], totalCount: 0 });
    }
    const area = text.match(/SUBSCRPT_AREA_CODE_NM::EQ\]=([^&]+)/)?.[1];
    queried.push(area);
    // 광주 공고가 양쪽에 걸리는 경우까지 흉내 내 중복 제거를 검증한다.
    const data = area === "광주" ? [gwangju] : [jeonnam, gwangju];
    return Response.json({ data, totalCount: data.length });
  };
  try {
    const res = await handleApiRequest(
      apiRequest("/api/applyhome", { sido: "jeonnamgwangju" }),
      { MOLIT_SERVICE_KEY: "test-key" },
    );
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.areaName, "광주·전남");
    // 오퍼레이션 3개(APT·무순위·오피스텔)마다 광주·전남을 조회한다.
    assert.deepEqual([...new Set(queried)].sort(), ["광주", "전남"]);
    assert.equal(queried.length, 6);
    assert.deepEqual(
      body.notices.map((n) => `${n.name}:${n.areaName}`).sort(),
      ["광주예시:광주", "광양예시:전남"].sort(),
    );
  } finally {
    globalThis.fetch = original;
  }
});
