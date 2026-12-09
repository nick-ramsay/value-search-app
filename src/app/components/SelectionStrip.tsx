"use client";

import { createPortal } from "react-dom";
import type { ReactNode } from "react";

import { useOptionalHomeNavigation } from "./HomeNavigationContext";

/**
 * Renders its children inside the toolbar card's selection strip, so what is selected sits with the
 * controls that produced it. The strip element is registered by HomeToolbar through the home
 * navigation context, so if React ever re-creates it the content follows.
 */
export default function SelectionStrip({ children }: { children: ReactNode }) {
  const nav = useOptionalHomeNavigation();
  const slot = nav?.selectionSlot ?? null;
  return slot ? createPortal(children, slot) : null;
}
