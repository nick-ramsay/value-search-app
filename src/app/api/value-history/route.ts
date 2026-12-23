import { cleanSignalPeriods, type StoredSignalPeriods } from "@/lib/signal-ranges";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";

import clientPromise from "@/lib/mongodb";
import type { StoredSupportLevels } from "@/lib/chart-ranges";

type RawDoc = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _id?: any;
  symbol?: unknown;
  aiRating?: unknown;
  aiRatingScore?: unknown;
  valueSearchScore?: {
    calculatedScorePercentage?: unknown;
    calculatedScore?: unknown;
    score?: unknown;
    percentage?: unknown;
  };
  valueScore?: unknown;
  valueScorePercentage?: unknown;
  calculatedScorePercentage?: unknown;
  score?: unknown;
  timestamp?: unknown;
  date?: unknown;
  createdAt?: unknown;
};

type HistoryPoint = {
  date: string;
  value: number;
  label?: string;
  /** Shares traded that day — price history only (drives the chart's volume bars). */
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
  /** price_trend asOfDate (YYYY-MM-DD) the signal first fired. */
  startDate: string | null;
  /** asOfDate it stopped firing; null while still active. */
  endDate: string | null;
  priorMovePct: number | null;
  priceAtStart: number | null;
  priceAtEnd: number | null;
};

type HistoryResponse = {
  scoreHistory: HistoryPoint[];
  ratingHistory: HistoryPoint[];
  /** Daily close price from stock-price-history (fetch_price_history.py), oldest first. */
  priceHistory: HistoryPoint[];
  /** Bottoming/toppingChop/momentum/fallingKnife signal (price_trend.py), for annotating the price chart. */
  priceTrend: PriceTrendSummary;
  /** Every episode of every signal for this symbol (price_signal_history.py), newest first. */
  signalHistory: SignalHistoryEntry[];
  /** Stored support levels and 200-day average (support_levels.py), or null when not computed yet. */
  supportLevels: StoredSupportLevels | null;
  signalPeriods: StoredSignalPeriods | null;
};

type PriceHistoryDoc = {
  prices?: { date?: unknown; close?: unknown; volume?: unknown }[];
  supportLevels?: unknown;
  signalPeriods?: unknown;
};

/** Keeps only well-formed numbers from the stored `supportLevels` field; null if nothing usable. */
function cleanSupportLevels(raw: unknown): StoredSupportLevels | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { asOf?: unknown; windows?: Record<string, unknown>; sma200?: unknown; sma200DistancePct?: unknown };
  const windows: StoredSupportLevels["windows"] = {};
  for (const key of ["1Y", "5Y"] as const) {
    const list = r.windows?.[key];
    if (!Array.isArray(list)) continue;
    windows[key] = list
      .map((l) => ({ price: toNumber((l as { price?: unknown }).price), touches: toNumber((l as { touches?: unknown }).touches) }))
      .filter((l): l is { price: number; touches: number } => l.price !== null && l.touches !== null);
  }
  if (!windows["1Y"] && !windows["5Y"]) return null;
  return {
    asOf: typeof r.asOf === "string" ? r.asOf : undefined,
    windows,
    sma200: toNumber(r.sma200) ?? undefined,
    sma200DistancePct: toNumber(r.sma200DistancePct) ?? undefined,
  };
}

type AssessmentPriceTrendDoc = {
  priceTrend?: {
    bottoming?: { isBottoming?: unknown; priorMovePct?: unknown };
    toppingChop?: { isToppingChop?: unknown; priorMovePct?: unknown };
    momentum?: { isMomentum?: unknown; priorMovePct?: unknown };
    earlyMomentum?: { isEarlyMomentum?: unknown; priorMovePct?: unknown };
    fallingKnife?: { isFallingKnife?: unknown; priorMovePct?: unknown };
  };
};

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normaliseDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  // Handle MongoDB ISODate serialized as object with $date, if present
  if (
    typeof value === "object" &&
    value !== null &&
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    typeof (value as any).$date === "string"
  ) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parsed = new Date((value as any).$date);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  // Fallback: ObjectId from MongoDB – use its embedded timestamp
  if (value instanceof ObjectId) {
    const ts = value.getTimestamp();
    if (!Number.isNaN(ts.getTime())) {
      return ts.toISOString();
    }
  }

  return null;
}

