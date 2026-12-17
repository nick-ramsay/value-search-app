/** The Claude spark: a ring of rounded rays in Claude's clay orange. Decorative — callers label it. */
export default function ClaudeMark({ size = 16, color = "#D97757" }: { size?: number; color?: string }) {
  // 12 rays of alternating length around the centre, like the Claude mark.
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 * Math.PI) / 180;
    const inner = 3.2;
    const outer = i % 2 === 0 ? 11 : 8.6;
    return {
      x1: 12 + Math.sin(a) * inner,
      y1: 12 - Math.cos(a) * inner,
      x2: 12 + Math.sin(a) * outer,
      y2: 12 - Math.cos(a) * outer,
    };
  });
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      {rays.map((r, i) => (
        <line
          key={i}
          x1={r.x1.toFixed(2)}
          y1={r.y1.toFixed(2)}
          x2={r.x2.toFixed(2)}
          y2={r.y2.toFixed(2)}
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
