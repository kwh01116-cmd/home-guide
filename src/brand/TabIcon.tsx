import { useId } from "react";

/**
 * 탭 전용 아이콘 (탭 모션 v2, 2026-12-21).
 * 목업 seoul-home-intel/tab-motion-v2-20261221/mockup-v2.html 사양:
 * 탭마다 600ms 이내 작은 이야기(지붕 열림+하트 연기+창문 점등 /
 * 돋보기 스윕+핀 발견 / 티켓 절취+당첨 별 / 경로 그리기+깃발 /
 * 반지 맞물림+신분증 빛 스윕). 자체 인라인 SVG + styles.css
 * 키프레임만 쓰므로 번들 추가 의존성은 없다.
 * 부품 클래스(tm-*)와 활성/재생 스타일은 styles.css의
 * "탭 아이콘 모션 v2" 블록이 맡는다. Revert: 이 파일과 그 블록,
 * App.tsx의 TabIcon 사용을 v1(Icon + tab-icon-motion)로 되돌린다.
 */
export type TabIconName = "home" | "find" | "cheongyak" | "ways" | "me";

type TabIconProps = {
  name: TabIconName;
  /** px. 기본 28 */
  size?: number;
  className?: string;
};

export function TabIcon({ name, size = 28, className }: TabIconProps) {
  // 신분증 빛 스윕 clipPath가 인스턴스마다 겹치지 않게 고유 id 발급
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg
      className={className ? `tab-svg ${className}` : "tab-svg"}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={true}
      focusable="false"
    >
      {name === "home" && (
        <>
          <path className="tm-part tm-chimney" d="M21 11V6.5h3.2V12.6" />
          <path
            className="tm-part tm-smoke-heart tm-accent"
            d="M22.6 5.4c-1-1.3-3-.7-3 .8 0 1.2 1.6 2.2 3 3.2 1.4-1 3-2 3-3.2 0-1.5-2-2.1-3-.8z"
            fill="#e56b6f"
            stroke="none"
          />
          <path d="M7.5 14.5V26.5h17V14.5" />
          <rect className="tm-part tm-window" x="10" y="17.5" width="5" height="5" rx="1" />
          <path d="M12.5 17.5v5M10 20h5" strokeWidth={1.2} />
          <path d="M19 26.5v-6h4v6" />
          <path className="tm-part tm-roof" d="M4.5 15.5 16 6.5l11.5 9" />
        </>
      )}
      {name === "find" && (
        <>
          <path className="tm-part tm-map-fold" d="M4.5 8.5 11 6l7 2 9.5-2.5v17L18 25l-7-2-6.5 2.5z" />
          <path className="tm-part tm-map-fold" d="M11 6v17M18 8v17" strokeWidth={1.2} opacity={0.45} />
          <g className="tm-part tm-lens">
            <circle className="tm-lens-glass" cx="14" cy="15" r="7" />
            <circle cx="14" cy="15" r="7" />
            <path d="m19.2 20.2 5.3 5.3" strokeWidth={2.6} />
            <path d="M10.5 11.5a4.6 4.6 0 0 1 2.6-1.8" stroke="#d9a441" strokeWidth={1.6} />
          </g>
          <path
            className="tm-part tm-pin tm-accent"
            d="M16.5 6.8c2.4 0 3.9 1.6 3.9 3.6 0 2.7-3.9 6-3.9 6s-3.9-3.3-3.9-6c0-2 1.5-3.6 3.9-3.6z"
            fill="#d9a441"
          />
          <circle className="tm-part tm-pin" cx="16.5" cy="10.5" r="1.4" fill="#fff" stroke="none" />
        </>
      )}
      {name === "cheongyak" && (
        <>
          <g className="tm-part tm-ticket-body">
            <path d="M6 9.5h20a2.5 2.5 0 0 1 2.5 2.5v1.6a3 3 0 0 0 0 6v1.9A2.5 2.5 0 0 1 26 24H6a2.5 2.5 0 0 1-2.5-2.5v-1.9a3 3 0 0 0 0-6V12A2.5 2.5 0 0 1 6 9.5z" />
            <path d="M8.5 14.5h6.5M8.5 19h4.5" strokeWidth={1.5} opacity={0.55} />
          </g>
          <path className="tm-part tm-perf" d="M20.5 11v.1M20.5 14.5v.1M20.5 18v.1M20.5 21.5v.1" strokeWidth={2.4} />
          <g className="tm-part tm-stub">
            <path
              d="M20.5 9.5H26a2.5 2.5 0 0 1 2.5 2.5v1.6a3 3 0 0 0 0 6v1.9A2.5 2.5 0 0 1 26 24h-5.5z"
              fill="#d9a441"
              fillOpacity={0.22}
            />
          </g>
          <path
            className="tm-part tm-star tm-accent"
            d="M24.5 8.2l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z"
            fill="#d9a441"
            stroke="none"
          />
        </>
      )}
      {name === "ways" && (
        <>
          <path d="M4.5 21.5h6M16.5 23.5v-6M12.5 15.5v-6M21.5 11.5h6" strokeWidth={1.3} opacity={0.35} />
          <path className="tm-route-base" d="M6 26.5h8v-7H8v-7h10v-5h5" />
          <path
            className="tm-part tm-route-draw"
            pathLength={100}
            d="M6 26.5h8v-7H8v-7h10v-5h5"
            stroke="#2e8b6e"
            strokeWidth={2.4}
          />
          <circle cx="6" cy="26.5" r="2.2" />
          <circle className="tm-part tm-traveler" cx="6" cy="26.5" r="1.9" fill="#d9a441" stroke="none" />
          <g className="tm-part tm-flag tm-accent">
            <path d="M23 15V4.5" />
            <path d="M23 4.8l6.5 2.4L23 9.6z" fill="#d9a441" />
          </g>
        </>
      )}
      {name === "me" && (
        <>
          <defs>
            <clipPath id={clipId}>
              <rect x="4" y="6.5" width="24" height="17" rx="3" />
            </clipPath>
          </defs>
          <rect x="4" y="6.5" width="24" height="17" rx="3" />
          <g clipPath={`url(#${clipId})`}>
            <rect
              className="tm-part tm-sweep"
              x="10"
              y="2"
              width="5"
              height="26"
              fill="#ffffff"
              stroke="none"
              transform="rotate(18 12.5 15)"
            />
          </g>
          <circle className="tm-part tm-id-head" cx="11.5" cy="13" r="3.1" />
          <path d="M6.5 21.5c1-3.2 2.8-4.6 5-4.6s4 1.4 5 4.6" />
          <path d="M19.5 11.5h5M19.5 15.5h5M19.5 19.5h3.2" strokeWidth={1.5} opacity={0.55} />
          <circle className="tm-part tm-ring-l tm-accent" cx="13.2" cy="25.8" r="3.4" stroke="#d9a441" strokeWidth={2.1} />
          <circle className="tm-part tm-ring-r tm-accent" cx="18.8" cy="25.8" r="3.4" stroke="#e56b6f" strokeWidth={2.1} />
          <path
            className="tm-part tm-ring-l tm-accent"
            d="M13.2 20.6l1.3 1.5-1.3 1.3-1.3-1.3z"
            fill="#d9a441"
            stroke="none"
          />
        </>
      )}
    </svg>
  );
}
