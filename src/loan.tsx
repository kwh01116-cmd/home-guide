// 대출 대시보드 — 원본: seoul-home-loans/dashboard-research.md + dashboard-data.json
// (기준일 2026-12-13). 개인값 금지: 전부 예시값으로 표기하고, 이 기기에 저장된
// 내 조건(home-guide:v1)이 있으면 그 값을 병기만 한다.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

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

// 금리 유형별 한도 — 인정소득 1억, DSR 40%, 30년, 약정금리 4.5% 가정,
// 기존부채 2,000만 차감 후 [계산, dashboard-research §3]
const RATE_TYPES = [
  { name: "변동", addon: "+3.00%p", limitMan: 42300 },
  { name: "혼합 5년", addon: "+2.40%p", limitMan: 44900 },
  { name: "주기 5년", addon: "+1.20%p", limitMan: 50900 },
  { name: "고정", addon: "0%p", limitMan: 58300 },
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
  { name: "보금자리론", rate: "아낌e 5.00~5.30% 고정 (2026-12 동결)", limit: "일반 3.6억 · 생애최초 4.2억", income: "일반 7,000만 이하", price: "6억 이하", verdict: "연소득 1억 예시면 소득·가격 탈락" },
  { name: "디딤돌대출", rate: "2.85~4.15%", limit: "일반 2억 · 생애최초 2.4억", income: "생애최초 7,000만 이하", price: "5억 이하", verdict: "연소득 1억 예시면 소득·가격 탈락" },
  { name: "신생아 특례 디딤돌", rate: "1.8~4.5% (가이드 카드 기준)", limit: "4억", income: "합산 1.3억 이하", price: "9억 이하 (가이드 카드 기준)", verdict: "소득 구간만 열림, 출산 해당 여부 확인 필요" },
  { name: "청년 주택드림대출", rate: "신혼 2.40~4.15% (가이드 카드 기준)", limit: "신혼 4억 (가이드 카드 기준)", income: "미혼 7,000만 이하", price: "6억 이하", verdict: "청약 당첨 전제, 연소득 1억 예시면 탈락" },
  { name: "전문직 신용대출(닥터론 등)", rate: "우리 최저 5.28% (우대 전부 충족 시)", limit: "우리 상한 5억 · KB 4억 (마케팅 상한)", income: "전문직 재직", price: "무관", verdict: "역효과: DSR 차감 + 신용대출 1억 초과 시 규제지역 구입 1년 제한" },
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
  "신용대출 1억 초과 시 규제지역 구입 1년 제한 (약정액 기준) — 전문직 신용대출 주의",
  "전입 의무 위반 시 기한이익 상실 + 3년 대출 제한",
  "거래실적 우대 매월 재산정: 유지 못 하면 금리 인상",
  "공시 최저금리 단순 비교 금지 (조건 상이)",
  "뱅크샐러드 2%p 우대는 2금융권 제휴, 핀다 금리는 전체 상품 범위 — 시중은행 혜택으로 오인 금지",
  "신용점수: 한도 조회 자체는 무해, 연체가 최대 악재 (NICE 상환이력 28.4%)",
];

