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
 * - 전월세 실거래(POST /api/rents)·월세 구별 집계(POST /api/wolse)·
 *   청약홈 분양정보(POST /api/applyhome)도
 *   같은 키를 재사용한다. 활용신청은 API별로 따로라 미신청이면 진단 코드를
 *   노출하지 않고 status="not_registered" + 신청 링크 안내만 돌려준다.
 * - 단지 정보(POST /api/complex-info)도 같은 키를 재사용한다. 건축물대장·
 *   공동주택 API는 활용신청이 API별로 따로라, 미신청이면 업스트림이 키를
 *   거부한다. 그 경우 진단 코드를 노출하지 않고 status="not_registered"로
 *   신청 안내만 돌려준다. 실패 응답은 캐시하지 않아 신청 직후 바로 동작한다.
 */

import {
  aggregateCommerce,
  commerceResultCode,
  commerceTotalCount,
  extractCommerceItems,
} from "../../src/commerce.ts";
import {
  aggregateWolseByDistrict,
  type WolseDistrictStat,
  type WolseRentInput,
} from "../../src/wolse.ts";
import {
  APPLYHOME_AREA_BY_SIDO,
  entriesForSido,
  entryByCode,
  entryByName,
  entryFromAddress,
  isSido,
  queryMonthsCap,
  REGION_ENTRIES,
  SIDO_CODE,
  SIDO_LABEL,
  SIDO_ORDER,
  sidoFromRegionLabel,
  type Sido,
} from "../../src/regions.ts";
import { handlePolicyNews } from "./policyNews.ts";
import { handleGovBenefits } from "./govBenefits.ts";
import { handleYoutubeNews } from "./youtubeNews.ts";
import { handleKosisIndicators } from "./kosisNews.ts";
import {
  APPLYHOME_COLLECT_BUDGET,
  APPLYHOME_FIELD_LABELS,
  applyhomeStoreKey,
  confirmApplyhomeChange,
  confirmEmptyFillChanges,
  effectiveHiddenFields,
  finishApplyhomeRun,
  isEmptyTrackedValue,
  readApplyhomeChangesForKeys,
  readApplyhomeRuns,
  readApplyhomeStore,
  readPublicApplyhomeStore,
  readUnconfirmedChanges,
  startApplyhomeRun,
  syncApplyhomeStore,
  toPublicApplyhomeNotice,
  trackedFieldHashes,
  type ApplyhomeSyncInput,
} from "./applyhomeStore.ts";

