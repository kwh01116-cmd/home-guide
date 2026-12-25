/**
 * 무순위 분양가 비교 테스트 — 법정동 추출, 같은 단지/인근/전세 기준 계산,
 * 핸들러(월 캐시 공유·부분 실패). 네트워크는 fetch 스텁으로 대체한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  areaSqmFromHouseType,
  buildRemndrCompare,
  dongForCompare,
  handleApiRequest,
  recentDealYmds,
} from "../functions/_lib/api.ts";

const NOW = new Date("2026-12-25T06:00:00Z"); // KST 15:00

function trade(overrides = {}) {
  return {
    date: "2026-11-10",
    floor: 10,
    priceMan: 77500,
    areaSqm: 84.98,
    aptNm: "평택지제역자이",
    dong: "지제동",
    buildYear: 2023,
    jibun: "11",
    ...overrides,
  };
}

function rent(overrides = {}) {
  return {
    date: "2026-11-05",
    floor: 8,
    depositMan: 40000,
    monthlyRentMan: 0,
    areaSqm: 84.98,
    aptNm: "평택지제역자이",
    dong: "지제동",
    buildYear: 2023,
    jibun: "11",
    contractType: "신규",
    contractTerm: "",
    useRRRight: "",
    preDepositMan: null,
    preMonthlyRentMan: null,
    ...overrides,
  };
}

test("dongForCompare: 동N가·행정동 번호·괄호 동·도로명", () => {
  assert.equal(
    dongForCompare("서울특별시 영등포구 문래동3가 27-1번지 일원"),
    "문래동3가",
  );
  assert.equal(dongForCompare("부산광역시 동구 초량3동 659번지 일원"), "초량동");
  assert.equal(
    dongForCompare("부산광역시 사하구 장림로 199 (장림동 1154번지)"),
    "장림동",
  );
  assert.equal(dongForCompare("서울특별시 동작구 신대방동 377-1"), "신대방동");
  // 도로명만 있으면 동네를 지어내지 않는다.
  assert.equal(
    dongForCompare("경기도 시흥시 장현천로155(시흥장현 공공주택지구 B-10블록)"),
    "",
  );
  assert.equal(
    dongForCompare("경기도 평택시 지제동삭3로 11(영신지구 도시개발사업구역 A3BL)"),
    "",
  );
  assert.equal(dongForCompare(""), "");
  assert.equal(dongForCompare(undefined), "");
});

test("areaSqmFromHouseType: 코드 앞 숫자가 전용면적", () => {
  assert.equal(areaSqmFromHouseType("084.9807B"), 84.9807);
  assert.equal(areaSqmFromHouseType("059.9445A"), 59.9445);
  assert.equal(areaSqmFromHouseType(""), 0);
  assert.equal(areaSqmFromHouseType("A84"), 0);
});

test("같은 단지: 면적 ±3㎡·12개월 안 거래만 중앙값 (평택 형태)", () => {
  const trades = [
    trade({ priceMan: 47000, date: "2026-11-18" }),
    trade({ priceMan: 75000, date: "2026-10-02" }),
    trade({ priceMan: 77500, date: "2026-09-15" }),
    trade({ priceMan: 80000, date: "2026-08-20" }),
    trade({ priceMan: 99000, areaSqm: 59.9 }), // 다른 면적형 제외
    trade({ priceMan: 99000, date: "2025-11-01" }), // 12개월 밖 제외
    trade({ aptNm: "다른단지", dong: "지제동", priceMan: 60000 }),
  ];
  const result = buildRemndrCompare({
    name: "평택지제역자이",
    address: "경기도 평택시 지제동삭3로 11",
    houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
    trades,
    rents: [],
    now: NOW,
  });
  assert.ok(result);
  assert.equal(result.priceMinMan, 48680);
  assert.equal(result.same?.count, 4);
  assert.equal(result.same?.medianMan, 76250);
  assert.equal(result.same?.months, 12);
  // 도로명 주소라 동을 못 읽어도 같은 단지 거래의 동으로 채운다.
  assert.equal(result.dong, "지제동");
  assert.equal(result.nearby[0]?.name, "다른단지");
});

test("인근 단지: 같은 동·6개월·단지별 중앙값, 준공연도 병기 (문래 형태)", () => {
  const nearbyTrades = Array.from({ length: 8 }, (_, i) =>
    trade({
      aptNm: "문래모아미래도",
      dong: "문래동5가",
      buildYear: 2017,
      areaSqm: 84.8,
      priceMan: 140000 + i * 1000,
      date: `2026-${String(7 + (i % 5)).padStart(2, "0")}-10`,
    }),
  );
  const result = buildRemndrCompare({
    name: "해링턴 플레이스 문래",
    address: "서울특별시 영등포구 문래동3가 27-1번지 일원",
    houseTypes: [
      { type: "084.9409A", households: 56, topAmountMan: 182700 },
      { type: "084.9708B", households: 33, topAmountMan: 178500 },
      { type: "084.9894C", households: 39, topAmountMan: 177500 },
    ],
    trades: [
      ...nearbyTrades,
      // 다른 동 거래는 인근 기준에 넣지 않는다(시군구 전체 중앙값 금지).
      trade({ aptNm: "당산어딘가", dong: "당산동", priceMan: 210000 }),
      // 6개월 밖 거래 제외.
      trade({
        aptNm: "문래모아미래도",
        dong: "문래동5가",
        priceMan: 90000,
        date: "2026-03-01",
      }),
    ],
    rents: [],
    now: NOW,
  });
  assert.ok(result);
  assert.equal(result.same, null);
  // 문래동3가 공고 vs 문래동5가 거래 — 같은 문래동으로 묶어 인근에 잡고,
  // 기준 단지의 실제 동(문래동5가)은 결과에 그대로 남는다.
  assert.equal(result.nearby.length, 1);
  assert.equal(result.nearby[0]?.dong, "문래동5가");
  assert.equal(result.nearby[0]?.buildYear, 2017);
  assert.equal(result.nearby[0]?.count, 8);
  assert.equal(result.priceMinMan, 177500);
  assert.equal(result.priceMaxMan, 182700);
});

test("인근 단지: 같은 법정동이면 단지명·준공연도·건수·중앙값", () => {
  const trades = Array.from({ length: 8 }, (_, i) =>
    trade({
      aptNm: "문래모아미래도",
      dong: "문래동3가",
      buildYear: 2017,
      areaSqm: 84.8,
      priceMan: 140000 + i * 1000,
      date: `2026-${String(7 + (i % 5)).padStart(2, "0")}-10`,
    }),
  );
  const result = buildRemndrCompare({
    name: "해링턴 플레이스 문래",
    address: "서울특별시 영등포구 문래동3가 27-1번지 일원",
    houseTypes: [{ type: "084.9409A", households: 56, topAmountMan: 182700 }],
    trades,
    rents: [],
    now: NOW,
  });
  assert.equal(result?.nearby[0]?.name, "문래모아미래도");
  assert.equal(result?.nearby[0]?.buildYear, 2017);
  assert.equal(result?.nearby[0]?.count, 8);
  assert.equal(result?.nearby[0]?.medianMan, 143500);
  assert.equal(result?.nearby[0]?.months, 6);
});

test("전세: 같은 단지 신규 계약 우선, 갱신은 신규 없을 때만", () => {
  const result = buildRemndrCompare({
    name: "평택지제역자이",
    address: "경기도 평택시 지제동삭3로 11",
    houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
    trades: [trade()],
    rents: [
      rent({ depositMan: 42000 }),
      rent({ depositMan: 40000, date: "2026-10-01" }),
      rent({ depositMan: 30000, contractType: "갱신" }),
      rent({ depositMan: 1000, monthlyRentMan: 80 }), // 월세 제외
    ],
    now: NOW,
  });
  assert.equal(result?.jeonse?.kind, "same");
  assert.equal(result?.jeonse?.count, 2);
  assert.equal(result?.jeonse?.medianMan, 41000);
});

test("전세: 같은 단지 없으면 같은 동 인근 단지", () => {
  const result = buildRemndrCompare({
    name: "해링턴 플레이스 문래",
    address: "서울특별시 영등포구 문래동3가 27-1번지 일원",
    houseTypes: [{ type: "084.9409A", households: 56, topAmountMan: 182700 }],
    trades: [],
    rents: [
      rent({
        aptNm: "문래어딘가",
        dong: "문래동3가",
        buildYear: 2017,
        depositMan: 90000,
      }),
      rent({
        aptNm: "문래어딘가",
        dong: "문래동3가",
        buildYear: 2017,
        depositMan: 92000,
        date: "2026-10-01",
      }),
    ],
    now: NOW,
  });
  assert.equal(result?.jeonse?.kind, "nearby");
  assert.equal(result?.jeonse?.name, "문래어딘가");
  assert.equal(result?.jeonse?.medianMan, 91000);
});

test("비교 불가: 거래가 없으면 same/nearby/jeonse 전부 비움", () => {
  const result = buildRemndrCompare({
    name: "동작 보라매역 프리센트",
    address: "서울특별시 동작구 신대방동 377-1",
    houseTypes: [{ type: "042.7600C", households: 1, topAmountMan: 66100 }],
    trades: [trade({ aptNm: "신대방어딘가", dong: "신대방동", areaSqm: 84.9 })],
    rents: [],
    now: NOW,
  });
  assert.ok(result);
  assert.equal(result.same, null);
  assert.equal(result.nearby.length, 0);
  assert.equal(result.jeonse, null);
  assert.equal(result.dong, "신대방동");
});

test("분양가 없는 주택형뿐이면 null", () => {
  assert.equal(
    buildRemndrCompare({
      name: "어딘가",
      address: "서울특별시 동작구 신대방동 1",
      houseTypes: [{ type: "084.9A", households: 1, topAmountMan: null }],
      trades: [],
      rents: [],
      now: NOW,
    }),
    null,
  );
});

// ── 핸들러 ────────────────────────────────────────────────────────────────

const TEST_KEY = "test-key";

function xmlResponse(items) {
  return new Response(
    `<?xml version="1.0"?><response><header><resultCode>000</resultCode>` +
      `<resultMsg>OK</resultMsg></header><body><items>${items.join("")}</items>` +
      `<totalCount>${items.length}</totalCount></body></response>`,
    { status: 200, headers: { "Content-Type": "application/xml" } },
  );
}

function tradeItemXml(ymd) {
  const year = ymd.slice(0, 4);
  const month = Number(ymd.slice(4, 6));
  return (
    `<item><aptNm>평택지제역자이</aptNm><dealAmount>77,500</dealAmount>` +
    `<dealYear>${year}</dealYear><dealMonth>${month}</dealMonth><dealDay>10</dealDay>` +
    `<excluUseAr>84.98</excluUseAr><floor>10</floor><umdNm>지제동</umdNm>` +
    `<buildYear>2023</buildYear><jibun>11</jibun></item>`
  );
}

function rentItemXml(ymd) {
  const year = ymd.slice(0, 4);
  const month = Number(ymd.slice(4, 6));
  return (
    `<item><aptNm>평택지제역자이</aptNm><deposit>40,000</deposit>` +
    `<monthlyRent>0</monthlyRent><dealYear>${year}</dealYear>` +
    `<dealMonth>${month}</dealMonth><dealDay>5</dealDay>` +
    `<excluUseAr>84.98</excluUseAr><floor>8</floor><umdNm>지제동</umdNm>` +
    `<buildYear>2023</buildYear><jibun>11</jibun>` +
    `<contractType>신규</contractType></item>`
  );
}

function compareReq(body) {
  return new Request("https://example.test/api/remndr-compare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const COMPARE_BODY = {
  name: "평택지제역자이",
  address: "경기도 평택시 지제동삭3로 11(영신지구 도시개발사업구역 A3BL)",
  houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
};

test("핸들러: 매매 12개월 + 전세 6개월 조회, 같은 단지 기준 반환", async () => {
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    urls.push(parsed);
    const ymd = parsed.searchParams.get("DEAL_YMD");
    return parsed.pathname.includes("Rent")
      ? xmlResponse([rentItemXml(ymd)])
      : xmlResponse([tradeItemXml(ymd)]);
  };
  try {
    const res = await handleApiRequest(compareReq(COMPARE_BODY), {
      MOLIT_SERVICE_KEY: TEST_KEY,
    });
    assert.equal(res.status, 200);
    const payload = await res.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.compare.same.medianMan, 77500);
    assert.equal(payload.compare.same.count, 12);
    assert.equal(payload.compare.jeonse.medianMan, 40000);
    assert.equal(payload.compare.jeonse.kind, "same");
    assert.ok(!JSON.stringify(payload).includes(TEST_KEY));
    const tradeMonths = urls.filter((u) => !u.pathname.includes("Rent"));
    const rentMonths = urls.filter((u) => u.pathname.includes("Rent"));
    assert.equal(tradeMonths.length, 12);
    assert.equal(rentMonths.length, 6);
    assert.deepEqual(
      tradeMonths.map((u) => u.searchParams.get("DEAL_YMD")).sort(),
      [...recentDealYmds(12)].sort(),
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("핸들러: 전세 조회 실패해도 매매 비교는 반환", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.includes("Rent")) {
      return new Response("upstream down", { status: 500 });
    }
    return xmlResponse([tradeItemXml(parsed.searchParams.get("DEAL_YMD"))]);
  };
  try {
    const res = await handleApiRequest(compareReq(COMPARE_BODY), {
      MOLIT_SERVICE_KEY: TEST_KEY,
    });
    assert.equal(res.status, 200);
    const payload = await res.json();
    assert.equal(payload.compare.same.medianMan, 77500);
    assert.equal(payload.compare.jeonse, null);
    assert.ok(payload.warnings.failedMonths > 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("핸들러: 키 없으면 503, 주택형 없으면 400", async () => {
  const noKey = await handleApiRequest(compareReq(COMPARE_BODY), {});
  assert.equal(noKey.status, 503);
  const noTypes = await handleApiRequest(
    compareReq({ ...COMPARE_BODY, houseTypes: [] }),
    { MOLIT_SERVICE_KEY: TEST_KEY },
  );
  assert.equal(noTypes.status, 400);
});

// ── 클라이언트 문구·인근 분양 ─────────────────────────────────────────────

import {
  compareBadge,
  districtTokenFromAddress,
  formatDiffPct,
  formatDiffWords,
  nearbyNewPrices,
  priceDiff,
} from "../src/remndrCompare.ts";

test("차이 표기: 평택 -37%, 해링턴 +22~26%", () => {
  const pyeongtaek = priceDiff(48680, 48680, 77500);
  assert.equal(formatDiffPct(pyeongtaek), "-37%");
  assert.equal(formatDiffWords(pyeongtaek), "2.88억 낮아요");
  const mullae = priceDiff(177500, 182700, 145500);
  assert.equal(formatDiffPct(mullae), "+22~26%");
  assert.equal(formatDiffWords(mullae), "3.2억~3.72억 높아요");
});

test("배지: 같은 단지 우선, 없으면 인근, 없으면 비교 불가 이유", () => {
  const basis = {
    name: "평택지제역자이", dong: "지제동", buildYear: 2023, count: 12,
    medianMan: 77500, minMan: 47000, maxMan: 80000,
    latestDate: "2026-11-18", months: 12,
  };
  const base = {
    areaSqm: 84.98, priceMinMan: 48680, priceMaxMan: 48680,
    dong: "지제동", same: basis, nearby: [], jeonse: null,
  };
  assert.equal(compareBadge(base).text, "분양가, 같은 단지 실거래보다 -37%");
  assert.equal(compareBadge(base).tone, "down");
  assert.equal(
    compareBadge({ ...base, same: null, nearby: [basis] }).text,
    "분양가, 인근 단지 실거래보다 -37%",
  );
  assert.match(compareBadge({ ...base, same: null }).text, /비교 불가/);
  assert.match(compareBadge({ ...base, same: null, dong: "" }).text, /동네 특정/);
  assert.match(compareBadge(null).text, /비교 불가/);
});

test("인근 신축 분양가: 같은 시군구·비슷한 면적만, 자기 공고 제외", () => {
  const notice = {
    houseManageNo: "1", areaName: "서울",
    address: "서울특별시 영등포구 문래동3가 27-1번지 일원",
    houseTypeDetails: [],
  };
  const other = (overrides) => ({
    houseManageNo: "2", areaName: "서울", name: "문래신축",
    address: "서울특별시 영등포구 문래동6가 1", recruitDate: "2026-12-01",
    houseTypeDetails: [{ type: "084.9A", households: 10, topAmountMan: 170000 }],
    ...overrides,
  });
  assert.equal(districtTokenFromAddress(notice.address), "영등포구");
  assert.equal(districtTokenFromAddress("경기도 평택시 지제동삭3로 11"), "평택시");
  const found = nearbyNewPrices(notice, [
    other({}),
    other({ houseManageNo: "3", address: "서울특별시 동작구 신대방동 1" }),
    other({
      houseManageNo: "4",
      houseTypeDetails: [{ type: "059.9A", households: 10, topAmountMan: 120000 }],
    }),
    other({ houseManageNo: "1" }),
  ], 84.94);
  assert.equal(found.length, 1);
  assert.equal(found[0].priceMan, 170000);
});

test("차이 표기: 음수 범위와 0을 걸친 범위", () => {
  assert.equal(formatDiffPct(priceDiff(177500, 182700, 190000)), "-7~-4%");
  assert.equal(formatDiffPct(priceDiff(98000, 103000, 100000)), "-2~+3%");
});
