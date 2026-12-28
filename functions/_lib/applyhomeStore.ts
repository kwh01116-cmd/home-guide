/**
 * 청약홈 공고 저장소 — 수집 Worker가 쓰고 앱 API가 읽을 D1 테이블
 * (마이그레이션 0006)의 동기화·격리·변경 숨김 로직.
 * PR #52 선별 이식 A블록(2026-12-26): 저장소 뼈대만 먼저 들여왔다.
 * 수집 함수(B블록)·Worker 배포(C블록)·읽기 경로 전환(E블록) 전까지
 * 라이브 동작은 바뀌지 않는다.
 *
 * 운영 프로토콜 출시판 v1 규칙:
 * - 숫자 등급: 화면 숫자는 기관 제공값. 모르면 비운다(추정 금지).
 * - 바뀐 필드 단위 숨김: 접수 일정·당첨자 발표·계약 일정·총세대·
 *   주택형별 세대/금액이 이전 수집과 달라지면 applyhome_changes에
 *   기록하고, 운영자가 원문을 확인(confirmed_at)하기 전까지 그 필드를
 *   공개 응답에서 null로 비운다. 옛 숫자를 그대로 보여주지 않는다.
 * - 이상값 격리: 종료<시작, 발표<접수종료, 주택형별 분양 최고가
 *   최고>최저 5배, 전체 접수 30일 초과, 필수 필드 빈값이면 격리해
 *   일반 목록에서 빼고 사유를 저장한다.
 * - 사라진 공고: 해당 유형 수집이 온전히 성공했는데 목록에 없으면
 *   missing_since를 찍는다. 일반 목록에서는 빼고, 담은 사용자에게만
 *   "사라졌어요"로 따로 돌려준다(호출부).
 *
 * 파싱(applyhomeNoticesFromItems 등)은 api.ts export를 재사용하고,
 * 이 모듈은 저장·비교만 맡는다. 타입은 erasable 문법만 쓴다
 * (Node 타입 스트리핑 테스트 호환).
 */

import type {
  ApplyhomeCategory,
  ApplyhomeNotice,
  D1DatabaseLike,
  D1PreparedStatementLike,
} from "./api.ts";

/**
 * 수집 1회 호출 예산 — Cloudflare Workers 무료 한도 전제(Kim 결정:
 * 무료로 운영). 실행당 서브리퀘스트 50개·D1 쿼리 50개가 상한이고,
 * 넘으면 과금이 아니라 실행이 실패한다.
 *
 * - 목록: 유형 3개 × 페이지 상한 5 = 최대 15회
 * - 주택형(Mdl): 실행당 20건까지만. PR #52 원안은 60건이라
 *   15+60=75회로 한도를 넘었다. 못 받은 공고는 mdlCheckedAt이
 *   비어 있어 다음 수집(30분 뒤)에서 이어받는다. 즉 주택형 상세는
 *   최대 두 번의 수집으로 나눠 채워지고, 목록·기본 정보는 첫
 *   수집에서 바로 들어온다.
 * - 합계 최대 35회로 한도 50개 안에 여유 15회를 남긴다.
 * - D1 쓰기는 batch()로 묶는다. batch 1회는 쿼리 한도에서
 *   1개로 세어지므로 공고 수백 건이어도 몇 회면 끝난다.
 *   바뀌지 않은 공고는 upsert를 생략하고 last_seen_at만
 *   묶음 UPDATE로 갱신해 쓰기 행 수도 줄인다.
 *
 * B블록 수집 함수는 이 상수를 그대로 써야 한다.
 */
export const APPLYHOME_COLLECT_BUDGET = {
  /** Workers 무료 실행당 서브리퀘스트 상한. */
  freeSubrequestLimit: 50,
  /** 목록 조회 유형 수(APT·무순위·오피스텔). */
  listOperationCount: 3,
  /** 유형당 목록 페이지 상한. */
  listMaxPagesPerOperation: 5,
  /** 수집 1회 주택형(Mdl) 조회 상한. 나머지는 다음 수집으로 이월. */
  mdlLimitPerRun: 20,
  /** D1 batch 1회에 묶는 문장 수. */
  d1BatchChunkSize: 100,
} as const;

/** 수집 1회 서브리퀘스트 최대치(목록+주택형). 무료 한도 이하여야 한다. */
export function applyhomeCollectMaxSubrequests(): number {
  return (
    APPLYHOME_COLLECT_BUDGET.listOperationCount *
      APPLYHOME_COLLECT_BUDGET.listMaxPagesPerOperation +
    APPLYHOME_COLLECT_BUDGET.mdlLimitPerRun
  );
}

