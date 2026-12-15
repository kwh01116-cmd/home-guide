/**
 * 절충안 테스트 — 5탭(청약 채널 분리), 추천 경로 도출, 후보 정렬,
 * 청약 카운트 단일 표시, 접힌 헤더 핵심 숫자, 카드 지표 순서.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DEFAULT_CONDITIONS,
  evaluatePaths,
  recommendPath,
} from "../src/calc.ts";
import {
  CANDIDATE_SORTS,
  candidateSortLabel,
  sortCandidateEntries,
} from "../src/candidateSort.ts";
import {
  filterApplyhomeNotices,
  sortApplyhomeNotices,
} from "../src/rents.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const supply = read("src/supplyPanels.tsx");
const styles = read("src/styles.css");

test("탭 구성: 가이드·지도·후보·청약·내 조건 5개, 청약은 채널 탭", () => {
  const labels = [...app.matchAll(/\{ id: "(today|map|candidates|cheongyak|conditions)", label: "([^"]+)"/g)]
    .map((m) => m[2]);
  assert.deepEqual(labels, ["가이드", "지도", "후보", "청약", "내 조건"]);
  assert.match(styles, /\.tabbar \{ grid-template-columns: repeat\(5,/);
  // 청약 패널은 청약 탭에서만 렌더되고, 가이드 홈 경로는 탭으로 연결만 한다.
  assert.match(app, /tab === "cheongyak" && \(/);
  assert.doesNotMatch(app, /tab === "today" && guidePath === "cheongyak"/);
  assert.match(app, /path === "cheongyak"\s*\?\s*navigate\("cheongyak"\)/);
  // 지도 탭 유지
  assert.match(app, /tab === "map" && \(/);
  assert.match(app, /<MapTab/);
});

test("추천 경로: 판정에서 도출하고 동률·불확실·불가를 표시한다", () => {
  const rich = recommendPath(
    evaluatePaths({ ...DEFAULT_CONDITIONS, cashMan: 50000 }, [56500]),
  );
  assert.equal(rich.pathId, "now");
  assert.equal(rich.uncertain, false);

  const saving = recommendPath(
    evaluatePaths(
      { ...DEFAULT_CONDITIONS, cashMan: 20000, monthlySavingMan: 400 },
      [45000],
    ),
  );
  assert.equal(saving.pathId, "save");

  // 예시 조건: 전세 자격 미확정이라 잠정 추천으로 표시
  const example = recommendPath(evaluatePaths(DEFAULT_CONDITIONS, [56500, 67000]));
  assert.equal(example.pathId, "jeonse");
  assert.equal(example.uncertain, true);
  assert.match(example.reason, /잠정/);

  // 동률(경계·경계)이면 임의로 고르지 않는다
  const mk = (id, name, verdict) => ({
    id, name, verdict, ok: false, numberMan: null,
    numberLabel: "", reason: "", nextAction: "", detail: "",
  });
  const tied = recommendPath([
    mk("now", "지금 사기", "경계 · 확인 필요"),
    mk("save", "저축 후 사기", "경계 · 확인 필요"),
    mk("jeonse", "전세·월세", "자격 확인 필요"),
    mk("cheongyak", "청약", "자격 확인"),
  ]);
  assert.equal(tied.pathId, null);
  assert.deepEqual(tied.tiedIds, ["now", "save"]);
  assert.match(tied.reason, /동률/);

  // 현금 0·후보 없음이면 추천하지 않는다 (청약은 자격 미판정이라 제외)
  const none = recommendPath(
    evaluatePaths({ ...DEFAULT_CONDITIONS, cashMan: 0 }, []),
  );
  assert.equal(none.pathId, null);
  assert.equal(none.uncertain, true);
});

test("경로 카드 공통 필드: 근거·다음 행동이 있고 핵심 숫자를 반복하지 않는다", () => {
  const paths = evaluatePaths(DEFAULT_CONDITIONS, [56500, 67000]);
  for (const path of paths) {
    assert.ok(path.reason.length > 0, path.id);
    assert.ok(path.nextAction.length > 0, path.id);
  }
  // 저축 카드는 개월만 — 부족액은 지금 사기 카드와 중복이라 빼앗다
  const save = paths.find((p) => p.id === "save");
  assert.match(save.numberLabel, /^약 \d+개월$/);
  const jeonse = paths.find((p) => p.id === "jeonse");
  assert.match(jeonse.numberLabel, /^보증금 /);
  assert.doesNotMatch(jeonse.numberLabel, /신혼 현금/);
});

const entry = (name, priceMan, gapPct, lastTradeMan, stationWalkMin, shortfallMan) => ({
  candidate: { name, priceMan, gapPct, lastTradeMan, stationWalkMin },
  eval: { shortfallMan },
});

test("후보 정렬: 사실상 같은 정렬(호가순·상한차이순) 없음, 문구와 순서 일치", () => {
  assert.deepEqual(
    CANDIDATE_SORTS.map((s) => s.label),
    ["부족액 적은 순", "실거래 괴리 작은 순", "역 도보 짧은 순"],
  );
  const entries = [
    entry("가", 60000, 10, 54000, 5, 3000),
    entry("나", 50000, -2, 51000, 12, 1000),
    entry("다", 55000, 0, 0, 0, 2000),
  ];
  assert.deepEqual(
    sortCandidateEntries(entries, "shortfall").map((e) => e.candidate.name),
    ["나", "다", "가"],
  );
  // 괴리 미입력(다)은 뒤로
  assert.deepEqual(
    sortCandidateEntries(entries, "gap").map((e) => e.candidate.name),
    ["나", "가", "다"],
  );
  // 도보 미입력(다)은 뒤로
  assert.deepEqual(
    sortCandidateEntries(entries, "walk").map((e) => e.candidate.name),
    ["가", "나", "다"],
  );
  // 화면 문구는 같은 상수에서 온다
  assert.match(app, /candidateSortLabel\(candidateSort\)/);
  assert.equal(candidateSortLabel("gap"), "실거래 괴리 작은 순");
  // 원본 배열은 건드리지 않는다
  assert.equal(entries[0].candidate.name, "가");
});

const notice = (over) => ({
  houseManageNo: "1", pblancNo: "1", category: "apt", categoryLabel: "APT 분양",
  status: "open", statusLabel: "", receiptDays: 3, name: "단지", areaName: "서울",
  address: "서울 어딘가", houseTypeName: "", recruitDate: "2026-12-10",
  receiptBegin: "2026-12-15", receiptEnd: "2026-12-17", winnerDate: null,
  contractBegin: null, contractEnd: null, totalHouseholds: null, builder: "",
  url: null, minPriceMan: 50000, maxPriceMan: 60000, houseTypes: [],
  ...over,
});

test("청약 피드: 마감 임박·무순위 맨 위, 지역/유형/상태/분양가 필터", () => {
  const notices = [
    notice({ name: "예정", status: "upcoming", receiptBegin: "2026-12-20", receiptEnd: "2026-12-22" }),
    notice({ name: "접수중", status: "open", receiptEnd: "2026-12-18" }),
    notice({ name: "무순위", category: "remndr", categoryLabel: "무순위·잔여세대", status: "open", receiptEnd: "2026-12-19" }),
    notice({ name: "마감임박", status: "closing", receiptEnd: "2026-12-16" }),
  ];
  assert.deepEqual(
    sortApplyhomeNotices(notices).map((n) => n.name),
    ["마감임박", "무순위", "접수중", "예정"],
  );
  const base = { status: "all", area: "", type: "", priceCapMan: null };
  assert.equal(filterApplyhomeNotices(notices, { ...base, status: "remndr" }).length, 1);
  assert.equal(filterApplyhomeNotices(notices, { ...base, area: "부산" }).length, 0);
  assert.equal(
    filterApplyhomeNotices(notices, { ...base, type: "무순위·잔여세대" }).length,
    1,
  );
  assert.equal(filterApplyhomeNotices(notices, { ...base, priceCapMan: 40000 }).length, 0);
  assert.equal(filterApplyhomeNotices(notices, { ...base, priceCapMan: 50000 }).length, 4);
});

test("청약 카운트는 요약 한 곳에만 (필터 칩·탭 배지 중복 금지)", () => {
  // counts.* 렌더는 요약 한 줄뿐
  const countRenders = supply.match(/counts\.(closing|open|upcoming|remndr)/g) ?? [];
  const summary = supply.slice(
    supply.indexOf('className="conclusion"'),
    supply.indexOf("</p>", supply.indexOf('className="conclusion"')),
  );
  const summaryRenders = summary.match(/counts\.(closing|open|upcoming|remndr)/g) ?? [];
  assert.equal(countRenders.length, summaryRenders.length);
  assert.doesNotMatch(supply, /countFor\(/);
  // 탭 배지는 후보 수만, 청약 카운트 배지 없음
  assert.doesNotMatch(app, /t\.id === "cheongyak" && <span className="tab-count"/);
  // 상세 시트: 일정·분양가·계약금 추정·원문·자격 원문 기준
  assert.match(supply, /자격·순위·거주요건은 이 화면에서 판정하지 않아요/);
  assert.match(supply, /청약홈 공고 원문 보기/);
  assert.match(supply, /계약금/);
  assert.match(supply, /<Sheet label=/);
});

test("접힌 헤더 핵심 숫자 + 후보 카드 지표 순서 통일", () => {
  assert.match(app, /<Fold title="왜 이 상한인가요" summary=\{`현금 /);
  assert.match(app, /<Fold title="비교표" summary=\{`\$\{listCandidates\.length\}곳 한눈에`\}>/);
  assert.match(app, /summary=\{`\$\{listCandidates\.length\}곳 복사해서 공유`\}/);
  assert.match(app, /<Fold title="대출 대시보드" summary="금리 유형 4개 한도 비교">/);
  const discoverDetail = read("src/discoverDetail.tsx");
  assert.match(discoverDetail, /summary=\{`부족 \$\{formatMan\(ev\.shortfallMan\)\}/);
  // 후보 카드: 가격 → 실거래 괴리 → 역 도보 순서, 같은 stat-num 크기
  const cardAll = app.slice(app.indexOf("function CandidateCard"));
  const card = cardAll.slice(cardAll.indexOf('className="stat-3col"'));
  const order = ["가격", "실거래 괴리", "도보"].map((label) => card.indexOf(label));
  assert.ok(order[0] < order[1] && order[1] < order[2], String(order));
  // 면적형 칩에 선택 가격 중복 없음
  assert.doesNotMatch(app, /전용 \{e\.candidate\.areaSqm\}㎡ · \{formatMan/);
});
