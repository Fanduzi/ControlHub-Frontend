import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import {
  ChangeCalendarGrid,
  type ChangeCalendarItem,
} from "@/components/ops/change-calendar-grid";
import {
  buildDefaultRunbookParams,
  RunbookParamForm,
  validateRunbookParams,
  type RunbookParamSchemaField,
  type RunbookParamValues,
} from "@/components/ops/runbook-param-form";
import {
  SafeMarkdownSop,
  sanitizeSopUrl,
} from "@/components/ops/safe-markdown-sop";
import { SreMetricCard } from "@/components/ops/sre-metric-card";
import {
  formatSreCount,
  formatSreDuration,
  formatSrePercent,
  SreTrendChart,
  type SreTrendSeries,
} from "@/components/ops/sre-trend-chart";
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

describe("v1.3.0 ops primitives: SreTrendChart & SreMetricCard", () => {
  it("formats durations, percentages, and counts cleanly", () => {
    expect(formatSreDuration(0)).toBe("0ms");
    expect(formatSreDuration(420)).toBe("420ms");
    expect(formatSreDuration(8_500)).toBe("8.5s");
    expect(formatSreDuration(45_000)).toBe("45s");
    expect(formatSreDuration(900_000)).toBe("15m");
    expect(formatSreDuration(5_400_000)).toBe("1.5h");
    expect(formatSreDuration(129_600_000)).toBe("1.5d");

    expect(formatSrePercent(98.4)).toBe("98.4%");
    expect(formatSrePercent(0.125, { isRatio: true })).toBe("12.5%");
    expect(formatSreCount(42)).toBe("42");
    expect(formatSreCount(15_200)).toBe("15.2k");
    expect(formatSreCount(2_500_000)).toBe("2.5M");
  });

  it("renders multi-series line/area trends with legend toggle, hover & keyboard tooltip, and sr-only table fallback", async () => {
    const user = userEvent.setup();
    const series: SreTrendSeries[] = [
      {
        id: "mtta",
        name: "MTTA",
        points: [
          { label: "Dec 01", value: 300_000 },
          { label: "Dec 02", value: 420_000 },
          { label: "Dec 03", value: 240_000 },
        ],
      },
      {
        id: "mttr",
        name: "MTTR",
        points: [
          { label: "Dec 01", value: 1_800_000 },
          { label: "Dec 02", value: 2_700_000 },
          { label: "Dec 03", value: 1_500_000 },
        ],
      },
    ];

    renderWithIntl(
      <SreTrendChart
        title="Incident Response Latency"
        ariaLabel="MTTA and MTTR over 3 days"
        series={series}
        variant="area"
        valueFormat="duration_ms"
      />,
    );

    const svg = screen.getByRole("img", { name: "MTTA and MTTR over 3 days" });
    expect(svg).toBeInTheDocument();

    // Accessible sr-only data table fallback
    const table = screen.getByTestId("sre-trend-sr-table");
    expect(within(table).getByText("Dec 01")).toBeInTheDocument();
    expect(within(table).getByText("5m")).toBeInTheDocument();
    expect(within(table).getByText("45m")).toBeInTheDocument();

    // Pointer hover reveals live tooltip
    const hit0 = svg.querySelector('[data-bucket-index="0"]');
    expect(hit0).not.toBeNull();
    fireEvent.mouseEnter(hit0!);
    const tooltip = screen.getByTestId("sre-trend-tooltip");
    expect(tooltip).toHaveTextContent("Dec 01");
    expect(tooltip).toHaveTextContent("5m");
    expect(tooltip).toHaveTextContent("30m");

    // Keyboard focus + ArrowRight advances active bucket
    fireEvent.focus(hit0!);
    fireEvent.keyDown(hit0!, { key: "ArrowRight" });
    expect(screen.getByTestId("sre-trend-tooltip")).toHaveTextContent("Dec 02");
    expect(screen.getByTestId("sre-trend-tooltip")).toHaveTextContent("45m");

    // Escape dismisses tooltip
    fireEvent.keyDown(hit0!, { key: "Escape" });
    expect(screen.queryByTestId("sre-trend-tooltip")).not.toBeInTheDocument();

    // Legend toggling hides one series while preventing hiding the last visible series
    const mttaToggle = screen.getByRole("button", {
      name: "Toggle MTTA series",
    });
    const mttrToggle = screen.getByRole("button", {
      name: "Toggle MTTR series",
    });
    expect(mttaToggle).toHaveAttribute("aria-pressed", "true");
    await user.click(mttaToggle);
    expect(mttaToggle).toHaveAttribute("aria-pressed", "false");
    // Attempting to hide the only remaining series keeps it visible
    await user.click(mttrToggle);
    expect(mttrToggle).toHaveAttribute("aria-pressed", "true");
  });

  it("renders stacked-bar variant and empty state cleanly", () => {
    const { rerender } = renderWithIntl(
      <SreTrendChart
        ariaLabel="Changes by outcome"
        variant="stacked-bar"
        valueFormat="count"
        series={[
          {
            id: "succeeded",
            name: "Succeeded",
            points: [
              { label: "W1", value: 12 },
              { label: "W2", value: 18 },
            ],
          },
          {
            id: "failed",
            name: "Failed",
            points: [
              { label: "W1", value: 2 },
              { label: "W2", value: 1 },
            ],
          },
        ]}
      />,
    );

    const svg = screen.getByRole("img", { name: "Changes by outcome" });
    expect(svg.querySelectorAll('rect[data-series-id="succeeded"]')).toHaveLength(2);
    expect(svg.querySelectorAll('rect[data-series-id="failed"]')).toHaveLength(2);

    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <SreTrendChart
          ariaLabel="Empty chart"
          series={[{ id: "empty", name: "Empty", points: [{ label: "W1", value: null }] }]}
        />
      </IntlProvider>,
    );

    expect(screen.getByTestId("sre-trend-empty")).toBeInTheDocument();
  });

  it("renders SreMetricCard with tone, delta, caption, and inline sparkline", () => {
    renderWithIntl(
      <SreMetricCard
        label="Change Failure Rate"
        value={4.2}
        valueFormat="percent"
        delta="-1.8pp"
        deltaDirection="down"
        caption="Target <= 5%"
        tone="healthy"
        sparkline={[7.1, 6.2, 5.4, 4.2]}
        sparklineLabel="CFR trend"
      />,
    );

    const card = screen.getByTestId("sre-metric-card");
    expect(card).toHaveAttribute("data-tone", "healthy");
    expect(screen.getByTestId("sre-metric-value")).toHaveTextContent("4.2%");
    expect(screen.getByTestId("sre-metric-delta")).toHaveTextContent("-1.8pp");
    expect(screen.getByText("Target <= 5%")).toBeInTheDocument();
    expect(screen.getByTestId("sre-metric-sparkline")).toBeInTheDocument();
  });
});

