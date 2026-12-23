// 소식 숏텐츠 순환 풀 선정 (2026-12-23, 목업 확정안).
// 핵심 → 주요 → 참고 순으로, 등급 안에서는 최신 발표부터 채워 최대 6건.
// 핵심·주요가 모자란 날은 참고 최신으로 채우고, 핵심·주요만으로 6건이
// 차면 참고는 넣지 않는다. 분류·등급 판정(policyNews.ts)은 건드리지 않고
// 이미 판정된 항목을 고르기만 하는 순수 함수다.
import type { PolicyNewsGrade, PolicyNewsItem } from "./policyNews";

export const SHORTENTS_POOL_SIZE = 6;

const GRADE_RANK: Record<PolicyNewsGrade, number> = {
  핵심: 0,
  주요: 1,
  참고: 2,
};

export function selectShorttentsPool(
  items: PolicyNewsItem[],
  size: number = SHORTENTS_POOL_SIZE,
): PolicyNewsItem[] {
  if (size <= 0) return [];
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
  return unique
    .map((item, order) => ({ item, order }))
    .sort((a, b) => {
      const grade = GRADE_RANK[a.item.grade] - GRADE_RANK[b.item.grade];
      if (grade !== 0) return grade;
      const ad = a.item.publishedAt;
      const bd = b.item.publishedAt;
      if (ad && bd && ad !== bd) return bd.localeCompare(ad);
      if (ad && !bd) return -1;
      if (!ad && bd) return 1;
      return a.order - b.order;
    })
    .slice(0, size)
    .map(({ item }) => item);
}
