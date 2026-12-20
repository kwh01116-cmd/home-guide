import { useEffect, useState } from "react";

/**
 * 데스크톱 레이아웃(1024px 이상) 여부. JS로 판단해야 하는 경우
 * (드로어 대신 패널, 접힌 목록 펼침 등)는 이 훅 하나만 쓴다.
 * CSS로 되는 배치는 desktop.css의 @media (min-width: 1024px)가 맡는다.
 */
export function useMediaQuery(): boolean {
  const [matches, setMatches] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches,
  );

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return matches;
}
