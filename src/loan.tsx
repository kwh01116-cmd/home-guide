// 대출 대시보드 — 원본: seoul-home-loans/dashboard-research.md + dashboard-data.json
// (기준일 2026-12-13). 한도·정책 판정은 calc.ts 단일 계산 원천을 쓰고,
// 이 기기에 저장된 조건(home-guide:v1)의 예시/내 숫자 구분을 그대로 표시한다.
// 화면 기준(후보 상세 시트와 동일): 결론 1줄 먼저, 8섹션은 접힘 진입 행
// (제목+개수/숫자 요약), 안에서는 숫자·칩 먼저 줄글 최소. 벤치마크: 토스
// Product Principle "One thing per One page"(https://toss.tech/article/mydoc).
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Fold } from "./ui";
import { formatDateKoYear } from "./format";
import { FACTS, fillFactPlaceholders } from "./ontology/facts";
import { safeSetItem } from "./storage";
import {
  assumptionText,
  DEFAULT_CONDITIONS,
  evaluatePolicyLoans,
  formatMan,
  ltvFor,
  rateTypeLimits,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
} from "./calc";

const AS_OF = "2026-12-13";
const DOCS_KEY = "home-guide:loan-docs:v1";
const CONDITIONS_KEY = "home-guide:v1";

interface LoadedConditions {
  conditions: Conditions;
  source: ConditionsSource;
}

function loadConditions(): LoadedConditions {
  try {
    const raw = localStorage.getItem(CONDITIONS_KEY);
    if (!raw) return { conditions: DEFAULT_CONDITIONS, source: "example" };
    const parsed = JSON.parse(raw) as {
      conditions?: Partial<Conditions>;
      conditionsSource?: ConditionsSource;
    };
    if (!parsed.conditions) return { conditions: DEFAULT_CONDITIONS, source: "example" };
    const conditions = resolveConditions({ ...DEFAULT_CONDITIONS, ...parsed.conditions });
    const source: ConditionsSource =
      parsed.conditionsSource === "user" || parsed.conditionsSource === "example"
        ? parsed.conditionsSource
        : conditions.cashMan === DEFAULT_CONDITIONS.cashMan &&
            conditions.incomeMan === DEFAULT_CONDITIONS.incomeMan &&
            conditions.existingDebtMan === DEFAULT_CONDITIONS.existingDebtMan
          ? "example"
          : "user";
    return { conditions, source };
  } catch {
    return { conditions: DEFAULT_CONDITIONS, source: "example" };
  }
}

// 금리 유형별 한도는 calc.ts rateTypeLimits로 계산한다(단일 계산 원천).
// 전제: DSR 40%, 30년, 전 유형 같은 약정금리 4.5%(모델 가정) + 유형별
// 스트레스 가산. 순수 원리금 환산의 약 88.7%로 할인한 값임을 공개한다.

// 은행별 공시 금리 (2026-12-11 공시, 토스뱅크만 2026-10-27 출시 기준)
const BANKS = [
  { name: "신한은행", type: "변동", rate: "4.34~5.97%", note: "우대 최대 1.4% (급여 0.3·카드 0.2·전자계약 0.3·사회적지원 0.6 포함)" },
  { name: "우리은행", type: "변동(우대 후)", rate: "4.42~5.14%", note: "우대 전 5.62~6.34%, 우대 최대 1.2%" },
  { name: "KB국민은행 스타", type: "혼합", rate: "4.82~5.32%", note: "실적연동 우대 없음, 공시 최저 도달 어려움. 주택구입자금 건당 최대 3억 제한 보도(2026년 7월 10일~, 유지 여부 확인 필요)" },
  { name: "KB국민은행 영업점", type: "변동", rate: "4.74~6.51%", note: "우대 최고 1.4%p (카드 0.3·급여 0.3·자동이체 0.1 등)" },
  { name: "하나은행", type: "변동", rate: "5.147~6.953%", note: "35년 조건, 직접 비교 불가" },
  { name: "카카오뱅크", type: "5년 변동", rate: "4.715~6.548%", note: "생애최초 0.25%+비거치 0.2%" },
  { name: "NH농협은행", type: "5년 주기형(인하 전)", rate: "4.91~6.01%", note: "2026년 12월 3일부터 비대면 최대 0.35%p 인하" },
  { name: "토스뱅크", type: "6개월 변동", rate: "4.44~8.95%", note: "2026년 10월 27일 출시 기준. 상단 넓음, 최저는 마케팅 하단. 생애최초+청년 각 0.1%p" },
];

