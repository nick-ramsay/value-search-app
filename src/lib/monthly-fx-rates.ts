import { connectDB } from "@/lib/mongoose-connect";
import { isValidCurrencyCode } from "@/lib/iso4217-currencies";
import { formatMonthKey, parseMonthKey } from "@/lib/monthly-balances";
import CurrencyUsdMonthlyRate from "@/models/CurrencyUsdMonthlyRate";

/** monthKey (`YYYY-MM`) → currency → USD per one unit, at month end. */
export type MonthlyUsdRates = Record<string, Record<string, number>>;

/** ECB reference rates (Frankfurter's source) start in January 1999. */
const FIRST_AVAILABLE_MONTH = "1999-01";
const FRANKFURTER_BASE = "https://api.frankfurter.dev/v1";

function lastDayOfMonthIso(monthKey: string): string {
  const d = parseMonthKey(monthKey);
  if (!d) return `${monthKey}-28`;
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return `${monthKey}-${String(last).padStart(2, "0")}`;
}

/**
 * One Frankfurter time-series request for `currencies` over [fromMonth, toMonth].
 * Returns, per month and currency, the rate on the last trading day of that month.
 */
async function fetchMonthEndRates(
  currencies: string[],
  fromMonth: string,
  toMonth: string,
): Promise<Map<string, Map<string, { usdPerUnit: number; rateDate: string }>>> {
  const url =
    `${FRANKFURTER_BASE}/${fromMonth}-01..${lastDayOfMonthIso(toMonth)}` +
    `?from=USD&to=${currencies.join(",")}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
    const data = (await res.json()) as {
      rates?: Record<string, Record<string, number>>;
    };
    const out = new Map<string, Map<string, { usdPerUnit: number; rateDate: string }>>();
    // Dates sort lexically; later days in a month overwrite earlier ones.
    for (const date of Object.keys(data.rates ?? {}).sort()) {
      const monthKey = date.slice(0, 7);
      const perMonth = out.get(monthKey) ?? new Map();
      for (const [cur, foreignPerUsd] of Object.entries(data.rates?.[date] ?? {})) {
        if (typeof foreignPerUsd !== "number" || !(foreignPerUsd > 0)) continue;
        perMonth.set(cur.toUpperCase(), { usdPerUnit: 1 / foreignPerUsd, rateDate: date });
      }
      out.set(monthKey, perMonth);
    }
    return out;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Month-end USD rates for each completed month in `monthKeys`. Stored rates are reused;
 * missing ones are backfilled with a single Frankfurter request and saved (completed months
 * never change). The current and future months are left out: callers use today's rate there.
 * On a fetch failure the missing months are simply omitted, so callers fall back to today's rate.
 */
export async function getMonthlyUsdRates(
  currencyCodes: string[],
  monthKeys: string[],
): Promise<MonthlyUsdRates> {
  const currencies = [
    ...new Set(
      currencyCodes
        .map((c) => (typeof c === "string" ? c.trim().toUpperCase() : ""))
        .filter((c) => c && c !== "USD" && isValidCurrencyCode(c)),
    ),
  ].sort();
  const currentMonth = formatMonthKey(new Date());
  const months = [
    ...new Set(
      monthKeys
        .map((m) => (typeof m === "string" ? m.trim() : ""))
        .filter((m) => parseMonthKey(m) && m < currentMonth && m >= FIRST_AVAILABLE_MONTH),
    ),
  ].sort();
  const out: MonthlyUsdRates = {};
  if (currencies.length === 0 || months.length === 0) return out;

  await connectDB();
  const stored = await CurrencyUsdMonthlyRate.find({
    currency: { $in: currencies },
    monthKey: { $in: months },
  })
    .select({ currency: 1, monthKey: 1, usdPerUnit: 1 })
    .lean<{ currency: string; monthKey: string; usdPerUnit: number }[]>();
  for (const r of stored) {
    if (!(r.usdPerUnit > 0)) continue;
    (out[r.monthKey] ??= {})[r.currency] = r.usdPerUnit;
  }

  const missingMonths = months.filter((m) => currencies.some((c) => out[m]?.[c] === undefined));
  if (missingMonths.length === 0) return out;
  const missingCurrencies = currencies.filter((c) =>
    missingMonths.some((m) => out[m]?.[c] === undefined),
  );

  let fetched: Awaited<ReturnType<typeof fetchMonthEndRates>>;
  try {
    fetched = await fetchMonthEndRates(
      missingCurrencies,
      missingMonths[0],
      missingMonths[missingMonths.length - 1],
    );
  } catch (e) {
    console.error("[monthly-fx-rates] Frankfurter time series fetch failed", e);
    return out;
  }

  const ops: Parameters<typeof CurrencyUsdMonthlyRate.bulkWrite>[0] = [];
  const missingSet = new Set(missingMonths);
  for (const [monthKey, perMonth] of fetched) {
    if (!missingSet.has(monthKey)) continue;
    for (const [currency, { usdPerUnit, rateDate }] of perMonth) {
      if (!missingCurrencies.includes(currency) || out[monthKey]?.[currency] !== undefined) continue;
      (out[monthKey] ??= {})[currency] = usdPerUnit;
      ops.push({
        updateOne: {
          filter: { currency, monthKey },
          update: { $set: { currency, monthKey, usdPerUnit, rateDate } },
          upsert: true,
        },
      });
    }
  }
  if (ops.length > 0) {
    try {
      await CurrencyUsdMonthlyRate.bulkWrite(ops, { ordered: false });
    } catch (e) {
      console.error("[monthly-fx-rates] saving month-end rates failed", e);
    }
  }
  return out;
}

const AVERAGE_MONTHS = 120;
/** Fewer months than this is a failed or partial download, not a ten-year average. */
const MIN_AVERAGE_MONTHS = 100;

/** Currency → mean USD per one unit over the month-end rates of the last 120 completed months. */
export async function getTenYearAverageUsdRates(currencyCodes: string[]): Promise<Record<string, number>> {
  const now = new Date();
  const months = Array.from({ length: AVERAGE_MONTHS }, (_, i) =>
    formatMonthKey(new Date(now.getFullYear(), now.getMonth() - 1 - i, 1)),
  );
  const byMonth = await getMonthlyUsdRates(currencyCodes, months);
  const sums = new Map<string, { sum: number; count: number }>();
  for (const rates of Object.values(byMonth)) {
    for (const [currency, rate] of Object.entries(rates)) {
      const agg = sums.get(currency) ?? { sum: 0, count: 0 };
      sums.set(currency, { sum: agg.sum + rate, count: agg.count + 1 });
    }
  }
  return Object.fromEntries(
    [...sums]
      .filter(([, { count }]) => count >= MIN_AVERAGE_MONTHS)
      .map(([currency, { sum, count }]) => [currency, sum / count]),
  );
}
