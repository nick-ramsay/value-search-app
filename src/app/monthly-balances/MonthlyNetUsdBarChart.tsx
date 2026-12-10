"use client";

import { useId, useMemo, useRef, useState } from "react";
import { formatMoneyAmount } from "@/lib/iso4217-currencies";
import { parseMonthKey } from "@/lib/monthly-balances";
import { buildAreaPath, computeLabelStep, shouldShowLabel, toLineSegments } from "./areaLineChartMath";
import { useContainerWidth } from "./useContainerWidth";

export type NetUsdBarPoint = {
  monthKey: string;
  shortLabel: string;
} & (
  | { kind: "ok"; netUsd: number }
  | { kind: "empty" }
  | { kind: "mixed" }
);

function formatAxisUsd(n: number): string {
  try {
    return new Intl.NumberFormat(undefined, {
      notation: "compact",
      compactDisplay: "short",
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 1,
    }).format(n);
  } catch {
    return `$${n.toFixed(0)}`;
  }
}

/** Full month name + year for tooltips and screen readers (matches table row wording). */
function formatMonthFull(monthKey: string): string {
  const d = parseMonthKey(monthKey);
  if (!d) return monthKey;
  return d.toLocaleString(undefined, { month: "long", year: "numeric" });
}

/** Two-line x-axis: short month, then 4-digit year (readable without rotation). */
function monthAxisTwoLines(monthKey: string): { month: string; year: string } {
  const d = parseMonthKey(monthKey);
  if (!d) return { month: monthKey, year: "" };
  return {
    month: d.toLocaleString(undefined, { month: "short" }),
    year: String(d.getFullYear()),
  };
}

type MonthlyNetUsdBarChartProps = {
  points: NetUsdBarPoint[];
};

type RangeKey = "1Y" | "3Y" | "All";
const RANGE_MONTHS: Record<RangeKey, number> = { "1Y": 12, "3Y": 36, All: Infinity };

const MIN_LABEL_SLOT_W = 34;
const BASE_CHART_W = 720;
const PAD_L = 56;
const PAD_R = 16;
const PAD_T = 12;
const PAD_B = 46;
const H = 214;
const MIN_PLOT_W = BASE_CHART_W - PAD_L - PAD_R;
/** Floor so an unusually narrow container can't collapse the plot to nothing. */
const MIN_FIT_PLOT_W = 160;

/**
 * Area/line chart of net worth (USD) by month (chronological left → right), always fitted to the
 * available width. 1Y / 3Y / All chips choose how much history is shown; only the latest point is
 * drawn, every month still has a hover target with its full date and amount.
 */
