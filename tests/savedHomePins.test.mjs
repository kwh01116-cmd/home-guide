/**
 * 담은 집에 좌표가 없으면 지도가 "담은 집 없음"이라고 말했다(2026-12-27).
 * 지도를 열면 위치를 스스로 찾고, 못 찾으면 못 찾았다고 말하는지 고정한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dongCenterIn } from "../src/dongCenters.ts";
import { askGeocoder, geocodeAddress } from "../src/find.ts";
import { REGION_ENTRIES } from "../src/regions.ts";
import {
  canFindHome,
  findHome,
  homeQuery,
  isKeptHome,
  isSavedHome,
  isRoughPin,
  lookUpHome,
  mapHomes,
  mapPinNote,
  placeRoughly,
  stackSteps,
} from "../src/savedHomePins.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { dongs } = JSON.parse(read("src/dong-centers.json"));
const none = { examples: 0, pinned: 0, finding: 0, missing: 0, rough: 0, hidden: 0 };
const dobong = dongCenterIn(dongs, "도봉구 도봉동");
/** 서비스의 답을 정해 놓고 부른다 */
const said = (result) => ({
  ask: async () => ({ found: result, answered: true }),
  centerOf: async (address) => dongCenterIn(dongs, address),
});
const seowon = { id: "custom-discover-x", name: "서원", address: "도봉구 도봉동" };
const found = (over = {}) => ({
  lat: 37.67,
  lng: 127.04,
  displayName: "도봉동, 도봉구, 서울특별시, 대한민국",
  precision: "dong",
  ...over,
});

test("담은 집이 하나라도 있으면 지도가 없다고 말하지 않는다", () => {
  for (const key of ["finding", "missing", "rough", "hidden"])
    assert.doesNotMatch(mapPinNote({ ...none, examples: 4, [key]: 2 }), /없음|없어요/, key);
  assert.match(mapPinNote({ ...none, examples: 4 }), /담은 집은 아직 없어요/);
  assert.equal(mapPinNote({ ...none, pinned: 2 }), null);
  assert.match(
    read("src/mapTab.tsx"),
    /missingHomeCount > 0\s*\? "담은 집의 위치를 못 찾았어요"\s*: "지도에 찍을 집이 아직 없어요"/,
  );
});

test("찾는 중, 못 찾음, 조건에 안 맞음을 구분해 말한다", () => {
  assert.match(mapPinNote({ ...none, examples: 4, finding: 3 }), /3곳의 정확한 위치를 찾고 있어요/);
  assert.match(mapPinNote({ ...none, examples: 4, missing: 1 }), /4곳은 예시.*1곳은 위치를 못/);
  assert.doesNotMatch(mapPinNote({ ...none, examples: 4, pinned: 1, missing: 1 }), /예시/);
  assert.match(mapPinNote({ ...none, hidden: 2 }), /지금 조건에 안 맞아/);
  assert.match(mapPinNote({ ...none, pinned: 3, rough: 2 }), /2곳은 동네에 대략 찍었어요/);
  // 동네에만 찍히는 집은 계속 그럴 수 있다. 빠진 집이 있다는 말을 가리지 않는다.
  assert.match(mapPinNote({ ...none, pinned: 3, rough: 2, hidden: 1 }), /1곳은 지금 조건에/);
});

test("단지를 찾은 핀에는 대략이라고 적지 않는다", () => {
  const at = (coordPrecision, coordApprox = true) =>
    isRoughPin({ lat: 37.5, lng: 127, coordApprox, coordPrecision });
  assert.deepEqual(
    [at("dong"), at("district"), at("unknown"), at(undefined)],
    [true, true, true, true],
  );
  assert.deepEqual(
    [at("exact", false), at("address"), at("manual"), at(undefined, false)],
    [false, false, false, false],
  );
  assert.equal(isRoughPin({}), false);
});

test("담은 집이 있으면 예시는 지도에서 빠진다", () => {
  const homes = [{ id: "seed-1" }, { id: "seed-2" }, { id: "custom-1" }];
  const nothing = new Set();
  const ids = (list) => list.map((h) => h.id);
  assert.deepEqual(ids(mapHomes(homes, nothing)), ["custom-1"]);
  // 목록에서 예시를 펼쳐 둬도 마찬가지다. 2026-12-27에는 이때 예시가 남았다.
  assert.match(read("src/App.tsx"), /mapHomes\(listCandidates, keptExampleIds\)/);
  assert.deepEqual(ids(mapHomes(homes.slice(0, 2), nothing)), ["seed-1", "seed-2"]);
  // 북마크를 눌러 담은 예시는 담은 집이다
  assert.equal(isKeptHome("seed-2", new Set(["seed-2"])), true);
  assert.deepEqual(ids(mapHomes(homes, new Set(["seed-2"]))), ["seed-2", "custom-1"]);
});

