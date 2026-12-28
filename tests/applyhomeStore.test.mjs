/**
 * 청약 수집 저장소(A블록) 테스트 — 마이그레이션 0006, 동기화·변경
 * 숨김·격리·사라진 공고, 무료 한도 예산(batch·주택형 상한),
 * 수집 신선도 판정. 네트워크 없음. 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  APPLYHOME_COLLECT_BUDGET,
  applyhomeCollectMaxSubrequests,
  readApplyhomeStore,
  syncApplyhomeStore,
  toPublicApplyhomeNotice,
} from "../functions/_lib/applyhomeStore.ts";
import { collectFreshness, kstDateTimeLabel } from "../src/cheongyak.ts";
import { createApplyhomeTestDb } from "./applyhomeTestDb.mjs";

const notice = (over = {}) => ({
  houseManageNo: "1", pblancNo: "1", category: "apt", categoryLabel: "APT 분양",
  status: "open", statusLabel: "접수 중", receiptDays: 3, name: "예시단지",
  areaName: "서울", address: "서울특별시 예시구 예시동 1", houseTypeName: "",
  recruitDate: "2026-12-10", receiptBegin: "2026-12-15",
  receiptEnd: "2026-12-17", winnerDate: "2026-12-24",
  contractBegin: "2027-01-05", contractEnd: "2027-01-07",
  totalHouseholds: 100, builder: "예시건설", url: null,
  minPriceMan: 50000, maxPriceMan: 60000, houseTypes: ["084.9800A"],
  houseTypeDetails: [{ type: "084.9800A", households: 50, topAmountMan: 60000 }],
  receiptPhases: [{ label: "1순위", begin: "2026-12-15", end: "2026-12-17" }],
  ...over,
});

const NOW = "2026-12-26T00:00:00.000Z";
const LATER = "2026-12-26T00:30:00.000Z";
const ALL = new Set(["apt", "remndr", "urbty"]);

test("마이그레이션 0006: 테이블 3개가 생긴다", () => {
  const db = createApplyhomeTestDb();
  const names = db.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((row) => row.name);
  assert.deepEqual(names, [
    "applyhome_changes",
    "applyhome_notices",
    "applyhome_runs",
    "sqlite_sequence",
  ]);
});

test("동기화: 신규 삽입 후 그대로 읽힌다", async () => {
  const db = createApplyhomeTestDb();
  const summary = await syncApplyhomeStore(
    db,
    [{ notice: notice(), mdlFetched: true }],
    { now: NOW, completeCategories: ALL },
  );
  assert.equal(summary.inserted, 1);
  const rows = await readApplyhomeStore(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].notice.name, "예시단지");
  assert.equal(rows[0].notice.mdlCheckedAt, NOW);
  assert.equal(rows[0].missingSince, null);
});

test("변경 감지: 바뀐 필드는 확인 전까지 공개 응답에서 비운다", async () => {
  const db = createApplyhomeTestDb();
  await syncApplyhomeStore(db, [{ notice: notice(), mdlFetched: true }], {
    now: NOW,
    completeCategories: ALL,
  });
  const summary = await syncApplyhomeStore(
    db,
    [{ notice: notice({ winnerDate: "2026-12-26" }), mdlFetched: false }],
    { now: LATER, completeCategories: ALL },
  );
  assert.equal(summary.changedFields, 1);
  const [row] = await readApplyhomeStore(db);
  assert.deepEqual(row.hiddenFields, ["winnerDate"]);
  const pub = toPublicApplyhomeNotice(row);
  assert.equal(pub.winnerDate, null);
  assert.deepEqual(pub.hiddenFields, ["winnerDate"]);
  // 주택형 정보는 Mdl을 안 받았어도 저장된 값을 이어받는다.
  assert.equal(pub.minPriceMan, 50000);
});

test("격리: 발표일이 접수 종료보다 빠르면 사유와 함께 저장된다", async () => {
  const db = createApplyhomeTestDb();
  const summary = await syncApplyhomeStore(
    db,
    [{ notice: notice({ winnerDate: "2026-12-16" }), mdlFetched: true }],
    { now: NOW, completeCategories: ALL },
  );
  assert.equal(summary.quarantined, 1);
  const [row] = await readApplyhomeStore(db);
  assert.match(row.quarantineReason, /당첨자 발표일이 접수 종료일보다 빠름/);
});

test("사라진 공고: 온전히 수집된 유형에서만 missing_since를 찍는다", async () => {
  const db = createApplyhomeTestDb();
  await syncApplyhomeStore(db, [{ notice: notice(), mdlFetched: true }], {
    now: NOW,
    completeCategories: ALL,
  });
  // apt 수집이 불완전하면 사라진 것으로 단정하지 않는다.
  let summary = await syncApplyhomeStore(db, [], {
    now: LATER,
    completeCategories: new Set(["remndr"]),
  });
  assert.equal(summary.missingMarked, 0);
  summary = await syncApplyhomeStore(db, [], {
    now: LATER,
    completeCategories: ALL,
  });
  assert.equal(summary.missingMarked, 1);
  const [row] = await readApplyhomeStore(db);
  assert.equal(row.missingSince, LATER);
});

test("무료 한도: 공고 120건 동기화가 batch 몇 회로 끝난다", async () => {
  const db = createApplyhomeTestDb();
  const inputs = Array.from({ length: 120 }, (_, i) => ({
    notice: notice({ houseManageNo: String(i + 1), pblancNo: String(i + 1) }),
    mdlFetched: true,
  }));
  const summary = await syncApplyhomeStore(db, inputs, {
    now: NOW,
    completeCategories: ALL,
  });
  assert.equal(summary.inserted, 120);
  // batch 1회 = D1 쿼리 한도에서 1개. 100문장씩이면 2회면 된다.
  assert.ok(db.stats.batchCalls <= 2, `batchCalls=${db.stats.batchCalls}`);
  assert.equal(db.stats.runCalls, 0);

  // 같은 내용을 다시 동기화하면(주택형은 다시 안 받음) upsert 없이
  // last_seen_at만 갱신한다.
  const before = { ...db.stats };
  const againInputs = inputs.map((input) => ({ ...input, mdlFetched: false }));
  const again = await syncApplyhomeStore(db, againInputs, {
    now: LATER,
    completeCategories: ALL,
  });
  assert.equal(again.updated, 120);
  assert.equal(again.changedFields, 0);
  const batchStatements = db.stats.batchStatements - before.batchStatements;
  // 120키 묶음 UPDATE 3문장(50키씩)뿐이어야 한다.
  assert.ok(batchStatements <= 3, `batchStatements=${batchStatements}`);
  const rows = await readApplyhomeStore(db);
  assert.equal(rows[0].lastSeenAt, LATER);
});

test("무료 한도 예산: 서브리퀘스트 최대치가 한도 안에 있다", () => {
  assert.equal(APPLYHOME_COLLECT_BUDGET.mdlLimitPerRun, 20);
  assert.equal(applyhomeCollectMaxSubrequests(), 35);
  assert.ok(
    applyhomeCollectMaxSubrequests() <
      APPLYHOME_COLLECT_BUDGET.freeSubrequestLimit,
  );
});

test("수집 신선도: 2시간·24시간 경계와 기록 없음", () => {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const ago = (hours) => new Date(now - hours * 3600 * 1000).toISOString();
  assert.equal(collectFreshness(ago(1), now), "fresh");
  assert.equal(collectFreshness(ago(2), now), "fresh");
  assert.equal(collectFreshness(ago(3), now), "delayed");
  assert.equal(collectFreshness(ago(25), now), "stale");
  assert.equal(collectFreshness(null, now), "never");
  assert.equal(collectFreshness("깨진값", now), "never");
  assert.equal(kstDateTimeLabel("2026-12-26T00:30:00.000Z"), "12.26 09:30");
  assert.equal(kstDateTimeLabel(null), null);
});
