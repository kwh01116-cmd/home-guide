// 정보 연결층 ④: 입력칸 주소 왕복 + 레지스트리 완전성.
// '?' 칩과 '해결' 칩이 가리키는 필드가 모두 실제로 존재해야 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRoute, routeHash } from "../src/route.ts";
import {
  INPUT_TARGETS,
  ME_FIELDS,
  ME_SHEETS,
  inputTarget,
  isMeField,
  meSheetOfField,
} from "../src/ontology/inputs.ts";
import { REASON_LINKS } from "../src/ontology/reasons.ts";
import { GUIDE_CROSS_REFS, crossRefsFor } from "../src/guideCrossRefs.ts";
import { DEFAULT_CONDITIONS, diagnose } from "../src/calc.ts";
import { candidateFitAxes, guideFit, searchStations } from "../src/fit.ts";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const canonical = (hash) => {
  const route = parseRoute(hash);
  return routeHash(route.tab, route.candidateId, route);
};

test("내 정보 시트·필드 주소 왕복: 등록된 필드 전부", () => {
  for (const sheet of ME_SHEETS) {
    assert.equal(routeHash("me", null, { meSheet: sheet }), `#/me/${sheet}`);
    const sheetRoute = parseRoute(`#/me/${sheet}`);
    assert.equal(sheetRoute.tab, "me");
    assert.equal(sheetRoute.meSheet, sheet);
    assert.equal(sheetRoute.meField, null);
    for (const field of ME_FIELDS[sheet]) {
      const hash = routeHash("me", null, { meSheet: sheet, meField: field });
      assert.equal(hash, `#/me/${sheet}/${field}`);
      const route = parseRoute(hash);
      assert.equal(route.meSheet, sheet, hash);
      assert.equal(route.meField, field, hash);
      assert.equal(canonical(hash), hash);
      // 레지스트리도 같은 시트·필드로 해소된다
      assert.deepEqual(inputTarget(`input:${field}`), {
        kind: "me",
        sheet,
        field,
      });
      assert.equal(meSheetOfField(field), sheet);
    }
  }
  assert.equal(canonical("#/me"), "#/me");
});

test("모르는 시트·필드는 canonicalize된다", () => {
  // 모르는 시트 → 내 정보 탭
  assert.equal(parseRoute("#/me/bogus").meSheet, null);
  assert.equal(canonical("#/me/bogus"), "#/me");
  assert.equal(canonical("#/me/bogus/homeCount"), "#/me");
  // 시트는 맞고 필드만 모르면 → 시트 주소
  const route = parseRoute("#/me/qual/noSuchField");
  assert.equal(route.meSheet, "qual");
  assert.equal(route.meField, null);
  assert.equal(canonical("#/me/qual/noSuchField"), "#/me/qual");
  // 다른 시트의 필드도 이 시트에선 모르는 필드다
  assert.equal(canonical("#/me/money/homeCount"), "#/me/money");
  assert.equal(canonical("#/me/qual/cashMan"), "#/me/qual");
  // 뒤에 붙은 여분 구간은 버린다
  assert.equal(canonical("#/me/qual/homeCount/extra"), "#/me/qual/homeCount");
  // routeHash도 모르는 필드를 만들지 않는다
  assert.equal(
    routeHash("me", null, { meSheet: "qual", meField: "cashMan" }),
    "#/me/qual",
  );
  assert.equal(isMeField("qual", "homeCount"), true);
  assert.equal(isMeField("money", "homeCount"), false);
});

test("후보 전용면적 주소: 후보 속성으로 왕복하고 모르는 필드는 상세로", () => {
  const hash = routeHash("find", "custom-1", { candidateField: "areaSqm" });
  assert.equal(hash, "#/find/custom-1/areaSqm");
  const route = parseRoute(hash);
  assert.equal(route.candidateId, "custom-1");
  assert.equal(route.candidateField, "areaSqm");
  assert.equal(canonical(hash), hash);
  assert.equal(canonical("#/find/custom-1/bogus"), "#/find/custom-1");
  assert.equal(canonical("#/find/custom-1"), "#/find/custom-1");
  // input:exclusiveAreaSqm은 내 정보가 아니라 후보 속성이다
  assert.deepEqual(inputTarget("input:exclusiveAreaSqm"), {
    kind: "candidate",
    field: "areaSqm",
  });
  assert.equal(meSheetOfField("exclusiveAreaSqm"), null);
});