function getFirstValidDate(doc: RawDoc): string | null {
  return (
    normaliseDate(doc.timestamp) ??
    normaliseDate(doc.date) ??
    normaliseDate(doc.createdAt) ??
    normaliseDate(doc._id) ??
    null
  );
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

function getScoreFromDoc(doc: RawDoc): number | null {
  // Prefer nested valueSearchScore fields if present
  if (doc.valueSearchScore) {
    const vs = doc.valueSearchScore;
    const fromCalcPct = toNumber(vs.calculatedScorePercentage);
    if (fromCalcPct != null) return fromCalcPct;

    const fromCalc = toNumber(vs.calculatedScore);
    if (fromCalc != null) return fromCalc;

    const fromScore = toNumber(vs.score);
    if (fromScore != null) return fromScore;

    const fromPct = toNumber(vs.percentage);
    if (fromPct != null) return fromPct;
  }

  // Fallback to common top-level fields used for value scores
  const rootCandidates: unknown[] = [
    doc.calculatedScorePercentage,
    doc.valueScorePercentage,
    doc.valueScore,
    doc.score,
  ];

  for (const candidate of rootCandidates) {
    const num = toNumber(candidate);
    if (num != null) return num;
  }

  return null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.trim();

  if (!symbol) {
    return NextResponse.json(
      { error: "Missing required parameter 'symbol'." },
      { status: 400 },
    );
  }

  const dbName = process.env.MONGODB_DB;
  const scoreHistoryCollection =
    process.env.MONGODB_SCORE_HISTORY_COLLECTION ?? "stock-score-history";
  const ratingHistoryCollection =
    process.env.MONGODB_AI_ASSESSMENTS_HISTORY_COLLECTION ??
    "stock-ai-assessment-history";
  const priceHistoryCollection =
    process.env.MONGODB_PRICE_HISTORY_COLLECTION ?? "stock-price-history";
  const aiAssessmentsCollection =
    process.env.MONGODB_AI_ASSESSMENTS_COLLECTION ?? "stock-ai-assessments";
  const signalHistoryCollection =
    process.env.MONGODB_PRICE_SIGNAL_HISTORY_COLLECTION ?? "stock-price-signal-history";

  if (!dbName) {
    return NextResponse.json(
      { error: "Missing database configuration." },
      { status: 500 },
    );
  }

  const client = await clientPromise;
  const db = client.db(dbName);

  // Build a symbol matcher that is resilient to case and minor format differences
  const symbolRegex = new RegExp(`^${escapeRegExp(symbol)}$`, "i");
  const legacySymbolFilter = {
    $or: [
      // Common "symbol" casings
      { symbol },
      { symbol: symbol.toUpperCase() },
      { symbol: symbol.toLowerCase() },
      { symbol: symbolRegex },
      // Sometimes stored as "ticker"
      { ticker: symbol },
      { ticker: symbol.toUpperCase() },
      { ticker: symbol.toLowerCase() },
      { ticker: symbolRegex },
      // Occasionally capitalised field name
      { Symbol: symbol },
      { Symbol: symbol.toUpperCase() },
      { Symbol: symbol.toLowerCase() },
      { Symbol: symbolRegex },
    ],
  };

  // Symbols are stored uppercase everywhere (verified across every history
  // collection), so the fast path is a plain indexable equality match. The
  // original, much broader matcher above (12 OR-branches incl. unindexed
  // `ticker`/`Symbol` fields and regexes) forced a full collection scan on the
  // two ~230k-doc history collections, so it is kept only as a fallback for
  // the (never observed) case where the exact match finds nothing.
  const exactSymbolFilter = { symbol: symbol.toUpperCase() };

  // The five lookups are independent — run them together instead of one after
  // another (this route took ~780ms when they were awaited sequentially).
  const fetchAll = (filter: Record<string, unknown>) =>
    Promise.all([
      db
        .collection(scoreHistoryCollection)
        .find(filter)
        .sort({ timestamp: 1, date: 1, createdAt: 1 })
        .limit(365)
        .toArray() as Promise<RawDoc[]>,
      db
        .collection(ratingHistoryCollection)
        .find(filter)
        .sort({ timestamp: 1, date: 1, createdAt: 1 })
        .limit(365)
        .toArray() as Promise<RawDoc[]>,
      // A single doc per symbol holding a `prices` array (see
      // fetch_price_history.py), unlike the one-doc-per-snapshot shape of
      // score/rating history.
      db.collection(priceHistoryCollection).findOne(filter) as Promise<PriceHistoryDoc | null>,
      // Bottoming/toppingChop/momentum/earlyMomentum/fallingKnife signal
      // (price_trend.py), computed and stored on the assessment doc — read
      // here only to annotate the price chart, not recomputed.
      db
        .collection(aiAssessmentsCollection)
        .findOne(filter, { projection: { priceTrend: 1 } }) as Promise<AssessmentPriceTrendDoc | null>,
      // Signal episodes (price_signal_history.py): one doc per time a signal
      // fired, open (active) until it stops firing.
      db
        .collection(signalHistoryCollection)
        .find(filter)
        .sort({ startDate: -1 })
        .limit(200)
        .toArray() as Promise<Record<string, unknown>[]>,
    ]);

  let [rawScoreDocs, rawRatingDocs, priceHistoryDoc, assessmentDoc, rawSignalDocs] =
    await fetchAll(exactSymbolFilter);
  if (
    rawScoreDocs.length === 0 &&
    rawRatingDocs.length === 0 &&
    !priceHistoryDoc &&
    !assessmentDoc
  ) {
    [rawScoreDocs, rawRatingDocs, priceHistoryDoc, assessmentDoc, rawSignalDocs] =
      await fetchAll(legacySymbolFilter);
  }

  // Score history
  const scoreHistory: HistoryPoint[] = rawScoreDocs
    .map((doc) => {
      const date = getFirstValidDate(doc);
      const scoreValue = getScoreFromDoc(doc);

      if (!date || scoreValue == null) return null;

      // If value looks like a ratio (0–1), convert to percentage
      const normalisedValue =
        scoreValue <= 1 && scoreValue >= 0 ? scoreValue * 100 : scoreValue;

      return {
        date,
        value: normalisedValue,
      } satisfies HistoryPoint;
    })
    .filter((point): point is HistoryPoint => point !== null)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  const ratingHistory: HistoryPoint[] = rawRatingDocs
    .map((doc) => {
      const date = getFirstValidDate(doc);
      const value = toNumber(doc.aiRatingScore);
      const label =
        typeof doc.aiRating === "string" && doc.aiRating.trim().length > 0
          ? doc.aiRating
          : undefined;

      if (!date || value == null) return null;

      return {
        date,
        value,
        label,
      } satisfies HistoryPoint;
    })
    .filter((point) => point !== null)
    .sort(
      (a, b) => Date.parse(a!.date) - Date.parse(b!.date),
    ) as HistoryPoint[];

  const priceHistory: HistoryPoint[] = (priceHistoryDoc?.prices ?? [])
    .map((p) => {
      const date = typeof p.date === "string" ? p.date : normaliseDate(p.date);
      const value = toNumber(p.close);
      if (!date || value == null) return null;
      const point: HistoryPoint = { date, value, volume: toNumber(p.volume) };
      return point;
    })
    .filter((point): point is HistoryPoint => point !== null)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  const priceTrend: PriceTrendSummary = assessmentDoc?.priceTrend
    ? {
        bottoming: {
          fired: assessmentDoc.priceTrend.bottoming?.isBottoming === true,
          priorMovePct: toNumber(assessmentDoc.priceTrend.bottoming?.priorMovePct),
        },
        toppingChop: {
          fired: assessmentDoc.priceTrend.toppingChop?.isToppingChop === true,
          priorMovePct: toNumber(assessmentDoc.priceTrend.toppingChop?.priorMovePct),
        },
        momentum: {
          fired: assessmentDoc.priceTrend.momentum?.isMomentum === true,
          priorMovePct: toNumber(assessmentDoc.priceTrend.momentum?.priorMovePct),
        },
        earlyMomentum: {
          fired: assessmentDoc.priceTrend.earlyMomentum?.isEarlyMomentum === true,
          priorMovePct: toNumber(assessmentDoc.priceTrend.earlyMomentum?.priorMovePct),
        },
        fallingKnife: {
          fired: assessmentDoc.priceTrend.fallingKnife?.isFallingKnife === true,
          priorMovePct: toNumber(assessmentDoc.priceTrend.fallingKnife?.priorMovePct),
        },
      }
    : null;

  const signalHistory: SignalHistoryEntry[] = rawSignalDocs
    .filter((doc) => typeof doc.signal === "string")
    .map((doc) => ({
      signal: doc.signal as string,
      active: doc.active === true,
      startDate: typeof doc.startDate === "string" ? doc.startDate : null,
      endDate: typeof doc.endDate === "string" ? doc.endDate : null,
      priorMovePct: toNumber(doc.priorMovePct),
      priceAtStart: toNumber(doc.priceAtStart),
      priceAtEnd: toNumber(doc.priceAtEnd),
    }));

  const response: HistoryResponse = {
    scoreHistory,
    ratingHistory,
    priceHistory,
    priceTrend,
    signalHistory,
    supportLevels: cleanSupportLevels(priceHistoryDoc?.supportLevels),
    signalPeriods: cleanSignalPeriods(priceHistoryDoc?.signalPeriods),
  };

  return NextResponse.json(response, { status: 200 });
}

