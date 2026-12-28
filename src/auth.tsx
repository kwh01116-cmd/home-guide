// 로그인·동기화 (프론트).
//
// 정책:
// - 게스트 모드가 기본. localStorage만으로 전부 동작하고, 내보내기/가져오기
//   (JSON 파일)로 백업·이전할 수 있다.
// - 로그인하면 서버 state와 대조한다.
//   · 서버가 비어 있으면 이 기기 데이터를 올린다.
//   · 같으면 그대로 동기화 상태.
//   · 다르면 자동 동기화를 멈추고, 차이 미리보기(조건·후보 수·수정시각)를
//     보여준 뒤 확인을 받는다. 선택 전에 양쪽을 localStorage에 자동 백업한다.
// - 저장은 서버 버전(baseVersion/baseUpdatedAt)을 함께 보내 동시편집 시
//   409를 받으면 덮지 않고 충돌 미리보기로 전환한다(마지막 저장 방지).
// - 503(D1 미바인딩)·오프라인이면 게스트로 폴백하고 그 사실을 표시한다.
//   로컬 저장은 어떤 경우에도 계속되고, 저장 실패는 전역 배너로 알린다.
// - 비밀번호 재설정은 토큰 API까지만 있다. 이메일 발송이 연동되지 않아
//   재설정 링크는 도착하지 않으며, 그 한계를 UI에 그대로 표시한다.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_CONDITIONS,
  formatMan,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
  type Region,
} from "./calc";
import { isValidDateString, type Candidate } from "./data";
import type { CandidateMark } from "./compare";
import { safeRemoveItem, safeSetItem } from "./storage";
import { isCoordPrecision } from "./transport";
import { serverErrorCode, userFacingErrorMessage } from "./userError";
import { formatDateKo } from "./format";

/* ---------------- 동기화 payload ---------------- */

/** 서버에 올리는 사용자 상태. extra는 체크리스트 등 부가 localStorage 원본. */
export interface UserStatePayload {
  v: 1;
  conditions: Conditions;
  /** 예시 조건인지 본인 입력인지. 구버전 payload에는 없을 수 있다. */
  conditionsSource?: ConditionsSource;
  /** 현금·소득 중 아직 예시인 칸. 구버전 payload에는 없다. */
  exampleFields?: string[];
  chips: string[];
  customCandidates: Candidate[];
  marks: Record<string, CandidateMark>;
  extra: Record<string, string>;
}

const EXTRA_PREFIXES = ["home-guide:journey:"];
const EXTRA_KEYS = [
  "home-guide:region-chosen:v1",
  "home-guide:loan-docs:v1",
  "home-guide:seed-trades:v1",
  "home-guide:candidate-coords:v1",
  "home-guide:fit:v1",
  "home-guide:cheongyak-saved:v1",
];

/** 체크리스트·서류 체크 등 App 상태 밖의 localStorage를 모은다. */
export function collectExtra(): Record<string, string> {
  const extra: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (EXTRA_KEYS.includes(key) || EXTRA_PREFIXES.some((p) => key.startsWith(p))) {
        const value = localStorage.getItem(key);
        if (value !== null) extra[key] = value;
      }
    }
  } catch {
    /* 저장소 접근 실패 시 빈 값 */
  }
  return extra;
}

