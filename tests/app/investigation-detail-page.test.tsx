import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import InvestigationDetailPage from "@/app/(console)/investigations/[id]/page";
import { copyToClipboard } from "@/lib/clipboard";
import en from "@/messages/en.json";
import type { SavedInvestigationRun } from "@/types/investigation";

const { getLocaleMock, getTranslationsMock, getInvestigationMock } = vi.hoisted(() => ({
  getLocaleMock: vi.fn(),
  getTranslationsMock: vi.fn(),
  getInvestigationMock: vi.fn(),
}));

const scopedMessages = (namespace?: string) =>
  (namespace ?? "")
    .split(".")
    .filter(Boolean)
    .reduce<Record<string, unknown>>(
      (node, key) => (node[key] ?? {}) as Record<string, unknown>,
      en as unknown as Record<string, unknown>,
    );

vi.mock("next-intl/server", () => ({
  getLocale: getLocaleMock,
  getTranslations: getTranslationsMock,
}));

vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl")>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  useRouter: () => ({ push: vi.fn() }),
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
    dependencies: [{ resourceId: 55, name: "orders-pg", type: "database_cluster", freshness: "current" }],
    topologyTruncated: false,
    deploymentTruncated: false,
  },
};

describe("/investigations/[id] page agent context handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLocaleMock.mockResolvedValue("en");
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }),
    );
  });

  it("includes executionId when caller owns the run and it is not ownerOnlyRedacted", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce(baseRun);

    render(await InvestigationDetailPage({ params: Promise.resolve({ id: "12" }) }));

    await user.click(screen.getByTestId("saved-investigation-copy-agent-context"));

    expect(copyToClipboard).toHaveBeenCalledTimes(1);
    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.kind).toBe("saved_investigation");
    expect(envelope.path).toBe("/investigations/12");
    expect(envelope.subject).toMatchObject({
      runId: 12,
      serviceId: 101,
      serviceName: "orders-api",
      environmentId: 2,
      visibility: "shared",
      executionId: "77",
    });
    expect("executionRedacted" in envelope.subject).toBe(false);
  });

  it("strips executionId and marks executionRedacted=true for non-owners or ownerOnlyRedacted runs", async () => {
    const user = userEvent.setup();
    getInvestigationMock.mockResolvedValueOnce({
      ...baseRun,
      ownedByCaller: false,
      execution: {
        ...baseRun.execution,
        executionId: "77",
        ownerOnlyRedacted: true,
      },
    });

    render(await InvestigationDetailPage({ params: Promise.resolve({ id: "12" }) }));

    await user.click(screen.getByTestId("saved-investigation-copy-agent-context"));

    const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
    expect(copied).not.toContain('"executionId"');
    expect(copied).not.toContain('"77"');
    const envelope = JSON.parse(copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}");
    expect(envelope.subject.executionRedacted).toBe(true);
  });
});
