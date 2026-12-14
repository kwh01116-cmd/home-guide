/**
 * functions/_lib/api.ts 단위 테스트 — 가짜 D1(메모리 Map)로 핸들러를 직접 호출한다.
 * 실행: npm test (Node 22.18+/24의 타입 스트리핑으로 .ts를 그대로 import)
 */
import assert from "node:assert/strict";
import test from "node:test";

import { handleApiRequest } from "../functions/_lib/api.ts";

// ── 가짜 D1 ─────────────────────────────────────────────────────────────────
// api.ts가 실제로 보내는 쿼리만 해석한다. 모르는 쿼리는 던져서
// 쿼리 문자열이 바뀌면 테스트가 먼저 깨지게 한다.

class FakeD1 {
  constructor() {
    this.users = new Map(); // id -> row
    this.sessions = new Map(); // token_hash -> row
    this.userState = new Map(); // user_id -> row
    this.tradeCache = new Map(); // cache_key -> row
  }

  prepare(sql) {
    const db = this;
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    let args = [];
    const stmt = {
      bind(...values) {
        args = values;
        return stmt;
      },
      async first() {
        return db.#exec(normalized, args, "first");
      },
      async run() {
        return db.#exec(normalized, args, "run");
      },
    };
    return stmt;
  }

  #exec(sql, args, mode) {
    if (sql.startsWith("select 1")) return { ok: 1 };

    if (sql.startsWith("insert into users")) {
      const [id, email, passwordHash, salt, createdAt] = args;
      for (const row of this.users.values()) {
        if (row.email === email) throw new Error("UNIQUE constraint failed: users.email");
      }
      this.users.set(id, { id, email, password_hash: passwordHash, salt, created_at: createdAt });
      return { success: true };
    }

    if (sql.startsWith("select id, email, password_hash, salt, created_at from users")) {
      const [email] = args;
      for (const row of this.users.values()) {
        if (row.email === email) return { ...row };
      }
      return null;
    }

    if (sql.startsWith("insert into sessions")) {
      const [tokenHash, userId, expiresAt] = args;
      this.sessions.set(tokenHash, { token_hash: tokenHash, user_id: userId, expires_at: expiresAt });
      return { success: true };
    }

    if (sql.includes("from sessions s join users u")) {
      const [tokenHash] = args;
      const session = this.sessions.get(tokenHash);
      if (!session) return null;
      const user = this.users.get(session.user_id);
      if (!user) return null;
      return {
        user_id: session.user_id,
        expires_at: session.expires_at,
        email: user.email,
        created_at: user.created_at,
      };
    }

    if (sql.startsWith("delete from sessions where token_hash")) {
      this.sessions.delete(args[0]);
      return { success: true };
    }

    if (sql.startsWith("delete from sessions where user_id")) {
      const [userId, cutoff] = args;
      for (const [hash, row] of this.sessions) {
        if (row.user_id === userId && row.expires_at <= cutoff) this.sessions.delete(hash);
      }
      return { success: true };
    }

    if (sql.startsWith("select state_json, updated_at from user_state")) {
      const row = this.userState.get(args[0]);
      return row ? { ...row } : null;
    }

    if (sql.startsWith("insert into user_state")) {
      const [userId, stateJson, updatedAt] = args;
      this.userState.set(userId, { user_id: userId, state_json: stateJson, updated_at: updatedAt });
      return { success: true };
    }

    if (sql.startsWith("select payload_json, fetched_at from trade_cache")) {
      const row = this.tradeCache.get(args[0]);
      return row ? { ...row } : null;
    }

    if (sql.startsWith("insert into trade_cache")) {
      const [cacheKey, payloadJson, fetchedAt] = args;
      this.tradeCache.set(cacheKey, {
        cache_key: cacheKey,
        payload_json: payloadJson,
        fetched_at: fetchedAt,
      });
      return { success: true };
    }

    throw new Error(`FakeD1: 모르는 쿼리 (${mode}): ${sql}`);
  }
}

// ── 헬퍼 ────────────────────────────────────────────────────────────────────

const BASE = "https://home-guide.example.test";

