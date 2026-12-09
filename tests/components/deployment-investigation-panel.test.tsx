import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it } from "vitest";

import { DeploymentInvestigationPanel } from "@/components/resources/deployment-investigation-panel";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import type { DeploymentInvestigation } from "@/types/resource";

const investigation: DeploymentInvestigation = {
  symptomAt: "2026-12-02T22:00:00Z",
  windowStart: "2026-12-01T22:00:00Z",
  environmentId: 2,
  topologyTruncated: false,
  deploymentTruncated: false,
  services: [],
};

for (const [locale, catalog] of [["en", en], ["zh-CN", zhCN]] as const) {
  describe(`deployment investigation coverage in ${locale}`, () => {
    const messages = catalog.pages.resourceDetail.deploymentInvestigation;

    function renderPanel(result: DeploymentInvestigation) {
      return render(
        <IntlProvider locale={locale} messages={catalog} timeZone="Asia/Shanghai">
          <DeploymentInvestigationPanel
            investigation={result}
            environment="Staging"
            locale={locale}
          />
        </IntlProvider>,
      );
    }

    it("reports an empty subset when available topology was truncated", () => {
      renderPanel({ ...investigation, topologyTruncated: true });

      expect(screen.getByText(messages.topologyTruncated)).toBeInTheDocument();
      expect(
        screen.getByText(
          locale === "en"
            ? "No dependent services in the displayed topology."
            : "当前显示的拓扑中没有依赖服务。",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(messages.emptyServices)).not.toBeInTheDocument();
    });

    it("reports missing displayed receipts when another service fills the global limit", () => {
      const deployments = Array.from({ length: 50 }, (_, index) => ({
        eventId: `staging-deploy-${index}`,
        serviceId: 5,
        environmentId: 2,
        deployedAt: "2026-12-02T21:00:00Z",
        sourceUrl:
          "https://github.com/Fanduzi/ControlHub-Backend/commit/46ac6c44a46e492f45964912fd5d3f16183f6092",
      }));
      renderPanel({
        ...investigation,
        deploymentTruncated: true,
        services: [
          { serviceId: 5, name: "Backend", freshness: "current", deployments },
          { serviceId: 6, name: "Console", freshness: "stale", deployments: [] },
        ],
      });

      expect(screen.getByText(messages.deploymentTruncated)).toBeInTheDocument();
      expect(
        screen.getByText(
          locale === "en"
            ? "No deployment receipts shown for this service."
            : "当前结果未显示此服务的部署凭证。",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(messages.emptyDeployments),
      ).not.toBeInTheDocument();
    });

    it("deep-links each deployment into the service investigation", () => {
      const services: DeploymentInvestigation["services"] = [
        {
          serviceId: 5,
          name: "Backend",
          freshness: "current",
          deployments: [
            {
              eventId: "staging-deploy 7",
              serviceId: 5,
              environmentId: 2,
              deployedAt: "2026-12-02T21:00:00Z",
              sourceUrl:
                "https://github.com/Fanduzi/ControlHub-Backend/commit/46ac6c44a46e492f45964912fd5d3f16183f6092",
            },
          ],
        },
      ];
      renderPanel({ ...investigation, services });

      expect(
        screen.getByRole("link", { name: messages.investigate }),
      ).toHaveAttribute(
        "href",
        "/resources/5?deployment=staging-deploy%207#service-investigation",
      );
      expect(
        screen.getByRole("link", { name: messages.source }),
      ).toHaveAttribute("href", services[0].deployments[0].sourceUrl);
    });
  });
}
