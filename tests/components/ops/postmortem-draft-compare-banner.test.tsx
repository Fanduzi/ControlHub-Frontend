import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import {
  computePostmortemSectionDiffs,
  PostmortemDraftCompareBanner,
} from "@/components/ops/postmortem-draft-compare-banner";
import type { AppLocale } from "@/i18n/locales";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const MESSAGES: Record<AppLocale, AbstractIntlMessages> = {
  en: en as unknown as AbstractIntlMessages,
  "zh-CN": zhCN as unknown as AbstractIntlMessages,
};

function renderWithIntl(ui: React.ReactElement, locale: AppLocale = "en") {
  return render(
    <IntlProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      {ui}
    </IntlProvider>,
  );
}

describe("v1.4.0 ops primitives: PostmortemDraftCompareBanner", () => {
  it("computes added, modified, removed, and unchanged section diffs accurately", () => {
    const diffs = computePostmortemSectionDiffs(
      {
        summary: "Updated incident summary after log correlation.",
        rootCause: "",
        actionItems: "Add circuit breaker on checkout DB pool.",
      },
      {
        summary: "Initial summary.",
        rootCause: "Suspected network flap.",
        actionItems: "Add circuit breaker on checkout DB pool.",
      },
    );

    expect(diffs.map((d) => [d.key, d.status])).toEqual([
      ["summary", "modified"],
      ["rootCause", "removed"],
      ["actionItems", "unchanged"],
    ]);

    const addedDiffs = computePostmortemSectionDiffs(
      { summary: "New draft summary", rootCause: null, actionItems: null },
      null,
    );
    expect(addedDiffs[0]?.status).toBe("added");
    expect(addedDiffs[1]?.status).toBe("unchanged");
  });

  it("renders side-by-side comparison, viaMachinePrincipal badge, collapsible toggle, and human Promote/Discard actions with StablePendingLabel", async () => {
    const user = userEvent.setup();
    const onPromote = vi.fn();
    const onDiscard = vi.fn();

    const { rerender } = renderWithIntl(
      <PostmortemDraftCompareBanner
        draft={{
          summary: "Elevated 502s caused by pool exhaustion.",
          rootCause: "Slow migration lock held checkout_orders table for 4m.",
          actionItems: "1. Enforce lock_timeout=2s\n2. Add pool saturation alert",
          updatedAt: "2026-12-11T14:30:00Z",
          viaMachinePrincipal: true,
          machinePrincipalLabel: "codex-personal-mcp",
        }}
        sharedPostmortem={{
          summary: "Elevated 502s observed in prod.",
          rootCause: "",
          actionItems: "",
        }}
        onPromote={onPromote}
        onDiscard={onDiscard}
      />,
    );

    expect(
      screen.getByTestId("postmortem-draft-machine-badge"),
    ).toHaveTextContent("Drafted via codex-personal-mcp");
    expect(
      screen.getByTestId("postmortem-draft-change-summary"),
    ).toHaveTextContent("3 of 3 sections changed");
    expect(
      screen.getByTestId("postmortem-draft-updated-at"),
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("postmortem-diff-section-summary"),
    ).toHaveAttribute("data-diff-status", "modified");
    expect(
      screen.getByTestId("postmortem-diff-section-rootCause"),
    ).toHaveAttribute("data-diff-status", "added");
    expect(
      screen.getByTestId("postmortem-diff-shared-summary"),
    ).toHaveTextContent("Elevated 502s observed in prod.");
    expect(
      screen.getByTestId("postmortem-diff-draft-rootCause"),
    ).toHaveTextContent("Slow migration lock held checkout_orders table for 4m.");

    // Collapsible preview hides and restores diff grid
    const toggleBtn = screen.getByTestId("postmortem-draft-toggle-diff");
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByTestId("postmortem-draft-diff-panel"),
    ).not.toBeInTheDocument();
    await user.click(toggleBtn);
    expect(
      screen.getByTestId("postmortem-draft-diff-panel"),
    ).toBeInTheDocument();

    // Explicit human actions invoke callbacks
    await user.click(screen.getByTestId("postmortem-draft-promote"));
    expect(onPromote).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("postmortem-draft-discard"));
    expect(onDiscard).toHaveBeenCalledTimes(1);

    // Pending state disables both buttons and activates StablePendingLabel
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <PostmortemDraftCompareBanner
          draft={{
            summary: "Draft",
            viaMachinePrincipal: true,
          }}
          sharedPostmortem={{ summary: "Shared" }}
          onPromote={onPromote}
          onDiscard={onDiscard}
          promoting
        />
      </IntlProvider>,
    );

    const promoteBtn = screen.getByTestId("postmortem-draft-promote");
    const discardBtn = screen.getByTestId("postmortem-draft-discard");
    expect(promoteBtn).toBeDisabled();
    expect(discardBtn).toBeDisabled();
    expect(
      promoteBtn.querySelector('[data-slot="stable-pending-label"]'),
    ).toHaveAttribute("data-pending", "true");
    expect(promoteBtn).toHaveTextContent("Promoting...");
  });

  it("tracks in-flight async promote Promises cleanly and disables actions until settled", async () => {
    const user = userEvent.setup();
    let resolvePromote!: () => void;
    const onPromote = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePromote = resolve;
        }),
    );

    renderWithIntl(
      <PostmortemDraftCompareBanner
        draft={{ summary: "Async draft" }}
        sharedPostmortem={{ summary: "Shared" }}
        onPromote={onPromote}
        onDiscard={vi.fn()}
      />,
    );

    const promoteBtn = screen.getByTestId("postmortem-draft-promote");
    const discardBtn = screen.getByTestId("postmortem-draft-discard");
    await user.click(promoteBtn);

    expect(promoteBtn).toBeDisabled();
    expect(discardBtn).toBeDisabled();
    expect(
      promoteBtn.querySelector('[data-slot="stable-pending-label"]'),
    ).toHaveAttribute("data-pending", "true");

    resolvePromote();
    await waitFor(() => expect(promoteBtn).not.toBeDisabled());
    expect(discardBtn).not.toBeDisabled();
  });

  it("renders raw HTML/XSS payloads strictly as escaped plain text (zero dangerouslySetInnerHTML) and supports zh-CN", () => {
    const xssPayload =
      '<script>alert("xss")</script><img src="x" onerror="alert(2)" />';

    const { container } = renderWithIntl(
      <PostmortemDraftCompareBanner
        draft={{
          summary: xssPayload,
          rootCause: "连接池耗尽",
          actionItems: "增加只读副本连接配额",
          viaMachinePrincipal: true,
        }}
        sharedPostmortem={{
          summary: '<svg onload="alert(3)">shared</svg>',
          rootCause: "",
          actionItems: "",
        }}
        onPromote={vi.fn()}
        onDiscard={vi.fn()}
      />,
      "zh-CN",
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.querySelector("[onload]")).toBeNull();
    expect(
      screen.getByTestId("postmortem-diff-draft-summary"),
    ).toHaveTextContent(xssPayload);
    expect(
      screen.getByTestId("postmortem-diff-shared-summary"),
    ).toHaveTextContent('<svg onload="alert(3)">shared</svg>');

    expect(
      screen.getByTestId("postmortem-draft-machine-badge"),
    ).toHaveTextContent("由个人智能体起草");
    expect(screen.getByTestId("postmortem-draft-promote")).toHaveTextContent(
      "采纳为共享复盘",
    );
    expect(screen.getByTestId("postmortem-draft-discard")).toHaveTextContent(
      "丢弃草稿",
    );
  });

  it("handles matching drafts, invalid updatedAt, canPromote=false, and discarding pending state gracefully", () => {
    const { rerender } = renderWithIntl(
      <PostmortemDraftCompareBanner
        draft={{
          summary: "Same summary",
          rootCause: "Same cause",
          actionItems: "Same action",
          updatedAt: "not-a-valid-date",
        }}
        sharedPostmortem={{
          summary: "Same summary",
          rootCause: "Same cause",
          actionItems: "Same action",
        }}
        canPromote={false}
        onPromote={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    expect(
      screen.getByTestId("postmortem-draft-change-summary"),
    ).toHaveTextContent("Matches current shared postmortem");
    expect(
      screen.queryByTestId("postmortem-draft-updated-at"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("postmortem-draft-promote")).toBeDisabled();
    expect(screen.getByTestId("postmortem-draft-discard")).not.toBeDisabled();

    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <PostmortemDraftCompareBanner
          draft={{ summary: "Draft" }}
          sharedPostmortem={{ summary: "Shared" }}
          onPromote={vi.fn()}
          onDiscard={vi.fn()}
          discarding
        />
      </IntlProvider>,
    );

    const discardBtn = screen.getByTestId("postmortem-draft-discard");
    expect(discardBtn).toBeDisabled();
    expect(screen.getByTestId("postmortem-draft-promote")).toBeDisabled();
    expect(
      discardBtn.querySelector('[data-slot="stable-pending-label"]'),
    ).toHaveAttribute("data-pending", "true");
    expect(discardBtn).toHaveTextContent("Discarding...");
  });
});