type ProductVerdictCode =
  | "product-verdict:main"
  | "product-verdict:counterproductive";

const PRODUCTS: {
  name: string; rate: string; limit: string; income: string; price: string;
  verdict?: string; verdictCode?: ProductVerdictCode; policyId?: string;
}[] = [
  { name: "은행 주택담보대출", rate: "공시 4.3~6.9%대", limit: "DSR·DTI·LTV 중 작은 쪽", income: "요건 없음", price: "상한표 적용", verdict: "주력", verdictCode: "product-verdict:main" },
  { name: "보금자리론", rate: "아낌e 5.00~5.30% 고정 (2026년 12월 동결)", limit: "일반 {fact:bogeumjari.loan-limit.base} · 생애최초 {fact:bogeumjari.loan-limit.first-home}", income: "합산 기본 {fact:bogeumjari.income-cap.base} · 신혼 무자녀 {fact:bogeumjari.income-cap.newlywed} · 1자녀 {fact:bogeumjari.income-cap.one-child} · 2자녀 이상 {fact:bogeumjari.income-cap.two-children} 이하 (신혼 1인 특례 {fact:bogeumjari.income-cap.single-exception})", price: "{fact:bogeumjari.price-cap} 이하", policyId: "bogeumjari" },
  { name: "디딤돌대출", rate: "2.85~4.15%", limit: "일반 {fact:didimdol.loan-limit.base} · 생애최초 {fact:didimdol.loan-limit.first-home} · 신혼·2자녀 {fact:didimdol.loan-limit.raised}", income: "생애최초·2자녀 합산 {fact:didimdol.income-cap.first-home} · 신혼 {fact:didimdol.income-cap.raised} 이하 (신혼 1인 특례 {fact:didimdol.income-cap.single-exception})", price: "{fact:didimdol.price-cap} 이하 (신혼·2자녀 {fact:didimdol.price-cap.raised} 이하)", policyId: "didimdol" },
  { name: "신생아 특례 디딤돌", rate: "{fact:newborn.rate-range}", limit: "{fact:newborn.loan-limit}", income: "합산 {fact:newborn.income-cap.base} · 맞벌이 {fact:newborn.income-cap.dual-income} 이하", price: "{fact:newborn.price-cap} 이하", policyId: "newborn" },
  { name: "청년 주택드림대출", rate: "신혼 {fact:youth-dream.rate-range.newlywed:2}", limit: "신혼 {fact:youth-dream.loan-limit}", income: "미혼 {fact:youth-dream.income-cap.single} · 신혼 합산 {fact:youth-dream.income-cap.newlywed} 이하", price: "{fact:youth-dream.price-cap} 이하", policyId: "youth-dream" },
  { name: "신용대출", rate: "은행·신용도별 상이", limit: "은행별 상이", income: "소득 심사", price: "무관", verdict: "역효과: DSR 차감 + 1억 초과 상태로 받으면 실행일부터 1년, 갚아도 규제지역 구입 제한 유지", verdictCode: "product-verdict:counterproductive" },
];

const LIMIT_CHECKLIST = [
  "DSR 40%",
  "LTV 생애최초 70%",
  "주택가격별 상한 6억",
  "DTI 생애최초 60%",
  "소득 인정(원천징수 전액, 인센티브·이직 변수)",
  "기존 부채 종류·만기·상환방식 (한도를 0.3~0.9억 좌우)",
  "신용점수",
  "담보평가(시가 기준, 호가 아님)",
  "방공제(서울 {fact:bang-gongje.seoul}·지역별) — MCI·MCG 면제 여부",
  "근속(단기 재직 연환산 방식 은행 확인)",
  "만기 30년 이내",
  "전입 의무 실행 후 6개월",
  "은행 자체심사·건당 제한",
];

const DOCUMENTS = [
  { name: "주민등록등본", issuer: "정부24/주민센터", validity: "1개월" },
  { name: "전입세대확인서", issuer: "주민센터", validity: "1개월" },
  { name: "인감증명서", issuer: "주민센터", validity: "3개월 (KB 공식)" },
  { name: "근로소득원천징수영수증 (최근 2개년)", issuer: "직장/홈택스", validity: "" },
  { name: "소득금액증명원", issuer: "홈택스", validity: "" },
  { name: "재직증명서", issuer: "직장", validity: "1~3개월로 출처 갈림, 은행 확인" },
  { name: "건강보험 자격득실확인서", issuer: "건강보험공단", validity: "" },
  { name: "신분증", issuer: "-", validity: "" },
  { name: "매매계약서", issuer: "중개사무소", validity: "" },
  { name: "등기 관련 서류", issuer: "등기소/법무사", validity: "" },
];

