"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";

import { useIsClient } from "@/lib/local-time";
import {
  BOOKMARK_DESCRIPTION_MAX,
  BOOKMARK_NAME_MAX,
  normalizeSearchQuery,
  summarizeSearchQuery,
  symbolsOfQuery,
  type SearchBookmarkDto,
} from "@/lib/search-bookmarks";
import EditBookmarkDialog from "./EditBookmarkDialog";
import { useHomeNavigation } from "./HomeNavigationContext";

type Panel = "filters" | "saved";

/** Remembers which bookmark the user opened, so the toolbar can still tie the page to it after symbols change. */
const ACTIVE_BOOKMARK_KEY = "vs.activeBookmark";

/**
 * Home page search tools in one quiet bar: Filters, Saved searches and Save. Each opens its panel
 * beneath the bar inside the same card, one at a time. Filters is hidden while individual stocks
 * are selected (their criteria are ignored in that mode); the saved-search controls are for
 * signed-in users only.
 */
export default function HomeToolbar({
  filtersPanel,
  showFilters,
}: {
  filtersPanel: ReactNode;
  showFilters: boolean;
}) {
  const { status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isPending, startTransition, setSelectionSlot } = useHomeNavigation();
  const mounted = useIsClient();

  const [panel, setPanel] = useState<Panel | null>(null);
  // The filters panel clips its content while it animates open, then lets dropdown menus overflow.
  const [filtersSettled, setFiltersSettled] = useState(false);

  const [bookmarks, setBookmarks] = useState<SearchBookmarkDto[] | null>(null);

  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState<SearchBookmarkDto | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SearchBookmarkDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [rememberedId, setRememberedId] = useState<string | null>(() => {
    try {
      return typeof window !== "undefined" ? window.sessionStorage.getItem(ACTIVE_BOOKMARK_KEY) : null;
    } catch {
      return null;
    }
  });
  // What the user just asked to open, so the toolbar can show it (and that it is loading) at once.
  const [pendingNav, setPendingNav] = useState<{ kind: "bookmark"; id: string } | { kind: "filters" } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [contextError, setContextError] = useState<string | null>(null);

  const signedIn = status === "authenticated";
  const currentQuery = useMemo(() => normalizeSearchQuery(searchParams.toString()), [searchParams]);
  const count = bookmarks?.length ?? 0;

  const remember = useCallback((id: string | null) => {
    setRememberedId(id);
    try {
      if (id) window.sessionStorage.setItem(ACTIVE_BOOKMARK_KEY, id);
      else window.sessionStorage.removeItem(ACTIVE_BOOKMARK_KEY);
    } catch {
      /* private mode: the toolbar just forgets after a reload */
    }
  }, []);

  // Which bookmark the page is showing: the one whose search matches exactly, or (after symbols
  // are added/removed) the one the user opened that still shares a symbol with the page.
  const exact = bookmarks?.find((b) => b.query === currentQuery) ?? null;
  const base = exact ?? (rememberedId ? (bookmarks?.find((b) => b.id === rememberedId) ?? null) : null);
  const curSymbols = symbolsOfQuery(currentQuery);
  const baseSymbols = base ? symbolsOfQuery(base.query) : [];
  const modified =
    !!base && !exact && baseSymbols.length > 0 && curSymbols.some((s) => baseSymbols.includes(s));
  const current = exact ?? (modified ? base : null);
  const pendingBookmark =
    isPending && pendingNav?.kind === "bookmark" ? (bookmarks?.find((b) => b.id === pendingNav.id) ?? null) : null;
  const pendingFilters = isPending && pendingNav?.kind === "filters";
  // The bookmark shown on the name line: the one being opened takes over immediately.
  const shown = pendingBookmark ?? current;
  const canSave = signedIn && currentQuery.length > 0;
  // Signed-in users always get the Bookmarks tab, from the first paint (the count fills in once the
  // list has loaded), so the bar doesn't change shape a moment after the page appears.
  const hasBookmarks = signedIn;
  const openPanel: Panel | null = panel === "saved" && !hasBookmarks ? null : panel;

  useEffect(() => {
    // The navigation has finished (or none is running): forget what was being opened.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs state with the shared navigation transition
    if (!isPending) setPendingNav(null);
  }, [isPending]);

  useEffect(() => {
    // Arriving on a bookmark's exact search (link, list, reload) makes it the remembered one.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs state with the page's URL / sessionStorage
    if (exact && exact.id !== rememberedId) remember(exact.id);
  }, [exact, rememberedId, remember]);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    fetch("/api/search-bookmarks", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setBookmarks(Array.isArray(data?.bookmarks) ? data.bookmarks : []);
      })
      .catch(() => {
        if (!cancelled) setBookmarks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const closeSave = useCallback(() => {
    setSaveOpen(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (!saveOpen && !pendingDelete) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSaveOpen(false);
      setPendingDelete(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saveOpen, pendingDelete]);

  useEffect(() => {
    if (saveOpen) nameRef.current?.focus();
  }, [saveOpen]);

  const toggle = (next: Panel) => {
    setFiltersSettled(false);
    setPanel((cur) => (cur === next ? null : next));
  };

  const openSave = (defaultName = "") => {
    setName(defaultName);
    setDescription("");
    setError(null);
    setSaveOpen(true);
  };

  const submitSave = async () => {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the bookmark a name.");
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/search-bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, description: description.trim(), query: currentQuery }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data?.message === "string" ? data.message : "Couldn't save the search. Try again.");
        return;
      }
      setBookmarks((prev) => [data.bookmark as SearchBookmarkDto, ...(prev ?? [])]);
      remember((data.bookmark as SearchBookmarkDto).id);
      setSaveOpen(false);
    } catch {
      setError("Couldn't save the search. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/search-bookmarks?id=${encodeURIComponent(pendingDelete.id)}`, { method: "DELETE" });
      if (res.ok) setBookmarks((prev) => (prev ?? []).filter((b) => b.id !== pendingDelete.id));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const openBookmark = (e: React.MouseEvent<HTMLAnchorElement>, b: SearchBookmarkDto) => {
    // Let ctrl/cmd/shift/middle clicks open a new tab like a normal link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setPanel(null);
    remember(b.id);
    setPendingNav({ kind: "bookmark", id: b.id });
    startTransition(() => router.push(`/?${b.query}`));
  };

  const backToFilters = () => {
    remember(null);
    setContextError(null);
    setPendingNav({ kind: "filters" });
    startTransition(() => router.push("/"));
  };

  /** Save the page's current symbols into the bookmark that is open. */
  const updateBookmark = async () => {
    if (!base || updating) return;
    setUpdating(true);
    setContextError(null);
    try {
      const res = await fetch(`/api/search-bookmarks?id=${encodeURIComponent(base.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: currentQuery }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setContextError(typeof data?.message === "string" ? data.message : "Couldn't update the bookmark. Try again.");
        return;
      }
      setBookmarks((prev) => (prev ?? []).map((b) => (b.id === base.id ? (data.bookmark as SearchBookmarkDto) : b)));
    } catch {
      setContextError("Couldn't update the bookmark. Check your connection and try again.");
    } finally {
      setUpdating(false);
    }
  };

  const saveDialog =
    saveOpen && mounted
      ? createPortal(
          <>
            <div className="status-confirm-backdrop" onClick={closeSave} aria-hidden="true" />
            <div className="status-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="bookmark-save-title">
              <div className="status-confirm-dialog__header">
                <h5 className="status-confirm-dialog__title" id="bookmark-save-title">
                  Save this search
                </h5>
                <button type="button" className="status-confirm-dialog__close" onClick={closeSave} aria-label="Cancel">
                  <i className="bi bi-x" aria-hidden />
                </button>
              </div>
              <p className="status-confirm-dialog__hint">{summarizeSearchQuery(currentQuery)}</p>
              <label className="home-toolbar__label" htmlFor="bookmark-name">
                Name
              </label>
              <input
                id="bookmark-name"
                ref={nameRef}
                type="text"
                className="form-control home-toolbar__input"
                value={name}
                maxLength={BOOKMARK_NAME_MAX}
                placeholder="e.g. Quantum Computing & Cybersecurity"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submitSave();
                  }
                }}
              />
              <label className="home-toolbar__label" htmlFor="bookmark-description">
                Description <span className="home-toolbar__optional">(optional)</span>
              </label>
              <textarea
                id="bookmark-description"
                className="status-confirm-dialog__textarea"
                rows={3}
                value={description}
                maxLength={BOOKMARK_DESCRIPTION_MAX}
                placeholder="A few words on what you're researching…"
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void submitSave();
                  }
                }}
              />
              {error ? (
                <p className="home-toolbar__error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="status-confirm-dialog__footer">
                <button type="button" className="status-confirm-dialog__cancel" onClick={closeSave}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="status-confirm-dialog__confirm"
                  onClick={() => void submitSave()}
                  disabled={saving}
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  const deleteDialog =
    pendingDelete && mounted
      ? createPortal(
          <>
            <div className="status-confirm-backdrop" onClick={() => setPendingDelete(null)} aria-hidden="true" />
            <div className="status-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="bookmark-delete-title">
              <div className="status-confirm-dialog__header">
                <h5 className="status-confirm-dialog__title" id="bookmark-delete-title">
                  Delete saved search?
                </h5>
                <button
                  type="button"
                  className="status-confirm-dialog__close"
                  onClick={() => setPendingDelete(null)}
                  aria-label="Cancel"
                >
                  <i className="bi bi-x" aria-hidden />
                </button>
              </div>
              <p className="status-confirm-dialog__hint">
                “{pendingDelete.name}” will be removed. The stocks themselves aren&apos;t affected.
              </p>
              <div className="status-confirm-dialog__footer">
                <button type="button" className="status-confirm-dialog__cancel" onClick={() => setPendingDelete(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="status-confirm-dialog__confirm"
                  onClick={() => void confirmDelete()}
                  disabled={deleting}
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

  const hasFilters = showFilters;
  const hasBar = hasFilters || hasBookmarks;
  // The card holds the tabs, their panels and the open bookmark's name; skip it when it would be empty.
  const showCard = hasBar || !!shown;

  // `compact` tabs drop their text on narrow screens and keep just the icon (the label stays for
  // screen readers and as a tooltip).
  const tab = (id: Panel, icon: string, label: string, badge?: number, compact = false) => (
    <button
      type="button"
      className={`home-toolbar__tab${compact ? " home-toolbar__tab--compact" : ""}${openPanel === id ? " is-open" : ""}`}
      onClick={() => toggle(id)}
      aria-expanded={openPanel === id}
      aria-controls={`home-toolbar-${id}`}
      title={label}
    >
      <i className={`bi ${icon} home-toolbar__icon`} aria-hidden />
      <span className="home-toolbar__tab-label">{label}</span>
      {id === "saved" && bookmarks === null ? (
        <span className="home-toolbar__badge home-toolbar__badge--loading skel" aria-hidden />
      ) : badge ? (
        <span className="home-toolbar__badge">{badge}</span>
      ) : null}
      <i className="bi bi-chevron-down home-toolbar__chevron" aria-hidden />
    </button>
  );

  return (
    <>
    {showCard ? (
    <section
      className={`home-toolbar${openPanel ? " has-open" : ""}${isPending ? " is-loading" : ""}`}
      aria-label="Search tools"
      aria-busy={isPending}
    >
      {isPending ? (
        <div className="home-toolbar__progress" aria-hidden>
          <span />
        </div>
      ) : null}
      {hasBar ? (
      <div className="home-toolbar__bar">
        {hasFilters ? tab("filters", "bi-sliders", "Filters") : null}
        {hasBookmarks ? tab("saved", "bi-bookmarks", "Bookmarks", count) : null}
      </div>
      ) : null}

      {hasFilters ? (
        <div
          id="home-toolbar-filters"
          className={`home-toolbar__panel${openPanel === "filters" ? " is-open" : ""}${openPanel === "filters" && filtersSettled ? " is-settled" : ""}`}
          inert={openPanel !== "filters"}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && openPanel === "filters") setFiltersSettled(true);
          }}
        >
          <div className="home-toolbar__panel-inner">{filtersPanel}</div>
        </div>
      ) : null}

      {hasBookmarks ? (
        <div id="home-toolbar-saved" className={`home-toolbar__panel${openPanel === "saved" ? " is-open is-settled" : ""}`} inert={openPanel !== "saved"}>
          <div className="home-toolbar__panel-inner">
            {canSave && !current ? (
              <button
                type="button"
                className="home-toolbar__add"
                onClick={() => openSave()}
              >
                <i className="bi bi-bookmark-plus" aria-hidden />
                <span className="home-toolbar__add-text">
                  <span className="home-toolbar__add-title">Save this search</span>
                  <span className="home-toolbar__add-summary">{summarizeSearchQuery(currentQuery)}</span>
                </span>
              </button>
            ) : null}
            {count === 0 ? <p className="home-toolbar__empty">No saved searches yet.</p> : null}
            <ul className="home-toolbar__list">
              {(bookmarks ?? []).map((b) => (
                <li key={b.id} className="home-toolbar__item">
                  <a
                    className={`home-toolbar__link${(pendingBookmark ?? current)?.id === b.id ? " is-current" : ""}`}
                    href={`/?${b.query}`}
                    aria-current={current?.id === b.id ? "true" : undefined}
                    onClick={(e) => openBookmark(e, b)}
                  >
                    <span className="home-toolbar__name">
                      {b.name}
                      {pendingBookmark?.id === b.id ? (
                        <span className="home-toolbar__viewing home-toolbar__viewing--loading">
                          <span className="home-toolbar__spinner" aria-hidden />
                          Opening…
                        </span>
                      ) : current?.id === b.id ? (
                        <span className="home-toolbar__viewing">Viewing</span>
                      ) : null}
                    </span>
                    {b.description ? <span className="home-toolbar__desc">{b.description}</span> : null}
                    <span className="home-toolbar__summary">{summarizeSearchQuery(b.query)}</span>
                  </a>
                  <button
                    type="button"
                    className="home-toolbar__delete"
                    onClick={() => setEditing(b)}
                    aria-label={`Edit saved search ${b.name}`}
                    title="Edit"
                  >
                    <i className="bi bi-pencil" aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="home-toolbar__delete"
                    onClick={() => setPendingDelete(b)}
                    aria-label={`Delete saved search ${b.name}`}
                    title="Delete"
                  >
                    <i className="bi bi-trash" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {shown ? (
        <div className="home-toolbar__context">
          <span className="home-toolbar__current">
            <span className="home-toolbar__current-title">
              <i className="bi bi-bookmark-fill" aria-hidden />
              <span className="home-toolbar__current-name">{shown.name}</span>
            </span>
            {shown.description ? <span className="home-toolbar__current-desc">{shown.description}</span> : null}
          </span>
          {pendingBookmark || pendingFilters ? (
            <span className="home-toolbar__loading" role="status">
              <span className="home-toolbar__spinner" aria-hidden />
              {pendingFilters ? "Going back…" : "Loading…"}
            </span>
          ) : (
            <button type="button" className="home-toolbar__text-btn" onClick={backToFilters}>
              Back to filters
            </button>
          )}
        </div>
      ) : null}

    </section>
    ) : null}

      <div className="home-selection">
        {/* Where the selected stocks / active filters render (see SelectionStrip). */}
        <div ref={setSelectionSlot} className="home-selection__chips" />

        {modified && base ? (
          <div className="home-selection__changed" role="status">
            <span className="home-toolbar__changed">Symbols changed</span>
            <span className="home-toolbar__changed-actions">
              <button
                type="button"
                className="home-toolbar__text-btn home-toolbar__text-btn--accent"
                onClick={() => void updateBookmark()}
                disabled={updating}
              >
                {updating ? "Updating…" : "Update bookmark"}
              </button>
              <button
                type="button"
                className="home-toolbar__text-btn"
                onClick={() => openSave(`${base.name} (copy)`)}
              >
                Save as new
              </button>
            </span>
            {contextError ? (
              <p className="home-toolbar__error home-toolbar__changed-error" role="alert">
                {contextError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {saveDialog}
      {deleteDialog}
      {editing && mounted ? (
        <EditBookmarkDialog
          bookmark={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setBookmarks((prev) => (prev ?? []).map((b) => (b.id === updated.id ? updated : b)));
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}
