// 후보 카드: 목록과 지도 하단 미니 카드가 같은 모양을 쓴다.
// 카드에는 이름·가격·면적·역·부족만 둔다(정보 축소 목업). 연식·유형·괴리·
// 필요현금·장단점은 상세 시트에서 본다.
// 메타는 나열식이 아니라 스펙 행(가격/전용/역, 목업 B안)으로 보여준다.
// 배지는 최대 2개(부족액/살 수 있음 + 만료 임박). 출처·조건 근거는 상세에서 본다.
import { formatMan, type AffordabilityVerdict } from "./calc";
import type { PrefsMatchItem } from "./find";
import { isCandidateExpired, isExampleCandidateId, type Candidate } from "./data";
import { SaveIconButton } from "./compare";
import { SpecRows } from "./specRows";
import { pyeongText } from "./specMeta";

export interface CandidateCardProps {
  candidate: Candidate;
  requiredCashMan: number;
  shortfallMan: number;
  verdict: AffordabilityVerdict;
  matchFailures?: PrefsMatchItem[];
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
  return (
    <article className="card cand-card" id={`candidate-${c.id}`}>
      <div className="cand-grid">
        <button
          type="button"
          className="cand-main"
          onClick={p.onOpen}
          aria-label={`${c.name} 상세 보기`}
        >
          <span className="cand-name">{c.name}</span>
          {isExampleCandidateId(c.id) && (
            <span className="example-tag">예시 후보</span>
          )}
        </button>
        <div className="cand-badges">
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
        </div>
      <button
        type="button"
        className="cand-main cand-meta"
        onClick={p.onOpen}
        aria-label={`${c.name} 상세 보기`}
      >
        <SpecRows
          rows={[
            { label: "가격", value: formatMan(c.priceMan) },
            {
              label: "전용",
              value:
                c.areaSqm > 0 ? (
                  `${c.areaSqm}㎡`
                ) : (
                  <span className="spec-missing">미입력</span>
                ),
              sub: pyeongText(c.areaSqm) ?? undefined,
            },
            {
              label: "역",
              value:
                c.stationWalkMin > 0 ? (
                  c.stationName ? `${c.stationName} 도보 ${c.stationWalkMin}분` : `도보 ${c.stationWalkMin}분`
                ) : (
                  <span className="spec-missing">도보 미입력</span>
                ),
            },
          ]}
        />
        {p.matchFailures && p.matchFailures.length > 0 && (
          <span className="cand-outside">조건 밖: {p.matchFailures.map((f) => f.text).join("·")}</span>
        )}
      </button>
      <SaveIconButton candidateId={c.id} candidateName={c.name} onChange={p.onMarkChange} />
      </div>
      {p.variantSelector}
    </article>
  );
}