// ── D1 최소 인터페이스 (@cloudflare/workers-types 의존성 없이) ──────────────

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  /**
   * 여러 문장을 한 번에 실행한다. Cloudflare D1에서는 batch() 1회가
   * 실행당 쿼리 한도에서 1개로 세어져, 무료 한도(50개) 안에서
   * 공고 수백 건을 동기화할 때 쓴다. 없는 환경(일부 테스트)에서는
   * 호출부가 순차 run()으로 대체한다.
   */
  batch?(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export interface Env {
  DB?: D1DatabaseLike;
  /** 공공데이터포털 일반 인증키 (secret). 없으면 실거래 자동 조회만 503. */
  MOLIT_SERVICE_KEY?: string;
  /** YouTube Data API 키 (secret). 없으면 유튜브 블록만 숨는다. */
  YOUTUBE_API_KEY?: string;
  /** KOSIS OpenAPI 인증키 (secret). 없으면 주택가격지수 카드만 숨는다. */
  KOSIS_API_KEY?: string;
  /**
   * 청약 운영자 화면(#/ops) 토큰 (secret, Pages 환경변수).
   * 없으면 운영자 API는 전부 401이다. 값은 코드·문서·로그에 남기지
   * 않고, 등록은 운영자가 Cloudflare 대시보드에서 직접 한다.
   */
  ADMIN_TOKEN?: string;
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
// stale 표기 통일(B3): 실거래류 24시간 캐시는 절반(12시간)을 넘긴 결과를
// "이전 조회 결과"로 표시한다. 청약·공공임대는 업스트림 실패 시 낡은
// 캐시를 돌려줄 때 stale=true인 기존 규칙을 유지한다.
const STALE_AFTER_MS = 12 * 60 * 60 * 1000;

function isStaleFetchedAt(fetchedAt: string): boolean {
  const ms = Date.parse(fetchedAt);
  return Number.isFinite(ms) && Date.now() - ms > STALE_AFTER_MS;
}

/**
 * 캐시 결과를 돌려줄 때 stale 플래그를 현재 나이로 다시 계산한다.
 * 낡은 월 원본으로 만든 결과(stale=true로 저장됨)는 집계 캐시가
 * 살아 있는 동안 그 표시를 유지한다 — 나이만으로 지우면 낡은 숫자가
 * 새 조회처럼 보인다(C3 stale-while-revalidate).
 */
function withStaleFlag<T extends { fetchedAt: string; stale?: boolean }>(
  payload: T,
): T & { stale: boolean } {
  return {
    ...payload,
    stale: payload.stale === true || isStaleFetchedAt(payload.fetchedAt),
  };
}
const TRADE_FETCH_TIMEOUT_MS = 8_000;
/**
 * 공공데이터 구·월 동시 호출 상한(C3). 실측(2026-12-29 라이브 콜드):
 * 구·월 1건이 약 3~4초라 동시 4개에서는 12개월 조회가 3웨이브로
 * 쪼개져 9.5초, 6개월 discover가 2웨이브 6.6초였다. 프론트 전세
 * 조회는 이미 청크 3병렬 × 서버 동시 4개 = 최대 12개를 동시에
 * 부르므로, 한 요청 안 동시 8개는 그보다 적다. 호출 총량은 그대로라
 * 일일 무료 한도(10,000건)에는 영향이 없다.
 */
const MOLIT_CONCURRENCY = 8;
/**
 * 월 원본 캐시 stale-while-revalidate 유예(C3). 24시간 TTL을 넘겨도
 * 이 기간 안이면 낡은 원본으로 먼저 답하고(화면에는 stale 표시),
 * 갱신은 waitUntil 백그라운드로 돌린다. 유예를 넘기면 콜드 조회다.
 */
const MONTH_CACHE_STALE_GRACE_MS = 48 * 60 * 60 * 1000;

/** Pages Functions 실행 맥락 중 백그라운드 갱신에 필요한 부분만. */
export interface ApiContext {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * 시군구 코드표는 src/regions.ts가 단일 원천이다(전국 16개 시도·256개,
 * 행정안전부 행정표준코드관리시스템 2026-12-15 확인). 여기서는 이름→코드
 * 조회용으로 파생만 한다 — 표를 복제하지 않으므로 어긋날 수 없다.
 */
const lawdCodesFor = (sido: Sido): Record<string, string> =>
  Object.fromEntries(entriesForSido(sido).map((e) => [e.name, e.code]));

/** 서울 25개 구 → 시군구 코드(LAWD_CD, 법정동 코드 앞 5자리). */
export const SEOUL_LAWD_CODES: Record<string, string> = lawdCodesFor("seoul");

/** 경기 47개 시군구 → LAWD_CD. 표시이름은 src/regions.ts와 같다. */
export const GYEONGGI_LAWD_CODES: Record<string, string> = lawdCodesFor("gyeonggi");

/** 전국 통합 코드표. 동명 구·군은 "부산 중구"처럼 시도 수식 이름이다. */
export const ALL_LAWD_CODES: Record<string, string> = Object.fromEntries(
  REGION_ENTRIES.map((e) => [e.name, e.code]),
);

/**
 * 신설 코드 수용 실측(2026-12-15, 운영 /api/discover): 강원 51xxx·
 * 전북 52xxx·화성 4구·인천 신설 구·전남광주 12xxx 전부 실거래 API가
 * 직접 수용하고 응답 sggCd도 신설 코드였다. 옛 코드(41590·29200·
 * 46110 등) 직접 조회는 0건이라, 신설 코드가 비면 옛 코드로 폴백하는
 * 조회는 구제 효과 없이 호출만 늘리고 상위 단위(화성시·옛 서구) 결과를
 * 구 단지로 오표시할 위험만 있어 두지 않는다.
 *
 * 대신 1:1로 대응하는 전남광주 옛 코드(광주 29xxx·전남 46xxx) 직접
 * 입력만 현행 12xxx 코드로 해소한다. 화성 41590·인천 28110/28260·
 * 강원 42xxx·전북 45xxx는 현행 시군구와 1:1이 아니거나 폐지 코드라
 * 해소하지 않는다(null → 지역 확인 안내).
 */
export const LEGACY_TO_CURRENT_CODES: Record<string, string> = {
  // 옛 광주 5개 자치구 → 전남광주통합특별시
  "29110": "12210", "29140": "12240", "29155": "12270",
  "29170": "12300", "29200": "12330",
  // 옛 전남 시군 → 전남광주통합특별시
  "46110": "12110", "46130": "12130", "46150": "12150", "46170": "12170",
  "46230": "12190", "46710": "12710", "46720": "12720", "46730": "12730",
  "46770": "12740", "46780": "12750", "46790": "12760", "46800": "12770",
  "46810": "12780", "46820": "12790", "46830": "12800", "46840": "12810",
  "46860": "12820", "46870": "12830", "46880": "12840", "46890": "12850",
  "46900": "12860", "46910": "12870",
};

/**
 * district("관악구"·"부산 해운대구"·"성남 분당구"·"과천시"·"41135")나
 * address("부산광역시 해운대구 …")에서 전국 시군구를 찾아 LAWD_CD를
 * 돌려준다. 동명 구는 시도 맥락이 있어야 확정되고, 맥락 없는 "중구"는
 * 기존 호환으로 서울 중구다. 못 찾으면 null.
 */
export function resolveLawdCd(
  district?: unknown,
  address?: unknown,
): { lawdCd: string; district: string } | null {
  for (const raw of [district, address]) {
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (!text) continue;
    // 전국 코드 대역 직접 입력. 전남광주 옛 코드는 현행 코드로 해소한다.
    const codeMatch = text.match(/\b(\d{5})\b/);
    if (codeMatch) {
      const code = codeMatch[1] as string;
      const entry = entryByCode(code);
      if (entry) return { lawdCd: code, district: entry.name };
      const current = LEGACY_TO_CURRENT_CODES[code];
      const currentEntry = current ? entryByCode(current) : undefined;
      if (current && currentEntry) {
        return { lawdCd: current, district: currentEntry.name };
      }
    }
    const exact = entryByName(text);
    if (exact) return { lawdCd: exact.code, district: exact.name };
    // 행정주소·표시이름 포함 형태. 시도 맥락으로 동명 구를 가른다.
    const fromAddress = entryFromAddress(text);
    if (fromAddress) return { lawdCd: fromAddress.code, district: fromAddress.name };
    // "관악"·"과천"·"성남 분당"·"해운대구"처럼 줄인 형태. 후보가
    // 하나로 확정될 때만 인정한다("고성"·"동구"는 동명이 있어 null).
    const compact = text.replace(/\s+/g, "");
    const bare = REGION_ENTRIES.filter((e) => {
      const nameCompact = e.name.replace(/\s+/g, "");
      const stem = nameCompact.replace(/(시|군|구)$/, "");
      return compact === nameCompact || compact === stem || compact === e.gu;
    });
    if (bare.length === 1) {
      const entry = bare[0] as (typeof REGION_ENTRIES)[number];
      return { lawdCd: entry.code, district: entry.name };
    }
    // 시 이름만 온 경우("성남시"·"수원"): 구가 여럿이라 하나로 단정할 수
    // 없어 null로 둔다. 구 없는 시는 위 이름 매칭에서 이미 잡힌다.
  }
  return null;
}

/**
 * 요청의 시도 전역 선택을 읽는다. body.sido(id) 또는 districts 안의
 * "부산 전역" 표기를 받는다. districts가 비고 sido도 없으면 조용히
 * 서울 전역으로 조회하지 않고 null을 돌려 호출부가 검증 오류로
 * 끊는다(B3 조용한 기본값 제거). 시군구가 명시됐으면 전역이 아니다.
 */
function wholeSidoFromRequest(
  sidoValue: unknown,
  rawDistricts: unknown[],
): Sido | null {
  for (const raw of rawDistricts) {
    if (typeof raw !== "string") continue;
    const label = raw.trim().replace(/\s*(전체)$/, " 전역");
    const sido = sidoFromRegionLabel(label);
    if (sido) return sido;
  }
  if (rawDistricts.length === 0) {
    return isSido(sidoValue) ? sidoValue : null;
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
  /** 거래유형(dealingGbn: "중개거래"|"직거래"). 구버전 캐시에는 없을 수 있다. */
  dealingGbn?: string;
  // 아래 코드는 건축물대장·공동주택 조회에 필요하다. 원본에 없으면 생략한다.
  sggCd?: string; // 시군구 코드 5자리
  umdCd?: string; // 법정동 코드 뒤 5자리 (sggCd+umdCd = 법정동코드 10자리)
  bonbun?: string; // 본번 (4자리, 앞자리 0 포함 가능)
  bubun?: string; // 부번 (4자리)
  landCd?: string; // 지목 구분 코드 (건축물대장 platGbCd와 체계가 다를 수 있음)
}

export interface MolitXmlResult<T = MolitTrade> {
  trades: T[];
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
    const trade: MolitTrade = {
      date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      floor: parseIntOrNull(xmlField(item, "floor")),
      priceMan,
      areaSqm: Number.isFinite(area) && area > 0 ? area : 0,
      aptNm,
      dong: xmlField(item, "umdNm"),
      buildYear: parseIntOrNull(xmlField(item, "buildYear")),
      jibun: xmlField(item, "jibun"),
    };
    const dealingGbn = xmlField(item, "dealingGbn");
    if (dealingGbn) trade.dealingGbn = dealingGbn;
    // 단지 정보 조회용 코드는 있을 때만 실어 구버전 캐시와 형태를 맞춘다.
    for (const field of ["sggCd", "umdCd", "bonbun", "bubun", "landCd"] as const) {
      const value = xmlField(item, field);
      if (value) trade[field] = value;
    }
    trades.push(trade);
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

async function fetchMolitPageOnce<T>(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
  pageNo: number,
  endpoint: string = MOLIT_ENDPOINT,
  parse: (xml: string) => MolitXmlResult<T> = parseMolitTradesXml as (
    xml: string,
  ) => MolitXmlResult<T>,
): Promise<MolitXmlResult<T>> {
  const base = { lawdCd, dealYmd, pageNo };
  const url = new URL(endpoint);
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

  const parsed = parse(xml);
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

async function fetchMolitPage<T>(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
  pageNo: number,
  endpoint: string = MOLIT_ENDPOINT,
  parse: (xml: string) => MolitXmlResult<T> = parseMolitTradesXml as (
    xml: string,
  ) => MolitXmlResult<T>,
): Promise<MolitXmlResult<T>> {
  try {
    return await fetchMolitPageOnce(serviceKey, lawdCd, dealYmd, pageNo, endpoint, parse);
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
    return fetchMolitPageOnce(serviceKey, lawdCd, dealYmd, pageNo, endpoint, parse);
  }
}

async function fetchMolitMonth<T = MolitTrade>(
  serviceKey: string,
  lawdCd: string,
  dealYmd: string,
  endpoint: string = MOLIT_ENDPOINT,
  parse: (xml: string) => MolitXmlResult<T> = parseMolitTradesXml as (
    xml: string,
  ) => MolitXmlResult<T>,
): Promise<T[]> {
  const first = await fetchMolitPage(serviceKey, lawdCd, dealYmd, 1, endpoint, parse);
  const total = first.totalCount ?? first.trades.length;
  const pageCount = Math.min(
    Math.ceil(total / TRADE_ROWS_PER_PAGE),
    TRADE_MAX_PAGES_PER_MONTH,
  );
  if (pageCount <= 1) return first.trades;
  const rest = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, i) =>
      fetchMolitPage(serviceKey, lawdCd, dealYmd, i + 2, endpoint, parse),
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
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
  /** 일부 월 조회가 실패해 부분 결과만 돌려줄 때만 붙는다. */
  warnings?: {
    failedMonths: number;
    reason: "auth" | "timeout" | "network" | "upstream";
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

// trade_cache 테이블이 없으면(마이그레이션 0004 미적용) 코드가 직접 만든다.
// 전에는 조회·저장이 조용히 실패해 캐시가 아예 돌지 않았고, 상권 조회가
// 매번 업스트림 전수 수신으로 17초씩 걸렸다. isolate당 한 번만 시도한다.
//
// 요청끼리 나눠 쓰는 것은 "끝났다"는 표시뿐이다. 만드는 중인 약속(Promise)을
// 나눠 쓰면, 그 약속을 만든 손님이 먼저 나갔을 때 Workers가 뒤 요청의 await에
// 오류를 던져 그 isolate의 조회가 전부 500이 됐다(2026-12-27, 새 버전을 올린
// 직후). 동시에 두 번 만들어도 IF NOT EXISTS라 괜찮다.
let tradeCacheTableChecked = false;
async function ensureTradeCacheTable(env: Env): Promise<void> {
  if (tradeCacheTableChecked || !env.DB) return;
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS trade_cache (" +
        "cache_key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, " +
        "fetched_at TEXT NOT NULL)",
    ).run();
    await env.DB.prepare(
      "CREATE INDEX IF NOT EXISTS idx_trade_cache_fetched_at " +
        "ON trade_cache (fetched_at)",
    ).run();
  } catch {
    // 만들 수 없으면 캐시 없이 동작한다.
  }
  tradeCacheTableChecked = true;
}

/** 캐시 조회. 테이블이 없거나(마이그레이션 미적용) 깨졌으면 조용히 null. */
async function readPayloadCache<T extends { fetchedAt: string }>(
  env: Env,
  cacheKey: string,
  validate: (value: unknown) => value is T,
  ttlMs: number = TRADE_CACHE_TTL_MS,
): Promise<T | null> {
  if (!env.DB) return null;
  await ensureTradeCacheTable(env);
  try {
    const row = await env.DB
      .prepare("SELECT payload_json, fetched_at FROM trade_cache WHERE cache_key = ?")
      .bind(cacheKey)
      .first<{ payload_json: string; fetched_at: string }>();
    if (!row) return null;
    const fetchedAtMs = Date.parse(row.fetched_at);
    if (!Number.isFinite(fetchedAtMs)) return null;
    if (Date.now() - fetchedAtMs > ttlMs) return null; // TTL 지남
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
  await ensureTradeCacheTable(env);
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

const CACHE_SELECT_SQL =
  "SELECT payload_json, fetched_at FROM trade_cache WHERE cache_key = ?";
const CACHE_UPSERT_SQL =
  "INSERT INTO trade_cache (cache_key, payload_json, fetched_at) VALUES (?, ?, ?) " +
  "ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, " +
  "fetched_at = excluded.fetched_at";
/** D1 batch 한 번에 묶는 문장 수 상한. 구·월 작업은 최대 약 50개다. */
const CACHE_BATCH_CHUNK = 40;

interface PayloadCacheEntry<T> {
  payload: T;
  /** TTL 안이면 true. 유예 기간 안의 낡은 항목이면 false(SWR 대상). */
  fresh: boolean;
}

/**
 * 캐시 여러 건을 한 번에 읽는다(C3). 전에는 구·월 작업마다 D1 조회가
 * 1회씩 임계 경로에 끼어, 넓은 조회에서 D1 왕복만 수십 회였다.
 * batch()가 있으면 1회(청크당)로 묶고, 없으면 병렬 조회로 대체한다.
 * graceMs 안의 만료 항목도 fresh=false로 함께 돌려준다(SWR용).
 */
async function readPayloadCacheMany<T extends { fetchedAt: string }>(
  env: Env,
  cacheKeys: string[],
  validate: (value: unknown) => value is T,
  ttlMs: number = TRADE_CACHE_TTL_MS,
  graceMs: number = 0,
): Promise<Map<string, PayloadCacheEntry<T>>> {
  const found = new Map<string, PayloadCacheEntry<T>>();
  if (!env.DB || cacheKeys.length === 0) return found;
  await ensureTradeCacheTable(env);
  const now = Date.now();
  const accept = (
    cacheKey: string,
    row: { payload_json: string; fetched_at: string } | null | undefined,
  ) => {
    if (!row) return;
    const fetchedAtMs = Date.parse(row.fetched_at);
    if (!Number.isFinite(fetchedAtMs)) return;
    const ageMs = now - fetchedAtMs;
    if (ageMs > ttlMs + graceMs) return;
    try {
      const payload: unknown = JSON.parse(row.payload_json);
      if (validate(payload)) found.set(cacheKey, { payload, fresh: ageMs <= ttlMs });
    } catch {
      // 깨진 캐시는 없는 것으로 본다.
    }
  };
  try {
    if (env.DB.batch) {
      for (let i = 0; i < cacheKeys.length; i += CACHE_BATCH_CHUNK) {
        const chunk = cacheKeys.slice(i, i + CACHE_BATCH_CHUNK);
        const results = await env.DB.batch(
          chunk.map((key) => env.DB!.prepare(CACHE_SELECT_SQL).bind(key)),
        );
        results.forEach((result, index) => {
          const rows = (result as { results?: unknown[] } | null)?.results;
          accept(
            chunk[index] as string,
            (Array.isArray(rows) ? rows[0] : null) as
              | { payload_json: string; fetched_at: string }
              | null,
          );
        });
      }
    } else {
      await Promise.all(
        cacheKeys.map(async (key) => {
          const row = await env.DB!.prepare(CACHE_SELECT_SQL)
            .bind(key)
            .first<{ payload_json: string; fetched_at: string }>();
          accept(key, row);
        }),
      );
    }
  } catch {
    // 테이블 없음 등 — 캐시 없이 동작하면 된다. 이미 읽은 것은 쓴다.
  }
  return found;
}

/** 캐시 여러 건을 한 번에 저장한다(C3). 실패해도 응답에는 영향이 없다. */
async function writePayloadCacheMany(
  env: Env,
  entries: { cacheKey: string; payload: { fetchedAt: string } }[],
): Promise<void> {
  if (!env.DB || entries.length === 0) return;
  await ensureTradeCacheTable(env);
  try {
    if (env.DB.batch) {
      for (let i = 0; i < entries.length; i += CACHE_BATCH_CHUNK) {
        await env.DB.batch(
          entries
            .slice(i, i + CACHE_BATCH_CHUNK)
            .map((entry) =>
              env.DB!.prepare(CACHE_UPSERT_SQL).bind(
                entry.cacheKey,
                JSON.stringify(entry.payload),
                entry.payload.fetchedAt,
              ),
            ),
        );
      }
    } else {
      await Promise.all(
        entries.map((entry) =>
          env.DB!.prepare(CACHE_UPSERT_SQL)
            .bind(entry.cacheKey, JSON.stringify(entry.payload), entry.payload.fetchedAt)
            .run(),
        ),
      );
    }
  } catch {
    // 테이블 없음 등 — 캐시 없이 동작하면 된다.
  }
}

// ── 구·월 원본 공통 조회 (C3) ─────────────────────────────────────────────
// trades·discover·remndr-compare는 매매 월 원본(discover-month)을,
// rents·wolse는 전월세 월 원본(rents-month/wolse-month)을 공유한다.
// 전에는 핸들러마다 작업 풀을 따로 구현해 trades가 월 캐시를 아예
// 쓰지 않았고(단지 12개월 콜드마다 상류 12건), wolse가 rents가 받아
// 둔 달을 다시 불렀다. 여기로 모으고, 캐시 읽기·쓰기는 batch로,
// 만료 직후 원본은 stale-while-revalidate로 처리한다.

interface MonthTask {
  lawdCd: string;
  district: string;
  dealYmd: string;
}

interface MonthFetchOutcome<T> {
  /** 작업 순서대로의 성공 행. 실패한 작업은 빠진다. */
  rows: { district: string; rows: T[] }[];
  failures: { diagnostic: TradeUpstreamDiagnostic; task: MonthTask }[];
  succeededTasks: number;
  /** 낡은(SWR) 원본으로 답한 작업 수. 0보다 크면 결과에 stale 표시. */
  staleMonths: number;
  authFailed: boolean;
}

type MonthPayload = { fetchedAt: string } & Record<string, unknown>;

/** 같은 isolate에서 같은 월 원본을 백그라운드로 두 번 갱신하지 않는다. */
const monthRefreshInFlight = new Set<string>();

async function fetchDistrictMonths<T>(
  env: Env,
  ctx: ApiContext | undefined,
  normalizedKey: string,
  tasks: MonthTask[],
  options: {
    cachePrefix: string;
    /** 같은 상류 자료의 다른 캐시 접두사(예: wolse가 rents-month 재사용). */
    altCachePrefix?: string;
    endpoint: string;
    parse: (xml: string) => MolitXmlResult<T>;
    validate: (value: unknown) => value is MonthPayload;
    rowsOf: (payload: MonthPayload) => T[];
    altValidate?: (value: unknown) => value is MonthPayload;
    altRowsOf?: (payload: MonthPayload) => T[];
    wrap: (rows: T[]) => MonthPayload;
    concurrency?: number;
  },
): Promise<MonthFetchOutcome<T>> {
  const graceMs = ctx ? MONTH_CACHE_STALE_GRACE_MS : 0;
  const cacheKeyOf = (task: MonthTask) =>
    `${options.cachePrefix}:${task.lawdCd}:${task.dealYmd}`;
  const cached = await readPayloadCacheMany(
    env,
    tasks.map(cacheKeyOf),
    options.validate,
    TRADE_CACHE_TTL_MS,
    graceMs,
  );
  // 주 캐시에 없는 작업만 대체 캐시에서 찾는다.
  let altCached = new Map<string, PayloadCacheEntry<MonthPayload>>();
  if (options.altCachePrefix && options.altValidate) {
    const missing = tasks.filter((task) => !cached.has(cacheKeyOf(task)));
    if (missing.length > 0) {
      altCached = await readPayloadCacheMany(
        env,
        missing.map(
          (task) => `${options.altCachePrefix}:${task.lawdCd}:${task.dealYmd}`,
        ),
        options.altValidate,
        TRADE_CACHE_TTL_MS,
        graceMs,
      );
    }
  }

  const byIndex = new Map<number, { district: string; rows: T[] }>();
  const failures: MonthFetchOutcome<T>["failures"] = [];
  const cacheWrites: { cacheKey: string; payload: MonthPayload }[] = [];
  let staleMonths = 0;
  let authFailed = false;
  const pending: { task: MonthTask; index: number }[] = [];

  const scheduleRefresh = (task: MonthTask) => {
    if (!ctx || !normalizedKey) return;
    const cacheKey = cacheKeyOf(task);
    if (monthRefreshInFlight.has(cacheKey)) return;
    monthRefreshInFlight.add(cacheKey);
    ctx.waitUntil(
      (async () => {
        try {
          const rows = await fetchMolitMonth(
            normalizedKey,
            task.lawdCd,
            task.dealYmd,
            options.endpoint,
            options.parse,
          );
          await writePayloadCache(env, cacheKey, options.wrap(rows));
        } catch {
          // 백그라운드 갱신 실패는 다음 조회에서 다시 시도한다.
        } finally {
          monthRefreshInFlight.delete(cacheKey);
        }
      })(),
    );
  };

  tasks.forEach((task, index) => {
    const hit = cached.get(cacheKeyOf(task));
    if (hit) {
      byIndex.set(index, { district: task.district, rows: options.rowsOf(hit.payload) });
      if (!hit.fresh) {
        staleMonths += 1;
        scheduleRefresh(task);
      }
      return;
    }
    const altHit = options.altCachePrefix
      ? altCached.get(`${options.altCachePrefix}:${task.lawdCd}:${task.dealYmd}`)
      : undefined;
    if (altHit && options.altRowsOf) {
      byIndex.set(index, {
        district: task.district,
        rows: options.altRowsOf(altHit.payload),
      });
      if (!altHit.fresh) {
        staleMonths += 1;
        scheduleRefresh(task);
      }
      return;
    }
    pending.push({ task, index });
  });

  let cursor = 0;
  const worker = async () => {
    while (!authFailed) {
      const next = pending[cursor];
      cursor += 1;
      if (!next) return;
      const { task, index } = next;
      if (!normalizedKey) {
        // 키가 없는 환경에서는 캐시에 있는 달만으로 답한다.
        failures.push({
          diagnostic: upstreamDiagnostic(
            { lawdCd: task.lawdCd, dealYmd: task.dealYmd, pageNo: 1 },
            { stage: "auth" },
            "",
          ),
          task,
        });
        continue;
      }
      try {
        const rows = await fetchMolitMonth(
          normalizedKey,
          task.lawdCd,
          task.dealYmd,
          options.endpoint,
          options.parse,
        );
        byIndex.set(index, { district: task.district, rows });
        cacheWrites.push({ cacheKey: cacheKeyOf(task), payload: options.wrap(rows) });
      } catch (err) {
        const diagnostic =
          err instanceof TradeUpstreamError
            ? err.diagnostic
            : upstreamDiagnostic(
                { lawdCd: task.lawdCd, dealYmd: task.dealYmd, pageNo: 1 },
                { stage: "network" },
                normalizedKey,
              );
        failures.push({ diagnostic, task });
        if (diagnostic.stage === "auth") authFailed = true;
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(options.concurrency ?? MOLIT_CONCURRENCY, pending.length) },
      worker,
    ),
  );
  // 성공한 구·월 원본은 부분 실패여도 남긴다. 재조회 때 빠진 곳만 부른다.
  await writePayloadCacheMany(env, cacheWrites);

  const rows = tasks
    .map((_, index) => byIndex.get(index))
    .filter((row): row is { district: string; rows: T[] } => row !== undefined);
  return {
    rows,
    failures,
    succeededTasks: rows.length,
    staleMonths,
    authFailed,
  };
}

/**
 * 실패한 구·월만 동시 2개로 한 번 다시 시도해 합친다. 시간 초과로
 * 빠진 달이 전체 결과를 부분 결과로 만드는 것을 줄인다. 재시도
 * 결과의 실패 목록이 최종 warnings 근거가 된다.
 */
async function retryFailedMonths<T>(
  env: Env,
  ctx: ApiContext | undefined,
  normalizedKey: string,
  first: MonthFetchOutcome<T>,
  options: Parameters<typeof fetchDistrictMonths<T>>[4],
): Promise<MonthFetchOutcome<T>> {
  if (first.authFailed || first.failures.length === 0 || first.succeededTasks === 0) {
    return first;
  }
  const retry = await fetchDistrictMonths(
    env,
    ctx,
    normalizedKey,
    first.failures.map((failure) => failure.task),
    { ...options, concurrency: 2 },
  );
  return {
    rows: [...first.rows, ...retry.rows],
    failures: retry.failures,
    succeededTasks: first.succeededTasks + retry.succeededTasks,
    staleMonths: first.staleMonths + retry.staleMonths,
    authFailed: retry.authFailed,
  };
}

/** 월 원본 캐시 형태 검사({fetchedAt, [field]: 행 배열}). */
function isRowsMonthPayload(
  field: string,
): (value: unknown) => value is MonthPayload {
  return (value: unknown): value is MonthPayload =>
    isPlainObject(value) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value[field]);
}

/** 원본 진단은 로그에만 남기고, 응답에는 사유 분류만 싣는다(B3). */
function upstreamFailureReason(
  diagnostic: TradeUpstreamDiagnostic,
): "auth" | "timeout" | "network" | "upstream" {
  if (diagnostic.returnReasonCode === "30" || diagnostic.stage === "auth") {
    return "auth";
  }
  if (diagnostic.stage === "timeout") return "timeout";
  if (diagnostic.stage === "network") return "network";
  return "upstream";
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

async function handleTrades(
  request: Request,
  env: Env,
  ctx?: ApiContext,
): Promise<Response> {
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
      "시군구 중 하나를 주소나 지역 이름으로 알려주세요. 예: 관악구 봉천동, 부산 해운대구, 성남 분당구",
    );
  }

  const requestedDong =
    typeof body.value.dong === "string" && body.value.dong.trim()
      ? body.value.dong.trim()
      : dongFromAddress(body.value.address);
  // codes1: 지번 코드(sggCd 등) 보존 전 캐시는 단지 정보 조회에 못 쓰므로 버전을 올린다.
  const cacheKey = `${resolved.lawdCd}:${normalizeAptName(name)}:${months}:${requestedDong}:codes1`;
  const cached = await readPayloadCache(env, cacheKey, isTradesPayload);
  if (cached) return jsonResponse(200, withStaleFlag(cached));

  // 키가 없어도 월 원본 캐시(discover·remndr와 공유)에 있는 달만으로
  // 답할 수 있다. 캐시까지 비어 있으면 아래에서 503으로 드러낸다.
  const serviceKey = env.MOLIT_SERVICE_KEY?.trim() ?? "";
  const normalizedKey = serviceKey ? normalizeServiceKey(serviceKey) : "";
  const monthOptions = {
    cachePrefix: "discover-month:codes1",
    endpoint: MOLIT_ENDPOINT,
    parse: parseMolitTradesXml,
    validate: isRowsMonthPayload("trades"),
    rowsOf: (payload: MonthPayload) => payload.trades as MolitTrade[],
    wrap: (trades: MolitTrade[]) => ({
      fetchedAt: new Date().toISOString(),
      trades,
    }),
  };
  const outcome = await retryFailedMonths(
    env,
    ctx,
    normalizedKey,
    await fetchDistrictMonths(
      env,
      ctx,
      normalizedKey,
      recentDealYmds(months).map((dealYmd) => ({
        lawdCd: resolved.lawdCd,
        district: resolved.district,
        dealYmd,
      })),
      monthOptions,
    ),
    monthOptions,
  );
  const failures = outcome.failures.map((failure) => failure.diagnostic);

  if (outcome.succeededTasks === 0) {
    if (!serviceKey) {
      return errorResponse(
        503,
        "TRADE_KEY_NOT_SET",
        "실거래 자동 조회 키가 아직 등록되지 않았어요. 아래 칸에 실거래를 직접 입력해 주세요.",
      );
    }
    const diagnostic = failures[0] as TradeUpstreamDiagnostic;
    // Cloudflare 로그에도 같은 진단만 남긴다. 키·URL은 없다.
    console.error("trade upstream failed", diagnostic);
    return errorResponse(
      502,
      "TRADE_UPSTREAM_ERROR",
      tradeUpstreamMessage(diagnostic),
      {},
      { reason: upstreamFailureReason(diagnostic) },
    );
  }

  const detailed = matchTradesDetailed(
    outcome.rows.flatMap((row) => row.rows),
    name,
    TRADE_MAX_RESULTS,
    requestedDong,
  );
  const payload: TradesPayload = {
    ok: true,
    trades: detailed.trades,
    match: detailed.match,
    source: MOLIT_SOURCE,
    fetchedAt: new Date().toISOString(),
    stale: outcome.staleMonths > 0,
    lawdCd: resolved.lawdCd,
    months,
    ...(failures.length > 0
      ? {
          warnings: {
            failedMonths: failures.length,
            reason: upstreamFailureReason(
              failures[0] as TradeUpstreamDiagnostic,
            ),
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



// ── 전월세 실거래 (국토교통부 아파트 전월세 실거래가 자료) ───────────────────
// 공공데이터포털 https://www.data.go.kr/data/15126474/openapi.do
// 매매 실거래(15126468)와 같은 일반 인증키(MOLIT_SERVICE_KEY)를 재사용한다.
// 단, 활용신청은 API별로 따로다. 미신청이면 업스트림이 키를 거부하는데,
// 그 상태를 일반 오류와 구분해 status="not_registered"로 돌려주고 신청
// 링크를 함께 준다(진단 코드는 화면에 노출하지 않는다). 실패는 캐시하지
// 않아 신청 직후 바로 동작한다.
//
// 두 가지 모드:
// - 단지 모드(name 있음): 같은 단지 전월세 계약 목록 → 전세가율·갭 신호.
// - 구 집계 모드(name 없음): 시군구 여러 개(districts) 또는 시도 전역
//   (sido + districts 비움, "서울 전역" 표기도 가능)을 한 번에 집계해
//   단지·면적형별 전세 보증금 중앙값이 예산권인 단지를 제안한다(전세
//   경로 공급). 현재 전세 매물이 있다는 뜻은 아니다. 넓은 지역은
//   월세·discover와 같은 호출량 규칙(queryMonthsCap, 시군구·월 약 50
//   이내)으로 개월을 줄이고 months·requestedMonths·note로 드러낸다.

const MOLIT_RENT_ENDPOINT =
  "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent";
const MOLIT_RENT_SOURCE = "국토교통부 아파트 전월세 실거래가 자료 (공공데이터포털)";
export const MOLIT_RENT_APPLY_URL = "https://www.data.go.kr/data/15126474/openapi.do";
const RENT_DEFAULT_MONTHS = 12;
const RENT_AGGREGATE_DEFAULT_MONTHS = 3;
const RENT_MAX_RESULTS = 30;
const RENT_SUGGESTION_LIMIT = 30;
// 개별 선택 상한 — 가장 큰 시도(경기 47개)를 전부 골라도 받는 값.
const RENT_MAX_DISTRICTS = 50;
const RENT_CONCURRENCY = MOLIT_CONCURRENCY;

export interface MolitRent {
  date: string; // 계약일 YYYY-MM-DD
  floor: number | null;
  depositMan: number; // 보증금(만원). 전세면 전세가
  monthlyRentMan: number; // 월세(만원). 0이면 전세
  areaSqm: number; // 전용면적 ㎡, 없으면 0
  aptNm: string;
  dong: string; // 법정동명
  buildYear: number | null;
  jibun: string;
  /** 계약 구분: "신규" | "갱신" | "" (응답에 없으면 "") */
  contractType: string;
  /** 계약기간 원문(예: "202601~202801"). 없으면 "" */
  contractTerm: string;
  /** 갱신요구권 사용 여부 원문(예: "사용"/"미사용"). 없으면 "" */
  useRRRight: string;
  /** 종전계약 보증금(만원). 없거나 0이면 null — 없는 값을 만들지 않는다 */
  preDepositMan: number | null;
  /** 종전계약 월세(만원). 없으면 null */
  preMonthlyRentMan: number | null;
}

/**
 * 전월세 XML 응답을 파싱한다. 보증금(deposit)·월세(monthlyRent)는 만원.
 * 날짜·보증금·단지명이 없는 행은 제외한다. 갱신 계약도 버리지 않는다 —
 * 신규/갱신 구분(contractType)을 실어 화면·집계가 판단하게 한다.
 */
export function parseMolitRentsXml(xml: string): MolitXmlResult<MolitRent> {
  const resultCode = xmlField(xml, "resultCode") || null;
  const resultMsg = xmlField(xml, "resultMsg") || null;
  const errorCode = xmlField(xml, "returnReasonCode") || null;
  const errorMsg =
    xmlField(xml, "errMsg") || xmlField(xml, "returnAuthMsg") || null;
  const totalCount = parseIntOrNull(xmlField(xml, "totalCount"));
  const rents: MolitRent[] = [];
  for (const itemMatch of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = itemMatch[1] ?? "";
    const year = parseIntOrNull(xmlField(item, "dealYear"));
    const month = parseIntOrNull(xmlField(item, "dealMonth"));
    const day = parseIntOrNull(xmlField(item, "dealDay"));
    const depositMan = parseIntOrNull(xmlField(item, "deposit"));
    const aptNm = xmlField(item, "aptNm");
    if (!year || !month || !day || !depositMan || depositMan <= 0 || !aptNm) continue;
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const area = Number.parseFloat(xmlField(item, "excluUseAr"));
    rents.push({
      date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      floor: parseIntOrNull(xmlField(item, "floor")),
      depositMan,
      monthlyRentMan: Math.max(0, parseIntOrNull(xmlField(item, "monthlyRent")) ?? 0),
      areaSqm: Number.isFinite(area) && area > 0 ? area : 0,
      aptNm,
      dong: xmlField(item, "umdNm"),
      buildYear: parseIntOrNull(xmlField(item, "buildYear")),
      jibun: xmlField(item, "jibun"),
      contractType: xmlField(item, "contractType"),
      contractTerm: xmlField(item, "contractTerm"),
      useRRRight: xmlField(item, "useRRRight"),
      preDepositMan: (() => {
        const v = parseIntOrNull(xmlField(item, "preDeposit"));
        return v !== null && v > 0 ? v : null;
      })(),
      preMonthlyRentMan: (() => {
        const v = parseIntOrNull(xmlField(item, "preMonthlyRent"));
        return v !== null && v >= 0 ? v : null;
      })(),
    });
  }
  return { trades: rents, totalCount, resultCode, resultMsg, errorCode, errorMsg };
}

/**
 * 단지명으로 전월세 계약을 고른다. 매매 matchTradesDetailed와 같은 규칙:
 * 정확매칭 우선, 없으면 부분일치(kind로 명시), 법정동이 주어지면 같은 동
 * 우선·없으면 다른 동을 주되 dongStatus=mismatch로 표시한다.
 */
export function matchRentsDetailed(
  rents: MolitRent[],
  queryName: string,
  limit: number = RENT_MAX_RESULTS,
  requestedDong = "",
): { rents: MolitRent[]; match: TradeMatchInfo } {
  const query = normalizeAptName(queryName);
  const empty: TradeMatchInfo = {
    kind: "none",
    queryName,
    matchedNames: [],
    requestedDong,
    tradeDongs: [],
    dongStatus: "unknown",
  };
  if (!query) return { rents: [], match: empty };
  const exact = rents.filter((r) => normalizeAptName(r.aptNm) === query);
  const kind: TradeMatchInfo["kind"] = exact.length > 0 ? "exact" : "partial";
  let matched =
    exact.length > 0
      ? exact
      : rents.filter((r) => {
          const apt = normalizeAptName(r.aptNm);
          return apt.length >= 2 && (apt.includes(query) || query.includes(apt));
        });
  let dongStatus: TradeMatchInfo["dongStatus"] = "unknown";
  if (requestedDong && matched.length > 0) {
    const sameDong = matched.filter((r) => r.dong === requestedDong);
    if (sameDong.length > 0) {
      matched = sameDong;
      dongStatus = "match";
    } else {
      dongStatus = "mismatch";
    }
  }
  const seen = new Set<string>();
  const deduped = matched.filter((r) => {
    const key = [
      r.date, r.floor ?? "", r.depositMan, r.monthlyRentMan, r.areaSqm, r.aptNm, r.dong,
      r.contractType, r.contractTerm,
    ].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const result = deduped
    .sort((a, b) => b.date.localeCompare(a.date) || b.depositMan - a.depositMan)
    .slice(0, limit);
  return {
    rents: result,
    match: {
      kind: result.length > 0 ? kind : "none",
      queryName,
      matchedNames: [...new Set(result.map((r) => r.aptNm))],
      requestedDong,
      tradeDongs: [...new Set(result.map((r) => r.dong).filter(Boolean))],
      dongStatus: result.length > 0 ? dongStatus : "unknown",
    },
  };
}

export interface RentSuggestion {
  name: string;
  district: string;
  dong: string;
  areaSqm: number;
  buildYear: number | null;
  /** 지번(예: "123-4"). 단지 상세에서 단지정보 연결·동일 단지 확인용. 없으면 "" */
  jibun: string;
  /** 전세(월세 0) 계약 건수 — 집계 기준 표본 */
  jeonseCount: number;
  /** 월세 계약 건수 (같은 단지·면적형) */
  wolseCount: number;
  latestDate: string;
  latestDepositMan: number;
  medianDepositMan: number;
  minDepositMan: number;
  maxDepositMan: number;
  /** 월세 계약의 보증금·월세 중앙값. 월세 표본이 없으면 null */
  medianWolseDepositMan: number | null;
  medianMonthlyRentMan: number | null;
  /** 중앙값 기준 전세 계약 중 신규 건수 */
  jeonseNewCount: number;
  /** 같은 단지·면적형 전세 갱신 계약 건수 (중앙값에서 제외된 것 포함) */
  jeonseRenewalCount: number;
  /** new: 신규 계약 중앙값 / renewal-only: 갱신 계약만 있어 그 중앙값 */
  medianBasis: "new" | "renewal-only";
  /** 공공임대 추정 — 전량 갱신 + 같은 보증금 반복 등. 추정임을 화면에 밝힌다 */
  rentalLikely: boolean;
}

/** 이름에 임대 표기가 있는 단지는 일반 전세 시장 제안에서 제외한다. */
const RENTAL_NAME_PATTERN = /임대|장기전세|행복주택|영구임대|국민임대|공공임대/;

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

/**
 * 구 단위 전월세를 단지·면적형별로 묶어 전세 보증금 중앙값이 예산권인
 * 단지를 제안한다. 갱신 계약은 보증금이 과거 수준일 수 있어, 신규 계약이
 * 있으면 신규만으로 중앙값을 낸다. 갱신만 있으면 medianBasis로 드러내고
 * 뒤로 정렬한다. 이름에 임대 표기가 있는 단지는 제외한다.
 */
export function aggregateRentSuggestions(
  rows: { district: string; rents: MolitRent[] }[],
  budgetMan: number,
  limit = RENT_SUGGESTION_LIMIT,
): RentSuggestion[] {
  const groups = new Map<string, { district: string; rents: MolitRent[] }>();
  for (const row of rows) {
    for (const rent of row.rents) {
      if (!rent.aptNm || rent.depositMan <= 0) continue;
      const areaKey = rent.areaSqm > 0 ? String(Math.round(rent.areaSqm)) : "0";
      const key = [row.district, rent.dong, normalizeAptName(rent.aptNm), areaKey].join("|");
      const group = groups.get(key) ?? { district: row.district, rents: [] };
      group.rents.push(rent);
      groups.set(key, group);
    }
  }
  const suggestions: RentSuggestion[] = [];
  for (const group of groups.values()) {
    const jeonseAll = group.rents.filter((r) => r.monthlyRentMan === 0);
    if (jeonseAll.length === 0) continue;
    // 임대 단지는 보증금 수준이 시장 전세와 달라 제안 목록에서 제외한다.
    if (RENTAL_NAME_PATTERN.test(jeonseAll[0]?.aptNm ?? "")) continue;
    const jeonseNew = jeonseAll.filter((r) => r.contractType !== "갱신");
    const jeonseRenewal = jeonseAll.filter((r) => r.contractType === "갱신");
    const renewalOnly = jeonseNew.length === 0;
    const jeonse = renewalOnly ? jeonseAll : jeonseNew;
    // 공공임대 추정: 갱신만 있고 같은 보증금이 절반 이상 반복되는 표준화 패턴.
    const depositFreq = new Map<number, number>();
    for (const r of jeonse) depositFreq.set(r.depositMan, (depositFreq.get(r.depositMan) ?? 0) + 1);
    const modeShare = jeonse.length
      ? Math.max(...depositFreq.values()) / jeonse.length
      : 0;
    const rentalLikely = renewalOnly && jeonse.length >= 5 && modeShare >= 0.5;
    const sorted = [...jeonse].sort(
      (a, b) => b.date.localeCompare(a.date) || b.depositMan - a.depositMan,
    );
    const latest = sorted[0] as MolitRent;
    const deposits = jeonse.map((r) => r.depositMan);
    const medianDepositMan = medianOf(deposits);
    if (budgetMan > 0 && medianDepositMan > budgetMan) continue;
    const wolseAll = group.rents.filter((r) => r.monthlyRentMan > 0);
    const wolseNew = wolseAll.filter((r) => r.contractType !== "갱신");
    const wolse = wolseNew.length > 0 ? wolseNew : wolseAll;
    suggestions.push({
      name: latest.aptNm,
      district: group.district,
      dong: latest.dong,
      areaSqm: latest.areaSqm,
      buildYear: latest.buildYear,
      // 지번은 최신 전세 계약 값을 우선하고, 비어 있으면 같은 그룹에서 찾는다.
      jibun: latest.jibun || group.rents.find((r) => r.jibun)?.jibun || "",
      jeonseCount: jeonse.length,
      wolseCount: wolseAll.length,
      jeonseNewCount: jeonseNew.length,
      jeonseRenewalCount: jeonseRenewal.length,
      medianBasis: renewalOnly ? "renewal-only" : "new",
      rentalLikely,
      latestDate: latest.date,
      latestDepositMan: latest.depositMan,
      medianDepositMan,
      minDepositMan: Math.min(...deposits),
      maxDepositMan: Math.max(...deposits),
      medianWolseDepositMan: wolse.length
        ? medianOf(wolse.map((r) => r.depositMan))
        : null,
      medianMonthlyRentMan: wolse.length
        ? medianOf(wolse.map((r) => r.monthlyRentMan))
        : null,
    });
  }
  // 신규 계약 중앙값 단지를 먼저, 갱신만·임대 추정 단지는 뒤로.
  // 그 안에서는 전세 표본이 많고 최근인 단지 먼저.
  const trustRank = (s: RentSuggestion) =>
    s.rentalLikely ? 2 : s.medianBasis === "renewal-only" ? 1 : 0;
  return suggestions
    .sort(
      (a, b) =>
        trustRank(a) - trustRank(b) ||
        b.jeonseCount - a.jeonseCount ||
        b.latestDate.localeCompare(a.latestDate) ||
        a.medianDepositMan - b.medianDepositMan,
    )
    .slice(0, limit);
}

interface RentsPayload {
  ok: true;
  /** ok: 조회됨 / not_registered: 활용신청 필요 / key_not_set: 키 미등록 */
  status: "ok" | "not_registered" | "key_not_set";
  mode: "complex" | "aggregate";
  rents: MolitRent[];
  suggestions?: RentSuggestion[];
  match?: TradeMatchInfo;
  source: string;
  /** 활용신청 안내 링크 (미신청·키 없음 상태에서 화면이 그대로 쓴다) */
  applyUrl: string;
  fetchedAt: string;
  /** 표시용 지역. 전역이면 ["서울 전역"]처럼 시도 전역 라벨 하나. */
  districts: string[];
  /** 실제로 집계한 시군구 수 — 전역이면 시도 전체 개수. */
  districtCount?: number;
  budgetMan?: number;
  months: number;
  /** 요청한 개월 수 — 넓은 지역이면 months가 이보다 짧을 수 있다. */
  requestedMonths?: number;
  note?: string;
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
  /** 부분 실패 시 빠진 시군구명까지 — 전체 조회에서 어디가 비었는지 드러낸다. */
  warnings?: { failedMonths: number; failedDistricts?: string[] };
}

function isRentsPayload(value: unknown): value is RentsPayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    value.status === "ok" &&
    Array.isArray(value.rents) &&
    typeof value.fetchedAt === "string"
  );
}

interface RentsMonthCachePayload {
  fetchedAt: string;
  rents: MolitRent[];
}

function isRentsMonthCachePayload(
  value: unknown,
): value is RentsMonthCachePayload {
  return (
    isPlainObject(value) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value.rents)
  );
}

function rentsStatusPayload(
  status: "not_registered" | "key_not_set",
  mode: "complex" | "aggregate",
  districts: string[],
  months: number,
  districtCount?: number,
  requestedMonths?: number,
): RentsPayload {
  return {
    ok: true,
    status,
    mode,
    rents: [],
    ...(mode === "aggregate" ? { suggestions: [] } : {}),
    source: MOLIT_RENT_SOURCE,
    applyUrl: MOLIT_RENT_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    stale: false,
    districts,
    ...(districtCount !== undefined ? { districtCount } : {}),
    months,
    ...(requestedMonths !== undefined ? { requestedMonths } : {}),
    note:
      status === "not_registered"
        ? "아파트 전월세 실거래는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."
        : "전월세 자동 조회 키가 아직 등록되지 않았어요.",
  };
}

async function handleRents(
  request: Request,
  env: Env,
  ctx?: ApiContext,
): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const name = typeof body.value.name === "string" ? body.value.name.trim() : "";
  const mode: "complex" | "aggregate" = name ? "complex" : "aggregate";
  if (mode === "complex" && (name.length < 2 || name.length > 80 || !normalizeAptName(name))) {
    return errorResponse(400, "VALIDATION_ERROR", "단지명을 입력해 주세요. 예: 무학아파트");
  }
  const monthsRaw = body.value.months;
  const requestedMonths =
    monthsRaw === undefined
      ? mode === "complex"
        ? RENT_DEFAULT_MONTHS
        : RENT_AGGREGATE_DEFAULT_MONTHS
      : typeof monthsRaw === "string"
        ? Number.parseInt(monthsRaw, 10)
        : monthsRaw;
  if (
    typeof requestedMonths !== "number" ||
    !Number.isInteger(requestedMonths) ||
    requestedMonths < 1 ||
    requestedMonths > TRADE_MAX_MONTHS
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `조회 기간은 1~${TRADE_MAX_MONTHS}개월 사이여야 합니다.`,
    );
  }
  const budgetRaw = body.value.budgetMan;
  const budgetMan =
    typeof budgetRaw === "number" && Number.isFinite(budgetRaw)
      ? Math.max(0, Math.min(1_000_000, Math.round(budgetRaw)))
      : 0;

  // 지역 확정: 단지 모드는 구 1개. 집계 모드는 시군구 여러 개 또는
  // 시도 전역 전체(sido + districts 비움 / "서울 전역"·"서울 전체").
  // 잘못된 이름은 조용히 빼지 않고 400으로 드러낸다 — 일부 지역만
  // 집계된 결과를 전체인 것처럼 보여주지 않기 위해서다.
  const resolved: { lawdCd: string; district: string }[] = [];
  let wholeSido: Sido | null = null;
  if (mode === "complex") {
    const hit = resolveLawdCd(body.value.district, body.value.address);
    if (!hit) {
      return errorResponse(
        400,
        "DISTRICT_NOT_FOUND",
        "시군구 중 하나를 주소나 지역 이름으로 알려주세요. 예: 관악구 봉천동, 부산 해운대구, 성남 분당구",
      );
    }
    resolved.push(hit);
  } else {
    if (body.value.districts !== undefined && !Array.isArray(body.value.districts)) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        "districts는 지역 이름 배열이어야 합니다. 예: [\"관악구\", \"동작구\"]",
      );
    }
    const rawDistricts = Array.isArray(body.value.districts)
      ? body.value.districts
      : [];
    for (const raw of rawDistricts) {
      if (typeof raw !== "string") continue;
      const label = raw.trim().replace(/\s*(전체)$/, " 전역");
      const sido = sidoFromRegionLabel(label);
      if (sido) {
        wholeSido = sido;
        break;
      }
    }
    if (!wholeSido && rawDistricts.length === 0 && isSido(body.value.sido)) {
      wholeSido = body.value.sido;
    }
    if (wholeSido) {
      for (const entry of entriesForSido(wholeSido)) {
        resolved.push({ district: entry.name, lawdCd: entry.code });
      }
    } else if (rawDistricts.length === 0) {
      return errorResponse(
        400,
        "DISTRICT_NOT_FOUND",
        "전세 집계는 지역을 골라야 해요. 시군구를 여러 개 고르거나 시도 전역으로 알려주세요. 예: 관악구·동작구, 서울 전역",
      );
    } else {
      for (const raw of rawDistricts) {
        const hit = resolveLawdCd(raw);
        if (!hit) {
          return errorResponse(
            400,
            "DISTRICT_NOT_FOUND",
            "지역 이름이 맞는지 확인해 주세요. 예: 관악구, 부산 해운대구, 성남 분당구",
          );
        }
        if (!resolved.some((r) => r.lawdCd === hit.lawdCd)) resolved.push(hit);
      }
      if (resolved.length > RENT_MAX_DISTRICTS) {
        return errorResponse(
          400,
          "VALIDATION_ERROR",
          `지역은 최대 ${RENT_MAX_DISTRICTS}개까지 조회할 수 있습니다.`,
        );
      }
    }
  }
  const districtNames = resolved.map((r) => r.district);
  const displayDistricts = wholeSido
    ? [`${SIDO_LABEL[wholeSido]} 전역`]
    : districtNames;
  // 넓은 집계는 개월을 줄여 시군구·월 호출 총량을 약 50 이내로 묶는다.
  const months =
    mode === "aggregate"
      ? Math.min(requestedMonths, queryMonthsCap(resolved.length, requestedMonths))
      : requestedMonths;
  const requestedDong =
    typeof body.value.dong === "string" && body.value.dong.trim()
      ? body.value.dong.trim()
      : dongFromAddress(body.value.address);
  const scopeKey = wholeSido
    ? `${wholeSido}-all`
    : resolved.map((r) => r.lawdCd).join(",");
  // v2/v3: 갱신요구권·종전 보증금 파싱과 집계 지번 보존이 들어간 응답 형태.
  // 구버전 캐시를 그대로 쓰면 새 필드가 빈 채로 최대 24시간 남는다.
  const cacheKey =
    mode === "complex"
      ? `rents:v2:${resolved[0]?.lawdCd}:${normalizeAptName(name)}:${months}:${requestedDong}`
      : `rents-agg:v3:${scopeKey}:${budgetMan}:${months}`;
  const cached = await readPayloadCache(env, cacheKey, isRentsPayload);
  // requestedMonths는 이번 요청 기준이라 캐시 값으로 덮지 않는다.
  if (cached) return jsonResponse(200, { ...withStaleFlag(cached), requestedMonths });

  // 키가 없어도 월 원본 캐시에 있는 달만으로 답한다. 캐시까지
  // 비어 있으면 아래에서 key_not_set 상태로 드러낸다.
  const serviceKey = env.MOLIT_SERVICE_KEY?.trim() ?? "";
  const normalizedKey = serviceKey ? normalizeServiceKey(serviceKey) : "";
  const dealYmds = recentDealYmds(months);
  const monthOptions = {
    cachePrefix: "rents-month:v1",
    endpoint: MOLIT_RENT_ENDPOINT,
    parse: parseMolitRentsXml,
    validate: isRowsMonthPayload("rents"),
    rowsOf: (payload: MonthPayload) => payload.rents as MolitRent[],
    wrap: (rents: MolitRent[]) => ({
      fetchedAt: new Date().toISOString(),
      rents,
    }),
    concurrency: RENT_CONCURRENCY,
  };
  // 넓은 지역은 일부 구·월만 빠지기 쉬워, 빠진 것만 동시 2개로 한 번
  // 다시 시도한다. 그래도 빠지면 warnings로 드러낸다.
  const outcome = await retryFailedMonths(
    env,
    ctx,
    normalizedKey,
    await fetchDistrictMonths(
      env,
      ctx,
      normalizedKey,
      resolved.flatMap((district) =>
        dealYmds.map((dealYmd) => ({
          lawdCd: district.lawdCd,
          district: district.district,
          dealYmd,
        })),
      ),
      monthOptions,
    ),
    monthOptions,
  );
  const rows = outcome.rows.map((row) => ({
    district: row.district,
    rents: row.rows,
  }));
  const failures = outcome.failures;

  if (rows.length === 0) {
    if (!serviceKey) {
      return jsonResponse(
        200,
        rentsStatusPayload(
          "key_not_set",
          mode,
          displayDistricts,
          months,
          resolved.length,
          requestedMonths,
        ),
      );
    }
    const diagnostic = failures[0]?.diagnostic as TradeUpstreamDiagnostic;
    console.error("rent upstream failed", diagnostic);
    // 키 거부 = 이 API 활용신청 미완료로 보고 신청 안내를 돌려준다.
    if (diagnostic.stage === "auth" || diagnostic.returnReasonCode === "30") {
      return jsonResponse(
        200,
        rentsStatusPayload(
          "not_registered",
          mode,
          displayDistricts,
          months,
          resolved.length,
          requestedMonths,
        ),
      );
    }
    return errorResponse(
      502,
      "RENT_UPSTREAM_ERROR",
      tradeUpstreamMessage(diagnostic),
      {},
      { reason: upstreamFailureReason(diagnostic) },
    );
  }

  const warnings =
    failures.length > 0
      ? {
          failedMonths: failures.length,
          failedDistricts: [
            ...new Set(failures.map((f) => f.task.district)),
          ],
        }
      : undefined;
  const payload: RentsPayload =
    mode === "complex"
      ? (() => {
          const detailed = matchRentsDetailed(
            rows.flatMap((r) => r.rents),
            name,
            RENT_MAX_RESULTS,
            requestedDong,
          );
          return {
            ok: true as const,
            status: "ok" as const,
            mode,
            rents: detailed.rents,
            match: detailed.match,
            source: MOLIT_RENT_SOURCE,
            applyUrl: MOLIT_RENT_APPLY_URL,
            fetchedAt: new Date().toISOString(),
            stale: outcome.staleMonths > 0,
            districts: districtNames,
            districtCount: resolved.length,
            months,
            requestedMonths,
            ...(warnings ? { warnings } : {}),
          };
        })()
      : (() => {
          const suggestions = aggregateRentSuggestions(rows, budgetMan);
          return {
            ok: true as const,
            status: "ok" as const,
            mode,
            rents: [],
            suggestions,
            source: MOLIT_RENT_SOURCE,
            applyUrl: MOLIT_RENT_APPLY_URL,
            fetchedAt: new Date().toISOString(),
            stale: outcome.staleMonths > 0,
            districts: displayDistricts,
            districtCount: resolved.length,
            budgetMan,
            months,
            requestedMonths,
            note:
              "최근 전세 계약이 있는 단지 제안이에요. 지금 전세 매물이 있다는 뜻은 아니에요. 매물은 플랫폼에서 확인해 붙여넣어 주세요." +
              (months < requestedMonths
                ? ` 지역이 넓어 호출량을 줄이려 최근 ${months}개월만 조회했어요.`
                : "") +
              (suggestions.length >= RENT_SUGGESTION_LIMIT
                ? ` 전세 계약이 많은 순으로 ${RENT_SUGGESTION_LIMIT}개 면적형까지만 보여줘요.`
                : ""),
            ...(warnings ? { warnings } : {}),
          };
        })();
  if (failures.length > 0) {
    console.error("rent upstream partial failure", {
      failedMonths: failures.length,
      diagnostic: failures[0],
    });
    // 부분 결과는 캐시하지 않는다.
  } else {
    await writePayloadCache(env, cacheKey, payload);
  }
  return jsonResponse(200, payload);
}

// ── 월세 시군구별 집계 (전월세 실거래에서 월세만 분리) ────────────────────
// POST /api/wolse { sido?: string, districts?: string[], months?: number }
// - districts를 비우면 sido 전역. sido도 비면 검증 오류다(B3). "부산 전역"
//   표기도 받는다. 개별 시군구는 전국 resolveLawdCd로 받되 최대 25개까지다.
// - 호출량 제한(discover 패턴): 3개 지역 이하는 최대 12개월(기본 3),
//   그보다 넓으면 시군구·월 총량 약 50 이내로 개월을 줄이고
//   note·requestedMonths로 드러낸다. 동시 4개.
// - 캐시: 집계 결과 전체(wolse:v2:…)와 구·월 원본(wolse-month:v1:…)을
//   trade_cache에 24시간 둔다. 원본은 집계에 필요한 필드만 줄여 저장해
//   지역 조합을 바꿔 다시 조회해도 공공데이터를 다시 때리지 않는다.
// - 집계 자체는 src/wolse.ts의 순수 함수가 맡는다(테스트 가능하게 분리).
//   부분 실패 결과는 전체 캐시에 넣지 않는다(성공한 구·월 원본만 남는다).

const WOLSE_DEFAULT_MONTHS = 3;
const WOLSE_MAX_MONTHS = 12;
const WOLSE_MAX_DISTRICTS = 25;
const WOLSE_CONCURRENCY = MOLIT_CONCURRENCY;

interface WolsePayload {
  ok: true;
  status: "ok" | "not_registered" | "key_not_set";
  stats: WolseDistrictStat[];
  source: string;
  applyUrl: string;
  fetchedAt: string;
  districts: string[];
  districtCount: number;
  months: number;
  requestedMonths: number;
  note?: string;
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
  warnings?: { failedMonths: number };
}

function isWolsePayload(value: unknown): value is WolsePayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    value.status === "ok" &&
    Array.isArray(value.stats) &&
    typeof value.fetchedAt === "string"
  );
}

interface WolseMonthCachePayload {
  fetchedAt: string;
  rents: WolseRentInput[];
}

function isWolseMonthCachePayload(
  value: unknown,
): value is WolseMonthCachePayload {
  return (
    isPlainObject(value) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value.rents)
  );
}

function wolseStatusPayload(
  status: "not_registered" | "key_not_set",
  districtNames: string[],
  months: number,
  requestedMonths: number,
): WolsePayload {
  return {
    ok: true,
    status,
    stats: aggregateWolseByDistrict(
      districtNames.map((district) => ({ district, rents: [] })),
    ),
    source: MOLIT_RENT_SOURCE,
    applyUrl: MOLIT_RENT_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    stale: false,
    districts: districtNames,
    districtCount: districtNames.length,
    months,
    requestedMonths,
    note:
      status === "not_registered"
        ? "아파트 전월세 실거래는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."
        : "전월세 자동 조회 키가 아직 등록되지 않았어요.",
  };
}

async function handleWolse(
  request: Request,
  env: Env,
  ctx?: ApiContext,
): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  if (body.value.districts !== undefined && !Array.isArray(body.value.districts)) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "districts는 지역 이름 배열이어야 합니다. 예: [\"관악구\", \"동작구\"]",
    );
  }
  const rawDistricts = Array.isArray(body.value.districts)
    ? body.value.districts
    : [];
  const wholeSido = wholeSidoFromRequest(body.value.sido, rawDistricts);
  const resolved: { lawdCd: string; district: string }[] = [];
  if (wholeSido) {
    for (const entry of entriesForSido(wholeSido)) {
      resolved.push({ district: entry.name, lawdCd: entry.code });
    }
  } else {
    for (const raw of rawDistricts) {
      const hit = resolveLawdCd(raw);
      if (!hit) {
        return errorResponse(
          400,
          "DISTRICT_NOT_FOUND",
          "지역 이름이 맞는지 확인해 주세요. 비워 두면 선택 시도 전역으로 조회해요. 예: 관악구, 부산 해운대구, 성남 분당구",
        );
      }
      if (!resolved.some((r) => r.lawdCd === hit.lawdCd)) resolved.push(hit);
    }
    if (resolved.length === 0) {
      return errorResponse(
        400,
        "DISTRICT_NOT_FOUND",
        "지역 이름이 맞는지 확인해 주세요. 비워 두면 선택 시도 전역으로 조회해요. 예: 관악구, 부산 해운대구, 성남 분당구",
      );
    }
    if (resolved.length > WOLSE_MAX_DISTRICTS) {
      return errorResponse(
        400,
        "VALIDATION_ERROR",
        `지역은 최대 ${WOLSE_MAX_DISTRICTS}개까지 조회할 수 있습니다.`,
      );
    }
  }
  const districtNames = resolved.map((r) => r.district);
  const monthsCap = queryMonthsCap(resolved.length, WOLSE_MAX_MONTHS);
  const monthsRaw = body.value.months;
  const requestedMonths =
    monthsRaw === undefined
      ? Math.min(WOLSE_DEFAULT_MONTHS, monthsCap)
      : typeof monthsRaw === "string"
        ? Number.parseInt(monthsRaw, 10)
        : monthsRaw;
  if (
    typeof requestedMonths !== "number" ||
    !Number.isInteger(requestedMonths) ||
    requestedMonths < 1 ||
    requestedMonths > WOLSE_MAX_MONTHS
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `조회 기간은 1~${WOLSE_MAX_MONTHS}개월 사이여야 합니다.`,
    );
  }
  const months = Math.min(requestedMonths, monthsCap);

  const scopeKey = wholeSido
    ? `${wholeSido}-all`
    : resolved.map((r) => r.lawdCd).join(",");
  const cacheKey = `wolse:v2:${scopeKey}:${months}`;
  const cached = await readPayloadCache(env, cacheKey, isWolsePayload);
  // requestedMonths는 이번 요청 기준이라 캐시 값으로 덮지 않는다.
  if (cached) return jsonResponse(200, { ...withStaleFlag(cached), requestedMonths });

  // 키가 없어도 월 원본 캐시에 있는 달만으로 답한다. 캐시까지
  // 비어 있으면 아래에서 key_not_set 상태로 드러낸다.
  const serviceKey = env.MOLIT_SERVICE_KEY?.trim() ?? "";
  const normalizedKey = serviceKey ? normalizeServiceKey(serviceKey) : "";
  const dealYmds = recentDealYmds(months);
  // 집계에 필요한 필드만 남겨 캐시 크기를 줄인다.
  const slim = (rent: MolitRent): WolseRentInput => ({
    depositMan: rent.depositMan,
    monthlyRentMan: rent.monthlyRentMan,
    areaSqm: rent.areaSqm,
    aptNm: rent.aptNm,
    dong: rent.dong,
    contractType: rent.contractType,
  });
  const monthOptions = {
    cachePrefix: "wolse-month:v1",
    // 전세 조회가 받아 둔 rents-month 원본(같은 상류 자료)도 재사용한다(C3).
    altCachePrefix: "rents-month:v1",
    endpoint: MOLIT_RENT_ENDPOINT,
    parse: (xml: string) => {
      const parsed = parseMolitRentsXml(xml);
      return { ...parsed, trades: parsed.trades.map(slim) };
    },
    validate: isRowsMonthPayload("rents"),
    rowsOf: (payload: MonthPayload) => payload.rents as WolseRentInput[],
    altValidate: isRowsMonthPayload("rents"),
    altRowsOf: (payload: MonthPayload) =>
      (payload.rents as MolitRent[]).map(slim),
    wrap: (rents: WolseRentInput[]) => ({
      fetchedAt: new Date().toISOString(),
      rents,
    }),
    concurrency: WOLSE_CONCURRENCY,
  };
  // 시간 초과 등으로 빠진 구·월은 동시 2개로 한 번만 다시 시도한다.
  const outcome = await retryFailedMonths(
    env,
    ctx,
    normalizedKey,
    await fetchDistrictMonths(
      env,
      ctx,
      normalizedKey,
      resolved.flatMap((district) =>
        dealYmds.map((dealYmd) => ({
          lawdCd: district.lawdCd,
          district: district.district,
          dealYmd,
        })),
      ),
      monthOptions,
    ),
    monthOptions,
  );
  const rowsByDistrict = new Map<string, WolseRentInput[]>(
    districtNames.map((district) => [district, []]),
  );
  for (const row of outcome.rows) {
    rowsByDistrict.get(row.district)?.push(...row.rows);
  }
  const succeededTasks = outcome.succeededTasks;
  const failures = outcome.failures;

  if (succeededTasks === 0) {
    if (!serviceKey) {
      return jsonResponse(
        200,
        wolseStatusPayload("key_not_set", districtNames, months, requestedMonths),
      );
    }
    const diagnostic = failures[0]?.diagnostic as TradeUpstreamDiagnostic;
    console.error("wolse upstream failed", diagnostic);
    if (diagnostic.stage === "auth" || diagnostic.returnReasonCode === "30") {
      return jsonResponse(
        200,
        wolseStatusPayload(
          "not_registered",
          districtNames,
          months,
          requestedMonths,
        ),
      );
    }
    return errorResponse(
      502,
      "RENT_UPSTREAM_ERROR",
      tradeUpstreamMessage(diagnostic),
      {},
      { reason: upstreamFailureReason(diagnostic) },
    );
  }

  const payload: WolsePayload = {
    ok: true,
    status: "ok",
    stats: aggregateWolseByDistrict(
      districtNames.map((district) => ({
        district,
        rents: rowsByDistrict.get(district) ?? [],
        // 0건이 실제 0인지 조회 결측인지 화면이 구분할 수 있게 실패 달을 넘긴다.
        totalMonths: dealYmds.length,
        failedMonths: failures.filter((f) => f.task.district === district)
          .length,
      })),
    ),
    source: MOLIT_RENT_SOURCE,
    applyUrl: MOLIT_RENT_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    stale: outcome.staleMonths > 0,
    districts: districtNames,
    districtCount: districtNames.length,
    months,
    requestedMonths,
    note:
      "최근 월세 계약 실거래 집계예요. 지금 월세 매물이 있다는 뜻은 아니에요." +
      (months < requestedMonths
        ? ` 지역이 넓어 호출량을 줄이려 최근 ${months}개월만 조회했어요.`
        : ""),
    ...(failures.length > 0
      ? { warnings: { failedMonths: failures.length } }
      : {}),
  };
  if (failures.length > 0) {
    console.error("wolse upstream partial failure", {
      failedMonths: failures.length,
      diagnostic: failures[0]?.diagnostic,
    });
    // 부분 결과는 전체 캐시에 넣지 않는다. 다음 조회에서 빠진 구·월을 다시 시도한다.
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
  // 단지 정보(건축물대장·공동주택) 조회용 지번 코드. 구버전 캐시에는 없을 수 있다.
  jibun?: string;
  sggCd?: string;
  umdCd?: string;
  bonbun?: string;
  bubun?: string;
  landCd?: string;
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
    // 지번 코드는 코드가 있는 가장 최근 거래에서 가져온다.
    const coded =
      trades.find((t) => t.umdCd && t.bonbun) ?? trades.find((t) => t.jibun) ?? latest;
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
      ...(coded.jibun ? { jibun: coded.jibun } : {}),
      ...(coded.sggCd ? { sggCd: coded.sggCd } : {}),
      ...(coded.umdCd ? { umdCd: coded.umdCd } : {}),
      ...(coded.bonbun ? { bonbun: coded.bonbun } : {}),
      ...(coded.bubun ? { bubun: coded.bubun } : {}),
      ...(coded.landCd ? { landCd: coded.landCd } : {}),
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
  /** 표시용 지역. 전역이면 ["부산 전역"]처럼 시도 전역 라벨 하나. */
  districts: string[];
  districtCount?: number;
  budgetMan: number;
  months: number;
  note: string;
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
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

const DISCOVER_DEFAULT_MONTHS = 6;
const DISCOVER_MAX_MONTHS = 12;
/** 공공데이터 동시 호출 상한(MOLIT_CONCURRENCY와 같은 값). */
const DISCOVER_CONCURRENCY = MOLIT_CONCURRENCY;
const DISCOVER_SUGGESTION_LIMIT = 30;

interface DiscoverMonthCachePayload {
  fetchedAt: string;
  trades: MolitTrade[];
}

function isDiscoverMonthCachePayload(
  value: unknown,
): value is DiscoverMonthCachePayload {
  return (
    isPlainObject(value) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value.trades)
  );
}

