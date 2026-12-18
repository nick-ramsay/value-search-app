/** Pure helpers for the price chart's time-range selector (1W … 1Y, 3Y, 5Y, 10Y, Max) and its
 * "nice" axis ticks. Kept free of React/DOM so the logic is easy to test. */

export type ChartRange = "1W" | "1M" | "3M" | "6M" | "1Y" | "3Y" | "5Y" | "10Y" | "MAX";

export const CHART_RANGES: { key: ChartRange; label: string; title: string }[] = [
  { key: "1W", label: "1W", title: "Past week" },
  { key: "1M", label: "1M", title: "Past month" },
  { key: "3M", label: "3M", title: "Past 3 months" },
  { key: "6M", label: "6M", title: "Past 6 months" },
  { key: "1Y", label: "1Y", title: "Past year" },
  { key: "3Y", label: "3Y", title: "Past 3 years" },
  { key: "5Y", label: "5Y", title: "Past 5 years" },
  { key: "10Y", label: "10Y", title: "Past 10 years" },
  { key: "MAX", label: "Max", title: "All available history" },
];

export function isChartRange(value: unknown): value is ChartRange {
  return CHART_RANGES.some((r) => r.key === value);
}

/** Earliest timestamp (ms, UTC) a range includes, measured back from the most
 * recent data point (not "today", so a stock that last traded on Friday still
 * shows a full week). `null` for MAX = no lower bound. */
export function rangeCutoffMs(latestDateIso: string, range: ChartRange): number | null {
  if (range === "MAX") return null;
  const d = new Date(latestDateIso);
  if (Number.isNaN(d.getTime())) return null;
  switch (range) {
    case "1W":
      d.setUTCDate(d.getUTCDate() - 7);
      break;
    case "1M":
      d.setUTCMonth(d.getUTCMonth() - 1);
      break;
    case "3M":
      d.setUTCMonth(d.getUTCMonth() - 3);
      break;
    case "6M":
      d.setUTCMonth(d.getUTCMonth() - 6);
      break;
    case "1Y":
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      break;
    case "3Y":
      d.setUTCFullYear(d.getUTCFullYear() - 3);
      break;
    case "5Y":
      d.setUTCFullYear(d.getUTCFullYear() - 5);
      break;
    case "10Y":
      d.setUTCFullYear(d.getUTCFullYear() - 10);
      break;
  }
  return d.getTime();
}

/** The points inside a range (inclusive of the cutoff day), oldest first.
 * Always returns at least the last two points when the series has them, so a
 * very sparse symbol still draws a line instead of a lone dot. */
export function sliceByRange<T extends { date: string }>(data: T[], range: ChartRange): T[] {
  if (data.length === 0) return data;
  const cutoff = rangeCutoffMs(data[data.length - 1].date, range);
  if (cutoff === null) return data;
  const sliced = data.filter((p) => {
    const t = Date.parse(p.date);
    return !Number.isNaN(t) && t >= cutoff;
  });
  return sliced.length >= 2 ? sliced : data.slice(-Math.min(2, data.length));
}

/** Slack (days) allowed between a range's cutoff and the first stored point
 * before the range counts as "not available" — covers weekends/holidays. */
const AVAILABILITY_SLACK_DAYS = 6;

/** True if the stored history reaches back far enough to honestly show this
 * range (e.g. 1Y is unavailable for a symbol with 6 months of data — showing
 * it would silently be the same as Max). */
export function isRangeAvailable<T extends { date: string }>(data: T[], range: ChartRange): boolean {
  if (data.length < 2) return range === "MAX";
  if (range === "MAX") return true;
  const cutoff = rangeCutoffMs(data[data.length - 1].date, range);
  const first = Date.parse(data[0].date);
  if (cutoff === null || Number.isNaN(first)) return true;
  return first <= cutoff + AVAILABILITY_SLACK_DAYS * 24 * 60 * 60 * 1000;
}

/** The ranges to show as chips. Max is hidden once 10Y is available, since the
 * app stores about ten years, so the two would be the same view. */
export function visibleChartRanges<T extends { date: string }>(data: T[]) {
  const hideMax = isRangeAvailable(data, "10Y");
  return CHART_RANGES.filter((r) => !(hideMax && r.key === "MAX"));
}

/** The range to open on: 6M (about what the chart showed before), or Max when
 * the symbol doesn't have that much history yet. */