/** 변경 감지·숨김 대상 필드. 접수/발표/계약/총세대/주택형별 세대·금액. */
export const APPLYHOME_TRACKED_FIELDS = [
  "receiptPhases",
  "winnerDate",
  "contractBegin",
  "contractEnd",
  "totalHouseholds",
  "houseTypeDetails",
  "minPriceMan",
  "maxPriceMan",
] as const;
export type ApplyhomeTrackedField = (typeof APPLYHOME_TRACKED_FIELDS)[number];

/** 화면·운영자 화면에 쓰는 필드 이름. */
export const APPLYHOME_FIELD_LABELS: Record<string, string> = {
  receiptPhases: "접수 일정",
  winnerDate: "당첨자 발표일",
  contractBegin: "계약 시작일",
  contractEnd: "계약 종료일",
  totalHouseholds: "공급세대",
  houseTypeDetails: "주택형별 세대·금액",
  minPriceMan: "주택형별 분양 최고가(가장 낮은 주택형)",
  maxPriceMan: "주택형별 분양 최고가(가장 높은 주택형)",
};

/** data_json에 함께 저장하는 내부 메타. 공개 응답에는 내보내지 않는다. */
export interface ApplyhomeStoredNotice extends ApplyhomeNotice {
  /** 주택형(Mdl) 조회를 성공한 시각. 실패하면 비워 다음 수집에서 다시 받는다. */
  mdlCheckedAt?: string | null;
}

export interface ApplyhomeStoreRow {
  noticeKey: string;
  category: string;
  notice: ApplyhomeStoredNotice;
  fieldHashes: Record<string, string>;
  hiddenFields: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  missingSince: string | null;
  quarantineReason: string | null;
  quarantinedAt: string | null;
}

export interface ApplyhomeChangeRow {
  id: number;
  noticeKey: string;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  detectedAt: string;
  confirmedAt: string | null;
}

export interface ApplyhomeRunRow {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  apiCalls: number;
  failedOps: string[];
}

/** 공고 키: 주택관리번호:공고번호. 번호가 없으면 유형+이름+주소(격리 대상). */
export function applyhomeStoreKey(
  notice: Pick<
    ApplyhomeNotice,
    "houseManageNo" | "pblancNo" | "category" | "name" | "address"
  >,
): string {
  return notice.houseManageNo
    ? `${notice.houseManageNo}:${notice.pblancNo}`
    : `${notice.category}:${notice.name}:${notice.address}`;
}

/** 키 순서와 무관한 안정 직렬화(해시·비교용). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`)
    .join(",")}}`;
}

/**
 * 필드 값 해시(FNV-1a 32비트). 변경 감지 전용이라 암호학적 강도는
 * 필요 없고, 동기·결정적이어야 한다. 값 자체는 changes에 따로 남는다.
 */
export function hashFieldValue(value: unknown): string {
  const text = stableStringify(value ?? null);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function trackedFieldHashes(
  notice: ApplyhomeNotice,
): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const field of APPLYHOME_TRACKED_FIELDS) {
    hashes[field] = hashFieldValue(notice[field] ?? null);
  }
  return hashes;
}

function dayDiff(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000),
  );
}

/**
 * 이상값 격리 사유. 빈 배열이면 정상.
 * - 종료일이 시작일보다 빠름(구분별 접수·전체 접수·계약)
 * - 당첨자 발표일이 접수 종료일보다 빠름
 * - 주택형별 분양 최고가 최고값이 최저값의 5배 초과
 * - 전체 접수기간 30일 초과
 * - 필수 필드(주택명·주택관리번호·공고번호·공급지역·접수 일정) 빈값
 */
