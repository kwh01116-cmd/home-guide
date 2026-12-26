// 블라인드테스트(2026-12-21) 수정 회귀 테스트.
// 숫자 정합성: 전세 필요현금 부족 고지, 예시 보증금 단일 소스,
// 예시 후보 개인 전제 제거, 청약 마감 카운트 일치.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_CONDITIONS, evaluatePaths } from "../src/calc.ts";
import { JEONSE_EXAMPLE_DEPOSIT_MAN, jeonseDepositExample } from "../src/jeonse.ts";
import { plainPathText } from "../src/plainWords.ts";
import { closingThermometer, weekStrip } from "../src/cheongyak.ts";

test("전세 경로는 필요현금과 가진 현금의 부족액을 함께 낸다", () => {
  const paths = evaluatePaths(DEFAULT_CONDITIONS, [56_500]);
  const jeonse = paths.find((p) => p.id === "jeonse");
  assert.ok(jeonse.jeonseCashMan);
  // 예시 현금 5,000만, 보증금 3.3억 예시: 신혼 8,000만·은행 6,600만 필요
  assert.equal(jeonse.jeonseCashMan.cashMan, 5_000);
  assert.equal(jeonse.jeonseCashMan.newlywedMan, 8_000);
  assert.equal(jeonse.jeonseCashMan.bankMan, 6_600);
  assert.equal(jeonse.jeonseCashMan.seoulMan, 3_300);
  assert.match(jeonse.detail, /부족/);
  const plain = plainPathText(jeonse);
  assert.match(plain.reason, /가진 현금은 5,000만원/);
  assert.match(plain.reason, /3,000만원 부족/);
  assert.match(plain.reason, /1,600만원 부족/);
  assert.match(plain.reason, /서울시 신혼 이자지원 자격이 되면 현금 3,300만원/);
});

test("현금이 필요현금 이상이면 부족 문구가 사라진다", () => {
  const paths = evaluatePaths(
    { ...DEFAULT_CONDITIONS, cashMan: 10_000 },
    [56_500],
  );
  const jeonse = paths.find((p) => p.id === "jeonse");
  const plain = plainPathText(jeonse);
  assert.doesNotMatch(plain.reason, /부족/);
});

test("전세 예시 보증금은 단일 소스에서 온다", () => {
  assert.equal(JEONSE_EXAMPLE_DEPOSIT_MAN, 33_000);
  const ex = jeonseDepositExample();
  assert.equal(ex.newlywed.requiredCashMan, 8_000);
  const paths = evaluatePaths(DEFAULT_CONDITIONS, [56_500]);
  const jeonse = paths.find((p) => p.id === "jeonse");
  assert.equal(jeonse.numberMan, JEONSE_EXAMPLE_DEPOSIT_MAN);
});

