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

// --- 2026-12-21 전수 감사 강화 (Kim 실기기 사진: 가이드 본문·명령형 잔존) ---
const guideSrc = readFileSync(join(SRC, "guide.tsx"), "utf8");
const HAEO = /(해요|이에요|예요|어요|아요|돼요|봐요|줘요|네요|까요|려요|져요|싸요|달라요|바꿔요|갈라요|갈려요|맞아요|없어요|있어요)/g;

test("명령형 없음: 하세요·보세요·마세요·주세요 (고지는 합니다체)", () => {
  for (const banned of ["하세요", "보세요", "마세요", "주세요", "두세요", "바랍니다"]) {
    assert.ok(!text.includes(banned), `명령형 잔존: ${banned}`);
  }
});

test("가이드 본문(detail) 해요체 없음: 결론 한 줄만 설명층", () => {
  // RAW 카드 배열에서 카드 헤더 줄(제목·결론·핵심숫자)을 빼면 본문만 남는다.
  const rawStart = guideSrc.indexOf("const RAW");
  const rawEnd = guideSrc.indexOf("\n];", rawStart);
  const raw = guideSrc.slice(rawStart, rawEnd);
  const bodyLines = raw
    .split("\n")
    .filter((line) => !/^\s*\["/.test(line) && !line.includes("const RAW"));
  const body = bodyLines.join("\n");
  const hits = body.match(HAEO) ?? [];
  assert.equal(hits.length, 0, `가이드 본문 해요체 잔존: ${hits.join(",")}`);
  // 결론(verdict) 해요체는 카드당 한 줄까지만: 전체 해요체 ≤ 카드 수
  const cardCount = (raw.match(/^\s*\["[a-z0-9-]+",/gm) ?? []).length;
  const total = (raw.match(HAEO) ?? []).length;
  assert.ok(cardCount >= 50, `가이드 카드 수 이상: ${cardCount}`);
  assert.ok(total <= cardCount, `가이드 해요체 ${total} > 카드 수 ${cardCount}`);
});

test("혼인신고 시트 본문은 명사형·합니다체 (사진 지적 문장)", () => {
  for (const fixed of [
    "정책대출은 부부합산 소득 기준",
    "신혼특공은 혼인신고일부터 7년",
    "부부 중복청약 규칙은 별도 확인이 필요합니다",
    "확정으로 볼 수 없습니다",
    "배우자 사이 증여공제",
    "사용 불가",
  ]) {
    assert.ok(guideSrc.includes(fixed), `혼인신고 본문 없음: ${fixed}`);
  }
});

test("오류 안내는 해요체+다음 행동, 고지는 합니다체, 데이터 칩은 명사형", () => {
  // B3(2026-12-29, 검수 중요 10): 오류 안내는 고지가 아니라 설명층이라
  // 해요체 한 줄 + 다음 행동으로 쓴다. 명령형 변형은 금지 목록이 막는다.
  for (const banned of [
    "다시 시도해 주시기 바랍니다",
    "살 수 있어요</StatusChip>",
    "표는 옆으로 밀어 볼 수 있어요",
  ]) {
    assert.ok(!text.includes(banned), `명령형·데이터 해요체 잔존: ${banned}`);
  }
  assert.ok(text.includes("매수 가능"), "판정 칩 명사형 없음");
  assert.ok(
    text.includes("잠시 뒤 다시 조회하면 볼 수 있어요"),
    "오류 안내 다음 행동 없음",
  );
  // 자격·책임 고지층은 합니다체 유지
  assert.ok(text.includes("자격 확인 전 잠정 판정입니다"), "고지 합니다체 없음");
  // D1(2026-12-29, 검수 중요 9): 온보딩 부제 설명층 해요체,
  // 고지층 명령형(바랍니다)은 선언형 합니다체로
  assert.ok(text.includes("가장 가까운 걸 고르면 돼요"), "온보딩 부제 해요체 없음");
  assert.ok(text.includes("계약금 지급이 안 됩니다"), "고지 선언형 없음");
});

test("히어로 설명 문단은 해요체, 고지(※)만 합니다체 (2026-12-22 감사 P1)", () => {
  // 홈 히어로(fit)·방법 히어로(plainWords)·집 찾기 빈 상태(App)에서
  // 한 문단 안에 해요체와 합니다체가 섞였던 문장들
  for (const fixed of [
    "이라 ${formatMan(closest.ev.shortfallMan)} 모자라요.",
    "이만큼 더 필요해요",
    "필요해요. 가진 현금은",
    "으로 닿아요(자격 확인 필요)",
    "북마크를 눌러 담을 수 있어요",
    "자기자본이 먼저 필요해요",
  ]) {
    assert.ok(text.includes(fixed), `해요체 설명 문장 없음: ${fixed}`);
  }
  for (const banned of [
    "이라 ${formatMan(closest.ev.shortfallMan)} 모자랍니다",
    "북마크를 눌러 담을 수 있습니다",
    "자기자본이 먼저 필요합니다",
  ]) {
    assert.ok(!text.includes(banned), `설명층 합니다체 잔존: ${banned}`);
  }
  // 고지층은 그대로 합니다체
  assert.ok(text.includes("자격 확인 전 잠정 판정입니다"));
});
