"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type SectorFilterClientProps = {
  sectors: string[];
  selectedSector: string;
  /** The current free-text search (from the URL). */
  query: string;
  children: React.ReactNode;
};

function hrefFor(sector: string, query: string): string {
  const params = new URLSearchParams();
  if (sector) params.set("sector", sector);
  if (query.trim()) params.set("q", query.trim());
  const s = params.toString();
  return s ? `/sector-assessments?${s}` : "/sector-assessments";
}

export default function SectorFilterClient({
  sectors,
  selectedSector,
  query,
  children,
}: SectorFilterClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [value, setValue] = useState(query);
  const inputRef = useRef<HTMLInputElement>(null);

  const goTo = (href: string) => {
    startTransition(() => {
      router.push(href);
    });
  };

  // Search as you type (debounced) so each keystroke isn't a page load.
  useEffect(() => {
    if (value.trim() === query.trim()) return;
    const t = window.setTimeout(() => {
      startTransition(() => {
        router.replace(hrefFor(selectedSector, value));
      });
    }, 300);
    return () => window.clearTimeout(t);
  }, [value, query, selectedSector, router]);

  return (
    <>
      <section className="sector-assessments-filters" aria-label="Search and filter">
        <form
          className="sector-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            goTo(hrefFor(selectedSector, value));
          }}
        >
          <label htmlFor="sector-search-input" className="visually-hidden">
            Search sectors and industries
          </label>
          <i className="bi bi-search sector-search__icon" aria-hidden />
          <input
            id="sector-search-input"
            ref={inputRef}
            type="search"
            className="sector-search__input"
            value={value}
            placeholder="Search sectors and industries"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
          />
          {value ? (
            <button
              type="button"
              className="sector-search__clear"
              aria-label="Clear search"
              onClick={() => {
                setValue("");
                goTo(hrefFor(selectedSector, ""));
                inputRef.current?.focus();
              }}
            >
              <i className="bi bi-x" aria-hidden />
            </button>
          ) : null}
        </form>

        <nav
          className="sector-pill-list"
          aria-label="Sector filter"
          style={{ pointerEvents: isPending ? "none" : undefined, opacity: isPending ? 0.7 : 1 }}
        >
          <button
            type="button"
            className={`sector-pill${!selectedSector ? " sector-pill--active" : ""}`}
            onClick={() => goTo(hrefFor("", value))}
            disabled={isPending}
          >
            All
          </button>
          {sectors.map((s) => (
            <button
              key={s}
              type="button"
              className={`sector-pill${selectedSector === s ? " sector-pill--active" : ""}`}
              onClick={() => goTo(hrefFor(s, value))}
              disabled={isPending}
            >
              {s}
            </button>
          ))}
        </nav>
      </section>

      <div className="position-relative">
        {isPending && (
          <div
            className="pagination-loading-overlay position-absolute top-0 start-0 end-0 bottom-0 d-flex flex-column align-items-center justify-content-center rounded"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <span className="spinner-border" aria-hidden />
          </div>
        )}
        <div className={isPending ? "filters-form--pending" : undefined}>
          {children}
        </div>
      </div>
    </>
  );
}
