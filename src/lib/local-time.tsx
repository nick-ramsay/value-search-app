"use client";

/**
 * Show real timestamps (instants) in the VIEWER's own time zone.
 *
 * Hydration is the catch. Pages are rendered on the server first (UTC on most
 * hosts), then hydrated in the browser (the visitor's zone). If the two
 * disagree on a string React throws a hydration error (#418 — confirmed on a
 * real iPhone for a "last updated" timestamp). So the server render and the
 * browser's FIRST render both use UTC; once mounted, the hooks below re-render
 * with the visitor's local zone. `useSyncExternalStore`'s server snapshot is
 * what makes that two-step hydration-safe.
 *
 * Use this for instants (a moment in time: "assessment generated at …").
 * Do NOT use it for calendar dates such as a trading day ("2026-12-01") — those
 * name a day, not a moment, and converting them would show the previous day in
 * zones west of UTC.
 */

import { useSyncExternalStore } from "react";

export type LocalTimeVariant =
  /** "Dec 2, 2026 8:57 AM GMT+11" */
  | "datetime"
  /** "Dec 2, 8:57 AM GMT+11" — compact, current-year context */
  | "datetimeShort"
  /** "Dec 2, 8:57 AM" (year added only when not the current year) — no zone suffix */
  | "datetimeCompact"
  /** "Dec 2, 2026" */
  | "date";

/** Formats an instant. `timeZone` undefined = the runtime's (viewer's) zone. */
export function formatInstant(
  value: string | number | Date | null | undefined,
  variant: LocalTimeVariant = "datetime",
  timeZone?: string,
): string {
  if (value === null || value === undefined || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  try {
    if (variant === "date") {
      return d.toLocaleDateString("en-US", { dateStyle: "medium", timeZone });
    }
    if (variant === "datetimeCompact") {
      const sameYear =
        d.toLocaleDateString("en-US", { year: "numeric", timeZone }) ===
        new Date().toLocaleDateString("en-US", { year: "numeric", timeZone });
      const day = d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        ...(sameYear ? {} : { year: "numeric" }),
        timeZone,
      });
      const clock = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone });
      return `${day}, ${clock}`;
    }
    const time = d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZoneName: "short",
      timeZone,
    });
    if (variant === "datetimeShort") {
      const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
      return `${day}, ${time}`;
    }
    return `${d.toLocaleDateString("en-US", { dateStyle: "medium", timeZone })} ${time}`;
  } catch {
    return d.toISOString();
  }
}

const subscribe = () => () => {};

/** false during SSR and the browser's hydrating render, true afterwards. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** The instant formatted in the viewer's local zone (UTC until mounted, so
 * server and first client render match). Safe to use for attribute strings. */
export function useLocalTime(
  value: string | number | Date | null | undefined,
  variant: LocalTimeVariant = "datetime",
): string {
  const isClient = useIsClient();
  return formatInstant(value, variant, isClient ? undefined : "UTC");
}

/** `<time>` element rendering an instant in the viewer's local zone. */
export function LocalTime({
  value,
  variant = "datetime",
  fallback = "",
}: {
  value: string | null | undefined;
  variant?: LocalTimeVariant;
  /** Shown when `value` is missing or unparseable. */
  fallback?: string;
}) {
  const text = useLocalTime(value, variant);
  if (!text) return <>{fallback}</>;
  return <time dateTime={value ?? undefined}>{text}</time>;
}
