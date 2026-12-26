/**
 * 동네(법정동·읍·면) 대표 위치표를 만든다: src/dong-centers.json
 *
 * 왜: 담은 집 위치를 묻는 지도 서비스가 답을 안 할 때도 지도에 대략 찍는다.
 *
 * 재료 (둘 다 공개 패키지에서 꺼낸 파일, 경로를 인자로 준다)
 *  1) 행정동 경계: npm korea-drilldown-svg-map 0.1.0
 *     data/boundaries/dong/all.topo.json (원본 vuski/admdongkor 2026-02-01,
 *     CC BY 4.0 · 통계청 SGIS 공공누리 제1유형)
 *  2) 행정동-법정동 연결표: PyPI PublicDataReader 1.1.1.post2
 *     raw/code_hdong_bdong.json (행정안전부 행정동·법정동 코드)
 *
 * 규칙
 *  - 행정동의 점: 그 안에 있는 초중고 위치의 평균. 산이 넓은 동도 사람이
 *    사는 쪽에 찍힌다. 학교가 없으면 경계의 무게중심.
 *  - 법정동의 점: 연결된 행정동 점들의 평균에 가장 가까운 행정동의 점.
 *  - 소수 셋째 자리(약 100m)까지만 둔다. 어차피 동네 위치다.
 *
 * 실행: node scripts/build-dong-centers.mjs <all.topo.json> <code_hdong_bdong.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { REGION_ENTRIES, SIDO_FULL } from "../src/regions.ts";

const [topoPath, linkPath] = process.argv.slice(2);
if (!topoPath || !linkPath) {
  console.error("사용법: node scripts/build-dong-centers.mjs <all.topo.json> <code_hdong_bdong.json>");
  process.exit(1);
}
const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/\bNaN\b/g, "null"));
const { schools } = readJson(new URL("../src/schools-data.json", import.meta.url));

/* ---------- 이름 맞추기 ---------- */
const tight = (s) => (s ?? "").replace(/\s+/g, "");
/** "상계3.4동" = "상계3·4동" */
const dongName = (s) => tight(s).replace(/[.,ㆍ]/g, "·");
/** 연결표는 "홍제제1동", 경계 자료는 "홍제1동"·"상일제1동"처럼 섞어 쓴다. 둘 다 찾아본다. */
const pointOf = (points, admin) => points.get(admin) ?? points.get(admin.replace(/제(?=\d)/, ""));
/** "상계3·4동" → "상계동" */
const rootName = (s) => dongName(s).replace(/\d+(?:·\d+)*(?=동$)/, "");
const OLD_SIDO = { 강원도: "강원특별자치도", 전라북도: "전북특별자치도" };
const sidoName = (s) => OLD_SIDO[s] ?? s;

/** 앱의 시군구 → 자료에 있는 (시도, 시군구). 2026년에 나뉜 구는 옛 구 전체를 본다. */
const SPLIT = {
  "인천 제물포구": ["중구", "동구"],
  "인천 영종구": ["중구"],
  "인천 서해구": ["서구"],
  "인천 검단구": ["서구"],
};
function sourceDistricts(entry) {
  const sido =
    entry.sido === "jeonnamgwangju"
      ? entry.gu ? "광주광역시" : "전라남도"
      : SIDO_FULL[entry.sido];
  if (SPLIT[entry.name]) return SPLIT[entry.name].map((d) => `${sido}|${d}`);
  if (entry.city === "화성시") return [`${sido}|화성시`];
  if (entry.sido === "sejong") return [`${sido}|세종시`, `${sido}|${sido}`];
  const metro = /(특별시|광역시|특별자치시)$/.test(entry.city);
  return [`${sido}|${metro ? tight(entry.gu ?? entry.city) : tight(entry.city + (entry.gu ?? ""))}`];
}

/* ---------- 1) 행정동의 점 ---------- */
const topo = readJson(topoPath);
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});
const ringOf = (ids) => ids.flatMap((i) => (i >= 0 ? arcs[i] : [...arcs[~i]].reverse()));
const areaOf = (ring) =>
  ring.reduce((sum, [x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    return sum + (x * y2 - x2 * y) / 2;
  }, 0);
const centroidOf = (ring) => {
  const area = areaOf(ring);
  let cx = 0;
  let cy = 0;
  ring.forEach(([x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    const k = x * y2 - x2 * y;
    cx += (x + x2) * k;
    cy += (y + y2) * k;
  });
  return [cx / (6 * area), cy / (6 * area)];
};
const inside = (ring, x, y) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const average = (points) => [
  points.reduce((a, p) => a + p[0], 0) / points.length,
  points.reduce((a, p) => a + p[1], 0) / points.length,
];

/** "시도|시군구" → 행정동 이름 → [경도, 위도] */
const adminPoints = new Map();
let withSchool = 0;
for (const g of topo.objects.regions.geometries) {
  const polygons = g.type === "Polygon" ? [g.arcs] : g.arcs;
  const outer = polygons.map((p) => ringOf(p[0]));
  const inDong = schools
    .filter(([, , lat, lng]) => outer.some((r) => inside(r, lng, lat)))
    .map(([, , lat, lng]) => [lng, lat]);
  const biggest = [...outer].sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)))[0];
  if (inDong.length > 0) withSchool += 1;
  const { sidoName: sido, sggName, name } = g.properties;
  const key = `${sidoName(sido)}|${tight(sggName)}`;
  if (!adminPoints.has(key)) adminPoints.set(key, new Map());
  adminPoints
    .get(key)
    .set(dongName(name.split(" ").at(-1)), inDong.length > 0 ? average(inDong) : centroidOf(biggest));
}

