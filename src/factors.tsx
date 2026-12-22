import { useMemo, useState } from "react";
import { Fold } from "./ui";
import rawFactors from "./factors-data.json";

// 팩터 219 라이브러리.
// 원본: seoul-home-factors/factors.json — variants·source_urls 등 긴 필드는
// 제외하고 이름·분류·정의·언급수·효과크기·근거유형·제안 가중치만 추렸다.

interface Factor {
  id: string;
  name: string;
  cat: string;
  sub?: string;
  def: string;
  dir: string;
  mentions: number;
  ev: string[];
  w: number[];
  effect?: string;
}

const FACTORS = rawFactors as Factor[];

const EVIDENCE_LABEL: Record<string, string> = {
  paper: "논문",
  community: "커뮤니티",
  proptech: "프롭테크",
  public_data: "공공데이터",
};

const PAGE = 15;

export function FactorLibrary() {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("전체");
  const [onlyEffect, setOnlyEffect] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of FACTORS) counts.set(f.cat, (counts.get(f.cat) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FACTORS.filter((f) => {
      if (cat !== "전체" && f.cat !== cat) return false;
      if (onlyEffect && !f.effect) return false;
      if (!q) return true;
      return `${f.name} ${f.def} ${f.cat} ${f.sub ?? ""} ${f.effect ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [query, cat, onlyEffect]);

  const reset = (fn: () => void) => () => {
    fn();
    setShown(PAGE);
    setExpandedId(null);
  };

  const filtered = query.trim() !== "" || cat !== "전체" || onlyEffect;
  const catCount =
    cat === "전체" ? FACTORS.length : (categories.find(([name]) => name === cat)?.[1] ?? 0);

  return (
    <section aria-label="팩터 라이브러리">
      <p className="section-note">
        논문·커뮤니티·프롭테크·공공데이터 언급 653건 · 언급수 순 · 언급수≠중요도
      </p>

      <div className="field-input" style={{ marginBottom: 12 }}>
        <input
          type="search"
          value={query}
          placeholder="팩터 검색 (예: 주차)"
          aria-label="팩터 검색"
          onChange={(e) => reset(() => setQuery(e.target.value))()}
          style={{ fontSize: 16, fontWeight: 600 }}
        />
      </div>

      <Fold title="분류" summary={`${cat} · ${catCount}개${onlyEffect ? " · 효과크기만" : ""}`}>
        <div className="chip-row" role="group" aria-label="분류 필터" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`chip${cat === "전체" ? " on" : ""}`}
            onClick={reset(() => setCat("전체"))}
          >
            전체 {FACTORS.length}
          </button>
          {categories.map(([name, count]) => (
            <button
              key={name}
              type="button"
              className={`chip${cat === name ? " on" : ""}`}
              onClick={reset(() => setCat(name))}
            >
              {name} {count}
            </button>
          ))}
          <button
            type="button"
            className={`chip${onlyEffect ? " on" : ""}`}
            onClick={reset(() => setOnlyEffect((v) => !v))}
            aria-pressed={onlyEffect}
          >
            효과크기 있는 것만
          </button>
        </div>
      </Fold>

      {filtered && (
        <p className="section-note" role="status">
          {results.length}개 중 {Math.min(shown, results.length)}개 · 언급수 순
        </p>
      )}

      {results.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
            맞는 팩터 없음 — 검색어를 줄이거나 분류를 전체로 바꿔 다시 조회할 수 있습니다.
          </p>
        </div>
      ) : (
        <div className="card-list" style={{ gap: 8 }}>
          {results.slice(0, shown).map((f) => {
            const expanded = expandedId === f.id;
            return (
              <article className="card" key={f.id} style={{ padding: 0 }}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : f.id)}
                  style={{
                    width: "100%",
                    minHeight: 56,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: "none",
                    border: "none",
                    padding: "12px 16px",
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 15, fontWeight: 700, wordBreak: "keep-all" }}>
                    {f.name}
                  </span>
                  <span className="source-badge" title="수집된 언급 수">
                    언급 {f.mentions}
                  </span>
                </button>
                {expanded && (
                  <div style={{ padding: "0 16px 16px" }}>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>{f.def}</p>
                    {f.effect && (
                      <p
                        style={{
                          margin: "8px 0 0",
                          fontSize: 13,
                          lineHeight: 1.55,
                          color: "var(--blue)",
                          wordBreak: "keep-all",
                        }}
                      >
                        효과크기: {f.effect}
                      </p>
                    )}
                    <p className="card-meta" style={{ marginTop: 8 }}>
                      {f.cat}
                      {f.sub ? ` · ${f.sub}` : ""} · {f.dir} · 근거{" "}
                      {f.ev.map((e) => EVIDENCE_LABEL[e] ?? e).join("·")} · 제안 가중치{" "}
                      {f.w[0].toFixed(1)}–{f.w[1].toFixed(1)}/10 (출발점, 조정 전제)
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {results.length > shown && (
        <button
          type="button"
          className="chip-btn"
          style={{ display: "block", margin: "12px auto 0" }}
          onClick={() => setShown((s) => s + PAGE)}
        >
          {`더 보기 (${results.length - shown}개)`}
        </button>
      )}
    </section>
  );
}
