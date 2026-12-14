// 대출 대시보드 — 원본: seoul-home-loans/dashboard-research.md + dashboard-data.json
// (기준일 2026-12-13). 개인값 금지: 전부 예시값으로 표기하고, 이 기기에 저장된
// 내 조건(home-guide:v1)이 있으면 그 값을 병기만 한다.
// 화면 기준(후보 상세 시트와 동일): 결론 1줄 먼저, 8섹션은 접힘 진입 행
// (제목+개수/숫자 요약), 안에서는 숫자·칩 먼저 줄글 최소. 벤치마크: 토스
// Product Principle "One thing per One page"(https://toss.tech/article/mydoc).
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Fold } from "./ui";

const AS_OF = "2026-12-13";
const DOCS_KEY = "home-guide:loan-docs:v1";
const CONDITIONS_KEY = "home-guide:v1";

interface Conditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
}

function loadConditions(): Conditions | null {
  try {
    const raw = localStorage.getItem(CONDITIONS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { conditions?: Partial<Conditions> };
    const c = parsed.conditions;
    if (!c || typeof c.incomeMan !== "number" || c.incomeMan <= 0) return null;
    return {
      cashMan: typeof c.cashMan === "number" ? c.cashMan : 0,
      incomeMan: c.incomeMan,
      existingDebtMan: typeof c.existingDebtMan === "number" ? c.existingDebtMan : 0,
    };
  } catch {
    return null;
  }
}

function fmtMan(man: number): string {
  if (man >= 10000) {
    const eok = man / 10000;
    return `${Number.isInteger(eok) ? eok : eok.toFixed(2)}억`;
  }
  return `${man.toLocaleString("ko-KR")}만`;
}

// 금리 유형별 한도 — 인정소득 6,000만 예시, DSR 40%, 30년, 약정금리 4.5% 가정,
// 기존부채 없음 [소득 비례 계산]
const RATE_TYPES = [
  { name: "변동", addon: "+3.00%p", limitMan: 25380 },
  { name: "혼합 5년", addon: "+2.40%p", limitMan: 26940 },
  { name: "주기 5년", addon: "+1.20%p", limitMan: 30540 },
  { name: "고정", addon: "0%p", limitMan: 34980 },
];

// 은행별 공시 금리 (2026-12-11 공시, 토스뱅크만 2026-10-27 출시 기준)
const BANKS = [
  { name: "신한은행", type: "변동", rate: "4.34~5.97%", note: "우대 최대 1.4% (급여 0.3·카드 0.2·전자계약 0.3·사회적지원 0.6 포함)" },
  { name: "우리은행", type: "변동(우대 후)", rate: "4.42~5.14%", note: "우대 전 5.62~6.34%, 우대 최대 1.2%" },
  { name: "KB국민은행 스타", type: "혼합", rate: "4.82~5.32%", note: "실적연동 우대 없음, 공시 최저 도달 어려움. 주택구입자금 건당 최대 3억 제한 보도(2026-07-10~, 유지 여부 확인 필요)" },
  { name: "KB국민은행 영업점", type: "변동", rate: "4.74~6.51%", note: "우대 최고 1.4%p (카드 0.3·급여 0.3·자동이체 0.1 등)" },
  { name: "하나은행", type: "변동", rate: "5.147~6.953%", note: "35년 조건, 직접 비교 불가" },
  { name: "카카오뱅크", type: "5년 변동", rate: "4.715~6.548%", note: "생애최초 0.25%+비거치 0.2%" },
  { name: "NH농협은행", type: "5년 주기형(인하 전)", rate: "4.91~6.01%", note: "2026-12-03부터 비대면 최대 0.35%p 인하" },
  { name: "토스뱅크", type: "6개월 변동", rate: "4.44~8.95%", note: "2026-10-27 출시 기준. 상단 넓음, 최저는 마케팅 하단. 생애최초+청년 각 0.1%p" },
];

const PRODUCTS = [
  { name: "은행 주택담보대출", rate: "공시 4.3~6.9%대", limit: "min(DSR, LTV, 가격상한)", income: "요건 없음", price: "상한표 적용", verdict: "주력" },
  { name: "보금자리론", rate: "아낌e 5.00~5.30% 고정 (2026-12 동결)", limit: "일반 3.6억 · 생애최초 4.2억", income: "일반 7,000만 이하", price: "6억 이하", verdict: "연소득 6,000만 예시면 소득 기준 안, 가격 확인" },
  { name: "디딤돌대출", rate: "2.85~4.15%", limit: "일반 2억 · 생애최초 2.4억", income: "생애최초 7,000만 이하", price: "5억 이하", verdict: "연소득 6,000만 예시면 소득 기준 안, 가격 확인" },
  { name: "신생아 특례 디딤돌", rate: "1.8~4.5% (가이드 카드 기준)", limit: "4억", income: "합산 1.3억 이하", price: "9억 이하 (가이드 카드 기준)", verdict: "소득 구간만 열림, 출산 해당 여부 확인 필요" },
  { name: "청년 주택드림대출", rate: "신혼 2.40~4.15% (가이드 카드 기준)", limit: "신혼 4억 (가이드 카드 기준)", income: "미혼 7,000만 이하", price: "6억 이하", verdict: "청약 당첨 전제, 소득·연령 확인" },
  { name: "신용대출", rate: "은행·신용도별 상이", limit: "은행별 상이", income: "소득 심사", price: "무관", verdict: "역효과: DSR 차감 + 신용대출 1억 초과 시 규제지역 구입 1년 제한" },
];

const LIMIT_CHECKLIST = [
  "DSR 40%",
  "LTV 생애최초 70%",
  "주택가격별 상한 6억",
  "DTI 생애최초 60%",
  "소득 인정(원천징수 전액, 인센티브·이직 변수)",
  "기존 부채 종류·만기·상환방식 (한도를 0.3~0.9억 좌우)",
  "신용점수",
  "담보평가(KB시세 vs 감정가 낮은 쪽)",
  "방공제 서울 5,500만 / MCI·MCG 가입 여부",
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
  { item: "MCG 보증료", amount: "연 0.05~0.30% (HF 공식)", payer: "차주" },
  { item: "근저당 설정비", amount: "", payer: "원칙 은행" },
  { item: "감정평가료", amount: "", payer: "원칙 은행" },
  { item: "중도상환수수료", amount: "3년 경과 시 0원, 2025-01-13 이후 신규 약 0.55~0.65%, 연 10% 면제 특약 사례 있음", payer: "차주" },
];

const TRAPS = [
  "방공제 서울 5,500만원: MCI/MCG 미가입·소진 시 한도 증발",
  "계약~실행 사이 금리·스트레스 DSR로 한도 축소 (금리는 실행일 기준, 상담 3.9%→실행 4.3% 후기)",
  "실행 전 할부·신규부채·이직·연체로 본심사 부결",
  "신용대출 1억 초과 시 규제지역 구입 1년 제한 (약정액 기준)",
  "전입 의무 위반 시 기한이익 상실 + 3년 대출 제한",
  "거래실적 우대 매월 재산정: 유지 못 하면 금리 인상",
  "공시 최저금리 단순 비교 금지 (조건 상이)",
  "뱅크샐러드 2%p 우대는 2금융권 제휴, 핀다 금리는 전체 상품 범위 — 시중은행 혜택으로 오인 금지",
  "신용점수: 한도 조회 자체는 무해, 연체가 최대 악재 (NICE 상환이력 28.4%)",
];

const s = {
  verdict: { margin: "0 4px 16px", fontSize: 17, fontWeight: 800, lineHeight: 1.5, wordBreak: "keep-all" } as CSSProperties,
  chipWrap: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 } as CSSProperties,
  chip: {
    fontSize: 13, fontWeight: 600, color: "var(--muted)", background: "var(--surface-2)",
    borderRadius: 999, padding: "6px 11px", wordBreak: "keep-all",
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
    margin: "0 0 14px", fontSize: 14, lineHeight: 1.55, wordBreak: "keep-all",
    color: "var(--warn)", background: "var(--warn-soft)", borderRadius: 14, padding: "12px 14px",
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
  const [conditions] = useState<Conditions | null>(loadConditions);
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
    try {
      localStorage.setItem(DOCS_KEY, JSON.stringify([...checked]));
    } catch {
      /* 저장 실패는 무시 */
    }
  }, [checked]);

  const toggleDoc = (name: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  // 저장된 소득이 예시(6,000만)와 다르면 소득 비례 환산값을 병기한다.
  const scale = conditions ? conditions.incomeMan / 6000 : null;

  return (
    <section aria-label="대출 대시보드">
      <p className="section-note">예시값 · {AS_OF}</p>
      <p style={s.verdict}>주기형이 한도 방어 1위예요</p>

      <Section summary={`${RATE_TYPES.length}종`}
        title="금리 유형별 한도"
        source={`스트레스 DSR 가산 공식(금융위 3단계, 수도권·규제지역) · 한도 계산 dashboard-research §3 · ${AS_OF}`}
      >
        {RATE_TYPES.map((r) => (
          <div key={r.name} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{r.name}</p>
              <p style={s.rowSub}>스트레스 가산 {r.addon}</p>
            </div>
            <div style={{ textAlign: "right" }}>
              <p style={s.rowNum}>{fmtMan(r.limitMan)}</p>
              {scale !== null && Math.abs(scale - 1) > 0.001 && (
                <p style={s.rowSub}>내 소득 환산 약 {fmtMan(Math.round(r.limitMan * scale))}</p>
              )}
            </div>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          집값이 크면 LTV 70%·가격상한이 먼저 묶여요.
        </p>
      </Section>

      <Section summary={`${BANKS.length}곳`}
        title="은행 금리표"
        source={`은행 공시 2026-12-11 (토스뱅크 2026-10-27 출시 기준) · 평균금리 한국은행 2026-10 신규취급 · ${AS_OF} 정리`}
      >
        <p style={s.warn}>조건이 달라 최저금리만 비교하면 안 돼요. 우대는 매월 재산정돼요.</p>
        {BANKS.map((b) => (
          <div key={b.name} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{b.name} · {b.type}</p>
              <p style={s.rowSub}>{b.note}</p>
            </div>
            <p style={s.rowNum}>{b.rate}</p>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          평균 4.98% (한국은행 2026-10 신규, 고정 5.13%·변동 4.90%, 기준금리 인상 미반영)
        </p>
      </Section>

      <Section summary={`${PRODUCTS.length}종`}
        title="상품 자격"
        source={`dashboard-research §2·§8 · 신생아 특례/청년 주택드림 세부값은 가이드 카드(2026-12-14 확인) · ${AS_OF}`}
      >
        {PRODUCTS.map((p) => (
          <div key={p.name} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{p.name}</p>
              <span style={s.chipWrap}>
                <span style={s.chip}>금리 {p.rate}</span>
                <span style={s.chip}>한도 {p.limit}</span>
                <span style={s.chip}>소득 {p.income}</span>
                <span style={s.chip}>집값 {p.price}</span>
              </span>
              <p style={{ ...s.rowSub, marginTop: 8, color: p.verdict === "주력" ? "var(--ok)" : "var(--warn)", fontWeight: 700 }}>{p.verdict}</p>
            </div>
          </div>
        ))}
        <div style={s.chipWrap}>
          <span style={s.chip}>청년 버팀목 소득 5,000만 이하</span>
          <span style={s.chip}>청년미래보금자리론 2027-01 예정 · 7,000만 이하 · 4억 이하 비아파트</span>
          <span style={s.chip}>주택드림통장 7,000만 이하 (2026-11-30 완화)</span>
        </div>
      </Section>

      <Section summary={`${LIMIT_CHECKLIST.length}개`}
        title="한도 요인"
        source={`dashboard-research §3 · ${AS_OF}`}
      >
        <div style={{ ...s.chipWrap, marginTop: 0 }}>
          {LIMIT_CHECKLIST.map((item) => (
            <span key={item} style={s.chip}>{item}</span>
          ))}
        </div>
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          생애최초 혜택은 LTV 70%+DTI 60%가 핵심, 취득세 감면은 최대 200만(2028년까지·1회)이에요.
          전세가율 동작 47~52% · 관악 54~62%.
        </p>
      </Section>

      <Section
        summary={`${checked.size}/${DOCUMENTS.length}`}
        title="서류"
        source={`dashboard-research §4 · ${AS_OF}. 체크는 이 기기에만 저장돼요.`}
      >
        <p style={s.warn}>신청 직전 일괄 발급하세요. 일찍 떼면 유효기간이 지나요.</p>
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
        source={`dashboard-research §5 · ${AS_OF}`}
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
          보금자리론: 신청 후 60일·승인 후 30일, 신청 90일 지나면 실행 불가예요.
        </p>
      </Section>

      <Section summary="인지세·채권" title="비용" source={`dashboard-research §6 · ${AS_OF}`}>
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

      <Section summary={`${TRAPS.length}개`} title="함정" source={`dashboard-research §7 · ${AS_OF}`}>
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
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          공식 확인 안 된 마케팅 주장(낮은 금리 적용·DSR 별도 산정)은 반영하지 않았어요.
        </p>
      </Section>
    </section>
  );
}
