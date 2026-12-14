// 같은 단지의 면적형 변형을 카드 하나로 묶는 순수 헬퍼.
// 단지명 정규화는 공백·구분자·"아파트" 접미사 차이를 흡수하되, 다른 단지를
// 섞지 않도록 구·동이 주어지면 함께 키에 넣는다.

export function normalizeComplexName(name: string): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/[\s·\-_()（）]/g, "")
    .replace(/아파트$/, "");
}

export interface ComplexGroup<T> {
  key: string;
  name: string;
  variants: T[];
}

export function complexGroupKey(
  name: string,
  district = "",
  dong = "",
): string {
  return [district.trim(), dong.trim(), normalizeComplexName(name)].join("|");
}

/**
 * 입력 순서를 유지하며 같은 단지끼리 묶는다. 변형은 전용면적 오름차순으로
 * 정렬해 카드 안 면적형 선택 칩 순서가 안정적이게 한다.
 */
export function groupByComplex<T>(
  items: T[],
  pick: {
    name: (item: T) => string;
    district?: (item: T) => string;
    dong?: (item: T) => string;
    areaSqm?: (item: T) => number;
  },
): ComplexGroup<T>[] {
  const groups = new Map<string, ComplexGroup<T>>();
  for (const item of items) {
    const name = pick.name(item);
    const key = complexGroupKey(
      name,
      pick.district?.(item) ?? "",
      pick.dong?.(item) ?? "",
    );
    const group = groups.get(key) ?? { key, name, variants: [] };
    group.variants.push(item);
    groups.set(key, group);
  }
  const area = pick.areaSqm ?? (() => 0);
  for (const group of groups.values()) {
    group.variants.sort((a, b) => area(a) - area(b));
  }
  return [...groups.values()];
}
