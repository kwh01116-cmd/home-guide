// 상권 레이어 순수 로직: 소상공인시장진흥공단 상가(상권)정보
// 반경 조회(storeListInRadius) 응답을 마트·병원·학원으로 집계한다.
// 업종코드 근거: 상권업종분류 (대 2자리/중 4자리/소 6자리)
// - 마트: G204 종합 소매업 (슈퍼마켓 G20404, 편의점 G20405, 기타 G20499)
//   대형마트 단독 소분류는 확인되지 않아 종합 소매업 전체를 센다.
// - 병원: Q101 병원 + Q102 의원 (약국 G21501은 제외)
// - 학원: P105 입시·교과 + P106 기타 교육기관 (P107 교육컨설팅 제외)

export type CommerceCategory = "mart" | "hospital" | "academy";

export interface CommerceItem {
  name: string;
  category: string;
  lat: number;
  lng: number;
}

export interface CommerceCounts {
  mart: number;
  hospital: number;
  academy: number;
  total: number;
}

export function classifyCommerce(indsMclsCd: string, indsSclsCd = ""): CommerceCategory | null {
  const mid = indsMclsCd.trim().toUpperCase();
  const small = indsSclsCd.trim().toUpperCase();
  if (mid === "G204" || small.startsWith("G204")) return "mart";
  if (mid === "Q101" || mid === "Q102" || small.startsWith("Q101") || small.startsWith("Q102")) {
    return "hospital";
  }
  if (mid === "P105" || mid === "P106" || small.startsWith("P105") || small.startsWith("P106")) {
    return "academy";
  }
  return null;
}

const CATEGORY_LABEL: Record<CommerceCategory, string> = {
  mart: "마트·슈퍼",
  hospital: "병원·의원",
  academy: "학원",
};

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseFloat(str(value));
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * sdsc2 응답에서 items 배열을 꺼낸다.
 * 확인된 형태: { header:{resultCode}, body:{ items:[...], totalCount } }
 * items가 단일 객체로 오는 경우도 방어한다.
 */
export function extractCommerceItems(parsed: unknown): Record<string, unknown>[] | null {
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;
  const body =
    root.body && typeof root.body === "object"
      ? (root.body as Record<string, unknown>)
      : root;
  const items = body.items;
  if (Array.isArray(items)) {
    return items.filter(
      (i): i is Record<string, unknown> => !!i && typeof i === "object",
    );
  }
  if (items && typeof items === "object") {
    const inner = (items as Record<string, unknown>).item;
    if (Array.isArray(inner)) {
      return inner.filter(
        (i): i is Record<string, unknown> => !!i && typeof i === "object",
      );
    }
    if (inner && typeof inner === "object") return [inner as Record<string, unknown>];
    return [items as Record<string, unknown>];
  }
  return null;
}

/** 반경 안 전체 점포 수(body.totalCount). 없거나 숫자가 아니면 null. */
export function commerceTotalCount(parsed: unknown): number | null {
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;
  const body =
    root.body && typeof root.body === "object"
      ? (root.body as Record<string, unknown>)
      : root;
  const n = num(body.totalCount);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export function commerceResultCode(parsed: unknown): string {
  if (!parsed || typeof parsed !== "object") return "";
  const root = parsed as Record<string, unknown>;
  const header =
    root.header && typeof root.header === "object"
      ? (root.header as Record<string, unknown>)
      : null;
  return str(header?.resultCode ?? root.resultCode).trim();
}

/** 전체 점포 행을 카테고리별 개수와 표시용 마커(카테고리 해당분만)로 집계. */
export function aggregateCommerce(rows: readonly Record<string, unknown>[]): {
  counts: CommerceCounts;
  items: CommerceItem[];
} {
  const counts: CommerceCounts = { mart: 0, hospital: 0, academy: 0, total: rows.length };
  const items: CommerceItem[] = [];
  for (const row of rows) {
    const category = classifyCommerce(str(row.indsMclsCd), str(row.indsSclsCd));
    if (!category) continue;
    counts[category] += 1;
    const lat = num(row.lat);
    const lng = num(row.lon);
    const name = str(row.bizesNm).trim();
    if (name && Number.isFinite(lat) && Number.isFinite(lng)) {
      items.push({ name, category: CATEGORY_LABEL[category], lat, lng });
    }
  }
  return { counts, items };
}