describe("v1.3.0 ops primitives: ChangeCalendarGrid", () => {
  const sampleItems: ChangeCalendarItem[] = [
    {
      id: "freeze-1",
      kind: "change_freeze",
      title: "Q4 Peak Traffic Freeze",
      startsAt: "2026-12-12T00:00:00Z",
      endsAt: "2026-12-14T00:00:00Z",
      environmentName: "prod",
    },
    {
      id: "maint-1",
      kind: "maintenance_window",
      title: "MySQL Replica Patching",
      startsAt: "2026-12-13T02:00:00Z",
      endsAt: "2026-12-13T06:00:00Z",
      environmentName: "prod",
    },
    {
      id: "chg-1",
      kind: "change_request",
      title: "Checkout API v2.14 rollout",
      startsAt: "2026-12-15T08:00:00Z",
      endsAt: "2026-12-15T10:00:00Z",
      status: "approved",
      environmentName: "staging",
    },
    {
      id: "chg-late",
      kind: "change_request",
      title: "Month-end Schema Cutover",
      startsAt: "2026-12-25T10:00:00Z",
      endsAt: "2026-12-25T12:00:00Z",
      status: "scheduled",
    },
  ];

  it("distinguishes freeze, maintenance, and change items, supports 7d/14d/30d & UTC/local toggle, and fires onSelectItem", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    renderWithIntl(
      <ChangeCalendarGrid
        items={sampleItems}
        startDate="2026-12-11T00:00:00Z"
        defaultWindowDays={7}
        defaultTimeZoneMode="utc"
        localTimeZone="Asia/Shanghai"
        onSelectItem={onSelect}
      />,
    );

    const grid = screen.getByTestId("change-calendar-grid");
    expect(grid).toHaveAttribute("data-window-days", "7");
    expect(grid).toHaveAttribute("data-timezone-mode", "utc");
    expect(screen.getByTestId("calendar-active-timezone")).toHaveTextContent(
      "UTC",
    );

    // 3 items fall inside Dec 11..18; chg-late (Dec 25) is outside 7-day window
    const freezeBtn = screen.getByTestId("change-calendar-item-freeze-1");
    const maintBtn = screen.getByTestId("change-calendar-item-maint-1");
    const changeBtn = screen.getByTestId("change-calendar-item-chg-1");
    expect(freezeBtn).toHaveAttribute("data-kind", "change_freeze");
    expect(freezeBtn).toHaveTextContent("Blocking");
    expect(maintBtn).toHaveAttribute("data-kind", "maintenance_window");
    expect(maintBtn).toHaveTextContent("Suppressing");
    expect(changeBtn).toHaveAttribute("data-kind", "change_request");
    expect(changeBtn).toHaveTextContent("Approved");
    expect(
      screen.queryByTestId("change-calendar-item-chg-late"),
    ).not.toBeInTheDocument();

    // Clicking an item fires onSelectItem with that item
    await user.click(maintBtn);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(sampleItems[1]);

    // Switching to 30-day window brings Dec 25 change into view
    await user.click(screen.getByTestId("calendar-window-30d"));
    expect(grid).toHaveAttribute("data-window-days", "30");
    expect(
      screen.getByTestId("change-calendar-item-chg-late"),
    ).toBeInTheDocument();

    // Switching timezone mode to Local updates display timezone label
    await user.click(screen.getByTestId("calendar-tz-local"));
    expect(grid).toHaveAttribute("data-timezone-mode", "local");
    expect(screen.getByTestId("calendar-active-timezone")).toHaveTextContent(
      "Asia/Shanghai",
    );
  });

  it("renders empty state when no windows fall within the active date range", () => {
    renderWithIntl(
      <ChangeCalendarGrid
        items={[]}
        startDate="2026-12-11T00:00:00Z"
        defaultWindowDays={14}
      />,
    );

    expect(screen.getByTestId("change-calendar-empty")).toHaveTextContent(
      "14-day window",
    );
  });
});

