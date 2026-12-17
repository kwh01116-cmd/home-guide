// 정보 연결층 ④: 입력칸 주소 레지스트리.
// input ID(①에서 정한 이름은 그대로) → 화면 주소(내 정보 시트·필드 또는
// 후보 속성). '해결' 칩과 상황 축 '?' 칩은 이 표만 보고 이동하므로,
// 필드가 어느 시트에 있는지는 여기 한 곳에서만 정한다.
// JSX 없는 순수 모듈이라 route.ts와 node 테스트가 같이 쓴다.

/** 내 정보 시트. 주소는 #/me/<시트> 또는 #/me/<시트>/<필드>. */
export type MeSheet = "money" | "situation" | "qual";

export const ME_SHEETS: MeSheet[] = ["money", "situation", "qual"];

/**
 * 시트별 주소로 지정할 수 있는 필드. 이름은 Conditions·FitInput 필드명
 * 그대로이고, 화면 앵커(data-input-field)도 같은 이름을 쓴다.
 * 전제 칩(지역·규제·생애최초·서민)처럼 한 줄을 여럿이 나눠 쓰는 토글과
 * 포함/제외 토글은 개별 주소가 없어 넣지 않았다.
 */
export const ME_FIELDS: Record<MeSheet, string[]> = {
  money: [
    "cashMan",
    "jeonseReturnMan",
    "homeSaleNetMan",
    "incomeMan",
    "incomeType",
    "spouseIncomeMan",
    "existingDebtMan",
    "monthlySavingMan",
    "existingDebtType",
    "existingDebtLimitMan",
    "bangGongjeExempt",
    "bangGongjeRooms",
    "hasJeonseLoan",
  ],
  situation: ["userType"],
  qual: [
    "workMine",
    "workSpouse",
    "marriageRegistered",
    "jeonseExpiry",
    "childbirthPlan",
    "marriageStatus",
    "marriageYears",
    "ageYears",
    "combinedIncomeMan",
    "netAssetsMan",
    "homeCount",
    "newlywed",
    "childCount",
    "temporaryTwoHome",
    "dualIncome",
  ],
};

export function isMeSheet(value: string | null | undefined): value is MeSheet {
  return value === "money" || value === "situation" || value === "qual";
}

export function isMeField(sheet: MeSheet, field: string | null | undefined): boolean {
  return field != null && ME_FIELDS[sheet].includes(field);
}

/** 필드가 속한 시트. 어느 시트에도 없으면 null. */
export function meSheetOfField(field: string): MeSheet | null {
  for (const sheet of ME_SHEETS) {
    if (ME_FIELDS[sheet].includes(field)) return sheet;
  }
  return null;
}

/**
 * 입력칸이 사는 곳. 대부분 내 정보 시트지만, 전용면적은 Conditions가
 * 아니라 후보 속성(areaSqm)이라 후보 상세 주소(#/find/<후보>/areaSqm)로
 * 간다. 상세는 표시만 하고 편집은 후보 추가 폼에 있다.
 */
export type InputTarget =
  | { kind: "me"; sheet: MeSheet; field: string }
  | { kind: "candidate"; field: "areaSqm" };

const meTarget = (sheet: MeSheet, field: string): InputTarget => ({
  kind: "me",
  sheet,
  field,
});

/**
 * input ID → 주소. ① REASON_LINKS의 inputs와 상황 축 '?' 칩이 가리키는
 * 필드(workMine·workSpouse·marriageRegistered)를 모두 담는다.
 * 나머지 시트 필드도 같은 규칙으로 등록해 주소가 전부 해소되게 한다.
 */
export const INPUT_TARGETS: Record<string, InputTarget> = {
  ...Object.fromEntries(
    ME_SHEETS.flatMap((sheet) =>
      ME_FIELDS[sheet].map((field) => [`input:${field}`, meTarget(sheet, field)]),
    ),
  ),
  // 후보 속성이다. 내 정보 시트에 이 입력칸은 없다.
  "input:exclusiveAreaSqm": { kind: "candidate", field: "areaSqm" },
};

export function inputTarget(inputId: string): InputTarget | null {
  return INPUT_TARGETS[inputId] ?? null;
}