export function applyhomeQuarantineReasons(
  notice: ApplyhomeNotice,
): string[] {
  const reasons: string[] = [];
  if (!notice.name.trim()) reasons.push("필수 필드 빈값: 주택명");
  if (!notice.houseManageNo.trim())
    reasons.push("필수 필드 빈값: 주택관리번호");
  if (!notice.pblancNo.trim()) reasons.push("필수 필드 빈값: 공고번호");
  if (!notice.areaName.trim()) reasons.push("필수 필드 빈값: 공급지역");
  if (!notice.receiptBegin && !notice.receiptEnd)
    reasons.push("필수 필드 빈값: 접수 일정");

  for (const phase of notice.receiptPhases ?? []) {
    if (phase.begin && phase.end && phase.end < phase.begin) {
      reasons.push(
        `접수 종료일이 시작일보다 빠름: ${phase.label} ${phase.begin}~${phase.end}`,
      );
    }
  }
  if (
    notice.receiptBegin &&
    notice.receiptEnd &&
    notice.receiptEnd < notice.receiptBegin
  ) {
    reasons.push(
      `전체 접수 종료일이 시작일보다 빠름: ${notice.receiptBegin}~${notice.receiptEnd}`,
    );
  }
  if (
    notice.contractBegin &&
    notice.contractEnd &&
    notice.contractEnd < notice.contractBegin
  ) {
    reasons.push(
      `계약 종료일이 시작일보다 빠름: ${notice.contractBegin}~${notice.contractEnd}`,
    );
  }
  if (
    notice.winnerDate &&
    notice.receiptEnd &&
    notice.winnerDate < notice.receiptEnd
  ) {
    reasons.push(
      `당첨자 발표일이 접수 종료일보다 빠름: 발표 ${notice.winnerDate}, 접수 종료 ${notice.receiptEnd}`,
    );
  }
  if (
    notice.minPriceMan !== null &&
    notice.maxPriceMan !== null &&
    notice.minPriceMan > 0 &&
    notice.maxPriceMan > notice.minPriceMan * 5
  ) {
    reasons.push(
      `주택형별 분양 최고가 최고값이 최저값의 5배 초과: ${notice.minPriceMan}~${notice.maxPriceMan}만원`,
    );
  }
  if (
    notice.receiptBegin &&
    notice.receiptEnd &&
    notice.receiptEnd >= notice.receiptBegin &&
    dayDiff(notice.receiptBegin, notice.receiptEnd) + 1 > 30
  ) {
    reasons.push(
      `전체 접수기간 30일 초과: ${notice.receiptBegin}~${notice.receiptEnd}`,
    );
  }
  return reasons;
}

interface RawNoticeRow {
  notice_key: string;
  category: string;
  data_json: string;
  field_hashes_json: string;
  hidden_fields_json: string;
  first_seen_at: string;
  last_seen_at: string;
  missing_since: string | null;
  quarantine_reason: string | null;
  quarantined_at: string | null;
}

function parseJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function rowFromRaw(raw: RawNoticeRow): ApplyhomeStoreRow | null {
  const notice = parseJson<ApplyhomeStoredNotice | null>(raw.data_json, null);
  if (!notice || typeof notice !== "object") return null;
  return {
    noticeKey: raw.notice_key,
    category: raw.category,
    notice,
    fieldHashes: parseJson<Record<string, string>>(raw.field_hashes_json, {}),
    hiddenFields: parseJson<string[]>(raw.hidden_fields_json, []),
    firstSeenAt: raw.first_seen_at,
    lastSeenAt: raw.last_seen_at,
    missingSince: raw.missing_since,
    quarantineReason: raw.quarantine_reason,
    quarantinedAt: raw.quarantined_at,
  };
}

const NOTICE_COLUMNS =
  "notice_key, category, data_json, field_hashes_json, hidden_fields_json, " +
  "first_seen_at, last_seen_at, missing_since, quarantine_reason, quarantined_at";

/** 저장된 공고 전부. 테이블이 없으면(마이그레이션 미적용) 예외를 던진다. */
export async function readApplyhomeStore(
  db: D1DatabaseLike,
): Promise<ApplyhomeStoreRow[]> {
  const result = await db
    .prepare(`SELECT ${NOTICE_COLUMNS} FROM applyhome_notices`)
    .all<RawNoticeRow>();
  return result.results
    .map(rowFromRaw)
    .filter((row): row is ApplyhomeStoreRow => row !== null);
}

export interface ApplyhomeSyncInput {
  notice: ApplyhomeNotice;
  /**
   * 이번 수집에서 주택형(Mdl) 조회를 실제로 성공했는지.
   * false면 저장된 주택형별 세대·금액을 그대로 이어받는다
   * (신규·변경 공고만 Mdl을 조회하므로, 안 받은 공고의 가격을
   * 빈값으로 덮어 변경으로 오인하면 안 된다).
   */
  mdlFetched: boolean;
}

export interface ApplyhomeSyncSummary {
  inserted: number;
  updated: number;
  changedFields: number;
  quarantined: number;
  missingMarked: number;
}

