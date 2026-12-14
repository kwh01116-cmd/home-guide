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
  // withVersion/withResetTable=false면 마이그레이션 0005 미적용 DB를 흉내 낸다.
  constructor({ withVersion = true, withResetTable = true } = {}) {
    this.withVersion = withVersion;
    this.withResetTable = withResetTable;
    this.users = new Map(); // id -> row
    this.sessions = new Map(); // token_hash -> row
    this.userState = new Map(); // user_id -> row
    this.tradeCache = new Map(); // cache_key -> row
    this.resetTokens = new Map(); // token_hash -> row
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
      let changes = 0;
      for (const [hash, row] of this.sessions) {
        // expires_at 조건이 없으면 사용자의 세션 전부 삭제 (재설정·계정삭제).
        const match =
          row.user_id === userId &&
          (!sql.includes("expires_at") || row.expires_at <= cutoff);
        if (match) {
          this.sessions.delete(hash);
          changes += 1;
        }
      }
      return { success: true, meta: { changes } };
    }

    // ── 마이그레이션 0005: version / 재설정 토큰 / 계정 삭제 ──
    if (!this.withVersion && sql.includes("version") && sql.includes("user_state")) {
      throw new Error("no such column: version");
    }
    if (!this.withResetTable && sql.includes("password_reset_tokens")) {
      throw new Error("no such table: password_reset_tokens");
    }

    if (sql.startsWith("select state_json, updated_at, version from user_state")) {
      const row = this.userState.get(args[0]);
      return row ? { ...row } : null;
    }

    if (sql.startsWith("insert into user_state") && sql.includes("do nothing")) {
      const [userId, stateJson, updatedAt] = args;
      if (this.userState.has(userId)) return { success: true, meta: { changes: 0 } };
      this.userState.set(userId, {
        user_id: userId,
        state_json: stateJson,
        updated_at: updatedAt,
        version: 1,
      });
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith("update user_state") && sql.includes("and version = ?")) {
      const [stateJson, updatedAt, userId, version] = args;
      const row = this.userState.get(userId);
      if (!row || row.version !== version) return { success: true, meta: { changes: 0 } };
      row.state_json = stateJson;
      row.updated_at = updatedAt;
      row.version += 1;
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith("update user_state") && sql.includes("and updated_at = ?")) {
      const [stateJson, updatedAt, userId, baseUpdatedAt] = args;
      const row = this.userState.get(userId);
      if (!row || row.updated_at !== baseUpdatedAt) {
        return { success: true, meta: { changes: 0 } };
      }
      row.state_json = stateJson;
      row.updated_at = updatedAt;
      if (sql.includes("version = version + 1")) row.version = (row.version ?? 1) + 1;
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith("select token_hash from password_reset_tokens")) {
      const [first] = [...this.resetTokens.values()];
      return first ? { token_hash: first.token_hash } : null;
    }

    if (sql.startsWith("insert into password_reset_tokens")) {
      const [tokenHash, userId, expiresAt, createdAt] = args;
      this.resetTokens.set(tokenHash, {
        token_hash: tokenHash,
        user_id: userId,
        expires_at: expiresAt,
        used_at: null,
        created_at: createdAt,
      });
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith("select token_hash, user_id, expires_at, used_at from password_reset_tokens")) {
      const row = this.resetTokens.get(args[0]);
      return row ? { ...row } : null;
    }

    if (sql.startsWith("update password_reset_tokens set used_at")) {
      const [usedAt, key] = args;
      let changes = 0;
      for (const row of this.resetTokens.values()) {
        const match = sql.includes("where user_id")
          ? row.user_id === key
          : row.token_hash === key;
        if (match && row.used_at === null) {
          row.used_at = usedAt;
          changes += 1;
        }
      }
      return { success: true, meta: { changes } };
    }

    if (sql.startsWith("update users set password_hash")) {
      const [passwordHash, salt, id] = args;
      const row = this.users.get(id);
      if (!row) return { success: true, meta: { changes: 0 } };
      row.password_hash = passwordHash;
      row.salt = salt;
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith("delete from password_reset_tokens where user_id")) {
      let changes = 0;
      for (const [hash, row] of this.resetTokens) {
        if (row.user_id === args[0]) {
          this.resetTokens.delete(hash);
          changes += 1;
        }
      }
      return { success: true, meta: { changes } };
    }

    if (sql.startsWith("delete from user_state where user_id")) {
      return { success: true, meta: { changes: this.userState.delete(args[0]) ? 1 : 0 } };
    }

    if (sql === "delete from sessions where user_id = ?") {
      let changes = 0;
      for (const [hash, row] of this.sessions) {
        if (row.user_id === args[0]) {
          this.sessions.delete(hash);
          changes += 1;
        }
      }
      return { success: true, meta: { changes } };
    }

    if (sql.startsWith("delete from users where id")) {
      return { success: true, meta: { changes: this.users.delete(args[0]) ? 1 : 0 } };
    }

    if (sql.startsWith("select state_json, updated_at from user_state")) {
      const row = this.userState.get(args[0]);
      return row ? { ...row } : null;
    }

    if (sql.startsWith("insert into user_state")) {
      const [userId, stateJson, updatedAt] = args;
      const prev = this.userState.get(userId);
      this.userState.set(userId, {
        user_id: userId,
        state_json: stateJson,
        updated_at: updatedAt,
        version: prev ? (prev.version ?? 1) + 1 : 1,
      });
      return { success: true, meta: { changes: 1 } };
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
  assert.deepEqual(await empty.json(), { ok: true, state: null, updatedAt: null, version: 0 });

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

// ── 동기화 버전 검사 / 재설정 / 계정 삭제 (2묶음) ──────────────────────────

async function putState(env, cookie, body) {
  return handleApiRequest(req("/api/state", { method: "PUT", body, cookie }), env);
}

test("버전 검사: baseVersion 맞으면 저장+증가, 낡으면 409이고 서버본 유지", async () => {
  const env = { DB: new FakeD1() };
  const cookie = sessionCookie(await signup(env));

  const first = await putState(env, cookie, { state: { n: 1 }, baseVersion: 0 });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).version, 1);

  // 같은 baseVersion으로 또 저장하면 동시편집으로 보고 거부한다.
  const stale = await putState(env, cookie, { state: { n: 2 }, baseVersion: 0 });
  assert.equal(stale.status, 409);
  const staleJson = await stale.json();
  assert.equal(staleJson.error.code, "STATE_CONFLICT");
  assert.equal(staleJson.error.details.serverVersion, 1);
  const afterStale = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.deepEqual((await afterStale.json()).state, { n: 1 });

  const second = await putState(env, cookie, { state: { n: 2 }, baseVersion: 1 });
  assert.equal(second.status, 200);
  assert.equal((await second.json()).version, 2);

  const got = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.equal(got.headers.get("etag"), '"state-v2"');
  assert.equal((await got.json()).version, 2);

  // If-Match 헤더로도 검사한다.
  const ifMatchStale = await handleApiRequest(
    req("/api/state", {
      method: "PUT",
      body: { state: { n: 3 } },
      cookie,
      headers: { "If-Match": '"state-v1"' },
    }),
    env,
  );
  assert.equal(ifMatchStale.status, 409);
});

