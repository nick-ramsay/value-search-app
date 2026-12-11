import clientPromise from "@/lib/mongodb";

export type ValueSearchScoreDisplay = {
  calculatedScorePercentage: number;
  totalPossiblePoints: number;
  totalCalculatedPoints?: number;
  [key: string]: unknown;
};

/** Metrics read from MongoDB assessment documents (when present). */
export type ValueRecordMetrics = {
  /** Current stock price */
  price?: number;
  /** When the current stock price/quote was last updated (ISO string). */
  priceLastUpdated?: string;
  /** Price change since the previous close, in percent (stock-quotes quote.changePercentage). */
  priceChangePercent?: number;
  /** P/E ratio */
  peRatio?: number;
  /** Forward P/E ratio */
  forwardPeRatio?: number;
  /** Profit margin (e.g. 0.15 = 15%) */
  profitMargin?: number;
  /** Debt to equity ratio */
  debtToEquity?: number;
  /** Price to book ratio */
  priceToBook?: number;
  /** Price to sales ratio */
  priceToSales?: number;
  /** 50-day moving average */
  movingAverage50Day?: number;
  /** 200-day moving average */
  movingAverage200Day?: number;
  /** Return on equity (e.g. 0.20 = 20%) */
  returnOnEquity?: number;
  /** Relative strength index (0–100) */
  relativeStrengthIndex?: number;
  /** Analyst target price */
  analystTargetPrice?: number;
};

/**
 * Bottoming / topping-chop / momentum / early-momentum / falling-knife price-shape signals,
 * written by the pyworker's price_trend.py onto stock-ai-assessments as
 * `priceTrend`. Purely a display signal — never affects valueSearchScore.
 * See that module's docstring for how the score/gate/flags are computed.
 */
export type PriceTrendPattern = {
  score: number;
  gatePassed: boolean;
  flags: string[];
  priorMovePct?: number | null;
  rsi?: number | null;
};

export type PriceTrendDisplay = {
  hasSufficientHistory: boolean;
  dataPoints?: number;
  asOfDate?: string | null;
  bottoming: PriceTrendPattern & { isBottoming: boolean };
  toppingChop: PriceTrendPattern & { isToppingChop: boolean };
  momentum: PriceTrendPattern & { isMomentum: boolean };
  earlyMomentum: PriceTrendPattern & { isEarlyMomentum: boolean };
  fallingKnife: PriceTrendPattern & { isFallingKnife: boolean };
};

/** One cleanly-separated section of an AI assessment (e.g. "Financial Health"). */
export type ValueRecordAssessmentSection = {
  key: string;
  label: string;
  text: string;
};

export type ValueRecord = {
  _id: string;
  symbol?: string;
  name?: string;
  aiRating?: string;
  /** The signed-in user's price targets for this symbol (Portfolio list only). */
  buyTarget?: number;
  sellTarget?: number;
  aiRatingScore?: number;
  /** When the AI assessment was last generated/updated (ISO string). */
  aiAssessmentLastUpdated?: string;
  /**
   * Legacy single-blob assessment text (all sections concatenated). Still
   * written by the worker alongside `assessmentSections` and used as the
   * display fallback for older documents that predate the split.
   */
  assessment?: string;
  /** Assessment broken into its distinct sections (e.g. Financial Health, Valuation & Sector Fit, Overall Assessment). Preferred display source when present. */
  assessmentSections?: ValueRecordAssessmentSection[];
  industry?: string;
  sector?: string;
  country?: string;
  valueSearchScore?: ValueSearchScoreDisplay;
  priceTrend?: PriceTrendDisplay;
  /**
   * AI-generated current news summary for this symbol, from
   * value-search-pyworker's news_summary.py (stock-news-summaries
   * collection, currentNewsSummary field) — a factual recap of recent news
   * (not a sentiment verdict), using prior weeks as context. Same text fed
   * into the AI assessment prompt as the RECENT NEWS SUMMARY section.
   * Undefined when no weekly news summary has been generated for this
   * symbol yet.
   */
  newsSummary?: string;
  newsSummaryUpdatedAt?: string;
  newsSummaryCheckedAt?: string;
} & ValueRecordMetrics;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Coerce a value to a number if possible (number or numeric string). */
function toNumber(v: unknown): number | undefined {
  if (typeof v === "number" && !Number.isNaN(v)) return v;
  if (typeof v === "string") {
    const n = parseFloat(v);
    if (!Number.isNaN(n)) return n;
  }
  return undefined;
}

