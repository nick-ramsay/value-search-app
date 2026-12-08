"use client";


import { createPortal } from "react-dom";

import { useLocalTime, useIsClient } from "@/lib/local-time";

export default function NewsSummaryModalTrigger({
  modalId,
  name,
  symbol,
  summary,
  updatedAt,
  checkedAt,
}: {
  modalId: string;
  name?: string;
  symbol?: string;
  summary: string;
  updatedAt?: string;
  checkedAt?: string;
}) {
  const mounted = useIsClient();

  // The summary's generation moment, as a date in the viewer's own time zone.
  const formattedUpdatedAt = useLocalTime(updatedAt, "date");
  // When the feed was last checked; shown only if that is a different day than the summary's
  // (i.e. a later check found nothing new, so the summary is still the latest picture).
  const formattedCheckedAt = useLocalTime(checkedAt, "date");

  const modalEl = (
    <div
      className="modal fade news-summary-modal"
      id={modalId}
      tabIndex={-1}
      aria-labelledby={`${modalId}-label`}
      aria-hidden="true"
    >
      <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content">
          <div className="modal-header">
            <h5 className="modal-title" id={`${modalId}-label`}>
              {name ?? ""}{name && symbol ? " " : ""}{symbol ? `(${symbol})` : ""} — News Summary
            </h5>
            <button
              type="button"
              className="btn-close"
              data-bs-dismiss="modal"
              aria-label="Close"
            />
          </div>
          <div className="modal-body">
            <p className="news-summary-modal__text mb-0">{summary}</p>
            {formattedUpdatedAt && (
              <p className="news-summary-modal__updated mb-0">
                Updated {formattedUpdatedAt}
                {formattedCheckedAt && formattedCheckedAt !== formattedUpdatedAt
                  ? ` · Checked ${formattedCheckedAt}, nothing new`
                  : ""}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        className="stock-card__news-btn"
        data-bs-toggle="modal"
        data-bs-target={`#${modalId}`}
        aria-label={`View news summary for ${symbol ?? name ?? "this stock"}`}
        title="News summary"
      >
        <i className="bi bi-newspaper" aria-hidden />
      </button>
      {mounted && createPortal(modalEl, document.body)}
    </>
  );
}