test("시·군·구를 아는 집만 스스로 찾는다", () => {
  assert.equal(canFindHome(seowon), true);
  assert.equal(canFindHome({ ...seowon, address: "" }), false);
  assert.equal(canFindHome({ ...seowon, address: "우리 동네" }), false);
});

test("제안에서 담은 집은 단지명, 동, 구 순서로 묻는다", () => {
  assert.equal(homeQuery(seowon), "서원 도봉동 도봉구");
  assert.equal(
    homeQuery({ ...seowon, name: "한솔마을", address: "성남 분당구 정자동" }),
    "한솔마을 정자동 성남 분당구",
  );
  assert.equal(
    homeQuery({ id: "custom-1", name: "우리집", address: "관악구 봉천동 12" }),
    "관악구 봉천동 12 우리집",
  );
});

test("구 중심점이나 다른 동네로 잡힌 답은 버리고 동네에 찍는다", async () => {
  assert.equal((await findHome(seowon, said(found()))).lat, 37.67);
  for (const wrong of [
    found({ precision: "district" }),
    found({ displayName: "서원, 원주시, 강원특별자치도" }),
    null,
  ]) {
    const at = await findHome(seowon, said(wrong));
    assert.deepEqual([at.lat, at.lng, at.precision], [dobong.lat, dobong.lng, "dong"]);
  }
  const bundang = { ...seowon, address: "성남 분당구 정자동" };
  const jeongja = found({ displayName: "정자동, 분당구, 성남시" });
  assert.equal((await findHome(bundang, said(jeongja))).lat, 37.67);
});

test("서비스가 답을 안 하면 위치를 정하지 않고, 지도에만 동네에 찍어 둔다", async () => {
  // 동네 위치로 정해 버리면 다음에 정확한 위치를 묻지 않게 된다.
  const centerOf = async () => dobong;
  const silent = async () => ({ found: null, answered: false });
  assert.equal(await findHome(seowon, { ask: silent, centerOf }), null);
  const broken = async () => Promise.reject(new Error("offline"));
  assert.equal(await findHome(seowon, { ask: broken, centerOf }), null);

  const exact = { ...seowon, id: "custom-1", lat: 37.5, lng: 127 };
  const road = { ...seowon, id: "custom-2", address: "관악구 남현3길 63" };
  const [rough, same, unknown] = placeRoughly([seowon, exact, road], dongs);
  assert.deepEqual([rough.lat, rough.lng], [dobong.lat, dobong.lng]);
  assert.deepEqual([rough.coordApprox, rough.coordPrecision], [true, "dong"]);
  assert.equal(same, exact);
  assert.equal(unknown.lat, undefined);
  assert.equal(seowon.lat, undefined); // 담은 집 자체는 그대로다
  assert.deepEqual(placeRoughly([seowon], null), [seowon]);
});

test("동네 위치표는 전국 시군구를 다 담고, 역 근처 동네와 맞는다", () => {
  for (const entry of REGION_ENTRIES)
    assert.ok(Object.keys(dongs[entry.code] ?? {}).length > 0, entry.name);
  for (const [lat, lng] of Object.values(dongs).flatMap((t) => Object.values(t)))
    assert.ok(lat > 33 && lat < 39 && lng > 124 && lng < 131.5, `${lat},${lng}`);
  const { stations } = JSON.parse(read("src/stations-data.json"));
  const near = (address, station) => {
    const at = dongCenterIn(dongs, address);
    const [, , lat, lng] = stations.find(([name]) => name === station);
    return Math.hypot((at.lat - lat) * 111, (at.lng - lng) * 88);
  };
  for (const [address, station] of [
    ["관악구 봉천동", "봉천"],
    ["관악구 신림동 1523-1", "신림"],
    ["노원구 상계3·4동", "상계"],
    ["서대문구 홍제동", "홍제"],
    ["강동구 상일동", "상일동"],
    ["성남 분당구 정자동", "정자"],
    ["부산 연제구 거제동", "거제"],
  ])
    assert.ok(near(address, station) < 2, `${address} ${near(address, station).toFixed(1)}km`);
  assert.equal(dongCenterIn(dongs, "봉천동"), null);
  assert.equal(dongCenterIn(dongs, "관악구 남현3길 63"), null);
});

test("같은 동네에 찍힌 집들은 확대하면 위아래로 벌어진다", () => {
  const at = (key, lat) => ({ key, lat, lng: 127 });
  const steps = stackSteps([at("a", 37.1), at("b", 37.1), at("c", 37.2)]);
  assert.deepEqual([...steps], [["a", -0.5], ["b", 0.5], ["c", 0]]);
});