/** Coerce a value to an ISO date-time string if possible. Accepts Date, ISO string, or epoch seconds/ms. */
function toDateString(v: unknown): string | undefined {
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    const ms = v > 1e12 ? v : v * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

/** Read a quote last-updated timestamp from either the assessment doc or nested quote/quotes objects. */
function readQuoteLastUpdatedFromAny(
  doc: Record<string, unknown>,
): string | undefined {
  const sources: Record<string, unknown>[] = [];
  const quote = doc.quote ?? (doc as { quotes?: unknown }).quotes;
  if (quote && typeof quote === "object") {
    sources.push(quote as Record<string, unknown>);
  }
  sources.push(doc);

  const candidateKeys = [
    "lastUpdated",
    "lastUpdate",
    "updatedAt",
    "updated_at",
    "priceUpdatedAt",
    "price_updated_at",
    "timestamp",
  ];

  for (const src of sources) {
    for (const key of candidateKeys) {
      if (key in src) {
        const iso = toDateString(src[key]);
        if (iso) return iso;
      }
    }
  }

  return undefined;
}

/** Read an AI assessment last-updated timestamp from the assessment document itself. */
function readAssessmentLastUpdatedFromAny(
  doc: Record<string, unknown>,
): string | undefined {
  // Prefer the explicit lastUpdatedAssessment field on the stock-ai-assessments document
  const direct = toDateString(
    (doc as { lastUpdatedAssessment?: unknown }).lastUpdatedAssessment,
  );
  if (direct) return direct;

  const sources: Record<string, unknown>[] = [doc];

  const candidateKeys = [
    // Legacy / alternate field names kept as fallbacks
    "assessmentUpdatedAt",
    "assessmentLastUpdated",
    "aiUpdatedAt",
    "aiLastUpdated",
    "aiGeneratedAt",
    "generatedAt",
    "updatedAt",
    "updated_at",
  ];

  for (const src of sources) {
    for (const key of candidateKeys) {
      if (key in src) {
        const iso = toDateString(src[key]);
        if (iso) return iso;
      }
    }
  }

  return undefined;
}

/**
 * Parse the `assessmentSections` field written by the worker into typed
 * sections. Returns undefined for anything that isn't a non-empty array of
 * well-formed entries, so malformed/legacy documents fall back cleanly to
 * the single `assessment` blob.
 */
function readAssessmentSections(v: unknown): ValueRecordAssessmentSection[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const sections: ValueRecordAssessmentSection[] = [];
  for (const entry of v) {
    if (typeof entry !== "object" || entry === null) continue;
    const { key, label, text } = entry as Record<string, unknown>;
    if (typeof key === "string" && typeof label === "string" && typeof text === "string" && text.trim()) {
      sections.push({ key, label, text });
    }
  }
  return sections.length > 0 ? sections : undefined;
}

/**
 * Read `priceTrend` off a raw doc. Deliberately conservative: only trusts a
 * pattern's fired boolean when the shape looks well-formed, so a malformed or
 * partial document degrades to "no signal" rather than a false badge.
 */
function readPriceTrend(v: unknown): PriceTrendDisplay | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const obj = v as Record<string, unknown>;
  if (obj.hasSufficientHistory !== true) return undefined;

  const readBasePattern = (raw: unknown): PriceTrendPattern | undefined => {
    if (typeof raw !== "object" || raw === null) return undefined;
    const p = raw as Record<string, unknown>;
    return {
      score: toNumber(p.score) ?? 0,
      gatePassed: p.gatePassed === true,
      flags: Array.isArray(p.flags) ? p.flags.filter((f): f is string => typeof f === "string") : [],
      priorMovePct: toNumber(p.priorMovePct) ?? null,
      rsi: toNumber(p.rsi) ?? null,
    };
  };

  const bottomingBase = readBasePattern(obj.bottoming);
  const toppingChopBase = readBasePattern(obj.toppingChop);
  if (!bottomingBase || !toppingChopBase) return undefined;

  const bottomingRaw = obj.bottoming as Record<string, unknown>;
  const toppingChopRaw = obj.toppingChop as Record<string, unknown>;

  // momentum/earlyMomentum/fallingKnife are newer than bottoming/toppingChop — docs the
  // worker hasn't reprocessed since they shipped won't have them yet. Fall
  // back to an unfired pattern rather than dropping the whole
  // (already-working) priceTrend read.
  const momentumBase = readBasePattern(obj.momentum) ?? {
    score: 0, gatePassed: false, flags: [], priorMovePct: null, rsi: null,
  };
  const momentumRaw = (obj.momentum as Record<string, unknown> | undefined) ?? {};

  const earlyMomentumBase = readBasePattern(obj.earlyMomentum) ?? {
    score: 0, gatePassed: false, flags: [], priorMovePct: null, rsi: null,
  };
  const earlyMomentumRaw = (obj.earlyMomentum as Record<string, unknown> | undefined) ?? {};

  const fallingKnifeBase = readBasePattern(obj.fallingKnife) ?? {
    score: 0, gatePassed: false, flags: [], priorMovePct: null, rsi: null,
  };
  const fallingKnifeRaw = (obj.fallingKnife as Record<string, unknown> | undefined) ?? {};

  return {
    hasSufficientHistory: true,
    dataPoints: typeof obj.dataPoints === "number" ? obj.dataPoints : undefined,
    asOfDate: typeof obj.asOfDate === "string" ? obj.asOfDate : null,
    bottoming: { ...bottomingBase, isBottoming: bottomingRaw.isBottoming === true },
    toppingChop: { ...toppingChopBase, isToppingChop: toppingChopRaw.isToppingChop === true },
    momentum: { ...momentumBase, isMomentum: momentumRaw.isMomentum === true },
    earlyMomentum: { ...earlyMomentumBase, isEarlyMomentum: earlyMomentumRaw.isEarlyMomentum === true },
    fallingKnife: { ...fallingKnifeBase, isFallingKnife: fallingKnifeRaw.isFallingKnife === true },
  };
}

