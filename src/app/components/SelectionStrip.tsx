"use client";

import { createPortal } from "react-dom";
import type { ReactNode } from "react";

import { useIsClient } from "@/lib/local-time";

/** The footer of the home toolbar card (see HomeToolbar), where the selected stocks / active filters live. */
export const SELECTION_SLOT_ID = "home-toolbar-selection";

/**
 * Renders its children inside the toolbar card's selection strip, so what is selected sits with the
 * controls that produced it. Falls back to rendering in place if the toolbar isn't on the page.
 */
export default function SelectionStrip({ children }: { children: ReactNode }) {
  const mounted = useIsClient();
  if (!mounted) return null;
  const slot = document.getElementById(SELECTION_SLOT_ID);
  return slot ? createPortal(children, slot) : <div className="home-selection-inline">{children}</div>;
}
