/**
 * Overlap between the ETFs in a portfolio and the individual stocks held alongside them, using each fund's
 * stored top holdings (stock-quotes `holdings`: ticker, name, weight as a fraction). Pure functions, no I/O.
 *
 * Only the top 10 holdings of each fund are stored, so every overlap figure is a minimum: a stock can sit in
 * a fund below its top 10 and not show here.
 */

export type EtfHolding = { ticker: string; name?: string; weight: number };

export type OverlapInput = {
  /** Individual stocks (not ETFs) in the portfolio. */
  stocks: { symbol: string; name: string }[];
  /** ETFs in the portfolio with their stored top holdings. */
  etfs: { symbol: string; name: string; holdings: EtfHolding[] }[];
};

export type EtfOverlapResult = {
  /** One entry per ETF that holds at least one of the individual stocks, most overlap first. */
  etfs: {
    symbol: string;
    name: string;
    /** Share of the fund (percent) sitting in stocks the user also owns directly (top holdings only). */
    overlapPct: number;
    /** Share of the fund (percent) covered by the stored top holdings. */
    topHoldingsPct: number;
    overlaps: { symbol: string; name: string; weightPct: number }[];
  }[];
  /** ETFs in the portfolio with no overlap (symbols only). */
  etfsWithoutOverlap: string[];
  /** Stocks owned directly that also appear in at least one ETF, most ETFs first. */
  doubleExposure: { symbol: string; name: string; viaEtfs: { symbol: string; weightPct: number }[] }[];
  /** Pairs of the user's ETFs that share top holdings with each other, most shared weight first. */
  etfPairs: { a: string; b: string; sharedPct: number; shared: { ticker: string; name: string; aPct: number; bPct: number }[] }[];
  etfCount: number;
  stockCount: number;
};

/** "BRK-B" and "BRK.B" are the same share class. */
export function normalizeTicker(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/[-/]/g, ".");
}

const pct = (fraction: number) => Math.round(fraction * 1000) / 10; // 0.07429 -> 7.4

export function computeEtfOverlap({ stocks, etfs }: OverlapInput): EtfOverlapResult {
  const stockBySymbol = new Map(stocks.map((s) => [normalizeTicker(s.symbol), s]));
  const result: EtfOverlapResult = {
    etfs: [],
    etfsWithoutOverlap: [],
    doubleExposure: [],
    etfPairs: [],
    etfCount: etfs.length,
    stockCount: stocks.length,
  };
  const exposure = new Map<string, { symbol: string; name: string; viaEtfs: { symbol: string; weightPct: number }[] }>();

  for (const etf of etfs) {
    const overlaps: EtfOverlapResult["etfs"][number]["overlaps"] = [];
    let overlapWeight = 0;
    let topWeight = 0;
    for (const h of etf.holdings ?? []) {
      if (typeof h.weight !== "number" || !Number.isFinite(h.weight)) continue;
      topWeight += h.weight;
      const stock = stockBySymbol.get(normalizeTicker(h.ticker));
      if (!stock) continue;
      overlapWeight += h.weight;
      overlaps.push({ symbol: stock.symbol, name: stock.name, weightPct: pct(h.weight) });
      const e = exposure.get(stock.symbol) ?? { symbol: stock.symbol, name: stock.name, viaEtfs: [] };
      e.viaEtfs.push({ symbol: etf.symbol, weightPct: pct(h.weight) });
      exposure.set(stock.symbol, e);
    }
    if (overlaps.length === 0) {
      result.etfsWithoutOverlap.push(etf.symbol);
      continue;
    }
    overlaps.sort((a, b) => b.weightPct - a.weightPct);
    result.etfs.push({ symbol: etf.symbol, name: etf.name, overlapPct: pct(overlapWeight), topHoldingsPct: pct(topWeight), overlaps });
  }
  result.etfs.sort((a, b) => b.overlapPct - a.overlapPct);

  result.doubleExposure = [...exposure.values()]
    .map((e) => ({ ...e, viaEtfs: e.viaEtfs.sort((a, b) => b.weightPct - a.weightPct) }))
    .sort(
      (a, b) =>
        b.viaEtfs.length - a.viaEtfs.length ||
        b.viaEtfs.reduce((s, x) => s + x.weightPct, 0) - a.viaEtfs.reduce((s, x) => s + x.weightPct, 0),
    );

  // ETF against ETF: shared top holdings, whether or not the user also owns the stock directly.
  for (let i = 0; i < etfs.length; i++) {
    for (let j = i + 1; j < etfs.length; j++) {
      const bByTicker = new Map((etfs[j].holdings ?? []).map((h) => [normalizeTicker(h.ticker), h]));
      const shared: EtfOverlapResult["etfPairs"][number]["shared"] = [];
      let sharedWeight = 0;
      for (const h of etfs[i].holdings ?? []) {
        const other = bByTicker.get(normalizeTicker(h.ticker));
        if (!other) continue;
        sharedWeight += Math.min(h.weight, other.weight);
        shared.push({ ticker: h.ticker, name: h.name ?? h.ticker, aPct: pct(h.weight), bPct: pct(other.weight) });
      }
      if (shared.length > 0) result.etfPairs.push({ a: etfs[i].symbol, b: etfs[j].symbol, sharedPct: pct(sharedWeight), shared });
    }
  }
  result.etfPairs.sort((x, y) => y.sharedPct - x.sharedPct);
  return result;
}
