import { useMemo, useState } from "react";
import {
  assumptionText,
  ceilingForConditions,
  conditionsForRegionSelection,
  evaluateCandidate,
  formatMan,
  type Conditions,
} from "./calc";
import { GYEONGGI_DISTRICTS, SEOUL_DISTRICTS } from "./find";
import type { Sido } from "./regions";
import { Fold } from "./ui";

// 상담: 자연어 조건을 규칙(키워드·정규식)으로 파싱해 슬롯으로 보여주고,
// 빠진 조건을 질문 칩으로 되묻는다. 매물·시세는 만들지 않는다.

export interface ConsultSlots {
  budgetMan: number | null;
  cashMan: number | null;
  incomeMan: number | null;
  districts: string[];
  sido: Sido;
  regionAny: boolean;
  rooms: number | null;
  walkMin: number | null;
  nearStation: boolean;
  avoids: string[];
  priorities: string[];
}

const AVOID_KEYWORDS: [string, string[]][] = [
  ["언덕", ["언덕", "경사"]],
  ["저층", ["저층"]],
  ["복도식", ["복도식"]],
  ["북향", ["북향"]],
  ["소음", ["소음", "시끄"]],
  ["주차 부족", ["주차 부족", "주차난", "주차가 부족"]],
  ["소규모 단지", ["소규모", "나홀로"]],
  ["오래된 건물", ["구축", "오래된", "낡은"]],
  ["대로변", ["대로변", "큰길"]],
  ["유흥가", ["유흥"]],
];

const PRIORITY_KEYWORDS: [string, string[]][] = [
  ["역 접근성", ["역세권", "역 가까", "교통"]],
  ["주차", ["주차"]],
  ["학군", ["학군", "학교", "학원가"]],
  ["조용함", ["조용", "한적"]],
  ["공원·녹지", ["공원", "녹지", "산책"]],
  ["상권·편의", ["상권", "마트", "편의시설", "시장"]],
  ["신축·연식", ["신축", "새 건물", "연식"]],
  ["평지", ["평지"]],
  ["조망", ["조망", "한강", "뷰"]],
  ["관리비", ["관리비"]],
  ["대단지", ["대단지", "세대수"]],
  ["채광·남향", ["남향", "채광", "햇빛"]],
  ["안전·치안", ["치안", "안전"]],
  ["넓은 면적", ["넓", "면적", "평형"]],
];

function parseMoney(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const m = text.match(
      new RegExp(`${label}[^0-9]{0,8}([\\d.]+)\\s*억(?:\\s*([\\d,]{1,5})\\s*(천)?)?`),
    );
    if (m)
      return (
        Math.round(Number(m[1]) * 10_000) +
        (m[2] ? Number(m[2].replace(/,/g, "")) * (m[3] ? 1_000 : 1) : 0)
      );
    const man = text.match(new RegExp(`${label}[^0-9]{0,8}([\\d,]{3,})\\s*만`));
    if (man) return Number(man[1].replace(/,/g, ""));
  }
  return null;
}

