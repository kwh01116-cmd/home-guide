// 청약 운영자 확인 화면(#/ops) — 미확인 변경·격리 목록을 보고
// 원문을 확인한 뒤 숨김을 푼다. 토큰은 이 화면 메모리에만 두고
// 저장하지 않는다(새로고침하면 다시 입력). 탭바는 App이 숨긴다.

import { useState } from "react";
import { kstDateTimeLabel } from "./cheongyak";
import { formatMan } from "./format";

interface OpsChange {
  id: number;
  noticeKey: string;
  noticeName: string;
  areaName: string;
  url: string | null;
  field: string;
  fieldLabel: string;
  oldValue: unknown;
  newValue: unknown;
  detectedAt: string;
}

interface OpsQuarantined {
  noticeKey: string;
  noticeName: string;
  areaName: string;
  url: string | null;
  reason: string;
  quarantinedAt: string | null;
  lastSeenAt: string;
  missingSince: string | null;
}

interface OpsData {
  changes: OpsChange[];
  emptyFillCount: number;
  counts: { stored: number; missing: number; hiddenNotices: number };
  quarantined: OpsQuarantined[];
  latestRun: {
    startedAt: string;
    finishedAt: string | null;
    status: string;
    apiCalls: number;
    failedOps: string[];
  } | null;
  lastSuccessAt: string | null;
}

/** 변경 전/후 값을 사람이 읽을 한 줄로. 원문 대조용이라 줄이지 않는다. */
function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "(없음)";
  if (typeof value === "number") return value.toLocaleString();
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    if (value.length === 0) return "(빈 목록)";
    return value
      .map((entry) => {
        if (entry && typeof entry === "object") {
          const record = entry as Record<string, unknown>;
          if ("label" in record) {
            return `${String(record.label)} ${String(record.begin ?? "미확인")}~${String(record.end ?? "미확인")}`;
          }
          if ("type" in record) {
            const households =
              typeof record.households === "number"
                ? `${record.households.toLocaleString()}세대`
                : "세대 미확인";
            const amount =
              typeof record.topAmountMan === "number"
                ? formatMan(record.topAmountMan)
                : "금액 미확인";
            return `${String(record.type)} ${households} ${amount}`;
          }
        }
        return JSON.stringify(entry);
      })
      .join(" · ");
  }
  return JSON.stringify(value);
}

