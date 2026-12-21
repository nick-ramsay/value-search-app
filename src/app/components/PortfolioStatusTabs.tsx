"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useIsClient } from "@/lib/local-time";
import type { ValueRecord } from "@/lib/value-search";
import { AI_RATING_OPTIONS } from "@/lib/ai-rating-display";
import StockResultCard from "./StockResultCard";

const STATUSES = ["Avoid", "Watch", "Queued", "Own", "Hold"] as const;

type Status = (typeof STATUSES)[number];
type Counts = Record<Status, number>;

const DEFAULT_STATUS: Status = "Watch";
const STORAGE_KEY = "valuesearch:portfolio-status";

/* The last status the user picked is remembered per browser so leaving and
   returning to the page reopens it. Read through useSyncExternalStore so the
   server render and the hydrating render both use the default (no hydration
   mismatch) and the stored value is applied right after mount. Storage can
   be unavailable (private windows, blocked site data), so every access is
   guarded and the page simply falls back to the default. */
const statusListeners = new Set<() => void>();

function readStoredStatus(): Status {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v && (STATUSES as readonly string[]).includes(v)) return v as Status;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_STATUS;
}

function subscribeStatus(cb: () => void) {
  statusListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    statusListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/** Same rule the card's target pill uses: buy targets are met below the target, sell targets above it. */
function hasReachedTarget(item: ValueRecord, status: Status): boolean {
  const price = item.price;
  if (typeof price !== "number" || Number.isNaN(price)) return false;
  if (status === "Own" || status === "Hold") {
    return item.sellTarget != null && price > item.sellTarget;
  }
  return item.buyTarget != null && price < item.buyTarget;
}

export default function PortfolioStatusTabs() {
  const isClient = useIsClient();
  const activeStatus = useSyncExternalStore(
    subscribeStatus,
    readStoredStatus,
    () => DEFAULT_STATUS,
  );
  const setActiveStatus = useCallback((status: Status) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, status);
    } catch {
      /* storage unavailable */
    }
    statusListeners.forEach((cb) => cb());
  }, []);
  const [stocks, setStocks] = useState<ValueRecord[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRef = useRef<HTMLDivElement>(null);
  const [targetReachedOnly, setTargetReachedOnly] = useState(false);
  const [ratingFilter, setRatingFilter] = useState<string[]>([]);
  const filtersActive = targetReachedOnly || ratingFilter.length > 0;
  const visibleStocks = stocks.filter((item) => {
    if (targetReachedOnly && !hasReachedTarget(item, activeStatus)) return false;
    if (
      ratingFilter.length > 0 &&
      !ratingFilter.some((r) => r.toUpperCase() === (item.aiRating ?? "").trim().toUpperCase())
    ) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<{
        symbol?: string;
        cardId?: string;
        recordId?: string;
        previousStatus: string;
        nextStatus: string;
      }>;
      const detail = custom.detail;
      if (!detail) return;
      if (detail.previousStatus === detail.nextStatus) return;

      const {
        recordId,
        symbol,
        previousStatus,
        nextStatus,
      } = detail;

      setCounts((prevCounts) => {
        if (!prevCounts) return prevCounts;
        const updated: Counts = { ...prevCounts };

        if (previousStatus && previousStatus in updated) {
          const key = previousStatus as keyof Counts;
          updated[key] = Math.max(0, (updated[key] ?? 0) - 1);
        }

        if (nextStatus && nextStatus in updated) {
          const key = nextStatus as keyof Counts;
          updated[key] = (updated[key] ?? 0) + 1;
        }

        return updated;
      });

      setStocks((prevStocks) => {
        if (previousStatus === activeStatus && nextStatus !== activeStatus) {
          if (!recordId && !symbol) return prevStocks;
          return prevStocks.filter((s) =>
            recordId ? s._id !== recordId : s.symbol !== symbol,
          );
        }

        if (previousStatus !== activeStatus && nextStatus === activeStatus) {
          setLoading(true);
          fetch(
            `/api/user-stocks-by-status?status=${encodeURIComponent(
              activeStatus,
            )}&full=1`,
          )
            .then((r) => (r.ok ? r.json() : { stocks: [] }))
            .then((data) => setStocks(data.stocks ?? []))
            .catch(() => setStocks([]))
            .finally(() => setLoading(false));
        }

        return prevStocks;
      });
    };

    if (typeof window !== "undefined") {
      window.addEventListener(
        "portfolioStatusChange",
        handler as EventListener,
      );
      return () => {
        window.removeEventListener(
          "portfolioStatusChange",
          handler as EventListener,
        );
      };
    }

    return undefined;
  }, [activeStatus]);

  // Close the Filters panel on any click/tap outside it, or Escape.
  useEffect(() => {
    if (!filtersOpen) return undefined;
    const onPointer = (e: Event) => {
      if (!filtersRef.current?.contains(e.target as Node)) setFiltersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [filtersOpen]);

  useEffect(() => {
    fetch("/api/user-stock-counts")
      .then((r) => (r.ok ? r.json() as Promise<Counts> : Promise.resolve(null)))
      .then((data) => setCounts(data))
      .catch(() => setCounts(null));
  }, []);

  useEffect(() => {
    // Wait for the hydrated render so the remembered status is the first (and
    // only) one fetched, rather than flashing the default status first.
    if (isClient) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: the loading flag is set before the async request it guards; deriving it from keyed request state is a larger refactor
      setLoading(true);
      fetch(
        `/api/user-stocks-by-status?status=${encodeURIComponent(activeStatus)}&full=1`
      )
        .then((r) => (r.ok ? r.json() : { stocks: [] }))
        .then((data) => setStocks(data.stocks ?? []))
        .catch(() => setStocks([]))
        .finally(() => setLoading(false));
    }
  }, [activeStatus, isClient]);

  return (
    <section
      className={`portfolio-tabs-glass mt-2${loading ? " flex-grow-1 d-flex flex-column mb-4" : ""}`}
      aria-label="Portfolio by status"
    >
      <div className="segmented segmented--fill portfolio-tabs-nav" role="tablist" aria-label="Status">
        {STATUSES.map((status) => (
          <button
            type="button"
            className={`segmented__btn${activeStatus === status ? " is-active" : ""}`}
            onClick={() => {
              if (!loading) {
                setActiveStatus(status);
              }
            }}
            disabled={loading}
            role="tab"
            aria-selected={activeStatus === status}
            key={status}
          >
            {status}
            {counts != null && (
              <span className="opacity-85 portfolio-tab-count">({counts[status] ?? 0})</span>
            )}
          </button>
        ))}
      </div>
      <div className="portfolio-filters" ref={filtersRef}>
        <button
          type="button"
          id="portfolio-filters-toggle"
          className={`portfolio-filter-chip${filtersActive ? " is-active" : ""}`}
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          aria-haspopup="true"
        >
          <i className="bi bi-sliders" aria-hidden />
          Filters
          <i className="bi bi-chevron-down portfolio-filter-chevron" aria-hidden />
          {filtersActive ? (
            <span className="portfolio-filter-count">
              {(targetReachedOnly ? 1 : 0) + ratingFilter.length}
            </span>
          ) : null}
        </button>
        {filtersActive ? (
          <button
            type="button"
            className="portfolio-filter-quick-clear"
            onClick={() => {
              setTargetReachedOnly(false);
              setRatingFilter([]);
            }}
            aria-label="Clear all filters"
            title="Clear all filters"
          >
            <i className="bi bi-x-lg" aria-hidden />
          </button>
        ) : null}
        <div
          className={`dropdown-menu portfolio-filter-menu${filtersOpen ? " show" : ""}`}
          aria-labelledby="portfolio-filters-toggle"
        >
          <label className="portfolio-filter-option">
            <input
              type="checkbox"
              checked={targetReachedOnly}
              onChange={() => setTargetReachedOnly((v) => !v)}
            />
            <span>Target reached</span>
          </label>
          <p className="portfolio-filter-heading">AI rating</p>
          {AI_RATING_OPTIONS.map((rating) => (
            <label key={rating} className="portfolio-filter-option">
              <input
                type="checkbox"
                checked={ratingFilter.includes(rating)}
                onChange={() =>
                  setRatingFilter((prev) =>
                    prev.includes(rating)
                      ? prev.filter((r) => r !== rating)
                      : [...prev, rating],
                  )
                }
              />
              <span>{rating}</span>
            </label>
          ))}
          {filtersActive ? (
            <button
              type="button"
              className="portfolio-filter-clear"
              onClick={() => {
                setTargetReachedOnly(false);
                setRatingFilter([]);
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>
      <div
        className={`portfolio-tabpanel${loading ? " flex-grow-1 d-flex flex-column" : ""}`}
        role="tabpanel"
        aria-label={`${activeStatus} stocks`}
      >
        {loading ? (
          <div
            className="flex-grow-1 d-flex align-items-center justify-content-center py-3"
            role="status"
            aria-live="polite"
          >
            <span className="spinner-border" aria-hidden />
            <span className="visually-hidden">Loading…</span>
          </div>
        ) : stocks.length === 0 ? (
          <p className="text-muted small mb-0 text-center py-4">
            No stocks with status &quot;{activeStatus}&quot;.
          </p>
        ) : visibleStocks.length === 0 ? (
          <p className="text-muted small mb-0 text-center py-4">
            No {activeStatus} stocks match these filters.
          </p>
        ) : (
          <div className="portfolio-cards-list">
            {visibleStocks.map((item) => (
              <StockResultCard key={item._id} item={item} compact />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
