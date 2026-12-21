import { useEffect, useState } from "react";

/**
 * 데스크톱 레이아웃 여부. 기본은 1024px 이상이고, 청약 상세 패널처럼
 * 더 넓은 화면에서만 패널로 여는 곳은 minWidth를 따로 넘긴다.
 * JS로 판단해야 하는 경우(드로어 대신 패널 등)는 이 훅 하나만 쓴다.
 * CSS로 되는 배치는 desktop.css의 @media가 맡는다.
 */
export function useMediaQuery(minWidth = 1024): boolean {
  const query = `(min-width: ${minWidth}px)`;
  const [matches, setMatches] = useState<boolean>(
    () =>
      typeof window !== "undefined" && window.matchMedia(query).matches,
  );

  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}