test("판정 사유 '해결' 입력칸이 전부 레지스트리로 해소된다", () => {
  const inputs = new Set(
    Object.values(REASON_LINKS).flatMap((link) => link.inputs),
  );
  assert.ok(inputs.size >= 8, `해결 입력칸 ${inputs.size}개`);
  for (const input of inputs) {
    const target = inputTarget(input);
    assert.ok(target, `${input} 레지스트리에 없음`);
    if (target.kind === "me") {
      assert.ok(isMeField(target.sheet, target.field), input);
      assert.equal(
        routeHash("me", null, { meSheet: target.sheet, meField: target.field }),
        `#/me/${target.sheet}/${target.field}`,
      );
    } else {
      assert.equal(input, "input:exclusiveAreaSqm");
      assert.equal(target.field, "areaSqm");
    }
  }
  // 레지스트리의 모든 항목은 실제 주소가 된다
  for (const [id, target] of Object.entries(INPUT_TARGETS)) {
    assert.match(id, /^input:[A-Za-z][A-Za-z0-9]*$/, id);
    if (target.kind === "me") assert.ok(isMeField(target.sheet, target.field), id);
  }
});

const STATIONS = [
  ["강남", "2호선", 37.49805, 127.02795],
  ["여의도", "5호선", 37.521678, 126.924318],
];
const CANDIDATE = {
  id: "a",
  name: "예시 단지",
  address: "관악구 봉천동",
  priceMan: 56_500,
  rooms: 3,
  builtYear: 1994,
  households: 107,
  lat: 37.481,
  lng: 126.953,
  coordPrecision: "exact",
};
const guideArgs = (fit) => ({
  conditions: DEFAULT_CONDITIONS,
  ceilingMan: diagnose(DEFAULT_CONDITIONS).ceilingMan,
  regionLabel: "서울 관악구",
  candidateKind: "예시 후보",
  candidates: [CANDIDATE],
  fit,
  stations: STATIONS,
  now: new Date("2026-12-16T12:00:00+09:00"),
});
const candidateArgs = (fit) => ({
  conditions: DEFAULT_CONDITIONS,
  candidate: CANDIDATE,
  fit,
  stations: STATIONS,
  recommendedPathId: null,
  inChosenRegion: true,
  regionLabel: "서울 관악구",
  now: new Date("2026-12-16T12:00:00+09:00"),
});

test("'?' 칩은 비어 있는 쪽 필드를 가리킨다 (홈·후보 상세 공통)", () => {
  const [mine] = searchStations(STATIONS, "강남");
  const [spouse] = searchStations(STATIONS, "여의도");
  const cases = [
    [{}, "input:workMine"],
    [{ workMine: mine }, "input:workSpouse"],
    [{ workSpouse: spouse }, "input:workMine"],
  ];
  for (const [fit, expected] of cases) {
    for (const axes of [
      guideFit(guideArgs(fit)).axes,
      candidateFitAxes(candidateArgs(fit)),
    ]) {
      const work = axes.find((a) => a.id === "work");
      assert.ok(work.actionLabel, "직장역 칩이 있어야 한다");
      assert.equal(work.actionInput, expected);
      assert.deepEqual(inputTarget(work.actionInput), {
        kind: "me",
        sheet: "qual",
        field: expected.slice("input:".length),
      });
    }
  }
  // 혼인신고 축
  for (const axes of [
    guideFit(guideArgs({})).axes,
    candidateFitAxes(candidateArgs({})),
  ]) {
    const timing = axes.find((a) => a.id === "timing");
    assert.equal(timing.actionLabel, "혼인신고 여부 넣기");
    assert.equal(timing.actionInput, "input:marriageRegistered");
    assert.deepEqual(inputTarget(timing.actionInput), {
      kind: "me",
      sheet: "qual",
      field: "marriageRegistered",
    });
  }
  // actionLabel이 있는 축은 전부 해소되는 actionInput을 가진다
  for (const fit of [{}, { workMine: mine }, { workSpouse: spouse }]) {
    for (const axis of guideFit(guideArgs(fit)).axes) {
      if (axis.actionLabel) assert.ok(inputTarget(axis.actionInput), axis.id);
    }
  }
});

test("jeonse-alt '해결' 칩은 자격 시트 주소로 간다", () => {
  const [ref] = crossRefsFor("jeonse-alt");
  assert.equal(ref.kind, "me-qual");
  assert.equal(ref.sheet, "qual");
  assert.ok(ME_SHEETS.includes(ref.sheet));
  assert.equal(routeHash("me", null, { meSheet: ref.sheet }), "#/me/qual");
  assert.equal(GUIDE_CROSS_REFS.length, 10);
  // TODO 잔재 없이 App이 시트 주소로 이동한다
  const app = read("src/App.tsx");
  assert.ok(!app.includes("TODO(④"), "App TODO(④) 잔존");
  assert.ok(!read("src/guideCrossRefs.ts").includes("TODO(④"));
  assert.match(app, /navigate\("me", null, \{ meSheet: "qual" \}\)/);
});

