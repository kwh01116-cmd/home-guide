/**
 * home-guide — Cloudflare Workers API
 *
 * 엔드포인트
 *   GET  /api/health                  상태 확인 (D1 바인딩 여부 포함)
 *   GET  /api/state                   후보 + 프로필 + 조건 + 체크 전체
 *                                     (DB 바인딩이 없으면 시드 JSON 폴백)
 *   PUT  /api/profile                 현금·소득·기존대출 저장 (만원 단위)
 *   POST /api/checks                  후보 단계/체크리스트 저장
 *   POST /api/candidates/:id/triage   saved | rejected | undo
 *   그 외 경로                        정적 자산(dist) 서빙, SPA 폴백은 wrangler 설정 담당
 *
 * 주의
 *   - 비밀값은 코드에 두지 않는다. 필요한 값은 wrangler secret / 바인딩으로만 받는다.
 *   - 인증이 없다. 프로필에 재무 정보가 들어가므로, 공개 배포 시
 *     Cloudflare Access 등으로 접근을 먼저 막아야 한다.
 *   - 쓰기( PUT/POST )는 D1이 없으면 503을 반환한다. 저장된 척하지 않는다.
 */

// ---- 최소 D1/Assets 타입 (@cloudflare/workers-types 의존성 없이 컴파일되도록) ----
interface D1Result<T = Record<string, unknown>> {
  results: T[];
}
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}
interface Fetcher {
  fetch(request: Request): Promise<Response>;
}
export interface Env {
  DB?: D1Database;
  ASSETS?: Fetcher;
}

// ---- 도메인 타입 ----
type Triage = "none" | "saved" | "rejected";
type Stage = "reviewing" | "visit_planned" | "visit_done" | "contract_review";

interface Candidate {
  id: string;
  name: string;
  priceManwon: number;
  areaM2: number;
  address: string;
  stationWalkMin: number | null;
  gapPercent: number | null;
  source: string | null;
  sourceId: string | null;
  lat: number | null;
  lng: number | null;
  triage: Triage;
  stage: Stage;
}
interface Profile {
  cashManwon: number;
  incomeManwon: number;
  debtManwon: number;
}
interface Conditions {
  districts: string[];
  maxPriceManwon: number | null;
  rooms: number | null;
  stationWalkMaxMin: number | null;
  avoidHill: boolean;
}
interface CheckItem {
  candidateId: string;
  itemKey: string;
  checked: boolean;
  note: string | null;
}

// ---- 시드 (migrations/0002_seed.sql 과 동일하게 유지할 것) ----
const SEED_CANDIDATES: Candidate[] = [
  { id: "coscosu", name: "코스코수", priceManwon: 70000, areaM2: 75.65, address: "봉천동 1616-11", stationWalkMin: 11, gapPercent: 35.9, source: "집품", sourceId: "12875426", lat: 37.484665, lng: 126.9484961, triage: "none", stage: "reviewing" },
  { id: "muhak", name: "무학", priceManwon: 67000, areaM2: 75.23, address: "봉천동", stationWalkMin: 5, gapPercent: 13.6, source: "피터팬", sourceId: "20245268", lat: 37.48118676, lng: 126.93864759, triage: "none", stage: "reviewing" },
  { id: "sinbong", name: "신봉", priceManwon: 70000, areaM2: 59.75, address: "봉천동", stationWalkMin: 9, gapPercent: 11.1, source: "피터팬", sourceId: "20184761", lat: 37.4850304, lng: 126.9497805, triage: "none", stage: "reviewing" },
  { id: "sindonga", name: "신동아", priceManwon: 56500, areaM2: 84.3, address: "신림동 산28-9", stationWalkMin: 10, gapPercent: 13.0, source: "집품", sourceId: "12887334", lat: 37.4642826, lng: 126.9401899, triage: "none", stage: "reviewing" },
  { id: "namhyeon-centum", name: "남현동 센텀 연립", priceManwon: 68500, areaM2: 79.4, address: "남현3길 63", stationWalkMin: 3, gapPercent: 2.2, source: "당근", sourceId: "4800764", lat: null, lng: null, triage: "none", stage: "reviewing" },
];
// 공개용 예시값 (현금 5,000만 / 소득 6,000만 / 기존대출 0)
const SEED_PROFILE: Profile = { cashManwon: 5000, incomeManwon: 6000, debtManwon: 0 };
const SEED_CONDITIONS: Conditions = {
  districts: ["동작구", "관악구"],
  maxPriceManwon: 70000,
  rooms: 3,
  stationWalkMaxMin: 10,
  avoidHill: true,
};

