/**
 * 실거래 자동 조회 테스트 — XML 파싱, 단지명 매칭, 기준 거래, 괴리,
 * 키 없음 503, D1 캐시 히트. 네트워크는 global fetch 스텁으로 대체한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateDiscoverTrades,
  dongFromAddress,
  handleApiRequest,
  matchTradesByName,
  matchTradesDetailed,
  normalizeAptName,
  parseMolitTradesXml,
  recentDealYmds,
  resolveLawdCd,
  SEOUL_LAWD_CODES,
} from "../functions/_lib/api.ts";
import {
  areaGroupStats,
  fetchTrades,
  formatGapPct,
  formatTradeDiagnostic,
  isNonApartmentName,
  medianMan,
  monthlyTrend,
  pickReferenceTrade,
  pricePerPyeongMan,
  referenceTradeInfo,
  tradeGapPct,
  tradeMatchWarnings,
  trendComparison,
  TradesError,
} from "../src/trades.ts";

// ── 샘플 XML (상세 자료 응답 형태) ──────────────────────────────────────────

function itemXml({
  aptNm = "무학",
  dealAmount = "59,000",
  dealYear = 2026,
  dealMonth = 11,
  dealDay = 3,
  floor = 7,
  excluUseAr = "75.23",
  umdNm = "봉천동",
  buildYear = 1998,
  cdealType = "",
} = {}) {
  return `<item>
    <aptNm><![CDATA[${aptNm}]]></aptNm>
    <buildYear>${buildYear}</buildYear>
    <cdealDay></cdealDay>
    <cdealType>${cdealType}</cdealType>
    <dealAmount>${dealAmount}</dealAmount>
    <dealDay>${dealDay}</dealDay>
    <dealMonth>${dealMonth}</dealMonth>
    <dealYear>${dealYear}</dealYear>
    <excluUseAr>${excluUseAr}</excluUseAr>
    <floor>${floor}</floor>
    <sggCd>11620</sggCd>
    <umdNm>${umdNm}</umdNm>
  </item>`;
}

function responseXml(items, totalCount = items.length) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<response>
  <header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>
  <body>
    <items>${items.join("")}</items>
    <numOfRows>1000</numOfRows>
    <pageNo>1</pageNo>
    <totalCount>${totalCount}</totalCount>
  </body>
</response>`;
}

const KEY_ERROR_XML = `<?xml version="1.0" encoding="UTF-8"?>
<OpenAPI_ServiceResponse>
  <cmmMsgHeader>
    <errMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</errMsg>
    <returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>
    <returnReasonCode>30</returnReasonCode>
  </cmmMsgHeader>
</OpenAPI_ServiceResponse>`;

// ── 가짜 D1 (trade_cache만) ─────────────────────────────────────────────────

class FakeTradeCacheD1 {
  constructor({ missingTable = false } = {}) {
    this.rows = new Map(); // cache_key -> {payload_json, fetched_at}
    this.missingTable = missingTable;
  }
  prepare(sql) {
    if (this.missingTable) throw new Error("no such table: trade_cache");
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    const db = this;
    let args = [];
    const stmt = {
      bind(...values) {
        args = values;
        return stmt;
      },
      async first() {
        if (normalized.startsWith("select payload_json, fetched_at from trade_cache")) {
          const row = db.rows.get(args[0]);
          return row ? { ...row } : null;
        }
        throw new Error(`FakeTradeCacheD1: 모르는 쿼리: ${normalized}`);
      },
      async run() {
        if (normalized.startsWith("insert into trade_cache")) {
          const [cacheKey, payloadJson, fetchedAt] = args;
          db.rows.set(cacheKey, { payload_json: payloadJson, fetched_at: fetchedAt });
          return { success: true };
        }
        throw new Error(`FakeTradeCacheD1: 모르는 쿼리: ${normalized}`);
      },
    };
    return stmt;
  }
}

const BASE = "https://home-guide.example.test";
const TEST_KEY = "test-service-key-not-real";

function tradesReq(body, headers = {}) {
  return new Request(`${BASE}/api/trades`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** global fetch를 스텁으로 바꾸고, 끝나면 되돌린다. */
