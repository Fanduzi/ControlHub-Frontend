import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMediaQuery } from "@/hooks/use-media-query";

describe("useMediaQuery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to defaultMatches when window.matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);

    const { result: falseResult } = renderHook(() => useMediaQuery("(min-width: 768px)", false));
    const { result: trueResult } = renderHook(() => useMediaQuery("(min-width: 768px)", true));

    expect(falseResult.current).toBe(false);
    expect(trueResult.current).toBe(true);
  });

  it("tracks matchMedia changes and unsubscribes on unmount", () => {
    let matches = false;
    const listeners = new Set<() => void>();
    const removeEventListener = vi.fn((_type: string, cb: () => void) => {
      listeners.delete(cb);
    });
    const addEventListener = vi.fn((_type: string, cb: () => void) => {
      listeners.add(cb);
    });

    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        get matches() {
          return matches;
        },
        media: query,
        addEventListener,
        removeEventListener,
      })),
    );

    const { result, unmount } = renderHook(() => useMediaQuery("(min-width: 768px)"));
    expect(result.current).toBe(false);
    expect(addEventListener).toHaveBeenCalledWith("change", expect.any(Function));

    act(() => {
      matches = true;
      for (const listener of listeners) listener();
    });
    expect(result.current).toBe(true);

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(listeners.size).toBe(0);
  });
});