/**
 * 수집 결과 1회분을 저장소에 반영한다.
 * - 신규: 삽입. 기존: 추적 필드 해시 비교 → 달라진 필드는
 *   changes 기록 + 숨김. 격리 대상은 사유와 함께 저장만 하고
 *   변경 기록은 만들지 않는다(목록에서 빠지므로).
 * - completeCategories: 목록 조회가 온전히 성공한 유형. 이 유형에서
 *   이번 수집에 없는 기존 공고만 missing_since를 찍는다.
 *   조회가 실패한 유형은 사라진 것으로 단정하지 않는다.
 */
export async function syncApplyhomeStore(
  db: D1DatabaseLike,
  inputs: ApplyhomeSyncInput[],
  opts: { now: string; completeCategories: ReadonlySet<ApplyhomeCategory> },
): Promise<ApplyhomeSyncSummary> {
  const existing = new Map(
    (await readApplyhomeStore(db)).map((row) => [row.noticeKey, row]),
  );
  const summary: ApplyhomeSyncSummary = {
    inserted: 0,
    updated: 0,
    changedFields: 0,
    quarantined: 0,
    missingMarked: 0,
  };
  const seenKeys = new Set<string>();
  // 무료 한도: 문장을 모아 batch()로 실행한다(batch 1회 = 쿼리 1개).
  const statements: D1PreparedStatementLike[] = [];
  // 내용이 그대로인 기존 공고는 upsert를 생략하고 last_seen_at만
  // 묶음 UPDATE로 갱신한다(쓰기 행 수 절약).
  const touchKeys: string[] = [];

  for (const input of inputs) {
    const key = applyhomeStoreKey(input.notice);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const prev = existing.get(key);

    // Mdl을 안 받은 기존 공고는 저장된 주택형 정보를 이어받는다.
    const merged: ApplyhomeStoredNotice = { ...input.notice };
    if (!input.mdlFetched && prev) {
      merged.minPriceMan = prev.notice.minPriceMan;
      merged.maxPriceMan = prev.notice.maxPriceMan;
      merged.houseTypes = prev.notice.houseTypes;
      merged.houseTypeDetails = prev.notice.houseTypeDetails;
      merged.mdlCheckedAt = prev.notice.mdlCheckedAt ?? null;
    } else if (input.mdlFetched) {
      merged.mdlCheckedAt = opts.now;
    } else {
      merged.mdlCheckedAt = null;
    }

    const reasons = applyhomeQuarantineReasons(merged);
    const quarantined = reasons.length > 0;
    if (quarantined) summary.quarantined += 1;

    const hashes = trackedFieldHashes(merged);
    let hiddenFields = prev ? [...prev.hiddenFields] : [];
    let changed = false;

    if (prev && !quarantined) {
      for (const field of APPLYHOME_TRACKED_FIELDS) {
        if (prev.fieldHashes[field] === hashes[field]) continue;
        // 빈값이 채워지는 것은 변경이 아니라 보강이다. 첫 수집에서
        // 주택형 조회를 미룬 공고의 분양가가 다음 수집에서 채워질 때
        // 숨기면 분양가가 전부 비어 보인다(2026-12-29 실측 589건).
        if (
          isEmptyTrackedValue(prev.notice[field]) &&
          !isEmptyTrackedValue(merged[field])
        ) {
          continue;
        }
        // 해시가 없던 옛 행은 기준이 없어 변경으로 단정하지 않는다.
        if (!(field in prev.fieldHashes)) continue;
        statements.push(
          db
            .prepare(
              "INSERT INTO applyhome_changes " +
                "(notice_key, field, old_value, new_value, detected_at, confirmed_at) " +
                "VALUES (?, ?, ?, ?, ?, NULL)",
            )
            .bind(
              key,
              field,
              JSON.stringify(prev.notice[field] ?? null),
              JSON.stringify(merged[field] ?? null),
              opts.now,
            ),
        );
        if (!hiddenFields.includes(field)) hiddenFields.push(field);
        summary.changedFields += 1;
        changed = true;
      }
    }

    const quarantineReason = quarantined ? reasons.join(" / ") : null;
    const unchanged =
      prev !== undefined &&
      !changed &&
      prev.missingSince === null &&
      prev.quarantineReason === quarantineReason &&
      stableStringify(prev.hiddenFields) === stableStringify(hiddenFields) &&
      stableStringify(prev.fieldHashes) === stableStringify(hashes) &&
      stableStringify(prev.notice) === stableStringify(merged);
    if (unchanged) {
      touchKeys.push(key);
      summary.updated += 1;
      continue;
    }

    statements.push(
      db
        .prepare(
          "INSERT INTO applyhome_notices " +
            "(notice_key, category, data_json, field_hashes_json, hidden_fields_json, " +
            "first_seen_at, last_seen_at, missing_since, quarantine_reason, quarantined_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?) " +
            "ON CONFLICT(notice_key) DO UPDATE SET " +
            "category = excluded.category, data_json = excluded.data_json, " +
            "field_hashes_json = excluded.field_hashes_json, " +
            "hidden_fields_json = excluded.hidden_fields_json, " +
            "last_seen_at = excluded.last_seen_at, missing_since = NULL, " +
            "quarantine_reason = excluded.quarantine_reason, " +
            "quarantined_at = excluded.quarantined_at",
        )
        .bind(
          key,
          merged.category,
          JSON.stringify(merged),
          JSON.stringify(hashes),
          JSON.stringify(hiddenFields),
          prev?.firstSeenAt ?? opts.now,
          opts.now,
          quarantineReason,
          quarantined ? (prev?.quarantinedAt ?? opts.now) : null,
        ),
    );
    if (prev) summary.updated += 1;
    else summary.inserted += 1;
  }

  // 사라진 공고: 온전히 수집된 유형에서만 단정한다.
  const missingKeys: string[] = [];
  for (const row of existing.values()) {
    if (seenKeys.has(row.noticeKey)) continue;
    if (row.missingSince) continue;
    if (!opts.completeCategories.has(row.category as ApplyhomeCategory))
      continue;
    missingKeys.push(row.noticeKey);
    summary.missingMarked += 1;
  }

  // last_seen_at·missing_since 묶음 UPDATE. 바인드 파라미터 상한
  // (100개)을 넘지 않게 50키씩 나눈다.
  const KEY_CHUNK = 50;
  for (let i = 0; i < touchKeys.length; i += KEY_CHUNK) {
    const chunk = touchKeys.slice(i, i + KEY_CHUNK);
    statements.push(
      db
        .prepare(
          `UPDATE applyhome_notices SET last_seen_at = ? WHERE notice_key IN (${chunk
            .map(() => "?")
            .join(", ")})`,
        )
        .bind(opts.now, ...chunk),
    );
  }
  for (let i = 0; i < missingKeys.length; i += KEY_CHUNK) {
    const chunk = missingKeys.slice(i, i + KEY_CHUNK);
    statements.push(
      db
        .prepare(
          `UPDATE applyhome_notices SET missing_since = ? WHERE notice_key IN (${chunk
            .map(() => "?")
            .join(", ")})`,
        )
        .bind(opts.now, ...chunk),
    );
  }

  await runApplyhomeStatements(db, statements);
  return summary;
}

