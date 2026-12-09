/**
 * Saved home-page searches ("bookmarks"). A bookmark stores the home page's query string
 * (e.g. `symbol=QTUM&symbol=WQTM&excludeEtfs=0`) so reopening it is just navigating to `/?<query>`.
 */

/** The home page's search/filter parameters (see HomeSearchParams in app/page.tsx). `page` is
 *  deliberately not one: a bookmark always reopens on the first page. */
const BOOKMARKABLE_KEYS = [
  "symbol",
  "industry",
  "sector",
  "country",
  "aiRating",
  "excludeEtfs",
  "bottoming",
  "toppingChop",
  "momentum",
  "earlyMomentum",
  "fallingKnife",
  "minPrice",
  "minScore",
] as const;

const MAX_PARAMS = 60;
const MAX_VALUE_LENGTH = 120;

export const BOOKMARK_NAME_MAX = 80;
export const BOOKMARK_DESCRIPTION_MAX = 300;
export const MAX_BOOKMARKS_PER_USER = 100;

/** The bookmarkable part of a query string, in a stable order (`page` and unknown keys dropped);
 *  "" when nothing is left (i.e. the plain home page, which isn't worth bookmarking). Accepts
 *  a leading "?" and a full URL's search part. */
export function normalizeSearchQuery(raw: string): string {
  const input = raw.startsWith("?") ? raw.slice(1) : raw;
  const params = new URLSearchParams(input);
  const out = new URLSearchParams();
  let count = 0;
  for (const key of BOOKMARKABLE_KEYS) {
    for (const value of params.getAll(key)) {
      const v = value.trim();
      if (!v || v.length > MAX_VALUE_LENGTH) continue;
      if (++count > MAX_PARAMS) return out.toString();
      out.append(key, v);
    }
  }
  return out.toString();
}

/** A short human summary of what a bookmarked query selects, e.g.
 *  "QTUM, WQTM, CIBR +1 more" or "Consumer Defensive · Min score 70%". */
export function summarizeSearchQuery(query: string): string {
  const params = new URLSearchParams(query);
  const list = (values: string[], max: number) =>
    values.length > max ? `${values.slice(0, max).join(", ")} +${values.length - max} more` : values.join(", ");
  const parts: string[] = [];
  const symbols = params.getAll("symbol");
  if (symbols.length > 0) parts.push(list(symbols, 5));
  for (const key of ["sector", "industry", "country", "aiRating"]) {
    const values = params.getAll(key);
    if (values.length > 0) parts.push(list(values, 2));
  }
  const flags: [string, string][] = [
    ["bottoming", "Bottom"],
    ["toppingChop", "Topping"],
    ["momentum", "Momentum"],
    ["earlyMomentum", "Early Momentum"],
    ["fallingKnife", "Falling Knife"],
  ];
  const signals = flags.filter(([k]) => params.has(k)).map(([, label]) => label);
  if (signals.length > 0) parts.push(`${list(signals, 3)} signal`);
  if (params.has("minScore")) parts.push(`Min score ${params.get("minScore")}%`);
  if (params.has("minPrice")) parts.push(`Min price $${params.get("minPrice")}`);
  if (params.get("excludeEtfs") === "0") parts.push("ETFs included");
  return parts.join(" · ");
}

export type SearchBookmarkDto = {
  id: string;
  name: string;
  description: string;
  query: string;
  createdAt: string;
};

/** The symbols in a query string, upper-cased, in order. */
export function symbolsOfQuery(query: string): string[] {
  return new URLSearchParams(query)
    .getAll("symbol")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}
