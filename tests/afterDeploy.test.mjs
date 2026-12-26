/**
 * 새 버전을 올린 직후 세 가지가 났다(2026-12-27).
 * 1) 집 찾기: 새 서버의 첫 손님이 먼저 나가면 뒤 손님이 전부 "서버 오류"
 * 2) 첫 화면: 앱 파일을 못 받아 "불러오지 못했어요"에서 멈춤
 * 3) 홈 소식: 한 번 실패하면 다음에 열 때까지 비어 있음
 * 다시 나지 않게 고정한다. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { handleApiRequest } from "../functions/_lib/api.ts";
import { fetchPolicyNewsWithRetry } from "../src/policyNews.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/* ---------- 서버: 첫 손님이 먼저 나간 경우 ---------- */

const db = (run) => ({
  prepare() {
    const statement = { bind: () => statement, run, first: async () => null };
    return statement;
  },
});
const discover = (DB) =>
  handleApiRequest(
    new Request("https://test.local/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sido: "seoul", districts: [], budgetMan: 44_100, months: 6 }),
    }),
    { DB },
  );

test("첫 손님의 표 만들기가 끝나지 않아도 다음 손님은 답을 받는다", async () => {
  void discover(db(() => new Promise(() => {}))); // 먼저 나간 손님: 영영 안 끝난다
  await settle(5);
  const second = await Promise.race([discover(db(async () => ({}))), settle(500)]);
  assert.ok(second, "앞 손님의 약속을 기다리면 안 된다");
  // 이 시험에는 공공데이터 키가 없다. 서버 오류(500)가 아니라 그 안내가 나와야 한다.
  assert.equal(second.status, 503);
  assert.equal((await second.json()).error.code, "TRADE_KEY_NOT_SET");
});

test("요청이 만든 약속을 서버 전역에 두지 않는다", () => {
  for (const file of ["api", "policyNews", "govBenefits", "kosisNews", "youtubeNews"])
    assert.doesNotMatch(read(`functions/_lib/${file}.ts`), /^(let|const|var) [^=\n]*Promise</m, file);
});

/* ---------- 첫 화면: 앱 파일을 못 받은 경우 ---------- */

const bootScript = read("index.html")
  .match(/<script>[\s\S]*?<\/script>/g)
  .find((s) => s.includes("boot-retry"))
  .replace(/<\/?script>/g, "");

/** 새로고침마다 스크립트는 처음부터 돌고 sessionStorage만 남는다. */
function fakeTab({ mounted = false, online = true, blocked = false } = {}) {
  const saved = new Map();
  const tab = { now: 1_000_000, reloads: 0, waits: [], message: { textContent: "불러오는 중…" } };
  tab.open = () => {
    let onError;
    vm.runInNewContext(bootScript, {
      window: {
        addEventListener: (type, fn, capture) => {
          assert.deepEqual([type, capture], ["error", true]);
          onError = fn;
        },
        location: { reload: () => void (tab.reloads += 1) },
      },
      document: { getElementById: () => (mounted ? null : tab.message) },
      navigator: { onLine: online },
      sessionStorage: {
        getItem: (k) => saved.get(k) ?? null,
        setItem: (k, v) => {
          if (blocked) throw new Error("blocked");
          saved.set(k, v);
        },
      },
      Date: { now: () => tab.now },
      setTimeout: (fn, ms) => {
        tab.waits.push(ms);
        tab.now += ms;
        fn();
      },
      JSON,
    });
    return (target) => onError({ target });
  };
  return tab;
}
const JS = { tagName: "SCRIPT", src: "/assets/index-a.js" };
const CSS = { tagName: "LINK", rel: "stylesheet" };

test("앱 파일을 못 받으면 간격을 늘려 세 번까지 다시 연다", () => {
  const tab = fakeTab();
  for (let i = 0; i < 5; i += 1) tab.open()(JS);
  assert.equal(tab.reloads, 3);
  assert.deepEqual(tab.waits, [1500, 3000, 4500]);
  assert.match(tab.message.textContent, /다시 열려요/);
  tab.now += 61_000; // 한참 뒤의 다른 일이면 다시 세 번
  tab.open()(CSS);
  assert.equal(tab.reloads, 4);
});

test("JS와 CSS가 함께 실패해도 한 번만 다시 연다", () => {
  const tab = fakeTab();
  const fail = tab.open();
  fail(CSS);
  fail(JS);
  assert.equal(tab.reloads, 1);
});