/** 서버 우선 적용 시 extra를 localStorage에 반영한다(없는 키는 제거). */
export function applyExtra(extra: Record<string, string>): void {
  const stale: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        (EXTRA_KEYS.includes(key) || EXTRA_PREFIXES.some((p) => key.startsWith(p))) &&
        !(key in extra)
      ) {
        stale.push(key);
      }
    }
  } catch {
    /* 목록 조회 실패 시 아래 저장 시도에서 배너로 알린다 */
  }
  stale.forEach((key) => safeRemoveItem(key));
  Object.entries(extra).forEach(([key, value]) => {
    if (EXTRA_KEYS.includes(key) || EXTRA_PREFIXES.some((p) => key.startsWith(p))) {
      safeSetItem(key, value);
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function sanitizeCandidate(value: unknown): Candidate | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.name !== "string") return null;
  if (typeof value.priceMan !== "number" || !Number.isFinite(value.priceMan)) return null;
  if (!isRecord(value.detail)) return null;
  const candidate = { ...value } as unknown as Candidate;
  // 확인일·만료일·원본 링크는 형식이 맞을 때만 유지한다.
  if (!isValidDateString(candidate.checkedAt)) delete candidate.checkedAt;
  if (!isValidDateString(candidate.expiresAt)) delete candidate.expiresAt;
  if (!isHttpUrl(candidate.sourceUrl)) delete candidate.sourceUrl;
  if (!isHttpUrl(candidate.url)) delete candidate.url;
  if (!isCoordPrecision(candidate.coordPrecision)) delete candidate.coordPrecision;
  if (!candidate.sourceUrl && candidate.url) candidate.sourceUrl = candidate.url;
  return candidate;
}

const REGIONS: Region[] = ["seoul", "capital", "other"];

/** 서버·파일 state를 안전한 형태로 정규화한다. 형태가 아니면 null. */
export function sanitizePayload(value: unknown): UserStatePayload | null {
  if (!isRecord(value)) return null;
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const optNum = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
  const rawConditions = isRecord(value.conditions) ? value.conditions : {};
  const marks: Record<string, CandidateMark> = {};
  if (isRecord(value.marks)) {
    Object.entries(value.marks).forEach(([key, mark]) => {
      if (mark === "saved" || mark === "excluded") marks[key] = mark;
    });
  }
  const extra: Record<string, string> = {};
  if (isRecord(value.extra)) {
    Object.entries(value.extra).forEach(([key, v]) => {
      if (typeof v === "string") extra[key] = v;
    });
  }
  return {
    v: 1,
    conditions: {
      cashMan: num(rawConditions.cashMan, DEFAULT_CONDITIONS.cashMan),
      incomeMan: num(rawConditions.incomeMan, DEFAULT_CONDITIONS.incomeMan),
      existingDebtMan: num(rawConditions.existingDebtMan, DEFAULT_CONDITIONS.existingDebtMan),
      monthlySavingMan: num(
        rawConditions.monthlySavingMan,
        DEFAULT_CONDITIONS.monthlySavingMan,
      ),
      region: REGIONS.includes(rawConditions.region as Region)
        ? (rawConditions.region as Region)
        : DEFAULT_CONDITIONS.region,
      regulated:
        typeof rawConditions.regulated === "boolean"
          ? rawConditions.regulated
          : DEFAULT_CONDITIONS.regulated,
      firstHome:
        typeof rawConditions.firstHome === "boolean"
          ? rawConditions.firstHome
          : DEFAULT_CONDITIONS.firstHome,
      existingDebtType:
        rawConditions.existingDebtType === "credit" ||
        rawConditions.existingDebtType === "mortgage"
          ? rawConditions.existingDebtType
          : undefined,
      bangGongjeExempt:
        typeof rawConditions.bangGongjeExempt === "boolean"
          ? rawConditions.bangGongjeExempt
          : undefined,
      combinedIncomeMan:
        typeof rawConditions.combinedIncomeMan === "number"
          ? rawConditions.combinedIncomeMan
          : undefined,
      newlywedOrMultiChild:
        typeof rawConditions.newlywedOrMultiChild === "boolean"
          ? rawConditions.newlywedOrMultiChild
          : undefined,
      dualIncome:
        typeof rawConditions.dualIncome === "boolean"
          ? rawConditions.dualIncome
          : undefined,
      childCount: optNum(rawConditions.childCount),
      newlywed:
        typeof rawConditions.newlywed === "boolean"
          ? rawConditions.newlywed
          : undefined,
      temporaryTwoHome:
        typeof rawConditions.temporaryTwoHome === "boolean"
          ? rawConditions.temporaryTwoHome
          : undefined,
      marriageStatus:
        rawConditions.marriageStatus === "married" ||
        rawConditions.marriageStatus === "planned" ||
        rawConditions.marriageStatus === "unmarried"
          ? rawConditions.marriageStatus
          : undefined,
      marriageYears: optNum(rawConditions.marriageYears),
      ageYears: optNum(rawConditions.ageYears),
      netAssetsMan: optNum(rawConditions.netAssetsMan),
      homeCount: optNum(rawConditions.homeCount),
      jeonseDepositMan: optNum(rawConditions.jeonseDepositMan),
      jeonseHomePriceMan: optNum(rawConditions.jeonseHomePriceMan),
      jeonseSeniorDebtMan: optNum(rawConditions.jeonseSeniorDebtMan),
      seominRealDemand:
        typeof rawConditions.seominRealDemand === "boolean"
          ? rawConditions.seominRealDemand
          : undefined,
      existingDebtLimitMan: optNum(rawConditions.existingDebtLimitMan),
      hasJeonseLoan:
        typeof rawConditions.hasJeonseLoan === "boolean"
          ? rawConditions.hasJeonseLoan
          : undefined,
      bangGongjeRooms: optNum(rawConditions.bangGongjeRooms),
      // 기존에 빠져 있던 영속 필드도 함께 보존한다(지역 전제·기존대출 환산).
      districtName:
        typeof rawConditions.districtName === "string" && rawConditions.districtName.trim()
          ? rawConditions.districtName.trim()
          : undefined,
      existingDebtRatePct: optNum(rawConditions.existingDebtRatePct),
      existingDebtTermYears:
        typeof rawConditions.existingDebtTermYears === "number" &&
        Number.isFinite(rawConditions.existingDebtTermYears) &&
        rawConditions.existingDebtTermYears > 0
          ? rawConditions.existingDebtTermYears
          : undefined,
      userType:
        rawConditions.userType === "wolse" ||
        rawConditions.userType === "jeonse" ||
        rawConditions.userType === "newlywed-buy" ||
        rawConditions.userType === "owner" ||
        rawConditions.userType === "other"
          ? rawConditions.userType
          : undefined,
      spouseIncomeMan: optNum(rawConditions.spouseIncomeMan),
      incomeType:
        rawConditions.incomeType === "earned" || rawConditions.incomeType === "business"
          ? rawConditions.incomeType
          : undefined,
      jeonseReturnMan: optNum(rawConditions.jeonseReturnMan),
      homeSaleNetMan: optNum(rawConditions.homeSaleNetMan),
      includeJeonseReturn:
        typeof rawConditions.includeJeonseReturn === "boolean"
          ? rawConditions.includeJeonseReturn
          : undefined,
      includeHomeSaleNet:
        typeof rawConditions.includeHomeSaleNet === "boolean"
          ? rawConditions.includeHomeSaleNet
          : undefined,
    },
    conditionsSource:
      value.conditionsSource === "user" || value.conditionsSource === "example"
        ? value.conditionsSource
        : undefined,
    exampleFields: Array.isArray(value.exampleFields)
      ? value.exampleFields.filter((f): f is string => typeof f === "string")
      : undefined,
    chips: Array.isArray(value.chips)
      ? value.chips.filter((c): c is string => typeof c === "string")
      : [],
    customCandidates: Array.isArray(value.customCandidates)
      ? value.customCandidates
          .map(sanitizeCandidate)
          .filter((c): c is Candidate => c !== null)
      : [],
    marks,
    extra,
  };
}

/** 키 순서와 무관한 동등 비교용 직렬화. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/* ---------------- 충돌 미리보기 / 백업 / 내보내기 ---------------- */

export interface PayloadSummary {
  conditionsLine: string;
  candidateCount: number;
  markCount: number;
  chipCount: number;
}

export function summarizePayload(payload: UserStatePayload): PayloadSummary {
  const c = resolveConditions(payload.conditions);
  const source =
    payload.conditionsSource === "example"
      ? "예시 숫자"
      : payload.conditionsSource === "user"
        ? "내 숫자"
        : "조건 출처 미기록";
  return {
    conditionsLine:
      `${source} · 현금 ${formatMan(c.cashMan)} · 본인 연소득 ${formatMan(c.incomeMan)} · ` +
      `기존대출 ${formatMan(c.existingDebtMan)}${c.existingDebtType === "credit" ? "(신용)" : c.existingDebtType === "mortgage" ? "(주담대)" : "(종류 미입력)"} · 방공제 면제 ${c.bangGongjeExempt === true ? "확인됨" : c.bangGongjeExempt === false ? "안 됨" : "미확인"} · 월저축 ${formatMan(c.monthlySavingMan)}`,
    candidateCount: payload.customCandidates.length,
    markCount: Object.keys(payload.marks).length,
    chipCount: payload.chips.length,
  };
}

/** 서버 vs 이 기기 차이 요약 줄들. */
export function diffSummaryLines(
  server: UserStatePayload,
  local: UserStatePayload,
): string[] {
  const s = summarizePayload(server);
  const l = summarizePayload(local);
  const lines: string[] = [];
  if (s.conditionsLine !== l.conditionsLine) {
    lines.push(`조건 — 서버: ${s.conditionsLine}`);
    lines.push(`조건 — 이 기기: ${l.conditionsLine}`);
  }
  if (s.candidateCount !== l.candidateCount) {
    lines.push(`직접 추가한 후보 — 서버 ${s.candidateCount}곳 · 이 기기 ${l.candidateCount}곳`);
  }
  if (s.markCount !== l.markCount) {
    lines.push(`저장/제외 표시 — 서버 ${s.markCount}건 · 이 기기 ${l.markCount}건`);
  }
  if (s.chipCount !== l.chipCount) {
    lines.push(`검색 조건 칩 — 서버 ${s.chipCount}개 · 이 기기 ${l.chipCount}개`);
  }
  if (lines.length === 0) {
    lines.push("조건·후보 수는 같고, 체크리스트 등 세부 항목이 달라요.");
  }
  return lines;
}

const BACKUP_PREFIX = "home-guide:backup:";
const BACKUP_LATEST_KEY = "home-guide:backup-latest";
const BACKUP_KEEP = 3;

export interface StoredBackup {
  at: string;
  label: string;
  payload: UserStatePayload;
}

/** 선택·가져오기 전에 현재 데이터를 자동 백업한다. 최근 3개만 유지. */
export function saveAutoBackup(payload: UserStatePayload, label: string): boolean {
  const at = new Date().toISOString();
  const key = `${BACKUP_PREFIX}${at}`;
  const ok = safeSetItem(key, JSON.stringify({ at, label, payload }));
  if (!ok) return false;
  safeSetItem(BACKUP_LATEST_KEY, key);
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k?.startsWith(BACKUP_PREFIX)) keys.push(k);
    }
    keys.sort();
    keys.slice(0, Math.max(0, keys.length - BACKUP_KEEP)).forEach((k) => {
      if (k !== key) safeRemoveItem(k);
    });
  } catch {
    /* 정리 실패는 무시 */
  }
  return true;
}