export function OpsPanel() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<OpsData | null>(null);
  const [message, setMessage] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const load = async (nextToken: string) => {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/applyhome/changes", {
        headers: { Authorization: `Bearer ${nextToken}` },
      });
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 401) {
        setData(null);
        setMessage("토큰이 맞지 않아요. 운영자 토큰 확인이 필요해요.");
        return;
      }
      if (!res.ok || !body || typeof body !== "object") {
        setMessage("불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.");
        return;
      }
      setData(body as OpsData);
    } catch {
      setMessage("불러오지 못했어요. 연결 확인이 필요해요.");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (changeId: number) => {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/applyhome/changes", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ changeId }),
      });
      if (!res.ok) {
        setMessage(
          res.status === 401
            ? "토큰이 맞지 않아요."
            : "확인 처리에 실패했어요. 다시 시도하면 처리할 수 있어요.",
        );
        return;
      }
      await load(token);
    } catch {
      setMessage("확인 처리에 실패했어요. 연결 확인이 필요해요.");
    } finally {
      setBusy(false);
    }
  };

  const confirmEmptyFill = async () => {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/applyhome/changes", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "confirm-empty-fill" }),
      });
      if (!res.ok) {
        setMessage("일괄 확인에 실패했어요. 다시 시도하면 처리할 수 있어요.");
        return;
      }
      await load(token);
    } catch {
      setMessage("일괄 확인에 실패했어요. 연결 확인이 필요해요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="청약 운영자 확인" className="ops-panel">
      <h2 className="section-title">청약 운영자 확인</h2>
      <p className="section-note">
        공고 내용이 바뀐 필드는 여기서 원문을 확인하기 전까지 화면에서
        비워 둬요. 이상값으로 격리된 공고도 함께 보여요. 토큰은 이 화면에만 두고 저장하지 않아요. 서버에 운영자 토큰이 등록돼 있지 않으면 불러올 수 없어요.
      </p>
      <form
        className="ops-token-form"
        onSubmit={(e) => {
          e.preventDefault();
          void load(token);
        }}
      >
        <label className="find-field">
          <span>운영자 토큰</span>
          <span className="field-input">
            <input
              type="password"
              value={token}
              autoComplete="off"
              placeholder="ADMIN_TOKEN"
              aria-label="운영자 토큰"
              onChange={(e) => setToken(e.target.value)}
            />
          </span>
        </label>
        <button type="submit" className="btn primary" disabled={busy || !token}>
          {busy ? "불러오는 중…" : "불러오기"}
        </button>
      </form>
      {message && (
        <p className="section-note" role="alert">
          {message}
        </p>
      )}

      {data && (
        <>
          <p className="section-note" role="status">
            마지막 수집 성공{" "}
            {data.lastSuccessAt
              ? (kstDateTimeLabel(data.lastSuccessAt) ?? data.lastSuccessAt)
              : "기록 없음"}
            {data.latestRun
              ? ` · 최근 실행 ${data.latestRun.status} · 공공 API ${data.latestRun.apiCalls}회` +
                (data.latestRun.failedOps.length > 0
                  ? ` · 실패: ${data.latestRun.failedOps.join(", ")}`
                  : "")
              : ""}
          </p>

          <p className="section-note" role="status">
            저장된 공고 {data.counts.stored}건 · 사라진 공고{" "}
            {data.counts.missing}건 · 숨긴 필드가 있는 공고{" "}
            {data.counts.hiddenNotices}건
          </p>
          {data.emptyFillCount > 0 && (
            <div className="card" style={{ marginTop: 12 }}>
              <h3 style={{ marginTop: 0 }}>빈값 채움 {data.emptyFillCount}건</h3>
              <p className="section-note">
                처음 수집에서 비어 있던 분양가·주택형이 다음 수집에서
                채워진 기록이에요. 바뀐 숫자가 아니라 보강이라 한 번에 확인해도 돼요.
              </p>
              <div className="card-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void confirmEmptyFill()}
                >
                  빈값 채움 일괄 확인
                </button>
              </div>
            </div>
          )}
          <h3 className="cheongyak-widget-title" style={{ marginTop: 20 }}>
            미확인 변경 {data.changes.length}건
          </h3>
          {data.changes.length === 0 ? (
            <p className="section-note">확인할 변경이 없어요.</p>
          ) : (
            <div className="card-list">
              {data.changes.map((change) => (
                <article className="card" key={change.id}>
                  <div className="card-head">
                    <h3>{change.noticeName || change.noticeKey}</h3>
                    <span className="signal-chip">{change.fieldLabel}</span>
                  </div>
                  <p className="card-meta">
                    {change.areaName} ·{" "}
                    {kstDateTimeLabel(change.detectedAt) ?? change.detectedAt}{" "}
                    감지
                  </p>
                  <dl className="detail">
                    <div>
                      <dt>바뀌기 전</dt>
                      <dd>{formatValue(change.oldValue)}</dd>
                    </div>
                    <div>
                      <dt>바뀐 뒤</dt>
                      <dd>{formatValue(change.newValue)}</dd>
                    </div>
                  </dl>
                  <div className="card-actions">
                    {change.url && (
                      <a
                        className="btn link-btn"
                        href={change.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        청약홈 원문
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy}
                      onClick={() => void confirm(change.id)}
                    >
                      원문 확인함
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <h3 className="cheongyak-widget-title" style={{ marginTop: 20 }}>
            격리된 공고 {data.quarantined.length}건
          </h3>
          {data.quarantined.length === 0 ? (
            <p className="section-note">격리된 공고가 없어요.</p>
          ) : (
            <div className="card-list">
              {data.quarantined.map((item) => (
                <article className="card" key={item.noticeKey}>
                  <div className="card-head">
                    <h3>{item.noticeName || item.noticeKey}</h3>
                    <span className="signal-chip">{item.areaName}</span>
                  </div>
                  <p className="section-note">사유: {item.reason}</p>
                  <p className="card-meta">
                    격리{" "}
                    {item.quarantinedAt
                      ? (kstDateTimeLabel(item.quarantinedAt) ?? item.quarantinedAt)
                      : "미확인"}{" "}
                    · 마지막 수집{" "}
                    {kstDateTimeLabel(item.lastSeenAt) ?? item.lastSeenAt}
                    {item.missingSince ? " · 목록에서 사라짐" : ""}
                  </p>
                  {item.url && (
                    <div className="card-actions">
                      <a
                        className="btn link-btn"
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        청약홈 원문
                      </a>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
      <p className="section-note" style={{ marginTop: 24 }}>
        <a href="#/cheongyak">청약 탭으로 돌아가기</a>
      </p>
    </section>
  );
}
