"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";

import { useIsClient } from "@/lib/local-time";
import {
  BOOKMARK_DESCRIPTION_MAX,
  BOOKMARK_NAME_MAX,
  normalizeSearchQuery,
  summarizeSearchQuery,
  type SearchBookmarkDto,
} from "@/lib/search-bookmarks";
import { useHomeNavigation } from "./HomeNavigationContext";

/**
 * Home page: save the current search (symbols + filters) as a named bookmark with an optional
 * description, and reopen saved searches from a list. Signed-in users only.
 */
export default function SearchBookmarks() {
  const { status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { startTransition } = useHomeNavigation();
  const mounted = useIsClient();

  const [bookmarks, setBookmarks] = useState<SearchBookmarkDto[] | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const [pendingDelete, setPendingDelete] = useState<SearchBookmarkDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const currentQuery = useMemo(() => normalizeSearchQuery(searchParams.toString()), [searchParams]);
  const savedAs = bookmarks?.find((b) => b.query === currentQuery) ?? null;

  useEffect(() => {
    if (status !== "authenticated") return;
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
  }, [status]);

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

  if (status !== "authenticated") return null;

  const openSave = () => {
    setName("");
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
      setSaveOpen(false);
      setListOpen(true);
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
      if (res.ok) {
        setBookmarks((prev) => (prev ?? []).filter((b) => b.id !== pendingDelete.id));
      }
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const open = (e: React.MouseEvent<HTMLAnchorElement>, query: string) => {
    // Let ctrl/cmd/shift/middle clicks open a new tab like a normal link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setListOpen(false);
    startTransition(() => router.push(`/?${query}`));
  };

  const count = bookmarks?.length ?? 0;
  const canSave = currentQuery.length > 0;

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
              <label className="search-bookmarks__label" htmlFor="bookmark-name">
                Name
              </label>
              <input
                id="bookmark-name"
                ref={nameRef}
                type="text"
                className="form-control search-bookmarks__input"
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
              <label className="search-bookmarks__label" htmlFor="bookmark-description">
                Description <span className="search-bookmarks__optional">(optional)</span>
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
                <p className="search-bookmarks__error" role="alert">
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

  // Nothing to show: no saved searches and nothing on screen worth saving.
  if (count === 0 && !canSave) return null;

  return (
    <div className="search-bookmarks">
      <div className="search-bookmarks__bar">
        {canSave ? (
          savedAs ? (
            <span className="search-bookmarks__btn search-bookmarks__btn--saved" title={`Saved as “${savedAs.name}”`}>
              <i className="bi bi-bookmark-check" aria-hidden />
              <span className="search-bookmarks__btn-text">Saved</span>
            </span>
          ) : (
            <button type="button" className="search-bookmarks__btn" onClick={openSave}>
              <i className="bi bi-bookmark-plus" aria-hidden />
              <span className="search-bookmarks__btn-text">Save search</span>
            </button>
          )
        ) : null}
        {count > 0 ? (
          <button
            type="button"
            className="search-bookmarks__btn"
            onClick={() => setListOpen((v) => !v)}
            aria-expanded={listOpen}
            aria-controls="search-bookmarks-list"
          >
            <i className="bi bi-bookmarks" aria-hidden />
            <span className="search-bookmarks__btn-text">Saved searches</span>
            <span className="search-bookmarks__count">{count}</span>
            <i className={`bi bi-chevron-down search-bookmarks__chevron${listOpen ? " is-open" : ""}`} aria-hidden />
          </button>
        ) : null}
      </div>

      {listOpen && count > 0 ? (
        <ul id="search-bookmarks-list" className="search-bookmarks__list">
          {(bookmarks ?? []).map((b) => (
            <li key={b.id} className="search-bookmarks__item">
              <a className="search-bookmarks__link" href={`/?${b.query}`} onClick={(e) => open(e, b.query)}>
                <span className="search-bookmarks__name">{b.name}</span>
                {b.description ? <span className="search-bookmarks__desc">{b.description}</span> : null}
                <span className="search-bookmarks__summary">{summarizeSearchQuery(b.query)}</span>
              </a>
              <button
                type="button"
                className="search-bookmarks__delete"
                onClick={() => setPendingDelete(b)}
                aria-label={`Delete saved search ${b.name}`}
                title="Delete"
              >
                <i className="bi bi-trash" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {saveDialog}
      {deleteDialog}
    </div>
  );
}
