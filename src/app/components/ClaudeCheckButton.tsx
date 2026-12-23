"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import ClaudeMark from "@/app/components/ClaudeMark";
import { getRatingBadgeClass } from "@/lib/ai-rating-display";
import { useIsClient } from "@/lib/local-time";

type Section = { key: string; label: string; text: string };

type CheckRequest = {
  id: string;
  symbol: string;
  status: "pending" | "processing" | "complete" | "error";
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  claudeRating: string | null;
  claudeSections: Section[] | null;
  claudeModel: string | null;
  ollamaRating: string | null;
  ollamaSections: Section[] | null;
  ollamaAssessedAt: string | null;
  durationSeconds: number | null;
};

const POLL_INTERVAL_MS = 3000;

function when(iso: string | null) {
  if (!iso) return "unknown";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unknown" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function modelName(alias: string | null) {
  if (!alias) return "Claude";
  return `Claude ${alias.charAt(0).toUpperCase()}${alias.slice(1)}`;
}

const RATING_ORDER = ["STRONG BUY", "BUY", "NEUTRAL", "SELL", "STRONG SELL"];

/** How Claude's rating sits relative to valuesearch's: more cautious, less cautious, or the same. */
function verdictText(vs: string | null, claude: string | null) {
  if (!vs || !claude) return null;
  const steps = RATING_ORDER.indexOf(claude.toUpperCase()) - RATING_ORDER.indexOf(vs.toUpperCase());
  if (Number.isNaN(steps)) return null;
  if (steps === 0) return { tone: "agree", text: "Claude agrees with the valuesearch rating." };
  const n = Math.abs(steps);
  return {
    tone: "differ",
    text: `Claude is more ${steps > 0 ? "cautious" : "optimistic"}, ${n} step${n === 1 ? "" : "s"} ${steps > 0 ? "lower" : "higher"}.`,
  };
}

/** The two assessments' written sections lined up by section, so each can be read against the other. */
function alignSections(a: Section[] | null, b: Section[] | null) {
  const rows: { key: string; label: string; left?: string; right?: string }[] = [];
  const byKey = new Map<string, number>();
  for (const [side, list] of [["left", a], ["right", b]] as const) {
    for (const sec of list ?? []) {
      let i = byKey.get(sec.key);
      if (i === undefined) {
        i = rows.length;
        byKey.set(sec.key, i);
        rows.push({ key: sec.key, label: sec.label });
      }
      rows[i][side] = sec.text;
    }
  }
  return rows;
}

/**
 * Admin-only "Claude Check", next to the manual refresh button: runs the stock's assessment prompt
 * through Claude (on the Mac, via value-search-pyworker's claude_check.py) so the Ollama assessment can
 * be compared with Claude's before acting on it. Click once to run; when it finishes the button shows the
 * outcome (a red ! if Claude disagrees) and a click opens the comparison. Read-only: nothing about the stored assessment changes.
 */
