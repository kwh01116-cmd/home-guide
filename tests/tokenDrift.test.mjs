/**
 * 토큰 드리프트 회귀 테스트 (2026-12-22).
 * 간격 토큰 4/8/12/16/20/24/32, 글자 토큰 12/13/15/17/20/26/34(brand.css).
 * 반단계 값(간격 6/10/14/18/22, 글자 12.5/13.5/14.5/15.5/16.5)이
 * 다시 들어오면 잡는다. 배지·작은 칩·지도 핀·서드파티·넘침 계산으로
 * 고정한 셀렉터는 의도된 값이라 제외한다(사유는 각 규칙 주석 참조).
 * 청약 로딩 스켈레톤(분양 자리 예약)도 함께 고정한다. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const styles = read("src/styles.css");
const desktop = read("src/desktop.css");
const supply = read("src/supplyPanels.tsx");

const EXCLUDE_SELECTOR =
  /tab-count|badge|status-chip|fit-action-chip|reason-chip|fit-path-badge|news-banner-label|leaflet|price-pin|fold-head|cheongyak-kpi|\.verdict(?![\w-])|example-tag|discover-tag|spec-value|spec-label|cheongyak-day/;

function halfStepFindings(css, file) {
  const found = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().split("\n").pop().trim();
    if (EXCLUDE_SELECTOR.test(sel)) continue;
    for (const d of m[2].matchAll(
      /(padding|margin|gap|row-gap|column-gap)(-[a-z]+)?\s*:\s*([^;]+)/g,
    )) {
      for (const n of d[3].matchAll(/(?<![\d.-])(6|10|14|18|22)px/g)) {
        found.push(`${file} ${sel} | ${d[1]}${d[2] ?? ""}: ${n[1]}px`);
      }
    }
    for (const n of m[2].matchAll(/font-size\s*:\s*(12\.5|13\.5|14\.5|15\.5|16\.5)px/g)) {
      found.push(`${file} ${sel} | font-size: ${n[1]}px`);
    }
  }
  return found;
}

test("간격·글자 반단계 값 없음 (제외 셀렉터 빼고)", () => {
  const found = [
    ...halfStepFindings(styles, "styles.css"),
    ...halfStepFindings(desktop, "desktop.css"),
  ];
  assert.deepEqual(found, []);
});

test("청약 로딩: 분양 자리 스켈레톤으로 예약해 공공임대가 먼저 안 보인다", () => {
  assert.match(supply, /className="cheongyak-loading" role="status"/);
  assert.match(supply, /청약 공고 조회 중…/);
  assert.match(styles, /\.cheongyak-loading \{/);
  assert.match(styles, /\.cheongyak-loading-bars \{[^}]*min-height: 240px;/);
  assert.match(desktop, /\.cheongyak-dashboard > \.cheongyak-loading/);
});