async function withFetchStub(stub, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

// ── XML 파싱 ────────────────────────────────────────────────────────────────

test("XML 파싱: CDATA, 콤마 금액, 날짜 패딩, 해제 거래 제외", () => {
  const xml = responseXml([
    itemXml({}),
    itemXml({ dealDay: 20, dealAmount: "61,500", cdealType: "O" }), // 해제
    itemXml({ aptNm: "다른단지", dealMonth: 10, dealDay: 5 }),
  ]);
  const parsed = parseMolitTradesXml(xml);
  assert.equal(parsed.resultCode, "000");
  assert.equal(parsed.totalCount, 3);
  assert.equal(parsed.trades.length, 2); // 해제 1건 제외
  assert.deepEqual(parsed.trades[0], {
    date: "2026-11-03",
    floor: 7,
    priceMan: 59000,
    areaSqm: 75.23,
    aptNm: "무학",
    dong: "봉천동",
    buildYear: 1998,
    jibun: "",
    sggCd: "11620", // 단지 정보 조회용 코드 보존
  });
});

test("XML 파싱: 키 오류 헤더(returnReasonCode)를 읽는다", () => {
  const parsed = parseMolitTradesXml(KEY_ERROR_XML);
  assert.equal(parsed.errorCode, "30");
  assert.equal(parsed.trades.length, 0);
});

// ── 단지명 정규화·매칭 ──────────────────────────────────────────────────────

test("단지명 정규화: 공백·괄호·아파트 접미사 제거", () => {
  assert.equal(normalizeAptName("코스코 수 아파트"), "코스코수");
  assert.equal(normalizeAptName("남현동 센텀아파트(연립)"), "남현동센텀");
  assert.equal(normalizeAptName("무학아파트"), "무학");
});

test("매칭: 정확매칭이 있으면 부분일치는 버린다", () => {
  const trades = parseMolitTradesXml(
    responseXml([
      itemXml({ aptNm: "무학", dealDay: 3 }),
      itemXml({ aptNm: "무학하이츠", dealDay: 10, dealAmount: "80,000" }),
    ]),
  ).trades;
  const matched = matchTradesByName(trades, "무학아파트");
  assert.equal(matched.length, 1);
  assert.equal(matched[0].aptNm, "무학");
});

test("매칭: 정확매칭 없으면 부분일치, 날짜 내림차순·중복 제거·상한", () => {
  const trades = parseMolitTradesXml(
    responseXml([
      itemXml({ aptNm: "센텀", dealMonth: 9, dealDay: 1, dealAmount: "67,000" }),
      itemXml({ aptNm: "센텀", dealMonth: 11, dealDay: 2, dealAmount: "68,500" }),
      itemXml({ aptNm: "센텀", dealMonth: 11, dealDay: 2, dealAmount: "68,500" }), // 중복
      itemXml({ aptNm: "전혀다른단지", dealMonth: 11, dealDay: 9 }),
    ]),
  ).trades;
  const matched = matchTradesByName(trades, "남현동 센텀아파트");
  assert.equal(matched.length, 2);
  assert.equal(matched[0].date, "2026-11-02");
  assert.equal(matched[1].date, "2026-09-01");
  assert.equal(matchTradesByName(trades, "남현동 센텀아파트", 1).length, 1);
});

// ── 구 코드·조회 월 ────────────────────────────────────────────────────────

test("서울 25개 구 코드와 district/address 파싱", () => {
  assert.equal(Object.keys(SEOUL_LAWD_CODES).length, 25);
  assert.equal(SEOUL_LAWD_CODES["동작구"], "11590");
  assert.equal(SEOUL_LAWD_CODES["관악구"], "11620");
  assert.equal(resolveLawdCd("관악구")?.lawdCd, "11620");
  assert.equal(resolveLawdCd("관악")?.lawdCd, "11620");
  assert.equal(resolveLawdCd(undefined, "서울특별시 동작구 사당동 123")?.lawdCd, "11590");
  assert.equal(resolveLawdCd("11620")?.district, "관악구");
  assert.equal(resolveLawdCd(undefined, "동대문구 제기동")?.lawdCd, "11230");
  assert.equal(resolveLawdCd("부산 해운대구", undefined)?.lawdCd, "26350"); // 전국 확장 후 해소
  assert.equal(resolveLawdCd(undefined, undefined), null);
});

test("최근 조회 월 목록 (한국 시간, 연도 경계)", () => {
  assert.deepEqual(recentDealYmds(3, new Date("2026-12-14T00:00:00Z")), [
    "202612",
    "202611",
    "202610",
  ]);
  assert.deepEqual(recentDealYmds(2, new Date("2026-01-05T00:00:00Z")), [
    "202601",
    "202512",
  ]);
});

// ── 기준 거래·괴리 (src/trades.ts) ──────────────────────────────────────────

const sampleTrades = [
  { date: "2026-11-01", floor: 5, priceMan: 57000, areaSqm: 59.38, aptNm: "무학", dong: "봉천동", buildYear: 1998 },
  { date: "2026-08-01", floor: 7, priceMan: 59000, areaSqm: 75.23, aptNm: "무학", dong: "봉천동", buildYear: 1998 },
  { date: "2026-05-01", floor: 3, priceMan: 58000, areaSqm: 74.9, aptNm: "무학", dong: "봉천동", buildYear: 1998 },
];

test("기준 거래: 면적 ±3㎡ 내 최신, 없으면 전체 최신", () => {
  // 75.23㎡ 후보 → 같은 타입 중 최신(2026-08-01), 전체 최신(59타입)이 아니다.
  assert.equal(pickReferenceTrade(sampleTrades, 75.23)?.date, "2026-08-01");
  // ±3㎡ 안에 아무것도 없으면 전체 최신.
  assert.equal(pickReferenceTrade(sampleTrades, 120)?.date, "2026-11-01");
  // 면적 미입력 → 전체 최신.
  assert.equal(pickReferenceTrade(sampleTrades, 0)?.date, "2026-11-01");
  assert.equal(pickReferenceTrade([], 75), null);
});

test("괴리 계산과 부호 표기 (+- 겹침 없음)", () => {
  assert.equal(tradeGapPct(67000, 59000), 13.6);
  assert.equal(tradeGapPct(56000, 59000), -5.1);
  assert.equal(tradeGapPct(59000, 59000), 0);
  assert.equal(tradeGapPct(0, 59000), null);
  assert.equal(tradeGapPct(67000, 0), null);
  assert.equal(formatGapPct(13.6), "+13.6%");
  assert.equal(formatGapPct(-5.1), "-5.1%");
  assert.equal(formatGapPct(0), "0.0%");
  assert.equal(formatGapPct(-0.04), "0.0%");
});

// ── 핸들러 ──────────────────────────────────────────────────────────────────

test("키 없으면 503 TRADE_KEY_NOT_SET + 수동 입력 안내 (게스트 허용)", async () => {
  const res = await handleApiRequest(
    tradesReq({ name: "무학아파트", address: "관악구 봉천동" }),
    {},
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error.code, "TRADE_KEY_NOT_SET");
  assert.match(body.error.message, /직접 입력/);
});

test("입력 검증: 단지명, 구, 개월 수", async () => {
  const env = { MOLIT_SERVICE_KEY: TEST_KEY };
  for (const body of [
    { address: "관악구" },
    { name: "무" },
    { name: "무학아파트" }, // 구 정보 없음
    { name: "무학아파트", district: "동구" }, // 동명 구라 시도 맥락 없이는 확정 불가
    { name: "무학아파트", district: "관악구", months: 25 },
    { name: "무학아파트", district: "관악구", months: 0 },
  ]) {
    const res = await handleApiRequest(tradesReq(body), env);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  // 교차 출처는 라우터가 차단한다.
  const cross = await handleApiRequest(
    tradesReq(
      { name: "무학아파트", district: "관악구" },
      { Origin: "https://evil.example.com" },
    ),
    env,
  );
  assert.equal(cross.status, 403);
});

test("조회 성공: 월별 호출, 정렬, 응답에 키 없음", async () => {
  const urls = [];
  const stub = async (url) => {
    urls.push(new URL(String(url)));
    const ymd = new URL(String(url)).searchParams.get("DEAL_YMD");
    const items =
      ymd === recentDealYmds(2)[0]
        ? [itemXml({ dealDay: 3 }), itemXml({ dealDay: 20, cdealType: "O" })]
        : [itemXml({ dealMonth: 10, dealDay: 5, dealAmount: "58,000" })];
    return new Response(responseXml(items), {
      status: 200,
      headers: { "Content-Type": "application/xml" },
    });
  };
  await withFetchStub(stub, async () => {
    const res = await handleApiRequest(
      tradesReq({ name: "무학아파트", address: "관악구 봉천동", months: 2 }),
      { MOLIT_SERVICE_KEY: TEST_KEY },
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.lawdCd, "11620");
    assert.equal(body.months, 2);
    assert.match(body.source, /국토교통부/);
    assert.ok(body.fetchedAt);
    assert.equal(body.trades.length, 2); // 해제 제외
    assert.ok(body.trades[0].date >= body.trades[1].date);
    assert.ok(!JSON.stringify(body).includes(TEST_KEY), "응답에 키가 있으면 안 된다");
  });
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.searchParams.get("LAWD_CD"), "11620");
    assert.equal(url.searchParams.get("numOfRows"), "1000");
    assert.equal(url.searchParams.get("pageNo"), "1");
    assert.equal(url.searchParams.get("serviceKey"), TEST_KEY);
  }
});