/** Read a number from doc, valueSearchScore, or nested doc.metrics / doc.quote using the first matching key. */
function readNumber(
  doc: Record<string, unknown>,
  ...keys: string[]
): number | undefined {
  const valueSearchScore = doc.valueSearchScore as Record<string, unknown> | undefined;
  const metrics = doc.metrics as Record<string, unknown> | undefined;
  const quote = doc.quote as Record<string, unknown> | undefined;
  const sources = [doc, valueSearchScore, metrics, quote].filter(
    (s): s is Record<string, unknown> => typeof s === "object" && s !== null
  );
  for (const key of keys) {
    for (const src of sources) {
      const v = src[key];
      const n = toNumber(v);
      if (n !== undefined) return n;
    }
  }
  return undefined;
}

export type DocInput = {
  _id?: unknown;
  symbol?: unknown;
  name?: unknown;
  aiRating?: unknown;
  aiRatingScore?: unknown;
  assessment?: unknown;
  assessmentSections?: unknown;
  industry?: unknown;
  sector?: unknown;
  country?: unknown;
  valueSearchScore?: unknown;
  priceTrend?: unknown;
  [key: string]: unknown;
};

/** Map a raw assessment document to ValueRecord (shared for API and getValueBySymbol). */
export function docToValueRecord(doc: DocInput): ValueRecord {
  const valueSearchScore = doc.valueSearchScore as
    | ValueSearchScoreDisplay
    | undefined;
  let normalized: ValueSearchScoreDisplay | undefined;
  if (valueSearchScore) {
    const totalPossiblePoints = Number(valueSearchScore.totalPossiblePoints);
    const calculatedScorePercentage = Number(
      valueSearchScore.calculatedScorePercentage
    );
    if (
      totalPossiblePoints > 0 &&
      !Number.isNaN(calculatedScorePercentage)
    ) {
      normalized = {
        ...valueSearchScore,
        calculatedScorePercentage,
        totalPossiblePoints,
      };
    }
  }
  const d = doc as Record<string, unknown>;
  return {
    _id: doc._id != null ? String(doc._id) : "",
    symbol: typeof doc.symbol === "string" ? doc.symbol : undefined,
    aiRating: typeof doc.aiRating === "string" ? doc.aiRating : undefined,
    aiRatingScore:
      typeof doc.aiRatingScore === "number" ? doc.aiRatingScore : undefined,
    assessment:
      typeof doc.assessment === "string" ? doc.assessment : undefined,
    assessmentSections: readAssessmentSections(doc.assessmentSections),
    name: typeof doc.name === "string" ? doc.name : undefined,
    industry: typeof doc.industry === "string" ? doc.industry : undefined,
    sector: typeof doc.sector === "string" ? doc.sector : undefined,
    country: typeof doc.country === "string" ? doc.country : undefined,
    valueSearchScore: normalized,
    priceTrend: readPriceTrend(doc.priceTrend),
    aiAssessmentLastUpdated: readAssessmentLastUpdatedFromAny(d),
    priceLastUpdated: readQuoteLastUpdatedFromAny(d),
    price: readNumber(d, "price", "currentPrice", "regularMarketPrice", "current_price", "close"),
    peRatio: readNumber(d, "peRatio", "pe", "trailingPE", "trailingPe", "peRatio", "pe_ratio"),
    forwardPeRatio: readNumber(d, "forwardPeRatio", "forwardPE", "forwardPe", "forwardPE", "fwdPe", "forward_pe"),
    profitMargin: readNumber(d, "profitMargin", "profitMarginPercent", "profitMargins", "profit_margin"),
    debtToEquity: readNumber(d, "debtToEquity", "debtToEquityRatio", "debt_to_equity", "totalDebtToEquity"),
    priceToBook: readNumber(d, "priceToBook", "priceToBookRatio", "pb", "price_to_book", "priceToBook"),
    priceToSales: readNumber(d, "priceToSales", "priceToSalesRatio", "ps", "price_to_sales", "priceToSales"),
    movingAverage50Day: readNumber(d, "movingAverage50Day", "ma50", "movingAverage50", "fiftyDayAverage", "fiftyDayMovingAverage", "ma_50", "sma50"),
    movingAverage200Day: readNumber(d, "movingAverage200Day", "ma200", "movingAverage200", "twoHundredDayAverage", "twoHundredDayMovingAverage", "ma_200", "sma200"),
    returnOnEquity: readNumber(d, "returnOnEquity", "roe", "return_on_equity"),
    relativeStrengthIndex: readNumber(d, "relativeStrengthIndex", "rsi", "relative_strength_index"),
    analystTargetPrice: readNumber(d, "analystTargetPrice", "targetPrice", "targetMeanPrice", "target_high_price", "target_low_price", "analyst_target"),
  };
}