async function handleDiscover(
  request: Request,
  env: Env,
  ctx?: ApiContext,
): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const rawDistricts = Array.isArray(body.value.districts) ? body.value.districts : [];
  // 시도 전역: body.sido(id) 또는 "부산 전역" 표기. 둘 다 없으면 검증 오류(B3).
  // 전국 일괄 조회는 받지 않는다 — 전역은 선택 시도까지만이다.
  const wholeSido = wholeSidoFromRequest(body.value.sido, rawDistricts);
  const resolved: { lawdCd: string; district: string }[] = [];
  if (wholeSido) {
    for (const entry of entriesForSido(wholeSido)) {
      resolved.push({ district: entry.name, lawdCd: entry.code });
    }
  } else {
    for (const raw of rawDistricts) {
      const hit = resolveLawdCd(raw);
      if (hit && !resolved.some((r) => r.lawdCd === hit.lawdCd)) resolved.push(hit);
    }
    if (resolved.length === 0) {
      return errorResponse(
        400,
        "DISTRICT_NOT_FOUND",
        "지역 이름이 맞는지 확인해 주세요. 비워 두면 선택 시도 전역으로 조회해요. 예: 관악구, 부산 해운대구, 성남 분당구",
      );
    }
  }
  const districts = resolved;
  const budgetRaw = body.value.budgetMan;
  const budgetMan =
    typeof budgetRaw === "number" && Number.isFinite(budgetRaw)
      ? Math.max(0, Math.min(1_000_000, Math.round(budgetRaw)))
      : 0;
  const monthsRaw = body.value.months;
  const requestedMonths =
    monthsRaw === undefined ? DISCOVER_DEFAULT_MONTHS : monthsRaw;
  if (
    typeof requestedMonths !== "number" ||
    !Number.isInteger(requestedMonths) ||
    requestedMonths < 1 ||
    requestedMonths > DISCOVER_MAX_MONTHS
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      `조회 기간은 1~${DISCOVER_MAX_MONTHS}개월 사이여야 합니다.`,
    );
  }
  // 시도 전역을 그대로 때리지 않는다. 시군구·월 총량 약 50 이내로 개월을
  // 줄이고(서울 25×2, 경기 47×1) 결과는 예산 중앙값으로 좁힌다
  // (aggregateDiscoverTrades). 시군구·월 원본은 D1 캐시라 재조회는 싸다.
  // 운영 실측: 서울 전역 3개월·동시 4개는 약 20초에 일부 월이 시간 초과됐다.
  const wide = districts.length > 3;
  const months = Math.min(
    requestedMonths,
    queryMonthsCap(districts.length, DISCOVER_MAX_MONTHS),
  );

  const scopeKey = wholeSido
    ? `${wholeSido}-all`
    : districts.map((d) => d.lawdCd).join(",");
  const cacheKey = `discover:codes2:${scopeKey}:${budgetMan}:${months}`;
  const cached = await readPayloadCache(env, cacheKey, isDiscoverPayload);
  if (cached) return jsonResponse(200, withStaleFlag(cached));

  // 키가 없어도 월 원본 캐시(trades·remndr와 공유)에 있는 달만으로
  // 답한다. 캐시까지 비어 있으면 아래에서 503으로 드러낸다.
  const serviceKey = env.MOLIT_SERVICE_KEY?.trim() ?? "";
  const normalizedKey = serviceKey ? normalizeServiceKey(serviceKey) : "";
  const dealYmds = recentDealYmds(months);
  const monthOptions = {
    cachePrefix: "discover-month:codes1",
    endpoint: MOLIT_ENDPOINT,
    parse: parseMolitTradesXml,
    validate: isRowsMonthPayload("trades"),
    rowsOf: (payload: MonthPayload) => payload.trades as MolitTrade[],
    wrap: (trades: MolitTrade[]) => ({
      fetchedAt: new Date().toISOString(),
      trades,
    }),
    concurrency: DISCOVER_CONCURRENCY,
  };
  // 시간 초과로 빠진 구·월은 동시 2개로 한 번만 다시 시도한다.
  // 전역 조회에서 한 달치가 통째로 빠지는 것을 막기 위해서다.
  const outcome = await retryFailedMonths(
    env,
    ctx,
    normalizedKey,
    await fetchDistrictMonths(
      env,
      ctx,
      normalizedKey,
      districts.flatMap((district) =>
        dealYmds.map((dealYmd) => ({
          lawdCd: district.lawdCd,
          district: district.district,
          dealYmd,
        })),
      ),
      monthOptions,
    ),
    monthOptions,
  );
  const rows = outcome.rows.map((row) => ({
    district: row.district,
    trades: row.rows,
  }));
  const failures = outcome.failures;

  if (rows.length === 0) {
    if (!serviceKey) {
      return errorResponse(
        503,
        "TRADE_KEY_NOT_SET",
        "실거래 자동 조회 키가 아직 등록되지 않았어요. 검색어로 플랫폼에서 직접 찾아 붙여넣어 주세요.",
      );
    }
    const diagnostic = failures[0].diagnostic as TradeUpstreamDiagnostic;
    console.error("discover upstream failed", diagnostic);
    return errorResponse(502, "TRADE_UPSTREAM_ERROR", tradeUpstreamMessage(diagnostic), {}, {
      reason: upstreamFailureReason(diagnostic),
    });
  }
  const payload: DiscoverPayload = {
    ok: true,
    suggestions: aggregateDiscoverTrades(rows, budgetMan, DISCOVER_SUGGESTION_LIMIT),
    source: MOLIT_SOURCE,
    fetchedAt: new Date().toISOString(),
    stale: outcome.staleMonths > 0,
    districts: wholeSido ? [`${SIDO_LABEL[wholeSido]} 전역`] : districts.map((d) => d.district),
    districtCount: districts.length,
    budgetMan,
    months,
    note:
      "최근 실거래가 있는 단지 제안이에요. 지금 매물이 있다는 뜻은 아니에요. 호가는 플랫폼에서 확인해 붙여넣어 주세요." +
      (wide && requestedMonths > months
        ? ` 지역이 넓어 호출량을 줄이려 최근 ${months}개월만 조회했어요.`
        : ""),
    ...(failures.length > 0 ? { warnings: { failedMonths: failures.length } } : {}),
  };
  if (failures.length === 0) await writePayloadCache(env, cacheKey, payload);
  return jsonResponse(200, payload);
}

// ── 무순위 분양가 비교 (POST /api/remndr-compare) ─────────────────────────
// 무순위 공고 1건의 분양가를 최근 실거래와 견준다. 목록 일괄 조회는 하지
// 않는다 — 카드가 화면에 보일 때·상세를 열 때만 클라이언트가 1건씩 부른다.
// 원본은 기존 월 단위 캐시를 그대로 재사용한다(매매 discover-month,
// 전월세 rents-month). 같은 시군구의 다른 기능이 이미 받아 둔 달은
// 공공데이터를 다시 부르지 않는다.
//
// 비교 기준은 셋뿐이다. 시군구 전체 중앙값은 동네·연식 차이가 커서 쓰지
// 않고, 공시가격은 세금 기준이라 시세 비교에 쓰지 않는다.
//  1) 같은 단지 최근 12개월 매매 (단지명 정확 일치, 전용면적 ±3㎡)
//  2) 같은 법정동 인근 단지 최근 6개월 매매 (면적 ±3㎡, 단지별 중앙값)
//  3) 전세 보증금 최근 6개월 (같은 단지 우선, 없으면 같은 동 인근 단지)
// 기준 거래가 없으면 없는 대로 돌려준다 — 숫자를 만들지 않는다.

/**
 * 비교용 법정동 추출. dongFromAddress가 못 잡는 표기를 보완한다.
 * - "문래동3가"처럼 동 뒤에 숫자+가가 붙는 법정동은 그대로 둔다.
 * - "초량3동"처럼 행정동 번호가 붙으면 법정동 "초량동"으로 바꾼다.
 * - 괄호 안 지번 동("(장림동 1154번지)")도 잡는다.
 * - 도로명만 있는 주소("장현천로155")는 빈 문자열 — 동네를 지어내지 않는다.
 */
export function dongForCompare(address: unknown): string {
  if (typeof address !== "string") return "";
  const text = address.replace(/\s+/g, " ");
  // 동N가 (문래동3가) — 법정동 이름 자체에 숫자가 들어간다.
  const ga = text.match(/([가-힣]{1,6}동\d+가)(?=[\s,·)]|$)/);
  if (ga) return ga[1] as string;
  // 행정동 번호 (초량3동) → 법정동 (초량동). 건물 동(101동)은 숫자
  // 시작이라 걸리지 않는다.
  const admin = text.match(/([가-힣]{1,6})\d+동(?=[\s,·)]|$)/);
  if (admin && !/^(동향|공동|이동|자동)$/.test(`${admin[1]}동`)) {
    return `${admin[1]}동`;
  }
  const plain = [...text.matchAll(/([가-힣]{1,6}동)(?=[\s,·)]|$)/g)]
    .map((m) => m[1] as string)
    .find((d) => !/^(동향|공동|이동|자동)$/.test(d));
  return plain ?? "";
}

export interface RemndrCompareHouseType {
  type: string;
  households: number | null;
  topAmountMan: number | null;
}

export interface RemndrCompareBasis {
  /** 기준 단지명 (실거래 원문 표기) */
  name: string;
  dong: string;
  buildYear: number | null;
  /** 중앙값을 낸 거래 건수 */
  count: number;
  medianMan: number;
  minMan: number;
  maxMan: number;
  latestDate: string;
  /** 조회 기간(개월) */
  months: number;
}

export interface RemndrCompareResult {
  /** 대표 주택형(세대수 가장 많은 형, 없으면 첫 형) */
  areaSqm: number;
  /** 대표 면적 ±3㎡ 주택형들의 분양최고금액 범위(만원) */
  priceMinMan: number;
  priceMaxMan: number;
  /** 주소·같은 단지 거래에서 확인한 법정동. 모르면 "" */
  dong: string;
  /** 같은 단지 매매 기준. 없으면 null */
  same: RemndrCompareBasis | null;
  /** 같은 동 인근 단지 매매 기준(준공 5년 이내 먼저, 최대 3곳) */
  nearby: RemndrCompareBasis[];
  /** 전세 보증금 기준. kind로 같은 단지/인근 단지를 구분한다 */
  jeonse: (RemndrCompareBasis & { kind: "same" | "nearby" }) | null;
}

const REMNDR_AREA_TOLERANCE_SQM = 3;
const REMNDR_SAME_MONTHS = 12;
const REMNDR_NEARBY_MONTHS = 6;
const REMNDR_JEONSE_MONTHS = 6;
/** 거래가 이 건수보다 적으면 시세로 말하지 않는다("아직 몰라요"). */
export const REMNDR_MIN_TRADES = 3;
/** 인근 대표 단지는 준공 이 연수 이내를 먼저 고른다. */
const REMNDR_NEARBY_NEW_YEARS = 5;

/** 주택형 코드("084.9807B") 앞 숫자가 전용면적이다. 못 읽으면 0. */
export function areaSqmFromHouseType(type: string): number {
  const match = type.trim().match(/^(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const area = Number.parseFloat(match[1] as string);
  return Number.isFinite(area) && area > 0 ? area : 0;
}

function basisFromTrades(
  trades: MolitTrade[],
  months: number,
): RemndrCompareBasis | null {
  // 1~2건은 가운데값이 크게 흔들려 시세라고 말하지 않는다.
  if (trades.length < REMNDR_MIN_TRADES) return null;
  const sorted = [...trades].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0] as MolitTrade;
  const prices = trades.map((t) => t.priceMan);
  return {
    name: latest.aptNm,
    dong: latest.dong,
    buildYear: latest.buildYear,
    count: trades.length,
    medianMan: medianOf(prices),
    minMan: Math.min(...prices),
    maxMan: Math.max(...prices),
    latestDate: latest.date,
    months,
  };
}

/**
 * 무순위 비교 계산(순수 함수). trades는 최근 12개월, rents는 최근 6개월
 * 시군구 원본을 받는다. 기간 필터는 여기서 다시 건다 — 캐시 원본이
 * 어느 달까지인지에 기대지 않는다.
 */
export function buildRemndrCompare(input: {
  name: string;
  address: string;
  houseTypes: RemndrCompareHouseType[];
  trades: MolitTrade[];
  rents: MolitRent[];
  now?: Date;
}): RemndrCompareResult | null {
  const priced = input.houseTypes
    .map((h) => ({
      ...h,
      areaSqm: areaSqmFromHouseType(h.type),
    }))
    .filter(
      (h) =>
        h.areaSqm > 0 &&
        h.topAmountMan !== null &&
        h.topAmountMan > 0,
    ) as (RemndrCompareHouseType & { areaSqm: number; topAmountMan: number })[];
  if (priced.length === 0) return null;
  // 대표 주택형: 세대수가 가장 많은 형. 세대수를 모르면 첫 형.
  const representative = [...priced].sort(
    (a, b) => (b.households ?? -1) - (a.households ?? -1),
  )[0] as (typeof priced)[number];
  const areaSqm = representative.areaSqm;
  const sameAreaPrices = priced
    .filter((h) => Math.abs(h.areaSqm - areaSqm) <= REMNDR_AREA_TOLERANCE_SQM)
    .map((h) => h.topAmountMan);

  const now = input.now ?? new Date();
  const cutoff = (months: number) => {
    const d = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    d.setUTCMonth(d.getUTCMonth() - months);
    return d.toISOString().slice(0, 10);
  };
  const query = normalizeAptName(input.name);
  const areaOk = (area: number) =>
    area > 0 && Math.abs(area - areaSqm) <= REMNDR_AREA_TOLERANCE_SQM;

  // 직거래는 가족·특수관계 거래가 섞일 수 있어 시세에서 뺀다.
  // 해제 거래는 파싱 단계에서 이미 빠진다(cdealType=O).
  const usableTrades = input.trades.filter((t) => t.dealingGbn !== "직거래");

  // 1) 같은 단지: 단지명 정확 일치만 같은 단지라고 말한다. 부분 일치는
  // 다른 단지일 수 있어 인근 비교에도 넣지 않는다(같은 동이면 아래
  // 인근 목록에 자기 이름으로 드러나는 편이 정직하다).
  const sameTrades = usableTrades.filter(
    (t) =>
      normalizeAptName(t.aptNm) === query &&
      areaOk(t.areaSqm) &&
      t.date >= cutoff(REMNDR_SAME_MONTHS),
  );
  const same = basisFromTrades(sameTrades, REMNDR_SAME_MONTHS);

  // 법정동: 주소에서 먼저 읽고, 도로명 주소라 못 읽으면 같은 단지의
  // 매매·전월세 기록에 적힌 동으로 채운다(C1). e편한세상 시흥장현처럼
  // 같은 단지 전세 기준에는 동(군자동)이 있는데 주소에서 못 읽어 인근
  // 탐색을 통째로 건너뛰던 경우를 막는다. 동을 알아내는 데만 쓰고
  // 가격 기준(거래 건수·면적·기간)은 그대로다. 같은 이름이 여러 동에
  // 있으면 기록이 가장 많은 동을 고르고, 동률이면 최근 기록의 동이다.
  // 직거래·다른 면적·월세 기록도 동 확인에는 쓴다(가격에는 안 쓴다).
  const sameNameDong = (): string => {
    const tally = new Map<string, { count: number; latest: string }>();
    const add = (dong: string, date: string) => {
      if (!dong) return;
      const entry = tally.get(dong) ?? { count: 0, latest: "" };
      entry.count += 1;
      if (date > entry.latest) entry.latest = date;
      tally.set(dong, entry);
    };
    for (const t of input.trades) {
      if (normalizeAptName(t.aptNm) === query) add(t.dong, t.date);
    }
    for (const r of input.rents) {
      if (normalizeAptName(r.aptNm) === query) add(r.dong, r.date);
    }
    return (
      [...tally.entries()].sort(
        (a, b) =>
          b[1].count - a[1].count || b[1].latest.localeCompare(a[1].latest),
      )[0]?.[0] ?? ""
    );
  };
  const dong =
    dongForCompare(input.address) || same?.dong || sameNameDong();

  // 2) 인근 단지: 같은 동네, 최근 6개월, 단지별 중앙값.
  // 문래동3가·문래동5가처럼 동 뒤 숫자+가가 붙은 법정동은 같은 동
  // (문래동)으로 묶는다. 기준 단지의 실제 동은 결과에 그대로 병기한다.
  const dongGroup = (value: string) => value.replace(/\d+가$/, "");
  const nearbyGroups = new Map<string, MolitTrade[]>();
  if (dong) {
    for (const trade of usableTrades) {
      if (dongGroup(trade.dong) !== dongGroup(dong)) continue;
      if (normalizeAptName(trade.aptNm) === query) continue;
      if (!areaOk(trade.areaSqm)) continue;
      if (trade.date < cutoff(REMNDR_NEARBY_MONTHS)) continue;
      const key = normalizeAptName(trade.aptNm);
      const group = nearbyGroups.get(key) ?? [];
      group.push(trade);
      nearbyGroups.set(key, group);
    }
  }
  // 대표 단지는 준공 5년 이내를 먼저 고른다. 신축 분양가와 견줄 때
  // 거래가 많은 구축 단지가 대표로 잡히면 연식 차이만큼 왜곡된다.
  // 같은 그룹 안에서는 최근 준공 → 거래 많은 순 → 최근 거래 순.
  const nowYear = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear();
  const isNewer = (b: RemndrCompareBasis) =>
    b.buildYear !== null && nowYear - b.buildYear <= REMNDR_NEARBY_NEW_YEARS;
  const nearby = [...nearbyGroups.values()]
    .map((group) => basisFromTrades(group, REMNDR_NEARBY_MONTHS))
    .filter((b): b is RemndrCompareBasis => b !== null)
    .sort(
      (a, b) =>
        Number(isNewer(b)) - Number(isNewer(a)) ||
        (b.buildYear ?? 0) - (a.buildYear ?? 0) ||
        b.count - a.count ||
        b.latestDate.localeCompare(a.latestDate),
    )
    .slice(0, 3);

  // 3) 전세 보증금: 월세 없는 계약만. 갱신 계약은 보증금이 과거 수준일
  // 수 있어 신규 계약이 있으면 신규만으로 중앙값을 낸다.
  const jeonseBasis = (
    rents: MolitRent[],
    kind: "same" | "nearby",
  ): RemndrCompareResult["jeonse"] => {
    const fresh = rents.filter((r) => r.contractType !== "갱신");
    const used = fresh.length > 0 ? fresh : rents;
    if (used.length < REMNDR_MIN_TRADES) return null;
    const sorted = [...used].sort((a, b) => b.date.localeCompare(a.date));
    const latest = sorted[0] as MolitRent;
    const deposits = used.map((r) => r.depositMan);
    return {
      kind,
      name: latest.aptNm,
      dong: latest.dong,
      buildYear: latest.buildYear,
      count: used.length,
      medianMan: medianOf(deposits),
      minMan: Math.min(...deposits),
      maxMan: Math.max(...deposits),
      latestDate: latest.date,
      months: REMNDR_JEONSE_MONTHS,
    };
  };
  const jeonsePool = input.rents.filter(
    (r) =>
      r.monthlyRentMan === 0 &&
      areaOk(r.areaSqm) &&
      r.date >= cutoff(REMNDR_JEONSE_MONTHS),
  );
  let jeonse = jeonseBasis(
    jeonsePool.filter((r) => normalizeAptName(r.aptNm) === query),
    "same",
  );
  if (!jeonse && dong) {
    const groups = new Map<string, MolitRent[]>();
    for (const rent of jeonsePool) {
      if (dongGroup(rent.dong) !== dongGroup(dong)) continue;
      if (normalizeAptName(rent.aptNm) === query) continue;
      const key = normalizeAptName(rent.aptNm);
      const group = groups.get(key) ?? [];
      group.push(rent);
      groups.set(key, group);
    }
    for (const group of [...groups.values()].sort(
      (a, b) => b.length - a.length,
    )) {
      jeonse = jeonseBasis(group, "nearby");
      if (jeonse) break;
    }
  }

  return {
    areaSqm,
    priceMinMan: Math.min(...sameAreaPrices),
    priceMaxMan: Math.max(...sameAreaPrices),
    dong,
    same,
    nearby,
    jeonse,
  };
}

interface RemndrComparePayload {
  ok: true;
  compare: RemndrCompareResult | null;
  source: string;
  fetchedAt: string;
  district: string;
  warnings?: { failedMonths: number };
}

function isRemndrComparePayload(
  value: unknown,
): value is RemndrComparePayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    typeof value.fetchedAt === "string" &&
    (value.compare === null || isPlainObject(value.compare))
  );
}