/**
 * 문장 묶음 실행. batch()가 있으면 100문장씩 묶어 실행한다
 * (batch 1회 = D1 쿼리 한도에서 1개). 없으면 순차 run()으로 대체한다.
 */
async function runApplyhomeStatements(
  db: D1DatabaseLike,
  statements: D1PreparedStatementLike[],
): Promise<void> {
  if (statements.length === 0) return;
  if (db.batch) {
    const chunkSize = APPLYHOME_COLLECT_BUDGET.d1BatchChunkSize;
    for (let i = 0; i < statements.length; i += chunkSize) {
      await db.batch(statements.slice(i, i + chunkSize));
    }
    return;
  }
  for (const statement of statements) {
    await statement.run();
  }
}

/** 수집 실행 기록 시작. run id를 돌려준다. */
export async function startApplyhomeRun(
  db: D1DatabaseLike,
  startedAt: string,
): Promise<number> {
  await db
    .prepare(
      "INSERT INTO applyhome_runs (started_at, finished_at, status, api_calls, failed_ops_json) " +
        "VALUES (?, NULL, 'running', 0, '[]')",
    )
    .bind(startedAt)
    .run();
  const row = await db
    .prepare("SELECT last_insert_rowid() AS id")
    .first<{ id: number }>();
  return row?.id ?? 0;
}

