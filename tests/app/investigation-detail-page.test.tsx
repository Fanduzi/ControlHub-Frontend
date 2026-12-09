import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import InvestigationDetailPage from "@/app/(console)/investigations/[id]/page";
import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { copyToClipboard } from "@/lib/clipboard";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";
import type { SavedInvestigationRun } from "@/types/investigation";

const { getInvestigationMock } = vi.hoisted(() => ({
  getInvestigationMock: vi.fn(),
}));

vi.mock("@/services/investigations", () => ({
  getInvestigation: getInvestigationMock,
  rerunInvestigation: vi.fn(),
}));

vi.mock("@/components/investigations/saved-investigation-view", () => ({
  SavedInvestigationView: ({ run }: { run: SavedInvestigationRun }) => (
    <div data-testid="saved-investigation-view-stub">run:{run.id}</div>
  ),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

const baseRun: SavedInvestigationRun = {
  id: 12,
  serviceId: 101,
  environmentId: 2,
  visibility: "shared",
  ownedByCaller: true,
  conclusion: "p95 latency rose after deployment",
  capturedAt: "2026-12-03T22:05:00Z",
  execution: {
    executionId: "77",
    summary: {
      targetId: 55,
      engine: "postgresql",
      status: "succeeded",
      rowCount: 3,
      recordedAt: "2026-12-03T21:59:00Z",
    },
  },
  evidence: {
    service: { serviceId: 101, name: "orders-api" },
    environmentId: 2,
    windowStart: "2026-12-03T22:00:00Z",
    windowEnd: "2026-12-04T22:00:00Z",
    deployments: [],
    selected: {
      eventId: "orders-1",
      serviceId: 101,
      environmentId: 2,
      deployedAt: "2026-12-03T21:58:00Z",
      sourceUrl: "https://example.com/commit/1",
    },
    dependencies: [
      {
        resourceId: 55,
        name: "orders-pg",
        type: "database_cluster",
        freshness: "current",
      },
    ],
    topologyTruncated: false,
    deploymentTruncated: false,
  },
};

describe("/investigations/[id] page agent context handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes executionId when caller owns the run and it is not ownerOnlyRedacted, using canonical IDs only", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce(baseRun);

    renderWithPageProviders(<InvestigationDetailPage />, {
      route: "/investigations/12",
      path: "/investigations/:id",
      locale: "en",
    });

    await user.click(
      await screen.findByTestId("saved-investigation-copy-agent-context"),
    );

    expect(copyToClipboard).toHaveBeenCalledTimes(1);
    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const envelope = JSON.parse(
      copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}",
    );
    expect(envelope.kind).toBe("saved_investigation");
    expect(envelope.path).toBe("/investigations/12");
    expect(envelope.subject).toMatchObject({
      runId: 12,
      serviceId: 101,
      environmentId: 2,
      visibility: "shared",
      executionId: "77",
    });
    expect("serviceName" in envelope.subject).toBe(false);
    expect("executionRedacted" in envelope.subject).toBe(false);
  });

  it("sets executionRedacted=true when ownerOnlyRedacted is true alone (even if ownedByCaller is true and executionId absent)", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce({
      ...baseRun,
      ownedByCaller: true,
      execution: {
        ownerOnlyRedacted: true,
        summary: baseRun.execution?.summary,
      },
    });

    renderWithPageProviders(<InvestigationDetailPage />, {
      route: "/investigations/12",
      path: "/investigations/:id",
      locale: "en",
    });

    await user.click(
      await screen.findByTestId("saved-investigation-copy-agent-context"),
    );

    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    expect(copied).not.toContain('"executionId"');
    const envelope = JSON.parse(
      copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}",
    );
    expect(envelope.subject.executionRedacted).toBe(true);
  });

  it("sets executionRedacted=true when ownedByCaller is false alone (with or without execution)", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce({
      ...baseRun,
      ownedByCaller: false,
      execution: undefined,
    });

    const first = renderWithPageProviders(<InvestigationDetailPage />, {
      route: "/investigations/12",
      path: "/investigations/:id",
      locale: "en",
    });
    await user.click(
      await screen.findByTestId("saved-investigation-copy-agent-context"),
    );
    const firstCopied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const firstEnvelope = JSON.parse(
      firstCopied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}",
    );
    expect("executionId" in firstEnvelope.subject).toBe(false);
    expect(firstEnvelope.subject.executionRedacted).toBe(true);
    first.unmount();

    vi.mocked(copyToClipboard).mockClear();
    getInvestigationMock.mockResolvedValueOnce({
      ...baseRun,
      ownedByCaller: false,
      execution: {
        executionId: "77",
        ownerOnlyRedacted: false,
      },
    });

    renderWithPageProviders(<InvestigationDetailPage />, {
      route: "/investigations/12",
      path: "/investigations/:id",
      locale: "en",
    });
    await user.click(
      await screen.findByTestId("saved-investigation-copy-agent-context"),
    );
    const secondCopied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    expect(secondCopied).not.toContain('"executionId"');
    expect(secondCopied).not.toContain('"77"');
    const secondEnvelope = JSON.parse(
      secondCopied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}",
    );
    expect(secondEnvelope.subject.executionRedacted).toBe(true);
  });

  it("opens BYOA Copilot drawer with saved_investigation context and preserves executionRedacted=true", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce({
      ...baseRun,
      ownedByCaller: false,
      execution: {
        executionId: "77",
        ownerOnlyRedacted: true,
      },
    });

    renderWithPageProviders(
      <ByoaCopilotProvider>
        <InvestigationDetailPage />
        <ByoaCopilotDrawer />
      </ByoaCopilotProvider>,
      {
        route: "/investigations/12",
        path: "/investigations/:id",
        locale: "en",
      },
    );

    await user.click(
      await screen.findByTestId("saved-investigation-byoa-trigger"),
    );
    expect(screen.getByTestId("byoa-copilot-drawer")).toBeInTheDocument();
    const card = screen.getByTestId("byoa-attached-context-card");
    expect(card).toHaveTextContent("/investigations/12");
    expect(card.textContent).not.toContain("exec: 77");
  });
});
