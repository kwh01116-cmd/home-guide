// 전세대출 계산기 — 방법 탭 전세 경로. 정책상품과 은행을 한 번에 비교한다.
// 규칙·숫자는 src/jeonseCalc.ts 순수 함수가 단일 원천이고 여기서는
// 입력을 받고 결과를 보여주기만 한다. 현금·소득·자격은 내 정보와 같은 값을
// 읽고 쓰고, 보증금·집 위치·우대는 이 계산에만 쓴다(src/qualSync.ts).
import { useId, useRef, useState, type ReactNode } from "react";
import { resolveConditions, type Conditions } from "./calc";
import {
  calcInputOf,
  cashParts,
  changedConditions,
  conditionsWithQual,
  emptyCalcEdits,
  marriageYearsFrom,
  type CalcEdits,
  type ExampleField,
  type HouseEdit,
  type LoanEdit,
  type QualPatch,
} from "./qualSync";
import {
  evaluateJeonseCalc,
  formatManWon,
  JEONSE_CALC_AS_OF,
  todayInKorea,
  type JeonseCalcInput,
  type JeonseCalcResult,
  type JeonsePreferentialInput,
  type JeonseProductResult,
  type JeonseRegion,
} from "./jeonseCalc";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";
import { Fold } from "./ui";
import { formatDateKoYear, formatWonRounded } from "./format";

/** 심사 전 금액이라 원 단위까지 적지 않는다: 611,325원 → "61만원" (format.ts) */
const won = formatWonRounded;
/** "3억 4,500만원"이 억과 만 사이에서 줄바꿈되지 않게 */
const oneLine = (text: string) => text.replace(/(\d억) (?=\d)/g, "$1\u00a0");

function Range({
  value,
  format,
}: {
  value: [number, number];
  format: (n: number) => string;
}) {
  if (value[0] === value[1]) return <span className="nowrap">{format(value[0])}</span>;
  return (
    <>
      <span className="nowrap">{format(value[0])}</span>~<wbr />
      <span className="nowrap">{format(value[1])}</span>
    </>
  );
}

