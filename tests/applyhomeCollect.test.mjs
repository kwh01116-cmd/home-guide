/**
 * 청약 수집(B블록) 테스트 — 전국 3개 오퍼레이션 수집, 주택형(Mdl)은
 * 신규·변경만, 무료 한도(서브리퀘스트 최대 35회·주택형 20건 이월),
 * 구분별 일정 보존, 수집 실패 시 저장소 무접촉.
 * 네트워크 없음(fetch 스텁), D1은 node:sqlite + 마이그레이션 0006.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  applyhomeNoticesFromItems,
  applyhomeReceiptPhases,
  collectApplyhome,
} from "../functions/_lib/api.ts";
import {
  APPLYHOME_COLLECT_BUDGET,
  applyhomeCollectMaxSubrequests,
  readApplyhomeRuns,
  readApplyhomeStore,
  syncApplyhomeStore,
} from "../functions/_lib/applyhomeStore.ts";
import { createApplyhomeTestDb } from "./applyhomeTestDb.mjs";

const day = (offset) =>
  new Date(Date.now() + 9 * 60 * 60 * 1000 + offset * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

const aptItem = (over = {}) => ({
  HOUSE_MANAGE_NO: "2026000123",
  PBLANC_NO: "2026000123",
  HOUSE_NM: "예시자이",
  SUBSCRPT_AREA_CODE_NM: "서울",
  HSSPLY_ADRES: "서울특별시 관악구 봉천동 123",
  HOUSE_SECD_NM: "민영",
  RCRIT_PBLANC_DE: day(-3),
  SPSPLY_RCEPT_BGNDE: day(3),
  SPSPLY_RCEPT_ENDDE: day(3),
  GNRL_RNK1_CRSPAREA_RCPTDE: day(4),
  GNRL_RNK1_CRSPAREA_ENDDE: day(4),
  GNRL_RNK1_ETC_AREA_RCPTDE: day(4),
  GNRL_RNK1_ETC_AREA_ENDDE: day(4),
  GNRL_RNK2_CRSPAREA_RCPTDE: day(5),
  GNRL_RNK2_CRSPAREA_ENDDE: day(5),
  GNRL_RNK2_ETC_AREA_RCPTDE: day(5),
  GNRL_RNK2_ETC_AREA_ENDDE: day(5),
  PRZWNER_PRESNATN_DE: day(12),
  CNTRCT_CNCLS_BGNDE: day(20),
  CNTRCT_CNCLS_ENDDE: day(22),
  TOT_SUPLY_HSHLDCO: "500",
  CNSTRCT_ENTRPS_NM: "예시건설",
  PBLANC_URL:
    "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetailView.do?houseManageNo=2026000123",
  ...over,
});

test("구분별 일정 보존: 특별공급·순위×지역이 receiptPhases에 남는다", () => {
  const phases = applyhomeReceiptPhases(aptItem(), "apt");
  assert.deepEqual(
    phases.map((p) => p.id),
    ["special", "rank1_local", "rank1_other", "rank2_local", "rank2_other"],
  );
  assert.equal(phases[0].label, "특별공급");
  // 라이브 파서는 합친 기간만 만들고 receiptPhases를 채우지 않는다.
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", day(0));
  assert.equal(notice.receiptBegin, day(3));
  assert.equal(notice.receiptEnd, day(5));
  assert.equal(notice.receiptPhases, undefined);
});

test("수집: 전국 3개 오퍼레이션, Mdl은 신규·변경만, 호출 수 기록", async () => {
  const db = createApplyhomeTestDb();
  const calls = [];
  const fetchFn = async (url) => {
    const text = decodeURIComponent(String(url));
    calls.push(text);
    if (text.includes("LttotPblancMdl")) {
      return Response.json({
        data: [
          { HOUSE_TY: "084.9800A", SUPLY_HSHLDCO: "19", LTTOT_TOP_AMOUNT: 80000 },
        ],
        totalCount: 1,
      });
    }
    assert.ok(
      !text.includes("SUBSCRPT_AREA_CODE_NM::EQ"),
      "전국 수집은 지역 조건이 없어야 한다",
    );
    if (text.includes("getAPTLttotPblancDetail")) {
      return Response.json({ data: [aptItem()], totalCount: 1 });
    }
    return Response.json({ data: [], totalCount: 0 });
  };
  const env = { DB: db, MOLIT_SERVICE_KEY: "test-key" };
  const first = await collectApplyhome(env, { fetchFn });
  assert.equal(first.status, "ok");
  assert.equal(first.inserted, 1);
  // 목록 3회 + Mdl 1회
  assert.equal(first.apiCalls, 4);
  assert.equal(calls.filter((c) => c.includes("LttotPblancMdl")).length, 1);

  const rows = await readApplyhomeStore(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].notice.minPriceMan, 80000);
  assert.equal(rows[0].notice.receiptPhases.length, 5);
  assert.ok(rows[0].notice.mdlCheckedAt);

  // 두 번째 수집: 바뀐 게 없으면 Mdl을 다시 부르지 않는다
  calls.length = 0;
  const second = await collectApplyhome(env, { fetchFn });
  assert.equal(second.status, "ok");
  assert.equal(second.apiCalls, 3);
  assert.equal(calls.filter((c) => c.includes("LttotPblancMdl")).length, 0);
  assert.equal(second.changedFields, 0);

  const runs = await readApplyhomeRuns(db);
  assert.equal(runs.latest.status, "ok");
  assert.equal(runs.latest.apiCalls, 3);
  assert.ok(runs.lastSuccess.finishedAt);
});

test("무료 한도: 주택형 20건까지만 받고 나머지는 다음 수집으로 이월", async () => {
  const db = createApplyhomeTestDb();
  const items = Array.from({ length: 25 }, (_, i) =>
    aptItem({
      HOUSE_MANAGE_NO: `2026000${100 + i}`,
      PBLANC_NO: `2026000${100 + i}`,
      HOUSE_NM: `예시단지${i}`,
    }),
  );
  const fetchFn = async (url) => {
    const text = decodeURIComponent(String(url));
    if (text.includes("LttotPblancMdl")) {
      return Response.json({
        data: [
          { HOUSE_TY: "084.9800A", SUPLY_HSHLDCO: "19", LTTOT_TOP_AMOUNT: 80000 },
        ],
        totalCount: 1,
      });
    }
    if (text.includes("getAPTLttotPblancDetail")) {
      return Response.json({ data: items, totalCount: items.length });
    }
    return Response.json({ data: [], totalCount: 0 });
  };
  const env = { DB: db, MOLIT_SERVICE_KEY: "test-key" };

  const first = await collectApplyhome(env, { fetchFn });
  assert.equal(first.inserted, 25);
  assert.equal(first.mdlDeferred, 5);
  // 목록 3회 + 주택형 상한 20회. 무료 한도 50 안이다.
  assert.equal(first.apiCalls, 3 + APPLYHOME_COLLECT_BUDGET.mdlLimitPerRun);
  assert.ok(first.apiCalls <= applyhomeCollectMaxSubrequests());
  assert.ok(applyhomeCollectMaxSubrequests() <= 35);
  // D1 쓰기는 batch로 묶인다(공고마다 run 하지 않는다).
  assert.ok(db.stats.batchCalls >= 1);
  assert.ok(db.stats.runCalls <= 4);

  // 다음 수집에서 이월된 5건의 주택형을 이어받는다.
  const second = await collectApplyhome(env, { fetchFn });
  assert.equal(second.mdlDeferred, 0);
  assert.equal(second.apiCalls, 3 + 5);
  const rows = await readApplyhomeStore(db);
  assert.equal(rows.filter((r) => r.notice.mdlCheckedAt).length, 25);
});

test("수집 실패: 저장소를 건드리지 않고 실패 작업을 기록한다", async () => {
  const db = createApplyhomeTestDb();
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", day(0));
  await syncApplyhomeStore(db, [{ notice, mdlFetched: false }], {
    now: "2026-12-20T00:00:00.000Z",
    completeCategories: new Set(["apt"]),
  });
  const result = await collectApplyhome(
    { DB: db, MOLIT_SERVICE_KEY: "test-key" },
    { fetchFn: async () => new Response("down", { status: 502 }) },
  );
  assert.equal(result.status, "error");
  assert.equal(result.failedOps.length, 3);
  const rows = await readApplyhomeStore(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].missingSince, null);
});

test("수집 전제 없음: D1·키가 없으면 수집하지 않는다", async () => {
  const noDb = await collectApplyhome(
    { MOLIT_SERVICE_KEY: "test-key" },
    { fetchFn: async () => { throw new Error("부르면 안 된다"); } },
  );
  assert.equal(noDb.status, "error");
  assert.deepEqual(noDb.failedOps, ["D1 바인딩 없음"]);

  const db = createApplyhomeTestDb();
  const noKey = await collectApplyhome(
    { DB: db },
    { fetchFn: async () => { throw new Error("부르면 안 된다"); } },
  );
  assert.equal(noKey.status, "error");
  assert.deepEqual(noKey.failedOps, ["수집 키 미설정"]);
});