describe("v1.3.0 ops primitives: SafeMarkdownSop (zero-XSS)", () => {
  it("renders headings, lists, inline styles, blockquotes, horizontal rules, copyable code blocks, and safe http/https links", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const sop = [
      "# Primary Failover SOP",
      "",
      "## Preconditions",
      "",
      "Verify **replication lag** and *readiness* on `change_freeze_window` before running.",
      "",
      "### Checklist",
      "",
      "- Check [Runbook Docs](https://docs.example.com/failover)",
      "- Verify [Status Page](http://status.internal.local/health)",
      "",
      "1. Drain active traffic",
      "2. Promote standby replica",
      "",
      "> Never bypass change freeze without VP approval.",
      "",
      "---",
      "",
      "```bash",
      "mysqladmin ping -h 10.0.0.12",
      "```",
    ].join("\n");

    const { container } = renderWithIntl(<SafeMarkdownSop content={sop} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Primary Failover SOP" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Preconditions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Checklist" }),
    ).toBeInTheDocument();

    expect(container.querySelector("strong")).toHaveTextContent(
      "replication lag",
    );
    expect(container.querySelector("em")).toHaveTextContent("readiness");
    expect(container.querySelector("code")).toHaveTextContent(
      "change_freeze_window",
    );
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("blockquote")).toHaveTextContent(
      "Never bypass change freeze without VP approval.",
    );
    expect(container.querySelector("hr")).not.toBeNull();

    const httpsLink = screen.getByRole("link", { name: "Runbook Docs" });
    expect(httpsLink).toHaveAttribute(
      "href",
      "https://docs.example.com/failover",
    );
    expect(httpsLink).toHaveAttribute("rel", "noopener noreferrer");

    const httpLink = screen.getByRole("link", { name: "Status Page" });
    expect(httpLink).toHaveAttribute(
      "href",
      "http://status.internal.local/health",
    );

    const copyButton = screen.getByTestId("sop-code-copy-0");
    await user.click(copyButton);
    expect(writeText).toHaveBeenCalledWith("mysqladmin ping -h 10.0.0.12");
    expect(copyButton).toHaveTextContent("Copied");
  });

  it("neutralizes XSS payloads and blocks javascript:, data:, and vbscript: link schemes", () => {
    expect(sanitizeSopUrl("https://controlhub.example/ops")).toBe(
      "https://controlhub.example/ops",
    );
    expect(sanitizeSopUrl("http://localhost:8080/health")).toBe(
      "http://localhost:8080/health",
    );
    expect(sanitizeSopUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeSopUrl("  JaVaScRiPt:alert(1)")).toBeNull();
    expect(sanitizeSopUrl("java\tscript:alert(1)")).toBeNull();
    expect(sanitizeSopUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeSopUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeSopUrl("//evil.example/hijack")).toBeNull();

    const malicious = [
      "<script>alert(1)</script>",
      "",
      '<img src="x" onerror="alert(1)" />',
      "",
      "[click](javascript:alert(1)) and [data](data:text/html,<script>alert(1)</script>) and [vb](vbscript:msgbox(1))",
      "",
      "![evil-img](javascript:alert(1))",
    ].join("\n");

    const { container } = renderWithIntl(<SafeMarkdownSop content={malicious} />);

    // Strictly zero executable tags, unsafe anchors, or inline event attributes
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    for (const el of container.querySelectorAll("*")) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name.toLowerCase().startsWith("on")).toBe(false);
        expect(attr.value.toLowerCase()).not.toContain("javascript:");
      }
    }

    // Malicious raw HTML renders strictly as escaped text (not executable HTML)
    expect(container.innerHTML).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(container.innerHTML).toContain(
      '&lt;img src="x" onerror="alert(1)" /&gt;',
    );
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain('<img src="x" onerror="alert(1)" />');

    // Unsafe markdown links keep readable text with zero anchor or stray parens
    const blockedSpans = container.querySelectorAll('[data-blocked-link="true"]');
    expect(blockedSpans).toHaveLength(3);
    expect(blockedSpans[0]).toHaveTextContent("click");
    expect(blockedSpans[0].textContent).toBe("click");
    expect(blockedSpans[1]).toHaveTextContent("data");
    expect(blockedSpans[2]).toHaveTextContent("vb");
  });

  it("renders empty state when markdown content is blank", () => {
    renderWithIntl(<SafeMarkdownSop content={"   \n  "} />);
    expect(screen.getByTestId("safe-markdown-empty")).toBeInTheDocument();
  });
});

