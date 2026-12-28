/**
 * C3 API 속도 테스트 — 월 원본 캐시 공유(trades↔discover, rents→wolse),
 * 동시 호출 상한, stale-while-revalidate, 부분 실패 warnings, D1 batch.
 * 네트워크는 global fetch 스텁, D1은 batch 지원 가짜로 대체한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import { handleApiRequest, recentDealYmds } from "../functions/_lib/api.ts";

const TEST_KEY = "test-service-key-not-real";

class FakeD1 {
  constructor() {
    this.rows = new Map();
    this.batches = 0;
  }
  prepare(sql) {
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
        throw new Error(`FakeD1: 모르는 쿼리: ${normalized}`);
      },
      async run() {
        if (normalized.startsWith("insert into trade_cache")) {
          db.rows.set(args[0], { payload_json: args[1], fetched_at: args[2] });
          return { success: true };
        }
        if (normalized.startsWith("create")) return { success: true };
        throw new Error(`FakeD1: 모르는 쿼리: ${normalized}`);
      },
      _sql: normalized,
    };
    return stmt;
  }
  async batch(stmts) {
    this.batches += 1;
    const out = [];
    for (const stmt of stmts) {
      out.push(
        stmt._sql.startsWith("select")
          ? { results: [(await stmt.first())].filter(Boolean) }
          : await stmt.run(),
      );
    }
    return out;
  }
}

function tradeItem() {
  return `<item><aptNm>무학</aptNm><buildYear>1998</buildYear><dealAmount>59,000</dealAmount><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>3</dealDay><excluUseAr>75.23</excluUseAr><floor>7</floor><sggCd>11620</sggCd><umdNm>봉천동</umdNm><jibun>1-1</jibun></item>`;
}
function rentItem(monthlyRent = 50) {
  return `<item><aptNm>무학</aptNm><buildYear>1998</buildYear><deposit>30,000</deposit><monthlyRent>${monthlyRent}</monthlyRent><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>3</dealDay><excluUseAr>75.23</excluUseAr><floor>7</floor><umdNm>봉천동</umdNm><jibun>1-1</jibun><contractType>신규</contractType></item>`;
}
function xml(items) {
  return `<?xml version="1.0"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items}</items><totalCount>1</totalCount></body></response>`;
}

async function withFetchStub(stub, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

function req(path, body) {
  return new Request(`https://example.com${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("C3: trades가 받아 둔 월 원본을 discover가 재사용한다(상류 0건)", async () => {
  const db = new FakeD1();
  const env = { DB: db, MOLIT_SERVICE_KEY: TEST_KEY };
  let calls = 0;
  await withFetchStub(
    async () => {
      calls += 1;
      return new Response(xml(tradeItem()), { status: 200 });
    },
    async () => {
      const trades = await handleApiRequest(
        req("/api/trades", { name: "무학아파트", district: "관악구", months: 6 }),
        env,
      );
      assert.equal(trades.status, 200);
      assert.equal(calls, 6);
      const discover = await handleApiRequest(
        req("/api/discover", { districts: ["관악구"], budgetMan: 0, months: 6 }),
        env,
      );
      assert.equal(discover.status, 200);
      assert.equal(calls, 6, "discover가 월 원본을 재사용하지 않고 다시 불렀다");
      assert.ok((await discover.json()).suggestions.length > 0);
    },
  );
  // 월 원본 읽기·쓰기는 batch로 묶인다.
  assert.ok(db.batches >= 2, `D1 batch 사용 횟수 ${db.batches}`);
});

test("C3: wolse가 rents-month 원본을 재사용한다(상류 0건)", async () => {
  const db = new FakeD1();
  const env = { DB: db, MOLIT_SERVICE_KEY: TEST_KEY };
  let calls = 0;
  await withFetchStub(
    async () => {
      calls += 1;
      return new Response(xml(rentItem()), { status: 200 });
    },
    async () => {
      const rents = await handleApiRequest(
        req("/api/rents", { districts: ["관악구", "동작구"], budgetMan: 0, months: 3 }),
        env,
      );
      assert.equal(rents.status, 200);
      assert.equal(calls, 6);
      const wolse = await handleApiRequest(
        req("/api/wolse", { districts: ["관악구", "동작구"], months: 3 }),
        env,
      );
      assert.equal(wolse.status, 200);
      assert.equal(calls, 6, "wolse가 rents-month를 재사용하지 않고 다시 불렀다");
      const body = await wolse.json();
      assert.equal(body.stats.length, 2);
    },
  );
});

test("C3: 구·월 6건은 동시 4개 웨이브로 쪼개지지 않는다", async () => {
  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: TEST_KEY };
  let concurrent = 0;
  let maxConcurrent = 0;
  await withFetchStub(
    async () => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise((r) => setTimeout(r, 20));
      concurrent -= 1;
      return new Response(xml(rentItem()), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        req("/api/rents", { districts: ["관악구", "동작구"], budgetMan: 0, months: 3 }),
        env,
      );
      assert.equal(res.status, 200);
    },
  );
  assert.ok(maxConcurrent > 4, `동시 호출 ${maxConcurrent} — 옛 상한 4에 묶여 있다`);
  assert.ok(maxConcurrent <= 8, `동시 호출 ${maxConcurrent} > 8`);
});

test("C3 SWR: 만료 직후 월 원본은 stale 표시로 먼저 답하고 백그라운드 갱신한다", async () => {
  const db = new FakeD1();
  const env = { DB: db, MOLIT_SERVICE_KEY: TEST_KEY };
  // 관악구 최근 3개월 rents-month를 30시간 전(TTL 24h 초과, 유예 48h 안)으로 심는다.
  const staleAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
  const rentRow = {
    date: "2026-11-03", floor: 7, depositMan: 30000, monthlyRentMan: 0,
    areaSqm: 75.23, aptNm: "무학", dong: "봉천동", buildYear: 1998,
    jibun: "1-1", contractType: "신규", contractTerm: "", useRRRight: "",
    preDepositMan: null, preMonthlyRentMan: null,
  };
  for (const dealYmd of recentDealYmds(3)) {
    db.rows.set(`rents-month:v1:11620:${dealYmd}`, {
      payload_json: JSON.stringify({ fetchedAt: staleAt, rents: [rentRow] }),
      fetched_at: staleAt,
    });
  }
  let calls = 0;
  const background = [];
  const ctx = { waitUntil: (p) => background.push(p) };
  const body = await withFetchStub(
    async () => {
      calls += 1;
      return new Response(xml(rentItem()), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        req("/api/rents", { districts: ["관악구"], budgetMan: 0, months: 3 }),
        env,
        ctx,
      );
      assert.equal(res.status, 200);
      return res.json();
    },
  );
  // 응답은 낡은 원본으로 나갔음을 숨기지 않는다.
  assert.equal(body.stale, true);
  assert.ok(body.suggestions.length > 0);
  // 백그라운드 갱신이 예약됐고, 끝나면 월 원본이 새로워진다.
  assert.equal(background.length, 3);
  await Promise.all(background);
  assert.equal(calls, 3);
  for (const dealYmd of recentDealYmds(3)) {
    const row = db.rows.get(`rents-month:v1:11620:${dealYmd}`);
    assert.ok(Date.parse(row.fetched_at) > Date.parse(staleAt));
  }
});

test("C3 SWR 없음: waitUntil이 없으면 만료 원본을 쓰지 않고 콜드 조회한다", async () => {
  const db = new FakeD1();
  const env = { DB: db, MOLIT_SERVICE_KEY: TEST_KEY };
  const staleAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
  for (const dealYmd of recentDealYmds(3)) {
    db.rows.set(`rents-month:v1:11620:${dealYmd}`, {
      payload_json: JSON.stringify({ fetchedAt: staleAt, rents: [] }),
      fetched_at: staleAt,
    });
  }
  let calls = 0;
  const body = await withFetchStub(
    async () => {
      calls += 1;
      return new Response(xml(rentItem()), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        req("/api/rents", { districts: ["관악구"], budgetMan: 0, months: 3 }),
        env,
      );
      assert.equal(res.status, 200);
      return res.json();
    },
  );
  assert.equal(calls, 3);
  assert.equal(body.stale, false);
});

test("C3 부분 실패: 빠진 구를 warnings에 정직하게 드러낸다", async () => {
  const env = { DB: new FakeD1(), MOLIT_SERVICE_KEY: TEST_KEY };
  await withFetchStub(
    async (url) => {
      const lawd = new URL(String(url)).searchParams.get("LAWD_CD");
      if (lawd === "11590") {
        // 동작구는 계속 403 — 재시도해도 빠진다.
        return new Response("<html>blocked</html>", { status: 403 });
      }
      return new Response(xml(rentItem(0)), { status: 200 });
    },
    async () => {
      const res = await handleApiRequest(
        req("/api/rents", { districts: ["관악구", "동작구"], budgetMan: 0, months: 3 }),
        env,
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.warnings.failedMonths, 3);
      assert.deepEqual(body.warnings.failedDistricts, ["동작구"]);
      assert.ok(body.suggestions.length > 0, "성공한 구 결과는 보여줘야 한다");
      assert.ok(
        body.suggestions.every((s) => s.district === "관악구"),
        "빠진 구 단지가 결과에 섞였다",
      );
    },
  );
});