export function loadLatestBackup(): StoredBackup | null {
  try {
    const key = localStorage.getItem(BACKUP_LATEST_KEY);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const payload = sanitizePayload(parsed.payload);
    if (!payload) return null;
    return {
      at: typeof parsed.at === "string" ? parsed.at : "",
      label: typeof parsed.label === "string" ? parsed.label : "자동 백업",
      payload,
    };
  } catch {
    return null;
  }
}

export function buildExportJson(payload: UserStatePayload): string {
  return JSON.stringify(
    {
      app: "home-guide",
      kind: "backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      payload,
    },
    null,
    2,
  );
}

export type ImportResult =
  | { ok: true; payload: UserStatePayload }
  | { ok: false; error: string };

/** 가져오기 파일 검증. 형식이 어긋나면 조용히 버리지 않고 오류를 돌려준다. */
export function parseImportJson(text: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON 파일이 아니에요." };
  }
  if (!isRecord(parsed)) return { ok: false, error: "백업 파일 형식이 아니에요." };
  const raw =
    parsed.app === "home-guide" && parsed.kind === "backup" ? parsed.payload : parsed;
  if (!isRecord(raw)) return { ok: false, error: "백업 데이터가 비어 있어요." };
  if (!isRecord(raw.conditions)) {
    return { ok: false, error: "조건 데이터가 없는 파일이에요." };
  }
  const { cashMan, incomeMan } = raw.conditions;
  if (
    typeof cashMan !== "number" || !Number.isFinite(cashMan) ||
    typeof incomeMan !== "number" || !Number.isFinite(incomeMan)
  ) {
    return { ok: false, error: "현금·소득 숫자가 올바르지 않은 파일이에요." };
  }
  if (raw.customCandidates !== undefined && !Array.isArray(raw.customCandidates)) {
    return { ok: false, error: "후보 목록 형식이 올바르지 않아요." };
  }
  if (
    Array.isArray(raw.customCandidates) &&
    raw.customCandidates.some((c) => sanitizeCandidate(c) === null)
  ) {
    return { ok: false, error: "형식이 올바르지 않은 후보가 섞여 있어 가져오지 않았어요." };
  }
  const payload = sanitizePayload(raw);
  if (!payload) return { ok: false, error: "백업 파일을 읽지 못했어요." };
  return { ok: true, payload };
}

/* ---------------- API ---------------- */

type ApiResult =
  | { kind: "ok"; status: number; body: Record<string, unknown> }
  | { kind: "error"; status: number; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "offline"; message: string };