test("답이 없으면 앱이 스스로 묻는 것은 쉬고, 사람이 누르면 묻는다", async (t) => {
  let asked = 0;
  let ok = false;
  t.mock.method(globalThis, "fetch", async () => {
    asked += 1;
    return ok ? Response.json([]) : new Response("", { status: 429 });
  });
  const auto = { addressOnly: true, auto: true };
  assert.deepEqual(await askGeocoder("서원 도봉동 도봉구", auto), { found: null, answered: false });
  assert.equal(asked, 1); // 다른 형태로 더 묻지 않는다
  assert.equal((await askGeocoder("주공2 중계동 노원구", auto)).answered, false);
  assert.equal(asked, 1);
  ok = true;
  assert.equal((await askGeocoder("벽산 상계동 노원구", { addressOnly: true })).answered, true);
  assert.equal(asked, 2);
  assert.equal((await askGeocoder("주공2 중계동 노원구", auto)).answered, true); // 답이 돌아오면 다시
  assert.equal(asked, 3);
});

test("함께 물어도 1.1초에 한 번만 나가고, 구 중심점은 묻지 않는다", async (t) => {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push([Date.now(), new URL(url).searchParams.get("q")]);
    return Response.json([]);
  });
  await Promise.all([
    geocodeAddress("서원 도봉동 도봉구", { skipDistrict: true }),
    geocodeAddress("주공2 중계동 노원구", { addressOnly: true }),
  ]);
  assert.deepEqual(asked.map(([, q]) => q).sort(), [
    "도봉동 도봉구 서울",
    "서원 도봉동 도봉구",
    "주공2 중계동 노원구",
  ]);
  for (let i = 1; i < asked.length; i += 1)
    assert.ok(asked[i][0] - asked[i - 1][0] >= 1_050, `${asked[i][0] - asked[i - 1][0]}ms`);
});

test("한 장씩에서 담을 때 이미 찾은 위치를 같이 담고, 두 단어 지역도 담은 집으로 안다", () => {
  const app = read("src/App.tsx");
  assert.match(app, /suggestionToCandidate\(\s*deckRepresentative\(group\),\s*coord\?\.status/);
  assert.match(app, /isDiscoverCandidateId\(c\.id\)\) return c\.id\.replace\(/);
  assert.match(read("src/privacy.tsx"), /담은 집의 위치를\s+찾을 때는.*OpenStreetMap/s);
});

test("북마크를 누르면 위치를 기다리지 않고 바로 담고, 위치는 한 번만 묻는다", async () => {
  // 전에는 위치를 다 찾아야 담겨서, 그 사이 앱을 닫으면 집이 사라졌다.
  assert.doesNotMatch(read("src/discover.tsx"), /geocodeAddress/);
  assert.match(read("src/App.tsx"), /\[\.\.\.prev, candidate\],\s*\);[^}]*lookUpHome\(candidate\)/);
  let asked = 0;
  let answer;
  const options = {
    centerOf: async () => dobong,
    ask: () => {
      asked += 1;
      return new Promise((resolve) => {
        answer = (result) => resolve({ found: result, answered: true });
      });
    },
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const whenSaved = lookUpHome(seowon, options);
  const onMap = lookUpHome(seowon, options);
  await settle();
  assert.equal(asked, 1);
  answer(found());
  assert.equal((await whenSaved).lat, (await onMap).lat);
  const again = lookUpHome(seowon, options);
  await settle();
  assert.equal(asked, 2);
  answer(null);
  await again;
});

test("제안의 동네 위치는 담은 집에 저장하지 않고, 단지 위치만 저장한다", () => {
  const discover = read("src/discover.tsx");
  assert.match(discover, /coord && coord\.precision !== "dong"\s*\?/);
  // 제안 단지도 동네 위치표부터 본다. 답이 없어도 지도에 대략 찍힌다.
  assert.match(read("src/App.tsx"), /const center = await dongCenter\(list\[0\]!\.dongQuery\)/);
  assert.match(read("src/mapTab.tsx"), /통계청 SGIS, vuski\/admdongkor\(CC BY 4\.0\), 행정안전부/);
});

test("isSavedHome: custom 집은 표시 없이도 담은 집, excluded면 아니다", () => {
  for (const id of ["custom-discover-a", "custom-123"]) {
    assert.equal(isSavedHome(id, undefined), true, id);
    assert.equal(isSavedHome(id, null), true, id);
    assert.equal(isSavedHome(id, "saved"), true, id);
    assert.equal(isSavedHome(id, "excluded"), false, id);
  }
  assert.equal(isSavedHome("muhak", "saved"), true);
  assert.equal(isSavedHome("muhak", undefined), false);
  assert.equal(isSavedHome("muhak", null), false);
  assert.equal(isSavedHome("muhak", "excluded"), false);
});
