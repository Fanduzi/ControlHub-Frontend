import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it } from "vitest";

import { ErrorRateEvidence } from "@/components/resources/error-rate-evidence";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";
import type { InvestigationErrorRate } from "@/types/resource";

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
    { at: "2026-12-03T21:57:45Z", ratio: 0.125 },
    { at: "2026-12-03T21:58:00Z", ratio: 0 },
    { at: "2026-12-03T21:58:15Z", ratio: 0.0005 },
  ],
};

for (const [locale, catalog] of [["en", en], ["zh-CN", zhCN]] as const) {
  describe(`error-rate evidence in ${locale}`, () => {
    const messages = catalog.pages.resourceDetail.serviceInvestigation;

    function renderEvidence(value: InvestigationErrorRate) {
      return render(
        <IntlProvider locale={locale} messages={catalog} timeZone="Asia/Shanghai">
          <ErrorRateEvidence
            errorRate={value}
            deployedAt="2026-12-03T21:58:00Z"
            locale={locale}
          />
        </IntlProvider>,
      );
    }

    it("plots percentages against the deployment time with sample provenance", () => {
      renderEvidence(errorRate);

      const chart = screen.getByRole("img", { name: /12\.5%/ });
      expect(chart).toHaveAttribute("viewBox", "0 0 640 170");
      expect(chart.querySelector('line[stroke-dasharray="4 3"]')).toHaveAttribute(
        "x1",
        "320",
      );
      expect(chart.querySelector("polyline")).toHaveAttribute(
        "points",
        expect.stringMatching(/^\S+ \S+ \S+$/),
      );
      expect(screen.getByText(messages.errorRate.title)).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.errorRate.source
            .replace("{source}", "Prometheus")
            .replace("{metric}", "http_requests_total"),
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          messages.errorRate.range
            .replace("{peak}", "12.5")
            .replace("{count}", "3"),
        ),
      ).toBeInTheDocument();
      expect(
        Array.from(
          chart.querySelectorAll("circle title"),
          (title) => title.textContent,
        ),
      ).toEqual([
        "2026-12-03T21:57:45Z · 12.50%",
        "2026-12-03T21:58:00Z · 0.00%",
        "2026-12-03T21:58:15Z · 0.05%",
      ]);
    });

    it.each([
      [0, "0.0%"],
      [0.0005, "0.05%"],
    ] as const)("formats a peak ratio of %s as %s", (ratio, percentage) => {
      renderEvidence({
        ...errorRate,
        points: [{ at: errorRate.start, ratio }],
      });

      expect(screen.getByRole("img")).toHaveAccessibleName(
        expect.stringContaining(percentage),
      );
    });

    it("breaks the line when a step is missing", () => {
      const { container } = renderEvidence({
        ...errorRate,
        hasGaps: true,
        points: [
          { at: "2026-12-03T21:57:45Z", ratio: 0.01 },
          { at: "2026-12-03T21:58:00Z", ratio: 0.02 },
          { at: "2026-12-03T21:59:15Z", ratio: 0.03 },
        ],
      });

      const segments = Array.from(
        container.querySelectorAll("polyline"),
        (line) => line.getAttribute("points")?.split(" ").length,
      );
      expect(segments).toEqual([2, 1]);
      expect(
        screen.getByText(
          messages.errorRate.range
            .replace("{peak}", "3.0")
            .replace("{count}", "3") + ` · ${messages.errorRate.gaps}`,
        ),
      ).toBeInTheDocument();
    });

    it.each(["no_data", "source_unavailable", "disabled"] as const)(
      "reports %s without rendering a chart image",
      (state) => {
        const { container } = renderEvidence({
          ...errorRate,
          state,
          metric: state === "disabled" ? "" : errorRate.metric,
          sampledAt: state === "no_data" ? errorRate.sampledAt : undefined,
          points: [],
        });

        expect(
          screen.getByText(messages.errorRate.state[state]),
        ).toBeInTheDocument();
        expect(screen.queryByRole("img")).not.toBeInTheDocument();
        if (state === "disabled") {
          expect(container.textContent).not.toContain("Prometheus · ");
        }
        if (state === "disabled" || state === "source_unavailable") {
          expect(container.querySelectorAll("figure time")).toHaveLength(2);
        }
      },
    );

    it("suppresses sampledAt when disabled even if supplied on payload and guards invalid timestamps", () => {
      const { container } = renderEvidence({
        ...errorRate,
        state: "disabled",
        sampledAt: "2026-12-03T22:00:12Z",
        points: [],
      });
      expect(container.querySelectorAll("figure time")).toHaveLength(2);
      expect(container.textContent).not.toMatch(/captured|采集/i);

      const { container: nanContainer } = renderEvidence({
        ...errorRate,
        start: "invalid",
        end: "invalid",
        points: [{ at: "2026-12-03T21:58:00Z", ratio: 0.05 }],
      });
      expect(nanContainer.innerHTML).not.toContain("NaN");
    });
  });
}
