// 단지 조망·일조·소음 판정 (순수 모듈, tests/viewJudge.test.mjs가 검증).
//
// 원칙: 사진 흉내가 아니라 판정. 근거가 있는 것만 판정하고, 없으면
// "확인 필요"로 정직하게 남긴다. 주변 건물 높이·동 배치 실측 자료가
// 없으므로 조망은 층 위치·건폐율 같은 간접 근거로만 말하고, 일조는
// 태양 위치 계산 근사(앞동 차폐 미반영)임을 화면 고지와 함께 쓴다.

export type OrientationKey =
  | "북향"
  | "북동향"
  | "동향"
  | "남동향"
  | "남향"
  | "남서향"
  | "서향"
  | "북서향";

/** 거실 창이 바라보는 방위각(도, 북=0, 시계 방향). */
export const ORIENTATION_AZIMUTH: Record<OrientationKey, number> = {
  북향: 0,
  북동향: 45,
  동향: 90,
  남동향: 135,
  남향: 180,
  남서향: 225,
  서향: 270,
  북서향: 315,
};

export const ORIENTATION_KEYS = Object.keys(
  ORIENTATION_AZIMUTH,
) as OrientationKey[];

/** "남동향", "남향(거실 기준)" 같은 입력에서 향을 읽는다. 못 읽으면 null. */
export function parseOrientation(
  text: string | null | undefined,
): OrientationKey | null {
  if (!text) return null;
  const compact = text.replace(/\s/g, "");
  // 두 글자 향(남동향 등)을 한 글자 향(동향)보다 먼저 본다.
  for (const key of [
    "북동향",
    "남동향",
    "남서향",
    "북서향",
    "북향",
    "동향",
    "남향",
    "서향",
  ] as OrientationKey[]) {
    if (compact.includes(key)) return key;
  }
  return null;
}

export type FloorBand = "low" | "mid" | "high";

export interface FloorInfo {
  /** 해당 층. "저층"처럼 숫자가 없으면 null. */
  floor: number | null;
  /** 전체 층수(최고층). 모르면 null. */
  total: number | null;
  band: FloorBand | null;
}

/**
 * "3층/7층", "저층/14층", "5층" 같은 층 표기를 읽는다.
 * 밴드: 전체의 아래 1/3 저층, 위 1/3 고층 (전체 3층 이하는 층수 자체로).
 */
export function parseFloor(text: string | null | undefined): FloorInfo {
  const empty: FloorInfo = { floor: null, total: null, band: null };
  if (!text) return empty;
  const compact = text.replace(/\s/g, "");
  const pair = compact.match(/^(?:(\d+)층|(저층|중층|고층))(?:\/(\d+)층)?/);
  if (!pair) {
    const totalOnly = compact.match(/^(\d+)층$/);
    return totalOnly
      ? { floor: null, total: Number(totalOnly[1]), band: null }
      : empty;
  }
  const floor = pair[1] ? Number(pair[1]) : null;
  const total = pair[3] ? Number(pair[3]) : null;
  let band: FloorBand | null =
    pair[2] === "저층" ? "low" : pair[2] === "중층" ? "mid" : pair[2] === "고층" ? "high" : null;
  if (!band && floor !== null) band = floorBand(floor, total);
  return { floor, total, band };
}

export function floorBand(
  floor: number,
  total: number | null,
): FloorBand {
  if (total !== null && total >= 6) {
    const ratio = floor / total;
    if (ratio <= 1 / 3) return "low";
    if (ratio >= 2 / 3) return "high";
    return "mid";
  }
  if (floor <= 2) return "low";
  if (floor >= 10) return "high";
  return "mid";
}

const RAD = Math.PI / 180;

/**
 * 태양 위치 근사 (Cooper 적위 + 균시차 근사). 방위각은 북=0 시계 방향,
 * 고도는 지평선 위 각도. 분 단위 정밀도가 아니라 시간 단위 근사다.
 * @param dayOfYear 1월 1일=1
 * @param kstHour 한국 표준시 시각(소수 허용)
 */