test("등록된 필드마다 화면 앵커가 있다 (소스 검사)", () => {
  const app = read("src/App.tsx");
  const fitUi = read("src/fitUi.tsx");
  const detail = read("src/detail.tsx");
  const anchors = new Set();
  for (const src of [app, fitUi, detail]) {
    for (const m of src.matchAll(/data-input-field="([A-Za-z][A-Za-z0-9]*)"/g)) {
      anchors.add(m[1]);
    }
    // AmountField 부품 prop 형태 (dataField="..." → data-input-field 렌더링)
    for (const m of src.matchAll(/dataField="([A-Za-z][A-Za-z0-9]*)"/g)) {
      anchors.add(m[1]);
    }
    // 스펙 행 값 앵커 prop으로 넘기는 형태(areaAnchor={{ "data-input-field": ... }})
    for (const m of src.matchAll(/"data-input-field":\s*"([A-Za-z][A-Za-z0-9]*)"/g)) {
      anchors.add(m[1]);
    }
  }
  // 숫자 필드는 optField/reqField가 key로 앵커를 단다
  // (AmountField 부품이 dataField prop을 data-input-field로 렌더링)
  assert.match(app, /dataField=\{key\}/);
  assert.match(read("src/amountField.tsx"), /data-input-field=\{p\.dataField\}/);
  for (const m of app.matchAll(/(?:optField|reqField)\(\s*"([A-Za-z][A-Za-z0-9]*)"/g)) {
    anchors.add(m[1]);
  }
  // 직장역 선택기는 field prop으로 앵커를 단다
  assert.match(fitUi, /data-input-field=\{field\}/);
  for (const m of fitUi.matchAll(/\bfield="([A-Za-z][A-Za-z0-9]*)"/g)) {
    anchors.add(m[1]);
  }
  for (const sheet of ME_SHEETS) {
    for (const field of ME_FIELDS[sheet]) {
      assert.ok(anchors.has(field), `${sheet}/${field} 앵커 없음`);
    }
  }
  // 후보 전용면적 표시 위치 앵커
  assert.ok(anchors.has("areaSqm"), "detail areaSqm 앵커 없음");
  // 앵커가 레지스트리 밖 필드를 가리키지 않는다(areaSqm은 후보 속성)
  const registered = new Set([...Object.values(ME_FIELDS).flat(), "areaSqm"]);
  for (const anchor of anchors) {
    assert.ok(registered.has(anchor), `미등록 앵커 ${anchor}`);
  }
});

test("초안→적용 흐름 문구와 적용 바가 남아 있다", () => {
  const app = read("src/App.tsx");
  assert.match(app, /바꾼 값은 아래 적용 버튼을 눌러야 반영돼요/);
  assert.match(app, /이 조건 적용하기/);
  // 시트 열림은 주소가 정하고, 행 클릭(열기)은 주소 이동이다
  assert.match(app, /const meSheet = p\.sheet/);
  assert.match(app, /onSheetChange=\{\(sheet\) =>/);
});

test("내 정보 시트 닫기는 히스토리를 쌓지 않는다 (뒤로가기 재열림 방지)", () => {
  const app = read("src/App.tsx");
  // 닫기(null)는 navigate가 아니라 closeMeSheet(replaceState)로 간다.
  // navigate로 닫으면 #/me가 새로 쌓여 뒤로가기가 #/me/<시트>로 돌아간다.
  assert.match(
    app,
    /sheet \? navigate\("me", null, \{ meSheet: sheet \}\) : closeMeSheet\(\)/,
  );
  assert.ok(
    !app.includes('navigate("me", null, { meSheet: sheet })\n            }'),
    "닫기까지 navigate로 가는 옛 배선 잔존",
  );
  const close = app.match(/const closeMeSheet = \(\) => \{([\s\S]*?)\n  \};/);
  assert.ok(close, "closeMeSheet 없음");
  assert.match(close[1], /setMeSheet\(null\)/);
  assert.match(close[1], /setMeField\(null\)/);
  assert.match(
    close[1],
    /window\.history\.replaceState\(null, "", routeHash\("me"\)\)/,
  );
  assert.equal(routeHash("me"), "#/me");
});
