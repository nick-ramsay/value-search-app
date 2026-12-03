import { cache, Suspense } from "react";
import { unstable_cache } from "next/cache";

import clientPromise from "@/lib/mongodb";
import { docToValueRecord, getPricesBySymbols, getNewsSummaryBySymbols, type DocInput, type ValueRecord } from "@/lib/value-search";
import { pruneIndustriesForSectors } from "@/lib/sectorIndustryFilter";
import AppNavbar from "../app/components/AppNavbar";
import PaginationWithLoader from "../app/components/PaginationWithLoader";
import StockResultCard from "../app/components/StockResultCard";
import ScoreExplanationModal from "../app/components/ScoreExplanationModal";
import DisclosureModal from "../app/components/DisclosureModal";
import ResultsSummaryClient from "../app/components/ResultsSummaryClient";
import FiltersFormClient from "../app/components/FiltersFormClient";
import { HomeNavigationProvider } from "../app/components/HomeNavigationContext";
import SkeletonStockCard from "../app/components/SkeletonStockCard";

const PAGE_SIZE = 25;
const EXCLUDED_ETF_INDUSTRY = "Exchange Traded Fund";

type FilterOptions = {
  industries: string[];
  sectors: string[];
  countries: string[];
  /** sector -> industries belonging to it, from stock-sector-industries. */
  sectorIndustryMap: Record<string, string[]>;
};