function getStockQuotesCollectionName(): string {
  return process.env.MONGODB_STOCK_QUOTES_COLLECTION ?? "stock-quotes";
}

/** Read price from a stock-quotes document (quote.price or quotes.price). */
function readPriceFromQuoteDoc(doc: Record<string, unknown>): number | undefined {
  const quote = doc.quote ?? doc.quotes;
  if (quote == null || typeof quote !== "object") return undefined;
  const obj = quote as Record<string, unknown>;
  if (!("price" in obj)) return undefined;
  return toNumber(obj.price);
}

/** Read last-updated timestamp from a stock-quotes document, if present. */
function readLastUpdatedFromQuoteDoc(
  doc: Record<string, unknown>,
): string | undefined {
  // Prefer the explicit lastUpdatedQuote field on the stock_quote document
  const preferred = toDateString(
    (doc as { lastUpdatedQuote?: unknown }).lastUpdatedQuote,
  );
  if (preferred) return preferred;

  // Fallback to other common timestamp fields, including any nested quote/quotes objects
  return readQuoteLastUpdatedFromAny(doc);
}

/** Day change in percent from a stock-quotes document (quote.changePercentage). */
function readChangePercentFromQuoteDoc(doc: Record<string, unknown>): number | undefined {
  const quote = doc.quote ?? doc.quotes;
  if (quote == null || typeof quote !== "object") return undefined;
  const v = toNumber((quote as Record<string, unknown>).changePercentage);
  return v !== undefined && Number.isFinite(v) ? v : undefined;
}

