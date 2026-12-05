import { renderToStaticMarkup } from "react-dom/server";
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

  it("keeps a mounted polite live region, copies formatted context with browser origin, and resets after 2000ms", async () => {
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
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(status).toHaveTextContent("Copied");
    expect(status).toHaveClass("sr-only");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("button", { name: "Copy agent context" })).toBeInTheDocument();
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

  it("surfaces inline below-button status error without throwing when clipboard copy fails", async () => {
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
    expect(status).toHaveTextContent("Could not copy context.");
    expect(status).not.toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: "Copy agent context" })).toBeInTheDocument();
  });

  it("renders deterministically on the server without invoking buildEnvelope or reading window", () => {
    const buildEnvelope = vi.fn(() =>
      buildQueryErrorContext({ targetId: 3, errorCode: "internal_error" }),
    );
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en}>
        <CopyAgentContextButton buildEnvelope={buildEnvelope} />
      </NextIntlClientProvider>,
    );

    expect(buildEnvelope).not.toHaveBeenCalled();
    expect(html).toContain("Copy agent context");
    expect(html).toContain('role="status"');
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