const TIMELINE = [
  { when: "계약 전", stage: "사전심사/상담", note: "조회액≠승인액, 부부합산 자동 반영 안 될 수 있음" },
  { when: "잔금 60/50/30일 전부터 (은행별)", stage: "접수 시작", note: "" },
  { when: "최소 D-30 목표", stage: "정식 신청", note: "" },
  { when: "1~2주", stage: "심사", note: "" },
  { when: "D-14", stage: "승인 확정", note: "" },
  { when: "잔금일", stage: "실행", note: "금리는 실행일 기준" },
  { when: "실행 후 6개월 이내", stage: "전입", note: "위반 시 기한이익 상실+3년 대출 제한" },
];

const COSTS = [
  { item: "인지세", amount: "대출 1억~10억 시 7.5만원", payer: "차주 절반" },
  { item: "국민주택채권 할인비용", amount: "수십만원대, 실행일 확정", payer: "차주" },
  { item: "MCG 보증료", amount: `연 ${FACTS["fact:mcg.fee-rate"].value[0].toFixed(2)}~${FACTS["fact:mcg.fee-rate"].value[1].toFixed(2)}% (HF 공식)`, payer: "차주" },
  { item: "근저당 설정비", amount: "", payer: "원칙 은행" },
  { item: "감정평가료", amount: "", payer: "원칙 은행" },
  { item: "중도상환수수료", amount: "3년 경과 시 0원, 2025년 1월 13일 이후 신규 약 0.55~0.65%, 연 10% 면제 특약 사례 있음", payer: "차주" },
];

const TRAPS = [
  "방공제는 LTV 한도가 먼저 막힐 때만 대출을 줄여요. MCI/MCG 가입 시 면제",
  "계약~실행 사이 금리·스트레스 DSR로 한도 축소 (금리는 실행일 기준, 상담 3.9%→실행 4.3% 후기)",
  "실행 전 할부·신규부채·이직·연체로 본심사 부결",
  "1억 초과 상태로 받은 신용대출은 실행일부터 1년, 그 안에 갚아도 규제지역 구입 제한 유지 — 실행일 확인 (잔액 기준, 마이너스통장은 약정한도)",
  "전입 의무 위반 시 기한이익 상실 + 3년 대출 제한",
  "거래실적 우대 매월 재산정: 유지 못 하면 금리 인상",
  "공시 최저금리 단순 비교 금지 (조건 상이)",
  "뱅크샐러드 2%p 우대는 2금융권 제휴, 핀다 금리는 전체 상품 범위 — 시중은행 혜택으로 오인 금지",
  "신용점수: 한도 조회 자체는 무해, 연체가 최대 악재 (NICE 상환이력 28.4%)",
];

const s = {
  verdict: { margin: "0 4px 16px", fontSize: 17, fontWeight: 800, lineHeight: 1.5, wordBreak: "keep-all" } as CSSProperties,
  chipWrap: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 } as CSSProperties,
  chip: {
    fontSize: 13, fontWeight: 600, color: "var(--muted)", background: "var(--surface-2)",
    borderRadius: 999, padding: "8px 11px", wordBreak: "keep-all",
  } as CSSProperties,
  source: { margin: "12px 0 0", fontSize: 12, color: "var(--faint)", lineHeight: 1.5, wordBreak: "keep-all" } as CSSProperties,
  row: {
    display: "flex", justifyContent: "space-between", alignItems: "baseline",
    gap: 12, padding: "12px 0", borderBottom: "1px solid var(--line)",
  } as CSSProperties,
  rowMain: { minWidth: 0 } as CSSProperties,
  rowTitle: { margin: 0, fontSize: 15, fontWeight: 700, wordBreak: "keep-all" } as CSSProperties,
  rowSub: { margin: "3px 0 0", fontSize: 13, color: "var(--muted)", lineHeight: 1.5, wordBreak: "keep-all" } as CSSProperties,
  rowNum: { margin: 0, fontSize: 20, fontWeight: 800, whiteSpace: "nowrap", letterSpacing: "-0.02em" } as CSSProperties,
  warn: {
    margin: "0 0 12px", fontSize: 14, lineHeight: 1.55, wordBreak: "keep-all",
    color: "var(--warn)", background: "var(--warn-soft)", borderRadius: 14, padding: "12px 16px",
  } as CSSProperties,
  checkLabel: {
    display: "flex", alignItems: "center", gap: 12, minHeight: 52,
    padding: "8px 0", borderBottom: "1px solid var(--line)", cursor: "pointer",
  } as CSSProperties,
  checkbox: { width: 24, height: 24, flex: "none", accentColor: "var(--blue)" } as CSSProperties,
};