/* ---------- 2) 법정동 → 행정동 ---------- */
const link = readJson(linkPath);
const rows = Object.keys(link["행정동코드"]).map((i) =>
  Object.fromEntries(Object.entries(link).map(([col, values]) => [col, values[i]])),
);
/** "시도|시군구" → 법정동 → 행정동 이름들 */
const legal = new Map();
const legalPerAdmin = new Map();
for (const r of rows) {
  if (r["말소일자"] || !r["읍면동명"] || !r["동리명"]) continue;
  const name = tight(r["동리명"]);
  if (/리$/.test(name)) continue; // 리는 읍·면으로 찍는다
  const key = `${sidoName(r["시도명"])}|${tight(r["시군구명"] ?? r["시도명"])}`;
  const admin = dongName(r["읍면동명"]);
  if (!legal.has(key)) legal.set(key, new Map());
  const byLegal = legal.get(key);
  if (!byLegal.has(name)) byLegal.set(name, new Set());
  byLegal.get(name).add(admin);
  const adminKey = `${key}|${admin}`;
  legalPerAdmin.set(adminKey, (legalPerAdmin.get(adminKey) ?? new Set()).add(name));
}

/** 평균에 가장 가까운 점. 평균이 옆 동네나 산에 떨어지지 않게 한다. */
function middle(points) {
  const total = points.reduce((a, p) => a + p.weight, 0);
  const cx = points.reduce((a, p) => a + p.at[0] * p.weight, 0) / total;
  const cy = points.reduce((a, p) => a + p.at[1] * p.weight, 0) / total;
  const best = Math.max(...points.map((p) => p.weight));
  const far = (p) => Math.hypot((p.at[0] - cx) * 0.8, p.at[1] - cy);
  return points.filter((p) => p.weight === best).sort((a, b) => far(a) - far(b))[0].at;
}

const table = {};
const empty = [];
for (const entry of REGION_ENTRIES) {
  const names = new Map();
  for (const key of sourceDistricts(entry)) {
    const points = adminPoints.get(key);
    if (!points) continue;
    const roots = new Map();
    for (const [name, at] of points)
      roots.set(rootName(name), [...(roots.get(rootName(name)) ?? []), { at, weight: 1 }]);
    for (const [name, admins] of legal.get(key) ?? []) {
      const found = [...admins].flatMap((a) => {
        const weight = 1 / legalPerAdmin.get(`${key}|${a}`).size;
        const at = pointOf(points, a);
        if (at) return [{ at, weight }];
        // 연결표보다 나중에 "대원1동·대원2동"으로 나뉜 행정동
        const root = rootName(a.replace(/제(?=\d)/, ""));
        return (roots.get(root) ?? []).map((p) => ({ at: p.at, weight }));
      });
      if (found.length > 0) names.set(name, middle(found));
    }
    // 연결표에 없는 이름(새로 생긴 동)은 행정동 이름에서 숫자를 떼어 찾는다.
    for (const [name, found] of roots)
      if (!names.has(name) && !names.has(name.replace(/제동$/, "동"))) names.set(name, middle(found));
  }
  if (names.size === 0) empty.push(entry.name);
  table[entry.code] = Object.fromEntries(
    [...names]
      .sort(([a], [b]) => a.localeCompare(b, "ko"))
      .map(([name, [lng, lat]]) => [name, [Number(lat.toFixed(3)), Number(lng.toFixed(3))]]),
  );
}

const count = Object.values(table).reduce((a, t) => a + Object.keys(t).length, 0);
writeFileSync(
  new URL("../src/dong-centers.json", import.meta.url),
  `${JSON.stringify({
    source: "통계청 SGIS(공공누리 제1유형), vuski/admdongkor(CC BY 4.0), 행정안전부 행정동·법정동 코드",
    asOf: "2026-02-01",
    dongs: table,
  })}\n`,
);
console.log(`시군구 ${Object.keys(table).length}곳, 동·읍·면 ${count}곳, 학교로 잡은 행정동 ${withSchool}곳`);
if (empty.length > 0) console.log(`비어 있는 시군구: ${empty.join(", ")}`);
