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
