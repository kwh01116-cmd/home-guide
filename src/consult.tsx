import { useMemo, useState } from "react";
import { ceilingMan, dsrCapMan, formatMan, requiredCashMan } from "./calc";
import { SEOUL_DISTRICTS } from "./find";

// 상담: 자연어 조건을 규칙(키워드·정규식)으로 파싱해 슬롯으로 보여주고,
// 빠진 조건을 질문 칩으로 되묻는다. 매물·시세는 만들지 않는다.

export interface ConsultSlots {
  budgetMan: number | null;
  cashMan: number | null;
  incomeMan: number | null;
  districts: string[];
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

  const districts = SEOUL_DISTRICTS.filter((d) => {
    if (t.includes(d)) return true;
    const stem = d.replace(/구$/, "");
    return stem.length >= 2 && new RegExp(`${stem}(?=[\\s,·이나와과]|$)`).test(t);
  });
  districts.sort(
    (a, b) =>
      Math.min(...[t.indexOf(a), t.indexOf(a.replace(/구$/, ""))].filter((i) => i >= 0)) -
      Math.min(...[t.indexOf(b), t.indexOf(b.replace(/구$/, ""))].filter((i) => i >= 0)),
  );
  const regionAny = /서울\s*(전체|어디든|무관)|지역\s*무관/.test(t);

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
      question: "예산 상한은 얼마인가요?",
      answers: ["예산 5억 이하", "예산 7억 이하", "예산 10억 이하"],
    });
  if (s.districts.length === 0 && !s.regionAny)
    out.push({
      key: "region",
      question: "어느 지역을 보고 있나요?",
      answers: ["마포구", "은평구", "성북구", "서울 전체 무관"],
    });
  if (s.rooms === null)
    out.push({
      key: "rooms",
      question: "방은 몇 개 필요한가요?",
      answers: ["방 2개", "방 3개", "방 4개"],
    });
  if (s.walkMin === null && !s.nearStation)
    out.push({
      key: "walk",
      question: "역까지 도보 몇 분까지 괜찮나요?",
      answers: ["역 도보 5분", "역 도보 10분", "역 도보 15분"],
    });
  if (s.avoids.length === 0)
    out.push({
      key: "avoid",
      question: "피하고 싶은 조건이 있나요?",
      answers: ["언덕은 피하고 싶어요", "저층은 피하고 싶어요", "복도식은 피하고 싶어요"],
    });
  if (s.priorities.length === 0)
    out.push({
      key: "priority",
      question: "가장 중요한 건 무엇인가요?",
      answers: ["주차가 중요해요", "학군이 중요해요", "조용한 동네가 중요해요", "공원이 중요해요"],
    });
  if (s.cashMan === null)
    out.push({
      key: "cash",
      question: "지금 쓸 수 있는 현금은 얼마인가요? (대출 상한 계산용)",
      answers: ["현금 5천만원", "현금 1억", "현금 2억"],
    });
  return out;
}

// "현금 5천만원" 같은 답변 칩도 파싱되도록 천만원 단위를 보정한다.
function normalize(text: string): string {
  return text.replace(/([\d.]+)\s*천\s*만\s*원/g, (_, n: string) => `${Number(n) * 1000}만원`);
}

