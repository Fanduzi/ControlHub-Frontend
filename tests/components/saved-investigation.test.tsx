import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { RerunInvestigationButton } from "@/components/investigations/rerun-investigation-button";
import { SavedInvestigationView } from "@/components/investigations/saved-investigation-view";
import { SaveInvestigationForm } from "@/components/investigations/save-investigation-form";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import type { SavedInvestigationRun } from "@/types/investigation";

const getTranslationsMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const saveInvestigationMock = vi.hoisted(() => vi.fn());
const rerunInvestigationMock = vi.hoisted(() => vi.fn());

vi.mock("next-intl/server", () => ({ getTranslations: getTranslationsMock }));

const scopedMessages = (namespace?: string) => (namespace ?? "").split(".").filter(Boolean)
  .reduce<Record<string, unknown>>((node, key) => (node[key] ?? {}) as Record<string, unknown>, en as unknown as Record<string, unknown>);
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl")>()),
  useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock("@/services/investigations", () => ({
  saveInvestigation: saveInvestigationMock,
  rerunInvestigation: rerunInvestigationMock,
}));

const run: SavedInvestigationRun = {
  id: 12,
  serviceId: 101,
  environmentId: 2,
  parentRunId: 11,
  conclusion: "p95 rose after the staging deploy; causality unconfirmed",
  capturedAt: "2026-12-03T22:05:00Z",
  execution: {
    executionId: "77",
    lockEvidence: {
      targetId: 55, recordedAt: "2026-12-03T21:58:30Z", status: "lock_wait_observed",
      wait: { observedAt: "2026-12-03T21:58:30Z", blockingSessions: 1 },
    },
  },
  evidence: {
    service: { serviceId: 101, name: "orders-api", owner: "Platform Team", declaredTeam: "ControlHub maintainers" },
    environmentId: 2,
    windowStart: "2026-12-03T22:00:00Z",
    windowEnd: "2026-12-04T22:00:00Z",
    deployments: [],
    selected: {
      eventId: "orders-1", serviceId: 101, environmentId: 2,
      deployedAt: "2026-12-03T21:58:00Z",
      sourceUrl: "https://github.com/Fanduzi/ControlHub-Backend/commit/428483b8c875bae9b0e7275943969331ce4c709a",
    },
    dependencies: [{ resourceId: 55, name: "orders-database", type: "database_cluster", freshness: "current" }],
    topologyTruncated: false,
    deploymentTruncated: false,
    latency: {
      state: "available", source: "Prometheus", metric: "http_request_duration_seconds_bucket",
      start: "2026-12-03T21:43:00Z", end: "2026-12-03T22:13:00Z", sampledAt: "2026-12-03T22:05:00Z",
      stepSeconds: 15, hasGaps: false,
      points: [{ at: "2026-12-03T21:57:45Z", seconds: 0.12 }, { at: "2026-12-03T21:58:00Z", seconds: 0.31 }],
    },
  },
};

