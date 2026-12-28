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
  parseMolitTradesXml,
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
  // 다른단지는 거래 1건뿐이라 인근 기준으로 쓰지 않는다(3건 미만 제외).
  assert.equal(result.nearby.length, 0);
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
      rent({ depositMan: 41000, date: "2026-09-01" }),
      rent({ depositMan: 30000, contractType: "갱신" }),
      rent({ depositMan: 1000, monthlyRentMan: 80 }), // 월세 제외
    ],
    now: NOW,
  });
  assert.equal(result?.jeonse?.kind, "same");
  assert.equal(result?.jeonse?.count, 3);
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
      rent({
        aptNm: "문래어딘가",
        dong: "문래동3가",
        buildYear: 2017,
        depositMan: 91000,
        date: "2026-09-01",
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
  compareVerdict,
  nearbyRangeText,
  unknownReasonText,
  conditionsForNoticeAddress,
  districtTokenFromAddress,
  formatDiffPct,
  formatDiffWords,
  nearbyNewPrices,
  neededCashMan,
  priceDiff,
  verdictBar,
  verdictPillText,
  fetchRemndrCompare,
  isEndedNoticeStatus,
  remndrReceiptSplit,
  REMNDR_COMPARE_CONCURRENCY,
} from "../src/remndrCompare.ts";
import { evaluateCandidate } from "../src/calc.ts";

test("차이 표기: 평택 -37%, 해링턴 +22~26%", () => {
  const pyeongtaek = priceDiff(48680, 48680, 77500);
  assert.equal(formatDiffPct(pyeongtaek), "-37%");
  assert.equal(formatDiffWords(pyeongtaek), "2.88억 싸요");
  const mullae = priceDiff(177500, 182700, 145500);
  assert.equal(formatDiffPct(mullae), "+22~26%");
  assert.equal(formatDiffWords(mullae), "3.2억~3.72억 비싸요");
});

test("배지: ▲비싸요/▼싸요/비슷해요/?아직 몰라요 알약", () => {
  const basis = {
    name: "평택지제역자이", dong: "지제동", buildYear: 2023, count: 12,
    medianMan: 77500, minMan: 47000, maxMan: 80000,
    latestDate: "2026-11-18", months: 12,
  };
  const base = {
    areaSqm: 84.98, priceMinMan: 48680, priceMaxMan: 48680,
    dong: "지제동", same: basis, nearby: [], jeonse: null,
  };
  assert.equal(compareBadge(base).text, "▼ 싸요 37%");
  assert.equal(compareBadge(base).tone, "down");
  // 인근 단지만 있으면 아무리 차이가 커도 싸요·비싸요를 말하지 않는다.
  assert.equal(
    compareBadge({ ...base, same: null, nearby: [basis] }).text,
    "인근 시세만 있어요",
  );
  assert.equal(compareBadge({ ...base, same: null }).text, "? 아직 몰라요");
  assert.equal(compareBadge(null).text, "? 아직 몰라요");
  // 거래 2건 기준은 클라이언트에서도 시세로 쓰지 않는다.
  assert.equal(
    compareBadge({ ...base, same: { ...basis, count: 2 } }).text,
    "? 아직 몰라요",
  );
});

test("인근만 있으면 판정 없이 범위로 보여준다 (문래: 단지마다 결론이 반대)", () => {
  const near = (name, medianMan, count = 6) => ({
    name, dong: "문래동3가", buildYear: 2017, count, medianMan,
    minMan: medianMan, maxMan: medianMan, latestDate: "2026-12-15", months: 6,
  });
  const base = {
    areaSqm: 84.94, priceMinMan: 177500, priceMaxMan: 182700,
    dong: "문래동3가", same: null, jeonse: null,
  };
  const verdict = compareVerdict({
    ...base,
    nearby: [near("문래모아미래도", 145500), near("문래자이", 190000), near("두건뿐", 50000, 2)],
  });
  assert.equal(verdict.kind, "nearby");
  assert.equal(verdict.pct, null);
  assert.equal(verdict.nearby.length, 2);
  assert.equal(nearbyRangeText(verdict.nearby), "14.55억~19억");
  assert.equal(nearbyRangeText([near("한곳", 145500)]), "14.55억");
  // 같은 단지가 2건뿐이면 인근 범위로 넘어간다.
  assert.equal(
    compareVerdict({ ...base, same: near("자기", 100000, 2), nearby: [near("인근", 145500)] }).kind,
    "nearby",
  );
});

test("주소에서 동네를 못 읽은 것과 거래 부족을 구분해 말한다", () => {
  const empty = {
    areaSqm: 84.99, priceMinMan: 46960, priceMaxMan: 49180,
    same: null, nearby: [], jeonse: null,
  };
  assert.match(unknownReasonText(compareVerdict({ ...empty, dong: "" })), /동네를 읽지 못해/);
  assert.match(unknownReasonText(compareVerdict({ ...empty, dong: "초량동" })), /3건이 안 돼요/);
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

// ── 2026-12-25 개편: 버그 4개 회귀 + 판정 경계 ──────────────────────────

test("버그① 거래 1~2건이면 같은 단지·인근 모두 기준 없음", () => {
  for (const count of [1, 2]) {
    const result = buildRemndrCompare({
      name: "평택지제역자이",
      address: "경기도 평택시 지제동 11",
      houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
      trades: [
        ...Array.from({ length: count }, () => trade()),
        ...Array.from({ length: count }, () =>
          trade({ aptNm: "지제어딘가", priceMan: 70000 }),
        ),
      ],
      rents: [],
      now: NOW,
    });
    assert.equal(result?.same, null, `${count}건 same`);
    assert.equal(result?.nearby.length, 0, `${count}건 nearby`);
  }
  // 3건부터 기준이 된다.
  const three = buildRemndrCompare({
    name: "평택지제역자이",
    address: "경기도 평택시 지제동 11",
    houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
    trades: [trade(), trade(), trade()],
    rents: [],
    now: NOW,
  });
  assert.equal(three?.same?.count, 3);
});

test("버그④ 직거래는 빼고, 해제 거래는 파싱에서 뺀다", () => {
  const result = buildRemndrCompare({
    name: "평택지제역자이",
    address: "경기도 평택시 지제동 11",
    houseTypes: [{ type: "084.9807B", households: 1, topAmountMan: 48680 }],
    trades: [
      trade({ priceMan: 77000, dealingGbn: "중개거래" }),
      trade({ priceMan: 77500, dealingGbn: "중개거래" }),
      trade({ priceMan: 78000, dealingGbn: "중개거래" }),
      // 직거래 저가 3건이 섞이면 가운데값이 무너진다 — 빠져야 한다.
      trade({ priceMan: 30000, dealingGbn: "직거래" }),
      trade({ priceMan: 31000, dealingGbn: "직거래" }),
      trade({ priceMan: 32000, dealingGbn: "직거래" }),
    ],
    rents: [],
    now: NOW,
  });
  assert.equal(result?.same?.count, 3);
  assert.equal(result?.same?.medianMan, 77500);

  const item = (extra) =>
    `<item><aptNm>평택지제역자이</aptNm><dealAmount>77,500</dealAmount>` +
    `<dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>10</dealDay>` +
    `<excluUseAr>84.98</excluUseAr><umdNm>지제동</umdNm>${extra}</item>`;
  const parsed = parseMolitTradesXml(
    `<response><body><items>${item("<dealingGbn>직거래</dealingGbn>")}` +
      `${item("<cdealType>O</cdealType><dealingGbn>중개거래</dealingGbn>")}` +
      `</items></body></response>`,
  );
  assert.equal(parsed.trades.length, 1);
  assert.equal(parsed.trades[0].dealingGbn, "직거래");
});

test("버그③ 인근 대표는 거래 많은 구축보다 준공 5년 이내 먼저", () => {
  const oldMany = Array.from({ length: 10 }, (_, i) =>
    trade({
      aptNm: "문래구축",
      dong: "문래동5가",
      buildYear: 2005,
      areaSqm: 84.8,
      priceMan: 120000 + i * 100,
      date: "2026-11-10",
    }),
  );
  const newFew = Array.from({ length: 3 }, (_, i) =>
    trade({
      aptNm: "문래신축",
      dong: "문래동5가",
      buildYear: 2024,
      areaSqm: 84.8,
      priceMan: 160000 + i * 100,
      date: "2026-11-10",
    }),
  );
  const result = buildRemndrCompare({
    name: "해링턴 플레이스 문래",
    address: "서울특별시 영등포구 문래동3가 27-1번지 일원",
    houseTypes: [{ type: "084.9409A", households: 56, topAmountMan: 177500 }],
    trades: [...oldMany, ...newFew],
    rents: [],
    now: NOW,
  });
  assert.equal(result?.nearby[0]?.name, "문래신축");
  assert.equal(result?.nearby[1]?.name, "문래구축");
});

test("버그② 0에 걸치는 범위는 비슷한 수준이라고 말하지 않는다", () => {
  // 분양가 8억~12억 vs 시세 10억 = -20%~+20%
  const words = formatDiffWords(priceDiff(80000, 120000, 100000));
  assert.ok(!words.includes("비슷한"), words);
  assert.match(words, /싸고/);
  assert.match(words, /비싸요/);
  assert.equal(formatDiffPct(priceDiff(80000, 120000, 100000)), "-20~+20%");
});

test("판정 경계: ±5% 이내는 비슷해요, 넘으면 비싸요·싸요 (최저 분양가 기준)", () => {
  const basis = {
    name: "기준단지", dong: "지제동", buildYear: 2023, count: 5,
    medianMan: 100000, minMan: 98000, maxMan: 102000,
    latestDate: "2026-11-18", months: 12,
  };
  const at = (priceMinMan, priceMaxMan = priceMinMan) =>
    compareVerdict({
      areaSqm: 84.98, priceMinMan, priceMaxMan,
      dong: "지제동", same: basis, nearby: [], jeonse: null,
    });
  assert.equal(at(105000).kind, "similar");
  assert.equal(at(105000).pct, 5);
  assert.equal(at(106000).kind, "expensive");
  assert.equal(verdictPillText(at(106000)), "▲ 비싸요 6%");
  assert.equal(at(95000).kind, "similar");
  assert.equal(at(95000).pct, -5);
  assert.equal(at(94000).kind, "cheap");
  assert.equal(verdictPillText(at(94000)), "▼ 싸요 6%");
  assert.equal(at(100000).kind, "similar");
  // 범위 분양가는 낮은 값으로 견준다: 10.4억~12억이면 비슷해요 쪽.
  assert.equal(at(104000, 120000).kind, "similar");
  assert.equal(at(104000, 120000).diffMan, 4000);
});

test("가로 막대: 가운데 시세, -50%~+50%에서 끝까지", () => {
  assert.deepEqual(verdictBar(22), { leftPct: 50, widthPct: 22 });
  assert.deepEqual(verdictBar(-37), { leftPct: 13, widthPct: 37 });
  assert.deepEqual(verdictBar(80), { leftPct: 50, widthPct: 50 });
  assert.deepEqual(verdictBar(-80), { leftPct: 0, widthPct: 50 });
  assert.deepEqual(verdictBar(0), { leftPct: 50, widthPct: 0 });
});

test("필요한 현금: evaluateCandidate 기준에서 중개보수만 뺀다", () => {
  const conditions = {
    cashMan: 5000, incomeMan: 6000, existingDebtMan: 0,
    region: "seoul", regulated: true, firstHome: true,
  };
  const ev = evaluateCandidate(48680, conditions, { exclusiveAreaSqm: 84.98 });
  assert.ok(ev.closingCostBreakdown.brokerageMan > 0);
  assert.equal(
    neededCashMan(48680, conditions, 84.98),
    ev.requiredCashMan - ev.closingCostBreakdown.brokerageMan,
  );
  assert.equal(neededCashMan(0, conditions), 0);
  // 지역 전제는 공고 주소 기준: 평택은 수도권 비규제, 영등포는 서울 규제.
  const pyeongtaek = conditionsForNoticeAddress(
    "경기도 평택시 지제동삭3로 11", conditions,
  );
  assert.equal(pyeongtaek.region, "capital");
  assert.equal(pyeongtaek.regulated, false);
  assert.equal(pyeongtaek.incomeMan, 6000);
  const mullae = conditionsForNoticeAddress(
    "서울특별시 영등포구 문래동3가 27-1", conditions,
  );
  assert.equal(mullae.region, "seoul");
  assert.equal(mullae.regulated, true);
});

// ── C1: 무순위 판정 커버리지 (2026-12-29) ─────────────────────────────────

test("C1 도로명 주소: 같은 단지 전세 기록의 동으로 인근 탐색 (시흥장현 형태)", () => {
  const nearbyTrades = [52000, 54000, 56000].map((priceMan) =>
    trade({
      aptNm: "군자어딘가",
      dong: "군자동",
      buildYear: 2022,
      areaSqm: 84.9,
      priceMan,
    }),
  );
  const result = buildRemndrCompare({
    name: "e편한세상 시흥장현 퍼스트베뉴",
    address: "경기도 시흥시 장현천로155(시흥장현 공공주택지구 B-10블록)",
    houseTypes: [{ type: "084.9903C", households: null, topAmountMan: 45700 }],
    trades: nearbyTrades,
    rents: [35000, 45000, 50000].map((depositMan) =>
      rent({
        aptNm: "e편한세상시흥장현퍼스트베뉴",
        dong: "군자동",
        buildYear: 2024,
        areaSqm: 84.99,
        depositMan,
      }),
    ),
    now: NOW,
  });
  assert.ok(result);
  // 주소에서 못 읽은 동을 같은 단지 전세 기록에서 채워 인근까지 찾는다.
  assert.equal(result.dong, "군자동");
  assert.equal(result.nearby.length, 1);
  assert.equal(result.nearby[0]?.name, "군자어딘가");
  assert.equal(result.jeonse?.kind, "same");
});

test("C1 도로명 주소: 전세 1건뿐이어도 동은 채우고, 기준 숫자는 그대로", () => {
  const result = buildRemndrCompare({
    name: "동탄어딘가",
    address: "경기도 화성시 동탄구 동탄신리천로8길 46",
    houseTypes: [{ type: "084.9856B", households: 4, topAmountMan: 49180 }],
    trades: [60000, 61000].map((priceMan) =>
      trade({ aptNm: "인근단지", dong: "신동", areaSqm: 84.9, priceMan }),
    ),
    rents: [
      rent({ aptNm: "동탄어딘가", dong: "신동", areaSqm: 59.9, monthlyRentMan: 80 }),
    ],
    now: NOW,
  });
  assert.ok(result);
  assert.equal(result.dong, "신동");
  // 인근 거래 2건은 여전히 기준이 되지 않는다(3건 미만 규칙 유지).
  assert.equal(result.nearby.length, 0);
  assert.equal(result.jeonse, null);
  // 동을 알았으므로 사유는 "동네를 읽지 못해"가 아니라 거래 부족이다.
  assert.match(
    unknownReasonText(compareVerdict({ ...result, jeonse: null })),
    /3건이 안 돼요/,
  );
});

test("C1 접수 상태 구분: 신청 가능·접수 끝남·일정 미확인", () => {
  const notices = [
    { category: "remndr", status: "closing" },
    { category: "remndr", status: "upcoming" },
    { category: "remndr", status: "waiting" },
    { category: "remndr", status: "closed" },
    { category: "remndr", status: "unknown" },
    { category: "apt", status: "waiting" },
  ];
  assert.deepEqual(remndrReceiptSplit(notices), {
    actionable: 2,
    ended: 2,
    unknown: 1,
  });
  assert.equal(isEndedNoticeStatus("waiting"), true);
  assert.equal(isEndedNoticeStatus("closed"), true);
  assert.equal(isEndedNoticeStatus("upcoming"), false);
});

test("C1 조회 큐: 한꺼번에 불러도 동시 조회는 상한까지만", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchFn = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 15));
    inFlight -= 1;
    return {
      ok: true,
      json: async () => ({
        ok: true,
        compare: null,
        source: "테스트",
        fetchedAt: "2026-12-29T00:00:00Z",
        district: "예시구",
      }),
    };
  };
  const notices = Array.from({ length: 7 }, (_, i) => ({
    houseManageNo: `c1-queue-${i}`,
    pblancNo: "1",
    name: `예시단지${i}`,
    address: "서울특별시 예시구 예시동 1",
    houseTypeDetails: [{ type: "084.9A", households: 1, topAmountMan: 50000 }],
  }));
  const results = await Promise.all(
    notices.map((n) => fetchRemndrCompare(n, fetchFn)),
  );
  assert.equal(results.length, 7);
  assert.ok(
    maxInFlight <= REMNDR_COMPARE_CONCURRENCY,
    `동시 조회 ${maxInFlight}건이 상한 ${REMNDR_COMPARE_CONCURRENCY}건을 넘음`,
  );
  assert.ok(maxInFlight > 1, "병렬 조회 자체는 유지된다");
});