test("baseVersion 없는 구버전 클라이언트도 저장된다 (버전은 증가)", async () => {
  const env = { DB: new FakeD1() };
  const cookie = sessionCookie(await signup(env));
  assert.equal((await putState(env, cookie, { state: { n: 1 } })).status, 200);
  const res = await putState(env, cookie, { state: { n: 2 } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).version, 2);
});

test("마이그레이션 0005 미적용: updated_at 조건부로 폴백, 기존 기능 유지", async () => {
  const env = { DB: new FakeD1({ withVersion: false, withResetTable: false }) };
  const cookie = sessionCookie(await signup(env));

  const first = await putState(env, cookie, { state: { n: 1 }, baseVersion: 0 });
  assert.equal(first.status, 200);
  const firstJson = await first.json();
  assert.equal(firstJson.version, null);
  assert.ok(firstJson.updatedAt);

  // 낡은 baseUpdatedAt은 409.
  const stale = await putState(env, cookie, {
    state: { n: 2 },
    baseUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  assert.equal(stale.status, 409);

  const ok = await putState(env, cookie, {
    state: { n: 2 },
    baseUpdatedAt: firstJson.updatedAt,
  });
  assert.equal(ok.status, 200);
  const got = await handleApiRequest(req("/api/state", { cookie }), env);
  assert.deepEqual((await got.json()).state, { n: 2 });

  // 재설정 테이블이 없으면 503이되 로그인·상태는 계속 동작한다.
  const reset = await handleApiRequest(
    req("/api/auth/password-reset/request", {
      method: "POST",
      body: { email: "kim@example.com" },
    }),
    env,
  );
  assert.equal(reset.status, 503);
  assert.equal((await reset.json()).error.code, "RESET_NOT_READY");
  assert.equal((await handleApiRequest(req("/api/auth/me", { cookie }), env)).status, 200);
});

test("비밀번호 재설정: 요청은 일반 응답+발송 미연동 명시, 토큰 원본 미노출", async () => {
  const db = new FakeD1();
  const env = { DB: db };
  await signup(env);

  const known = await handleApiRequest(
    req("/api/auth/password-reset/request", {
      method: "POST",
      body: { email: "kim@example.com" },
    }),
    env,
  );
  assert.equal(known.status, 200);
  const knownJson = await known.json();
  assert.equal(knownJson.emailDelivery, "not_configured");
  assert.ok(!("token" in knownJson));
  assert.equal(db.resetTokens.size, 1);
  const [tokenRow] = [...db.resetTokens.values()];
  assert.ok(tokenRow.token_hash.length >= 40);
  assert.equal(tokenRow.used_at, null);

  // 없는 계정도 같은 형태의 응답이고 토큰은 만들지 않는다.
  const unknown = await handleApiRequest(
    req("/api/auth/password-reset/request", {
      method: "POST",
      body: { email: "nobody@example.com" },
    }),
    env,
  );
  assert.equal(unknown.status, 200);
  assert.deepEqual(await unknown.json(), knownJson);
  assert.equal(db.resetTokens.size, 1);

  // 다시 요청하면 이전 토큰은 무효화된다.
  await handleApiRequest(
    req("/api/auth/password-reset/request", {
      method: "POST",
      body: { email: "kim@example.com" },
    }),
    env,
  );
  assert.equal(db.resetTokens.size, 2);
  assert.equal([...db.resetTokens.values()].filter((r) => r.used_at === null).length, 1);
});

async function sha256Base64Url(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Buffer.from(digest).toString("base64url");
}

test("비밀번호 재설정 확정: 비밀번호 교체, 세션 무효화, 토큰 재사용·만료 거부", async () => {
  const db = new FakeD1();
  const env = { DB: db };
  const cookie = sessionCookie(await signup(env));
  const [user] = [...db.users.values()];

  // 발송 연동 시 링크에 실릴 토큰을 직접 심어 confirm 경로를 검증한다.
  const token = "test-reset-token-value";
  db.resetTokens.set(await sha256Base64Url(token), {
    token_hash: await sha256Base64Url(token),
    user_id: user.id,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    used_at: null,
    created_at: new Date().toISOString(),
  });

  const wrong = await handleApiRequest(
    req("/api/auth/password-reset/confirm", {
      method: "POST",
      body: { token: "nope", password: "new-password-9" },
    }),
    env,
  );
  assert.equal(wrong.status, 400);

  const ok = await handleApiRequest(
    req("/api/auth/password-reset/confirm", {
      method: "POST",
      body: { token, password: "new-password-9" },
    }),
    env,
  );
  assert.equal(ok.status, 200);
  // 기존 세션은 끊기고, 옛 비밀번호는 안 통하고, 새 비밀번호는 통한다.
  assert.equal((await handleApiRequest(req("/api/auth/me", { cookie }), env)).status, 401);
  assert.equal(
    (
      await handleApiRequest(
        req("/api/auth/login", {
          method: "POST",
          body: { email: "kim@example.com", password: "correct-horse-9" },
        }),
        env,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await handleApiRequest(
        req("/api/auth/login", {
          method: "POST",
          body: { email: "kim@example.com", password: "new-password-9" },
        }),
        env,
      )
    ).status,
    200,
  );
  // 같은 토큰 재사용 불가.
  const reuse = await handleApiRequest(
    req("/api/auth/password-reset/confirm", {
      method: "POST",
      body: { token, password: "another-password-9" },
    }),
    env,
  );
  assert.equal(reuse.status, 400);

  // 만료 토큰 거부.
  const expiredToken = "expired-token-value";
  db.resetTokens.set(await sha256Base64Url(expiredToken), {
    token_hash: await sha256Base64Url(expiredToken),
    user_id: user.id,
    expires_at: "2000-01-01T00:00:00.000Z",
    used_at: null,
    created_at: new Date().toISOString(),
  });
  const expired = await handleApiRequest(
    req("/api/auth/password-reset/confirm", {
      method: "POST",
      body: { token: expiredToken, password: "another-password-9" },
    }),
    env,
  );
  assert.equal(expired.status, 400);
});

test("계정 삭제: 비밀번호 확인 후 계정·상태·세션 삭제, 교차 출처 403", async () => {
  const db = new FakeD1();
  const env = { DB: db };
  const cookie = sessionCookie(await signup(env));
  await putState(env, cookie, { state: { n: 1 }, baseVersion: 0 });

  const cross = await handleApiRequest(
    req("/api/auth/account", {
      method: "DELETE",
      body: { password: "correct-horse-9" },
      cookie,
      headers: { Origin: "https://evil.example.com" },
    }),
    env,
  );
  assert.equal(cross.status, 403);

  const wrong = await handleApiRequest(
    req("/api/auth/account", {
      method: "DELETE",
      body: { password: "wrong-password" },
      cookie,
    }),
    env,
  );
  assert.equal(wrong.status, 401);
  assert.equal(db.users.size, 1);

  const ok = await handleApiRequest(
    req("/api/auth/account", {
      method: "DELETE",
      body: { password: "correct-horse-9" },
      cookie,
    }),
    env,
  );
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal(db.users.size, 0);
  assert.equal(db.userState.size, 0);
  assert.equal(db.sessions.size, 0);
  assert.equal((await handleApiRequest(req("/api/auth/me", { cookie }), env)).status, 401);
  assert.equal(
    (
      await handleApiRequest(
        req("/api/auth/login", {
          method: "POST",
          body: { email: "kim@example.com", password: "correct-horse-9" },
        }),
        env,
      )
    ).status,
    401,
  );
});
