"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { getRatingBadgeClass, toTitleCase } from "@/lib/ai-rating-display";
import { useContainerWidth } from "@/app/monthly-balances/useContainerWidth";

type HistoryPoint = {
  date: string;
  value: number;
  label?: string;
};

type PriceTrendPatternSummary = {
  fired: boolean;
  priorMovePct: number | null;
};

type PriceTrendSummary = {
  bottoming: PriceTrendPatternSummary;
  toppingChop: PriceTrendPatternSummary;
  momentum: PriceTrendPatternSummary;
  fallingKnife: PriceTrendPatternSummary;
} | null;

type SignalHistoryEntry = {
  signal: string;
  active: boolean;
  startDate: string | null;
  endDate: string | null;
  priorMovePct: number | null;
  priceAtStart: number | null;
  priceAtEnd: number | null;
};

type HistoryResponse = {
  scoreHistory: HistoryPoint[];
  ratingHistory: HistoryPoint[];
  priceHistory: HistoryPoint[];
  priceTrend: PriceTrendSummary;
  signalHistory: SignalHistoryEntry[];
};

const SIGNAL_META: Record<string, { label: string; pillClass: string; icon: string }> = {
  BOTTOMING: { label: "Bottom", pillClass: "bottoming", icon: "bi-check-lg" },
  TOPPING_CHOP: { label: "Topping", pillClass: "topping", icon: "bi-activity" },
  MOMENTUM: { label: "Momentum", pillClass: "momentum", icon: "bi-rocket-takeoff-fill" },
  FALLING_KNIFE: { label: "Falling Knife", pillClass: "falling-knife", icon: "bi-exclamation-triangle-fill" },
};

/** Trading days considered "recent" by price_trend.py — mirrors _RECENT_WINDOW
 * there, used only to shade the matching window on the price chart. */
const PRICE_TREND_RECENT_WINDOW = 10;

type HistoryChartsProps = {
  symbol?: string;
  name?: string;
  /** Id for the collapse panel (must be unique per card). */
  collapseId: string;
  /** When true, use a smaller "View trends" button (e.g. in compact cards). */
  compact?: boolean;
  /** When true and this panel is open, show a small "Close" button inside the panel. */
  showInlineCloseAll?: boolean;
  /** Called when the inline "Close" is clicked (closes only this panel). */
  onCloseThisPanel?: () => void;
};

type ActiveView = "score" | "rating" | "price" | "signals";

type FetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: HistoryResponse }
  | { status: "error"; message: string };

/** Full date, e.g. "Nov 28, 2026". Fixed locale AND fixed UTC timezone so
 * server and client always match (no hydration mismatch) and a date-only
 * "YYYY-MM-DD" (parsed as UTC midnight) can't render as the previous day in a
 * timezone west of UTC. */
function formatDateLabel(dateIso: string): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Compact axis date, e.g. "Nov 28" — or "Nov 28 '26" when the series spans
 * more than one calendar year, so the year is only spent where it's needed. */
function formatAxisDate(ms: number, withYear: boolean): string {
  const d = new Date(ms);
  const base = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return withYear ? `${base} '${String(d.getUTCFullYear()).slice(-2)}` : base;
}

// ─── Shared chart plumbing ───────────────────────────────────────────────────

const CHART_HEIGHT = 220;
const CHART_DEFAULT_WIDTH = 560;
const CHART_MIN_WIDTH = 260;

/** Measures the chart's container so the SVG renders at its real pixel width
 * (1 SVG unit = 1 CSS px). A fixed viewBox that scales down on a phone shrinks
 * the axis text to ~6px and letterboxes the plot inside its min-height; this
 * keeps text a constant size and the plot filling its box at any width. The
 * ref goes on an element that is ALWAYS rendered (even for empty data) so the
 * observer is attached on mount. */
function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const measured = useContainerWidth(ref);
  const width = Math.max(CHART_MIN_WIDTH, Math.round(measured ?? CHART_DEFAULT_WIDTH));
  return { ref, width };
}

function pickTickCount(plotW: number): number {
  return Math.max(2, Math.min(6, Math.floor(plotW / 64)));
}

type XAxis = { xs: number[]; ticks: { x: number; label: string }[] };

/** X positions + tick labels for a series. "index" spaces points evenly (right
 * for trading-day prices); "time" positions by real timestamp, so irregular
 * snapshots (score / AI rating) show their true gaps. Falls back to "index"
 * if any date fails to parse or the series has no time extent. */
function buildXAxis(dates: string[], mode: "index" | "time", left: number, plotW: number): XAxis {
  const n = dates.length;
  const times = dates.map((d) => Date.parse(d));
  const crossYear =
    n > 0 &&
    !Number.isNaN(times[0]) &&
    !Number.isNaN(times[n - 1]) &&
    new Date(times[0]).getUTCFullYear() !== new Date(times[n - 1]).getUTCFullYear();
  const count = pickTickCount(plotW);

  const useTime =
    mode === "time" && n > 1 && times.every((t) => !Number.isNaN(t)) && times[n - 1] > times[0];
  if (useTime) {
    const t0 = times[0];
    const span = times[n - 1] - t0;
    const xs = times.map((t) => left + ((t - t0) / span) * plotW);
    const ticks = Array.from({ length: count }, (_, k) => {
      const t = t0 + (k / (count - 1)) * span;
      return { x: left + (k / (count - 1)) * plotW, label: formatAxisDate(t, crossYear) };
    });
    return { xs, ticks };
  }

  const xs = dates.map((_, i) => left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW));
  const indices =
    n <= 1
      ? [0]
      : n <= count
        ? dates.map((_, i) => i)
        : [...new Set(Array.from({ length: count }, (_, k) => Math.round((k / (count - 1)) * (n - 1))))];
  const ticks = indices.map((i) => ({
    x: xs[i],
    label: Number.isNaN(times[i]) ? "" : formatAxisDate(times[i], crossYear),
  }));
  return { xs, ticks };
}

