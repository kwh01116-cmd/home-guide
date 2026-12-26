/**
 * 뒤로가기로 화면 하나씩 닫기 테스트 (2026-12-26 진단: 창 19개 중 16개에서
 * 뒤로가기가 앱 밖으로 나갔다). 히스토리는 흉내만 낸다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createBackLayers } from "../src/backLayers.ts";

/** 브라우저 히스토리 흉내. 0번은 앱에 오기 전 화면이다. */
function fakeBrowser() {
  const entries = [
    { state: null, href: "바깥" },
    { state: null, href: "#/home" },
  ];
  let at = 1;
  let clock = 0;
  const timers = [];
  const popped = [];
  let layers;
  const pop = () => popped.push(layers.handlePop());
  const env = {
    history: {
      get state() {
        return entries[at].state;
      },
      pushState(state, _title, href) {
        entries.splice(at + 1);
        entries.push({ state, href });
        at += 1;
      },
      go(delta) {
        timers.push({ due: clock, fn: () => { at += delta; pop(); } });
      },
    },
    href: () => entries[at].href,
    later: (fn, ms) => timers.push({ due: clock + ms, fn }),
  };
  layers = createBackLayers(env);
  const run = (ms = 1000) => {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.due - b.due);
      if (!timers.length || timers[0].due > end) break;
      const t = timers.shift();
      clock = Math.max(clock, t.due);
      t.fn();
    }
    clock = end;
  };
  return {
    layers,
    run,
    back() {
      at -= 1;
      pop();
      run();
    },
    /** 주소가 바뀌는 앱 안 이동 */
    move(href) {
      entries.splice(at + 1);
      entries.push({ state: null, href });
      at += 1;
      pop();
    },
    where: () => entries[at].href,
    size: () => entries.length,
    index: () => at,
  };
}

/** 닫히면 스스로 사라지는 화면 */
function sheet(b, name, log) {
  let release;
  const close = () => {
    log.push(name);
    release();
  };
  release = b.layers.open(close);
  return close;
}

test("시트를 연 채 뒤로가기: 시트만 닫히고 앱에 남는다", () => {
  const b = fakeBrowser();
  const log = [];
  sheet(b, "비교표", log);
  b.run();
  assert.equal(b.size(), 3);
  b.back();
  assert.deepEqual(log, ["비교표"]);
  assert.equal(b.where(), "#/home");
  b.back();
  assert.equal(b.where(), "바깥");
});

test("✕로 닫으면 쌓은 칸도 치워 다음 뒤로가기가 헛돌지 않는다", () => {
  const b = fakeBrowser();
  const log = [];
  const close = sheet(b, "설정", log);
  b.run();
  close();
  b.run();
  assert.equal(b.index(), 1);
  assert.equal(b.layers.count(), 0);
});

test("시트 위의 시트: 뒤로가기 한 번에 위의 것 하나만", () => {
  const b = fakeBrowser();
  const log = [];
  sheet(b, "전세 단지", log);
  b.run();
  sheet(b, "계산기", log);
  b.run();
  b.back();
  assert.deepEqual(log, ["계산기"]);
  assert.equal(b.layers.count(), 1);
  b.back();
  assert.deepEqual(log, ["계산기", "전세 단지"]);
  assert.equal(b.where(), "#/home");
});

test("한 시트를 닫으며 다른 시트를 열어도 새 시트가 남는다", () => {
  const b = fakeBrowser();
  const log = [];
  const close = sheet(b, "첫째", log);
  b.run();
  close();
  sheet(b, "둘째", log);
  b.run();
  assert.equal(b.layers.count(), 1);
  assert.equal(b.size(), 3);
  assert.deepEqual(log, ["첫째"]);
});

test("시트 안에서 다른 화면으로 이동: 되돌아와도 헛칸이 남지 않는다", () => {
  const b = fakeBrowser();
  const log = [];
  let gone = false;
  const release = b.layers.open(() => log.push("닫기"));
  b.run();
  b.move("#/me");
  release();
  gone = true;
  b.run();
  assert.ok(gone);
  assert.deepEqual(log, [], "이동한 화면이 걷어낸 시트에 닫기를 또 부르지 않는다");
  assert.equal(b.where(), "#/me");
  b.back();
  assert.equal(b.where(), "#/home");
  assert.equal(b.index(), 1);
});

test("문항 3번에서 바로 1번으로: 칸 두 개를 함께 치운다", () => {
  const b = fakeBrowser();
  const two = b.layers.open(() => {});
  b.run();
  const three = b.layers.open(() => {});
  b.run();
  assert.equal(b.index(), 3);
  two();
  three();
  b.run();
  assert.equal(b.index(), 1);
});

test("주소·자체 히스토리로 여닫는 시트는 칸을 쌓지 않는다", () => {
  const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
  const ui = read("ui.tsx");
  assert.match(ui, /useBackLayer\(!ownHistory, onClose\)/);
  assert.equal(read("guide.tsx").match(/<Sheet [^>]*ownHistory/g)?.length, 2);
  assert.match(read("receiptSheet.tsx"), /<Sheet label="영수증" ownHistory/);
  assert.equal(read("swipeDeck.tsx").match(/ownHistory/g)?.length, 3);
  assert.equal(read("App.tsx").match(/ownHistory/g)?.length, 4);
  assert.match(read("firstFlow.tsx"), /useBackLayer\(step >= 2, \(\) => setStep\(1\)\)/);
});
