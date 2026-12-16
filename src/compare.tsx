// 비교표 + 저장/제외 + 단계 체크리스트 + 판단 리포트 복사.
// 금액은 예시 프로필 기준이며 개인 재무값이 아니다. 판단 리포트에도
// 개인 정보를 넣지 않는다.

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  candidateSourceLine,
  isCandidateExpired,
  type Candidate,
} from "./data";
import { safeSetItem } from "./storage";
import { Fold } from "./ui";
import {
  DEFAULT_CONDITIONS,
  evaluateCandidate,
  formatMan,
  ltvFor,
  type Conditions,
} from "./calc";

/* ---------------- 공통 ---------------- */

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  // 저장 실패는 전역 배너로 알린다 (조용히 무시하지 않는다).
  safeSetItem(key, JSON.stringify(value));
}

/* ---------------- 비교표 ---------------- */

interface Row {
  label: string;
  cell: (c: Candidate) => ReactNode;
  /** 이 행에서 가장 좋은 후보 id (강조 표시용) */
  bestId?: string;
}

const FIRST_COL: CSSProperties = {
  position: "sticky",
  left: 0,
  zIndex: 1,
  background: "var(--surface)",
  minWidth: 92,
  maxWidth: 92,
  textAlign: "left",
  fontSize: 13,
  fontWeight: 600,
  color: "var(--muted)",
  padding: "10px 12px 10px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  wordBreak: "keep-all",
};

const CELL: CSSProperties = {
  minWidth: 148,
  fontSize: 14,
  lineHeight: 1.5,
  padding: "10px 12px 10px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  wordBreak: "keep-all",
};

export interface CompareTableProps {
  candidates: Candidate[];
  /** 생략하면 예시 프로필(DEFAULT_CONDITIONS)로 계산한다. */
  conditions?: Conditions;
}

