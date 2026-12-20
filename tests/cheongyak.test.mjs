/**
 * 청약 대시보드 테스트 — D-day 앵커·마감 온도계·7일 일정·지역 히트·
 * 가격 막대·담기·검색/정렬/담은 것만·주택형 상세 파싱.
 * 네트워크 없음. 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  APPLYHOME_AREAS,
  areaHeat,
  CHEONGYAK_SAVED_KEY,
  closingThermometer,
  noticeDdayLabel,
  parseSavedKeys,
  priceBarRatios,
  toggleSavedKey,
  weekStrip,
} from "../src/cheongyak.ts";
import {
  applyhomeNoticeKey,
  filterApplyhomeNotices,
  sortApplyhomeNotices,
} from "../src/rents.ts";
import { applyhomePriceFromMdlItems } from "../functions/_lib/api.ts";

const notice = (over) => ({
  houseManageNo: "1", pblancNo: "1", category: "apt", categoryLabel: "APT 분양",
  status: "open", statusLabel: "", receiptDays: 3, name: "예시단지", areaName: "서울",
  address: "서울특별시 예시구 예시동 1", houseTypeName: "", recruitDate: "2026-12-10",
  receiptBegin: "2026-12-15", receiptEnd: "2026-12-17", winnerDate: null,
  contractBegin: null, contractEnd: null, totalHouseholds: 100, builder: "예시건설",
  url: null, minPriceMan: 50000, maxPriceMan: 60000, houseTypes: [],
  houseTypeDetails: [],
  ...over,
});
const TODAY = "2026-12-20";

test("D-day 앵커 라벨: 접수 시작/마감을 붙이고 미확인은 지어내지 않는다", () => {
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: "2026-12-21", receiptEnd: "2026-12-23" }), TODAY),
    "내일 접수 시작",
  );
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: "2026-12-25", receiptEnd: "2026-12-27" }), TODAY),
    "접수 시작 D-5",
  );
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-20" }), TODAY),
    "오늘 접수 마감",
  );
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-23" }), TODAY),
    "접수 마감 D-3",
  );
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: null, receiptEnd: null }), TODAY),
    "접수 일정 미확인",
  );
  assert.equal(
    noticeDdayLabel(notice({ receiptBegin: "2026-12-23", receiptEnd: "2026-12-21" }), TODAY),
    "접수 일정 확인 필요",
  );
});

test("마감 온도계: 구간 합계가 분모와 같고 D-3 기준을 쓴다", () => {
  const notices = [
    notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-20" }), // 오늘
    notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-21" }), // 내일
    notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-23" }), // D-3
    notice({ receiptBegin: "2026-12-18", receiptEnd: "2026-12-30" }), // 접수 중
    notice({ receiptBegin: "2026-12-25", receiptEnd: "2026-12-27" }), // 예정
    notice({ receiptBegin: null, receiptEnd: null }), // 미확인
  ];
  const { buckets, total } = closingThermometer(notices, TODAY);
  assert.equal(total, 6);
  assert.equal(buckets.reduce((sum, b) => sum + b.count, 0), 6);
  assert.deepEqual(
    buckets.map((b) => [b.id, b.count]),
    [["today", 1], ["tomorrow", 1], ["soon", 1], ["open", 1], ["upcoming", 1], ["unknown", 1]],
  );
});

test("7일 일정 스트립: 오늘부터 7일, 시작/마감 건수 분리", () => {
  const notices = [
    notice({ receiptBegin: "2026-12-21", receiptEnd: "2026-12-23" }),
    notice({ receiptBegin: "2026-12-21", receiptEnd: "2026-12-21" }),
    notice({ receiptBegin: "2027-01-05", receiptEnd: "2027-01-07" }),
  ];
  const week = weekStrip(notices, TODAY);
  assert.equal(week.length, 7);
  assert.equal(week[0].label, "오늘");
  assert.equal(week[0].date, "2026-12-20");
  assert.equal(week[1].label, "내일");
  assert.equal(week[1].starts, 2);
  assert.equal(week[1].ends, 1);
  assert.equal(week[3].ends, 1);
  // 7일 밖 공고는 스트립에 안 들어간다
  assert.equal(week.reduce((s, d) => s + d.starts, 0), 2);
});

test("지역 히트: 17개 고정, 0건도 표시, 비율은 최댓값 기준", () => {
  assert.equal(APPLYHOME_AREAS.length, 17);
  const heat = areaHeat([
    notice({ areaName: "경기" }),
    notice({ areaName: "경기" }),
    notice({ areaName: "부산" }),
    notice({ areaName: "" }),
  ]);
  assert.equal(heat.length, 17);
  assert.equal(heat.find((h) => h.area === "경기").count, 2);
  assert.equal(heat.find((h) => h.area === "경기").ratio, 1);
  assert.equal(heat.find((h) => h.area === "부산").ratio, 0.5);
  assert.equal(heat.find((h) => h.area === "제주").count, 0);
  // 광주·전남은 청약홈 원문대로 분리 유지
  assert.ok(heat.some((h) => h.area === "광주"));
  assert.ok(heat.some((h) => h.area === "전남"));
});

test("가격 막대: 상한 초과 구간 분리, 가격 미확인은 null", () => {
  const bar = priceBarRatios({ minPriceMan: 40000, maxPriceMan: 80000 }, 50000);
  assert.ok(bar.capRatio > 0 && bar.capRatio < 1);
  assert.ok(bar.fillRatio <= bar.capRatio + 1e-9);
  assert.ok(bar.overRatio > 0);
  const noCap = priceBarRatios({ minPriceMan: 40000, maxPriceMan: 80000 }, null);
  assert.equal(noCap.capRatio, null);
  assert.equal(noCap.overRatio, 0);
  assert.equal(priceBarRatios({ minPriceMan: null, maxPriceMan: null }, 50000), null);
});

test("담기: 키 파싱·토글, 깨진 저장값은 빈 목록", () => {
  assert.equal(CHEONGYAK_SAVED_KEY, "home-guide:cheongyak-saved:v1");
  assert.deepEqual(parseSavedKeys(null), []);
  assert.deepEqual(parseSavedKeys("깨진값"), []);
  assert.deepEqual(parseSavedKeys('["a:1","a:1",3,""]'), ["a:1"]);
  assert.deepEqual(toggleSavedKey([], "a:1"), ["a:1"]);
  assert.deepEqual(toggleSavedKey(["a:1", "b:2"], "a:1"), ["b:2"]);
  assert.equal(applyhomeNoticeKey(notice({})), "1:1");
  assert.equal(
    applyhomeNoticeKey(notice({ houseManageNo: "", category: "remndr" })),
    "remndr:예시단지:서울특별시 예시구 예시동 1",
  );
});

test("검색·담은 것만 필터와 정렬 모드", () => {
  const notices = [
    notice({ houseManageNo: "1", name: "가단지", minPriceMan: 90000, totalHouseholds: 10, receiptEnd: "2026-12-30" }),
    notice({ houseManageNo: "2", name: "나단지", minPriceMan: null, maxPriceMan: null, totalHouseholds: 500, receiptEnd: "2026-12-22", builder: "다른건설" }),
    notice({ houseManageNo: "3", name: "다단지", minPriceMan: 30000, totalHouseholds: null, receiptEnd: "2026-12-25" }),
  ];
  const base = { status: "all", area: "", type: "", priceCapMan: null };
  assert.equal(filterApplyhomeNotices(notices, { ...base, query: "가단지" }).length, 1);
  assert.equal(filterApplyhomeNotices(notices, { ...base, query: "다른건설" }).length, 1);
  assert.equal(filterApplyhomeNotices(notices, { ...base, query: "없는말" }).length, 0);
  assert.deepEqual(
    filterApplyhomeNotices(notices, {
      ...base,
      savedOnly: true,
      savedKeys: new Set(["2:1"]),
    }).map((n) => n.name),
    ["나단지"],
  );
  // 가격 미확인은 낮은 순에서 뒤로 (0으로 치지 않음)
  assert.deepEqual(
    sortApplyhomeNotices(notices, "priceAsc").map((n) => n.name),
    ["다단지", "가단지", "나단지"],
  );
  assert.deepEqual(
    sortApplyhomeNotices(notices, "deadline").map((n) => n.name),
    ["나단지", "다단지", "가단지"],
  );
  assert.deepEqual(
    sortApplyhomeNotices(notices, "householdsDesc").map((n) => n.name),
    ["나단지", "가단지", "다단지"],
  );
  // 기본 정렬은 기존 규칙 유지
  assert.deepEqual(
    sortApplyhomeNotices(notices).map((n) => n.name),
    sortApplyhomeNotices(notices, "recommended").map((n) => n.name),
  );
});

test("주택형 상세 파싱: 세대·금액, 없는 필드는 null로 비운다", () => {
  const price = applyhomePriceFromMdlItems([
    { HOUSE_TY: "084.9800A", SUPLY_HSHLDCO: "19", LTTOT_TOP_AMOUNT: "85830" },
    { HOUSE_TY: "059.9899A", LTTOT_TOP_AMOUNT: "65570" },
    { HOUSE_TY: "084.9800A", SUPLY_HSHLDCO: "19", LTTOT_TOP_AMOUNT: "85830" },
  ]);
  assert.equal(price.minPriceMan, 65570);
  assert.equal(price.maxPriceMan, 85830);
  assert.deepEqual(price.houseTypeDetails, [
    { type: "084.9800A", households: 19, topAmountMan: 85830 },
    { type: "059.9899A", households: null, topAmountMan: 65570 },
  ]);
});