export function sunPosition(
  lat: number,
  lng: number,
  dayOfYear: number,
  kstHour: number,
): { azimuthDeg: number; altitudeDeg: number } {
  const declination =
    23.45 * Math.sin(RAD * ((360 / 365) * (284 + dayOfYear)));
  // 균시차(분) 근사
  const b = RAD * ((360 / 365) * (dayOfYear - 81));
  const equationOfTimeMin =
    9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  // 태양시: 표준시 + 균시차 + 경도 보정(한국 표준 경선 135도)
  const solarHour = kstHour + equationOfTimeMin / 60 + (4 * (lng - 135)) / 60;
  const hourAngle = 15 * (solarHour - 12);
  const latR = lat * RAD;
  const declR = declination * RAD;
  const hourR = hourAngle * RAD;
  const altitude = Math.asin(
    Math.sin(latR) * Math.sin(declR) +
      Math.cos(latR) * Math.cos(declR) * Math.cos(hourR),
  );
  const azimuthFromSouth = Math.atan2(
    Math.sin(hourR),
    Math.cos(hourR) * Math.sin(latR) - Math.tan(declR) * Math.cos(latR),
  );
  const azimuthDeg = (azimuthFromSouth / RAD + 180 + 360) % 360;
  return { azimuthDeg, altitudeDeg: altitude / RAD };
}

/**
 * 창 방향으로 직사광이 드는 시간 근사. 태양 방위각이 창 방위 ±60도 안에
 * 있고 고도가 0보다 높으면 든다고 본다. 앞동·지형 차폐는 반영하지 않는다.
 */
export function directSunHours(
  lat: number,
  lng: number,
  facingAzimuthDeg: number,
  dayOfYear: number,
): number {
  let minutes = 0;
  for (let hour = 5; hour <= 20; hour += 1 / 6) {
    const sun = sunPosition(lat, lng, dayOfYear, hour);
    if (sun.altitudeDeg <= 0) continue;
    const diff = Math.abs(((sun.azimuthDeg - facingAzimuthDeg + 540) % 360) - 180);
    if (diff <= 60) minutes += 10;
  }
  return Math.round((minutes / 60) * 10) / 10;
}

export type JudgeTone = "ok" | "mid" | "warn" | "unknown";

export interface JudgeRow {
  key: "view" | "sun" | "noise";
  label: string;
  chip: string;
  tone: JudgeTone;
  /** 근거 한 줄 (데이터 명사형). */
  basis: string;
}

export interface ViewJudgeInput {
  orientation: OrientationKey | null;
  floor: number | null;
  totalFloor: number | null;
  /** 건폐율 %. 모르면 null. */
  buildingCoverageRatio: number | null;
  households: number | null;
  buildings: number | null;
  /** 최근접 역 도보 분. 모르면 null. */
  stationWalkMin: number | null;
  lat: number | null;
  lng: number | null;
}

export interface ViewJudgeResult {
  /** 결론 한 줄 (설명 해요체). */
  conclusion: string;
  rows: JudgeRow[];
  /** 동지·춘분 직사광 근사 시간. 좌표·향이 없으면 null. */
  sunHours: { winter: number; equinox: number } | null;
}

const WINTER_SOLSTICE = 355; // 12월 21일
const EQUINOX = 80; // 3월 21일

