import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import { ByoaCopilotDrawer } from "@/components/byoa/byoa-copilot-drawer";
import { ByoaCopilotProvider } from "@/components/byoa/byoa-copilot-provider";
import { ServiceInvestigationPanel } from "@/components/resources/service-investigation-panel";
import { copyToClipboard } from "@/lib/clipboard";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import type {
  InvestigationErrorRate,
  ServiceInvestigation,
} from "@/types/resource";

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/router", () => ({
  usePathname: () => "/resources",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/services/investigations", () => ({ saveInvestigation: vi.fn() }));

const investigation: ServiceInvestigation = {
  service: {
    serviceId: 101,
    name: "orders-api",
    owner: "Platform Team",
    declaredTeam: "ControlHub maintainers",
  },
  environmentId: 2,
  windowStart: "2026-12-02T22:00:00Z",
  windowEnd: "2026-12-03T22:00:00Z",
  deployments: [
    {
      eventId: "orders-1",
      serviceId: 101,
      environmentId: 2,
      deployedAt: "2026-12-03T21:58:00Z",
      sourceUrl:
        "https://github.com/Fanduzi/ControlHub-Backend/commit/428483b8c875bae9b0e7275943969331ce4c709a",
    },
  ],
  selected: {
    eventId: "orders-1",
    serviceId: 101,
    environmentId: 2,
    deployedAt: "2026-12-03T21:58:00Z",
    sourceUrl:
      "https://github.com/Fanduzi/ControlHub-Backend/commit/428483b8c875bae9b0e7275943969331ce4c709a",
  },
  dependencies: [
    {
      resourceId: 55,
      name: "orders-database",
      type: "database_cluster",
      freshness: "current",
    },
  ],
  topologyTruncated: false,
  deploymentTruncated: false,
  captureToken: "signed-review",
  latency: {
    state: "available",
    source: "Prometheus",
    metric: "http_request_duration_seconds_bucket",
    start: "2026-12-03T21:43:00Z",
    end: "2026-12-03T22:13:00Z",
    sampledAt: "2026-12-03T22:00:12Z",
    stepSeconds: 15,
    hasGaps: false,
    points: [
      { at: "2026-12-03T21:57:45Z", seconds: 0.12 },
      { at: "2026-12-03T21:58:00Z", seconds: 0.14 },
      { at: "2026-12-03T21:58:15Z", seconds: 0.31 },
    ],
  },
};

const errorRate: InvestigationErrorRate = {
  state: "available",
  source: "Prometheus",
  metric: "http_requests_total",
  start: "2026-12-03T21:43:00Z",
  end: "2026-12-03T22:13:00Z",
  sampledAt: "2026-12-03T22:00:12Z",
  stepSeconds: 15,
  hasGaps: false,
  points: [
    { at: "2026-12-03T21:57:45Z", ratio: 0.02 },
    { at: "2026-12-03T21:58:00Z", ratio: 0.125 },
  ],
};

