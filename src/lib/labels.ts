/**
 * Custom stock labels. Each account has its own list of label options (`User.labelOptions`); the
 * labels picked for a stock are stored on that stock (`userstockdatas.labels`), so removing an
 * option never strips it from stocks already tagged with it.
 */
export const DEFAULT_LABEL_OPTIONS = ["valuesearch.app"];
export const MAX_LABEL_LENGTH = 30;
export const MAX_LABELS = 20;

/** Trimmed with single spaces; "" when there is nothing usable. */
export function cleanLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

/** The account's options: the default until the account has saved its own list (which may be empty). */
export function labelOptionsOrDefault(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [...DEFAULT_LABEL_OPTIONS];
  return stored.map(cleanLabel).filter(Boolean);
}

export const sameLabel = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