/** Anchor for an X tick label so the last one isn't clipped by the SVG's right
 * edge (a centred "Nov 28" at the plot's right edge overflows it). */
function tickAnchor(x: number, width: number): "middle" | "end" {
  return x + 26 > width ? "end" : "middle";
}

/** Nearest-point hover/touch tracking for a chart. `xs` must be ascending.
 * Mouse hover clears on leave; a touch tap stays put until the next tap, so
 * the reading doesn't vanish the instant the finger lifts. */
function useChartHover(xs: number[], minX: number, maxX: number) {
  const [index, setIndex] = useState<number | null>(null);
  const onMove = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (!xs.length || x < minX - 10 || x > maxX + 10) {
        setIndex(null);
        return;
      }
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < xs.length; i++) {
        const d = Math.abs(xs[i] - x);
        if (d < bestD) {
          bestD = d;
          best = i;
        } else if (xs[i] > x) {
          break;
        }
      }
      setIndex(best);
    },
    [xs, minX, maxX],
  );
  const onLeave = useCallback((e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse") setIndex(null);
  }, []);
  return {
    // Guard against a stale index if the series shrank under the pointer.
    index: index !== null && index < xs.length ? index : null,
    handlers: {
      onPointerMove: onMove,
      onPointerDown: onMove,
      onPointerLeave: onLeave,
      onPointerCancel: onLeave,
    },
  };
}

/** Crosshair + highlighted dot, drawn inside the chart SVG. */
function ChartCrosshair({
  x,
  y,
  top,
  bottom,
  color,
}: {
  x: number;
  y: number;
  top: number;
  bottom: number;
  color: string;
}) {
  return (
    <g pointerEvents="none">
      <line x1={x} x2={x} y1={top} y2={bottom} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="3 3" />
      <circle cx={x} cy={y} r={5} fill={color} stroke="var(--bs-body-bg, #fff)" strokeWidth={2} />
    </g>
  );
}

/** Floating readout for the hovered/tapped point (HTML, so it can wrap text
 * and use the page's theme tokens). Flips to the left of the cursor in the
 * right half of the chart so it never runs off the edge. */
function ChartTooltip({
  x,
  y,
  width,
  title,
  meta,
}: {
  x: number;
  y: number;
  width: number;
  title: string;
  meta: string;
}) {
  const flip = x > width * 0.55;
  return (
    <div
      className="history-chart-tooltip"
      role="status"
      style={{
        left: flip ? undefined : x + 12,
        right: flip ? width - x + 12 : undefined,
        top: Math.max(0, Math.min(CHART_HEIGHT - 58, y - 30)),
      }}
    >
      <div className="history-chart-tooltip__value">{title}</div>
      <div className="history-chart-tooltip__meta">{meta}</div>
    </div>
  );
}

/** "May 31, 2026 – Nov 28, 2026" with a non-wrapping leading bullet, so on a
 * narrow screen the bullet can't be stranded alone at the end of a line. */
function ChartRange({ first, last }: { first: string; last: string }) {
  const a = formatDateLabel(first);
  const b = formatDateLabel(last);
  return (
    <span className="text-muted text-nowrap">
      <span aria-hidden className="me-2">•</span>
      {a === b ? a : `${a} – ${b}`}
    </span>
  );
}

/** Matches value score pill semantics on the card (0–100 scale). */
function scoreBadgeClassForPercent(pct: number): string {
  const p = Math.min(100, Math.max(0, pct));
  if (p > 66) return "badge bg-success text-white stock-card__badge";
  if (p >= 33) return "badge bg-warning text-dark stock-card__badge";
  return "badge bg-danger text-white stock-card__badge";
}

const SCORE_DOMAIN = { min: 0, max: 100 };

const SCORE_Y_TICKS: { value: number; label: string }[] = [
  { value: 100, label: "100%" },
  { value: 75, label: "75%" },
  { value: 50, label: "50%" },
  { value: 25, label: "25%" },
  { value: 0, label: "0%" },
];

const SCORE_BAND_ALPHA = [0.15, 0.09, 0.055, 0.03];

function clampScorePercent(value: number): number {
  return Math.min(SCORE_DOMAIN.max, Math.max(SCORE_DOMAIN.min, value));
}