for (const [locale, catalog] of [["en", en], ["zh-CN", zhCN]] as const) {
  describe(`service investigation coverage in ${locale}`, () => {
    const messages = catalog.pages.resourceDetail.serviceInvestigation;

    function renderPanel(result: ServiceInvestigation) {
      return render(
        <IntlProvider locale={locale} messages={catalog} timeZone="Asia/Shanghai">
          <ServiceInvestigationPanel
            investigation={result}
            environment="Staging"
            locale={locale}
          />
        </IntlProvider>,
      );
    }

    it("carries the selected deployment and its recorded dependency", () => {
      renderPanel(investigation);

      const source = screen.getByRole("link", { name: messages.source });
      expect(source).toHaveAttribute("href", investigation.selected?.sourceUrl);
      expect(
        screen.getByText(new RegExp(`Staging · ${investigation.service.name}`)),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.team.replace(
            "{team}",
            investigation.service.declaredTeam ?? "",
          ),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "orders-database" }),
      ).toHaveAttribute("href", "/resources/55");
      expect(screen.getByText(messages.freshness.current)).toBeInTheDocument();
      expect(screen.getByText(messages.causality)).toBeInTheDocument();
    });

    it("plots latency on the deployment axis with its source", () => {
      renderPanel(investigation);

      const chart = screen.getByRole("img");
      expect(chart.getAttribute("aria-label")).toContain("0.310");
      expect(screen.getByText(messages.latency.deployment)).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.latency.source
            .replace("{source}", "Prometheus")
            .replace("{metric}", "http_request_duration_seconds_bucket"),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.latency.range
            .replace("{peak}", "0.310")
            .replace("{count}", "3"),
        ),
      ).toBeInTheDocument();
    });

    it("separates missing samples from a missing source", () => {
      renderPanel({
        ...investigation,
        latency: { ...investigation.latency!, hasGaps: true },
      });
      expect(
        screen.getByText(
          messages.latency.range
            .replace("{peak}", "0.310")
            .replace("{count}", "3") + ` · ${messages.latency.gaps}`,
        ),
      ).toBeInTheDocument();
    });

    it("plots the configured error rate next to latency", () => {
      renderPanel({ ...investigation, errorRate });

      const [latencyChart, errorRateChart] = screen.getAllByRole("img");
      expect(latencyChart).toHaveAccessibleName(
        expect.stringContaining("0.310"),
      );
      expect(errorRateChart).toHaveAccessibleName(
        expect.stringContaining("12.5%"),
      );
      expect(screen.getByText(messages.errorRate.title)).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.errorRate.range
            .replace("{peak}", "12.5")
            .replace("{count}", "2"),
        ),
      ).toBeInTheDocument();
    });

    it("keeps latency as the only chart when error rate is disabled", () => {
      const { container } = renderPanel({
        ...investigation,
        errorRate: { ...errorRate, state: "disabled", metric: "", points: [] },
      });

      expect(screen.getByRole("img")).toHaveAccessibleName(
        expect.stringContaining("0.310"),
      );
      expect(
        screen.getByText(messages.errorRate.state.disabled),
      ).toBeInTheDocument();
      const capturedTimes = Array.from(
        container.querySelectorAll("figure time"),
      ).filter((el) => /captured|采集/i.test(el.textContent ?? ""));
      expect(capturedTimes).toHaveLength(1);
      expect(container.querySelectorAll("figure circle title")).toHaveLength(3);
    });

    it("reports an unavailable source without hiding the deployment", () => {
      renderPanel({
        ...investigation,
        latency: {
          ...investigation.latency!,
          state: "source_unavailable",
          sampledAt: undefined,
          points: [],
        },
      });

      expect(
        screen.getByText(messages.latency.state.source_unavailable),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: messages.source }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
    });

    it("asks for a receipt instead of assuming one", () => {
      renderPanel({ ...investigation, selected: null });

      expect(screen.getByText(messages.selectHint)).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: messages.source }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: /orders-1/ })).toHaveAttribute(
        "href",
        "?deployment=orders-1#service-investigation",
      );
      const panel = screen.getByRole("region", { name: messages.title });
      expect(panel).toHaveAttribute("id", "service-investigation");
      expect(panel).toHaveClass("scroll-mt-20");
    });

    it("reports incomplete coverage and stale evidence", () => {
      renderPanel({
        ...investigation,
        deployments: [],
        selected: null,
        deploymentTruncated: true,
        topologyTruncated: true,
        dependencies: [
          {
            resourceId: 55,
            name: "orders-database",
            type: "database_cluster",
            freshness: "stale",
          },
        ],
      });

      expect(
        screen.getByText(messages.deploymentsTruncated),
      ).toBeInTheDocument();
      expect(
        screen.getByText(messages.emptyDisplayedDeployments),
      ).toBeInTheDocument();
      expect(screen.getByText(messages.topologyTruncated)).toBeInTheDocument();
      expect(screen.getByText(messages.freshness.stale)).toBeInTheDocument();
    });

    it("renders the save form with personal visibility selected by default", () => {
      renderPanel(investigation);

      const visibilitySelect = screen.getByLabelText(
        messages.save.visibility,
      ) as HTMLSelectElement;
      expect(visibilitySelect).toHaveValue("personal");
      expect(
        screen.getByRole("option", {
          name: messages.save.visibilityOptions.personal,
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("option", {
          name: messages.save.visibilityOptions.shared,
        }),
      ).toBeInTheDocument();
    });

    it("copies a redacted service_investigation agent context pack without leaking captureToken", async () => {
      const user = userEvent.setup();
      vi.mocked(copyToClipboard).mockClear();
      renderPanel(investigation);

      await user.click(
        screen.getByTestId("service-investigation-copy-agent-context"),
      );

      expect(copyToClipboard).toHaveBeenCalledTimes(1);
      const copied = vi.mocked(copyToClipboard).mock.calls[0]?.[0] ?? "";
      expect(copied).toContain("controlhub-mcp");
      expect(copied).not.toContain("signed-review");
      const jsonBlock =
        copied.split("```json\n")[1]?.replace(/\n```$/, "") ?? "{}";
      const envelope = JSON.parse(jsonBlock);
      expect(envelope.kind).toBe("service_investigation");
      expect(envelope.path).toBe("/resources/101");
      expect(envelope.environment).toEqual({ id: 2 });
      expect(envelope.subject).toMatchObject({
        serviceId: 101,
        environmentId: 2,
        deploymentEventId: "orders-1",
        dependencyIds: [55],
        latencyState: "available",
      });
      expect("serviceName" in envelope.subject).toBe(false);
    });

    it("opens BYOA Copilot drawer with redacted service_investigation context without leaking captureToken", async () => {
      const user = userEvent.setup();
      render(
        <IntlProvider locale={locale} messages={catalog} timeZone="Asia/Shanghai">
          <ByoaCopilotProvider>
            <ServiceInvestigationPanel
              investigation={investigation}
              environment="Staging"
              locale={locale}
            />
            <ByoaCopilotDrawer />
          </ByoaCopilotProvider>
        </IntlProvider>,
      );

      await user.click(
        screen.getByTestId("service-investigation-byoa-trigger"),
      );
      const drawer = screen.getByTestId("byoa-copilot-drawer");
      expect(drawer).toBeInTheDocument();
      expect(
        screen.getByTestId("byoa-attached-context-card"),
      ).toHaveTextContent("/resources/101");
      expect(drawer.textContent).not.toContain("signed-review");
    });
  });
}
