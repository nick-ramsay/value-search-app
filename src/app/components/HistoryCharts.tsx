"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { getRatingBadgeClass, toTitleCase } from "@/lib/ai-rating-display";
import { useContainerWidth } from "@/app/monthly-balances/useContainerWidth";
import {
  CHART_RANGES,
  defaultChartRange,
  visibleChartRanges,
  formatCompactVolume,
  formatPriceTick,
  simpleMovingAverage,
  storedSupportForRange,
  swingLowSupport,
  type StoredSupportLevels,
  isChartRange,
  isRangeAvailable,
  niceTicks,
  sliceByRange,
  type ChartRange,
} from "@/lib/chart-ranges";
import { signalRangesForDates, type SignalEpisode, type StoredSignalPeriods } from "@/lib/signal-ranges";

type HistoryPoint = {
  date: string;
  value: number;
  label?: string;
  /** Shares traded that day (price history only). */
  volume?: number | null;
};

type PriceTrendPatternSummary = {
  fired: boolean;
  priorMovePct: number | null;
};

type PriceTrendSummary = {
  bottoming: PriceTrendPatternSummary;
  toppingChop: PriceTrendPatternSummary;
  momentum: PriceTrendPatternSummary;
  earlyMomentum: PriceTrendPatternSummary;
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
  /** Stored support levels (pyworker support_levels.py); null until computed for this symbol. */
  supportLevels?: StoredSupportLevels | null;
  /** Every past signal period, replayed from the prices; null until computed for this symbol. */
  signalPeriods?: StoredSignalPeriods | null;
};

const SIGNAL_META: Record<string, { label: string; pillClass: string; icon: string }> = {
  BOTTOMING: { label: "Bottom", pillClass: "bottoming", icon: "bi-check-lg" },
  TOPPING_CHOP: { label: "Topping", pillClass: "topping", icon: "bi-activity" },
  MOMENTUM: { label: "Momentum", pillClass: "momentum", icon: "bi-rocket-takeoff-fill" },
  EARLY_MOMENTUM: { label: "Early Momentum", pillClass: "early-momentum", icon: "bi-graph-up-arrow" },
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

/** Full date, e.g. "Nov 28, 2026".
 *
 * Two kinds of date reach the charts, and they must be treated differently:
 *  - CALENDAR dates — a trading day like "2026-12-01" (price history, signal
 *    start/end). They name a DAY, not a moment, so they're formatted in UTC
 *    (default): parsed as UTC midnight, converting them to the viewer's zone
 *    would show the previous day west of UTC.
 *  - INSTANTS — real timestamps (score / AI-rating history). Pass `local` to
 *    show the date in the viewer's own time zone.
 * (These charts only mount after a client-side fetch, so using the viewer's
 * zone here cannot cause a server/client hydration mismatch.) */
function formatDateLabel(dateIso: string, local = false): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(local ? {} : { timeZone: "UTC" }),
  });
}

/** Compact axis date, e.g. "Nov 28" — or "Nov 28 '26" when the series spans
 * more than one calendar year, so the year is only spent where it's needed. */
function formatAxisDate(ms: number, withYear: boolean, local = false): string {
  const d = new Date(ms);
  const base = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(local ? {} : { timeZone: "UTC" }),
  });
  const year = local ? d.getFullYear() : d.getUTCFullYear();
  return withYear ? `${base} '${String(year).slice(-2)}` : base;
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
  // "time" mode is used for instants (score / AI-rating snapshots) → viewer's
  // zone; "index" mode for calendar trading days (price) → UTC, unshifted.
  const local = mode === "time";
  const yearOf = (t: number) => (local ? new Date(t).getFullYear() : new Date(t).getUTCFullYear());
  const crossYear =
    n > 0 &&
    !Number.isNaN(times[0]) &&
    !Number.isNaN(times[n - 1]) &&
    yearOf(times[0]) !== yearOf(times[n - 1]);
  const count = pickTickCount(plotW);

  const useTime =
    mode === "time" && n > 1 && times.every((t) => !Number.isNaN(t)) && times[n - 1] > times[0];
  if (useTime) {
    const t0 = times[0];
    const span = times[n - 1] - t0;
    const xs = times.map((t) => left + ((t - t0) / span) * plotW);
    const ticks = Array.from({ length: count }, (_, k) => {
      const t = t0 + (k / (count - 1)) * span;
      return { x: left + (k / (count - 1)) * plotW, label: formatAxisDate(t, crossYear, local) };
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
    label: Number.isNaN(times[i]) ? "" : formatAxisDate(times[i], crossYear, local),
  }));
  return { xs, ticks };
}

/** Anchor for an X tick label so the first/last ones aren't clipped by the
 * SVG's edges (a centred "Nov 28" sitting on the plot's left or right edge
 * overflows it). `left` is the x where visible space starts (default 0). */