function req(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders["Content-Type"] = "application/json";
  if (cookie) finalHeaders.Cookie = cookie;
  return new Request(`${BASE}${path}`, {
    method,
    headers: finalHeaders,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

function sessionCookie(res) {
  const header = res.headers.get("set-cookie");
  assert.ok(header, "Set-Cookie가 있어야 한다");
  return header.split(";")[0];
}

async function signup(env, email = "kim@example.com", password = "correct-horse-9") {
  const res = await handleApiRequest(
    req("/api/auth/signup", { method: "POST", body: { email, password } }),
    env,
  );
  return res;
}

// ── 테스트 ──────────────────────────────────────────────────────────────────

test("health: D1 없으면 503, 있으면 200", async () => {
  const noDb = await handleApiRequest(req("/api/health"), {});
  assert.equal(noDb.status, 503);
  assert.equal((await noDb.json()).db, "not_bound");

  const withDb = await handleApiRequest(req("/api/health"), { DB: new FakeD1() });
  assert.equal(withDb.status, 200);
  assert.equal((await withDb.json()).db, "bound");
});

test("D1 바인딩 없으면 인증/상태 API는 503 (저장된 척 금지)", async () => {
  for (const request of [
    req("/api/auth/signup", { method: "POST", body: { email: "a@b.co", password: "12345678" } }),
    req("/api/auth/login", { method: "POST", body: { email: "a@b.co", password: "12345678" } }),
    req("/api/auth/me"),
    req("/api/state"),
    req("/api/state", { method: "PUT", body: { state: {} } }),
  ]) {
    const res = await handleApiRequest(request, {});
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, "DB_NOT_BOUND");
  }
  // 로그아웃도 503이되 쿠키는 지운다.
  const logout = await handleApiRequest(req("/api/auth/logout", { method: "POST" }), {});
  assert.equal(logout.status, 503);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
});

test("인증 없이 /api/state와 /api/auth/me는 401", async () => {
  const env = { DB: new FakeD1() };
  assert.equal((await handleApiRequest(req("/api/state"), env)).status, 401);
  assert.equal(
    (await handleApiRequest(req("/api/state", { method: "PUT", body: { state: {} } }), env)).status,
    401,
  );
  assert.equal((await handleApiRequest(req("/api/auth/me"), env)).status, 401);
  // 위조 쿠키도 401.
  assert.equal(
    (await handleApiRequest(req("/api/state", { cookie: "hg_session=forged-token" }), env)).status,
    401,
  );
});

test("가입 검증: 이메일 형식, 비밀번호 길이, Content-Type, 본문 크기", async () => {
  const env = { DB: new FakeD1() };
  const bad = [
    { email: "not-an-email", password: "12345678" },
    { email: "a@b", password: "12345678" },
    { email: "", password: "12345678" },
    { email: "a@b.co", password: "short" },
    { email: "a@b.co", password: "x".repeat(129) },
    { email: "a@b.co" },
    {},
  ];
  for (const body of bad) {
    const res = await handleApiRequest(req("/api/auth/signup", { method: "POST", body }), env);
    assert.equal(res.status, 400, JSON.stringify(body));
  }

  const wrongType = await handleApiRequest(
    new Request(`${BASE}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }),
    env,
  );
  assert.equal(wrongType.status, 415);

  const huge = await handleApiRequest(
    req("/api/auth/signup", {
      method: "POST",
      body: { email: "a@b.co", password: "12345678", pad: "x".repeat(20 * 1024) },
    }),
    env,
  );
  assert.equal(huge.status, 413);

  const brokenJson = await handleApiRequest(
    req("/api/auth/signup", { method: "POST", body: "{not json" }),
    env,
  );
  assert.equal(brokenJson.status, 400);
});

test("가입 → 쿠키 속성, 해시 저장, 중복 가입 409", async () => {
  const db = new FakeD1();
  const env = { DB: db };
  const res = await signup(env, "  Kim@Example.COM ");
  assert.equal(res.status, 201);
  const json = await res.json();
  assert.equal(json.user.email, "kim@example.com"); // 소문자 정규화
  assert.ok(json.user.id);

  const setCookie = res.headers.get("set-cookie");
  assert.match(setCookie, /^hg_session=[A-Za-z0-9_-]+;/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Path=\//);
  assert.match(setCookie, /Max-Age=2592000/); // 30일

  // DB에는 평문 비밀번호도, 세션 토큰 원본도 없다.
  const [userRow] = [...db.users.values()];
  assert.match(userRow.password_hash, /^pbkdf2-sha256\$100000\$[A-Za-z0-9_-]+$/);
  assert.ok(userRow.salt.length >= 20);
  assert.ok(!JSON.stringify(userRow).includes("correct-horse-9"));
  const token = sessionCookie(res).split("=")[1];
  assert.equal(db.sessions.size, 1);
  assert.ok(!db.sessions.has(token), "토큰 원본이 DB에 있으면 안 된다");

  const dup = await signup(env, "kim@example.com", "another-password");
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error.code, "EMAIL_TAKEN");
});

test("로그인: 실패 메시지는 계정 존재 여부를 드러내지 않는다", async () => {
  const env = { DB: new FakeD1() };
  await signup(env);

  const wrongPassword = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "kim@example.com", password: "wrong-password" },
    }),
    env,
  );
  const unknownEmail = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "nobody@example.com", password: "wrong-password" },
    }),
    env,
  );
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.deepEqual(await wrongPassword.json(), await unknownEmail.json());

  const ok = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "KIM@example.com", password: "correct-horse-9" },
    }),
    env,
  );
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).user.email, "kim@example.com");
  assert.ok(ok.headers.get("set-cookie"));
});

test("me / state 동기화 / 로그아웃 전체 흐름", async () => {
  const env = { DB: new FakeD1() };
  const cookie = sessionCookie(await signup(env));

  const me = await handleApiRequest(req("/api/auth/me", { cookie }), env);
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, "kim@example.com");

  const empty = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { ok: true, state: null, updatedAt: null });

  const state = {
    profile: { cashManwon: 5000 },
    candidates: [{ id: "sindonga", triage: "saved" }],
    checks: [{ candidateId: "sindonga", itemKey: "broker_call", checked: true }],
  };
  const put = await handleApiRequest(
    req("/api/state", { method: "PUT", body: { state }, cookie }),
    env,
  );
  assert.equal(put.status, 200);
  assert.ok((await put.json()).updatedAt);

  const got = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.deepEqual((await got.json()).state, state);

  // 본문 자체가 상태인 형태도 받는다.
  const putBare = await handleApiRequest(
    req("/api/state", { method: "PUT", body: { profile: { cashManwon: 6000 } }, cookie }),
    env,
  );
  assert.equal(putBare.status, 200);
  const gotBare = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.deepEqual((await gotBare.json()).state, { profile: { cashManwon: 6000 } });

  // 객체가 아닌 state는 거부.
  for (const body of [{ state: null }, { state: [1, 2] }, { state: "x" }]) {
    const res = await handleApiRequest(
      req("/api/state", { method: "PUT", body, cookie }),
      env,
    );
    assert.equal(res.status, 400, JSON.stringify(body));
  }

  const logout = await handleApiRequest(
    req("/api/auth/logout", { method: "POST", cookie }),
    env,
  );
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  // 세션이 서버에서도 지워져 같은 쿠키가 더는 통하지 않는다.
  assert.equal((await handleApiRequest(req("/api/auth/me", { cookie }), env)).status, 401);
  // 로그아웃은 멱등하다.
  assert.equal(
    (await handleApiRequest(req("/api/auth/logout", { method: "POST", cookie }), env)).status,
    200,
  );
});

test("사용자별 상태 격리", async () => {
  const env = { DB: new FakeD1() };
  const cookieA = sessionCookie(await signup(env, "a@example.com"));
  const cookieB = sessionCookie(await signup(env, "b@example.com"));

  await handleApiRequest(
    req("/api/state", { method: "PUT", body: { state: { owner: "a" } }, cookie: cookieA }),
    env,
  );
  const bState = await handleApiRequest(req("/api/state", { cookie: cookieB }), env);
  assert.equal((await bState.json()).state, null);

  await handleApiRequest(
    req("/api/state", { method: "PUT", body: { state: { owner: "b" } }, cookie: cookieB }),
    env,
  );
  const aState = await handleApiRequest(req("/api/state", { cookie: cookieA }), env);
  assert.deepEqual((await aState.json()).state, { owner: "a" });
});

test("만료된 세션은 401이고 행이 정리된다", async () => {
  const db = new FakeD1();
  const env = { DB: db };
  const cookie = sessionCookie(await signup(env));
  for (const row of db.sessions.values()) row.expires_at = "2000-01-01T00:00:00.000Z";
  assert.equal((await handleApiRequest(req("/api/auth/me", { cookie }), env)).status, 401);
  assert.equal(db.sessions.size, 0);
});

test("교차 출처 상태 변경 요청은 403", async () => {
  const env = { DB: new FakeD1() };
  const crossOrigin = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "a@b.co", password: "12345678" },
      headers: { Origin: "https://evil.example.com" },
    }),
    env,
  );
  assert.equal(crossOrigin.status, 403);

  const crossSite = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "a@b.co", password: "12345678" },
      headers: { "Sec-Fetch-Site": "cross-site" },
    }),
    env,
  );
  assert.equal(crossSite.status, 403);

  // 같은 출처 Origin은 통과한다 (자격증명 오류로 401).
  const sameOrigin = await handleApiRequest(
    req("/api/auth/login", {
      method: "POST",
      body: { email: "a@b.co", password: "12345678" },
      headers: { Origin: BASE },
    }),
    env,
  );
  assert.equal(sameOrigin.status, 401);
});

test("없는 경로는 404, 틀린 메서드는 405 + Allow", async () => {
  const env = { DB: new FakeD1() };
  assert.equal((await handleApiRequest(req("/api/nope"), env)).status, 404);
  const wrong = await handleApiRequest(req("/api/auth/login"), env);
  assert.equal(wrong.status, 405);
  assert.match(wrong.headers.get("allow"), /POST/);
  // 후행 슬래시는 같은 경로로 본다.
  assert.equal((await handleApiRequest(req("/api/health/"), env)).status, 200);
});

test("state 본문 크기 제한 (512KB)", async () => {
  const env = { DB: new FakeD1() };
  const cookie = sessionCookie(await signup(env));
  const res = await handleApiRequest(
    req("/api/state", {
      method: "PUT",
      body: { state: { pad: "x".repeat(600 * 1024) } },
      cookie,
    }),
    env,
  );
  assert.equal(res.status, 413);
});