function Choice<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  options: { label: string; value: T }[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="jcalc-field" role="group" aria-labelledby={id}>
      <p className="fx-fixed-label" id={id}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </p>
      <div className="chip-row">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`chip ${value === o.value ? "on" : ""}`}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function DateField({
  label,
  hint,
  value,
  min,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="jcalc-field">
      <label className="fx-fixed-label" htmlFor={id}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
      <input
        id={id}
        type="date"
        lang="ko"
        className="jcalc-date"
        value={value}
        min={min}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

type PrefFlag =
  | "electronicContract"
  | "basicLivingOrNearPoor"
  | "singleParent"
  | "vulnerableHousehold"
  | "wolseStablePayer"
  | "applyAtMost30Percent"
  | "youthSmeWorker";

/** "전자계약·30%"처럼 붙여 쓴 "·"는 뒤에서만 줄이 바뀌게 한다 */
const dot = (text: string) => text.replace(/(\S)·(?=\S)/g, "$1\u2060·\u200b");

/** 우대금리 조건. explain은 뜻(해요체 한 줄), terms·note는 조건과 확인 필요 사항 */
type Preferential = {
  key: PrefFlag;
  /** one: 여럿이어도 가장 큰 하나만, add: 더해짐 */
  group: "one" | "add";
  label: string;
  explain: string;
  terms: string;
  note?: string;
};

const PREFERENTIAL: Preferential[] = [
  {
    key: "basicLivingOrNearPoor",
    group: "one",
    label: "기초·차상위계층",
    explain: "기초생활 수급자이거나 차상위계층 확인서를 받는 가구예요",
    terms: "부부합산 소득 4,000만원 이하 · 일반·청년 상품",
  },
  {
    key: "singleParent",
    group: "one",
    label: "한부모가구",
    explain: "한부모가족 확인서를 받은 가구예요",
    terms: "소득 5,000만원 이하 · 일반·청년 상품",
    note: "확인서가 없어도 만 6세 이하 자녀와 6개월 이상 같이 사는 부자·모자가구는 해당돼요.",
  },
  {
    key: "vulnerableHousehold",
    group: "one",
    label: "장애인·노인부양·다문화·고령자",
    explain: "넷 중 하나에 해당하는 가구예요",
    terms: "장애인증명서·가족관계증명서 등 · 일반·청년 상품",
    note: "나이 등 세부 기준은 은행 확인이 필요해요.",
  },
  {
    key: "electronicContract",
    group: "add",
    label: "부동산 전자계약",
    explain: "종이 대신 국토교통부 전자계약 시스템으로 임대차계약을 한 경우예요",
    terms: "2026년 12월 31일 접수까지 · 첫 대출 기간만",
  },
  {
    key: "wolseStablePayer",
    group: "add",
    label: "월세대출 성실납부자",
    explain: "주택도시기금의 주거안정 월세대출을 성실하게 갚아 온 경우예요",
    terms: "일반·청년 상품",
    note: "인정 기준은 은행 확인이 필요해요.",
  },
  {
    key: "applyAtMost30Percent",
    group: "add",
    label: "가능 금액의 30% 이하 대출",
    explain: "심사에서 나온 대출 가능액의 30%까지만 빌리는 경우예요",
    terms: "대출액 30%로 감소 · 필요한 현금 증가 · 4년간",
  },
  {
    key: "youthSmeWorker",
    group: "add",
    label: "중소기업 취업·창업 청년",
    explain: "중소·중견기업에 다니거나 정책기관의 창업 지원을 받는 청년이에요",
    terms: "만 34세 이하(병역 이행 시 최대 39세) · 청년 상품 · 최대 4년",
    note: "공무원·공기업·사행성 업종 재직은 제외돼요.",
  },
];

const PREF_PCT: Record<PrefFlag, string> = {
  basicLivingOrNearPoor: "1.0%p",
  singleParent: "1.0%p",
  vulnerableHousehold: "0.2%p",
  electronicContract: "0.1%p",
  wolseStablePayer: "0.2%p",
  applyAtMost30Percent: "0.2%p",
  youthSmeWorker: "0.3%p",
};

const PENDING_LABELS: [string, string][] = [
  ["순자산", "순자산"],
  ["혼인신고일", "혼인신고일"],
  ["배우자가 신청", "배우자 신청"],
  ["읍·면", "읍·면 여부"],
  ["생년월일", "생년월일"],
  ["복무기간", "병역 복무기간"],
  ["단독세대주", "단독세대주 여부"],
  ["맞벌이", "맞벌이 소득 기준"],
  ["2028-01-01", "접수일 기준"],
];

function pendingSummary(checks: string[]): string {
  if (checks.length !== 1) return `${checks.length}가지만 확인되면 조건이 맞아요`;
  const label = PENDING_LABELS.find(([key]) => checks[0].includes(key))?.[1] ?? "조건";
  return `${label}만 확인되면 조건이 맞아요`;
}

function Chip({ p }: { p: JeonseProductResult }) {
  const failed = !p.eligible && !p.needsCheck;
  return (
    <span className={`verdict ${p.eligible ? "ok" : failed ? "danger" : ""}`}>
      {p.eligible ? "조건 충족" : failed ? "불가" : "확인 필요"}
    </span>
  );
}

function Row({
  label,
  warn = false,
  children,
}: {
  label: string;
  warn?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="jcalc-row">
      <dt>{label}</dt>
      <dd className={warn ? "warn" : ""}>{children}</dd>
    </div>
  );
}

function Lines({ items }: { items: string[] }) {
  return (
    <>
      {items.map((item) => (
        <p className="jcalc-text" key={item}>{oneLine(item)}</p>
      ))}
    </>
  );
}

/** 결론 카드 맨 아래 책임 고지 */
function Notice({ bank = false }: { bank?: boolean }) {
  return (
    <div className="jcalc-notice">
      <p>앱 계산 기준 · {formatDateKoYear(JEONSE_CALC_AS_OF)} 확인</p>
      {bank && <p>금리는 한국은행 2026년 10월 평균이에요.</p>}
      <p>은행 승인 한도가 아닙니다. 실제 한도와 금리는 심사에서 정해집니다.</p>
    </div>
  );
}

/** 큰 숫자 바로 아래: 이 숫자가 줄어드는 이유 */
function Shrinks({ debtMan }: { debtMan: number }) {
  return (
    <p className="jcalc-text">
      내 소득과 기존 대출에 따라 줄어들 수 있어요
      {debtMan > 0 && (
        <>
          <br />
          기존 대출 {formatManWon(debtMan)}은 계산에 넣지 않았어요.
        </>
      )}
    </p>
  );
}

function DepositRow({ input, note }: { input: JeonseCalcInput; note: string | null }) {
  return (
    <Row label="보증금">
      {note && <span className="jcalc-tag">{note}</span>}
      <span className="nowrap">{formatManWon(input.depositMan ?? 0)}</span>
    </Row>
  );
}

/** 보증금이 어디서 온 값인지. 화면에 그대로 붙는다 */
export type JeonseSeed = {
  /** 단지 이름. 없으면 예산에서 온 값 */
  name?: string;
  depositMan: number;
  areaM2?: number;
  region: JeonseRegion;
};

/**
 * 내 현금이 필요한 현금을 채우는지. 보증기관을 몰라 한도가 범위면
 * 한쪽 기준으로만 말하지 않고 기관별로 나눠 보여준다.
 */
function CashRow({ p, input }: { p: JeonseProductResult; input: JeonseCalcInput }) {
  const cash = input.cashMan ?? 0;
  const [low, high] = p.requiredCashRangeMan.map((need) => Math.max(0, need - cash));
  const lack = (man: number) => (
    <span className="nowrap">{formatManWon(man)} 부족</span>
  );
  const byGuarantee =
    low !== high &&
    input.guaranteeType === "unknown" &&
    (p.id === "newlywed" || p.id === "general");
  return (
    <Row label="내 현금" warn={low > 0}>
      {high === 0 ? (
        "충분"
      ) : byGuarantee ? (
        <>
          <span className="jcalc-split">HUG 보증 {low === 0 ? "충분" : lack(low)}</span>
          <span className="jcalc-split warn">HF 보증 {lack(high)}</span>
        </>
      ) : low === high ? (
        lack(high)
      ) : (
        <>최대 {lack(high)}</>
      )}
    </Row>
  );
}

function LoanRows({ p, input }: { p: JeonseProductResult; input: JeonseCalcInput }) {
  return (
    <>
      <Row label="금리">연 {p.finalRatePct.toFixed(2)}%</Row>
      <Row label="매달 이자">
        약 <Range value={p.monthlyInterestRangeWon} format={won} />
      </Row>
      <Row label="필요한 현금">
        <Range value={p.requiredCashRangeMan} format={formatManWon} />
      </Row>
      <CashRow p={p} input={input} />
    </>
  );
}

/** 자격이 안 될 때 가장 가까웠던 정책상품: 걸린 조건이 가장 적은 것 */
function nearestPolicy(products: JeonseProductResult[]): JeonseProductResult | undefined {
  const order = ["newlywed", "seoul", "general", "youth", "newborn"];
  return products
    .filter((p) => p.id !== "bank")
    .sort(
      (a, b) =>
        a.failReasons.length - b.failReasons.length ||
        order.indexOf(a.id) - order.indexOf(b.id),
    )[0];
}

function Conclusion({
  result,
  input,
  depositNote,
  debtMan,
}: {
  result: JeonseCalcResult;
  input: JeonseCalcInput;
  /** 보증금이 내가 넣은 값이 아닐 때 붙는 말 */
  depositNote: string | null;
  debtMan: number;
}) {
  const picked = result.conclusion ?? result.pendingConclusion;
  const cheaper = result.cheaperAlternative;
  const pendingCheaper = result.pendingCheaperAlternative;

  if (!picked) {
    const missing = result.inputIssues.map((i) => i.replace(/^입력이 필요해요: /, ""));
    const blank = result.status === "inputError";
    const nearest = nearestPolicy(result.products);
    const bank = result.products.find((p) => p.id === "bank");
    return (
      <div className="jcalc-result" role="status">
        <h4 className="jcalc-title">
          {blank
            ? missing.length > 1
              ? `${missing.length}가지를 넣으면 계산돼요`
              : "한 가지만 넣으면 계산돼요"
            : "맞는 정책대출이 없어요"}
        </h4>
        {blank ? (
          <p className="jcalc-text">{missing.join(" · ")}</p>
        ) : (
          <>
            {nearest && (
              <>
                <p className="jcalc-label">가장 가까운 상품 · {nearest.name}</p>
                <Lines items={nearest.failReasons} />
              </>
            )}
            {bank && (
              <>
                <p className="jcalc-label">은행 전세대출로 볼 때 최대 한도</p>
                <p className="jcalc-big">
                  <Range value={bank.loanRangeMan} format={formatManWon} />
                </p>
                <Lines items={bank.checkReasons.filter((r) => !r.startsWith("은행 상품은"))} />
                <Shrinks debtMan={debtMan} />
                <dl className="jcalc-rows">
                  <DepositRow input={input} note={depositNote} />
                  <LoanRows p={bank} input={input} />
                </dl>
              </>
            )}
            <Notice bank />
          </>
        )}
      </div>
    );
  }

  const expected = !result.conclusion;
  // 정책상품은 현금이 모자라지만 은행 대출이면 닿을 때. 홈 문장과 같은 답을 준다.
  const bankFits =
    picked.cashShortfallMan > 0
      ? result.products.find(
          (p) => p.id === "bank" && p.cashShortfallMan === 0 && p.checkReasons.length === 1,
        )
      : undefined;
  return (
    <div className="jcalc-result" role="status">
      <div className="card-head">
        <h4 className="jcalc-title">{picked.name}</h4>
        <Chip p={picked} />
      </div>
      <p className="jcalc-text">
        {result.conclusion
          ? result.conclusionReason.replace(/\.$/, "")
          : pendingSummary(result.pendingCheckReasons)}
      </p>
      {expected && (
        <ul className="jcalc-todo">
          {result.pendingCheckReasons.map((r) => (
            <li key={r}>{oneLine(r)}</li>
          ))}
        </ul>
      )}
      <p className="jcalc-label">상품 최대 한도</p>
      <p className="jcalc-big">
        <Range value={picked.loanRangeMan} format={formatManWon} />
      </p>
      <Shrinks debtMan={debtMan} />
      <dl className="jcalc-rows">
        <DepositRow input={input} note={depositNote} />
        <LoanRows p={picked} input={input} />
      </dl>
      {bankFits && (
        <div className="jcalc-alt">
          <p>은행 전세대출은 한도가 더 커서 지금 현금으로도 닿아요</p>
          <p className="jcalc-alt-data">
            최대 {formatManWon(bankFits.loanMan)}
            <br />연 {bankFits.finalRatePct.toFixed(2)}% · 매달 이자 약{" "}
            {won(bankFits.monthlyInterestWon)}
          </p>
        </div>
      )}
      {cheaper && (
        <div className="jcalc-alt">
          <p>현금 {formatManWon(cheaper.extraCashMan)}이 더 있으면 더 싼 상품도 있어요</p>
          <p className="jcalc-alt-data">
            {cheaper.product.name}
            <br />연 {cheaper.product.finalRatePct.toFixed(2)}% · 매달 이자 약{" "}
            {won(cheaper.product.monthlyInterestWon)}
          </p>
        </div>
      )}
      {pendingCheaper && (
        <div className="jcalc-alt">
          <p>확인되면 더 낮은 금리도 가능해요</p>
          <p className="jcalc-alt-data">
            {pendingCheaper.name}
            <br />연 {pendingCheaper.finalRatePct.toFixed(2)}%
          </p>
          <Lines items={pendingCheaper.checkReasons} />
        </div>
      )}
      <Notice />
    </div>
  );
}

function ProductRow({ p }: { p: JeonseProductResult }) {
  const failed = !p.eligible && !p.needsCheck;
  const isBank = p.id === "bank";
  const rate = isBank
    ? "한국은행 2026년 10월 평균금리"
    : [
        `기본 ${p.baseRatePct.toFixed(2)}%`,
        p.localDiscountPct ? `지방 -${p.localDiscountPct.toFixed(1)}%p` : "",
        p.preferentialDiscountPct ? `우대 -${p.preferentialDiscountPct.toFixed(1)}%p` : "",
      ]
        .filter(Boolean)
        .join(" · ");
  return (
    <li className="jcalc-product">
      <div className="card-head">
        <strong>{p.name}</strong>
        <Chip p={p} />
      </div>
      {!failed && (
        <dl className="jcalc-rows">
          <Row label="최대 한도">
            <Range value={p.loanRangeMan} format={formatManWon} />
          </Row>
          <Row label="금리">연 {p.finalRatePct.toFixed(2)}%</Row>
          <Row label="매달 이자">
            약 <Range value={p.monthlyInterestRangeWon} format={won} />
          </Row>
        </dl>
      )}
      <Lines items={failed ? p.failReasons : p.checkReasons} />
      {p.sourceInfo.url && (
        <p className="jcalc-official">
          <a href={p.sourceInfo.url} target="_blank" rel="noreferrer">
            공식 안내 보기 ↗
          </a>{" "}
          <span>{p.sourceInfo.source} · 2026년 12월 27일 확인</span>
        </p>
      )}
      {!failed && (
        <details className="jcalc-basis">
          <summary>계산 근거 보기</summary>
          <p>{rate}</p>
          <p>
            한도 <Range value={p.loanCapRangeMan} format={formatManWon} />과 보증금{" "}
            {Math.round(p.loanRatio * 100)}% 중 작은 금액
          </p>
          <p>
            필요한 현금 <Range value={p.requiredCashRangeMan} format={formatManWon} />
          </p>
          {[...p.preferentialLines, ...p.warnings].map((line) => (
            <p key={line}>{oneLine(line)}</p>
          ))}
          <p>
            {p.sourceInfo.source} · {p.sourceInfo.basisDate} 확인
          </p>
        </details>
      )}
    </li>
  );
}

// 보증금·우대처럼 이 계산에만 쓰는 값. 다른 화면이나 다른 단지에 다녀와도
// 남아야 해서 화면 밖에 둔다. 자격 값은 여기가 아니라 conditions에 적는다.
let savedEdits: CalcEdits = emptyCalcEdits();
/** 계산기에서 처음 고치기 직전의 자격 값. 되돌리기에 쓴다 */
let origin: { conditions: Conditions; exampleFields: ExampleField[]; written: Conditions } | null =
  null;

export type JeonseCalcPanelProps = {
  conditions: Conditions;
  /** 현금·소득 중 아직 예시인 칸 */
  exampleFields: ExampleField[];
  /** 자격 값을 바꾸면 내 정보에도 바로 적는다. touched는 직접 넣은 칸 */
  onQualChange: (next: Conditions, touched: ExampleField[]) => void;
  /** 되돌리기: 자격 값과 예시 표시를 함께 돌린다 */
  onQualRestore: (conditions: Conditions, exampleFields: ExampleField[]) => void;
  /** 단지·예산에서 열었을 때의 보증금 */
  seed?: JeonseSeed;
  /** 시트처럼 제목이 이미 있는 곳에서는 뺀다 */
  hideTitle?: boolean;
};

/** 단지가 바뀌면 접힘 상태만 새로 시작한다. 넣은 값은 이어진다 */
export function JeonseCalcPanel(props: JeonseCalcPanelProps) {
  const houseKey = JSON.stringify(props.seed ?? null);
  return <Panel key={houseKey} houseKey={houseKey} {...props} />;
}

function Panel({
  conditions,
  exampleFields,
  onQualChange,
  onQualRestore,
  seed,
  hideTitle = false,
  houseKey,
}: JeonseCalcPanelProps & { houseKey: string }) {
  const today = todayInKorea();
  const c = resolveConditions(conditions);
  const [edits, setEditsState] = useState<CalcEdits>(savedEdits);
  const setEdits = (next: CalcEdits) => {
    savedEdits = next;
    setEditsState(next);
  };
  const input = calcInputOf(conditions, edits, houseKey, seed, today);
  const house = edits.house[houseKey] ?? {};
  const qualChanged = origin !== null && origin.written === conditions;
  const changed =
    qualChanged ||
    Object.keys(house).length > 0 ||
    Object.keys(edits.loan).length > 0 ||
    Object.keys(edits.blank).length > 0;

  /** 이 계산에만 쓰는 값 */
  const patchHouse = (next: HouseEdit) =>
    setEdits({ ...edits, house: { ...edits.house, [houseKey]: { ...house, ...next } } });
  const patchLoan = (next: LoanEdit) =>
    setEdits({ ...edits, loan: { ...edits.loan, ...next } });
  /** 자격 값: 내 정보·홈·방법이 같이 쓰는 conditions에 적는다 */
  const patchQual = (next: QualPatch, loan: LoanEdit = {}) => {
    const after = conditionsWithQual(conditions, next, today);
    const touched: ExampleField[] = [];
    const blank = { ...edits.blank };
    if (next.heldCashMan !== undefined) {
      delete blank.cashMan;
      if (next.heldCashMan === null) blank.cashMan = { value: null, base: c.cashMan };
      else touched.push("cashMan");
    }
    if (next.applicantIncomeMan !== undefined) {
      delete blank.incomeMan;
      // conditions의 소득 0은 "모름"과 같아서, 직접 넣은 0은 따로 둔다
      if (next.applicantIncomeMan === null) blank.incomeMan = { value: null, base: c.incomeMan };
      else {
        touched.push("incomeMan");
        if (next.applicantIncomeMan === 0) blank.incomeMan = { value: 0, base: 0 };
      }
    }
    const marriage =
      next.marriageDate !== undefined
        ? next.marriageDate
          ? { date: next.marriageDate, years: marriageYearsFrom(next.marriageDate, today) }
          : undefined
        : next.marital !== undefined && next.marital !== marital
          ? undefined
          : edits.marriage;
    setEdits({ ...edits, blank, marriage, loan: { ...edits.loan, ...loan } });
    if (Object.keys(changedConditions(conditions, after)).length === 0 && touched.length === 0)
      return;
    origin =
      origin && origin.written === conditions
        ? { ...origin, written: after }
        : { conditions, exampleFields, written: after };
    onQualChange(after, touched);
  };
  const reset = () => {
    const { [houseKey]: _dropped, ...rest } = edits.house;
    setEdits({ ...emptyCalcEdits(), house: rest });
    if (qualChanged && origin) onQualRestore(origin.conditions, origin.exampleFields);
    origin = null;
  };

  const pref = input.preferential ?? {};
  const patchPref = (next: Partial<JeonsePreferentialInput>) =>
    patchLoan({ preferential: { ...pref, ...next } });
  // 빈칸이 있으면 입력 조건을 펼친 채로 시작한다
  const [inputOpen, setInputOpen] = useState(
    () => evaluateJeonseCalc(input, today).status === "inputError",
  );
  const [detailOpen, setDetailOpen] = useState(false);
  const [prefOpen, setPrefOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  /** 접힘을 닫고 결과 카드로 올라가 한 번 표시한다 */
  const showResult = () => {
    setInputOpen(false);
    setDetailOpen(false);
    setPrefOpen(false);
    setFlash(true);
    setTimeout(
      () => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
    setTimeout(() => setFlash(false), 1500);
  };

  const single = c.marriageStatus === "unmarried";
  const marital = c.marriageStatus === "unmarried" ? "single" : c.marriageStatus;
  const pickMarital = (value: "single" | "planned" | "married") =>
    patchQual({ marital: value }, { youthSingleHousehold: null });

  const hasChild = (input.childrenCount ?? 0) > 0;
  const askSingleHousehold =
    single && !hasChild && input.ageYears !== null && input.ageYears < 25;
  const askMilitary =
    pref.youthSmeWorker === true &&
    input.ageYears !== null &&
    input.ageYears >= 35 &&
    input.ageYears <= 39;

  const evaluated = evaluateJeonseCalc(input, today);
  // 결혼 여부를 고르기 전에는 혼인신고일 대신 결혼 여부를 묻는다.
  const result: JeonseCalcResult =
    marital === undefined
      ? {
          ...evaluated,
          inputIssues: evaluated.inputIssues.map((i) => i.replace("혼인신고일", "결혼 여부")),
        }
      : evaluated;

  const missing =
    result.status === "inputError"
      ? result.inputIssues.map((i) => i.replace(/^입력이 필요해요: /, ""))
      : [];
  const submit = (
    <div className="jcalc-submit">
      {missing.length > 0 && <p>남은 항목 · {missing.join(" · ")}</p>}
      <button
        type="button"
        className="btn primary"
        disabled={missing.length > 0}
        onClick={showResult}
      >
        대출 한도 계산하기
      </button>
      {changed && (
        <button
          type="button"
          className="text-btn"
          onClick={reset}
        >
          처음 값으로 되돌리기
        </button>
      )}
    </div>
  );
  const prefRow = ({ key, label, explain, terms, note }: Preferential) => (
    <label className="jcalc-check" key={key}>
      <input
        type="checkbox"
        checked={pref[key] === true}
        onChange={(e) => patchPref({ [key]: e.target.checked })}
      />
      <span className="jcalc-check-body">
        <span className="jcalc-check-head">
          <span>{dot(label)}</span>
          <span>{PREF_PCT[key]} 할인</span>
        </span>
        <span className="jcalc-check-explain">{dot(explain)}</span>
        <span className="field-hint">{dot(terms)}</span>
        {note && <span className="field-hint">{dot(note)}</span>}
      </span>
    </label>
  );

  /** 라벨 옆 표시: 아직 예시인 칸과 단지에서 온 칸 */
  const tag = (text: string | null) =>
    text ? <span className="flow-example-tag">{text}</span> : undefined;
  const money = (
    label: string,
    value: number | null | undefined,
    onChange: (v: number | null) => void,
    hint?: string,
    note: string | null = null,
  ) => (
    <AmountField
      variant="fixed"
      label={label}
      labelExtra={tag(note)}
      hint={hint}
      unit="만원"
      value={value ?? undefined}
      max={MAX_MONEY_MAN}
      maxMessage={MAX_MONEY_MESSAGE}
      eokText={(value ?? 0) >= 10_000 ? formatManWon(value as number) : undefined}
      onChange={(v) => onChange(v ?? null)}
      className="fx-row"
    />
  );
  const count = (
    label: string,
    unit: string,
    max: number,
    value: number | null | undefined,
    onChange: (v: number | null) => void,
    hint?: string,
  ) => (
    <AmountField
      variant="fixed"
      label={label}
      hint={hint}
      unit={unit}
      value={value ?? undefined}
      max={max}
      maxMessage={`${max}${unit}까지 넣을 수 있어요`}
      onChange={(v) => onChange(v ?? null)}
      className="fx-row"
    />
  );

  // 보증금이 어디서 온 값인지. 내가 넣었거나 내 정보에 있으면 표시하지 않는다
  const depositNote =
    house.depositMan !== undefined
      ? null
      : seed
        ? seed.name
          ? "단지 중앙값"
          : "내 예산"
        : c.jeonseDepositMan
          ? null
          : "예시";
  const cashNote = exampleFields.includes("cashMan") ? "예시" : null;
  const incomeNote = exampleFields.includes("incomeMan") ? "예시" : null;
  const { extraMan } = cashParts(conditions);
  // 칸마다 따로 본다. 하나를 바꿔도 나머지가 예시면 계속 알린다
  const examples = [
    cashNote && "현금",
    incomeNote && "소득",
    depositNote === "예시" && "보증금",
  ].filter(Boolean);
  const from = [
    examples.length > 0 ? `${examples.join("·")}은 예시 숫자예요` : null,
    depositNote === "단지 중앙값"
      ? `보증금은 ${seed?.name} 최근 전세 중앙값이에요`
      : depositNote === "내 예산"
        ? "보증금은 집 찾기에 넣은 예산이에요"
        : null,
  ].filter((line): line is string => line !== null);
  if (from.length === 0) from.push("내 숫자로 계산했어요");
  const detailSummary = [
    input.netAssetsMan === null || input.netAssetsMan === undefined
      ? "순자산 모름"
      : `순자산 ${formatManWon(input.netAssetsMan)}`,
    `${input.exclusiveAreaM2 ?? 0}㎡`,
    input.guaranteeType === "unknown" ? "보증기관 모름" : `${input.guaranteeType} 보증`,
  ].join(" · ");

  return (
    <section className="jcalc" aria-label="전세대출 계산기">
      <div className="jcalc-head">
        {!hideTitle && <h3>전세대출 한도 계산</h3>}
        {from.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <div className={`jcalc-anchor ${flash ? "flash" : ""}`} ref={resultRef}>
        <Conclusion
          result={result}
          input={input}
          depositNote={depositNote}
          debtMan={c.existingDebtMan}
        />
      </div>

      <Fold
        title="입력 조건"
        summary={
          result.status === "inputError"
            ? "빈칸을 채우면 바로 계산돼요"
            : `이사 갈 집 보증금 ${formatManWon(input.depositMan ?? 0)}${depositNote ? ` (${depositNote})` : ""} · 현금 ${formatManWon(input.cashMan ?? 0)}`
        }
        open={inputOpen}
        onOpenChange={setInputOpen}
      >
        <p className="jcalc-text">
          현금·소득·자격은 내 정보에도 같이 적혀요
          <br />
          이사 갈 집 보증금과 위치는 이 계산에만 쓰여요
        </p>
        {money(
          "이사 갈 집 보증금",
          input.depositMan,
          (v) => patchHouse({ depositMan: v }),
          "들어가려는 집의 전세보증금이에요",
          depositNote,
        )}
        {money(
          "내 현금",
          input.cashMan === null ? null : input.cashMan - extraMan,
          (v) => patchQual({ heldCashMan: v }),
          extraMan > 0
            ? `돌려받을 돈 ${formatManWon(extraMan)}은 따로 더해서 계산해요`
            : "지금 가진 돈이에요. 돌려받을 보증금이 있으면 포함하고, 없으면 0으로 두면 돼요",
          cashNote,
        )}
        <Choice
          label="집이 있는 곳"
          options={[
            { label: "서울", value: "seoul" },
            { label: "경기·인천", value: "capital" },
            { label: "그 외", value: "local" },
          ]}
          value={input.region}
          onChange={(region) => patchHouse({ region })}
        />
        {money(
          "내 연소득 (세전)",
          input.applicantIncomeMan,
          (v) => patchQual({ applicantIncomeMan: v }),
          undefined,
          incomeNote,
        )}
        <Choice
          label="결혼 여부"
          options={[
            { label: "미혼", value: "single" },
            { label: "결혼 예정", value: "planned" },
            { label: "기혼", value: "married" },
          ]}
          value={marital}
          onChange={pickMarital}
        />
        {marital === "married" && (
          <DateField
            label="혼인신고일"
            hint={
              input.marriageYears !== undefined && !input.marriageDate
                ? `지금은 내 정보의 혼인 ${input.marriageYears}년으로 계산해요`
                : "7년 이내면 신혼 기준이 돼요"
            }
            value={input.marriageDate ?? ""}
            onChange={(v) => patchQual({ marriageDate: v || null })}
          />
        )}
        {!single &&
          money(
            "배우자 연소득 (세전)",
            input.spouseIncomeMan,
            (v) => patchQual({ spouseIncomeMan: v }),
            "소득이 없으면 0",
          )}
        <div className="jcalc-pair">
          {count("만 나이", "세", 120, input.ageYears, (v) => patchQual({ ageYears: v }))}
          {count("자녀 수", "명", 10, input.childrenCount, (v) =>
            patchQual({ childrenCount: v }, v ? {} : { newbornBirthDate: null }),
          )}
        </div>
        {hasChild && (
          <DateField
            label="막내 생년월일"
            hint="2년 안에 태어났으면 신생아 특례를 볼 수 있어요"
            value={input.newbornBirthDate ?? ""}
            onChange={(v) => patchLoan({ newbornBirthDate: v || null })}
          />
        )}
        <Choice
          label="주택 보유"
          hint="같이 사는 가족 모두 기준"
          options={[
            { label: "무주택", value: "none" },
            { label: "주택 있음", value: "own" },
          ]}
          value={input.homeless === null ? undefined : input.homeless ? "none" : "own"}
          onChange={(v) => patchQual({ homeless: v === "none" })}
        />
        {askSingleHousehold && (
          <Choice
            label="단독세대주 여부"
            hint={
              <>
                세대원 없이 혼자인 세대의 세대주예요
                <br />
                만 25세 미만 단독세대주의 청년 한도 1억 2,000만원
              </>
            }
            options={[
              { label: "예", value: "yes" },
              { label: "아니요", value: "no" },
              { label: "모름", value: "unknown" },
            ]}
            value={
              input.youthSingleHousehold === true
                ? "yes"
                : input.youthSingleHousehold === false
                  ? "no"
                  : "unknown"
            }
            onChange={(v) =>
              patchLoan({ youthSingleHousehold: v === "unknown" ? null : v === "yes" })
            }
          />
        )}
        {submit}
      </Fold>

      <Fold
        title="세부 조건"
        summary={detailSummary}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      >
        <p className="jcalc-text">모르는 값은 그대로 둬도 계산돼요</p>
        {money(
          "순자산",
          input.netAssetsMan,
          (v) => patchQual({ netAssetsMan: v }),
          "부동산·자동차·예금에서 빚을 뺀 부부 합산액",
        )}
        {count("전용면적", "㎡", 300, input.exclusiveAreaM2, (v) => patchHouse({ exclusiveAreaM2: v }), "버팀목은 85㎡까지")}
        <Choice
          label="보증기관"
          hint={
            <>
              대출 보증을 서 주는 곳이에요
              <span className="jcalc-hint-data">
                HUG 주택도시보증공사 · {"신혼\u00a0한도\u00a02억\u00a05,000만원"}
                <br />
                HF 한국주택금융공사 · {"신혼\u00a0한도\u00a02억\u00a02,200만원"}
                <br />
                모름: 두 한도를 범위로 표시
              </span>
            </>
          }
          options={[
            { label: "모름", value: "unknown" },
            { label: "HUG", value: "HUG" },
            { label: "HF", value: "HF" },
          ]}
          value={input.guaranteeType}
          onChange={(guaranteeType) => patchLoan({ guaranteeType })}
        />
        <DateField
          label="접수 예정일"
          hint={
            <>
              은행에 대출을 신청하는 날짜예요
              <br />
              {today >= "2027-01-01"
                ? "2027년부터 바뀐 순자산 기준과 전자계약 우대가 적용돼요."
                : "2027년부터 순자산 기준과 전자계약 우대가 달라져요."}
            </>
          }
          value={input.applicationDate ?? ""}
          min={today}
          onChange={(v) => patchLoan({ applicationDate: v || null })}
        />
        {submit}
      </Fold>

      <Fold
        title="우대금리 조건"
        summary="해당하는 항목만 선택"
        open={prefOpen}
        onOpenChange={setPrefOpen}
      >
        <p className="jcalc-text">우대금리는 해당하면 금리를 깎아 주는 조건이에요</p>
        {!single && (
          <p className="jcalc-text">
            {dot("신혼부부 전용 상품에는 자녀·전자계약·30% 이하 우대만 적용돼요.")}
          </p>
        )}
        <h4 className="jcalc-group">하나만 적용 · 자녀 우대 포함</h4>
        {PREFERENTIAL.filter((p) => p.group === "one").map(prefRow)}
        <h4 className="jcalc-group">더해서 적용</h4>
        {PREFERENTIAL.filter((p) => p.group === "add").map(prefRow)}
        {askMilitary &&
          count("병역 복무기간", "개월", 60, input.militaryServiceMonths, (v) =>
            patchLoan({ militaryServiceMonths: v }),
          )}
        {input.newbornBirthDate && (
          <>
            {count("신생아 외 2년 내 출생 자녀", "명", 5, pref.newbornAdditionalChildren ?? 0, (v) =>
              patchPref({ newbornAdditionalChildren: v ?? 0 }),
              "1명당 0.2%p 할인",
            )}
            {count("2년 넘은 미성년 자녀", "명", 9, pref.newbornOlderMinorChildren ?? 0, (v) =>
              patchPref({ newbornOlderMinorChildren: v ?? 0 }),
              "1명당 0.1%p, 셋째부터 0.2%p 할인",
            )}
          </>
        )}
        <p className="jcalc-text">
          자녀 우대는 자녀 수로 자동 반영돼요
          <br />
          합계 상한 0.5%p · 기초·차상위·한부모 1.0%p · 다자녀 0.7%p
        </p>
        {submit}
      </Fold>

      {result.products.length > 0 && (
        <Fold title="상품별 결과" summary={productSummary(result.products)}>
          <ul className="jcalc-products">
            {[...result.products]
              .sort((a, b) => rank(a) - rank(b) || a.finalRatePct - b.finalRatePct)
              .map((p) => (
                <ProductRow p={p} key={p.id} />
              ))}
          </ul>
        </Fold>
      )}

      <Fold title="신청 전 확인 사항" summary="계약금·신청 기한·기존 대출">
        <ul className="jcalc-checks">
          {result.commonChecks.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}

/** 되는 상품부터: 조건 충족 → 확인 필요 → 불가, 같으면 금리 낮은 순 */
const rank = (p: JeonseProductResult) => (p.eligible ? 0 : p.needsCheck ? 1 : 2);

function productSummary(products: JeonseProductResult[]): string {
  const ok = products.filter((p) => p.eligible).length;
  const check = products.filter((p) => !p.eligible && p.needsCheck).length;
  return `조건 충족 ${ok} · 확인 필요 ${check} · 불가 ${products.length - ok - check}`;
}
