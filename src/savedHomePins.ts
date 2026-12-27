// 담은 집을 지도에 찍는 규칙. 화면(mapTab)과 떼어 node 테스트가 직접 부른다.
//
// 좌표 없이 담긴 집(한 장씩에서 담았거나, 담을 때 조회가 실패한 집)은 지도에
// 핀이 없었고, 지도는 "담은 집 없음"이라고 말했다(2026-12-27). 이제 지도를
// 열면 앱이 위치를 스스로 찾는다. 위치를 알려 주는 서비스가 답을 안 하면
// 동네 위치에 대략 찍고, 다음에 열 때 다시 묻는다.

import { isDiscoverCandidateId, isExampleCandidateId, type Candidate } from "./data.ts";
import { dongCenter, dongCenterIn, type DongTable } from "./dongCenters.ts";
import { askGeocoder, type GeocodeResult } from "./find.ts";
import { entryFromAddress } from "./regions.ts";
import { canComputeStationDistance, resolveCoordPrecision } from "./transport.ts";

type Home = Pick<Candidate, "id" | "name" | "address">;

/** 담은 집인가. 예시 후보도 북마크를 누르면 담은 집이다. */
export function isKeptHome(id: string, keptExampleIds: ReadonlySet<string>): boolean {
  return !isExampleCandidateId(id) || keptExampleIds.has(id);
}

export function isSavedHome(
  id: string,
  mark: "saved" | "excluded" | null | undefined,
): boolean {
  if (mark === "excluded") return false;
  return !isExampleCandidateId(id) || mark === "saved";
}

/**
 * 지도에 올릴 집. 담은 집이 있으면 예시는 뺀다. 예시와 한 묶음으로 뭉치면
 * 담은 집이 안 보인다. 목록에서 예시를 펼쳐 뒀어도 지도에는 안 올린다.
 */
export function mapHomes<T extends { id: string }>(
  homes: T[],
  keptExampleIds: ReadonlySet<string>,
): T[] {
  const kept = homes.filter((h) => isKeptHome(h.id, keptExampleIds));
  return kept.length === 0 ? homes : kept;
}

/**
 * 위치를 아직 모르는 집을 동네 위치에 놓는다. 화면에만 쓰고 저장하지 않는다.
 * 저장하면 정확한 위치를 다시 묻지 않게 된다.
 */
export function placeRoughly<T extends Pick<Candidate, "lat" | "lng" | "address">>(
  homes: T[],
  table: DongTable | null,
): T[] {
  if (!table) return homes;
  return homes.map((home) => {
    if (home.lat !== undefined && home.lng !== undefined) return home;
    const center = dongCenterIn(table, home.address);
    return center ? { ...home, ...center, coordApprox: true, coordPrecision: "dong" } : home;
  });
}

/**
 * 핀이 단지가 아니라 동네(또는 등급을 모르는) 위치인가. 단지를 찾은 핀까지
 * "대략"이라고 적으면 두 핀을 구분할 수 없다.
 */
export function isRoughPin(
  home: Pick<Candidate, "lat" | "lng" | "coordApprox" | "coordPrecision">,
): boolean {
  const precision = resolveCoordPrecision(home);
  return precision !== null && !canComputeStationDistance(precision);
}

/**
 * 같은 자리에 찍히는 집들의 순서. 동네 위치로 찍은 집은 좌표가 똑같아서
 * 끝까지 확대해도 겹친다. 확대했을 때 위아래로 벌려 놓는 데 쓴다.
 * 값은 가운데가 0인 칸 수다(두 곳이면 -0.5, 0.5).
 */
export function stackSteps(points: { key: string; lat: number; lng: number }[]): Map<string, number> {
  const piles = new Map<string, string[]>();
  for (const p of points) {
    const spot = `${p.lat},${p.lng}`;
    piles.set(spot, [...(piles.get(spot) ?? []), p.key]);
  }
  const steps = new Map<string, number>();
  for (const pile of piles.values())
    pile.forEach((key, i) => steps.set(key, i - (pile.length - 1) / 2));
  return steps;
}

/** 스스로 찾아도 되는 집인가: 주소에서 시·군·구를 알 수 있다. */
export function canFindHome(home: Home): boolean {
  return entryFromAddress(home.address) !== undefined;
}

