/**
 * 청약 읽기 경로 전환(E블록) 테스트 — 저장소 우선, 실패·stale·빈
 * 저장소면 기존 요청 시 조회로 폴백한다. 격리·사라진 공고 제외,
 * 바뀐 필드 숨김, 빈값 채움은 숨기지 않음, 시도 필터를 본다.
 * 네트워크는 fetch 스텁으로 대체한다.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { clearApplyhomeMemoryCacheForTest, handleApiRequest } from "../functions/_lib/api.ts";
import {
  finishApplyhomeRun,
  startApplyhomeRun,
  syncApplyhomeStore,
} from "../functions/_lib/applyhomeStore.ts";
import { createApplyhomeTestDb } from "./applyhomeTestDb.mjs";

clearApplyhomeMemoryCacheForTest();
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const date = (ms) => iso(ms + 9 * 60 * 60 * 1000).slice(0, 10);
const NOW = Date.now();

const notice = (over = {}) => ({
  houseManageNo: "1", pblancNo: "1", category: "apt", categoryLabel: "APT 분양",
  status: "open", statusLabel: "접수 중", receiptDays: 3, name: "예시단지",
  areaName: "서울", address: "서울특별시 예시구 예시동 1", houseTypeName: "민영",
  recruitDate: date(NOW - 5 * DAY), receiptBegin: date(NOW - DAY),
  receiptEnd: date(NOW + 2 * DAY), winnerDate: date(NOW + 9 * DAY),
  contractBegin: date(NOW + 20 * DAY), contractEnd: date(NOW + 22 * DAY),
  totalHouseholds: 100, builder: "예시건설", url: "https://www.applyhome.co.kr/example",
  minPriceMan: 50000, maxPriceMan: 60000, houseTypes: ["084.9800A"],
  houseTypeDetails: [{ type: "084.9800A", households: 50, topAmountMan: 60000 }],
  receiptPhases: [{ id: "rank1_local", label: "1순위 해당지역", begin: date(NOW - DAY), end: date(NOW + 2 * DAY) }],
  ...over,
});
const ALL = new Set(["apt", "remndr", "urbty"]);

async function seed(db, notices, { collectedMs = NOW - 10 * 60 * 1000 } = {}) {
  await syncApplyhomeStore(
    db,
    notices.map((n) => ({ notice: n, mdlFetched: true })),
    { now: iso(collectedMs), completeCategories: ALL },
  );
  const runId = await startApplyhomeRun(db, iso(collectedMs));
  await finishApplyhomeRun(db, runId, {
    finishedAt: iso(collectedMs), status: "ok", apiCalls: 3, failedOps: [],
  });
}

async function call(body, env) {
  clearApplyhomeMemoryCacheForTest();
  return handleApiRequest(req(body), env);
}
function req(body = { scope: "nationwide" }) {
  return new Request("https://example.test/api/applyhome", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// 직접 조회 폴백용 odcloud 스텁: 공고 1건(폴백단지)을 돌려준다.
function stubLiveFetch() {
  const item = {
    HOUSE_MANAGE_NO: "900", PBLANC_NO: "900", HOUSE_NM: "폴백단지",
    SUBSCRPT_AREA_CODE_NM: "서울", HSSPLY_ADRES: "서울특별시 예시구",
    RCRIT_PBLANC_DE: date(NOW - 5 * DAY).replaceAll("-", ""),
    SPSPLY_RCEPT_BGNDE: date(NOW - DAY).replaceAll("-", ""),
    SPSPLY_RCEPT_ENDDE: date(NOW + 2 * DAY).replaceAll("-", ""),
    PRZWNER_PRESNATN_DE: date(NOW + 9 * DAY).replaceAll("-", ""),
    TOT_SUPLY_HSHLDCO: "10",
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const data = u.includes("Mdl") ? [] : [item];
    return new Response(
      JSON.stringify({ data, totalCount: data.length, currentCount: data.length }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  return () => { globalThis.fetch = original; };
}

test("저장소 읽기: 수집 공고·건수·구분별 일정을 돌려준다", async () => {
  const db = createApplyhomeTestDb();
  await seed(db, [
    notice(),
    notice({
      houseManageNo: "2", pblancNo: "2", name: "무순위단지", category: "remndr",
      categoryLabel: "무순위·잔여세대", areaName: "경기",
      receiptBegin: date(NOW + 3 * DAY), receiptEnd: date(NOW + 3 * DAY),
    }),
  ]);
  const res = await call(undefined, { DB: db });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.dataSource, "store");
  // B3: 업스트림 진단은 응답에 싣지 않는다(서버 로그만).
  assert.equal(body.diagnostics, undefined);
  assert.ok(body.collectedAt);
  assert.equal(body.collectDelayed, false);
  assert.equal(body.counts.total, 2);
  assert.equal(body.counts.remndr, 1);
  assert.equal(body.counts.upcoming, 1);
  const apt = body.notices.find((n) => n.name === "예시단지");
  assert.equal(apt.minPriceMan, 50000);
  assert.equal(apt.receiptPhases[0].label, "1순위 해당지역");
  assert.deepEqual(apt.hiddenFields, []);
});

test("시도 조회는 공급지역명으로 거른다", async () => {
  const db = createApplyhomeTestDb();
  await seed(db, [
    notice(),
    notice({ houseManageNo: "2", pblancNo: "2", name: "경기단지", areaName: "경기" }),
  ]);
  const body = await (await call({ sido: "seoul" }, { DB: db })).json();
  assert.equal(body.dataSource, "store");
  assert.equal(body.counts.total, 1);
  assert.equal(body.notices[0].name, "예시단지");
});

test("격리·사라진 공고는 목록에서 빠진다", async () => {
  const db = createApplyhomeTestDb();
  await seed(db, [
    notice(),
    notice({
      houseManageNo: "2", pblancNo: "2", name: "격리단지",
      winnerDate: date(NOW - 2 * DAY), // 발표 < 접수 종료 → 격리
    }),
  ]);
  // 사라진 공고: 다음 수집에서 예시단지만 남긴다.
  await syncApplyhomeStore(db, [{ notice: notice(), mdlFetched: false }], {
    now: iso(NOW), completeCategories: ALL,
  });
  const body = await (await call(undefined, { DB: db })).json();
  assert.equal(body.counts.total, 1);
  assert.equal(body.notices[0].name, "예시단지");
});

test("바뀐 필드는 확인 전까지 비우고, 빈값 채움은 숨기지 않는다", async () => {
  const db = createApplyhomeTestDb();
  // 분양가 빈값으로 수집 → 채움(보강) → 발표일 변경(진짜 변경)
  await seed(db, [notice({ minPriceMan: null, maxPriceMan: null, houseTypes: [], houseTypeDetails: [] })]);
  await syncApplyhomeStore(db, [{ notice: notice(), mdlFetched: true }], {
    now: iso(NOW), completeCategories: ALL,
  });
  await syncApplyhomeStore(
    db,
    [{ notice: notice({ winnerDate: date(NOW + 11 * DAY) }), mdlFetched: false }],
    { now: iso(NOW), completeCategories: ALL },
  );
  const body = await (await call(undefined, { DB: db })).json();
  const apt = body.notices[0];
  assert.equal(apt.minPriceMan, 50000); // 빈값 채움은 보인다
  assert.equal(apt.winnerDate, null); // 진짜 변경은 숨긴다
  assert.deepEqual(apt.hiddenFields, ["winnerDate"]);
});

test("폴백: 저장소가 비었으면 직접 조회하고 숨김 미적용을 알린다", async () => {
  const db = createApplyhomeTestDb();
  const restore = stubLiveFetch();
  try {
    const body = await (
      await call(undefined, { DB: db, MOLIT_SERVICE_KEY: "test-key" })
    ).json();
    assert.equal(body.dataSource, "live");
    assert.equal(body.diagnostics, undefined);
    assert.match(body.note, /직접 조회했어요/);
    assert.ok(body.notices.some((n) => n.name === "폴백단지"));
  } finally {
    restore();
  }
});

test("폴백: 마지막 수집이 24시간을 넘기면 직접 조회한다", async () => {
  const db = createApplyhomeTestDb();
  await seed(db, [notice()], { collectedMs: NOW - 25 * 60 * 60 * 1000 });
  const restore = stubLiveFetch();
  try {
    const body = await (
      await call(undefined, { DB: db, MOLIT_SERVICE_KEY: "test-key" })
    ).json();
    assert.equal(body.dataSource, "live");
    assert.equal(body.diagnostics, undefined);
    assert.ok(body.notices.some((n) => n.name === "폴백단지"));
  } finally {
    restore();
  }
});

test("수집 지연(2시간 초과)은 저장소를 읽되 경고한다", async () => {
  const db = createApplyhomeTestDb();
  await seed(db, [notice()], { collectedMs: NOW - 3 * 60 * 60 * 1000 });
  const body = await (await call(undefined, { DB: db })).json();
  assert.equal(body.dataSource, "store");
  assert.equal(body.collectDelayed, true);
  assert.match(body.note, /수집이 늦어지고/);
});

test("폴백: D1이 없으면 기존 직접 조회 경로 그대로다", async () => {
  const restore = stubLiveFetch();
  try {
    const body = await (
      await call(undefined, { MOLIT_SERVICE_KEY: "test-key" })
    ).json();
    assert.equal(body.dataSource, "live");
    assert.equal(body.diagnostics, undefined);
    assert.ok(body.notices.some((n) => n.name === "폴백단지"));
  } finally {
    restore();
  }
});
