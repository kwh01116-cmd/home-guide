// 담은 집을 지도에 찍는 규칙. 화면(mapTab)과 떼어 node 테스트가 직접 부른다.
//
// 좌표 없이 담긴 집(한 장씩에서 담았거나, 담을 때 조회가 실패한 집)은 지도에
// 핀이 없었고, 지도는 "담은 집 없음"이라고 말했다(2026-12-27). 이제 지도를
// 열면 앱이 위치를 스스로 찾고, 못 찾으면 못 찾았다고 말한다.

import { isDiscoverCandidateId, isExampleCandidateId, type Candidate } from "./data.ts";
import { geocodeAddress, type GeocodeResult } from "./find.ts";
import { entryFromAddress } from "./regions.ts";

type Home = Pick<Candidate, "id" | "name" | "address">;

/** 담은 집인가. 예시 후보도 북마크를 누르면 담은 집이다. */
export function isKeptHome(id: string, keptExampleIds: ReadonlySet<string>): boolean {
  return !isExampleCandidateId(id) || keptExampleIds.has(id);
}

/**
 * 지도에 올릴 집. 담은 집이 있으면 예시는 뺀다. 예시와 한 묶음으로 뭉치면
 * 담은 집이 안 보인다. 목록에서 예시를 펼쳐 둔 사람에게는 같이 보여준다.
 */
export function mapHomes<T extends { id: string }>(
  homes: T[],
  keptExampleIds: ReadonlySet<string>,
  examplesOpen: boolean,
): T[] {
  const kept = homes.filter((h) => isKeptHome(h.id, keptExampleIds));
  return kept.length === 0 || examplesOpen ? homes : kept;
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

/**
 * 담은 집 한 곳의 위치. 구 중심점이거나 다른 동네로 잡히면 null이다.
 * 엉뚱한 곳에 핀을 찍느니 못 찾았다고 말한다.
 */
export async function findHome(
  home: Home,
  geocode: typeof geocodeAddress = geocodeAddress,
): Promise<GeocodeResult | null> {
  const entry = entryFromAddress(home.address);
  if (!entry) return null;
  const found = await geocode(homeQuery(home), { skipDistrict: true }).catch(() => null);
  if (!found || found.precision === "district") return null;
  const place = entry.gu ?? entry.city.replace(/(특별자치시|특별시|광역시|시|군)$/, "");
  return found.displayName.includes(place) ? found : null;
}

const lookups = new Map<string, Promise<GeocodeResult | null>>();

/**
 * 담은 집 위치 조회. 담을 때와 지도를 열 때 같은 것을 쓴다. 찾는 중에 화면을
 * 옮겨 다녀도 같은 집을 두 번 묻지 않는다.
 */
export function lookUpHome(
  home: Home,
  geocode: typeof geocodeAddress = geocodeAddress,
): Promise<GeocodeResult | null> {
  const asked = lookups.get(home.id);
  if (asked) return asked;
  const lookup = findHome(home, geocode).finally(() => lookups.delete(home.id));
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
  /** 위치를 못 찾은 담은 집 */
  missing: number;
  /** 지금 검색 조건에 안 맞아 빠진 담은 집 */
  hidden: number;
}): string | null {
  const { examples, pinned, finding, missing, hidden } = count;
  if (finding > 0) return `담은 집 ${finding}곳의 위치를 찾고 있어요.`;
  const onlyExamples = pinned === 0 && examples > 0 ? `핀 ${examples}곳은 예시예요. ` : "";
  if (missing > 0) return `${onlyExamples}담은 집 ${missing}곳은 위치를 못 찾았어요.`;
  if (hidden > 0) return `${onlyExamples}담은 집 ${hidden}곳은 지금 조건에 안 맞아 빠졌어요.`;
  if (examples === 0) return null;
  return pinned > 0
    ? `예시 후보 핀 ${examples}곳도 함께 보여요.`
    : `핀 ${examples}곳은 예시예요. 담은 집은 아직 없어요.`;
}
