/**
 * home-guide API 코어 — Cloudflare Pages Functions + D1 + 자체 세션 인증.
 *
 * 진입점은 functions/api/[[path]].ts 이고, 실제 로직은 전부 여기 있다.
 * Pages 라우팅에서 제외되는 `_lib` 아래에 두어 tests/api.test.mjs 가
 * 가짜 D1로 이 파일을 직접 import 해 단위 테스트할 수 있게 했다.
 * (타입은 erasable 문법만 사용 — Node 22.18+/24 타입 스트리핑 호환)
 *
 * 보안 요약
 * - 비밀번호: PBKDF2-HMAC-SHA256, 반복 100,000회(Workers WebCrypto 상한),
 *   사용자별 랜덤 salt 16바이트. 저장 형식 `pbkdf2-sha256$<반복>$<해시 b64url>`,
 *   salt는 별도 컬럼. 평문은 저장·로그 어디에도 남기지 않는다.
 * - 세션: 랜덤 32바이트 토큰을 쿠키로만 주고, DB에는 SHA-256 해시만 저장한다.
 *   쿠키 HttpOnly + Secure + SameSite=Lax + Path=/, 30일.
 * - 로그인 실패는 이메일 존재 여부를 드러내지 않는 일반 메시지로 통일하고,
 *   없는 계정도 더미 해시 검증을 수행해 타이밍 차이를 줄인다.
 * - 상태 변경 요청(POST/PUT)은 Origin/Sec-Fetch-Site 교차 출처 검사를 한다.
 * - D1 바인딩이 없으면 저장된 척하지 않고 503을 반환한다.
 * - 상태 동기화는 버전(user_state.version, 마이그레이션 0005) 조건부
 *   업데이트로 동시편집 덮어쓰기를 막는다. 클라이언트가 baseVersion을
 *   보내면 서버 버전과 다를 때 409 STATE_CONFLICT를 반환한다.
 *   0005 미적용 DB에서는 updated_at 조건부 업데이트로 폴백해 기존
 *   기능이 깨지지 않는다. baseVersion 없는 구버전 클라이언트도 동작한다.
 * - 비밀번호 재설정 토큰은 해시만 저장한다. 이메일 발송 인프라는 아직
 *   없어 토큰을 응답으로 돌려주지 않는다(알려주면 계정 탈취 경로가 된다).
 *   발송이 연동되면 ?reset_token= 링크로 confirm API를 쓰면 된다.
 * - 실거래 조회(POST /api/trades)는 게스트 허용. 공공데이터포털 인증키는
 *   secret(MOLIT_SERVICE_KEY)으로만 받고, 응답·오류 어디에도 노출하지 않는다.
 *   키가 없으면 503 TRADE_KEY_NOT_SET으로 수동 입력을 안내한다.
 */

// ── D1 최소 인터페이스 (@cloudflare/workers-types 의존성 없이) ──────────────

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface Env {
  DB?: D1DatabaseLike;
  /** 공공데이터포털 일반 인증키 (secret). 없으면 실거래 자동 조회만 503. */
  MOLIT_SERVICE_KEY?: string;
}

// ── 상수 ────────────────────────────────────────────────────────────────────

const SESSION_COOKIE = "hg_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30일
const PBKDF2_ITERATIONS = 100_000; // Workers WebCrypto 상한이 100,000회다.
const SALT_BYTES = 16;
const TOKEN_BYTES = 32;
const AUTH_BODY_MAX_BYTES = 16 * 1024;
const STATE_BODY_MAX_BYTES = 512 * 1024;
const EMAIL_MAX_LENGTH = 254;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

// 없는 계정 로그인 시 타이밍을 맞추기 위한 더미 값 (실제 자격증명이 아니다).
const DUMMY_SALT_B64 = "AAAAAAAAAAAAAAAAAAAAAA"; // 16바이트 0
const DUMMY_HASH = `pbkdf2-sha256$${PBKDF2_ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`;

// ── 응답 헬퍼 ───────────────────────────────────────────────────────────────

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders: Record<string, string> = {},
  details?: Record<string, unknown>,
): Response {
  return jsonResponse(
    status,
    { ok: false, error: { code, message, ...(details ? { details } : {}) } },
    extraHeaders,
  );
}

const dbNotBound = (extraHeaders: Record<string, string> = {}): Response =>
  errorResponse(
    503,
    "DB_NOT_BOUND",
    "데이터베이스가 연결되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    extraHeaders,
  );

// ── 인코딩 / 암호 헬퍼 ──────────────────────────────────────────────────────

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<{ passwordHash: string; salt: string }> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await pbkdf2(password, saltBytes, PBKDF2_ITERATIONS);
  return {
    passwordHash: `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(derived)}`,
    salt: bytesToBase64Url(saltBytes),
  };
}

async function verifyPassword(
  password: string,
  storedHash: string,
  storedSalt: string,
): Promise<boolean> {
  const [scheme, iterationsText, hashText, ...extra] = storedHash.split("$");
  if (scheme !== "pbkdf2-sha256" || !iterationsText || !hashText || extra.length > 0) return false;
  const iterations = Number.parseInt(iterationsText, 10);
  // 저장값이 오염돼도 과도한 반복으로 CPU를 태우지 않게 상한을 둔다.
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1_000_000) return false;
  try {
    const expected = base64UrlToBytes(hashText);
    const derived = await pbkdf2(password, base64UrlToBytes(storedSalt), iterations);
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

// ── 쿠키 / 세션 ─────────────────────────────────────────────────────────────

function sessionCookieHeader(token: string): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ].join("; ");
}

function clearCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function readSessionToken(request: Request): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const value = rest.join("=").trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

interface SessionUser {
  id: string;
  email: string;
  createdAt: string;
}

async function createSession(db: D1DatabaseLike, userId: string): Promise<string> {
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
  const tokenHash = await sha256Base64Url(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  // 만료된 기존 세션을 기회적으로 정리한다.
  await db
    .prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?")
    .bind(userId, new Date().toISOString())
    .run();
  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(tokenHash, userId, expiresAt)
    .run();
  return token;
}

/** 유효한 세션이면 사용자, 아니면 null. 만료 세션은 행까지 지운다. */
async function getSessionUser(db: D1DatabaseLike, request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Base64Url(token);
  const row = await db
    .prepare(
      "SELECT s.user_id AS user_id, s.expires_at AS expires_at, " +
        "u.email AS email, u.created_at AS created_at " +
        "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
    )
    .bind(tokenHash)
    .first<{ user_id: string; expires_at: string; email: string; created_at: string }>();
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return { id: row.user_id, email: row.email, createdAt: row.created_at };
}

// ── 입력 검증 ───────────────────────────────────────────────────────────────

type BodyResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; response: Response };

async function readJsonObjectBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      response: errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type은 application/json이어야 합니다."),
    };
  }
  const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      ok: false,
      response: errorResponse(413, "PAYLOAD_TOO_LARGE", "요청 본문이 너무 큽니다."),
    };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return {
      ok: false,
      response: errorResponse(413, "PAYLOAD_TOO_LARGE", "요청 본문이 너무 큽니다."),
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "VALIDATION_ERROR", "JSON 형식이 올바르지 않습니다."),
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      response: errorResponse(400, "VALIDATION_ERROR", "요청 본문은 JSON 객체여야 합니다."),
    };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

