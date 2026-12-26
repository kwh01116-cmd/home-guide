/**
 * 토큰 드리프트 회귀 테스트 (2026-12-22).
 * 간격 토큰 4/8/12/16/20/24/32, 글자 토큰 12/13/14/15/16/17/20/26/34(brand.css, 14·16은 2026-12-22 정식 추가).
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
const brand = read("src/brand.css");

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

test("글자 토큰 14·16 정식 정의 + 입력칸 16px 미만 없음 (iOS 확대 방지)", () => {
  assert.match(brand, /--text-s2:\s*14px;/);
  assert.match(brand, /--text-m2:\s*16px;/);
  // 입력 요소 셀렉터의 font-size는 16px 이상이거나 --text-m2(16)/--text-l(17) 토큰
  for (const m of styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().split("\n").pop().trim();
    if (!/(^|[\s>+~.])(input|select|textarea)([\s>+~.\[:]|$)/.test(sel)) continue;
    if (sel.includes("::placeholder") || sel.includes('[type="checkbox"]')) continue;
    for (const d of m[2].matchAll(/font-size\s*:\s*([^;]+)/g)) {
      const v = d[1].trim();
      const px = v.match(/^(\d+(?:\.\d+)?)px$/);
      const ok = v === "var(--text-m2)" || v === "var(--text-l)" || (px && Number(px[1]) >= 16);
      assert.ok(ok, `${sel} | font-size: ${v} — 입력칸은 16px 이상`);
    }
  }
});

test("홈 소식 배너: 전환은 transition 하나로만 (iOS Safari 깜빡임)", () => {
  // animation과 transition을 같은 속성에 함께 걸면 iOS Safari에서
  // animation이 끝날 때 투명도가 0부터 다시 시작한다.
  for (const rule of styles.matchAll(/\.hb-body[^{}]*\{([^{}]*)\}/g)) {
    assert.doesNotMatch(rule[1], /(^|[\s;])animation\s*:/);
  }
  assert.match(styles, /\.hb-body\.on \{[^}]*transition: opacity/);
  // 홈 탭 아이콘의 창문 불빛도 같은 조합이라 모션 중에는 transition을 끈다.
  assert.match(styles, /\.tab-icon-motion \.tm-window \{ transition: none;/);
});