describe("saved investigation", () => {
  it("reopens exactly the captured evidence and its conclusion", async () => {
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    render(await SavedInvestigationView({ run, environment: "Staging", locale: "en" }));

    expect(screen.getByText(run.conclusion)).toBeInTheDocument();
    expect(screen.getByText(/^Captured /, { selector: "time" })).toHaveAttribute("datetime", run.capturedAt);
    expect(screen.getByText(/Staging · orders-api/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Deployment source" })).toHaveAttribute("href", run.evidence.selected?.sourceUrl);
    expect(screen.getByRole("link", { name: "orders-database" })).toHaveAttribute("href", "/resources/55");
    expect(screen.getByText(/PostgreSQL reported a lock wait at/)).toBeInTheDocument();
    expect(screen.getByText(/with 1 blocking session/)).toHaveAttribute("datetime", run.execution?.lockEvidence?.wait?.observedAt);
    expect(screen.getByRole("link", { name: "Open the database evidence" })).toHaveAttribute("href", "/resources/55");
    expect(screen.getByRole("link", { name: "#11" })).toHaveAttribute("href", "/investigations/11");
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("0.310");
  });

  it("reopens the captured error rate beside the latency evidence", async () => {
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    render(await SavedInvestigationView({
      run: {
        ...run,
        evidence: {
          ...run.evidence,
          errorRate: {
            state: "available", source: "Prometheus", metric: "http_requests_total",
            start: "2026-12-03T21:43:00Z", end: "2026-12-03T22:13:00Z", sampledAt: "2026-12-03T22:05:00Z",
            stepSeconds: 15, hasGaps: false,
            points: [{ at: "2026-12-03T21:57:45Z", ratio: 0.02 }, { at: "2026-12-03T21:58:00Z", ratio: 0.125 }],
          },
        },
      },
      environment: "Staging",
      locale: "en",
    }));

    const [latencyChart, errorRateChart] = screen.getAllByRole("img");
    expect(latencyChart).toHaveAccessibleName(expect.stringContaining("0.310"));
    expect(errorRateChart).toHaveAccessibleName(expect.stringContaining("12.5%"));
    expect(screen.getByText(en.pages.resourceDetail.serviceInvestigation.errorRate.title)).toBeInTheDocument();
  });

  it("does not invent a deployment or an execution when the run has none", async () => {
    const messages = en.pages.investigationDetail;
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    render(await SavedInvestigationView({
      run: { ...run, parentRunId: null, execution: undefined, evidence: { ...run.evidence, selected: null, dependencies: [] } },
      environment: "Staging",
      locale: "en",
    }));

    expect(screen.queryByRole("link", { name: "Deployment source" })).not.toBeInTheDocument();
    expect(screen.queryByText(messages.execution)).not.toBeInTheDocument();
    expect(screen.getByText(messages.noDependencies)).toBeInTheDocument();
    expect(screen.getByText(messages.conclusion)).toBeInTheDocument();
  });

  it("renders visibility badge, author label, and non-PG execution summary", async () => {
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    render(await SavedInvestigationView({
      run: {
        ...run,
        visibility: "shared",
        ownedByCaller: true,
        authorLabel: "alice@example.com",
        execution: {
          executionId: "91",
          summary: {
            targetId: 88,
            targetName: "analytics-ch",
            engine: "clickhouse",
            status: "succeeded",
            rowCount: 42,
            recordedAt: "2026-12-03T21:59:00Z",
          },
        },
      },
      environment: "Staging",
      locale: "en",
    }));

    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.getByText("By alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("#91")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "analytics-ch" })).toHaveAttribute("href", "/resources/88");
    expect(screen.getByText(/clickhouse · succeeded · 42 row\(s\)/)).toBeInTheDocument();
  });

  it("renders summary and redaction notice without executionId or lock wait for non-owners", async () => {
    const messages = en.pages.investigationDetail;
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    render(await SavedInvestigationView({
      run: {
        ...run,
        visibility: "shared",
        ownedByCaller: false,
        authorLabel: "bob@example.com",
        execution: {
          summary: {
            targetId: 55,
            engine: "postgresql",
            status: "succeeded",
            rowCount: 3,
            recordedAt: "2026-12-03T21:59:00Z",
          },
          ownerOnlyRedacted: true,
        },
      },
      environment: "Staging",
      locale: "en",
    }));

    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.getByText("By bob@example.com")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "#55" })).toHaveAttribute("href", "/resources/55");
    expect(screen.getByText(/postgresql · succeeded · 3 row\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(messages.executionRedacted)).toBeInTheDocument();
    expect(screen.queryByText("#77")).not.toBeInTheDocument();
    expect(screen.queryByText(/blocking session/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: messages.databaseEvidence })).not.toBeInTheDocument();
  });

  it("keeps latency M11 selectors unique when errorRate is disabled and fails closed on redacted private fields", async () => {
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "en", messages: scopedMessages(namespace) as never }));
    const { container } = render(await SavedInvestigationView({
      run: {
        ...run,
        visibility: "shared",
        ownedByCaller: false,
        execution: {
          executionId: "77",
          lockEvidence: run.execution?.lockEvidence,
          ownerOnlyRedacted: true,
          summary: {
            targetId: 55,
            targetName: "orders-pg",
            engine: "postgresql",
            status: "timeout",
            rowCount: 0,
            recordedAt: "2026-12-03T21:59:00Z",
          },
        },
        evidence: {
          ...run.evidence,
          errorRate: {
            state: "disabled", source: "Prometheus", metric: "",
            start: "2026-12-03T21:43:00Z", end: "2026-12-03T22:13:00Z", sampledAt: "2026-12-03T22:05:00Z",
            stepSeconds: 15, hasGaps: false, points: [],
          },
        },
      },
      environment: "Staging",
      locale: "en",
    }));

    expect(screen.getAllByRole("img")).toHaveLength(1);
    const capturedTimes = Array.from(container.querySelectorAll("figure time"))
      .filter((el) => /captured/i.test(el.textContent ?? ""));
    expect(capturedTimes).toHaveLength(1);
    expect(container.querySelectorAll("figure circle title")).toHaveLength(2);
    expect(screen.queryByText("#77")).not.toBeInTheDocument();
    expect(screen.queryByText(/blocking session/i)).not.toBeInTheDocument();
    expect(screen.getByText(/postgresql · timeout · 0 row\(s\)/)).toBeInTheDocument();
  });

  it("localizes known execution summary statuses in zh-CN", async () => {
    const zhScoped = (namespace?: string) => (namespace ?? "").split(".").filter(Boolean)
      .reduce<Record<string, unknown>>((node, key) => (node[key] ?? {}) as Record<string, unknown>, zhCN as unknown as Record<string, unknown>);
    getTranslationsMock.mockImplementation(async (namespace?: string) =>
      createTranslator({ locale: "zh-CN", messages: zhScoped(namespace) as never }));
    render(await SavedInvestigationView({
      run: {
        ...run,
        visibility: "shared",
        ownedByCaller: false,
        execution: {
          ownerOnlyRedacted: true,
          summary: {
            targetId: 55,
            targetName: "orders-pg",
            engine: "postgresql",
            status: "timeout",
            rowCount: 0,
            recordedAt: "2026-12-03T21:59:00Z",
          },
        },
      },
      environment: "Staging",
      locale: "zh-CN",
    }));

    expect(screen.getByText(/postgresql · 超时 · 0 行/)).toBeInTheDocument();
  });
});

