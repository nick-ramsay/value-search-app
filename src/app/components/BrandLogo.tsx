/**
 * The valuesearch.app mark: a magnifying glass over rising bars. Inline SVG
 * drawn in `--logo-mark` so it follows the light/dark theme (a deeper
 * mahogany on light, a lighter tint on dark) with a transparent background.
 * Keep the geometry in sync with public/logo.svg and src/app/icon.svg.
 */
export default function BrandLogo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="168 168 672 672"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="valuesearch.app"
    >
      <g style={{ stroke: "var(--logo-mark)", fill: "none" }}>
        <circle cx="464" cy="464" r="230" strokeWidth="64" />
        <line x1="627" y1="627" x2="775" y2="775" strokeWidth="64" strokeLinecap="round" />
      </g>
      <g style={{ fill: "var(--logo-mark)" }}>
        <rect x="372" y="464" width="34" height="70" rx="8" />
        <rect x="422" y="424" width="34" height="110" rx="8" />
        <rect x="472" y="384" width="34" height="150" rx="8" />
        <rect x="522" y="344" width="34" height="190" rx="8" />
      </g>
    </svg>
  );
}
