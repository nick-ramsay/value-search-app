"use client";

import { createContext, useContext } from "react";

/**
 * Currency the Monthly Balances totals and charts are shown in (ISO code). Amounts passed to the
 * charts are already converted; this only controls labels and number formatting.
 */
export const DisplayCurrencyContext = createContext<string>("USD");

export function useDisplayCurrency(): string {
  return useContext(DisplayCurrencyContext);
}

/** Compact axis label such as "$352.9k" / "A$1.2M" in the given currency. */
export function formatAxisMoney(currency: string, n: number): string {
  try {
    return new Intl.NumberFormat(undefined, {
      notation: "compact",
      compactDisplay: "short",
      style: "currency",
      currency,
      // "symbol", not "narrowSymbol": keeps USD and AUD distinguishable in every locale
      // (en-US shows $ / A$, en-AU shows US$ / $), matching the headline figures.
      currencyDisplay: "symbol",
      maximumFractionDigits: 1,
    }).format(n);
  } catch {
    return `${n.toFixed(0)} ${currency}`;
  }
}