const STAGES: Stage[] = ["reviewing", "visit_planned", "visit_done", "contract_review"];
const STAGE_ALIASES: Record<string, Stage> = {
  검토중: "reviewing",
  임장예정: "visit_planned",
  임장완료: "visit_done",
  계약검토: "contract_review",
};
const MAX_MANWON = 10_000_000; // 1,000억원 — 입력 실수 방지용 상한
const MAX_BODY_BYTES = 64 * 1024;

// ---- 응답 헬퍼 ----
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

function errorJson(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, status);
}

const badRequest = (message: string) => errorJson(400, "VALIDATION_ERROR", message);
const dbNotBound = () =>
  errorJson(503, "DB_NOT_BOUND", "D1 바인딩(DB)이 없어 저장할 수 없습니다. wrangler.toml의 database_id를 실제 값으로 교체하세요.");

// ---- 입력 검증 ----
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | Response> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return errorJson(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type: application/json 이 필요합니다.");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return badRequest("요청 본문이 너무 큽니다.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return badRequest("JSON 형식이 올바르지 않습니다.");
  }
  if (!isRecord(parsed)) return badRequest("JSON 객체를 보내야 합니다.");
  return parsed;
}

/** 만원 단위 금액: 0 이상 정수만 허용. 없으면 undefined, 잘못됐으면 null. */
function parseManwon(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_MANWON) return null;
  return value;
}

function parseStage(value: unknown): Stage | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  if ((STAGES as string[]).includes(value)) return value as Stage;
  return STAGE_ALIASES[value] ?? null;
}

// ---- DB 행 → API 객체 ----
interface CandidateRow {
  id: string; name: string; price_manwon: number; area_m2: number; address: string;
  station_walk_min: number | null; gap_percent: number | null;
  source: string | null; source_id: string | null;
  lat: number | null; lng: number | null; triage: Triage; stage: Stage;
}
interface ProfileRow {
  cash_manwon: number; income_manwon: number; debt_manwon: number;
  districts_json: string; max_price_manwon: number | null;
  rooms: number | null; station_walk_max_min: number | null; avoid_hill: number;
}
interface CheckRow {
  candidate_id: string; item_key: string; checked: number; note: string | null;
}

const toCandidate = (r: CandidateRow): Candidate => ({
  id: r.id, name: r.name, priceManwon: r.price_manwon, areaM2: r.area_m2,
  address: r.address, stationWalkMin: r.station_walk_min, gapPercent: r.gap_percent,
  source: r.source, sourceId: r.source_id, lat: r.lat, lng: r.lng,
  triage: r.triage, stage: r.stage,
});

function toProfileAndConditions(r: ProfileRow): { profile: Profile; conditions: Conditions } {
  let districts: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.districts_json);
    if (Array.isArray(parsed)) districts = parsed.filter((d): d is string => typeof d === "string");
  } catch {
    districts = [];
  }
  return {
    profile: { cashManwon: r.cash_manwon, incomeManwon: r.income_manwon, debtManwon: r.debt_manwon },
    conditions: {
      districts,
      maxPriceManwon: r.max_price_manwon,
      rooms: r.rooms,
      stationWalkMaxMin: r.station_walk_max_min,
      avoidHill: r.avoid_hill === 1,
    },
  };
}

const audit = (db: D1Database, entity: string, entityId: string, action: string, payload: unknown) =>
  db.prepare("INSERT INTO audit_log (entity, entity_id, action, payload_json) VALUES (?, ?, ?, ?)")
    .bind(entity, entityId, action, JSON.stringify(payload));

// ---- 핸들러 ----
async function handleHealth(env: Env): Promise<Response> {
  if (!env.DB) return json({ ok: true, service: "home-guide", db: "fallback", time: new Date().toISOString() });
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    return json({ ok: true, service: "home-guide", db: "bound", time: new Date().toISOString() });
  } catch {
    return json({ ok: false, service: "home-guide", db: "error", time: new Date().toISOString() }, 503);
  }
}

