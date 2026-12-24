/**
 * 단지 정보(건축물대장 + 공동주택 기본정보) 테스트 — 파서, 매칭, 병합,
 * 미신청/부분 실패 구분, 캐시 규칙. 네트워크는 global fetch 스텁으로 대체한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateDiscoverTrades,
  buildingInfoFromItems,
  buildingTitleInfoFromItems,
  formatUseApprovalDate,
  handleApiRequest,
  isNotRegisteredResponse,
  kaptInfoFromItems,
  kaptListFromItems,
  matchKaptByName,
  mergeComplexInfo,
  parseMolitTradesXml,
  parsePublicDataItems,
  platGbCdFromLandCd,
} from "../functions/_lib/api.ts";
import {
  complexInfoRows,
  complexPartialNote,
  fetchComplexInfo,
  lotInputFrom,
} from "../src/complexInfo.ts";

// ── 샘플 응답 픽스처 ────────────────────────────────────────────────────────

const BUILDING_XML = `<?xml version="1.0" encoding="UTF-8"?>
<response>
  <header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
  <body>
    <items>
      <item>
        <bldNm><![CDATA[무학아파트]]></bldNm>
        <mainPurpsCdNm>공동주택</mainPurpsCdNm>
        <platArea>10000.5</platArea>
        <bcRat>18.2</bcRat>
        <totArea>30000.25</totArea>
        <vlRat>210.5</vlRat>
        <hhldCnt>480</hhldCnt>
        <mainBldCnt>5</mainBldCnt>
        <totPkngCnt>350</totPkngCnt>
        <useAprDay>19980301</useAprDay>
      </item>
    </items>
    <numOfRows>20</numOfRows><pageNo>1</pageNo><totalCount>1</totalCount>
  </body>
</response>`;

const NO_DATA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<response>
  <header><resultCode>03</resultCode><resultMsg>NODATA_ERROR</resultMsg></header>
  <body><items></items><totalCount>0</totalCount></body>
</response>`;

const KEY_ERROR_XML = `<?xml version="1.0" encoding="UTF-8"?>
<OpenAPI_ServiceResponse>
  <cmmMsgHeader>
    <errMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</errMsg>
    <returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg>
    <returnReasonCode>30</returnReasonCode>
  </cmmMsgHeader>
</OpenAPI_ServiceResponse>`;

const kaptJson = (item) =>
  JSON.stringify({
    response: {
      header: { resultCode: "00", resultMsg: "NORMAL SERVICE." },
      body: { items: { item }, numOfRows: 1000, pageNo: 1, totalCount: 1 },
    },
  });

const KAPT_LIST_JSON = kaptJson([
  { kaptCode: "A10000001", kaptName: "다른단지", bjdCode: "1162010100" },
  { kaptCode: "A10000002", kaptName: "무학아파트", bjdCode: "1162010100" },
]);

const KAPT_BASS_JSON = kaptJson({
  kaptCode: "A10000002",
  kaptName: "무학아파트",
  kaptdaCnt: 500,
  kaptDongCnt: 5,
  codeHeatNm: "지역난방",
  codeHallNm: "계단식",
  kaptBcompany: "예시건설",
  kaptUsedate: "19980315",
  kaptTopFloor: 15,
});

const KAPT_DTL_JSON = kaptJson({
  kaptCode: "A10000002",
  kaptdPcnt: 100,
  kaptdPcntu: 300,
  kaptdEcnt: 10,
});

// ── 가짜 D1 (trade_cache만) ─────────────────────────────────────────────────

class FakeTradeCacheD1 {
  constructor() {
    this.rows = new Map();
  }
  prepare(sql) {
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    const db = this;
    let args = [];
    const stmt = {
      bind(...values) {
        args = values;
        return stmt;
      },
      async first() {
        if (normalized.startsWith("select payload_json, fetched_at from trade_cache")) {
          const row = db.rows.get(args[0]);
          return row ? { ...row } : null;
        }
        throw new Error(`FakeTradeCacheD1: 모르는 쿼리: ${normalized}`);
      },
      async run() {
        if (normalized.startsWith("insert into trade_cache")) {
          const [cacheKey, payloadJson, fetchedAt] = args;
          db.rows.set(cacheKey, { payload_json: payloadJson, fetched_at: fetchedAt });
          return { success: true };
        }
        throw new Error(`FakeTradeCacheD1: 모르는 쿼리: ${normalized}`);
      },
    };
    return stmt;
  }
}

const BASE = "https://home-guide.example.test";
const TEST_KEY = "test-service-key-not-real";
const INPUT = {
  name: "무학",
  sggCd: "11620",
  umdCd: "10100",
  bonbun: "0123",
  bubun: "0004",
  landCd: "1",
  jibun: "123-4",
};

function complexReq(body) {
  return new Request(`${BASE}/api/complex-info`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function withFetchStub(stub, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

/** 경로별 응답을 주는 업스트림 스텁. 호출 URL을 calls에 모은다. */
function upstreamStub(handlers, calls = []) {
  return async (url) => {
    const href = String(url);
    calls.push(href);
    for (const [marker, respond] of Object.entries(handlers)) {
      if (href.includes(marker)) return respond(href);
    }
    throw new Error(`스텁에 없는 업스트림: ${href.split("?")[0]}`);
  };
}