function judgeSun(input: ViewJudgeInput): {
  row: JudgeRow;
  hours: ViewJudgeResult["sunHours"];
  short: string;
  conn: string;
} {
  const { orientation, lat, lng, floor, totalFloor } = input;
  if (!orientation) {
    return {
      row: {
        key: "sun",
        label: "일조",
        chip: "확인 필요",
        tone: "unknown",
        basis: "향 정보 없음 · 매물 향 확인 후 판정 가능",
      },
      hours: null,
      short: "일조는 향을 확인해야 해요",
      conn: "일조는 향을 확인해야 하고",
    };
  }
  const azimuth = ORIENTATION_AZIMUTH[orientation];
  const hours =
    lat !== null && lng !== null
      ? {
          winter: directSunHours(lat, lng, azimuth, WINTER_SOLSTICE),
          equinox: directSunHours(lat, lng, azimuth, EQUINOX),
        }
      : null;
  const band = floor !== null ? floorBand(floor, totalFloor) : null;
  const lowFloorNote =
    band === "low" ? " · 저층은 앞동 차폐 여부 현장 확인" : "";
  const hoursNote = hours
    ? ` · 동지 직사광 약 ${hours.winter}시간 · 춘분 약 ${hours.equinox}시간 (앞동 차폐 미반영 근사)`
    : " · 좌표가 없어 직사광 시간은 계산하지 않음";

  if (orientation === "남향" || orientation === "남동향" || orientation === "남서향") {
    const afternoon =
      orientation === "남동향"
        ? "오전 중심, 오후 약함"
        : orientation === "남서향"
          ? "오후 중심, 오전 약함"
          : "한낮 중심";
    return {
      row: {
        key: "sun",
        label: "일조",
        chip: band === "low" ? "보통" : "트임",
        tone: band === "low" ? "mid" : "ok",
        basis: `${orientation} · ${afternoon}${hoursNote}${lowFloorNote}`,
      },
      hours,
      short:
        orientation === "남동향"
          ? "일조는 오전이 강하고 오후가 약해요"
          : orientation === "남서향"
            ? "일조는 오후가 강하고 오전이 약해요"
            : "일조는 한낮 중심으로 트였어요",
      conn:
        orientation === "남동향"
          ? "일조는 오전이 강하고 오후가 약하고"
          : orientation === "남서향"
            ? "일조는 오후가 강하고 오전이 약하고"
            : "일조는 한낮 중심으로 트였고",
    };
  }
  if (orientation === "동향") {
    return {
      row: {
        key: "sun",
        label: "일조",
        chip: "오전만",
        tone: "mid",
        basis: `동향 · 아침 햇빛 중심, 오후 직사광 없음${hoursNote}${lowFloorNote}`,
      },
      hours,
      short: "일조는 아침만 들고 오후는 약해요",
      conn: "일조는 아침만 들고 오후는 약하고",
    };
  }
  if (orientation === "서향") {
    return {
      row: {
        key: "sun",
        label: "일조",
        chip: "오후만",
        tone: "mid",
        basis: `서향 · 오후 햇빛 중심, 여름 오후 과열 확인${hoursNote}${lowFloorNote}`,
      },
      hours,
      short: "일조는 오후만 들고 여름 과열을 봐야 해요",
      conn: "일조는 오후만 들고 여름 과열을 봐야 하고",
    };
  }
  return {
    row: {
      key: "sun",
      label: "일조",
      chip: "약함",
      tone: "warn",
      basis: `${orientation} · 직사광 거의 없음, 결로·곰팡이 확인${hoursNote}`,
    },
    hours,
    short: "일조는 약한 편이에요",
    conn: "일조는 약한 편이고",
  };
}

