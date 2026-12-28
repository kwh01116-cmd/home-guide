/**
 * 월세 구별 집계 테스트 — src/wolse.ts 순수 집계·fetch 헬퍼와
 * POST /api/wolse 핸들러(가짜 D1 + 업스트림 fetch 목).
 * 금액 단위는 만원.
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateWolseByDistrict,
  fetchWolseStats,
  WolseError,
} from "../src/wolse.ts";
import { handleApiRequest } from "../functions/_lib/api.ts";

const rent = (depositMan, monthlyRentMan, areaSqm, extra = {}) => ({
  depositMan,
  monthlyRentMan,
  areaSqm,
  aptNm: "행복아파트",
  dong: "봉천동",
  contractType: "신규",
  ...extra,
});

test("구별 집계: 월세만 분리해 중앙값·보증금/면적 구간 분포를 낸다", () => {
  const [gwanak, dongjak] = aggregateWolseByDistrict([
    {
      district: "관악구",
      rents: [
        rent(500, 50, 33),
        rent(1_000, 60, 40), // 보증금·면적 구간 상한 경계
        rent(3_000, 70, 59),
        rent(5_000, 80, 60),
        rent(8_000, 90, 84),
        rent(10_000, 100, 85),
        rent(15_000, 120, 114),
        rent(2_000, 65, 0, { contractType: "갱신" }), // 면적 미상·갱신
        rent(30_000, 0, 59), // 전세 — 월세 중앙값에 섞이면 안 된다
        rent(32_000, 0, 59),
      ],
    },
    { district: "동작구", rents: [] },
  ]);

  assert.equal(gwanak.wolseCount, 8);
  assert.equal(gwanak.wolseNewCount, 7);
  assert.equal(gwanak.jeonseCount, 2);
  assert.equal(gwanak.medianMonthlyRentMan, 75);
  assert.equal(gwanak.medianDepositMan, 4_000);
  assert.deepEqual(
    gwanak.depositBuckets.map((b) => [b.id, b.count, b.sharePct]),
    [
      ["deposit_le_1000", 2, 25],
      ["deposit_1000_5000", 3, 37.5],
      ["deposit_5000_10000", 2, 25],
      ["deposit_gt_10000", 1, 12.5],
    ],
  );
  assert.equal(gwanak.depositBuckets[0].medianMonthlyRentMan, 55);
  assert.equal(gwanak.depositBuckets[0].medianDepositMan, 750);
  assert.deepEqual(
    gwanak.areaBuckets.map((b) => b.count),
    [2, 2, 2, 1],
  );
  assert.equal(gwanak.areaBuckets[1].medianMonthlyRentMan, 75); // 70, 80
  assert.equal(gwanak.unknownAreaCount, 1);

  // 월세 0건인 구도 사라지지 않고 null 중앙값으로 남는다.
  assert.equal(dongjak.wolseCount, 0);
  assert.equal(dongjak.medianMonthlyRentMan, null);
  assert.equal(dongjak.medianDepositMan, null);
  assert.ok(dongjak.depositBuckets.every((b) => b.count === 0 && b.sharePct === 0));
  assert.equal(dongjak.conversion.ratePct, null);
  assert.equal(dongjak.conversion.sampleCount, 0);
  // 실패 정보 없으면 실제 0건(ok), 일부 실패면 partial, 전부 실패면 missing
  assert.equal(dongjak.dataStatus, "ok");
  const [partial, missing] = aggregateWolseByDistrict([
    { district: "강동구", rents: [], totalMonths: 2, failedMonths: 1 },
    { district: "송파구", rents: [], totalMonths: 2, failedMonths: 2 },
  ]);
  assert.equal(partial.dataStatus, "partial");
  assert.equal(missing.dataStatus, "missing");
});

test("전월세전환율: 같은 단지·면적형 전세 중앙값 대비, 극단값은 제외", () => {
  const rows = [
    {
      district: "관악구",
      rents: [
        // 행복 59㎡: 신규 전세 3억·3.2억 → 중앙값 3.1억 (갱신 2억은 기준에서 제외)
        rent(30_000, 0, 59),
        rent(32_000, 0, 59),
        rent(20_000, 0, 59, { contractType: "갱신" }),
        rent(1_000, 100, 59, { aptNm: "행복" }), // 이름 정규화로 같은 단지
        rent(6_000, 100, 59),
        rent(31_000, 50, 59), // 분모 0 → 제외
        rent(30_500, 10, 59), // 분모 500만 < 1,000만 → 제외
        // 다른단지 84㎡: 전세 5억, 월세 보증금 1억·월 150만
        rent(50_000, 0, 84, { aptNm: "다른단지", dong: "신림동" }),
        rent(10_000, 150, 84, { aptNm: "다른단지", dong: "신림동" }),
        // 전세 기준이 없는 단지의 월세는 표본에도 제외에도 안 들어간다
        rent(1_000, 80, 33, { aptNm: "기준없음", dong: "신림동" }),
      ],
    },
  ];
  // 전환율: 1200/30000=4%, 1200/25000=4.8%, 1800/40000=4.5% → 중앙값 4.5%
  const [stat] = aggregateWolseByDistrict(rows, { minConversionSample: 3 });
  assert.equal(stat.conversion.ratePct, 4.5);
  assert.equal(stat.conversion.sampleCount, 3);
  assert.equal(stat.conversion.excludedCount, 2);

  // 기본 최소 표본(10건) 미만이면 null + 표본수만 남는다.
  const [strict] = aggregateWolseByDistrict(rows);
  assert.equal(strict.conversion.ratePct, null);
  assert.equal(strict.conversion.sampleCount, 3);
  assert.equal(strict.conversion.minSample, 10);
});

test("fetchWolseStats: 요청 본문과 응답 파싱, 오류 변환", async () => {
  let seen;
  const ok = await fetchWolseStats(
    { districts: ["관악구"], months: 6 },
    async (path, init) => {
      seen = { path, body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          ok: true,
          status: "ok",
          stats: [{ district: "관악구", wolseCount: 3 }],
          source: "출처",
          applyUrl: "https://example.test/apply",
          fetchedAt: "2026-12-15T00:00:00.000Z",
          districts: ["관악구"],
          districtCount: 1,
          months: 6,
          requestedMonths: 6,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  assert.equal(seen.path, "/api/wolse");
  assert.deepEqual(seen.body, { districts: ["관악구"], months: 6 });
  assert.equal(ok.stats[0].wolseCount, 3);
  assert.equal(ok.months, 6);

  await assert.rejects(
    fetchWolseStats({}, async () =>
      new Response(
        JSON.stringify({
          ok: false,
          error: { code: "VALIDATION_ERROR", message: "기간 오류" },
        }),
        { status: 400 },
      ),
    ),
    (err) => err instanceof WolseError && err.code === "VALIDATION_ERROR" && err.status === 400,
  );
  await assert.rejects(
    fetchWolseStats({}, async () => {
      throw new Error("down");
    }),
    (err) => err instanceof WolseError && err.code === "NETWORK_ERROR",
  );
});

/* ------------------------------------------------------------------ */
/* 핸들러 (POST /api/wolse)                                            */
/* ------------------------------------------------------------------ */