export function CompareTable({ candidates, conditions }: CompareTableProps) {
  const cond = conditions ?? DEFAULT_CONDITIONS;
  const isExample = conditions === undefined;
  if (candidates.length === 0) {
    return <p className="section-note">비교할 후보가 없음.</p>;
  }
  const evOf = (c: Candidate) =>
    evaluateCandidate(c.priceMan, cond, { exclusiveAreaSqm: c.areaSqm });
  // 만료 매물은 표에는 남기되 최선·결론 계산(분모)에서 제외한다.
  const active = candidates.filter((c) => !isCandidateExpired(c));
  const expiredCount = candidates.length - active.length;
  const minBy = (fn: (c: Candidate) => number) =>
    active.length ? active.reduce((a, b) => (fn(b) < fn(a) ? b : a)) : undefined;
  const minByKnown = (fn: (c: Candidate) => number, known: (c: Candidate) => boolean) => {
    const list = active.filter(known);
    return list.length ? list.reduce((a, b) => (fn(b) < fn(a) ? b : a)) : undefined;
  };

  // 결론 1줄: 숫자 반복 없이 행별 최선 후보만 지목한다.
  const bestGap = minByKnown((c) => c.gapPct, (c) => c.lastTradeMan > 0);
  const bestShortfall = minBy((c) => evOf(c).shortfallMan);
  const conclusion =
    active.length === 0
      ? `전부 만료돼 비교 계산에서 제외했어요 (만료 ${expiredCount}곳)`
      : bestGap && bestShortfall && bestGap.id === bestShortfall.id
        ? `괴리·부족 모두 최소: ${bestGap.name}`
        : [
            bestGap && `괴리 최소 ${bestGap.name}`,
            bestShortfall && `부족 최소 ${bestShortfall.name}`,
          ]
            .filter(Boolean)
            .join(" · ");

  // 보이는 표는 숫자 5행만. 줄글·메타는 접힘 안으로 (상세 시트와 같은 위계).
  const coreRows: Row[] = [
    {
      label: "호가",
      bestId: minBy((c) => c.priceMan)?.id,
      cell: (c) => <strong style={{ fontSize: 17 }}>{formatMan(c.priceMan)}</strong>,
    },
    {
      label: "실거래 괴리",
      bestId: bestGap?.id,
      cell: (c) => (
        <>
          <span style={{ color: "var(--red)", fontWeight: 700 }}>{c.lastTradeMan > 0 ? `${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "미입력"}</span>
          {c.gapNote && (
            <span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>
              {c.gapNote}
            </span>
          )}
        </>
      ),
    },
    {
      label: "필요현금",
      bestId: minBy((c) => evOf(c).requiredCashMan)?.id,
      cell: (c) => formatMan(evOf(c).requiredCashMan),
    },
    {
      label: "부족액",
      bestId: bestShortfall?.id,
      cell: (c) => (
        <span style={{ color: "var(--warn)", fontWeight: 700 }}>
          {formatMan(evOf(c).shortfallMan)}
        </span>
      ),
    },
    {
      label: "역 도보",
      bestId: minByKnown((c) => c.stationWalkMin, (c) => c.stationWalkMin > 0)?.id,
      cell: (c) => (c.stationWalkMin > 0 ? `${c.stationName ? `${c.stationName} ` : ""}${c.stationWalkMin}분` : "미입력"),
    },
  ];

  const detailRows: Row[] = [
    {
      label: "최근 실거래",
      cell: (c) => (
        <>
          {c.lastTradeMan > 0 ? formatMan(c.lastTradeMan) : "미입력"}
          <span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>
            {c.lastTradeDate}
          </span>
        </>
      ),
    },
    { label: "대출", cell: (c) => formatMan(evOf(c).loanMan) },
    { label: "전용면적", cell: (c) => (c.areaSqm > 0 ? `${c.areaSqm}㎡${c.rooms ? ` · 방${c.rooms}` : ""}` : "미입력") },
    { label: "층 · 향", cell: (c) => `${c.floor} · ${c.orientation}` },
    {
      label: "준공 · 세대",
      cell: (c) => (c.builtYear > 0 ? `${c.builtYear}년${c.households ? ` · ${c.households}세대` : ""}` : "미입력"),
    },
    { label: "강점", cell: (c) => c.strength },
    { label: "약점", cell: (c) => c.weakness },
    { label: "결론", cell: (c) => c.detail.verdict },
    { label: "리스크", cell: (c) => c.detail.risk },
    { label: "다음 행동", cell: (c) => c.detail.nextAction },
    { label: "주소", cell: (c) => c.address },
    {
      label: "출처·확인일",
      cell: (c) => (
        <span style={{ color: "var(--muted)", fontSize: 13 }}>
          {candidateSourceLine(c)}
          {c.coordApprox ? " · 좌표 근사" : ""}
        </span>
      ),
    },
  ];

  const renderTable = (rows: Row[], headLabel: string) => (
    <>
    <p className="scroll-hint">표는 옆으로 밀어 볼 수 있어요 →</p>
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: "4px 0 8px 16px",
        overflowX: "auto",
      }}
    >
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ ...FIRST_COL, fontSize: 12 }}>{headLabel}</th>
            {candidates.map((c) => (
              <th
                key={c.id}
                style={{ ...CELL, fontSize: 15, fontWeight: 800, letterSpacing: "-0.01em" }}
              >
                {c.name}
                {isCandidateExpired(c) && (
                  <span
                    className="verdict expired-badge"
                    style={{ display: "inline-block", marginLeft: 6 }}
                  >
                    만료
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th style={FIRST_COL}>{row.label}</th>
              {candidates.map((c) => (
                <td
                  key={c.id}
                  style={row.bestId === c.id ? { ...CELL, background: "var(--ok-soft)" } : CELL}
                >
                  {row.cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );

  return (
    <section aria-label="후보 비교표">
      <p className="conclusion" style={{ margin: "0 4px 12px" }}>
        {conclusion}
      </p>
      {renderTable(coreRows, `후보 ${candidates.length}곳`)}
      <p className="section-note" style={{ margin: "10px 4px 12px" }}>
        초록 = 행별 최선 · {isExample ? "예시" : "내"} 조건 기준 · 필요현금 세금·중개 포함
        {expiredCount > 0 ? ` · 만료 ${expiredCount}곳은 최선 계산에서 제외` : ""}
      </p>
      <Fold title="집·계약 상세" summary={`${candidates.length}곳 면적·강점·리스크`}>
        {renderTable(detailRows, "상세")}
      </Fold>
    </section>
  );
}

/* ---------------- 저장 / 제외 ---------------- */

export type CandidateMark = "saved" | "excluded" | null;

const MARKS_KEY = "home-guide:marks";

export function loadMarks(): Record<string, CandidateMark> {
  if (typeof window === "undefined") return {};
  return readJson<Record<string, CandidateMark>>(MARKS_KEY, {});
}

export interface SaveExcludeButtonsProps {
  candidateId: string;
  onChange?: (mark: CandidateMark) => void;
  /** 호환용 — 버튼은 항상 작은 칩 크기다. */
  compact?: boolean;
}

export function SaveExcludeButtons({ candidateId, onChange }: SaveExcludeButtonsProps) {
  const [mark, setMark] = useState<CandidateMark>(null);

  useEffect(() => {
    setMark(loadMarks()[candidateId] ?? null);
  }, [candidateId]);

  const toggle = (next: Exclude<CandidateMark, null>) => {
    const value: CandidateMark = mark === next ? null : next;
    const marks = loadMarks();
    if (value === null) delete marks[candidateId];
    else marks[candidateId] = value;
    writeJson(MARKS_KEY, marks);
    setMark(value);
    onChange?.(value);
  };

  const btn = (active: boolean, danger = false): CSSProperties => ({
    flex: "none",
    minHeight: 44,
    padding: "0 14px",
    borderRadius: 999,
    border: `1px solid ${active ? (danger ? "var(--red)" : "var(--blue)") : "var(--line)"}`,
    background: active ? (danger ? "rgb(255 122 107 / 0.14)" : "var(--blue-soft)") : "var(--surface-2)",
    color: active ? (danger ? "var(--red)" : "var(--blue)") : "var(--ink)",
    fontSize: 13,
    fontWeight: 700,
    whiteSpace: "nowrap",
  });

  return (
    <div style={{ display: "flex", gap: 6 }} role="group" aria-label="저장 또는 제외">
      <button type="button" style={btn(mark === "saved")} onClick={() => toggle("saved")}>
        {mark === "saved" ? "저장됨" : "저장"}
      </button>
      <button
        type="button"
        style={btn(mark === "excluded", true)}
        onClick={() => toggle("excluded")}
      >
        {mark === "excluded" ? "제외됨" : "제외"}
      </button>
    </div>
  );
}

/** 카드용 저장 아이콘(44px). 제외는 상세 하단에서 한다. */
export function SaveIconButton({
  candidateId,
  candidateName,
  onChange,
}: {
  candidateId: string;
  candidateName?: string;
  onChange?: (mark: CandidateMark) => void;
}) {
  const [mark, setMark] = useState<CandidateMark>(null);
  useEffect(() => {
    setMark(loadMarks()[candidateId] ?? null);
  }, [candidateId]);
  const saved = mark === "saved";
  return (
    <button
      type="button"
      className={`save-icon${saved ? " on" : ""}`}
      aria-pressed={saved}
      aria-label={`${candidateName ?? "후보"} ${saved ? "저장 취소" : "저장"}`}
      onClick={() => {
        const value: CandidateMark = saved ? null : "saved";
        const marks = loadMarks();
        if (value === null) delete marks[candidateId];
        else marks[candidateId] = value;
        writeJson(MARKS_KEY, marks);
        setMark(value);
        onChange?.(value);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="save-icon-svg">
        <path d="M6 3.5h12V21l-6-4.2L6 21Z" />
      </svg>
    </button>
  );
}

/** 상세 제외 토글. variant="text"면 작은 텍스트 버튼(정보 축소 목업). */
export function ExcludeButton({
  candidateId,
  onChange,
  variant,
}: {
  candidateId: string;
  onChange?: (mark: CandidateMark) => void;
  variant?: "text";
}) {
  const [mark, setMark] = useState<CandidateMark>(null);
  useEffect(() => {
    setMark(loadMarks()[candidateId] ?? null);
  }, [candidateId]);
  const excluded = mark === "excluded";
  return (
    <button
      type="button"
      className={
        variant === "text"
          ? "exclude-text-btn"
          : `btn${excluded ? "" : " danger-outline"}`
      }
      aria-pressed={excluded}
      onClick={() => {
        const value: CandidateMark = excluded ? null : "excluded";
        const marks = loadMarks();
        if (value === null) delete marks[candidateId];
        else marks[candidateId] = value;
        writeJson(MARKS_KEY, marks);
        setMark(value);
        onChange?.(value);
      }}
    >
      {excluded ? "제외 해제" : "제외하기"}
    </button>
  );
}

/* ---------------- 단계 체크리스트 ---------------- */

export const JOURNEY_STAGES = [
  {
    id: "reviewing",
    label: "검토",
    items: [
      "실거래 괴리 확인",
      "필요현금·부족액 확인",
      "조건 위반 여부 확인 (역 도보·언덕 등)",
      "중개사 질문 준비",
    ],
  },
  {
    id: "visit-planned",
    label: "임장 예정",
    items: [
      "임장 시간 정하기 (저녁 귀가 시간대 권장)",
      "역에서 걸어가는 동선 확인",
      "현장 확인 목록 챙기기 (채광·소음·주차·결로)",
    ],
  },
  {
    id: "visit-done",
    label: "임장 완료",
    items: [
      "경사·도보 체감 기록",
      "채광·소음·주차 실태 확인",
      "누수·결로·수압 확인",
      "사진 기록 남기기",
    ],
  },
  {
    id: "contract-review",
    label: "계약 검토",
    items: [
      "등기부등본 확인",
      "임차인·인도 일정 확인",
      "대출 가능 여부·한도 확인",
      "계약금·잔금 일정 확인",
    ],
  },
] as const;

/** 종착 상태: 진행 단계와 별개로 계약완료·포기로 닫는다. */
export const JOURNEY_TERMINAL_STAGES = [
  { id: "contract-done", label: "계약 완료" },
  { id: "given-up", label: "포기" },
] as const;

export type JourneyStageId =
  | (typeof JOURNEY_STAGES)[number]["id"]
  | (typeof JOURNEY_TERMINAL_STAGES)[number]["id"];

/** 단계 탭(검토·임장·계약·포기)과 같은 이름 체계. 세부 단계는 뒤에 붙인다. */
export const JOURNEY_STAGE_LABELS: Record<JourneyStageId, string> = {
  reviewing: "검토",
  "visit-planned": "임장 예정",
  "visit-done": "임장 완료",
  "contract-review": "계약 검토",
  "contract-done": "계약 완료",
  "given-up": "포기",
};

export function isTerminalStage(stage: JourneyStageId): boolean {
  return stage === "contract-done" || stage === "given-up";
}

export interface JourneyState {
  stage: JourneyStageId;
  checked: Record<string, boolean>;
  /** 단계·종착 메모 (포기 사유, 계약 일정 등) */
  memo: string;
}

const journeyKey = (candidateId: string) => `home-guide:journey:${candidateId}`;

export function loadJourney(candidateId: string): JourneyState {
  const fallback: JourneyState = { stage: "reviewing", checked: {}, memo: "" };
  if (typeof window === "undefined") return fallback;
  const saved = readJson<Partial<JourneyState>>(journeyKey(candidateId), fallback);
  const stage =
    saved.stage && saved.stage in JOURNEY_STAGE_LABELS
      ? (saved.stage as JourneyStageId)
      : "reviewing";
  return {
    stage,
    checked: saved.checked ?? {},
    memo: typeof saved.memo === "string" ? saved.memo : "",
  };
}

export interface JourneyChecklistProps {
  candidateId: string;
  candidateName?: string;
  onChange?: (state: JourneyState) => void;
}

export function JourneyChecklist({ candidateId, candidateName, onChange }: JourneyChecklistProps) {
  const [state, setState] = useState<JourneyState>({ stage: "reviewing", checked: {}, memo: "" });

  useEffect(() => {
    setState(loadJourney(candidateId));
  }, [candidateId]);

  const update = (next: JourneyState) => {
    setState(next);
    writeJson(journeyKey(candidateId), next);
    onChange?.(next);
  };

  const terminal = isTerminalStage(state.stage);
  const stageIndex = JOURNEY_STAGES.findIndex((s) => s.id === state.stage);
  const current = JOURNEY_STAGES[stageIndex] ?? JOURNEY_STAGES[0];
  const doneCount = terminal
    ? 0
    : current.items.filter((item) => state.checked[`${current.id}:${item}`]).length;

  return (
    <section
      aria-label={candidateName ? `${candidateName} 진행 단계` : "진행 단계"}
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: 16,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span style={{ minHeight: 36, display: "inline-flex", alignItems: "center", borderRadius: 999, border: "1px solid var(--blue)", background: "var(--blue-soft)", color: "var(--blue)", fontSize: 14, fontWeight: 700, padding: "0 14px", whiteSpace: "nowrap" }}>
          {JOURNEY_STAGE_LABELS[state.stage]}
        </span>
        <span className="stat-label" style={{ flex: 1 }}>
          {terminal ? "종착 상태" : `${doneCount}/${current.items.length} 완료`}
        </span>
        {!terminal && stageIndex > 0 && (
          <button type="button" className="chip" style={{ minHeight: 36, fontSize: 13 }} onClick={() => update({ ...state, stage: JOURNEY_STAGES[stageIndex - 1].id })}>
            이전 단계
          </button>
        )}
        {!terminal && stageIndex < JOURNEY_STAGES.length - 1 && (
          <button type="button" className="chip" style={{ minHeight: 36, fontSize: 13 }} onClick={() => update({ ...state, stage: JOURNEY_STAGES[stageIndex + 1].id })}>
            다음 단계
          </button>
        )}
      </div>
      {!terminal && (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {current.items.map((item) => {
          const key = `${current.id}:${item}`;
          const checked = Boolean(state.checked[key]);
          return (
            <label
              key={key}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                minHeight: 48,
                padding: "6px 8px",
                borderRadius: 12,
                background: checked ? "var(--surface-2)" : "transparent",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) =>
                  update({ ...state, checked: { ...state.checked, [key]: e.target.checked } })
                }
                style={{ width: 22, height: 22, accentColor: "var(--blue)", flex: "none" }}
              />
              <span
                style={{
                  fontSize: 15,
                  lineHeight: 1.45,
                  wordBreak: "keep-all",
                  color: checked ? "var(--muted)" : "var(--ink)",
                  textDecoration: checked ? "line-through" : "none",
                }}
              >
                {item}
              </span>
            </label>
          );
        })}
      </div>
      )}
      <label className="find-field" style={{ marginTop: 12 }}>
        <span>{terminal ? "종착 메모" : "메모"}</span>
        <span className="field-input">
          <input
            type="text"
            value={state.memo}
            aria-label="진행 메모"
            placeholder={
              state.stage === "given-up"
                ? "포기 사유"
                : state.stage === "contract-done"
                  ? "잔금·입주 일정"
                  : "확인한 내용"
            }
            onChange={(e) => update({ ...state, memo: e.target.value })}
          />
        </span>
      </label>
      <div className="chip-row" style={{ marginTop: 10 }}>
        {terminal ? (
          <button
            type="button"
            className="chip"
            onClick={() => update({ ...state, stage: "reviewing" })}
          >
            검토로 되돌리기
          </button>
        ) : (
          JOURNEY_TERMINAL_STAGES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="chip"
              onClick={() => update({ ...state, stage: t.id })}
            >
              {t.label}로 닫기
            </button>
          ))
        )}
      </div>
    </section>
  );
}

/* ---------------- 판단 리포트 ---------------- */

export function buildJudgmentReport(
  candidates: Candidate[],
  conditions: Conditions = DEFAULT_CONDITIONS,
): string {
  const isExample = conditions === DEFAULT_CONDITIONS;
  const sorted = [...candidates].sort((a, b) => (a.lastTradeMan > 0 ? a.gapPct : 999) - (b.lastTradeMan > 0 ? b.gapPct : 999));
  // 헤더 2줄: 출처·순서 / 금액 기준. 숫자는 후보마다 한 번씩만.
  const lines: string[] = [
    "[후보 판단 리포트] 실거래 2026-12-13~14 확인(국토교통부 신고자료 재게시 교차) · 괴리 작은 순",
    isExample
      ? `예시 프로필(현금 ${formatMan(conditions.cashMan)}·소득 ${formatMan(conditions.incomeMan)}) · LTV ${Math.round(ltvFor(conditions) * 100)}%·DSR 상한 · 필요현금에 세금·중개 추정 포함(등기·채권 제외)`
      : `입력 조건 기준 · LTV ${Math.round(ltvFor(conditions) * 100)}%·DSR 상한 · 필요현금에 세금·중개 추정 포함(등기·채권 제외)`,
    "",
  ];
  sorted.forEach((c, i) => {
    const ev = evaluateCandidate(c.priceMan, conditions, {
      exclusiveAreaSqm: c.areaSqm,
    });
    lines.push(
      `${i + 1}. ${c.name} — ${formatMan(c.priceMan)}${c.areaSqm > 0 ? ` · 전용 ${c.areaSqm}㎡` : ""}${c.floor ? ` · ${c.floor}` : ""}${c.orientation ? ` · ${c.orientation}` : ""}`,
      `   결론: ${c.detail.verdict}`,
      `   가격: ${c.lastTradeMan > 0 ? `실거래 ${formatMan(c.lastTradeMan)}(${c.lastTradeDate}) 대비 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "실거래 미입력"}${c.gapNote ? ` (${c.gapNote})` : ""} · 필요현금 ${formatMan(ev.requiredCashMan)} · 부족 ${formatMan(ev.shortfallMan)} · 대출 ${formatMan(ev.loanMan)}`,
      `   집: ${c.stationWalkMin > 0 ? `${c.stationName ?? "역"} 도보 ${c.stationWalkMin}분` : "역 도보 미입력"}${c.builtYear > 0 ? ` · ${c.builtYear}년` : ""}${c.households ? ` · ${c.households}세대` : ""} · 강점 ${c.strength} / 약점 ${c.weakness}`,
      `   리스크: ${c.detail.risk}`,
      `   다음: ${c.detail.nextAction}`,
      `   ${candidateSourceLine(c)}${isCandidateExpired(c) ? " — 만료, 재확인 전 판단 보류" : ""}`,
      "",
    );
  });
  lines.push("현장 확인 전 판단 — 층간소음·수압·결로·주차는 임장에서 확인.");
  return lines.join("\n");
}

export interface JudgmentReportProps {
  candidates: Candidate[];
  conditions?: Conditions;
}

export function JudgmentReport({ candidates, conditions }: JudgmentReportProps) {
  const [copied, setCopied] = useState<"idle" | "done" | "fail">("idle");
  return (
    <button
      type="button"
      className="btn primary"
      style={{ flex: "none", minHeight: 44, padding: "0 18px", fontSize: 14 }}
      disabled={candidates.length === 0}
      onClick={async () => {
        const text = buildJudgmentReport(candidates, conditions ?? DEFAULT_CONDITIONS);
        setCopied((await copyText(text)) ? "done" : "fail");
      }}
    >
      {copied === "done"
        ? "복사됨"
        : copied === "fail"
          ? "복사 실패 — 다시 시도"
          : `리포트 복사 (${candidates.length}곳)`}
    </button>
  );
}
