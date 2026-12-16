import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateCommerce,
  classifyCommerce,
  commerceResultCode,
  extractCommerceItems,
} from "../src/commerce.ts";

test("classifyCommerce: 마트·병원·학원 코드, 약국·교육컨설팅 제외", () => {
  assert.equal(classifyCommerce("G204", "G20404"), "mart");
  assert.equal(classifyCommerce("Q101", "Q10101"), "hospital");
  assert.equal(classifyCommerce("Q102", "Q10210"), "hospital");
  assert.equal(classifyCommerce("P105", "P10501"), "academy");
  assert.equal(classifyCommerce("P106", "P10615"), "academy");
  assert.equal(classifyCommerce("G215", "G21501"), null); // 약국
  assert.equal(classifyCommerce("P107", "P10701"), null); // 교육컨설팅
  assert.equal(classifyCommerce("I201", "I20101"), null); // 음식점
});

test("extractCommerceItems: body.items 배열과 단일 객체 방어", () => {
  assert.equal(
    extractCommerceItems({ header: { resultCode: "00" }, body: { items: [{ a: 1 }] } }).length,
    1,
  );
  assert.equal(extractCommerceItems({ body: { items: { item: { a: 1 } } } }).length, 1);
  assert.equal(extractCommerceItems({ body: {} }), null);
  assert.equal(commerceResultCode({ header: { resultCode: "30" } }), "30");
});

test("aggregateCommerce: 개수와 마커, 좌표 없는 행은 개수만", () => {
  const rows = [
    { bizesNm: "행복슈퍼", indsMclsCd: "G204", indsSclsCd: "G20404", lat: "37.48", lon: "126.94" },
    { bizesNm: "튼튼의원", indsMclsCd: "Q102", indsSclsCd: "Q10201", lat: 37.481, lon: 126.941 },
    { bizesNm: "수학학원", indsMclsCd: "P105", indsSclsCd: "P10501", lat: "", lon: "" },
    { bizesNm: "맛집", indsMclsCd: "I201", indsSclsCd: "I20101", lat: 37.48, lon: 126.94 },
  ];
  const { counts, items } = aggregateCommerce(rows);
  assert.deepEqual(counts, { mart: 1, hospital: 1, academy: 1, total: 4 });
  assert.equal(items.length, 2);
  assert.equal(items[0].category, "마트·슈퍼");
});

import { handleApiRequest } from "../functions/_lib/api.ts";

function commerceReq(body) {
  return new Request("https://example.test/api/commerce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("commerce API: 좌표 검증과 키 없음 상태", async () => {
  const bad = await handleApiRequest(commerceReq({ lat: 0, lng: 0 }), {});
  assert.equal(bad.status, 400);
  const noKey = await handleApiRequest(commerceReq({ lat: 37.4801, lng: 126.9401 }), {});
  assert.equal(noKey.status, 200);
  assert.equal((await noKey.json()).status, "key_not_set");
});

test("commerce API: 미신청이면 not_registered + 신청 링크, 키 노출 없음", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ header: { resultCode: "30", resultMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR" } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const res = await handleApiRequest(commerceReq({ lat: 37.4802, lng: 126.9402 }), {
      MOLIT_SERVICE_KEY: "test-key-value",
    });
    const payload = await res.json();
    assert.equal(payload.status, "not_registered");
    assert.match(payload.applyUrl, /15012005/);
    assert.ok(!JSON.stringify(payload).includes("test-key-value"));
  } finally {
    globalThis.fetch = original;
  }
});

test("commerce API: 정상 응답 집계", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        header: { resultCode: "00" },
        body: {
          items: [
            { bizesNm: "행복슈퍼", indsMclsCd: "G204", indsSclsCd: "G20404", lat: "37.48", lon: "126.94" },
            { bizesNm: "튼튼의원", indsMclsCd: "Q102", indsSclsCd: "Q10201", lat: "37.481", lon: "126.941" },
          ],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const res = await handleApiRequest(commerceReq({ lat: 37.4803, lng: 126.9403, radiusM: 1000 }), {
      MOLIT_SERVICE_KEY: "test-key-value",
    });
    const payload = await res.json();
    assert.equal(payload.status, "ok");
    assert.deepEqual(payload.counts, { mart: 1, hospital: 1, academy: 0, total: 2 });
    assert.equal(payload.items.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("commerce API: 업종 필터로 코드별 totalCount를 정확히 센다", async () => {
  const original = globalThis.fetch;
  const asked = [];
  const totals = { G204: 218, Q101: 10, Q102: 173, P105: 200, P106: 161 };
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const code = u.searchParams.get("indsMclsCd");
    asked.push(code);
    const total = totals[code] ?? 0;
    return new Response(
      JSON.stringify({
        header: { resultCode: "00" },
        body: {
          items: Array.from({ length: Math.min(total, 3) }, () => ({
            bizesNm: "점포", indsMclsCd: code, indsSclsCd: `${code}01`,
            lat: "37.48", lon: "126.94",
          })),
          totalCount: total,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const res = await handleApiRequest(commerceReq({ lat: 37.4804, lng: 126.9404, radiusM: 1000 }), {
      MOLIT_SERVICE_KEY: "test-key-value",
    });
    const payload = await res.json();
    assert.equal(payload.status, "ok");
    assert.deepEqual(payload.counts, { mart: 218, hospital: 183, academy: 361, total: 762 });
    assert.equal(payload.truncated, false);
    assert.deepEqual([...asked].sort(), ["G204", "P105", "P106", "Q101", "Q102"]);
  } finally {
    globalThis.fetch = original;
  }
});

test("commerce API: 필터가 무시되면 전 업종 전수 조회로 폴백한다", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    const filtered = new URL(url).searchParams.has("indsMclsCd");
    return new Response(
      JSON.stringify({
        header: { resultCode: "00" },
        body: {
          items: Array.from({ length: 1000 }, () => ({
            bizesNm: "점포",
            indsMclsCd: filtered ? "I201" : "G204",
            indsSclsCd: filtered ? "I20101" : "G20404",
            lat: "37.48", lon: "126.94",
          })),
          totalCount: "12000",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const res = await handleApiRequest(commerceReq({ lat: 37.4805, lng: 126.9405, radiusM: 1000 }), {
      MOLIT_SERVICE_KEY: "test-key-value",
    });
    const payload = await res.json();
    assert.equal(payload.status, "ok");
    assert.equal(payload.truncated, true);
    assert.equal(payload.counts.total, 10000);
    assert.equal(calls, 15); // 필터 5회 + 전수 10페이지
  } finally {
    globalThis.fetch = original;
  }
});

test("commerce API: 실패한 페이지는 한 번 재시도한다", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    if (calls === 1) return new Response("upstream error", { status: 500 });
    const code = new URL(url).searchParams.get("indsMclsCd");
    return new Response(
      JSON.stringify({
        header: { resultCode: "00" },
        body: { items: [], totalCount: 0 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const res = await handleApiRequest(commerceReq({ lat: 37.4806, lng: 126.9406, radiusM: 1000 }), {
      MOLIT_SERVICE_KEY: "test-key-value",
    });
    const payload = await res.json();
    assert.equal(payload.status, "ok");
    assert.equal(calls, 6); // 5개 코드 + 실패 1회 재시도
  } finally {
    globalThis.fetch = original;
  }
});