function ValueScoreHistoryChart({
  data,
  gradientId = "valueScoreLineGrad",
}: {
  data: HistoryPoint[];
  gradientId?: string;
}) {
  const { ref, width } = useChartWidth();
  const height = CHART_HEIGHT;
  const marginLeft = 52;
  const marginRight = 14;
  const marginTop = 10;
  const marginBottom = 34;

  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const layout = useMemo(() => {
    if (!data.length) return null;

    const valueToY = (v: number) =>
      marginTop +
      ((SCORE_DOMAIN.max - clampScorePercent(v)) /
        (SCORE_DOMAIN.max - SCORE_DOMAIN.min)) *
        plotH;

    const axis = buildXAxis(data.map((d) => d.date), "time", marginLeft, plotW);

    const points = data.map((d, i) => ({
      x: axis.xs[i],
      y: valueToY(d.value),
      dateLabel: formatDateLabel(d.date),
      value: d.value,
    }));

    const lineD = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(" ");

    const tickYs = SCORE_Y_TICKS.map((t) => ({
      ...t,
      y: valueToY(t.value),
    }));

    const bandRects: { y1: number; y2: number; key: string; alpha: number }[] = [];
    for (let i = 0; i < SCORE_Y_TICKS.length - 1; i++) {
      const hi = SCORE_Y_TICKS[i].value;
      const lo = SCORE_Y_TICKS[i + 1].value;
      bandRects.push({
        y1: valueToY(hi),
        y2: valueToY(lo),
        key: `${hi}-${lo}`,
        alpha: SCORE_BAND_ALPHA[i] ?? 0.04,
      });
    }

    return { points, lineD, tickYs, bandRects, xTicks: axis.ticks };
  }, [data, marginLeft, plotW, plotH, marginTop]);

  const xs = useMemo(() => layout?.points.map((p) => p.x) ?? [], [layout]);
  const hover = useChartHover(xs, marginLeft, marginLeft + plotW);

  if (!data.length || !layout) {
    return (
      <div ref={ref} className="stock-card__trends-chart-wrap w-100">
        <div className="text-center text-muted small py-4">
          No history available yet for this metric.
        </div>
      </div>
    );
  }

  const last = data[data.length - 1];
  const lastPct = clampScorePercent(last.value);
  const lastPctLabel = `${lastPct.toFixed(1).replace(/\.0$/, "")}%`;
  const ariaLabel = `Value score over time from ${SCORE_DOMAIN.min}% to ${SCORE_DOMAIN.max}% scale, latest ${lastPctLabel}`;
  const hp = hover.index !== null ? layout.points[hover.index] : null;

  return (
    <div ref={ref} className="stock-card__trends-chart-wrap stock-card__score-history-chart w-100">
      <div className="d-flex align-items-center flex-wrap gap-2 mb-2 small">
        <span className={scoreBadgeClassForPercent(last.value)}>
          <span>Latest: {lastPctLabel}</span>
        </span>
        <ChartRange first={data[0].date} last={last.date} />
      </div>

      <div className="position-relative">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="stock-card__score-history-chart-svg"
          style={{ touchAction: "pan-y" }}
          {...hover.handlers}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#00A87C" />
              <stop offset="100%" stopColor="#8b5cf6" />
            </linearGradient>
          </defs>

          {layout.bandRects.map((b) => (
            <rect
              key={b.key}
              x={marginLeft}
              y={b.y1}
              width={plotW}
              height={Math.max(0.5, b.y2 - b.y1)}
              fill={`rgba(139, 92, 246, ${b.alpha})`}
            />
          ))}

          {layout.tickYs.map((t) => {
            const isBound = t.value === 0 || t.value === 100;
            return (
              <g key={t.value}>
                <line
                  x1={marginLeft}
                  x2={marginLeft + plotW}
                  y1={t.y}
                  y2={t.y}
                  stroke={
                    isBound
                      ? "rgba(148, 163, 184, 0.5)"
                      : "rgba(148, 163, 184, 0.22)"
                  }
                  strokeWidth={isBound ? 1.15 : 0.75}
                  strokeDasharray={isBound ? "5 4" : undefined}
                />
                <text
                  x={marginLeft - 8}
                  y={t.y}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fill="currentColor"
                  style={{
                    fontSize: "11px",
                    fontWeight: isBound ? 600 : 400,
                  }}
                >
                  {t.label}
                </text>
              </g>
            );
          })}

          <path
            d={layout.lineD}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {layout.points.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={4}
              fill="var(--bs-body-bg, #fff)"
              stroke="#8b5cf6"
              strokeWidth={2}
            />
          ))}

          {layout.xTicks.map((t, k) => (
            <text
              key={`score-xt-${k}`}
              x={t.x}
              y={height - 8}
              textAnchor={tickAnchor(t.x, width)}
              fill="currentColor"
              style={{ fontSize: "10px", opacity: 0.75 }}
            >
              {t.label}
            </text>
          ))}

          {hp && (
            <ChartCrosshair x={hp.x} y={hp.y} top={marginTop} bottom={marginTop + plotH} color="#8b5cf6" />
          )}
        </svg>
        {hp && hover.index !== null && (
          <ChartTooltip
            x={hp.x}
            y={hp.y}
            width={width}
            title={`${clampScorePercent(hp.value).toFixed(1).replace(/\.0$/, "")}%`}
            meta={
              data[hover.index].label?.trim()
                ? `${data[hover.index].label!.trim()} · ${hp.dateLabel}`
                : hp.dateLabel
            }
          />
        )}
      </div>
    </div>
  );
}

/** Internal scale for API values; not shown in the chart UI. */
const RATING_DOMAIN = { min: -2, max: 2 };

const RATING_TICKS: { value: number; name: string }[] = [
  { value: 2, name: "Strong Buy" },
  { value: 1, name: "Buy" },
  { value: 0, name: "Neutral" },
  { value: -1, name: "Sell" },
  { value: -2, name: "Strong Sell" },
];

function clampRatingValue(value: number): number {
  return Math.min(RATING_DOMAIN.max, Math.max(RATING_DOMAIN.min, value));
}

