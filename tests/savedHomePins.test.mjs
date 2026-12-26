/**
 * 담은 집에 좌표가 없으면 지도가 "담은 집 없음"이라고 말했다(2026-12-27).
 * 지도를 열면 위치를 스스로 찾고, 못 찾으면 못 찾았다고 말하는지 고정한다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { geocodeAddress } from "../src/find.ts";
import {
  canFindHome,
  findHome,
  homeQuery,
  isKeptHome,
  lookUpHome,
  mapHomes,
  mapPinNote,
} from "../src/savedHomePins.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const none = { examples: 0, pinned: 0, finding: 0, missing: 0, hidden: 0 };
const seowon = { id: "custom-discover-x", name: "서원", address: "도봉구 도봉동" };
const found = (over = {}) => ({
  lat: 37.67,
  lng: 127.04,
  displayName: "도봉동, 도봉구, 서울특별시, 대한민국",
  precision: "dong",
  ...over,
});

test("담은 집이 하나라도 있으면 지도가 없다고 말하지 않는다", () => {
  for (const key of ["pinned", "finding", "missing", "hidden"])
    assert.doesNotMatch(mapPinNote({ ...none, examples: 4, [key]: 2 }), /없음|없어요/, key);
  assert.match(mapPinNote({ ...none, examples: 4 }), /담은 집은 아직 없어요/);
  assert.equal(mapPinNote({ ...none, pinned: 2 }), null);
  assert.match(
    read("src/mapTab.tsx"),
    /missingHomeCount > 0\s*\? "담은 집의 위치를 못 찾았어요"\s*: "지도에 찍을 집이 아직 없어요"/,
  );
});

test("찾는 중, 못 찾음, 조건에 안 맞음을 구분해 말한다", () => {
  assert.match(mapPinNote({ ...none, examples: 4, finding: 3 }), /3곳의 위치를 찾고 있어요/);
  assert.match(mapPinNote({ ...none, examples: 4, missing: 1 }), /4곳은 예시.*1곳은 위치를 못/);
  assert.doesNotMatch(mapPinNote({ ...none, examples: 4, pinned: 1, missing: 1 }), /예시/);
  assert.match(mapPinNote({ ...none, hidden: 2 }), /지금 조건에 안 맞아/);
});

test("담은 집이 있으면 예시는 지도에서 빠진다", () => {
  const homes = [{ id: "seed-1" }, { id: "seed-2" }, { id: "custom-1" }];
  const nothing = new Set();
  const ids = (list) => list.map((h) => h.id);
  assert.deepEqual(ids(mapHomes(homes, nothing, false)), ["custom-1"]);
  assert.deepEqual(ids(mapHomes(homes, nothing, true)), ids(homes)); // 예시를 펼쳐 둠
  assert.deepEqual(ids(mapHomes(homes.slice(0, 2), nothing, false)), ["seed-1", "seed-2"]);
  // 북마크를 눌러 담은 예시는 담은 집이다
  assert.equal(isKeptHome("seed-2", new Set(["seed-2"])), true);
  assert.deepEqual(ids(mapHomes(homes, new Set(["seed-2"]), false)), ["seed-2", "custom-1"]);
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

test("구 중심점이나 다른 동네로 잡히면 핀을 찍지 않는다", async () => {
  assert.ok(await findHome(seowon, async () => found()));
  assert.equal(await findHome(seowon, async () => found({ precision: "district" })), null);
  assert.equal(
    await findHome(seowon, async () => found({ displayName: "서원, 원주시, 강원특별자치도" })),
    null,
  );
  assert.equal(await findHome(seowon, async () => Promise.reject(new Error("offline"))), null);
  const bundang = { ...seowon, address: "성남 분당구 정자동" };
  assert.ok(await findHome(bundang, async () => found({ displayName: "정자동, 분당구, 성남시" })));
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
  const geocode = () => {
    asked += 1;
    return new Promise((resolve) => {
      answer = resolve;
    });
  };
  const whenSaved = lookUpHome(seowon, geocode);
  const onMap = lookUpHome(seowon, geocode);
  assert.equal(asked, 1);
  answer(found());
  assert.equal((await whenSaved).lat, (await onMap).lat);
  void lookUpHome(seowon, geocode);
  assert.equal(asked, 2);
  answer(null);
});