export default function MonthlyNetUsdBarChart({ points: allPoints }: MonthlyNetUsdBarChartProps) {
  const gradId = useId().replace(/:/g, "");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<RangeKey>("All");
  const containerWidth = useContainerWidth(wrapRef);

  const ranges = useMemo(
    () =>
      (["1Y", "3Y", "All"] as RangeKey[]).filter(
        (k) => k === "All" || allPoints.length > RANGE_MONTHS[k],
      ),
    [allPoints.length],
  );
  const activeRange: RangeKey = ranges.includes(range) ? range : "All";
  const points = useMemo(
    () =>
      Number.isFinite(RANGE_MONTHS[activeRange])
        ? allPoints.slice(-RANGE_MONTHS[activeRange])
        : allPoints,
    [allPoints, activeRange],
  );

  const okVals = useMemo(
    () =>
      points
        .filter((p): p is NetUsdBarPoint & { kind: "ok"; netUsd: number } => p.kind === "ok")
        .map((p) => p.netUsd),
    [points],
  );

  const n = points.length;
  const plotW =
    containerWidth != null
      ? Math.max(MIN_FIT_PLOT_W, containerWidth - PAD_L - PAD_R)
      : MIN_PLOT_W;

  if (allPoints.length === 0) {
    return (
      <p className="small text-secondary mb-0">
        Add month rows to see your net worth (USD) trend.
      </p>
    );
  }

  const rangeChips =
    ranges.length > 1 ? (
      <div className="mb-range" role="group" aria-label="Chart range">
        {ranges.map((k) => (
          <button
            key={k}
            type="button"
            className={`mb-range__chip${k === activeRange ? " is-active" : ""}`}
            aria-pressed={k === activeRange}
            onClick={() => setRange(k)}
          >
            {k}
          </button>
        ))}
      </div>
    ) : null;

  if (okVals.length === 0) {
    return (
      <p className="small text-secondary mb-0">
        The net worth (USD) line appears when at least one month has a computable total (entered
        balances and valid FX rates).
      </p>
    );
  }

  let minV = Math.min(0, ...okVals);
  let maxV = Math.max(0, ...okVals);
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    return null;
  }
  if (Math.abs(maxV - minV) < 1e-9) {
    const pad = Math.abs(minV) < 1e-9 ? 1 : Math.abs(minV) * 0.08;
    minV -= pad;
    maxV += pad;
  }

  const W = PAD_L + plotW + PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const yAt = (v: number) => PAD_T + ((maxV - v) / (maxV - minV)) * plotH;
  const zeroY = yAt(0);
  const slotW = plotW / n;
  const labelStep = computeLabelStep(n, plotW, MIN_LABEL_SLOT_W);

  const monthBaselineY = H - 30;
  const ariaSummary = points
    .map((p) => {
      const label = formatMonthFull(p.monthKey);
      if (p.kind === "ok") {
        return `${label}: ${formatMoneyAmount(p.netUsd, "USD")}`;
      }
      return `${label}: unavailable`;
    })
    .join("; ");

  const lineData = points.map((p, i) => ({
    x: PAD_L + i * slotW + slotW / 2,
    y: p.kind === "ok" ? yAt(p.netUsd) : null,
  }));
  const segments = toLineSegments(lineData);
  const posClipId = `${gradId}-clip-pos`;
  const negClipId = `${gradId}-clip-neg`;
  const posGradId = `${gradId}-grad-pos`;
  const negGradId = `${gradId}-grad-neg`;

  let lastOkIndex = -1;
  points.forEach((p, i) => {
    if (p.kind === "ok") lastOkIndex = i;
  });
  const lastOk = lastOkIndex >= 0 ? (points[lastOkIndex] as NetUsdBarPoint & { kind: "ok" }) : null;

  return (
    <figure className="monthly-balances-net-chart-figure mb-0">
      {rangeChips ? <div className="monthly-balances-net-chart-toolbar">{rangeChips}</div> : null}
      <div ref={wrapRef} className="monthly-balances-net-chart-svg-wrap">
        <svg
          className="monthly-balances-net-chart-svg"
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMinYMid meet"
          role="img"
          aria-label={`Net worth in US dollars by month. ${ariaSummary}`}
        >
          <defs>
            <clipPath id={posClipId}>
              <rect x={PAD_L} y={PAD_T} width={plotW} height={Math.max(0, zeroY - PAD_T)} />
            </clipPath>
            <clipPath id={negClipId}>
              <rect
                x={PAD_L}
                y={zeroY}
                width={plotW}
                height={Math.max(0, PAD_T + plotH - zeroY)}
              />
            </clipPath>
            <linearGradient id={posGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--success)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--success)" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id={negGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--danger)" stopOpacity={0.02} />
              <stop offset="100%" stopColor="var(--danger)" stopOpacity={0.28} />
            </linearGradient>
          </defs>

          <g aria-hidden="true">
            {([0.25, 0.5, 0.75] as const).map((frac) => (
              <line
                key={frac}
                x1={PAD_L}
                x2={PAD_L + plotW}
                y1={PAD_T + frac * plotH}
                y2={PAD_T + frac * plotH}
                className="monthly-balances-net-chart-grid-line"
              />
            ))}
          </g>

          <g>
            <line
              x1={PAD_L}
              x2={PAD_L + plotW}
              y1={zeroY}
              y2={zeroY}
              className="monthly-balances-net-chart-zero-line"
              strokeWidth={1}
            />
            <text
              x={PAD_L - 8}
              y={PAD_T + 4}
              textAnchor="end"
              className="monthly-balances-net-chart-axis-label"
              fontSize={10}
            >
              {formatAxisUsd(maxV)}
            </text>
            <text
              x={PAD_L - 8}
              y={PAD_T + plotH * 0.5 + 4}
              textAnchor="end"
              className="monthly-balances-net-chart-axis-label"
              fontSize={10}
            >
              {formatAxisUsd((maxV + minV) / 2)}
            </text>
            <text
              x={PAD_L - 8}
              y={PAD_T + plotH + 3}
              textAnchor="end"
              className="monthly-balances-net-chart-axis-label"
              fontSize={10}
            >
              {formatAxisUsd(minV)}
            </text>
          </g>

          {/* Area + line, split into segments so gap months (no computable total) break the line
              instead of being interpolated across, and clipped by the zero baseline so the fill/
              stroke colour still flips at zero. */}
          <g>
            {segments.map((segment, si) => {
              const areaPath = buildAreaPath(segment, zeroY);
              const linePath = segment
                .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
                .join(" ");
              return (
                <g key={si}>
                  <path
                    d={areaPath}
                    fill={`url(#${posGradId})`}
                    clipPath={`url(#${posClipId})`}
                    className="monthly-balances-net-chart-area"
                  />
                  <path
                    d={areaPath}
                    fill={`url(#${negGradId})`}
                    clipPath={`url(#${negClipId})`}
                    className="monthly-balances-net-chart-area"
                  />
                  <path
                    d={linePath}
                    clipPath={`url(#${posClipId})`}
                    className="monthly-balances-net-chart-line monthly-balances-net-chart-line--pos"
                  />
                  <path
                    d={linePath}
                    clipPath={`url(#${negClipId})`}
                    className="monthly-balances-net-chart-line monthly-balances-net-chart-line--neg"
                  />
                </g>
              );
            })}
          </g>

          {/* Only the latest month is drawn; every month keeps an invisible hover target. */}
          {lastOk ? (
            <g pointerEvents="none">
              <circle
                cx={PAD_L + lastOkIndex * slotW + slotW / 2}
                cy={yAt(lastOk.netUsd)}
                r={7}
                className={`monthly-balances-net-chart-halo ${lastOk.netUsd >= 0 ? "monthly-balances-net-chart-point--pos" : "monthly-balances-net-chart-point--neg"}`}
              />
              <circle
                cx={PAD_L + lastOkIndex * slotW + slotW / 2}
                cy={yAt(lastOk.netUsd)}
                r={3.5}
                className={`monthly-balances-net-chart-point ${lastOk.netUsd >= 0 ? "monthly-balances-net-chart-point--pos" : "monthly-balances-net-chart-point--neg"}`}
              />
            </g>
          ) : null}

          <g>
            {points.map((p, i) => {
              const cx = PAD_L + i * slotW + slotW / 2;
              const fullMonth = formatMonthFull(p.monthKey);
              const cy = p.kind === "ok" ? yAt(p.netUsd) : zeroY;
              return (
                <circle
                  key={p.monthKey}
                  cx={cx}
                  cy={cy}
                  r={Math.max(6, Math.min(slotW / 2, 14))}
                  className="monthly-balances-net-chart-hit"
                >
                  <title>
                    {p.kind === "ok"
                      ? `${fullMonth}: ${formatMoneyAmount(p.netUsd, "USD")}`
                      : `${fullMonth}: Net unavailable${p.kind === "mixed" ? " (missing FX rate or invalid rate)" : ""}`}
                  </title>
                </circle>
              );
            })}
          </g>

          {/* Stacked month / year, thinned to labelStep so labels never collide. */}
          <g className="monthly-balances-net-chart-x-labels" pointerEvents="none">
            {points.map((p, i) => {
              if (!shouldShowLabel(i, n, labelStep)) return null;
              const cx = PAD_L + i * slotW + slotW / 2;
              const { month, year } = monthAxisTwoLines(p.monthKey);
              return (
                <text
                  key={p.monthKey}
                  x={cx}
                  y={monthBaselineY}
                  textAnchor="middle"
                  className="monthly-balances-net-chart-x-label"
                >
                  <tspan className="monthly-balances-net-chart-x-month" x={cx}>
                    {month}
                  </tspan>
                  <tspan className="monthly-balances-net-chart-x-year" x={cx} dy="13">
                    {year}
                  </tspan>
                </text>
              );
            })}
          </g>
        </svg>
      </div>
    </figure>
  );
}