const s = {
  note: { margin: "0 4px 16px", fontSize: 13, color: "var(--muted)", lineHeight: 1.55, wordBreak: "keep-all" } as CSSProperties,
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

function Section({ title, children, source }: { title: string; children: ReactNode; source: string }) {
  return (
    <>
      <h3 className="section-title">{title}</h3>
      <div className="card">
        {children}
        <p style={s.source}>출처: {source}</p>
      </div>
    </>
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

  // 저장된 소득이 예시(1억)와 다르면 소득 비례 환산값을 병기한다.
  const scale = conditions ? conditions.incomeMan / 10000 : null;

  return (
    <section aria-label="대출 대시보드">
      <h2 className="section-title">대출 대시보드</h2>
      <p style={s.note}>
        기준일 {AS_OF}. 한도 숫자는 예시 조건(인정소득 1억 · DSR 40% · 30년 ·
        약정금리 4.5% 가정 · 기존부채 2,000만 차감 후) 계산값이에요.
        {conditions
          ? ` 이 기기에 저장된 내 조건: 연소득 ${fmtMan(conditions.incomeMan)} · 현금 ${fmtMan(conditions.cashMan)} · 기존대출 ${fmtMan(conditions.existingDebtMan)}.`
          : " 내 조건을 입력하면 소득 비례 환산값을 함께 보여줘요."}
      </p>

      <Section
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
          단 6.5억 주택은 생애최초 LTV 70%=4.55억이 먼저 묶여요. 금리 유형은 전망이
          아니라 한도+내구성으로 고르고, 한도 방어 순서는 주기 &gt; 혼합 &gt; 변동이에요.
          조달 가능액 예시: 연소득 1억·DSR 40%·30년·금리 4.98%+스트레스 3%p 한도
          4.55억, 기존 대출 2,000만(5년 분할 가정) 반영 시 약 4.02억.
        </p>
      </Section>

      <Section
        title="은행 금리표"
        source={`은행 공시 2026-12-11 (토스뱅크 2026-10-27 출시 기준) · 평균금리 한국은행 2026-10 신규취급 · ${AS_OF} 정리`}
      >
        <p style={s.warn}>
          공시 조건(금액·만기·등급·우대 반영)이 은행마다 달라 최저금리 단순 비교
          금지. 거래실적 우대는 매월 재산정돼 유지 못 하면 금리가 올라요.
        </p>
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
          평균 통계: 한국은행 2026-10 신규취급 주담대 4.98%(고정 5.13%, 변동 4.90%).
          2026-11-26 기준금리 인상 미반영.
        </p>
      </Section>

      <Section
        title="상품 자격"
        source={`dashboard-research §2·§8 · 신생아 특례/청년 주택드림 세부값은 가이드 카드(2026-12-14 확인) · ${AS_OF}`}
      >
        {PRODUCTS.map((p) => (
          <div key={p.name} style={s.row}>
            <div style={s.rowMain}>
              <p style={s.rowTitle}>{p.name}</p>
              <p style={s.rowSub}>
                금리 {p.rate} · 한도 {p.limit} · 소득 {p.income} · 주택가격 {p.price}
              </p>
              <p style={{ ...s.rowSub, color: "var(--warn)", fontWeight: 700 }}>{p.verdict}</p>
            </div>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          청년 정책대출도 연소득 1억 예시면 대부분 탈락: 청년 버팀목 전세자금
          소득 5,000만 이하, 청년미래보금자리론(2027-01 예정) 7,000만 이하·4억 이하
          비아파트. 주택드림통장은 가입 기준 완화(2026-11-30부터 7,000만)라 소득
          상승 전 가입이 선택지예요.
        </p>
      </Section>

      <Section
        title="한도 결정 요인 체크리스트"
        source={`dashboard-research §3 · ${AS_OF}`}
      >
        {LIMIT_CHECKLIST.map((item) => (
          <div key={item} style={s.row}>
            <p style={s.rowTitle}>{item}</p>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          생애최초 핵심 혜택은 LTV 70%+DTI 60%. 취득세 감면은 12억 이하 최대
          200만(2028년까지)으로 작고, 우대는 1회 소진 성격이라 작은 집 먼저 사는
          전략은 주의하세요. 전세가율 참고: 동작 약 47~52%, 관악 약 54~62%(집계법별 범위).
        </p>
      </Section>

      <Section
        title={`서류 체크리스트 (${checked.size}/${DOCUMENTS.length})`}
        source={`dashboard-research §4 · ${AS_OF}. 체크는 이 기기에만 저장돼요.`}
      >
        <p style={s.warn}>
          너무 일찍 떼면 유효기간이 지나 재발급이에요. 신청 직전 일괄 발급이 원칙이고,
          면허증은 전문직 신용대출용이지 주담대 한도 근거가 아니에요.
        </p>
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

      <Section
        title="잔금 역산 타임라인"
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
          HF 보금자리론: 승인 신청 후 60일, 실행 승인 후 30일, 신청 90일 경과 시 실행 불가.
        </p>
      </Section>

      <Section title="비용" source={`dashboard-research §6 · ${AS_OF}`}>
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

      <Section title="함정·실패 사례" source={`dashboard-research §7 · ${AS_OF}`}>
        {TRAPS.map((t) => (
          <div key={t} style={s.row}>
            <p style={{ ...s.rowTitle, fontWeight: 600 }}>{t}</p>
          </div>
        ))}
        <p style={{ ...s.rowSub, marginTop: 12 }}>
          상담 전 확인 질문: 기존 대출 종류·만기, 급여 구조(인센티브 비중), 신용점수,
          단기 재직 소득 연환산 방식, MCI 현재 가입 가능 여부, KB 건당 3억 제한 현재
          유지 여부. 보금자리론 "신청일·실행일 중 낮은 금리"와 전문직 신용대출 "DSR
          별도 산정" 마케팅 주장은 공식 확인 실패라 반영하지 않았어요.
        </p>
      </Section>
    </section>
  );
}
