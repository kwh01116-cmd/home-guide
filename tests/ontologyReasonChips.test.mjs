// 판정 사유 칩: '왜?'는 대표 카드, '해결'은 입력칸 주소, 병목 줄 칩,
// 카드 ✕ 복귀. 칩은 해당 상태(사유·병목)일 때만 뜬다(브리프 4.6·4.7).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_CONDITIONS, evaluateCandidate } from "../src/calc.ts";
import {
  REASON_CODES,
  REASON_LINKS,
  reasonChips,
} from "../src/ontology/reasons.ts";
import { inputTarget } from "../src/ontology/inputs.ts";
import { bottleneckWhyCards, loanWaterfall } from "../src/waterfall.ts";
import { parseRoute } from "../src/route.ts";

const read = (rel) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("사유마다 왜? 카드·해결 입력칸이 레지스트리 그대로 해소된다", () => {
  const guide = read("src/guide.tsx");
  const cardIds = new Set(
    [...guide.matchAll(/^\s{2}\["([a-z0-9-]+)",/gm)].map((m) => m[1]),
  );
  for (const code of REASON_CODES) {
    const link = REASON_LINKS[code];
    const chips = reasonChips(code);
    // 왜?: 대표 카드가 있으면 그 카드, 없으면(⑨ 신설 예정) 칩 없음
    if (link.card) {
      assert.equal(chips.whyCardId, link.card.slice("card:".length), code);
      assert.ok(cardIds.has(chips.whyCardId), `${code} 카드 실재`);
    } else {
      assert.equal(chips.whyCardId, null, code);
    }
    // 해결: 대표 입력칸(첫 번째)이 주소로 해소되고, 없으면 칩 없음
    if (link.inputs.length > 0) {
      assert.equal(chips.solveInputId, link.inputs[0], code);
      assert.ok(inputTarget(chips.solveInputId), `${code} 입력칸 주소`);
    } else {
      assert.equal(chips.solveInputId, null, code);
    }
    // 칩이 하나도 없는 사유는 없다(왜?나 해결 중 하나는 항상 있다)
    assert.ok(chips.whyCardId || chips.solveInputId, code);
  }
  // 대표 사례 고정: 토허는 왜?만, 전세대출 보유는 왜?+해결(⑨ 카드 신설)
  assert.deepEqual(reasonChips("reason:land-permit"), {
    whyCardId: "land-permit",
    solveInputId: null,
  });
  assert.deepEqual(reasonChips("reason:jeonse-loan-holder"), {
    whyCardId: "jeonse-loan-holder",
    solveInputId: "input:hasJeonseLoan",
  });
  assert.deepEqual(reasonChips("reason:bang-unconfirmed"), {
    whyCardId: "mci",
    solveInputId: "input:bangGongjeExempt",
  });
  // 전용면적 해결은 후보 속성 주소로 간다
  assert.deepEqual(inputTarget(reasonChips("reason:area-missing").solveInputId), {
    kind: "candidate",
    field: "areaSqm",
  });
});

test("계산이 낸 사유 줄에는 전부 칩이 붙을 수 있다", () => {
  const ev = evaluateCandidate(56500, DEFAULT_CONDITIONS, {
    exclusiveAreaSqm: 84.3,
  });
  const reasons = [...ev.eligibilityRestrictions, ...ev.verdictReasons];
  assert.ok(reasons.length >= 3);
  for (const reason of reasons) {
    const chips = reasonChips(reason.code);
    assert.ok(chips.whyCardId, `${reason.code} 왜? 카드`);
  }
});

test("병목 줄에만 왜? 칩: 방공제는 mci, DSR은 고정금리·기존대출, 현금·LTV는 네 항", () => {
  // 예시 조건: 방공제 차감 줄이 병목
  const example = loanWaterfall(DEFAULT_CONDITIONS);
  const bang = example.rows.find((r) => r.id === "bang");
  assert.equal(bang.binding, true);
  assert.deepEqual(bottleneckWhyCards(bang), [
    { cardId: "mci", label: "방공제 면제" },
  ]);
  for (const row of example.rows.filter((r) => r.id !== "bang")) {
    assert.deepEqual(bottleneckWhyCards(row), [], `${row.id} 병목 아님`);
  }

  // 현금 많고 소득 적으면 DSR 줄이 병목
  const dsrBound = loanWaterfall({
    ...DEFAULT_CONDITIONS,
    cashMan: 30000,
    incomeMan: 3000,
  });
  const dsr = dsrBound.rows.find((r) => r.id === "dsr");
  assert.equal(dsr.binding, true);
  assert.deepEqual(
    bottleneckWhyCards(dsr).map((c) => c.cardId),
    ["fixed-rate", "existing-debt"],
  );
  for (const row of dsrBound.rows.filter((r) => r.id !== "dsr")) {
    assert.deepEqual(bottleneckWhyCards(row), [], `${row.id} 병목 아님`);
  }

  // 현금·LTV 병목은 대출 한도 네 항 카드로 간다(⑨).
  for (const id of ["cash", "ltv"]) {
    assert.deepEqual(
      bottleneckWhyCards({ id, label: id, man: 1, binding: true }),
      [{ cardId: "loan-four-caps", label: "대출 한도 네 항" }],
    );
  }
  // 칩 카드가 실제로 있는 카드인지
  const guide = read("src/guide.tsx");
  for (const id of ["mci", "fixed-rate", "existing-debt", "loan-four-caps"]) {
    assert.match(guide, new RegExp(`^\\s{2}\\["${id}",`, "m"), id);
  }
});

test("화면 배선: 상세 칩·도식 칩·✕ 복귀가 소스에 있다", () => {
  const app = read("src/App.tsx");
  const detail = read("src/detail.tsx");
  const chips = read("src/reasonChips.tsx");

  // 후보 상세: 계약 전 확인·자격 제한·판정 근거 줄에 칩, 뒤로가기는 상세로
  assert.match(detail, /ReasonChips/);
  assert.match(detail, /backLabel="상세로"/);
  assert.match(detail, /onSolveInput/);
  // App이 해결 칩을 입력칸 주소로 잇는다(후보 속성 포함)
  assert.match(app, /goToInput\(inputId, sheetCandidate\.id\)/);
  // 칩 문구는 왜?/해결만 쓴다
  assert.match(chips, />\s*왜\?\s*</);
  assert.match(chips, />\s*해결\s*</);
  assert.match(chips, /왜\? · \{card\.label\}/);

  // 도식 병목 칩 + 홈/방법 뒤로가기 문구
  assert.match(app, /bottleneckWhyCards\(r\)/);
  assert.match(app, /backLabel="홈으로"/);
  assert.match(app, /backLabel="방법으로" cardPath="now"/);

  // ✕(closeCard)는 처음 연 화면으로 돌아간다: 카드 주소가 아닌 첫 스택
  assert.match(app, /cardBackStackRef\.current\.find\(/);
  assert.match(app, /!parseRoute\(entry\.hash\)\.cardId/);
  // 복귀 대상 판정 규칙 자체: 상세·홈 주소는 카드 주소가 아니다
  assert.equal(parseRoute("#/find/sindonga").cardId, null);
  assert.equal(parseRoute("#/home").cardId, null);
  assert.equal(parseRoute("#/ways/all/mci").cardId, "mci");
});