/**
 * 시군구·월 원본을 기존 월 캐시에서 읽고, 없으면 받아서 채운다.
 * 매매는 discover-month, 전월세는 rents-month 캐시를 공유한다.
 */
async function fetchMonthRows<T>(
  env: Env,
  normalizedKey: string,
  lawdCd: string,
  dealYmds: string[],
  cachePrefix: string,
  endpoint: string,
  parse: (xml: string) => MolitXmlResult<T>,
  validate: (value: unknown) => value is { fetchedAt: string } & Record<string, unknown>,
  rowsOf: (payload: { fetchedAt: string } & Record<string, unknown>) => T[],
  wrap: (rows: T[]) => { fetchedAt: string } & Record<string, unknown>,
): Promise<{ rows: T[]; failures: TradeUpstreamDiagnostic[] }> {
  // stale 표기가 없는 화면이라 SWR 없이 신선한 원본만 쓴다(ctx 미전달).
  const outcome = await fetchDistrictMonths(
    env,
    undefined,
    normalizedKey,
    dealYmds.map((dealYmd) => ({ lawdCd, district: "", dealYmd })),
    {
      cachePrefix,
      endpoint,
      parse,
      validate,
      rowsOf,
      wrap,
      concurrency: 4,
    },
  );
  return {
    rows: outcome.rows.flatMap((row) => row.rows),
    failures: outcome.failures.map((failure) => failure.diagnostic),
  };
}

async function handleRemndrCompare(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const name = typeof body.value.name === "string" ? body.value.name.trim() : "";
  const address =
    typeof body.value.address === "string" ? body.value.address.trim() : "";
  if (name.length < 2 || name.length > 80 || !normalizeAptName(name)) {
    return errorResponse(400, "VALIDATION_ERROR", "단지명을 입력해 주세요.");
  }
  const rawTypes = Array.isArray(body.value.houseTypes)
    ? body.value.houseTypes.slice(0, 12)
    : [];
  const houseTypes: RemndrCompareHouseType[] = rawTypes
    .filter(isPlainObject)
    .map((h) => ({
      type: typeof h.type === "string" ? h.type.slice(0, 24) : "",
      households:
        typeof h.households === "number" && Number.isFinite(h.households)
          ? Math.max(0, Math.round(h.households))
          : null,
      topAmountMan:
        typeof h.topAmountMan === "number" &&
        Number.isFinite(h.topAmountMan) &&
        h.topAmountMan > 0
          ? Math.round(h.topAmountMan)
          : null,
    }))
    .filter((h) => h.type && h.topAmountMan !== null);
  if (houseTypes.length === 0) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "주택형별 분양가가 있어야 비교할 수 있어요.",
    );
  }
  const resolved = resolveLawdCd(body.value.district, address);
  if (!resolved) {
    return errorResponse(
      400,
      "DISTRICT_NOT_FOUND",
      "주소로 시군구를 찾지 못했어요.",
    );
  }

  const typeKey = houseTypes
    .map((h) => `${h.type}:${h.topAmountMan}`)
    .join(",");
  const cacheKey =
    // v4: 같은 단지 전월세 기록의 동 재사용(C1) 전 캐시(dong:"")를 버린다.
    `remndr-compare:v4:${resolved.lawdCd}:${normalizeAptName(name)}:${dongForCompare(address)}:${typeKey}`;
  const cached = await readPayloadCache(env, cacheKey, isRemndrComparePayload);
  if (cached) return jsonResponse(200, cached);

  // 키가 없어도 월 캐시에 원본이 있으면 그 범위에서 비교한다.
  // 캐시까지 비어 있으면 아래에서 503으로 드러낸다.
  const serviceKey = env.MOLIT_SERVICE_KEY?.trim() ?? "";
  const normalizedKey = serviceKey ? normalizeServiceKey(serviceKey) : "";

  // 매매(12개월)와 전세(6개월)는 서로 독립이라 병렬로 받는다(C3).
  // 전에는 순차라 콜드에서 두 구간 시간이 그대로 더해졌다.
  const [tradeResult, rentResult] = await Promise.all([
    fetchMonthRows<MolitTrade>(
      env,
      normalizedKey,
      resolved.lawdCd,
      recentDealYmds(REMNDR_SAME_MONTHS),
      "discover-month:codes1",
      MOLIT_ENDPOINT,
      parseMolitTradesXml,
      isDiscoverMonthCachePayload as (
        value: unknown,
      ) => value is { fetchedAt: string } & Record<string, unknown>,
      (payload) => (payload as DiscoverMonthCachePayload).trades,
      (trades) => ({ fetchedAt: new Date().toISOString(), trades }),
    ),
    fetchMonthRows<MolitRent>(
      env,
      normalizedKey,
      resolved.lawdCd,
      recentDealYmds(REMNDR_JEONSE_MONTHS),
      "rents-month:v1",
      MOLIT_RENT_ENDPOINT,
      parseMolitRentsXml,
      isRentsMonthCachePayload as (
        value: unknown,
      ) => value is { fetchedAt: string } & Record<string, unknown>,
      (payload) => (payload as RentsMonthCachePayload).rents,
      (rents) => ({ fetchedAt: new Date().toISOString(), rents }),
    ),
  ]);
  if (tradeResult.rows.length === 0 && tradeResult.failures.length > 0) {
    if (!normalizedKey) {
      return errorResponse(
        503,
        "TRADE_KEY_NOT_SET",
        "실거래 자동 조회 키가 아직 등록되지 않았어요.",
      );
    }
    const diagnostic = tradeResult.failures[0] as TradeUpstreamDiagnostic;
    console.error("remndr compare upstream failed", diagnostic);
    return errorResponse(
      502,
      "TRADE_UPSTREAM_ERROR",
      tradeUpstreamMessage(diagnostic),
      {},
      { reason: upstreamFailureReason(diagnostic) },
    );
  }
  // 전세는 보조 기준이라 실패해도 매매 비교는 그대로 보여준다.
  const compare = buildRemndrCompare({
    name,
    address,
    houseTypes,
    trades: tradeResult.rows,
    rents: rentResult.rows,
  });
  const failedMonths =
    tradeResult.failures.length + rentResult.failures.length;
  const payload: RemndrComparePayload = {
    ok: true,
    compare,
    source: `${MOLIT_SOURCE} · ${MOLIT_RENT_SOURCE}`,
    fetchedAt: new Date().toISOString(),
    district: resolved.district,
    ...(failedMonths > 0 ? { warnings: { failedMonths } } : {}),
  };
  // 부분 실패 결과는 캐시하지 않는다. 다음 조회에서 빠진 달을 다시 시도한다.
  if (failedMonths === 0) await writePayloadCache(env, cacheKey, payload);
  return jsonResponse(200, payload);
}

// ── 단지 정보 (건축물대장 총괄표제부 + 공동주택 기본정보 K-apt) ─────────────
// 같은 공공데이터포털 일반 인증키(MOLIT_SERVICE_KEY)를 재사용한다. 다만
// 활용신청은 API별로 따로라, 미신청 API는 키를 거부한다(403 또는
// SERVICE_KEY_IS_NOT_REGISTERED). 그 상태를 일반 오류와 구분해
// status="not_registered"로 돌려주고, 진단 코드는 화면에 노출하지 않는다.
// 한쪽만 실패하면 다른 쪽 정보는 그대로 보여준다(부분 실패 허용).
// 데이터셋: 건축물대장 15134735, 공동주택 단지목록 15057332, 기본정보 15058453.

const BUILDING_RECAP_ENDPOINT =
  "https://apis.data.go.kr/1613000/BldRgstHubService/getBrRecapTitleInfo";
const BUILDING_TITLE_ENDPOINT =
  "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo";
const KAPT_LIST_ENDPOINT =
  "https://apis.data.go.kr/1613000/AptListService4/getLegaldongAptList4";
const KAPT_BASS_ENDPOINT =
  "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusBassInfoV5";
const KAPT_DTL_ENDPOINT =
  "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusDtlInfoV5";
const COMPLEX_SOURCE = "국토교통부 공공데이터 (건축물대장·공동주택 기본정보)";
const COMPLEX_FETCH_TIMEOUT_MS = 8_000;

/** ok: 정보 있음 / not_registered: 활용신청 필요 / not_found: 자료 없음 / error: 일시 오류 / skipped: 입력 부족으로 조회 안 함 */
export type ComplexSourceStatus =
  | "ok"
  | "not_registered"
  | "not_found"
  | "error"
  | "skipped";

export interface ComplexInfo {
  households: number | null; // 세대수
  buildings: number | null; // 동수
  parkingTotal: number | null; // 총 주차대수
  parkingGround: number | null; // 지상 주차 (K-apt 상세)
  parkingUnderground: number | null; // 지하 주차 (K-apt 상세)
  parkingPerHousehold: number | null; // 세대당 주차 (계산값, 소수 2자리)
  useApprovalDate: string | null; // 사용승인일 YYYY-MM-DD (또는 YYYY-MM)
  heating: string | null; // 난방 방식 (K-apt)
  corridorType: string | null; // 복도 유형 (K-apt)
  builder: string | null; // 시공사 (K-apt)
  maxFloor: number | null; // 최고층 (K-apt)
  elevators: number | null; // 승강기 수 (K-apt 상세)
  floorAreaRatio: number | null; // 용적률 % (건축물대장)
  buildingCoverageRatio: number | null; // 건폐율 % (건축물대장)
  landAreaSqm: number | null; // 대지면적 ㎡ (건축물대장)
  totalFloorAreaSqm: number | null; // 연면적 ㎡ (건축물대장)
  mainPurpose: string | null; // 주용도 (건축물대장)
}

const emptyComplexInfo = (): ComplexInfo => ({
  households: null,
  buildings: null,
  parkingTotal: null,
  parkingGround: null,
  parkingUnderground: null,
  parkingPerHousehold: null,
  useApprovalDate: null,
  heating: null,
  corridorType: null,
  builder: null,
  maxFloor: null,
  elevators: null,
  floorAreaRatio: null,
  buildingCoverageRatio: null,
  landAreaSqm: null,
  totalFloorAreaSqm: null,
  mainPurpose: null,
});

export interface PublicDataItems {
  items: Record<string, string>[];
  resultCode: string | null;
  errorCode: string | null; // cmmMsgHeader/returnReasonCode
  errorText: string; // errMsg·returnAuthMsg·resultMsg 합본 (분류용, 노출 금지)
}

function stringRecord(value: unknown): Record<string, string> | null {
  if (!isPlainObject(value)) return null;
  const record: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string") record[key] = raw.trim();
    else if (typeof raw === "number" && Number.isFinite(raw)) record[key] = String(raw);
  }
  return record;
}

/**
 * 공공데이터 응답(XML 또는 JSON)에서 item 목록과 헤더 코드를 뽑는다.
 * 건축물대장은 _type=json 빈 응답 사례가 있어 XML로 부르고, K-apt는
 * JSON으로 부르되 XML이 와도 읽을 수 있게 양쪽 다 파싱한다.
 */
export function parsePublicDataItems(body: string): PublicDataItems {
  const text = body.trim();
  if (text.startsWith("{")) {
    try {
      const root: unknown = JSON.parse(text);
      if (isPlainObject(root)) {
        const cmm = isPlainObject(root.OpenAPI_ServiceResponse)
          ? root.OpenAPI_ServiceResponse.cmmMsgHeader
          : null;
        if (isPlainObject(cmm)) {
          return {
            items: [],
            resultCode: null,
            errorCode: typeof cmm.returnReasonCode === "string" ? cmm.returnReasonCode : null,
            errorText: [cmm.errMsg, cmm.returnAuthMsg]
              .filter((v): v is string => typeof v === "string")
              .join(" "),
          };
        }
        const response = isPlainObject(root.response) ? root.response : root;
        const header = isPlainObject(response.header) ? response.header : {};
        const bodyObj = isPlainObject(response.body) ? response.body : {};
        const itemsNode = isPlainObject(bodyObj.items) ? bodyObj.items : null;
        const rawItems = itemsNode ? itemsNode.item : (bodyObj.item ?? bodyObj.items);
        const list = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
        return {
          items: list
            .map(stringRecord)
            .filter((r): r is Record<string, string> => r !== null),
          resultCode:
            typeof header.resultCode === "string"
              ? header.resultCode
              : typeof header.resultCode === "number"
                ? String(header.resultCode)
                : null,
          errorCode: null,
          errorText: typeof header.resultMsg === "string" ? header.resultMsg : "",
        };
      }
    } catch {
      // JSON 파싱 실패 시 아래 XML 경로로 떨어진다.
    }
  }
  const items: Record<string, string>[] = [];
  for (const itemMatch of text.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const record: Record<string, string> = {};
    for (const fieldMatch of (itemMatch[1] ?? "").matchAll(
      /<([A-Za-z][\w]*)>([\s\S]*?)<\/\1>/g,
    )) {
      record[fieldMatch[1] as string] = decodeXmlEntities(fieldMatch[2] ?? "");
    }
    items.push(record);
  }
  return {
    items,
    resultCode: xmlField(text, "resultCode") || null,
    errorCode: xmlField(text, "returnReasonCode") || null,
    errorText: [
      xmlField(text, "errMsg"),
      xmlField(text, "returnAuthMsg"),
      xmlField(text, "resultMsg"),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** 활용신청 미완료로 키가 거부된 응답인가. 진단 코드는 분류에만 쓴다. */
export function isNotRegisteredResponse(
  httpStatus: number | null,
  parsed: PublicDataItems,
): boolean {
  if (httpStatus === 401 || httpStatus === 403) return true;
  if (parsed.errorCode === "30") return true; // SERVICE_KEY_IS_NOT_REGISTERED_ERROR
  return /SERVICE_KEY_IS_NOT_REGISTERED|SERVICE_ACCESS_DENIED|등록되지 않은 인증키|인증키가 유효하지|활용신청/.test(
    parsed.errorText,
  );
}

function positiveNumber(text: string | undefined): number | null {
  if (!text) return null;
  const value = Number.parseFloat(text.replace(/[,\s]/g, ""));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function positiveInt(text: string | undefined): number | null {
  const value = positiveNumber(text);
  return value === null ? null : Math.round(value);
}

function nonEmpty(text: string | undefined): string | null {
  const value = (text ?? "").trim();
  return value && value !== "-" ? value : null;
}

/** "19980315" → "1998-03-15", "199803" → "1998-03". 형식이 다르면 null. */
export function formatUseApprovalDate(text: string | undefined): string | null {
  const digits = (text ?? "").replace(/\D/g, "");
  if (/^\d{8}$/.test(digits)) {
    const month = Number(digits.slice(4, 6));
    const day = Number(digits.slice(6, 8));
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  if (/^\d{6}$/.test(digits)) {
    const month = Number(digits.slice(4, 6));
    if (month < 1 || month > 12) return null;
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
  }
  return null;
}

/**
 * 실거래 landCd → 건축물대장 platGbCd 변환.
 * 주의: 실호출 전이라 매핑이 미확인이다. 실거래 landCd는 1=대지·2=산·3=블록,
 * 건축물대장 platGbCd는 0=대지·1=산·2=블록으로 알려져 있어 한 칸씩 당긴다.
 * 변환값으로 못 찾으면 호출부가 대지(0)로 다시 시도하고, 그래도 없으면
 * 자료 없음으로 정직하게 안내한다.
 */
export function platGbCdFromLandCd(landCd: string | undefined): string {
  switch ((landCd ?? "").trim()) {
    case "2":
      return "1"; // 산
    case "3":
      return "2"; // 블록
    default:
      return "0"; // 대지 (1 또는 미상)
  }
}

/** 건축물대장 총괄표제부 item 목록 → 단지 정보. 이름이 맞는 행, 없으면 세대수 최대 행. */
export function buildingInfoFromItems(
  items: Record<string, string>[],
  name: string,
): ComplexInfo | null {
  if (items.length === 0) return null;
  const query = normalizeAptName(name);
  const named = query
    ? items.find((item) => {
        const bldNm = normalizeAptName(item.bldNm ?? "");
        return bldNm.length >= 2 && (bldNm === query || bldNm.includes(query) || query.includes(bldNm));
      })
    : undefined;
  const picked =
    named ??
    [...items].sort(
      (a, b) => (positiveInt(b.hhldCnt) ?? 0) - (positiveInt(a.hhldCnt) ?? 0),
    )[0];
  if (!picked) return null;
  return {
    ...emptyComplexInfo(),
    households: positiveInt(picked.hhldCnt),
    buildings: positiveInt(picked.mainBldCnt),
    parkingTotal: positiveInt(picked.totPkngCnt),
    useApprovalDate: formatUseApprovalDate(picked.useAprDay),
    floorAreaRatio: positiveNumber(picked.vlRat),
    buildingCoverageRatio: positiveNumber(picked.bcRat),
    landAreaSqm: positiveNumber(picked.platArea),
    totalFloorAreaSqm: positiveNumber(picked.totArea),
    mainPurpose: nonEmpty(picked.mainPurpsCdNm),
  };
}

/**
 * 건축물대장 표제부 item 목록 → 단지 정보. 총괄표제부가 없는 소규모 단지
 * (실호출 확인: 신동아·코스코수) 보완용. 동별 행을 합산한다.
 */
export function buildingTitleInfoFromItems(
  items: Record<string, string>[],
): ComplexInfo | null {
  if (items.length === 0) return null;
  const sum = (pick: (item: Record<string, string>) => number | null): number | null => {
    let total = 0;
    let seen = false;
    for (const item of items) {
      const value = pick(item);
      if (value !== null) { total += value; seen = true; }
    }
    return seen ? total : null;
  };
  const max = (pick: (item: Record<string, string>) => number | null): number | null => {
    let best: number | null = null;
    for (const item of items) {
      const value = pick(item);
      if (value !== null && (best === null || value > best)) best = value;
    }
    return best;
  };
  const parking = sum((item) => {
    const total = positiveInt(item.totPkngCnt);
    if (total !== null) return total;
    const parts = [item.indrMechUtcnt, item.oudrMechUtcnt, item.indrAutoUtcnt, item.oudrAutoUtcnt]
      .map((v) => positiveInt(v))
      .filter((v): v is number => v !== null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  });
  const dates = items
    .map((item) => formatUseApprovalDate(item.useAprDay))
    .filter((v): v is string => v !== null)
    .sort();
  const dongNames = new Set(items.map((item) => (item.dongNm ?? "").trim()).filter(Boolean));
  return {
    ...emptyComplexInfo(),
    households: sum((item) => positiveInt(item.hhldCnt)),
    buildings: dongNames.size > 0 ? dongNames.size : items.length,
    parkingTotal: parking,
    useApprovalDate: dates[0] ?? null,
    maxFloor: max((item) => positiveInt(item.grndFlrCnt)),
    floorAreaRatio: max((item) => positiveNumber(item.vlRat)),
    buildingCoverageRatio: max((item) => positiveNumber(item.bcRat)),
    landAreaSqm: max((item) => positiveNumber(item.platArea)),
    totalFloorAreaSqm: sum((item) => positiveNumber(item.totArea)),
    mainPurpose: nonEmpty(items[0]?.mainPurpsCdNm),
  };
}

export interface KaptListEntry {
  kaptCode: string;
  kaptName: string;
}

export function kaptListFromItems(items: Record<string, string>[]): KaptListEntry[] {
  return items
    .map((item) => ({
      kaptCode: (item.kaptCode ?? "").trim(),
      kaptName: (item.kaptName ?? "").trim(),
    }))
    .filter((entry) => entry.kaptCode && entry.kaptName);
}

/** 단지명 매칭: 정확일치가 있으면 그것만, 없으면 부분일치. 못 찾으면 null(추측 금지). */
export function matchKaptByName(
  list: KaptListEntry[],
  name: string,
): KaptListEntry | null {
  const query = normalizeAptName(name);
  if (!query) return null;
  const exact = list.find((entry) => normalizeAptName(entry.kaptName) === query);
  if (exact) return exact;
  return (
    list.find((entry) => {
      const kapt = normalizeAptName(entry.kaptName);
      return kapt.length >= 2 && (kapt.includes(query) || query.includes(kapt));
    }) ?? null
  );
}

/** K-apt 기본정보+상세정보 item → 단지 정보. 한쪽이 비어도 다른 쪽만으로 만든다. */
export function kaptInfoFromItems(
  bassItems: Record<string, string>[],
  dtlItems: Record<string, string>[],
): ComplexInfo | null {
  const bass = bassItems[0];
  const dtl = dtlItems[0];
  if (!bass && !dtl) return null;
  const parkingGround = positiveInt(dtl?.kaptdPcnt);
  const parkingUnderground = positiveInt(dtl?.kaptdPcntu);
  const parkingTotal =
    parkingGround !== null || parkingUnderground !== null
      ? (parkingGround ?? 0) + (parkingUnderground ?? 0)
      : null;
  return {
    ...emptyComplexInfo(),
    households: positiveInt(bass?.kaptdaCnt),
    buildings: positiveInt(bass?.kaptDongCnt),
    parkingTotal,
    parkingGround,
    parkingUnderground,
    useApprovalDate: formatUseApprovalDate(bass?.kaptUsedate),
    heating: nonEmpty(bass?.codeHeatNm),
    corridorType: nonEmpty(bass?.codeHallNm),
    builder: nonEmpty(bass?.kaptBcompany),
    maxFloor: positiveInt(bass?.kaptTopFloor),
    elevators: positiveInt(dtl?.kaptdEcnt),
  };
}

/**
 * 두 출처를 합친다. 세대수·동수·사용승인일은 단지 기준인 K-apt를 먼저 쓰고,
 * 주차는 지상/지하 구분이 있는 K-apt 상세를, 용적률·건폐율은 건축물대장을 쓴다.
 * 둘 다 없으면 null.
 */
export function mergeComplexInfo(
  building: ComplexInfo | null,
  kapt: ComplexInfo | null,
): ComplexInfo | null {
  if (!building && !kapt) return null;
  const pick = <T>(kaptValue: T | null | undefined, buildingValue: T | null | undefined): T | null =>
    kaptValue ?? buildingValue ?? null;
  const merged: ComplexInfo = {
    households: pick(kapt?.households, building?.households),
    buildings: pick(kapt?.buildings, building?.buildings),
    parkingTotal: pick(kapt?.parkingTotal, building?.parkingTotal),
    parkingGround: kapt?.parkingGround ?? null,
    parkingUnderground: kapt?.parkingUnderground ?? null,
    parkingPerHousehold: null,
    useApprovalDate: pick(kapt?.useApprovalDate, building?.useApprovalDate),
    heating: kapt?.heating ?? null,
    corridorType: kapt?.corridorType ?? null,
    builder: kapt?.builder ?? null,
    maxFloor: kapt?.maxFloor ?? null,
    elevators: kapt?.elevators ?? null,
    floorAreaRatio: building?.floorAreaRatio ?? null,
    buildingCoverageRatio: building?.buildingCoverageRatio ?? null,
    landAreaSqm: building?.landAreaSqm ?? null,
    totalFloorAreaSqm: building?.totalFloorAreaSqm ?? null,
    mainPurpose: building?.mainPurpose ?? null,
  };
  if (merged.parkingTotal !== null && merged.households) {
    merged.parkingPerHousehold =
      Math.round((merged.parkingTotal / merged.households) * 100) / 100;
  }
  return merged;
}

interface ComplexUpstreamOutcome {
  status: ComplexSourceStatus;
  items: Record<string, string>[];
  /** 서버 로그 전용 진단. 응답 본문에는 넣지 않는다. */
  diag: { httpStatus: number | null; resultCode: string | null; errorCode: string | null };
}

async function fetchComplexUpstream(url: URL): Promise<ComplexUpstreamOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPLEX_FETCH_TIMEOUT_MS);
  let res: Response;
  let body: string;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json, application/xml" },
      signal: controller.signal,
    });
    body = await res.text();
  } catch {
    // 오류에 URL(인증키 포함)을 싣지 않는다.
    return {
      status: "error",
      items: [],
      diag: { httpStatus: null, resultCode: null, errorCode: null },
    };
  } finally {
    clearTimeout(timer);
  }
  const parsed = parsePublicDataItems(body);
  const diag = {
    httpStatus: res.status,
    resultCode: parsed.resultCode,
    errorCode: parsed.errorCode,
  };
  if (isNotRegisteredResponse(res.status, parsed)) {
    return { status: "not_registered", items: [], diag };
  }
  if (!res.ok) return { status: "error", items: [], diag };
  // 자료 없음 코드(03/003)는 실패가 아니라 빈 결과다.
  if (parsed.resultCode === "03" || parsed.resultCode === "003") {
    return { status: "not_found", items: [], diag };
  }
  if (parsed.resultCode && !/^0+$/.test(parsed.resultCode)) {
    return { status: "error", items: [], diag };
  }
  if (parsed.items.length === 0) return { status: "not_found", items: [], diag };
  return { status: "ok", items: parsed.items, diag };
}

function complexUrl(
  endpoint: string,
  serviceKey: string,
  params: Record<string, string>,
): URL {
  const url = new URL(endpoint);
  url.searchParams.set("serviceKey", serviceKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

async function fetchBuildingInfo(
  serviceKey: string,
  input: {
    name: string;
    sigunguCd: string;
    bjdongCd: string;
    bonbun: string;
    bubun: string;
    landCd?: string;
  },
): Promise<{ status: ComplexSourceStatus; info: ComplexInfo | null }> {
  // 변환값(미확인 매핑) → 대지(0) 순으로 시도한다. 자료 없음일 때만 다음 후보로 간다.
  const candidates = [...new Set([platGbCdFromLandCd(input.landCd), "0"])];
  let lastStatus: ComplexSourceStatus = "not_found";
  for (const platGbCd of candidates) {
    const outcome = await fetchComplexUpstream(
      complexUrl(BUILDING_RECAP_ENDPOINT, serviceKey, {
        sigunguCd: input.sigunguCd,
        bjdongCd: input.bjdongCd,
        platGbCd,
        bun: input.bonbun,
        ji: input.bubun,
        numOfRows: "20",
        pageNo: "1",
        // _type=json 빈 응답 사례가 있어 XML로 받는다.
      }),
    );
    if (outcome.status === "ok") {
      const info = buildingInfoFromItems(outcome.items, input.name);
      return { status: info ? "ok" : "not_found", info };
    }
    lastStatus = outcome.status;
    if (outcome.status !== "not_found") {
      console.error("complex-info building upstream", outcome.diag);
      return { status: outcome.status, info: null };
    }
  }
  // 총괄표제부가 없는 소규모 단지는 표제부(동별 행 합산)로 보완한다.
  if (lastStatus === "not_found") {
    for (const platGbCd of candidates) {
      const outcome = await fetchComplexUpstream(
        complexUrl(BUILDING_TITLE_ENDPOINT, serviceKey, {
          sigunguCd: input.sigunguCd,
          bjdongCd: input.bjdongCd,
          platGbCd,
          bun: input.bonbun,
          ji: input.bubun,
          numOfRows: "100",
          pageNo: "1",
        }),
      );
      if (outcome.status === "ok") {
        const info = buildingTitleInfoFromItems(outcome.items);
        if (info) return { status: "ok", info };
      }
      if (outcome.status !== "not_found") {
        console.error("complex-info building title upstream", outcome.diag);
        return { status: outcome.status, info: null };
      }
    }
  }
  return { status: lastStatus, info: null };
}

async function fetchKaptInfo(
  serviceKey: string,
  input: { name: string; bjdCode: string },
): Promise<{ status: ComplexSourceStatus; info: ComplexInfo | null }> {
  const listOutcome = await fetchComplexUpstream(
    complexUrl(KAPT_LIST_ENDPOINT, serviceKey, {
      bjdCode: input.bjdCode,
      numOfRows: "1000",
      pageNo: "1",
      _type: "json",
    }),
  );
  if (listOutcome.status !== "ok") {
    if (listOutcome.status !== "not_found") {
      console.error("complex-info kapt list upstream", listOutcome.diag);
    }
    return { status: listOutcome.status, info: null };
  }
  const matched = matchKaptByName(kaptListFromItems(listOutcome.items), input.name);
  if (!matched) return { status: "not_found", info: null };

  const [bassOutcome, dtlOutcome] = await Promise.all([
    fetchComplexUpstream(
      complexUrl(KAPT_BASS_ENDPOINT, serviceKey, {
        kaptCode: matched.kaptCode,
        _type: "json",
      }),
    ),
    fetchComplexUpstream(
      complexUrl(KAPT_DTL_ENDPOINT, serviceKey, {
        kaptCode: matched.kaptCode,
        _type: "json",
      }),
    ),
  ]);
  const info = kaptInfoFromItems(
    bassOutcome.status === "ok" ? bassOutcome.items : [],
    dtlOutcome.status === "ok" ? dtlOutcome.items : [],
  );
  if (info) return { status: "ok", info };
  // 기본·상세 둘 다 실패: 미신청이면 그 상태를, 아니면 자료 없음/오류 순으로 알린다.
  const statuses = [bassOutcome.status, dtlOutcome.status];
  if (statuses.includes("not_registered")) {
    console.error("complex-info kapt info upstream", bassOutcome.diag, dtlOutcome.diag);
    return { status: "not_registered", info: null };
  }
  if (statuses.includes("error")) {
    console.error("complex-info kapt info upstream", bassOutcome.diag, dtlOutcome.diag);
    return { status: "error", info: null };
  }
  return { status: "not_found", info: null };
}

interface ComplexInfoPayload {
  ok: true;
  /** ok: 정보 있음(부분 실패 포함, sources 참조) / not_registered: 활용신청 필요 / not_found / error */
  status: "ok" | "not_registered" | "not_found" | "error";
  info: ComplexInfo | null;
  sources: { building: ComplexSourceStatus; kapt: ComplexSourceStatus };
  source: string;
  fetchedAt: string;
}

function isComplexInfoPayload(value: unknown): value is ComplexInfoPayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    value.status === "ok" &&
    isPlainObject(value.info) &&
    typeof value.fetchedAt === "string"
  );
}

const digitCode = (value: unknown, length: number): string | null =>
  typeof value === "string" && new RegExp(`^\\d{${length}}$`).test(value.trim())
    ? value.trim()
    : null;

/** 본번/부번: 숫자 1~4자리면 4자리로 채운다. 없으면 null. */
function lotNumber(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return String(value).padStart(4, "0");
  }
  if (typeof value === "string" && /^\d{1,4}$/.test(value.trim())) {
    return value.trim().padStart(4, "0");
  }
  return null;
}

