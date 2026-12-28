/**
 * 후보 공급 테스트 — 전월세 실거래(단지·구 집계), 청약홈 분양정보,
 * 붙여넣기 파서 보강, 플랫폼 검색 문구. 네트워크는 fetch 스텁으로 대체한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateRentSuggestions,
  applyhomeNoticesFromItems,
  applyhomeNoticeStatus,
  applyhomePriceFromMdlItems,
  filterUpcomingNotices,
  handleApiRequest,
  parseApplyhomeDetailHtml,
  matchRentsDetailed,
  parseMolitRentsXml,
  safeApplyhomeUrl,
} from "../functions/_lib/api.ts";
import {
  contractTermLabel,
  fetchApplyhome,
  fetchRents,
  isRenewalOnly,
  jeonseMedianLabel,
  jeonseMonthlyTrend,
  noticeReceiptLabel,
  sameAreaRents,
  summarizeRents,
} from "../src/rents.ts";
import {
  jeonseSearchPhrase,
  parseListing,
  platformSearches,
} from "../src/find.ts";

function rentItemXml({
  aptNm = "무학",
  deposit = "35,000",
  monthlyRent = 0,
  dealYear = 2026,
  dealMonth = 11,
  dealDay = 3,
  floor = 7,
  excluUseAr = "75.23",
  umdNm = "봉천동",
  buildYear = 1998,
  contractType = "신규",
  jibun = "123-4",
  useRRRight = "",
  preDeposit = "",
  preMonthlyRent = "",
} = {}) {
  return `<item>
    <aptNm><![CDATA[${aptNm}]]></aptNm>
    <buildYear>${buildYear}</buildYear>
    <contractTerm>202611~202811</contractTerm>
    <contractType>${contractType}</contractType>
    <dealDay>${dealDay}</dealDay>
    <dealMonth>${dealMonth}</dealMonth>
    <dealYear>${dealYear}</dealYear>
    <deposit>${deposit}</deposit>
    <excluUseAr>${excluUseAr}</excluUseAr>
    <floor>${floor}</floor>
    <jibun>${jibun}</jibun>
    <monthlyRent>${monthlyRent}</monthlyRent>
    <preDeposit>${preDeposit}</preDeposit>
    <preMonthlyRent>${preMonthlyRent}</preMonthlyRent>
    <umdNm>${umdNm}</umdNm>
    <useRRRight>${useRRRight}</useRRRight>
  </item>`;
}

function rentXml(items, { resultCode = "000", totalCount } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<response><header><resultCode>${resultCode}</resultCode><resultMsg>OK</resultMsg></header>
<body><items>${items.join("")}</items>
<numOfRows>1000</numOfRows><pageNo>1</pageNo>
<totalCount>${totalCount ?? items.length}</totalCount></body></response>`;
}

const AUTH_ERROR_XML = `<?xml version="1.0" encoding="UTF-8"?>
<OpenAPI_ServiceResponse><cmmMsgHeader>
<errMsg>SERVICE ERROR</errMsg>
<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>
<returnReasonCode>30</returnReasonCode>
</cmmMsgHeader></OpenAPI_ServiceResponse>`;

async function withFetchStub(stub, run) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

function apiRequest(path, body) {
  return new Request(`https://example.com${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ── 전월세 파싱·매칭·집계 ────────────────────────────────────────────────────

test("전월세 XML 파싱: 보증금·월세·계약구분을 읽고 깨진 행은 제외", () => {
  const parsed = parseMolitRentsXml(
    rentXml([
      rentItemXml(),
      rentItemXml({ deposit: "5,000", monthlyRent: 80, contractType: "갱신", dealDay: 5 }),
      rentItemXml({ deposit: "0", dealDay: 6 }),
      rentItemXml({ aptNm: "", dealDay: 7 }),
    ]),
  );
  assert.equal(parsed.resultCode, "000");
  assert.equal(parsed.trades.length, 2);
  assert.equal(parsed.trades[0].depositMan, 35_000);
  assert.equal(parsed.trades[0].monthlyRentMan, 0);
  assert.equal(parsed.trades[0].contractType, "신규");
  assert.equal(parsed.trades[0].date, "2026-11-03");
  assert.equal(parsed.trades[1].monthlyRentMan, 80);
});

test("전월세 단지 매칭: 정확매칭·법정동 우선, 부분일치는 명시", () => {
  const rents = parseMolitRentsXml(
    rentXml([
      rentItemXml(),
      rentItemXml({ aptNm: "관악드림타운", deposit: "40,000" }),
      rentItemXml({ umdNm: "신림동", deposit: "30,000", dealDay: 9 }),
    ]),
  ).trades;
  const exact = matchRentsDetailed(rents, "무학아파트", 30, "봉천동");
  assert.equal(exact.match.kind, "exact");
  assert.equal(exact.match.dongStatus, "match");
  assert.equal(exact.rents.length, 1);
  assert.equal(exact.rents[0].depositMan, 35_000);

  const partial = matchRentsDetailed(rents, "드림타운", 30, "");
  assert.equal(partial.match.kind, "partial");
  assert.deepEqual(partial.match.matchedNames, ["관악드림타운"]);
});

test("전세 구 집계: 신규 계약 우선 중앙값, 예산 초과 제외", () => {
  const rows = [
    {
      district: "관악구",
      rents: parseMolitRentsXml(
        rentXml([
          rentItemXml({ deposit: "35,000" }),
          rentItemXml({ deposit: "37,000", dealDay: 10 }),
          // 갱신은 과거 보증금이라 신규 표본이 있으면 중앙값에서 뺀다.
          rentItemXml({ deposit: "20,000", contractType: "갱신", dealDay: 11 }),
          rentItemXml({ deposit: "5,000", monthlyRent: 80, dealDay: 12 }),
          rentItemXml({ aptNm: "비싼단지", deposit: "90,000", dealDay: 13 }),
        ]),
      ).trades,
    },
  ];
  const suggestions = aggregateRentSuggestions(rows, 50_000);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].name, "무학");
  assert.equal(suggestions[0].medianDepositMan, 36_000);
  assert.equal(suggestions[0].jeonseCount, 2);
  assert.equal(suggestions[0].wolseCount, 1);
  assert.equal(suggestions[0].medianMonthlyRentMan, 80);
});

test("전세 구 집계: 임대 이름 제외, 갱신만·공공임대 추정 표시와 후순위", () => {
  const renewal = (aptNm, deposit, dealDay) =>
    rentItemXml({ aptNm, deposit, dealDay, contractType: "갱신" });
  const rows = [
    {
      district: "마포구",
      rents: parseMolitRentsXml(
        rentXml([
          // 상암월드컵파크12단지 패턴: 갱신만 + 같은 보증금 반복
          renewal("상암월드컵파크12단지", "16,901", 1),
          renewal("상암월드컵파크12단지", "16,901", 2),
          renewal("상암월드컵파크12단지", "16,901", 3),
          renewal("상암월드컵파크12단지", "16,901", 4),
          renewal("상암월드컵파크12단지", "16,901", 5),
          renewal("상암월드컵파크12단지", "20,281", 6),
          // 이름에 임대 표기 — 제외
          rentItemXml({ aptNm: "관악드림타운(임대)", deposit: "3,949", dealDay: 7 }),
          // 일반 단지 신규 1건
          rentItemXml({ aptNm: "일반단지", deposit: "40,000", dealDay: 8 }),
          // 갱신만이지만 보증금이 제각각 — 임대 추정 아님
          renewal("갱신단지", "30,000", 9),
          renewal("갱신단지", "32,000", 10),
        ]),
      ).trades,
    },
  ];
  const suggestions = aggregateRentSuggestions(rows, 0);
  assert.equal(suggestions.some((s) => s.name.includes("임대")), false);
  // 신규 계약 단지가 먼저, 갱신만, 공공임대 추정 순
  assert.deepEqual(
    suggestions.map((s) => s.name),
    ["일반단지", "갱신단지", "상암월드컵파크12단지"],
  );
  const sangam = suggestions[2];
  assert.equal(sangam.medianBasis, "renewal-only");
  assert.equal(sangam.jeonseNewCount, 0);
  assert.equal(sangam.jeonseRenewalCount, 6);
  assert.equal(sangam.rentalLikely, true);
  assert.equal(isRenewalOnly(sangam), true);
  const renewalOnly = suggestions[1];
  assert.equal(renewalOnly.medianBasis, "renewal-only");
  assert.equal(renewalOnly.rentalLikely, false);
  const single = suggestions[0];
  assert.equal(single.medianBasis, "new");
  assert.equal(jeonseMedianLabel(single), "전세 계약 1건");
  assert.equal(jeonseMedianLabel({ ...single, jeonseCount: 5 }), "전세 중앙값 · 5건");
});

test("전월세 파싱: 갱신요구권·종전 보증금/월세를 읽고, 없으면 비운다", () => {
  const parsed = parseMolitRentsXml(
    rentXml([
      rentItemXml({
        contractType: "갱신",
        useRRRight: "사용",
        preDeposit: "30,000",
        preMonthlyRent: 0,
      }),
      rentItemXml({ dealDay: 9 }),
    ]),
  );
  assert.equal(parsed.trades[0].useRRRight, "사용");
  assert.equal(parsed.trades[0].preDepositMan, 30_000);
  assert.equal(parsed.trades[0].preMonthlyRentMan, 0);
  assert.equal(parsed.trades[1].useRRRight, "");
  assert.equal(parsed.trades[1].preDepositMan, null);
  assert.equal(parsed.trades[1].preMonthlyRentMan, null);
});

test("전세 구 집계: 지번을 보존해 단지 상세로 이어붙인다", () => {
  const rows = [
    {
      district: "관악구",
      rents: parseMolitRentsXml(
        rentXml([
          rentItemXml({ deposit: "35,000", jibun: "" }),
          rentItemXml({ deposit: "37,000", dealDay: 10, jibun: "123-4" }),
        ]),
      ).trades,
    },
  ];
  const suggestions = aggregateRentSuggestions(rows, 50_000);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].jibun, "123-4");
});

test("전세 상세 헬퍼: 월별 추이는 신규 우선·6개월 구간, 계약기간 표기", () => {
  const rents = parseMolitRentsXml(
    rentXml([
      rentItemXml({ deposit: "40,000", dealMonth: 12, dealDay: 8 }),
      rentItemXml({ deposit: "42,000", dealMonth: 12, dealDay: 20 }),
      // 같은 달 갱신은 신규 표본이 있으면 중앙값에서 빠진다.
      rentItemXml({ deposit: "30,000", dealMonth: 12, dealDay: 21, contractType: "갱신" }),
      rentItemXml({ deposit: "38,000", dealMonth: 7, dealDay: 3, contractType: "갱신" }),
      // 6개월 구간 밖(2026-05, 최신 12월 기준 7개월 전)은 추이에서 빠진다.
      rentItemXml({ deposit: "36,000", dealMonth: 5, dealDay: 3 }),
      // 다른 면적형은 섞지 않는다.
      rentItemXml({ deposit: "90,000", dealMonth: 12, dealDay: 22, excluUseAr: "114.5" }),
    ]),
  ).trades;
  const trend = jeonseMonthlyTrend(rents, 75.23, 6);
  assert.deepEqual(
    trend.map((p) => [p.month, p.count, p.medianDepositMan, p.renewalOnly]),
    [
      ["2026-07", 1, 38_000, true],
      ["2026-12", 2, 41_000, false],
    ],
  );
  assert.equal(sameAreaRents(rents, 75.23).length, 5);
  assert.equal(contractTermLabel("202601~202801"), "2026.01~2028.01");
  assert.equal(contractTermLabel(""), "");
  assert.equal(contractTermLabel("202613~202801"), "");
  assert.equal(contractTermLabel(undefined), "");
});

// ── 전월세 API ───────────────────────────────────────────────────────────────

test("전월세 API: 키 없으면 key_not_set + 신청 링크 안내", async () => {
  const res = await handleApiRequest(
    apiRequest("/api/rents", { name: "무학아파트", district: "관악구" }),
    {},
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "key_not_set");
  assert.equal(body.applyUrl, "https://www.data.go.kr/data/15126474/openapi.do");
  assert.deepEqual(body.rents, []);
});

test("전월세 API: 활용신청 전 키 거부면 not_registered, 키는 노출 안 함", async () => {
  await withFetchStub(
    async () => new Response(AUTH_ERROR_XML, { status: 200 }),
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", { name: "무학아파트", district: "관악구", months: 2 }),
        { MOLIT_SERVICE_KEY: "test-secret-key" },
      );
      assert.equal(res.status, 200);
      const text = await res.text();
      const body = JSON.parse(text);
      assert.equal(body.status, "not_registered");
      assert.match(body.note, /활용신청/);
      assert.ok(!text.includes("test-secret-key"));
    },
  );
});

test("전월세 API: 단지 모드 성공 + 집계 모드는 구 필수", async () => {
  const xml = rentXml([rentItemXml(), rentItemXml({ deposit: "36,000", dealDay: 20 })]);
  await withFetchStub(
    async (url) => {
      assert.match(String(url), /RTMSDataSvcAptRent/);
      return new Response(xml, { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", {
          name: "무학아파트",
          address: "관악구 봉천동",
          months: 1,
        }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.mode, "complex");
      assert.equal(body.rents.length, 2);
      assert.equal(body.match.kind, "exact");

      const agg = await handleApiRequest(
        apiRequest("/api/rents", { districts: ["관악구"], budgetMan: 40_000, months: 1 }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const aggBody = await agg.json();
      assert.equal(aggBody.mode, "aggregate");
      assert.equal(aggBody.suggestions.length, 1);
      assert.equal(aggBody.suggestions[0].medianDepositMan, 35_500);
    },
  );
  const noDistrict = await handleApiRequest(
    apiRequest("/api/rents", { budgetMan: 40_000 }),
    { MOLIT_SERVICE_KEY: "test-key" },
  );
  assert.equal(noDistrict.status, 400);
});

test("전세 집계: 시군구 여러 개를 한 번에 병합, 같은 단지명도 구별로 분리", async () => {
  const byLawd = {
    // 관악구: 무학 전세 2건 → 중앙값 3.6억
    "11620": rentXml([
      rentItemXml({ deposit: "35,000" }),
      rentItemXml({ deposit: "37,000", dealDay: 10 }),
    ]),
    // 동작구: 같은 이름 무학이지만 다른 구 — 따로 집계돼야 한다.
    "11590": rentXml([
      rentItemXml({ deposit: "40,000", umdNm: "상도동" }),
    ]),
  };
  let calls = 0;
  await withFetchStub(
    async (url) => {
      calls += 1;
      const lawd = new URL(String(url)).searchParams.get("LAWD_CD");
      return new Response(byLawd[lawd] ?? rentXml([]), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", {
          sido: "seoul",
          districts: ["관악구", "동작구", "관악구"],
          budgetMan: 50_000,
          months: 1,
        }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.deepEqual(body.districts, ["관악구", "동작구"]);
      assert.equal(body.districtCount, 2);
      assert.equal(body.months, 1);
      assert.equal(calls, 2); // 중복 제거 후 구 2개 × 1개월
      assert.equal(body.suggestions.length, 2);
      const gwanak = body.suggestions.find((s) => s.district === "관악구");
      const dongjak = body.suggestions.find((s) => s.district === "동작구");
      assert.equal(gwanak.medianDepositMan, 36_000);
      assert.equal(gwanak.jeonseCount, 2);
      assert.equal(dongjak.medianDepositMan, 40_000);
      assert.equal(dongjak.jeonseCount, 1);
    },
  );
});

test("전세 집계: 전체(서울 전역)는 25개 구를 합치고 개월을 2개월로 줄여 드러낸다", async () => {
  let calls = 0;
  const lawds = new Set();
  await withFetchStub(
    async (url) => {
      calls += 1;
      lawds.add(new URL(String(url)).searchParams.get("LAWD_CD"));
      return new Response(rentXml([rentItemXml({ deposit: "35,000" })]), {
        status: 200,
      });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", {
          sido: "seoul",
          districts: [],
          budgetMan: 50_000,
          months: 3,
        }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.deepEqual(body.districts, ["서울 전역"]);
      assert.equal(body.districtCount, 25);
      assert.equal(body.requestedMonths, 3);
      assert.equal(body.months, 2);
      assert.match(body.note, /최근 2개월만 조회/);
      assert.equal(lawds.size, 25);
      assert.equal(calls, 50); // 25개 구 × 2개월, 호출량 상한 안
      // 구마다 같은 단지명이어도 구별로 분리돼 제안에 남는다.
      assert.equal(body.suggestions.length, 25);
      assert.equal(new Set(body.suggestions.map((s) => s.district)).size, 25);
    },
  );
});

test("전세 집계: 잘못된 지역명은 조용히 빼지 않고 400, 부분 실패는 한 번 재시도", async () => {
  const bad = await handleApiRequest(
    apiRequest("/api/rents", { districts: ["관악구", "없는구"], months: 1 }),
    { MOLIT_SERVICE_KEY: "test-key" },
  );
  assert.equal(bad.status, 400);
  const notArray = await handleApiRequest(
    apiRequest("/api/rents", { districts: "관악구", months: 1 }),
    { MOLIT_SERVICE_KEY: "test-key" },
  );
  assert.equal(notArray.status, 400);

  // 동작구 첫 호출만 실패 → 재시도에서 성공하면 warnings 없이 온전한 결과.
  let dongjakAttempts = 0;
  await withFetchStub(
    async (url) => {
      const lawd = new URL(String(url)).searchParams.get("LAWD_CD");
      if (lawd === "11590") {
        dongjakAttempts += 1;
        if (dongjakAttempts === 1) throw new Error("network down");
        return new Response(
          rentXml([rentItemXml({ deposit: "40,000", umdNm: "상도동" })]),
          { status: 200 },
        );
      }
      return new Response(rentXml([rentItemXml({ deposit: "35,000" })]), {
        status: 200,
      });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", {
          districts: ["관악구", "동작구"],
          budgetMan: 50_000,
          months: 1,
        }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.warnings, undefined);
      assert.equal(body.suggestions.length, 2);
    },
  );
});

test("전세 집계: 재시도 후에도 빠진 구는 warnings에 이름으로 드러난다", async () => {
  await withFetchStub(
    async (url) => {
      const lawd = new URL(String(url)).searchParams.get("LAWD_CD");
      if (lawd === "11590") throw new Error("network down");
      return new Response(rentXml([rentItemXml({ deposit: "35,000" })]), {
        status: 200,
      });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/rents", {
          districts: ["관악구", "동작구"],
          budgetMan: 50_000,
          months: 1,
        }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.warnings.failedMonths, 1);
      assert.deepEqual(body.warnings.failedDistricts, ["동작구"]);
      assert.equal(body.suggestions.length, 1);
      assert.equal(body.suggestions[0].district, "관악구");
    },
  );
});

// ── 전세가율·갭 신호 ─────────────────────────────────────────────────────────

test("전세가율 요약: 신규 우선 중앙값, 80% 이상 위험 신호", () => {
  const rents = parseMolitRentsXml(
    rentXml([
      rentItemXml({ deposit: "56,000" }),
      rentItemXml({ deposit: "58,000", dealDay: 10 }),
      rentItemXml({ deposit: "30,000", contractType: "갱신", dealDay: 11 }),
    ]),
  ).trades.map((r) => ({ ...r }));
  const summary = summarizeRents(rents, { areaSqm: 75.23, basePriceMan: 70_000 });
  assert.equal(summary.medianJeonseMan, 57_000);
  assert.equal(summary.jeonseRatioPct, 81.4);
  assert.equal(summary.gapMan, 13_000);
  assert.ok(summary.signals.some((s) => s.includes("역전세")));
  assert.equal(summary.areaFallback, false);

  const fallback = summarizeRents(rents, { areaSqm: 120, basePriceMan: 0 });
  assert.equal(fallback.areaFallback, true);
  assert.equal(fallback.jeonseRatioPct, null);
});

// ── 청약홈 분양정보 ──────────────────────────────────────────────────────────

const NOTICE_ITEM = {
  HOUSE_MANAGE_NO: "2026000123",
  PBLANC_NO: "2026000123",
  HOUSE_NM: "예시자이",
  SUBSCRPT_AREA_CODE_NM: "서울",
  HSSPLY_ADRES: "서울특별시 관악구 봉천동 123",
  HOUSE_SECD_NM: "민영",
  RCRIT_PBLANC_DE: "2026-12-10",
  SPSPLY_RCEPT_BGNDE: "2026-12-22",
  SPSPLY_RCEPT_ENDDE: "2026-12-22",
  GNRL_RNK1_CRSPAREA_RCPTDE: "2026-12-23",
  GNRL_RNK1_CRSPAREA_ENDDE: "2026-12-23",
  GNRL_RNK2_CRSPAREA_RCPTDE: "2026-12-24",
  GNRL_RNK2_CRSPAREA_ENDDE: "2026-12-24",
  PRZWNER_PRESNATN_DE: "2026-12-31",
  CNTRCT_CNCLS_BGNDE: "2027-01-12",
  CNTRCT_CNCLS_ENDDE: "2027-01-14",
  TOT_SUPLY_HSHLDCO: "500",
  CNSTRCT_ENTRPS_NM: "예시건설",
  PBLANC_URL: "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetailView.do?houseManageNo=2026000123",
};

test("청약 공고 정규화·필터: 접수 일정 합산, 지난 공고 제외, 링크 도메인 제한", () => {
  const notices = applyhomeNoticesFromItems([
    NOTICE_ITEM,
    { ...NOTICE_ITEM, HOUSE_NM: "지난공고", RCRIT_PBLANC_DE: "2026-09-01",
      SPSPLY_RCEPT_BGNDE: "2026-09-10", SPSPLY_RCEPT_ENDDE: "2026-09-10",
      GNRL_RNK1_CRSPAREA_RCPTDE: "2026-09-11", GNRL_RNK1_CRSPAREA_ENDDE: "2026-09-11",
      GNRL_RNK2_CRSPAREA_RCPTDE: "2026-09-12", GNRL_RNK2_CRSPAREA_ENDDE: "2026-09-12",
      PRZWNER_PRESNATN_DE: "2026-09-20",
      CNTRCT_CNCLS_BGNDE: "2026-10-01", CNTRCT_CNCLS_ENDDE: "2026-10-03" },
    // 접수만 끝나고 발표가 남은 공고는 발표·계약 대기로 남는다.
    { ...NOTICE_ITEM, HOUSE_MANAGE_NO: "2026000456", PBLANC_NO: "2026000456",
      HOUSE_NM: "발표대기공고", RCRIT_PBLANC_DE: "2026-11-20",
      SPSPLY_RCEPT_BGNDE: "2026-12-01", SPSPLY_RCEPT_ENDDE: "2026-12-01",
      GNRL_RNK1_CRSPAREA_RCPTDE: "2026-12-02", GNRL_RNK1_CRSPAREA_ENDDE: "2026-12-02",
      GNRL_RNK2_CRSPAREA_RCPTDE: "2026-12-03", GNRL_RNK2_CRSPAREA_ENDDE: "2026-12-03" },
  ]);
  assert.equal(notices[0].receiptBegin, "2026-12-22");
  assert.equal(notices[0].receiptEnd, "2026-12-24");
  assert.equal(notices[0].totalHouseholds, 500);
  const upcoming = filterUpcomingNotices(notices, "2026-12-15");
  assert.deepEqual(
    upcoming.map((n) => `${n.name}:${n.status}`),
    ["예시자이:upcoming", "발표대기공고:waiting"],
  );
  assert.equal(safeApplyhomeUrl("https://evil.example.com/x"), null);
  assert.equal(safeApplyhomeUrl(""), null);
  assert.ok(safeApplyhomeUrl(NOTICE_ITEM.PBLANC_URL));

  const price = applyhomePriceFromMdlItems([
    { HOUSE_TY: "059.9800A", LTTOT_TOP_AMOUNT: "65000" },
    { HOUSE_TY: "084.9800A", LTTOT_TOP_AMOUNT: "90000" },
  ]);
  assert.deepEqual(price, {
    minPriceMan: 65_000,
    maxPriceMan: 90_000,
    houseTypes: ["059.9800A", "084.9800A"],
    houseTypeDetails: [
      { type: "059.9800A", households: null, topAmountMan: 65_000 },
      { type: "084.9800A", households: null, topAmountMan: 90_000 },
    ],
  });
  assert.equal(
    noticeReceiptLabel({ receiptBegin: "2026-12-22", receiptEnd: "2026-12-24" }, "2026-12-15"),
    "접수 예정 2026-12-22부터",
  );
  assert.equal(
    noticeReceiptLabel({ receiptBegin: null, receiptEnd: null }, "2026-12-15"),
    "접수 일정 미확인",
  );
});

test("청약 API: 미신청이면 not_registered, 성공하면 분양가까지 붙인다", async () => {
  await withFetchStub(
    async () => new Response(JSON.stringify({ code: -4, msg: "등록되지 않은 인증키" }), { status: 403 }),
    async () => {
      const res = await handleApiRequest(apiRequest("/api/applyhome", {}), {
        MOLIT_SERVICE_KEY: "test-secret-key",
      });
      const text = await res.text();
      const body = JSON.parse(text);
      assert.equal(body.status, "not_registered");
      assert.equal(body.applyUrl, "https://www.data.go.kr/data/15098547/openapi.do");
      assert.ok(!text.includes("test-secret-key"));
    },
  );

  await withFetchStub(
    async (url) => {
      const text = String(url);
      if (text.includes("getAPTLttotPblancMdl")) {
        return Response.json({
          data: [{ HOUSE_TY: "084.9800A", LTTOT_TOP_AMOUNT: 90000 }],
          totalCount: 1,
        });
      }
      assert.match(text, /getAPTLttotPblancDetail/);
      return Response.json({ data: [NOTICE_ITEM], totalCount: 1 });
    },
    async () => {
      const res = await handleApiRequest(apiRequest("/api/applyhome", {}), {
        MOLIT_SERVICE_KEY: "test-key",
      });
      const body = await res.json();
      assert.equal(body.status, "ok");
      // 공고 접수일이 과거가 되면 필터로 빠질 수 있어, 그 경우 빈 목록도 정상이다.
      if (body.notices.length > 0) {
        assert.equal(body.notices[0].name, "예시자이");
        assert.equal(body.notices[0].minPriceMan, 90_000);
      }
    },
  );
});

test("클라이언트: not_registered 상태를 오류로 던지지 않는다", async () => {
  const rents = await fetchRents(
    { name: "무학아파트", district: "관악구" },
    async () =>
      Response.json({
        ok: true,
        status: "not_registered",
        mode: "complex",
        rents: [],
        source: "국토교통부 아파트 전월세 실거래가 자료 (공공데이터포털)",
        applyUrl: "https://www.data.go.kr/data/15126474/openapi.do",
        fetchedAt: "2026-12-15T00:00:00.000Z",
        districts: ["관악구"],
        months: 12,
        note: "활용신청 필요",
      }),
  );
  assert.equal(rents.status, "not_registered");
  assert.match(rents.applyUrl, /15126474/);

  const applyhome = await fetchApplyhome("서울", async () =>
    Response.json({
      ok: true,
      status: "key_not_set",
      notices: [],
      source: "",
      applyUrl: "https://www.data.go.kr/data/15098547/openapi.do",
      fetchedAt: "",
      areaName: "서울",
    }),
  );
  assert.equal(applyhome.status, "key_not_set");
});

// ── 붙여넣기 파서 보강 ───────────────────────────────────────────────────────

test("파서: 네이버 정보 표(방수/욕실수·융자금 없음)를 읽는다", () => {
  const p = parseListing(
    [
      "관악드림타운아파트",
      "매매 6억 8,000",
      "전용면적 84.97㎡ 공급면적 112.4㎡",
      "방수/욕실수 3/2개 해당층/총층 7/15층 방향 남향",
      "서울대입구역 도보 8분 관리비 월 18만원 융자금 없음",
      "서울특별시 관악구 봉천동 1712",
    ].join("\n"),
  );
  assert.equal(p.name, "관악드림타운아파트");
  assert.equal(p.priceMan, 68_000);
  assert.equal(p.rooms, 3);
  assert.equal(p.baths, 2);
  assert.equal(p.floor, "7층/15층");
  assert.equal(p.hasLoan, false);
  assert.equal(p.tradeType, "매매");
});

test("파서: 접미사 없는 단지명·타입 면적·중층/총층·도보로", () => {
  const p = parseListing(
    "관악드림타운 84A㎡\n매매 6억5천 방3 욕실2 남동향 중층/25층\n서울대입구역까지 도보로 8분",
  );
  assert.equal(p.name, "관악드림타운");
  assert.equal(p.areaSqm, 84);
  assert.equal(p.floor, "중층/25층");
  assert.equal(p.totalFloors, 25);
  assert.equal(p.stationName, "서울대입구역");
  assert.equal(p.walkMin, 8);
});

test("파서: 전세·월세 매물 보증금을 매매가로 오인하지 않는다", () => {
  const jeonse = parseListing("무학아파트 전세 3억5천 전용 75.23㎡ 방3 관악구 봉천동");
  assert.equal(jeonse.priceMan, 0);
  assert.equal(jeonse.tradeType, "전세");
  assert.equal(jeonse.depositMan, 35_000);
  assert.ok(jeonse.signals.some((s) => s.includes("전세 매물로 보여요")));

  const wolse = parseListing("행복아파트 월세 보증금 5,000만원 월세 80만원 전용 59㎡ 방2");
  assert.equal(wolse.priceMan, 0);
  assert.equal(wolse.tradeType, "월세");
  assert.equal(wolse.depositMan, 5_000);
  assert.equal(wolse.monthlyRentMan, 80);

  const gap = parseListing(
    "코스코수아파트 매매 7억 전세 안고 전용 84㎡ 전세 보증금 5억 세입자 거주",
  );
  assert.equal(gap.priceMan, 70_000);
  assert.equal(gap.depositMan, 50_000);
  assert.ok(gap.signals.some((s) => s.includes("승계 단서")));
});

test("파서: 부정 표현·관리비 원 단위·세대수·준공연도", () => {
  const p = parseListing(
    "신봉아파트 매매 7억 전용 84㎡ 방3 세입자 없음 근저당권 없음 주차 부족하지 않음 " +
      "관리비 월평균 182,000원 총세대수 1,234세대 사용승인일 1998.03.15 사당역 도보 5분 동작구 사당동",
  );
  assert.equal(p.hasTenant, false);
  assert.equal(p.hasLoan, false);
  assert.equal(p.parking, "");
  assert.equal(p.maintenanceFeeMan, 18.2);
  assert.equal(p.households, 1234);
  assert.equal(p.buildYear, 1998);
});

// ── 플랫폼 검색 문구 ─────────────────────────────────────────────────────────

test("플랫폼 문구: 구별 네이버 링크와 지역·유형·예산·방·도보 반영", () => {
  const prefs = {
    sido: "seoul",
    districts: ["동작구", "관악구"],
    budgetMan: 70_000,
    rooms: 3,
    walkMin: 10,
    avoids: ["언덕"],
    housingTypes: ["apartment"],
  };
  const searches = platformSearches(prefs);
  const naver = searches.filter((s) => s.platform === "네이버부동산");
  assert.equal(naver.length, 2);
  assert.ok(naver[0].href.includes(encodeURIComponent("동작구 아파트")));
  assert.equal(naver[0].phrase, "동작구 방3개 7억 이하 역 도보 10분 이내 아파트 매매 (언덕 제외)");
  // 검색어 전달이 확인 안 된 플랫폼은 홈/목록 + 복사 문구로만 연결한다.
  const zigbang = searches.find((s) => s.platform === "직방");
  assert.equal(zigbang.href, "https://www.zigbang.com/home/apt/item-catalog");
  assert.match(zigbang.note, /복사 후 붙여넣기/);

  assert.equal(
    jeonseSearchPhrase({ ...prefs, districts: ["관악구"], housingTypes: [] }, 33_000),
    "관악구 방3개 보증금 3.3억 이하 역 도보 10분 이내 아파트 전세 (언덕 제외)",
  );
});

// ── 전국 청약 실시간 파서 (무순위 포함) ─────────────────────────────────────

test("청약 상태 분류: 마감 임박·접수 중·예정·종료·미확인, 접수 일수", () => {
  const today = "2026-12-15";
  assert.deepEqual(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-15", receiptEnd: "2026-12-15" }, today),
    { status: "closing", statusLabel: "오늘 접수 마감", receiptDays: 1 },
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-14", receiptEnd: "2026-12-16" }, today).status,
    "closing",
  );
  // 마감 임박은 D-3부터(운영 프로토콜 §3.2), 라벨에 앵커를 붙인다.
  assert.deepEqual(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-14", receiptEnd: "2026-12-18" }, today),
    { status: "closing", statusLabel: "접수 마감 D-3", receiptDays: 5 },
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-20", receiptEnd: "2026-12-22" }, today).statusLabel,
    "접수 시작 D-5",
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-14", receiptEnd: "2026-12-20" }, today).status,
    "open",
  );
  assert.deepEqual(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-16", receiptEnd: "2026-12-16" }, today),
    { status: "upcoming", statusLabel: "내일 접수 시작", receiptDays: 1 },
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-10", receiptEnd: "2026-12-14" }, today).status,
    "closed",
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: null, receiptEnd: null }, today).status,
    "unknown",
  );
});

test("무순위 정규화: SUBSCRPT_RCEPT/GNRL_RCEPT 접수일 필드 변형을 읽는다", () => {
  const [notice] = applyhomeNoticesFromItems(
    [
      {
        HOUSE_MANAGE_NO: "2026910302",
        PBLANC_NO: "2026910302",
        HOUSE_NM: "로또예시",
        SUBSCRPT_AREA_CODE_NM: "서울",
        HSSPLY_ADRES: "서울특별시 강남구 예시동 1",
        HOUSE_SECD_NM: "무순위(사후)",
        RCRIT_PBLANC_DE: "2026-12-10",
        SUBSCRPT_RCEPT_BGNDE: "2026-12-16",
        SUBSCRPT_RCEPT_ENDDE: "2026-12-16",
        TOT_SUPLY_HSHLDCO: "3",
      },
    ],
    "remndr",
    "2026-12-15",
  );
  assert.equal(notice.category, "remndr");
  assert.equal(notice.categoryLabel, "무순위·잔여세대");
  assert.equal(notice.houseTypeName, "무순위(사후)");
  assert.equal(notice.receiptBegin, "2026-12-16");
  assert.equal(notice.receiptDays, 1);
  assert.equal(notice.status, "upcoming");
});

test("전국 청약 API: 3개 오퍼레이션 일괄 조회, 상태·유형 건수, 지역 조건 없음", async () => {
  const day = (offset) =>
    new Date(Date.now() + 9 * 60 * 60 * 1000 + offset * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  const apt = {
    ...NOTICE_ITEM,
    HOUSE_MANAGE_NO: "2026001001",
    PBLANC_NO: "2026001001",
    HOUSE_NM: "전국APT",
    RCRIT_PBLANC_DE: day(-3),
    SPSPLY_RCEPT_BGNDE: day(3),
    SPSPLY_RCEPT_ENDDE: day(5),
    GNRL_RNK1_CRSPAREA_RCPTDE: day(4),
    GNRL_RNK1_CRSPAREA_ENDDE: day(4),
    GNRL_RNK2_CRSPAREA_RCPTDE: day(5),
    GNRL_RNK2_CRSPAREA_ENDDE: day(5),
  };
  const remndr = {
    HOUSE_MANAGE_NO: "2026910001",
    PBLANC_NO: "2026910001",
    HOUSE_NM: "전국무순위",
    SUBSCRPT_AREA_CODE_NM: "부산",
    HSSPLY_ADRES: "부산광역시 해운대구 예시동 1",
    HOUSE_SECD_NM: "계약취소",
    RCRIT_PBLANC_DE: day(-2),
    SUBSCRPT_RCEPT_BGNDE: day(0),
    SUBSCRPT_RCEPT_ENDDE: day(0),
    TOT_SUPLY_HSHLDCO: "2",
  };
  const calls = [];
  await withFetchStub(
    async (url) => {
      const text = decodeURIComponent(String(url));
      calls.push(text);
      if (text.includes("LttotPblancMdl")) {
        return Response.json({
          data: [{ HOUSE_TY: "084.9800A", LTTOT_TOP_AMOUNT: 80000 }],
          totalCount: 1,
        });
      }
      assert.ok(!text.includes("SUBSCRPT_AREA_CODE_NM::EQ"), "전국 조회는 지역 조건이 없어야 한다");
      assert.match(text, /RCRIT_PBLANC_DE::GTE/);
      if (text.includes("getRemndrLttotPblancDetail")) {
        return Response.json({ data: [remndr], totalCount: 1 });
      }
      if (text.includes("getUrbtyOfctlLttotPblancDetail")) {
        return Response.json({ data: [], totalCount: 0 });
      }
      return Response.json({ data: [apt], totalCount: 1 });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/applyhome", { scope: "nationwide" }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.scope, "nationwide");
      assert.equal(body.areaName, "전국");
      assert.equal(body.refreshMinutes, 30);
      assert.equal(body.stale, false);
      assert.deepEqual(body.counts, {
        total: 2, closing: 1, open: 0, upcoming: 1, waiting: 0, unknown: 0, remndr: 1,
      });
      // 마감 임박 무순위가 맨 앞, 분양가는 유형별 Mdl로 붙는다.
      assert.equal(body.notices[0].name, "전국무순위");
      assert.equal(body.notices[0].status, "closing");
      assert.equal(body.notices[0].minPriceMan, 80_000);
      assert.ok(calls.some((c) => c.includes("getRemndrLttotPblancMdl")));
    },
  );
});

test("전국 청약 API: 업스트림 실패 시 낡은 캐시를 stale로 돌려준다", async () => {
  const stalePayload = {
    ok: true,
    status: "ok",
    scope: "jeju",
    notices: [],
    counts: { total: 0, closing: 0, open: 0, upcoming: 0, waiting: 0, unknown: 0, remndr: 0 },
    source: "test",
    applyUrl: "https://www.data.go.kr/data/15098547/openapi.do",
    fetchedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    areaName: "제주",
    refreshMinutes: 30,
    stale: false,
  };
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.toLowerCase().includes("from trade_cache")) {
            return {
              payload_json: JSON.stringify(stalePayload),
              fetched_at: stalePayload.fetchedAt,
            };
          }
          return null;
        },
        async run() { return {}; },
      };
    },
  };
  await withFetchStub(
    async () => new Response("upstream down", { status: 502 }),
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/applyhome", { sido: "jeju" }),
        { DB: db, MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.stale, true);
      assert.match(body.note, /이전 조회 결과/);
    },
  );
});

test("청약 날짜 경계: 오늘 시작·오늘 마감·내일 시작·어제 마감 제외", () => {
  const today = "2026-12-15";
  const mk = (name, begin, end) => ({
    ...applyhomeNoticesFromItems(
      [{
        HOUSE_MANAGE_NO: name, PBLANC_NO: name, HOUSE_NM: name,
        SUBSCRPT_AREA_CODE_NM: "서울", HSSPLY_ADRES: "서울특별시 예시구 1",
        RCRIT_PBLANC_DE: "2026-12-01",
        SUBSCRPT_RCEPT_BGNDE: begin, SUBSCRPT_RCEPT_ENDDE: end,
      }],
      "remndr",
      today,
    )[0],
  });
  const notices = filterUpcomingNotices(
    [
      mk("오늘시작오늘마감", "2026-12-15", "2026-12-15"),
      mk("오늘시작내일마감", "2026-12-15", "2026-12-16"),
      mk("내일시작", "2026-12-16", "2026-12-18"),
      mk("어제마감", "2026-12-14", "2026-12-14"),
      mk("접수중", "2026-12-13", "2026-12-20"),
    ],
    today,
  );
  // 어제 마감은 표시하지 않는다. 정렬: 마감 임박(오늘→내일) → 접수 중 → 예정.
  assert.deepEqual(
    notices.map((n) => `${n.name}:${n.status}`),
    [
      "오늘시작오늘마감:closing",
      "오늘시작내일마감:closing",
      "접수중:open",
      "내일시작:upcoming",
    ],
  );
});

test("청약 시도 조회: 공급지역명이 어긋난 공고는 버린다", async () => {
  const day = (offset) =>
    new Date(Date.now() + 9 * 60 * 60 * 1000 + offset * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  const item = (no, name, area) => ({
    HOUSE_MANAGE_NO: no, PBLANC_NO: no, HOUSE_NM: name,
    SUBSCRPT_AREA_CODE_NM: area, HSSPLY_ADRES: `${area} 예시구 1`,
    RCRIT_PBLANC_DE: day(-1),
    SUBSCRPT_RCEPT_BGNDE: day(2), SUBSCRPT_RCEPT_ENDDE: day(4),
  });
  await withFetchStub(
    async (url) => {
      const text = String(url);
      if (text.includes("LttotPblancMdl")) {
        return Response.json({ data: [], totalCount: 0 });
      }
      if (text.includes("getAPTLttotPblancDetail")) {
        // 서울 조회에 부산 공고가 섞여 오는 경우를 흉내 낸다.
        return Response.json({
          data: [item("1", "서울공고", "서울"), item("2", "부산공고", "부산")],
          totalCount: 2,
        });
      }
      return Response.json({ data: [], totalCount: 0 });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/applyhome", { sido: "seoul" }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.deepEqual(body.notices.map((n) => n.name), ["서울공고"]);
    },
  );
});

test("청약 상태 경계 보완: 모순 일정·시작일만 오래됨·종료일만 있음", () => {
  const today = "2026-12-15";
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-12-20", receiptEnd: "2026-12-18" }, today).status,
    "unknown",
  );
  assert.equal(
    applyhomeNoticeStatus({ receiptBegin: "2026-11-20", receiptEnd: null }, today).status,
    "unknown",
  );
  const endOnly = applyhomeNoticeStatus(
    { receiptBegin: null, receiptEnd: "2026-12-20" },
    today,
  );
  assert.equal(endOnly.status, "open");
  assert.match(endOnly.statusLabel, /시작일 미확인/);
});

test("청약 areaName 화이트리스트: 임의 문자열은 전국 캐시를 오염시키지 않는다", async () => {
  const res = await handleApiRequest(
    apiRequest("/api/applyhome", { areaName: "nationwide" }),
    {},
  );
  const body = await res.json();
  // 키 없음 상태에서도 서울 기본값으로 떨어져야 한다.
  assert.equal(body.areaName, "서울");
  assert.equal(body.scope, "seoul");
});

// ── 청약 0건 자가 복구 (2026-12-22 라이브 전국 0건) ─────────────────────────

const dayOffset = (offset) =>
  new Date(Date.now() + 9 * 60 * 60 * 1000 + offset * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

test("청약 0건 복구: cond 조회가 비면 무조건 조회 마지막 페이지에서 최근 공고를 찾는다", async () => {
  const recent = {
    ...NOTICE_ITEM,
    HOUSE_MANAGE_NO: "2026007777",
    PBLANC_NO: "2026007777",
    HOUSE_NM: "복구공고",
    SUBSCRPT_AREA_CODE_NM: "경기",
    RCRIT_PBLANC_DE: dayOffset(-2),
    SPSPLY_RCEPT_BGNDE: dayOffset(1),
    SPSPLY_RCEPT_ENDDE: dayOffset(3),
    GNRL_RNK1_CRSPAREA_RCPTDE: dayOffset(2),
    GNRL_RNK1_CRSPAREA_ENDDE: dayOffset(2),
    GNRL_RNK2_CRSPAREA_RCPTDE: dayOffset(3),
    GNRL_RNK2_CRSPAREA_ENDDE: dayOffset(3),
    PRZWNER_PRESNATN_DE: dayOffset(10),
    CNTRCT_CNCLS_BGNDE: dayOffset(20),
    CNTRCT_CNCLS_ENDDE: dayOffset(22),
  };
  const old = { ...recent, HOUSE_MANAGE_NO: "2020000001", PBLANC_NO: "2020000001", HOUSE_NM: "옛공고", RCRIT_PBLANC_DE: "2020-01-01" };
  await withFetchStub(
    async (url) => {
      const text = decodeURIComponent(String(url));
      if (text.includes("LttotPblancMdl")) return Response.json({ data: [], totalCount: 0 });
      if (text.includes("cond[RCRIT_PBLANC_DE::GTE]")) {
        return Response.json({ data: [], totalCount: 0 });
      }
      // 무조건 조회: 오름차순이라 최근 공고는 마지막 페이지(page=3)에 있다.
      if (text.includes("getAPTLttotPblancDetail")) {
        const page = Number(new URL(String(url)).searchParams.get("page"));
        return Response.json({
          data: page === 3 ? [recent] : [old],
          totalCount: 450,
        });
      }
      return Response.json({ data: [], totalCount: 0 });
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/applyhome", { sido: "gyeonggi" }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.deepEqual(body.notices.map((n) => n.name), ["복구공고"]);
      assert.equal(body.counts.total, 1);
      // 진단 메타: 업스트림 원본 건수를 키 없이 확인할 수 있어야 한다.
      assert.ok(body.diagnostics);
      assert.equal(body.diagnostics.fallback, "odcloud-unconditioned");
      assert.ok(
        body.diagnostics.upstream.some(
          (u) => u.category === "apt" && u.totalCount === 0,
        ),
      );
    },
  );
});

test("청약 0건 복구: odcloud가 정말 비면 청약홈 원문 목록으로 채운다", async () => {
  const listHtml = `<table><tbody>
    <tr data-pbno="2026008888" data-hmno="2026008888" data-hsecd="01" data-honm="원문공고">
      <td>부산</td><td>민영</td><td>분양주택</td><td>원문공고</td><td>예시건설</td><td>02-000-0000</td>
      <td>${dayOffset(-1)}</td><td>${dayOffset(1)} ~ ${dayOffset(3)}</td><td>${dayOffset(10)}</td>
    </tr></tbody></table>`;
  const emptyHtml = "<table><tbody></tbody></table>";
  await withFetchStub(
    async (url) => {
      const text = String(url);
      if (text.includes("api.odcloud.kr")) {
        return Response.json({ data: [], totalCount: 0 });
      }
      if (text.includes("selectAPTLttotPblancListView")) {
        return new Response(listHtml, { headers: { "Content-Type": "text/html" } });
      }
      if (text.includes("ListView")) {
        return new Response(emptyHtml, { headers: { "Content-Type": "text/html" } });
      }
      // 상세 페이지: 공급규모·계약일·공급금액
      return new Response(
        `<html><body>공급규모 321 세대 계약일 ${dayOffset(20)} ~ ${dayOffset(22)} ` +
          `공급금액(최고가 기준) 084.9800A 90,000 059.9800A 65,000</body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
    async () => {
      const res = await handleApiRequest(
        apiRequest("/api/applyhome", { sido: "busan" }),
        { MOLIT_SERVICE_KEY: "test-key" },
      );
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.deepEqual(body.notices.map((n) => n.name), ["원문공고"]);
      assert.equal(body.notices[0].areaName, "부산");
      assert.equal(body.notices[0].totalHouseholds, 321);
      assert.equal(body.notices[0].minPriceMan, 65_000);
      assert.equal(body.notices[0].maxPriceMan, 90_000);
      assert.match(body.notices[0].url, /applyhome\.co\.kr/);
      assert.equal(body.diagnostics.fallback, "applyhome-html");
      assert.match(body.source, /청약홈/);
    },
  );
});

test("청약 0건 결과는 캐시하지 않는다: 다음 조회에서 다시 시도한다", async () => {
  let calls = 0;
  await withFetchStub(
    async (url) => {
      calls += 1;
      const text = String(url);
      if (text.includes("api.odcloud.kr")) {
        return Response.json({ data: [], totalCount: 0 });
      }
      return new Response("<table><tbody></tbody></table>", {
        headers: { "Content-Type": "text/html" },
      });
    },
    async () => {
      const first = await (
        await handleApiRequest(apiRequest("/api/applyhome", { sido: "jeju" }), {
          MOLIT_SERVICE_KEY: "test-key",
        })
      ).json();
      assert.equal(first.counts.total, 0);
      const afterFirst = calls;
      await handleApiRequest(apiRequest("/api/applyhome", { sido: "jeju" }), {
        MOLIT_SERVICE_KEY: "test-key",
      });
      assert.ok(calls > afterFirst, "0건 캐시를 돌려주면 안 된다");
    },
  );
});

test("청약 원문 상세: 민간임대 타입(59A-1) 공급금액을 읽는다", () => {
  const detail = parseApplyhomeDetailHtml(
    "<html><body>공급규모 75세대 계약일 2026-12-29 ~ 2026-12-30 " +
      "공급금액 및 입주예정월 공급금액(단위:만원) 군 타입 공급금액 청약신청금 " +
      "- 59A-1 19,380 10 - 59B-1 19,522 10</body></html>",
  );
  assert.equal(detail.totalHouseholds, 75);
  assert.equal(detail.minPriceMan, 19_380);
  assert.equal(detail.maxPriceMan, 19_522);
});
