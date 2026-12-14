// 새 후보 찾기: 조건 → 검색 문구, 붙여넣은 매물 텍스트 분석.
// 플랫폼 수집·스크래핑은 하지 않는다. 사용자가 직접 본 매물을 붙여넣는 방식만 지원.

export interface SearchPrefs {
  districts: string[];
  budgetMan: number;
  rooms: number;
  walkMin: number; // 0 = 무관
  avoids: string[];
}

export const SEOUL_DISTRICTS = [
  "종로구", "중구", "용산구", "성동구", "광진구", "동대문구", "중랑구", "성북구",
  "강북구", "도봉구", "노원구", "은평구", "서대문구", "마포구", "양천구", "강서구",
  "구로구", "금천구", "영등포구", "동작구", "관악구", "서초구", "강남구", "송파구", "강동구",
];

export const AVOID_CHIPS = ["언덕", "저층", "복도식", "소규모 단지", "주차 부족", "북향"];

export function prefsFromChips(chips: string[]): SearchPrefs {
  const districts = SEOUL_DISTRICTS.filter((d) =>
    chips.some((c) => c.includes(d.replace(/구$/, ""))),
  );
  const budget = chips.join(" ").match(/([\d.]+)\s*억/);
  const rooms = chips.join(" ").match(/방\s*(\d)/);
  const walk = chips.join(" ").match(/도보\s*(\d+)\s*분/);
  return {
    districts: districts.length ? districts : ["관악구"],
    budgetMan: budget ? Math.round(Number(budget[1]) * 10_000) : 70_000,
    rooms: rooms ? Number(rooms[1]) : 3,
    walkMin: walk ? Number(walk[1]) : 10,
    avoids: chips.some((c) => c.includes("언덕")) ? ["언덕"] : [],
  };
}

export function searchPhrase(p: SearchPrefs): string {
  const parts = [
    p.districts.join(" "),
    `방${p.rooms}`,
    p.budgetMan > 0 ? `${trimEok(p.budgetMan)} 이하` : "",
    p.walkMin > 0 ? `역 도보 ${p.walkMin}분` : "",
    "아파트 매매",
    p.avoids.length ? `(${p.avoids.join("·")} 제외)` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

function trimEok(man: number): string {
  const eok = man / 10_000;
  return `${Number.isInteger(eok) ? eok : eok.toFixed(2).replace(/0$/, "")}억`;
}

export interface ParsedListing {
  name: string;
  priceMan: number;
  areaSqm: number;
  floor: string;
  orientation: string;
  rooms: number;
  walkMin: number;
  address: string;
  url: string;
  signals: string[];
}

export function parseListing(text: string): ParsedListing {
  const t = text.replace(/\s+/g, " ").trim();
  const signals: string[] = [];

  // 가격: "5억 6,500" / "5억6500" / "56,500만원" / "5.65억"
  let priceMan = 0;
  const eok = t.match(/([\d.]+)\s*억(?:\s*([\d,]{1,5}))?/);
  if (eok) {
    priceMan = Math.round(Number(eok[1]) * 10_000) + (eok[2] ? Number(eok[2].replace(/,/g, "")) : 0);
  } else {
    const man = t.match(/([\d,]{4,})\s*만\s*원/);
    if (man) priceMan = Number(man[1].replace(/,/g, ""));
  }
  if (!priceMan) signals.push("가격을 못 찾았어요. 직접 입력하세요");

  // 면적: 전용 84.3㎡ 우선, 없으면 평 환산
  let areaSqm = 0;
  const sqm = t.match(/(?:전용\s*)?([\d.]+)\s*(?:㎡|m2|제곱)/i);
  if (sqm) areaSqm = Number(sqm[1]);
  else {
    const pyeong = t.match(/([\d.]+)\s*평/);
    if (pyeong) areaSqm = Math.round(Number(pyeong[1]) * 3.3058 * 10) / 10;
  }
  if (!areaSqm) signals.push("면적을 못 찾았어요");

  const floorMatch = t.match(/(\d+)\s*층\s*\/\s*(\d+)\s*층/);
  const floor = floorMatch
    ? `${floorMatch[1]}층/${floorMatch[2]}층`
    : (t.match(/(저층|중층|고층)/)?.[1] ?? "");

  const orientation = t.match(/(남동향|남서향|남향|동향|서향|북향)/)?.[1] ?? "";
  const rooms = Number(t.match(/방\s*(\d)/)?.[1] ?? 0);
  const walkMin = Number(t.match(/도보\s*(\d+)\s*분/)?.[1] ?? 0);
  const url = t.match(/https?:\/\/\S+/)?.[0] ?? "";

  const district = SEOUL_DISTRICTS.find((d) => t.includes(d)) ?? "";
  const dong = t.match(/([가-힣]{2,}동)(?=[\s,·]|$)/)?.[1] ?? "";
  const address = [district, dong].filter(Boolean).join(" ");

  // 이름: "○○아파트/연립/빌라" 패턴, 없으면 첫 줄
  const nameMatch = t.match(/([가-힣A-Za-z0-9· ]{2,24}?(?:아파트|연립|빌라|오피스텔))/);
  const firstLine = text.split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  const name = (nameMatch?.[1] ?? firstLine)
    .replace(district, "")
    .replace(dong, "")
    .slice(0, 40)
    .trim();

  if (/급매|시세보다|급처분/.test(t)) signals.push("급매 주장 — 실거래로 검증 필요");
  if (/전세/.test(t) && /매매/.test(t)) signals.push("매매·전세 동시 표기 — 임차 승계 확인");
  if (/세입자|임차인/.test(t)) signals.push("세입자 거주 — 만기·명도 일정 확인");
  if (/융자|근저당/.test(t)) signals.push("융자·근저당 언급 — 등기부 확인");
  if (!url) signals.push("원본 링크 없음 — 매물 실존 확인 필요");
  if (!walkMin) signals.push("역 도보 정보 없음");

  return { name, priceMan, areaSqm, floor, orientation, rooms, walkMin, address, url, signals };
}

export function brokerQuestions(name: string): string {
  return [
    `[${name || "매물"} 문의]`,
    "1. 지금도 거래 가능한 매물인가요? 확인일자는 언제인가요?",
    "2. 같은 단지·같은 평형 최근 실거래가 얼마인가요?",
    "3. 세입자 거주 여부와 만기, 명도 일정은 어떻게 되나요?",
    "4. 융자·근저당이 있나요? 등기부등본 확인 가능한가요?",
    "5. 관리비와 장기수선충당금은 월 얼마인가요?",
    "6. 주차 대수와 세대당 주차는 어떻게 되나요?",
    "7. 누수·결로·곰팡이 이력이 있나요?",
  ].join("\n");
}