function Section({ title, summary, children, source }: { title: string; summary: string; children: ReactNode; source: string }) {
  return (
    <Fold title={title} summary={summary}>
      {children}
      <p style={s.source}>출처: {source}</p>
    </Fold>
  );
}

export function LoanDashboard() {
  const [{ conditions, source }] = useState<LoadedConditions>(loadConditions);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = localStorage.getItem(DOCS_KEY);
      const arr = raw ? (JSON.parse(raw) as unknown) : [];
      return new Set(Array.isArray(arr) ? arr.filter((v): v is string => typeof v === "string") : []);
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    safeSetItem(DOCS_KEY, JSON.stringify([...checked]));
  }, [checked]);

  const toggleDoc = (name: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const cond = resolveConditions(conditions);
  const isExample = source === "example";
  const policyById = new Map(evaluatePolicyLoans(cond).map((x) => [x.id, x]));

  return (
    <section aria-label="대출 대시보드">
      <p className="section-note">
        {isExample ? "예시 숫자" : "내 숫자"} · 보유 현금 {formatMan(cond.cashMan)} · 본인 연소득{" "}
        {formatMan(cond.incomeMan)} · 기존대출 {formatMan(cond.existingDebtMan)} · {formatDateKoYear(AS_OF)}
      </p>
      <p style={s.verdict}>
        같은 약정금리(4.5% 가정) 기준 한도 순서: 고정 &gt; 주기 &gt; 혼합 &gt; 변동
      </p>
      <Fold title="계산 전제" summary="지역 · LTV · 방공제">
        <p style={{ ...s.rowSub, margin: 0 }}>{assumptionText(cond)}</p>
      </Fold>

      <Section summary={`${rateTypeLimits(cond).length}종`}
        title="금리 유형별 한도 (DSR·가격상한 중 작은 쪽)"
        source={`${formatDateKoYear(AS_OF)} 기준 · DSR 상한은 추정값`}
      >
        {rateTypeLimits(cond).map((r) => {
          return (
            <div key={r.id} style={s.row}>
              <div style={s.rowMain}>
                <p style={s.rowTitle}>{r.name}</p>
                <p style={s.rowSub}>
                  스트레스 가산 +{r.stressAddonPp.toFixed(2)}%p
                  {cond.existingDebtMan > 0
                    ? ` · 기존대출 차감 ${formatMan(r.debtDeduction.appliedMan)}`
                    : ""}
                  {r.bottleneck === "priceCap" ? " · 먼저 막히는 곳은 가격별 상한" : " · 먼저 막히는 곳은 DSR 상한"}
                </p>
              </div>
              <div style={{ textAlign: "right" }}>
                <p style={s.rowNum}>{formatMan(r.loanCapMan)}</p>
                <p style={s.rowSub}>한도</p>
              </div>
            </div>
          );
        })}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          실제 대출은 LTV·DTI까지 반영해 위 한도보다 작을 수 있습니다.
        </p>
      </Section>

      <Section summary={`${BANKS.length}곳`}
        title="은행 금리표"
        source={`은행 공시 2026년 12월 11일 · ${formatDateKoYear(AS_OF)} 정리`}
      >
        <p style={s.warn}>조건이 달라 최저금리만 비교하면 안 됩니다. 우대는 매월 재산정됩니다.</p>
        {BANKS.map((b) => (
          <div key={b.name} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{b.name} · {b.type}</p>
              <p style={s.rowSub}>{b.note}</p>
            </div>
            <p style={s.rowNum}>{b.rate}</p>
          </div>
        ))}
      </Section>

      <Section summary={`${PRODUCTS.length}종`}
        title="상품 자격"
        source={`${formatDateKoYear(AS_OF)} 기준`}
      >
        {PRODUCTS.map((p) => {
          const policy = p.policyId ? policyById.get(p.policyId) : undefined;
          const verdict = policy ? policy.verdict.text : (p.verdict ?? "");
          const ok =
            p.verdictCode === "product-verdict:main" ||
            policy?.incomeOk === true;
          return (
            <div key={p.name} style={s.row}>
              <div style={s.rowMain}>
                <p style={s.rowTitle}>{p.name}</p>
                <p style={s.rowSub}>금리 {fillFactPlaceholders(p.rate)} · 한도 {fillFactPlaceholders(p.limit)}</p>
                <p style={s.rowSub}>소득 {fillFactPlaceholders(p.income)} · 집값 {fillFactPlaceholders(p.price)}</p>
                <p style={{ ...s.rowSub, marginTop: 8, color: ok ? "var(--ok)" : "var(--warn)", fontWeight: 700 }}>
                  {verdict}
                </p>
                {policy && (
                  <p style={s.rowSub}>
                    {policy.note}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </Section>

      <Section summary={`${LIMIT_CHECKLIST.length}개`}
        title="한도 요인"
        source={`${formatDateKoYear(AS_OF)} 기준`}
      >
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {LIMIT_CHECKLIST.map((item) => (
            <li key={item} style={{ ...s.rowSub, margin: "0 0 8px" }}>
              {item === "LTV 생애최초 70%"
                ? `LTV ${cond.firstHome ? "생애최초" : "비생애최초"} ${Math.round(ltvFor(cond) * 100)}% (${cond.regulated ? "규제지역" : "비규제지역"} 전제)`
                : fillFactPlaceholders(item)}
            </li>
          ))}
        </ul>
      </Section>

      <Section
        summary={`${checked.size}/${DOCUMENTS.length}`}
        title="서류"
        source={`${formatDateKoYear(AS_OF)} 기준 · 체크는 이 기기에만 저장`}
      >
        <p style={s.warn}>신청 직전 일괄 발급. 일찍 떼면 유효기간이 지나요.</p>
        {DOCUMENTS.map((d) => (
          <label key={d.name} style={s.checkLabel}>
            <input
              type="checkbox"
              style={s.checkbox}
              checked={checked.has(d.name)}
              onChange={() => toggleDoc(d.name)}
            />
            <span style={s.rowMain}>
              <span style={{ ...s.rowTitle, display: "block" }}>{d.name}</span>
              <span style={{ ...s.rowSub, display: "block" }}>
                {d.issuer}{d.validity ? ` · 유효기간 ${d.validity}` : ""}
              </span>
            </span>
          </label>
        ))}
      </Section>

      <Section summary="D-30 신청"
        title="잔금 일정"
        source={`${formatDateKoYear(AS_OF)} 기준`}
      >
        {TIMELINE.map((t) => (
          <div key={t.stage} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{t.stage}</p>
              {t.note && <p style={s.rowSub}>{t.note}</p>}
            </div>
            <p style={{ ...s.rowNum, fontSize: 15 }}>{t.when}</p>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          보금자리론: 신청 후 60일·승인 후 30일, 신청 90일 경과 시 실행 불가.
        </p>
      </Section>

      <Section summary="인지세·채권" title="비용" source={`${formatDateKoYear(AS_OF)} 기준`}>
        {COSTS.map((c) => (
          <div key={c.item} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{c.item}</p>
              {c.amount && <p style={s.rowSub}>{c.amount}</p>}
            </div>
            <p style={{ ...s.rowNum, fontSize: 15 }}>{c.payer}</p>
          </div>
        ))}
      </Section>

      <Section summary={`${TRAPS.length}개`} title="함정" source={`${formatDateKoYear(AS_OF)} 기준`}>
        {TRAPS.map((t) => (
          <div key={t} style={s.row}>
            <p style={{ ...s.rowTitle, fontWeight: 600 }}>{t}</p>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12, fontWeight: 700, color: "var(--ink)" }}>상담 질문</p>
        <div style={s.chipWrap}>
          {["기존 대출 종류·만기", "급여 구조", "신용점수", "단기 재직 연환산", "MCI 가입 가능 여부", "KB 건당 3억 제한 유지 여부"].map((q) => (
            <span key={q} style={s.chip}>{q}</span>
          ))}
        </div>
      </Section>
    </section>
  );
}