/** 교차 출처 상태 변경 차단 (SameSite=Lax에 더한 방어). */
function isCrossOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite === "cross-site") return true;
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== new URL(request.url).host;
  } catch {
    return true;
  }
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX_LENGTH) return null;
  const [local, domain, ...rest] = email.split("@");
  if (rest.length > 0 || !local || !domain) return null;
  if (local.length > 64 || !domain.includes(".")) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function validatePassword(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return null;
  return value;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** D1 run() 결과의 meta.changes. 알 수 없으면 null. */
function runChanges(result: unknown): number | null {
  if (!isPlainObject(result)) return null;
  const meta = result.meta;
  if (!isPlainObject(meta)) return null;
  return typeof meta.changes === "number" ? meta.changes : null;
}

const isMissingTableOrColumn = (err: unknown): boolean =>
  err instanceof Error && /no such (table|column)/i.test(err.message);

// ── 핸들러 ──────────────────────────────────────────────────────────────────

async function handleHealth(env: Env): Promise<Response> {
  if (!env.DB) {
    return jsonResponse(503, {
      ok: false,
      service: "home-guide",
      db: "not_bound",
      error: { code: "DB_NOT_BOUND", message: "D1 바인딩(DB)이 없습니다." },
    });
  }
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
  } catch {
    return jsonResponse(503, {
      ok: false,
      service: "home-guide",
      db: "error",
      error: { code: "DB_ERROR", message: "데이터베이스 쿼리에 실패했습니다." },
    });
  }
  return jsonResponse(200, {
    ok: true,
    service: "home-guide",
    db: "bound",
    time: new Date().toISOString(),
  });
}

