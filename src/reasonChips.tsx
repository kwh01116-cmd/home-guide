// 판정 사유 칩 (브리프 4.6): '왜?'는 대표 카드 시트, '해결'은 입력칸 주소.
// 어느 카드·입력칸인지는 ontology/reasons.ts의 REASON_LINKS가 정하고,
// 입력칸 주소 해소는 App의 goToInput(inputTarget 표)이 한다.
// 카드를 열면 지금 화면(후보 상세 등)은 시트 뒤로가기 스택에 남아
// '← 상세로'와 ✕ 모두 그 화면으로 돌아간다. 상세에서 연 카드는
// 상세 시트를 카드 아래 비활성으로 살려 둬 접힘·스크롤이 유지된다.
import { reasonChips, type Reason } from "./ontology/reasons";
import type { BottleneckWhyCard } from "./waterfall";
import { useOpenCard } from "./ui";
import type { CardRoutePath } from "./route";

/** 사유 한 줄 뒤에 붙는 '왜?'·'해결' 칩. 둘 다 없으면 아무것도 안 그린다. */
export function ReasonChips({
  reason,
  backLabel,
  onSolveInput,
}: {
  reason: Reason;
  /** 카드 시트 뒤로가기 문구(예: "상세로") */
  backLabel: string;
  /** '해결' 칩: input ID를 받아 입력칸 주소로 이동한다. */
  onSolveInput?: (inputId: string) => void;
}) {
  const openCard = useOpenCard();
  const { whyCardId, solveInputId } = reasonChips(reason.code);
  if (!whyCardId && !(solveInputId && onSolveInput)) return null;
  return (
    <span className="reason-chips">
      {whyCardId && (
        <button
          type="button"
          className="reason-chip"
          aria-label="왜 그런지 설명 카드 열기"
          onClick={() => openCard(whyCardId, { path: "all", backLabel })}
        >
          왜?
        </button>
      )}
      {solveInputId && onSolveInput && (
        <button
          type="button"
          className="reason-chip"
          aria-label="해결 입력칸으로 가기"
          onClick={() => onSolveInput(solveInputId)}
        >
          해결
        </button>
      )}
    </span>
  );
}

/** 대출 도식 병목 줄의 '왜?' 칩들. 카드가 여럿이면 이름으로 가른다. */
export function WhyCardChips({
  cards,
  backLabel,
  path = "all",
}: {
  cards: BottleneckWhyCard[];
  backLabel: string;
  /** 카드 주소의 경로 자리. 경로 맥락이 없으면 all이다. */
  path?: CardRoutePath;
}) {
  const openCard = useOpenCard();
  if (cards.length === 0) return null;
  return (
    <span className="reason-chips">
      {cards.map((card) => (
        <button
          key={card.cardId}
          type="button"
          className="reason-chip"
          aria-label={`왜 그런지 ${card.label} 설명 카드 열기`}
          onClick={() => openCard(card.cardId, { path, backLabel })}
        >
          왜? · {card.label}
        </button>
      ))}
    </span>
  );
}
