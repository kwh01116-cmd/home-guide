// 영수증 계산 연결 테스트.
// 릴스 영수증 숫자(6억·생애최초·현금 2.5억·연소득 1억·연 4.5% 30년)와
// 앱 계산(src/calc.ts)이 일치하는지 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReceipt,
  clampReceiptPriceMan,
  formatReceiptMan,
} from "../src/receipt.ts";
import { DEFAULT_CONDITIONS } from "../src/calc.ts";
import { parseRoute, routeHash } from "../src/route.ts";

test("릴스 숫자 대조: 6억·현금 2.5억·연소득 1억·생애최초", () => {
  const r = buildReceipt(
    60_000,
    { cashMan: 25_000, incomeMan: 10_000, existingDebtMan: 0, firstHome: true },
    { source: "example" },
  );
  assert.equal(r.loanMan, 42_000, "대출 4억 2,000만");
  assert.equal(r.acquisitionTaxMan, 400, "취득세 감면 후 400만");
  assert.equal(r.localEducationTaxMan, 60, "지방교육세 60만");
  assert.equal(r.brokerageMan, 264, "중개보수 264만");
  assert.equal(r.requiredCashMan, 18_724, "필요 현금 1억 8,724만");
  assert.equal(r.monthlyMan, 213, "매달 213만");
  assert.equal(formatReceiptMan(r.requiredCashMan), "1억\u00a08,724만원");
});

test("예시값(현금 5,000만·연소득 6,000만) 6억이면 전세 먼저 도장", () => {
  const r = buildReceipt(60_000, DEFAULT_CONDITIONS, { source: "example" });
  assert.equal(r.source, "example");
  assert.ok(r.shortfallMan > 0);
  assert.equal(r.stampText, "지금은 전세 먼저가 맞아요");
  assert.ok(r.premiseText.includes("연 4.5%"));
  assert.ok(r.premiseText.includes("30년"));
  assert.ok(r.noticeText.includes("등기"));
  assert.ok(!r.noticeText.includes("실제 한도"));
});

test("가격 클램프·스냅", () => {
  assert.equal(clampReceiptPriceMan(60_200), 60_000);
  assert.equal(clampReceiptPriceMan(60_300), 60_500);
  assert.equal(clampReceiptPriceMan(1), 10_000);
  assert.equal(clampReceiptPriceMan(999_999), 150_000);
  assert.equal(clampReceiptPriceMan(Number.NaN), 60_000);
});

test("항목 줄 합계가 필요한 현금과 맞는다", () => {
  const r = buildReceipt(75_000, DEFAULT_CONDITIONS, { source: "example" });
  const sum = r.lines
    .filter((l) => l.id !== "price" && l.id !== "loan")
    .reduce((acc, l) => acc + l.amountMan, 0);
  assert.equal(sum, r.requiredCashMan);
});


test("영수증 주소 파싱·생성", () => {
  assert.equal(parseRoute("#/receipt").receipt, true);
  assert.equal(parseRoute("#/receipt").receiptPriceMan, null);
  assert.equal(parseRoute("#/receipt/60000").receiptPriceMan, 60_000);
  assert.equal(parseRoute("#/receipt/abc").receiptPriceMan, null);
  assert.equal(parseRoute("#/home").receipt, false);
  assert.equal(
    routeHash("home", null, { receipt: true, receiptPriceMan: 60_000 }),
    "#/receipt/60000",
  );
  assert.equal(routeHash("home", null, { receipt: true }), "#/receipt");
});
