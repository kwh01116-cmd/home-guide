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
  applyhomePriceFromMdlItems,
  filterUpcomingNotices,
  handleApiRequest,
  matchRentsDetailed,
  parseMolitRentsXml,
  safeApplyhomeUrl,
} from "../functions/_lib/api.ts";
import {
  fetchApplyhome,
  fetchRents,
  noticeReceiptLabel,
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
    <jibun>123-4</jibun>
    <monthlyRent>${monthlyRent}</monthlyRent>
    <umdNm>${umdNm}</umdNm>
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
      GNRL_RNK2_CRSPAREA_RCPTDE: "2026-09-12", GNRL_RNK2_CRSPAREA_ENDDE: "2026-09-12" },
  ]);
  assert.equal(notices[0].receiptBegin, "2026-12-22");
  assert.equal(notices[0].receiptEnd, "2026-12-24");
  assert.equal(notices[0].totalHouseholds, 500);
  const upcoming = filterUpcomingNotices(notices, "2026-12-15");
  assert.deepEqual(upcoming.map((n) => n.name), ["예시자이"]);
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
  assert.match(zigbang.note, /복사해 붙여넣으세요/);

  assert.equal(
    jeonseSearchPhrase({ ...prefs, districts: ["관악구"], housingTypes: [] }, 33_000),
    "관악구 방3개 보증금 3.3억 이하 역 도보 10분 이내 아파트 전세 (언덕 제외)",
  );
});