async function handleState(env: Env): Promise<Response> {
  if (!env.DB) {
    return json({
      source: "seed",
      // D1 조회와 같은 가격 오름차순으로 맞춘다.
      candidates: [...SEED_CANDIDATES].sort((a, b) => a.priceManwon - b.priceManwon),
      profile: SEED_PROFILE,
      conditions: SEED_CONDITIONS,
      checks: [] as CheckItem[],
    });
  }
  const [candidateRows, profileRow, checkRows] = await Promise.all([
    env.DB.prepare(
      `SELECT id, name, price_manwon, area_m2, address, station_walk_min, gap_percent,
              source, source_id, lat, lng, triage, stage
         FROM candidates WHERE deleted_at IS NULL ORDER BY price_manwon ASC, name ASC`,
    ).all<CandidateRow>(),
    env.DB.prepare("SELECT * FROM profile WHERE id = 1").first<ProfileRow>(),
    env.DB.prepare(
      `SELECT c.candidate_id, c.item_key, c.checked, c.note
         FROM checks c JOIN candidates cand ON cand.id = c.candidate_id
        WHERE cand.deleted_at IS NULL
        ORDER BY c.candidate_id, c.item_key`,
    ).all<CheckRow>(),
  ]);
  const { profile, conditions } = profileRow
    ? toProfileAndConditions(profileRow)
    : { profile: SEED_PROFILE, conditions: SEED_CONDITIONS };
  return json({
    source: "d1",
    candidates: candidateRows.results.map(toCandidate),
    profile,
    conditions,
    checks: checkRows.results.map((r): CheckItem => ({
      candidateId: r.candidate_id, itemKey: r.item_key, checked: r.checked === 1, note: r.note,
    })),
  });
}

async function handlePutProfile(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  const cash = parseManwon(body.cashManwon);
  const income = parseManwon(body.incomeManwon);
  const debt = parseManwon(body.debtManwon);
  if (cash === null || income === null || debt === null) {
    return badRequest("cashManwon/incomeManwon/debtManwon 은 0 이상 정수(만원)여야 합니다.");
  }
  if (cash === undefined && income === undefined && debt === undefined) {
    return badRequest("cashManwon, incomeManwon, debtManwon 중 하나 이상을 보내야 합니다.");
  }

  const existing = await env.DB.prepare("SELECT * FROM profile WHERE id = 1").first<ProfileRow>();
  const base = existing ? toProfileAndConditions(existing) : { profile: SEED_PROFILE, conditions: SEED_CONDITIONS };
  const profile: Profile = {
    cashManwon: cash ?? base.profile.cashManwon,
    incomeManwon: income ?? base.profile.incomeManwon,
    debtManwon: debt ?? base.profile.debtManwon,
  };
  const c = base.conditions;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO profile (id, cash_manwon, income_manwon, debt_manwon,
                            districts_json, max_price_manwon, rooms, station_walk_max_min, avoid_hill)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         cash_manwon = excluded.cash_manwon,
         income_manwon = excluded.income_manwon,
         debt_manwon = excluded.debt_manwon,
         updated_at = datetime('now')`,
    ).bind(
      profile.cashManwon, profile.incomeManwon, profile.debtManwon,
      JSON.stringify(c.districts), c.maxPriceManwon, c.rooms, c.stationWalkMaxMin, c.avoidHill ? 1 : 0,
    ),
    audit(env.DB, "profile", "1", "profile.update", profile),
  ]);
  return json({ ok: true, profile, conditions: c });
}

async function handlePostChecks(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  const candidateId = body.candidateId;
  if (typeof candidateId !== "string" || candidateId.length === 0 || candidateId.length > 64) {
    return badRequest("candidateId 문자열이 필요합니다.");
  }
  const stage = parseStage(body.stage);
  if (stage === null) {
    return badRequest(`stage 는 ${STAGES.join(" | ")} 중 하나여야 합니다.`);
  }

  const items: { itemKey: string; checked: boolean; note: string | null }[] = [];
  if (body.items !== undefined) {
    if (!Array.isArray(body.items) || body.items.length > 100) {
      return badRequest("items 는 최대 100개의 배열이어야 합니다.");
    }
    for (const raw of body.items) {
      if (!isRecord(raw)) return badRequest("items 각 항목은 객체여야 합니다.");
      const key = raw.itemKey ?? raw.key;
      if (typeof key !== "string" || !/^[\p{L}\p{N}_:.-]{1,64}$/u.test(key)) {
        return badRequest("itemKey 형식이 올바르지 않습니다. (영문/숫자/한글/_:.- , 최대 64자)");
      }
      if (typeof raw.checked !== "boolean") return badRequest("checked 는 boolean이어야 합니다.");
      const note = raw.note === undefined || raw.note === null ? null : raw.note;
      if (note !== null && (typeof note !== "string" || note.length > 500)) {
        return badRequest("note 는 최대 500자 문자열이어야 합니다.");
      }
      items.push({ itemKey: key, checked: raw.checked, note });
    }
  }
  if (stage === undefined && items.length === 0) {
    return badRequest("stage 또는 items 중 하나 이상을 보내야 합니다.");
  }

  const candidate = await env.DB
    .prepare("SELECT id, stage FROM candidates WHERE id = ? AND deleted_at IS NULL")
    .bind(candidateId)
    .first<{ id: string; stage: Stage }>();
  if (!candidate) return errorJson(404, "CANDIDATE_NOT_FOUND", `후보를 찾을 수 없습니다: ${candidateId}`);

  const statements: D1PreparedStatement[] = [];
  if (stage !== undefined) {
    statements.push(
      env.DB.prepare("UPDATE candidates SET stage = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(stage, candidateId),
    );
  }
  for (const item of items) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO checks (candidate_id, item_key, checked, note)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(candidate_id, item_key) DO UPDATE SET
           checked = excluded.checked, note = excluded.note, updated_at = datetime('now')`,
      ).bind(candidateId, item.itemKey, item.checked ? 1 : 0, item.note),
    );
  }
  statements.push(audit(env.DB, "candidate", candidateId, "checks.update", { stage: stage ?? null, items }));
  await env.DB.batch(statements);

  return json({
    ok: true,
    candidateId,
    stage: stage ?? candidate.stage,
    checks: items.map((i): CheckItem => ({ candidateId, itemKey: i.itemKey, checked: i.checked, note: i.note })),
  });
}