export function parseConsult(text: string): ConsultSlots {
  const t = normalize(text).replace(/\s+/g, " ").trim();

  const cashMan = parseMoney(t, ["현금", "모은 돈", "자기자본", "보유 자금", "종잣돈"]);
  const incomeMan = parseMoney(t, ["연봉", "연소득", "소득"]);
  let budgetMan = parseMoney(t, ["예산", "매매가", "가격", "집값"]);
  if (budgetMan === null) {
    // 라벨 없는 "7억 이하"류는 예산으로 본다. 단, 현금·소득으로 이미 잡힌 값은 제외.
    const m = t.match(/([\d.]+)\s*억(?:\s*([\d,]{1,5})\s*(천)?)?\s*(?:이하|까지|안쪽|내외|정도)?/);
    if (m) {
      const v =
        Math.round(Number(m[1]) * 10_000) +
        (m[2] ? Number(m[2].replace(/,/g, "")) * (m[3] ? 1_000 : 1) : 0);
      if (v !== cashMan && v !== incomeMan) budgetMan = v;
    }
  }

  const seoulDistricts = SEOUL_DISTRICTS.filter((d) => {
    if (t.includes(d)) return true;
    const stem = d.replace(/구$/, "");
    return stem.length >= 2 && new RegExp(`${stem}(?=[\s,·이나와과]|$)`).test(t);
  });
  // 경기: 표시이름("성남 분당구")·행정명("성남시 분당구")·단독 시("과천")를 본다.
  // "광주"는 광주광역시와 겹쳐 경기 맥락이 있을 때만 광주시로 읽는다.
  const gyeonggiDistricts = GYEONGGI_DISTRICTS.filter((d) => {
    if (t.includes(d)) return true;
    const [cityStem, gu] = d.split(" ");
    if (gu) return t.includes(gu) && (t.includes(`${cityStem}시`) || t.includes(cityStem));
    const stem = d.replace(/(시|군)$/, "");
    if (stem === "광주") return /경기/.test(t) && /광주/.test(t) && !/광주광역시/.test(t);
    return stem.length >= 2 && new RegExp(`${stem}(시|군)?(?=[\s,·이나와과]|$)`).test(t);
  });
  const sido: Sido =
    /경기\s*(전역|전체|어디든|무관)/.test(t) ||
    (gyeonggiDistricts.length > 0 && seoulDistricts.length === 0)
      ? "gyeonggi"
      : "seoul";
  const districts = sido === "gyeonggi" ? gyeonggiDistricts : seoulDistricts;
  districts.sort((a, b) => t.indexOf(a.split(" ")[0]) - t.indexOf(b.split(" ")[0]));
  const regionAny =
    /서울\s*(전역|전체|어디든|무관)|경기\s*(전역|전체|어디든|무관)|지역\s*(무관|서울\s*전역|경기\s*전역)/.test(t);

  const roomWord: Record<string, number> = { 원룸: 1, 투룸: 2, 쓰리룸: 3, 포룸: 4 };
  const rooms =
    Number(t.match(/방\s*(\d)/)?.[1] ?? 0) ||
    roomWord[Object.keys(roomWord).find((w) => t.includes(w)) ?? ""] ||
    null;

  const walkMin = Number(t.match(/(?:역\s*)?도보\s*(\d+)\s*분/)?.[1] ?? 0) || null;
  const nearStation = /역세권|역\s*가까/.test(t);

  // 절 단위로 나눠 부정 표현이 있는 절의 키워드는 '피할 것',
  // 중요·우선 표현이 있는 절의 키워드는 '우선순위'로 분류한다.
  const clauses = t.split(/[,·]|그리고|하지만|그런데/);
  const avoids = new Set<string>();
  const priorities = new Set<string>();
  for (const clause of clauses) {
    const negative = /피하|싫|제외|없었으면|없어야|안\s*돼|안\s*됐|빼고/.test(clause);
    const important = /중요|우선|꼭|원해|좋겠|필수|챙기/.test(clause);
    for (const [label, words] of AVOID_KEYWORDS) {
      if (negative && words.some((w) => clause.includes(w))) avoids.add(label);
    }
    for (const [label, words] of PRIORITY_KEYWORDS) {
      if (important && words.some((w) => clause.includes(w))) priorities.add(label);
    }
  }
  // "언덕 없는"처럼 절 전체가 부정으로 안 잡히는 경우 보완
  for (const [label, words] of AVOID_KEYWORDS) {
    if (words.some((w) => new RegExp(`${w}\\s*(이|가)?\\s*없`).test(t))) avoids.add(label);
  }
  if (nearStation) priorities.add("역 접근성");
  if (avoids.has("주차 부족")) priorities.delete("주차");

  return {
    budgetMan,
    cashMan,
    incomeMan,
    districts,
    sido,
    regionAny,
    rooms,
    walkMin,
    nearStation,
    avoids: [...avoids],
    priorities: [...priorities],
  };
}

interface MissingQuestion {
  key: string;
  question: string;
  answers: string[];
}