function tickAnchor(x: number, width: number, left = 0): "start" | "middle" | "end" {
  if (x - 26 < left) return "start";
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
  extra,
  height = CHART_HEIGHT,
}: {
  x: number;
  y: number;
  width: number;
  title: string;
  meta: string;
  /** Optional third line (e.g. volume). */
  extra?: string;
  height?: number;
}) {
  const flip = x > width * 0.55;
  return (
    <div
      className="history-chart-tooltip"
      role="status"
      style={{
        left: flip ? undefined : x + 12,
        right: flip ? width - x + 12 : undefined,
        top: Math.max(0, Math.min(height - (extra ? 72 : 58), y - 30)),
      }}
    >
      <div className="history-chart-tooltip__value">{title}</div>
      <div className="history-chart-tooltip__meta">{meta}</div>
      {extra ? <div className="history-chart-tooltip__meta">{extra}</div> : null}
    </div>
  );
}

/** "May 31, 2026 – Nov 28, 2026", kept on one line so the range never splits
 * mid-way on a narrow screen (it wraps below the badges as a unit instead). */
function ChartRange({ first, last, local = false }: { first: string; last: string; local?: boolean }) {
  const a = formatDateLabel(first, local);
  const b = formatDateLabel(last, local);
  return <span className="text-muted text-nowrap">{a === b ? a : `${a} – ${b}`}</span>;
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
}: {
  data: HistoryPoint[];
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
      dateLabel: formatDateLabel(d.date, true),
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
        <ChartRange first={data[0].date} last={last.date} local />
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

          {layout.bandRects.map((b) => (
            <rect
              key={b.key}
              x={marginLeft}
              y={b.y1}
              width={plotW}
              height={Math.max(0.5, b.y2 - b.y1)}
              style={{ fill: "var(--accent)" }}
              fillOpacity={b.alpha * 0.5}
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
            style={{ stroke: "var(--accent)" }}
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
              style={{ stroke: "var(--accent)" }}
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
            <ChartCrosshair x={hp.x} y={hp.y} top={marginTop} bottom={marginTop + plotH} color="var(--accent)" />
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
}: {
  data: HistoryPoint[];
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
      dateLabel: formatDateLabel(d.date, true),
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
        <ChartRange first={data[0].date} last={data[data.length - 1].date} local />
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

          {layout.bandRects.map((b) => (
            <rect
              key={b.key}
              x={marginLeft}
              y={b.y1}
              width={plotW}
              height={Math.max(0.5, b.y2 - b.y1)}
              fill={
                b.tone === "bull"
                  ? "color-mix(in srgb, var(--status-green) 14%, transparent)"
                  : b.tone === "weakBull"
                    ? "color-mix(in srgb, var(--status-green) 6%, transparent)"
                    : b.tone === "weakBear"
                      ? "color-mix(in srgb, var(--status-red) 6%, transparent)"
                      : "color-mix(in srgb, var(--status-red) 12%, transparent)"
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
            style={{ stroke: "var(--accent)" }}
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
              style={{ stroke: "var(--accent)" }}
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
            <ChartCrosshair x={hp.x} y={hp.y} top={marginTop} bottom={marginTop + plotH} color="var(--accent)" />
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
  bottoming: { label: "Bottom", fill: "color-mix(in srgb, var(--status-green) 12%, transparent)", text: "var(--status-green-ink)" },
  topping: { label: "Topping", fill: "color-mix(in srgb, var(--status-yellow) 12%, transparent)", text: "var(--status-yellow-ink)" },
  momentum: { label: "Momentum", fill: "color-mix(in srgb, var(--status-blue) 12%, transparent)", text: "var(--status-blue-ink)" },
  earlyMomentum: { label: "Early Momentum", fill: "color-mix(in srgb, var(--status-purple) 12%, transparent)", text: "var(--status-purple-ink)" },
  fallingKnife: { label: "Falling Knife", fill: "color-mix(in srgb, var(--status-red) 12%, transparent)", text: "var(--status-red-ink)" },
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

/** "$1,873.10" — two decimals and thousands separators, matching the axis ticks. */
function formatPriceFull(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const PRICE_CHART_HEIGHT = 300;
const PRICE_VOLUME_HEIGHT = 48;
const PRICE_RANGE_STORAGE_KEY = "valueSearch.priceChartRange";
const PRICE_SUPPORT_STORAGE_KEY = "valueSearch.priceChartSupport";
const PRICE_MA200_STORAGE_KEY = "valueSearch.priceChartMa200";
/** Overlay defaults: 200-day average on; trend and support off until the viewer switches them on. */
const PRICE_TREND_STORAGE_KEY = "valueSearch.priceChartTrend";
const PRICE_SIGNALS_STORAGE_KEY = "valueSearch.priceChartSignals";

/** Colour and name of each recorded signal on the price chart. */
const SIGNAL_CHART_STYLE: Record<string, { label: string; color: string; ink: string }> = {
  BOTTOMING: { label: "Bottom", color: "var(--status-green)", ink: "var(--status-green-ink)" },
  TOPPING_CHOP: { label: "Topping", color: "var(--status-yellow)", ink: "var(--status-yellow-ink)" },
  MOMENTUM: { label: "Momentum", color: "var(--status-blue)", ink: "var(--status-blue-ink)" },
  EARLY_MOMENTUM: { label: "Early Momentum", color: "var(--status-purple)", ink: "var(--status-purple-ink)" },
  FALLING_KNIFE: { label: "Falling Knife", color: "var(--status-red)", ink: "var(--status-red-ink)" },
};

/** The viewer's stored choice for an overlay ("1" on, "0" off), else `defaultOn`. */
function readStoredFlag(key: string, defaultOn = false): boolean {
  if (typeof window === "undefined") return defaultOn;
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? defaultOn : v === "1";
  } catch {
    return defaultOn;
  }
}

function storeFlag(key: string, on: boolean): void {
  try {
    window.localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // remembering the choice is a convenience only
  }
}

function readStoredRange(): ChartRange | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem(PRICE_RANGE_STORAGE_KEY);
    return isChartRange(v) ? v : null;
  } catch {
    return null;
  }
}

function storeRange(range: ChartRange): void {
  try {
    window.localStorage.setItem(PRICE_RANGE_STORAGE_KEY, range);
  } catch {
    // storage unavailable (private mode etc.) — the choice just isn't remembered
  }
}

/** Daily closing price over a selectable window (1W … Max), in the style of a
 * brokerage/finance app: the headline shows the latest price and the change
 * over the visible range, the line is green/red by that change with a soft
 * area fill, a dashed line marks where the range started, volume bars sit under
 * the price, and the price axis is on the right with a tag on the latest
 * price. The recent window is still shaded when price_trend.py flagged a
 * bottoming, topping-chop, momentum, or falling-knife pattern (see that module
 * for the algorithm — this only visualizes the result, never recomputes it). */
/** "Oct 13, 2026 – Oct 19, 2026" (last day firing), one date for a single day, "– now" while firing. */
function periodLabel(start: string, lastDay: string, stillFiring: boolean): string {
  if (stillFiring) return `${formatDateLabel(start)} – now`;
  if (start >= lastDay.slice(0, 10)) return formatDateLabel(start);
  return `${formatDateLabel(start)} – ${formatDateLabel(lastDay)}`;
}

const NO_SIGNALS: SignalEpisode[] = [];

function PriceHistoryChart({
  data,
  priceTrend,
  storedSupport,
  signalHistory = NO_SIGNALS,
  signalsReplayed = false,
}: {
  data: HistoryPoint[];
  priceTrend: PriceTrendSummary;
  storedSupport?: StoredSupportLevels | null;
  signalHistory?: SignalEpisode[];
  /** True when `signalHistory` is the full replay of past prices rather than the recorded log. */
  signalsReplayed?: boolean;
}) {
  const { ref, width } = useChartWidth();
  const [rangeChoice, setRangeChoice] = useState<ChartRange | null>(() => readStoredRange());
  const [showSupport, setShowSupport] = useState<boolean>(() => readStoredFlag(PRICE_SUPPORT_STORAGE_KEY));
  const [showMa, setShowMa] = useState<boolean>(() => readStoredFlag(PRICE_MA200_STORAGE_KEY, true));
  const [showTrend, setShowTrend] = useState<boolean>(() => readStoredFlag(PRICE_TREND_STORAGE_KEY));
  const [showSignals, setShowSignals] = useState<boolean>(() => readStoredFlag(PRICE_SIGNALS_STORAGE_KEY));

  const available = useMemo(
    () =>
      Object.fromEntries(CHART_RANGES.map((r) => [r.key, isRangeAvailable(data, r.key)])) as Record<
        ChartRange,
        boolean
      >,
    [data],
  );
  // The remembered/clicked range, unless this symbol doesn't have that much history.
  const range: ChartRange =
    rangeChoice && available[rangeChoice] ? rangeChoice : defaultChartRange(data);
  const visible = useMemo(() => sliceByRange(data, range), [data, range]);

  const height = PRICE_CHART_HEIGHT;
  // The price axis lives on the right, like Yahoo Finance. Its column is sized
  // from the widest price actually shown (the latest-price tag, or the highest
  // axis label) instead of a fixed guess: a fixed width left an empty strip on
  // the right for short prices and overflowed for long ones ("$1,873.10").
  const lastValue = visible[visible.length - 1]?.value ?? 0;
  const maxValue = visible.length ? Math.max(...visible.map((d) => d.value)) : 0;
  const axisChars = Math.max(formatPriceFull(lastValue).length, formatPriceFull(maxValue).length);
  // The price column is only as wide as its longest price; support tags put the bounce count on a
  // second line so it never widens the column. Everything left over goes to the plot.
  const tagW = Math.max(36, Math.ceil(axisChars * 6.3) + 6);
  const edgeInset = 1; // tag/labels sit flush to the right edge, mirroring the left
  const marginLeft = 1;
  const marginRight = tagW + edgeInset + 3; // + gap between plot and axis
  const marginTop = 12;
  const marginBottom = 22; // x-axis labels
  const plotW = width - marginLeft - marginRight;

  const hasVolume = visible.some((p) => (p.volume ?? 0) > 0);
  const volumeH = hasVolume ? PRICE_VOLUME_HEIGHT : 0;
  const volumeGap = hasVolume ? 10 : 0;
  const priceTop = marginTop;
  const priceBottom = height - marginBottom - volumeH - volumeGap;
  const priceH = priceBottom - priceTop;
  const volumeBottom = height - marginBottom;

  const bottomingFired = priceTrend?.bottoming.fired ?? false;
  const toppingFired = priceTrend?.toppingChop.fired ?? false;
  const momentumFired = priceTrend?.momentum.fired ?? false;
  const earlyMomentumFired = priceTrend?.earlyMomentum?.fired ?? false;
  const fallingKnifeFired = priceTrend?.fallingKnife.fired ?? false;
  const firedKind = bottomingFired
    ? "bottoming"
    : toppingFired
      ? "topping"
      : earlyMomentumFired
        ? "earlyMomentum"
        : momentumFired
          ? "momentum"
          : fallingKnifeFired
            ? "fallingKnife"
            : null;

  const layout = useMemo(() => {
    if (!visible.length) return null;

    const values = visible.map((d) => d.value);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = Math.max((rawMax - rawMin) * 0.06, rawMax * 0.004, 0.01);
    const domainMin = Math.max(0, rawMin - pad);
    const domainMax = rawMax + pad;
    const span = domainMax - domainMin || 1;
    const yAt = (v: number) => priceTop + ((domainMax - v) / span) * priceH;

    // Trading-day prices: even spacing by index (no weekend/holiday gaps).
    const axis = buildXAxis(visible.map((d) => d.date), "index", marginLeft, plotW);
    const n = visible.length;

    const points = visible.map((d, i) => ({
      x: axis.xs[i],
      y: yAt(d.value),
      dateLabel: formatDateLabel(d.date),
      value: d.value,
    }));

    const lineD = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(" ");
    const areaD = `${lineD} L ${points[n - 1].x.toFixed(2)} ${priceBottom} L ${points[0].x.toFixed(2)} ${priceBottom} Z`;

    const ticks = niceTicks(domainMin, domainMax, width < 420 ? 4 : 5);
    const tickYs = ticks.map((v) => ({ value: v, y: yAt(v), label: formatPriceTick(v, ticks) }));

    const maxVolume = hasVolume ? Math.max(...visible.map((d) => d.volume ?? 0)) : 0;
    const barW = Math.max(1, Math.min(10, (plotW / n) * 0.72));
    const bars = hasVolume
      ? visible.map((d, i) => ({
          x: axis.xs[i] - barW / 2,
          h: maxVolume > 0 ? Math.max(0, ((d.volume ?? 0) / maxVolume) * volumeH) : 0,
          up: i === 0 || d.value >= visible[i - 1].value,
        }))
      : [];

    // Shade the trailing window price_trend.py actually evaluated — only when
    // a pattern fired, so an unremarkable stretch of price stays plain.
    let recentBand: { x1: number; x2: number; label: string } | null = null;
    if (firedKind && n > PRICE_TREND_RECENT_WINDOW) {
      recentBand = {
        x1: axis.xs[n - PRICE_TREND_RECENT_WINDOW],
        x2: axis.xs[n - 1],
        label: PRICE_TREND_BAND_STYLE[firedKind].label,
      };
    }

    // Trend line: least-squares fit of ln(close) against trading-day index over the visible
    // range (log-linear, i.e. a constant % growth rate). Prices compound, so a straight line
    // through dollar prices drifts away from the data on multi-year ranges; this one doesn't.
    // Drawn as a gently curved segment from the first to the last point.
    let trend: { d: string; up: boolean; annualPct: number } | null = null;
    if (n >= 3 && values.every((v) => v > 0)) {
      const logs = values.map((v) => Math.log(v));
      const meanX = (n - 1) / 2;
      const meanY = logs.reduce((a, b) => a + b, 0) / n;
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        num += (i - meanX) * (logs[i] - meanY);
        den += (i - meanX) ** 2;
      }
      const slope = den ? num / den : 0;
      const at = (i: number) => Math.exp(meanY + slope * (i - meanX));
      const steps = Math.min(n - 1, 48);
      const parts: string[] = [];
      for (let k = 0; k <= steps; k++) {
        const i = (k / steps) * (n - 1);
        const x = axis.xs[0] + (i / (n - 1)) * (axis.xs[n - 1] - axis.xs[0]);
        parts.push(`${k === 0 ? "M" : "L"} ${x.toFixed(2)} ${yAt(at(i)).toFixed(2)}`);
      }
      // ~252 trading days a year
      trend = { d: parts.join(" "), up: slope >= 0, annualPct: (Math.exp(slope * 252) - 1) * 100 };
    }

    // Optional support overlay: swing-low levels in the visible range plus the 200-day average
    // (computed on the full history so it is defined from the first visible day).
    let support: { y: number; price: number; touches: number }[] = [];
    let sma200: { d: string; lastY: number; lastV: number } | null = null;
    if (showSupport) {
      const lastValue = values[n - 1];
      // Prefer the levels the pyworker stored; compute from the visible points only if none exist.
      const levels =
        storedSupportForRange(storedSupport, range, lastValue, domainMin, domainMax) ??
        swingLowSupport(values, lastValue).filter((l) => l.price >= domainMin && l.price <= domainMax);
      support = levels.map((l) => ({ y: yAt(l.price), price: l.price, touches: l.touches }));
    }
    if (showMa) {
      const fullSma = simpleMovingAverage(data.map((d) => d.value), 200);
      const offset = data.length - n;
      const parts: string[] = [];
      let lastV = 0;
      for (let i = 0; i < n; i++) {
        const v = fullSma[offset + i];
        if (v == null || v < domainMin || v > domainMax) continue;
        parts.push(`${parts.length === 0 ? "M" : "L"} ${axis.xs[i].toFixed(2)} ${yAt(v).toFixed(2)}`);
        lastV = v;
      }
      if (parts.length > 1) sma200 = { d: parts.join(" "), lastY: yAt(lastV), lastV };
    }

    // Where each recorded signal was firing inside the visible range.
    const signalLanes = showSignals
      ? [...signalRangesForDates(signalHistory, visible.map((d) => d.date))]
          .filter(([signal]) => SIGNAL_CHART_STYLE[signal])
          .map(([signal, ranges]) => ({
            signal,
            ...SIGNAL_CHART_STYLE[signal],
            ranges: ranges.map((r) => {
              // Half a day's spacing either side, and never thinner than 3px.
              const half = n > 1 ? plotW / (n - 1) / 2 : plotW / 2;
              const x1 = Math.max(marginLeft, axis.xs[r.from] - half);
              const x2 = Math.min(marginLeft + plotW, axis.xs[r.to] + half);
              const w = Math.max(3, x2 - x1);
              return {
                x: Math.min(x1, marginLeft + plotW - w),
                w,
                from: r.from,
                to: r.to,
                dates: periodLabel(r.startDate, visible[r.to].date, r.endDate === null),
                // trading days, only when the whole period is inside the chart
                days: r.startDate >= visible[0].date.slice(0, 10) ? r.to - r.from + 1 : null,
              };
            }),
          }))
      : [];

    return {
      signalLanes,
      points,
      lineD,
      areaD,
      support,
      sma200,
      trend,
      tickYs,
      bars,
      barW,
      xTicks: axis.ticks,
      recentBand,
      startY: yAt(visible[0].value),
      lastY: yAt(visible[n - 1].value),
    };
  }, [visible, data, storedSupport, range, showSupport, showMa, showSignals, signalHistory, plotW, priceTop, priceH, priceBottom, volumeH, hasVolume, firedKind, width]);

  const xs = useMemo(() => layout?.points.map((p) => p.x) ?? [], [layout]);
  const hover = useChartHover(xs, marginLeft, marginLeft + plotW);

  // Overlay values are tagged on the price axis, like the latest-price tag, instead of printing text
  // over the plot. A tag is dropped when it would sit on top of a stronger one (the latest price wins).
  const axisTags = useMemo(() => {
    type AxisTag = { y: number; h: number; label: string; sub?: string; color: string; title?: string };
    if (!layout) return [] as AxisTag[];
    // Every support level keeps its tag, so each bounce count is readable: tags that would overlap
    // the latest price or each other are stacked downwards, staying in price order (top to bottom).
    const kept: AxisTag[] = [];
    const h = 25; // two lines: price, bounce count
    const clear = (a: number, b: number) => (a + b) / 2 + 1; // centre distance at which two tags don't touch
    let previousY = -Infinity;
    for (const l of [...layout.support].sort((a, b) => a.y - b.y)) {
      let y = Math.max(l.y, previousY + clear(h, h));
      if (Math.abs(y - layout.lastY) < clear(h, 18)) y = layout.lastY + clear(h, 18);
      previousY = y;
      kept.push({
        y,
        h,
        label: formatPriceFull(l.price),
        sub: `${l.touches}×`,
        color: "var(--status-blue-ink)",
        title: `Support at ${formatPriceFull(l.price)}: bounced ${l.touches} time${l.touches === 1 ? "" : "s"}`,
      });
    }
    // The 200-day average gives way to those (its value is also in the legend).
    if (layout.sma200) {
      const { lastY, lastV } = layout.sma200;
      if (Math.abs(lastY - layout.lastY) >= clear(16, 18) && !kept.some((k) => Math.abs(k.y - lastY) < clear(k.h, 16))) {
        kept.push({ y: lastY, h: 16, label: formatPriceFull(lastV), color: "var(--status-orange-ink)" });
      }
    }
    return kept;
  }, [layout]);

  if (!data.length || !layout) {
    return (
      <div ref={ref} className="stock-card__trends-chart-wrap w-100">
        <div className="text-center text-muted small py-4">
          No price history available yet for this symbol.
        </div>
      </div>
    );
  }

  const first = visible[0];
  const last = visible[visible.length - 1];
  const change = last.value - first.value;
  const changePct = first.value ? (change / first.value) * 100 : null;
  const up = change >= 0;
  const sign = up ? "+" : "−";
  const changeLabel =
    changePct === null
      ? `${sign}$${Math.abs(change).toFixed(2)}`
      : `${sign}$${Math.abs(change).toFixed(2)} (${sign}${Math.abs(changePct).toFixed(2)}%)`;
  const rangeMeta = CHART_RANGES.find((r) => r.key === range);
  const lastPriceLabel = formatPriceFull(last.value);
  const ariaLabel = `Daily closing price, ${rangeMeta?.title.toLowerCase() ?? "selected range"}: latest ${lastPriceLabel}, ${changeLabel}`;

  const hp = hover.index !== null ? layout.points[hover.index] : null;
  const hoverPoint = hover.index !== null ? visible[hover.index] : null;
  // `visible` is always a suffix of `data`, so the day before the first visible
  // point is still available for the day-over-day change.
  const offset = data.length - visible.length;
  const prevClose =
    hover.index !== null && offset + hover.index > 0 ? data[offset + hover.index - 1].value : null;
  const dayChangePct = hoverPoint && prevClose ? ((hoverPoint.value - prevClose) / prevClose) * 100 : null;

  return (
    <div
      ref={ref}
      className={`stock-card__trends-chart-wrap stock-card__price-history-chart history-price-chart history-price-chart--${up ? "up" : "down"}`}
    >
      <div className="history-price-chart__top">
        <div className="history-price-chart__headline">
          <span className="history-price-chart__price">{lastPriceLabel}</span>
          <span className="history-price-chart__change">
            <i className={`bi ${up ? "bi-caret-up-fill" : "bi-caret-down-fill"}`} aria-hidden />
            {changeLabel}
          </span>
          <span className="history-price-chart__period">
            {formatDateLabel(first.date)} – {formatDateLabel(last.date)}
          </span>
        </div>
        <div className="segmented segmented--sm segmented--fill-phone" role="group" aria-label="Chart time range">
          {visibleChartRanges(data).map((r) => (
            <button
              key={r.key}
              type="button"
              className={`segmented__btn${range === r.key ? " is-active" : ""}`}
              aria-pressed={range === r.key}
              disabled={!available[r.key]}
              title={available[r.key] ? r.title : `${r.title} — not enough history yet`}
              onClick={() => {
                setRangeChoice(r.key);
                storeRange(r.key);
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {(bottomingFired || toppingFired || momentumFired || earlyMomentumFired || fallingKnifeFired) && (
        <div className="d-flex align-items-center flex-wrap gap-2 mb-2 small">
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
            <span className="badge stock-card__badge stock-card__price-trend-pill signal-history__pill stock-card__price-trend-pill--momentum">
              Momentum
              <i className="bi bi-rocket-takeoff-fill ms-1" aria-hidden />
            </span>
          )}
          {earlyMomentumFired && (
            <span className="badge stock-card__badge stock-card__price-trend-pill signal-history__pill stock-card__price-trend-pill--early-momentum">
              Early Momentum
              <i className="bi bi-graph-up-arrow ms-1" aria-hidden />
            </span>
          )}
          {fallingKnifeFired && (
            <span className="badge bg-danger text-white stock-card__badge">
              Falling Knife
              <i className="bi bi-exclamation-triangle-fill ms-1" aria-hidden />
            </span>
          )}
        </div>
      )}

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

          {layout.signalLanes.map((lane) =>
            lane.ranges.map((r) => (
              <rect
                key={`${lane.signal}-${r.x}`}
                x={r.x}
                y={priceTop}
                width={r.w}
                height={priceH}
                style={{ fill: lane.color }}
                opacity={0.13}
              />
            )),
          )}

          {!showSignals && layout.recentBand && firedKind && (
            <>
              <rect
                x={layout.recentBand.x1}
                y={priceTop}
                width={Math.max(0, layout.recentBand.x2 - layout.recentBand.x1)}
                height={priceH}
                fill={PRICE_TREND_BAND_STYLE[firedKind].fill}
              />
              <text
                x={layout.recentBand.x2 - 4}
                y={priceTop + 12}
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
              {/* The latest-price tag covers this spot — drop the label instead of
                  letting the two overlap into unreadable text. */}
              {Math.abs(t.y - layout.lastY) >= 12 && !axisTags.some((a) => Math.abs(a.y - t.y) < a.h / 2 + 4) && (
                <text
                  x={width - edgeInset - 4}
                  y={t.y}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fill="currentColor"
                  style={{ fontSize: "11px", opacity: 0.8 }}
                >
                  {t.label}
                </text>
              )}
            </g>
          ))}

          {/* Where the visible range started — everything above/below it is the range's gain/loss. */}
          <line
            x1={marginLeft}
            x2={marginLeft + plotW}
            y1={layout.startY}
            y2={layout.startY}
            stroke="currentColor"
            strokeOpacity={0.4}
            strokeWidth={1}
            strokeDasharray="2 4"
          />

          <path d={layout.areaD} style={{ fill: "var(--pc-accent)" }} fillOpacity={0.1} stroke="none" />
          <path
            d={layout.lineD}
            fill="none"
            style={{ stroke: "var(--pc-accent)" }}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {(showSupport || showMa) && (
            <g pointerEvents="none">
              <clipPath id="price-support-clip">
                <rect x={marginLeft} y={priceTop} width={plotW} height={priceH} />
              </clipPath>
              <g clipPath="url(#price-support-clip)">
                {showMa && layout.sma200 && (
                  <path d={layout.sma200.d} fill="none" style={{ stroke: "var(--status-orange)" }} strokeWidth={1.5} opacity={0.95} />
                )}
                {showSupport &&
                  layout.support.map((l) => (
                    <line
                      key={l.price}
                      x1={marginLeft}
                      x2={marginLeft + plotW}
                      y1={l.y}
                      y2={l.y}
                      style={{ stroke: "var(--status-blue)" }}
                      strokeWidth={1.25}
                      strokeDasharray="1.5 4"
                      strokeLinecap="round"
                    />
                  ))}
              </g>
            </g>
          )}

          {showTrend && layout.trend && (
            <g pointerEvents="none">
              <clipPath id="price-trend-clip">
                <rect x={marginLeft} y={priceTop} width={plotW} height={priceH} />
              </clipPath>
              <path
                clipPath="url(#price-trend-clip)"
                d={layout.trend.d}
                fill="none"
                style={{ stroke: layout.trend.up ? "var(--pc-up)" : "var(--pc-down)" }}
                strokeWidth={1.75}
                strokeDasharray="6 4"
                strokeLinecap="round"
              />
            </g>
          )}

          {layout.bars.map((b, i) => (
            <rect
              key={i}
              x={b.x}
              y={volumeBottom - b.h}
              width={layout.barW}
              height={b.h}
              style={{ fill: b.up ? "var(--pc-up)" : "var(--pc-down)" }}
              opacity={0.38}
            />
          ))}

          {axisTags.map((t) => (
            <g key={`${t.color}-${t.y}`} pointerEvents="none">
              {t.title ? <title>{t.title}</title> : null}
              <rect x={width - edgeInset - tagW} y={t.y - t.h / 2} width={tagW} height={t.h} rx={4} style={{ fill: t.color }} opacity={0.92} />
              <text
                x={width - edgeInset - tagW / 2}
                y={t.sub ? t.y - 5 : t.y}
                textAnchor="middle"
                dominantBaseline="middle"
                style={{ fill: "var(--on-accent)", fontSize: "10px", fontWeight: 700 }}
              >
                {t.label}
                {t.sub ? (
                  <tspan x={width - edgeInset - tagW / 2} dy={11} style={{ fontSize: "9px", fontWeight: 600 }}>
                    {t.sub}
                  </tspan>
                ) : null}
              </text>
            </g>
          ))}

          {/* Latest-price tag on the axis, like a finance app's last-trade marker. */}
          <g pointerEvents="none">
            <circle
              cx={layout.points[layout.points.length - 1].x}
              cy={layout.lastY}
              r={3.5}
              style={{ fill: "var(--pc-accent)" }}
            />
            <rect
              x={width - edgeInset - tagW}
              y={layout.lastY - 9}
              width={tagW}
              height={18}
              rx={4}
              style={{ fill: "var(--pc-accent)" }}
            />
            <text
              x={width - edgeInset - tagW / 2}
              y={layout.lastY}
              textAnchor="middle"
              dominantBaseline="middle"
              style={{ fill: "var(--on-accent)", fontSize: "10.5px", fontWeight: 700 }}
            >
              {lastPriceLabel}
            </text>
          </g>

          {layout.xTicks.map((t, k) => (
            <text
              key={`price-xt-${k}`}
              x={t.x}
              y={height - 6}
              textAnchor={tickAnchor(t.x, width - marginRight + 40, 0)}
              fill="currentColor"
              style={{ fontSize: "10px", opacity: 0.75 }}
            >
              {t.label}
            </text>
          ))}

          {hp && (
            <ChartCrosshair
              x={hp.x}
              y={hp.y}
              top={priceTop}
              bottom={volumeBottom}
              color="var(--pc-accent)"
            />
          )}
        </svg>
        {hp && hoverPoint && (
          <ChartTooltip
            x={hp.x}
            y={hp.y}
            width={width}
            height={height}
            title={formatPriceFull(hoverPoint.value)}
            meta={
              dayChangePct === null
                ? hp.dateLabel
                : `${hp.dateLabel} · ${dayChangePct >= 0 ? "+" : "−"}${Math.abs(dayChangePct).toFixed(2)}%`
            }
            extra={
              [
                hasVolume ? `Vol ${formatCompactVolume(hoverPoint.volume)}` : "",
                ...layout.signalLanes
                  .filter((lane) => lane.ranges.some((r) => hover.index !== null && hover.index >= r.from && hover.index <= r.to))
                  .map((lane) => lane.label),
              ]
                .filter(Boolean)
                .join(" · ") || undefined
            }
          />
        )}
      </div>

      {showSignals && (
        <div className="history-price-chart__signals" aria-label="Price signals in this range">
          {layout.signalLanes.length === 0 ? (
            <p className="history-price-chart__signals-note">No signals in this range.</p>
          ) : (
            layout.signalLanes.map((lane) => {
              const newestFirst = [...lane.ranges].reverse();
              const list = (
                <ul className="history-price-chart__periods">
                  {newestFirst.map((r) => (
                    <li key={r.x}>
                      <span>{r.dates}</span>
                      {r.days !== null && (
                        <span className="history-price-chart__period-days">
                          {r.days} {r.days === 1 ? "day" : "days"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              );
              const name = <strong style={{ color: lane.ink }}>{lane.label}</strong>;
              const bars = (
                <svg width={width} height={6} viewBox={`0 0 ${width} 6`} aria-hidden focusable="false">
                  <rect x={marginLeft} y={0} width={plotW} height={6} rx={3} style={{ fill: "var(--glass-bg-subtle)" }} />
                  {lane.ranges.map((r) => (
                    <rect key={r.x} x={r.x} y={0} width={r.w} height={6} rx={2} style={{ fill: lane.color }}>
                      <title>{`${lane.label}: ${r.dates}`}</title>
                    </rect>
                  ))}
                </svg>
              );
              // A few periods are written out; more open as a list, so the chart stays in view.
              return lane.ranges.length <= 3 ? (
                <div key={lane.signal} className="history-price-chart__lane">
                  <p className="history-price-chart__lane-label">{name}</p>
                  {bars}
                  {list}
                </div>
              ) : (
                <details key={lane.signal} className="history-price-chart__lane">
                  {/* The bar is part of the summary, so every period stays visible while the dates are folded. */}
                  <summary>
                    <span className="history-price-chart__lane-label history-price-chart__lane-head">
                      {name} {lane.ranges.length} periods
                      <span className="history-price-chart__lane-more">
                        Dates <i className="bi bi-chevron-down" aria-hidden />
                      </span>
                    </span>
                    {bars}
                  </summary>
                  {list}
                </details>
              );
            })
          )}
          <p className="history-price-chart__signals-note">
            {signalsReplayed
              ? "Worked out from past prices with today\u2019s signal rules."
              : "Signals have been recorded since 27 Nov 2026."}
          </p>
        </div>
      )}

      <div className="history-price-chart__legend">
        {layout.trend && (
          <button
            type="button"
            className={`history-price-chart__legend-toggle history-price-chart__trend--${layout.trend.up ? "up" : "down"}${showTrend ? " is-on" : ""}`}
            aria-pressed={showTrend}
            title="Trend: the dashed line, a steady percentage growth rate fitted to the closes in this range"
            onClick={() => setShowTrend((v) => (storeFlag(PRICE_TREND_STORAGE_KEY, !v), !v))}
            style={{ ["--ov" as string]: layout.trend.up ? "var(--pc-up)" : "var(--pc-down)" }}
          >
            <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden focusable="false">
              <line x1="1" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="4 3" />
            </svg>
            Trend <strong>{layout.trend.annualPct >= 0 ? "+" : "−"}{Math.abs(layout.trend.annualPct).toFixed(layout.trend.annualPct > 99 ? 0 : 1)}%/yr</strong>
          </button>
        )}
        <button
          type="button"
          className={`history-price-chart__legend-toggle${showSignals ? " is-on" : ""}`}
          aria-pressed={showSignals}
          title="Signals: the date ranges when a price signal (Bottom, Momentum, Falling Knife…) was firing"
          onClick={() => setShowSignals((v) => (storeFlag(PRICE_SIGNALS_STORAGE_KEY, !v), !v))}
          style={{ ["--ov" as string]: "var(--status-purple)" }}
        >
          <svg width="14" height="8" viewBox="0 0 14 8" aria-hidden focusable="false">
            <rect x="1" y="0" width="12" height="8" rx="2" fill="currentColor" opacity="0.55" />
          </svg>
          Signals
        </button>
        <span className="history-price-chart__legend-spacer" aria-hidden />
        {/* Grouped so that on narrow screens both toggles move to the next row together. */}
        <div className="history-price-chart__legend-toggles">
          <button
            type="button"
            className={`history-price-chart__legend-toggle${showSupport ? " is-on" : ""}`}
            aria-pressed={showSupport}
            title="Support: past price levels where the stock has repeatedly turned back up. Descriptive, not a prediction."
            onClick={() => setShowSupport((v) => (storeFlag(PRICE_SUPPORT_STORAGE_KEY, !v), !v))}
            style={{ ["--ov" as string]: "var(--status-blue)" }}
          >
            <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden focusable="false">
              <line x1="1" y1="4" x2="17" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="1.5 3.5" />
            </svg>
            Support
            {showSupport && <span className="history-price-chart__legend-count">{layout.support.length}</span>}
          </button>
          <button
            type="button"
            className={`history-price-chart__legend-toggle${showMa ? " is-on" : ""}`}
            aria-pressed={showMa}
            title="200-day average: the average close of the last 200 trading days. Often acts as support in an uptrend."
            onClick={() => setShowMa((v) => (storeFlag(PRICE_MA200_STORAGE_KEY, !v), !v))}
            style={{ ["--ov" as string]: "var(--status-orange)" }}
          >
            <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden focusable="false">
              <line x1="1" y1="4" x2="17" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            200-day avg
            {showMa && layout.sma200 && <span className="history-price-chart__legend-count">{formatPriceFull(layout.sma200.lastV)}</span>}
          </button>
        </div>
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
      <span className="stock-card__action-label">Trends</span>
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: the loading flag is set before the async request it guards; deriving it from keyed request state is a larger refactor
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
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <div className="segmented" role="group" aria-label="History view">
            {(
              [
                ["price", "Price"],
                ["signals", "Signals"],
                ["rating", "Rating"],
                ["score", "Score"],
              ] as const
            ).map(([view, label]) => (
              <button
                key={view}
                type="button"
                className={`segmented__btn${activeView === view ? " is-active" : ""}`}
                aria-pressed={activeView === view}
                onClick={() => setActiveView(view)}
              >
                {label}
              </button>
            ))}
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
                />
              </div>
            ) : activeView === "rating" ? (
              <div className="w-100">
                <h6 className="fw-semibold mb-3">AI Rating Over Time</h6>
                <AiRatingHistoryChart
                  data={state.data.ratingHistory}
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
                  storedSupport={state.data.supportLevels}
                  signalHistory={state.data.signalPeriods?.episodes ?? state.data.signalHistory}
                  signalsReplayed={Boolean(state.data.signalPeriods)}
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