function displayRatingForPoint(value: number, label?: string): string {
  const trimmed = typeof label === "string" ? label.trim() : "";
  if (trimmed.length > 0) return trimmed;
  const r = Math.round(clampRatingValue(value));
  const tick = RATING_TICKS.find((t) => t.value === r);
  return tick?.name ?? "Neutral";
}

function AiRatingHistoryChart({
  data,
  gradientId = "aiRatingLineGrad",
}: {
  data: HistoryPoint[];
  gradientId?: string;
}) {
  const { ref, width } = useChartWidth();
  const height = CHART_HEIGHT;
  // Y labels are the longest text on this chart ("Strong Sell"); trim the
  // gutter on a narrow screen so the plot keeps room.
  const marginLeft = width < 420 ? 84 : 102;
  const marginRight = 14;
  const marginTop = 10;
  const marginBottom = 34;

  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const layout = useMemo(() => {
    if (!data.length) return null;

    const valueToY = (v: number) =>
      marginTop +
      ((RATING_DOMAIN.max - clampRatingValue(v)) / (RATING_DOMAIN.max - RATING_DOMAIN.min)) * plotH;

    const axis = buildXAxis(data.map((d) => d.date), "time", marginLeft, plotW);

    const points = data.map((d, i) => ({
      x: axis.xs[i],
      y: valueToY(d.value),
      dateLabel: formatDateLabel(d.date),
      ratingText: displayRatingForPoint(d.value, d.label),
    }));

    // Step-after line: a rating holds until the next snapshot changes it, so
    // draw flat then vertical — a sloped line implies a gradual drift between
    // snapshots that never happened.
    const lineD = points
      .map((p, i) =>
        i === 0
          ? `M ${p.x.toFixed(2)} ${p.y.toFixed(2)}`
          : `L ${p.x.toFixed(2)} ${points[i - 1].y.toFixed(2)} L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
      )
      .join(" ");

    const tickYs = RATING_TICKS.map((t) => ({
      ...t,
      y: valueToY(t.value),
    }));

    const bandRects: {
      y1: number;
      y2: number;
      key: string;
      tone: "bull" | "weakBull" | "weakBear" | "bear";
    }[] = [];
    for (let i = 0; i < RATING_TICKS.length - 1; i++) {
      const hi = RATING_TICKS[i].value;
      const lo = RATING_TICKS[i + 1].value;
      let tone: "bull" | "weakBull" | "weakBear" | "bear";
      if (hi === 2) tone = "bull";
      else if (lo === -2) tone = "bear";
      else if (hi === 1) tone = "weakBull";
      else tone = "weakBear";
      bandRects.push({ y1: valueToY(hi), y2: valueToY(lo), key: `${hi}-${lo}`, tone });
    }

    const first = data[0];
    const last = data[data.length - 1];

    return {
      points,
      lineD,
      tickYs,
      bandRects,
      firstLabel: displayRatingForPoint(first.value, first.label),
      lastLabel: displayRatingForPoint(last.value, last.label),
      xTicks: axis.ticks,
    };
  }, [data, marginLeft, plotW, plotH, marginTop]);

  const xs = useMemo(() => layout?.points.map((p) => p.x) ?? [], [layout]);
  const hover = useChartHover(xs, marginLeft, marginLeft + plotW);

  if (!data.length || !layout) {
    return (
      <div ref={ref} className="stock-card__trends-chart-wrap w-100">
        <div className="text-center text-muted small py-4">
          No history available yet for this metric.
        </div>
      </div>
    );
  }

  const ariaLabel = `AI rating over time from ${layout.firstLabel} to ${layout.lastLabel}`;
  const hp = hover.index !== null ? layout.points[hover.index] : null;

  return (
    <div ref={ref} className="stock-card__trends-chart-wrap stock-card__ai-rating-chart w-100">
      <div className="d-flex align-items-center flex-wrap gap-2 mb-2 small">
        <span
          className={`${getRatingBadgeClass(layout.lastLabel)} stock-card__badge`}
        >
          <span>Latest: {toTitleCase(layout.lastLabel)}</span>
        </span>
        <ChartRange first={data[0].date} last={data[data.length - 1].date} />
      </div>

      <div className="position-relative">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="stock-card__ai-rating-chart-svg"
          style={{ touchAction: "pan-y" }}
          {...hover.handlers}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#7cb342" />
              <stop offset="100%" stopColor="#9ACD32" />
            </linearGradient>
          </defs>

          {layout.bandRects.map((b) => (
            <rect
              key={b.key}
              x={marginLeft}
              y={b.y1}
              width={plotW}
              height={Math.max(0.5, b.y2 - b.y1)}
              fill={
                b.tone === "bull"
                  ? "rgba(34, 197, 94, 0.14)"
                  : b.tone === "weakBull"
                    ? "rgba(34, 197, 94, 0.06)"
                    : b.tone === "weakBear"
                      ? "rgba(239, 68, 68, 0.06)"
                      : "rgba(239, 68, 68, 0.12)"
              }
              className="stock-card__ai-rating-band"
            />
          ))}

          {layout.tickYs.map((t) => (
            <g key={t.value}>
              <line
                x1={marginLeft}
                x2={marginLeft + plotW}
                y1={t.y}
                y2={t.y}
                stroke={
                  t.value === 0
                    ? "rgba(148, 163, 184, 0.55)"
                    : "rgba(148, 163, 184, 0.22)"
                }
                strokeWidth={t.value === 0 ? 1.25 : 0.75}
                strokeDasharray={t.value === 0 ? "6 4" : undefined}
              />
              <text
                x={marginLeft - 8}
                y={t.y}
                textAnchor="end"
                dominantBaseline="middle"
                className="stock-card__ai-rating-y-label"
                fill="currentColor"
                style={{ fontSize: "11px", fontWeight: t.value === 0 ? 600 : 400 }}
              >
                {t.name}
              </text>
            </g>
          ))}

          <path
            d={layout.lineD}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {layout.points.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={4}
              fill="var(--bs-body-bg, #fff)"
              stroke="#9ACD32"
              strokeWidth={2}
            />
          ))}

          {layout.xTicks.map((t, k) => (
            <text
              key={`xt-${k}`}
              x={t.x}
              y={height - 8}
              textAnchor={tickAnchor(t.x, width)}
              fill="currentColor"
              className="stock-card__ai-rating-x-label"
              style={{ fontSize: "10px", opacity: 0.75 }}
            >
              {t.label}
            </text>
          ))}

          {hp && (
            <ChartCrosshair x={hp.x} y={hp.y} top={marginTop} bottom={marginTop + plotH} color="#9ACD32" />
          )}
        </svg>
        {hp && (
          <ChartTooltip x={hp.x} y={hp.y} width={width} title={toTitleCase(hp.ratingText)} meta={hp.dateLabel} />
        )}
      </div>
    </div>
  );
}

/** One recent-window band's label/fill/text color, keyed by which
 * price_trend.py pattern fired (bottoming/toppingChop/momentum/fallingKnife
 * are mutually exclusive by construction — see that module's gates). */
const PRICE_TREND_BAND_STYLE = {
  bottoming: { label: "Bottom", fill: "rgba(26, 127, 75, 0.10)", text: "#1a7f4b" },
  topping: { label: "Topping", fill: "rgba(180, 83, 9, 0.10)", text: "#b45309" },
  momentum: { label: "Momentum", fill: "rgba(37, 99, 235, 0.10)", text: "#2563eb" },
  fallingKnife: { label: "Falling Knife", fill: "rgba(220, 38, 38, 0.10)", text: "#DC2626" },
} as const;

/** Every time a price-trend signal fired for this symbol, newest first —
 * read from stock-price-signal-history (price_signal_history.py). Signals use
 * the same pill styling as the stock card; an active one is measured against
 * `latestPrice` (newest close in the price history). */
function SignalHistoryTable({
  data,
  latestPrice,
}: {
  data: SignalHistoryEntry[];
  latestPrice: number | null;
}) {
  const [now] = useState(() => Date.now());
  if (!data.length) {
    return (
      <div className="text-center text-muted small py-4">
        No price signals have been recorded for this symbol yet. A signal
        (Bottom, Topping, Momentum, Falling Knife) appears here the first time
        it is detected.
      </div>
    );
  }
  const fmtDate = (d: string | null) => (d ? formatDateLabel(d) : "—");
  const fmtPrice = (v: number | null) => (v == null ? "—" : `$${v.toFixed(2)}`);
  const dayMs = 24 * 60 * 60 * 1000;
  const duration = (e: SignalHistoryEntry) => {
    if (!e.startDate) return "—";
    const start = new Date(e.startDate).getTime();
    const end = e.active ? now : e.endDate ? new Date(e.endDate).getTime() : NaN;
    if (Number.isNaN(start) || Number.isNaN(end)) return "—";
    const days = Math.max(0, Math.round((end - start) / dayMs));
    return days === 0 ? "<1 day" : days === 1 ? "1 day" : `${days} days`;
  };
  return (
    <div className="signal-history">
      <div className="signal-history__scroll">
        <table className="signal-history__table">
          <thead>
            <tr>
              <th scope="col">Signal</th>
              <th scope="col">Started</th>
              <th scope="col">Ended</th>
              <th scope="col">Duration</th>
              <th scope="col">Price</th>
              <th scope="col" className="signal-history__num">Move</th>
            </tr>
          </thead>
          <tbody>
            {data.map((e, i) => {
              const meta = SIGNAL_META[e.signal];
              const endPrice = e.active ? latestPrice : e.priceAtEnd;
              const move =
                e.priceAtStart && endPrice != null
                  ? ((endPrice - e.priceAtStart) / e.priceAtStart) * 100
                  : null;
              return (
                <tr key={`${e.signal}-${e.startDate}-${i}`}>
                  <td>
                    <span
                      className={`badge stock-card__badge stock-card__price-trend-pill signal-history__pill stock-card__price-trend-pill--${meta?.pillClass ?? "bottoming"}`}
                    >
                      <span className="stock-card__price-trend-pill__label">{meta?.label ?? e.signal}</span>
                      {meta ? <i className={`bi ${meta.icon}`} aria-hidden /> : null}
                    </span>
                  </td>
                  <td>{fmtDate(e.startDate)}</td>
                  <td>
                    {e.active ? (
                      <span className="signal-history__status">
                        <span className="signal-history__dot" aria-hidden />
                        Active
                      </span>
                    ) : (
                      fmtDate(e.endDate)
                    )}
                  </td>
                  <td className="signal-history__muted">{duration(e)}</td>
                  <td>
                    {fmtPrice(e.priceAtStart)}
                    <span className="signal-history__price-arrow" aria-hidden>→</span>
                    {fmtPrice(endPrice)}
                    {e.active ? <span className="signal-history__muted"> now</span> : null}
                  </td>
                  <td className="signal-history__num">
                    {move == null ? (
                      <span className="signal-history__muted">—</span>
                    ) : (
                      <span className={`signal-history__move signal-history__move--${move >= 0 ? "up" : "down"}`}>
                        {move >= 0 ? "+" : ""}
                        {move.toFixed(1)}%
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Daily closing price, with the recent window shaded when price_trend.py
 * flagged a bottoming, topping-chop, momentum, or falling-knife pattern (see
 * that module for the underlying algorithm — this only visualizes the
 * result, never recomputes it). */
function PriceHistoryChart({
  data,
  priceTrend,
  gradientId = "priceHistoryLineGrad",
}: {
  data: HistoryPoint[];
  priceTrend: PriceTrendSummary;
  gradientId?: string;
}) {
  const { ref, width } = useChartWidth();
  const height = CHART_HEIGHT;
  const marginLeft = 60;
  const marginRight = 14;
  const marginTop = 10;
  const marginBottom = 34;

  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const bottomingFired = priceTrend?.bottoming.fired ?? false;
  const toppingFired = priceTrend?.toppingChop.fired ?? false;
  const momentumFired = priceTrend?.momentum.fired ?? false;
  const fallingKnifeFired = priceTrend?.fallingKnife.fired ?? false;
  const firedKind = bottomingFired
    ? "bottoming"
    : toppingFired
      ? "topping"
      : momentumFired
        ? "momentum"
        : fallingKnifeFired
          ? "fallingKnife"
          : null;

  const layout = useMemo(() => {
    if (!data.length) return null;

    const values = data.map((d) => d.value);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = Math.max((rawMax - rawMin) * 0.08, rawMax * 0.01, 0.01);
    const domainMin = Math.max(0, rawMin - pad);
    const domainMax = rawMax + pad;
    const span = domainMax - domainMin || 1;

    const valueToY = (v: number) => marginTop + ((domainMax - v) / span) * plotH;

    // Trading-day prices: even spacing by index (no weekend/holiday gaps).
    const axis = buildXAxis(data.map((d) => d.date), "index", marginLeft, plotW);
    const n = data.length;

    const points = data.map((d, i) => ({
      x: axis.xs[i],
      y: valueToY(d.value),
      dateLabel: formatDateLabel(d.date),
      value: d.value,
    }));

    const lineD = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(" ");

    const TICK_COUNT = 4;
    const tickYs = Array.from({ length: TICK_COUNT + 1 }, (_, i) => {
      const v = domainMin + (span * i) / TICK_COUNT;
      return { value: v, y: valueToY(v), label: `$${v.toFixed(2)}` };
    }).reverse();

    // Shade the trailing window price_trend.py actually evaluated — only
    // when a pattern fired, so an unremarkable stretch of price stays plain.
    let recentBand: { x1: number; x2: number; label: string } | null = null;
    if (firedKind && n > PRICE_TREND_RECENT_WINDOW) {
      recentBand = {
        x1: axis.xs[n - PRICE_TREND_RECENT_WINDOW],
        x2: axis.xs[n - 1],
        label: PRICE_TREND_BAND_STYLE[firedKind].label,
      };
    }

    return { points, lineD, tickYs, xTicks: axis.ticks, recentBand };
  }, [data, marginLeft, plotW, plotH, marginTop, firedKind]);

  const xs = useMemo(() => layout?.points.map((p) => p.x) ?? [], [layout]);
  const hover = useChartHover(xs, marginLeft, marginLeft + plotW);

  if (!data.length || !layout) {
    return (
      <div ref={ref} className="stock-card__trends-chart-wrap w-100">
        <div className="text-center text-muted small py-4">
          No price history available yet for this symbol.
        </div>
      </div>
    );
  }

  const showMarkers = data.length <= 60;
  const last = data[data.length - 1];
  const lastPriceLabel = `$${last.value.toFixed(2)}`;
  const ariaLabel = `Daily closing price over time, latest ${lastPriceLabel}`;
  const hp = hover.index !== null ? layout.points[hover.index] : null;
  // Day-over-day change at the hovered point, when there is a previous close.
  const prev = hover.index !== null && hover.index > 0 ? data[hover.index - 1].value : null;
  const dayChangePct = hp && prev ? ((hp.value - prev) / prev) * 100 : null;

  return (
    <div ref={ref} className="stock-card__trends-chart-wrap stock-card__price-history-chart w-100">
      <div className="d-flex align-items-center flex-wrap gap-2 mb-2 small">
        <span className="badge bg-primary text-white stock-card__badge">
          <span>Latest: {lastPriceLabel}</span>
        </span>
        {bottomingFired && (
          <span className="badge bg-success text-white stock-card__badge">
            Bottom
            <i className="bi bi-check-lg ms-1" aria-hidden />
          </span>
        )}
        {toppingFired && (
          <span className="badge bg-warning text-dark stock-card__badge">
            Topping
            <i className="bi bi-activity ms-1" aria-hidden />
          </span>
        )}
        {momentumFired && (
          <span className="badge bg-info text-dark stock-card__badge">
            Momentum
            <i className="bi bi-rocket-takeoff-fill ms-1" aria-hidden />
          </span>
        )}
        {fallingKnifeFired && (
          <span className="badge bg-danger text-white stock-card__badge">
            Falling Knife
            <i className="bi bi-exclamation-triangle-fill ms-1" aria-hidden />
          </span>
        )}
        <ChartRange first={data[0].date} last={last.date} />
      </div>

      <div className="position-relative">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="stock-card__price-history-chart-svg"
          style={{ touchAction: "pan-y" }}
          {...hover.handlers}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#00A87C" />
              <stop offset="100%" stopColor="#3b82f6" />
            </linearGradient>
          </defs>

          {layout.recentBand && firedKind && (
            <>
              <rect
                x={layout.recentBand.x1}
                y={marginTop}
                width={Math.max(0, layout.recentBand.x2 - layout.recentBand.x1)}
                height={plotH}
                fill={PRICE_TREND_BAND_STYLE[firedKind].fill}
              />
              <text
                x={layout.recentBand.x2 - 4}
                y={marginTop + 12}
                textAnchor="end"
                fill={PRICE_TREND_BAND_STYLE[firedKind].text}
                style={{ fontSize: "10px", fontWeight: 600 }}
              >
                {layout.recentBand.label}
              </text>
            </>
          )}

          {layout.tickYs.map((t) => (
            <g key={t.value}>
              <line
                x1={marginLeft}
                x2={marginLeft + plotW}
                y1={t.y}
                y2={t.y}
                stroke="rgba(148, 163, 184, 0.22)"
                strokeWidth={0.75}
              />
              <text
                x={marginLeft - 8}
                y={t.y}
                textAnchor="end"
                dominantBaseline="middle"
                fill="currentColor"
                style={{ fontSize: "11px" }}
              >
                {t.label}
              </text>
            </g>
          ))}

          <path
            d={layout.lineD}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {showMarkers &&
            layout.points.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={3}
                fill="var(--bs-body-bg, #fff)"
                stroke="#3b82f6"
                strokeWidth={1.5}
              />
            ))}

          {layout.xTicks.map((t, k) => (
            <text
              key={`price-xt-${k}`}
              x={t.x}
              y={height - 8}
              textAnchor={tickAnchor(t.x, width)}
              fill="currentColor"
              style={{ fontSize: "10px", opacity: 0.75 }}
            >
              {t.label}
            </text>
          ))}

          {hp && (
            <ChartCrosshair x={hp.x} y={hp.y} top={marginTop} bottom={marginTop + plotH} color="#3b82f6" />
          )}
        </svg>
        {hp && (
          <ChartTooltip
            x={hp.x}
            y={hp.y}
            width={width}
            title={`$${hp.value.toFixed(2)}`}
            meta={
              dayChangePct === null
                ? hp.dateLabel
                : `${hp.dateLabel} · ${dayChangePct >= 0 ? "+" : ""}${dayChangePct.toFixed(1)}%`
            }
          />
        )}
      </div>
    </div>
  );
}

export function HistoryChartsTrigger({
  collapseId,
  symbol,
  compact = false,
}: {
  collapseId: string;
  symbol?: string;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const el = document.getElementById(collapseId);
    if (!el) return;
    const onShown = () => setExpanded(true);
    const onHidden = () => setExpanded(false);
    el.addEventListener("shown.bs.collapse", onShown);
    el.addEventListener("hidden.bs.collapse", onHidden);
    return () => {
      el.removeEventListener("shown.bs.collapse", onShown);
      el.removeEventListener("hidden.bs.collapse", onHidden);
    };
  }, [collapseId]);
  const triggerDisabled = !symbol;
  const triggerTitle = symbol
    ? `View trends for ${symbol}`
    : "History is only available when a symbol is present.";
  return (
    <button
      type="button"
      className={`stock-card__action stock-card__action--secondary${compact ? " stock-card__action--compact" : ""}`}
      data-bs-toggle="collapse"
      data-bs-target={`#${collapseId}`}
      aria-expanded={expanded}
      aria-controls={collapseId}
      disabled={triggerDisabled}
      title={triggerTitle}
    >
      <i className="bi bi-graph-up stock-card__action-icon" aria-hidden />
      <span className="stock-card__action-label stock-card__action-label--full">View trends</span>
      <span className="stock-card__action-label stock-card__action-label--short">Trends</span>
      <i
        className={`bi ${expanded ? "bi-chevron-up" : "bi-chevron-down"} stock-card__action-chevron`}
        aria-hidden
      />
    </button>
  );
}

export function HistoryChartsPanel({
  collapseId,
  symbol,
  accordionParentId,
  showInlineCloseAll = false,
  onCloseThisPanel,
}: {
  collapseId: string;
  symbol?: string;
  accordionParentId?: string;
  showInlineCloseAll?: boolean;
  onCloseThisPanel?: () => void;
}) {
  const [activeView, setActiveView] = useState<ActiveView>("price");
  const [state, setState] = useState<FetchState>({ status: "idle" });
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = document.getElementById(collapseId);
    if (!el) return;
    const onShown = () => setExpanded(true);
    const onHidden = () => setExpanded(false);
    el.addEventListener("shown.bs.collapse", onShown);
    el.addEventListener("hidden.bs.collapse", onHidden);
    return () => {
      el.removeEventListener("shown.bs.collapse", onShown);
      el.removeEventListener("hidden.bs.collapse", onHidden);
    };
  }, [collapseId]);

  // A price-trend signal pill on the card (bottoming/toppingChop/momentum/fallingKnife —
  // see StockResultCard.tsx) dispatches this on the same collapse element to
  // jump straight to the price view, instead of whatever tab was last open.
  useEffect(() => {
    const el = document.getElementById(collapseId);
    if (!el) return;
    const onShowPriceTrend = () => setActiveView("price");
    el.addEventListener("stockcard:show-price-trend", onShowPriceTrend);
    return () => el.removeEventListener("stockcard:show-price-trend", onShowPriceTrend);
  }, [collapseId]);

  useEffect(() => {
    if (!expanded || !symbol) return;
    const controller = new AbortController();
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      try {
        const response = await fetch(
          `/api/value-history?symbol=${encodeURIComponent(symbol)}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          let message = "Unable to load history.";
          try {
            const errorBody = (await response.json()) as {
              error?: string;
              message?: string;
            };
            if (errorBody?.error || errorBody?.message) {
              message = errorBody.error ?? errorBody.message ?? message;
            }
          } catch {
            // ignore
          }
          throw new Error(
            `${message} (status ${response.status}${
              response.statusText ? `: ${response.statusText}` : ""
            })`,
          );
        }
        const json = (await response.json()) as HistoryResponse;
        if (cancelled) return;
        setState({ status: "success", data: json });
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setState({
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Something went wrong loading history.",
        });
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [expanded, symbol]);

  return (
    <div
      id={collapseId}
      className="collapse stock-card__panel stock-card__panel--trends"
      aria-label="Trends"
      data-bs-parent={accordionParentId}
    >
      <div className="stock-card__panel-inner stock-card__trends-panel">
        <div className="stock-card__close-all-inline-wrap">
          <span className="stock-card__panel-heading">Trends</span>
          {showInlineCloseAll && onCloseThisPanel && (
            <button
              type="button"
              className="stock-card__panel-close-btn"
              onClick={onCloseThisPanel}
              aria-label="Close this section"
            >
              <i className="bi bi-chevron-up" aria-hidden />
            </button>
          )}
        </div>
        <p className="stock-card__trends-intro small text-muted mb-3">
          Explore how the value score and AI rating have evolved over time.
        </p>
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <div className="stock-card__trends-view-toggle btn-group btn-group-sm" role="group" aria-label="History view">
            <button
              type="button"
              className={`btn ${activeView === "price" ? "btn-primary" : "btn-outline-primary"}`}
              onClick={() => setActiveView("price")}
            >
              <i className="bi bi-currency-dollar me-1" aria-hidden />
              Price History
            </button>
            <button
              type="button"
              className={`btn ${activeView === "signals" ? "btn-primary" : "btn-outline-primary"}`}
              onClick={() => setActiveView("signals")}
            >
              <i className="bi bi-flag me-1" aria-hidden />
              Signal History
            </button>
            <button
              type="button"
              className={`btn ${activeView === "rating" ? "btn-primary" : "btn-outline-primary"}`}
              onClick={() => setActiveView("rating")}
            >
              <i className="bi bi-stars me-1" aria-hidden />
              AI Rating History
            </button>
            <button
              type="button"
              className={`btn ${activeView === "score" ? "btn-primary" : "btn-outline-primary"}`}
              onClick={() => setActiveView("score")}
            >
              <i className="bi bi-graph-up me-1" aria-hidden />
              Score History
            </button>
          </div>
        </div>

        {state.status === "loading" && (
          <div className="d-flex flex-column align-items-center justify-content-center py-4">
            <span className="spinner-border" aria-hidden />
            <span className="small text-muted mt-2">Fetching history…</span>
          </div>
        )}

        {state.status === "error" && (
          <div className="alert alert-danger small mb-0" role="alert">
            {state.message}
          </div>
        )}

        {state.status === "success" && (
          <div className="stock-card__trends-chart-content w-100 d-flex flex-column align-items-stretch">
            {state.data.scoreHistory.length === 0 &&
              state.data.ratingHistory.length === 0 &&
              state.data.priceHistory.length === 0 && (
                <div className="alert alert-info small w-100" role="status">
                  No history data found yet for this symbol. Once the value
                  score or AI rating has been recorded over time, trends will
                  appear here.
                </div>
              )}
            {activeView === "score" ? (
              <div className="w-100">
                <h6 className="fw-semibold mb-3">Value Score Over Time</h6>
                <ValueScoreHistoryChart
                  data={state.data.scoreHistory}
                  gradientId={`${collapseId}-score-gradient`}
                />
              </div>
            ) : activeView === "rating" ? (
              <div className="w-100">
                <h6 className="fw-semibold mb-3">AI Rating Over Time</h6>
                <AiRatingHistoryChart
                  data={state.data.ratingHistory}
                  gradientId={`${collapseId}-ai-rating-line`}
                />
              </div>
            ) : activeView === "signals" ? (
              <div className="w-100">
                <h6 className="fw-semibold mb-3">Price Signal History</h6>
                <SignalHistoryTable
                  data={state.data.signalHistory ?? []}
                  latestPrice={state.data.priceHistory.at(-1)?.value ?? null}
                />
              </div>
            ) : (
              <div className="w-100">
                <h6 className="fw-semibold mb-3">Price History</h6>
                <PriceHistoryChart
                  data={state.data.priceHistory}
                  priceTrend={state.data.priceTrend}
                  gradientId={`${collapseId}-price-gradient`}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function HistoryCharts(props: HistoryChartsProps) {
  const { collapseId, symbol, compact, showInlineCloseAll, onCloseThisPanel } = props;
  return (
    <>
      <HistoryChartsTrigger collapseId={collapseId} symbol={symbol} compact={compact} />
      <HistoryChartsPanel
        collapseId={collapseId}
        symbol={symbol}
        showInlineCloseAll={showInlineCloseAll}
        onCloseThisPanel={onCloseThisPanel}
      />
    </>
  );
}

