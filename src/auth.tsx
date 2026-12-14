// 로그인·동기화 (프론트).
//
// 정책:
// - 게스트 모드가 기본. localStorage만으로 전부 동작한다.
// - 로그인하면 서버 state와 대조한다.
//   · 서버가 비어 있으면 이 기기 데이터를 올린다.
//   · 같으면 그대로 동기화 상태.
//   · 다르면 자동 동기화를 멈추고 확인을 받는다. 기본 선택은 서버 우선
//     (서버 데이터 불러오기), 이 기기 데이터로 덮어쓰기도 고를 수 있다.
// - 확인이 끝난 뒤의 변경은 디바운스(1.2초) PUT으로 동기화한다.
// - 503(D1 미바인딩)·오프라인이면 게스트로 폴백하고 그 사실을 표시한다.
//   로컬 저장은 어떤 경우에도 계속된다.

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CONDITIONS, type Conditions } from "./calc";
import type { Candidate } from "./data";
import type { CandidateMark } from "./compare";

/* ---------------- 동기화 payload ---------------- */

/** 서버에 올리는 사용자 상태. extra는 체크리스트 등 부가 localStorage 원본. */
export interface UserStatePayload {
  v: 1;
  conditions: Conditions;
  chips: string[];
  customCandidates: Candidate[];
  marks: Record<string, CandidateMark>;
  extra: Record<string, string>;
}

const EXTRA_PREFIXES = ["home-guide:journey:"];
const EXTRA_KEYS = ["home-guide:loan-docs:v1"];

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
  try {
    const stale: string[] = [];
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
    stale.forEach((key) => localStorage.removeItem(key));
    Object.entries(extra).forEach(([key, value]) => {
      if (EXTRA_KEYS.includes(key) || EXTRA_PREFIXES.some((p) => key.startsWith(p))) {
        localStorage.setItem(key, value);
      }
    });
  } catch {
    /* 무시 */
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeCandidate(value: unknown): Candidate | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.name !== "string") return null;
  if (typeof value.priceMan !== "number" || !Number.isFinite(value.priceMan)) return null;
  if (!isRecord(value.detail)) return null;
  return value as unknown as Candidate;
}

/** 서버 state를 안전한 형태로 정규화한다. 형태가 아니면 null. */
export function sanitizePayload(value: unknown): UserStatePayload | null {
  if (!isRecord(value)) return null;
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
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
    },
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

/* ---------------- API ---------------- */

type ApiResult =
  | { kind: "ok"; status: number; body: Record<string, unknown> }
  | { kind: "error"; status: number; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "offline"; message: string };