export default function ClaudeCheckButton({
  symbol,
  currentRating,
}: {
  symbol: string;
  /** The rating valuesearch currently shows for this stock; Claude's is compared against it. */
  currentRating?: string | null;
}) {
  const { data: session, status: sessionStatus } = useSession();
  const isAdmin = sessionStatus === "authenticated" && session?.user?.role === "admin";

  const [latest, setLatest] = useState<CheckRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [open, setOpen] = useState(false);
  const mounted = useIsClient();
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchLatest = useCallback(async () => {
    const r = await fetch(`/api/admin/claude-check?symbol=${encodeURIComponent(symbol)}`);
    if (!r.ok) return null;
    const data: { latestRequest: CheckRequest | null } = await r.json();
    setLatest(data.latestRequest);
    return data.latestRequest;
  }, [symbol]);

  useEffect(() => {
    if (!isAdmin) return;
    fetch(`/api/admin/claude-check?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ latestRequest: CheckRequest | null }>) : null))
      .then((data) => data && setLatest(data.latestRequest))
      .catch(() => {});
  }, [isAdmin, symbol]);

  const inFlight = latest?.status === "pending" || latest?.status === "processing";

  useEffect(() => {
    if (!inFlight) return;
    pollRef.current = setInterval(async () => {
      await fetchLatest().catch(() => null);
    }, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current !== null) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [inFlight, fetchLatest]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!isAdmin) return null;

  const start = async () => {
    if (submitting || inFlight) return;
    setSubmitting(true);
    try {
      const r = await fetch("/api/admin/claude-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol }),
      });
      const data = await r.json();
      if (!r.ok) {
        setLatest(
          data.request ?? {
            id: "", symbol, status: "error", errorMessage: data.message ?? "Could not start the check",
            createdAt: "", completedAt: null, claudeRating: null, claudeSections: null, claudeModel: null,
            ollamaRating: null, ollamaSections: null, ollamaAssessedAt: null, durationSeconds: null,
          },
        );
        return;
      }
      setLatest(data);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (inFlight || submitting) return;
    if (latest?.status === "complete") setOpen(true);
    else void start();
  };

  const norm = (r: string | null | undefined) => (r ?? "").trim().toUpperCase();
  const valuesearchRating = currentRating || latest?.ollamaRating || null;
  const disagrees =
    latest?.status === "complete" &&
    !!latest.claudeRating &&
    !!valuesearchRating &&
    norm(latest.claudeRating) !== norm(valuesearchRating);

  const working = submitting || inFlight;
  const hasError = !working && latest?.status === "error";
  const done = !working && latest?.status === "complete";
  const title = working
    ? `Claude is checking ${symbol}…`
    : hasError
      ? `${latest?.errorMessage || "Claude check failed"} — click to try again`
      : done
        ? disagrees
          ? `Claude disagrees: ${latest?.claudeRating} vs valuesearch's ${valuesearchRating}. Click to view.`
          : `View Claude's check of ${symbol} (${latest?.claudeRating ?? ""})`
        : `Claude Check: ask Claude for a second opinion on ${symbol}`;

  const verdict = latest ? verdictText(valuesearchRating, latest.claudeRating) : null;
  const rows = latest ? alignSections(latest.ollamaSections, latest.claudeSections) : [];

  const modal =
    open && latest?.status === "complete" && mounted
      ? createPortal(
          <>
            <div
              className="modal fade show d-block score-breakdown-modal claude-check"
              role="dialog"
              aria-modal="true"
              aria-label={`Claude Check for ${symbol}`}
              onClick={() => setOpen(false)}
            >
              <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable" onClick={(e) => e.stopPropagation()}>
                <div className="modal-content">
                  <div className="modal-header">
                    <h5 className="modal-title d-flex align-items-center gap-2">
                      <ClaudeMark size={18} />
                      Claude Check
                      <span className="claude-check__symbol">{symbol}</span>
                    </h5>
                    <button type="button" className="btn-close" aria-label="Close" onClick={() => setOpen(false)} />
                  </div>
                  <div className="modal-body">
                    <div className="claude-check__ratings">
                      <div className="claude-check__rating">
                        <span className="claude-check__who">valuesearch</span>
                        {valuesearchRating ? <span className={getRatingBadgeClass(valuesearchRating)}>{valuesearchRating}</span> : <span className="claude-check__none">None</span>}
                      </div>
                      <i className="bi bi-arrow-right claude-check__arrow" aria-hidden />
                      <div className="claude-check__rating">
                        <span className="claude-check__who">{modelName(latest.claudeModel)}</span>
                        {latest.claudeRating ? <span className={getRatingBadgeClass(latest.claudeRating)}>{latest.claudeRating}</span> : <span className="claude-check__none">None</span>}
                      </div>
                    </div>
                    {verdict && <p className={`claude-check__verdict is-${verdict.tone}`}>{verdict.text}</p>}

                    <div className="claude-check__sections">
                      <div className="claude-check__pair claude-check__pair--head" aria-hidden>
                        <div className="claude-check__col-label">valuesearch</div>
                        <div className="claude-check__col-label">Claude</div>
                      </div>
                      {rows.map((r) => (
                        <section key={r.key} className="claude-check__section">
                          <h6 className="claude-check__section-label">{r.label}</h6>
                          <div className="claude-check__pair">
                            <div>
                              <div className="claude-check__col-label">valuesearch</div>
                              <p>{r.left ?? "—"}</p>
                            </div>
                            <div>
                              <div className="claude-check__col-label">Claude</div>
                              <p>{r.right ?? "—"}</p>
                            </div>
                          </div>
                        </section>
                      ))}
                    </div>

                    <footer className="claude-check__foot">
                      <span>
                        Assessed {when(latest.ollamaAssessedAt)} · Claude checked {when(latest.completedAt)}
                        {latest.durationSeconds ? ` · ${latest.durationSeconds}s` : ""}. Nothing stored was changed.
                      </span>
                      <button
                        type="button"
                        className="claude-check__again"
                        onClick={() => {
                          setOpen(false);
                          void start();
                        }}
                      >
                        <i className="bi bi-arrow-repeat" aria-hidden /> Run Again
                      </button>
                    </footer>
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-backdrop fade show" />
          </>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        className={`stock-card__refresh-btn stock-card__claude-btn${working ? " stock-card__claude-btn--working" : ""}${hasError ? " stock-card__refresh-btn--error" : ""}${done && !disagrees ? " stock-card__claude-btn--done" : ""}${disagrees ? " stock-card__claude-btn--differs" : ""}`}
        onClick={handleClick}
        disabled={working}
        aria-label={title}
        title={title}
      >
        <ClaudeMark size={15} />
        {disagrees && (
          <span className="stock-card__claude-flag" aria-hidden>
            <svg width="14" height="14" viewBox="0 0 14 14" focusable="false">
              <circle cx="7" cy="7" r="7" fill="currentColor" />
              <rect x="6.1" y="3" width="1.8" height="5.2" rx="0.9" fill="#fff" />
              <circle cx="7" cy="10.2" r="1" fill="#fff" />
            </svg>
          </span>
        )}
      </button>
      {modal}
    </>
  );
}