class FakeD1 {
  constructor() {
    this.tradeCache = new Map();
  }
  prepare(sql) {
    const db = this;
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    let args = [];
    const stmt = {
      bind(...values) {
        args = values;
        return stmt;
      },
      async first() {
        if (normalized.startsWith("select payload_json, fetched_at from trade_cache")) {
          const row = db.tradeCache.get(args[0]);
          return row ? { ...row } : null;
        }
        throw new Error(`FakeD1: 모르는 쿼리: ${normalized}`);
      },
      async run() {
        if (normalized.startsWith("insert into trade_cache")) {
          const [cacheKey, payloadJson, fetchedAt] = args;
          db.tradeCache.set(cacheKey, {
            cache_key: cacheKey,
            payload_json: payloadJson,
            fetched_at: fetchedAt,
          });
          return { success: true };
        }
        throw new Error(`FakeD1: 모르는 쿼리: ${normalized}`);
      },
    };
    return stmt;
  }
}

const BASE = "https://home-guide.example.test";
const req = (body) =>
  new Request(`${BASE}/api/wolse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function rentXml(items) {
  const body = items
    .map(
      (i) => `<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>3</dealDay>` +
        `<deposit>${i.deposit}</deposit><monthlyRent>${i.monthly}</monthlyRent>` +
        `<excluUseAr>${i.area}</excluUseAr><aptNm>행복아파트</aptNm><umdNm>봉천동</umdNm>` +
        `<buildYear>2005</buildYear><jibun>1-1</jibun><floor>5</floor>` +
        `<contractType>신규</contractType><contractTerm>202611~202811</contractTerm></item>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><response><header>` +
    `<resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body>` +
    `<items>${body}</items><totalCount>${items.length}</totalCount></body></response>`
  );
}

const MONTH_ITEMS = [
  { deposit: 1_000, monthly: 60, area: 59 },
  { deposit: 3_000, monthly: 80, area: 84 },
  { deposit: 30_000, monthly: 0, area: 59 }, // 전세
];

async function withUpstream(handler, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    const call = {
      lawdCd: parsed.searchParams.get("LAWD_CD"),
      dealYmd: parsed.searchParams.get("DEAL_YMD"),
    };
    calls.push(call);
    return handler(call);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const okXml = () =>
  new Response(rentXml(MONTH_ITEMS), {
    status: 200,
    headers: { "Content-Type": "application/xml" },
  });

test("핸들러: 구별 집계 + 전체/구·월 캐시 재사용", async () => {
  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: "test-key" };
  await withUpstream(okXml, async (calls) => {
    const res = await handleApiRequest(
      req({ districts: ["관악구", "동작구"], months: 2 }),
      env,
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.deepEqual(body.districts, ["관악구", "동작구"]);
    assert.equal(body.months, 2);
    assert.equal(body.stats.length, 2);
    // 구·월마다 월세 2건 × 2개월
    assert.equal(body.stats[0].wolseCount, 4);
    assert.equal(body.stats[0].jeonseCount, 2);
    assert.equal(body.stats[0].medianMonthlyRentMan, 70);
    assert.equal(calls.length, 4);

    // 같은 요청은 전체 캐시로 — 업스트림 재호출 없음
    const again = await handleApiRequest(
      req({ districts: ["관악구", "동작구"], months: 2 }),
      env,
    );
    assert.equal((await again.json()).stats[0].wolseCount, 4);
    assert.equal(calls.length, 4);

    // 기간만 바꿔도 구·월 원본 캐시로 — 업스트림 재호출 없음
    const shorter = await handleApiRequest(
      req({ districts: ["관악구", "동작구"], months: 1 }),
      env,
    );
    assert.equal((await shorter.json()).stats[0].wolseCount, 2);
    assert.equal(calls.length, 4);
  });
});

test("핸들러: 넓은 지역은 최근 2개월로 줄이고, 서울 전역은 25개 구", async () => {
  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: "test-key" };
  await withUpstream(okXml, async (calls) => {
    const wide = await handleApiRequest(
      req({ districts: ["관악구", "동작구", "서초구", "강남구"], months: 12 }),
      env,
    );
    const wideBody = await wide.json();
    assert.equal(wideBody.months, 2);
    assert.equal(wideBody.requestedMonths, 12);
    assert.match(wideBody.note, /최근 2개월/);
    assert.equal(calls.length, 8); // 4개 구 × 2개월

    // 빈 본문은 조용히 서울 전역으로 조회하지 않는다(B3). 서울 전역은 명시한다.
    const empty = await handleApiRequest(req({}), env);
    assert.equal(empty.status, 400);
    const all = await handleApiRequest(req({ sido: "seoul" }), env);
    const allBody = await all.json();
    assert.equal(allBody.districtCount, 25);
    assert.equal(allBody.stats.length, 25);
    assert.equal(allBody.months, 2);
    assert.ok(allBody.stats.every((s) => s.wolseCount === 4));
  });
});

test("핸들러: 키 없음·활용신청 필요·검증 오류", async () => {
  const noKey = await handleApiRequest(req({ districts: ["관악구"] }), {
    DB: new FakeD1(),
  });
  const noKeyBody = await noKey.json();
  assert.equal(noKey.status, 200);
  assert.equal(noKeyBody.status, "key_not_set");
  assert.equal(noKeyBody.stats[0].wolseCount, 0);
  assert.equal(noKeyBody.stats[0].medianMonthlyRentMan, null);

  const authXml = () =>
    new Response(
      `<?xml version="1.0"?><OpenAPI_ServiceResponse><cmmMsgHeader>` +
        `<errMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</errMsg>` +
        `<returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`,
      { status: 200, headers: { "Content-Type": "application/xml" } },
    );
  await withUpstream(authXml, async () => {
    const res = await handleApiRequest(req({ districts: ["관악구"], months: 1 }), {
      DB: new FakeD1(),
      MOLIT_SERVICE_KEY: "test-key",
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.status, "not_registered");
    assert.match(body.applyUrl, /data\.go\.kr/);
  });

  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: "test-key" };
  for (const bad of [
    { districts: ["없는구"] },
    { districts: "관악구" },
    { districts: ["관악구"], months: 13 },
    { districts: ["관악구"], months: 0 },
  ]) {
    const res = await handleApiRequest(req(bad), env);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test("핸들러: 일부 구·월 실패는 warnings로 드러내고 나머지는 집계", async () => {
  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: "test-key" };
  await withUpstream(
    (call) =>
      call.lawdCd === "11590" // 동작구만 업스트림 오류
        ? new Response("upstream down", { status: 500 })
        : okXml(),
    async () => {
      const res = await handleApiRequest(
        req({ districts: ["관악구", "동작구"], months: 1 }),
        env,
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, "ok");
      assert.equal(body.warnings.failedMonths, 1);
      assert.equal(body.stats[0].wolseCount, 2);
      assert.equal(body.stats[0].dataStatus, "ok");
      assert.equal(body.stats[1].wolseCount, 0);
      // 전부 실패한 구의 0건은 실제 0이 아니라 조회 결측이다
      assert.equal(body.stats[1].dataStatus, "missing");
      assert.equal(body.stats[1].failedMonths, 1);
    },
  );
});