/** Fetch prices from stock-quotes (quote.price) for many symbols. Returns map of uppercase symbol -> price. */
export type QuotePriceSnapshot = {
  price?: number;
  lastUpdated?: string;
  /** Percent change since the previous close. */
  changePercent?: number;
  industry?: string;
  sector?: string;
  country?: string;
};

/** Read a trimmed non-empty string field from a stock-quotes document. */
function readStringField(
  doc: Record<string, unknown>,
  key: string,
): string | undefined {
  const v = doc[key];
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

export async function getPricesBySymbols(
  symbols: string[]
): Promise<Record<string, QuotePriceSnapshot>> {
  const unique = [...new Set(symbols.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return {};

  const dbName = process.env.MONGODB_DB;
  if (!dbName) return {};

  const client = await clientPromise;
  const db = client.db(dbName);
  const coll = getStockQuotesCollectionName();

  // Was previously an 8-clauses-per-symbol $or (exact + case-insensitive
  // regex on symbol/ticker/Symbol) — measured at 236ms server-side / 374ms
  // wall for a 25-symbol page, a full collection scan of all ~38.7k docs,
  // since the case-insensitive regex clauses can't use the symbol index.
  // Verified directly against production data: every doc's `symbol` field
  // is already uppercase (0 of 38,735 aren't), and no doc has ever had a
  // `ticker` or `Symbol` field. A plain $in on uppercased symbols matches
  // identically today, uses the existing symbol index, and was measured at
  // low single-digit ms for the same query.
  const upperSymbols = unique.map((s) => s.toUpperCase());
  const docs = await db.collection(coll).find({ symbol: { $in: upperSymbols } }).toArray();

  const map: Record<string, QuotePriceSnapshot> = {};
  for (const doc of docs) {
    const d = doc as Record<string, unknown>;
    const sym = typeof d.symbol === "string" ? d.symbol : "";
    if (!sym) continue;
    const num = readPriceFromQuoteDoc(d);
    const industry = readStringField(d, "industry");
    const sector = readStringField(d, "sector");
    const country = readStringField(d, "country");
    // Include the entry whenever we have any usable data (price and/or context),
    // so industry/sector/country enrich the card even when a price is missing.
    if (num !== undefined || industry || sector || country) {
      const snapshot: QuotePriceSnapshot = {};
      if (num !== undefined) {
        snapshot.price = num;
        const lastUpdated = readLastUpdatedFromQuoteDoc(d);
        if (lastUpdated) snapshot.lastUpdated = lastUpdated;
        const changePercent = readChangePercentFromQuoteDoc(d);
        if (changePercent !== undefined) snapshot.changePercent = changePercent;
      }
      if (industry) snapshot.industry = industry;
      if (sector) snapshot.sector = sector;
      if (country) snapshot.country = country;
      map[sym.toUpperCase()] = snapshot;
    }
  }
  return map;
}

function getNewsSummariesCollectionName(): string {
  return process.env.MONGODB_NEWS_SUMMARIES_COLLECTION ?? "stock-news-summaries";
}

export type NewsSummarySnapshot = {
  summary: string;
  updatedAt?: string;
  /** When the news feed was last checked (it can be newer than the summary when nothing new was found). */
  checkedAt?: string;
};

/**
 * Fetch currentNewsSummary (value-search-pyworker's news_summary.py,
 * stock-news-summaries collection) for many symbols — a factual recap of
 * recent news, not a sentiment verdict. Returns a map of uppercase symbol
 * -> snapshot, omitting any symbol with no summary generated yet — same
 * "include only when there's something to show" convention
 * getPricesBySymbols uses for industry/sector/country.
 */
export async function getNewsSummaryBySymbols(
  symbols: string[]
): Promise<Record<string, NewsSummarySnapshot>> {
  const unique = [...new Set(symbols.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return {};

  const dbName = process.env.MONGODB_DB;
  if (!dbName) return {};

  const client = await clientPromise;
  const db = client.db(dbName);
  const coll = getNewsSummariesCollectionName();

  const upperSymbols = unique.map((s) => s.toUpperCase());
  const docs = await db
    .collection(coll)
    .find(
      { symbol: { $in: upperSymbols } },
      { projection: { symbol: 1, currentNewsSummary: 1, currentNewsSummaryUpdatedAt: 1, newsLastCheckedAt: 1 } }
    )
    .toArray();

  const map: Record<string, NewsSummarySnapshot> = {};
  for (const doc of docs) {
    const d = doc as Record<string, unknown>;
    const sym = typeof d.symbol === "string" ? d.symbol : "";
    if (!sym) continue;
    const summary = readStringField(d, "currentNewsSummary");
    if (!summary) continue;
    const updatedAt = toDateString(d.currentNewsSummaryUpdatedAt);
    const checkedAt = toDateString(d.newsLastCheckedAt);
    map[sym.toUpperCase()] = {
      summary,
      ...(updatedAt ? { updatedAt } : {}),
      ...(checkedAt ? { checkedAt } : {}),
    };
  }
  return map;
}

/**
 * Fetch a single stock/assessment by symbol (case-insensitive). Returns null if not found.
 * Price is loaded from the stock-quotes collection (quote.price).
 */
export async function getValueBySymbol(
  symbol: string
): Promise<ValueRecord | null> {
  const trimmed = symbol.trim();
  if (!trimmed) return null;

  const dbName = process.env.MONGODB_DB;
  const aiAssessmentsCollection = process.env.MONGODB_AI_ASSESSMENTS_COLLECTION;

  if (!dbName || !aiAssessmentsCollection) {
    throw new Error(
      "MONGODB_DB and MONGODB_AI_ASSESSMENTS_COLLECTION must be set."
    );
  }

  const client = await clientPromise;
  const db = client.db(dbName);

  const doc = await db
    .collection(aiAssessmentsCollection)
    .findOne({
      symbol: {
        $regex: `^${escapeRegExp(trimmed)}$`,
        $options: "i",
      },
    });

  if (!doc) return null;

  const record = docToValueRecord(doc);

  // Price, industry/sector/country all live in stock-quotes, not the
  // assessment doc — enrich the same way the search results list does,
  // preferring the assessment's own value when present.
  const sym = trimmed.toUpperCase();
  const baseSym = sym.includes(".") ? sym.split(".")[0] : sym;
  const priceMap = await getPricesBySymbols([trimmed]);
  const snapshot = priceMap[sym] ?? priceMap[baseSym];
  if (snapshot) {
    if (snapshot.price !== undefined) {
      record.price = snapshot.price;
      if (snapshot.lastUpdated) record.priceLastUpdated = snapshot.lastUpdated;
      if (snapshot.changePercent !== undefined) record.priceChangePercent = snapshot.changePercent;
    }
    record.industry = record.industry ?? snapshot.industry;
    record.sector = record.sector ?? snapshot.sector;
    record.country = record.country ?? snapshot.country;
  }

  const summaryMap = await getNewsSummaryBySymbols([trimmed]);
  const summarySnapshot = summaryMap[sym] ?? summaryMap[baseSym];
  if (summarySnapshot) {
    record.newsSummary = summarySnapshot.summary;
    record.newsSummaryUpdatedAt = summarySnapshot.updatedAt;
    record.newsSummaryCheckedAt = summarySnapshot.checkedAt;
  }

  return record;
}