/**
 * 조회 문구. 실거래 제안에서 담은 집의 주소는 "구 동"까지라 "단지명 동 구"
 * 순서가 잘 잡힌다(discover.tsx suggestionGeocodeQuery와 같은 규칙).
 */
export function homeQuery(home: Home): string {
  const address = home.address.trim();
  const cut = address.lastIndexOf(" ");
  if (isDiscoverCandidateId(home.id) && cut > 0)
    return `${home.name} ${address.slice(cut + 1)} ${address.slice(0, cut)}`;
  return `${address} ${home.name}`.trim();
}

interface FindHomeOptions {
  /** 사람이 "다시 찾기"를 누른 것이 아니라 앱이 스스로 찾는다. */
  auto?: boolean;
  ask?: typeof askGeocoder;
  centerOf?: typeof dongCenter;
}

/**
 * 담은 집 한 곳의 위치. 구 중심점이거나 다른 동네로 잡힌 답은 버린다.
 * 서비스가 "없는 곳"이라고 하면 동네 위치로 정한다. 답이 없었으면 null이다.
 * 그때 동네 위치로 정해 버리면 정확한 위치를 다시 묻지 않게 된다.
 */
export async function findHome(
  home: Home,
  { auto, ask = askGeocoder, centerOf = dongCenter }: FindHomeOptions = {},
): Promise<GeocodeResult | null> {
  const entry = entryFromAddress(home.address);
  if (!entry) return null;
  const center = await centerOf(home.address).catch(() => null);
  // 동네 위치를 알면 단지만 묻는다(요청이 반으로 준다).
  const { found, answered } = await ask(homeQuery(home), {
    auto,
    ...(center ? { addressOnly: true } : { skipDistrict: true }),
  }).catch(() => ({ found: null, answered: false }));
  const place = entry.gu ?? entry.city.replace(/(특별자치시|특별시|광역시|시|군)$/, "");
  if (found && found.precision !== "district" && found.displayName.includes(place)) return found;
  return answered && center ? { ...center, displayName: home.address, precision: "dong" } : null;
}

const lookups = new Map<string, Promise<GeocodeResult | null>>();

/**
 * 담은 집 위치 조회. 담을 때와 지도를 열 때 같은 것을 쓴다. 찾는 중에 화면을
 * 옮겨 다녀도 같은 집을 두 번 묻지 않는다.
 */
export function lookUpHome(
  home: Home,
  options: FindHomeOptions = { auto: true },
): Promise<GeocodeResult | null> {
  const asked = lookups.get(home.id);
  if (asked) return asked;
  const lookup = findHome(home, options).finally(() => lookups.delete(home.id));
  lookups.set(home.id, lookup);
  return lookup;
}

/** 지도 왼쪽 위 한 줄. 담은 집이 있는데 "없음"이라고 하지 않는다. */
export function mapPinNote(count: {
  /** 예시 후보 핀 */
  examples: number;
  /** 담은 집 핀 */
  pinned: number;
  /** 지금 위치를 찾고 있는 담은 집 */
  finding: number;
  /** 위치를 못 찾아 핀이 없는 담은 집 */
  missing: number;
  /** 단지 위치를 몰라 동네에 찍은 담은 집 */
  rough: number;
  /** 지금 검색 조건에 안 맞아 빠진 담은 집 */
  hidden: number;
}): string | null {
  const { examples, pinned, finding, missing, rough, hidden } = count;
  if (finding > 0) return `담은 집 ${finding}곳의 정확한 위치를 찾고 있어요.`;
  const onlyExamples = pinned === 0 && examples > 0 ? `핀 ${examples}곳은 예시예요. ` : "";
  if (missing > 0) return `${onlyExamples}담은 집 ${missing}곳은 위치를 못 찾았어요.`;
  if (hidden > 0) return `${onlyExamples}담은 집 ${hidden}곳은 지금 조건에 안 맞아 빠졌어요.`;
  if (rough > 0) return `담은 집 ${rough}곳은 동네에 대략 찍었어요.`;
  return examples > 0 ? `핀 ${examples}곳은 예시예요. 담은 집은 아직 없어요.` : null;
}