async function handleComplexInfo(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  const name = typeof body.value.name === "string" ? body.value.name.trim() : "";
  if (name.length < 2 || name.length > 80 || !normalizeAptName(name)) {
    return errorResponse(400, "VALIDATION_ERROR", "단지명을 입력해 주세요. 예: 무학아파트");
  }
  const bjdCode = digitCode(body.value.bjdCode, 10);
  // 실거래 필드명(sggCd/umdCd)과 건축물대장 파라미터명(sigunguCd/bjdongCd) 모두 받는다.
  const sigunguCd =
    digitCode(body.value.sigunguCd, 5) ??
    digitCode(body.value.sggCd, 5) ??
    bjdCode?.slice(0, 5) ??
    null;
  const bjdongCd =
    digitCode(body.value.bjdongCd, 5) ??
    digitCode(body.value.umdCd, 5) ??
    bjdCode?.slice(5) ??
    null;
  if (!sigunguCd || !bjdongCd) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "법정동코드가 필요해요. 실거래 조회로 단지 지번을 먼저 확인해 주세요.",
    );
  }
  let bonbun = lotNumber(body.value.bonbun);
  let bubun = lotNumber(body.value.bubun) ?? "0000";
  let landCd = typeof body.value.landCd === "string" ? body.value.landCd.trim() : undefined;
  if (!bonbun && typeof body.value.jibun === "string") {
    // 지번 문자열("123-4", "산123-4")에서도 본번·부번을 읽는다.
    const match = body.value.jibun.trim().match(/^(산)?\s*(\d{1,4})(?:-(\d{1,4}))?$/);
    if (match) {
      bonbun = (match[2] as string).padStart(4, "0");
      bubun = (match[3] ?? "0").padStart(4, "0");
      if (match[1] && !landCd) landCd = "2"; // 산 지번
    }
  }

  const fullBjdCode = `${sigunguCd}${bjdongCd}`;
  const cacheKey = `complex:${fullBjdCode}:${bonbun ?? "-"}-${bubun}:${normalizeAptName(name)}`;
  const cached = await readPayloadCache(env, cacheKey, isComplexInfoPayload);
  if (cached) return jsonResponse(200, cached);

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return errorResponse(
      503,
      "COMPLEX_INFO_KEY_NOT_SET",
      "단지 정보 조회 키가 아직 등록되지 않았어요.",
    );
  }
  const normalizedKey = normalizeServiceKey(serviceKey);

  const [building, kapt] = await Promise.all([
    bonbun
      ? fetchBuildingInfo(normalizedKey, {
          name,
          sigunguCd,
          bjdongCd,
          bonbun,
          bubun,
          landCd,
        })
      : Promise.resolve<{ status: ComplexSourceStatus; info: ComplexInfo | null }>({
          status: "skipped",
          info: null,
        }),
    fetchKaptInfo(normalizedKey, { name, bjdCode: fullBjdCode }),
  ]);

  const info = mergeComplexInfo(building.info, kapt.info);
  const sources = { building: building.status, kapt: kapt.status };
  const status: ComplexInfoPayload["status"] = info
    ? "ok"
    : sources.building === "not_registered" || sources.kapt === "not_registered"
      ? "not_registered"
      : sources.building === "error" || sources.kapt === "error"
        ? "error"
        : "not_found";
  const payload: ComplexInfoPayload = {
    ok: true,
    status,
    info,
    sources,
    source: COMPLEX_SOURCE,
    fetchedAt: new Date().toISOString(),
  };
  // 실패(미신청·오류·자료 없음)는 캐시하지 않는다. 활용신청 직후 바로 동작해야 하고,
  // 한쪽만 성공한 부분 결과도 나머지 신청이 끝나면 새로 받아야 한다.
  const cacheable =
    status === "ok" &&
    (sources.building === "ok" || sources.building === "not_found" || sources.building === "skipped") &&
    (sources.kapt === "ok" || sources.kapt === "not_found");
  if (cacheable) await writePayloadCache(env, cacheKey, payload);
  return jsonResponse(200, payload);
}


// ── 청약홈 분양정보 (한국부동산원 청약홈 분양정보 조회 서비스) ─────────────
// 공공데이터포털 https://www.data.go.kr/data/15098547/openapi.do
// 같은 일반 인증키(MOLIT_SERVICE_KEY)를 재사용한다. 활용신청은 API별로
// 따로라 미신청이면 status="not_registered" + 신청 링크를 돌려준다.
// 전국 실시간 파서: APT 일반분양(getAPTLttotPblancDetail) +
// 무순위·잔여세대(getRemndrLttotPblancDetail, 계약취소 재공급·임의공급 포함) +
// 오피스텔·도시형 등(getUrbtyOfctlLttotPblancDetail) 세 오퍼레이션을
// 모집공고일 최근 90일 조건으로 일괄 조회한다(지역 조건 없이 전국).
// 주택형별 분양정보(*Mdl)로 분양가(최고금액) 범위를 붙인다.
// 갱신 주기: 서버 캐시 TTL 30분 — TTL이 지나면 다음 요청에서 공공 API를
// 다시 실제로 검색한다. 업스트림 실패 시 24시간 이내 캐시를 낡은 데이터로
// 표시해 돌려준다(stale-if-error). 분양가는 공고별 24시간 캐시로 호출량을 줄인다.
// 주택형 조회가 실패해도 공고 목록은 그대로 보여준다(부분 실패 허용).
// 접수 일정은 공고 원문이 기준이라 청약홈 링크를 함께 준다.

export type ApplyhomeCategory = "apt" | "remndr" | "urbty";
export type ApplyhomeNoticeStatus =
  | "closing" // 마감 임박: 접수 중이고 마감까지 D-3 이내
  | "open" // 접수 중(마감 임박 제외 구간)
  | "upcoming" // 접수 예정
  | "waiting" // 접수 종료 후 당첨자 발표·계약 일정이 남은 공고
  | "closed" // 접수·발표·계약 일정 모두 종료(목록 제외)
  | "unknown"; // 일정 미확인

const APPLYHOME_OPERATIONS: {
  category: ApplyhomeCategory;
  label: string;
  detailEndpoint: string;
  mdlEndpoint: string;
}[] = [
  {
    category: "apt",
    label: "APT 분양",
    detailEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail",
    mdlEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancMdl",
  },
  {
    category: "remndr",
    label: "무순위·잔여세대",
    detailEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getRemndrLttotPblancDetail",
    mdlEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getRemndrLttotPblancMdl",
  },
  {
    category: "urbty",
    label: "오피스텔·도시형",
    detailEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getUrbtyOfctlLttotPblancDetail",
    mdlEndpoint:
      "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/getUrbtyOfctlLttotPblancMdl",
  },
];
const APPLYHOME_SOURCE = "한국부동산원 청약홈 분양정보 조회 서비스 (공공데이터포털)";
export const APPLYHOME_APPLY_URL = "https://www.data.go.kr/data/15098547/openapi.do";
const APPLYHOME_FETCH_TIMEOUT_MS = 8_000;
/** 서버 캐시 TTL = 실제 재검색 주기. 화면에도 같은 숫자를 표시한다. */
export const APPLYHOME_REFRESH_MINUTES = 30;
const APPLYHOME_CACHE_TTL_MS = APPLYHOME_REFRESH_MINUTES * 60 * 1000;
/** 업스트림 실패 시 낡은 캐시를 쓸 수 있는 최대 나이. */
const APPLYHOME_STALE_TTL_MS = 24 * 60 * 60 * 1000;
/** 모집공고일 조회 창(일). 접수 일정이 이보다 늦게 잡히는 공고는 드물다. */
const APPLYHOME_RECRUIT_WINDOW_DAYS = 90;
const APPLYHOME_PAGE_SIZE = 200;
/** 오퍼레이션당 페이지 상한 — 호출량 예산(갱신 1회 최대 상세 15회). */
const APPLYHOME_MAX_PAGES = 5;
const APPLYHOME_LIST_LIMIT_NATIONWIDE = 150;
const APPLYHOME_LIST_LIMIT_SIDO = 60;
/** 분양가(주택형)까지 붙이는 공고 수 상한 — 공고당 1회 호출이라 제한한다. */
const APPLYHOME_PRICE_LIMIT_NATIONWIDE = 36;
const APPLYHOME_PRICE_LIMIT_SIDO = 16;
const APPLYHOME_PRICE_CONCURRENCY = 6;

/** 접수 구분. APT는 특별공급·순위×지역, 무순위·오피스텔은 단일 접수다. */
export type ApplyhomeReceiptPhaseId =
  | "special"
  | "rank1_local"
  | "rank1_other"
  | "rank2_local"
  | "rank2_other"
  | "remndr";

/** 구분별 접수 일정 한 구간(특별공급·1순위 등). 수집 저장소 이식용. */
export interface ApplyhomeReceiptPhase {
  /** 수집 저장소에서만 채운다. 옛 저장 데이터에는 없을 수 있다. */
  id?: ApplyhomeReceiptPhaseId;
  label: string;
  begin: string | null;
  end: string | null;
}

export interface ApplyhomeNotice {
  houseManageNo: string;
  pblancNo: string;
  /** 공고 유형: APT 분양 / 무순위·잔여세대 / 오피스텔·도시형 */
  category: ApplyhomeCategory;
  categoryLabel: string;
  /** 접수 상태(서버 KST 기준). 마감 임박은 접수 중 + 마감 D-3 이내(운영 프로토콜 §3.2). */
  status: ApplyhomeNoticeStatus;
  statusLabel: string;
  /** 접수 기간 일수(시작~종료 포함). 일정 없으면 null. 1~2일이면 순간 공고. */
  receiptDays: number | null;
  name: string; // 주택명
  areaName: string; // 공급지역명 (예: 서울)
  address: string; // 공급위치
  houseTypeName: string; // 주택구분명 (민영/국민 등). 없으면 ""
  recruitDate: string | null; // 모집공고일 YYYY-MM-DD
  receiptBegin: string | null; // 청약접수 시작일 (특별공급 포함 가장 이른 날)
  receiptEnd: string | null; // 청약접수 종료일 (가장 늦은 날)
  winnerDate: string | null; // 당첨자 발표일
  contractBegin: string | null;
  contractEnd: string | null;
  totalHouseholds: number | null; // 공급규모(세대)
  builder: string; // 시공사. 없으면 ""
  /** 청약홈 공고 링크. applyhome.co.kr 도메인일 때만 채운다. */
  url: string | null;
  /** 주택형별 분양최고금액 범위(만원). 조회 못 하면 null */
  minPriceMan: number | null;
  maxPriceMan: number | null;
  /** 주택형 예시(예: "084.9800A"). 없으면 "" */
  houseTypes: string[];
  /** 주택형별 공급세대·분양최고금액(기관 제공값). 없으면 빈 배열. */
  houseTypeDetails: ApplyhomeHouseTypeDetail[];
  /**
   * 구분별 접수 일정. 수집 저장소(PR #52 선별 이식)에서만 채워지며,
   * 변경이 감지돼 운영자 확인 전이면 null로 숨긴다.
   * 지금 라이브 조회 경로는 채우지 않으므로 optional이다.
   */
  receiptPhases?: ApplyhomeReceiptPhase[] | null;
  /** 변경 감지로 숨긴 필드 이름. 수집 저장소 공개 응답에만 붙는다. */
  hiddenFields?: string[];
  /** 청약홈 목록에서 사라진 시각. 일반 목록에는 나오지 않는다. */
  missingSince?: string | null;
  /** 운영자가 원문 확인을 마친 변경 이력만. */
  changeHistory?: { field: string; detectedAt: string; confirmedAt: string }[];
}

export interface ApplyhomeHouseTypeDetail {
  type: string;
  households: number | null;
  topAmountMan: number | null;
}

function odcloudDate(text: string | undefined): string | null {
  const digits = (text ?? "").replace(/\D/g, "");
  if (/^\d{8}$/.test(digits)) {
    const month = Number(digits.slice(4, 6));
    const day = Number(digits.slice(6, 8));
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test((text ?? "").trim()) ? (text as string).trim() : null;
}

function earliestDate(values: (string | null)[]): string | null {
  const dates = values.filter((v): v is string => v !== null).sort();
  return dates[0] ?? null;
}
function latestDate(values: (string | null)[]): string | null {
  const dates = values.filter((v): v is string => v !== null).sort();
  return dates[dates.length - 1] ?? null;
}

/** 청약홈 링크만 통과시킨다. 다른 도메인·깨진 URL은 null(추측 링크 금지). */
export function safeApplyhomeUrl(text: string | undefined): string | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (!/(^|\.)applyhome\.co\.kr$/.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

const APPLYHOME_CATEGORY_LABEL: Record<ApplyhomeCategory, string> = {
  apt: "APT 분양",
  remndr: "무순위·잔여세대",
  urbty: "오피스텔·도시형",
};

function dayDiff(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000),
  );
}

/** 마감 임박 기준(일). 운영 프로토콜 §3.2 — 결론·필터·정렬 공통. */
export const APPLYHOME_CLOSING_SOON_DAYS = 3;

/**
 * 접수 상태 분류. today는 YYYY-MM-DD(KST).
 * 마감 임박 = 접수 중이고 접수 마감까지 D-3 이내.
 * D-day 라벨에는 앵커(접수 시작/접수 마감)를 붙인다(프로토콜 §3.2).
 * 접수기간은 특별공급·순위 중 가장 이른 시작~가장 늦은 마감까지 합친
 * 기간이라 구분별 일정은 원문 확인이 필요하다(화면 고지).
 * 접수 기간이 1~2일뿐인 순간 공고(무순위 등)는 시작 전이어도
 * receiptDays로 따로 표시한다.
 */
export function applyhomeNoticeStatus(
  notice: Pick<ApplyhomeNotice, "receiptBegin" | "receiptEnd"> &
    Partial<
      Pick<ApplyhomeNotice, "winnerDate" | "contractBegin" | "contractEnd">
    >,
  today: string,
): { status: ApplyhomeNoticeStatus; statusLabel: string; receiptDays: number | null } {
  const { receiptBegin, receiptEnd } = notice;
  const receiptDays =
    receiptBegin && receiptEnd && receiptEnd >= receiptBegin
      ? dayDiff(receiptBegin, receiptEnd) + 1
      : null;
  if (!receiptBegin && !receiptEnd) {
    return { status: "unknown", statusLabel: "일정 미확인", receiptDays };
  }
  // 시작일이 종료일보다 늦은 모순 데이터는 단정하지 않는다.
  if (receiptBegin && receiptEnd && receiptBegin > receiptEnd) {
    return { status: "unknown", statusLabel: "일정 확인 필요", receiptDays: null };
  }
  // 시작일만 있고 14일이 지났으면 접수 중으로 단정하지 않는다.
  if (receiptBegin && !receiptEnd && dayDiff(receiptBegin, today) > 14) {
    return { status: "unknown", statusLabel: "일정 확인 필요", receiptDays };
  }
  if (receiptBegin && today < receiptBegin) {
    const d = dayDiff(today, receiptBegin);
    return {
      status: "upcoming",
      statusLabel: d === 1 ? "내일 접수 시작" : `접수 시작 D-${d}`,
      receiptDays,
    };
  }
  if (receiptEnd && today > receiptEnd) {
    // 접수 종료 후에도 발표·계약 일정이 남으면 발표·계약 대기로 남긴다.
    // 날짜가 없으면 지어내지 않고 접수 종료로 목록에서 뺀다.
    const short = (d: string) =>
      `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
    if (notice.winnerDate && notice.winnerDate >= today) {
      const d = dayDiff(today, notice.winnerDate);
      return {
        status: "waiting",
        statusLabel:
          d === 0
            ? "오늘 당첨자 발표"
            : `발표 대기 · 발표 ${short(notice.winnerDate)} (D-${d})`,
        receiptDays,
      };
    }
    const contractEnd = notice.contractEnd ?? notice.contractBegin;
    if (contractEnd && contractEnd >= today) {
      const begin = notice.contractBegin;
      return {
        status: "waiting",
        statusLabel:
          begin && begin > today
            ? `계약 대기 · 계약 ${short(begin)}부터 (D-${dayDiff(today, begin)})`
            : `계약 기간 · ${begin ? `${short(begin)}~` : ""}${short(contractEnd)}`,
        receiptDays,
      };
    }
    return { status: "closed", statusLabel: "접수 종료", receiptDays };
  }
  if (receiptEnd) {
    const left = dayDiff(today, receiptEnd);
    if (left <= APPLYHOME_CLOSING_SOON_DAYS) {
      return {
        status: "closing",
        statusLabel:
          left === 0
            ? "오늘 접수 마감"
            : left === 1
              ? "내일 접수 마감"
              : `접수 마감 D-${left}`,
        receiptDays,
      };
    }
    return {
      status: "open",
      statusLabel: receiptBegin
        ? `접수 중 · 접수 마감 D-${left}`
        : `접수 마감 D-${left} · 시작일 미확인`,
      receiptDays,
    };
  }
  return { status: "open", statusLabel: "접수 중 · 마감일 미확인", receiptDays };
}

/**
 * 청약홈 상세 item의 구분별 접수 일정(PR #52 선별 이식 B블록).
 * APT: SPSPLY(특별공급)·GNRL_RNK1/2_CRSPAREA(해당지역)·
 * GNRL_RNK1/2_ETC_AREA(기타지역). 무순위·오피스텔은 단일 접수라
 * SUBSCRPT_RCEPT/GNRL_RCEPT/RCEPT 변형을 합쳐 remndr 구분 하나로 둔다.
 * 날짜가 하나도 없는 구분은 넣지 않는다.
 * 수집(collectApplyhome)만 이 값을 저장소에 남긴다. 지금 라이브
 * 조회 응답은 채우지 않는다(읽기 경로 전환은 E블록).
 */
export function applyhomeReceiptPhases(
  item: Record<string, string>,
  category: ApplyhomeCategory,
): ApplyhomeReceiptPhase[] {
  const phase = (
    id: ApplyhomeReceiptPhaseId,
    label: string,
    begin: string | null,
    end: string | null,
  ): ApplyhomeReceiptPhase | null =>
    begin || end ? { id, label, begin, end } : null;
  const phases = [
    phase(
      "special",
      "특별공급",
      odcloudDate(item.SPSPLY_RCEPT_BGNDE),
      odcloudDate(item.SPSPLY_RCEPT_ENDDE),
    ),
    phase(
      "rank1_local",
      "1순위 해당지역",
      odcloudDate(item.GNRL_RNK1_CRSPAREA_RCPTDE),
      odcloudDate(item.GNRL_RNK1_CRSPAREA_ENDDE),
    ),
    phase(
      "rank1_other",
      "1순위 기타지역",
      odcloudDate(item.GNRL_RNK1_ETC_AREA_RCPTDE),
      odcloudDate(item.GNRL_RNK1_ETC_AREA_ENDDE),
    ),
    phase(
      "rank2_local",
      "2순위 해당지역",
      odcloudDate(item.GNRL_RNK2_CRSPAREA_RCPTDE),
      odcloudDate(item.GNRL_RNK2_CRSPAREA_ENDDE),
    ),
    phase(
      "rank2_other",
      "2순위 기타지역",
      odcloudDate(item.GNRL_RNK2_ETC_AREA_RCPTDE),
      odcloudDate(item.GNRL_RNK2_ETC_AREA_ENDDE),
    ),
  ].filter((p): p is ApplyhomeReceiptPhase => p !== null);
  if (phases.length > 0) return phases;
  const single = phase(
    "remndr",
    category === "remndr" ? "무순위·잔여세대 접수" : "일반 접수",
    earliestDate([
      odcloudDate(item.SUBSCRPT_RCEPT_BGNDE),
      odcloudDate(item.GNRL_RCEPT_BGNDE),
      odcloudDate(item.RCEPT_BGNDE),
    ]),
    latestDate([
      odcloudDate(item.SUBSCRPT_RCEPT_ENDDE),
      odcloudDate(item.GNRL_RCEPT_ENDDE),
      odcloudDate(item.RCEPT_ENDDE),
    ]),
  );
  return single ? [single] : [];
}

/**
 * 청약홈 상세 item 목록 → 공고 목록(정규화만, 필터는 호출부).
 * 오퍼레이션마다 접수일 필드명이 다르다: APT는 SPSPLY/GNRL_RNK*,
 * 무순위·오피스텔은 SUBSCRPT_RCEPT_*, GNRL_RCEPT_*, RCEPT_* 변형이 있어
 * 전부 후보로 본다. category 기본값은 기존 호출 호환을 위해 "apt".
 * today를 주면 상태까지 분류하고, 없으면 unknown으로 둔다(호출부가 채운다).
 */
export function applyhomeNoticesFromItems(
  items: Record<string, string>[],
  category: ApplyhomeCategory = "apt",
  today?: string,
): ApplyhomeNotice[] {
  const notices: ApplyhomeNotice[] = [];
  for (const item of items) {
    const name = (item.HOUSE_NM ?? "").trim();
    if (!name) continue;
    const receiptBegin = earliestDate([
      odcloudDate(item.SPSPLY_RCEPT_BGNDE),
      odcloudDate(item.GNRL_RNK1_CRSPAREA_RCPTDE),
      odcloudDate(item.GNRL_RNK1_ETC_AREA_RCPTDE),
      odcloudDate(item.GNRL_RNK2_CRSPAREA_RCPTDE),
      odcloudDate(item.GNRL_RNK2_ETC_AREA_RCPTDE),
      odcloudDate(item.SUBSCRPT_RCEPT_BGNDE),
      odcloudDate(item.GNRL_RCEPT_BGNDE),
      odcloudDate(item.RCEPT_BGNDE),
    ]);
    const receiptEnd = latestDate([
      odcloudDate(item.SPSPLY_RCEPT_ENDDE),
      odcloudDate(item.GNRL_RNK1_CRSPAREA_ENDDE),
      odcloudDate(item.GNRL_RNK1_ETC_AREA_ENDDE),
      odcloudDate(item.GNRL_RNK2_CRSPAREA_ENDDE),
      odcloudDate(item.GNRL_RNK2_ETC_AREA_ENDDE),
      odcloudDate(item.SUBSCRPT_RCEPT_ENDDE),
      odcloudDate(item.GNRL_RCEPT_ENDDE),
      odcloudDate(item.RCEPT_ENDDE),
    ]);
    const winnerDate = odcloudDate(item.PRZWNER_PRESNATN_DE);
    const contractBegin = odcloudDate(item.CNTRCT_CNCLS_BGNDE);
    const contractEnd = odcloudDate(item.CNTRCT_CNCLS_ENDDE);
    const classified = today
      ? applyhomeNoticeStatus(
          { receiptBegin, receiptEnd, winnerDate, contractBegin, contractEnd },
          today,
        )
      : { status: "unknown" as ApplyhomeNoticeStatus, statusLabel: "일정 미확인", receiptDays: null };
    notices.push({
      houseManageNo: (item.HOUSE_MANAGE_NO ?? "").trim(),
      pblancNo: (item.PBLANC_NO ?? "").trim(),
      category,
      categoryLabel: APPLYHOME_CATEGORY_LABEL[category],
      status: classified.status,
      statusLabel: classified.statusLabel,
      receiptDays: classified.receiptDays,
      name,
      areaName: (item.SUBSCRPT_AREA_CODE_NM ?? "").trim(),
      address: (item.HSSPLY_ADRES ?? "").trim(),
      // 무순위 세부 유형(계약취소·임의공급 등)은 코드 필드가 비어 있는
      // 경우가 있어 주택명 텍스트에서도 찾는다. 못 찾으면 유형 라벨로 둔다.
      houseTypeName: (() => {
        const raw = (item.HOUSE_SECD_NM ?? item.HOUSE_DTL_SECD_NM ?? "").trim();
        if (raw) return raw;
        if (category !== "remndr") return "";
        if (/계약\s*취소/.test(name)) return "계약취소 재공급";
        if (/임의\s*공급/.test(name)) return "임의공급";
        if (/무순위/.test(name)) return "무순위";
        if (/잔여/.test(name)) return "잔여세대";
        return "";
      })(),
      recruitDate: odcloudDate(item.RCRIT_PBLANC_DE),
      receiptBegin,
      receiptEnd,
      winnerDate,
      contractBegin,
      contractEnd,
      totalHouseholds: positiveInt(item.TOT_SUPLY_HSHLDCO),
      builder: (item.CNSTRCT_ENTRPS_NM ?? "").trim(),
      url: safeApplyhomeUrl(item.PBLANC_URL),
      minPriceMan: null,
      maxPriceMan: null,
      houseTypes: [],
      houseTypeDetails: [],
    });
  }
  return notices;
}

/**
 * 지금 볼 공고만 남기고 상태까지 분류한다.
 * 접수·발표·계약 일정이 모두 끝난 공고는 뺀다. 접수만 끝나고 발표·계약이
 * 남은 공고는 발표·계약 대기(waiting)로 맨 뒤에 남긴다. 일정이 없으면
 * 모집공고일 60일 이내만 남긴다. 정렬: 마감 임박(종료 임박순) → 접수 중
 * (종료순) → 예정(시작순) → 미확인 → 발표·계약 대기(발표·계약 빠른 순).
 * 같은 상태에서는 무순위·잔여세대를 먼저 둔다
 * (순간 공고라 놓치면 끝이다). today는 YYYY-MM-DD(KST).
 */
export function filterUpcomingNotices(
  notices: ApplyhomeNotice[],
  today: string,
  limit = APPLYHOME_LIST_LIMIT_NATIONWIDE,
): ApplyhomeNotice[] {
  const statusRank: Record<ApplyhomeNoticeStatus, number> = {
    closing: 0,
    open: 1,
    upcoming: 2,
    unknown: 3,
    waiting: 4,
    closed: 5,
  };
  return notices
    .map((n) => ({ ...n, ...applyhomeNoticeStatus(n, today) }))
    .filter((n) => {
      if (n.status === "closed") return false;
      if (n.status === "unknown") {
        return n.recruitDate !== null && Math.abs(dayDiff(today, n.recruitDate)) <= 60;
      }
      return true;
    })
    .sort((a, b) => {
      const rank = statusRank[a.status] - statusRank[b.status];
      if (rank !== 0) return rank;
      const lotto = Number(b.category === "remndr") - Number(a.category === "remndr");
      if (lotto !== 0) return lotto;
      const keyOf = (n: ApplyhomeNotice) =>
        n.status === "upcoming"
          ? (n.receiptBegin ?? "9999-12-31")
          : n.status === "waiting"
            ? (n.winnerDate ?? n.contractBegin ?? n.contractEnd ?? "9999-12-31")
            : (n.receiptEnd ?? n.receiptBegin ?? n.recruitDate ?? "9999-12-31");
      const aKey = keyOf(a);
      const bKey = keyOf(b);
      return aKey.localeCompare(bKey) || a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}

/**
 * getAPTLttotPblancMdl item 목록 → 분양최고금액 범위·주택형 예시·주택형별 상세.
 * 주택형별 공급세대수는 오퍼레이션마다 필드명이 달라 후보를 모두 보되,
 * 없으면 null로 비운다(지어내지 않는다 — 프로토콜 §2.1 C등급).
 */
export function applyhomePriceFromMdlItems(items: Record<string, string>[]): {
  minPriceMan: number | null;
  maxPriceMan: number | null;
  houseTypes: string[];
  houseTypeDetails: ApplyhomeHouseTypeDetail[];
} {
  // APT·무순위는 LTTOT_TOP_AMOUNT, 오피스텔·도시형은 SUPLY_AMOUNT(만원).
  const amountOf = (item: Record<string, string>) =>
    positiveInt(item.LTTOT_TOP_AMOUNT) ?? positiveInt(item.SUPLY_AMOUNT);
  const prices = items
    .map(amountOf)
    .filter((v): v is number => v !== null);
  const houseTypes = [
    ...new Set(items.map((item) => (item.HOUSE_TY ?? "").trim()).filter(Boolean)),
  ].slice(0, 6);
  const detailByType = new Map<string, ApplyhomeHouseTypeDetail>();
  for (const item of items) {
    const type = (item.HOUSE_TY ?? "").trim();
    if (!type || detailByType.has(type)) continue;
    detailByType.set(type, {
      type,
      // 주택형별 공급세대수. 특별/일반 분리 필드만 있으면 합산 의미를
      // 단정할 수 없어 비운다(원문 확인 안내).
      households: positiveInt(item.SUPLY_HSHLDCO) ?? null,
      topAmountMan: amountOf(item) ?? null,
    });
  }
  return {
    minPriceMan: prices.length ? Math.min(...prices) : null,
    maxPriceMan: prices.length ? Math.max(...prices) : null,
    houseTypes,
    houseTypeDetails: [...detailByType.values()].slice(0, 12),
  };
}

interface OdcloudOutcome {
  status: "ok" | "not_registered" | "error";
  items: Record<string, string>[];
  totalCount: number | null;
}

async function fetchOdcloud(
  endpoint: string,
  serviceKey: string,
  params: Record<string, string>,
  fetchFn: typeof fetch = fetch,
): Promise<OdcloudOutcome> {
  const url = new URL(endpoint);
  url.searchParams.set("serviceKey", serviceKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APPLYHOME_FETCH_TIMEOUT_MS);
  let res: Response;
  let body: string;
  try {
    res = await fetchFn(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    body = await res.text();
  } catch {
    return { status: "error", items: [], totalCount: null };
  } finally {
    clearTimeout(timer);
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  const record = isPlainObject(parsed) ? parsed : null;
  const message = [
    typeof record?.msg === "string" ? record.msg : "",
    typeof record?.message === "string" ? record.message : "",
    body.slice(0, 500),
  ].join(" ");
  const notRegistered =
    res.status === 401 ||
    res.status === 403 ||
    /SERVICE_KEY_IS_NOT_REGISTERED|등록되지 않은 인증키|인증키가 유효하지|활용신청/.test(
      message,
    );
  if (notRegistered) return { status: "not_registered", items: [], totalCount: null };
  if (!res.ok || !record || !Array.isArray(record.data)) {
    // 키·URL은 로그에도 남기지 않는다. 상태 코드만 남긴다.
    console.error("applyhome upstream", { httpStatus: res.status });
    return { status: "error", items: [], totalCount: null };
  }
  return {
    status: "ok",
    items: record.data
      .map((item) => stringRecord(item))
      .filter((r): r is Record<string, string> => r !== null),
    totalCount:
      typeof record.totalCount === "number" ? record.totalCount : null,
  };
}

export interface ApplyhomeCounts {
  total: number;
  closing: number;
  /** 마감 임박을 뺀 접수 중 구간. 접수 중 전체는 closing+open이다. */
  open: number;
  upcoming: number;
  /** 접수 종료 후 발표·계약 일정이 남은 공고. */
  waiting: number;
  unknown: number;
  remndr: number;
}

interface ApplyhomePayload {
  ok: true;
  status: "ok" | "not_registered" | "key_not_set" | "error";
  /** "nationwide" 또는 시도 id. 옛 캐시에는 없을 수 있다. */
  scope?: string;
  notices: ApplyhomeNotice[];
  counts?: ApplyhomeCounts;
  source: string;
  applyUrl: string;
  fetchedAt: string;
  areaName: string;
  /** 서버 캐시 TTL(분). 이 주기로 공공 API를 다시 실제로 검색한다. */
  refreshMinutes?: number;
  /** 업스트림 실패로 낡은 캐시를 돌려줄 때 true. */
  stale?: boolean;
  /** 일부 조회 실패로 빠진 공고가 있을 수 있을 때 true. */
  partial?: boolean;
  /** 수집 저장소를 읽은 경우 마지막 수집 성공 시각. 직접 조회면 없다. */
  collectedAt?: string;
  /** 마지막 수집 성공이 2시간을 넘겼을 때 true(수집 지연 경고). */
  collectDelayed?: boolean;
  /** "store"=수집 저장소, "live"=요청 시 직접 조회(폴백 포함). */
  dataSource?: "store" | "live";
  note?: string;
  // 업스트림 진단은 응답에 싣지 않는다(B3). 서버 로그에만 남긴다.
}

// D1 trade_cache 테이블이 없는 환경(마이그레이션 미적용)에서도 갱신 주기를
// 지키기 위한 isolate 메모리 캐시. D1이 있으면 D1이 우선이고, 메모리는 보조다.
const applyhomeMemoryCache = new Map<string, { fetchedAt: string; payload: unknown }>();

/** 테스트 전용: isolate 메모리 캐시를 비운다(운영 코드에서는 부르지 않는다). */
export function clearApplyhomeMemoryCacheForTest(): void {
  applyhomeMemoryCache.clear();
}

function readApplyhomeMemoryCache<T extends { fetchedAt: string }>(
  cacheKey: string,
  validate: (value: unknown) => value is T,
  ttlMs: number,
): T | null {
  const entry = applyhomeMemoryCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - Date.parse(entry.fetchedAt) > ttlMs) return null;
  return validate(entry.payload) ? entry.payload : null;
}

function writeApplyhomeMemoryCache(
  cacheKey: string,
  payload: { fetchedAt: string },
): void {
  applyhomeMemoryCache.set(cacheKey, { fetchedAt: payload.fetchedAt, payload });
  // 무한히 쌓이지 않게 오래된 항목부터 정리한다.
  if (applyhomeMemoryCache.size > 200) {
    const oldest = [...applyhomeMemoryCache.entries()]
      .sort((a, b) => a[1].fetchedAt.localeCompare(b[1].fetchedAt))
      .slice(0, applyhomeMemoryCache.size - 200);
    for (const [key] of oldest) applyhomeMemoryCache.delete(key);
  }
}

// Cloudflare Cache API(colo 공유) 캐시. D1 테이블이 없어도 갱신 주기를
// 지킨다. 항목 자체는 24시간 두고, 신선/낡음은 fetchedAt으로 판정한다.
interface EdgeCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function applyhomeEdgeCache(): EdgeCacheLike | null {
  const caches = (globalThis as { caches?: { default?: EdgeCacheLike } }).caches;
  return caches?.default ?? null;
}

function applyhomeCacheRequest(cacheKey: string): Request {
  return new Request(
    `https://applyhome-cache.internal/${encodeURIComponent(cacheKey)}`,
  );
}

