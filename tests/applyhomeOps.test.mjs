/**
 * 청약 운영자 확인(D블록) 테스트 — ADMIN_TOKEN 없으면 전부 401,
 * 토큰이 맞을 때만 미확인 변경·격리 목록과 확인 처리가 동작한다.
 * 빈값 채움 일괄 확인과 #/ops 주소 판정도 본다. 네트워크 없음.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { handleApiRequest } from "../functions/_lib/api.ts";
import { syncApplyhomeStore } from "../functions/_lib/applyhomeStore.ts";
import { isOpsHash } from "../src/route.ts";
import { createApplyhomeTestDb } from "./applyhomeTestDb.mjs";

const notice = (over = {}) => ({
  houseManageNo: "1", pblancNo: "1", category: "apt", categoryLabel: "APT 분양",
  status: "open", statusLabel: "접수 중", receiptDays: 3, name: "예시단지",
  areaName: "서울", address: "서울특별시 예시구 예시동 1", houseTypeName: "",
  recruitDate: "2026-12-10", receiptBegin: "2026-12-15",
  receiptEnd: "2026-12-17", winnerDate: "2026-12-24",
  contractBegin: "2027-01-05", contractEnd: "2027-01-07",
  totalHouseholds: 100, builder: "예시건설", url: "https://www.applyhome.co.kr/example",
  minPriceMan: 50000, maxPriceMan: 60000, houseTypes: ["084.9800A"],
  houseTypeDetails: [{ type: "084.9800A", households: 50, topAmountMan: 60000 }],
  receiptPhases: [{ label: "1순위", begin: "2026-12-15", end: "2026-12-17" }],
  ...over,
});
const ALL = new Set(["apt", "remndr", "urbty"]);
const NOW = "2026-12-26T00:00:00.000Z";
const LATER = "2026-12-26T00:30:00.000Z";
// 테스트 전용 가짜 토큰. 실제 비밀값이 아니다.
const TOKEN = "test-admin-token";

function req(method, { token, body } = {}) {
  return new Request("https://example.test/api/admin/applyhome/changes", {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function seededDb() {
  const db = createApplyhomeTestDb();
  // 1) 분양가 빈값으로 첫 수집 → 2) 채워짐(빈값 채움) →
  // 3) 발표일 변경(진짜 변경). 격리 공고도 하나 넣는다.
  await syncApplyhomeStore(
    db,
    [{ notice: notice({ minPriceMan: null, maxPriceMan: null, houseTypes: [], houseTypeDetails: [] }), mdlFetched: false }],
    { now: NOW, completeCategories: ALL },
  );
  await syncApplyhomeStore(db, [{ notice: notice(), mdlFetched: true }], {
    now: LATER, completeCategories: ALL,
  });
  await syncApplyhomeStore(
    db,
    [{ notice: notice({ winnerDate: "2026-12-26" }), mdlFetched: false }],
    { now: LATER, completeCategories: ALL },
  );
  await syncApplyhomeStore(
    db,
    [{
      notice: notice({
        houseManageNo: "2", pblancNo: "2", name: "격리단지",
        winnerDate: "2026-12-16", // 발표 < 접수 종료 → 격리
      }),
      mdlFetched: true,
    }],
    { now: LATER, completeCategories: new Set() },
  );
  // E블록 동기화 수정 전에는 빈값 채움도 변경으로 기록됐다.
  // 운영 DB에 남은 레거시 기록을 재현해 일괄 확인을 검증한다.
  for (const field of ["houseTypeDetails", "minPriceMan", "maxPriceMan"]) {
    db.sqlite.prepare(
      "INSERT INTO applyhome_changes (notice_key, field, old_value, new_value, detected_at, confirmed_at) VALUES ('1:1', ?, 'null', '50000', ?, NULL)",
    ).run(field, LATER);
  }
  db.sqlite.prepare(
    "UPDATE applyhome_notices SET hidden_fields_json = ? WHERE notice_key = '1:1'",
  ).run(JSON.stringify(["houseTypeDetails", "minPriceMan", "maxPriceMan", "winnerDate"]));
  return db;
}

test("ADMIN_TOKEN이 없으면 토큰을 보내도 전부 401", async () => {
  const db = await seededDb();
  for (const token of [undefined, TOKEN]) {
    const res = await handleApiRequest(req("GET", { token }), { DB: db });
    assert.equal(res.status, 401);
  }
  const post = await handleApiRequest(
    req("POST", { token: TOKEN, body: { changeId: 1 } }),
    { DB: db },
  );
  assert.equal(post.status, 401);
});

test("토큰이 틀리면 401, 맞으면 변경·격리·빈값 채움을 나눠 준다", async () => {
  const db = await seededDb();
  const env = { DB: db, ADMIN_TOKEN: TOKEN };
  assert.equal((await handleApiRequest(req("GET", { token: "wrong" }), env)).status, 401);
  assert.equal((await handleApiRequest(req("GET"), env)).status, 401);

  const res = await handleApiRequest(req("GET", { token: TOKEN }), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  // 진짜 변경(발표일)만 목록에, 빈값 채움 3건은 수로만.
  assert.equal(body.changes.length, 1);
  assert.equal(body.changes[0].field, "winnerDate");
  assert.equal(body.changes[0].noticeName, "예시단지");
  assert.equal(body.emptyFillCount, 3);
  assert.equal(body.quarantined.length, 1);
  assert.equal(body.quarantined[0].noticeName, "격리단지");
  assert.match(body.quarantined[0].reason, /발표일/);
  assert.equal(body.counts.stored, 2);
});

test("확인 처리: 개별 확인은 숨김을 풀고, 없는 번호는 404", async () => {
  const db = await seededDb();
  const env = { DB: db, ADMIN_TOKEN: TOKEN };
  const list = await (await handleApiRequest(req("GET", { token: TOKEN }), env)).json();
  const id = list.changes[0].id;
  const ok = await handleApiRequest(
    req("POST", { token: TOKEN, body: { changeId: id } }), env,
  );
  assert.equal(ok.status, 200);
  const after = await (await handleApiRequest(req("GET", { token: TOKEN }), env)).json();
  assert.equal(after.changes.length, 0);
  const missing = await handleApiRequest(
    req("POST", { token: TOKEN, body: { changeId: 99999 } }), env,
  );
  assert.equal(missing.status, 404);
  const bad = await handleApiRequest(
    req("POST", { token: TOKEN, body: { changeId: "x" } }), env,
  );
  assert.equal(bad.status, 400);
});

test("빈값 채움 일괄 확인: 진짜 변경은 남고 숨김이 풀린다", async () => {
  const db = await seededDb();
  const env = { DB: db, ADMIN_TOKEN: TOKEN };
  const res = await handleApiRequest(
    req("POST", { token: TOKEN, body: { action: "confirm-empty-fill" } }), env,
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).confirmed, 3);
  const after = await (await handleApiRequest(req("GET", { token: TOKEN }), env)).json();
  assert.equal(after.emptyFillCount, 0);
  assert.equal(after.changes.length, 1); // 발표일 변경은 그대로
  // 분양가 숨김은 풀리고 발표일 숨김만 남는다.
  const row = db.sqlite
    .prepare("SELECT hidden_fields_json FROM applyhome_notices WHERE notice_key='1:1'")
    .get();
  assert.deepEqual(JSON.parse(row.hidden_fields_json), ["winnerDate"]);
});

test("#/ops 주소 판정", () => {
  assert.equal(isOpsHash("#/ops"), true);
  assert.equal(isOpsHash("#/ops/"), true);
  assert.equal(isOpsHash("#/cheongyak"), false);
  assert.equal(isOpsHash("#/ops/extra"), false);
  assert.equal(isOpsHash(""), false);
});
