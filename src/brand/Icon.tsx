import { ICONS, type IconName } from "./icons";

type IconProps = {
  name: IconName;
  /** px. 기본 24 */
  size?: number;
  /** 뜻이 있는 아이콘이면 이름을 주세요. 없으면 장식으로 숨겨요. */
  title?: string;
  className?: string;
};

/** 선은 글자색(currentColor), 면은 같은 색 + --icon-fill 투명도(기본 0.2, 활성 0.45, 흐림 0.14). */
export function Icon({ name, size = 24, title, className }: IconProps) {
  const { faces, lines } = ICONS[name];
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {faces.map((d, i) => (
        <path
          key={d}
          className={`icon-face icon-face-${i}`}
          d={d}
          fill="currentColor"
          style={{ fillOpacity: "var(--icon-fill, 0.2)" }}
        />
      ))}
      {lines.map((d, i) => (
        <path key={d} className={`icon-line icon-line-${i}`} d={d} />
      ))}
    </svg>
  );
}