async function handleTriage(request: Request, env: Env, candidateId: string): Promise<Response> {
  if (!env.DB) return dbNotBound();
  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  const action = body.action;
  if (action !== "saved" && action !== "rejected" && action !== "undo") {
    return badRequest("action 은 saved | rejected | undo 중 하나여야 합니다.");
  }
  const triage: Triage = action === "undo" ? "none" : action;

  const candidate = await env.DB
    .prepare("SELECT id, triage FROM candidates WHERE id = ? AND deleted_at IS NULL")
    .bind(candidateId)
    .first<{ id: string; triage: Triage }>();
  if (!candidate) return errorJson(404, "CANDIDATE_NOT_FOUND", `후보를 찾을 수 없습니다: ${candidateId}`);

  await env.DB.batch([
    env.DB.prepare("UPDATE candidates SET triage = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(triage, candidateId),
    audit(env.DB, "candidate", candidateId, "candidate.triage", { action, from: candidate.triage, to: triage }),
  ]);
  return json({ ok: true, candidate: { id: candidateId, triage } });
}

// ---- 라우터 ----
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/") && path !== "/api") {
      // 정적 자산(dist). SPA 폴백은 wrangler [assets] not_found_handling 담당.
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return errorJson(404, "NOT_FOUND", "정적 자산 바인딩(ASSETS)이 없습니다.");
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    try {
      if (path === "/api/health") {
        if (request.method !== "GET") return errorJson(405, "METHOD_NOT_ALLOWED", "GET만 허용합니다.");
        return await handleHealth(env);
      }
      if (path === "/api/state") {
        if (request.method !== "GET") return errorJson(405, "METHOD_NOT_ALLOWED", "GET만 허용합니다.");
        return await handleState(env);
      }
      if (path === "/api/profile") {
        if (request.method !== "PUT") return errorJson(405, "METHOD_NOT_ALLOWED", "PUT만 허용합니다.");
        return await handlePutProfile(request, env);
      }
      if (path === "/api/checks") {
        if (request.method !== "POST") return errorJson(405, "METHOD_NOT_ALLOWED", "POST만 허용합니다.");
        return await handlePostChecks(request, env);
      }
      const triageMatch = path.match(/^\/api\/candidates\/([^/]+)\/triage$/);
      if (triageMatch) {
        if (request.method !== "POST") return errorJson(405, "METHOD_NOT_ALLOWED", "POST만 허용합니다.");
        return await handleTriage(request, env, decodeURIComponent(triageMatch[1]));
      }
      return errorJson(404, "NOT_FOUND", `없는 API 경로입니다: ${path}`);
    } catch (err) {
      console.error("api error", err);
      return errorJson(500, "INTERNAL_ERROR", "서버 오류가 발생했습니다.");
    }
  },
};
