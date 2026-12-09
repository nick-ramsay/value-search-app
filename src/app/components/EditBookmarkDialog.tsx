"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  BOOKMARK_DESCRIPTION_MAX,
  BOOKMARK_NAME_MAX,
  summarizeSearchQuery,
  type SearchBookmarkDto,
} from "@/lib/search-bookmarks";

type Suggestion = { symbol?: string; name?: string };

/** The bookmark's symbols, in order, upper-cased and de-duplicated. */
function symbolsOf(query: string): string[] {
  const out: string[] = [];
  for (const s of new URLSearchParams(query).getAll("symbol")) {
    const u = s.trim().toUpperCase();
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

/** The bookmark's query with its symbol list replaced (other filters are kept as saved). */
function withSymbols(query: string, symbols: string[]): string {
  const params = new URLSearchParams();
  for (const s of symbols) params.append("symbol", s);
  for (const [k, v] of new URLSearchParams(query)) {
    if (k !== "symbol") params.append(k, v);
  }
  return params.toString();
}

/**
 * Edit a saved search: rename it, change its description, and add or remove its symbols
 * (other filters it carries are kept as they are). Saves into the existing bookmark.
 */
export default function EditBookmarkDialog({
  bookmark,
  onClose,
  onSaved,
}: {
  bookmark: SearchBookmarkDto;
  onClose: () => void;
  onSaved: (updated: SearchBookmarkDto) => void;
}) {
  const [name, setName] = useState(bookmark.name);
  const [description, setDescription] = useState(bookmark.description);
  const [symbols, setSymbols] = useState<string[]>(() => symbolsOf(bookmark.query));
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  // The text the current `suggestions` answer; while it differs from the input, results are loading.
  const [settledFor, setSettledFor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const original = useMemo(() => symbolsOf(bookmark.query), [bookmark.query]);
  const changed =
    name.trim() !== bookmark.name ||
    description.trim() !== bookmark.description ||
    symbols.length !== original.length ||
    symbols.some((s, i) => s !== original[i]);
  const otherFilters = summarizeSearchQuery(withSymbols(bookmark.query, []));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Symbol suggestions as the user types (same endpoint as the navbar search).
  const trimmed = input.trim();
  const loadingSuggestions = trimmed !== "" && settledFor !== trimmed;
  useEffect(() => {
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search-suggestions?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (!res.ok) throw new Error("suggestions failed");
        const data = (await res.json()) as { suggestions?: Suggestion[] };
        setSuggestions((data.suggestions ?? []).filter((s) => s.symbol));
        setSettledFor(trimmed);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          setSuggestions([]);
          setSettledFor(trimmed);
        }
      }
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const addSymbol = (raw: string) => {
    const symbol = raw.trim().toUpperCase();
    if (!symbol) return;
    setError(null);
    if (symbols.includes(symbol)) {
      setError(`${symbol} is already in this bookmark.`);
      return;
    }
    setSymbols((prev) => [...prev, symbol]);
    setInput("");
    setSuggestions([]);
    inputRef.current?.focus();
  };

  const removeSymbol = (symbol: string) => {
    setError(null);
    setSymbols((prev) => prev.filter((s) => s !== symbol));
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !input && symbols.length > 0) {
      setSymbols((prev) => prev.slice(0, -1));
      return;
    }
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    if (!trimmed || loadingSuggestions) return; // wait for the matches for what's typed
    const exact = suggestions.find((s) => s.symbol?.toUpperCase() === trimmed.toUpperCase());
    if (exact?.symbol) addSymbol(exact.symbol);
    else setError(`Pick “${trimmed.toUpperCase()}” from the suggestions — it wasn't found.`);
  };

  const save = async () => {
    if (saving) return;
    const nextName = name.trim();
    if (!nextName) {
      setError("Give the bookmark a name.");
      return;
    }
    const query = withSymbols(bookmark.query, symbols);
    if (!query) {
      setError("Keep at least one symbol or filter in this bookmark.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/search-bookmarks?id=${encodeURIComponent(bookmark.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nextName, description: description.trim(), query }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data?.message === "string" ? data.message : "Couldn't save the changes. Try again.");
        return;
      }
      onSaved(data.bookmark as SearchBookmarkDto);
    } catch {
      setError("Couldn't save the changes. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <>
      <div className="status-confirm-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="status-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="bookmark-edit-title">
        <div className="status-confirm-dialog__header">
          <h5 className="status-confirm-dialog__title" id="bookmark-edit-title">
            Edit bookmark
          </h5>
          <button type="button" className="status-confirm-dialog__close" onClick={onClose} aria-label="Cancel">
            <i className="bi bi-x" aria-hidden />
          </button>
        </div>

        <label className="home-toolbar__label" htmlFor="bookmark-edit-name">
          Name
        </label>
        <input
          id="bookmark-edit-name"
          type="text"
          className="form-control home-toolbar__input"
          value={name}
          maxLength={BOOKMARK_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
        />

        <label className="home-toolbar__label" htmlFor="bookmark-edit-description">
          Description <span className="home-toolbar__optional">(optional)</span>
        </label>
        <textarea
          id="bookmark-edit-description"
          className="status-confirm-dialog__textarea"
          rows={2}
          value={description}
          maxLength={BOOKMARK_DESCRIPTION_MAX}
          onChange={(e) => setDescription(e.target.value)}
        />

        <label className="home-toolbar__label" htmlFor="bookmark-edit-symbol">
          Symbols
        </label>
        <div className="home-toolbar__symbols" onClick={() => inputRef.current?.focus()}>
          {symbols.map((s) => (
            <span key={s} className="home-toolbar__sym">
              {s}
              <button
                type="button"
                className="home-toolbar__sym-remove"
                onClick={(e) => {
                  e.stopPropagation();
                  removeSymbol(s);
                }}
                aria-label={`Remove ${s}`}
              >
                <i className="bi bi-x" aria-hidden />
              </button>
            </span>
          ))}
          <input
            id="bookmark-edit-symbol"
            ref={inputRef}
            type="text"
            className="home-toolbar__sym-input"
            value={input}
            placeholder={symbols.length === 0 ? "Add a symbol or company name" : "Add symbol"}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => {
              setInput(e.target.value);
              setError(null);
              if (!e.target.value.trim()) {
                setSuggestions([]);
                setSettledFor("");
              }
            }}
            onKeyDown={onInputKeyDown}
          />
        </div>
        {trimmed ? (
          <ul
            className="home-toolbar__suggestions"
            role="listbox"
            aria-label="Symbol suggestions"
            aria-busy={loadingSuggestions}
          >
            {loadingSuggestions ? (
              <>
                <li className="home-toolbar__suggestions-status" role="status">
                  <span className="home-toolbar__spinner" aria-hidden />
                  Searching for matches…
                </li>
                {[0, 1, 2].map((i) => (
                  <li key={i} className="home-toolbar__suggestion home-toolbar__suggestion--skeleton" aria-hidden>
                    <span className="skel" style={{ width: "3rem", height: "0.8rem" }} />
                    <span className="skel" style={{ width: `${55 - i * 10}%`, height: "0.7rem" }} />
                  </li>
                ))}
              </>
            ) : suggestions.length > 0 ? (
              suggestions.slice(0, 6).map((s) => (
                <li key={s.symbol}>
                  <button
                    type="button"
                    className="home-toolbar__suggestion"
                    onClick={() => s.symbol && addSymbol(s.symbol)}
                    disabled={!!s.symbol && symbols.includes(s.symbol.toUpperCase())}
                  >
                    <span className="home-toolbar__suggestion-symbol">{s.symbol}</span>
                    <span className="home-toolbar__suggestion-name">{s.name}</span>
                  </button>
                </li>
              ))
            ) : (
              <li className="home-toolbar__suggestions-status" role="status">
                No matching symbols
              </li>
            )}
          </ul>
        ) : null}
        {otherFilters ? <p className="home-toolbar__note">Also saved: {otherFilters}</p> : null}

        {error ? (
          <p className="home-toolbar__error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="status-confirm-dialog__footer">
          <button type="button" className="status-confirm-dialog__cancel" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="status-confirm-dialog__confirm"
            onClick={() => void save()}
            disabled={saving || !changed}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