export function Consult() {
  const [text, setText] = useState("");
  const slots = useMemo(() => parseConsult(text), [text]);
  const missing = useMemo(() => missingQuestions(slots), [slots]);
  const hasInput = text.trim().length > 0;

  const append = (phrase: string) =>
    setText((prev) => (prev.trim() ? `${prev.replace(/[.。\s]+$/, "")}, ${phrase}` : phrase));

  const slotChips: [string, string][] = [];
  if (slots.budgetMan !== null) slotChips.push(["예산", `${formatMan(slots.budgetMan)} 이하`]);
  if (slots.cashMan !== null) slotChips.push(["현금", formatMan(slots.cashMan)]);
  if (slots.incomeMan !== null) slotChips.push(["소득", `연 ${formatMan(slots.incomeMan)}`]);
  if (slots.districts.length) slotChips.push(["지역", slots.districts.join("·")]);
  if (slots.regionAny) slotChips.push(["지역", "서울 전체"]);
  if (slots.rooms !== null) slotChips.push(["방", `${slots.rooms}개`]);
  if (slots.walkMin !== null) slotChips.push(["역 도보", `${slots.walkMin}분 이내`]);
  else if (slots.nearStation) slotChips.push(["역 도보", "역세권 희망"]);
  for (const a of slots.avoids) slotChips.push(["피할 것", a]);
  for (const p of slots.priorities) slotChips.push(["우선순위", p]);

  const grounds: string[] = [];
  const tradeoffs: string[] = [];
  const risks: string[] = [];
  const next: string[] = [];

  if (slots.budgetMan !== null) {
    // LTV 70%가 상한일 때의 최소 필요현금. DSR이 더 낮으면 필요현금은 늘어난다.
    const minCash = requiredCashMan(slots.budgetMan, slots.budgetMan);
    grounds.push(
      `예산 ${formatMan(slots.budgetMan)}이면 LTV 70% 기준 최소 현금 ${formatMan(minCash)}이 필요해요 (세금·수수료 제외, 소득에 따른 DSR 상한이 더 낮으면 필요현금은 더 늘어요).`,
    );
    if (slots.cashMan !== null && slots.cashMan < minCash)
      risks.push(
        `현금 ${formatMan(slots.cashMan)}으로는 최소 필요현금 ${formatMan(minCash)}에 ${formatMan(minCash - slots.cashMan)} 모자라요. 예산을 낮추거나 저축 기간이 필요해요.`,
      );
  }
  if (slots.cashMan !== null && slots.incomeMan !== null) {
    const ceiling = ceilingMan(slots.cashMan, dsrCapMan(slots.incomeMan));
    grounds.push(
      `현금 ${formatMan(slots.cashMan)}·연소득 ${formatMan(slots.incomeMan)} 기준 매수 상한은 약 ${formatMan(ceiling)}이에요 (LTV 70%·DSR 상한 기준, 세금·수수료 제외).`,
    );
    if (slots.budgetMan !== null && slots.budgetMan > ceiling)
      risks.push(`예산 ${formatMan(slots.budgetMan)}이 매수 상한 ${formatMan(ceiling)}을 넘어요.`);
  } else if (slots.budgetMan !== null) {
    risks.push("현금·소득이 없어 실제 대출 가능액을 확인하지 못했어요. 예산만으로는 살 수 있는지 판단할 수 없어요.");
  }
  if (slots.rooms !== null && slots.rooms >= 3)
    tradeoffs.push(`방 ${slots.rooms}개를 고수하면 같은 예산에서 면적·연식·역 거리 중 하나는 양보할 가능성이 커요.`);
  if (slots.walkMin !== null && slots.walkMin <= 5)
    tradeoffs.push("역 도보 5분 이내로 좁히면 후보가 크게 줄어요. 10분까지 넓혔을 때와 비교해 보세요.");
  if (slots.avoids.length >= 3)
    tradeoffs.push(`피할 조건이 ${slots.avoids.length}개예요. 전부 필수인지, 양보 가능한 게 있는지 순서를 정하면 후보가 늘어요.`);
  if (slots.priorities.length >= 3)
    tradeoffs.push(`우선순위가 ${slots.priorities.length}개예요. 1순위 하나를 정해 두면 후보 비교가 쉬워져요.`);
  if (slots.districts.length === 1 && !slots.regionAny)
    tradeoffs.push(`${slots.districts[0]}만 보면 비교 대상이 적어요. 인접 구를 하나 더 열어 두면 가격 비교가 돼요.`);
  if (missing.length > 0)
    risks.push(`아직 정해지지 않은 조건이 ${missing.length}개 있어요: ${missing.map((m) => m.question.replace(/\?$/, "")).join(" / ")}`);
  next.push("아래 질문 칩을 눌러 빠진 조건을 채워보세요.");
  next.push("조건 시뮬레이터에서 현금·소득을 바꿔 매수 상한과 부족액을 확인하세요.");
  if (slots.priorities.length)
    next.push(`팩터 라이브러리에서 '${slots.priorities[0]}' 관련 팩터의 언급수·효과크기를 확인하세요.`);
  next.push("후보를 찾으면 호가가 아니라 최근 실거래와 비교하세요. 이 상담은 매물·시세를 제공하지 않아요.");

  const conclusion = !hasInput
    ? "조건을 문장으로 적어 주세요."
    : slotChips.length === 0
      ? "아직 알아들은 조건이 없어요. 예산·지역·방 개수처럼 숫자와 지역명을 넣어 적어보세요."
      : missing.length === 0
        ? "조건이 다 모였어요. 이 조건으로 후보를 찾고 실거래와 비교할 단계예요."
        : `조건 ${slotChips.length}개를 알아들었고, ${missing.length}개가 아직 비어 있어요.`;

  return (
    <section aria-label="조건 상담">
      <h2 className="section-title">조건 상담</h2>
      <p className="section-note">
        규칙 기반 분석이며 AI가 아닙니다. 키워드와 숫자를 규칙으로 읽어 조건을
        정리할 뿐, 매물이나 시세를 지어내지 않아요.
      </p>

      <div className="card">
        <label className="field-label" htmlFor="consult-input">
          원하는 집을 문장으로 적어보세요
        </label>
        <textarea
          id="consult-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder="예: 마포구나 은평구에서 예산 8억 이하, 방 3개, 역 도보 10분. 언덕은 피하고 싶고 주차가 중요해요"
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
          <button type="button" className="expand-btn" onClick={() => setText("")}>
            지우기
          </button>
        )}
      </div>

      {hasInput && (
        <>
          <h3 className="section-title" style={{ fontSize: 16 }}>알아들은 조건</h3>
          {slotChips.length ? (
            <div className="chip-row">
              {slotChips.map(([label, value], i) => (
                <span key={`${label}-${value}-${i}`} className="chip on" style={{ display: "inline-flex", alignItems: "center" }}>
                  {label} · {value}
                </span>
              ))}
            </div>
          ) : (
            <p className="section-note">아직 없음</p>
          )}

          {missing.length > 0 && (
            <>
              <h3 className="section-title" style={{ fontSize: 16 }}>빠진 조건</h3>
              {missing.map((m) => (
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
              ))}
            </>
          )}

          <article className="card" aria-label="분석 카드">
            <p className="next-label">결론</p>
            <p className="next-text">{conclusion}</p>
            <dl className="detail">
              {grounds.length > 0 && (
                <div>
                  <dt>근거</dt>
                  <dd>{grounds.join(" ")}</dd>
                </div>
              )}
              {tradeoffs.length > 0 && (
                <div>
                  <dt>트레이드오프</dt>
                  <dd>{tradeoffs.join(" ")}</dd>
                </div>
              )}
              {risks.length > 0 && (
                <div>
                  <dt>리스크</dt>
                  <dd>{risks.join(" ")}</dd>
                </div>
              )}
              <div>
                <dt>다음 행동</dt>
                <dd>{next.join(" ")}</dd>
              </div>
            </dl>
          </article>
        </>
      )}
    </section>
  );
}
