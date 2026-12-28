// 후보 카드: 목록과 지도 하단 미니 카드가 같은 모양을 쓴다.
// 카드에는 이름·가격·면적·역·부족만 둔다(정보 축소 목업). 연식·괴리·
// 필요현금·장단점은 상세 시트에서 본다.
// 메타는 나열식이 아니라 스펙 행(가격/전용/역, 목업 B안)으로 보여준다.
// 배지는 최대 2개(부족액/살 수 있음 + 만료 임박). 출처·조건 근거는 상세에서 본다.
// 대시보드 스타일 시도(2026-12-20): 왼쪽 상태 레일, 가격÷상한 막대,
// 유형 점+텍스트 칩. 전부 표시 전용 — 판정·계산은 그대로다.
import { formatMan, type AffordabilityVerdict } from "./calc";
import type { PrefsMatchItem } from "./find";
import { isCandidateExpired, isExampleCandidateId, type Candidate } from "./data";
import { classifyHousingType, housingTypeChipText } from "./housingType";
import { SaveIconButton } from "./compare";
import { SpecRows } from "./specRows";
import { pyeongText } from "./specMeta";

export interface CandidateCardProps {
  candidate: Candidate;
  requiredCashMan: number;
  shortfallMan: number;
  verdict: AffordabilityVerdict;
  /** 표시 전용: 가격 막대의 기준(살 수 있는 상한). 없으면 막대를 그리지 않는다. */
  ceilingMan?: number;
  matchFailures?: PrefsMatchItem[];
  onOpen: () => void;
  saved: boolean;
  onToggleSaved: () => void;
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

/**
 * 가격÷상한 막대(표시 전용). 필요현금 역산이 아니라 호가와 상한의 비율만
 * 보여준다. 상한을 넘으면 초과분만 황동으로 칠하고 상한 위치에 틱을 둔다.
 * 색만으로 전달하지 않게 기준 라벨과 aria-label을 함께 둔다.
 */
export function PriceBar(p: { priceMan: number; ceilingMan: number }) {
  if (!(p.ceilingMan > 0) || !(p.priceMan > 0)) return null;
  const pct = Math.round((p.priceMan / p.ceilingMan) * 100);
  const scale = Math.max(p.priceMan, p.ceilingMan);
  const basePct = (Math.min(p.priceMan, p.ceilingMan) / scale) * 100;
  const overPct = (Math.max(0, p.priceMan - p.ceilingMan) / scale) * 100;
  const tickPct = (p.ceilingMan / scale) * 100;
  return (
    <span
      className="price-bar"
      role="img"
      aria-label={`가격 ${formatMan(p.priceMan)}, 살 수 있는 상한 ${formatMan(p.ceilingMan)}의 ${pct}%`}
    >
      <span className="price-bar-track" aria-hidden="true">
        <span className="price-bar-fill" style={{ width: `${basePct}%` }} />
        {overPct > 0 && (
          <span
            className="price-bar-over"
            style={{ left: `${basePct}%`, width: `${overPct}%` }}
          />
        )}
        <span className="price-bar-tick" style={{ left: `${tickPct}%` }} />
      </span>
      <span className="price-bar-labels" aria-hidden="true">
        <span>
          {pct > 150
            ? `상한보다 ${formatMan(p.priceMan - p.ceilingMan)} 비쌈`
            : `상한의 ${pct}%`}
        </span>
        <span>상한 {formatMan(p.ceilingMan)}</span>
      </span>
    </span>
  );
}

export function CandidateCard(p: CandidateCardProps) {
  const c = p.candidate;
  const expired = isCandidateExpired(c);
  const soon = expiringSoon(c);
  const housingCls = classifyHousingType(c.name, c.areaSqm);
  // 레일 색: 살 수 있음 세이지 / 경계 황동 / 부족 토프 / 만료·임박만 코랄.
  const rail = expired || soon
    ? "rail-coral"
    : p.verdict === "affordable"
      ? "rail-ok"
      : p.verdict === "borderline"
        ? "rail-borderline"
        : "rail-short";
  return (
    <article className={`card cand-card ${rail}`} id={`candidate-${c.id}`}>
      <div className="cand-grid">
        <button
          type="button"
          className="cand-main"
          onClick={p.onOpen}
          aria-label={`${c.name} 상세 보기`}
        >
          <span className="cand-name">{c.name}</span>
          <span className="cand-type-row">
            <span
              className={`type-dot type-${housingCls.type}`}
              aria-hidden="true"
            />
            <span className="spec-type-chip">
              {housingTypeChipText(housingCls)}
            </span>
            {isExampleCandidateId(c.id) && (
              <span className="example-tag">예시 후보</span>
            )}
          </span>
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
                  : `현금 부족 ${formatMan(p.shortfallMan)}`}
          </span>
          {soon && <span className="verdict expired-badge">만료 임박</span>}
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
        {p.ceilingMan !== undefined && (
          <PriceBar priceMan={c.priceMan} ceilingMan={p.ceilingMan} />
        )}
        {p.shortfallMan > 0 && p.verdict !== "affordable" && (
          <span className="cand-shortfall-basis">
            부족액 = 필요현금 {formatMan(p.requiredCashMan)} − 보유 현금
          </span>
        )}
        {p.matchFailures && p.matchFailures.length > 0 && (
          <span className="cand-outside">조건 밖: {p.matchFailures.map((f) => f.text).join("·")}</span>
        )}
      </button>
      <SaveIconButton candidateName={c.name} saved={p.saved} onToggle={p.onToggleSaved} />
      </div>
      {p.variantSelector}
    </article>
  );
}