const xmlRes = (body, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "application/xml" } });
const jsonRes = (body, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "application/json" } });

const okHandlers = {
  BldRgstHubService: () => xmlRes(BUILDING_XML),
  AptListService4: () => jsonRes(KAPT_LIST_JSON),
  getAphusBassInfoV5: () => jsonRes(KAPT_BASS_JSON),
  getAphusDtlInfoV5: () => jsonRes(KAPT_DTL_JSON),
};

// ── 파서 순수 함수 ──────────────────────────────────────────────────────────

test("parsePublicDataItems: XML·JSON·키 오류 헤더를 읽는다", () => {
  const xml = parsePublicDataItems(BUILDING_XML);
  assert.equal(xml.resultCode, "00");
  assert.equal(xml.items[0].hhldCnt, "480");
  assert.equal(xml.items[0].bldNm, "무학아파트");

  const json = parsePublicDataItems(KAPT_LIST_JSON);
  assert.equal(json.items.length, 2);
  assert.equal(json.items[1].kaptCode, "A10000002");

  const single = parsePublicDataItems(KAPT_BASS_JSON);
  assert.equal(single.items[0].kaptdaCnt, "500"); // 숫자는 문자열로 정규화

  const keyError = parsePublicDataItems(KEY_ERROR_XML);
  assert.equal(keyError.errorCode, "30");
  assert.equal(keyError.items.length, 0);
});

test("건축물대장 파싱: 세대수·동수·주차·용적률·사용승인일", () => {
  const info = buildingInfoFromItems(parsePublicDataItems(BUILDING_XML).items, "무학");
  assert.equal(info.households, 480);
  assert.equal(info.buildings, 5);
  assert.equal(info.parkingTotal, 350);
  assert.equal(info.useApprovalDate, "1998-03-01");
  assert.equal(info.floorAreaRatio, 210.5);
  assert.equal(info.buildingCoverageRatio, 18.2);
  assert.equal(info.mainPurpose, "공동주택");
  assert.equal(buildingInfoFromItems([], "무학"), null);
});

test("표제부 합산: 총괄표제부 없는 소규모 단지 보완", () => {
  const info = buildingTitleInfoFromItems([
    { dongNm: "101동", hhldCnt: "60", grndFlrCnt: "15", useAprDay: "19940114", totArea: "5000", platArea: "3000", bcRat: "20", vlRat: "200", mainPurpsCdNm: "공동주택", indrAutoUtcnt: "30", oudrAutoUtcnt: "10" },
    { dongNm: "102동", hhldCnt: "47", grndFlrCnt: "12", useAprDay: "19940114", totArea: "4000", platArea: "3000", bcRat: "20", vlRat: "200", mainPurpsCdNm: "공동주택", indrAutoUtcnt: "20" },
  ]);
  assert.equal(info.households, 107);
  assert.equal(info.buildings, 2);
  assert.equal(info.parkingTotal, 60);
  assert.equal(info.maxFloor, 15);
  assert.equal(info.useApprovalDate, "1994-01-14");
  assert.equal(info.totalFloorAreaSqm, 9000);
  assert.equal(buildingTitleInfoFromItems([]), null);
});

