"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getRatingBadgeClass, toTitleCase } from "@/lib/ai-rating-display";
import type { AdvisorAction, AdvisorHolding, AdvisorResult } from "@/models/PortfolioAdvisorRequest";
import type { EtfOverlapResult } from "@/lib/etf-overlap";

type Review = {
  id: string;
  status: "pending" | "processing" | "complete" | "error";
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  result: AdvisorResult | null;
  stale: boolean;
};

const POLL_MS = 5000;

const GROUPS: { action: AdvisorAction; title: string; hint: string; openByDefault: boolean; tone: "sell" | "watch" | "keep" }[] = [
  { action: "CONSIDER_SELLING", title: "Worth considering selling", hint: "The case for holding has weakened.", openByDefault: true, tone: "sell" },
  { action: "WATCH", title: "Keep, but watch", hint: "Fine for now, with a specific concern.", openByDefault: false, tone: "watch" },
  { action: "KEEP", title: "Continue holding", hint: "The case for holding is intact.", openByDefault: false, tone: "keep" },
];

function when(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function minutes(seconds: number | undefined) {
  if (!seconds) return "";
  const m = Math.max(1, Math.round(seconds / 60));
  return `${m} min`;
}

function HoldingRow({ h }: { h: AdvisorHolding }) {
  const gain = typeof h.pnlPct === "number" ? h.pnlPct : null;
  return (
    <li className="portfolio-advisor__holding">
      <div className="portfolio-advisor__holding-head">
        <span className="portfolio-advisor__symbol">{h.symbol}</span>
        <span className="portfolio-advisor__name">{h.name}</span>
        {h.aiRating && <span className={`${getRatingBadgeClass(h.aiRating)} stock-card__badge`}>{toTitleCase(h.aiRating)}</span>}
        {gain !== null && (
          <span className={`portfolio-advisor__pnl ${gain >= 0 ? "is-up" : "is-down"}`}>
            {gain >= 0 ? "+" : "−"}
            {Math.abs(gain).toFixed(1)}%
          </span>
        )}
      </div>
      <p className="portfolio-advisor__rationale">{h.rationale}</p>
      {(h.risks || h.watchFor) && (
        <details className="portfolio-advisor__more">
          <summary>
            Risks and what to watch
            <i className="bi bi-chevron-down" aria-hidden />
          </summary>
          <dl>
            {h.risks && (
              <>
                <dt>Main risk</dt>
                <dd>{h.risks}</dd>
              </>
            )}
            {h.watchFor && (
              <>
                <dt>What would change the view</dt>
                <dd>{h.watchFor}</dd>
              </>
            )}
          </dl>
        </details>
      )}
    </li>
  );
}

function EtfOverlapSection({ data }: { data: EtfOverlapResult }) {
  if (data.etfCount === 0) return null;
  const hit = data.etfs.length;
  const pctText = (n: number) => `${n.toFixed(1)}%`;
  return (
    <div className="portfolio-advisor__groups portfolio-advisor__overlap-wrap">
      <details className="portfolio-advisor__group">
        <summary>
          <span className="portfolio-advisor__dot is-neutral" aria-hidden />
          <span className="portfolio-advisor__group-title">ETF overlap</span>
          <span className="portfolio-advisor__count">{hit}</span>
          <span className="portfolio-advisor__group-hint">
            {hit === 0
              ? `None of your ${data.etfCount} ETFs hold stocks you own directly`
              : `${hit} of your ${data.etfCount} ETFs hold stocks you also own directly`}
          </span>
          <i className="bi bi-chevron-down portfolio-advisor__group-chevron" aria-hidden />
        </summary>
        <div className="portfolio-advisor__overlap">
          <p className="portfolio-advisor__overlap-note">
            Based on each fund&apos;s top 10 holdings, so the real overlap is at least this much.
          </p>

          {data.doubleExposure.length > 0 && (
            <div className="portfolio-advisor__block">
              <h3 className="portfolio-advisor__block-title">Owned directly and through ETFs</h3>
              <ul className="portfolio-advisor__overlap-list">
                {data.doubleExposure.map((d) => (
                  <li key={d.symbol}>
                    <span className="portfolio-advisor__symbol">{d.symbol}</span>
                    <span className="portfolio-advisor__overlap-text">
                      also in {d.viaEtfs.map((v) => `${v.symbol} (${pctText(v.weightPct)})`).join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.etfs.length > 0 && (
            <div className="portfolio-advisor__block">
              <h3 className="portfolio-advisor__block-title">By ETF</h3>
              <ul className="portfolio-advisor__overlap-list">
                {data.etfs.map((e) => (
                  <li key={e.symbol}>
                    <span className="portfolio-advisor__symbol">{e.symbol}</span>
                    <span className="portfolio-advisor__overlap-text">
                      {pctText(e.overlapPct)} of the fund is in {e.overlaps.map((o) => `${o.symbol} (${pctText(o.weightPct)})`).join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
              {data.etfsWithoutOverlap.length > 0 && (
                <p className="portfolio-advisor__overlap-note">No overlap: {data.etfsWithoutOverlap.join(", ")}.</p>
              )}
            </div>
          )}

          {data.etfPairs.length > 0 && (
            <div className="portfolio-advisor__block">
              <h3 className="portfolio-advisor__block-title">ETFs that overlap each other</h3>
              <ul className="portfolio-advisor__overlap-list">
                {data.etfPairs.map((p) => (
                  <li key={`${p.a}-${p.b}`}>
                    <span className="portfolio-advisor__symbol">
                      {p.a} + {p.b}
                    </span>
                    <span className="portfolio-advisor__overlap-text">
                      share {p.shared.map((x) => x.ticker).join(", ")} (overlap of about {pctText(p.sharedPct)})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

/**
 * Portfolio Advisor: a manual AI review of everything the user has marked Own or Hold. One click starts it; the
 * pyworker on the Mac does the work (about ten minutes for a few dozen holdings) and the result appears here.
 */
export default function PortfolioAdvisor({ allowed }: { allowed: boolean }) {
  // null = an entitled account still loading; free accounts are known from the start.
  const [access, setAccess] = useState<boolean | null>(allowed ? null : false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [holdingCount, setHoldingCount] = useState<number | null>(null);
  const [etfOverlap, setEtfOverlap] = useState<EtfOverlapResult | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/portfolio-advisor");
    if (!r.ok) return null;
    const data: { access: boolean; holdingCount: number; latest: Review | null; etfOverlap?: EtfOverlapResult | null } = await r.json();
    setAccess(data.access);
    setEtfOverlap(data.etfOverlap ?? null);
    setHoldingCount(data.holdingCount);
    setReview(data.latest);
    return data.latest;
  }, []);

  useEffect(() => {
    fetch("/api/portfolio-advisor")
      .then((r) => (r.ok ? (r.json() as Promise<{ access: boolean; holdingCount: number; latest: Review | null; etfOverlap?: EtfOverlapResult | null }>) : null))
      .then((data) => {
        if (!data) return setLoadFailed(true);
        setAccess(data.access);
        setEtfOverlap(data.etfOverlap ?? null);
        setHoldingCount(data.holdingCount);
        setReview(data.latest);
      })
      .catch(() => setLoadFailed(true));
  }, []);

  const running = review?.status === "pending" || review?.status === "processing";

  useEffect(() => {
    if (!running) return;
    pollRef.current = setInterval(() => void load().catch(() => {}), POLL_MS);
    return () => {
      if (pollRef.current !== null) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [running, load]);

  const start = async () => {
    if (starting || running) return;
    setStarting(true);
    setError(null);
    try {
      const r = await fetch("/api/portfolio-advisor", { method: "POST" });
      const data = await r.json();
      if (!r.ok) {
        setError(data.message ?? "Could not start the review.");
        if (data.request) setReview(data.request);
        return;
      }
      setReview(data);
    } finally {
      setStarting(false);
    }
  };

  if (access === null) {
    // Same header layout as the real row, so nothing moves when the review arrives.
    return (
      <section className="card glass-card portfolio-advisor" aria-busy={!loadFailed} aria-label="Portfolio Advisor">
        <div className="portfolio-advisor__header portfolio-advisor__header--static">
          <i className="bi bi-stars portfolio-advisor__ai" aria-hidden />
          <span className="portfolio-advisor__title">Portfolio Advisor</span>
          <span className="portfolio-advisor__peek" role="status">
            {loadFailed ? (
              "Couldn't load. Reload the page to try again."
            ) : (
              <>
                <span className="skel portfolio-advisor__skel" aria-hidden />
                <span className="visually-hidden">Loading Portfolio Advisor…</span>
              </>
            )}
          </span>
          <i className="bi bi-chevron-down portfolio-advisor__chevron" style={{ visibility: "hidden" }} aria-hidden />
        </div>
      </section>
    );
  }
  if (access === false) {
    return (
      <section className="card glass-card portfolio-advisor portfolio-advisor--locked" aria-labelledby="portfolio-advisor-title">
        <h2 className="portfolio-advisor__title" id="portfolio-advisor-title">
          Portfolio Advisor
        </h2>
        <span className="portfolio-advisor__peek">Part of the Pro tier</span>
      </section>
    );
  }

  const result = review?.status === "complete" ? review.result : null;
  const nothingToReview = holdingCount === 0;
  const errored = review?.status === "error";

  const counts = (a: AdvisorAction) => result?.holdings.filter((h) => h.action === a).length ?? 0;
  let peek = "Not run yet";
  if (nothingToReview) peek = "Nothing marked Own or Hold yet";
  else if (errored) peek = "The last review didn't finish";
  else if (result) {
    const sell = counts("CONSIDER_SELLING");
    const watch = counts("WATCH");
    peek = [sell ? `${sell} to consider selling` : "", watch ? `${watch} to watch` : ""].filter(Boolean).join(" · ") || "All holdings look fine";
    if (review?.stale) peek += " · holdings changed";
  }

  const total = result?.holdings.length ?? 0;
  const parts = (["CONSIDER_SELLING", "WATCH", "KEEP"] as AdvisorAction[]).map((a, i) => ({
    key: a,
    n: counts(a),
    tone: (["sell", "watch", "keep"] as const)[i],
    label: ["worth considering selling", "to watch", "to keep"][i],
  }));

  return (
    <section className="card glass-card portfolio-advisor" aria-labelledby="portfolio-advisor-title">
      <button
        type="button"
        className="portfolio-advisor__header"
        aria-expanded={open}
        aria-controls="portfolio-advisor-body"
        onClick={() => setOpen((v) => !v)}
      >
        <i className="bi bi-stars portfolio-advisor__ai" aria-hidden />
        <span className="portfolio-advisor__title" id="portfolio-advisor-title">
          Portfolio Advisor
        </span>
        <span className="portfolio-advisor__peek">
          {running ? (
            <>
              <span className="portfolio-advisor__spinner" aria-hidden />
              Reviewing…
            </>
          ) : (
            peek
          )}
        </span>
        <i className={`bi ${open ? "bi-chevron-up" : "bi-chevron-down"} portfolio-advisor__chevron`} aria-hidden />
      </button>

      {open && (
        <div className="portfolio-advisor__body" id="portfolio-advisor-body">
          <div className="portfolio-advisor__top">
            <p className="portfolio-advisor__sub">Reviews your Own and Hold items against their industries and the economy.</p>
            <button
              type="button"
              className="portfolio-advisor__run"
              onClick={start}
              disabled={starting || running || nothingToReview || holdingCount === null}
            >
              <i className="bi bi-stars" aria-hidden />
              {running ? "Reviewing…" : result || errored ? "Review again" : "Run review"}
            </button>
          </div>

          {running && (
            <p className="portfolio-advisor__status" role="status">
              Reviewing {holdingCount ?? "your"} holdings. This usually takes around ten minutes, and you can leave this page.
            </p>
          )}
          {!running && errored && (
            <p className="portfolio-advisor__status is-error">{review?.errorMessage || "The review did not finish. Please try again."}</p>
          )}
          {error && <p className="portfolio-advisor__status is-error">{error}</p>}

          {result && !running && (
            <div className="portfolio-advisor__result">
              <div className="portfolio-advisor__overview">
                <p className="portfolio-advisor__meta">
                  Reviewed {when(review?.completedAt)} · {result.holdingCount} holdings · {minutes(result.durationSeconds)}
                  {review?.stale && <span className="portfolio-advisor__stale"> · Your holdings have changed since this review</span>}
                </p>
                <p className="portfolio-advisor__summary">{result.summary}</p>
                {total > 0 && (
                  <>
                    <div className="portfolio-advisor__split" role="img" aria-label={parts.map((p) => `${p.n} ${p.label}`).join(", ")}>
                      {parts.map((p) =>
                        p.n > 0 ? <span key={p.key} className={`portfolio-advisor__split-seg is-${p.tone}`} style={{ flexGrow: p.n }} /> : null,
                      )}
                    </div>
                    <ul className="portfolio-advisor__legend">
                      {parts.map((p) => (
                        <li key={p.key}>
                          <span className={`portfolio-advisor__dot is-${p.tone}`} aria-hidden />
                          <strong>{p.n}</strong> {p.label}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              {result.observations.length > 0 && (
                <div className="portfolio-advisor__block">
                  <h3 className="portfolio-advisor__block-title">Worth knowing</h3>
                  <ul className="portfolio-advisor__observations">
                    {result.observations.map((o, i) => (
                      <li key={i}>{o}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="portfolio-advisor__groups">
                {GROUPS.map((g) => {
                  const items = result.holdings.filter((h) => h.action === g.action);
                  if (items.length === 0) return null;
                  return (
                    <details key={g.action} className="portfolio-advisor__group" open={g.openByDefault}>
                      <summary>
                        <span className={`portfolio-advisor__dot is-${g.tone}`} aria-hidden />
                        <span className="portfolio-advisor__group-title">{g.title}</span>
                        <span className="portfolio-advisor__count">{items.length}</span>
                        <span className="portfolio-advisor__group-hint">{g.hint}</span>
                        <i className="bi bi-chevron-down portfolio-advisor__group-chevron" aria-hidden />
                      </summary>
                      <ul className="portfolio-advisor__list">
                        {items.map((h) => (
                          <HoldingRow key={h.symbol} h={h} />
                        ))}
                      </ul>
                    </details>
                  );
                })}
              </div>

              <p className="portfolio-advisor__note">
                An assessment tool, not personalised financial advice. It draws on the app&apos;s AI assessments, the industry and
                economy assessments, and your position details.
              </p>
            </div>
          )}

          {etfOverlap && !running && <EtfOverlapSection data={etfOverlap} />}
        </div>
      )}
    </section>
  );
}
