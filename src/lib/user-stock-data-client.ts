/**
 * Browser-side loader for a symbol's saved data (status, notes, targets, labels).
 *
 * Each stock card has several components that need this (the status/targets/labels
 * block and the notes panel), and a results page has up to 25 cards, so reading it
 * per component per symbol made ~50 identical-endpoint requests per page. Callers
 * here just ask for a symbol; requests made within a short window are merged into
 * ONE batched call (`/api/user-stock-data?symbols=A,B,C`), and the same symbol asked
 * for twice shares a single result. Nothing is cached after the response — every
 * mount still gets fresh data, exactly as before.
 */

export type UserStockData = {
  status?: string;
  comments?: unknown[];
  buyTarget?: number | null;
  sellTarget?: number | null;
  purchasePrice?: number | null;
  label?: string;
  labels?: string[];
};

type Waiter = {
  resolve: (data: UserStockData | null) => void;
};

/** Requests arriving within this window (ms) go out together. */
const BATCH_WINDOW_MS = 15;
/** Keep in step with the API's MAX_BATCH_SYMBOLS. */
const MAX_BATCH_SYMBOLS = 100;

const queue = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function loadBatch(symbols: string[], waiters: Map<string, Waiter[]>) {
  const settle = (symbol: string, data: UserStockData | null) => {
    for (const w of waiters.get(symbol) ?? []) w.resolve(data);
  };
  try {
    // A single symbol keeps using the original endpoint shape.
    const url =
      symbols.length === 1
        ? `/api/user-stock-data?symbol=${encodeURIComponent(symbols[0])}`
        : `/api/user-stock-data?symbols=${encodeURIComponent(symbols.join(","))}`;
    const res = await fetch(url);
    if (!res.ok) {
      symbols.forEach((s) => settle(s, null));
      return;
    }
    const json = await res.json();
    if (symbols.length === 1) {
      settle(symbols[0], json as UserStockData);
      return;
    }
    const data = (json?.data ?? {}) as Record<string, UserStockData>;
    symbols.forEach((s) => settle(s, data[s] ?? null));
  } catch {
    symbols.forEach((s) => settle(s, null));
  }
}

function flush() {
  timer = null;
  const pending = new Map(queue);
  queue.clear();
  const symbols = Array.from(pending.keys());
  for (let i = 0; i < symbols.length; i += MAX_BATCH_SYMBOLS) {
    void loadBatch(symbols.slice(i, i + MAX_BATCH_SYMBOLS), pending);
  }
}

/** Resolves to the user's saved data for `symbol`, or `null` if the request
 * failed (callers fall back to empty defaults, as they did for a non-OK response). */
export function fetchUserStockData(symbol: string): Promise<UserStockData | null> {
  const key = symbol.trim().toUpperCase();
  return new Promise((resolve) => {
    const waiters = queue.get(key);
    if (waiters) waiters.push({ resolve });
    else queue.set(key, [{ resolve }]);
    if (timer === null) timer = setTimeout(flush, BATCH_WINDOW_MS);
  });
}