test("앱이 이미 떴거나, 끊겼거나, 기록을 못 남기면 다시 열지 않는다", () => {
  for (const state of [{ mounted: true }, { online: false }, { blocked: true }]) {
    const tab = fakeTab(state);
    tab.open()(JS);
    assert.equal(tab.reloads, 0, JSON.stringify(state));
  }
  const tab = fakeTab();
  const fail = tab.open();
  fail({ tagName: "IMG", src: "/x.png" }); // 그림 하나 때문에 다시 열지 않는다
  fail(undefined);
  assert.equal(tab.reloads, 0);
});

test("다시 여는 코드가 앱 파일보다 먼저 있다", () => {
  const html = read("index.html");
  assert.ok(html.indexOf("boot-retry") < html.indexOf('type="module"'));
  assert.ok(html.indexOf("boot-retry") < html.indexOf("</head>"));
});

/* ---------- 서비스워커: HTML을 앱 파일로 저장하지 않는다 ---------- */

const page = (body = "<html>") =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
const script = (body) =>
  new Response(body, { headers: { "content-type": "application/javascript" } });

function serviceWorker(network) {
  const store = new Map();
  const cache = {
    put: async (k, res) => void store.set(typeof k === "string" ? k : new URL(k.url).pathname, res),
  };
  const handlers = {};
  vm.runInNewContext(read("public/sw.js"), {
    self: {
      addEventListener: (type, fn) => void (handlers[type] = fn),
      location: { origin: "https://test.local" },
    },
    caches: {
      open: async () => cache,
      match: async (k) => store.get(typeof k === "string" ? k : new URL(k.url).pathname)?.clone(),
    },
    fetch: network,
    URL,
    Response,
    Promise,
  });
  const get = async (path, mode = "no-cors") => {
    let answer;
    handlers.fetch({
      request: { method: "GET", url: `https://test.local${path}`, mode },
      respondWith: (p) => void (answer = p),
    });
    const res = await answer;
    await settle();
    return res;
  };
  return { store, get };
}

test("없는 파일 대신 온 첫 화면(HTML)은 저장하지 않고, 다음에는 새로 받는다", async () => {
  let answer = page;
  const sw = serviceWorker(async () => answer());
  await sw.get("/assets/index-a.js");
  assert.equal(sw.store.size, 0);
  answer = () => script("app");
  assert.equal(await (await sw.get("/assets/index-a.js")).text(), "app");
  assert.ok(sw.store.has("/assets/index-a.js"));
});

test("예전에 잘못 저장된 HTML은 꺼내 쓰지 않는다", async () => {
  const sw = serviceWorker(async () => script("app"));
  sw.store.set("/assets/index-a.js", page());
  assert.equal(await (await sw.get("/assets/index-a.js")).text(), "app");
});

test("저장된 앱 파일은 끊겨도 쓰고, 첫 화면은 오류 응답을 저장하지 않는다", async () => {
  let answer = () => script("app");
  const sw = serviceWorker(async () => answer());
  await sw.get("/assets/index-a.js");
  answer = () => {
    throw new TypeError("offline");
  };
  assert.equal(await (await sw.get("/assets/index-a.js")).text(), "app");
  answer = () => page("정상");
  await sw.get("/", "navigate");
  answer = () => new Response("bad", { status: 502, headers: { "content-type": "text/html" } });
  await sw.get("/", "navigate");
  answer = () => {
    throw new TypeError("offline");
  };
  assert.equal(await (await sw.get("/", "navigate")).text(), "정상");
});

/* ---------- 소식: 한 번 실패하면 한 번만 더 받는다 ---------- */

test("소식은 실패하면 한 번 더 받고, 두 번 실패하면 멈춘다", async () => {
  const good = { ok: true, items: [] };
  const run = async (answers) => {
    let calls = 0;
    let waits = 0;
    const load = async () => {
      const answer = answers[calls++];
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const result = await fetchPolicyNewsWithRetry(load, async () => void (waits += 1)).catch(
      () => "failed",
    );
    return { result, calls, waits };
  };
  assert.deepEqual(await run([good]), { result: good, calls: 1, waits: 0 });
  assert.deepEqual(await run([new Error("500"), good]), { result: good, calls: 2, waits: 1 });
  assert.deepEqual(await run([{ ok: false }, good]), { result: good, calls: 2, waits: 1 });
  assert.deepEqual(await run([new Error("a"), new Error("b"), good]), {
    result: "failed",
    calls: 2,
    waits: 1,
  });
});
