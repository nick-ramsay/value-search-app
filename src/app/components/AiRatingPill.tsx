"use client";

import { useEffect, useState } from "react";

type AiRatingPillProps = {
  collapseId: string;
  label: string;
  className: string;
};

/**
 * The AI rating label as a whole-pill button: clicking anywhere on it opens or
 * closes the card's AI Assessment panel (the same panel the "AI Assessment"
 * action toggles), the way the score pill opens its breakdown.
 */
export default function AiRatingPill({ collapseId, label, className }: AiRatingPillProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = document.getElementById(collapseId);
    if (!el) return;
    const onShown = () => setExpanded(true);
    const onHidden = () => setExpanded(false);
    el.addEventListener("shown.bs.collapse", onShown);
    el.addEventListener("hidden.bs.collapse", onHidden);
    return () => {
      el.removeEventListener("shown.bs.collapse", onShown);
      el.removeEventListener("hidden.bs.collapse", onHidden);
    };
  }, [collapseId]);

  return (
    <button
      type="button"
      className={`${className} stock-card__score-pill border-0 text-decoration-none`}
      data-bs-toggle="collapse"
      data-bs-target={`#${collapseId}`}
      aria-expanded={expanded}
      aria-label={`AI rating ${label}: ${expanded ? "hide" : "show"} AI assessment`}
    >
      <span className="stock-card__score-pill-label">{label}</span>
      <i
        className={`bi ${expanded ? "bi-chevron-up" : "bi-chevron-down"} stock-card__score-pill-icon`}
        aria-hidden
      />
    </button>
  );
}
