/**
 * 청년안심주택 자격 3분 판정·종료 자동숨김·부족액 단위 테스트.
 * 실행: npm test (Node 타입 스트리핑으로 .ts를 그대로 import)
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateYouthEligibility,
  liveYouthNotices,
  youthDDay,
  youthDDayLabel,
  youthDepositShortageMan,
  YOUTH_NOTICES,
} from "../src/youthHousing.ts";

test("특별 가능권: 기본자격 통과 + 순자산이 기준 이내", () => {
  const youth = evaluateYouthEligibility({
    ageYears: 30,
    homeCount: 0,
    netAssetsMan: 25_100,
    newlywed: false,
  });
  assert.equal(youth.kind, "special-possible");
  assert.equal(youth.assetCapMan, 25_100);
  assert.equal(youth.assetBasis, "청년");

  // 신혼은 기준이 3억 4,500만원으로 넓어진다
  const newlywed = evaluateYouthEligibility({
    ageYears: 34,
    homeCount: 0,
    netAssetsMan: 30_000,
    newlywed: true,
  });
  assert.equal(newlywed.kind, "special-possible");
  assert.equal(newlywed.assetCapMan, 34_500);
  assert.equal(newlywed.assetBasis, "신혼");
});

test("특별 불가·일반 가능 쪽: 순자산이 기준 초과", () => {
  const v = evaluateYouthEligibility({
    ageYears: 30,
    homeCount: 0,
    netAssetsMan: 25_101,
    newlywed: false,
  });
  assert.equal(v.kind, "general-only");
  assert.match(v.headline, /일반공급/);
});

test("기본자격 불가 쪽: 만 39세 초과 또는 유주택", () => {
  assert.equal(
    evaluateYouthEligibility({ ageYears: 40, homeCount: 0 }).kind,
    "basic-ineligible",
  );
  assert.equal(
    evaluateYouthEligibility({ ageYears: 30, homeCount: 1 }).kind,
    "basic-ineligible",
  );
  // 다른 입력이 비어도 확정된 불가 사유가 먼저다
  assert.equal(
    evaluateYouthEligibility({ ageYears: 41 }).kind,
    "basic-ineligible",
  );
});

test("미입력은 확인 필요로 보류하고 빈 항목을 알린다", () => {
  const noBasic = evaluateYouthEligibility({});
  assert.equal(noBasic.kind, "check");
  assert.deepEqual(noBasic.missing, ["만 나이", "보유 주택 수"]);

  const noAssets = evaluateYouthEligibility({
    ageYears: 30,
    homeCount: 0,
    newlywed: true,
  });
  assert.equal(noAssets.kind, "check");
  assert.deepEqual(noAssets.missing, ["순자산"]);

  // 신혼 여부 미상 + 두 기준 사이 순자산이면 혼인 상태가 필요하다
  const between = evaluateYouthEligibility({
    ageYears: 30,
    homeCount: 0,
    netAssetsMan: 30_000,
  });
  assert.equal(between.kind, "check");
  assert.deepEqual(between.missing, ["혼인 상태"]);

  // 신혼 여부 미상이어도 양쪽 기준 결론이 같으면 판정한다
  assert.equal(
    evaluateYouthEligibility({
      ageYears: 30,
      homeCount: 0,
      netAssetsMan: 10_000,
    }).kind,
    "special-possible",
  );
  assert.equal(
    evaluateYouthEligibility({
      ageYears: 30,
      homeCount: 0,
      netAssetsMan: 40_000,
    }).kind,
    "general-only",
  );
});

test("종료 자동숨김: 모집 종료일이 지나면 빠지고 마감 순으로 정렬", () => {
  const on17 = liveYouthNotices(YOUTH_NOTICES, "2026-12-17");
  assert.equal(on17.length, 2);
  assert.equal(on17[0].id, "hanyoung-stay-6931"); // 12.17 마감 먼저
  assert.equal(youthDDay(on17[0].applyEnd, "2026-12-17"), 0);
  assert.equal(youthDDayLabel(on17[0].applyEnd, "2026-12-17"), "오늘 마감");
  assert.equal(youthDDayLabel(on17[1].applyEnd, "2026-12-17"), "D-3");

  const on18 = liveYouthNotices(YOUTH_NOTICES, "2026-12-18");
  assert.deepEqual(
    on18.map((n) => n.id),
    ["domus-seocho-6930"],
  );

  assert.equal(liveYouthNotices(YOUTH_NOTICES, "2026-12-21").length, 0);
});

test("부족액: 금액 미검수면 null, 있으면 현금 대비 부족분만", () => {
  assert.equal(youthDepositShortageMan(null, 5_000), null);
  assert.equal(youthDepositShortageMan(8_000, 5_000), 3_000);
  assert.equal(youthDepositShortageMan(3_000, 5_000), 0);
  assert.equal(youthDepositShortageMan(3_000, 0), 3_000);
});

test("검수 데이터: 금액은 지어내지 않고 null, 원문·접수처 링크 보유", () => {
  for (const n of YOUTH_NOTICES) {
    assert.equal(n.depositMan, null);
    assert.equal(n.monthlyMan, null);
    assert.equal(n.verifiedAt, "2026-12-17");
    assert.match(n.sourceUrl, /^https:\/\/soco\.seoul\.go\.kr\//);
    assert.match(n.applyUrl, /^https:\/\//);
    assert.equal(n.specialUnits + n.generalUnits, n.totalUnits);
  }
});
