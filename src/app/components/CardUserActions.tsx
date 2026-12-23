 "use client";

import { fetchUserStockData } from "@/lib/user-stock-data-client";
import { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { buildPositionLine } from "@/lib/stock-card-display";
import CardStatusSelect from "./CardStatusSelect";
import { formatLabelName } from "@/lib/ai-rating-display";
import { sameLabel } from "@/lib/labels";
import { useLabelOptions } from "@/lib/use-label-options";

const STATUS_LABELS: Record<string, string> = {
  "": "No status",
  Avoid: "Avoid",
  Watch: "Watch",
  Queued: "Queued",
  Own: "Own",
  Hold: "Hold",
};

function formatTarget(value: number): string {
  return value % 1 === 0 ? value.toFixed(0) : value.toFixed(2);
}

/** Focus the next focusable element (input, select, button, textarea) within the container. */
function focusNextInContainer(containerId: string) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const focusable = container.querySelectorAll<HTMLElement>(
    "input:not([disabled]), select:not([disabled]), button:not([disabled]), textarea:not([disabled])",
  );
  const current = document.activeElement;
  const list = Array.from(focusable).filter((el) => el.offsetParent != null);
  const idx = list.indexOf(current as HTMLElement);
  if (idx >= 0 && idx < list.length - 1) {
    list[idx + 1].focus();
  }
}

type ClearKind = "buyTarget" | "sellTarget" | "purchasePrice";

const CLEAR_COPY: Record<ClearKind, { title: string; noun: string }> = {
  buyTarget: { title: "Delete buy target?", noun: "buy target" },
  sellTarget: { title: "Delete sell target?", noun: "sell target" },
  purchasePrice: { title: "Delete purchase price?", noun: "purchase price" },
};

type CardUserActionsProps = {
  symbol: string | undefined;
  cardId: string;
  /** Stable identifier for the underlying stock record (e.g. database _id). */
  recordId?: string;
  compact?: boolean;
  /** When set, buy/sell target distance line is portaled below the price. */
  priceContextSlotId?: string;
  /** When set, status + edit button are portaled into this element (action row). */
  actionBarSlotId?: string;
  /** When set, buy/sell target pill is portaled into this element (e.g. signals row). */
  targetPillSlotId?: string;
  /** When set, labels are portaled into this element (e.g. a row below signals). */
  labelsSlotId?: string;
  /** Current stock price (from quote); used to show fulfilled icon next to target pill. */
  currentPrice?: number;
  /** data-bs-parent selector for card-level accordion (closes other panels when this opens). */
  accordionParentId?: string;
  /** When true and this panel is open, show a small "Close" button inside the panel. */
  showInlineCloseAll?: boolean;
  /** Called when the inline "Close" is clicked (closes only this panel). */
  onCloseThisPanel?: () => void;
};