export async function finishApplyhomeRun(
  db: D1DatabaseLike,
  runId: number,
  opts: {
    finishedAt: string;
    status: "ok" | "partial" | "error";
    apiCalls: number;
    failedOps: string[];
  },
): Promise<void> {
  await db
    .prepare(
      "UPDATE applyhome_runs SET finished_at = ?, status = ?, api_calls = ?, " +
        "failed_ops_json = ? WHERE id = ?",
    )
    .bind(
      opts.finishedAt,
      opts.status,
      opts.apiCalls,
      JSON.stringify(opts.failedOps),
      runId,
    )
    .run();
}

interface RawRunRow {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: string;
  api_calls: number;
  failed_ops_json: string;
}

function runFromRaw(raw: RawRunRow): ApplyhomeRunRow {
  return {
    id: raw.id,
    startedAt: raw.started_at,
    finishedAt: raw.finished_at,
    status: raw.status,
    apiCalls: raw.api_calls,
    failedOps: parseJson<string[]>(raw.failed_ops_json, []),
  };
}

/** 가장 최근 수집 실행과, 마지막으로 성공(ok·partial)한 실행. */
export async function readApplyhomeRuns(db: D1DatabaseLike): Promise<{
  latest: ApplyhomeRunRow | null;
  lastSuccess: ApplyhomeRunRow | null;
}> {
  const latestRaw = await db
    .prepare(
      "SELECT id, started_at, finished_at, status, api_calls, failed_ops_json " +
        "FROM applyhome_runs ORDER BY id DESC LIMIT 1",
    )
    .first<RawRunRow>();
  const successRaw = await db
    .prepare(
      "SELECT id, started_at, finished_at, status, api_calls, failed_ops_json " +
        "FROM applyhome_runs WHERE status IN ('ok', 'partial') " +
        "AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1",
    )
    .first<RawRunRow>();
  return {
    latest: latestRaw ? runFromRaw(latestRaw) : null,
    lastSuccess: successRaw ? runFromRaw(successRaw) : null,
  };
}

interface RawChangeRow {
  id: number;
  notice_key: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  detected_at: string;
  confirmed_at: string | null;
}

function changeFromRaw(raw: RawChangeRow): ApplyhomeChangeRow {
  return {
    id: raw.id,
    noticeKey: raw.notice_key,
    field: raw.field,
    oldValue: raw.old_value === null ? null : parseJson(raw.old_value, null),
    newValue: raw.new_value === null ? null : parseJson(raw.new_value, null),
    detectedAt: raw.detected_at,
    confirmedAt: raw.confirmed_at,
  };
}

/** 미확인 변경 전부(운영자 화면). */
export async function readUnconfirmedChanges(
  db: D1DatabaseLike,
): Promise<ApplyhomeChangeRow[]> {
  const result = await db
    .prepare(
      "SELECT id, notice_key, field, old_value, new_value, detected_at, confirmed_at " +
        "FROM applyhome_changes WHERE confirmed_at IS NULL ORDER BY detected_at, id",
    )
    .all<RawChangeRow>();
  return result.results.map(changeFromRaw);
}

/** 확인된 변경 이력(카드 표시용). 공고 키별로 묶어 돌려준다. */
export async function readConfirmedChanges(
  db: D1DatabaseLike,
): Promise<Map<string, ApplyhomeChangeRow[]>> {
  const result = await db
    .prepare(
      "SELECT id, notice_key, field, old_value, new_value, detected_at, confirmed_at " +
        "FROM applyhome_changes WHERE confirmed_at IS NOT NULL ORDER BY detected_at, id",
    )
    .all<RawChangeRow>();
  const byKey = new Map<string, ApplyhomeChangeRow[]>();
  for (const raw of result.results) {
    const change = changeFromRaw(raw);
    const list = byKey.get(change.noticeKey) ?? [];
    list.push(change);
    byKey.set(change.noticeKey, list);
  }
  return byKey;
}

/**
 * 변경 1건을 원문 확인 완료로 표시한다. 같은 공고·필드의 미확인
 * 변경이 더 없으면 숨김을 푼다. 없는 id면 false.
 */
