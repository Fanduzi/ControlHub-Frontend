/// <reference types="vitest/jsdom" />

import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
      <button type="button" id="byoa-drawer-close">BYOA drawer close</button>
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
  it("keeps the handoff flag through the deferred close so finalFocus reaches the BYOA drawer", async () => {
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
      const row = await screen.findByRole("button", { name: /SELECT 1/ });
      await user.click(row);
      const byoaTrigger = await screen.findByTestId("history-detail-byoa-trigger");
      await user.click(byoaTrigger);

      await waitFor(() => {
        expect(document.getElementById("byoa-drawer-close")).toHaveFocus();
      });
      expect(row).not.toHaveFocus();
    } finally {
      clientRects.mockRestore();
    }
  });
});