test("예시 후보 데이터에 개인 전제 문구가 없다", () => {
  for (const file of ["../src/data.ts", "../src/detail.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(src, /언덕 기피 조건과 정면 충돌/);
    assert.doesNotMatch(src, /5억 5,000만원 매물/);
    assert.doesNotMatch(src, /관리비 표기 23만원 vs 16만원/);
    assert.doesNotMatch(src, /\d+년차 복도식/);
  }
});

test("청약 마감 온도계와 7일 일정 마감 숫자가 같다", () => {
  const today = "2026-12-21";
  const notices = [
    // 내일 시작해 내일 마감: 아직 접수 전이라 온도계에서는 접수 예정,
    // 7일 일정표에서는 내일 시작에만 센다. 마감에도 세면 온도계
    // "내일 마감 1" vs 일정표 "마감 2"로 갈려 보인다(2026-12-22 감사
    // P0, 라이브 무순위 2곳에서 온도계 6 vs 일정표 8).
    { status: "upcoming", receiptBegin: "2026-12-22", receiptEnd: "2026-12-22" },
    { status: "closing", receiptBegin: "2026-12-20", receiptEnd: "2026-12-22" },
    { status: "closing", receiptBegin: "2026-12-20", receiptEnd: "2026-12-21" },
    { status: "upcoming", receiptBegin: "2026-12-25", receiptEnd: "2026-12-29" },
  ];
  const thermo = closingThermometer(notices, today);
  const week = weekStrip(notices, today);
  const bucket = (id) => thermo.buckets.find((b) => b.id === id).count;
  // 온도계 마감 구간은 접수 중인 마감 임박만 나눈 것이라 합이 임박과 같다
  assert.equal(bucket("today") + bucket("tomorrow") + bucket("soon"), 2);
  assert.equal(bucket("upcoming"), 2);
  // 같은 이름은 같은 숫자: 일정표 오늘/내일 마감 = 온도계 오늘/내일 마감.
  // 내일 시작해 내일 마감하는 공고는 시작(1)과 endsSameDay(1)에만 있다.
  assert.equal(week[1].starts, 1);
  assert.equal(week[1].ends, bucket("tomorrow"));
  assert.equal(week[1].endsSameDay, 1);
  assert.equal(week[0].ends, bucket("today"));
  assert.equal(week[0].endsSameDay, 0);
  // 구간 합 = 전체 공고 수 (분모 유지)
  assert.equal(
    thermo.buckets.reduce((sum, b) => sum + b.count, 0),
    notices.length,
  );
});

test("온보딩 선택지는 겹침을 풀어 설명한다", async () => {
  const { SITUATION_OPTIONS } = await import("../src/firstFlow.ts");
  const newlywed = SITUATION_OPTIONS.find((o) => o.id === "newlywed-buy");
  assert.match(newlywed.hint, /전세·월세 중이어도/);
  const jeonse = SITUATION_OPTIONS.find((o) => o.id === "jeonse");
  assert.match(jeonse.hint, /신혼이 아니고/);
});

test("집 찾기 첫 화면은 내 돈에 맞춘 제안이 먼저이고 담은 집 개념이 하나다", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  // 예시는 접혀 있다 (직접 펼친 기록만 기억). 옛 키는 누구에게나 "1"이라 안 읽는다
  assert.match(app, /show-examples-v3"\) === "1"/);
  assert.doesNotMatch(app, /show-examples-v2/);
  // 담은 집이 없으면 목록도 덱처럼 제안을 스스로 받는다
  assert.match(app, /const autoDiscover = deckNeedsDiscover \|\| listNeedsDiscover;/);
  // 첫 화면 순서: 제안 → 담은 집 줄 → 예시. 예시가 제안보다 먼저 오지 않는다
  const list = app.slice(app.indexOf('aria-label="집 찾기 목록"'));
  const heading = list.indexOf("내 돈으로 닿는 집부터 찾아요");
  const panel = list.indexOf("discoverPanel");
  const row = list.indexOf("{keptRow}");
  const examples = list.indexOf("{examplesSection}");
  assert.ok(heading > 0 && heading < panel && panel < row && row < examples);
  assert.equal(list.split("{examplesSection}").length, 2);
  // 담은 집 = 직접 담은 후보 + 북마크한 예시
  assert.match(app, /const keptCount = myCandidateCount \+ savedExampleCount/);
  const deck = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  // 덱 남기기가 담은 집(marks)에 반영된다
  assert.match(deck, /setCandidateMark\(id, "saved"\)/);
  assert.doesNotMatch(deck, /남긴 집/);
});

test("전세 나눠 조회 결과 합치기: 실패 구를 드러내고 계약 많은 순으로 정렬", async () => {
  const { mergeRentResults } = await import("../src/rents.ts");
  const mk = (name, district, count, failed) => ({
    status: "ok", mode: "aggregate", rents: [],
    suggestions: [{ name, district, dong: "동", areaSqm: 59, buildYear: 2000,
      jeonseCount: count, wolseCount: 0, latestDate: "2026-12-01",
      latestDepositMan: 30000, medianDepositMan: 30000, minDepositMan: 28000,
      maxDepositMan: 32000, medianWolseDepositMan: null, medianMonthlyRentMan: null }],
    source: "", applyUrl: "", fetchedAt: "2026-12-21T00:00:00Z",
    districts: [district], districtCount: 1, months: 2,
    ...(failed ? { warnings: { failedMonths: 1, failedDistricts: failed } } : {}),
  });
  const merged = mergeRentResults(
    [mk("가단지", "강남구", 3, ["강남구"]), mk("나단지", "마포구", 9)],
    25,
  );
  assert.equal(merged.suggestions[0].name, "나단지");
  assert.deepEqual(merged.warnings.failedDistricts, ["강남구"]);
  assert.equal(merged.districtCount, 25);
});

test("공공임대 신혼·청년 먼저, 고령자 뒤로", async () => {
  const src = readFileSync(new URL("../src/supplyPanels.tsx", import.meta.url), "utf8");
  assert.match(src, /publicRentalRank/);
  // 정렬 순서 설명 문구는 걷어냈다(Kim 지시 2026-12-22). 순위는
  // publicRentalRank가 보장하고, 화면에는 자격 고지만 남긴다.
  assert.doesNotMatch(src, /신혼·청년 공고를 먼저 표시합니다/);
  // 청약 기본 범위는 전국(Space 이식 2026-12-22), 서울 건수 병기.
  assert.match(src, /useKeptState<string>\("applyhome\|scope", "nationwide"\)/);
  assert.match(src, /서울 \{seoulCount\}곳/);
});