export async function confirmApplyhomeChange(
  db: D1DatabaseLike,
  changeId: number,
  confirmedAt: string,
): Promise<boolean> {
  const raw = await db
    .prepare(
      "SELECT id, notice_key, field, old_value, new_value, detected_at, confirmed_at " +
        "FROM applyhome_changes WHERE id = ?",
    )
    .bind(changeId)
    .first<RawChangeRow>();
  if (!raw) return false;
  if (!raw.confirmed_at) {
    await db
      .prepare("UPDATE applyhome_changes SET confirmed_at = ? WHERE id = ?")
      .bind(confirmedAt, changeId)
      .run();
  }
  const remaining = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM applyhome_changes " +
        "WHERE notice_key = ? AND field = ? AND confirmed_at IS NULL",
    )
    .bind(raw.notice_key, raw.field)
    .first<{ n: number }>();
  if ((remaining?.n ?? 0) === 0) {
    const noticeRaw = await db
      .prepare(
        `SELECT ${NOTICE_COLUMNS} FROM applyhome_notices WHERE notice_key = ?`,
      )
      .bind(raw.notice_key)
      .first<RawNoticeRow>();
    const row = noticeRaw ? rowFromRaw(noticeRaw) : null;
    if (row && row.hiddenFields.includes(raw.field)) {
      await db
        .prepare(
          "UPDATE applyhome_notices SET hidden_fields_json = ? WHERE notice_key = ?",
        )
        .bind(
          JSON.stringify(row.hiddenFields.filter((f) => f !== raw.field)),
          raw.notice_key,
        )
        .run();
    }
  }
  return true;
}


/** 추적 필드의 빈값인가. 빈값이 채워지는 것은 변경이 아니라 보강이다. */
export function isEmptyTrackedValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * 빈값에서 채워진 미확인 변경을 일괄 확인한다. 첫 수집에서 주택형
 * 조회를 미룬 공고는 분양가가 빈값으로 저장됐다가 다음 수집에서
 * 채워지는데, 이를 변경으로 숨기면 분양가가 전부 비어 보인다
 * (2026-12-29 실측: 미확인 589건 전부 빈값 채움). 옛 값이 있던
 * 진짜 변경은 건드리지 않는다. 확인한 건수를 돌려준다.
 */
export async function confirmEmptyFillChanges(
  db: D1DatabaseLike,
  confirmedAt: string,
): Promise<number> {
  const unconfirmed = await readUnconfirmedChanges(db);
  const targets = unconfirmed.filter((c) => isEmptyTrackedValue(c.oldValue));
  if (targets.length === 0) return 0;
  const statements = targets.map((c) =>
    db
      .prepare("UPDATE applyhome_changes SET confirmed_at = ? WHERE id = ?")
      .bind(confirmedAt, c.id),
  );
  await runApplyhomeStatements(db, statements);
  // 숨김 해제: 같은 공고·필드에 남은 미확인(진짜 변경)이 없을 때만.
  const remaining = new Set(
    unconfirmed
      .filter((c) => !isEmptyTrackedValue(c.oldValue))
      .map((c) => `${c.noticeKey}\u0000${c.field}`),
  );
  const clearByKey = new Map<string, Set<string>>();
  for (const c of targets) {
    if (remaining.has(`${c.noticeKey}\u0000${c.field}`)) continue;
    const fields = clearByKey.get(c.noticeKey) ?? new Set<string>();
    fields.add(c.field);
    clearByKey.set(c.noticeKey, fields);
  }
  const rows = await readApplyhomeStore(db);
  const updates: D1PreparedStatementLike[] = [];
  for (const row of rows) {
    const clear = clearByKey.get(row.noticeKey);
    if (!clear) continue;
    const next = row.hiddenFields.filter((f) => !clear.has(f));
    if (next.length === row.hiddenFields.length) continue;
    updates.push(
      db
        .prepare(
          "UPDATE applyhome_notices SET hidden_fields_json = ? WHERE notice_key = ?",
        )
        .bind(JSON.stringify(next), row.noticeKey),
    );
  }
  await runApplyhomeStatements(db, updates);
  return targets.length;
}


/**
 * 공개 목록용 저장 행. 격리·사라진 공고는 SQL에서 빼고, 시도 조회는
 * 공급지역명으로 거른다. 전국 공고가 수백 건 규모라 행 읽기는
 * 요청당 수백 행 이하이고, 호출부의 30분 캐시가 그마저 줄인다.
 * areaNames가 null이면 전국이다.
 */
