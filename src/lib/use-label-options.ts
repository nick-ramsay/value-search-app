"use client";

import { useEffect, useState } from "react";

/** One request per signed-in user, shared by every card on the page. */
let cache: { userId: string; promise: Promise<string[]> } | null = null;

export function setCachedLabelOptions(userId: string, labels: string[]): void {
  cache = { userId, promise: Promise.resolve(labels) };
}

function loadLabelOptions(userId: string): Promise<string[]> {
  if (cache?.userId !== userId) {
    const promise = fetch("/api/account/labels").then(async (r) => {
      if (!r.ok) throw new Error("labels");
      return ((await r.json()) as { labels: string[] }).labels;
    });
    cache = { userId, promise };
    // A failed load is not remembered, so the next card to mount tries again.
    promise.catch(() => {
      if (cache?.promise === promise) cache = null;
    });
  }
  return cache.promise;
}

/** The signed-in user's label options; null while loading (or signed out). */
export function useLabelOptions(userId: string | undefined): string[] | null {
  const [state, setState] = useState<{ userId: string; labels: string[] } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    loadLabelOptions(userId)
      .then((labels) => {
        if (live) setState({ userId, labels });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [userId]);

  return state && state.userId === userId ? state.labels : null;
}