async function handleSignup(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const email = normalizeEmail(body.value.email);
  if (!email) {
    return errorResponse(400, "VALIDATION_ERROR", "이메일 형식이 올바르지 않습니다.");
  }
  const password = validatePassword(body.value.password);
  if (!password) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상 ${PASSWORD_MAX_LENGTH}자 이하여야 합니다.`,
    );
  }

  const userId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const { passwordHash, salt } = await hashPassword(password);
  try {
    await env.DB
      .prepare(
        "INSERT INTO users (id, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(userId, email, passwordHash, salt, createdAt)
      .run();
  } catch (err) {
    if (err instanceof Error && /unique/i.test(err.message)) {
      return errorResponse(409, "EMAIL_TAKEN", "이미 가입된 이메일입니다. 로그인해 주세요.");
    }
    throw err;
  }

  const token = await createSession(env.DB, userId);
  return jsonResponse(
    201,
    { ok: true, user: { id: userId, email, createdAt } },
    { "Set-Cookie": sessionCookieHeader(token) },
  );
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const email = normalizeEmail(body.value.email);
  const password = typeof body.value.password === "string" ? body.value.password : null;
  if (!email || password === null || password.length > PASSWORD_MAX_LENGTH) {
    return errorResponse(400, "VALIDATION_ERROR", "이메일과 비밀번호를 입력해 주세요.");
  }

  const row = await env.DB
    .prepare("SELECT id, email, password_hash, salt, created_at FROM users WHERE email = ?")
    .bind(email)
    .first<{
      id: string;
      email: string;
      password_hash: string;
      salt: string;
      created_at: string;
    }>();

  // 계정이 없어도 같은 비용의 검증을 수행한다 (존재 여부 타이밍 노출 방지).
  const verified = row
    ? await verifyPassword(password, row.password_hash, row.salt)
    : await verifyPassword(password, DUMMY_HASH, DUMMY_SALT_B64);

  if (!row || !verified) {
    return errorResponse(
      401,
      "INVALID_CREDENTIALS",
      "이메일 또는 비밀번호가 올바르지 않습니다.",
    );
  }

  const token = await createSession(env.DB, row.id);
  return jsonResponse(
    200,
    { ok: true, user: { id: row.id, email: row.email, createdAt: row.created_at } },
    { "Set-Cookie": sessionCookieHeader(token) },
  );
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  const clear = { "Set-Cookie": clearCookieHeader() };
  if (!env.DB) return dbNotBound(clear); // 쿠키는 지우되, DB 미연결은 정직하게 알린다.
  const token = readSessionToken(request);
  if (token) {
    const tokenHash = await sha256Base64Url(token);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  return jsonResponse(200, { ok: true }, clear);
}

async function handleMe(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const user = await getSessionUser(env.DB, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  return jsonResponse(200, { ok: true, user });
}

interface StateRow {
  state_json: string;
  updated_at: string;
  /** 마이그레이션 0005 적용 시에만 있다. 없으면 null. */
  version: number | null;
}

/** user_state 행 조회. version 컬럼이 없으면(0005 미적용) 레거시 쿼리로 폴백. */
async function readStateRow(db: D1DatabaseLike, userId: string): Promise<StateRow | null> {
  try {
    const row = await db
      .prepare("SELECT state_json, updated_at, version FROM user_state WHERE user_id = ?")
      .bind(userId)
      .first<{ state_json: string; updated_at: string; version: number }>();
    return row ? { ...row, version: typeof row.version === "number" ? row.version : null } : null;
  } catch (err) {
    if (!isMissingTableOrColumn(err)) throw err;
    const row = await db
      .prepare("SELECT state_json, updated_at FROM user_state WHERE user_id = ?")
      .bind(userId)
      .first<{ state_json: string; updated_at: string }>();
    return row ? { ...row, version: null } : null;
  }
}

async function handleGetState(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const user = await getSessionUser(env.DB, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  const row = await readStateRow(env.DB, user.id);
  if (!row) {
    return jsonResponse(200, { ok: true, state: null, updatedAt: null, version: 0 });
  }
  let state: unknown;
  try {
    state = JSON.parse(row.state_json);
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "저장된 상태를 읽지 못했습니다.");
  }
  const headers: Record<string, string> = row.version !== null
    ? { ETag: `"state-v${row.version}"` }
    : {};
  return jsonResponse(
    200,
    { ok: true, state, updatedAt: row.updated_at, version: row.version },
    headers,
  );
}

function stateConflict(row: StateRow | null): Response {
  return errorResponse(
    409,
    "STATE_CONFLICT",
    "다른 기기에서 먼저 저장됐어요. 서버 데이터를 확인한 뒤 다시 선택해 주세요.",
    {},
    { serverVersion: row?.version ?? null, serverUpdatedAt: row?.updated_at ?? null },
  );
}

async function handlePutState(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const db = env.DB;
  const user = await getSessionUser(db, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  const body = await readJsonObjectBody(request, STATE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  // 권장 형태는 { state: { ... }, baseVersion?, baseUpdatedAt? }.
  // 본문 자체가 상태 객체인 구형태도 받는다(버전 검사 없이 저장).
  const wrapped =
    "state" in body.value &&
    Object.keys(body.value).every((k) =>
      ["state", "baseVersion", "baseUpdatedAt"].includes(k),
    );
  const state = wrapped ? body.value.state : body.value;
  if (!isPlainObject(state)) {
    return errorResponse(400, "VALIDATION_ERROR", "state는 JSON 객체여야 합니다.");
  }
  const baseVersion =
    wrapped && typeof body.value.baseVersion === "number" &&
    Number.isInteger(body.value.baseVersion) && body.value.baseVersion >= 0
      ? body.value.baseVersion
      : null;
  const baseUpdatedAt =
    wrapped && typeof body.value.baseUpdatedAt === "string"
      ? body.value.baseUpdatedAt
      : null;
  // If-Match: "state-v3" 형태도 baseVersion으로 받는다.
  const ifMatch = request.headers.get("If-Match");
  const ifMatchVersion = ifMatch?.match(/state-v(\d+)/)?.[1];
  const expectedVersion =
    baseVersion ?? (ifMatchVersion ? Number.parseInt(ifMatchVersion, 10) : null);

  const updatedAt = new Date().toISOString();
  const stateJson = JSON.stringify(state);
  const current = await readStateRow(db, user.id);

  if (expectedVersion === null && baseUpdatedAt === null) {
    // 구버전 클라이언트: 기존처럼 무조건 저장하되 버전은 올린다.
    try {
      await db
        .prepare(
          "INSERT INTO user_state (user_id, state_json, updated_at, version) VALUES (?, ?, ?, 1) " +
            "ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, " +
            "updated_at = excluded.updated_at, version = user_state.version + 1",
        )
        .bind(user.id, stateJson, updatedAt)
        .run();
    } catch (err) {
      if (!isMissingTableOrColumn(err)) throw err;
      await db
        .prepare(
          "INSERT INTO user_state (user_id, state_json, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, " +
            "updated_at = excluded.updated_at",
        )
        .bind(user.id, stateJson, updatedAt)
        .run();
    }
    const after = await readStateRow(db, user.id);
    return jsonResponse(200, { ok: true, updatedAt, version: after?.version ?? null });
  }

  // 버전 검사 경로: 다른 기기가 먼저 저장했으면 덮지 않고 409.
  if (!current) {
    if ((expectedVersion !== null && expectedVersion !== 0) || baseUpdatedAt !== null) {
      return stateConflict(null);
    }
    // 최초 저장. 동시 최초 저장이 끼어들면 DO NOTHING으로 막고 409.
    let changes: number | null;
    try {
      changes = runChanges(
        await db
          .prepare(
            "INSERT INTO user_state (user_id, state_json, updated_at, version) VALUES (?, ?, ?, 1) " +
              "ON CONFLICT(user_id) DO NOTHING",
          )
          .bind(user.id, stateJson, updatedAt)
          .run(),
      );
    } catch (err) {
      if (!isMissingTableOrColumn(err)) throw err;
      changes = runChanges(
        await db
          .prepare(
            "INSERT INTO user_state (user_id, state_json, updated_at) VALUES (?, ?, ?) " +
              "ON CONFLICT(user_id) DO NOTHING",
          )
          .bind(user.id, stateJson, updatedAt)
          .run(),
      );
    }
    if (changes === 0) return stateConflict(await readStateRow(db, user.id));
    const after = await readStateRow(db, user.id);
    return jsonResponse(200, { ok: true, updatedAt, version: after?.version ?? null });
  }

  if (current.version !== null && expectedVersion !== null) {
    const changes = runChanges(
      await db
        .prepare(
          "UPDATE user_state SET state_json = ?, updated_at = ?, version = version + 1 " +
            "WHERE user_id = ? AND version = ?",
        )
        .bind(stateJson, updatedAt, user.id, expectedVersion)
        .run(),
    );
    if (changes === 0) return stateConflict(await readStateRow(db, user.id));
    return jsonResponse(200, { ok: true, updatedAt, version: expectedVersion + 1 });
  }

  // version 컬럼이 없거나 클라이언트가 updated_at만 아는 경우.
  if (baseUpdatedAt === null || baseUpdatedAt !== current.updated_at) {
    return stateConflict(current);
  }
  try {
    const changes = runChanges(
      await db
        .prepare(
          "UPDATE user_state SET state_json = ?, updated_at = ?, version = version + 1 " +
            "WHERE user_id = ? AND updated_at = ?",
        )
        .bind(stateJson, updatedAt, user.id, baseUpdatedAt)
        .run(),
    );
    if (changes === 0) return stateConflict(await readStateRow(db, user.id));
  } catch (err) {
    if (!isMissingTableOrColumn(err)) throw err;
    const changes = runChanges(
      await db
        .prepare(
          "UPDATE user_state SET state_json = ?, updated_at = ? " +
            "WHERE user_id = ? AND updated_at = ?",
        )
        .bind(stateJson, updatedAt, user.id, baseUpdatedAt)
        .run(),
    );
    if (changes === 0) return stateConflict(await readStateRow(db, user.id));
  }
  const after = await readStateRow(db, user.id);
  return jsonResponse(200, { ok: true, updatedAt, version: after?.version ?? null });
}

// ── 비밀번호 재설정 / 계정 삭제 ─────────────────────────────────────────────
// 이메일 발송 인프라는 아직 없다. 재설정 요청은 토큰을 만들어 해시만
// 저장하고, 토큰 원본은 응답에 절대 넣지 않는다. 발송이 연동되면
// ?reset_token=<원본> 링크를 보내 confirm API로 완료하면 된다.

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1시간

const resetNotReady = (): Response =>
  errorResponse(
    503,
    "RESET_NOT_READY",
    "비밀번호 재설정을 아직 쓸 수 없어요. 로그인 상태라면 계정 삭제 후 다시 가입할 수 있어요.",
  );

/** 재설정 테이블이 있는지 확인. 없으면(0005 미적용) false. */
async function resetTableReady(db: D1DatabaseLike): Promise<boolean> {
  try {
    await db.prepare("SELECT token_hash FROM password_reset_tokens LIMIT 1").first();
    return true;
  } catch (err) {
    if (isMissingTableOrColumn(err)) return false;
    throw err;
  }
}

async function handlePasswordResetRequest(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  const email = normalizeEmail(body.value.email);
  if (!email) {
    return errorResponse(400, "VALIDATION_ERROR", "이메일 형식이 올바르지 않습니다.");
  }
  if (!(await resetTableReady(env.DB))) return resetNotReady();

  const row = await env.DB
    .prepare("SELECT id, email, password_hash, salt, created_at FROM users WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (row) {
    const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
    const tokenHash = await sha256Base64Url(token);
    const now = new Date();
    // 이전 미사용 토큰은 무효화한다.
    await env.DB
      .prepare(
        "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
      )
      .bind(now.toISOString(), row.id)
      .run();
    await env.DB
      .prepare(
        "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, used_at, created_at) " +
          "VALUES (?, ?, ?, NULL, ?)",
      )
      .bind(
        tokenHash,
        row.id,
        new Date(now.getTime() + RESET_TOKEN_TTL_MS).toISOString(),
        now.toISOString(),
      )
      .run();
    // TODO(발송 연동): 여기서 token을 담은 링크를 이메일로 보내야 한다.
    // 연동 전까지 토큰 원본은 어디에도 남기지 않는다.
  }
  // 계정 존재 여부와 무관하게 같은 응답. 발송 미연동은 솔직히 알린다.
  return jsonResponse(200, {
    ok: true,
    emailDelivery: "not_configured",
    message:
      "이메일 발송이 아직 연동되지 않아 재설정 링크를 보낼 수 없어요. " +
      "가입한 이메일이면 재설정 준비는 됐지만, 발송 연동 전까지는 링크가 도착하지 않아요.",
  });
}

async function handlePasswordResetConfirm(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  const token = typeof body.value.token === "string" ? body.value.token.trim() : "";
  const password = validatePassword(body.value.password);
  if (!token || token.length > 200) {
    return errorResponse(400, "VALIDATION_ERROR", "재설정 링크가 올바르지 않아요.");
  }
  if (!password) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상 ${PASSWORD_MAX_LENGTH}자 이하여야 합니다.`,
    );
  }
  if (!(await resetTableReady(env.DB))) return resetNotReady();

  const tokenHash = await sha256Base64Url(token);
  const row = await env.DB
    .prepare(
      "SELECT token_hash, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?",
    )
    .bind(tokenHash)
    .first<{ token_hash: string; user_id: string; expires_at: string; used_at: string | null }>();
  const invalid = () =>
    errorResponse(
      400,
      "RESET_TOKEN_INVALID",
      "재설정 링크가 만료됐거나 이미 사용됐어요. 다시 요청해 주세요.",
    );
  if (!row || row.used_at !== null || Date.parse(row.expires_at) <= Date.now()) {
    return invalid();
  }
  // 토큰을 먼저 소모해 동시 사용을 막는다.
  const consumed = runChanges(
    await env.DB
      .prepare(
        "UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL",
      )
      .bind(new Date().toISOString(), tokenHash)
      .run(),
  );
  if (consumed === 0) return invalid();

  const { passwordHash, salt } = await hashPassword(password);
  await env.DB
    .prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?")
    .bind(passwordHash, salt, row.user_id)
    .run();
  // 기존 세션은 전부 끊는다.
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(row.user_id).run();
  return jsonResponse(200, { ok: true, message: "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요." });
}