function judgeView(input: ViewJudgeInput): { row: JudgeRow; short: string; conn: string } {
  const { floor, totalFloor, buildingCoverageRatio, households, buildings } =
    input;
  const densityNote =
    households !== null && buildings !== null && buildings > 0
      ? ` · ${buildings}개동 ${households.toLocaleString("ko-KR")}세대`
      : "";
  const coverageNote =
    buildingCoverageRatio !== null
      ? ` · 건폐율 ${Math.round(buildingCoverageRatio)}%`
      : "";
  if (floor === null) {
    return {
      row: {
        key: "view",
        label: "조망",
        chip: "확인 필요",
        tone: "unknown",
        basis: `층 정보 없음${totalFloor ? ` · 최고 ${totalFloor}층` : ""}${coverageNote}${densityNote} · 앞동 간격·주변 건물 높이 미확인`,
      },
      short: "조망은 층을 확인해야 해요",
      conn: "조망은 층을 확인해야 하고",
    };
  }
  const band = floorBand(floor, totalFloor);
  const floorNote = totalFloor
    ? `${floor}층/${totalFloor}층`
    : `${floor}층 · 최고층 미확인`;
  if (band === "high") {
    return {
      row: {
        key: "view",
        label: "조망",
        chip: "트일 가능성",
        tone: "ok",
        basis: `${floorNote} · 높은 층이라 앞동 위로 트일 가능성${coverageNote}${densityNote} · 주변 고층 건물은 미확인`,
      },
      short: "조망은 높은 층이라 트일 가능성이 커요",
      conn: "조망은 높은 층이라 트일 가능성이 크고",
    };
  }
  if (band === "low") {
    return {
      row: {
        key: "view",
        label: "조망",
        chip: "가림 가능성",
        tone: "warn",
        basis: `${floorNote} · 저층이라 앞동·나무·주차장에 가릴 가능성${coverageNote}${densityNote} · 창 앞 간격 현장 확인`,
      },
      short: "조망은 저층이라 앞동에 가릴 수 있어요",
      conn: "조망은 저층이라 앞동에 가릴 수 있고",
    };
  }
  return {
    row: {
      key: "view",
      label: "조망",
      chip: "보통",
      tone: "mid",
      basis: `${floorNote} · 중간 층이라 앞동 높이·간격에 따라 갈림${coverageNote}${densityNote}`,
    },
    short: "조망은 앞동 간격에 따라 갈려요",
    conn: "조망은 앞동 간격에 따라 갈리고",
  };
}

function judgeNoise(input: ViewJudgeInput): { row: JudgeRow; short: string; conn: string } {
  const { stationWalkMin, floor, totalFloor } = input;
  const band = floor !== null ? floorBand(floor, totalFloor) : null;
  const points: string[] = [];
  if (stationWalkMin !== null && stationWalkMin <= 5) {
    points.push(`역 도보 ${stationWalkMin}분 · 유동 인구·역 주변 소음 확인`);
  }
  if (band === "low") {
    points.push("저층 · 도로·놀이터·주차장 소음 확인");
  }
  if (points.length > 0) {
    return {
      row: {
        key: "noise",
        label: "소음",
        chip: "확인 포인트",
        tone: "mid",
        basis: points.join(" · "),
      },
      short: "소음은 현장에서 한 번 들어봐야 해요",
      conn: "소음은 현장에서 한 번 들어봐야 하고",
    };
  }
  if (stationWalkMin === null && floor === null) {
    return {
      row: {
        key: "noise",
        label: "소음",
        chip: "확인 필요",
        tone: "unknown",
        basis: "역 거리·층 정보 없음 · 도로·철도 인접 여부 미확인",
      },
      short: "소음은 현장 확인이 필요해요",
      conn: "소음은 현장 확인이 필요하고",
    };
  }
  const basisParts: string[] = [];
  if (stationWalkMin !== null) basisParts.push(`역 도보 ${stationWalkMin}분`);
  if (floor !== null) basisParts.push(`${floor}층`);
  basisParts.push("도로·철도 인접 여부는 미확인");
  return {
    row: {
      key: "noise",
      label: "소음",
      chip: "보통",
      tone: "mid",
      basis: basisParts.join(" · "),
    },
    short: "소음은 도로 인접 여부만 확인하면 돼요",
    conn: "소음은 도로 인접 여부만 확인하면 되고",
  };
}

/** 조망·일조·소음 판정. 결론은 해요체 한 줄, 근거는 명사형. */
export function judgeViewSunNoise(input: ViewJudgeInput): ViewJudgeResult {
  const sun = judgeSun(input);
  const view = judgeView(input);
  const noise = judgeNoise(input);
  // 결론 한 줄: 일조를 먼저, 조망을 이어서. 둘 다 미확인이면 그 사실을.
  let conclusion: string;
  if (sun.row.tone === "unknown" && view.row.tone === "unknown") {
    conclusion = "향·층 정보가 없어 조망·일조는 현장 확인이 필요해요.";
  } else if (sun.row.tone === "unknown") {
    conclusion = `${view.conn}, ${sun.short}.`;
  } else {
    conclusion = `${sun.conn}, ${view.short}.`;
  }
  return {
    conclusion,
    rows: [view.row, sun.row, noise.row],
    sunHours: sun.hours,
  };
}