export async function readPublicApplyhomeStore(
  db: D1DatabaseLike,
  areaNames: string[] | null,
): Promise<ApplyhomeStoreRow[]> {
  const where = ["missing_since IS NULL", "quarantine_reason IS NULL"];
  const params: string[] = [];
  if (areaNames && areaNames.length > 0) {
    where.push(
      `json_extract(data_json, '$.areaName') IN (${areaNames.map(() => "?").join(", ")})`,
    );
    params.push(...areaNames);
  }
  const result = await db
    .prepare(
      `SELECT ${NOTICE_COLUMNS} FROM applyhome_notices WHERE ${where.join(" AND ")}`,
    )
    .bind(...params)
    .all<RawNoticeRow>();
  return result.results
    .map(rowFromRaw)
    .filter((row): row is ApplyhomeStoreRow => row !== null);
}

/**
 * 공고 키 목록의 변경 기록(확인 여부 지정). 표시할 공고만 조회해
 * 변경 이력이 쌓여도 행 읽기가 폭증하지 않게 한다. 바인드 상한을
 * 넘지 않게 50키씩 나눈다.
 */
export async function readApplyhomeChangesForKeys(
  db: D1DatabaseLike,
  noticeKeys: string[],
  confirmed: boolean,
): Promise<Map<string, ApplyhomeChangeRow[]>> {
  const byKey = new Map<string, ApplyhomeChangeRow[]>();
  const KEY_CHUNK = 50;
  for (let i = 0; i < noticeKeys.length; i += KEY_CHUNK) {
    const chunk = noticeKeys.slice(i, i + KEY_CHUNK);
    const result = await db
      .prepare(
        "SELECT id, notice_key, field, old_value, new_value, detected_at, confirmed_at " +
          `FROM applyhome_changes WHERE confirmed_at IS ${confirmed ? "NOT NULL" : "NULL"} ` +
          `AND notice_key IN (${chunk.map(() => "?").join(", ")}) ` +
          "ORDER BY detected_at, id LIMIT 1000",
      )
      .bind(...chunk)
      .all<RawChangeRow>();
    for (const raw of result.results) {
      const change = changeFromRaw(raw);
      const list = byKey.get(change.noticeKey) ?? [];
      list.push(change);
      byKey.set(change.noticeKey, list);
    }
  }
  return byKey;
}

/**
 * 실제로 숨겨야 할 필드. 빈값 채움으로만 기록된 숨김은 제외한다
 * (일괄 확인 전에도 분양가가 비어 보이지 않게). 옛 값이 있던
 * 미확인 변경이 하나라도 있으면 숨긴다.
 */
export function effectiveHiddenFields(
  row: ApplyhomeStoreRow,
  unconfirmed: ApplyhomeChangeRow[],
): string[] {
  return row.hiddenFields.filter((field) =>
    unconfirmed.some(
      (c) => c.field === field && !isEmptyTrackedValue(c.oldValue),
    ),
  );
}

/**
 * 공개 응답용 공고로 바꾼다. 숨긴 필드는 null로 비우고 hiddenFields에
 * 이름을 남긴다. 접수 일정이 숨겨지면 합친 기간·일수도 함께 비운다
 * (옛 날짜가 다른 필드로 새지 않게). 내부 메타(mdlCheckedAt)는 뺀다.
 */
export function toPublicApplyhomeNotice(
  row: ApplyhomeStoreRow,
  confirmedChanges: ApplyhomeChangeRow[] = [],
): ApplyhomeNotice {
  const { mdlCheckedAt: _internal, ...notice } = row.notice;
  const publicNotice: ApplyhomeNotice = {
    ...notice,
    receiptPhases: notice.receiptPhases ?? [],
    houseTypeDetails: notice.houseTypeDetails ?? [],
    hiddenFields: [...row.hiddenFields],
    missingSince: row.missingSince,
    changeHistory: confirmedChanges.map((c) => ({
      field: c.field,
      detectedAt: c.detectedAt,
      confirmedAt: c.confirmedAt as string,
    })),
  };
  for (const field of row.hiddenFields) {
    if (field === "receiptPhases") {
      publicNotice.receiptPhases = null;
      publicNotice.receiptBegin = null;
      publicNotice.receiptEnd = null;
      publicNotice.receiptDays = null;
    } else if (field === "houseTypeDetails") {
      // main 타입은 배열이라 빈 배열로 비운다(숨김 표시는 hiddenFields).
      publicNotice.houseTypeDetails = [];
      publicNotice.houseTypes = [];
    } else if (
      field === "winnerDate" ||
      field === "contractBegin" ||
      field === "contractEnd" ||
      field === "totalHouseholds" ||
      field === "minPriceMan" ||
      field === "maxPriceMan"
    ) {
      publicNotice[field] = null;
    }
  }
  return publicNotice;
}
