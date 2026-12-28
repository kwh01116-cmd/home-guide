// B3 데이터 신뢰 다듬기: 서버 오류 원문·HTTP 코드·진단 정보가 화면에
// 새지 않고, stale 표기가 화면 간 통일되는지 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  serverErrorCode,
  userFacingErrorMessage,
} from "../src/userError.ts";
import {
  fetchedAtLabel,
  fetchedDateLabel,
  freshnessLabel,
} from "../src/freshness.ts";

test("오류 코드는 안내+다음 행동으로 바뀌고 원문·상태코드는 안 실린다", () => {
  const msg = userFacingErrorMessage(
    { code: "TRADE_UPSTREAM_ERROR", status: 502 },
    "폴백",
  );
  assert.match(msg, /공공데이터 서버가 잠시 응답하지 않아요/);
  assert.match(msg, /다시 조회하면/);
  assert.doesNotMatch(msg, /502|TRADE_UPSTREAM|바랍니다/);
  // 모르는 코드는 호출부 fallback (서버 원문 아님)
  assert.equal(
    userFacingErrorMessage({ code: "WHATEVER" }, "단지 제안을 불러오지 못했어요."),
    "단지 제안을 불러오지 못했어요.",
  );
  assert.equal(userFacingErrorMessage(null, "폴백"), "폴백");
});

test("serverErrorCode는 코드만 꺼내고 원문은 버린다", () => {
  assert.equal(
    serverErrorCode({ error: { code: "EMAIL_TAKEN", message: "원문" } }),
    "EMAIL_TAKEN",
  );
  assert.equal(serverErrorCode({ message: "최상위 원문" }), "");
  assert.equal(serverErrorCode(null), "");
});

test("stale 표기는 전 화면 같은 문장이다", () => {
  const iso = "2026-12-28T05:30:00.000Z"; // KST 14:30
  assert.equal(fetchedAtLabel(iso), "12월 28일 14:30 조회");
  assert.equal(freshnessLabel(iso, false), "12월 28일 14:30 조회");
  assert.equal(freshnessLabel(iso, true), "이전 조회 결과 · 12월 28일 14:30 조회");
  assert.equal(fetchedAtLabel(null), "조회 시각 확인 필요");
  assert.equal(fetchedDateLabel(iso, true), "이전 조회 결과 · 12월 28일 조회");
  assert.equal(fetchedDateLabel(iso, false), "12월 28일 조회");
});

const SRC = new URL("../src/", import.meta.url).pathname;
function allSrc(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? allSrc(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

test("화면 코드에 서버 오류 원문·상태코드 노출 패턴이 없다", () => {
  const text = allSrc()
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  // HTTP 상태 코드를 문구에 넣는 패턴
  assert.doesNotMatch(text, /실패했습니다 \(\$\{/);
  assert.doesNotMatch(text, /`(?:geocoder|policy-news) \$\{/);
  // 서버 error.message를 그대로 던지는 패턴
  assert.doesNotMatch(text, /error\?\.message \?\?/);
  assert.doesNotMatch(text, /typeof error\?\.message === "string" \? error\.message/);
  assert.doesNotMatch(text, /record\?\.message/);
});

test("내부 용어 점값·병목·괴리가 사용자 문구에 없다 (검색 별칭 제외)", () => {
  for (const file of allSrc()) {
    if (file.endsWith("ontology/concepts.ts")) continue; // 검색 별칭만 허용
    const lines = readFileSync(file, "utf8").split("\n");
    for (const line of lines) {
      if (/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line)) continue; // 주석은 내부 언어 허용
      assert.doesNotMatch(
        line,
        /점값|병목|괴리/,
        `${file}: ${line.trim()}`,
      );
    }
  }
});