export default function CardUserActions({
  symbol,
  cardId,
  recordId,
  compact = false,
  priceContextSlotId,
  actionBarSlotId,
  targetPillSlotId,
  labelsSlotId,
  currentPrice,
  accordionParentId,
  showInlineCloseAll = false,
  onCloseThisPanel,
}: CardUserActionsProps) {
  const { data: session, status: sessionStatus } = useSession();
  const labelOptions = useLabelOptions(session?.user?.id);
  const [status, setStatus] = useState("");
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [buyTarget, setBuyTarget] = useState<number | undefined>(undefined);
  const [sellTarget, setSellTarget] = useState<number | undefined>(undefined);
  const [purchasePrice, setPurchasePrice] = useState<number | undefined>(undefined);
  const [targetSaving, setTargetSaving] = useState(false);
  const [labels, setLabels] = useState<string[]>([]);
  const [labelSaving, setLabelSaving] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Which saved number the "x" button is asking to delete (confirmation dialog open when set).
  const [pendingClear, setPendingClear] = useState<ClearKind | null>(null);

  useEffect(() => {
    if (!pendingClear) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPendingClear(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pendingClear]);
  const [expanded, setExpanded] = useState(false);
  const userActionsCollapseId = `user-actions-${cardId}`;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setMounted(true);
  }, []);

  useEffect(() => {
    const el = document.getElementById(userActionsCollapseId);
    if (!el) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setExpanded(el.classList.contains("show"));
    const onShown = () => setExpanded(true);
    const onHidden = () => setExpanded(false);
    el.addEventListener("shown.bs.collapse", onShown);
    el.addEventListener("hidden.bs.collapse", onHidden);
    return () => {
      el.removeEventListener("shown.bs.collapse", onShown);
      el.removeEventListener("hidden.bs.collapse", onHidden);
    };
  }, [userActionsCollapseId]);

  useEffect(() => {
    if (sessionStatus !== "authenticated" || !symbol) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: the loading flag is set before the async request it guards; deriving it from keyed request state is a larger refactor
    setStatusLoading(true);
    let cancelled = false;
    fetchUserStockData(symbol)
      .then((loaded) =>
        loaded ?? {
          status: "",
          comments: [],
          buyTarget: undefined,
          sellTarget: undefined,
          labels: [] as string[],
        },
      )
      .then((data) => {
        if (!cancelled) {
          setStatus(data.status ?? "");
          setBuyTarget(data.buyTarget != null ? Number(data.buyTarget) : undefined);
          setSellTarget(data.sellTarget != null ? Number(data.sellTarget) : undefined);
          setPurchasePrice(data.purchasePrice != null ? Number(data.purchasePrice) : undefined);
          const serverLabels: string[] = Array.isArray(data.labels)
            ? data.labels.filter((l: unknown): l is string => typeof l === "string")
            : [];
          setLabels(serverLabels);
          setStatusLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("");
          setStatusLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionStatus, symbol]);

  const saveTarget = useCallback(
    (field: "buyTarget" | "sellTarget" | "purchasePrice", value: number | null) => {
      if (!symbol) return;
      setTargetSaving(true);
      fetch("/api/user-stock-data", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, [field]: value }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (field === "buyTarget") {
            setBuyTarget(data?.buyTarget != null ? Number(data.buyTarget) : undefined);
          } else if (field === "purchasePrice") {
            setPurchasePrice(data?.purchasePrice != null ? Number(data.purchasePrice) : undefined);
          } else {
            setSellTarget(data?.sellTarget != null ? Number(data.sellTarget) : undefined);
          }
        })
        .finally(() => setTargetSaving(false));
    },
    [symbol],
  );

  const saveLabels = useCallback(
    (next: string[]) => {
      if (!symbol) return;
      const normalized = Array.from(
        new Set(
          next.map((l) => l.trim()).filter((l) => l.length > 0),
        ),
      );
      // Optimistic update
      setLabels(normalized);
      setLabelSaving(true);
      fetch("/api/user-stock-data", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, labels: normalized }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const fromServerLabels: string[] =
            data && Array.isArray(data.labels)
              ? data.labels.filter(
                  (l: unknown): l is string => typeof l === "string",
                )
              : [];
          if (fromServerLabels.length > 0) {
            setLabels(fromServerLabels);
          }
        })
        .finally(() => setLabelSaving(false));
    },
    [symbol],
  );

  // The account's labels, plus any this stock still carries that were since removed from the list.
  const labelChoices = [
    ...(labelOptions ?? []),
    ...labels.filter((l) => !(labelOptions ?? []).some((o) => sameLabel(o, l))),
  ];

  // Skeleton for the position line (Own/Hold purchase price + % change), holding its space
  // while we don't yet know whether the card has one.
  const positionPlaceholder = (
    <div className="stock-card__position-line stock-card__position-line--loading" aria-hidden>
      <span className="stock-card__ledger-label">
        <span className="skel skel--ledger-bar" />
      </span>
      <span className="skel skel--position-text" />
      <span className="skel skel--position-pill" />
    </div>
  );

  if (!symbol || sessionStatus === "unauthenticated") return null;

  // The session is still being resolved (first paint on any page): keep the line's space
  // reserved right away, instead of waiting for the saved-status request to start.
  if (sessionStatus !== "authenticated") {
    const loadingSlotEl =
      mounted && priceContextSlotId && typeof document !== "undefined"
        ? document.getElementById(priceContextSlotId)
        : null;
    return loadingSlotEl ? createPortal(positionPlaceholder, loadingSlotEl) : null;
  }

  const statusLabel = (STATUS_LABELS[status] ?? status) || "No status";

  const pillStatusClass = status ? `stock-card__user-pill--${status.toLowerCase()}` : "";
  const handleStatusChangeEnd = () => setStatusUpdating(false);
  const handleStatusChange = (next: string) => {
    setStatus((prev) => {
      if (typeof window !== "undefined" && symbol) {
        window.dispatchEvent(
          new CustomEvent("portfolioStatusChange", {
            detail: {
              symbol,
              cardId,
              recordId,
              previousStatus: prev,
              nextStatus: next,
            },
          }),
        );
      }
      return next;
    });
  };

  const commitPurchasePrice = (raw: string) => {
    const trimmed = raw.trim();
    const num = trimmed === "" ? null : parseFloat(trimmed);
    if (num !== null && !Number.isNaN(num) && num > 0) {
      if (num === purchasePrice) return;
      setPurchasePrice(num);
      saveTarget("purchasePrice", num);
    } else if (trimmed === "" && purchasePrice !== undefined) {
      setPurchasePrice(undefined);
      saveTarget("purchasePrice", null);
    }
  };

  const showBuyTargetInput = status === "Avoid" || status === "Watch" || status === "Queued";
  const showSellTargetInput = status === "Own" || status === "Hold";
  const showStatusLoader = statusLoading || statusUpdating;
  const showTargetPill =
    (showBuyTargetInput && buyTarget != null && buyTarget > 0) ||
    (showSellTargetInput && sellTarget != null && sellTarget > 0);

  const buyFulfilled =
    showBuyTargetInput &&
    buyTarget != null &&
    typeof currentPrice === "number" &&
    !Number.isNaN(currentPrice) &&
    currentPrice < buyTarget;
  const sellFulfilled =
    showSellTargetInput &&
    sellTarget != null &&
    typeof currentPrice === "number" &&
    !Number.isNaN(currentPrice) &&
    currentPrice > sellTarget;
  const targetFulfilled = buyFulfilled || sellFulfilled;

  const fulfilledLabel = buyFulfilled
    ? `Buy target fulfilled (price below $${formatTarget(buyTarget ?? 0)})`
    : sellFulfilled
      ? `Sell target fulfilled (price above $${formatTarget(sellTarget ?? 0)})`
      : "";

  const targetPillContent = showTargetPill ? (
    <span
      className={`badge stock-card__target-pill stock-card__target-pill--${showBuyTargetInput ? "buy" : "sell"}${targetFulfilled ? " stock-card__target-pill--fulfilled" : ""}`}
      aria-label={targetFulfilled ? fulfilledLabel : showBuyTargetInput ? `Buy target: $${formatTarget(buyTarget ?? 0)}` : `Sell target: $${formatTarget(sellTarget ?? 0)}`}
      title={targetFulfilled ? fulfilledLabel : undefined}
    >
      <i className="bi bi-bullseye" aria-hidden />
      {showBuyTargetInput ? `Buy @ $${formatTarget(buyTarget ?? 0)}` : `Sell @ $${formatTarget(sellTarget ?? 0)}`}
      {targetFulfilled ? (
        <i className="bi bi-check-circle-fill stock-card__target-pill-tick" aria-hidden />
      ) : null}
    </span>
  ) : null;

  const labelsInlineContent =
    labels.length > 0 ? (
      <div className="stock-card__labels-inline">
        {labels.map((name) => (
          <span key={name} className="stock-card__label-pill">
            <i className="bi bi-tag-fill stock-card__label-pill-icon" aria-hidden />
            <span className="stock-card__label-pill-text">{formatLabelName(name)}</span>
          </span>
        ))}
      </div>
    ) : null;

  // Shown only until the fetch above resolves — once it does, labelsInlineContent
  // takes over if there are labels, otherwise both stay null (same as today's
  // "no labels" state), so this never lingers for a symbol with none set.
  const labelsPlaceholderContent = statusLoading ? (
    <div className="stock-card__labels-inline">
      <span className="skel skel--label-pill" />
      <span className="skel skel--label-pill skel--label-pill-narrow" />
    </div>
  ) : null;

  const targetPillSlotEl =
    mounted && targetPillSlotId && typeof document !== "undefined"
      ? document.getElementById(targetPillSlotId)
      : null;

  const labelsSlotEl =
    mounted && labelsSlotId && typeof document !== "undefined"
      ? document.getElementById(labelsSlotId)
      : null;

  const priceContextSlotEl =
    mounted && priceContextSlotId && typeof document !== "undefined"
      ? document.getElementById(priceContextSlotId)
      : null;

  const position = buildPositionLine(currentPrice, status, purchasePrice);

  const clearSaved = (kind: ClearKind) => {
    if (kind === "buyTarget") setBuyTarget(undefined);
    else if (kind === "sellTarget") setSellTarget(undefined);
    else setPurchasePrice(undefined);
    saveTarget(kind, null);
  };

  const savedValueFor = (kind: ClearKind) =>
    kind === "buyTarget" ? buyTarget : kind === "sellTarget" ? sellTarget : purchasePrice;

  // The "x" asks first when there is a saved number to lose; with nothing saved it just clears.
  const requestClear = (kind: ClearKind) => {
    if (targetSaving) return;
    const saved = savedValueFor(kind);
    if (saved != null && saved > 0) setPendingClear(kind);
    else clearSaved(kind);
  };

  const confirmClear = () => {
    if (!pendingClear) return;
    clearSaved(pendingClear);
    setPendingClear(null);
  };

  const clearConfirmDialog =
    pendingClear && mounted && typeof document !== "undefined"
      ? createPortal(
          <>
            <div
              className="status-confirm-backdrop"
              onClick={() => setPendingClear(null)}
              aria-hidden="true"
            />
            <div
              className="status-confirm-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={`clear-confirm-title-${cardId}`}
            >
              <div className="status-confirm-dialog__header">
                <h5 className="status-confirm-dialog__title" id={`clear-confirm-title-${cardId}`}>
                  {CLEAR_COPY[pendingClear].title}
                </h5>
                <button
                  type="button"
                  className="status-confirm-dialog__close"
                  onClick={() => setPendingClear(null)}
                  aria-label="Cancel"
                >
                  <i className="bi bi-x" aria-hidden />
                </button>
              </div>
              <p className="status-confirm-dialog__hint">
                This removes the saved {CLEAR_COPY[pendingClear].noun} of $
                {formatTarget(savedValueFor(pendingClear) ?? 0)}
                {symbol ? ` for ${symbol}` : ""}.
              </p>
              <div className="status-confirm-dialog__footer">
                <button
                  type="button"
                  className="status-confirm-dialog__cancel"
                  onClick={() => setPendingClear(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="status-confirm-dialog__confirm"
                  onClick={confirmClear}
                  autoFocus
                >
                  Delete
                </button>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  // Own/Hold only: the second row of the price "ledger" (Price / Bought). The purchase price
  // sits in the same value column as the current price, then the % change as a small tinted
  // pill (the same pill language as the rating and trend labels).
  const priceContextContent = position ? (
    <p
      className={`stock-card__position-line stock-card__position-line--${position.tone} mb-0`}
      aria-label={position.ariaLabel}
      title={`Purchased at $${position.paid}`}
    >
      <span className="stock-card__ledger-label" aria-hidden>
        Bought
      </span>
      <span className="stock-card__position-line__paid">${position.paid}</span>
      <span className="stock-card__position-line__gain">
        {position.tone !== "flat" ? (
          <i
            className={`bi ${position.tone === "gain" ? "bi-caret-up-fill" : "bi-caret-down-fill"}`}
            aria-hidden
          />
        ) : null}
        {position.pct}
      </span>
    </p>
  ) : null;

  // Holds the second ledger row's space while the saved status is still loading, so cards
  // don't jump when an Own/Hold card's row arrives (it goes away as soon as the load resolves,
  // whether or not there is a row to show).
  const priceContextPlaceholder = statusLoading ? positionPlaceholder : null;

  const actionBarContent = (
    <div className="stock-card__user-actions-row">
      {!targetPillSlotId && targetPillContent}
      <button
        type="button"
        className={`stock-card__user-pill stock-card__user-pill-trigger ${pillStatusClass}`}
        data-bs-toggle="collapse"
        data-bs-target={`#${userActionsCollapseId}`}
        aria-expanded={expanded}
        aria-controls={userActionsCollapseId}
        aria-label={status ? `Portfolio status: ${statusLabel}. Change status, targets and labels` : "Add to portfolio"}
        title={status ? "Change status, targets and labels" : "Add to portfolio"}
        disabled={showStatusLoader}
      >
      {showStatusLoader ? (
        <span className="stock-card__status-loading" aria-hidden="true">
          <span
            className="spinner-border spinner-border-sm"
            role="status"
            aria-label={statusUpdating ? "Saving status" : "Loading status"}
          >
            <span className="visually-hidden">
              {statusUpdating ? "Saving Status" : "Loading Status"}
            </span>
          </span>
        </span>
      ) : (
          <>
            {status ? (
              <span className="stock-card__action-label" aria-hidden>
                {statusLabel}
              </span>
            ) : (
              <>
                <i className="bi bi-plus-lg stock-card__action-icon stock-card__action-icon--keep" aria-hidden />
                <span className="stock-card__action-label">Portfolio</span>
              </>
            )}
            <i
              className={`bi ${expanded ? "bi-chevron-up" : "bi-chevron-down"} stock-card__action-chevron`}
              aria-hidden
            />
          </>
        )}
      </button>
    </div>
  );

  const collapseContent = (
    <div
      id={userActionsCollapseId}
      className="collapse stock-card__panel stock-card__panel--portfolio"
      aria-label="Your Position"
      data-bs-parent={accordionParentId}
    >
      <div className="stock-card__panel-inner">
        <div className="stock-card__close-all-inline-wrap">
          <span className="stock-card__panel-heading">Your Position</span>
          {showInlineCloseAll && onCloseThisPanel && (
            <button
              type="button"
              className="stock-card__panel-close-btn"
              onClick={onCloseThisPanel}
              aria-label="Close this section"
            >
              <i className="bi bi-chevron-up" aria-hidden />
            </button>
          )}
        </div>
        <div className="stock-card__user-form">
          <CardStatusSelect
            symbol={symbol}
            compact={compact}
            initialStatus={status}
            onStatusChange={handleStatusChange}
            currentPrice={currentPrice}
            purchasePrice={purchasePrice}
            onPurchasePriceChange={setPurchasePrice}
            onStatusUpdateStart={() => setStatusUpdating(true)}
            onStatusUpdateEnd={handleStatusChangeEnd}
          />
        </div>
        {showBuyTargetInput ? (
          <div className="stock-card__user-form stock-card__user-form--target">
            <label htmlFor={`buy-target-${cardId}`} className="stock-card__user-label">
              Buy target            </label>
            <div className="stock-card__target-row">
              <div className="stock-card__target-input-wrap">
                <span className="stock-card__target-input-prefix" aria-hidden="true">
                  $
                </span>
                <input
                  key={`buy-${cardId}-${buyTarget ?? "empty"}`}
                  id={`buy-target-${cardId}`}
                  type="number"
                  step="0.01"
                  min="0"
                  className="stock-card__target-input"
                  placeholder="Price to buy"
                  defaultValue={
                    buyTarget != null && buyTarget > 0 ? String(buyTarget) : ""
                  }
                  disabled={targetSaving}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === "" ? null : parseFloat(raw);
                    if (num !== null && !Number.isNaN(num) && num > 0) {
                      setBuyTarget(num);
                      saveTarget("buyTarget", num);
                    } else if (raw === "") {
                      setBuyTarget(undefined);
                      saveTarget("buyTarget", null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const raw = (e.target as HTMLInputElement).value.trim();
                    const num = raw === "" ? null : parseFloat(raw);
                    if (num !== null && !Number.isNaN(num) && num > 0) {
                      setBuyTarget(num);
                      saveTarget("buyTarget", num);
                    } else if (raw === "") {
                      setBuyTarget(undefined);
                      saveTarget("buyTarget", null);
                    }
                    focusNextInContainer(userActionsCollapseId);
                  }}
                  aria-label="Buy target price in dollars"
                />
              </div>
              <button
                type="button"
                className="stock-card__target-clear-btn"
                onClick={() => requestClear("buyTarget")}
                disabled={targetSaving}
                aria-label="Clear buy target"
                title="Clear buy target"
              >
                <i className="bi bi-x-lg" aria-hidden />
              </button>
            </div>
          </div>
        ) : null}
        {showSellTargetInput ? (
          <div className="stock-card__user-form stock-card__user-form--target">
            <label htmlFor={`purchase-price-${cardId}`} className="stock-card__user-label">
              Purchase price
            </label>
            <div className="stock-card__target-row">
              <div className="stock-card__target-input-wrap">
                <span className="stock-card__target-input-prefix" aria-hidden="true">
                  $
                </span>
                <input
                  key={`purchase-${cardId}-${purchasePrice ?? "empty"}`}
                  id={`purchase-price-${cardId}`}
                  type="number"
                  step="0.01"
                  min="0"
                  className="stock-card__target-input"
                  placeholder="Price you paid"
                  defaultValue={
                    purchasePrice != null && purchasePrice > 0 ? String(purchasePrice) : ""
                  }
                  disabled={targetSaving}
                  onBlur={(e) => commitPurchasePrice(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    commitPurchasePrice((e.target as HTMLInputElement).value);
                    focusNextInContainer(userActionsCollapseId);
                  }}
                  aria-label="Purchase price in dollars"
                />
              </div>
              <button
                type="button"
                className="stock-card__target-clear-btn"
                onClick={() => requestClear("purchasePrice")}
                disabled={targetSaving}
                aria-label="Clear purchase price"
                title="Clear purchase price"
              >
                <i className="bi bi-x-lg" aria-hidden />
              </button>
            </div>
          </div>
        ) : null}
        {showSellTargetInput ? (
          <div className="stock-card__user-form stock-card__user-form--target">
            <label htmlFor={`sell-target-${cardId}`} className="stock-card__user-label">
              Sell target            </label>
            <div className="stock-card__target-row">
              <div className="stock-card__target-input-wrap">
                <span className="stock-card__target-input-prefix" aria-hidden="true">
                  $
                </span>
                <input
                  key={`sell-${cardId}-${sellTarget ?? "empty"}`}
                  id={`sell-target-${cardId}`}
                  type="number"
                  step="0.01"
                  min="0"
                  className="stock-card__target-input"
                  placeholder="Price to sell"
                  defaultValue={
                    sellTarget != null && sellTarget > 0 ? String(sellTarget) : ""
                  }
                  disabled={targetSaving}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === "" ? null : parseFloat(raw);
                    if (num !== null && !Number.isNaN(num) && num > 0) {
                      setSellTarget(num);
                      saveTarget("sellTarget", num);
                    } else if (raw === "") {
                      setSellTarget(undefined);
                      saveTarget("sellTarget", null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const raw = (e.target as HTMLInputElement).value.trim();
                    const num = raw === "" ? null : parseFloat(raw);
                    if (num !== null && !Number.isNaN(num) && num > 0) {
                      setSellTarget(num);
                      saveTarget("sellTarget", num);
                    } else if (raw === "") {
                      setSellTarget(undefined);
                      saveTarget("sellTarget", null);
                    }
                    focusNextInContainer(userActionsCollapseId);
                  }}
                  aria-label="Sell target price in dollars"
                />
              </div>
              <button
                type="button"
                className="stock-card__target-clear-btn"
                onClick={() => requestClear("sellTarget")}
                disabled={targetSaving}
                aria-label="Clear sell target"
                title="Clear sell target"
              >
                <i className="bi bi-x-lg" aria-hidden />
              </button>
            </div>
          </div>
        ) : null}
        <div className="stock-card__user-form stock-card__user-form--labels">
          <span className="stock-card__user-label">
            Labels
            <Link href="/account" className="stock-card__labels-manage">
              Manage
            </Link>
          </span>
          <div
            className={`label-toggle-group${labelSaving ? " label-toggle-group--saving" : ""}`}
            role="group"
            aria-label="Labels"
          >
            {labelChoices.map((name) => {
              const active = labels.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  className={`label-toggle-btn${active ? " label-toggle-btn--active" : ""}`}
                  onClick={() => {
                    if (labelSaving) return;
                    const next = active
                      ? labels.filter((l) => l !== name)
                      : [...labels, name];
                    saveLabels(next);
                  }}
                  disabled={labelSaving}
                  aria-pressed={active}
                  aria-label={active ? `Remove label ${name}` : `Add label ${name}`}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  if (!actionBarSlotId) {
    return (
      <div className="stock-card__user">
        {targetPillSlotId &&
          targetPillSlotEl &&
          targetPillContent &&
          createPortal(targetPillContent, targetPillSlotEl)}
        {labelsSlotEl &&
          (labelsInlineContent || labelsPlaceholderContent) &&
          createPortal(labelsInlineContent ?? labelsPlaceholderContent, labelsSlotEl)}
        {actionBarContent}
        {collapseContent}
        {clearConfirmDialog}
      </div>
    );
  }

  const slotEl = mounted && typeof document !== "undefined" ? document.getElementById(actionBarSlotId) : null;

  return (
    <>
      {priceContextSlotEl &&
        (priceContextContent ?? priceContextPlaceholder) &&
        createPortal(priceContextContent ?? priceContextPlaceholder, priceContextSlotEl)}
      {targetPillSlotEl &&
        targetPillContent &&
        createPortal(targetPillContent, targetPillSlotEl)}
      {labelsSlotEl &&
        (labelsInlineContent || labelsPlaceholderContent) &&
        createPortal(labelsInlineContent ?? labelsPlaceholderContent, labelsSlotEl)}
      {slotEl && createPortal(actionBarContent, slotEl)}
      {collapseContent}
      {clearConfirmDialog}
    </>
  );
}
