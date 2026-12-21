// 말투 3층 회귀 방지 (2026-12-21 Kim 승인, 목업 tone-apply-mockup-v2)
// 데이터 명사형 / 설명 해요체 한 줄 / 고지 합니다체 / 버튼 결과명
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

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
const files = allSrc().filter(
  (f) => !f.endsWith("ontology/pains.ts") && !f.endsWith("consult.tsx"),
);
const text = files.map((f) => readFileSync(f, "utf8")).join("\n");

test("버튼·판정 금지 표현 없음", () => {
  for (const banned of [
    "왜 이 상한인가요",
    "왜 이 결론인가요",
    "빠듯해요",
    "남겼어요",
    "다시 불러오기",
    "내 후보로 담기",
    "살 수 있는 집 보기",
    "내 현금·소득 넣기",
    "불가 쪽이에요",
    "가능 쪽이에요",
  ]) {
    assert.ok(!text.includes(banned), `금지 표현 잔존: ${banned}`);
  }
});

test("AI티 금지 표현 없음", () => {
  for (const banned of ["한눈에", "총정리", "놓치지 마세요", "해 드릴게요", "제안해 드려요"]) {
    assert.ok(!text.includes(banned), `금지 표현 잔존: ${banned}`);
  }
});

test("고지층 합니다체 존재 (자격·잠정·실거래·전세가율)", () => {
  for (const notice of [
    "자격 확인 전 잠정 판정입니다",
    "신청 자격은 공고문 확인이 필요합니다",
    "현재 매물이 있다는 뜻이 아닙니다",
    "보증금 회수가 어려울 수 있습니다",
  ]) {
    assert.ok(text.includes(notice), `고지 문장 없음: ${notice}`);
  }
});

test("버튼 결과명 존재", () => {
  for (const label of ["산출 근거 보기", "판정 근거 보기", "후보로 유지", "후보로 담기", "다시 조회하기"]) {
    assert.ok(text.includes(label), `버튼 라벨 없음: ${label}`);
  }
});
