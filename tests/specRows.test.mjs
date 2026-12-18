/**
 * 후보 카드 메타 스펙 행 테스트 (목업 B안, Kim 선택 2026-12-18).
 * - 평 환산(㎡ ÷ 3.3058)·경과 연수 번역 순수 함수
 * - 같은 메타 나열을 쓰던 카드 전부가 ComplexSpecRows/SpecRows를 쓰는지
 * - 폰트는 목업(값 14.5px)보다 한 단계 작은 13.5px인지
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildElapsedText, pyeongText } from "../src/specMeta.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("평 환산: ㎡ ÷ 3.3058, 소수 1자리", () => {
  assert.equal(pyeongText(49.89), "15.1평");
  assert.equal(pyeongText(95.39), "28.9평");
  assert.equal(pyeongText(84.3), "25.5평");
  assert.equal(pyeongText(0), null);
  assert.equal(pyeongText(-1), null);
  assert.equal(pyeongText(Number.NaN), null);
});

test("경과 연수: 준공연도를 현재 연도 기준 경과로 번역", () => {
  assert.equal(buildElapsedText(1991, 2026), "35년 경과");
  assert.equal(buildElapsedText(1984, 2026), "42년 경과");
  assert.equal(buildElapsedText(2026, 2026), null);
  assert.equal(buildElapsedText(2030, 2026), null);
  assert.equal(buildElapsedText(null, 2026), null);
  assert.equal(buildElapsedText(0, 2026), null);
});

test("메타 나열 카드 전부 스펙 행 사용, 옛 나열식 제거", () => {
  for (const file of [
    "src/discover.tsx",
    "src/supplyPanels.tsx",
    "src/mapTab.tsx",
    "src/discoverDetail.tsx",
    "src/detail.tsx",
  ]) {
    assert.match(read(file), /ComplexSpecRows/, file);
  }
  assert.match(read("src/candidateCard.tsx"), /SpecRows/);
  // 옛 "구 동 · 전용 ㎡ · 연도" 나열 템플릿이 카드 메타에 남아 있지 않다
  for (const file of ["src/discover.tsx", "src/supplyPanels.tsx", "src/mapTab.tsx"]) {
    assert.doesNotMatch(read(file), /· 전용 \$\{[^}]*areaSqm\}㎡/, file);
  }
  // 지도 링크는 위치 행 끝, 핀 정확도는 준공 행 끝 표기로 유지
  const discover = read("src/discover.tsx");
  assert.match(discover, /label: "지도 →"/);
  assert.match(discover, /동 중심 대략 핀/);
  assert.match(discover, /위치 확인 중…/);
  // 상세 전용면적 착지 앵커 유지
  assert.match(read("src/detail.tsx"), /data-input-field": "areaSqm"/);
});

test("스펙 행 폰트: 목업보다 한 단계 작게, 숫자 3열 아래 위계", () => {
  const styles = read("src/styles.css");
  assert.match(styles, /\.spec-value \{[^}]*font-size: 13\.5px/);
  assert.match(styles, /\.spec-label \{[^}]*font-size: 11\.5px/);
  assert.match(styles, /\.spec-row \{[^}]*border-bottom: 1px dotted var\(--line\)/);
});
