// 비교표 + 저장/제외 + 단계 체크리스트 + 판단 리포트 복사.
// 금액은 예시 프로필 기준이며 개인 재무값이 아니다. 판단 리포트에도
// 개인 정보를 넣지 않는다.

import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Candidate } from "./data";
import {
  DEFAULT_CONDITIONS,
  evaluateCandidate,
  formatMan,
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
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 저장 실패(사생활 모드 등)는 조용히 무시 — 화면 상태는 유지된다.
  }
}

/* ---------------- 비교표 ---------------- */

interface Row {
  label: string;
  cell: (c: Candidate) => ReactNode;
  /** 이 행에서 가장 좋은 후보 id (강조 표시용) */
  bestId?: string;
}

const GROUP_LABEL_STYLE: CSSProperties = {
  fontSize: 12,
  fontWeight: 800,
  color: "var(--blue)",
  letterSpacing: "0.04em",
  padding: "16px 12px 8px 0",
  borderBottom: "1px solid var(--line)",
};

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
  const evOf = (c: Candidate) => evaluateCandidate(c.priceMan, cond);
  const minBy = (fn: (c: Candidate) => number) =>
    candidates.reduce((a, b) => (fn(b) < fn(a) ? b : a)).id;
  const minByKnown = (fn: (c: Candidate) => number, known: (c: Candidate) => boolean) => {
    const list = candidates.filter(known);
    return list.length ? list.reduce((a, b) => (fn(b) < fn(a) ? b : a)).id : undefined;
  };

  const groups: { name: string; rows: Row[] }[] = [
    {
      name: "돈",
      rows: [
        {
          label: "호가",
          bestId: minBy((c) => c.priceMan),
          cell: (c) => <strong style={{ fontSize: 17 }}>{formatMan(c.priceMan)}</strong>,
        },
        {
          label: "실거래 괴리",
          bestId: minByKnown((c) => c.gapPct, (c) => c.lastTradeMan > 0),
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
        {
          label: "필요현금",
          bestId: minBy((c) => evOf(c).requiredCashMan),
          cell: (c) => formatMan(evOf(c).requiredCashMan),
        },
        {
          label: "부족액",
          bestId: minBy((c) => evOf(c).shortfallMan),
          cell: (c) => (
            <span style={{ color: "var(--warn)", fontWeight: 700 }}>
              {formatMan(evOf(c).shortfallMan)}
            </span>
          ),
        },
        { label: "대출", cell: (c) => formatMan(evOf(c).loanMan) },
      ],
    },
    {
      name: "집",
      rows: [
        { label: "전용면적", cell: (c) => (c.areaSqm > 0 ? `${c.areaSqm}㎡${c.rooms ? ` · 방${c.rooms}` : ""}` : "미입력") },
        {
          label: "역 도보",
          bestId: minByKnown((c) => c.stationWalkMin, (c) => c.stationWalkMin > 0),
          cell: (c) => (c.stationWalkMin > 0 ? `${c.stationName ? `${c.stationName} ` : ""}${c.stationWalkMin}분` : "미입력"),
        },
        { label: "층 · 향", cell: (c) => `${c.floor} · ${c.orientation}` },
        {
          label: "준공 · 세대",
          cell: (c) => (c.builtYear > 0 ? `${c.builtYear}년${c.households ? ` · ${c.households}세대` : ""}` : "미입력"),
        },
        { label: "강점", cell: (c) => c.strength },
        { label: "약점", cell: (c) => c.weakness },
      ],
    },
    {
      name: "계약",
      rows: [
        { label: "주소", cell: (c) => c.address },
        { label: "결론", cell: (c) => c.detail.verdict },
        { label: "리스크", cell: (c) => c.detail.risk },
        { label: "다음 행동", cell: (c) => c.detail.nextAction },
        {
          label: "출처",
          cell: (c) => (
            <span style={{ color: "var(--muted)", fontSize: 13 }}>
              {c.source} {c.sourceId}
              {c.coordApprox ? " · 좌표 근사" : ""}
            </span>
          ),
        },
      ],
    },
  ];

  return (
    <section aria-label="후보 비교표">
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
              <th style={{ ...FIRST_COL, fontSize: 12 }}>후보 {candidates.length}곳</th>
              {candidates.map((c) => (
                <th
                  key={c.id}
                  style={{
                    ...CELL,
                    fontSize: 15,
                    fontWeight: 800,
                    letterSpacing: "-0.01em",
                  }}
                >
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.name}>
                <tr>
                  <th style={{ ...FIRST_COL, ...GROUP_LABEL_STYLE }}>{g.name}</th>
                  {candidates.map((c) => (
                    <td key={c.id} style={{ ...CELL, ...GROUP_LABEL_STYLE }} />
                  ))}
                </tr>
                {g.rows.map((row) => (
                  <tr key={`${g.name}-${row.label}`}>
                    <th style={FIRST_COL}>{row.label}</th>
                    {candidates.map((c) => (
                      <td
                        key={c.id}
                        style={
                          row.bestId === c.id
                            ? { ...CELL, background: "var(--ok-soft)" }
                            : CELL
                        }
                      >
                        {row.cell(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="section-note" style={{ marginTop: 10 }}>
        초록 칸은 그 행에서 가장 나은 후보. 필요현금·부족액·대출은{" "}
        {isExample
          ? `예시 프로필 기준 (현금 ${formatMan(cond.cashMan)} · 소득 ${formatMan(cond.incomeMan)} 예시값, LTV 70%·DSR 상한, 세금·수수료 제외)`
          : "내 조건 입력값 기준 (LTV 70%·DSR 상한, 세금·수수료 제외)"}
        . 실거래 확인일 2026-12-13~14.
      </p>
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
  /** 카드·상세 헤더용 작은 칩 버튼 */
  compact?: boolean;
}

export function SaveExcludeButtons({ candidateId, onChange, compact }: SaveExcludeButtonsProps) {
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
    flex: compact ? "none" : 1,
    minHeight: 44,
    padding: compact ? "0 14px" : undefined,
    borderRadius: 999,
    border: `1px solid ${active ? (danger ? "var(--red)" : "var(--blue)") : "var(--line)"}`,
    background: active ? (danger ? "rgb(255 122 107 / 0.14)" : "var(--blue-soft)") : "var(--surface-2)",
    color: active ? (danger ? "var(--red)" : "var(--blue)") : "var(--ink)",
    fontSize: compact ? 13 : 15,
    fontWeight: 700,
    whiteSpace: "nowrap",
  });

  return (
    <div style={{ display: "flex", gap: compact ? 6 : 10 }} role="group" aria-label="저장 또는 제외">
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

/* ---------------- 단계 체크리스트 ---------------- */

export const JOURNEY_STAGES = [
  {
    id: "reviewing",
    label: "검토중",
    items: [
      "실거래 괴리 확인",
      "필요현금·부족액 확인",
      "조건 위반 여부 확인 (역 도보·언덕 등)",
      "중개사 질문 준비",
    ],
  },
  {
    id: "visit-planned",
    label: "임장예정",
    items: [
      "임장 시간 정하기 (저녁 귀가 시간대 권장)",
      "역에서 걸어가는 동선 확인",
      "현장 확인 목록 챙기기 (채광·소음·주차·결로)",
    ],
  },
  {
    id: "visit-done",
    label: "임장완료",
    items: [
      "경사·도보 체감 기록",
      "채광·소음·주차 실태 확인",
      "누수·결로·수압 확인",
      "사진 기록 남기기",
    ],
  },
  {
    id: "contract-review",
    label: "계약검토",
    items: [
      "등기부등본 확인",
      "임차인·인도 일정 확인",
      "대출 가능 여부·한도 확인",
      "계약금·잔금 일정 확인",
    ],
  },
] as const;

export type JourneyStageId = (typeof JOURNEY_STAGES)[number]["id"];

export interface JourneyState {
  stage: JourneyStageId;
  checked: Record<string, boolean>;
}

const journeyKey = (candidateId: string) => `home-guide:journey:${candidateId}`;

export function loadJourney(candidateId: string): JourneyState {
  const fallback: JourneyState = { stage: "reviewing", checked: {} };
  if (typeof window === "undefined") return fallback;
  const saved = readJson<Partial<JourneyState>>(journeyKey(candidateId), fallback);
  const stage = JOURNEY_STAGES.some((s) => s.id === saved.stage)
    ? (saved.stage as JourneyStageId)
    : "reviewing";
  return { stage, checked: saved.checked ?? {} };
}

export interface JourneyChecklistProps {
  candidateId: string;
  candidateName?: string;
  onChange?: (state: JourneyState) => void;
}

export function JourneyChecklist({ candidateId, candidateName, onChange }: JourneyChecklistProps) {
  const [state, setState] = useState<JourneyState>({ stage: "reviewing", checked: {} });

  useEffect(() => {
    setState(loadJourney(candidateId));
  }, [candidateId]);

  const update = (next: JourneyState) => {
    setState(next);
    writeJson(journeyKey(candidateId), next);
    onChange?.(next);
  };

  const stageIndex = JOURNEY_STAGES.findIndex((s) => s.id === state.stage);
  const current = JOURNEY_STAGES[stageIndex] ?? JOURNEY_STAGES[0];
  const doneCount = current.items.filter((item) => state.checked[`${current.id}:${item}`]).length;

  return (
    <section
      aria-label={candidateName ? `${candidateName} 진행 단계` : "진행 단계"}
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: 20,
      }}
    >
      <div style={{ display: "flex", gap: 6, marginBottom: 16 }} role="tablist" aria-label="단계">
        {JOURNEY_STAGES.map((s, i) => {
          const active = s.id === state.stage;
          const passed = i < stageIndex;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => update({ ...state, stage: s.id })}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 999,
                border: `1px solid ${active ? "var(--blue)" : "var(--line)"}`,
                background: active ? "var(--blue-soft)" : "var(--surface-2)",
                color: active ? "var(--blue)" : passed ? "var(--ok)" : "var(--muted)",
                fontSize: 13,
                fontWeight: 700,
                padding: "0 4px",
              }}
            >
              {passed ? "✓ " : ""}
              {s.label}
            </button>
          );
        })}
      </div>

      <p className="stat-label" style={{ marginBottom: 10 }}>
        {current.label} 체크리스트 · {doneCount}/{current.items.length} 완료 (이 기기에 저장됨)
      </p>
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

      {doneCount === current.items.length && stageIndex < JOURNEY_STAGES.length - 1 && (
        <button
          type="button"
          className="btn primary"
          style={{ width: "100%", marginTop: 14 }}
          onClick={() => update({ ...state, stage: JOURNEY_STAGES[stageIndex + 1].id })}
        >
          다음 단계로: {JOURNEY_STAGES[stageIndex + 1].label}
        </button>
      )}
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
  const lines: string[] = [
    "[후보 판단 리포트]",
    "실거래 확인일 2026-12-13~14 · 국토교통부 신고자료 재게시 페이지 교차 확인",
    isExample
      ? `금액은 예시 프로필 기준 (현금 ${formatMan(conditions.cashMan)} · 소득 ${formatMan(conditions.incomeMan)} 예시값, LTV 70%·DSR 상한, 세금·수수료 제외)`
      : "금액은 입력한 조건 기준 (LTV 70%·DSR 상한, 세금·수수료 제외)",
    "순서는 실거래 괴리가 작은 순",
    "",
  ];
  sorted.forEach((c, i) => {
    const ev = evaluateCandidate(c.priceMan, conditions);
    lines.push(
      `${i + 1}. ${c.name} — 호가 ${formatMan(c.priceMan)}${c.areaSqm > 0 ? ` · 전용 ${c.areaSqm}㎡` : ""}${c.floor ? ` · ${c.floor}` : ""}${c.orientation ? ` · ${c.orientation}` : ""}`,
      `   결론: ${c.detail.verdict}`,
      `   가격: ${c.lastTradeMan > 0 ? `최근 실거래 ${formatMan(c.lastTradeMan)} (${c.lastTradeDate}) 대비 괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "실거래 미입력"}${c.gapNote ? ` (${c.gapNote})` : ""}`,
      `   돈: 필요현금 ${formatMan(ev.requiredCashMan)} · 부족액 ${formatMan(ev.shortfallMan)} · 대출 ${formatMan(ev.loanMan)}`,
      `   집: ${c.stationWalkMin > 0 ? `${c.stationName ?? "역"} 도보 ${c.stationWalkMin}분` : "역 도보 미입력"}${c.builtYear > 0 ? ` · ${c.builtYear}년` : ""}${c.households ? ` · ${c.households}세대` : ""} · 강점 ${c.strength} / 약점 ${c.weakness}`,
      `   리스크: ${c.detail.risk}`,
      `   다음 행동: ${c.detail.nextAction}`,
      `   출처: ${c.source} ${c.sourceId}`,
      "",
    );
  });
  lines.push("현장 확인 전 판단임. 층간소음·수압·결로·주차 실태는 임장에서 확인 필요.");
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
      style={{ width: "100%" }}
      disabled={candidates.length === 0}
      onClick={async () => {
        const text = buildJudgmentReport(candidates, conditions ?? DEFAULT_CONDITIONS);
        setCopied((await copyText(text)) ? "done" : "fail");
      }}
    >
      {copied === "done"
        ? "판단 리포트 복사됨"
        : copied === "fail"
          ? "복사 실패 — 다시 시도"
          : `판단 리포트 복사 (후보 ${candidates.length}곳)`}
    </button>
  );
}
