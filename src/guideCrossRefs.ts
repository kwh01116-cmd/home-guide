// 가이드 카드 상호참조 (정보 연결층 ②, 브리프 3.3의 5건).
// 본문 문장으로 가리키던 대상을 누를 수 있는 칩으로 만든다.
// 칩 종류는 '왜?'·'해결'·'이어서'만 쓴다(브리프 2.2).
// 분기는 이 코드 값으로만 하고, 본문 문구를 읽어 링크를 만들지 않는다.

export type GuideCrossRef =
  | { kind: "card"; from: string; to: string }
  /** 내 정보 자격 정보 시트. 시트 주소는 ④에서 생기므로 지금은 내 정보 탭으로 이동한다. */
  | { kind: "me-qual"; from: string; label: string }
  /** 전세·월세 경로의 월세 계산 패널. 패널이 없는 보기에서도 맞는 링크다. */
  | { kind: "wolse-panel"; from: string; label: string };

export const GUIDE_CROSS_REFS: GuideCrossRef[] = [
  { kind: "card", from: "price-cash", to: "total-cash" },
  { kind: "card", from: "four-eok", to: "villa-loan" },
  // TODO(④ 입력칸 주소): 내 정보 자격 정보 시트 주소(#/me/qual/…)가 생기면
  // 이 링크를 그 주소로 교체한다. 지금은 내 정보 탭으로만 이동한다.
  { kind: "me-qual", from: "jeonse-alt", label: "내 정보 자격 정보에서 개인별 판정" },
  { kind: "wolse-panel", from: "wolse-compare", label: "월세 계산 패널에서 자금비용률 바꿔 비교" },
  { kind: "wolse-panel", from: "wolse-support", label: "월세 계산 패널에서 간이 판정" },
];

export function crossRefsFor(cardId: string): GuideCrossRef[] {
  return GUIDE_CROSS_REFS.filter((ref) => ref.from === cardId);
}

/** 칩 앞머리말. 카드·패널은 '이어서', 입력으로 푸는 것은 '해결'. */
export function crossRefChipKind(ref: GuideCrossRef): "이어서" | "해결" {
  return ref.kind === "me-qual" ? "해결" : "이어서";
}
