/**
 * 청약 대시보드 테스트 — D-day 앵커·마감 온도계·7일 일정·지역 히트·
 * 가격 막대·담기·검색/정렬/담은 것만·주택형 상세 파싱.
 * 네트워크 없음. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  APPLYHOME_AREAS,
  areaHeat,
  CHEONGYAK_SAVED_KEY,
  closingThermometer,
  deriveNoticeStatus,
  groupNoticesBySection,
  nearestClosing,
  noticeDdayLabel,
  parseSavedKeys,
  parseSavedNotices,
  priceBarRatios,
  statusCounts,
  toggleSavedKey,
  typeCounts,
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
    notice({ status: "closing", receiptBegin: "2026-12-18", receiptEnd: "2026-12-20" }), // 오늘
    notice({ status: "closing", receiptBegin: "2026-12-18", receiptEnd: "2026-12-21" }), // 내일
    notice({ status: "closing", receiptBegin: "2026-12-18", receiptEnd: "2026-12-23" }), // D-3
    notice({ status: "open", receiptBegin: "2026-12-18", receiptEnd: "2026-12-30" }), // 마감 여유
    notice({ status: "upcoming", receiptBegin: "2026-12-25", receiptEnd: "2026-12-27" }), // 예정
    notice({ status: "unknown", receiptBegin: null, receiptEnd: null }), // 미확인
    // 접수 종료 + 발표 남음 = 발표·계약 대기 구간
    notice({ status: "waiting", receiptBegin: "2026-12-10", receiptEnd: "2026-12-12", winnerDate: "2026-12-28" }),
  ];
  const { buckets, total } = closingThermometer(notices, TODAY);
  assert.equal(total, 7);
  assert.equal(buckets.reduce((sum, b) => sum + b.count, 0), 7);
  assert.deepEqual(
    buckets.map((b) => [b.id, b.count]),
    [["today", 1], ["tomorrow", 1], ["soon", 1], ["open", 1], ["upcoming", 1], ["waiting", 1], ["unknown", 1]],
  );
  // 마감 임박을 뺀 접수 중 구간은 KPI·상태 칩의 "접수 중"(임박 포함)과
  // 같은 라벨을 쓰면 숫자가 갈려 보인다. "마감 여유"로 구분한다.
  assert.equal(buckets.find((b) => b.id === "open").label, "마감 여유");
});

test("숫자 정합: 내일 시작해 내일 마감하는 공고도 접수 예정으로 센다", () => {
  // 2026-12-22 라이브 재현: 내일 하루만 접수하는 무순위 2곳이 온도계
  // "내일 마감"에 들어가 접수 예정 12 vs 상태 칩 14로 갈렸고, 마감
  // 구간 합 15가 마감 임박 13과도 맞지 않았다(Kim 지적).
  const notices = [
    notice({ houseManageNo: "1", status: "closing", receiptBegin: "2026-12-19", receiptEnd: "2026-12-20" }),
    notice({ houseManageNo: "2", status: "closing", receiptBegin: "2026-12-19", receiptEnd: "2026-12-21" }),
    notice({ houseManageNo: "3", status: "closing", receiptBegin: "2026-12-19", receiptEnd: "2026-12-22" }),
    notice({ houseManageNo: "4", status: "open", receiptBegin: "2026-12-19", receiptEnd: "2027-01-05" }),
    // 내일 시작해 내일 마감하는 하루 접수 공고 2곳
    notice({ houseManageNo: "5", status: "upcoming", receiptBegin: "2026-12-21", receiptEnd: "2026-12-21" }),
    notice({ houseManageNo: "6", status: "upcoming", receiptBegin: "2026-12-21", receiptEnd: "2026-12-21" }),
    notice({ houseManageNo: "7", status: "upcoming", receiptBegin: "2026-12-28", receiptEnd: "2026-12-30" }),
    notice({ houseManageNo: "8", status: "waiting", receiptBegin: "2026-12-14", receiptEnd: "2026-12-17", winnerDate: "2026-12-23" }),
    notice({ houseManageNo: "9", status: "unknown", receiptBegin: null, receiptEnd: null }),
  ];
  const { buckets, total } = closingThermometer(notices, TODAY);
  const chips = statusCounts(notices);
  const bucket = (id) => buckets.find((b) => b.id === id).count;
  // 구간 합 = 전체
  assert.equal(total, notices.length);
  assert.equal(buckets.reduce((sum, b) => sum + b.count, 0), chips.all);
  // 오늘+내일+2~3일 마감 합 = 마감 임박 칩
  assert.equal(bucket("today") + bucket("tomorrow") + bucket("soon"), chips.closing);
  // 같은 라벨은 같은 숫자: 접수 예정·발표·계약 대기·일정 미확인
  assert.equal(bucket("upcoming"), chips.upcoming);
  assert.equal(bucket("waiting"), chips.waiting);
  assert.equal(bucket("unknown"), chips.unknown);
  // 접수 중 칩(임박 포함) = 마감 임박 + 마감 여유
  assert.equal(chips.open, chips.closing + bucket("open"));
  // 섹션 머리글도 같은 라벨·같은 숫자
  const sections = groupNoticesBySection(notices);
  const section = (id) => sections.find((s) => s.id === id);
  assert.equal(section("closing").label, "마감 임박");
  assert.equal(section("closing").notices.length, chips.closing);
  assert.equal(section("open").label, "마감 여유");
  assert.equal(section("open").notices.length, bucket("open"));
  assert.equal(section("upcoming").notices.length, chips.upcoming);
  assert.equal(section("waiting").notices.length, chips.waiting);
  assert.equal(section("unknown").notices.length, chips.unknown);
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
  // 내일 시작해 내일 마감하는 공고는 마감에 안 넣는다(온도계와 같은
  // 숫자). 아직 접수 전이라 시작·endsSameDay에만 센다.
  assert.equal(week[1].ends, 0);
  assert.equal(week[1].endsSameDay, 1);
  // 내일 시작해 모레 마감하는 공고도 아직 접수 전이라 마감 0
  assert.equal(week[3].ends, 0);
  assert.equal(week[3].endsSameDay, 0);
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

test("발표·계약 대기: 라벨·상태 재계산·섹션·집계", () => {
  const waiting = notice({
    status: "waiting", receiptBegin: "2026-12-10", receiptEnd: "2026-12-12",
    winnerDate: "2026-12-28",
  });
  assert.equal(noticeDdayLabel(waiting, TODAY), "발표 대기 · 발표 12.28 (D-8)");
  assert.equal(deriveNoticeStatus(waiting, TODAY), "waiting");
  assert.equal(
    deriveNoticeStatus({ ...waiting, winnerDate: "2026-12-18", contractBegin: "2027-01-05", contractEnd: "2027-01-07" }, TODAY),
    "waiting",
  );
  assert.equal(
    deriveNoticeStatus({ ...waiting, winnerDate: "2026-12-18" }, TODAY),
    "closed",
  );
  const sections = groupNoticesBySection([
    notice({ status: "waiting", name: "대기" }),
    notice({ status: "closing", name: "임박" }),
    notice({ status: "open", name: "접수중" }),
    notice({ status: "closed", name: "종료담음" }),
  ]);
  assert.deepEqual(
    sections.map((s) => [s.id, s.notices.length]),
    [["closing", 1], ["open", 1], ["waiting", 1], ["closed", 1]],
  );
});

test("유형·상태 칩 건수와 가장 가까운 마감, 접수 중 필터는 임박 포함", () => {
  const notices = [
    notice({ houseManageNo: "1", name: "임박", status: "closing", categoryLabel: "APT 분양", houseTypeName: "민영", receiptEnd: "2026-12-21" }),
    notice({ houseManageNo: "2", name: "접수중", status: "open", categoryLabel: "APT 분양", houseTypeName: "국민", receiptEnd: "2026-12-30" }),
    notice({ houseManageNo: "3", name: "무순위대기", status: "waiting", category: "remndr", categoryLabel: "무순위·잔여세대", houseTypeName: "계약취소", receiptEnd: "2026-12-10", winnerDate: "2026-12-28" }),
  ];
  const counts = statusCounts(notices);
  assert.equal(counts.all, 3);
  assert.equal(counts.closing, 1);
  assert.equal(counts.open, 2); // 임박 포함
  assert.equal(counts.waiting, 1);
  assert.equal(counts.remndr, 1);
  const types = typeCounts(notices);
  assert.equal(types.find((t) => t.type === "APT 분양").count, 2);
  assert.equal(types.find((t) => t.type === "민영").count, 1);
  // 없는 구분은 만들지 않는다
  assert.ok(!types.some((t) => t.type === "공공분양" || t.type === "민간임대"));
  assert.equal(nearestClosing(notices, TODAY).name, "임박");
  const base = { area: "", type: "", priceCapMan: null };
  assert.deepEqual(
    filterApplyhomeNotices(notices, { ...base, status: "open" }).map((n) => n.name),
    ["임박", "접수중"],
  );
  assert.deepEqual(
    filterApplyhomeNotices(notices, { ...base, status: "waiting" }).map((n) => n.name),
    ["무순위대기"],
  );
  // 마감 빠른 순에서 접수 종료(대기)는 뒤로
  assert.equal(sortApplyhomeNotices(notices, "deadline").at(-1).name, "무순위대기");
});

test("담은 공고 스냅샷 파싱: 깨진 값은 빈 목록", () => {
  assert.deepEqual(parseSavedNotices(null), []);
  assert.deepEqual(parseSavedNotices("깨진값"), []);
  assert.equal(parseSavedNotices(JSON.stringify([notice({}), { name: 3 }])).length, 1);
});

test("청약 탭 내부 분류 언어 금지: 분모·구간·포함 기준 설명이 화면 문구에 없다", () => {
  // Kim 지시 2026-12-22: "마감 D-3 이내", "마감 임박 포함", "표시 n곳
  // 기준" 같은 내부 집계 설명은 복잡하게 보일 뿐이라 화면에서 걷어냈다.
  // 코드 주석은 검사 대상이 아니므로 주석 줄을 빼고 본다.
  const stripComments = (src) =>
    src
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .map((line) => line.replace(/\s\/\/.*$/, ""))
      .join("\n");
  const banned = [
    /D-3 이내/,
    /임박 포함/,
    /임박 제외/,
    /표시 \{[^}]+\}곳/,
    /곳 기준/,
    /분모/,
    /캐시예요|분 캐시입니다/,
    /기관 제공값/,
    /조회 상태:/,
    /건만 표시해요/,
    /cheongyak-kpi-note/,
  ];
  for (const file of ["../src/supplyPanels.tsx", "../src/cheongyak.ts", "../functions/_lib/api.ts"]) {
    const src = stripComments(readFileSync(new URL(file, import.meta.url), "utf8"));
    for (const pattern of banned) {
      assert.doesNotMatch(src, pattern, `${file}에 내부 분류 문구 ${pattern} 재유입`);
    }
  }
});

test("C1 정렬: 접수 끝난 무순위는 하위, 신청 가능한 무순위는 먼저", () => {
  const notices = [
    notice({ houseManageNo: "1", name: "대기무순위", category: "remndr", status: "waiting", receiptBegin: "2026-12-07", receiptEnd: "2026-12-07", winnerDate: "2026-12-30" }),
    notice({ houseManageNo: "2", name: "예정일반", status: "upcoming", receiptBegin: "2026-12-28", receiptEnd: "2026-12-30" }),
    notice({ houseManageNo: "3", name: "접수중일반", status: "open", receiptBegin: "2026-12-18", receiptEnd: "2026-12-27" }),
    notice({ houseManageNo: "4", name: "예정무순위", category: "remndr", status: "upcoming", receiptBegin: "2026-12-29", receiptEnd: "2026-12-29" }),
    notice({ houseManageNo: "5", name: "종료무순위", category: "remndr", status: "closed", receiptBegin: "2026-12-01", receiptEnd: "2026-12-01" }),
    notice({ houseManageNo: "6", name: "임박일반", status: "closing", receiptBegin: "2026-12-19", receiptEnd: "2026-12-21" }),
  ];
  assert.deepEqual(
    sortApplyhomeNotices(notices, "recommended").map((n) => n.name),
    ["임박일반", "예정무순위", "접수중일반", "예정일반", "대기무순위", "종료무순위"],
  );
  // 접수 시작 빠른 순에서도 지난 시작일의 대기·종료가 맨 위로 오지 않는다.
  const byStart = sortApplyhomeNotices(notices, "start").map((n) => n.name);
  assert.deepEqual(byStart.slice(-2), ["종료무순위", "대기무순위"]);
  assert.equal(byStart[0], "접수중일반");
});
