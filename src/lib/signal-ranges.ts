/** Placing price-signal episodes (stock-price-signal-history) on a price chart's visible window. */

export type SignalEpisode = {
  signal: string;
  active: boolean;
  /** YYYY-MM-DD the signal first fired. */
  startDate: string | null;
  /** YYYY-MM-DD it was first seen not firing; null while active. */
  endDate: string | null;
};

/** The signals the app shows. Anything else in stored data is ignored. */
const KNOWN_SIGNALS = ["BOTTOMING", "TOPPING_CHOP", "MOMENTUM", "FALLING_KNIFE"];
export const isKnownSignal = (signal: unknown): boolean => typeof signal === "string" && KNOWN_SIGNALS.includes(signal);

export type SignalRange = {
  /** Index of the first and last visible trading day the episode covers. */
  from: number;
  to: number;
  startDate: string;
  /** null while the signal is still firing. */
  endDate: string | null;
};

/**
 * Episodes that overlap `dates` (ascending, one per trading day), grouped by signal, oldest first.
 * An episode covers its start date up to the day before `endDate` (the day it was no longer firing),
 * and always at least one trading day.
 */
export function signalRangesForDates(episodes: SignalEpisode[], dates: string[]): Map<string, SignalRange[]> {
  const out = new Map<string, SignalRange[]>();
  if (dates.length === 0) return out;
  const days = dates.map((d) => d.slice(0, 10));
  const first = days[0];
  const last = days[days.length - 1];

  for (const e of [...episodes].sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? ""))) {
    if (!e.startDate) continue;
    const start = e.startDate.slice(0, 10);
    const end = e.active ? null : (e.endDate?.slice(0, 10) ?? start);
    // `end` is the first day it was no longer firing, so ending on the first visible day means it's over.
    if (end !== null && (end < first || (end === first && start < first))) continue;
    // A signal dated after the newest close (price history lags a day) sits on that last day.
    let from = days.findIndex((d) => d >= start);
    if (from < 0) from = days.length - 1;
    let to = days.length - 1;
    if (end !== null && end <= last) {
      while (to > from && days[to] >= end) to--;
    }
    const list = out.get(e.signal) ?? [];
    list.push({ from, to: Math.max(from, to), startDate: start, endDate: end });
    out.set(e.signal, list);
  }
  return out;
}

export type StoredSignalPeriods = {
  computedThrough: string;
  episodes: SignalEpisode[];
};

/**
 * The pyworker's `signalPeriods` field (signal_periods.py: every period replayed from past prices) as
 * chart episodes; null when the symbol has none stored yet, so the chart uses the recorded log instead.
 */
export function cleanSignalPeriods(raw: unknown): StoredSignalPeriods | null {
  const doc = raw as { computedThrough?: unknown; periods?: unknown } | null | undefined;
  if (!doc || typeof doc.computedThrough !== "string" || !Array.isArray(doc.periods)) return null;
  const episodes: SignalEpisode[] = [];
  for (const p of doc.periods as { signal?: unknown; startDate?: unknown; endDate?: unknown }[]) {
    if (typeof p?.signal !== "string" || !isKnownSignal(p.signal) || typeof p.startDate !== "string") continue;
    const endDate = typeof p.endDate === "string" ? p.endDate : null;
    episodes.push({ signal: p.signal, startDate: p.startDate, endDate, active: endDate === null });
  }
  return { computedThrough: doc.computedThrough, episodes };
}