test("K-apt 매칭과 기본/상세 파싱, 병합 시 세대당 주차 계산", () => {
  const list = kaptListFromItems(parsePublicDataItems(KAPT_LIST_JSON).items);
  assert.equal(matchKaptByName(list, "무학").kaptCode, "A10000002");
  assert.equal(matchKaptByName(list, "없는단지"), null);

  const kapt = kaptInfoFromItems(
    parsePublicDataItems(KAPT_BASS_JSON).items,
    parsePublicDataItems(KAPT_DTL_JSON).items,
  );
  assert.equal(kapt.households, 500);
  assert.equal(kapt.heating, "지역난방");
  assert.equal(kapt.corridorType, "계단식");
  assert.equal(kapt.builder, "예시건설");
  assert.equal(kapt.parkingTotal, 400);

  const building = buildingInfoFromItems(parsePublicDataItems(BUILDING_XML).items, "무학");
  const merged = mergeComplexInfo(building, kapt);
  assert.equal(merged.households, 500); // 단지 기준 K-apt 우선
  assert.equal(merged.parkingTotal, 400);
  assert.equal(merged.parkingPerHousehold, 0.8);
  assert.equal(merged.floorAreaRatio, 210.5); // 건축물대장에서만
  assert.equal(merged.useApprovalDate, "1998-03-15");
  assert.equal(mergeComplexInfo(null, null), null);
});

test("platGbCd 변환(미확인 매핑)과 사용승인일 형식", () => {
  assert.equal(platGbCdFromLandCd("1"), "0");
  assert.equal(platGbCdFromLandCd("2"), "1");
  assert.equal(platGbCdFromLandCd("3"), "2");
  assert.equal(platGbCdFromLandCd(undefined), "0");
  assert.equal(formatUseApprovalDate("19980315"), "1998-03-15");
  assert.equal(formatUseApprovalDate("199803"), "1998-03");
  assert.equal(formatUseApprovalDate("19981301"), null);
  assert.equal(formatUseApprovalDate(""), null);
});

test("미신청 판정: 403·returnReasonCode 30·등록 문구만 해당", () => {
  assert.equal(isNotRegisteredResponse(403, parsePublicDataItems("")), true);
  assert.equal(isNotRegisteredResponse(200, parsePublicDataItems(KEY_ERROR_XML)), true);
  assert.equal(isNotRegisteredResponse(200, parsePublicDataItems(BUILDING_XML)), false);
  assert.equal(isNotRegisteredResponse(500, parsePublicDataItems("")), false);
});

test("실거래 파서가 지번 코드를 보존하고 제안에도 실린다", () => {
  const xml = `<response><header><resultCode>000</resultCode></header><body><items><item>
    <aptNm>무학</aptNm><dealAmount>59,000</dealAmount><dealYear>2026</dealYear>
    <dealMonth>11</dealMonth><dealDay>3</dealDay><floor>7</floor>
    <excluUseAr>75.23</excluUseAr><umdNm>봉천동</umdNm><buildYear>1998</buildYear>
    <jibun>123-4</jibun><sggCd>11620</sggCd><umdCd>10100</umdCd>
    <bonbun>0123</bonbun><bubun>0004</bubun><landCd>1</landCd>
  </item></items><totalCount>1</totalCount></body></response>`;
  const { trades } = parseMolitTradesXml(xml);
  assert.equal(trades[0].sggCd, "11620");
  assert.equal(trades[0].umdCd, "10100");
  assert.equal(trades[0].bonbun, "0123");
  assert.equal(trades[0].bubun, "0004");
  assert.equal(trades[0].landCd, "1");

  const suggestions = aggregateDiscoverTrades([{ district: "관악구", trades }], 0);
  assert.equal(suggestions[0].umdCd, "10100");
  assert.equal(suggestions[0].bonbun, "0123");
  assert.equal(suggestions[0].jibun, "123-4");
});