function FiltersSection({
  filterOptions,
  symbols,
  selectedIndustries,
  selectedSectors,
  selectedCountries,
  selectedAiRatings,
  excludeEtfsEnabled,
  bottomingEnabled,
  toppingChopEnabled,
  momentumEnabled,
  earlyMomentumEnabled,
  fallingKnifeEnabled,
  minPrice,
  minScore,
}: {
  filterOptions: FilterOptions;
  symbols: string[];
  selectedIndustries: string[];
  selectedSectors: string[];
  selectedCountries: string[];
  selectedAiRatings: string[];
  excludeEtfsEnabled: boolean;
  bottomingEnabled: boolean;
  toppingChopEnabled: boolean;
  momentumEnabled: boolean;
  earlyMomentumEnabled: boolean;
  fallingKnifeEnabled: boolean;
  minPrice?: number;
  minScore?: number;
}) {
  const { industries, sectors, countries, sectorIndustryMap } = filterOptions;
  return (
    <section className="mt-3">
      <div className="accordion pb-3 filters-accordion-glass" id="filtersAccordion">
        <div className="accordion-item">
          <h2 className="accordion-header" id="filtersHeading">
            <button
              className="accordion-button collapsed ai-accordion-button fw-bold"
              type="button"
              data-bs-toggle="collapse"
              data-bs-target="#filtersCollapse"
              aria-expanded="false"
              aria-controls="filtersCollapse"
            >
              Filters
            </button>
          </h2>
          <div
            id="filtersCollapse"
            className="accordion-collapse collapse"
            aria-labelledby="filtersHeading"
            data-bs-parent="#filtersAccordion"
          >
            <div className="accordion-body">
              <FiltersFormClient
                industries={industries}
                sectors={sectors}
                countries={countries}
                sectorIndustryMap={sectorIndustryMap}
                selectedIndustries={selectedIndustries}
                selectedSectors={selectedSectors}
                selectedCountries={selectedCountries}
                selectedAiRatings={selectedAiRatings}
                excludeEtfsEnabled={excludeEtfsEnabled}
                bottomingEnabled={bottomingEnabled}
                toppingChopEnabled={toppingChopEnabled}
                momentumEnabled={momentumEnabled}
                earlyMomentumEnabled={earlyMomentumEnabled}
                fallingKnifeEnabled={fallingKnifeEnabled}
                minPrice={minPrice}
                minScore={minScore}
                symbols={symbols}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function FiltersLoadingFallback() {
  return (
    <section className="mt-3">
      <div className="accordion pb-3 filters-accordion-glass" id="filtersAccordion">
        <div className="accordion-item">
          <h2 className="accordion-header" id="filtersHeading">
            <button
              className="accordion-button collapsed ai-accordion-button fw-bold"
              type="button"
              data-bs-toggle="collapse"
              data-bs-target="#filtersCollapse"
              aria-expanded="false"
              aria-controls="filtersCollapse"
            >
              Filters
            </button>
          </h2>
          <div
            id="filtersCollapse"
            className="accordion-collapse collapse"
            aria-labelledby="filtersHeading"
            data-bs-parent="#filtersAccordion"
          >
            <div className="accordion-body" role="status" aria-label="Loading filters">
              <div className="row g-3">
                <div className="col-md-4">
                  <span className="skel d-block" style={{ width: "40%", height: "0.72rem", marginBottom: "0.4rem" }} />
                  <span className="skel d-block" style={{ width: "100%", height: "2.5rem" }} />
                </div>
                <div className="col-md-4">
                  <span className="skel d-block" style={{ width: "40%", height: "0.72rem", marginBottom: "0.4rem" }} />
                  <span className="skel d-block" style={{ width: "100%", height: "2.5rem" }} />
                </div>
                <div className="col-md-4">
                  <span className="skel d-block" style={{ width: "40%", height: "0.72rem", marginBottom: "0.4rem" }} />
                  <span className="skel d-block" style={{ width: "100%", height: "2.5rem" }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** searchParams shape shared by every function below that reads them. */
type HomeSearchParams = {
  page?: string;
  symbol?: string | string[];
  industry?: string | string[];
  sector?: string | string[];
  country?: string | string[];
  excludeEtfs?: string | string[];
  bottoming?: string | string[];
  toppingChop?: string | string[];
  momentum?: string | string[];
  earlyMomentum?: string | string[];
  fallingKnife?: string | string[];
  minPrice?: string | string[];
  aiRating?: string | string[];
  minScore?: string | string[];
};

async function FiltersAsyncWrapper({
  searchParams,
}: {
  searchParams?: Promise<HomeSearchParams>;
}) {
  const [resolvedSearchParams, filterOptions] = await Promise.all([
    searchParams,
    getFilterOptions(),
  ]);
  const symbols = getSelectedSymbols(resolvedSearchParams?.symbol);
  if (symbols.length > 0) {
    // Filter criteria are disregarded entirely once any individual stock is
    // selected (see buildValueFilterConditions) — hide the dropdown rather
    // than show controls that no longer affect the results.
    return null;
  }
  const selectedIndustries = getSelectedValues(resolvedSearchParams?.industry);
  const selectedSectors = getSelectedValues(resolvedSearchParams?.sector);
  const selectedCountries = getSelectedValues(resolvedSearchParams?.country);
  const excludeEtfsParam = getSearchParamValue(resolvedSearchParams?.excludeEtfs);
  const excludeEtfsEnabled = excludeEtfsParam !== "0";
  const bottomingEnabled = getSearchParamValue(resolvedSearchParams?.bottoming) === "1";
  const toppingChopEnabled = getSearchParamValue(resolvedSearchParams?.toppingChop) === "1";
  const momentumEnabled = getSearchParamValue(resolvedSearchParams?.momentum) === "1";
  const earlyMomentumEnabled = getSearchParamValue(resolvedSearchParams?.earlyMomentum) === "1";
  const fallingKnifeEnabled = getSearchParamValue(resolvedSearchParams?.fallingKnife) === "1";
  const minPrice = getMinPrice(resolvedSearchParams?.minPrice);
  const selectedAiRatings = getSelectedValues(resolvedSearchParams?.aiRating);
  const minScore = getMinScore(resolvedSearchParams?.minScore);
  return (
    <FiltersSection
      filterOptions={filterOptions}
      symbols={symbols}
      selectedIndustries={selectedIndustries}
      selectedSectors={selectedSectors}
      selectedCountries={selectedCountries}
      selectedAiRatings={selectedAiRatings}
      excludeEtfsEnabled={excludeEtfsEnabled}
      bottomingEnabled={bottomingEnabled}
      toppingChopEnabled={toppingChopEnabled}
      momentumEnabled={momentumEnabled}
      earlyMomentumEnabled={earlyMomentumEnabled}
      fallingKnifeEnabled={fallingKnifeEnabled}
      minPrice={minPrice}
      minScore={minScore}
    />
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getSearchParamValue(value?: string | string[]) {
  if (Array.isArray(value)) {
    return value[value.length - 1];
  }
  return value;
}

/** Parse the minPrice search param into a non-negative finite number, or undefined if absent/invalid. */
function getMinPrice(value?: string | string[]): number | undefined {
  const raw = getSearchParamValue(value);
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n;
}

/**
 * Parse the minScore search param into a 0-100 finite number, or undefined
 * if absent/invalid. Shown/stored as a 0-100 percentage for readability —
 * valueSearchScore.calculatedScorePercentage itself is a 0-1 fraction in the
 * DB (see buildValueFilterConditions, which divides by 100 before querying).
 */
function getMinScore(value?: string | string[]): number | undefined {
  const raw = getSearchParamValue(value);
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return undefined;
  return n;
}

/** Normalize a repeated search param into a deduped, trimmed list, preserving case. */
function getSelectedValues(value?: string | string[]): string[] {
  const raw = Array.isArray(value) ? value : value ? [value] : [];
  const seen = new Set<string>();
  const values: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) {
      seen.add(key);
      values.push(trimmed);
    }
  }
  return values;
}

/** Same as getSelectedValues, but uppercased — symbols are always compared/stored upper. */
function getSelectedSymbols(value?: string | string[]): string[] {
  return getSelectedValues(value).map((v) => v.toUpperCase());
}

// Filter picklists (industries/sectors/countries/sector-industry map) change
// at most weekly, driven by the pyworker's own pipeline — cached across
// requests (not just within one, unlike React's cache() below) via
// unstable_cache, so most page loads skip these 4 round-trips entirely
// rather than re-fetching identical, rarely-changing reference data every
// single request. Was previously 4 sequential (not parallel) awaits too —
// measured at ~170ms combined; now run together via Promise.all.
const getFilterOptionsUncached = cache(async (): Promise<FilterOptions> => {
  const client = await clientPromise;
  const dbName = process.env.MONGODB_DB;

  if (!dbName) {
    throw new Error("Missing MONGODB_URI in environment.");
  }

  const db = client.db(dbName);

  const [industriesDocs, sectorsDocs, countriesDocs, sectorIndustryDocs] = await Promise.all([
    db.collection("stock-ai-industries").find({}).sort({ value: 1 }).toArray() as Promise<{ value?: string }[]>,
    db.collection("stock-ai-sectors").find({}).sort({ value: 1 }).toArray() as Promise<{ value?: string }[]>,
    db.collection("stock-ai-countries").find({}).sort({ value: 1 }).toArray() as Promise<{ value?: string }[]>,
    // Every distinct sector+industry pairing — used to narrow the Industry
    // picker to only what belongs to the currently selected sector(s).
    db
      .collection(process.env.MONGODB_SECTOR_INDUSTRIES_COLLECTION ?? "stock-sector-industries")
      .find({})
      .toArray() as Promise<{ sector?: string; industry?: string }[]>,
  ]);

  const industries = industriesDocs
    .map((doc) => doc.value)
    .filter((value): value is string => typeof value === "string");

  const sectors = sectorsDocs
    .map((doc) => doc.value)
    .filter((value): value is string => typeof value === "string");

  const countries = countriesDocs
    .map((doc) => doc.value)
    .filter((value): value is string => typeof value === "string");

  const sectorIndustryMap: Record<string, string[]> = {};
  for (const doc of sectorIndustryDocs) {
    if (typeof doc.sector === "string" && typeof doc.industry === "string") {
      (sectorIndustryMap[doc.sector] ??= []).push(doc.industry);
    }
  }

  return {
    industries,
    sectors,
    countries,
    sectorIndustryMap,
  };
});

const getFilterOptions = unstable_cache(getFilterOptionsUncached, ["filter-options"], {
  revalidate: 600,
});

/**
 * Industry/sector/country live in stock-quotes, not the assessment doc, and
 * most assessment docs never got their own `industry` field backfilled (it's
 * null). Filtering "exclude ETFs" against the assessment doc's own field
 * therefore misses most ETFs. Resolve the actual set of ETF symbols from
 * stock-quotes (the source of truth) so the exclusion works regardless of
 * whether the assessment doc's industry field was populated.
 *
 * Cached across requests (not just within one) via unstable_cache — this
 * scans all of stock-quotes (~38.7k docs, measured at ~42ms server-side/
 * ~220ms wall including transferring back ~5k symbols) and the set of ETF
 * symbols changes at most weekly via the pyworker pipeline, so most page
 * loads skip this scan entirely rather than paying it on every request
 * (excludeEtfs defaults to true, so this runs on nearly every default view).
 */
const getEtfSymbolsUncached = cache(async (): Promise<string[]> => {
  const client = await clientPromise;
  const dbName = process.env.MONGODB_DB;
  if (!dbName) {
    throw new Error("Missing MONGODB_URI in environment.");
  }
  const db = client.db(dbName);
  const docs = await db
    .collection(process.env.MONGODB_STOCK_QUOTES_COLLECTION ?? "stock-quotes")
    .find({ industry: EXCLUDED_ETF_INDUSTRY }, { projection: { symbol: 1 } })
    .toArray();
  return docs
    .map((doc) => (typeof doc.symbol === "string" ? doc.symbol.toUpperCase() : undefined))
    .filter((s): s is string => Boolean(s));
});

const getEtfSymbols = unstable_cache(getEtfSymbolsUncached, ["etf-symbols"], {
  revalidate: 600,
});

/** Build the $and conditions shared by getValues and getValuesCount. */
async function buildValueFilterConditions({
  symbols,
  industries,
  sectors,
  countries,
  aiRatings,
  excludeEtfs,
  bottoming,
  toppingChop,
  momentum,
  earlyMomentum,
  fallingKnife,
  minPrice,
  minScore,
}: {
  symbols?: string[];
  industries?: string[];
  sectors?: string[];
  countries?: string[];
  aiRatings?: string[];
  excludeEtfs?: boolean;
  bottoming?: boolean;
  toppingChop?: boolean;
  momentum?: boolean;
  earlyMomentum?: boolean;
  fallingKnife?: boolean;
  minPrice?: number;
  minScore?: number;
}): Promise<Record<string, unknown>[]> {
  const conditions: Record<string, unknown>[] = [];

  if (symbols && symbols.length > 0) {
    // Individually-selected stocks always show, regardless of the other
    // filters — those only apply when browsing the unfiltered list.
    conditions.push({
      $or: symbols.map((symbol) => ({
        symbol: { $regex: `^${escapeRegExp(symbol)}$`, $options: "i" },
      })),
    });
    return conditions;
  }

  if (industries && industries.length > 0) {
    conditions.push({ industry: { $in: industries } });
  } else if (excludeEtfs) {
    // Belt-and-suspenders: exclude on the assessment doc's own field when
    // present, and on the real stock-quotes-derived ETF symbol list, since
    // the assessment doc's industry field is frequently unpopulated.
    conditions.push({ industry: { $ne: EXCLUDED_ETF_INDUSTRY } });
    const etfSymbols = await getEtfSymbols();
    if (etfSymbols.length > 0) {
      conditions.push({ symbol: { $nin: etfSymbols } });
    }
  }

  if (sectors && sectors.length > 0) {
    conditions.push({ sector: { $in: sectors } });
  }

  if (countries && countries.length > 0) {
    conditions.push({ country: { $in: countries } });
  }

  if (aiRatings && aiRatings.length > 0) {
    // Stored uppercase (see generate_ai_assessments.py _RATING_TO_SCORE);
    // display/URL values are Title Case (AI_RATING_OPTIONS) for readability.
    conditions.push({ aiRating: { $in: aiRatings.map((r) => r.toUpperCase()) } });
  }

  // Bottoming/toppingChop/momentum/fallingKnife are inclusive of each other:
  // ticking more than one should widen the result set (match ANY of them),
  // not narrow it to stocks exhibiting all of them simultaneously — the
  // sub-clauses are $or'd together here, then that single combined clause
  // joins the other filters (industry/sector/country/price) via the outer
  // $and as usual.
  const priceTrendClauses: Record<string, unknown>[] = [];
  if (bottoming) {
    priceTrendClauses.push({ "priceTrend.bottoming.isBottoming": true });
  }
  if (toppingChop) {
    priceTrendClauses.push({ "priceTrend.toppingChop.isToppingChop": true });
  }
  if (momentum) {
    priceTrendClauses.push({ "priceTrend.momentum.isMomentum": true });
  }
  if (earlyMomentum) {
    priceTrendClauses.push({ "priceTrend.earlyMomentum.isEarlyMomentum": true });
  }
  if (fallingKnife) {
    priceTrendClauses.push({ "priceTrend.fallingKnife.isFallingKnife": true });
  }
  if (priceTrendClauses.length > 0) {
    conditions.push(
      priceTrendClauses.length === 1
        ? priceTrendClauses[0]
        : { $or: priceTrendClauses },
    );
  }

  if (minPrice !== undefined) {
    // price is denormalized onto the assessment doc by sync_assessment_prices.py
    // (pyworker, daily) specifically so this can be a plain indexed field match
    // rather than a live join against stock-quotes at query time — a $lookup-based
    // join was measured at 1.5-1.6s for the common unfiltered case, not viable.
    conditions.push({ price: { $gte: minPrice } });
  }

  if (minScore !== undefined) {
    // calculatedScorePercentage is a 0-1 fraction in the DB; minScore is a
    // 0-100 percentage for display/URL readability — see getMinScore.
    conditions.push({ "valueSearchScore.calculatedScorePercentage": { $gte: minScore / 100 } });
  }

  return conditions;
}

async function getValues(
  page: number,
  {
    symbols,
    industries,
    sectors,
    countries,
    aiRatings,
    excludeEtfs,
    bottoming,
    toppingChop,
    momentum,
    earlyMomentum,
    fallingKnife,
    minPrice,
    minScore,
  }: {
    symbols?: string[];
    industries?: string[];
    sectors?: string[];
    countries?: string[];
    aiRatings?: string[];
    excludeEtfs?: boolean;
    bottoming?: boolean;
    toppingChop?: boolean;
    momentum?: boolean;
    earlyMomentum?: boolean;
    fallingKnife?: boolean;
    minPrice?: number;
    minScore?: number;
  },
): Promise<{ values: ValueRecord[]; hasMore: boolean }> {
  const hasSymbols = Boolean(symbols && symbols.length > 0);
  // Selecting the ETF-industry bucket while also asking to exclude ETFs is
  // a contradiction (that bucket IS "the ETFs") — short-circuit to empty
  // rather than silently ignoring one side of it.
  if (!hasSymbols && excludeEtfs && industries?.includes(EXCLUDED_ETF_INDUSTRY)) {
    return { values: [], hasMore: false };
  }

  const client = await clientPromise;
  const dbName = process.env.MONGODB_DB;
  const aiAssessmentsCollection = process.env.MONGODB_AI_ASSESSMENTS_COLLECTION;

  if (!dbName) {
    throw new Error("Missing MONGODB_URI in environment.");
  }

  if (!aiAssessmentsCollection) {
    throw new Error("Missing MONGODB_AI_ASSESSMENTS_COLLECTION in environment.");
  }

  const db = client.db(dbName);
  const skip = (page - 1) * PAGE_SIZE;
  const conditions = await buildValueFilterConditions({
    symbols,
    industries,
    sectors,
    countries,
    aiRatings,
    excludeEtfs,
    bottoming,
    toppingChop,
    momentum,
    earlyMomentum,
    fallingKnife,
    minPrice,
    minScore,
  });
  const filter: Record<string, unknown> = conditions.length > 0 ? { $and: conditions } : {};

  // Fetch a page of assessments sorted by aiRatingScore, name, symbol (no lookup yet)
  const docs = await db
    .collection(aiAssessmentsCollection)
    .find(filter)
    .sort({ aiRatingScore: -1, "valueSearchScore.calculatedScorePercentage": -1, name: 1, symbol: 1 })
    .skip(skip)
    .limit(PAGE_SIZE + 1)
    .toArray();

  const hasMore = docs.length > PAGE_SIZE;
  const pageDocs = docs.slice(0, PAGE_SIZE);

  const pageSymbols = pageDocs
    .map((d) => (typeof d.symbol === "string" ? d.symbol : undefined))
    .filter((s): s is string => Boolean(s));
  const [priceBySymbol, newsSummaryBySymbol] = await Promise.all([
    getPricesBySymbols(pageSymbols),
    getNewsSummaryBySymbols(pageSymbols),
  ]);

  const values = pageDocs.map((doc) => {
    const record = docToValueRecord(doc as DocInput);
    const raw = record.symbol?.trim();
    if (raw) {
      const sym = raw.toUpperCase();
      const baseSym = sym.includes(".") ? sym.split(".")[0] : sym;
      const snapshot = priceBySymbol[sym] ?? priceBySymbol[baseSym];
      if (snapshot?.price !== undefined) {
        record.price = snapshot.price;
        if (snapshot.lastUpdated) {
          record.priceLastUpdated = snapshot.lastUpdated;
        }
      }
      // Industry/sector/country live in stock-quotes, not the assessment doc.
      // Prefer the assessment value when present, else fall back to the quote.
      if (snapshot) {
        record.industry = record.industry ?? snapshot.industry;
        record.sector = record.sector ?? snapshot.sector;
        record.country = record.country ?? snapshot.country;
      }
      const newsSummarySnapshot = newsSummaryBySymbol[sym] ?? newsSummaryBySymbol[baseSym];
      if (newsSummarySnapshot) {
        record.newsSummary = newsSummarySnapshot.summary;
        record.newsSummaryUpdatedAt = newsSummarySnapshot.updatedAt;
      }
    }
    return record;
  });

  return { values, hasMore };
}

async function getValuesCount({
  symbols,
  industries,
  sectors,
  countries,
  aiRatings,
  excludeEtfs,
  bottoming,
  toppingChop,
  momentum,
  earlyMomentum,
  fallingKnife,
  minPrice,
  minScore,
}: {
  symbols?: string[];
  industries?: string[];
  sectors?: string[];
  countries?: string[];
  aiRatings?: string[];
  excludeEtfs?: boolean;
  bottoming?: boolean;
  toppingChop?: boolean;
  momentum?: boolean;
  earlyMomentum?: boolean;
  fallingKnife?: boolean;
  minPrice?: number;
  minScore?: number;
}): Promise<number> {
  const hasSymbols = Boolean(symbols && symbols.length > 0);
  if (!hasSymbols && excludeEtfs && industries?.includes(EXCLUDED_ETF_INDUSTRY)) {
    return 0;
  }

  const client = await clientPromise;
  const dbName = process.env.MONGODB_DB;
  const aiAssessmentsCollection = process.env.MONGODB_AI_ASSESSMENTS_COLLECTION;

  if (!dbName) {
    throw new Error("Missing MONGODB_URI in environment.");
  }

  if (!aiAssessmentsCollection) {
    throw new Error("Missing MONGODB_AI_ASSESSMENTS_COLLECTION in environment.");
  }

  const db = client.db(dbName);
  const conditions = await buildValueFilterConditions({
    symbols,
    industries,
    sectors,
    countries,
    aiRatings,
    excludeEtfs,
    bottoming,
    toppingChop,
    momentum,
    earlyMomentum,
    fallingKnife,
    minPrice,
    minScore,
  });
  const filter: Record<string, unknown> = conditions.length > 0 ? { $and: conditions } : {};

  const totalCount = await db.collection(aiAssessmentsCollection).countDocuments(filter);
  return totalCount;
}

async function ResultsCard({
  searchParams,
}: {
  searchParams?: Promise<HomeSearchParams>;
}) {
  // Kicked off immediately (not awaited yet) so it runs concurrently with
  // resolving searchParams and, below, with getValues/getValuesCount —
  // filterOptions.sectorIndustryMap isn't actually needed until building
  // the chip hrefs further down, so there's no reason to block the actual
  // data queries behind it.
  const filterOptionsPromise = getFilterOptions();

  const resolvedSearchParams = await searchParams;
  const requestedPage = Number.parseInt(resolvedSearchParams?.page ?? "1", 10);
  const currentPage = Number.isNaN(requestedPage) ? 1 : Math.max(1, requestedPage);
  const symbols = getSelectedSymbols(resolvedSearchParams?.symbol);
  const selectedIndustries = getSelectedValues(resolvedSearchParams?.industry);
  const selectedSectors = getSelectedValues(resolvedSearchParams?.sector);
  const selectedCountries = getSelectedValues(resolvedSearchParams?.country);
  const excludeEtfsParam = getSearchParamValue(resolvedSearchParams?.excludeEtfs);
  const excludeEtfsEnabled = excludeEtfsParam !== "0";
  const bottomingEnabled = getSearchParamValue(resolvedSearchParams?.bottoming) === "1";
  const toppingChopEnabled = getSearchParamValue(resolvedSearchParams?.toppingChop) === "1";
  const momentumEnabled = getSearchParamValue(resolvedSearchParams?.momentum) === "1";
  const earlyMomentumEnabled = getSearchParamValue(resolvedSearchParams?.earlyMomentum) === "1";
  const fallingKnifeEnabled = getSearchParamValue(resolvedSearchParams?.fallingKnife) === "1";
  const minPrice = getMinPrice(resolvedSearchParams?.minPrice);
  const selectedAiRatings = getSelectedValues(resolvedSearchParams?.aiRating);
  const minScore = getMinScore(resolvedSearchParams?.minScore);
  const isFiltered = symbols.length > 0;

  const filterParams = {
    symbols: isFiltered ? symbols : undefined,
    industries: selectedIndustries,
    sectors: selectedSectors,
    countries: selectedCountries,
    aiRatings: selectedAiRatings,
    excludeEtfs: excludeEtfsEnabled,
    bottoming: bottomingEnabled,
    toppingChop: toppingChopEnabled,
    momentum: momentumEnabled,
    earlyMomentum: earlyMomentumEnabled,
    fallingKnife: fallingKnifeEnabled,
    minPrice,
    minScore,
  };

  const [{ values, hasMore }, totalCount, filterOptions] = await Promise.all([
    getValues(isFiltered ? 1 : currentPage, filterParams),
    getValuesCount(filterParams),
    filterOptionsPromise,
  ]);
  const { sectorIndustryMap } = filterOptions;

  // Single href builder for every navigation this card triggers (pagination,
  // removing one symbol/industry/sector/country, clearing all symbols,
  // toggling excludeEtfs) — each just overrides the one field that changed
  // and leaves everything else at its current selected value.
  const buildHref = (overrides: {
    page?: number;
    symbols?: string[];
    industries?: string[];
    sectors?: string[];
    countries?: string[];
    aiRatings?: string[];
    excludeEtfs?: boolean;
    bottoming?: boolean;
    toppingChop?: boolean;
    momentum?: boolean;
    earlyMomentum?: boolean;
    fallingKnife?: boolean;
    minPrice?: number;
    minScore?: number;
  }) => {
    const p = new URLSearchParams();
    const syms = overrides.symbols ?? symbols;
    const inds = overrides.industries ?? selectedIndustries;
    const secs = overrides.sectors ?? selectedSectors;
    const cous = overrides.countries ?? selectedCountries;
    const rats = overrides.aiRatings ?? selectedAiRatings;
    const exc = overrides.excludeEtfs ?? excludeEtfsEnabled;
    const bot = overrides.bottoming ?? bottomingEnabled;
    const top = overrides.toppingChop ?? toppingChopEnabled;
    const mom = overrides.momentum ?? momentumEnabled;
    const em = overrides.earlyMomentum ?? earlyMomentumEnabled;
    const fk = overrides.fallingKnife ?? fallingKnifeEnabled;
    // Presence check (not ??) so an explicit {minPrice: undefined} clears it,
    // distinct from omitting the key entirely (which keeps the current value)
    // — minPrice/minScore can't use ?? like the booleans above, since
    // undefined is both "not overriding" and "the cleared value" for a
    // number|undefined field.
    const mp = "minPrice" in overrides ? overrides.minPrice : minPrice;
    const ms = "minScore" in overrides ? overrides.minScore : minScore;
    if (overrides.page) p.set("page", overrides.page.toString());
    for (const symbol of syms) p.append("symbol", symbol);
    for (const industry of inds) p.append("industry", industry);
    for (const sector of secs) p.append("sector", sector);
    for (const country of cous) p.append("country", country);
    for (const rating of rats) p.append("aiRating", rating);
    if (!exc) p.set("excludeEtfs", "0");
    if (bot) p.set("bottoming", "1");
    if (top) p.set("toppingChop", "1");
    if (mom) p.set("momentum", "1");
    if (em) p.set("earlyMomentum", "1");
    if (fk) p.set("fallingKnife", "1");
    if (mp !== undefined) p.set("minPrice", mp.toString());
    if (ms !== undefined) p.set("minScore", ms.toString());
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };

  // Removing a sector chip can invalidate a currently-selected industry that
  // only belonged to that sector — re-validate the industry selection
  // against the sector set the removal leaves behind, same as the live
  // sector checkbox toggle does in FiltersFormClient.
  const buildSectorRemoveHref = (sectorToRemove: string) => {
    const nextSectors = selectedSectors.filter((s) => s !== sectorToRemove);
    const nextIndustries = pruneIndustriesForSectors(selectedIndustries, nextSectors, sectorIndustryMap);
    return buildHref({ sectors: nextSectors, industries: nextIndustries });
  };

  const chips = [
    ...symbols.map((symbol) => ({
      id: `symbol:${symbol}`,
      label: symbol,
      removeHref: buildHref({ symbols: symbols.filter((s) => s !== symbol) }),
      ariaLabel: `Remove ${symbol} filter`,
    })),
    // The other filters are disregarded (and their pills hidden) while any
    // individual stock is selected — only the symbol chips above show.
    ...(!isFiltered && excludeEtfsEnabled ? [{
      id: "excludeEtfs",
      label: "ETFs excluded",
      icon: "bi-slash-circle",
      removeHref: buildHref({ excludeEtfs: false }),
      ariaLabel: "Remove ETFs excluded filter",
    }] : []),
    ...(!isFiltered ? selectedSectors.map((sector) => ({
      id: `sector:${sector}`,
      label: sector,
      removeHref: buildSectorRemoveHref(sector),
      ariaLabel: `Remove ${sector} filter`,
    })) : []),
    ...(!isFiltered ? selectedIndustries.map((industry) => ({
      id: `industry:${industry}`,
      label: industry,
      removeHref: buildHref({ industries: selectedIndustries.filter((i) => i !== industry) }),
      ariaLabel: `Remove ${industry} filter`,
    })) : []),
    ...(!isFiltered ? selectedCountries.map((country) => ({
      id: `country:${country}`,
      label: country,
      removeHref: buildHref({ countries: selectedCountries.filter((c) => c !== country) }),
      ariaLabel: `Remove ${country} filter`,
    })) : []),
    ...(!isFiltered ? selectedAiRatings.map((rating) => ({
      id: `aiRating:${rating}`,
      label: rating,
      removeHref: buildHref({ aiRatings: selectedAiRatings.filter((r) => r !== rating) }),
      ariaLabel: `Remove ${rating} filter`,
    })) : []),
    ...(!isFiltered && bottomingEnabled ? [{
      id: "bottoming",
      label: "Recently Bottomed",
      removeHref: buildHref({ bottoming: false }),
      ariaLabel: "Remove recently bottomed filter",
    }] : []),
    ...(!isFiltered && toppingChopEnabled ? [{
      id: "toppingChop",
      label: "Topping",
      removeHref: buildHref({ toppingChop: false }),
      ariaLabel: "Remove topping filter",
    }] : []),
    ...(!isFiltered && momentumEnabled ? [{
      id: "momentum",
      label: "Momentum",
      removeHref: buildHref({ momentum: false }),
      ariaLabel: "Remove momentum filter",
    }] : []),
    ...(!isFiltered && earlyMomentumEnabled ? [{
      id: "earlyMomentum",
      label: "Early Momentum",
      removeHref: buildHref({ earlyMomentum: false }),
      ariaLabel: "Remove early momentum filter",
    }] : []),
    ...(!isFiltered && fallingKnifeEnabled ? [{
      id: "fallingKnife",
      label: "Falling Knife",
      removeHref: buildHref({ fallingKnife: false }),
      ariaLabel: "Remove falling knife filter",
    }] : []),
    ...(!isFiltered && minPrice !== undefined ? [{
      id: "minPrice",
      label: `Min price $${minPrice}`,
      removeHref: buildHref({ minPrice: undefined }),
      ariaLabel: "Remove minimum price filter",
    }] : []),
    ...(!isFiltered && minScore !== undefined ? [{
      id: "minScore",
      label: `Min score ${minScore}%`,
      removeHref: buildHref({ minScore: undefined }),
      ariaLabel: "Remove minimum score filter",
    }] : []),
  ];

  return (
    <div>
      <section className="card-body pb-2">
        <ResultsSummaryClient
          totalCount={totalCount}
          chips={chips}
          isFiltered={isFiltered}
          clearAllSymbolsHref={buildHref({ symbols: [] })}
        />
      </section>
      <section className="card glass-card mb-4 pt-3">
        <div className="card-body pt-0">
          <ScoreExplanationModal />
          <PaginationWithLoader
            currentPage={currentPage}
            hasMore={hasMore}
            isFiltered={isFiltered}
            symbols={symbols}
            selectedIndustries={selectedIndustries}
            selectedSectors={selectedSectors}
            selectedCountries={selectedCountries}
            selectedAiRatings={selectedAiRatings}
            excludeEtfsEnabled={excludeEtfsEnabled}
            bottomingEnabled={bottomingEnabled}
            toppingChopEnabled={toppingChopEnabled}
            momentumEnabled={momentumEnabled}
            earlyMomentumEnabled={earlyMomentumEnabled}
            fallingKnifeEnabled={fallingKnifeEnabled}
            minPrice={minPrice}
            minScore={minScore}
          >
            {values.length === 0 ? (
              <p className="text-muted text-center mb-0">
                No results found
              </p>
            ) : (
              <div className="d-flex flex-column gap-2">
                {values.map((item) => (
                  <StockResultCard key={item._id} item={item} compact />
                ))}
              </div>
            )}
          </PaginationWithLoader>
        </div>
      </section>
    </div >
  );
}

function ResultsLoadingFallback({
  isFiltered = false,
  symbols = [],
  selectedIndustries = [],
  selectedSectors = [],
  selectedCountries = [],
  selectedAiRatings = [],
  excludeEtfsEnabled = true,
  bottomingEnabled = false,
  toppingChopEnabled = false,
  momentumEnabled = false,
  earlyMomentumEnabled = false,
  fallingKnifeEnabled = false,
  minPrice,
  minScore,
}: {
  isFiltered?: boolean;
  symbols?: string[];
  selectedIndustries?: string[];
  selectedSectors?: string[];
  selectedCountries?: string[];
  selectedAiRatings?: string[];
  excludeEtfsEnabled?: boolean;
  bottomingEnabled?: boolean;
  toppingChopEnabled?: boolean;
  momentumEnabled?: boolean;
  earlyMomentumEnabled?: boolean;
  fallingKnifeEnabled?: boolean;
  minPrice?: number;
  minScore?: number;
}) {
  return (
    <div className="d-flex flex-column flex-grow-1">
      <section className="card-body pb-2" aria-hidden="true">
        <div className="results-summary">
          <div className="active-filter-chips">
            {isFiltered ? (
              <>
                {symbols.map((symbol) => (
                  <span key={symbol} className="active-filter-chip active-filter-chip--skeleton">
                    {symbol}
                    <i className="bi bi-x" />
                  </span>
                ))}
              </>
            ) : (
              <>
                {excludeEtfsEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    <i className="bi bi-slash-circle active-filter-chip__icon" />
                    ETFs excluded
                    <i className="bi bi-x" />
                  </span>
                )}
                {selectedSectors.map((sector) => (
                  <span key={`sector:${sector}`} className="active-filter-chip active-filter-chip--skeleton">
                    {sector}
                    <i className="bi bi-x" />
                  </span>
                ))}
                {selectedIndustries.map((industry) => (
                  <span key={`industry:${industry}`} className="active-filter-chip active-filter-chip--skeleton">
                    {industry}
                    <i className="bi bi-x" />
                  </span>
                ))}
                {selectedCountries.map((country) => (
                  <span key={`country:${country}`} className="active-filter-chip active-filter-chip--skeleton">
                    {country}
                    <i className="bi bi-x" />
                  </span>
                ))}
                {selectedAiRatings.map((rating) => (
                  <span key={`aiRating:${rating}`} className="active-filter-chip active-filter-chip--skeleton">
                    {rating}
                    <i className="bi bi-x" />
                  </span>
                ))}
                {bottomingEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    Recently Bottomed
                    <i className="bi bi-x" />
                  </span>
                )}
                {toppingChopEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    Topping
                    <i className="bi bi-x" />
                  </span>
                )}
                {momentumEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    Momentum
                    <i className="bi bi-x" />
                  </span>
                )}
                {earlyMomentumEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    Early Momentum
                    <i className="bi bi-x" />
                  </span>
                )}
                {fallingKnifeEnabled && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    Falling Knife
                    <i className="bi bi-x" />
                  </span>
                )}
                {minPrice !== undefined && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    {`Min price $${minPrice}`}
                    <i className="bi bi-x" />
                  </span>
                )}
                {minScore !== undefined && (
                  <span className="active-filter-chip active-filter-chip--skeleton">
                    {`Min score ${minScore}%`}
                    <i className="bi bi-x" />
                  </span>
                )}
              </>
            )}
          </div>
          <p className="results-summary__count--skeleton" />
        </div>
      </section>
      <section className="card glass-card mb-4 pt-3 page-loading-results-card flex-grow-1 d-flex flex-column">
        <div className="card-body pt-0 page-loading-results-card-body d-flex flex-column">
          <nav
            aria-label="Results pages"
            className="d-flex align-items-center justify-content-between mb-3"
            aria-busy="true"
            aria-live="polite"
          >
            <span
              className="page-change-icon page-change-icon-disabled"
              style={{ width: "1.75rem" }}
              aria-hidden
            >
              <i className="bi bi-chevron-left" />
            </span>
            <span className="pagination-page-label align-self-center">Page 1</span>
            <span
              className="page-change-icon page-change-icon-disabled"
              style={{ width: "1.75rem" }}
              aria-hidden
            >
              <i className="bi bi-chevron-right" />
            </span>
          </nav>
          <div className="d-flex flex-column gap-2" role="status" aria-live="polite">
            <span className="visually-hidden">Loading results…</span>
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonStockCard key={i} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams?: Promise<HomeSearchParams>;
}) {
  const resolvedSearchParams = await searchParams;
  const symbols = getSelectedSymbols(resolvedSearchParams?.symbol);
  const selectedIndustries = getSelectedValues(resolvedSearchParams?.industry);
  const selectedSectors = getSelectedValues(resolvedSearchParams?.sector);
  const selectedCountries = getSelectedValues(resolvedSearchParams?.country);
  const excludeEtfsEnabled = getSearchParamValue(resolvedSearchParams?.excludeEtfs) !== "0";
  const bottomingEnabled = getSearchParamValue(resolvedSearchParams?.bottoming) === "1";
  const toppingChopEnabled = getSearchParamValue(resolvedSearchParams?.toppingChop) === "1";
  const momentumEnabled = getSearchParamValue(resolvedSearchParams?.momentum) === "1";
  const earlyMomentumEnabled = getSearchParamValue(resolvedSearchParams?.earlyMomentum) === "1";
  const fallingKnifeEnabled = getSearchParamValue(resolvedSearchParams?.fallingKnife) === "1";
  const minPrice = getMinPrice(resolvedSearchParams?.minPrice);
  const selectedAiRatings = getSelectedValues(resolvedSearchParams?.aiRating);
  const minScore = getMinScore(resolvedSearchParams?.minScore);

  const isFiltered = symbols.length > 0;

  return (
    <div className="min-vh-100">
      <HomeNavigationProvider>
        <AppNavbar
          searchInitialQuery=""
          searchSelected={symbols.length > 0}
        />
        <main className="container pt-5 mt-4 home-page">
          <div className="row justify-content-center">
            <div className="col-lg-8">
              <section
                className="card glass-card monthly-balances-page-heading home-page__assessments-title"
                aria-label="Current Assessments"
              >
                <div className="card-body monthly-balances-page-heading-body px-3 px-sm-4">
                  <h2 className="h5 mb-0">Current Assessments</h2>
                  <p className="home-page__tagline mb-0">
                    AI-powered value investing research — search by ticker or name — not investing advice.
                  </p>
                </div>
              </section>
              <div className="text-center mb-2 mt-1">
                <DisclosureModal />
              </div>
              {/* Filters dropdown is hidden entirely (both while loading and
                  once loaded) while any individual stock is selected — its
                  criteria are disregarded in that mode anyway (see
                  buildValueFilterConditions), so showing it would be
                  misleading. */}
              <Suspense fallback={isFiltered ? null : <FiltersLoadingFallback />}>
                <FiltersAsyncWrapper searchParams={searchParams} />
              </Suspense>
              <Suspense fallback={
                <ResultsLoadingFallback
                  isFiltered={isFiltered}
                  symbols={symbols}
                  selectedIndustries={selectedIndustries}
                  selectedSectors={selectedSectors}
                  selectedCountries={selectedCountries}
                  selectedAiRatings={selectedAiRatings}
                  excludeEtfsEnabled={excludeEtfsEnabled}
                  bottomingEnabled={bottomingEnabled}
                  toppingChopEnabled={toppingChopEnabled}
                  momentumEnabled={momentumEnabled}
                  earlyMomentumEnabled={earlyMomentumEnabled}
                  fallingKnifeEnabled={fallingKnifeEnabled}
                  minPrice={minPrice}
                  minScore={minScore}
                />
              }>
                <ResultsCard searchParams={searchParams} />
              </Suspense>
            </div>
          </div>
        </main>
      </HomeNavigationProvider>
    </div>
  )
};