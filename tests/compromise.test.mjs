/**
 * 구조 테스트 — 5탭(홈·집 찾기·청약·방법·내 정보), 추천 경로 도출, 후보 정렬,
 * 청약 카운트 단일 표시, 요약 행 핵심 숫자, 카드 지표 순서.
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
// 라우트 해석은 ②에서 순수 모듈 src/route.ts로 옮겼다(같은 동작 검사).
const route = read("src/route.ts");
const supply = read("src/supplyPanels.tsx");
const styles = read("src/styles.css");

test("탭 구성: 홈·집 찾기·청약·방법·내 정보 5개, 옛 주소 리다이렉트", () => {
  const labels = [
    ...app.matchAll(/\{ id: "(home|find|cheongyak|ways|me)", label: "([^"]+)"/g),
  ].map((m) => m[2]);
  assert.deepEqual(labels, ["홈", "집 찾기", "청약", "방법", "내 정보"]);
  assert.match(styles, /\.tabbar \{ grid-template-columns: repeat\(5,/);
  // 옛 주소는 새 탭으로 리다이렉트한다
  for (const legacy of ["today", "map", "candidates", "cheongyak", "conditions"]) {
    assert.match(route, new RegExp(`head === "${legacy}"`));
  }
  // 청약 대시보드·공공임대·청년안심은 청약 탭에만 한 번씩 마운트되고,
  // 방법 탭 청약 경로에는 탭으로 가는 링크만 남는다(중복 조회 방지)
  assert.match(app, /tab === "cheongyak" && \(/);
  for (const panel of ["ApplyhomePanel", "PublicRentalPanel", "YouthHousingPanel"]) {
    const mounts = app.match(new RegExp(`<${panel} `, "g")) ?? [];
    assert.equal(mounts.length, 1, `${panel} 마운트 ${mounts.length}곳`);
  }
  assert.match(app, /청약 탭에서 공고 보기/);
  assert.match(app, /findView === "map" && \(/);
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
  const mk = (id, name, code, text) => ({
    id, name, verdict: { code, text }, ok: false, numberMan: null,
    numberLabel: "", reason: "", nextAction: "", detail: "",
  });
  const tied = recommendPath([
    mk("now", "지금 사기", "verdict:borderline-check", "경계 · 확인 필요"),
    mk("save", "저축 후 사기", "verdict:borderline-check", "경계 · 확인 필요"),
    mk("jeonse", "전세·월세", "verdict:eligibility-check-needed", "자격 확인 필요"),
    mk("cheongyak", "청약", "verdict:eligibility-check", "자격 확인"),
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
  assert.match(app, /정렬 ▾/); // 필터 줄은 정렬, 현재 순서는 정렬 시트에서 표시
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
  // 상세 시트: 일정·주택형별 분양 최고가·원문, 계약금·자격은 공고문 확인
  assert.match(supply, /공고문에서 확인하세요/);
  assert.doesNotMatch(supply, /계약금 10% 가정/);
  assert.match(supply, /청약홈 공고 원문 보기/);
  assert.match(supply, /계약금/);
  assert.match(supply, /<Sheet label=/);
});

test("요약 행 핵심 숫자 + 후보 카드 지표 순서 통일", () => {
  // 왜 이 상한인가는 방법 탭 지금 사기 상세에 현금 합산과 함께
  assert.match(app, /왜 이 상한인가요[\s\S]{0,200}현금 합산/);
  // 비교표는 후보 더 찾기 접힘(목록)·지도 정보 접힘(지도) 안 버튼 → 시트,
  // 판단 리포트는 그 안 접힘 (정보 축소 목업, Kim 승인 2026-12-17)
  assert.doesNotMatch(app, /className="compare-float"/);
  assert.match(app, /title="후보 더 찾기"/);
  assert.match(app, /\{listCandidates\.length\}곳 비교표/);
  assert.match(app, /summary=\{`\$\{listCandidates\.length\}곳 복사해서 공유`\}/);
  // 대출 한도 비교는 홈 '왜 이 상한인가요' 아래 링크 (화면 정리 1단계)
  assert.match(app, /금리 유형별 한도 비교 ›/);
  const discoverDetail = read("src/discoverDetail.tsx");
  assert.match(discoverDetail, /label: `\$\{formatMan\(ev\.shortfallMan\)\} 부족`/);
  // 후보 카드: 이름 → 가격·면적·역만 (연식·유형·괴리·필요현금·장단점은 상세로)
  const card = read("src/candidateCard.tsx");
  const order = ["cand-name", "cand-meta"].map((label) => card.indexOf(label));
  assert.ok(order[0] < order[1], String(order));
  assert.doesNotMatch(card, /실거래보다|c\.strength|c\.weakness/);
  // 면적형 칩에 선택 가격 중복 없음
  assert.doesNotMatch(app, /전용 \{e\.candidate\.areaSqm\}㎡ · \{formatMan/);
});