const UNAVAILABLE_MSG = "서버 동기화를 아직 사용할 수 없어요.";
const OFFLINE_MSG = "연결 없음. 연결되면 다시 동기화돼요.";

async function api(
  path: string,
  init?: { method?: string; body?: unknown; keepalive?: boolean },
): Promise<ApiResult> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? "GET",
      credentials: "same-origin",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      keepalive: init?.keepalive ?? false,
    });
  } catch {
    return { kind: "offline", message: OFFLINE_MSG };
  }
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (isRecord(parsed)) body = parsed;
    else if (res.ok) return { kind: "unavailable", message: UNAVAILABLE_MSG };
  } catch {
    // JSON이 아니면 API가 없는 환경(정적 호스팅 등)으로 본다.
    return { kind: "unavailable", message: UNAVAILABLE_MSG };
  }
  // 서버 오류 원문·HTTP 상태 코드는 화면에 내보내지 않는다(B3).
  // 코드로만 분기해 사용자 문구로 바꾼다.
  if (res.status === 503) {
    return {
      kind: "unavailable",
      message: userFacingErrorMessage(
        { code: serverErrorCode(body) },
        UNAVAILABLE_MSG,
      ),
    };
  }
  if (!res.ok) {
    return {
      kind: "error",
      status: res.status,
      message: userFacingErrorMessage(
        { code: serverErrorCode(body) },
        "요청을 처리하지 못했어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
      ),
    };
  }
  return { kind: "ok", status: res.status, body };
}

/** 계약 형태 {email}와 실제 구현 {user:{email}}를 모두 받는다. */
function emailFrom(body: Record<string, unknown>): string | null {
  if (typeof body.email === "string") return body.email;
  if (isRecord(body.user) && typeof body.user.email === "string") return body.user.email;
  return null;
}

/* ---------------- 훅 ---------------- */

export type AuthStatus = "checking" | "guest" | "authed";
export type SyncStatus =
  | "idle" // 게스트
  | "syncing"
  | "synced"
  | "conflict" // 서버/로컬 선택 대기
  | "failed" // 오프라인·오류, 로컬에는 저장됨
  | "unavailable"; // 503

export interface ConflictPreview {
  lines: string[];
  serverUpdatedAt: string | null;
  localModifiedAt: string | null;
  backupSaved: boolean;
}

export interface AuthSync {
  authStatus: AuthStatus;
  email: string | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  /** 게스트 폴백 사유 등 상시 안내. 없으면 null. */
  notice: string | null;
  /** 폼·동작 오류. */
  error: string | null;
  busy: boolean;
  conflictPreview: ConflictPreview | null;
  /** 최근 자동 백업 정보. 없으면 null. */
  backup: { at: string; label: string } | null;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** conflict 해소: true면 서버 우선(불러오기), false면 이 기기 데이터로 덮어쓰기. */
  resolveConflict: (useServer: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
  /** 현재 데이터를 JSON 파일로 다운로드한다. */
  exportData: () => void;
  /** 백업 파일 내용을 검증해 적용한다. 오류면 메시지, 성공이면 null. */
  importData: (text: string) => Promise<string | null>;
  restoreBackup: () => Promise<string | null>;
  /** 재설정 요청. 결과 안내 문구를 돌려준다. */
  requestPasswordReset: (email: string) => Promise<string>;
  confirmPasswordReset: (token: string, password: string) => Promise<string | null>;
  deleteAccount: (password: string) => Promise<string | null>;
}

interface HookArgs {
  /** 현재 로컬 상태를 payload로 만든다. */
  buildPayload: () => UserStatePayload;
  /** 서버 payload를 로컬 상태·저장소에 적용한다. */
  applyPayload: (payload: UserStatePayload) => void;
  /** 바뀌면 디바운스 동기화를 예약하는 감시 키(직렬화된 로컬 상태). */
  watchKey: string;
}

interface ServerBase {
  version: number | null;
  updatedAt: string | null;
}

const LOCAL_MODIFIED_KEY = "home-guide:local-modified-at";

export function useAuthSync({ buildPayload, applyPayload, watchKey }: HookArgs): AuthSync {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [email, setEmail] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictPreview, setConflictPreview] = useState<ConflictPreview | null>(null);
  const [backup, setBackup] = useState<{ at: string; label: string } | null>(() => {
    const latest = loadLatestBackup();
    return latest ? { at: latest.at, label: latest.label } : null;
  });

  const buildRef = useRef(buildPayload);
  buildRef.current = buildPayload;
  const localPayload = useCallback(
    (): UserStatePayload => sanitizePayload(buildRef.current()) ?? buildRef.current(),
    [],
  );
  const applyRef = useRef(applyPayload);
  applyRef.current = applyPayload;
  const authedRef = useRef(false);
  const conflictRef = useRef<{
    server: UserStatePayload;
    base: ServerBase;
  } | null>(null);
  /** 마지막으로 서버와 일치한다고 확인한 payload의 canonical 문자열. */
  const syncedJsonRef = useRef<string | null>(null);
  /** 마지막으로 확인한 서버 버전/수정시각. 동시편집 검사 기준. */
  const serverBaseRef = useRef<ServerBase>({ version: null, updatedAt: null });
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const refreshBackupInfo = useCallback(() => {
    const latest = loadLatestBackup();
    setBackup(latest ? { at: latest.at, label: latest.label } : null);
  }, []);

