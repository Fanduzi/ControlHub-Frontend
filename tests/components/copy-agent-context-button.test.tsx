import { useEffect, useLayoutEffect } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn(),
}));

import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { copyToClipboard } from "@/lib/clipboard";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const mockCopy = vi.mocked(copyToClipboard);

describe("CopyAgentContextButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCopy.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a permanently sr-only live region, copies formatted context with browser origin, and resets after 2000ms", async () => {
    vi.useFakeTimers();
    const envelope = buildQueryErrorContext({
      targetId: 7,
      engine: "postgresql",
      errorCode: "query_timeout",
    });

    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton envelope={envelope} />
      </NextIntlClientProvider>,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("");
    expect(status).toHaveClass("sr-only");

    // Reduced-motion classes present on the morph icon
    expect(container.innerHTML).toContain("motion-reduce:transition-opacity");

    const button = screen.getByRole("button", { name: "Copy agent context" });
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });

    expect(mockCopy).toHaveBeenCalledTimes(1);
    const copiedText = mockCopy.mock.calls[0]?.[0] ?? "";
    expect(copiedText).toContain("controlhub-mcp");
    expect(copiedText).toContain(`"origin": "${window.location.origin}"`);
    expect(copiedText).toContain(`"errorCode": "query_timeout"`);
    expect(screen.getByRole("button", { name: "Copied" })).toHaveAttribute(
      "data-copy-state",
      "copied",
    );
    expect(status).toHaveTextContent("Copied");
    expect(status).toHaveClass("sr-only");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("button", { name: "Copy agent context" })).toHaveAttribute(
      "data-copy-state",
      "idle",
    );
    expect(status).toHaveTextContent("");
  });

  it("supports keyboard activation (Enter and Space) and formats Chinese copy under zh-CN", async () => {
    const user = userEvent.setup();
    const buildEnvelope = vi.fn(() =>
      buildQueryErrorContext({
        targetId: 9,
        engine: "mysql",
        errorCode: "query_not_allowed",
      }),
    );

    render(
      <NextIntlClientProvider locale="zh-CN" messages={zhCN}>
        <CopyAgentContextButton buildEnvelope={buildEnvelope} compact />
      </NextIntlClientProvider>,
    );

    expect(buildEnvelope).not.toHaveBeenCalled();

    const button = screen.getByRole("button", { name: "复制智能体上下文" });
    button.focus();
    await user.keyboard("{Enter}");

    expect(buildEnvelope).toHaveBeenCalledTimes(1);
    const copiedText = mockCopy.mock.calls[0]?.[0] ?? "";
    expect(copiedText).toContain("只读治理边界");
    expect(copiedText).toContain(`"targetId": 9`);

    await user.keyboard(" ");
    expect(buildEnvelope).toHaveBeenCalledTimes(2);
  });

  it("surfaces zero-reflow copy failure inside the button while keeping role=status sr-only", async () => {
    mockCopy.mockResolvedValueOnce(false);
    const envelope = buildQueryErrorContext({ targetId: 3, errorCode: "internal_error" });

    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton envelope={envelope} />
      </NextIntlClientProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy agent context" }));
      await Promise.resolve();
    });

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Copy failed");
    expect(status).toHaveClass("sr-only");
    const button = screen.getByRole("button", { name: "Copy failed" });
    expect(button).toHaveAttribute("data-copy-state", "error");
  });

  it("resets feedback and drops stale in-flight clipboard promises when contextKey changes", async () => {
    let resolveFirst!: (value: boolean) => void;
    mockCopy.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { resolveFirst = resolve; }),
    );

    const eventOrder: string[] = [];
    let resolveLayoutCommitted!: () => void;
    const layoutCommitted = new Promise<void>((resolve) => { resolveLayoutCommitted = resolve; });
    let resolvePassiveFlushed!: () => void;
    const passiveFlushed = new Promise<void>((resolve) => { resolvePassiveFlushed = resolve; });

    function ResolveOnLayoutCommit({ run }: { run: boolean }) {
      useLayoutEffect(() => {
        if (run) {
          eventOrder.push("layout-commit");
          resolveFirst(true);
          void Promise.resolve().then(() => {
            eventOrder.push("clipboard-settled");
          });
          resolveLayoutCommitted();
        }
      }, [run]);
      useEffect(() => {
        if (run) {
          eventOrder.push("passive-effect");
          resolvePassiveFlushed();
        }
      }, [run]);
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={en}>
            <ResolveOnLayoutCommit run={false} />
            <CopyAgentContextButton
              contextKey="ctx-A"
              buildEnvelope={() => buildQueryErrorContext({ targetId: 1, errorCode: "query_timeout" })}
            />
          </NextIntlClientProvider>,
        );
      });

      const button = container.querySelector("button")!;
      await act(async () => {
        fireEvent.click(button);
      });

      // Commit ctx-B outside act() so passive useEffect is scheduled on a
      // separate task after layout commit, resolving ctx-A's copy promise in
      // that exact commit-to-effect window before ctx-B's useEffect runs.
      const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      const prevActEnv = actEnv.IS_REACT_ACT_ENVIRONMENT;
      actEnv.IS_REACT_ACT_ENVIRONMENT = false;
      try {
        root.render(
          <NextIntlClientProvider locale="en" messages={en}>
            <ResolveOnLayoutCommit run />
            <CopyAgentContextButton
              contextKey="ctx-B"
              buildEnvelope={() => buildQueryErrorContext({ targetId: 2, errorCode: "query_timeout" })}
            />
          </NextIntlClientProvider>,
        );
        await layoutCommitted;
        await passiveFlushed;
      } finally {
        actEnv.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
      }

      // Flush any resulting React state updates deterministically.
      await act(async () => {
        await Promise.resolve();
      });

      expect(eventOrder).toEqual(["layout-commit", "clipboard-settled", "passive-effect"]);
      expect(button).toHaveAttribute("data-copy-state", "idle");
      expect(container.querySelector('[role="status"]')).toHaveTextContent("");

      // Switching back to ctx-A (revision 2) must also never reveal ctx-A's revision-0 copy result
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={en}>
            <ResolveOnLayoutCommit run={false} />
            <CopyAgentContextButton
              contextKey="ctx-A"
              buildEnvelope={() => buildQueryErrorContext({ targetId: 1, errorCode: "query_timeout" })}
            />
          </NextIntlClientProvider>,
        );
      });
      expect(button).toHaveAttribute("data-copy-state", "idle");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("never resurrects stale Copied state across A -> B -> A context round-trip and locks all 3 label slots in one grid", async () => {
    const { container, rerender } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton
          label="Copy"
          contextKey="ctx-A"
          buildEnvelope={() => buildQueryErrorContext({ targetId: 1, errorCode: "query_timeout" })}
        />
      </NextIntlClientProvider>,
    );

    const grid = container.querySelector('[data-slot="stable-copy-label"]');
    expect(grid?.children).toHaveLength(3);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copied" })).toHaveAttribute(
      "data-copy-state",
      "copied",
    );

    // Switch A -> B -> A
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton
          label="Copy"
          contextKey="ctx-B"
          buildEnvelope={() => buildQueryErrorContext({ targetId: 2, errorCode: "query_timeout" })}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Copy" })).toHaveAttribute("data-copy-state", "idle");

    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton
          label="Copy"
          contextKey="ctx-A"
          buildEnvelope={() => buildQueryErrorContext({ targetId: 1, errorCode: "query_timeout" })}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Copy" })).toHaveAttribute("data-copy-state", "idle");
  });

  it("hydrates cleanly with React hydrateRoot after true window-free SSR without console errors or warnings", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const buildEnvelope = vi.fn(() =>
      buildQueryErrorContext({ targetId: 11, engine: "postgresql", errorCode: "query_timeout" }),
    );

    const element = (
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton contextKey="hydrate-11" buildEnvelope={buildEnvelope} />
      </NextIntlClientProvider>
    );

    let ssrHtml = "";
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    try {
      ssrHtml = renderToString(element);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(buildEnvelope).not.toHaveBeenCalled();

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, element);
      });

      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(buildEnvelope).not.toHaveBeenCalled();

      const button = container.querySelector<HTMLButtonElement>(
        '[data-testid="copy-agent-context-button"]',
      );
      expect(button).not.toBeNull();
      await act(async () => {
        fireEvent.click(button!);
        await Promise.resolve();
      });

      expect(buildEnvelope).toHaveBeenCalledTimes(1);
      expect(mockCopy).toHaveBeenCalledTimes(1);
      expect(mockCopy.mock.calls[0]?.[0]).toContain(`"origin": "${window.location.origin}"`);
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("cleans up pending reset timer cleanly on unmount", async () => {
    vi.useFakeTimers();
    const envelope = buildQueryErrorContext({ targetId: 3, errorCode: "internal_error" });

    const { unmount } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton envelope={envelope} />
      </NextIntlClientProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy agent context" }));
      await Promise.resolve();
    });

    unmount();
    expect(() => {
      vi.advanceTimersByTime(3000);
    }).not.toThrow();
  });
});
