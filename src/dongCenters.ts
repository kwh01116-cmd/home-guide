// 동네(법정동·읍·면) 대표 위치. 지도 서비스가 답을 안 해도 담은 집을 동네에
// 대략 찍는다. 표는 scripts/build-dong-centers.mjs가 만든다(출처도 거기).
// 표가 커서(압축 42KB) 필요할 때만 불러온다.

import { entryFromAddress } from "./regions.ts";

/** 시군구 코드 → 동 이름 → [위도, 경도] */
export type DongTable = Record<string, Record<string, [number, number]>>;

/**
 * 주소의 동네 위치. "노원구 중계동", "서울 관악구 봉천동 12-3"처럼 시군구와
 * 동(읍·면)이 있어야 한다. 도로명만 있으면 null이다.
 */
export function dongCenterIn(
  table: DongTable,
  address: string,
): { lat: number; lng: number } | null {
  const entry = entryFromAddress(address);
  const dongs = entry && table[entry.code];
  if (!dongs) return null;
  for (const word of address.split(/[\s,()]+/)) {
    // "상계3·4동"처럼 행정동으로 적은 주소는 상계동으로 본다.
    const at = dongs[word] ?? dongs[word.replace(/제?\d+(?:[·.]\d+)*동$/, "동")];
    if (at) return { lat: at[0], lng: at[1] };
  }
  return null;
}

let tablePromise: Promise<DongTable | null> | null = null;

/** 표를 한 번만 불러온다. 못 불러오면 null이고, 다음에 다시 불러온다. */
export function loadDongTable(): Promise<DongTable | null> {
  tablePromise ??= import("./dong-centers.json")
    .then((mod) => (mod.default as unknown as { dongs: DongTable }).dongs)
    .catch(() => {
      tablePromise = null;
      return null;
    });
  return tablePromise;
}

export async function dongCenter(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  const table = await loadDongTable();
  return table && dongCenterIn(table, address);
}
