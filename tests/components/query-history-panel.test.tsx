/// <reference types="vitest/jsdom" />

import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import { act, render, screen, waitFor } from "@testing-library/react";import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { QueryHistoryPanel } from "@/components/query/query-history-panel";
import type { QueryExecutionHistoryExecution } from "@/types/query-execution";
import en from "@/messages/en.json";

const record: QueryExecutionHistoryExecution = {
  kind: "execution",
  id: 505,
  clientExecutionId: "cid-505",
  targetResourceId: 30,
  actor: { displayName: "Alice" },
  engine: "mysql",
  database: "",
  schema: "",
  statementDigest: "sha256:abc",
  statementPreview: "SELECT 1",
  canRestore: true,
  status: "success",
  rowCount: 1,
  durationMs: 1,
  createdAt: "2026-12-05T12:00:00Z",
  errorCode: "",
  errorMessage: "",
};

function Harness() {
  const [detail, setDetail] = useState<QueryExecutionHistoryExecution | null>(null);
  return (
    <>
      <textarea id="byoa-prompt-input" aria-label="BYOA prompt" />
      <button type="button" id="byoa-drawer-close">BYOA drawer close</button>
      <svg width={10} height={10} tabIndex={0} aria-label="workbench edge" />
      <QueryHistoryPanel
        status="ready"
        items={[record]}
        nextCursor={null}
        filter={{}}
        isLoadingMore={false}
        onApplyFilter={() => {}}
        onClearFilter={() => {}}
        onLoadMore={() => {}}
        detailExecution={detail}
        canInsertSqlDraft
        onOpenDetail={(execution) => {
          if (execution.kind === "execution") setDetail(execution);
        }}
        onCloseDetail={() => setDetail(null)}
      />
    </>
  );
}

describe("QueryHistoryPanel BYOA handoff", () => {
  it.each(["prompt input", "closing sheet", "document body"])(
    "restores focus appropriately when %s has focus during the handoff",
    async (where) => {
      const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
        .mockReturnValue({ length: 1 } as DOMRectList);
      const user = userEvent.setup();
      try {
        render(
          <NextIntlClientProvider locale="en" messages={en}>
            <ByoaCopilotProvider>
              <Harness />
            </ByoaCopilotProvider>
          </NextIntlClientProvider>,
        );
        await user.click(await screen.findByRole("button", { name: /SELECT 1/ }));
        const sheet = await screen.findByRole("dialog");
        const prompt = screen.getByLabelText("BYOA prompt");
        const drawerClose = document.getElementById("byoa-drawer-close");
        const exit = Promise.withResolvers<void>();
        sheet.getAnimations = () => [{ finished: exit.promise } as unknown as Animation];

        await user.click(screen.getByTestId("history-detail-byoa-trigger"));
        await waitFor(() => expect(sheet).toHaveAttribute("inert"));
        const target = where === "prompt input" ? prompt : where === "closing sheet" ? sheet : document.body;
        act(() => {
          if (target === document.body && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          else target.focus();
        });
        expect(target).toHaveFocus();

        exit.resolve();
        await waitFor(() => expect(sheet).not.toBeInTheDocument());
        expect(where === "prompt input" ? prompt : drawerClose).toHaveFocus();
      } finally {
        clientRects.mockRestore();
      }
    },
  );

  it("keeps focus on a focusable SVG edge during the handoff exit", async () => {
    const clientRects = vi.spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue({ length: 1 } as DOMRectList);
    const user = userEvent.setup();
    try {
      render(
        <NextIntlClientProvider locale="en" messages={en}>
          <ByoaCopilotProvider>
            <Harness />
          </ByoaCopilotProvider>
        </NextIntlClientProvider>,
      );
      await user.click(await screen.findByRole("button", { name: /SELECT 1/ }));
      const sheet = await screen.findByRole("dialog");
      const exit = Promise.withResolvers<void>();
      sheet.getAnimations = () => [{ finished: exit.promise } as unknown as Animation];

      await user.click(screen.getByTestId("history-detail-byoa-trigger"));
      await waitFor(() => expect(sheet).toHaveAttribute("inert"));
      const edge = screen.getByLabelText("workbench edge");
      act(() => edge.focus());
      expect(edge).toHaveFocus();

      exit.resolve();
      await waitFor(() => expect(sheet).not.toBeInTheDocument());
      expect(edge).toHaveFocus();
      expect(document.getElementById("byoa-drawer-close")).not.toHaveFocus();
    } finally {
      clientRects.mockRestore();
    }
  });
});