function missingQuestions(s: ConsultSlots): MissingQuestion[] {
  const out: MissingQuestion[] = [];
  if (s.budgetMan === null)
    out.push({
      key: "budget",
      question: "예산 상한은?",
      answers: ["예산 5억 이하", "예산 7억 이하", "예산 10억 이하"],
    });
  if (s.districts.length === 0 && !s.regionAny)
    out.push({
      key: "region",
      question: "지역은?",
      answers: ["마포구", "성남 분당구", "수원 영통구", "서울 전체 무관", "경기 전체 무관"],
    });
  if (s.rooms === null)
    out.push({
      key: "rooms",
      question: "방 개수는?",
      answers: ["방 2개", "방 3개", "방 4개"],
    });
  if (s.walkMin === null && !s.nearStation)
    out.push({
      key: "walk",
      question: "역 도보 허용 범위는?",
      answers: ["역 도보 5분", "역 도보 10분", "역 도보 15분"],
    });
  if (s.avoids.length === 0)
    out.push({
      key: "avoid",
      question: "피할 조건은?",
      answers: ["언덕은 피하고 싶어요", "저층은 피하고 싶어요", "복도식은 피하고 싶어요"],
    });
  if (s.priorities.length === 0)
    out.push({
      key: "priority",
      question: "가장 중요한 건?",
      answers: ["주차가 중요해요", "학군이 중요해요", "조용한 동네가 중요해요", "공원이 중요해요"],
    });
  if (s.cashMan === null)
    out.push({
      key: "cash",
      question: "현금은? (대출 상한용)",
      answers: ["현금 5천만원", "현금 1억", "현금 2억"],
    });
  return out;
}

// "현금 5천만원" 같은 답변 칩도 파싱되도록 천만원 단위를 보정한다.
function normalize(text: string): string {
  return text.replace(/([\d.]+)\s*천\s*만\s*원/g, (_, n: string) => `${Number(n) * 1000}만원`);
}

export interface ConsultApplyPatch {
  cashMan?: number;
  incomeMan?: number;
  budgetMan?: number;
  sido?: Sido;
  districts?: string[];
  rooms?: number;
  walkMin?: number;
  avoids?: string[];
}