// ── 엔드포인트 ──────────────────────────────────────────────────────────────

test("단지 정보 성공: 양쪽 조회·병합·출처, 키는 응답에 없고 성공은 캐시된다", async () => {
  const calls = [];
  const env = { DB: new FakeTradeCacheD1(), MOLIT_SERVICE_KEY: TEST_KEY };
  await withFetchStub(upstreamStub(okHandlers, calls), async () => {
    const res = await handleApiRequest(complexReq(INPUT), env);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(TEST_KEY), "응답에 인증키가 있으면 안 된다");
    const body = JSON.parse(text);
    assert.equal(body.status, "ok");
    assert.deepEqual(body.sources, { building: "ok", kapt: "ok" });
    assert.equal(body.info.households, 500);
    assert.equal(body.info.parkingPerHousehold, 0.8);
    assert.equal(body.info.heating, "지역난방");
    assert.match(body.source, /국토교통부 공공데이터/);

    // 업스트림 파라미터 확인: 건축물대장 지번, K-apt 법정동코드·단지코드
    const buildingUrl = calls.find((u) => u.includes("BldRgstHubService"));
    assert.match(buildingUrl, /sigunguCd=11620/);
    assert.match(buildingUrl, /bjdongCd=10100/);
    assert.match(buildingUrl, /platGbCd=0/);
    assert.match(buildingUrl, /bun=0123/);
    assert.match(buildingUrl, /ji=0004/);
    const listUrl = calls.find((u) => u.includes("AptListService4"));
    assert.match(listUrl, /bjdCode=1162010100/);
    const bassUrl = calls.find((u) => u.includes("getAphusBassInfoV5"));
    assert.match(bassUrl, /kaptCode=A10000002/);

    const callCount = calls.length;
    const cached = await handleApiRequest(complexReq(INPUT), env);
    assert.equal(cached.status, 200);
    assert.equal(calls.length, callCount, "캐시 히트 시 업스트림을 다시 부르면 안 된다");
  });
});

test("미신청: 403·키 거부면 not_registered, 진단 코드 비노출, 캐시하지 않는다", async () => {
  const calls = [];
  const env = { DB: new FakeTradeCacheD1(), MOLIT_SERVICE_KEY: TEST_KEY };
  const handlers = {
    BldRgstHubService: () => xmlRes(KEY_ERROR_XML, 403),
    AptListService4: () => xmlRes(KEY_ERROR_XML),
  };
  await withFetchStub(upstreamStub(handlers, calls), async () => {
    const res = await handleApiRequest(complexReq(INPUT), env);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes("SERVICE_KEY"), "진단 코드를 화면 응답에 내보내면 안 된다");
    assert.ok(!text.includes(TEST_KEY));
    const body = JSON.parse(text);
    assert.equal(body.status, "not_registered");
    assert.equal(body.info, null);
    assert.deepEqual(body.sources, {
      building: "not_registered",
      kapt: "not_registered",
    });

    const callCount = calls.length;
    await handleApiRequest(complexReq(INPUT), env);
    assert.ok(calls.length > callCount, "미신청 응답을 캐시하면 신청 직후 동작하지 않는다");
  });
});

test("부분 실패: 한쪽만 미신청이어도 다른 쪽 정보를 보여준다", async () => {
  const env = { DB: new FakeTradeCacheD1(), MOLIT_SERVICE_KEY: TEST_KEY };
  const handlers = {
    ...okHandlers,
    AptListService4: () => xmlRes(KEY_ERROR_XML, 403),
  };
  await withFetchStub(upstreamStub(handlers), async () => {
    const res = await handleApiRequest(complexReq(INPUT), env);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.sources.building, "ok");
    assert.equal(body.sources.kapt, "not_registered");
    assert.equal(body.info.households, 480); // 건축물대장 값
    assert.equal(body.info.heating, null);
  });
});

