import { render, screen } from "@testing-library/react";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";
import { describe, expect, it } from "vitest";

import {
  classifySloBurnRate,
  formatSloBurnRate,
  formatSloPercent,
  resolveSloBudgetStatus,
  SloBudgetGauge,
  SloBurnRateStrip,
} from "@/components/ops/slo-budget-gauge";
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

describe("v1.4.0 ops primitives: SloBudgetGauge & SloBurnRateStrip", () => {
  it("formats SLO percentages with high-nines precision and classifies burn rates deterministically", () => {
    expect(formatSloPercent(99.95)).toBe("99.95%");
    expect(formatSloPercent(99.995)).toBe("99.995%");
    expect(formatSloPercent(99.9)).toBe("99.9%");
    expect(formatSloPercent(100)).toBe("100%");
    expect(formatSloPercent(0)).toBe("0%");
    expect(formatSloPercent(Number.NaN)).toBe("—");

    expect(formatSloBurnRate(1.2)).toBe("1.2x");
    expect(formatSloBurnRate(14.4)).toBe("14.4x");
    expect(formatSloBurnRate(0)).toBe("0x");
    expect(formatSloBurnRate(null)).toBe("—");
    expect(formatSloBurnRate(undefined)).toBe("—");
    expect(formatSloBurnRate(-1)).toBe("—");

    expect(classifySloBurnRate(1.2, "1h")).toBe("normal");
    expect(classifySloBurnRate(3.5, "1h")).toBe("warning");
    expect(classifySloBurnRate(14.4, "1h")).toBe("critical");
    expect(classifySloBurnRate(1.5, "6h")).toBe("normal");
    expect(classifySloBurnRate(2.4, "6h")).toBe("warning");
    expect(classifySloBurnRate(6, "6h")).toBe("critical");
    expect(classifySloBurnRate(null, "1h")).toBe("no_data");
    expect(classifySloBurnRate(Number.POSITIVE_INFINITY, "6h")).toBe("no_data");

    expect(resolveSloBudgetStatus(99.95, 78.4)).toBe("healthy");
    expect(resolveSloBudgetStatus(99.85, 22)).toBe("warning");
    expect(resolveSloBudgetStatus(98.5, 0)).toBe("exhausted");
    expect(resolveSloBudgetStatus(98.1, -15)).toBe("exhausted");
    expect(resolveSloBudgetStatus(null, null)).toBe("no_data");
    expect(resolveSloBudgetStatus(null, 100)).toBe("no_data");
    expect(resolveSloBudgetStatus(99.95, null)).toBe("no_data");
    expect(resolveSloBudgetStatus(99.95, 80, "no_data")).toBe("no_data");
  });

  it("renders healthy, warning, and exhausted pure-SVG SLO gauges with accurate readouts and accessible SVG label", () => {
    const { rerender } = renderWithIntl(
      <SloBudgetGauge
        name="Checkout API Availability"
        serviceName="checkout-api"
        sliKind="probe_availability"
        windowDays={30}
        currentValue={99.95}
        targetValue={99.9}
        budgetRemainingPct={78.4}
        burnRate1h={1.2}
        burnRate6h={0.8}
      />,
    );

    const gauge = screen.getByTestId("slo-budget-gauge");
    expect(gauge).toHaveAttribute("data-status", "healthy");
    expect(screen.getByTestId("slo-budget-status-badge")).toHaveTextContent(
      "Healthy",
    );
    expect(screen.getByTestId("slo-budget-remaining")).toHaveTextContent(
      "78.4%",
    );
    expect(screen.getByTestId("slo-current-sli")).toHaveTextContent("99.95%");
    expect(screen.getByTestId("slo-target-sli")).toHaveTextContent("99.9%");
    expect(screen.getByTestId("slo-budget-arc-fill")).toBeInTheDocument();
    expect(screen.getByText("checkout-api")).toBeInTheDocument();
    expect(screen.getByText("30d window")).toBeInTheDocument();
    expect(screen.getByTestId("slo-burn-rate-1h")).toHaveTextContent("1.2x");
    expect(screen.getByTestId("slo-burn-rate-6h")).toHaveTextContent("0.8x");

    const svg = screen.getByRole("img", {
      name: /Checkout API Availability.*Healthy.*99\.95%.*99\.9%.*78\.4%/,
    });
    expect(svg).toBeInTheDocument();

    // Warning state
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <SloBudgetGauge
          name="Checkout API Availability"
          currentValue={99.91}
          targetValue={99.9}
          budgetRemainingPct={18.5}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("slo-budget-gauge")).toHaveAttribute(
      "data-status",
      "warning",
    );
    expect(screen.getByTestId("slo-budget-status-badge")).toHaveTextContent(
      "Warning",
    );

    // Exhausted at exact finite 0% renders 0% (distinct from null no_data)
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <SloBudgetGauge
          name="Checkout API Availability"
          currentValue={99.0}
          targetValue={99.9}
          budgetRemainingPct={0}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("slo-budget-gauge")).toHaveAttribute(
      "data-status",
      "exhausted",
    );
    expect(screen.getByTestId("slo-budget-remaining")).toHaveTextContent("0%");
    expect(screen.queryByTestId("slo-budget-arc-fill")).not.toBeInTheDocument();

    // Exhausted (overspent negative error budget clamps SVG arc cleanly to zero fill)
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <SloBudgetGauge
          name="Checkout API Availability"
          currentValue={98.4}
          targetValue={99.9}
          budgetRemainingPct={-12.5}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("slo-budget-gauge")).toHaveAttribute(
      "data-status",
      "exhausted",
    );
    expect(screen.getByTestId("slo-budget-status-badge")).toHaveTextContent(
      "Exhausted",
    );
    expect(screen.getByTestId("slo-budget-remaining")).toHaveTextContent(
      "-12.5%",
    );
    expect(screen.queryByTestId("slo-budget-arc-fill")).not.toBeInTheDocument();
  });

  it("enforces the zero-fake contract on null / zero-denominator states (never renders 0% or 100%)", () => {
    const cases: Array<{
      currentValue: number | null;
      budgetRemainingPct: number | null;
    }> = [
      { currentValue: null, budgetRemainingPct: null },
      { currentValue: null, budgetRemainingPct: 100 },
      { currentValue: 99.95, budgetRemainingPct: null },
      { currentValue: Number.NaN, budgetRemainingPct: 0 },
    ];

    for (const sample of cases) {
      const { unmount } = renderWithIntl(
        <SloBudgetGauge
          name="Payments Probe SLO"
          currentValue={sample.currentValue}
          targetValue={99.9}
          budgetRemainingPct={sample.budgetRemainingPct}
        />,
      );

      const gauge = screen.getByTestId("slo-budget-gauge");
      expect(gauge).toHaveAttribute("data-status", "no_data");
      expect(screen.getByTestId("slo-budget-no-data")).toHaveTextContent(
        "No data",
      );
      expect(screen.getByTestId("slo-current-sli")).toHaveTextContent("—");
      expect(screen.getByTestId("slo-target-sli")).toHaveTextContent("99.9%");
      expect(screen.queryByTestId("slo-budget-remaining")).not.toBeInTheDocument();
      expect(screen.queryByTestId("slo-budget-arc-fill")).not.toBeInTheDocument();

      // Strictly never fabricate 0% or 100% anywhere in the gauge
      expect(gauge.textContent).not.toContain("0%");
      expect(gauge.textContent).not.toContain("100%");
      unmount();
    }
  });

  it("formats duration-based MTTR SLOs cleanly and renders zh-CN localization", () => {
    renderWithIntl(
      <SloBudgetGauge
        name="P1 事故恢复时长 SLO"
        sliKind="incident_mttr"
        windowDays={30}
        currentValue={420}
        targetValue={900}
        budgetRemainingPct={64}
      />,
      "zh-CN",
    );

    expect(screen.getByTestId("slo-budget-status-badge")).toHaveTextContent(
      "健康",
    );
    expect(screen.getByTestId("slo-current-sli")).toHaveTextContent("7m");
    expect(screen.getByTestId("slo-target-sli")).toHaveTextContent("15m");
    expect(screen.getByText("剩余预算")).toBeInTheDocument();
    expect(screen.getByText("30 天窗口")).toBeInTheDocument();

    const { unmount } = renderWithIntl(
      <SloBudgetGauge
        name="空白窗口 SLO"
        currentValue={null}
        targetValue={99.9}
        budgetRemainingPct={null}
        testId="slo-zh-empty"
      />,
      "zh-CN",
    );

    const emptyCard = screen.getByTestId("slo-zh-empty");
    expect(emptyCard).toHaveAttribute("data-status", "no_data");
    expect(emptyCard).toHaveTextContent("暂无数据");
    expect(emptyCard.textContent).not.toContain("0%");
    expect(emptyCard.textContent).not.toContain("100%");
    unmount();
  });

  it("renders SloBurnRateStrip across normal, warning, critical, and null states with accessible en and zh-CN labels", () => {
    const { rerender } = renderWithIntl(
      <SloBurnRateStrip burnRate1h={14.4} burnRate6h={1.2} />,
    );

    const group = screen.getByRole("group", {
      name: "Error budget burn rates",
    });
    expect(group).toBeInTheDocument();

    const badge1h = screen.getByTestId("slo-burn-rate-1h");
    const badge6h = screen.getByTestId("slo-burn-rate-6h");
    expect(badge1h).toHaveAttribute("data-severity", "critical");
    expect(badge1h).toHaveTextContent("1h");
    expect(badge1h).toHaveTextContent("14.4x");
    expect(badge1h).toHaveAttribute(
      "aria-label",
      "1-hour burn rate: 14.4x (Critical)",
    );

    expect(badge6h).toHaveAttribute("data-severity", "normal");
    expect(badge6h).toHaveTextContent("6h");
    expect(badge6h).toHaveTextContent("1.2x");
    expect(badge6h).toHaveAttribute(
      "aria-label",
      "6-hour burn rate: 1.2x (Normal)",
    );

    // Null & elevated warning values in zh-CN
    rerender(
      <IntlProvider locale="zh-CN" messages={MESSAGES["zh-CN"]} timeZone="UTC">
        <SloBurnRateStrip burnRate1h={null} burnRate6h={3.2} />
      </IntlProvider>,
    );

    const zh1h = screen.getByTestId("slo-burn-rate-1h");
    const zh6h = screen.getByTestId("slo-burn-rate-6h");
    expect(zh1h).toHaveAttribute("data-severity", "no_data");
    expect(zh1h).toHaveTextContent("—");
    expect(zh1h).toHaveAttribute("aria-label", "1 小时消耗速率：暂无数据");

    expect(zh6h).toHaveAttribute("data-severity", "warning");
    expect(zh6h).toHaveTextContent("3.2x");
    expect(zh6h).toHaveAttribute("aria-label", "6 小时消耗速率：3.2x（偏高）");

    // Custom threshold overrides
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <SloBurnRateStrip
          burnRate1h={8}
          burnRate6h={4}
          thresholds={{ warn1h: 5, critical1h: 8, warn6h: 3, critical6h: 10 }}
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("slo-burn-rate-1h")).toHaveAttribute(
      "data-severity",
      "critical",
    );
    expect(screen.getByTestId("slo-burn-rate-6h")).toHaveAttribute(
      "data-severity",
      "warning",
    );
  });
});
