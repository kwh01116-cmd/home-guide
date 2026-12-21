/**
 * 상황적합 판정 테스트: 5축·트리거·직장역 검색·지역 비교.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_CONDITIONS, diagnose } from "../src/calc.ts";
import {
  candidateFitAxes,
  guideFit,
  parseFitInput,
  regionCompare,
  searchStations,
  workLegs,
} from "../src/fit.ts";

const STATIONS = [
  ["강남", "2호선", 37.49805, 127.02795],
  ["강남", "신분당선", 37.497385, 127.027879],
  ["여의도", "5호선", 37.521678, 126.924318],
  ["여의도", "서울 도시철도 9호선", 37.521744, 126.924167],
  ["서울대입구", "2호선", 37.481247, 126.952739],
  ["사당", "2호선", 37.476536, 126.981631],
  ["사당", "4호선", 37.476263, 126.981636],
];

const CANDIDATE = {
  id: "a",
  name: "예시 단지",
  address: "관악구 봉천동",
  priceMan: 56_500,
  rooms: 3,
  builtYear: 1994,
  households: 107,
  lat: 37.481,
  lng: 126.953,
  coordPrecision: "exact",
};

const baseArgs = (over = {}) => ({
  conditions: DEFAULT_CONDITIONS,
  ceilingMan: diagnose(DEFAULT_CONDITIONS).ceilingMan,
  regionLabel: "서울 관악구",
  candidateKind: "예시 후보",
  candidates: [CANDIDATE],
  fit: {},
  stations: STATIONS,
  now: new Date("2026-12-16T12:00:00+09:00"),
  ...over,
});

test("직장역 검색: 환승 노선 합치고 역 접미사 무시", () => {
  const hits = searchStations(STATIONS, "강남역");
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].lines, ["2호선", "신분당선"]);
  assert.equal(searchStations(STATIONS, "").length, 0);
  assert.equal(searchStations(STATIONS, "없는역").length, 0);
});

test("parseFitInput: 잘못된 값은 버리고 확인 필요로 남긴다", () => {
  const parsed = parseFitInput({
    workMine: { name: "강남", lines: ["2호선"], lat: 37.49, lng: 127.02 },
    workSpouse: { name: "", lat: "x", lng: 1 },
    marriageRegistered: "yes",
    jeonseExpiry: "2027-13-01",
    childbirthPlan: "soon",
  });
  assert.equal(parsed.workMine.name, "강남");
  assert.equal(parsed.workSpouse, undefined);
  assert.equal(parsed.marriageRegistered, undefined);
  assert.equal(parsed.jeonseExpiry, undefined);
  assert.equal(parsed.childbirthPlan, "soon");
  assert.deepEqual(parseFitInput(null), {});
});

test("처음 입력만으로: 돈·경로·지역 판정, 두 직장·시기는 ? 확인 필요", () => {
  const fit = guideFit(baseArgs());
  const byId = Object.fromEntries(fit.axes.map((a) => [a.id, a]));
  assert.equal(fit.axes.length, 5);
  assert.equal(byId.money.mark, "no"); // 예시 상한 1.6억대 vs 후보 5.65억
  assert.match(byId.money.line, /부족/);
  assert.equal(byId.work.mark, "q");
  assert.equal(byId.work.actionLabel, "직장역 2개 넣기");
  assert.equal(byId.timing.mark, "q");
  assert.equal(byId.timing.actionLabel, "혼인신고 여부 넣기");
  assert.ok(["ok", "q"].includes(byId.path.mark));
  assert.equal(byId.region.mark, "no");
  assert.ok(fit.headline.length > 0);
  assert.match(fit.decisive, /모자라요|상한/);
});

test("부족액 문장은 가격-상한이 아니라 필요현금-보유현금으로 풀어 쓴다", () => {
  // 예시 후보 5.65억·상한 1.63억·부족 2.68억: 가격-상한(4.02억)과
  // 부족액이 달라, 나란히 놓으면 틀린 뺄셈으로 읽힌다.
  const fit = guideFit(baseArgs());
  assert.match(fit.decisive, /필요현금이/);
  assert.match(fit.decisive, /가진 현금은/);
  assert.doesNotMatch(fit.decisive, /상한은 .*이라 .* 모자라요/);
  const money = fit.axes.find((a) => a.id === "money");
  assert.match(money.line, /필요현금이 .* 부족/);
});

test("직장역 2개 넣으면 직선거리 판정, 소요시간 단정 없음", () => {
  const [mine] = searchStations(STATIONS, "강남");
  const [spouse] = searchStations(STATIONS, "여의도");
  const fit = guideFit(baseArgs({ fit: { workMine: mine, workSpouse: spouse } }));
  const work = fit.axes.find((a) => a.id === "work");
  assert.match(work.line, /나 강남역 직선 약/);
  assert.match(work.line, /배우자 여의도역 직선 약/);
  assert.doesNotMatch(work.line, /분/);
  const legs = workLegs(CANDIDATE, { workMine: mine, workSpouse: spouse }, STATIONS);
  // 후보 최근접 서울대입구(2호선) — 강남은 같은 노선, 여의도는 환승 필요
  assert.equal(legs[0].relation, "같은 노선");
  assert.equal(legs[1].relation, "환승 필요");
});

test("한쪽 직장만 넣으면 ? + 거부권 트리거", () => {
  const [mine] = searchStations(STATIONS, "강남");
  const fit = guideFit(baseArgs({ fit: { workMine: mine } }));
  assert.equal(fit.axes.find((a) => a.id === "work").mark, "q");
  assert.ok(fit.triggers.some((t) => t.id === "veto"));
});

test("트리거는 해당 상태일 때만: 기본 상태에선 순서·절벽 없음", () => {
  const fit = guideFit(baseArgs());
  assert.ok(!fit.triggers.some((t) => t.id === "order"));
  assert.ok(!fit.triggers.some((t) => t.id === "cliff"));
  // 1994년차 후보라 출구 리스크는 뜬다
  assert.ok(fit.triggers.some((t) => t.id === "exit"));
});

test("혼인신고 전이면 순서 트리거 + 시기 ? + 왜? 칩은 혼인신고 시점 카드", () => {
  const fit = guideFit(baseArgs({ fit: { marriageRegistered: false } }));
  const order = fit.triggers.find((t) => t.id === "order");
  assert.ok(order);
  assert.deepEqual(order.whyCard, { cardId: "marriage-timing", label: "혼인신고 시점" });
  const timing = fit.axes.find((a) => a.id === "timing");
  assert.equal(timing.mark, "q");
  assert.match(timing.line, /혼인신고 전/);
});

test("합산소득이 정책 경계 근처면 절벽 트리거", () => {
  const conditions = { ...DEFAULT_CONDITIONS, spouseIncomeMan: 2_400 }; // 합산 8,400만
  const fit = guideFit(baseArgs({ conditions }));
  assert.ok(fit.triggers.some((t) => t.id === "cliff"));
});

test("계약 단계 후보가 있으면 순서 트리거가 계약 문구로", () => {
  const fit = guideFit(baseArgs({ contractCandidateName: "예시 단지" }));
  const order = fit.triggers.find((t) => t.id === "order");
  assert.match(order.line, /계약금 지급은 하지 마시기 바랍니다/);
});

test("전세 만기 임박이면 시기 축이 먼저 막는다", () => {
  const fit = guideFit(baseArgs({ fit: { jeonseExpiry: "2027-02" } }));
  const timing = fit.axes.find((a) => a.id === "timing");
  assert.equal(timing.mark, "no");
  assert.match(timing.line, /전세 만기/);
});

test("후보 5축: 돈 부족·경로 어긋남·지역 안", () => {
  const axes = candidateFitAxes({
    conditions: DEFAULT_CONDITIONS,
    candidate: CANDIDATE,
    fit: {},
    stations: STATIONS,
    recommendedPathId: "jeonse",
    inChosenRegion: true,
    regionLabel: "서울 관악구",
    now: new Date("2026-12-16T12:00:00+09:00"),
  });
  const byId = Object.fromEntries(axes.map((a) => [a.id, a]));
  assert.equal(byId.money.mark, "no");
  assert.match(byId.money.line, /필요현금/);
  assert.equal(byId.work.mark, "q");
  assert.equal(byId.path.mark, "no");
  assert.equal(byId.region.mark, "ok");
});

test("지역 비교: 다른 지역 후보와 나란히, 포기하는 것 표시", () => {
  const other = {
    ...CANDIDATE,
    id: "b",
    name: "경기 단지",
    address: "성남시 분당구",
    priceMan: 48_000,
    builtYear: 2020,
    lat: 37.38,
    lng: 127.12,
  };
  const cmp = regionCompare(baseArgs({ compareCandidates: [CANDIDATE, other] }));
  assert.equal(cmp.columns[0].label, "예시 단지");
  assert.equal(cmp.columns[1].label, "경기 단지");
  assert.equal(cmp.rows.length, 5);
  assert.match(cmp.rows[4].cells[0], /부족/);
  assert.match(cmp.conclusion, /닿지 않아요|닿아요/);
  // 후보가 하나뿐이면 비교를 만들지 않는다
  assert.equal(regionCompare(baseArgs({ compareCandidates: [CANDIDATE] })), null);
});