  const enterConflict = useCallback(
    (server: UserStatePayload, base: ServerBase) => {
      const local = localPayload();
      // 선택 전에 양쪽을 자동 백업한다(덮어써도 되돌릴 수 있게).
      saveAutoBackup(server, "충돌 전 서버 데이터");
      // 최신 백업 포인터는 덮어써질 수 있는 이 기기 데이터를 가리킨다.
      const localOk = saveAutoBackup(local, "충돌 전 이 기기 데이터");
      refreshBackupInfo();
      conflictRef.current = { server, base };
      let localModifiedAt: string | null = null;
      try {
        localModifiedAt = localStorage.getItem(LOCAL_MODIFIED_KEY);
      } catch {
        /* 무시 */
      }
      setConflictPreview({
        lines: diffSummaryLines(server, local),
        serverUpdatedAt: base.updatedAt,
        localModifiedAt,
        backupSaved: localOk,
      });
      setSyncStatus("conflict");
    },
    [localPayload, refreshBackupInfo],
  );

  const push = useCallback(
    async (keepalive = false, baseOverride?: ServerBase): Promise<boolean> => {
      if (!authedRef.current || conflictRef.current) return false;
      const payload = localPayload();
      const json = canonical(payload);
      if (json === syncedJsonRef.current) {
        dirtyRef.current = false;
        setSyncStatus("synced");
        return true;
      }
      const base = baseOverride ?? serverBaseRef.current;
      setSyncStatus("syncing");
      const res = await api("/api/state", {
        method: "PUT",
        body: {
          state: payload,
          ...(base.version !== null ? { baseVersion: base.version } : {}),
          ...(base.updatedAt !== null ? { baseUpdatedAt: base.updatedAt } : {}),
          ...(base.version === null && base.updatedAt === null ? { baseVersion: 0 } : {}),
        },
        keepalive,
      });
      if (res.kind === "ok") {
        syncedJsonRef.current = json;
        dirtyRef.current = false;
        const updatedAt =
          typeof res.body.updatedAt === "string" ? res.body.updatedAt : new Date().toISOString();
        serverBaseRef.current = {
          version: typeof res.body.version === "number" ? res.body.version : null,
          updatedAt,
        };
        setLastSyncedAt(updatedAt);
        setSyncStatus("synced");
        setNotice(null);
        return true;
      }
      dirtyRef.current = true;
      if (res.kind === "error" && res.status === 409) {
        // 다른 기기가 먼저 저장했다. 덮지 않고 서버본을 받아 선택을 받는다.
        const fresh = await api("/api/state");
        if (fresh.kind === "ok") {
          const server = sanitizePayload(fresh.body.state);
          if (server) {
            enterConflict(server, {
              version: typeof fresh.body.version === "number" ? fresh.body.version : null,
              updatedAt:
                typeof fresh.body.updatedAt === "string" ? fresh.body.updatedAt : null,
            });
            setNotice("다른 기기에서 먼저 저장됐어요. 어느 쪽을 쓸지 고르면 이어서 쓸 수 있어요.");
            return false;
          }
        }
        setSyncStatus("failed");
        setNotice(res.message);
        return false;
      }
      if (res.kind === "unavailable") {
        setSyncStatus("unavailable");
        setNotice(res.message);
      } else if (res.kind === "offline") {
        setSyncStatus("failed");
        setNotice(res.message);
      } else if (res.status === 401) {
        authedRef.current = false;
        setAuthStatus("guest");
        setEmail(null);
        setSyncStatus("idle");
        setNotice("로그인이 만료됐어요.");
      } else {
        setSyncStatus("failed");
        setNotice(res.message);
      }
      return false;
    },
    [localPayload, enterConflict],
  );

  /** 로그인 직후·세션 확인 후 서버 state와 대조한다. */
  const reconcile = useCallback(async () => {
    setSyncStatus("syncing");
    const res = await api("/api/state");
    if (res.kind === "ok") {
      const server = sanitizePayload(res.body.state);
      const base: ServerBase = {
        version: typeof res.body.version === "number" ? res.body.version : null,
        updatedAt: typeof res.body.updatedAt === "string" ? res.body.updatedAt : null,
      };
      if (!server) {
        serverBaseRef.current = { version: 0, updatedAt: null };
        syncedJsonRef.current = null;
        await push();
        return;
      }
      serverBaseRef.current = base;
      if (canonical(server) === canonical(localPayload())) {
        syncedJsonRef.current = canonical(server);
        dirtyRef.current = false;
        setLastSyncedAt(base.updatedAt);
        setSyncStatus("synced");
        setNotice(null);
        return;
      }
      enterConflict(server, base);
      return;
    }
    if (res.kind === "unavailable") {
      setSyncStatus("unavailable");
      setNotice(res.message);
    } else if (res.kind === "offline") {
      setSyncStatus("failed");
      setNotice(res.message);
      dirtyRef.current = true;
    } else if (res.status === 401) {
      authedRef.current = false;
      setAuthStatus("guest");
      setEmail(null);
      setSyncStatus("idle");
    } else {
      setSyncStatus("failed");
      setNotice(res.message);
    }
  }, [push, localPayload, enterConflict]);