export function defaultChartRange<T extends { date: string }>(data: T[]): ChartRange {
  return isRangeAvailable(data, "6M") ? "6M" : "MAX";
}

/** "Nice" tick values (multiples of 1/2/5 × 10ⁿ) that fall inside [min, max],
 * roughly `target` of them — $10/$20/$30 instead of $9.28/$19.40/$29.52. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max <= min) return [min];
  const raw = (max - min) / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  // Round to the step's own precision to avoid 0.30000000000000004 artifacts.
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  const start = Math.ceil(min / step - 1e-9) * step;
  for (let v = start; v <= max + step * 1e-9; v += step) {
    ticks.push(Number(v.toFixed(decimals)));
  }
  return ticks;
}

/** Formats a price tick with just enough decimals for its step size. */
export function formatPriceTick(value: number, ticks: number[]): string {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : Math.abs(value) || 1;
  const decimals = Math.min(4, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/** 1.2M / 340K / 980 — compact share-volume label. */
export function formatCompactVolume(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(value));
}

/** Simple moving average of `values` with the given window; entries before a full window are null. */
export function simpleMovingAverage(values: number[], window: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (window < 1 || values.length < window) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= window) sum -= values[i - window];
    if (i >= window - 1) out[i] = sum / window;
  }
  return out;
}

export type SupportLevel = { price: number; touches: number };

/** Support levels observed in the price series: swing lows (a close that is the lowest within
 * `window` days either side) grouped when within `clusterPct` of each other. A level's strength is
 * how many separate swing lows landed there. Only levels below `current` are returned (the
 * strongest `max`, ties favouring the one nearest the price), lowest price first. These are places
 * where the price has actually turned before, not a forecast. */
export function swingLowSupport(
  values: number[],
  current: number,
  opts: { window?: number; clusterPct?: number; max?: number } = {},
): SupportLevel[] {
  const { window = 8, clusterPct = 0.03, max = 3 } = opts;
  const pivots: number[] = [];
  for (let i = window; i < values.length - window; i++) {
    let isLow = true;
    for (let j = i - window; j <= i + window; j++) {
      if (values[j] < values[i]) {
        isLow = false;
        break;
      }
    }
    if (isLow) pivots.push(values[i]);
  }
  pivots.sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const p of pivots) {
    const g = groups[groups.length - 1];
    if (g && p <= (g.reduce((a, b) => a + b, 0) / g.length) * (1 + clusterPct)) g.push(p);
    else groups.push([p]);
  }
  const levels = groups
    .map((g) => ({ price: g.reduce((a, b) => a + b, 0) / g.length, touches: g.length }))
    .filter((l) => l.price < current * 0.995 && (l.touches >= 2 || l.price === Math.min(...values)));
  levels.sort((a, b) => b.touches - a.touches || b.price - a.price);
  return levels.slice(0, max).sort((a, b) => a.price - b.price);
}

/** The support levels the pyworker stores on each stock-price-history document (support_levels.py):
 * swing-low levels over fixed look-backs ("1Y" = last 252 trading days, "5Y" = last 1260), plus the
 * 200-day average. The chart prefers these to recomputing them in the browser. */
export type StoredSupportLevels = {
  asOf?: string;
  windows: Partial<Record<"1Y" | "5Y", { price: number; touches: number; distancePct?: number }[]>>;
  sma200?: number;
  sma200DistancePct?: number;
};

/** From stored levels, the few the chart should draw for the range being viewed: the look-back that
 * covers the range, only levels below `current` and inside the plotted price span, the `max` nearest
 * to the price (each already a repeat-touch level, see support_levels.py), lowest price first. Returns null when nothing is stored
 * for that look-back, so the caller can fall back to computing from the visible points. */
export function storedSupportForRange(
  stored: StoredSupportLevels | null | undefined,
  range: ChartRange,
  current: number,
  domainMin: number,
  domainMax: number,
  max = 3,
): SupportLevel[] | null {
  const key = range === "1W" || range === "1M" || range === "3M" || range === "6M" || range === "1Y" ? "1Y" : "5Y";
  const levels = stored?.windows?.[key];
  if (!levels) return null;
  return levels
    .filter((l) => l.price < current * 0.995 && l.price >= domainMin && l.price <= domainMax)
    .sort((a, b) => b.price - a.price) // nearest below the price first: the most actionable levels
    .slice(0, max)
    .sort((a, b) => a.price - b.price)
    .map((l) => ({ price: l.price, touches: l.touches }));
}