const UNAVAILABLE_MSG = "서버 동기화를 아직 사용할 수 없어요. 이 기기에만 저장돼요.";
const OFFLINE_MSG = "연결이 없어요. 이 기기에 저장했고, 연결되면 다시 동기화해요.";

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
  if (res.status === 503) return { kind: "unavailable", message: UNAVAILABLE_MSG };
  if (!res.ok) {
    const error = isRecord(body.error) ? body.error : {};
    const message =
      typeof error.message === "string" && error.message
        ? error.message
        : `요청이 실패했어요 (${res.status}).`;
    return { kind: "error", status: res.status, message };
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
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** conflict 해소: true면 서버 우선(불러오기), false면 이 기기 데이터로 덮어쓰기. */
  resolveConflict: (useServer: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
}

interface HookArgs {
  /** 현재 로컬 상태를 payload로 만든다. */
  buildPayload: () => UserStatePayload;
  /** 서버 payload를 로컬 상태·저장소에 적용한다. */
  applyPayload: (payload: UserStatePayload) => void;
  /** 바뀌면 디바운스 동기화를 예약하는 감시 키(직렬화된 로컬 상태). */
  watchKey: string;
}

export function useAuthSync({ buildPayload, applyPayload, watchKey }: HookArgs): AuthSync {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [email, setEmail] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const buildRef = useRef(buildPayload);
  buildRef.current = buildPayload;
  // 로컬 payload도 서버와 같은 정규화를 거쳐 비교·업로드한다
  // (marks의 null 등 표현 차이로 가짜 충돌이 생기지 않게).
  const localPayload = useCallback(
    (): UserStatePayload => sanitizePayload(buildRef.current()) ?? buildRef.current(),
    [],
  );
  const applyRef = useRef(applyPayload);
  applyRef.current = applyPayload;
  const authedRef = useRef(false);
  const conflictRef = useRef<{ server: UserStatePayload; updatedAt: string | null } | null>(null);
  /** 마지막으로 서버와 일치한다고 확인한 payload의 canonical 문자열. */
  const syncedJsonRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const push = useCallback(async (keepalive = false): Promise<boolean> => {
    if (!authedRef.current || conflictRef.current) return false;
    const payload = localPayload();
    const json = canonical(payload);
    if (json === syncedJsonRef.current) {
      dirtyRef.current = false;
      setSyncStatus("synced");
      return true;
    }
    setSyncStatus("syncing");
    const res = await api("/api/state", { method: "PUT", body: { state: payload }, keepalive });
    if (res.kind === "ok") {
      syncedJsonRef.current = json;
      dirtyRef.current = false;
      setLastSyncedAt(
        typeof res.body.updatedAt === "string" ? res.body.updatedAt : new Date().toISOString(),
      );
      setSyncStatus("synced");
      setNotice(null);
      return true;
    }
    dirtyRef.current = true;
    if (res.kind === "unavailable") {
      setSyncStatus("unavailable");
      setNotice(res.message);
    } else if (res.kind === "offline") {
      setSyncStatus("failed");
      setNotice(res.message);
    } else if (res.status === 401) {
      // 세션 만료: 게스트로 폴백, 로컬 데이터는 그대로.
      authedRef.current = false;
      setAuthStatus("guest");
      setEmail(null);
      setSyncStatus("idle");
      setNotice("로그인이 만료됐어요. 다시 로그인하면 동기화가 이어져요.");
    } else {
      setSyncStatus("failed");
      setNotice(res.message);
    }
    return false;
  }, [localPayload]);

  /** 로그인 직후·세션 확인 후 서버 state와 대조한다. */
  const reconcile = useCallback(async () => {
    setSyncStatus("syncing");
    const res = await api("/api/state");
    if (res.kind === "ok") {
      const server = sanitizePayload(res.body.state);
      const updatedAt = typeof res.body.updatedAt === "string" ? res.body.updatedAt : null;
      if (!server) {
        // 서버 비어 있음 → 로컬 업로드
        syncedJsonRef.current = null;
        await push();
        return;
      }
      if (canonical(server) === canonical(localPayload())) {
        syncedJsonRef.current = canonical(server);
        dirtyRef.current = false;
        setLastSyncedAt(updatedAt);
        setSyncStatus("synced");
        setNotice(null);
        return;
      }
      // 다름 → 자동 동기화 중단, 확인 대기 (기본: 서버 우선)
      conflictRef.current = { server, updatedAt };
      setSyncStatus("conflict");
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
  }, [push, localPayload]);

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

  // 로컬 변경 → 디바운스 PUT (로그인 + 충돌 없음일 때만)
  useEffect(() => {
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

  // 다시 연결되면 밀린 동기화 재시도
  useEffect(() => {
    const onOnline = () => {
      if (authedRef.current && dirtyRef.current && !conflictRef.current) void push();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [push]);

  // 화면을 떠나기 전 밀린 변경 flush (체크리스트 등 감시 밖 변경 포함)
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
        setError("이미 가입된 이메일이에요. 로그인해 보세요.");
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

  const logout = useCallback(async () => {
    setBusy(true);
    setError(null);
    // 밀린 변경이 있으면 먼저 올린다. 실패해도 로그아웃은 진행하되 알린다.
    if (dirtyRef.current && !conflictRef.current) await push();
    const res = await api("/api/auth/logout", { method: "POST" });
    setBusy(false);
    if (res.kind === "ok" || (res.kind === "error" && res.status === 401)) {
      authedRef.current = false;
      conflictRef.current = null;
      syncedJsonRef.current = null;
      dirtyRef.current = false;
      setEmail(null);
      setAuthStatus("guest");
      setSyncStatus("idle");
      setLastSyncedAt(null);
      setNotice(null);
    } else {
      setError(
        res.kind === "offline" || res.kind === "unavailable"
          ? "연결이 없어 로그아웃하지 못했어요."
          : res.message,
      );
    }
  }, [push]);

  const resolveConflict = useCallback(
    async (useServer: boolean) => {
      const conflict = conflictRef.current;
      if (!conflict) return;
      conflictRef.current = null;
      if (useServer) {
        // 서버 우선: 적용 전에 일치 기준을 잡아 되돌려 올리지 않는다.
        syncedJsonRef.current = canonical(conflict.server);
        dirtyRef.current = false;
        applyRef.current(conflict.server);
        setLastSyncedAt(conflict.updatedAt);
        setSyncStatus("synced");
        setNotice(null);
      } else {
        syncedJsonRef.current = null;
        await push();
      }
    },
    [push],
  );

  const syncNow = useCallback(async () => {
    if (!authedRef.current || conflictRef.current) return;
    // 감시 밖 변경(체크리스트 등)까지 포함해 현재 로컬 전체를 올린다.
    await push();
  }, [push]);

  return {
    authStatus,
    email,
    syncStatus,
    lastSyncedAt,
    notice,
    error,
    busy,
    login,
    signup,
    logout,
    resolveConflict,
    syncNow,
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
  const day = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(date);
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
      return "동기화 실패 · 이 기기에 저장됨";
    case "unavailable":
      return "서버 준비 중 · 이 기기에만 저장";
    default:
      return "게스트 · 이 기기에만 저장";
  }
}

export function AccountCard({ auth }: { auth: AuthSync }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [emailInput, setEmailInput] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError("이메일 형식을 확인해 주세요.");
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setFormError("비밀번호는 8자 이상으로 정해 주세요.");
      return;
    }
    if (!password) {
      setFormError("비밀번호를 입력해 주세요.");
      return;
    }
    setFormError(null);
    const run = mode === "login" ? auth.login : auth.signup;
    void run(email, password).then(() => setPassword(""));
  };

  const error = formError ?? auth.error;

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

      {auth.authStatus === "authed" && (
        <>
          <p className="account-email">{auth.email}</p>
          {auth.syncStatus === "conflict" ? (
            <div className="account-conflict" role="alert">
              <p>
                서버에 저장된 데이터가 이 기기와 달라요. 서버 데이터로 바꾸면 이 기기
                데이터는 덮어써져요.
              </p>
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
                  className="btn"
                  onClick={() => void auth.resolveConflict(false)}
                >
                  이 기기 데이터로 덮어쓰기
                </button>
              </div>
            </div>
          ) : (
            <div className="account-actions">
              <button
                type="button"
                className="btn"
                disabled={auth.busy || auth.syncStatus === "syncing"}
                onClick={() => void auth.syncNow()}
              >
                지금 동기화
              </button>
              <button
                type="button"
                className="btn"
                disabled={auth.busy}
                onClick={() => void auth.logout()}
              >
                로그아웃
              </button>
            </div>
          )}
          <p className="account-note">로그아웃해도 이 기기 데이터는 남아요.</p>
        </>
      )}

      {auth.authStatus !== "authed" && (
        <>
          <p className="account-note">
            로그인하면 조건·후보가 서버에 저장돼 다른 기기에서도 이어져요. 안 해도 이
            기기에서 그대로 쓸 수 있어요.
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
                  placeholder="you@example.com"
                />
              </span>
            </label>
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
            <button type="submit" className="btn primary account-submit" disabled={auth.busy}>
              {auth.busy ? "처리 중…" : mode === "login" ? "로그인" : "가입하고 동기화 시작"}
            </button>
          </form>
        </>
      )}

      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      {!error && auth.notice && <p className="account-note warn">{auth.notice}</p>}
    </section>
  );
}
