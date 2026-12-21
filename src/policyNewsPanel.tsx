// 부동산 정책·금융 뉴스 패널 — 청약 탭, 대시보드 다음·공공임대 앞.
// 공식(A등급) 보도자료 제목·출처·날짜·원문 링크·태그·등급만 보여준다.
// 본문 요약·숫자 요약 없음. 필터 상태는 패널 로컬.
import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_POLICY_NEWS_FILTER,
  fetchPolicyNews,
  filterPolicyNews,
  type PolicyNewsField,
  type PolicyNewsGrade,
  type PolicyNewsItem,
  type PolicyNewsResult,
} from "./policyNews";
import { Fold } from "./ui";

const FIELDS: Array<PolicyNewsField | "전체"> = [
  "전체", "정책", "청약·공급", "대출·금리", "세금", "규제지역", "전월세",
  "시장·가격지표", "은행·금융상품",
];
const GRADE_OPTIONS: Array<{ label: string; grades: PolicyNewsGrade[] }> = [
  { label: "핵심만", grades: ["핵심"] },
  { label: "핵심+주요", grades: ["핵심", "주요"] },
  { label: "참고까지", grades: ["핵심", "주요", "참고"] },
];

function fetchedAtLabel(iso: string | null): string {
  if (!iso) return "갱신 시각 미확인";
  const kst = new Date(Date.parse(iso) + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const mm = String(kst.getUTCMinutes()).padStart(2, "0");
  return `마지막 갱신 ${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${hh}:${mm}`;
}

function NewsCard({ item }: { item: PolicyNewsItem }) {
  return (
    <article className="card policy-news-card">
      <div className="chip-row policy-news-tags">
        <span className="signal-chip">{item.grade}</span>
        {item.fields.map((f) => (
          <span key={f} className="signal-chip">{f}</span>
        ))}
        <span className="signal-chip">
          {item.trust === "A" ? "공식 원문" : "언론 신호"}
        </span>
        {item.direction && <span className="signal-chip">{item.direction}</span>}
      </div>
      <h3 className="policy-news-title">
        <a href={item.url} target="_blank" rel="noreferrer">
          {item.title}
        </a>
      </h3>
      <p className="card-meta">
        {item.source} · {item.publishedAt ?? "날짜 미확인"}
        {item.alsoFrom && item.alsoFrom.length > 0
          ? ` · 관련 보도 ${item.alsoFrom.join(", ")}`
          : ""}
      </p>
      {(item.gradeReasons.length > 0 || item.audiences.length > 0) && (
        <p className="card-meta">
          {item.gradeReasons.length > 0
            ? `등급 근거: ${item.gradeReasons.join(", ")}`
            : ""}
          {item.gradeReasons.length > 0 && item.audiences.length > 0
            ? " · "
            : ""}
          {item.audiences.length > 0
            ? `영향 대상: ${item.audiences.join(", ")}`
            : ""}
        </p>
      )}
    </article>
  );
}

export function PolicyNewsPanel() {
  const [result, setResult] = useState<PolicyNewsResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [field, setField] = useState<PolicyNewsField | "전체">(
    DEFAULT_POLICY_NEWS_FILTER.field,
  );
  const [grades, setGrades] = useState<PolicyNewsGrade[]>(
    DEFAULT_POLICY_NEWS_FILTER.grades,
  );
  const [officialOnly, setOfficialOnly] = useState(
    DEFAULT_POLICY_NEWS_FILTER.officialOnly,
  );

  const load = async () => {
    try {
      setResult(await fetchPolicyNews());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const visible = useMemo(
    () =>
      result
        ? filterPolicyNews(result.items, { field, grades, officialOnly })
        : [],
    [result, field, grades, officialOnly],
  );
  const head = visible.slice(0, 3);
  const rest = visible.slice(3);

  return (
    <section aria-label="부동산 정책 뉴스" className="policy-news">
      <div className="card policy-news-card">
        <h2 className="section-title policy-news-heading">
          부동산 정책·금융 뉴스
        </h2>
        <p className="card-meta">
          조회 시점 기준 · 출처 원문 링크
          {result && (
            <>
              <br />
              {fetchedAtLabel(result.fetchedAt)}
              {result.stale ? " · 이전 조회 결과" : ""}
            </>
          )}
        </p>
        {result?.note && <p className="section-note">{result.note}</p>}

        <div className="chip-row chip-scroll" role="group" aria-label="분야 필터">
          {FIELDS.map((f) => (
            <button
              key={f}
              type="button"
              className={field === f ? "chip on" : "chip"}
              aria-pressed={field === f}
              onClick={() => setField(f)}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="chip-row" role="group" aria-label="중요도 필터">
          {GRADE_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={grades.join() === opt.grades.join() ? "chip on" : "chip"}
              aria-pressed={grades.join() === opt.grades.join()}
              onClick={() => setGrades(opt.grades)}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            className={officialOnly ? "chip on" : "chip"}
            aria-pressed={officialOnly}
            onClick={() => setOfficialOnly((v) => !v)}
          >
            공식만 보기
          </button>
        </div>

        {!result && !failed && (
          <p className="section-note">공식 출처를 조회하고 있어요…</p>
        )}
        {(failed || (result && !result.ok)) && (
          <div className="dup-box">
            <p className="card-meta">
              {result?.note ??
                "정책 뉴스를 불러오지 못했어요. 청약 공고는 그대로 볼 수 있어요."}
            </p>
            <button type="button" className="btn" onClick={() => void load()}>
              다시 불러오기
            </button>
          </div>
        )}
        {result?.ok && visible.length === 0 && (
          <p className="section-note">
            이 조건에 맞는 공식 발표가 아직 없어요. 등급을 넓혀 보세요.
          </p>
        )}
      </div>

      {head.length > 0 && (
        <div className="card-list policy-news-list">
          {head.map((item) => (
            <NewsCard key={item.url} item={item} />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <Fold title="정책 뉴스 더 보기" summary={`${rest.length}건`}>
          <div className="card-list policy-news-list">
            {rest.map((item) => (
              <NewsCard key={item.url} item={item} />
            ))}
          </div>
        </Fold>
      )}
    </section>
  );
}
