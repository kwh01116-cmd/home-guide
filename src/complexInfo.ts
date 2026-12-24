// 단지 정보(건축물대장 총괄표제부 + 공동주택 기본정보 K-apt) 클라이언트 헬퍼.
// 서버(POST /api/complex-info)가 공공데이터를 조회해 정규화한 값만 받는다.
// 활용신청 전이면 status="not_registered"가 오고, 화면은 신청 안내를 보여준다.
// import 없는 순수 모듈이라 tests/complex.test.mjs가 그대로 import해 검증한다.

export type ComplexSourceStatus =
  | "ok"
  | "not_registered"
  | "not_found"
  | "error"
  | "skipped";

export interface ComplexDong {
  name: string;
  floors: number | null;
  heightM: number | null;
}

export interface ComplexInfo {
  households: number | null;
  buildings: number | null;
  parkingTotal: number | null;
  parkingGround: number | null;
  parkingUnderground: number | null;
  parkingPerHousehold: number | null;
  useApprovalDate: string | null;
  heating: string | null;
  corridorType: string | null;
  builder: string | null;
  maxFloor: number | null;
  elevators: number | null;
  floorAreaRatio: number | null;
  buildingCoverageRatio: number | null;
  landAreaSqm: number | null;
  totalFloorAreaSqm: number | null;
  mainPurpose: string | null;
  /** 동별 층수·높이 (건축물대장 표제부). 구버전 응답이면 없을 수 있다. */
  dongs?: ComplexDong[];
}

export interface ComplexInfoResult {
  status: "ok" | "not_registered" | "not_found" | "error";
  info: ComplexInfo | null;
  sources: { building: ComplexSourceStatus; kapt: ComplexSourceStatus };
  source: string;
  fetchedAt: string;
}

/** 실거래·제안에 실린 지번 코드 묶음. */
export interface LotCodes {
  sggCd?: string;
  umdCd?: string;
  bonbun?: string;
  bubun?: string;
  landCd?: string;
  jibun?: string;
}

export interface FetchComplexInfoInput extends LotCodes {
  name: string;
}

/**
 * 코드가 있는 첫 항목에서 조회 입력을 만든다. 법정동코드(시군구+법정동)를
 * 만들 수 없으면 null — 없는 코드를 추측해서 조회하지 않는다.
 */
export function lotInputFrom(
  name: string,
  candidates: (LotCodes | null | undefined)[],
): FetchComplexInfoInput | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const { sggCd, umdCd } = candidate;
    if (sggCd && /^\d{5}$/.test(sggCd) && umdCd && /^\d{5}$/.test(umdCd)) {
      return { name, ...candidate };
    }
  }
  return null;
}

export class ComplexInfoError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ComplexInfoError";
    this.code = code;
    this.status = status;
  }
}

/**
 * POST /api/complex-info 호출. 게스트 허용이라 인증 헤더는 붙이지 않는다.
 * 미신청·자료 없음은 오류가 아니라 status로 온다. 네트워크·서버 오류만 던진다.
 */
export async function fetchComplexInfo(
  input: FetchComplexInfoInput,
  fetchFn: typeof fetch = fetch,
): Promise<ComplexInfoResult> {
  let res: Response;
  try {
    res = await fetchFn("/api/complex-info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new ComplexInfoError(
      "NETWORK_ERROR",
      "단지 정보 조회에 연결하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.",
      0,
    );
  }
  const body = (await res.json().catch(() => null)) as
    | (ComplexInfoResult & { ok: true })
    | { ok: false; error?: { code?: string; message?: string } }
    | null;
  if (!res.ok || !body || !("status" in body)) {
    const error = body && "error" in body ? body.error : undefined;
    throw new ComplexInfoError(
      error?.code ?? "COMPLEX_INFO_FAILED",
      error?.message ?? "단지 정보를 조회하지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.",
      res.status,
    );
  }
  return {
    status: body.status,
    info: body.info ?? null,
    sources: body.sources ?? { building: "error", kapt: "error" },
    source: body.source ?? "",
    fetchedAt: body.fetchedAt ?? "",
  };
}

const num = (value: number): string => value.toLocaleString("ko-KR");

/**
 * 화면에 보여줄 단지 정보 행. 얻은 값만 만든다 — 없는 항목을 "-"로 채우지 않는다.
 */
export function complexInfoRows(info: ComplexInfo): [string, string][] {
  const rows: [string, string][] = [];
  if (info.households !== null) rows.push(["세대수", `${num(info.households)}세대`]);
  if (info.buildings !== null) rows.push(["동수", `${num(info.buildings)}개동`]);
  if (info.parkingTotal !== null) {
    const detail =
      info.parkingGround !== null || info.parkingUnderground !== null
        ? ` (지상 ${num(info.parkingGround ?? 0)} · 지하 ${num(info.parkingUnderground ?? 0)})`
        : "";
    const perHousehold =
      info.parkingPerHousehold !== null
        ? ` · 세대당 ${info.parkingPerHousehold.toFixed(2)}대`
        : "";
    rows.push(["주차", `${num(info.parkingTotal)}대${detail}${perHousehold}`]);
  }
  if (info.useApprovalDate) rows.push(["사용승인일", info.useApprovalDate]);
  if (info.heating) rows.push(["난방", info.heating]);
  if (info.corridorType) rows.push(["복도 유형", info.corridorType]);
  if (info.builder) rows.push(["시공사", info.builder]);
  if (info.maxFloor !== null) rows.push(["최고층", `${num(info.maxFloor)}층`]);
  if (info.elevators !== null) rows.push(["승강기", `${num(info.elevators)}대`]);
  if (info.floorAreaRatio !== null) rows.push(["용적률", `${info.floorAreaRatio}%`]);
  if (info.buildingCoverageRatio !== null) {
    rows.push(["건폐율", `${info.buildingCoverageRatio}%`]);
  }
  if (info.landAreaSqm !== null) rows.push(["대지면적", `${num(Math.round(info.landAreaSqm))}㎡`]);
  if (info.totalFloorAreaSqm !== null) {
    rows.push(["연면적", `${num(Math.round(info.totalFloorAreaSqm))}㎡`]);
  }
  if (info.mainPurpose) rows.push(["주용도", info.mainPurpose]);
  return rows;
}

/** 한쪽 출처만 성공했을 때의 정직한 부분 안내. 둘 다 정상이면 null. */
export function complexPartialNote(result: ComplexInfoResult): string | null {
  if (result.status !== "ok") return null;
  const { building, kapt } = result.sources;
  const missing: string[] = [];
  if (building === "not_registered") missing.push("건축물대장(용적률·건폐율)");
  else if (building === "error") missing.push("건축물대장");
  if (kapt === "not_registered") missing.push("공동주택 기본정보(난방·복도·시공사)");
  else if (kapt === "error") missing.push("공동주택 기본정보");
  if (missing.length === 0) return null;
  return `${missing.join("·")}은 아직 불러오지 못해 일부만 표시합니다.`;
}
