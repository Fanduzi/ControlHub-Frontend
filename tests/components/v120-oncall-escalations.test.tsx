import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/oncall", () => ({
  listOncallSchedules: vi.fn(),
  getOncallSchedule: vi.fn(),
  createOncallSchedule: vi.fn(),
  updateOncallSchedule: vi.fn(),
  deleteOncallSchedule: vi.fn(),
  getOncallCurrent: vi.fn(),
  getOncallTimeline: vi.fn(),
  createOncallOverride: vi.fn(),
  deleteOncallOverride: vi.fn(),
  listEscalationPolicies: vi.fn(),
  createEscalationPolicy: vi.fn(),
  updateEscalationPolicy: vi.fn(),
  deleteEscalationPolicy: vi.fn(),
}));

vi.mock("@/services/teams", () => ({
  listPublicTeams: vi.fn().mockResolvedValue({
    items: [
      { id: 10, slug: "sre", name: "SRE Core", description: "", ownerId: null, version: 1 },
    ],
  }),
  listAdminTeamMembers: vi.fn().mockResolvedValue({
    items: [
      {
        teamId: 10,
        userId: 1,
        email: "alice@example.com",
        displayName: "Alice",
        userRole: "admin",
        role: "lead",
        source: "manual",
        createdAt: "2026-12-10T00:00:00Z",
      },
    ],
  }),
}));

vi.mock("@/services/webhooks", () => ({
  listGovernanceWebhooks: vi.fn().mockResolvedValue({
    items: [],
    supportedEvents: [],
  }),
}));

import { OncallPage } from "@/components/oncall/oncall-page";
import { OperatorSessionProvider } from "@/components/providers/operator-session-provider";
import enMessages from "@/messages/en.json";
import { ApiError } from "@/services/api-client";
import {
  createEscalationPolicy,
  createOncallOverride,
  getOncallCurrent,
  getOncallSchedule,
  getOncallTimeline,
  listEscalationPolicies,
  listOncallSchedules,
} from "@/services/oncall";
import type { OncallSchedule } from "@/types/oncall";

const mockListSchedules = vi.mocked(listOncallSchedules);
const mockGetSchedule = vi.mocked(getOncallSchedule);
const mockGetCurrent = vi.mocked(getOncallCurrent);
const mockGetTimeline = vi.mocked(getOncallTimeline);
const mockCreateOverride = vi.mocked(createOncallOverride);
const mockListPolicies = vi.mocked(listEscalationPolicies);
const mockCreatePolicy = vi.mocked(createEscalationPolicy);

const SAMPLE_SCHEDULE: OncallSchedule = {
  id: 11,
  teamId: 10,
  teamSlug: "sre",
  teamName: "SRE Core",
  name: "SRE Primary",
  timezone: "Asia/Shanghai",
  rotationStartDate: "2026-12-01",
  handoffTime: "09:00",
  shiftLengthDays: 7,
  active: true,
  members: [
    {
      id: 1,
      scheduleId: 11,
      position: 0,
      userId: 1,
      displayName: "Alice",
      effectiveFrom: "2026-12-01T01:00:00Z",
      effectiveTo: null,
    },
  ],
  overrides: [],
  createdBy: 1,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

function renderOncall() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider locale="en" messages={enMessages}>
        <OperatorSessionProvider
          initialIdentity={{
            email: "admin@example.com",
            displayName: "Admin",
            role: "admin",
          }}
        >
          <OncallPage />
        </OperatorSessionProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("OncallPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListSchedules.mockResolvedValue({ items: [SAMPLE_SCHEDULE] });
    mockGetSchedule.mockResolvedValue(SAMPLE_SCHEDULE);
    mockGetCurrent.mockResolvedValue({
      scheduleId: 11,
      timezone: "Asia/Shanghai",
      evaluatedAt: "2026-12-11T03:00:00Z",
      nextHandoffAt: "2026-12-15T01:00:00Z",
      onCall: {
        userId: 1,
        displayName: "Alice",
        source: "rotation",
        overrideId: null,
        startsAt: "2026-12-08T01:00:00Z",
        endsAt: "2026-12-15T01:00:00Z",
      },
    });
    mockGetTimeline.mockResolvedValue({
      scheduleId: 11,
      timezone: "Asia/Shanghai",
      from: "2026-12-11T03:00:00Z",
      to: "2026-12-25T03:00:00Z",
      segments: [
        {
          userId: 1,
          displayName: "Alice",
          source: "rotation",
          overrideId: null,
          startsAt: "2026-12-11T03:00:00Z",
          endsAt: "2026-12-15T01:00:00Z",
        },
      ],
    });
    mockListPolicies.mockResolvedValue({ items: [] });
  });

  it("renders current on-call responder, 14-day timeline, and surfaces 409 oncall_override_conflict cleanly", async () => {
    const user = userEvent.setup();
    mockCreateOverride.mockRejectedValueOnce(
      new ApiError(
        409,
        "override overlaps",
        undefined,
        "oncall_override_conflict",
      ),
    );

    renderOncall();

    expect(
      await screen.findByTestId("oncall-current-responder-11"),
    ).toHaveTextContent("Alice");
    expect(screen.getByTestId("oncall-current-source-11")).toHaveTextContent(
      "Primary rotation",
    );
    expect(screen.getByTestId("oncall-segment-11-0")).toBeInTheDocument();

    await user.click(screen.getByTestId("oncall-add-override-11"));
    const dialog = await screen.findByTestId("oncall-override-dialog");
    await user.click(within(dialog).getByTestId("oncall-override-submit"));

    expect(
      await within(dialog).findByTestId("oncall-override-error"),
    ).toHaveTextContent("overlaps an existing override");
  });

  it("creates a multi-step escalation policy on the Escalation Policies tab", async () => {
    const user = userEvent.setup();
    mockCreatePolicy.mockResolvedValueOnce({
      id: 21,
      teamId: 10,
      teamSlug: "sre",
      teamName: "SRE Core",
      name: "SRE Default",
      repeatCount: 1,
      isDefault: true,
      active: true,
      fallbackWebhookId: null,
      steps: [
        {
          id: 1,
          policyId: 21,
          stepOrder: 1,
          delayMinutes: 0,
          targetType: "oncall_schedule",
          targetId: 11,
        },
      ],
      createdBy: 1,
      createdAt: "2026-12-11T03:00:00Z",
      updatedAt: "2026-12-11T03:00:00Z",
    });

    renderOncall();
    await screen.findByTestId("oncall-schedule-card-11");

    await user.click(screen.getByTestId("oncall-tab-policies"));
    await user.click(screen.getByTestId("oncall-create-policy-button"));
    const dialog = await screen.findByTestId("escalation-policy-dialog");
    await user.type(
      within(dialog).getByTestId("escalation-policy-name-input"),
      "SRE Default",
    );
    await user.click(within(dialog).getByTestId("escalation-policy-submit"));

    await waitFor(() => {
      expect(mockCreatePolicy).toHaveBeenCalledWith(
        expect.objectContaining({
          teamId: 10,
          name: "SRE Default",
        }),
      );
    });
  });
});
