"use client";

import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { cleanLabel, MAX_LABEL_LENGTH, MAX_LABELS, sameLabel } from "@/lib/labels";
import { setCachedLabelOptions } from "@/lib/use-label-options";

export default function LabelSettings({ userId, initialLabels }: { userId: string; initialLabels: string[] }) {
  const [labels, setLabels] = useState(initialLabels);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The input stays out of the way until "Add label" is pressed.
  const [adding, setAdding] = useState(false);
  const full = labels.length >= MAX_LABELS;
  // Deleting asks for the label's name to be typed first.
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const confirmed = deleting !== null && sameLabel(cleanLabel(confirmText), deleting);

  const closeDelete = () => {
    setDeleting(null);
    setConfirmText("");
  };

  const confirmDelete = async () => {
    if (!confirmed || saving || deleting === null) return;
    if (await send("DELETE", deleting)) closeDelete();
  };

  const closeForm = () => {
    setAdding(false);
    setName("");
    setError(null);
  };

  const send = async (method: "POST" | "DELETE", label: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/account/labels", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: label }),
      });
      const data = (await res.json().catch(() => ({}))) as { labels?: string[]; message?: string };
      if (!res.ok || !data.labels) {
        setError(data.message ?? "Could not save. Please try again.");
        return false;
      }
      setLabels(data.labels);
      setCachedLabelOptions(userId, data.labels);
      return true;
    } catch {
      setError("Could not save. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    if (await send("POST", name)) closeForm();
  };

  return (
    <>
      {labels.length > 0 ? (
        <ul className="account-labels" aria-label="Your labels">
          {labels.map((label) => (
            <li key={label} className="account-labels__item">
              <span className="account-labels__name">{label}</span>
              <button
                type="button"
                className="account-labels__remove"
                onClick={() => {
                  setError(null);
                  setDeleting(label);
                }}
                disabled={saving}
                aria-label={`Delete label ${label}`}
                title="Delete"
              >
                <i className="bi bi-x-lg" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="account-labels__empty">No labels yet.</p>
      )}

      {adding ? (
        <form
          className="account-labels__form"
          onSubmit={add}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeForm();
          }}
        >
          <label className="visually-hidden" htmlFor="new-label">
            New label
          </label>
          <input
            id="new-label"
            className="account-labels__input"
            type="text"
            value={name}
            maxLength={MAX_LABEL_LENGTH}
            placeholder="New label"
            autoComplete="off"
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          <button type="submit" className="account-labels__add" disabled={saving || !name.trim()}>
            Add
          </button>
          <button type="button" className="account-labels__cancel" onClick={closeForm}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="account-labels__open" onClick={() => setAdding(true)} disabled={full}>
          <i className="bi bi-plus-lg" aria-hidden /> Add Label
        </button>
      )}
      <p className="account-labels__error" role="alert">
        {deleting === null ? (error ?? (full ? `You can have up to ${MAX_LABELS} labels.` : "")) : ""}
      </p>

      {/* Only ever opened by a click, so document exists by then. */}
      {deleting !== null &&
        createPortal(
          <>
            <div className="note-delete-backdrop" onClick={closeDelete} aria-hidden="true" />
            <div
              className="note-delete-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="label-delete-title"
              onKeyDown={(e) => {
                if (e.key === "Escape") closeDelete();
              }}
            >
              <div className="note-delete-dialog__header">
                <h5 className="note-delete-dialog__title" id="label-delete-title">
                  <i className="bi bi-trash note-delete-dialog__icon" aria-hidden />
                  Delete label?
                </h5>
                <button type="button" className="note-delete-dialog__close" onClick={closeDelete} aria-label="Cancel">
                  <i className="bi bi-x" aria-hidden />
                </button>
              </div>

              <p className="note-delete-dialog__instruction">
                Type <strong>{deleting}</strong> to delete this label. Stocks already tagged with it keep the tag.
              </p>

              <input
                type="text"
                className="note-delete-dialog__input"
                placeholder={deleting}
                value={confirmText}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                aria-label={`Type ${deleting} to confirm deleting the label`}
                onChange={(e) => setConfirmText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void confirmDelete();
                }}
              />
              {error && (
                <p className="account-labels__error" role="alert">
                  {error}
                </p>
              )}

              <div className="note-delete-dialog__footer">
                <button type="button" className="note-delete-dialog__cancel" onClick={closeDelete}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="note-delete-dialog__confirm"
                  onClick={() => void confirmDelete()}
                  disabled={!confirmed || saving}
                >
                  Delete Label
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
