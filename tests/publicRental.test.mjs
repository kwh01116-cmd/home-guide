/**
 * 공공임대 공고 파서 단위 테스트 (LH·마이홈).
 * 실행: npm test (Node 타입 스트리핑으로 .ts를 그대로 import)
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  collectObjectRows,
  complexAmountsFromRows,
  lhNoticesFromItems,
  lhRentalAmountsFromRows,
  myhomeNoticesFromItems,
  publicRentalAreaCodes,
  publicRentalStatus,
  safePublicRentalUrl,
} from "../functions/_lib/api.ts";

const TODAY = "2026-12-17";

test("마이홈 모집공고: 최소 보증금·월세와 일정이 구조화 필드로 붙는다", () => {
  const notices = myhomeNoticesFromItems(
    [
      {
        pblancId: "123",
        houseSn: "1",
        pblancNm: "서울 행복주택 예비입주자 모집",
        hsmpNm: "행복단지",
        suplyTyNm: "행복주택",
        suplyInsttNm: "SH공사",
        brtcNm: "서울특별시",
        signguNm: "관악구",
        fullAdres: "서울특별시 관악구 어딘가",
        sttusNm: "모집중",
        rcritPblancDe: "20261210",
        beginDe: "20261215",
        endDe: "20261219",
        przwnerPresnatnDe: "20270110",
        sumSuplyCo: "50",
        totHshldCo: "300",
        rentGtn: "34700000",
        mtRntchrg: "149500",
        url: "https://www.myhome.go.kr/example",
      },
      {
        pblancId: "124",
        pblancNm: "마감된 공고",
        beginDe: "20261101",
        endDe: "20261105",
        sttusNm: "모집마감",
      },
    ],
    TODAY,
  );
  assert.equal(notices.length, 1);
  const n = notices[0];
  assert.equal(n.status, "open");
  assert.equal(n.minDepositWon, 34700000);
  assert.equal(n.minMonthlyWon, 149500);
  assert.equal(n.amountNote, "공고 최소 금액");
  assert.equal(n.beginDate, "2026-12-15");
  assert.equal(n.supplyCount, 50);
  assert.equal(n.url, "https://www.myhome.go.kr/example");
});

test("마이홈 모집공고: 금액 필드가 비면 지어내지 않는다", () => {
  const notices = myhomeNoticesFromItems(
    [{ pblancNm: "금액 없는 공고", beginDe: "20261220", endDe: "20261224" }],
    TODAY,
  );
  assert.equal(notices[0].status, "upcoming");
  assert.equal(notices[0].minDepositWon, null);
  assert.equal(notices[0].minMonthlyWon, null);
  assert.equal(notices[0].amountNote, "");
});

test("LH 목록: 접수마감 제외, 상세 조회용 코드 보존, 금액은 비워 둔다", () => {
  const raw = lhNoticesFromItems(
    [
      {
        PAN_ID: "0000059133",
        PAN_NM: "행복주택 예비입주자 모집",
        AIS_TP_CD_NM: "행복주택",
        CNP_CD_NM: "서울특별시",
        PAN_SS: "공고중",
        SPL_INF_TP_CD: "050",
        CCR_CNNT_SYS_DS_CD: "02",
        UPP_AIS_TP_CD: "06",
        AIS_TP_CD: "07",
        DTL_URL: "https://apply.lh.or.kr/example",
      },
      { PAN_ID: "2", PAN_NM: "마감 공고", PAN_SS: "접수마감" },
    ],
    TODAY,
  );
  assert.equal(raw.length, 1);
  assert.equal(raw[0].panId, "0000059133");
  assert.equal(raw[0].splInfTpCd, "050");
  assert.equal(raw[0].notice.minDepositWon, null);
  assert.equal(raw[0].notice.url, "https://apply.lh.or.kr/example");
});

test("LH 공급정보 금액: 보증금·월임대료만, 예정가격·전환보증금은 제외", () => {
  const amounts = lhRentalAmountsFromRows([
    { LS_GMY: "20084000", RFE: "120500", SPL_XPC_AMT: "58713800000" },
    { LS_GMY: "8428000", RFE: "50570", CNVRS_GMY: "6000000" },
  ]);
  assert.equal(amounts.minDepositWon, 8428000);
  assert.equal(amounts.minMonthlyWon, 50570);
});

test("단지정보: 같은 단지명의 기본금액 최소값만 붙인다", () => {
  const amounts = complexAmountsFromRows(
    [
      { hsmpNm: "행복 단지", bassRentGtn: "34700000", bassMtRntchrg: "149500" },
      { hsmpNm: "행복단지", bassRentGtn: "20000000", bassMtRntchrg: "90000" },
      { hsmpNm: "다른단지", bassRentGtn: "10000000", bassMtRntchrg: "50000" },
    ],
    "행복단지",
  );
  assert.equal(amounts.minDepositWon, 20000000);
  assert.equal(amounts.minMonthlyWon, 90000);
});

test("응답 래퍼가 달라도 행을 모은다 (LH 배열·마이홈 body.item)", () => {
  const lh = collectObjectRows([
    { dsSch: [{ PAN_NM: "검색조건" }] },
    { dsList: [{ PAN_ID: "1", PAN_NM: "공고", PAN_SS: "공고중" }] },
  ]);
  assert.equal(lh.filter((r) => r.PAN_ID).length, 1);
  const myhome = collectObjectRows({
    header: { resultCode: "00" },
    body: { item: [{ pblancId: "1", pblancNm: "공고", rentGtn: "10000000" }] },
  });
  assert.equal(myhome.length, 1);
  assert.equal(myhome[0].rentGtn, "10000000");
});

test("상태 분류와 링크 도메인, 전남광주 코드 후보", () => {
  assert.equal(publicRentalStatus("2026-12-20", null, "", TODAY).status, "upcoming");
  assert.equal(publicRentalStatus(null, "2026-12-01", "", TODAY).closed, true);
  assert.equal(safePublicRentalUrl("https://evil.example.com/x"), null);
  assert.equal(
    safePublicRentalUrl("http://apply.lh.or.kr/x"),
    "https://apply.lh.or.kr/x",
  );
  assert.deepEqual(publicRentalAreaCodes("jeonnamgwangju"), ["12", "29", "46"]);
  assert.deepEqual(publicRentalAreaCodes("seoul"), ["11"]);
});
