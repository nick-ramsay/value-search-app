"use client";

import { useId, useState } from "react";

type AiRatingPillProps = {
  label: string;
  className: string;
  /** Compact "Dec 5, 10:03 AM" of the latest AI assessment (empty when unknown). */
  updatedCompact?: string;
  /** Full timestamp, shown as the tooltip. */
  updatedFull?: string;
  /** ISO timestamp for the <time> element. */
  updatedIso?: string;
};

/**
 * The AI rating label. Tapping it reveals when the rating was last updated, right beside it,
 * the same way the clock on the price row reveals the quote time. (The AI Assessment panel is
 * opened by the "AI" action below the card, not by this pill.)
 */
export default function AiRatingPill({ label, className, updatedCompact, updatedFull, updatedIso }: AiRatingPillProps) {
  const [showDate, setShowDate] = useState(false);
  const dateId = useId();

  if (!updatedCompact) {
    return (
      <span className={`${className} stock-card__score-pill border-0 text-decoration-none`}>
        <span className="stock-card__score-pill-label">{label}</span>
      </span>
    );
  }

  return (
    <span className="stock-card__rating-group">
      <button
        type="button"
        className={`${className} stock-card__score-pill border-0 text-decoration-none`}
        onClick={() => setShowDate((v) => !v)}
        aria-expanded={showDate}
        aria-controls={showDate ? dateId : undefined}
        aria-label={`AI rating ${label}: ${showDate ? "hide" : "show"} when it was last updated`}
      >
        <span className="stock-card__score-pill-label">{label}</span>
        <i
          className={`bi ${showDate ? "bi-chevron-up" : "bi-chevron-down"} stock-card__score-pill-icon`}
          aria-hidden
        />
      </button>
      {showDate ? (
        <time id={dateId} className="stock-card__rating-date" dateTime={updatedIso} title={`Latest assessment: ${updatedFull}`}>
          {updatedCompact}
        </time>
      ) : null}
    </span>
  );
}