test("자료 없음과 입력 검증, 키 없음", async () => {
  const env = { MOLIT_SERVICE_KEY: TEST_KEY };
  const handlers = {
    BldRgstHubService: () => xmlRes(NO_DATA_XML),
    AptListService4: () => jsonRes(kaptJson([])),
  };
  await withFetchStub(upstreamStub(handlers), async () => {
    const res = await handleApiRequest(complexReq(INPUT), env);
    const body = await res.json();
    assert.equal(body.status, "not_found");
    assert.equal(body.info, null);
  });

  // 법정동코드가 없으면 추측 조회하지 않고 400
  assert.equal(
    (await handleApiRequest(complexReq({ name: "무학" }), env)).status,
    400,
  );
  // 키가 없으면 503 (미신청 안내와 구분)
  const noKey = await handleApiRequest(complexReq(INPUT), {});
  assert.equal(noKey.status, 503);
  assert.equal((await noKey.json()).error.code, "COMPLEX_INFO_KEY_NOT_SET");
});

test("platGbCd 폴백: 변환값으로 자료가 없으면 대지(0)로 다시 시도한다", async () => {
  const calls = [];
  const env = { MOLIT_SERVICE_KEY: TEST_KEY };
  const handlers = {
    ...okHandlers,
    BldRgstHubService: (href) =>
      href.includes("platGbCd=1") ? xmlRes(NO_DATA_XML) : xmlRes(BUILDING_XML),
  };
  await withFetchStub(upstreamStub(handlers, calls), async () => {
    const res = await handleApiRequest(
      complexReq({ ...INPUT, landCd: "2", jibun: "산123-4" }),
      env,
    );
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.sources.building, "ok");
    const plats = calls
      .filter((u) => u.includes("BldRgstHubService"))
      .map((u) => new URL(u).searchParams.get("platGbCd"));
    // 총괄표제부 1→0 폴백 뒤, 동별 층수·높이용 표제부를 같은 platGbCd(0)로 한 번 더 조회한다
    assert.deepEqual(plats, ["1", "0", "0"]);
  });
});

// ── 클라이언트 헬퍼 ─────────────────────────────────────────────────────────

test("fetchComplexInfo 매핑과 행·부분 안내·조회 입력 도출", async () => {
  const payload = {
    ok: true,
    status: "ok",
    info: {
      households: 500, buildings: 5, parkingTotal: 400, parkingGround: 100,
      parkingUnderground: 300, parkingPerHousehold: 0.8,
      useApprovalDate: "1998-03-15", heating: "지역난방", corridorType: "계단식",
      builder: "예시건설", maxFloor: 15, elevators: 10, floorAreaRatio: null,
      buildingCoverageRatio: null, landAreaSqm: null, totalFloorAreaSqm: null,
      mainPurpose: null,
    },
    sources: { building: "not_registered", kapt: "ok" },
    source: "국토교통부 공공데이터 (건축물대장·공동주택 기본정보)",
    fetchedAt: "2026-12-14T00:00:00.000Z",
  };
  const result = await fetchComplexInfo(INPUT, async () => jsonRes(JSON.stringify(payload)));
  assert.equal(result.status, "ok");
  const rows = complexInfoRows(result.info);
  assert.deepEqual(rows[0], ["세대수", "500세대"]);
  assert.ok(rows.some(([label, value]) => label === "주차" && value.includes("세대당 0.80대")));
  assert.ok(!rows.some(([label]) => label === "용적률"), "없는 값은 행을 만들지 않는다");
  assert.match(complexPartialNote(result), /건축물대장/);

  assert.equal(lotInputFrom("무학", [{ jibun: "123-4" }]), null);
  assert.equal(lotInputFrom("무학", [null, INPUT]).umdCd, "10100");
});
