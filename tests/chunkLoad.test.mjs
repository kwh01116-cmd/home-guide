/**
 * 새 버전이 올라가면 옛 파일이 사라져, 앱을 열어 둔 사람이 처음 여는
 * 화면이 "화면을 불러오지 못했습니다"로 덮였다(2026-12-26). 앱이 한 번만
 * 스스로 새로고침하는지, 끝없이 되풀이하지 않는지 고정한다. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createChunkLoader } from "../src/chunkLoad.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 새로고침하면 스크립트는 처음부터 다시 돌지만 sessionStorage는 남는다. */
function fakeTab({ online = true, storage } = {}) {
  const saved = new Map();
  const tab = {
    time: 1_000_000,
    online,
    reloads: 0,
    open: () =>
      createChunkLoader({
        now: () => tab.time,
        online: () => tab.online,
        storage:
          storage ??
          (() => ({
            getItem: (k) => saved.get(k) ?? null,
            setItem: (k, v) => void saved.set(k, v),
          })),
        reload: () => void (tab.reloads += 1),
      }),
  };
  return tab;
}
const gone = () => Promise.reject(new Error("Failed to fetch dynamically imported module"));
const state = (promise) =>
  Promise.race([
    promise.then(() => "ok", () => "error"),
    new Promise((r) => setTimeout(() => r("waiting"), 5)),
  ]);

test("받아지면 그대로 돌려주고 새로고침하지 않는다", async () => {
  const tab = fakeTab();
  assert.equal(await tab.open()(() => Promise.resolve("지도")), "지도");
  assert.equal(tab.reloads, 0);
});

test("파일이 사라졌으면 오류를 띄우지 않고 한 번 새로고침한다", async () => {
  const tab = fakeTab();
  assert.equal(await state(tab.open()(gone)), "waiting");
  assert.equal(tab.reloads, 1);
});

test("한 화면에서 여러 개가 실패해도 새로고침은 한 번, 오류 화면은 없다", async () => {
  const tab = fakeTab();
  const load = tab.open();
  const states = await Promise.all([gone, gone, gone].map((g) => state(load(g))));
  assert.deepEqual(states, ["waiting", "waiting", "waiting"]);
  assert.equal(tab.reloads, 1);
});

test("새로고침하고도 바로 또 실패하면 멈추고 오류를 알린다", async () => {
  const tab = fakeTab();
  await state(tab.open()(gone));
  tab.time += 3_000;
  assert.equal(await state(tab.open()(gone)), "error");
  assert.equal(tab.reloads, 1);
  // 한참 뒤 또 다른 새 버전이 올라간 경우에는 다시 푼다
  tab.time += 60_000;
  assert.equal(await state(tab.open()(gone)), "waiting");
  assert.equal(tab.reloads, 2);
});

test("인터넷이 끊겼거나 기록을 못 남기면 새로고침하지 않는다", async () => {
  const offline = fakeTab({ online: false });
  assert.equal(await state(offline.open()(gone)), "error");
  const blocked = fakeTab({
    storage: () => {
      throw new Error("SecurityError");
    },
  });
  assert.equal(await state(blocked.open()(gone)), "error");
  assert.equal(offline.reloads + blocked.reloads, 0);
});

test("App의 나눠 받는 화면은 모두 loadChunk를 거친다", () => {
  const app = read("src/App.tsx");
  const lazies = app.split("lazy(() =>").length - 1;
  assert.ok(lazies > 0);
  assert.equal(app.match(/loadChunk\((\(\) => import\(|sheetChunks\.)/g).length, lazies);
});

test("새로고침하면 자리를 잃는 창은 미리 받아 둔다", () => {
  const app = read("src/App.tsx");
  const chunks = read("src/sheetChunks.ts");
  const inSheets = {
    FindPanel: "find",
    LoanDashboard: "loan",
    Consult: "consult",
    FactorLibrary: "factors",
    Simulator: "simulator",
    GuideCardSheet: "guide",
  };
  for (const [name, key] of Object.entries(inSheets)) {
    assert.match(app, new RegExp(`const ${name} = lazy\\(\\(\\) =>\\s*loadChunk\\(sheetChunks\\.${key}\\)`), name);
    assert.match(chunks, new RegExp(`\\b${key}: \\(\\) => import\\(`), key);
  }
  assert.match(app, /useEffect\(\(\) => warmSheetChunks\(\), \[\]\)/);
});