describe("v1.3.0 ops primitives: RunbookParamForm & validateRunbookParams", () => {
  const schema: RunbookParamSchemaField[] = [
    {
      name: "target_host",
      label: "Target host",
      type: "string",
      required: true,
      pattern: "^[a-z0-9.-]+$",
      min: 3,
      max: 64,
      description: "Hostname of the node to drain.",
    },
    {
      name: "batch_size",
      label: "Batch size",
      type: "integer",
      required: true,
      defaultValue: 10,
      min: 1,
      max: 100,
      description: "Number of connections to drain per step.",
    },
    {
      name: "dry_run",
      label: "Dry run",
      type: "boolean",
      defaultValue: true,
      description: "Preview actions without mutating production state.",
    },
    {
      name: "region",
      label: "Region",
      type: "enum",
      required: true,
      options: [
        { value: "cn-east-1", label: "East China 1" },
        { value: "us-west-2", label: "US West 2" },
      ],
      defaultValue: "cn-east-1",
    },
  ];

  it("validates required, integer range, pattern, and enum constraints deterministically", () => {
    const defaults = buildDefaultRunbookParams(schema);
    expect(defaults).toEqual({
      target_host: "",
      batch_size: 10,
      dry_run: true,
      region: "cn-east-1",
    });

    // Missing required string, out-of-range integer, invalid enum
    const invalid = validateRunbookParams(schema, {
      target_host: "   ",
      batch_size: 250,
      dry_run: false,
      region: "ap-south-1",
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.target_host?.code).toBe("required");
    expect(invalid.errors.batch_size).toEqual({
      field: "batch_size",
      code: "max",
      params: { max: 100 },
    });
    expect(invalid.errors.region?.code).toBe("invalid_enum");

    // Pattern mismatch & non-integer string
    const patternFail = validateRunbookParams(schema, {
      target_host: "INVALID HOST!",
      batch_size: "3.14",
      dry_run: true,
      region: "us-west-2",
    });
    expect(patternFail.valid).toBe(false);
    expect(patternFail.errors.target_host?.code).toBe("pattern");
    expect(patternFail.errors.batch_size?.code).toBe("invalid_integer");

    // Integer below min & string shorter than min
    const minFail = validateRunbookParams(schema, {
      target_host: "ab",
      batch_size: 0,
      dry_run: true,
      region: "us-west-2",
    });
    expect(minFail.errors.target_host?.code).toBe("min_length");
    expect(minFail.errors.batch_size?.code).toBe("min");

    // Valid submission returns coerced normalized values
    const ok = validateRunbookParams(schema, {
      target_host: "db-node-01.internal",
      batch_size: "25",
      dry_run: false,
      region: "us-west-2",
    });
    expect(ok.valid).toBe(true);
    expect(ok.errors).toEqual({});
    expect(ok.normalizedValues).toEqual({
      target_host: "db-node-01.internal",
      batch_size: 25,
      dry_run: false,
      region: "us-west-2",
    });
  });

  it("supports controlled editing across all 4 parameter types, live validation, zh-CN labels, and read-only preview", async () => {
    const user = userEvent.setup();

    function ControlledHarness({ locale = "en" }: { locale?: AppLocale }) {
      const [values, setValues] = useState<RunbookParamValues>(() =>
        buildDefaultRunbookParams(schema),
      );
      return (
        <IntlProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
          <RunbookParamForm
            schema={schema}
            values={values}
            onChange={setValues}
            showValidation
          />
        </IntlProvider>
      );
    }

    const { rerender } = render(<ControlledHarness />);

    // Required error initially visible for empty target_host
    expect(screen.getByTestId("runbook-error-target_host")).toHaveTextContent(
      "This parameter is required.",
    );

    await user.type(
      screen.getByTestId("runbook-input-target_host"),
      "api-prod-01",
    );
    expect(
      screen.queryByTestId("runbook-error-target_host"),
    ).not.toBeInTheDocument();

    const batchInput = screen.getByTestId("runbook-input-batch_size");
    await user.clear(batchInput);
    await user.type(batchInput, "500");
    expect(screen.getByTestId("runbook-error-batch_size")).toHaveTextContent(
      "Must be at most 100.",
    );

    const dryRunCheckbox = screen.getByTestId("runbook-input-dry_run");
    expect(dryRunCheckbox).toBeChecked();
    await user.click(dryRunCheckbox);
    expect(dryRunCheckbox).not.toBeChecked();

    const regionSelect = screen.getByTestId("runbook-input-region");
    await user.selectOptions(regionSelect, "us-west-2");
    expect(regionSelect).toHaveValue("us-west-2");

    // Localized zh-CN rendering
    rerender(
      <IntlProvider locale="zh-CN" messages={MESSAGES["zh-CN"]} timeZone="UTC">
        <RunbookParamForm
          schema={schema}
          values={{
            target_host: "",
            batch_size: 10,
            dry_run: true,
            region: "cn-east-1",
          }}
          showValidation
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("runbook-error-target_host")).toHaveTextContent(
      "此参数为必填项。",
    );

    // Read-only preview mode renders zero editable inputs
    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <RunbookParamForm
          schema={schema}
          values={{
            target_host: "api-prod-01",
            batch_size: 25,
            dry_run: true,
            region: "us-west-2",
          }}
          readOnly
        />
      </IntlProvider>,
    );

    const form = screen.getByTestId("runbook-param-form");
    expect(form).toHaveAttribute("data-readonly", "true");
    expect(form.querySelectorAll("input, select")).toHaveLength(0);
    expect(screen.getByTestId("runbook-preview-target_host")).toHaveTextContent(
      "api-prod-01",
    );
    expect(screen.getByTestId("runbook-preview-region")).toHaveTextContent(
      "US West 2",
    );
    expect(screen.getByTestId("runbook-preview-dry_run")).toHaveTextContent(
      "Enabled",
    );
  });
});