export function Consult({
  initialText = "",
  onApply,
}: {
  initialText?: string;
  /** 상담 결과를 내 조건(현금·소득 + 검색 조건)에 적용한다. */
  onApply?: (patch: ConsultApplyPatch) => void;
} = {}) {
  const [text, setText] = useState(initialText);
  const [applied, setApplied] = useState(false);
  const slots = useMemo(() => parseConsult(text), [text]);
  const missing = useMemo(() => missingQuestions(slots), [slots]);
  const hasInput = text.trim().length > 0;

  const append = (phrase: string) => {
    setApplied(false);
    setText((prev) => (prev.trim() ? `${prev.replace(/[.。\s]+$/, "")}, ${phrase}` : phrase));
  };

  // 칩은 "라벨 값" 한 덩어리 — 구분자 어절을 만들지 않는다.
  const slotChips: string[] = [];
  if (slots.budgetMan !== null) slotChips.push(`예산 ${formatMan(slots.budgetMan)} 이하`);
  if (slots.cashMan !== null) slotChips.push(`현금 ${formatMan(slots.cashMan)}`);
  if (slots.incomeMan !== null) slotChips.push(`연소득 ${formatMan(slots.incomeMan)}`);
  if (slots.districts.length) slotChips.push(`지역 ${slots.districts.join("·")}`);
  if (slots.regionAny) slotChips.push(`지역 ${slots.sido === "gyeonggi" ? "경기" : "서울"} 전역`);
  if (slots.rooms !== null) slotChips.push(`방 ${slots.rooms}개`);
  if (slots.walkMin !== null) slotChips.push(`역도보 ${slots.walkMin}분 이내`);
  else if (slots.nearStation) slotChips.push("역도보 역세권 희망");
  for (const a of slots.avoids) slotChips.push(`피할것 ${a}`);
  for (const p of slots.priorities) slotChips.push(`우선 ${p}`);

  // 숫자는 칩으로 한 번만. 아래 줄글은 숫자를 반복하지 않는다.
  const numberChips: string[] = [];
  const grounds: string[] = [];
  const tradeoffs: string[] = [];
  const risks: string[] = [];
  const next: string[] = [];

  // 상한·최소현금은 메인 화면과 같은 calc 경로(ceilingForConditions/
  // evaluateCandidate: 기존대출 차감·세금·중개 포함)를 쓴다. 상담에서
  // 받지 않은 기존대출·생애최초·규제 여부는 기본 전제(기존대출 0·서울
  // 규제·생애최초)로 두고 근거에 명시한다.
  const consultConditions: Conditions = conditionsForRegionSelection(
    { cashMan: slots.cashMan ?? 0, incomeMan: slots.incomeMan ?? 0, existingDebtMan: 0 },
    slots.sido,
    slots.regionAny ? [] : slots.districts,
  );
  const minCash =
    slots.budgetMan !== null
      ? evaluateCandidate(slots.budgetMan, {
          ...consultConditions,
          // 소득 미입력 시 DSR이 묶지 않게 해 LTV·가격상한 기준 최소현금을 본다.
          incomeMan: slots.incomeMan ?? 999_999,
        }).requiredCashMan
      : null;
  if (minCash !== null) numberChips.push(`최소현금 ${formatMan(minCash)}`);
  const ceiling =
    slots.cashMan !== null && slots.incomeMan !== null
      ? ceilingForConditions(consultConditions)
      : null;
  if (ceiling !== null) numberChips.push(`매수상한 ${formatMan(ceiling)}`);
  if (minCash !== null && slots.cashMan !== null && slots.cashMan < minCash)
    numberChips.push(`부족 ${formatMan(minCash - slots.cashMan)}`);

  if (minCash !== null || ceiling !== null)
    grounds.push(
      `메인 상한과 같은 계산(세금·중개 추정 포함). 기존대출 미입력이라 0으로 가정 — ${assumptionText(consultConditions)}`,
    );
  if (minCash !== null && slots.cashMan !== null && slots.cashMan < minCash)
    risks.push("현금이 최소현금에 못 미침 — 예산 하향 또는 저축 기간 필요");
  if (ceiling !== null && slots.budgetMan !== null && slots.budgetMan > ceiling)
    risks.push("예산이 매수상한 초과");
  else if (slots.budgetMan !== null && ceiling === null)
    risks.push("현금·소득 없어 대출 가능액 미확인 — 예산만으로 판단 불가");

  if (slots.rooms !== null && slots.rooms >= 3)
    tradeoffs.push("방 개수 고수 시 면적·연식·역 거리 중 양보 가능성");
  if (slots.walkMin !== null && slots.walkMin <= 5)
    tradeoffs.push("좁은 역도보 조건이면 후보 급감 — 범위 넓혀 비교");
  if (slots.avoids.length >= 3)
    tradeoffs.push("피할 조건 많음 — 필수/양보 순서 정하면 후보 증가");
  if (slots.priorities.length >= 3)
    tradeoffs.push("우선순위 많음 — 1순위 정하면 비교 쉬움");
  if (slots.districts.length === 1 && !slots.regionAny)
    tradeoffs.push("한 지역만 보면 비교 대상 적음 — 인접 구 추가 권장");

  next.push("시뮬레이터에서 현금·소득 바꿔 상한·부족액 확인");
  if (slots.priorities.length)
    next.push(`팩터에서 '${slots.priorities[0]}' 언급수·효과크기 확인`);
  next.push("후보 호가 대신 최근 실거래와 비교");

  const conclusion =
    slotChips.length === 0
      ? "알아들은 조건 없음 — 예산·지역·방 개수를 숫자로 적어보세요"
      : missing.length === 0
        ? "조건 완성 — 후보 찾고 실거래와 비교할 단계"
        : `조건 ${slotChips.length}개 파악 · ${missing.length}개 비어 있음`;

  const questionBlock = (m: MissingQuestion) => (
    <div key={m.key} style={{ marginBottom: 12 }}>
      <p style={{ margin: "0 4px 8px", fontSize: 14, fontWeight: 700 }}>{m.question}</p>
      <div className="chip-row" style={{ marginBottom: 0 }}>
        {m.answers.map((a) => (
          <button key={a} type="button" className="chip" onClick={() => append(a)}>
            {a}
          </button>
        ))}
      </div>
    </div>
  );

  const analysisGroups: [string, string[]][] = [
    ["근거", grounds],
    ["트레이드오프", tradeoffs],
    ["리스크", risks],
    ["다음", next],
  ].filter(([, items]) => items.length > 0) as [string, string[]][];

  return (
    <section aria-label="조건 상담">

      <div className="card">
        <label className="field-label" htmlFor="consult-input">
          원하는 조건을 문장으로
        </label>
        <textarea
          id="consult-input"
          value={text}
          onChange={(e) => { setApplied(false); setText(e.target.value); }}
          rows={3}
          placeholder="예: 성남 분당구, 예산 8억 이하, 방 3개, 역 도보 10분"
          style={{
            width: "100%",
            resize: "vertical",
            minHeight: 84,
            fontSize: 16,
            lineHeight: 1.55,
            border: "1px solid var(--line)",
            borderRadius: 14,
            padding: "12px 14px",
            color: "var(--ink)",
            background: "var(--surface-2)",
            fontFamily: "inherit",
          }}
        />
        {hasInput && (
          <button
            type="button"
            className="chip-btn"
            style={{ marginTop: 10 }}
            onClick={() => setText("")}
          >
            지우기
          </button>
        )}
      </div>

      {hasInput && (
        <>
          {/* 결론 1줄 먼저, 칩·숫자 다음, 줄글은 접힘 안 */}
          <p className="conclusion" style={{ margin: "16px 4px 12px" }}>
            {conclusion}
          </p>
          {slotChips.length > 0 && (
            <div className="chip-row">
              {slotChips.map((chip, i) => (
                <span
                  key={`${chip}-${i}`}
                  className="chip on"
                  style={{ display: "inline-flex", alignItems: "center" }}
                >
                  {chip}
                </span>
              ))}
            </div>
          )}
          {numberChips.length > 0 && (
            <div className="chip-row" aria-label="계산 결과">
              {numberChips.map((chip) => (
                <span
                  key={chip}
                  className="chip"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    color: "var(--blue)",
                    fontWeight: 800,
                  }}
                >
                  {chip}
                </span>
              ))}
            </div>
          )}

          {onApply && slotChips.length > 0 && (
            <button
              type="button"
              className="btn primary"
              style={{ width: "100%", marginBottom: 12 }}
              onClick={() => {
                onApply({
                  ...(slots.cashMan !== null ? { cashMan: slots.cashMan } : {}),
                  ...(slots.incomeMan !== null ? { incomeMan: slots.incomeMan } : {}),
                  ...(slots.budgetMan !== null ? { budgetMan: slots.budgetMan } : {}),
                  ...(slots.regionAny
                    ? { sido: slots.sido, districts: [] }
                    : slots.districts.length
                      ? { sido: slots.sido, districts: slots.districts }
                      : {}),
                  ...(slots.rooms !== null ? { rooms: slots.rooms } : {}),
                  ...(slots.walkMin !== null ? { walkMin: slots.walkMin } : {}),
                  ...(slots.avoids.length ? { avoids: slots.avoids } : {}),
                });
                setApplied(true);
              }}
            >
              {applied ? "내 조건에 적용됨" : "이 조건을 내 조건에 적용"}
            </button>
          )}
          {applied && (
            <p className="section-note" role="status">
              현금·소득과 검색 조건(지역·예산·방·역도보·피할 조건)에 반영했어요.
            </p>
          )}

          {/* 주 행동 1개: 빠진 질문은 첫 번째만, 나머지는 접힘 */}
          {missing.length > 0 && questionBlock(missing[0])}
          {missing.length > 1 && (
            <Fold title="다른 질문" summary={`${missing.length - 1}개`}>
              {missing.slice(1).map(questionBlock)}
            </Fold>
          )}

          <Fold
            title="분석 근거"
            summary={
              tradeoffs.length + risks.length > 0
                ? `트레이드오프 ${tradeoffs.length} · 리스크 ${risks.length}`
                : "특이사항 없음"
            }
          >
            <dl className="detail" style={{ marginTop: 0, borderTop: "none" }}>
              {analysisGroups.map(([label, items]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {items.map((item) => (
                      <span key={item} style={{ display: "block" }}>
                        {item}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </Fold>
        </>
      )}
    </section>
  );
}