test("업스트림 키 오류는 진단 코드와 함께 502, 키는 새지 않는다", async () => {
  let calls = 0;
  await withFetchStub(
    async () => {
      calls += 1;
      return new Response(KEY_ERROR_XML, { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 12 }),
        { MOLIT_SERVICE_KEY: TEST_KEY },
      );
      assert.equal(res.status, 502);
      const text = await res.text();
      const body = JSON.parse(text);
      assert.equal(body.error.code, "TRADE_UPSTREAM_ERROR");
      assert.match(body.error.message, /조회 권한/);
      assert.doesNotMatch(body.error.message, /30|SERVICE_KEY/);
      assert.equal(body.error.details.diagnostic.stage, "auth");
      assert.equal(body.error.details.diagnostic.returnReasonCode, "30");
      assert.equal(
        body.error.details.diagnostic.errMsg,
        "SERVICE_KEY_IS_NOT_REGISTERED_ERROR",
      );
      assert.equal(body.error.details.diagnostic.lawdCd, "11620");
      assert.ok(!text.includes(TEST_KEY));
      assert.equal(calls, 4, "키 거부면 첫 묶음 뒤 나머지 월은 부르지 않는다");
    },
  );
});

test("Encoding 키를 넣어도 쿼리에는 한 번만 인코딩된다", async () => {
  const urls = [];
  await withFetchStub(
    async (url) => {
      urls.push(String(url));
      return new Response(responseXml([itemXml({})]), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        { MOLIT_SERVICE_KEY: " abc%2Bdef%2Fghi%3D\n" },
      );
      assert.equal(res.status, 200);
    },
  );
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes("serviceKey=abc%2Bdef%2Fghi%3D"));
  assert.ok(!urls[0].includes("%252B"), "이중 인코딩되면 안 된다");
});