  // 최초 세션 확인. 실패해도 게스트로 동작한다.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await api("/api/auth/me");
      if (cancelled) return;
      const sessionEmail = res.kind === "ok" ? emailFrom(res.body) : null;
      if (sessionEmail) {
        authedRef.current = true;
        setEmail(sessionEmail);
        setAuthStatus("authed");
        await reconcile();
      } else {
        setAuthStatus("guest");
        if (res.kind === "unavailable") setNotice(res.message);
        else if (res.kind === "offline") setNotice(OFFLINE_MSG);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reconcile]);

  // 로컬 변경 기록 + 디바운스 PUT (로그인 + 충돌 없음일 때만)
  const firstWatchRef = useRef(true);
  useEffect(() => {
    if (firstWatchRef.current) {
      firstWatchRef.current = false;
    } else {
      safeSetItem(LOCAL_MODIFIED_KEY, new Date().toISOString());
    }
    if (!authedRef.current || conflictRef.current) return;
    if (canonical(localPayload()) === syncedJsonRef.current) return;
    dirtyRef.current = true;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void push();
    }, 1200);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
    // watchKey 변경이 곧 로컬 상태 변경이다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey, push, localPayload]);

  useEffect(() => {
    const onOnline = () => {
      if (authedRef.current && dirtyRef.current && !conflictRef.current) void push();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [push]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden" && authedRef.current && !conflictRef.current) {
        void push(true);
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [push]);

  const authenticate = useCallback(
    async (path: "/api/auth/login" | "/api/auth/signup", emailInput: string, password: string) => {
      setBusy(true);
      setError(null);
      const res = await api(path, {
        method: "POST",
        body: { email: emailInput.trim(), password },
      });
      setBusy(false);
      if (res.kind === "ok") {
        authedRef.current = true;
        setEmail(emailFrom(res.body) ?? emailInput.trim());
        setAuthStatus("authed");
        setNotice(null);
        await reconcile();
        return;
      }
      if (res.kind === "unavailable" || res.kind === "offline") {
        setNotice(res.message);
        setError(res.message);
      } else if (res.status === 401) {
        setError("이메일 또는 비밀번호가 맞지 않아요.");
      } else if (res.status === 409) {
        setError("이미 가입된 이메일이에요. 로그인하면 이어서 볼 수 있어요.");
      } else {
        setError(res.message);
      }
    },
    [reconcile],
  );

  const login = useCallback(
    (emailInput: string, password: string) => authenticate("/api/auth/login", emailInput, password),
    [authenticate],
  );
  const signup = useCallback(
    (emailInput: string, password: string) =>
      authenticate("/api/auth/signup", emailInput, password),
    [authenticate],
  );

  const resetAuthState = useCallback((message: string | null) => {
    authedRef.current = false;
    conflictRef.current = null;
    syncedJsonRef.current = null;
    serverBaseRef.current = { version: null, updatedAt: null };
    dirtyRef.current = false;
    setEmail(null);
    setAuthStatus("guest");
    setSyncStatus("idle");
    setLastSyncedAt(null);
    setConflictPreview(null);
    setNotice(message);
  }, []);

  const logout = useCallback(async () => {
    setBusy(true);
    setError(null);
    if (dirtyRef.current && !conflictRef.current) await push();
    const res = await api("/api/auth/logout", { method: "POST" });
    setBusy(false);
    if (res.kind === "ok" || (res.kind === "error" && res.status === 401)) {
      resetAuthState(null);
    } else {
      setError(
        res.kind === "offline" || res.kind === "unavailable"
          ? "연결이 없어 로그아웃하지 못했어요."
          : res.message,
      );
    }
  }, [push, resetAuthState]);

  const resolveConflict = useCallback(
    async (useServer: boolean) => {
      const conflict = conflictRef.current;
      if (!conflict) return;
      // 선택 직전에도 한 번 더 백업한다.
      saveAutoBackup(localPayload(), "충돌 선택 전 이 기기 데이터");
      refreshBackupInfo();
      conflictRef.current = null;
      setConflictPreview(null);
      if (useServer) {
        syncedJsonRef.current = canonical(conflict.server);
        serverBaseRef.current = conflict.base;
        dirtyRef.current = false;
        applyRef.current(conflict.server);
        setLastSyncedAt(conflict.base.updatedAt);
        setSyncStatus("synced");
        setNotice("서버 데이터를 불러왔어요. 이전 이 기기 데이터는 자동 백업에 남아 있어요.");
      } else {
        syncedJsonRef.current = null;
        await push(false, conflict.base);
      }
    },
    [push, localPayload, refreshBackupInfo],
  );

  const syncNow = useCallback(async () => {
    if (!authedRef.current || conflictRef.current) return;
    await push();
  }, [push]);

  const exportData = useCallback(() => {
    const blob = new Blob([buildExportJson(localPayload())], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `home-guide-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [localPayload]);

  const applyImported = useCallback(
    async (payload: UserStatePayload, label: string): Promise<string | null> => {
      if (conflictRef.current) {
        return "서버 데이터 선택을 먼저 마치면 이어서 쓸 수 있어요.";
      }
      saveAutoBackup(localPayload(), `${label} 전 이 기기 데이터`);
      refreshBackupInfo();
      applyRef.current(payload);
      syncedJsonRef.current = null;
      dirtyRef.current = true;
      if (authedRef.current) {
        // applyPayload의 상태 반영이 끝나기 전이라 payload를 직접 올린다.
        // watchKey 변경으로 예약되는 디바운스 push가 같은 내용을 다시 확인한다.
        const res = await api("/api/state", {
          method: "PUT",
          body: {
            state: payload,
            ...(serverBaseRef.current.version !== null
              ? { baseVersion: serverBaseRef.current.version }
              : {}),
            ...(serverBaseRef.current.updatedAt !== null
              ? { baseUpdatedAt: serverBaseRef.current.updatedAt }
              : {}),
            ...(serverBaseRef.current.version === null &&
            serverBaseRef.current.updatedAt === null
              ? { baseVersion: 0 }
              : {}),
          },
        });
        if (res.kind === "ok") {
          syncedJsonRef.current = canonical(payload);
          dirtyRef.current = false;
          const updatedAt =
            typeof res.body.updatedAt === "string"
              ? res.body.updatedAt
              : new Date().toISOString();
          serverBaseRef.current = {
            version: typeof res.body.version === "number" ? res.body.version : null,
            updatedAt,
          };
          setLastSyncedAt(updatedAt);
          setSyncStatus("synced");
        } else if (res.kind === "error" && res.status === 409) {
          setNotice("가져온 데이터는 이 기기에 적용됐지만, 서버에는 다른 기기 저장이 먼저 있어요.");
          await reconcile();
        } else {
          setSyncStatus("failed");
          setNotice("가져온 데이터 적용 완료. 서버 동기화는 연결 시 재시도돼요.");
        }
      }
      return null;
    },
    [localPayload, refreshBackupInfo, reconcile],
  );

  const importData = useCallback(
    async (text: string): Promise<string | null> => {
      const parsed = parseImportJson(text);
      if (!parsed.ok) return parsed.error;
      return applyImported(parsed.payload, "가져오기");
    },
    [applyImported],
  );

  const restoreBackup = useCallback(async (): Promise<string | null> => {
    const latest = loadLatestBackup();
    if (!latest) return "복원할 자동 백업이 없어요.";
    return applyImported(latest.payload, "백업 복원");
  }, [applyImported]);

  const requestPasswordReset = useCallback(async (emailInput: string): Promise<string> => {
    const res = await api("/api/auth/password-reset/request", {
      method: "POST",
      body: { email: emailInput.trim() },
    });
    if (res.kind === "ok") {
      return typeof res.body.message === "string"
        ? res.body.message
        : "요청을 받았어요.";
    }
    return res.message;
  }, []);

  const confirmPasswordReset = useCallback(
    async (token: string, password: string): Promise<string | null> => {
      const res = await api("/api/auth/password-reset/confirm", {
        method: "POST",
        body: { token, password },
      });
      if (res.kind === "ok") return null;
      return res.message;
    },
    [],
  );

  const deleteAccount = useCallback(
    async (password: string): Promise<string | null> => {
      setBusy(true);
      const res = await api("/api/auth/account", {
        method: "DELETE",
        body: { password },
      });
      setBusy(false);
      if (res.kind === "ok") {
        resetAuthState("계정을 삭제했어요. 이 기기 데이터는 그대로 남아 있어요.");
        return null;
      }
      return res.kind === "error" && res.status === 401
        ? "비밀번호가 맞지 않아요."
        : res.message;
    },
    [resetAuthState],
  );

  return {
    authStatus,
    email,
    syncStatus,
    lastSyncedAt,
    notice,
    error,
    busy,
    conflictPreview,
    backup,
    login,
    signup,
    logout,
    resolveConflict,
    syncNow,
    exportData,
    importData,
    restoreBackup,
    requestPasswordReset,
    confirmPasswordReset,
    deleteAccount,
  };
}

/* ---------------- 계정 카드 UI ---------------- */

function formatSyncTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  const time = new Intl.DateTimeFormat("ko-KR", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  if (sameDay) return `오늘 ${time}`;
  // 날짜는 format.ts 본문형("12월 25일"), 오늘만 상대 표기 유지(D2).
  const day = formatDateKo(
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
  );
  return `${day} ${time}`;
}

function syncLine(auth: AuthSync): string {
  switch (auth.syncStatus) {
    case "syncing":
      return "동기화 중…";
    case "synced": {
      const when = formatSyncTime(auth.lastSyncedAt);
      return when ? `동기화됨 · ${when}` : "동기화됨";
    }
    case "conflict":
      return "서버 데이터 확인 필요";
    case "failed":
      return "동기화 실패 · 이 기기 저장됨";
    case "unavailable":
      return "서버 준비 중";
    default:
      return "게스트 · 이 기기 저장";
  }
}

export function AccountCard({ auth }: { auth: AuthSync }) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [emailInput, setEmailInput] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [resetToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("reset_token");
    } catch {
      return null;
    }
  });
  const [newPassword, setNewPassword] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError("이메일 형식 확인 필요.");
      return;
    }
    if (mode === "forgot") {
      setFormError(null);
      void auth.requestPasswordReset(email).then(setInfo);
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setFormError("비밀번호 8자 이상 필요.");
      return;
    }
    if (!password) {
      setFormError("비밀번호 입력 필요.");
      return;
    }
    setFormError(null);
    const run = mode === "login" ? auth.login : auth.signup;
    void run(email, password).then(() => setPassword(""));
  };

  const onImportFile = (file: File | undefined) => {
    if (!file) return;
    void file
      .text()
      .then((text) => auth.importData(text))
      .then((err) => {
        if (err) setFormError(err);
        else {
          setFormError(null);
          setInfo("백업 파일을 가져왔어요. 가져오기 전 데이터는 자동 백업에 남아 있어요.");
        }
      })
      .catch(() => setFormError("파일을 읽지 못했어요."));
  };

  const error = formError ?? auth.error;
  const preview = auth.conflictPreview;

  return (
    <section className="card account-card" aria-label="계정">
      <div className="account-head">
        <h2 className="account-title">계정</h2>
        <span
          className={
            auth.syncStatus === "synced"
              ? "verdict ok"
              : auth.syncStatus === "conflict" || auth.syncStatus === "failed"
                ? "verdict danger"
                : "verdict neutral"
          }
        >
          {auth.authStatus === "checking" ? "확인 중…" : syncLine(auth)}
        </span>
      </div>

      {resetToken && auth.authStatus !== "authed" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newPassword.length < 8) {
              setFormError("새 비밀번호 8자 이상 필요.");
              return;
            }
            void auth.confirmPasswordReset(resetToken, newPassword).then((err) => {
              if (err) setFormError(err);
              else {
                setFormError(null);
                setNewPassword("");
                setInfo("비밀번호를 바꿨어요. 새 비밀번호로 로그인하면 돼요.");
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.delete("reset_token");
                  window.history.replaceState(null, "", url);
                } catch {
                  /* 무시 */
                }
              }
            });
          }}
        >
          <p className="account-note">재설정 링크로 들어왔어요. 새 비밀번호를 정하면 바꿀 수 있어요.</p>
          <label className="find-field">
            <span>새 비밀번호 (8자 이상)</span>
            <span className="field-input">
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </span>
          </label>
          <button type="submit" className="btn primary account-submit" disabled={auth.busy}>
            비밀번호 바꾸기
          </button>
        </form>
      )}

      {auth.authStatus === "authed" && (
        <>
          <p className="account-email">{auth.email}</p>
          {auth.syncStatus === "conflict" ? (
            <div className="account-conflict" role="alert">
              <p>서버 데이터가 이 기기와 달라요. 어느 쪽을 쓸지 고르면 이어서 쓸 수 있어요.</p>
              {preview && (
                <>
                  <ul className="account-diff">
                    {preview.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                    <li>
                      수정시각 — 서버 {formatSyncTime(preview.serverUpdatedAt) || "알 수 없음"} ·
                      이 기기 {formatSyncTime(preview.localModifiedAt) || "알 수 없음"}
                    </li>
                  </ul>
                  <p className="account-note">
                    {preview.backupSaved
                      ? "선택 전에 양쪽 데이터를 이 기기에 자동 백업했어요. 아래에서 되돌릴 수 있어요."
                      : "자동 백업 실패. 먼저 내보내기로 백업해 두는 편이 안전해요."}
                  </p>
                </>
              )}
              <div className="account-actions">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void auth.resolveConflict(true)}
                >
                  서버 데이터 불러오기
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => void auth.resolveConflict(false)}
                >
                  이 기기 데이터로 덮어쓰기
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="chip-row" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="chip-btn"
                  disabled={auth.busy || auth.syncStatus === "syncing"}
                  onClick={() => void auth.syncNow()}
                >
                  지금 동기화
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  disabled={auth.busy}
                  onClick={() => void auth.logout()}
                >
                  로그아웃
                </button>
              </div>
              <p className="account-note">로그아웃해도 데이터는 남아요.</p>
              {!deleteOpen ? (
                <button
                  type="button"
                  className="chip-btn danger"
                  style={{ marginTop: 12 }}
                  onClick={() => setDeleteOpen(true)}
                >
                  계정 삭제
                </button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void auth.deleteAccount(deletePassword).then((err) => {
                      if (err) setFormError(err);
                      else {
                        setFormError(null);
                        setDeleteOpen(false);
                        setDeletePassword("");
                      }
                    });
                  }}
                >
                  <p className="account-note warn">
                    서버 계정과 동기화 데이터가 지워져요. 이 기기 데이터는 남아요.
                    비밀번호 입력 후 확인.
                  </p>
                  <label className="find-field">
                    <span>비밀번호</span>
                    <span className="field-input">
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                      />
                    </span>
                  </label>
                  <div className="account-actions">
                    <button type="submit" className="btn primary" disabled={auth.busy}>
                      계정 삭제하기
                    </button>
                    <button
                      type="button"
                      className="chip-btn"
                      onClick={() => setDeleteOpen(false)}
                    >
                      취소
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </>
      )}

      {auth.authStatus !== "authed" && !resetToken && (
        <>
          <p className="account-note">
            안 해도 이 기기에서 사용할 수 있어요. 로그인하면 다른 기기에서도 이어져요.
          </p>
          <div className="mode-row" role="group" aria-label="로그인 또는 가입">
            <button
              type="button"
              className={mode === "login" ? "chip on" : "chip"}
              aria-pressed={mode === "login"}
              onClick={() => setMode("login")}
            >
              로그인
            </button>
            <button
              type="button"
              className={mode === "signup" ? "chip on" : "chip"}
              aria-pressed={mode === "signup"}
              onClick={() => setMode("signup")}
            >
              가입
            </button>
            <button
              type="button"
              className={mode === "forgot" ? "chip on" : "chip"}
              aria-pressed={mode === "forgot"}
              onClick={() => setMode("forgot")}
            >
              비밀번호 찾기
            </button>
          </div>
          <form onSubmit={submit} noValidate>
            <label className="find-field">
              <span>이메일</span>
              <span className="field-input">
                <input
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                />
              </span>
            </label>
            {mode !== "forgot" && (
              <label className="find-field">
                <span>비밀번호{mode === "signup" ? " (8자 이상)" : ""}</span>
                <span className="field-input">
                  <input
                    type="password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </span>
              </label>
            )}
            {mode === "forgot" && (
              <p className="account-note warn">
                이메일 발송이 아직 연동되지 않아 재설정 링크가 도착하지 않아요.
                요청은 기록되지만, 발송 연동 전까지 비밀번호를 바꿀 수는 없어요.
              </p>
            )}
            <button type="submit" className="btn primary account-submit" disabled={auth.busy}>
              {auth.busy
                ? "처리 중…"
                : mode === "login"
                  ? "로그인"
                  : mode === "signup"
                    ? "가입"
                    : "재설정 요청"}
            </button>
          </form>
        </>
      )}

      <div className="account-backup">
        <p className="account-note" style={{ marginTop: 0 }}>
          데이터 백업 — 파일로 내보내거나 가져올 수 있어요. 가져오기 전 데이터는
          자동 백업돼요.
        </p>
        <div className="chip-row" style={{ marginTop: 12 }}>
          <button type="button" className="chip-btn" onClick={() => auth.exportData()}>
            내보내기 (JSON)
          </button>
          <button
            type="button"
            className="chip-btn"
            onClick={() => fileRef.current?.click()}
          >
            가져오기
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            aria-label="백업 파일 선택"
            style={{ display: "none" }}
            onChange={(e) => {
              onImportFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {auth.backup && (
            <button
              type="button"
              className="chip-btn"
              onClick={() =>
                void auth.restoreBackup().then((err) => {
                  if (err) setFormError(err);
                  else {
                    setFormError(null);
                    setInfo("자동 백업을 복원했어요.");
                  }
                })
              }
            >
              자동 백업 복원
            </button>
          )}
        </div>
        {auth.backup && (
          <p className="account-note">
            최근 자동 백업: {auth.backup.label}
            {auth.backup.at ? ` · ${formatSyncTime(auth.backup.at)}` : ""}
          </p>
        )}
      </div>

      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      {!error && info && <p className="account-note">{info}</p>}
      {!error && !info && auth.notice && <p className="account-note warn">{auth.notice}</p>}
    </section>
  );
}