async function readApplyhomeEdgeCache<T extends { fetchedAt: string }>(
  cacheKey: string,
  validate: (value: unknown) => value is T,
  ttlMs: number,
): Promise<T | null> {
  const cache = applyhomeEdgeCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(applyhomeCacheRequest(cacheKey));
    if (!hit) return null;
    const payload: unknown = await hit.json();
    if (!validate(payload)) return null;
    if (Date.now() - Date.parse(payload.fetchedAt) > ttlMs) return null;
    return payload;
  } catch {
    return null;
  }
}

async function writeApplyhomeEdgeCache(
  cacheKey: string,
  payload: { fetchedAt: string },
): Promise<void> {
  const cache = applyhomeEdgeCache();
  if (!cache) return;
  try {
    await cache.put(
      applyhomeCacheRequest(cacheKey),
      new Response(JSON.stringify(payload), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=86400",
        },
      }),
    );
  } catch {
    // 캐시 실패는 응답에 영향이 없다.
  }
}

function isApplyhomePayload(value: unknown): value is ApplyhomePayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    value.status === "ok" &&
    Array.isArray(value.notices) &&
    typeof value.fetchedAt === "string"
  );
}

interface ApplyhomePriceCache {
  fetchedAt: string;
  minPriceMan: number | null;
  maxPriceMan: number | null;
  houseTypes: string[];
  houseTypeDetails?: ApplyhomeHouseTypeDetail[];
}

function isApplyhomePriceCache(value: unknown): value is ApplyhomePriceCache {
  return (
    isPlainObject(value) &&
    typeof value.fetchedAt === "string" &&
    Array.isArray(value.houseTypes)
  );
}

function kstDateString(offsetDays = 0, nowMs: number = Date.now()): string {
  return new Date(nowMs + 9 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

/**
 * 오퍼레이션 1개를 페이지네이션으로 전부 받는다.
 * 모집공고일 최근 창 + (시도 조회면) 공급지역명 조건.
 * 중간 페이지 실패는 부분 실패로 표시하고 받은 만큼 쓴다.
 */
async function fetchApplyhomeOperation(
  op: (typeof APPLYHOME_OPERATIONS)[number],
  serviceKey: string,
  recruitFrom: string,
  areaNames: string[] | null,
  opts: { fetchFn?: typeof fetch; counter?: { calls: number } } = {},
): Promise<{
  status: OdcloudOutcome["status"];
  items: Record<string, string>[];
  partial: boolean;
  totalCount: number | null;
}> {
  const queries = areaNames ?? [null];
  const items: Record<string, string>[] = [];
  let totalCount: number | null = null;
  let sawOk = false;
  let sawNotRegistered = false;
  let partial = false;
  for (const areaName of queries) {
    for (let page = 1; page <= APPLYHOME_MAX_PAGES; page += 1) {
      const params: Record<string, string> = {
        page: String(page),
        perPage: String(APPLYHOME_PAGE_SIZE),
        "cond[RCRIT_PBLANC_DE::GTE]": recruitFrom,
      };
      if (areaName) params["cond[SUBSCRPT_AREA_CODE_NM::EQ]"] = areaName;
      if (opts.counter) opts.counter.calls += 1;
      const outcome = await fetchOdcloud(
        op.detailEndpoint,
        serviceKey,
        params,
        opts.fetchFn,
      );
      if (outcome.status === "not_registered") {
        sawNotRegistered = true;
        break;
      }
      if (outcome.status !== "ok") {
        partial = true;
        break;
      }
      sawOk = true;
      items.push(...outcome.items);
      if (outcome.totalCount !== null) {
        totalCount = (totalCount ?? 0) + outcome.totalCount;
      }
      const total = outcome.totalCount;
      if (
        outcome.items.length < APPLYHOME_PAGE_SIZE ||
        (total !== null && page * APPLYHOME_PAGE_SIZE >= total)
      ) {
        break;
      }
      if (page === APPLYHOME_MAX_PAGES) partial = true; // 상한 도달 — 빠진 공고 가능
    }
  }
  return {
    status: sawOk ? "ok" : sawNotRegistered ? "not_registered" : "error",
    items,
    // 한 지역만 성공한 결과도 불완전하다.
    partial: partial || (sawOk && sawNotRegistered),
    totalCount,
  };
}

export interface ApplyhomeCollectResult {
  status: "ok" | "partial" | "error";
  apiCalls: number;
  failedOps: string[];
  inserted: number;
  updated: number;
  changedFields: number;
  quarantined: number;
  missingMarked: number;
  mdlDeferred: number;
}

/**
 * 수집 1회(PR #52 선별 이식 B블록): 전국 목록 3개 오퍼레이션 →
 * 신규·변경 공고만 주택형 조회 → D1 동기화(변경 숨김·격리·사라진
 * 공고) → 실행 기록. 수집 Worker의 Cron이 부르고, 테스트는
 * fetchFn을 주입해 검증한다. 키·토큰은 반환값·로그에 넣지 않는다.
 *
 * 무료 한도(Kim 결정: 무료로 운영): 목록 최대 15회 + 주택형
 * 실행당 20건 = 서브리퀘스트 최대 35회(한도 50). 상수는
 * applyhomeStore.ts의 APPLYHOME_COLLECT_BUDGET 한 곳에서 온다.
 * 못 받은 주택형은 mdlCheckedAt이 비어 다음 수집에서 이어받는다.
 * D1 쓰기는 syncApplyhomeStore가 batch()로 묶고, 바뀌지 않은
 * 공고는 upsert를 생략한다.
 *
 * 아직 아무도 부르지 않는다 — Worker 배포(C블록)와 읽기 경로
 * 전환(E블록) 전까지 라이브 조회 경로는 그대로다.
 */
export async function collectApplyhome(
  env: Env,
  opts: { now?: Date; fetchFn?: typeof fetch } = {},
): Promise<ApplyhomeCollectResult> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const fetchFn = opts.fetchFn ?? fetch;
  const empty: ApplyhomeCollectResult = {
    status: "error",
    apiCalls: 0,
    failedOps: [],
    inserted: 0,
    updated: 0,
    changedFields: 0,
    quarantined: 0,
    missingMarked: 0,
    mdlDeferred: 0,
  };
  if (!env.DB) {
    return { ...empty, failedOps: ["D1 바인딩 없음"] };
  }
  const db = env.DB;
  let runId = 0;
  try {
    runId = await startApplyhomeRun(db, nowIso);
  } catch {
    // 테이블이 없으면(마이그레이션 0006 미적용) 수집 자체가 불가능하다.
    return { ...empty, failedOps: ["수집 저장소 테이블 없음(마이그레이션 0006)"] };
  }
  const finish = async (
    result: ApplyhomeCollectResult,
  ): Promise<ApplyhomeCollectResult> => {
    try {
      await finishApplyhomeRun(db, runId, {
        finishedAt: new Date().toISOString(),
        status: result.status,
        apiCalls: result.apiCalls,
        failedOps: result.failedOps,
      });
    } catch {
      // 기록 실패가 수집 결과를 뒤집지는 않는다.
    }
    return result;
  };

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return finish({ ...empty, failedOps: ["수집 키 미설정"] });
  }
  const normalizedKey = normalizeServiceKey(serviceKey);
  const kstToday = kstDateString(0, now.getTime());
  const recruitFrom = kstDateString(-APPLYHOME_RECRUIT_WINDOW_DAYS, now.getTime());
  const counter = { calls: 0 };
  const failedOps: string[] = [];

  const results = await Promise.all(
    APPLYHOME_OPERATIONS.map(async (op) => ({
      op,
      ...(await fetchApplyhomeOperation(op, normalizedKey, recruitFrom, null, {
        fetchFn,
        counter,
      })),
    })),
  );
  for (const r of results) {
    if (r.status === "not_registered") {
      failedOps.push(`${r.op.label} 목록: 활용신청 필요`);
    } else if (r.status !== "ok") {
      failedOps.push(`${r.op.label} 목록 조회 실패`);
    } else if (r.partial) {
      failedOps.push(`${r.op.label} 목록 일부 조회 실패`);
    }
  }
  const okResults = results.filter((r) => r.status === "ok");
  if (okResults.length === 0) {
    // 전부 실패하면 저장소를 건드리지 않는다(사라진 공고로 단정 금지).
    return finish({ ...empty, apiCalls: counter.calls, failedOps });
  }
  const completeCategories = new Set<ApplyhomeCategory>(
    okResults.filter((r) => !r.partial).map((r) => r.op.category),
  );

  // 유형 간 중복 제거: 같은 공고가 양쪽에 걸리면 한 번만 남긴다.
  // 구분별 접수 일정은 원본 item에서 공고 키로 붙인다(라이브 파서는
  // 합친 기간만 만든다).
  const phasesByKey = new Map<string, ApplyhomeReceiptPhase[]>();
  for (const r of okResults) {
    for (const item of r.items) {
      const key = `${(item.HOUSE_MANAGE_NO ?? "").trim()}:${(item.PBLANC_NO ?? "").trim()}`;
      if (!phasesByKey.has(key)) {
        phasesByKey.set(key, applyhomeReceiptPhases(item, r.op.category));
      }
    }
  }
  const seen = new Set<string>();
  const merged = okResults
    .flatMap((r) => applyhomeNoticesFromItems(r.items, r.op.category, kstToday))
    .filter((notice) => {
      const key = applyhomeStoreKey(notice);
      if (seen.has(key)) return false;
      seen.add(key);
      notice.receiptPhases = phasesByKey.get(key) ?? [];
      return true;
    });

  // 주택형(Mdl)은 신규·상세 변경·이전 수집에서 못 받은 공고만 조회한다.
  const existing = new Map(
    (await readApplyhomeStore(db)).map((row) => [row.noticeKey, row]),
  );
  const detailFields = [
    "receiptPhases",
    "winnerDate",
    "contractBegin",
    "contractEnd",
    "totalHouseholds",
  ] as const;
  const mdlTargets = merged.filter((notice) => {
    if (!notice.houseManageNo) return false;
    const prev = existing.get(applyhomeStoreKey(notice));
    if (!prev) return true;
    if (!prev.notice.mdlCheckedAt) return true;
    const hashes = trackedFieldHashes(notice);
    return detailFields.some(
      (field) => prev.fieldHashes[field] !== hashes[field],
    );
  });
  // 무료 한도: 실행당 20건까지만. 나머지는 다음 수집으로 이월한다.
  const mdlNow = mdlTargets.slice(0, APPLYHOME_COLLECT_BUDGET.mdlLimitPerRun);
  const mdlDeferred = mdlTargets.length - mdlNow.length;
  const mdlEndpointByCategory = new Map(
    APPLYHOME_OPERATIONS.map((op) => [op.category, op.mdlEndpoint]),
  );
  const mdlFetchedKeys = new Set<string>();
  let mdlFailed = 0;
  for (let i = 0; i < mdlNow.length; i += APPLYHOME_PRICE_CONCURRENCY) {
    await Promise.all(
      mdlNow.slice(i, i + APPLYHOME_PRICE_CONCURRENCY).map(async (notice) => {
        counter.calls += 1;
        const mdl = await fetchOdcloud(
          mdlEndpointByCategory.get(notice.category) as string,
          normalizedKey,
          {
            page: "1",
            perPage: "100",
            "cond[HOUSE_MANAGE_NO::EQ]": notice.houseManageNo,
          },
          fetchFn,
        );
        if (mdl.status !== "ok") {
          mdlFailed += 1;
          return;
        }
        const price = applyhomePriceFromMdlItems(mdl.items);
        notice.minPriceMan = price.minPriceMan;
        notice.maxPriceMan = price.maxPriceMan;
        notice.houseTypes = price.houseTypes;
        notice.houseTypeDetails = price.houseTypeDetails;
        mdlFetchedKeys.add(applyhomeStoreKey(notice));
      }),
    );
  }
  if (mdlFailed > 0) failedOps.push(`주택형 조회 ${mdlFailed}건 실패`);
  if (mdlDeferred > 0) {
    failedOps.push(`주택형 조회 ${mdlDeferred}건은 다음 수집으로 미룸`);
  }

  const inputs: ApplyhomeSyncInput[] = merged.map((notice) => ({
    notice,
    mdlFetched: mdlFetchedKeys.has(applyhomeStoreKey(notice)),
  }));
  const summary = await syncApplyhomeStore(db, inputs, {
    now: nowIso,
    completeCategories,
  });
  return finish({
    status: failedOps.length > 0 ? "partial" : "ok",
    apiCalls: counter.calls,
    failedOps,
    inserted: summary.inserted,
    updated: summary.updated,
    changedFields: summary.changedFields,
    quarantined: summary.quarantined,
    missingMarked: summary.missingMarked,
    mdlDeferred,
  });
}

/**
 * cond 조회가 0건을 만들 때의 복구 조회. 조건 없이 받아 모집공고일 창을
 * 클라이언트에서 거른다. 정렬이 오래된 순이면 최근 공고가 마지막
 * 페이지에 있으므로, 첫 페이지에 최근 공고가 없으면 totalCount로
 * 마지막 페이지들을 읽는다. (2026-12-22 라이브 전국 0건 대응)
 */
async function fetchApplyhomeOperationUnconditioned(
  op: (typeof APPLYHOME_OPERATIONS)[number],
  serviceKey: string,
  recruitFrom: string,
): Promise<Record<string, string>[]> {
  const recentOnly = (items: Record<string, string>[]) =>
    items.filter((item) => {
      const recruit = odcloudDate(item.RCRIT_PBLANC_DE);
      return recruit === null || recruit >= recruitFrom;
    });
  const probe = await fetchOdcloud(op.detailEndpoint, serviceKey, {
    page: "1",
    perPage: String(APPLYHOME_PAGE_SIZE),
  });
  if (probe.status !== "ok") return [];
  const probeRecent = recentOnly(probe.items);
  const total = probe.totalCount;
  if (probeRecent.length > 0 || total === null || total <= APPLYHOME_PAGE_SIZE) {
    const items = [...probeRecent];
    // 첫 페이지가 최근 공고면 이어지는 페이지도 같은 창일 수 있다.
    for (
      let page = 2;
      page <= APPLYHOME_MAX_PAGES && total !== null && (page - 1) * APPLYHOME_PAGE_SIZE < total;
      page += 1
    ) {
      const outcome = await fetchOdcloud(op.detailEndpoint, serviceKey, {
        page: String(page),
        perPage: String(APPLYHOME_PAGE_SIZE),
      });
      if (outcome.status !== "ok") break;
      const recent = recentOnly(outcome.items);
      items.push(...recent);
      if (recent.length === 0) break;
    }
    return items;
  }
  const lastPage = Math.ceil(total / APPLYHOME_PAGE_SIZE);
  const firstPage = Math.max(2, lastPage - APPLYHOME_MAX_PAGES + 1);
  const items: Record<string, string>[] = [];
  for (let page = firstPage; page <= lastPage; page += 1) {
    const outcome = await fetchOdcloud(op.detailEndpoint, serviceKey, {
      page: String(page),
      perPage: String(APPLYHOME_PAGE_SIZE),
    });
    if (outcome.status !== "ok") break;
    items.push(...recentOnly(outcome.items));
  }
  return items;
}

// ── 청약홈 원문 목록 복구 경로 ───────────────────────────────────────────────
// odcloud 원본 자체가 0건이어도 청약홈 공식 공고 목록에는 실제 공고가
// 있다(2026-12-22 실측). Space 청약 대시보드가 쓰던 공식 원문 목록
// 파싱을 앱 서버 복구 경로로 가져온다. 읽지 못한 필드는 비운다.
const APPLYHOME_HTML_BASE = "https://www.applyhome.co.kr/ai/aia";
const APPLYHOME_HTML_LISTS: {
  category: ApplyhomeCategory;
  list: string;
  detail: string;
}[] = [
  { category: "apt", list: "selectAPTLttotPblancListView.do", detail: "selectAPTLttotPblancDetail.do" },
  { category: "remndr", list: "selectAPTRemndrLttotPblancListView.do", detail: "selectAPTRemndrLttotPblancDetailView.do" },
  { category: "urbty", list: "selectOtherLttotPblancListView.do", detail: "selectPRMOLttotPblancDetailView.do" },
];
const APPLYHOME_HTML_SOURCE = "한국부동산원 청약홈 공고 목록 (공식 원문)";