test("자료 없음 코드 003은 빈 결과로 처리한다", async () => {
  await withFetchStub(
    async () =>
      new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
<response><header><resultCode>003</resultCode><resultMsg>NO DATA</resultMsg></header>
<body><items></items><totalCount>0</totalCount></body></response>`,
        { status: 200, headers: { "Content-Type": "application/xml" } },
      ),
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        { MOLIT_SERVICE_KEY: TEST_KEY },
      );
      assert.equal(res.status, 200);
      assert.equal((await res.json()).trades.length, 0);
    },
  );
});

test("업스트림 HTTP 오류는 상태·본문 코드 진단과 함께 한 번 재시도한다", async () => {
  let calls = 0;
  await withFetchStub(
    async () => {
      calls += 1;
      return new Response(KEY_ERROR_XML, {
        status: 503,
        headers: { "Content-Type": "application/xml" },
      });
    },
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        { MOLIT_SERVICE_KEY: TEST_KEY },
      );
      assert.equal(res.status, 502);
      const body = await res.json();
      assert.equal(body.error.details.diagnostic.stage, "http");
      assert.equal(body.error.details.diagnostic.httpStatus, 503);
      assert.equal(body.error.details.diagnostic.returnReasonCode, "30");
      assert.equal(calls, 2);
    },
  );
});

test("일부 월만 실패하면 부분 결과를 warnings와 함께 돌려준다", async () => {
  const [currentYmd] = recentDealYmds(2);
  await withFetchStub(
    async (url) => {
      const ymd = new URL(String(url)).searchParams.get("DEAL_YMD");
      if (ymd === currentYmd) {
        return new Response("<html>blocked</html>", {
          status: 403,
          headers: { "Content-Type": "text/html" },
        });
      }
      return new Response(responseXml([itemXml({})]), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 2 }),
        { MOLIT_SERVICE_KEY: TEST_KEY },
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.trades.length, 1);
      assert.equal(body.warnings.failedMonths, 1);
      assert.equal(body.warnings.diagnostic.httpStatus, 403);
      assert.equal(body.warnings.diagnostic.rootTag, "html");
      assert.ok(!JSON.stringify(body).includes(TEST_KEY));
    },
  );
});

test("D1 캐시: 히트하면 업스트림을 다시 부르지 않고, 만료되면 다시 부른다", async () => {
  const db = new FakeTradeCacheD1();
  const env = { DB: db, MOLIT_SERVICE_KEY: TEST_KEY };
  let calls = 0;
  await withFetchStub(
    async () => {
      calls += 1;
      return new Response(responseXml([itemXml({})]), { status: 200 });
    },
    async () => {
      const first = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        env,
      );
      assert.equal(first.status, 200);
      assert.equal(calls, 1);
      assert.equal(db.rows.size, 1);

      const second = await handleApiRequest(
        tradesReq({ name: "무학 아파트", district: "관악구", months: 1 }),
        env,
      );
      assert.equal(second.status, 200);
      assert.equal(calls, 1, "캐시 히트인데 업스트림을 다시 불렀다");
      assert.deepEqual(await second.json(), await first.clone().json());

      // 24시간 지난 캐시는 버리고 다시 조회한다.
      for (const row of db.rows.values()) {
        row.fetched_at = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
      }
      const third = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        env,
      );
      assert.equal(third.status, 200);
      assert.equal(calls, 2);
    },
  );
});

test("캐시 테이블이 없어도(마이그레이션 미적용) 조회는 동작한다", async () => {
  const env = {
    DB: new FakeTradeCacheD1({ missingTable: true }),
    MOLIT_SERVICE_KEY: TEST_KEY,
  };
  await withFetchStub(
    async () => new Response(responseXml([itemXml({})]), { status: 200 }),
    async () => {
      const res = await handleApiRequest(
        tradesReq({ name: "무학아파트", district: "관악구", months: 1 }),
        env,
      );
      assert.equal(res.status, 200);
      assert.equal((await res.json()).trades.length, 1);
    },
  );
});

// ── 클라이언트 헬퍼 ─────────────────────────────────────────────────────────

test("fetchTrades: 성공 매핑과 503 오류 코드 전달", async () => {
  const okFetch = async () =>
    new Response(
      JSON.stringify({
        ok: true,
        trades: sampleTrades,
        source: "국토교통부",
        fetchedAt: "2026-12-14T00:00:00.000Z",
        lawdCd: "11620",
        months: 12,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  const result = await fetchTrades({ name: "무학아파트", district: "관악구" }, okFetch);
  assert.equal(result.trades.length, 3);
  assert.equal(result.lawdCd, "11620");

  const noKeyFetch = async () =>
    new Response(
      JSON.stringify({
        ok: false,
        error: { code: "TRADE_KEY_NOT_SET", message: "키가 아직 등록되지 않았어요." },
      }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  await assert.rejects(
    fetchTrades({ name: "무학아파트", district: "관악구" }, noKeyFetch),
    (err) => err instanceof TradesError && err.code === "TRADE_KEY_NOT_SET",
  );

  const upstreamFetch = async () =>
    new Response(
      JSON.stringify({
        ok: false,
        error: {
          code: "TRADE_UPSTREAM_ERROR",
          message: "공공데이터포털이 인증키를 거부했어요.",
          details: {
            diagnostic: {
              stage: "auth",
              httpStatus: 200,
              returnReasonCode: "30",
              errMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR",
              lawdCd: "11620",
              dealYmd: "202612",
            },
          },
        },
      }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  await assert.rejects(
    fetchTrades({ name: "무학아파트", district: "관악구" }, upstreamFetch),
    (err) =>
      err instanceof TradesError &&
      err.diagnostic?.returnReasonCode === "30" &&
      /조회 권한/.test(formatTradeDiagnostic(err.diagnostic)) &&
      !formatTradeDiagnostic(err.diagnostic).includes("30"),
  );
});

// ── 매칭 경고·법정동·면적 폴백·연립 미지원 ────────────────────────────────

test("부분일치 매칭은 kind=partial로 명시된다", () => {
  const trades = parseMolitTradesXml(
    responseXml([itemXml({ aptNm: "센텀", umdNm: "남현동" })]),
  ).trades;
  const { trades: matched, match } = matchTradesDetailed(
    trades,
    "남현동 센텀아파트",
    30,
    "남현동",
  );
  assert.equal(matched.length, 1);
  assert.equal(match.kind, "partial");
  assert.deepEqual(match.matchedNames, ["센텀"]);
  assert.equal(match.dongStatus, "match");
  const warnings = tradeMatchWarnings({
    result: { trades: matched, match },
    name: "남현동 센텀아파트",
    areaSqm: 75.23,
  });
  assert.ok(warnings.some((w) => w.includes("비슷한 단지")));
});

test("법정동 검사: 같은 동 우선, 없으면 mismatch 표시", () => {
  assert.equal(dongFromAddress("관악구 봉천동 1616-11"), "봉천동");
  assert.equal(dongFromAddress("관악구 남현동 남현3길 63"), "남현동");
  assert.equal(dongFromAddress("관악구"), "");
  const trades = parseMolitTradesXml(
    responseXml([
      itemXml({ aptNm: "무학", umdNm: "신림동", dealDay: 10 }),
      itemXml({ aptNm: "무학", umdNm: "봉천동", dealDay: 3 }),
    ]),
  ).trades;
  const same = matchTradesDetailed(trades, "무학아파트", 30, "봉천동");
  assert.equal(same.trades.length, 1);
  assert.equal(same.trades[0].dong, "봉천동");
  assert.equal(same.match.dongStatus, "match");

  const other = matchTradesDetailed(trades, "무학아파트", 30, "남현동");
  assert.equal(other.trades.length, 2);
  assert.equal(other.match.dongStatus, "mismatch");
  const warnings = tradeMatchWarnings({
    result: other,
    name: "무학아파트",
    areaSqm: 75.23,
  });
  assert.ok(warnings.some((w) => w.includes("다른 동")));
});

test("면적 폴백과 연립·빌라 미지원 경고", () => {
  const info = referenceTradeInfo(sampleTrades, 120);
  assert.equal(info.areaFallback, true);
  assert.equal(referenceTradeInfo(sampleTrades, 75.23).areaFallback, false);
  assert.equal(isNonApartmentName("남현동 센텀아파트(연립)"), true);
  assert.equal(isNonApartmentName("○○빌라"), true);
  assert.equal(isNonApartmentName("무학아파트"), false);
  const warnings = tradeMatchWarnings({
    result: { trades: sampleTrades, match: undefined },
    name: "센텀연립",
    areaSqm: 120,
  });
  assert.ok(warnings.some((w) => w.includes("연립·빌라")));
  assert.ok(warnings.some((w) => w.includes("±3㎡")));
});

test("진단 문구는 코드 없이 사용자 말로 바뀐다", () => {
  for (const d of [
    { stage: "auth", returnReasonCode: "30", errMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR" },
    { stage: "http", httpStatus: 503 },
    { stage: "timeout" },
    { stage: "parse", resultCode: "99" },
  ]) {
    const text = formatTradeDiagnostic(d);
    assert.ok(text.length > 0);
    assert.doesNotMatch(text, /HTTP|응답 코드|SERVICE_KEY|stage|503|99/);
  }
  assert.equal(formatTradeDiagnostic(null), "");
});

test("조회 기간 6/24개월이 서버 호출 수와 응답에 반영된다", async () => {
  for (const months of [6, 24]) {
    let calls = 0;
    await withFetchStub(
      async () => {
        calls += 1;
        return new Response(responseXml([itemXml({})]), { status: 200 });
      },
      async () => {
        const res = await handleApiRequest(
          tradesReq({ name: "무학아파트", address: "관악구 봉천동", months }),
          { MOLIT_SERVICE_KEY: TEST_KEY },
        );
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.months, months);
        assert.equal(body.match.kind, "exact");
        assert.equal(body.match.dongStatus, "match");
        assert.equal(calls, months);
      },
    );
  }
});


test("실거래 단지 제안 집계: 단지·면적형별 묶고 예산 중앙값으로 거른다", () => {
  const trade = (aptNm, dong, priceMan, date, areaSqm = 59.9) => ({
    date, floor: 5, priceMan, areaSqm, aptNm, dong, buildYear: 2000,
  });
  const rows = [{
    district: "관악구",
    trades: [
      trade("가아파트", "봉천동", 50_000, "2026-11-01"),
      trade("가아파트", "봉천동", 52_000, "2026-12-01"),
      trade("가아파트", "봉천동", 90_000, "2026-12-02", 84.9),
      trade("나아파트", "신림동", 95_000, "2026-12-03"),
    ],
  }];
  const all = aggregateDiscoverTrades(rows, 0);
  assert.equal(all.length, 3);
  assert.equal(all[0].name, "가아파트");
  assert.equal(all[0].tradeCount, 2);
  assert.equal(all[0].medianPriceMan, 51_000);
  assert.equal(all[0].latestPriceMan, 52_000);
  const within = aggregateDiscoverTrades(rows, 60_000);
  assert.equal(within.length, 1);
  assert.equal(within[0].areaSqm, 59.9);
});

test("단지 제안 API: 지역 미선택은 서울 전역, 잘못된 지역만 400, 키 없으면 503", async () => {
  const req = (body) => new Request("https://example.com/api/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // 미선택은 400이 아니라 서울 전역 조회로 가서 키 없음 503에 닿는다.
  assert.equal((await handleApiRequest(req({ districts: [] }), {})).status, 503);
  assert.equal((await handleApiRequest(req({ districts: ["서울 전역"] }), {})).status, 503);
  assert.equal((await handleApiRequest(req({ districts: ["없는구"] }), {})).status, 400);
  assert.equal(
    (await handleApiRequest(req({ districts: ["관악구"], budgetMan: 70_000 }), {})).status,
    503,
  );
});

test("단지 제안 API: 서울 전역은 25개 구·최근 2개월로 제한하고 예산으로 좁힌다", async () => {
  const req = (body) => new Request("https://example.com/api/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const lawdCodes = new Set();
  let calls = 0;
  let maxConcurrent = 0;
  let concurrent = 0;
  const db = new FakeTradeCacheD1();
  const body = await withFetchStub(
    async (url) => {
      calls += 1;
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise((r) => setTimeout(r, 1));
      concurrent -= 1;
      const parsed = new URL(String(url));
      lawdCodes.add(parsed.searchParams.get("LAWD_CD"));
      return new Response(
        responseXml([
          itemXml({ aptNm: "예산안단지", dealAmount: "50,000" }),
          itemXml({ aptNm: "예산밖단지", dealAmount: "90,000", excluUseAr: "84.9" }),
        ]),
        { status: 200, headers: { "Content-Type": "application/xml" } },
      );
    },
    async () => {
      const res = await handleApiRequest(
        req({ districts: [], budgetMan: 70_000, months: 6 }),
        { MOLIT_SERVICE_KEY: TEST_KEY, DB: db },
      );
      assert.equal(res.status, 200);
      return res.json();
    },
  );
  assert.deepEqual(body.districts, ["서울 전역"]);
  assert.equal(body.districtCount, 25);
  assert.equal(body.months, 2); // 6개월 요청이어도 전역은 2개월로 제한
  assert.equal(lawdCodes.size, 25);
  assert.equal(calls, 50); // 25개 구 × 2개월
  assert.ok(maxConcurrent <= 4, `동시 호출 ${maxConcurrent} > 4`);
  assert.ok(body.suggestions.length > 0);
  assert.ok(body.suggestions.every((s) => s.medianPriceMan <= 70_000));

  // 두 번째 조회는 전체 캐시로 공공데이터를 다시 때리지 않는다.
  let secondCalls = 0;
  await withFetchStub(
    async () => {
      secondCalls += 1;
      throw new Error("캐시가 있는데 호출하면 안 된다");
    },
    async () => {
      const res = await handleApiRequest(
        req({ districts: [], budgetMan: 70_000, months: 6 }),
        { MOLIT_SERVICE_KEY: TEST_KEY, DB: db },
      );
      assert.equal(res.status, 200);
    },
  );
  assert.equal(secondCalls, 0);
});

/* ---------- 단지 상세 집계: 추세·면적형·평당가 ---------- */

const mkTrade = (date, priceMan, areaSqm = 84.9, floor = 5) => ({
  date,
  floor,
  priceMan,
  areaSqm,
  aptNm: "테스트단지",
  dong: "봉천동",
  buildYear: 2005,
  jibun: "123-4",
});

test("중앙값: 빈 배열은 null, 짝수는 평균 반올림", () => {
  assert.equal(medianMan([]), null);
  assert.equal(medianMan([50_000]), 50_000);
  assert.equal(medianMan([50_000, 52_000]), 51_000);
  assert.equal(medianMan([52_000, 50_000, 60_000]), 52_000);
});

test("월별 추세: 거래 없는 달은 만들지 않는다", () => {
  const points = monthlyTrend([
    mkTrade("2026-11-03", 50_000),
    mkTrade("2026-11-20", 52_000),
    mkTrade("2026-09-10", 48_000),
  ]);
  assert.deepEqual(points, [
    { month: "2026-09", count: 1, medianPriceMan: 48_000 },
    { month: "2026-11", count: 2, medianPriceMan: 51_000 },
  ]);
});

test("추세 비교: 구간 표본 2건 미만이면 변화율 없음", () => {
  const enough = trendComparison([
    mkTrade("2026-11-03", 55_000),
    mkTrade("2026-10-03", 55_000),
    mkTrade("2026-03-03", 50_000),
    mkTrade("2026-02-03", 50_000),
  ]);
  assert.equal(enough.recentCount, 2);
  assert.equal(enough.previousCount, 2);
  assert.equal(enough.changePct, 10);

  const thin = trendComparison([
    mkTrade("2026-11-03", 55_000),
    mkTrade("2026-03-03", 50_000),
    mkTrade("2026-02-03", 50_000),
  ]);
  assert.equal(thin.recentCount, 1);
  assert.equal(thin.changePct, null);

  assert.equal(trendComparison([]).changePct, null);
});

test("면적형별 집계: 정수 ㎡로 묶고 건수·중앙값·최근가·평당가", () => {
  const groups = areaGroupStats([
    mkTrade("2026-11-03", 60_000, 84.97),
    mkTrade("2026-09-03", 58_000, 84.3),
    mkTrade("2026-10-03", 45_000, 59.9),
    mkTrade("2026-08-03", 44_000, 0), // 면적 미상은 그룹 제외
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].areaSqm, 84);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].medianPriceMan, 59_000);
  assert.equal(groups[0].latestPriceMan, 60_000);
  assert.equal(groups[0].latestDate, "2026-11-03");
  assert.ok(groups[0].medianPerPyeongMan > 0);
  assert.equal(groups[1].areaSqm, 59);
});

test("전용 평당가: 면적·가격 없으면 null", () => {
  // 84.9㎡ ≈ 25.68평, 51,360만원 → 약 2,000만원/평
  assert.equal(pricePerPyeongMan(51_360, 84.9), 2_000);
  assert.equal(pricePerPyeongMan(51_360, 0), null);
  assert.equal(pricePerPyeongMan(0, 84.9), null);
});

test("실거래 XML 파싱: 지번을 읽는다", () => {
  const xml = `<response><body><items>${itemXml({}).replace(
    "<sggCd>11620</sggCd>",
    "<jibun>123-4</jibun><sggCd>11620</sggCd>",
  )}</items></body></response>`;
  const parsed = parseMolitTradesXml(xml);
  assert.equal(parsed.trades[0].jibun, "123-4");
});
