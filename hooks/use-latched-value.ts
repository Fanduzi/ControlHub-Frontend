"use client";

import { useState } from "react";

/**
 * Retains the last non-null value while an overlay is open or animating out so
 * exiting Dialogs/Sheets keep their body content and height intact until the
 * exit transition finishes. Call `clear()` from `onOpenChangeComplete(false)`
 * (or let the next non-null value overwrite it).
 */
export function useLatchedValue<T>(
  value: T | null | undefined,
  open: boolean,
): [T | null, () => void] {
  const [latched, setLatched] = useState<T | null>(value ?? null);

  if (open && value != null && value !== latched) {
    setLatched(value);
  }

  const clear = () => {
    setLatched(null);
  };

  return [open ? (value ?? latched) : latched, clear];
}
