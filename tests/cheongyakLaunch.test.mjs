/**
 * 청약 대시보드 출시판 테스트 — 구분별 일정 보존, D-day 앵커,
 * KST 자정 경계, 필드 해시 diff→숨김→확인 해제, 이상값 격리,
 * 사라진 공고, 수집 신선도 2/24시간, 금지 문구, 운영자 토큰.
 * 네트워크 없음(fetch 스텁), D1은 node:sqlite + 마이그레이션 0006.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyhomeNoticesFromItems,
  applyhomeNoticeStatus,
  collectApplyhome,
  handleApiRequest,
} from "../functions/_lib/api.ts";
import {
  applyhomeQuarantineReasons,
  readApplyhomeStore,
  syncApplyhomeStore,
} from "../functions/_lib/applyhomeStore.ts";
import {
  collectFreshness,
  kstDateTimeLabel,
  kstToday,
  noticeDdayLabel,
} from "../src/cheongyak.ts";
import { parseRoute, routeHash } from "../src/route.ts";
import { createApplyhomeTestDb } from "./applyhomeTestDb.mjs";

const TODAY = "2026-12-20";

const aptItem = (over = {}) => ({
  HOUSE_MANAGE_NO: "2026000123",
  PBLANC_NO: "2026000123",
  HOUSE_NM: "예시자이",
  SUBSCRPT_AREA_CODE_NM: "서울",
  HSSPLY_ADRES: "서울특별시 관악구 봉천동 123",
  HOUSE_SECD_NM: "민영",
  RCRIT_PBLANC_DE: "2026-12-10",
  SPSPLY_RCEPT_BGNDE: "2026-12-21",
  SPSPLY_RCEPT_ENDDE: "2026-12-21",
  GNRL_RNK1_CRSPAREA_RCPTDE: "2026-12-22",
  GNRL_RNK1_CRSPAREA_ENDDE: "2026-12-22",
  GNRL_RNK1_ETC_AREA_RCPTDE: "2026-12-22",
  GNRL_RNK1_ETC_AREA_ENDDE: "2026-12-22",
  GNRL_RNK2_CRSPAREA_RCPTDE: "2026-12-23",
  GNRL_RNK2_CRSPAREA_ENDDE: "2026-12-23",
  GNRL_RNK2_ETC_AREA_RCPTDE: "2026-12-23",
  GNRL_RNK2_ETC_AREA_ENDDE: "2026-12-23",
  PRZWNER_PRESNATN_DE: "2026-12-31",
  CNTRCT_CNCLS_BGNDE: "2027-01-12",
  CNTRCT_CNCLS_ENDDE: "2027-01-14",
  TOT_SUPLY_HSHLDCO: "500",
  CNSTRCT_ENTRPS_NM: "예시건설",
  PBLANC_URL:
    "https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetailView.do?houseManageNo=2026000123",
  ...over,
});

function apiRequest(path, body, headers = {}) {
  return new Request(`https://example.test${path}`, {
    method: body === null ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === null ? {} : { body: JSON.stringify(body) }),
  });
}

test("구분별 일정 보존: 특별공급·순위×지역이 receiptPhases에 남는다", () => {
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", TODAY);
  assert.deepEqual(
    notice.receiptPhases.map((p) => [p.id, p.label, p.begin, p.end]),
    [
      ["special", "특별공급", "2026-12-21", "2026-12-21"],
      ["rank1_local", "1순위 해당지역", "2026-12-22", "2026-12-22"],
      ["rank1_other", "1순위 기타지역", "2026-12-22", "2026-12-22"],
      ["rank2_local", "2순위 해당지역", "2026-12-23", "2026-12-23"],
      ["rank2_other", "2순위 기타지역", "2026-12-23", "2026-12-23"],
    ],
  );
  // 전체 접수기간은 구분 중 가장 이른 시작~가장 늦은 마감
  assert.equal(notice.receiptBegin, "2026-12-21");
  assert.equal(notice.receiptEnd, "2026-12-23");
  assert.equal(notice.receiptDays, 3);

  const [remndr] = applyhomeNoticesFromItems(
    [
      {
        HOUSE_MANAGE_NO: "2026910001",
        PBLANC_NO: "2026910001",
        HOUSE_NM: "예시무순위",
        SUBSCRPT_AREA_CODE_NM: "부산",
        HSSPLY_ADRES: "부산광역시 해운대구 예시동 1",
        RCRIT_PBLANC_DE: "2026-12-15",
        SUBSCRPT_RCEPT_BGNDE: "2026-12-22",
        SUBSCRPT_RCEPT_ENDDE: "2026-12-22",
        TOT_SUPLY_HSHLDCO: "2",
      },
    ],
    "remndr",
    TODAY,
  );
  assert.deepEqual(remndr.receiptPhases, [
    {
      id: "remndr",
      label: "무순위·잔여세대 접수",
      begin: "2026-12-22",
      end: "2026-12-22",
    },
  ]);
});

test("D-day 앵커: 가장 가까운 구분 기준, 서버·클라이언트 같은 라벨", () => {
  const cases = [
    // 시작 전: 특별공급 내일 시작
    [TODAY, "특별공급 내일 시작", "upcoming"],
    // 특별공급 당일: 오늘 마감 (다음 구분 시작보다 마감이 먼저)
    ["2026-12-21", "특별공급 오늘 마감", "closing"],
    // 1순위 당일: 1순위 해당지역 오늘 마감
    ["2026-12-22", "1순위 해당지역 오늘 마감", "closing"],
    // 2순위 당일
    ["2026-12-23", "2순위 해당지역 오늘 마감", "closing"],
    // 전부 종료
    ["2026-12-24", "접수 종료", "closed"],
  ];
  for (const [today, label, status] of cases) {
    const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", today);
    assert.equal(notice.statusLabel, label, `서버 ${today}`);
    assert.equal(notice.status, status, `서버 상태 ${today}`);
    assert.equal(noticeDdayLabel(notice, today), label, `클라이언트 ${today}`);
    // 라벨 없는 D-day 금지: D-가 있으면 구분명이 앞에 붙는다
    if (label.includes("D-")) assert.match(label, /^(특별공급|1순위|2순위)/);
  }

  // 특별공급 마감 D-1 형태: 구분이 며칠 이어지는 경우
  const [multi] = applyhomeNoticesFromItems(
    [
      aptItem({
        SPSPLY_RCEPT_BGNDE: "2026-12-19",
        SPSPLY_RCEPT_ENDDE: "2026-12-21",
        GNRL_RNK1_CRSPAREA_RCPTDE: "2026-12-22",
        GNRL_RNK1_CRSPAREA_ENDDE: "2026-12-22",
        GNRL_RNK1_ETC_AREA_RCPTDE: "",
        GNRL_RNK1_ETC_AREA_ENDDE: "",
        GNRL_RNK2_CRSPAREA_RCPTDE: "",
        GNRL_RNK2_CRSPAREA_ENDDE: "",
        GNRL_RNK2_ETC_AREA_RCPTDE: "",
        GNRL_RNK2_ETC_AREA_ENDDE: "",
      }),
    ],
    "apt",
    TODAY,
  );
  assert.equal(multi.statusLabel, "특별공급 마감 D-1");
  assert.equal(multi.status, "closing");
  assert.equal(noticeDdayLabel(multi, TODAY), "특별공급 마감 D-1");

  // 1순위 내일 시작 형태: 특별공급이 끝나고 1순위가 내일
  const [next] = applyhomeNoticesFromItems(
    [
      aptItem({
        SPSPLY_RCEPT_BGNDE: "2026-12-19",
        SPSPLY_RCEPT_ENDDE: "2026-12-19",
        GNRL_RNK1_CRSPAREA_RCPTDE: "2026-12-21",
        GNRL_RNK1_CRSPAREA_ENDDE: "2026-12-21",
        GNRL_RNK1_ETC_AREA_RCPTDE: "2026-12-21",
        GNRL_RNK1_ETC_AREA_ENDDE: "2026-12-21",
      }),
    ],
    "apt",
    TODAY,
  );
  assert.equal(next.statusLabel, "1순위 해당지역 내일 시작");
  assert.equal(noticeDdayLabel(next, TODAY), "1순위 해당지역 내일 시작");

  // 마감 임박 기준 D-3 한 상수: 접수 중 구분 마감 D-3이면 closing, D-4면 open
  const mk = (end) =>
    applyhomeNoticeStatus(
      {
        receiptBegin: "2026-12-18",
        receiptEnd: end,
        receiptPhases: [
          { id: "special", label: "특별공급", begin: "2026-12-18", end },
        ],
      },
      TODAY,
    );
  assert.equal(mk("2026-12-23").status, "closing");
  assert.equal(mk("2026-12-24").status, "open");
});

test("KST 자정 경계: 한국 시간 날짜로 D-day가 바뀐다", () => {
  // 2026-12-20T14:59:59Z = KST 2026-12-20 23:59:59
  assert.equal(kstToday(Date.parse("2026-12-20T14:59:59Z")), "2026-12-20");
  // 1초 뒤 KST 자정
  assert.equal(kstToday(Date.parse("2026-12-20T15:00:00Z")), "2026-12-21");
  assert.equal(kstDateTimeLabel("2026-12-20T15:00:00Z"), "12.21 00:00");
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", "2026-12-20");
  assert.equal(
    noticeDdayLabel(notice, kstToday(Date.parse("2026-12-20T14:59:59Z"))),
    "특별공급 내일 시작",
  );
  assert.equal(
    noticeDdayLabel(notice, kstToday(Date.parse("2026-12-20T15:00:00Z"))),
    "특별공급 오늘 마감",
  );
});

test("수집 신선도: 2시간 초과 지연, 24시간 초과 목록 내림", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const hoursAgo = (h) => new Date(now - h * 60 * 60 * 1000).toISOString();
  assert.equal(collectFreshness(hoursAgo(1), now), "fresh");
  assert.equal(collectFreshness(hoursAgo(2), now), "fresh");
  assert.equal(collectFreshness(hoursAgo(2.01), now), "delayed");
  assert.equal(collectFreshness(hoursAgo(24), now), "delayed");
  assert.equal(collectFreshness(hoursAgo(24.01), now), "stale");
  assert.equal(collectFreshness(null, now), "never");
  assert.equal(collectFreshness("깨진값", now), "never");
});

test("해시 diff→변경 기록+숨김→운영자 확인 해제", async () => {
  const db = createApplyhomeTestDb();
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", TODAY);
  notice.minPriceMan = 60000;
  notice.maxPriceMan = 80000;
  notice.houseTypeDetails = [
    { type: "084.9800A", households: 19, topAmountMan: 80000 },
  ];
  const first = await syncApplyhomeStore(
    db,
    [{ notice, mdlFetched: true }],
    { now: "2026-12-20T00:00:00.000Z", completeCategories: new Set(["apt"]) },
  );
  assert.equal(first.inserted, 1);
  assert.equal(first.changedFields, 0);

  // 접수 일정이 바뀐 다음 수집
  const [changed] = applyhomeNoticesFromItems(
    [aptItem({ SPSPLY_RCEPT_BGNDE: "2026-12-22", SPSPLY_RCEPT_ENDDE: "2026-12-22" })],
    "apt",
    TODAY,
  );
  changed.minPriceMan = 60000;
  changed.maxPriceMan = 80000;
  changed.houseTypeDetails = notice.houseTypeDetails;
  const second = await syncApplyhomeStore(
    db,
    [{ notice: changed, mdlFetched: true }],
    { now: "2026-12-20T00:30:00.000Z", completeCategories: new Set(["apt"]) },
  );
  assert.equal(second.changedFields, 1);

  // 공개 응답: 바뀐 필드는 null + hiddenFields, 옛 날짜가 새지 않는다
  const res = await handleApiRequest(
    apiRequest("/api/applyhome", { scope: "nationwide" }),
    { DB: db },
  );
  const body = await res.json();
  assert.equal(body.notices.length, 1);
  assert.equal(body.notices[0].receiptPhases, null);
  assert.equal(body.notices[0].receiptBegin, null);
  assert.equal(body.notices[0].receiptEnd, null);
  assert.deepEqual(body.notices[0].hiddenFields, ["receiptPhases"]);
  assert.equal(body.notices[0].status, "unknown");
  // 안 바뀐 필드는 그대로
  assert.equal(body.notices[0].totalHouseholds, 500);

  // 운영자: 토큰 없으면 401, 틀려도 401
  const noToken = await handleApiRequest(
    apiRequest("/api/admin/applyhome/changes", null),
    { DB: db, ADMIN_TOKEN: "ops-secret" },
  );
  assert.equal(noToken.status, 401);
  const wrongToken = await handleApiRequest(
    apiRequest("/api/admin/applyhome/changes", null, {
      Authorization: "Bearer wrong",
    }),
    { DB: db, ADMIN_TOKEN: "ops-secret" },
  );
  assert.equal(wrongToken.status, 401);
  const noEnvToken = await handleApiRequest(
    apiRequest("/api/admin/applyhome/changes", null, {
      Authorization: "Bearer ops-secret",
    }),
    { DB: db },
  );
  assert.equal(noEnvToken.status, 401);

  // 운영자 목록 + 원문 확인함 → 숨김 해제 + 확인된 이력만 카드에
  const adminRes = await handleApiRequest(
    apiRequest("/api/admin/applyhome/changes", null, {
      Authorization: "Bearer ops-secret",
    }),
    { DB: db, ADMIN_TOKEN: "ops-secret" },
  );
  const admin = await adminRes.json();
  assert.equal(admin.changes.length, 1);
  assert.equal(admin.changes[0].field, "receiptPhases");
  assert.equal(admin.changes[0].fieldLabel, "접수 일정");
  const confirmRes = await handleApiRequest(
    apiRequest(
      "/api/admin/applyhome/changes",
      { changeId: admin.changes[0].id },
      { Authorization: "Bearer ops-secret" },
    ),
    { DB: db, ADMIN_TOKEN: "ops-secret" },
  );
  assert.equal(confirmRes.status, 200);

  const after = await (
    await handleApiRequest(apiRequest("/api/applyhome", { scope: "nationwide" }), {
      DB: db,
    })
  ).json();
  assert.equal(after.notices[0].receiptBegin, "2026-12-22");
  assert.deepEqual(after.notices[0].hiddenFields, []);
  assert.equal(after.notices[0].changeHistory.length, 1);
  assert.equal(after.notices[0].changeHistory[0].field, "receiptPhases");
  assert.ok(after.notices[0].changeHistory[0].confirmedAt);
});

test("이상값 5종 격리 + 정상 공고는 비격리", async () => {
  const base = () => {
    const [n] = applyhomeNoticesFromItems([aptItem()], "apt", TODAY);
    n.minPriceMan = 60000;
    n.maxPriceMan = 80000;
    return n;
  };
  assert.deepEqual(applyhomeQuarantineReasons(base()), []);

  const endBeforeBegin = base();
  endBeforeBegin.receiptPhases = [
    { id: "special", label: "특별공급", begin: "2026-12-22", end: "2026-12-21" },
  ];
  endBeforeBegin.receiptBegin = "2026-12-22";
  endBeforeBegin.receiptEnd = "2026-12-21";
  assert.ok(
    applyhomeQuarantineReasons(endBeforeBegin).some((r) => r.includes("빠름")),
  );

  const winnerEarly = base();
  winnerEarly.winnerDate = "2026-12-22"; // 접수 종료 12-23보다 빠름
  assert.ok(
    applyhomeQuarantineReasons(winnerEarly).some((r) => r.includes("발표일")),
  );

  const priceSpread = base();
  priceSpread.minPriceMan = 10000;
  priceSpread.maxPriceMan = 50001; // 5배 초과
  assert.ok(
    applyhomeQuarantineReasons(priceSpread).some((r) => r.includes("5배")),
  );
  const priceEdge = base();
  priceEdge.minPriceMan = 10000;
  priceEdge.maxPriceMan = 50000; // 정확히 5배는 격리 아님
  assert.deepEqual(applyhomeQuarantineReasons(priceEdge), []);

  const longReceipt = base();
  longReceipt.receiptPhases = [
    { id: "special", label: "특별공급", begin: "2026-12-01", end: "2026-12-31" },
  ];
  longReceipt.receiptBegin = "2026-12-01";
  longReceipt.receiptEnd = "2026-12-31"; // 31일
  assert.ok(
    applyhomeQuarantineReasons(longReceipt).some((r) => r.includes("30일")),
  );

  const missingField = base();
  missingField.areaName = "";
  assert.ok(
    applyhomeQuarantineReasons(missingField).some((r) =>
      r.includes("필수 필드 빈값"),
    ),
  );

  // 격리 공고는 일반 목록에서 빠지고 운영자 목록에 사유가 남는다
  const db = createApplyhomeTestDb();
  const bad = base();
  bad.winnerDate = "2026-12-22";
  const summary = await syncApplyhomeStore(
    db,
    [{ notice: bad, mdlFetched: true }],
    { now: "2026-12-20T00:00:00.000Z", completeCategories: new Set(["apt"]) },
  );
  assert.equal(summary.quarantined, 1);
  const body = await (
    await handleApiRequest(apiRequest("/api/applyhome", { scope: "nationwide" }), {
      DB: db,
    })
  ).json();
  assert.deepEqual(body.notices, []);
  const admin = await (
    await handleApiRequest(
      apiRequest("/api/admin/applyhome/changes", null, {
        Authorization: "Bearer ops-secret",
      }),
      { DB: db, ADMIN_TOKEN: "ops-secret" },
    )
  ).json();
  assert.equal(admin.quarantined.length, 1);
  assert.match(admin.quarantined[0].reason, /발표일/);
});

test("사라진 공고: 일반 목록 제외, 담은 사용자에게만 안내", async () => {
  const db = createApplyhomeTestDb();
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", TODAY);
  await syncApplyhomeStore(db, [{ notice, mdlFetched: false }], {
    now: "2026-12-20T00:00:00.000Z",
    completeCategories: new Set(["apt"]),
  });
  // 다음 수집에서 목록에 없음 (APT 수집은 온전히 성공)
  const summary = await syncApplyhomeStore(db, [], {
    now: "2026-12-20T00:30:00.000Z",
    completeCategories: new Set(["apt"]),
  });
  assert.equal(summary.missingMarked, 1);
  const rows = await readApplyhomeStore(db);
  assert.equal(rows[0].missingSince, "2026-12-20T00:30:00.000Z");

  const body = await (
    await handleApiRequest(
      apiRequest("/api/applyhome", {
        scope: "nationwide",
        savedKeys: ["2026000123:2026000123"],
      }),
      { DB: db },
    )
  ).json();
  assert.deepEqual(body.notices, []);
  assert.equal(body.missingNotices.length, 1);
  assert.equal(body.missingNotices[0].name, "예시자이");
  assert.equal(body.missingNotices[0].statusLabel, "청약홈 목록에서 사라졌어요");
  assert.ok(body.missingNotices[0].url);

  // 안 담은 사용자에게는 사라진 공고가 오지 않는다
  const other = await (
    await handleApiRequest(apiRequest("/api/applyhome", { scope: "nationwide" }), {
      DB: db,
    })
  ).json();
  assert.deepEqual(other.missingNotices, []);

  // 수집이 실패한 유형은 사라진 것으로 단정하지 않는다
  const db2 = createApplyhomeTestDb();
  await syncApplyhomeStore(db2, [{ notice, mdlFetched: false }], {
    now: "2026-12-20T00:00:00.000Z",
    completeCategories: new Set(["apt"]),
  });
  const failed = await syncApplyhomeStore(db2, [], {
    now: "2026-12-20T00:30:00.000Z",
    completeCategories: new Set(),
  });
  assert.equal(failed.missingMarked, 0);
});

test("수집: 전국 3개 오퍼레이션, Mdl은 신규·변경만, 호출 수 기록", async () => {
  const db = createApplyhomeTestDb();
  const day = (offset) =>
    new Date(Date.now() + 9 * 60 * 60 * 1000 + offset * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  const apt = aptItem({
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
  });
  const calls = [];
  const fetchFn = async (url) => {
    const text = decodeURIComponent(String(url));
    calls.push(text);
    if (text.includes("LttotPblancMdl")) {
      return Response.json({
        data: [{ HOUSE_TY: "084.9800A", SUPLY_HSHLDCO: "19", LTTOT_TOP_AMOUNT: 80000 }],
        totalCount: 1,
      });
    }
    assert.ok(!text.includes("SUBSCRPT_AREA_CODE_NM::EQ"), "전국 수집은 지역 조건이 없어야 한다");
    if (text.includes("getAPTLttotPblancDetail")) {
      return Response.json({ data: [apt], totalCount: 1 });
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

  // 두 번째 수집: 바뀐 게 없으면 Mdl을 다시 부르지 않는다
  calls.length = 0;
  const second = await collectApplyhome(env, { fetchFn });
  assert.equal(second.status, "ok");
  assert.equal(second.apiCalls, 3);
  assert.equal(calls.filter((c) => c.includes("LttotPblancMdl")).length, 0);
  assert.equal(second.changedFields, 0);

  // 앱 API는 공공 API를 부르지 않고 저장소만 읽는다
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("앱 API가 공공 API를 부르면 안 된다");
  };
  try {
    const body = await (
      await handleApiRequest(apiRequest("/api/applyhome", { scope: "nationwide" }), {
        DB: db,
      })
    ).json();
    assert.equal(body.status, "ok");
    assert.equal(body.notices.length, 1);
    assert.equal(body.notices[0].minPriceMan, 80000);
    assert.equal(body.totalCount, 1);
    assert.equal(body.shownCount, 1);
    assert.ok(body.collectedAt);
    assert.deepEqual(body.failedOps, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("수집 실패: 저장소를 건드리지 않고 실패 작업을 기록한다", async () => {
  const db = createApplyhomeTestDb();
  const [notice] = applyhomeNoticesFromItems([aptItem()], "apt", TODAY);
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

test("금지 문구: supplyPanels에 단정·과장 표현이 없다", () => {
  const source = readFileSync(
    new URL("../src/supplyPanels.tsx", import.meta.url),
    "utf8",
  );
  const banned = [
    "신청 가능",
    "자격 충족",
    "당첨 가능",
    "꿀통",
    "무조건",
    "시세차익",
    "로또",
    "역대급",
    "대출 가능",
    "추천",
  ];
  for (const word of banned) {
    assert.ok(!source.includes(word), `금지 문구 발견: ${word}`);
  }
  // 계약금 추정·현금 눈금 제거 확인
  assert.ok(!source.includes("noticeDeposit10Man"));
  assert.ok(!source.includes("cashCapMan"));
  assert.ok(!source.includes("17:30"));
  // 범위 고정 문구와 수집 문구
  const cheongyak = readFileSync(
    new URL("../src/cheongyak.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    cheongyak,
    /청약홈 분양정보 API 기준이에요\. LH 공공임대·SH·GH·청년안심주택은 포함하지 않아요\./,
  );
  assert.match(source, /청약홈 공고를 30분마다 모아요/);
  assert.match(source, /전체 접수기간/);
  assert.match(source, /주택형별 분양 최고가/);
  assert.match(source, /공고문에서 확인하세요/);
});

test("운영자 라우트: #/ops 해석·생성", () => {
  const route = parseRoute("#/ops");
  assert.equal(route.ops, true);
  assert.equal(routeHash("cheongyak", null, { ops: true }), "#/ops");
  assert.equal(parseRoute("#/cheongyak").ops, false);
});
