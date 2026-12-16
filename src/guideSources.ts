// 가이드 카드 출처 → 공식 원문 링크 매핑 (순수 함수, 테스트 가능).
// 규칙: 2026-12-16 랜딩 확인한 공식 포털만 넣는다(제목·본문에 기관명 확인).
// 확인 못 한 출처(마이홈포털·HUG 등)는 링크를 만들지 않고 null을 돌려,
// 화면이 "원문 링크 확인 필요"로 정직하게 표시한다. 가짜 딥링크 금지.
const RULES: [RegExp, string][] = [
  [/청약홈/, "https://www.applyhome.co.kr"],
  [/서울주거포털/, "https://housing.seoul.go.kr"],
  [/K-apt|공동주택 관리비|공동주택관리/, "https://www.k-apt.go.kr"],
  [/한국주택금융공사/, "https://www.hf.go.kr"],
  [/주택도시기금|기금e든든/, "https://nhuf.molit.go.kr"],
  [/금융위원회/, "https://www.fsc.go.kr"],
  [/국세청/, "https://www.nts.go.kr"],
  [/정책브리핑/, "https://www.korea.kr"],
  [/복지로/, "https://www.bokjiro.go.kr"],
  [/서울시 공고|서울시 신혼|서울시 청년/, "https://housing.seoul.go.kr"],
  // 법령 인용 카드는 국가법령정보센터로. 기관명이 같이 있으면 위 규칙이 먼저다.
  [/법$|법 제|법률|시행령|시행규칙|규칙 제|규칙 별표|민법/, "https://www.law.go.kr"],
];

export function guideSourceUrl(source: string): string | null {
  for (const [pattern, url] of RULES) {
    if (pattern.test(source)) return url;
  }
  return null;
}
