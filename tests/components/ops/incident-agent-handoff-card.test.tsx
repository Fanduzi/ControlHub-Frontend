import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import {
  buildIncidentAgentContextEnvelope,
  buildIncidentSrePromptSnippet,
  DEFAULT_INCIDENT_MCP_TOOLS,
  IncidentAgentHandoffCard,
} from "@/components/ops/incident-agent-handoff-card";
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

describe("v1.4.0 ops primitives: IncidentAgentHandoffCard", () => {
  it("builds a Zero-Trust sanitized controlhub.agent-context/v1 envelope and strips secret-like inputs", () => {
    const envelope = buildIncidentAgentContextEnvelope({
      incidentId: 42,
      incidentKey: "INC-2026-0042",
      title: "Checkout API 5xx spike",
      severity: "p1",
      serviceName: "checkout-api",
      environmentName: "prod-us-east",
      environmentId: 7,
      blastRadiusCount: 6,
      suggestedRunbookSlugs: [
        "k8s-rollout-restart",
        "k8s-rollout-restart",
        "bad slug with space",
        "chmp_secret_token_should_drop",
        "cache-warmup-check",
      ],
      origin: "https://console.controlhub.internal/incidents/42?foo=bar",
    });

    expect(envelope).toEqual({
      schema: "controlhub.agent-context/v1",
      kind: "incident",
      origin: "https://console.controlhub.internal",
      path: "/incidents/42",
      environment: { id: 7 },
      subject: {
        incidentId: 42,
        incidentKey: "INC-2026-0042",
        title: "Checkout API 5xx spike",
        severity: "p1",
        serviceName: "checkout-api",
        environmentName: "prod-us-east",
        blastRadiusCount: 6,
        suggestedRunbookSlugs: ["k8s-rollout-restart", "cache-warmup-check"],
      },
      recommendedMcpTools: [...DEFAULT_INCIDENT_MCP_TOOLS],
    });

    // Secret-like values in optional fields are omitted rather than leaked
    const redacted = buildIncidentAgentContextEnvelope({
      incidentKey: "INC-99",
      title: "Bearer super-secret-jwt",
      severity: "p2",
      serviceName: "mysql://root:pass@tcp(10.0.0.1:3306)/prod",
      environmentName: "staging",
    });
    expect(redacted.subject.title).toBe("INC-99");
    expect(redacted.subject.serviceName).toBeUndefined();
    expect(redacted.subject.environmentName).toBe("staging");
  });

  it("renders incident metadata, Zero-Trust guardrail badge, collapsible JSON preview, clipboard copy feedback, and bridge drawer hook", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const onOpenBridgeDrawer = vi.fn();

    renderWithIntl(
      <IncidentAgentHandoffCard
        incidentId={108}
        incidentKey="INC-2026-0108"
        title="Orders DB replication lag"
        severity="p1"
        serviceName="orders-api"
        environmentName="production"
        environmentId={2}
        blastRadiusCount={5}
        suggestedRunbookSlugs={["inspect-pg-locks", "failover-check"]}
        onOpenBridgeDrawer={onOpenBridgeDrawer}
      />,
    );

    expect(screen.getByTestId("incident-handoff-guardrail")).toHaveTextContent(
      "Read-only & private draft only — approvals stay in Console",
    );
    expect(screen.getByTestId("incident-handoff-service")).toHaveTextContent(
      "orders-api",
    );
    expect(
      screen.getByTestId("incident-handoff-environment"),
    ).toHaveTextContent("production");
    expect(
      screen.getByTestId("incident-handoff-blast-radius"),
    ).toHaveTextContent("5 impacted");
    expect(screen.getByTestId("incident-handoff-runbooks")).toHaveTextContent(
      "inspect-pg-locks",
    );

    const prompt = screen.getByTestId("incident-handoff-prompt-snippet");
    expect(prompt).toHaveTextContent("controlhub-mcp");
    expect(prompt).toHaveTextContent("INC-2026-0108");

    // JSON preview starts collapsed and expands on click
    expect(
      screen.queryByTestId("incident-handoff-json-preview"),
    ).not.toBeInTheDocument();
    const toggleBtn = screen.getByTestId("incident-handoff-toggle-json");
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    const preview = screen.getByTestId("incident-handoff-json-preview");
    const parsedPreview = JSON.parse(preview.textContent ?? "{}");
    expect(parsedPreview.schema).toBe("controlhub.agent-context/v1");
    expect(parsedPreview.kind).toBe("incident");
    expect(parsedPreview.subject.incidentKey).toBe("INC-2026-0108");
    expect(parsedPreview.subject.blastRadiusCount).toBe(5);

    // Copy JSON envelope directly
    const copyJsonBtn = screen.getByTestId("incident-handoff-copy-json");
    await user.click(copyJsonBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedJson = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(copiedJson.schema).toBe("controlhub.agent-context/v1");
    expect(copiedJson.subject.suggestedRunbookSlugs).toEqual([
      "inspect-pg-locks",
      "failover-check",
    ]);
    expect(copyJsonBtn).toHaveAttribute("data-copy-state", "copied");
    expect(copyJsonBtn).toHaveTextContent("Copied");
    expect(screen.getByTestId("incident-handoff-live")).toHaveTextContent(
      "Copied incident handoff context to clipboard.",
    );

    // Copy full handoff pack (prompt + fenced JSON envelope)
    const copyPackBtn = screen.getByTestId("incident-handoff-copy-pack");
    await user.click(copyPackBtn);
    expect(writeText).toHaveBeenCalledTimes(2);
    const copiedPack = writeText.mock.calls[1][0] as string;
    expect(copiedPack).toContain("controlhub-mcp");
    expect(copiedPack).toContain('"schema": "controlhub.agent-context/v1"');
    expect(copyPackBtn).toHaveAttribute("data-copy-state", "copied");

    // Wave 4 bridge drawer callback receives structured envelope + prompt snippet
    await user.click(screen.getByTestId("incident-handoff-open-bridge"));
    expect(onOpenBridgeDrawer).toHaveBeenCalledTimes(1);
    const [calledEnvelope, calledPrompt] = onOpenBridgeDrawer.mock.calls[0];
    expect(calledEnvelope.schema).toBe("controlhub.agent-context/v1");
    expect(calledEnvelope.subject.incidentKey).toBe("INC-2026-0108");
    expect(calledPrompt).toContain("INC-2026-0108");
  });

  it("reports clipboard failures accessibly and supports zh-CN localization", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("permission denied")),
      },
      configurable: true,
    });

    const envelope = buildIncidentAgentContextEnvelope({
      incidentKey: "INC-77",
      title: "核心网关延迟升高",
      severity: "p2",
      serviceName: "edge-gateway",
      environmentName: "prod-cn",
      blastRadiusCount: 3,
    });
    expect(buildIncidentSrePromptSnippet(envelope, "zh-CN")).toContain(
      "严守零信任边界",
    );

    renderWithIntl(
      <IncidentAgentHandoffCard
        incidentKey="INC-77"
        title="核心网关延迟升高"
        severity="p2"
        serviceName="edge-gateway"
        environmentName="prod-cn"
        blastRadiusCount={3}
      />,
      "zh-CN",
    );

    expect(screen.getByTestId("incident-handoff-guardrail")).toHaveTextContent(
      "仅限只读协查与个人草稿 — 审批与执行严格留在控制台",
    );
    expect(
      screen.queryByTestId("incident-handoff-open-bridge"),
    ).not.toBeInTheDocument();

    const copyBtn = screen.getByTestId("incident-handoff-copy-pack");
    await user.click(copyBtn);
    expect(copyBtn).toHaveAttribute("data-copy-state", "error");
    expect(copyBtn).toHaveTextContent("复制失败");
    expect(screen.getByTestId("incident-handoff-live")).toHaveTextContent(
      "复制事故协查上下文失败。",
    );
  });

  it("resets copied feedback when incident context changes and safely renders HTML-like titles as plain text", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });

    const { container, rerender } = renderWithIntl(
      <IncidentAgentHandoffCard
        incidentKey="INC-201"
        title="<script>alert(1)</script> API timeout"
        severity="p3"
        blastRadiusCount={null}
        suggestedRunbookSlugs={[]}
      />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(
      screen.queryByTestId("incident-handoff-blast-radius"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("incident-handoff-runbooks"),
    ).not.toBeInTheDocument();

    const copyBtn = screen.getByTestId("incident-handoff-copy-pack");
    await user.click(copyBtn);
    expect(copyBtn).toHaveAttribute("data-copy-state", "copied");

    rerender(
      <IntlProvider locale="en" messages={MESSAGES.en} timeZone="UTC">
        <IncidentAgentHandoffCard
          incidentKey="INC-202"
          title="Another incident"
          severity="p2"
        />
      </IntlProvider>,
    );
    expect(screen.getByTestId("incident-handoff-copy-pack")).toHaveAttribute(
      "data-copy-state",
      "idle",
    );
  });
});
