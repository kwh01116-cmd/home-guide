// 입력 효과 판정·표기 규칙: type=number → text 전환 뒤에도 기존 파싱·
// 정규화(빈 값=미입력과 0 구분, 소수 허용 칸, 붙여넣기 숫자 추출)가
// 깨지지 않는지 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_MONEY_MAN,
  caretAfterFormat,
  commaText,
  formatRawAmountText,
  judgeAmountInput,
  judgePriceTextInput,
  significantCount,
} from "../src/inputFx.ts";
import { parsePriceMan } from "../src/find.ts";

const money = { max: MAX_MONEY_MAN, maxMessage: "100억원을 넘게 입력할 수 없어요." };
const moneyDecimal = { ...money, decimal: true };

test("빈 값은 미입력, 0은 유효한 값으로 구분한다", () => {
  assert.deepEqual(judgeAmountInput("", money), { state: "empty" });
  assert.deepEqual(judgeAmountInput("   ", money), { state: "empty" });
  assert.deepEqual(judgeAmountInput("0", money), { state: "valid", value: 0 });
  assert.deepEqual(judgeAmountInput("00", money), { state: "valid", value: 0 });
});

test("기존 정규화 유지: 쉼표·단위 글자가 섞여도 숫자만 읽는다", () => {
  assert.deepEqual(judgeAmountInput("5,000", money), { state: "valid", value: 5000 });
  assert.deepEqual(judgeAmountInput("5,000만원", money), { state: "valid", value: 5000 });
  assert.deepEqual(judgeAmountInput(" 6000 ", money), { state: "valid", value: 6000 });
  assert.deepEqual(judgeAmountInput("05000", money), { state: "valid", value: 5000 });
});

test("음수는 오류다", () => {
  assert.equal(judgeAmountInput("-5", money).state, "error");
  assert.match(judgeAmountInput("-5", money).message, /음수/);
  assert.equal(judgeAmountInput("-", money).state, "error");
});

test("100억원 초과는 오류, 100억원까지는 유효하다", () => {
  assert.deepEqual(judgeAmountInput("1000000", money), {
    state: "valid",
    value: 1_000_000,
  });
  const over = judgeAmountInput("2000000", money);
  assert.equal(over.state, "error");
  assert.match(over.message, /100억원/);
  // 정상 범위(예시·일반 매수 범위)는 막지 않는다
  assert.equal(judgeAmountInput("70000", money).state, "valid");
  assert.equal(judgeAmountInput("150000", money).state, "valid");
});

test("소수 허용 칸은 소수를 유지한다 (자격·전세·월세·첫 진입·시뮬레이터)", () => {
  assert.deepEqual(judgeAmountInput("4.6", { decimal: true }), {
    state: "valid",
    value: 4.6,
  });
  assert.deepEqual(judgeAmountInput("5000.5", moneyDecimal), {
    state: "valid",
    value: 5000.5,
  });
  assert.deepEqual(judgeAmountInput("30.5", { decimal: true }), {
    state: "valid",
    value: 30.5,
  });
  // 입력 중간의 "4."는 4로 읽힌다
  assert.deepEqual(judgeAmountInput("4.", { decimal: true }), {
    state: "valid",
    value: 4,
  });
});

test("정수 칸의 소수점은 조용히 다른 숫자로 읽지 않고 오류로 알린다", () => {
  const r = judgeAmountInput("1.5", {
    ...money,
    integerMessage: "만원 단위 정수만 입력해 주세요.",
  });
  assert.equal(r.state, "error");
  assert.match(r.message, /정수/);
});

test("소수점 중복은 오류다", () => {
  assert.equal(judgeAmountInput("1.2.3", { decimal: true }).state, "error");
});

test("칸별 상한: 자금비용률·나이 같은 비금액 칸", () => {
  const rate = { decimal: true, max: 100, maxMessage: "100%/년을 넘게 입력할 수 없어요." };
  assert.equal(judgeAmountInput("4.6", rate).state, "valid");
  assert.equal(judgeAmountInput("100", rate).state, "valid");
  assert.equal(judgeAmountInput("101", rate).state, "error");
  const age = { decimal: true, max: 150, maxMessage: "150세를 넘게 입력할 수 없어요." };
  assert.equal(judgeAmountInput("34", age).state, "valid");
  assert.equal(judgeAmountInput("200", age).state, "error");
});

test("쉼표 표기: 정수부만 묶고 소수부는 그대로", () => {
  assert.equal(commaText(5000), "5,000");
  assert.equal(commaText(0), "0");
  assert.equal(commaText(4.6), "4.6");
  assert.equal(commaText(1234567), "1,234,567");
  assert.equal(commaText(5000.5), "5,000.5");
});

test("입력 중 표기: 쉼표 삽입, 부호·소수점·말단 소수점 유지", () => {
  assert.equal(formatRawAmountText("5000"), "5,000");
  assert.equal(formatRawAmountText("5,000"), "5,000");
  assert.equal(formatRawAmountText("-5"), "-5");
  assert.equal(formatRawAmountText("-"), "-");
  assert.equal(formatRawAmountText("4."), "4.");
  assert.equal(formatRawAmountText("4.60"), "4.60");
  assert.equal(formatRawAmountText("05000"), "5,000");
  assert.equal(formatRawAmountText(""), "");
  assert.equal(formatRawAmountText("만원"), "");
});

test("커서 복원: 쉼표가 끼어도 같은 숫자 뒤에 남는다", () => {
  // "5000" 끝에 커서 → "5,000" 끝
  assert.equal(caretAfterFormat("5,000", significantCount("5000", 4)), 5);
  // "50|00" → "5,0|00" (숫자 2개 뒤)
  assert.equal(caretAfterFormat("5,000", significantCount("5000", 2)), 3);
  // 맨 앞
  assert.equal(caretAfterFormat("5,000", 0), 0);
});

test("텍스트형 보증금 예산: 기존 parsePriceMan 해석을 그대로 쓴다", () => {
  const judge = (raw) => judgePriceTextInput(raw, parsePriceMan(raw));
  assert.deepEqual(judge(""), { state: "empty" });
  assert.deepEqual(judge("3억3천"), { state: "valid", value: 33000 });
  assert.deepEqual(judge("5억"), { state: "valid", value: 50000 });
  assert.deepEqual(judge("33000"), { state: "valid", value: 33000 });
  assert.deepEqual(judge("0"), { state: "valid", value: 0 }); // 0 = 예산 무관
  assert.equal(judge("-3억").state, "error");
  assert.equal(judge("200억").state, "error"); // 100억원 초과
  assert.equal(judge("abc").state, "error");
  assert.equal(judge("만원").state, "error");
});
