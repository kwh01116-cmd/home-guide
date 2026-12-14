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
): Response {
  return jsonResponse(status, { ok: false, error: { code, message } }, extraHeaders);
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

async function handleGetState(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const user = await getSessionUser(env.DB, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  const row = await env.DB
    .prepare("SELECT state_json, updated_at FROM user_state WHERE user_id = ?")
    .bind(user.id)
    .first<{ state_json: string; updated_at: string }>();
  if (!row) return jsonResponse(200, { ok: true, state: null, updatedAt: null });
  let state: unknown;
  try {
    state = JSON.parse(row.state_json);
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "저장된 상태를 읽지 못했습니다.");
  }
  return jsonResponse(200, { ok: true, state, updatedAt: row.updated_at });
}

async function handlePutState(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const user = await getSessionUser(env.DB, request);
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  const body = await readJsonObjectBody(request, STATE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  // 권장 형태는 { state: { ... } }. 본문 자체가 상태 객체인 형태도 받는다.
  const keys = Object.keys(body.value);
  const state =
    keys.length === 1 && keys[0] === "state" ? body.value.state : body.value;
  if (!isPlainObject(state)) {
    return errorResponse(400, "VALIDATION_ERROR", "state는 JSON 객체여야 합니다.");
  }

  const updatedAt = new Date().toISOString();
  await env.DB
    .prepare(
      "INSERT INTO user_state (user_id, state_json, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, " +
        "updated_at = excluded.updated_at",
    )
    .bind(user.id, JSON.stringify(state), updatedAt)
    .run();
  return jsonResponse(200, { ok: true, updatedAt });
}

// ── 라우터 ──────────────────────────────────────────────────────────────────

type Handler = (request: Request, env: Env) => Promise<Response>;

const ROUTES: Record<string, Record<string, Handler>> = {
  "/api/health": { GET: (_request, env) => handleHealth(env) },
  "/api/auth/signup": { POST: handleSignup },
  "/api/auth/login": { POST: handleLogin },
  "/api/auth/logout": { POST: handleLogout },
  "/api/auth/me": { GET: handleMe },
  "/api/state": { GET: handleGetState, PUT: handlePutState },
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
      (request.method === "POST" || request.method === "PUT") &&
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
