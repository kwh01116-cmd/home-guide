// 후보 카드: 목록과 지도 하단 미니 카드가 같은 모양을 쓴다.
// 배지는 최대 2개(부족액/살 수 있음 + 만료 임박). 출처·조건 근거는 상세에서 본다.
import { formatMan, type AffordabilityVerdict } from "./calc";
import { isCandidateExpired, type Candidate } from "./data";
import { classifyHousingType, HOUSING_TYPE_LABELS } from "./housingType";
import { SaveIconButton } from "./compare";

export interface CandidateCardProps {
  candidate: Candidate;
  requiredCashMan: number;
  shortfallMan: number;
  verdict: AffordabilityVerdict;
  matchFailures?: string[];
  onOpen: () => void;
  onMarkChange?: () => void;
  variantSelector?: React.ReactNode;
}

/** 만료일이 7일 안에 다가왔는가 (이미 지난 만료와 구분). */
function expiringSoon(c: Candidate): boolean {
  if (!c.expiresAt || isCandidateExpired(c)) return false;
  const days =
    (Date.parse(`${c.expiresAt}T00:00:00Z`) -
      Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) /
    86_400_000;
  return days >= 0 && days <= 7;
}

export function CandidateCard(p: CandidateCardProps) {
  const c = p.candidate;
  const expired = isCandidateExpired(c);
  const soon = expiringSoon(c);
  const typeLabel = HOUSING_TYPE_LABELS[classifyHousingType(c.name, c.areaSqm).type];
  // 항목 단위로 끊기지 않게: 구분자(·)가 줄 끝/줄 머리에 홀로 남거나
  // "역 도보 / 10분"처럼 숫자·단위가 갈라지지 않는다.
  const metaParts = [
    formatMan(c.priceMan),
    c.areaSqm > 0 ? `${c.areaSqm}㎡` : "면적 미입력",
    c.builtYear > 0 ? `${c.builtYear}년` : null,
    c.stationWalkMin > 0
      ? `${c.stationName ?? "역"} 도보 ${c.stationWalkMin}분`
      : "역 도보 미입력",
    typeLabel,
  ].filter(Boolean) as string[];
  return (
    <article className="card cand-card" id={`candidate-${c.id}`}>
      <div className="cand-top">
        <button
          type="button"
          className="cand-main"
          onClick={p.onOpen}
          aria-label={`${c.name} 상세 보기`}
        >
          <span className="cand-name">{c.name}</span>
          <span className="cand-meta">
            {metaParts.map((part, i) => (
              <span key={i}>
                {i > 0 ? " " : ""}
                <span className="nowrap">
                  {i > 0 ? "· " : ""}
                  {part}
                </span>
              </span>
            ))}
          </span>
          <span className="cand-line">
            <span className="nowrap">
              {c.lastTradeMan > 0
                ? `실거래보다 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%`
                : "실거래 미입력"}
            </span>{" "}
            <span className="nowrap">· 필요현금 {formatMan(p.requiredCashMan)}</span>
          </span>
          <span className="cand-pros">
            <span className="cand-plus" aria-hidden="true">＋</span> {c.strength}
            {"  "}
            <span className="cand-minus" aria-hidden="true">－</span> {c.weakness}
          </span>
          {p.matchFailures && p.matchFailures.length > 0 && (
            <span className="cand-outside">조건 밖: {p.matchFailures.join("·")}</span>
          )}
        </button>
        <div className="cand-side">
          <span
            className={
              expired
                ? "verdict expired-badge"
                : p.verdict === "affordable"
                  ? "verdict ok"
                  : "verdict"
            }
          >
            {expired
              ? "매물 만료"
              : p.verdict === "affordable"
                ? "살 수 있음"
                : p.verdict === "borderline"
                  ? "경계 · 확인 필요"
                  : `부족 ${formatMan(p.shortfallMan)}`}
          </span>
          {soon && <span className="verdict">만료 임박</span>}
          <SaveIconButton candidateId={c.id} candidateName={c.name} onChange={p.onMarkChange} />
        </div>
      </div>
      {p.variantSelector}
    </article>
  );
}