async function handleDeleteAccount(request: Request, env: Env): Promise<Response> {
  const clear = { "Set-Cookie": clearCookieHeader() };
  if (!env.DB) return dbNotBound(clear);
  const user = await getSessionUser(env.DB, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.", clear);
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  const password = typeof body.value.password === "string" ? body.value.password : null;
  if (password === null || password.length > PASSWORD_MAX_LENGTH) {
    return errorResponse(400, "VALIDATION_ERROR", "비밀번호를 입력해 주세요.");
  }
  const row = await env.DB
    .prepare("SELECT id, email, password_hash, salt, created_at FROM users WHERE email = ?")
    .bind(user.email)
    .first<{ id: string; password_hash: string; salt: string }>();
  if (!row || !(await verifyPassword(password, row.password_hash, row.salt))) {
    return errorResponse(401, "INVALID_CREDENTIALS", "비밀번호가 올바르지 않습니다.");
  }
  // FK CASCADE에 기대지 않고 명시적으로 지운다. 재설정 테이블이 없으면 건너뛴다.
  try {
    await env.DB
      .prepare("DELETE FROM password_reset_tokens WHERE user_id = ?")
      .bind(user.id)
      .run();
  } catch (err) {
    if (!isMissingTableOrColumn(err)) throw err;
  }
  await env.DB.prepare("DELETE FROM user_state WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id).run();
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();
  return jsonResponse(200, { ok: true }, clear);
}

// ── 실거래 자동 조회 (국토교통부 아파트 매매 실거래가 상세 자료) ─────────────
// 공공데이터포털 https://www.data.go.kr/data/15126468/openapi.do
// 키는 무료·자동승인·일 10,000건. 결과는 D1 trade_cache에 24시간 캐시한다.
// 캐시 테이블이 아직 없으면(마이그레이션 미적용) 조용히 캐시 없이 동작한다.

const MOLIT_ENDPOINT =
  "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
const MOLIT_SOURCE = "국토교통부 아파트 매매 실거래가 상세 자료 (공공데이터포털)";
const TRADE_BODY_MAX_BYTES = 16 * 1024;
const TRADE_DEFAULT_MONTHS = 12;
const TRADE_MAX_MONTHS = 24;
const TRADE_ROWS_PER_PAGE = 1000;
const TRADE_MAX_PAGES_PER_MONTH = 5; // 한 달 5,000건까지만 따라간다.
const TRADE_MAX_RESULTS = 30;
const TRADE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TRADE_FETCH_TIMEOUT_MS = 8_000;

/** 서울 25개 구 → 시군구 코드(LAWD_CD, 법정동 코드 앞 5자리). */
export const SEOUL_LAWD_CODES: Record<string, string> = {
  종로구: "11110",
  중구: "11140",
  용산구: "11170",
  성동구: "11200",
  광진구: "11215",
  동대문구: "11230",
  중랑구: "11260",
  성북구: "11290",
  강북구: "11305",
  도봉구: "11320",
  노원구: "11350",
  은평구: "11380",
  서대문구: "11410",
  마포구: "11440",
  양천구: "11470",
  강서구: "11500",
  구로구: "11530",
  금천구: "11545",
  영등포구: "11560",
  동작구: "11590",
  관악구: "11620",
  서초구: "11650",
  강남구: "11680",
  송파구: "11710",
  강동구: "11740",
};

/**
 * district("관악구"·"관악"·"11620")나 address("관악구 봉천동 …")에서
 * 서울 구를 찾아 LAWD_CD를 돌려준다. 못 찾으면 null.
 */
export function resolveLawdCd(
  district?: unknown,
  address?: unknown,
): { lawdCd: string; district: string } | null {
  const byCode = new Map(
    Object.entries(SEOUL_LAWD_CODES).map(([name, code]) => [code, name]),
  );
  // 긴 이름부터 봐야 "동대문구" 같은 주소에서 짧은 이름이 먼저 걸리지 않는다.
  const namesLongFirst = Object.keys(SEOUL_LAWD_CODES).sort(
    (a, b) => b.length - a.length,
  );
  for (const raw of [district, address]) {
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (!text) continue;
    const codeMatch = text.match(/\b(11\d{3})\b/);
    if (codeMatch && byCode.has(codeMatch[1] ?? "")) {
      const code = codeMatch[1] as string;
      return { lawdCd: code, district: byCode.get(code) as string };
    }
    for (const name of namesLongFirst) {
      if (text.includes(name)) {
        return { lawdCd: SEOUL_LAWD_CODES[name] as string, district: name };
      }
    }
    // "관악"처럼 구를 뗀 형태 (district 칸에 단독으로 온 경우만).
    const bare = `${text.replace(/\s+/g, "")}구`;
    if (SEOUL_LAWD_CODES[bare]) {
      return { lawdCd: SEOUL_LAWD_CODES[bare], district: bare };
    }
  }
  return null;
}

/**
 * 단지명 정규화: 괄호 안 표기·공백·구분자를 지우고 "아파트" 접미사를 뗀다.
 * 예) "코스코 수 아파트" → "코스코수", "남현동 센텀아파트(연립)" → "남현동센텀"
 */
export function normalizeAptName(name: string): string {
  let normalized = name
    .replace(/\([^)]*\)/g, "")
    .replace(/[\s·\-_.,/]/g, "")
    .toLowerCase();
  while (normalized.endsWith("아파트")) {
    normalized = normalized.slice(0, -"아파트".length);
  }
  return normalized;
}

export interface MolitTrade {
  date: string; // YYYY-MM-DD
  floor: number | null;
  priceMan: number; // 만원
  areaSqm: number; // 전용면적 ㎡, 없으면 0
  aptNm: string;
  dong: string; // 법정동명
  buildYear: number | null;
  jibun: string; // 지번 (예: "123-4"). 응답에 없으면 ""
}

export interface MolitXmlResult {
  trades: MolitTrade[];
  totalCount: number | null;
  /** header/resultCode. "000" 정상, "003" 자료 없음(구형 "00"/"03"도 있음). 없으면 null. */
  resultCode: string | null;
  /** header/resultMsg. 없으면 null. */
  resultMsg: string | null;
  /** 키 오류 등 cmmMsgHeader/returnReasonCode. 없으면 null. */
  errorCode: string | null;
  /** cmmMsgHeader/errMsg 또는 returnAuthMsg. 없으면 null. */
  errorMsg: string | null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .trim();
}

function xmlField(itemXml: string, tag: string): string {
  const match = itemXml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXmlEntities(match[1] ?? "") : "";
}

function parseIntOrNull(text: string): number | null {
  const value = Number.parseInt(text.replace(/[,\s]/g, ""), 10);
  return Number.isFinite(value) ? value : null;
}

/**
 * 실거래 XML 응답을 파싱한다 (정규식 기반, CDATA 처리).
 * 해제 거래(cdealType=O)와 날짜·금액·단지명이 없는 행은 제외한다.
 * 단지명 매칭은 하지 않는다 — matchTradesByName이 따로 맡는다.
 */
export function parseMolitTradesXml(xml: string): MolitXmlResult {
  const resultCode = xmlField(xml, "resultCode") || null;
  const resultMsg = xmlField(xml, "resultMsg") || null;
  const errorCode = xmlField(xml, "returnReasonCode") || null;
  const errorMsg =
    xmlField(xml, "errMsg") || xmlField(xml, "returnAuthMsg") || null;
  const totalCount = parseIntOrNull(xmlField(xml, "totalCount"));
  const trades: MolitTrade[] = [];
  for (const itemMatch of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = itemMatch[1] ?? "";
    if (xmlField(item, "cdealType") === "O") continue; // 해제된 거래 제외
    const year = parseIntOrNull(xmlField(item, "dealYear"));
    const month = parseIntOrNull(xmlField(item, "dealMonth"));
    const day = parseIntOrNull(xmlField(item, "dealDay"));
    const priceMan = parseIntOrNull(xmlField(item, "dealAmount")); // 만원, 콤마 포함
    const aptNm = xmlField(item, "aptNm");
    if (!year || !month || !day || !priceMan || priceMan <= 0 || !aptNm) continue;
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const area = Number.parseFloat(xmlField(item, "excluUseAr"));
    trades.push({
      date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      floor: parseIntOrNull(xmlField(item, "floor")),
      priceMan,
      areaSqm: Number.isFinite(area) && area > 0 ? area : 0,
      aptNm,
      dong: xmlField(item, "umdNm"),
      buildYear: parseIntOrNull(xmlField(item, "buildYear")),
      jibun: xmlField(item, "jibun"),
    });
  }
  return { trades, totalCount, resultCode, resultMsg, errorCode, errorMsg };
}

export interface TradeMatchInfo {
  kind: "exact" | "partial" | "none";
  queryName: string;
  matchedNames: string[];
  requestedDong: string;
  tradeDongs: string[];
  dongStatus: "match" | "mismatch" | "unknown";
}

/** 주소에서 법정동(…동)을 읽는다. 건물 동(101동)·동향은 제외. */
export function dongFromAddress(address: unknown): string {
  if (typeof address !== "string") return "";
  const found = [...address.matchAll(/([가-힣]{1,6}동)(?=[\s,·]|$)/g)]
    .map((m) => m[1] as string)
    .find((d) => !/^(동향|공동|이동|자동)$/.test(d));
  return found ?? "";
}

/**
 * 단지명으로 거래를 고르고 매칭 상태를 함께 돌려준다.
 * 정확매칭이 있으면 그 거래만, 없으면 부분일치(kind=partial로 명시).
 * 법정동이 주어지면 같은 동 거래를 우선하고, 같은 동이 없으면
 * 다른 동 거래를 주되 dongStatus=mismatch로 표시한다(숨기지 않는다).
 */
export function matchTradesDetailed(
  trades: MolitTrade[],
  queryName: string,
  limit: number = TRADE_MAX_RESULTS,
  requestedDong = "",
): { trades: MolitTrade[]; match: TradeMatchInfo } {
  const query = normalizeAptName(queryName);
  const empty: TradeMatchInfo = {
    kind: "none",
    queryName,
    matchedNames: [],
    requestedDong,
    tradeDongs: [],
    dongStatus: "unknown",
  };
  if (!query) return { trades: [], match: empty };
  const exact = trades.filter((t) => normalizeAptName(t.aptNm) === query);
  const kind: TradeMatchInfo["kind"] = exact.length > 0 ? "exact" : "partial";
  let matched =
    exact.length > 0
      ? exact
      : trades.filter((t) => {
          const apt = normalizeAptName(t.aptNm);
          return apt.length >= 2 && (apt.includes(query) || query.includes(apt));
        });
  let dongStatus: TradeMatchInfo["dongStatus"] = "unknown";
  if (requestedDong && matched.length > 0) {
    const sameDong = matched.filter((t) => t.dong === requestedDong);
    if (sameDong.length > 0) {
      matched = sameDong;
      dongStatus = "match";
    } else {
      dongStatus = "mismatch";
    }
  }
  const seen = new Set<string>();
  const deduped = matched.filter((t) => {
    const key = [t.date, t.floor ?? "", t.priceMan, t.areaSqm, t.aptNm, t.dong].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const result = deduped
    .sort((a, b) => b.date.localeCompare(a.date) || b.priceMan - a.priceMan)
    .slice(0, limit);
  return {
    trades: result,
    match: {
      kind: result.length > 0 ? kind : "none",
      queryName,
      matchedNames: [...new Set(result.map((t) => t.aptNm))],
      requestedDong,
      tradeDongs: [...new Set(result.map((t) => t.dong).filter(Boolean))],
      dongStatus: result.length > 0 ? dongStatus : "unknown",
    },
  };
}

/** 기존 호출 호환용 래퍼. */
export function matchTradesByName(
  trades: MolitTrade[],
  queryName: string,
  limit: number = TRADE_MAX_RESULTS,
): MolitTrade[] {
  return matchTradesDetailed(trades, queryName, limit).trades;
}

/** 최근 months개월의 DEAL_YMD(YYYYMM) 목록, 이번 달부터 거꾸로. 한국 시간 기준. */
export function recentDealYmds(months: number, now: Date = new Date()): string[] {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const result: string[] = [];
  for (let i = 0; i < months; i += 1) {
    const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - i, 1));
    result.push(
      `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
    );
  }
  return result;
}

/**
 * 공공데이터포털 인증키는 Encoding/Decoding 두 형태로 발급된다.
 * Encoding 형태(%2B 등)를 그대로 쿼리에 넣으면 이중 인코딩되므로 한 번 푼다.
 */
function normalizeServiceKey(key: string): string {
  // 복사 과정에서 붙은 따옴표·줄바꿈·공백은 키의 일부가 아니다.
  const cleaned = key.trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "");
  if (!/%[0-9A-Fa-f]{2}/.test(cleaned)) return cleaned;
  try {
    return decodeURIComponent(cleaned);
  } catch {
    return cleaned;
  }
}

/**
 * 업스트림 실패 진단. 공공데이터 응답 코드/메시지는 보여주되,
 * 인증키와 키가 든 URL은 어떤 필드에도 넣지 않는다.
 */
export interface TradeUpstreamDiagnostic {
  stage: "network" | "timeout" | "http" | "auth" | "result" | "parse";
  httpStatus: number | null;
  contentType: string | null;
  resultCode: string | null;
  resultMsg: string | null;
  returnReasonCode: string | null;
  errMsg: string | null;
  rootTag: string | null;
  bodyLength: number | null;
  lawdCd: string;
  dealYmd: string;
  pageNo: number;
}

class TradeUpstreamError extends Error {
  diagnostic: TradeUpstreamDiagnostic;
  constructor(diagnostic: TradeUpstreamDiagnostic) {
    super(`trade upstream ${diagnostic.stage} failed`);
    this.name = "TradeUpstreamError";
    this.diagnostic = diagnostic;
  }
}

function sanitizeUpstreamText(
  value: string | null,
  serviceKey: string,
): string | null {
  if (!value) return null;
  let text = value;
  // 혹시 업스트림 메시지에 키가 되돌아와도 원본·인코딩 형태 모두 지운다.
  for (const variant of [serviceKey, encodeURIComponent(serviceKey)]) {
    if (variant) text = text.split(variant).join("[redacted]");
  }
  text = text
    .replace(/[<>\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return text || null;
}

function upstreamDiagnostic(
  base: Pick<TradeUpstreamDiagnostic, "lawdCd" | "dealYmd" | "pageNo">,
  partial: Partial<TradeUpstreamDiagnostic>,
  serviceKey: string,
): TradeUpstreamDiagnostic {
  return {
    stage: partial.stage ?? "result",
    httpStatus: partial.httpStatus ?? null,
    contentType: sanitizeUpstreamText(partial.contentType ?? null, serviceKey),
    resultCode: sanitizeUpstreamText(partial.resultCode ?? null, serviceKey),
    resultMsg: sanitizeUpstreamText(partial.resultMsg ?? null, serviceKey),
    returnReasonCode: sanitizeUpstreamText(
      partial.returnReasonCode ?? null,
      serviceKey,
    ),
    errMsg: sanitizeUpstreamText(partial.errMsg ?? null, serviceKey),
    rootTag: sanitizeUpstreamText(partial.rootTag ?? null, serviceKey),
    bodyLength: partial.bodyLength ?? null,
    ...base,
  };
}

async function fetchMolitPageOnce(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
  pageNo: number,
): Promise<MolitXmlResult> {
  const base = { lawdCd, dealYmd, pageNo };
  const url = new URL(MOLIT_ENDPOINT);
  // normalizeServiceKey가 Encoding 키를 Decoding 형태로 풀어 두므로,
  // URLSearchParams가 여기서 정확히 한 번만 인코딩한다.
  url.searchParams.set("serviceKey", serviceKey);
  url.searchParams.set("LAWD_CD", lawdCd);
  url.searchParams.set("DEAL_YMD", dealYmd);
  url.searchParams.set("pageNo", String(pageNo));
  url.searchParams.set("numOfRows", String(TRADE_ROWS_PER_PAGE));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRADE_FETCH_TIMEOUT_MS);
  let res: Response;
  let xml: string;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/xml" },
      signal: controller.signal,
    });
    xml = await res.text();
  } catch (err) {
    // 오류 메시지에 URL(인증키 포함)을 절대 싣지 않는다. 종류만 남긴다.
    const timedOut =
      err instanceof Error &&
      (err.name === "AbortError" || err.name === "TimeoutError");
    throw new TradeUpstreamError(
      upstreamDiagnostic(
        base,
        { stage: timedOut ? "timeout" : "network" },
        serviceKey,
      ),
    );
  } finally {
    clearTimeout(timer);
  }

  const parsed = parseMolitTradesXml(xml);
  const rootTag = xml.match(/<([A-Za-z][\w:.-]*)(?:\s|>)/)?.[1] ?? null;
  const diagnostic = (stage: TradeUpstreamDiagnostic["stage"]) =>
    upstreamDiagnostic(
      base,
      {
        stage,
        httpStatus: res.status,
        contentType: res.headers.get("content-type"),
        resultCode: parsed.resultCode,
        resultMsg: parsed.resultMsg,
        returnReasonCode: parsed.errorCode,
        errMsg: parsed.errorMsg,
        rootTag,
        bodyLength: xml.length,
      },
      serviceKey,
    );

  if (!res.ok) throw new TradeUpstreamError(diagnostic("http"));
  if (parsed.errorCode && !/^0+$/.test(parsed.errorCode)) {
    throw new TradeUpstreamError(diagnostic("auth"));
  }
  // 현행 상세 자료 API는 성공을 "000"(OK), 자료 없음을 "003"으로 준다.
  // 구형 "00"/"03"도 함께 받는다.
  if (parsed.resultCode === "03" || parsed.resultCode === "003") {
    return {
      trades: [],
      totalCount: 0,
      resultCode: parsed.resultCode,
      resultMsg: parsed.resultMsg,
      errorCode: null,
      errorMsg: null,
    }; // 자료 없음
  }
  if (!parsed.resultCode || !/^0+$/.test(parsed.resultCode)) {
    throw new TradeUpstreamError(
      diagnostic(parsed.resultCode ? "result" : "parse"),
    );
  }
  return parsed;
}

async function fetchMolitPage(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
  pageNo: number,
): Promise<MolitXmlResult> {
  try {
    return await fetchMolitPageOnce(serviceKey, lawdCd, dealYmd, pageNo);
  } catch (err) {
    if (!(err instanceof TradeUpstreamError)) throw err;
    const { stage, httpStatus } = err.diagnostic;
    const transient =
      stage === "network" ||
      (stage === "http" &&
        httpStatus !== null &&
        (httpStatus === 429 || httpStatus >= 500));
    if (!transient) throw err;
    // 일시적 네트워크·서버 오류만 한 번 재시도한다. 키 오류는 재시도해도 같다.
    await new Promise((resolve) => setTimeout(resolve, 250));
    return fetchMolitPageOnce(serviceKey, lawdCd, dealYmd, pageNo);
  }
}

async function fetchMolitMonth(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
): Promise<MolitTrade[]> {
  const first = await fetchMolitPage(serviceKey, lawdCd, dealYmd, 1);
  const total = first.totalCount ?? first.trades.length;
  const pageCount = Math.min(
    Math.ceil(total / TRADE_ROWS_PER_PAGE),
    TRADE_MAX_PAGES_PER_MONTH,
  );
  if (pageCount <= 1) return first.trades;
  const rest = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, i) =>
      fetchMolitPage(serviceKey, lawdCd, dealYmd, i + 2),
    ),
  );
  return [...first.trades, ...rest.flatMap((page) => page.trades)];
}

interface TradesPayload {
  ok: true;
  trades: MolitTrade[];
  match?: TradeMatchInfo;
  source: string;
  fetchedAt: string;
  lawdCd: string;
  months: number;
  /** 일부 월 조회가 실패해 부분 결과만 돌려줄 때만 붙는다. */
  warnings?: {
    failedMonths: number;
    diagnostic: TradeUpstreamDiagnostic;
  };
}

function isTradesPayload(value: unknown): value is TradesPayload {
  if (!isPlainObject(value)) return false;
  return (
    value.ok === true &&
    Array.isArray(value.trades) &&
    typeof value.fetchedAt === "string" &&
    typeof value.lawdCd === "string" &&
    typeof value.months === "number"
  );
}

/** 캐시 조회. 테이블이 없거나(마이그레이션 미적용) 깨졌으면 조용히 null. */
async function readPayloadCache<T extends { fetchedAt: string }>(
  env: Env,
  cacheKey: string,
  validate: (value: unknown) => value is T,
): Promise<T | null> {
  if (!env.DB) return null;
  try {
    const row = await env.DB
      .prepare("SELECT payload_json, fetched_at FROM trade_cache WHERE cache_key = ?")
      .bind(cacheKey)
      .first<{ payload_json: string; fetched_at: string }>();
    if (!row) return null;
    const fetchedAtMs = Date.parse(row.fetched_at);
    if (!Number.isFinite(fetchedAtMs)) return null;
    if (Date.now() - fetchedAtMs > TRADE_CACHE_TTL_MS) return null; // 24시간 지남
    const payload: unknown = JSON.parse(row.payload_json);
    return validate(payload) ? payload : null;
  } catch {
    return null;
  }
}

/** 캐시 저장. 실패해도 응답에는 영향이 없다. */
async function writePayloadCache(
  env: Env,
  cacheKey: string,
  payload: { fetchedAt: string },
): Promise<void> {
  if (!env.DB) return;
  try {
    await env.DB
      .prepare(
        "INSERT INTO trade_cache (cache_key, payload_json, fetched_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, " +
          "fetched_at = excluded.fetched_at",
      )
      .bind(cacheKey, JSON.stringify(payload), payload.fetchedAt)
      .run();
  } catch {
    // 테이블 없음 등 — 캐시 없이 동작하면 된다.
  }
}

function tradeUpstreamMessage(diagnostic: TradeUpstreamDiagnostic): string {
  // 응답 코드·원문 메시지는 사용자에게 내보내지 않는다(진단은 로그에만).
  if (diagnostic.returnReasonCode === "30" || diagnostic.stage === "auth") {
    return (
      "공공데이터 조회 권한이 아직 확인되지 않았어요. " +
      "방금 신청했다면 반영까지 시간이 걸릴 수 있어요. " +
      "잠시 후 다시 시도하거나 실거래를 직접 입력해 주세요."
    );
  }
  if (diagnostic.stage === "timeout" || diagnostic.stage === "network") {
    return "공공데이터 응답이 늦거나 연결이 끊겼어요. 잠시 후 다시 시도해 주세요.";
  }
  if (diagnostic.stage === "http") {
    return "공공데이터 서버가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.";
  }
  return "실거래 자료를 불러오지 못했어요. 잠시 후 다시 시도하거나 실거래를 직접 입력해 주세요.";
}

async function handleTrades(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const name = typeof body.value.name === "string" ? body.value.name.trim() : "";
  if (name.length < 2 || name.length > 80 || !normalizeAptName(name)) {
    return errorResponse(400, "VALIDATION_ERROR", "단지명을 입력해 주세요. 예: 무학아파트");
  }
  const monthsRaw = body.value.months;
  const months =
    monthsRaw === undefined
      ? TRADE_DEFAULT_MONTHS
      : typeof monthsRaw === "string"
        ? Number.parseInt(monthsRaw, 10)
        : monthsRaw;
  if (
    typeof months !== "number" ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > TRADE_MAX_MONTHS
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `조회 기간은 1~${TRADE_MAX_MONTHS}개월 사이여야 합니다.`,
    );
  }
  const resolved = resolveLawdCd(body.value.district, body.value.address);
  if (!resolved) {
    return errorResponse(
      400,
      "DISTRICT_NOT_FOUND",
      "서울 25개 구 중 하나를 주소나 구 이름으로 알려주세요. 예: 관악구 봉천동",
    );
  }

  const requestedDong =
    typeof body.value.dong === "string" && body.value.dong.trim()
      ? body.value.dong.trim()
      : dongFromAddress(body.value.address);
  const cacheKey = `${resolved.lawdCd}:${normalizeAptName(name)}:${months}:${requestedDong}`;
  const cached = await readPayloadCache(env, cacheKey, isTradesPayload);
  if (cached) return jsonResponse(200, cached);

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return errorResponse(
      503,
      "TRADE_KEY_NOT_SET",
      "실거래 자동 조회 키가 아직 등록되지 않았어요. 아래 칸에 실거래를 직접 입력해 주세요.",
    );
  }

  const normalizedKey = normalizeServiceKey(serviceKey);
  const dealYmds = recentDealYmds(months);
  const successes: MolitTrade[][] = [];
  const failures: TradeUpstreamDiagnostic[] = [];
  // 12개월을 한꺼번에 때리지 않게 4개씩 나눠 조회한다.
  for (let i = 0; i < dealYmds.length; i += 4) {
    const settled = await Promise.allSettled(
      dealYmds
        .slice(i, i + 4)
        .map((dealYmd) => fetchMolitMonth(normalizedKey, resolved.lawdCd, dealYmd)),
    );
    for (const result of settled) {
      if (result.status === "fulfilled") {
        successes.push(result.value);
      } else if (result.reason instanceof TradeUpstreamError) {
        failures.push(result.reason.diagnostic);
      } else {
        failures.push(
          upstreamDiagnostic(
            { lawdCd: resolved.lawdCd, dealYmd: dealYmds[i] ?? "", pageNo: 1 },
            { stage: "network" },
            normalizedKey,
          ),
        );
      }
    }
    // 키가 거부되면 나머지 월도 같은 결과라 더 부르지 않는다.
    if (failures.some((failure) => failure.stage === "auth")) break;
  }

  if (successes.length === 0) {
    const diagnostic = failures[0] as TradeUpstreamDiagnostic;
    // Cloudflare 로그에도 같은 진단만 남긴다. 키·URL은 없다.
    console.error("trade upstream failed", diagnostic);
    return errorResponse(
      502,
      "TRADE_UPSTREAM_ERROR",
      tradeUpstreamMessage(diagnostic),
      {},
      { diagnostic },
    );
  }

  const detailed = matchTradesDetailed(successes.flat(), name, TRADE_MAX_RESULTS, requestedDong);
  const payload: TradesPayload = {
    ok: true,
    trades: detailed.trades,
    match: detailed.match,
    source: MOLIT_SOURCE,
    fetchedAt: new Date().toISOString(),
    lawdCd: resolved.lawdCd,
    months,
    ...(failures.length > 0
      ? {
          warnings: {
            failedMonths: failures.length,
            diagnostic: failures[0] as TradeUpstreamDiagnostic,
          },
        }
      : {}),
  };
  if (failures.length > 0) {
    console.error("trade upstream partial failure", {
      failedMonths: failures.length,
      diagnostic: failures[0],
    });
    // 부분 결과는 캐시하지 않는다. 다음 조회에서 빠진 월을 다시 시도한다.
  } else {
    await writePayloadCache(env, cacheKey, payload);
  }
  return jsonResponse(200, payload);
}


// ── 실거래 기반 단지 후보 제안 ─────────────────────────────────────────────
// 플랫폼 매물을 수집하지 않는다. 공공데이터 실거래만 단지·면적형별로 묶어
// "최근 거래가 있는 단지"를 제안한다. 현재 매물·호가 존재는 보장하지 않는다.

export interface DiscoverSuggestion {
  name: string;
  district: string;
  dong: string;
  areaSqm: number;
  buildYear: number | null;
  tradeCount: number;
  latestDate: string;
  latestPriceMan: number;
  latestFloor: number | null;
  medianPriceMan: number;
  minPriceMan: number;
  maxPriceMan: number;
}

export function aggregateDiscoverTrades(
  rows: { district: string; trades: MolitTrade[] }[],
  budgetMan: number,
  limit = 20,
): DiscoverSuggestion[] {
  const groups = new Map<string, { district: string; trades: MolitTrade[] }>();
  for (const row of rows) {
    for (const trade of row.trades) {
      if (!trade.aptNm || trade.priceMan <= 0) continue;
      const areaKey = trade.areaSqm > 0 ? String(Math.round(trade.areaSqm)) : "0";
      const key = [row.district, trade.dong, normalizeAptName(trade.aptNm), areaKey].join("|");
      const group = groups.get(key) ?? { district: row.district, trades: [] };
      group.trades.push(trade);
      groups.set(key, group);
    }
  }
  const suggestions: DiscoverSuggestion[] = [];
  for (const group of groups.values()) {
    const trades = [...group.trades].sort(
      (a, b) => b.date.localeCompare(a.date) || b.priceMan - a.priceMan,
    );
    const latest = trades[0] as MolitTrade;
    const prices = trades.map((t) => t.priceMan).sort((a, b) => a - b);
    const mid = Math.floor(prices.length / 2);
    const median =
      prices.length % 2 === 1
        ? (prices[mid] as number)
        : Math.round(((prices[mid - 1] as number) + (prices[mid] as number)) / 2);
    if (budgetMan > 0 && median > budgetMan) continue;
    suggestions.push({
      name: latest.aptNm,
      district: group.district,
      dong: latest.dong,
      areaSqm: latest.areaSqm,
      buildYear: latest.buildYear,
      tradeCount: trades.length,
      latestDate: latest.date,
      latestPriceMan: latest.priceMan,
      latestFloor: latest.floor,
      medianPriceMan: median,
      minPriceMan: prices[0] as number,
      maxPriceMan: prices[prices.length - 1] as number,
    });
  }
  // 거래가 잦고 최근인 단지 먼저. 부족액 정렬은 클라이언트가 내 조건으로 다시 한다.
  return suggestions
    .sort(
      (a, b) =>
        b.tradeCount - a.tradeCount ||
        b.latestDate.localeCompare(a.latestDate) ||
        a.medianPriceMan - b.medianPriceMan,
    )
    .slice(0, limit);
}

interface DiscoverPayload {
  ok: true;
  suggestions: DiscoverSuggestion[];
  source: string;
  fetchedAt: string;
  districts: string[];
  budgetMan: number;
  months: number;
  note: string;
  warnings?: { failedMonths: number };
}

function isDiscoverPayload(value: unknown): value is DiscoverPayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    Array.isArray(value.suggestions) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value.districts)
  );
}

const DISCOVER_MAX_DISTRICTS = 3;
const DISCOVER_DEFAULT_MONTHS = 6;
const DISCOVER_MAX_MONTHS = 12;

async function handleDiscover(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const rawDistricts = Array.isArray(body.value.districts) ? body.value.districts : [];
  const resolved: { lawdCd: string; district: string }[] = [];
  for (const raw of rawDistricts) {
    const hit = resolveLawdCd(raw);
    if (hit && !resolved.some((r) => r.lawdCd === hit.lawdCd)) resolved.push(hit);
  }
  if (resolved.length === 0) {
    return errorResponse(
      400,
      "DISTRICT_NOT_FOUND",
      "검색 조건에서 서울 구를 하나 이상 골라 주세요. 예: 관악구",
    );
  }
  const districts = resolved.slice(0, DISCOVER_MAX_DISTRICTS);
  const budgetRaw = body.value.budgetMan;
  const budgetMan =
    typeof budgetRaw === "number" && Number.isFinite(budgetRaw)
      ? Math.max(0, Math.min(1_000_000, Math.round(budgetRaw)))
      : 0;
  const monthsRaw = body.value.months;
  const months =
    monthsRaw === undefined ? DISCOVER_DEFAULT_MONTHS : monthsRaw;
  if (
    typeof months !== "number" ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > DISCOVER_MAX_MONTHS
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `조회 기간은 1~${DISCOVER_MAX_MONTHS}개월 사이여야 합니다.`,
    );
  }

  const cacheKey = `discover:${districts.map((d) => d.lawdCd).join(",")}:${budgetMan}:${months}`;
  const cached = await readPayloadCache(env, cacheKey, isDiscoverPayload);
  if (cached) return jsonResponse(200, cached);

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return errorResponse(
      503,
      "TRADE_KEY_NOT_SET",
      "실거래 자동 조회 키가 아직 등록되지 않았어요. 검색어로 플랫폼에서 직접 찾아 붙여넣어 주세요.",
    );
  }
  const normalizedKey = normalizeServiceKey(serviceKey);
  const dealYmds = recentDealYmds(months);
  const rows: { district: string; trades: MolitTrade[] }[] = [];
  const failures: TradeUpstreamDiagnostic[] = [];
  for (const district of districts) {
    for (let i = 0; i < dealYmds.length; i += 4) {
      const settled = await Promise.allSettled(
        dealYmds
          .slice(i, i + 4)
          .map((dealYmd) => fetchMolitMonth(normalizedKey, district.lawdCd, dealYmd)),
      );
      for (const result of settled) {
        if (result.status === "fulfilled") {
          rows.push({ district: district.district, trades: result.value });
        } else if (result.reason instanceof TradeUpstreamError) {
          failures.push(result.reason.diagnostic);
        } else {
          failures.push(
            upstreamDiagnostic(
              { lawdCd: district.lawdCd, dealYmd: dealYmds[i] ?? "", pageNo: 1 },
              { stage: "network" },
              normalizedKey,
            ),
          );
        }
      }
      if (failures.some((f) => f.stage === "auth")) break;
    }
    if (failures.some((f) => f.stage === "auth")) break;
  }
  if (rows.length === 0) {
    const diagnostic = failures[0] as TradeUpstreamDiagnostic;
    console.error("discover upstream failed", diagnostic);
    return errorResponse(502, "TRADE_UPSTREAM_ERROR", tradeUpstreamMessage(diagnostic), {}, {
      diagnostic,
    });
  }
  const payload: DiscoverPayload = {
    ok: true,
    suggestions: aggregateDiscoverTrades(rows, budgetMan),
    source: MOLIT_SOURCE,
    fetchedAt: new Date().toISOString(),
    districts: districts.map((d) => d.district),
    budgetMan,
    months,
    note:
      "최근 실거래가 있는 단지 제안이에요. 지금 매물이 있다는 뜻은 아니에요. 호가는 플랫폼에서 확인해 붙여넣어 주세요." +
      (resolved.length > districts.length
        ? ` 지역이 많아 앞 ${DISCOVER_MAX_DISTRICTS}개 구만 조회했어요.`
        : ""),
    ...(failures.length > 0 ? { warnings: { failedMonths: failures.length } } : {}),
  };
  if (failures.length === 0) await writePayloadCache(env, cacheKey, payload);
  return jsonResponse(200, payload);
}

// ── 라우터 ──────────────────────────────────────────────────────────────────

type Handler = (request: Request, env: Env) => Promise<Response>;

const ROUTES: Record<string, Record<string, Handler>> = {
  "/api/health": { GET: (_request, env) => handleHealth(env) },
  "/api/auth/signup": { POST: handleSignup },
  "/api/auth/login": { POST: handleLogin },
  "/api/auth/logout": { POST: handleLogout },
  "/api/auth/me": { GET: handleMe },
  "/api/auth/password-reset/request": { POST: handlePasswordResetRequest },
  "/api/auth/password-reset/confirm": { POST: handlePasswordResetConfirm },
  "/api/auth/account": { DELETE: handleDeleteAccount },
  "/api/state": { GET: handleGetState, PUT: handlePutState },
  // 게스트 허용 (인증 없음). 교차 출처 차단은 라우터 공통 검사가 맡는다.
  "/api/trades": { POST: handleTrades },
  "/api/discover": { POST: handleDiscover },
};

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  try {
    const { pathname } = new URL(request.url);
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    const route = ROUTES[path];
    if (!route) {
      return errorResponse(404, "NOT_FOUND", "없는 경로입니다.");
    }
    const handler = route[request.method];
    if (!handler) {
      return errorResponse(405, "METHOD_NOT_ALLOWED", "허용되지 않은 메서드입니다.", {
        Allow: Object.keys(route).join(", "),
      });
    }
    if (
      (request.method === "POST" ||
        request.method === "PUT" ||
        request.method === "DELETE") &&
      isCrossOrigin(request)
    ) {
      return errorResponse(403, "FORBIDDEN", "교차 출처 요청은 허용되지 않습니다.");
    }
    return await handler(request, env);
  } catch {
    // 내부 오류 상세(SQL 등)는 클라이언트에 노출하지 않는다.
    return errorResponse(500, "INTERNAL_ERROR", "서버 오류가 발생했습니다.");
  }
}