describe("save investigation form", () => {
  it("refuses an empty conclusion without calling the API", async () => {
    saveInvestigationMock.mockReset();
    render(<SaveInvestigationForm resourceId={101} reviewed={run.evidence} deployment="orders-1" captureToken="signed-review" />);

    await userEvent.click(screen.getByRole("button", { name: /save investigation/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/write a conclusion/i);
    expect(saveInvestigationMock).not.toHaveBeenCalled();
  });

  it("saves with personal visibility by default and opens the stored run", async () => {
    saveInvestigationMock.mockReset();
    pushMock.mockReset();
    saveInvestigationMock.mockResolvedValue({ id: 34 });
    render(<SaveInvestigationForm resourceId={101} reviewed={run.evidence} deployment="orders-1" captureToken="signed-review" />);

    expect(screen.getByLabelText(/visibility/i)).toHaveValue("personal");
    await userEvent.type(screen.getByLabelText(/conclusion/i), "p95 rose after the deploy");
    await userEvent.type(screen.getByLabelText(/linked execution/i), "77");
    await userEvent.click(screen.getByRole("button", { name: /save investigation/i }));

    await waitFor(() => expect(saveInvestigationMock).toHaveBeenCalledWith(101, {
      deployment: "orders-1", conclusion: "p95 rose after the deploy", visibility: "personal", executionId: "77",
      evidence: run.evidence, captureToken: "signed-review",
    }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/investigations/34"));
  });

  it("submits shared visibility when selected", async () => {
    saveInvestigationMock.mockReset();
    pushMock.mockReset();
    saveInvestigationMock.mockResolvedValue({ id: 35 });
    render(<SaveInvestigationForm resourceId={101} reviewed={run.evidence} deployment="orders-1" captureToken="signed-review" />);

    await userEvent.type(screen.getByLabelText(/conclusion/i), "shared team finding");
    await userEvent.selectOptions(screen.getByLabelText(/visibility/i), "shared");
    await userEvent.click(screen.getByRole("button", { name: /save investigation/i }));

    await waitFor(() => expect(saveInvestigationMock).toHaveBeenCalledWith(101, {
      deployment: "orders-1", conclusion: "shared team finding", visibility: "shared",
      evidence: run.evidence, captureToken: "signed-review",
    }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/investigations/35"));
  });
});

describe("rerun investigation button", () => {
  it("calls rerunInvestigation and navigates to the new run", async () => {
    rerunInvestigationMock.mockReset();
    pushMock.mockReset();
    rerunInvestigationMock.mockResolvedValue({ id: 99 });
    render(<RerunInvestigationButton runId={12} />);

    await userEvent.click(screen.getByRole("button", { name: /Re-run with current evidence/ }));

    await waitFor(() => expect(rerunInvestigationMock).toHaveBeenCalledWith(12));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/investigations/99"));
  });
});
