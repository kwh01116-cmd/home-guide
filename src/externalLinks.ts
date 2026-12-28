// 외부 링크 착지 규칙 (2026-12-29 C2 착지 감사).
//
// 네이버부동산 검색 URL(m.land.naver.com/search/result/{검색어})은 실제
// 단지명("관악구 신림동 신림현대")·단지명만("신림현대") 모두 착지 본문에
// "검색결과가 없습니다"가 나오는 것을 curl(모바일 UA)로 확인했다.
// fin.land.naver.com/search?query= 도 착지 본문에 검색어가 없어(JS 껍데기)
// 착지를 보장할 수 없다. 그래서 매물 검색은 착지 제목·본문에 검색어가
// 그대로 보이는 네이버 통합검색으로 연결하고, 라벨도 "네이버에서 … 검색"
// 으로 정직하게 쓴다. 네이버지도 검색은 착지 본문에 단지명이 보이는 것을
// 확인한 패턴이라 그대로 쓴다.
//
// 직방(www.zigbang.com/...)은 모바일에서 앱스토어 유도
// (/redirect/store)로 리다이렉트되고, m.zigbang.com도 앱 안내 껍데기라
// 목록 착지를 보장할 수 없어 링크를 두지 않는다(find.ts platformSearches).
// 호갱노노·아실 홈은 착지 제목·검색창이 확인돼 홈+복사 문구로 연결한다.

/** 단지 매물·호가를 네이버 통합검색 결과로 여는 URL. */
export function naverComplexSearchUrl(
  district: string,
  dong: string,
  name: string,
): string {
  const query = `${district} ${dong} ${name} 네이버부동산 매물`.trim();
  return `https://m.search.naver.com/search.naver?query=${encodeURIComponent(query)}`;
}

/** 지역·유형 매물을 네이버 통합검색 결과로 여는 URL. */
export function naverAreaSearchUrl(area: string, typeLabel: string): string {
  const query = `${area} ${typeLabel} 네이버부동산 매물`.trim();
  return `https://m.search.naver.com/search.naver?query=${encodeURIComponent(query)}`;
}

/** 단지 위치를 네이버지도 검색 결과로 여는 URL (착지 확인된 패턴). */
export function naverMapSearchUrl(
  district: string,
  dong: string,
  name: string,
): string {
  const query = `${district} ${dong} ${name}`.trim();
  return `https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(query)}`;
}