function decodeHtmlText(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

function stripHtmlTags(html: string): string {
  return decodeHtmlText(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchApplyhomeHtml(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "home-guide/1.0 (+https://home-guide-b6q.pages.dev)",
        "Accept-Language": "ko-KR,ko;q=0.9",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 청약홈 목록 표 한 페이지 → 공고 목록. 열 순서는 2026-12-22 원문 실측. */
export function parseApplyhomeListHtml(
  category: ApplyhomeCategory,
  detail: string,
  html: string,
  today: string,
): ApplyhomeNotice[] {
  const notices: ApplyhomeNotice[] = [];
  const rowRe =
    /<tr\s+data-pbno="(\d+)"\s+data-hmno="(\d+)"(?:\s+data-hsecd="(\d+)")?\s+data-honm="([^"]*)"[^>]*>([\s\S]*?)<\/tr>/g;
  for (const match of html.matchAll(rowRe)) {
    const [, pbno = "", hmno = "", hsecd, honm = "", body = ""] = match;
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) =>
      stripHtmlTags(c[1] ?? ""),
    );
    const name = decodeHtmlText(honm).trim();
    if (!name || cells.length < 7) continue;
    // apt: 지역,주택구분,분양/임대,주택명,시공사,문의처,모집공고일,청약기간,발표
    // remndr: 지역,구분,주택명,시행사,모집공고일,청약기간,발표
    // urbty(other): 지역,주택구분,주택명,시행사,문의처,모집공고일,청약기간,발표
    const idx =
      category === "apt"
        ? { region: 0, cat: 1, rent: 2, builder: 4, notice: 6, apply: 7, winner: 8 }
        : category === "remndr"
          ? { region: 0, cat: 1, rent: -1, builder: 3, notice: 4, apply: 5, winner: 6 }
          : { region: 0, cat: 1, rent: -1, builder: 3, notice: 5, apply: 6, winner: 7 };
    const applyDates = (cells[idx.apply] ?? "").match(/\d{4}-\d{2}-\d{2}/g) ?? [];
    const receiptBegin = applyDates[0] ?? null;
    const receiptEnd = applyDates[1] ?? applyDates[0] ?? null;
    const winnerDate =
      (cells[idx.winner] ?? "").match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
    const classified = applyhomeNoticeStatus(
      { receiptBegin, receiptEnd, winnerDate, contractBegin: null, contractEnd: null },
      today,
    );
    const houseTypeName = [
      cells[idx.cat] ?? "",
      idx.rent >= 0 ? (cells[idx.rent] ?? "") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    notices.push({
      houseManageNo: hmno,
      pblancNo: pbno,
      category,
      categoryLabel: APPLYHOME_CATEGORY_LABEL[category],
      status: classified.status,
      statusLabel: classified.statusLabel,
      receiptDays: classified.receiptDays,
      name,
      areaName: cells[idx.region] ?? "",
      address: "",
      houseTypeName,
      recruitDate: odcloudDate(cells[idx.notice]),
      receiptBegin,
      receiptEnd,
      winnerDate,
      contractBegin: null,
      contractEnd: null,
      totalHouseholds: null,
      builder: cells[idx.builder] ?? "",
      url: safeApplyhomeUrl(
        `${APPLYHOME_HTML_BASE}/${detail}?houseManageNo=${hmno}&pblancNo=${pbno}${hsecd ? `&houseSecd=${hsecd}` : ""}`,
      ),
      minPriceMan: null,
      maxPriceMan: null,
      houseTypes: [],
      houseTypeDetails: [],
    });
  }
  return notices;
}

/** 상세 원문에서 공급규모·계약일·공급금액 범위만 읽는다. 없으면 비운다. */
export function parseApplyhomeDetailHtml(html: string): {
  totalHouseholds: number | null;
  contractBegin: string | null;
  contractEnd: string | null;
  minPriceMan: number | null;
  maxPriceMan: number | null;
} {
  const text = stripHtmlTags(html);
  const units = text.match(/공급규모\s*([\d,]+)\s*세대/);
  const totalHouseholds = units?.[1]
    ? Number(units[1].replace(/,/g, ""))
    : null;
  const contract = text.match(
    /계약일\s*(\d{4}-\d{2}-\d{2})(?:\s*~\s*(\d{4}-\d{2}-\d{2}))?/,
  );
  let amounts: number[] = [];
  const aptAt = text.indexOf("공급금액(최고가 기준)");
  const otherAt = text.indexOf("공급금액 및 입주예정월");
  if (aptAt >= 0) {
    amounts = [...text.slice(aptAt, aptAt + 3000).matchAll(/\d{3}\.\d{4}[A-Z]?\s+([\d,]+)/g)].map(
      (m) => Number((m[1] ?? "").replace(/,/g, "")),
    );
  } else if (otherAt >= 0) {
    amounts = [...text.slice(otherAt, otherAt + 4000).matchAll(/\d{2,3}[A-Z](?:-\d+)?\s+([\d,]{4,})/g)].map(
      (m) => Number((m[1] ?? "").replace(/,/g, "")),
    );
  }
  const valid = amounts.filter((n) => n >= 1000 && n <= 2_000_000);
  return {
    totalHouseholds:
      totalHouseholds !== null && totalHouseholds > 0 && totalHouseholds <= 100_000
        ? totalHouseholds
        : null,
    contractBegin: contract?.[1] ?? null,
    contractEnd: contract?.[2] ?? contract?.[1] ?? null,
    minPriceMan: valid.length ? Math.min(...valid) : null,
    maxPriceMan: valid.length ? Math.max(...valid) : null,
  };
}

async function fetchApplyhomeHtmlNotices(
  areaNames: string[] | null,
  today: string,
): Promise<ApplyhomeNotice[]> {
  const seen = new Set<string>();
  const notices: ApplyhomeNotice[] = [];
  await Promise.all(
    APPLYHOME_HTML_LISTS.map(async ({ category, list, detail }) => {
      for (let page = 1; page <= 8; page += 1) {
        const html = await fetchApplyhomeHtml(
          `${APPLYHOME_HTML_BASE}/${list}?pageIndex=${page}`,
        );
        if (!html) break;
        const rows = parseApplyhomeListHtml(category, detail, html, today);
        if (rows.length === 0) break;
        let fresh = 0;
        let live = 0;
        for (const row of rows) {
          const key = `${row.houseManageNo}:${row.pblancNo}`;
          const isLive =
            (row.receiptEnd !== null && row.receiptEnd >= today) ||
            (row.winnerDate !== null && row.winnerDate >= today) ||
            (row.receiptEnd === null && row.winnerDate === null);
          if (isLive) live += 1;
          if (seen.has(key)) continue;
          seen.add(key);
          fresh += 1;
          if (areaNames && !areaNames.includes(row.areaName)) continue;
          notices.push(row);
        }
        // 공고일 최신순 목록이라 전부 종료된 페이지 뒤는 더 오래됐다.
        if (fresh === 0 || live === 0) break;
      }
    }),
  );
  return notices;
}

/** 캐시된 공고의 상태·정렬·건수를 오늘 기준으로 다시 계산한다. */
function recomputeApplyhomePayload(
  payload: ApplyhomePayload,
  kstToday: string,
): ApplyhomePayload {
  const notices = filterUpcomingNotices(
    payload.notices,
    kstToday,
    Number.MAX_SAFE_INTEGER,
  );
  // 표시 목록에서 빠진 건수(일정 종료)만큼 전체도 줄인다. 상한 때문에
  // 표시 목록보다 많던 전체를 그대로 두면 분모가 실제보다 커진다.
  const dropped = payload.notices.length - notices.length;
  // 옛 캐시에 남은 진단 필드는 응답에 다시 싣지 않는다(B3).
  const { diagnostics: _diagnostics, ...rest } = payload as ApplyhomePayload & {
    diagnostics?: unknown;
  };
  return {
    ...rest,
    notices,
    counts: {
      total: Math.max(
        notices.length,
        (payload.counts?.total ?? notices.length) - dropped,
      ),
      closing: notices.filter((n) => n.status === "closing").length,
      open: notices.filter((n) => n.status === "open").length,
      upcoming: notices.filter((n) => n.status === "upcoming").length,
      waiting: notices.filter((n) => n.status === "waiting").length,
      unknown: notices.filter((n) => n.status === "unknown").length,
      remndr: notices.filter((n) => n.category === "remndr").length,
    },
  };
}


/** 수집 지연 경고 기준(2시간)·폴백 기준(24시간). src/cheongyak.ts와 같은 값. */
const APPLYHOME_COLLECT_DELAYED_MS = 2 * 60 * 60 * 1000;
const APPLYHOME_COLLECT_STALE_MS = 24 * 60 * 60 * 1000;

/**
 * 수집 저장소(D1) 읽기 경로(E블록). 성공하면 payload를, 읽을 수
 * 없으면 null을 돌려 호출부가 기존 요청 시 조회로 폴백한다.
 * 폴백 조건: D1 없음, 테이블 없음·읽기 실패, 수집 성공 기록 없음,
 * 마지막 성공이 24시간 초과(stale), 현재 공고 0건.
 * 격리·사라진 공고는 저장소 조회에서 빠지고, 바뀐 필드는 운영자
 * 확인 전까지 비운다(빈값 채움 제외). 건수·정렬은 직접 조회와 같은
 * filterUpcomingNotices로 계산해 숫자 기준을 하나로 유지한다.
 */
async function tryApplyhomeStorePayload(
  env: Env,
  opts: {
    nationwide: boolean;
    areaNames: string[] | null;
    scope: string;
    areaName: string;
    kstToday: string;
  },
): Promise<{ payload: ApplyhomePayload } | { reason: string }> {
  if (!env.DB) return { reason: "db-not-bound" };
  try {
    const runs = await readApplyhomeRuns(env.DB);
    const collectedAt = runs.lastSuccess?.finishedAt ?? null;
    if (!collectedAt) return { reason: "never-collected" };
    const ageMs = Date.now() - Date.parse(collectedAt);
    if (!Number.isFinite(ageMs) || ageMs > APPLYHOME_COLLECT_STALE_MS) {
      return { reason: "collect-stale" };
    }
    const rows = await readPublicApplyhomeStore(env.DB, opts.areaNames);
    if (rows.length === 0) return { reason: "store-empty" };
    const keys = rows.map((row) => row.noticeKey);
    const [unconfirmed, confirmed] = await Promise.all([
      readApplyhomeChangesForKeys(env.DB, keys, false),
      readApplyhomeChangesForKeys(env.DB, keys, true),
    ]);
    const noticesAll = rows.map((row) =>
      toPublicApplyhomeNotice(
        { ...row, hiddenFields: effectiveHiddenFields(row, unconfirmed.get(row.noticeKey) ?? []) },
        confirmed.get(row.noticeKey) ?? [],
      ),
    );
    const allCurrent = filterUpcomingNotices(
      noticesAll,
      opts.kstToday,
      Number.MAX_SAFE_INTEGER,
    );
    if (allCurrent.length === 0) return { reason: "store-no-current" };
    const listLimit = opts.nationwide
      ? APPLYHOME_LIST_LIMIT_NATIONWIDE
      : APPLYHOME_LIST_LIMIT_SIDO;
    const collectDelayed = ageMs > APPLYHOME_COLLECT_DELAYED_MS;
    const partial = runs.latest?.status === "partial";
    return {
      payload: {
        ok: true,
        status: "ok",
        scope: opts.scope,
        notices: allCurrent.slice(0, listLimit),
        counts: {
          total: allCurrent.length,
          closing: allCurrent.filter((n) => n.status === "closing").length,
          open: allCurrent.filter((n) => n.status === "open").length,
          upcoming: allCurrent.filter((n) => n.status === "upcoming").length,
          waiting: allCurrent.filter((n) => n.status === "waiting").length,
          unknown: allCurrent.filter((n) => n.status === "unknown").length,
          remndr: allCurrent.filter((n) => n.category === "remndr").length,
        },
        source: APPLYHOME_SOURCE,
        applyUrl: APPLYHOME_APPLY_URL,
        fetchedAt: new Date().toISOString(),
        collectedAt,
        collectDelayed,
        dataSource: "store",
        areaName: opts.areaName,
        refreshMinutes: APPLYHOME_REFRESH_MINUTES,
        stale: false,
        partial,
        note:
          "접수 일정·자격은 청약홈 공고 원문이 기준이에요. 분양가는 주택형별 분양최고금액 범위예요." +
          (collectDelayed
            ? " 공고 수집이 늦어지고 있어 최신 공고가 빠져 있을 수 있어요."
            : "") +
          (partial ? " 일부 수집이 실패해 빠진 공고가 있을 수 있어요." : ""),
      },
    };
  } catch {
    // 테이블 없음 등. 사유 코드는 진단에만 남기고 직접 조회로 폴백한다.
    return { reason: "store-read-failed" };
  }
}

async function handleApplyhome(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;

  // 범위: scope="nationwide"면 전국 일괄, sido면 해당 시도만.
  // 옛 클라이언트 areaName 문자열은 받되, 빈 본문을 조용히 서울로
  // 보지 않고 검증 오류로 끊는다(B3 조용한 기본값 제거).
  // 전남광주통합특별시는 청약홈이 "광주"·"전남"으로 분리 유지해
  // (2026-12-15 실측) 두 지역을 모두 조회해 합친다.
  const nationwide = body.value.scope === "nationwide" || body.value.sido === "all";
  const sido = isSido(body.value.sido) ? body.value.sido : null;
  const knownAreaNames = new Set(Object.values(APPLYHOME_AREA_BY_SIDO).flat());
  const legacyAreaNameRaw =
    typeof body.value.areaName === "string" ? body.value.areaName.trim() : "";
  const legacyAreaName = knownAreaNames.has(legacyAreaNameRaw)
    ? legacyAreaNameRaw
    : null;
  if (!nationwide && !sido && !legacyAreaName) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "조회 범위를 알려주세요. scope=nationwide 또는 sido가 필요합니다.",
    );
  }
  const areaNames = nationwide
    ? null
    : sido
      ? APPLYHOME_AREA_BY_SIDO[sido]
      : [legacyAreaName as string];
  const scope = nationwide
    ? "nationwide"
    : (sido ??
      (Object.entries(APPLYHOME_AREA_BY_SIDO).find(([, names]) =>
        names.includes(legacyAreaName as string),
      )?.[0] as string));
  const areaName = nationwide ? "전국" : (areaNames as string[]).join("·");
  const kstToday = kstDateString();
  const cacheKey = `applyhome:v6:${nationwide ? "nationwide" : (areaNames as string[]).join("+")}`;
  const cached =
    (await readApplyhomeEdgeCache(cacheKey, isApplyhomePayload, APPLYHOME_CACHE_TTL_MS)) ??
    readApplyhomeMemoryCache(cacheKey, isApplyhomePayload, APPLYHOME_CACHE_TTL_MS) ??
    (await readPayloadCache(env, cacheKey, isApplyhomePayload, APPLYHOME_CACHE_TTL_MS));
  if (cached) {
    return jsonResponse(200, {
      ...recomputeApplyhomePayload(cached, kstToday),
      stale: false,
    });
  }

  // E블록: 수집 저장소를 먼저 읽는다. 실패·stale·빈 저장소면
  // 아래 기존 요청 시 조회로 폴백한다(빈 화면 후퇴 방지).
  const storeResult = await tryApplyhomeStorePayload(env, {
    nationwide,
    areaNames,
    scope,
    areaName,
    kstToday,
  });
  if ("payload" in storeResult) {
    writeApplyhomeMemoryCache(cacheKey, storeResult.payload);
    await writeApplyhomeEdgeCache(cacheKey, storeResult.payload);
    await writePayloadCache(env, cacheKey, storeResult.payload);
    return jsonResponse(200, storeResult.payload);
  }
  const storeFallbackReason = storeResult.reason;

  const statusPayload = (
    status: ApplyhomePayload["status"],
    note: string,
  ): ApplyhomePayload => ({
    ok: true,
    status,
    scope,
    notices: [],
    source: APPLYHOME_SOURCE,
    applyUrl: APPLYHOME_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    areaName,
    refreshMinutes: APPLYHOME_REFRESH_MINUTES,
    note,
  });

  // 업스트림이 죽으면 24시간 이내 캐시를 낡은 데이터로 표시해 돌려준다.
  const staleOr = async (
    status: ApplyhomePayload["status"],
    note: string,
  ): Promise<Response> => {
    const stale =
      (await readApplyhomeEdgeCache(cacheKey, isApplyhomePayload, APPLYHOME_STALE_TTL_MS)) ??
      readApplyhomeMemoryCache(cacheKey, isApplyhomePayload, APPLYHOME_STALE_TTL_MS) ??
      (await readPayloadCache(env, cacheKey, isApplyhomePayload, APPLYHOME_STALE_TTL_MS));
    if (stale) {
      return jsonResponse(200, {
        ...recomputeApplyhomePayload(stale, kstToday),
        stale: true,
        note: "새로 불러오지 못해 이전 조회 결과를 보여줘요. 접수 일정은 공고 원문을 확인하세요.",
      });
    }
    return jsonResponse(200, statusPayload(status, note));
  };

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return staleOr(
      "key_not_set",
      "청약 분양정보 자동 조회 키가 아직 등록되지 않았어요.",
    );
  }
  const normalizedKey = normalizeServiceKey(serviceKey);
  const recruitFrom = kstDateString(-APPLYHOME_RECRUIT_WINDOW_DAYS);
  const results = await Promise.all(
    APPLYHOME_OPERATIONS.map(async (op) => ({
      op,
      ...(await fetchApplyhomeOperation(op, normalizedKey, recruitFrom, areaNames)),
    })),
  );
  if (results.every((r) => r.status === "not_registered")) {
    return staleOr(
      "not_registered",
      "청약홈 분양정보는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요.",
    );
  }
  const okResults = results.filter((r) => r.status === "ok");
  if (okResults.length === 0) {
    return staleOr(
      "error",
      "분양정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
    );
  }
  // 유형 간·지역 간 중복 제거: 같은 공고가 양쪽에 걸리면 한 번만 남긴다.
  const dedupeNotices = (list: ApplyhomeNotice[]): ApplyhomeNotice[] => {
    const seen = new Set<string>();
    return list
      // 시도 조회에서는 공급지역명이 어긋난 공고를 버린다(지역 오분류 방지).
      .filter(
        (notice) =>
          nationwide ||
          !notice.areaName ||
          (areaNames as string[]).includes(notice.areaName),
      )
      .filter((notice) => {
        const key = notice.houseManageNo
          ? `${notice.houseManageNo}:${notice.pblancNo}`
          : `${notice.category}:${notice.name}:${notice.address}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };
  let merged = dedupeNotices(
    okResults.flatMap((r) =>
      applyhomeNoticesFromItems(r.items, r.op.category, kstToday),
    ),
  );
  const listLimit = nationwide
    ? APPLYHOME_LIST_LIMIT_NATIONWIDE
    : APPLYHOME_LIST_LIMIT_SIDO;
  let allCurrent = filterUpcomingNotices(merged, kstToday, Number.MAX_SAFE_INTEGER);
  // 0건 자가 복구(2026-12-22 라이브 전국 0건): cond 조회가 비었거나
  // 페이지 상한에 잘려 현재 공고가 하나도 안 남으면, 조건 없는 조회로
  // 다시 찾고, 그래도 비면 청약홈 공식 원문 목록으로 채운다.
  let fallback: "none" | "odcloud-unconditioned" | "applyhome-html" = "none";
  if (allCurrent.length === 0) {
    const recovered = await Promise.all(
      okResults.map(async (r) => ({
        op: r.op,
        items: await fetchApplyhomeOperationUnconditioned(
          r.op,
          normalizedKey,
          recruitFrom,
        ),
      })),
    );
    const recoveredMerged = dedupeNotices(
      recovered.flatMap((r) =>
        applyhomeNoticesFromItems(r.items, r.op.category, kstToday),
      ),
    );
    const recoveredCurrent = filterUpcomingNotices(
      recoveredMerged,
      kstToday,
      Number.MAX_SAFE_INTEGER,
    );
    if (recoveredCurrent.length > 0) {
      fallback = "odcloud-unconditioned";
      merged = recoveredMerged;
      allCurrent = recoveredCurrent;
    } else {
      const htmlNotices = dedupeNotices(
        await fetchApplyhomeHtmlNotices(areaNames, kstToday),
      );
      const htmlCurrent = filterUpcomingNotices(
        htmlNotices,
        kstToday,
        Number.MAX_SAFE_INTEGER,
      );
      if (htmlCurrent.length > 0) {
        fallback = "applyhome-html";
        merged = htmlNotices;
        allCurrent = htmlCurrent;
      }
    }
  }
  let notices = allCurrent.slice(0, listLimit);
  const counts: ApplyhomeCounts = {
    total: allCurrent.length,
    closing: allCurrent.filter((n) => n.status === "closing").length,
    open: allCurrent.filter((n) => n.status === "open").length,
    upcoming: allCurrent.filter((n) => n.status === "upcoming").length,
    waiting: allCurrent.filter((n) => n.status === "waiting").length,
    unknown: allCurrent.filter((n) => n.status === "unknown").length,
    remndr: allCurrent.filter((n) => n.category === "remndr").length,
  };

  // 분양가는 앞쪽 공고만 붙인다(공고당 1회 호출, 공고별 24시간 캐시).
  // 실패해도 목록은 유지한다.
  const priceLimit = nationwide
    ? APPLYHOME_PRICE_LIMIT_NATIONWIDE
    : APPLYHOME_PRICE_LIMIT_SIDO;
  const mdlEndpointByCategory = new Map(
    APPLYHOME_OPERATIONS.map((op) => [op.category, op.mdlEndpoint]),
  );
  const priceTargets = notices.slice(0, priceLimit).filter((n) => n.houseManageNo);
  if (fallback === "applyhome-html") {
    // 원문 목록에는 세대수·계약일·분양가가 없어 상세 원문에서만 보강한다.
    for (let i = 0; i < priceTargets.length; i += APPLYHOME_PRICE_CONCURRENCY) {
      await Promise.all(
        priceTargets.slice(i, i + APPLYHOME_PRICE_CONCURRENCY).map(async (notice) => {
          if (!notice.url) return;
          const html = await fetchApplyhomeHtml(notice.url);
          if (!html) return;
          const detail = parseApplyhomeDetailHtml(html);
          notice.totalHouseholds = detail.totalHouseholds;
          notice.contractBegin = detail.contractBegin;
          notice.contractEnd = detail.contractEnd;
          notice.minPriceMan = detail.minPriceMan;
          notice.maxPriceMan = detail.maxPriceMan;
          const reclassified = applyhomeNoticeStatus(notice, kstToday);
          notice.status = reclassified.status;
          notice.statusLabel = reclassified.statusLabel;
          notice.receiptDays = reclassified.receiptDays;
        }),
      );
    }
    // 계약 일정 보강으로 종료가 확정된 공고는 빼고 건수를 다시 센다.
    allCurrent = filterUpcomingNotices(allCurrent, kstToday, Number.MAX_SAFE_INTEGER);
    notices = allCurrent.slice(0, listLimit);
    counts.total = allCurrent.length;
    counts.closing = allCurrent.filter((n) => n.status === "closing").length;
    counts.open = allCurrent.filter((n) => n.status === "open").length;
    counts.upcoming = allCurrent.filter((n) => n.status === "upcoming").length;
    counts.waiting = allCurrent.filter((n) => n.status === "waiting").length;
    counts.unknown = allCurrent.filter((n) => n.status === "unknown").length;
    counts.remndr = allCurrent.filter((n) => n.category === "remndr").length;
  }
  for (let i = 0; fallback !== "applyhome-html" && i < priceTargets.length; i += APPLYHOME_PRICE_CONCURRENCY) {
    await Promise.all(
      priceTargets.slice(i, i + APPLYHOME_PRICE_CONCURRENCY).map(async (notice) => {
        const priceCacheKey =
          `applyhome-price:${notice.category}:${notice.houseManageNo}:${notice.pblancNo}`;
        const cachedPrice =
          (await readApplyhomeEdgeCache(priceCacheKey, isApplyhomePriceCache, APPLYHOME_STALE_TTL_MS)) ??
          readApplyhomeMemoryCache(priceCacheKey, isApplyhomePriceCache, APPLYHOME_STALE_TTL_MS) ??
          (await readPayloadCache(env, priceCacheKey, isApplyhomePriceCache, APPLYHOME_STALE_TTL_MS));
        if (cachedPrice) {
          notice.minPriceMan = cachedPrice.minPriceMan;
          notice.maxPriceMan = cachedPrice.maxPriceMan;
          notice.houseTypes = cachedPrice.houseTypes;
          notice.houseTypeDetails = cachedPrice.houseTypeDetails ?? [];
          return;
        }
        const mdl = await fetchOdcloud(
          mdlEndpointByCategory.get(notice.category) as string,
          normalizedKey,
          {
            page: "1",
            perPage: "100",
            "cond[HOUSE_MANAGE_NO::EQ]": notice.houseManageNo,
          },
        );
        if (mdl.status !== "ok") return;
        const price = applyhomePriceFromMdlItems(mdl.items);
        notice.minPriceMan = price.minPriceMan;
        notice.maxPriceMan = price.maxPriceMan;
        notice.houseTypes = price.houseTypes;
        notice.houseTypeDetails = price.houseTypeDetails;
        const pricePayload = { fetchedAt: new Date().toISOString(), ...price };
        writeApplyhomeMemoryCache(priceCacheKey, pricePayload);
        await writeApplyhomeEdgeCache(priceCacheKey, pricePayload);
        await writePayloadCache(env, priceCacheKey, pricePayload);
      }),
    );
  }

  const partial =
    okResults.length < results.length || results.some((r) => r.partial);
  const payload: ApplyhomePayload = {
    ok: true,
    status: "ok",
    scope,
    notices,
    counts,
    source: fallback === "applyhome-html" ? APPLYHOME_HTML_SOURCE : APPLYHOME_SOURCE,
    applyUrl: APPLYHOME_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    areaName,
    refreshMinutes: APPLYHOME_REFRESH_MINUTES,
    stale: false,
    partial,
    dataSource: "live",
    note:
      "접수 일정·자격은 청약홈 공고 원문이 기준이에요. 분양가는 주택형별 분양최고금액 범위예요." +
      // 폴백 응답에는 변경 숨김이 적용되지 않았음을 화면에 알린다.
      " 수집 저장소를 읽지 못해 직접 조회했어요. 바뀐 내용은 확인 전일 수 있어요." +
      (partial ? " 일부 조회가 실패해 빠진 공고가 있을 수 있어요." : ""),
  };
  // 업스트림 진단은 서버 로그에만 남긴다(B3). 0건이 서버 필터 결과인지
  // 업스트림 원본 자체가 0인지 여기서 분리한다.
  console.log("applyhome upstream", {
    recruitFrom,
    fallback,
    upstream: results.map((r) => ({
      category: r.op.category,
      status: r.status,
      totalCount: r.totalCount,
      fetchedItems: r.items.length,
    })),
    mergedNotices: merged.length,
    source: "live-fallback",
    reason: storeFallbackReason,
  });
  // 부분 실패·0건 결과는 캐시하지 않는다. 다음 조회에서 다시 시도한다.
  if (!partial && counts.total > 0) {
    writeApplyhomeMemoryCache(cacheKey, payload);
    await writeApplyhomeEdgeCache(cacheKey, payload);
    await writePayloadCache(env, cacheKey, payload);
  }
  return jsonResponse(200, payload);
}

// ── 공공임대 공고 (LH 분양임대공고 + 마이홈 모집공고·단지정보) ─────────────
// 공공데이터포털 활용신청 완료 API 5종을 같은 일반 인증키(MOLIT_SERVICE_KEY)로
// 조회한다. 키는 서버 Secret에만 두고 응답·로그 어디에도 노출하지 않는다.
// - LH 분양임대공고문 조회(15058530): 임대(06)·신혼희망타운(39) 공고 목록.
// - LH 공고별 상세정보(15057999)·공급정보(15056765): 앞쪽 공고만 조회해
//   주택형별 임대조건(보증금·월임대료) 구조화 필드가 있으면 붙인다.
// - 마이홈 공공주택 모집공고(15108420, HWSPR02 rsdtRcritNtcList):
//   LH·SH·GH 등 기관 공고 통합 + 최소 임대보증금(rentGtn)·최소 월임대료
//   (mtRntchrg) 구조화 필드.
// - 마이홈 공공임대주택 단지정보(15058476, rentalHouseList): 금액이 비어 있는
//   공고에 단지 기본 임대보증금(bassRentGtn)·기본 월임대료(bassMtRntchrg)를
//   단지명 매칭으로 붙인다. "단지 기본금액, 공고문과 다를 수 있음" 표기 필수.
// 자격(소득·자산·무주택) 구조화 필드는 어느 API에도 없어 자격을 단정하지
// 않는다. 화면은 "공고문 확인 필요"로만 안내한다.
// 갱신 주기·캐시는 청약홈과 같은 방식(30분 TTL, 실패 시 24시간 stale,
// 부분 실패는 캐시하지 않음).

export type PublicRentalSourceId = "lh" | "myhome";
export type PublicRentalStatus = "open" | "upcoming" | "unknown";

export interface PublicRentalNotice {
  id: string;
  source: PublicRentalSourceId;
  sourceLabel: string; // "마이홈 모집공고" | "LH 공고"
  title: string;
  complexName: string;
  supplyType: string; // 행복주택·국민임대·통합공공임대 등. 없으면 ""
  houseType: string;
  institution: string;
  regionLabel: string; // "서울 관악구" 등
  address: string;
  status: PublicRentalStatus;
  statusLabel: string;
  recruitDate: string | null;
  beginDate: string | null; // 모집 시작일
  endDate: string | null; // 모집 종료일
  winnerDate: string | null;
  supplyCount: number | null; // 공급호수
  totalHouseholds: number | null;
  /** 최소/기본 임대보증금(원). 구조화 필드가 없으면 null — 지어내지 않는다. */
  minDepositWon: number | null;
  /** 최소/기본 월임대료(원). */
  minMonthlyWon: number | null;
  /** 금액 성격 표기. 금액이 없으면 "". */
  amountNote: string;
  /** 공고 원문 링크. 허용 도메인일 때만 채운다. */
  url: string | null;
}

export interface PublicRentalSourceState {
  id: string;
  label: string;
  status: "ok" | "not_registered" | "error" | "skipped";
  count: number;
}

interface PublicRentalPayload {
  ok: true;
  status: "ok" | "not_registered" | "key_not_set" | "error";
  sido: string;
  areaName: string;
  notices: PublicRentalNotice[];
  counts: { total: number; open: number; upcoming: number; withAmount: number };
  sources: PublicRentalSourceState[];
  // 실응답 필드명 요약은 응답에 싣지 않는다(B3).
  source: string;
  applyUrl: string;
  fetchedAt: string;
  refreshMinutes: number;
  stale?: boolean;
  note?: string;
}

const PUBLIC_RENTAL_SOURCE =
  "LH 분양임대공고·마이홈포털 공공주택 모집공고/단지정보 (공공데이터포털)";
const PUBLIC_RENTAL_APPLY_URL = "https://www.data.go.kr/data/15108420/openapi.do";
export const PUBLIC_RENTAL_REFRESH_MINUTES = 30;
const PUBLIC_RENTAL_CACHE_TTL_MS = PUBLIC_RENTAL_REFRESH_MINUTES * 60 * 1000;
const PUBLIC_RENTAL_STALE_TTL_MS = 24 * 60 * 60 * 1000;
const PUBLIC_RENTAL_FETCH_TIMEOUT_MS = 8_000;
const PUBLIC_RENTAL_LIST_LIMIT = 60;
/** LH 상세·공급정보까지 조회하는 공고 수 상한(공고당 2회 호출). */
const PUBLIC_RENTAL_LH_DETAIL_LIMIT = 6;
/** 단지정보 조회 시군구 수 상한. */
const PUBLIC_RENTAL_COMPLEX_SIGUNGU_LIMIT = 5;

const LH_NOTICE_ENDPOINT =
  "https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1";
const LH_DETAIL_ENDPOINT =
  "https://apis.data.go.kr/B552555/lhLeaseNoticeDtlInfo1/getLeaseNoticeDtlInfo1";
const LH_SUPPLY_ENDPOINT =
  "https://apis.data.go.kr/B552555/lhLeaseNoticeSplInfo1/getLeaseNoticeSplInfo1";
const MYHOME_NOTICE_ENDPOINT =
  "https://apis.data.go.kr/1613000/HWSPR02/rsdtRcritNtcList";
const MYHOME_COMPLEX_ENDPOINT = "https://data.myhome.go.kr/rentalHouseList";

/** 시도 코드 후보. 전남광주통합특별시(12)는 기관 API가 옛 광주(29)·전남(46)
 * 코드로 유지할 수 있어 함께 조회하고 중복을 제거한다. */
export function publicRentalAreaCodes(sido: Sido): string[] {
  if (sido === "jeonnamgwangju") return ["12", "29", "46"];
  return [SIDO_CODE[sido]];
}

/** 공고 원문 링크 허용 도메인. 그 밖·깨진 URL은 null(추측 링크 금지). */
export function safePublicRentalUrl(text: string | undefined): string | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (
      !/(^|\.)(lh\.or\.kr|myhome\.go\.kr|sh\.co\.kr|gh\.or\.kr|applyhome\.co\.kr)$/.test(
        url.hostname,
      )
    ) {
      return null;
    }
    url.protocol = "https:";
    return url.toString();
  } catch {
    return null;
  }
}

/** 응답 JSON 어디에 있든 객체 배열 행을 전부 모은다(LH dsList·마이홈 item 등
 * 래퍼 형태가 API마다 달라 구조를 단정하지 않는다). */
export function collectObjectRows(value: unknown, depth = 0): Record<string, string>[] {
  if (depth > 5 || value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    const rows: Record<string, string>[] = [];
    for (const entry of value) {
      const record = stringRecord(entry);
      if (record && Object.keys(record).length >= 3) rows.push(record);
      else rows.push(...collectObjectRows(entry, depth + 1));
    }
    return rows;
  }
  const rows: Record<string, string>[] = [];
  for (const entry of Object.values(value as Record<string, unknown>)) {
    if (entry !== null && typeof entry === "object") {
      rows.push(...collectObjectRows(entry, depth + 1));
    }
  }
  return rows;
}

/** 모집 일정으로 상태 분류. 날짜가 없으면 상태명 힌트만 쓰고 단정하지 않는다. */
export function publicRentalStatus(
  beginDate: string | null,
  endDate: string | null,
  statusHint: string,
  today: string,
): { status: PublicRentalStatus; statusLabel: string; closed: boolean } {
  if (endDate && endDate < today) {
    return { status: "unknown", statusLabel: "모집 마감", closed: true };
  }
  if (/마감|종료/.test(statusHint) && !beginDate && !endDate) {
    return { status: "unknown", statusLabel: "모집 마감", closed: true };
  }
  if (beginDate && beginDate > today) {
    const d = dayDiff(today, beginDate);
    return {
      status: "upcoming",
      statusLabel: d === 1 ? "내일 모집 시작" : `모집 예정 D-${d}`,
      closed: false,
    };
  }
  if (beginDate || endDate || /모집중|접수중|공고중/.test(statusHint)) {
    return {
      status: "open",
      statusLabel: endDate ? `모집 중 · ${endDate.slice(5).replace("-", "/")} 마감` : "모집 중",
      closed: false,
    };
  }
  return { status: "unknown", statusLabel: "일정 확인 필요", closed: false };
}

function wonAmount(text: string | undefined): number | null {
  const value = positiveInt(text);
  // 0·음수·비현실적으로 작은 값은 금액으로 보지 않는다.
  return value !== null && value >= 10_000 ? value : null;
}

/** 마이홈 모집공고 item → 공고. rentGtn/mtRntchrg는 최소 금액이다. */
export function myhomeNoticesFromItems(
  items: Record<string, string>[],
  today: string,
): PublicRentalNotice[] {
  const notices: PublicRentalNotice[] = [];
  for (const item of items) {
    const title = (item.pblancNm ?? "").trim();
    if (!title) continue;
    const beginDate = odcloudDate(item.beginDe);
    const endDate = odcloudDate(item.endDe);
    const state = publicRentalStatus(beginDate, endDate, item.sttusNm ?? "", today);
    if (state.closed) continue;
    const deposit = wonAmount(item.rentGtn);
    const monthly = wonAmount(item.mtRntchrg);
    notices.push({
      id: `myhome:${item.pblancId ?? title}:${item.houseSn ?? ""}`,
      source: "myhome",
      sourceLabel: "마이홈 모집공고",
      title,
      complexName: (item.hsmpNm ?? "").trim(),
      supplyType: (item.suplyTyNm ?? "").trim(),
      houseType: (item.houseTyNm ?? "").trim(),
      institution: (item.suplyInsttNm ?? "").trim(),
      regionLabel: [item.brtcNm, item.signguNm]
        .map((v) => (v ?? "").trim())
        .filter(Boolean)
        .join(" "),
      address: (item.fullAdres ?? "").trim(),
      status: state.status,
      statusLabel: state.statusLabel,
      recruitDate: odcloudDate(item.rcritPblancDe),
      beginDate,
      endDate,
      winnerDate: odcloudDate(item.przwnerPresnatnDe),
      supplyCount: positiveInt(item.sumSuplyCo),
      totalHouseholds: positiveInt(item.totHshldCo),
      minDepositWon: deposit,
      minMonthlyWon: monthly,
      amountNote: deposit !== null || monthly !== null ? "공고 최소 금액" : "",
      url:
        safePublicRentalUrl(item.url) ??
        safePublicRentalUrl(item.pcUrl) ??
        safePublicRentalUrl(item.mobileUrl),
    });
  }
  return notices;
}

export interface LhNoticeRaw {
  notice: PublicRentalNotice;
  panId: string;
  splInfTpCd: string;
  ccrCnntSysDsCd: string;
  uppAisTpCd: string;
  aisTpCd: string;
}

/** LH 공고 목록 행 → 공고. 목록에는 보증금·월세 필드가 없다(상세·공급정보에서 확인). */
export function lhNoticesFromItems(
  items: Record<string, string>[],
  today: string,
): LhNoticeRaw[] {
  const out: LhNoticeRaw[] = [];
  for (const item of items) {
    const title = (item.PAN_NM ?? "").trim();
    if (!title) continue;
    const hint = (item.PAN_SS ?? "").trim();
    // 목록 일정 필드는 게시·마감일뿐이라 접수 일정으로 단정하지 않는다.
    const state = publicRentalStatus(null, null, hint, today);
    if (state.closed || /접수마감/.test(hint)) continue;
    out.push({
      panId: (item.PAN_ID ?? "").trim(),
      splInfTpCd: (item.SPL_INF_TP_CD ?? "").trim(),
      ccrCnntSysDsCd: (item.CCR_CNNT_SYS_DS_CD ?? "").trim(),
      uppAisTpCd: (item.UPP_AIS_TP_CD ?? "").trim(),
      aisTpCd: (item.AIS_TP_CD ?? "").trim(),
      notice: {
        id: `lh:${item.PAN_ID ?? title}`,
        source: "lh",
        sourceLabel: "LH 공고",
        title,
        complexName: "",
        supplyType: (item.AIS_TP_CD_NM ?? item.AIS_TP_NM ?? "").trim(),
        houseType: "",
        institution: "LH",
        regionLabel: (item.CNP_CD_NM ?? "").trim(),
        address: "",
        status: state.status,
        statusLabel: hint || state.statusLabel,
        recruitDate: odcloudDate(item.PAN_NT_ST_DT),
        beginDate: null,
        endDate: odcloudDate(item.CLSG_DT),
        winnerDate: null,
        supplyCount: null,
        totalHouseholds: null,
        minDepositWon: null,
        minMonthlyWon: null,
        amountNote: "",
        url: safePublicRentalUrl(item.DTL_URL),
      },
    });
  }
  return out;
}

/**
 * LH 상세·공급정보 행에서 임대조건 금액을 뽑는다. 필드명을 단정하지 않고
 * 보증금/월임대료 계열 키만 본다. 분양가·예정가격(SPL_XPC_AMT 등)은
 * 임대조건이 아니므로 제외한다.
 */
export function lhRentalAmountsFromRows(rows: Record<string, string>[]): {
  minDepositWon: number | null;
  minMonthlyWon: number | null;
} {
  const deposits: number[] = [];
  const monthlies: number[] = [];
  for (const row of rows) {
    for (const [key, raw] of Object.entries(row)) {
      const value = wonAmount(raw);
      if (value === null) continue;
      if (/GMY|보증금/.test(key) && !/전환|CNVRS/.test(key)) deposits.push(value);
      else if (/RFE|RNTCHRG|월임대료|월세/.test(key)) monthlies.push(value);
    }
  }
  return {
    minDepositWon: deposits.length ? Math.min(...deposits) : null,
    minMonthlyWon: monthlies.length ? Math.min(...monthlies) : null,
  };
}

/** 단지정보 행에서 같은 단지명의 기본 금액 최소값을 뽑는다. */
export function complexAmountsFromRows(
  rows: Record<string, string>[],
  complexName: string,
): { minDepositWon: number | null; minMonthlyWon: number | null } {
  const target = complexName.replace(/\s+/g, "");
  if (!target) return { minDepositWon: null, minMonthlyWon: null };
  const matched = rows.filter(
    (row) => (row.hsmpNm ?? "").replace(/\s+/g, "") === target,
  );
  const deposits = matched
    .map((row) => wonAmount(row.bassRentGtn))
    .filter((v): v is number => v !== null);
  const monthlies = matched
    .map((row) => wonAmount(row.bassMtRntchrg))
    .filter((v): v is number => v !== null);
  return {
    minDepositWon: deposits.length ? Math.min(...deposits) : null,
    minMonthlyWon: monthlies.length ? Math.min(...monthlies) : null,
  };
}

interface PublicRentalOutcome {
  status: "ok" | "not_registered" | "error";
  rows: Record<string, string>[];
}

async function fetchPublicRental(
  endpoint: string,
  serviceKey: string,
  params: Record<string, string>,
  keyParam = "serviceKey",
): Promise<PublicRentalOutcome> {
  const url = new URL(endpoint);
  url.searchParams.set(keyParam, serviceKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUBLIC_RENTAL_FETCH_TIMEOUT_MS);
  let res: Response;
  let body: string;
  try {
    res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    body = await res.text();
  } catch {
    return { status: "error", rows: [] };
  } finally {
    clearTimeout(timer);
  }
  const notRegistered =
    res.status === 401 ||
    res.status === 403 ||
    /SERVICE_KEY_IS_NOT_REGISTERED|SERVICE_ACCESS_DENIED|등록되지 않은 인증키|인증키가 유효하지|활용신청/.test(
      body.slice(0, 1000),
    );
  if (notRegistered) return { status: "not_registered", rows: [] };
  if (!res.ok) {
    // 키·URL은 로그에도 남기지 않는다. 상태 코드만 남긴다.
    console.error("public-rental upstream", { httpStatus: res.status });
    return { status: "error", rows: [] };
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (parsed === null) {
    // XML로 오는 경우 item 행만 읽는다.
    const xml = parsePublicDataItems(body);
    if (isNotRegisteredResponse(res.status, xml)) {
      return { status: "not_registered", rows: [] };
    }
    return { status: xml.items.length ? "ok" : "error", rows: xml.items };
  }
  return { status: "ok", rows: collectObjectRows(parsed) };
}

function isPublicRentalPayload(value: unknown): value is PublicRentalPayload {
  return (
    isPlainObject(value) &&
    value.ok === true &&
    value.status === "ok" &&
    Array.isArray(value.notices) &&
    typeof value.fetchedAt === "string"
  );
}

function sortPublicRentalNotices(notices: PublicRentalNotice[]): PublicRentalNotice[] {
  const rank = (n: PublicRentalNotice) =>
    n.status === "open" ? 0 : n.status === "upcoming" ? 1 : 2;
  return [...notices].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const aDate = a.status === "upcoming" ? (a.beginDate ?? "9999") : (a.endDate ?? "9999");
    const bDate = b.status === "upcoming" ? (b.beginDate ?? "9999") : (b.endDate ?? "9999");
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    // 금액이 있는 공고를 먼저 보여준다(핵심 숫자 우선).
    const aAmt = a.minDepositWon !== null || a.minMonthlyWon !== null ? 0 : 1;
    const bAmt = b.minDepositWon !== null || b.minMonthlyWon !== null ? 0 : 1;
    return aAmt - bAmt;
  });
}

async function handlePublicRental(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  if (!isSido(body.value.sido)) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "조회 지역을 알려주세요. sido가 필요합니다.",
    );
  }
  const sido: Sido = body.value.sido;
  const areaName = SIDO_LABEL[sido];
  const today = kstDateString();
  const cacheKey = `public-rental:v1:${sido}`;
  const cached =
    (await readApplyhomeEdgeCache(cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_CACHE_TTL_MS)) ??
    readApplyhomeMemoryCache(cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_CACHE_TTL_MS) ??
    (await readPayloadCache(env, cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_CACHE_TTL_MS));
  if (cached) {
    const { fieldCheck: _fieldCheck, ...rest } = cached as PublicRentalPayload & {
      fieldCheck?: unknown;
    };
    return jsonResponse(200, { ...rest, stale: false });
  }

  const basePayload = (
    status: PublicRentalPayload["status"],
    note: string,
  ): PublicRentalPayload => ({
    ok: true,
    status,
    sido,
    areaName,
    notices: [],
    counts: { total: 0, open: 0, upcoming: 0, withAmount: 0 },
    sources: [],
    source: PUBLIC_RENTAL_SOURCE,
    applyUrl: PUBLIC_RENTAL_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    refreshMinutes: PUBLIC_RENTAL_REFRESH_MINUTES,
    note,
  });

  const staleOr = async (
    status: PublicRentalPayload["status"],
    note: string,
  ): Promise<Response> => {
    const stale =
      (await readApplyhomeEdgeCache(cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_STALE_TTL_MS)) ??
      readApplyhomeMemoryCache(cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_STALE_TTL_MS) ??
      (await readPayloadCache(env, cacheKey, isPublicRentalPayload, PUBLIC_RENTAL_STALE_TTL_MS));
    if (stale) {
      const { fieldCheck: _fieldCheck, ...rest } = stale as PublicRentalPayload & {
        fieldCheck?: unknown;
      };
      return jsonResponse(200, {
        ...rest,
        stale: true,
        note: "새로 불러오지 못해 이전 조회 결과를 보여줘요. 일정·자격은 공고 원문을 확인하세요.",
      });
    }
    return jsonResponse(200, basePayload(status, note));
  };

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return staleOr("key_not_set", "공공임대 공고 자동 조회 키가 아직 등록되지 않았어요.");
  }
  const key = normalizeServiceKey(serviceKey);
  const areaCodes = publicRentalAreaCodes(sido);
  const sources: PublicRentalSourceState[] = [];

  // 마이홈 모집공고: 최근 2개월 공고월 창. 지역 코드는 시도 단위.
  const monthOf = (offsetDays: number) =>
    kstDateString(offsetDays).slice(0, 7).replace("-", "");
  const myhomeResults = await Promise.all(
    areaCodes.map((code) =>
      fetchPublicRental(MYHOME_NOTICE_ENDPOINT, key, {
        brtcCode: code,
        numOfRows: "100",
        pageNo: "1",
        yearMtBegin: monthOf(-62),
        yearMtEnd: monthOf(31),
      }),
    ),
  );
  const myhomeRows = myhomeResults.flatMap((r) => r.rows);
  const myhomeStatus = myhomeResults.some((r) => r.status === "ok")
    ? "ok"
    : myhomeResults.some((r) => r.status === "not_registered")
      ? "not_registered"
      : "error";
  const myhomeNotices = myhomeNoticesFromItems(myhomeRows, today);
  sources.push({
    id: "myhome-notice",
    label: "마이홈 공공주택 모집공고",
    status: myhomeStatus,
    count: myhomeNotices.length,
  });

  // LH 공고 목록: 임대(06)·신혼희망타운(39), 게시일 최근 60일 창.
  const lhResults = await Promise.all(
    areaCodes.flatMap((code) =>
      ["06", "39"].map((upp) =>
        fetchPublicRental(
          LH_NOTICE_ENDPOINT,
          key,
          {
            PG_SZ: "100",
            PAGE: "1",
            UPP_AIS_TP_CD: upp,
            CNP_CD: code,
            PAN_ST_DT: kstDateString(-60).replace(/-/g, ""),
            PAN_ED_DT: kstDateString(0).replace(/-/g, ""),
            PAN_NT_ST_DT: kstDateString(-60).replace(/-/g, "."),
            CLSG_DT: kstDateString(60).replace(/-/g, "."),
          },
          "ServiceKey",
        ),
      ),
    ),
  );
  const lhRows = lhResults.flatMap((r) => r.rows).filter((row) => row.PAN_NM);
  const lhStatus = lhResults.some((r) => r.status === "ok")
    ? "ok"
    : lhResults.some((r) => r.status === "not_registered")
      ? "not_registered"
      : "error";
  const lhRaw = lhNoticesFromItems(lhRows, today);
  sources.push({
    id: "lh-list",
    label: "LH 분양임대공고문",
    status: lhStatus,
    count: lhRaw.length,
  });

  if (myhomeStatus !== "ok" && lhStatus !== "ok") {
    const notRegistered =
      myhomeStatus === "not_registered" || lhStatus === "not_registered";
    return staleOr(
      notRegistered ? "not_registered" : "error",
      notRegistered
        ? "공공임대 공고는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."
        : "공공임대 공고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
    );
  }

  // 마이홈이 기관 공고를 통합하므로 제목이 겹치는 LH 공고는 중복 표시하지 않는다.
  const normalizeTitle = (t: string) => t.replace(/[\s()[\]·,]/g, "");
  const myhomeTitles = new Set(myhomeNotices.map((n) => normalizeTitle(n.title)));
  const lhOnly = lhRaw.filter(
    (raw) => !myhomeTitles.has(normalizeTitle(raw.notice.title)),
  );

  // LH 상세·공급정보: 앞쪽 공고만. 임대조건 금액 필드가 있으면 붙인다.
  const detailTargets = lhOnly
    .filter((raw) => raw.panId && raw.splInfTpCd && raw.ccrCnntSysDsCd)
    .slice(0, PUBLIC_RENTAL_LH_DETAIL_LIMIT);
  let lhDetailStatus: PublicRentalSourceState["status"] =
    detailTargets.length === 0 ? "skipped" : "error";
  let lhSupplyStatus: PublicRentalSourceState["status"] =
    detailTargets.length === 0 ? "skipped" : "error";
  const detailFieldRows: Record<string, string>[] = [];
  const supplyFieldRows: Record<string, string>[] = [];
  await Promise.all(
    detailTargets.map(async (raw) => {
      const params = {
        SPL_INF_TP_CD: raw.splInfTpCd,
        CCR_CNNT_SYS_DS_CD: raw.ccrCnntSysDsCd,
        PAN_ID: raw.panId,
        UPP_AIS_TP_CD: raw.uppAisTpCd || "06",
        ...(raw.aisTpCd ? { AIS_TP_CD: raw.aisTpCd } : {}),
      };
      const [detail, supply] = await Promise.all([
        fetchPublicRental(LH_DETAIL_ENDPOINT, key, params),
        fetchPublicRental(LH_SUPPLY_ENDPOINT, key, params, "ServiceKey"),
      ]);
      if (detail.status === "ok") lhDetailStatus = "ok";
      else if (detail.status === "not_registered" && lhDetailStatus !== "ok") {
        lhDetailStatus = "not_registered";
      }
      if (supply.status === "ok") lhSupplyStatus = "ok";
      else if (supply.status === "not_registered" && lhSupplyStatus !== "ok") {
        lhSupplyStatus = "not_registered";
      }
      detailFieldRows.push(...detail.rows);
      supplyFieldRows.push(...supply.rows);
      const amounts = lhRentalAmountsFromRows([...detail.rows, ...supply.rows]);
      if (amounts.minDepositWon !== null || amounts.minMonthlyWon !== null) {
        raw.notice.minDepositWon = amounts.minDepositWon;
        raw.notice.minMonthlyWon = amounts.minMonthlyWon;
        raw.notice.amountNote = "주택형별 임대조건 최소 금액";
      }
    }),
  );
  sources.push(
    { id: "lh-detail", label: "LH 공고별 상세정보", status: lhDetailStatus, count: detailTargets.length },
    { id: "lh-supply", label: "LH 공고별 공급정보", status: lhSupplyStatus, count: detailTargets.length },
  );

  // 마이홈 단지정보: 금액이 비어 있는 공고(와 검증용 첫 공고)의 시군구만 조회해
  // 단지 기본금액을 붙인다.
  const sigunguTargets = new Map<string, { brtcCode: string; signguCode: string }>();
  const entryForNotice = (notice: PublicRentalNotice) => {
    const sigunguName = notice.regionLabel.split(" ").slice(1).join(" ");
    if (!sigunguName) return null;
    return (
      entriesForSido(sido).find(
        (entry) => entry.gu === sigunguName || entry.city === sigunguName,
      ) ?? null
    );
  };
  for (const notice of myhomeNotices) {
    const needsAmount =
      notice.minDepositWon === null && notice.minMonthlyWon === null && notice.complexName;
    if (!needsAmount && sigunguTargets.size > 0) continue;
    const entry = entryForNotice(notice);
    if (!entry) continue;
    sigunguTargets.set(entry.code, {
      brtcCode: entry.code.slice(0, 2),
      signguCode: entry.code.slice(2),
    });
    if (sigunguTargets.size >= PUBLIC_RENTAL_COMPLEX_SIGUNGU_LIMIT) break;
  }
  let complexStatus: PublicRentalSourceState["status"] =
    sigunguTargets.size === 0 ? "skipped" : "error";
  const complexRows: Record<string, string>[] = [];
  await Promise.all(
    [...sigunguTargets.values()].map(async (target) => {
      const outcome = await fetchPublicRental(
        MYHOME_COMPLEX_ENDPOINT,
        key,
        { ...target, numOfRows: "200", pageNo: "1" },
        "ServiceKey",
      );
      if (outcome.status === "ok") complexStatus = "ok";
      else if (outcome.status === "not_registered" && complexStatus !== "ok") {
        complexStatus = "not_registered";
      }
      complexRows.push(...outcome.rows);
    }),
  );
  sources.push({
    id: "myhome-complex",
    label: "마이홈 공공임대주택 단지정보",
    status: complexStatus,
    count: complexRows.length,
  });
  for (const notice of myhomeNotices) {
    if (notice.minDepositWon !== null || notice.minMonthlyWon !== null) continue;
    const amounts = complexAmountsFromRows(complexRows, notice.complexName);
    if (amounts.minDepositWon !== null || amounts.minMonthlyWon !== null) {
      notice.minDepositWon = amounts.minDepositWon;
      notice.minMonthlyWon = amounts.minMonthlyWon;
      notice.amountNote = "단지 기본금액, 공고문과 다를 수 있음";
    }
  }

  const merged = sortPublicRentalNotices([
    ...myhomeNotices,
    ...lhOnly.map((raw) => raw.notice),
  ]);
  const notices = merged.slice(0, PUBLIC_RENTAL_LIST_LIMIT);
  const partial =
    myhomeStatus !== "ok" ||
    lhStatus !== "ok" ||
    lhDetailStatus === "not_registered" ||
    lhSupplyStatus === "not_registered" ||
    complexStatus === "not_registered";
  const payload: PublicRentalPayload = {
    ok: true,
    status: "ok",
    sido,
    areaName,
    notices,
    counts: {
      total: merged.length,
      open: merged.filter((n) => n.status === "open").length,
      upcoming: merged.filter((n) => n.status === "upcoming").length,
      withAmount: merged.filter(
        (n) => n.minDepositWon !== null || n.minMonthlyWon !== null,
      ).length,
    },
    sources,
    source: PUBLIC_RENTAL_SOURCE,
    applyUrl: PUBLIC_RENTAL_APPLY_URL,
    fetchedAt: new Date().toISOString(),
    refreshMinutes: PUBLIC_RENTAL_REFRESH_MINUTES,
    stale: false,
    note:
      "자격(소득·자산·무주택)은 공고마다 달라 여기서 판정하지 않아요. 공고문 확인이 필요해요." +
      (partial ? " 일부 조회가 실패해 빠진 공고가 있을 수 있어요." : ""),
  };
  // 부분 실패 결과는 캐시하지 않는다. 다음 조회에서 다시 시도한다.
  if (!partial) {
    writeApplyhomeMemoryCache(cacheKey, payload);
    await writeApplyhomeEdgeCache(cacheKey, payload);
    await writePayloadCache(env, cacheKey, payload);
  }
  return jsonResponse(200, payload);
}

// ── 상권 반경 조회 (POST /api/commerce) ────────────────────────────────────
// 소상공인시장진흥공단 상가(상권)정보 API(15012005) storeListInRadius.
// 같은 일반 인증키를 재사용하되 활용신청은 API별로 따로라, 미신청이면
// status="not_registered" + 신청 링크만 돌려준다. 실패는 캐시하지 않는다.

const COMMERCE_APPLY_URL = "https://www.data.go.kr/data/15012005/openapi.do";
const COMMERCE_ENDPOINT =
  "https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInRadius";
const COMMERCE_MAX_RADIUS_M = 2_000;
// 개수는 totalCount로 세고 행은 마커용이라 200행이면 충분하다.
// 1,000행 페이지는 학원·병원이 많은 지역에서 상류 응답이 8초를 넘겼다.
const COMMERCE_PAGE_ROWS = 200;
// 서울 도심 반경 1km는 전체 점포가 5,000곳을 넘어, 5페이지 상한이면
// 마트·병원·학원 개수가 최소값으로 잘렸다. 페이지를 병렬로 받아
// 10페이지(10,000곳)까지 정확히 센다. 결과는 24시간 캐시된다.
const COMMERCE_MAX_PAGES = 10;

interface CommercePayload {
  ok: true;
  status: "ok" | "not_registered" | "key_not_set" | "error";
  radiusM: number;
  counts?: { mart: number; hospital: number; academy: number; total: number };
  items?: { name: string; category: string; lat: number; lng: number }[];
  /** 반경 안 전체 점포가 조회 상한을 넘어 일부만 센 경우 true */
  truncated?: boolean;
  source: string;
  applyUrl: string;
  fetchedAt: string;
  note?: string;
}

function isCommercePayload(value: unknown): value is CommercePayload {
  if (!isPlainObject(value)) return false;
  return value.ok === true && value.status === "ok" && typeof value.fetchedAt === "string";
}

async function handleCommerce(request: Request, env: Env): Promise<Response> {
  const body = await readJsonObjectBody(request, TRADE_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  const lat = typeof body.value.lat === "number" ? body.value.lat : Number.NaN;
  const lng = typeof body.value.lng === "number" ? body.value.lng : Number.NaN;
  const radiusRaw = body.value.radiusM;
  const radiusM =
    typeof radiusRaw === "number" && Number.isFinite(radiusRaw)
      ? Math.round(radiusRaw)
      : 1_000;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < 33 ||
    lat > 39 ||
    lng < 124 ||
    lng > 132 ||
    radiusM < 100 ||
    radiusM > COMMERCE_MAX_RADIUS_M
  ) {
    return errorResponse(
      400,
      "VALIDATION_ERROR",
      "좌표와 반경(100~2000m)을 확인해 주세요.",
    );
  }
  const base = {
    ok: true as const,
    radiusM,
    source: "소상공인시장진흥공단 상가(상권)정보",
    applyUrl: COMMERCE_APPLY_URL,
    fetchedAt: new Date().toISOString(),
  };
  // 좌표 소수 4자리(약 11m) 단위 캐시. 상권은 자주 안 바뀌어 24시간.
  // D1 trade_cache 테이블이 없는 환경(마이그레이션 미적용)에서도 캐시가
  // 돌도록 메모리·엣지 캐시를 함께 쓴다 (청약과 같은 방식).
  const cacheKey = `commerce:v3:${lat.toFixed(4)},${lng.toFixed(4)}:${radiusM}`;
  const cached =
    readApplyhomeMemoryCache(cacheKey, isCommercePayload, TRADE_CACHE_TTL_MS) ??
    (await readApplyhomeEdgeCache(cacheKey, isCommercePayload, TRADE_CACHE_TTL_MS)) ??
    (await readPayloadCache(env, cacheKey, isCommercePayload));
  if (cached) return jsonResponse(200, cached);

  const serviceKey = env.MOLIT_SERVICE_KEY?.trim();
  if (!serviceKey) {
    return jsonResponse(200, { ...base, status: "key_not_set" });
  }
  const normalizedKey = normalizeServiceKey(serviceKey);

  type CommercePage =
    | { kind: "ok"; items: Record<string, unknown>[]; totalCount: number | null }
    | { kind: "not_registered" }
    | { kind: "error" };

  const fetchPageOnce = async (
    page: number,
    indsMclsCd?: string,
  ): Promise<CommercePage> => {
    const url = new URL(COMMERCE_ENDPOINT);
    url.searchParams.set("serviceKey", normalizedKey);
    url.searchParams.set("radius", String(radiusM));
    url.searchParams.set("cx", String(lng));
    url.searchParams.set("cy", String(lat));
    if (indsMclsCd) url.searchParams.set("indsMclsCd", indsMclsCd);
    url.searchParams.set("pageNo", String(page));
    url.searchParams.set("numOfRows", String(COMMERCE_PAGE_ROWS));
    url.searchParams.set("type", "json");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), APPLYHOME_FETCH_TIMEOUT_MS);
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      text = await res.text();
    } catch {
      return { kind: "error" };
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const code = commerceResultCode(parsed);
    const notRegistered =
      res.status === 401 ||
      res.status === 403 ||
      code === "30" ||
      /SERVICE_KEY_IS_NOT_REGISTERED|등록되지 않은 인증키|인증키가 유효하지|활용신청/.test(
        text.slice(0, 500),
      );
    if (notRegistered) return { kind: "not_registered" };
    const items = extractCommerceItems(parsed);
    if (!res.ok || items === null) {
      console.error("commerce upstream", { httpStatus: res.status, resultCode: code });
      return { kind: "error" };
    }
    return { kind: "ok", items, totalCount: commerceTotalCount(parsed) };
  };

  // 상류가 간헐적으로 실패해(실측: 8.8초 뒤 error) 실패한 페이지만 한 번
  // 더 묻는다. 성공·미신청은 재시도하지 않는다.
  const fetchPage = async (
    page: number,
    indsMclsCd?: string,
  ): Promise<CommercePage> => {
    const started = Date.now();
    const firstTry = await fetchPageOnce(page, indsMclsCd);
    if (firstTry.kind !== "error") return firstTry;
    // 타임아웃성 실패는 재시도해도 또 늦어진다. 빠른 실패만 재시도한다.
    if (Date.now() - started > 3_000) return firstTry;
    return fetchPageOnce(page, indsMclsCd);
  };

  const notRegisteredResponse = () =>
    jsonResponse(200, {
      ...base,
      status: "not_registered",
      note: "상가(상권)정보 API 활용신청이 필요해요. 신청하면 같은 인증키로 바로 조회돼요.",
    });

  // 세는 업종은 마트·병원·학원뿐이라, 전 업종 점포를 전수 수신하면
  // 도심 반경에서 5,866곳 중 762곳만 쓰고 나머지를 버렸다(17초).
  // 업종 필터(indsMclsCd)로 필요한 5개 중분류만 한 번에 병렬 조회한다.
  // 개수는 코드별 totalCount가 정확값이라, 행은 마커용 1페이지만 받으면
  // 된다. totalCount가 없을 때만 페이지를 더 받아 직접 센다.
  const COMMERCE_MCLS = ["G204", "Q101", "Q102", "P105", "P106"] as const;
  const firstPages = await Promise.all(
    COMMERCE_MCLS.map((code) => fetchPage(1, code)),
  );
  if (firstPages.some((page) => page.kind === "not_registered")) {
    return notRegisteredResponse();
  }
  if (firstPages.some((page) => page.kind === "error")) {
    return jsonResponse(200, { ...base, status: "error" });
  }
  const okFirst = firstPages.filter(
    (page): page is Extract<CommercePage, { kind: "ok" }> => page.kind === "ok",
  );
  // 필터가 무시된 응답(다른 중분류 행이 섞임)이면 개수가 틀어지므로
  // 전 업종 전수 조회로 폴백한다.
  const filterIgnored = okFirst.some((page, i) =>
    page.items.some((row) => {
      const mcls = typeof row.indsMclsCd === "string" ? row.indsMclsCd.trim() : "";
      return mcls !== "" && mcls !== COMMERCE_MCLS[i];
    }),
  );

  let rows: Record<string, unknown>[] = [];
  let truncated = false;
  let exactCounts: { mart: number; hospital: number; academy: number } | null =
    null;

  if (!filterIgnored && okFirst.every((page) => page.totalCount !== null)) {
    // totalCount가 코드별 정확 개수. 행은 마커용으로 이미 받았다.
    const byCode = Object.fromEntries(
      COMMERCE_MCLS.map((code, i) => [code, okFirst[i]?.totalCount ?? 0]),
    );
    exactCounts = {
      mart: byCode.G204 ?? 0,
      hospital: (byCode.Q101 ?? 0) + (byCode.Q102 ?? 0),
      academy: (byCode.P105 ?? 0) + (byCode.P106 ?? 0),
    };
    rows = okFirst.flatMap((page) => page.items);
  } else if (!filterIgnored) {
    // totalCount가 없으면 코드별로 필요한 페이지를 병렬로 더 받는다.
    const extraJobs: Promise<CommercePage>[] = [];
    okFirst.forEach((page, i) => {
      if (page.items.length >= COMMERCE_PAGE_ROWS) {
        for (let p = 2; p <= COMMERCE_MAX_PAGES; p += 1) {
          extraJobs.push(fetchPage(p, COMMERCE_MCLS[i]));
        }
      }
    });
    const extra = await Promise.all(extraJobs);
    if (extra.some((page) => page.kind === "not_registered")) {
      return notRegisteredResponse();
    }
    if (extra.some((page) => page.kind === "error")) {
      return jsonResponse(200, { ...base, status: "error" });
    }
    rows = [
      ...okFirst.flatMap((page) => page.items),
      ...extra.flatMap((page) => (page.kind === "ok" ? page.items : [])),
    ];
    // 상한까지 받았는데도 코드별 마지막 페이지가 꽉 찼으면 최소값이다.
    truncated = okFirst.some(
      (page) =>
        page.items.length >= COMMERCE_PAGE_ROWS &&
        extra.filter((e) => e.kind === "ok").length >= COMMERCE_MAX_PAGES - 1,
    );
  } else {
    // 폴백: 전 업종 전수 조회 (기존 방식).
    const first = await fetchPage(1);
    if (first.kind === "not_registered") return notRegisteredResponse();
    if (first.kind === "error") return jsonResponse(200, { ...base, status: "error" });
    const totalPages =
      first.totalCount !== null
        ? Math.max(1, Math.ceil(first.totalCount / COMMERCE_PAGE_ROWS))
        : first.items.length >= COMMERCE_PAGE_ROWS
          ? COMMERCE_MAX_PAGES
          : 1;
    const pagesToFetch = Math.min(totalPages, COMMERCE_MAX_PAGES);
    truncated = totalPages > COMMERCE_MAX_PAGES;
    const rest =
      pagesToFetch > 1
        ? await Promise.all(
            Array.from({ length: pagesToFetch - 1 }, (_, i) => fetchPage(i + 2)),
          )
        : [];
    if (rest.some((page) => page.kind === "not_registered")) {
      return notRegisteredResponse();
    }
    if (rest.some((page) => page.kind === "error")) {
      return jsonResponse(200, { ...base, status: "error" });
    }
    rows = [
      ...first.items,
      ...rest.flatMap((page) => (page.kind === "ok" ? page.items : [])),
    ];
  }

  const aggregated = aggregateCommerce(rows);
  const counts = exactCounts
    ? {
        ...exactCounts,
        total: exactCounts.mart + exactCounts.hospital + exactCounts.academy,
      }
    : aggregated.counts;
  const payload: CommercePayload = {
    ...base,
    status: "ok",
    counts,
    items: aggregated.items.slice(0, 120),
    truncated,
    note: truncated
      ? "반경 안 점포가 많아 일부만 셌어요. 개수는 최소값이에요."
      : undefined,
  };
  writeApplyhomeMemoryCache(cacheKey, payload);
  await writeApplyhomeEdgeCache(cacheKey, payload);
  await writePayloadCache(env, cacheKey, payload);
  return jsonResponse(200, payload);
}


// ── 청약 운영자 확인 (D블록) ────────────────────────────────────────────────
// 미확인 변경·격리 공고를 보고 원문 확인 후 숨김을 푼다. ADMIN_TOKEN이
// 설정된 경우에만 동작하고, 없거나 틀리면 전부 401이다(설정 여부 자체를
// 드러내지 않는다). 토큰은 Authorization: Bearer 헤더로만 받는다.

async function isAdminRequest(request: Request, env: Env): Promise<boolean> {
  const expected = env.ADMIN_TOKEN?.trim();
  if (!expected) return false;
  const header = request.headers.get("Authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!presented) return false;
  // 길이 차이로 새지 않게 해시끼리 상수 시간 비교한다.
  const [a, b] = await Promise.all([
    sha256Base64Url(presented),
    sha256Base64Url(expected),
  ]);
  return timingSafeEqual(
    new TextEncoder().encode(a),
    new TextEncoder().encode(b),
  );
}

const adminUnauthorized = (): Response =>
  errorResponse(401, "UNAUTHORIZED", "운영자 토큰이 맞지 않습니다.");

async function handleAdminApplyhomeChanges(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!(await isAdminRequest(request, env))) return adminUnauthorized();
  if (!env.DB) return dbNotBound();
  const [rows, unconfirmed, runs] = await Promise.all([
    readApplyhomeStore(env.DB),
    readUnconfirmedChanges(env.DB),
    readApplyhomeRuns(env.DB),
  ]);
  const byKey = new Map(rows.map((row) => [row.noticeKey, row]));
  // 빈값 채움(주택형 보강)은 건수가 많아 목록에서 빼고 수만 알린다.
  // 일괄 확인 버튼으로 한 번에 정리한다.
  const emptyFill = unconfirmed.filter((c) => isEmptyTrackedValue(c.oldValue));
  const changes = unconfirmed
    .filter((c) => !isEmptyTrackedValue(c.oldValue))
    .map((c) => {
      const row = byKey.get(c.noticeKey);
      return {
        id: c.id,
        noticeKey: c.noticeKey,
        noticeName: row?.notice.name ?? "",
        areaName: row?.notice.areaName ?? "",
        url: row?.notice.url ?? null,
        field: c.field,
        fieldLabel: APPLYHOME_FIELD_LABELS[c.field] ?? c.field,
        oldValue: c.oldValue,
        newValue: c.newValue,
        detectedAt: c.detectedAt,
      };
    });
  const quarantined = rows
    .filter((row) => row.quarantineReason)
    .map((row) => ({
      noticeKey: row.noticeKey,
      noticeName: row.notice.name,
      areaName: row.notice.areaName,
      url: row.notice.url,
      reason: row.quarantineReason as string,
      quarantinedAt: row.quarantinedAt,
      lastSeenAt: row.lastSeenAt,
      missingSince: row.missingSince,
    }));
  return jsonResponse(200, {
    ok: true,
    changes,
    emptyFillCount: emptyFill.length,
    quarantined,
    counts: {
      stored: rows.length,
      missing: rows.filter((row) => row.missingSince).length,
      hiddenNotices: rows.filter((row) => row.hiddenFields.length > 0).length,
    },
    latestRun: runs.latest
      ? {
          startedAt: runs.latest.startedAt,
          finishedAt: runs.latest.finishedAt,
          status: runs.latest.status,
          apiCalls: runs.latest.apiCalls,
          failedOps: runs.latest.failedOps,
        }
      : null,
    lastSuccessAt: runs.lastSuccess?.finishedAt ?? null,
  });
}

async function handleAdminApplyhomeConfirm(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!(await isAdminRequest(request, env))) return adminUnauthorized();
  if (!env.DB) return dbNotBound();
  const body = await readJsonObjectBody(request, AUTH_BODY_MAX_BYTES);
  if (!body.ok) return body.response;
  const nowIso = new Date().toISOString();
  if (body.value.action === "confirm-empty-fill") {
    const confirmed = await confirmEmptyFillChanges(env.DB, nowIso);
    return jsonResponse(200, { ok: true, confirmed });
  }
  const changeId = body.value.changeId;
  if (typeof changeId !== "number" || !Number.isInteger(changeId) || changeId <= 0) {
    return errorResponse(400, "VALIDATION_ERROR", "확인할 변경 번호가 올바르지 않습니다.");
  }
  const done = await confirmApplyhomeChange(env.DB, changeId, nowIso);
  if (!done) {
    return errorResponse(404, "NOT_FOUND", "없는 변경입니다.");
  }
  return jsonResponse(200, { ok: true, confirmed: 1 });
}

// ── 라우터 ──────────────────────────────────────────────────────────────────

type Handler = (
  request: Request,
  env: Env,
  ctx?: ApiContext,
) => Promise<Response>;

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
  "/api/complex-info": { POST: handleComplexInfo },
  "/api/rents": { POST: handleRents },
  "/api/wolse": { POST: handleWolse },
  "/api/applyhome": { POST: handleApplyhome },
  "/api/remndr-compare": { POST: handleRemndrCompare },
  "/api/public-rental": { POST: handlePublicRental },
  "/api/policy-news": { POST: handlePolicyNews },
  "/api/gov-benefits": { POST: handleGovBenefits },
  "/api/youtube-news": { POST: handleYoutubeNews },
  "/api/kosis-indicators": { POST: handleKosisIndicators },
  "/api/commerce": { POST: handleCommerce },
  // 운영자 전용. ADMIN_TOKEN 없으면 전부 401이다.
  "/api/admin/applyhome/changes": {
    GET: handleAdminApplyhomeChanges,
    POST: handleAdminApplyhomeConfirm,
  },
};

export async function handleApiRequest(
  request: Request,
  env: Env,
  ctx?: ApiContext,
): Promise<Response> {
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
    return await handler(request, env, ctx);
  } catch {
    // 내부 오류 상세(SQL 등)는 클라이언트에 노출하지 않는다.
    return errorResponse(500, "INTERNAL_ERROR", "서버 오류가 발생했습니다.");
  }
}
