export type WalkthroughGuideId =
  | "query-workbench-flow"
  | "submit-dml-ddl-ticket"
  | "schema-diff-to-alter"
  | "db-diagnostics-triage"
  | "data-export-ticket"
  | "disclosure-policy-setup"
  | "onboard-database"
  | "setup-local-agent-bridge";

export interface WalkthroughStep {
  readonly id: string;
  readonly route: string;
  readonly selector: string;
  readonly fallbackSelectors?: readonly string[];
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly actionHintKey?: string;
  readonly openByoaSettings?: boolean;
}

export interface WalkthroughGuide {
  readonly id: WalkthroughGuideId;
  readonly titleKey: string;
  readonly summaryKey: string;
  readonly routes: readonly string[];
  readonly steps: readonly WalkthroughStep[];
}

export const OPEN_BYOA_SETTINGS_EVENT = "controlhub:open-byoa-settings";

export const WALKTHROUGH_GUIDES: readonly WalkthroughGuide[] = [
  {
    id: "query-workbench-flow",
    titleKey: "guides.query-workbench-flow.title",
    summaryKey: "guides.query-workbench-flow.summary",
    routes: ["/query"],
    steps: [
      {
        id: "qw-select-target",
        route: "/query",
        selector: '[data-testid="query-connection-navigator-trigger"]',
        fallbackSelectors: ['[data-testid="query-workbench-grid"]'],
        titleKey: "guides.query-workbench-flow.steps.selectTarget.title",
        descriptionKey:
          "guides.query-workbench-flow.steps.selectTarget.description",
        actionHintKey: "guides.query-workbench-flow.steps.selectTarget.hint",
      },
      {
        id: "qw-write-sql",
        route: "/query",
        selector: "#worksheet-content",
        fallbackSelectors: [
          "#section-panel-worksheet",
          '[data-testid="query-workbench-grid"]',
        ],
        titleKey: "guides.query-workbench-flow.steps.writeSql.title",
        descriptionKey:
          "guides.query-workbench-flow.steps.writeSql.description",
        actionHintKey: "guides.query-workbench-flow.steps.writeSql.hint",
      },
      {
        id: "qw-snippets",
        route: "/query",
        selector: '[data-testid="team-snippets-trigger"]',
        fallbackSelectors: [
          "#section-panel-savedStatements",
          "#worksheet-content",
        ],
        titleKey: "guides.query-workbench-flow.steps.snippets.title",
        descriptionKey:
          "guides.query-workbench-flow.steps.snippets.description",
      },
      {
        id: "qw-copilot",
        route: "/query",
        selector: '[data-testid="topbar-byoa-toggle"]',
        titleKey: "guides.query-workbench-flow.steps.copilot.title",
        descriptionKey: "guides.query-workbench-flow.steps.copilot.description",
      },
    ],
  },
  {
    id: "submit-dml-ddl-ticket",
    titleKey: "guides.submit-dml-ddl-ticket.title",
    summaryKey: "guides.submit-dml-ddl-ticket.summary",
    routes: ["/changes"],
    steps: [
      {
        id: "chg-create",
        route: "/changes",
        selector: '[data-testid="change-create-button"]',
        fallbackSelectors: ['[data-testid="changes-page"]', "main"],
        titleKey: "guides.submit-dml-ddl-ticket.steps.create.title",
        descriptionKey: "guides.submit-dml-ddl-ticket.steps.create.description",
        actionHintKey: "guides.submit-dml-ddl-ticket.steps.create.hint",
      },
      {
        id: "chg-review-queue",
        route: "/changes",
        selector: '[data-testid="changes-kpi-pending"]',
        fallbackSelectors: [
          '[data-testid="changes-tab-requests"]',
          '[data-testid="changes-page"]',
        ],
        titleKey: "guides.submit-dml-ddl-ticket.steps.reviewQueue.title",
        descriptionKey:
          "guides.submit-dml-ddl-ticket.steps.reviewQueue.description",
      },
      {
        id: "chg-windows",
        route: "/changes",
        selector: '[data-testid="changes-tab-windows"]',
        fallbackSelectors: ['[data-testid="changes-tab-calendar"]'],
        titleKey: "guides.submit-dml-ddl-ticket.steps.windows.title",
        descriptionKey:
          "guides.submit-dml-ddl-ticket.steps.windows.description",
      },
      {
        id: "chg-rollouts",
        route: "/changes",
        selector: '[data-testid="changes-rollouts-link"]',
        fallbackSelectors: ['[data-testid="changes-page"]'],
        titleKey: "guides.submit-dml-ddl-ticket.steps.rollouts.title",
        descriptionKey:
          "guides.submit-dml-ddl-ticket.steps.rollouts.description",
      },
    ],
  },
  {
    id: "schema-diff-to-alter",
    titleKey: "guides.schema-diff-to-alter.title",
    summaryKey: "guides.schema-diff-to-alter.summary",
    routes: ["/databases/schema-diff"],
    steps: [
      {
        id: "sd-source",
        route: "/databases/schema-diff",
        selector: '[data-testid="schema-diff-source-target"]',
        fallbackSelectors: ['[data-testid="schema-diff-workbench"]', "main"],
        titleKey: "guides.schema-diff-to-alter.steps.source.title",
        descriptionKey: "guides.schema-diff-to-alter.steps.source.description",
        actionHintKey: "guides.schema-diff-to-alter.steps.source.hint",
      },
      {
        id: "sd-target",
        route: "/databases/schema-diff",
        selector: '[data-testid="schema-diff-target-target"]',
        fallbackSelectors: ['[data-testid="schema-diff-workbench"]'],
        titleKey: "guides.schema-diff-to-alter.steps.target.title",
        descriptionKey: "guides.schema-diff-to-alter.steps.target.description",
      },
      {
        id: "sd-run",
        route: "/databases/schema-diff",
        selector: '[data-testid="schema-diff-run-button"]',
        fallbackSelectors: ['[data-testid="schema-diff-workbench"]'],
        titleKey: "guides.schema-diff-to-alter.steps.run.title",
        descriptionKey: "guides.schema-diff-to-alter.steps.run.description",
        actionHintKey: "guides.schema-diff-to-alter.steps.run.hint",
      },
      {
        id: "sd-draft",
        route: "/databases/schema-diff",
        selector: '[data-testid="schema-diff-result"]',
        fallbackSelectors: ['[data-testid="schema-diff-workbench"]'],
        titleKey: "guides.schema-diff-to-alter.steps.draft.title",
        descriptionKey: "guides.schema-diff-to-alter.steps.draft.description",
      },
    ],
  },
  {
    id: "db-diagnostics-triage",
    titleKey: "guides.db-diagnostics-triage.title",
    summaryKey: "guides.db-diagnostics-triage.summary",
    routes: ["/databases", "/settings/db-diagnostics"],
    steps: [
      {
        id: "diag-inventory",
        route: "/databases",
        selector: '[data-testid^="database-row-diagnostics-link-"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.db-diagnostics-triage.steps.inventory.title",
        descriptionKey:
          "guides.db-diagnostics-triage.steps.inventory.description",
        actionHintKey: "guides.db-diagnostics-triage.steps.inventory.hint",
      },
      {
        id: "diag-settings",
        route: "/settings/db-diagnostics",
        selector: '[data-testid="db-diag-settings-page"]',
        fallbackSelectors: [
          '[data-testid="db-diag-settings-restricted"]',
          "main",
        ],
        titleKey: "guides.db-diagnostics-triage.steps.credentials.title",
        descriptionKey:
          "guides.db-diagnostics-triage.steps.credentials.description",
      },
      {
        id: "diag-live",
        route: "/databases",
        selector: '[data-testid^="database-row-diagnostics-link-"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.db-diagnostics-triage.steps.inspect.title",
        descriptionKey: "guides.db-diagnostics-triage.steps.inspect.description",
      },
    ],
  },
  {
    id: "data-export-ticket",
    titleKey: "guides.data-export-ticket.title",
    summaryKey: "guides.data-export-ticket.summary",
    routes: ["/query/exports"],
    steps: [
      {
        id: "exp-new",
        route: "/query/exports",
        selector: '[data-testid="new-data-export-btn"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.data-export-ticket.steps.create.title",
        descriptionKey: "guides.data-export-ticket.steps.create.description",
        actionHintKey: "guides.data-export-ticket.steps.create.hint",
      },
      {
        id: "exp-review",
        route: "/query/exports",
        selector: '[data-testid="data-exports-banner"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.data-export-ticket.steps.approval.title",
        descriptionKey: "guides.data-export-ticket.steps.approval.description",
      },
      {
        id: "exp-notify",
        route: "/query/exports",
        selector: '[data-testid="topbar-notifications-trigger"]',
        titleKey: "guides.data-export-ticket.steps.download.title",
        descriptionKey: "guides.data-export-ticket.steps.download.description",
      },
    ],
  },
  {
    id: "disclosure-policy-setup",
    titleKey: "guides.disclosure-policy-setup.title",
    summaryKey: "guides.disclosure-policy-setup.summary",
    routes: ["/settings/query-disclosure-policies", "/query"],
    steps: [
      {
        id: "disc-rules",
        route: "/settings/query-disclosure-policies",
        selector: "main",
        titleKey: "guides.disclosure-policy-setup.steps.rules.title",
        descriptionKey: "guides.disclosure-policy-setup.steps.rules.description",
        actionHintKey: "guides.disclosure-policy-setup.steps.rules.hint",
      },
      {
        id: "disc-approvals",
        route: "/settings/query-disclosure-policies",
        selector: '[data-testid="topbar-notifications-trigger"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.disclosure-policy-setup.steps.approvals.title",
        descriptionKey:
          "guides.disclosure-policy-setup.steps.approvals.description",
      },
      {
        id: "disc-verify",
        route: "/query",
        selector: '[data-testid="query-workbench-grid"]',
        fallbackSelectors: ["main"],
        titleKey: "guides.disclosure-policy-setup.steps.verify.title",
        descriptionKey:
          "guides.disclosure-policy-setup.steps.verify.description",
      },
    ],
  },
  {
    id: "onboard-database",
    titleKey: "guides.onboard-database.title",
    summaryKey: "guides.onboard-database.summary",
    routes: ["/databases", "/settings/query-credentials", "/settings/db-diagnostics"],
    steps: [
      {
        id: "onb-hub",
        route: "/databases",
        selector: '[data-testid="db-onboarding-hub-trigger"]',
        fallbackSelectors: ['[data-testid="db-onboarding-hub-open"]', "main"],
        titleKey: "guides.onboard-database.steps.hub.title",
        descriptionKey: "guides.onboard-database.steps.hub.description",
        actionHintKey: "guides.onboard-database.steps.hub.hint",
      },
      {
        id: "onb-query-cred",
        route: "/settings/query-credentials",
        selector: "main",
        titleKey: "guides.onboard-database.steps.queryCred.title",
        descriptionKey: "guides.onboard-database.steps.queryCred.description",
      },
      {
        id: "onb-diag-cred",
        route: "/settings/db-diagnostics",
        selector: '[data-testid="db-diag-settings-page"]',
        fallbackSelectors: [
          '[data-testid="db-diag-settings-restricted"]',
          "main",
        ],
        titleKey: "guides.onboard-database.steps.diagCred.title",
        descriptionKey: "guides.onboard-database.steps.diagCred.description",
      },
    ],
  },
  {
    id: "setup-local-agent-bridge",
    titleKey: "guides.setup-local-agent-bridge.title",
    summaryKey: "guides.setup-local-agent-bridge.summary",
    routes: ["/overview"],
    steps: [
      {
        id: "ab-open",
        route: "/overview",
        selector: '[data-testid="topbar-byoa-toggle"]',
        titleKey: "guides.setup-local-agent-bridge.steps.openPanel.title",
        descriptionKey:
          "guides.setup-local-agent-bridge.steps.openPanel.description",
        actionHintKey: "guides.setup-local-agent-bridge.steps.openPanel.hint",
      },
      {
        id: "ab-settings",
        route: "/overview",
        selector: '[data-testid="byoa-settings-trigger"]',
        fallbackSelectors: ['[data-testid="topbar-byoa-toggle"]'],
        titleKey: "guides.setup-local-agent-bridge.steps.openSettings.title",
        descriptionKey:
          "guides.setup-local-agent-bridge.steps.openSettings.description",
      },
      {
        id: "ab-install",
        route: "/overview",
        selector: '[role="dialog"] [data-testid="byoa-installer-download-button"]',
        fallbackSelectors: [
          '[data-testid="byoa-settings-modal"] [data-testid="byoa-installer-download-button"]',
          '[data-testid="byoa-settings-modal"]',
        ],
        titleKey: "guides.setup-local-agent-bridge.steps.installPair.title",
        descriptionKey:
          "guides.setup-local-agent-bridge.steps.installPair.description",
        actionHintKey:
          "guides.setup-local-agent-bridge.steps.installPair.hint",
        openByoaSettings: true,
      },
    ],
  },
];

export const WALKTHROUGH_GUIDE_MAP: ReadonlyMap<
  WalkthroughGuideId,
  WalkthroughGuide
> = new Map(WALKTHROUGH_GUIDES.map((guide) => [guide.id, guide]));

export function isWalkthroughGuideId(value: string): value is WalkthroughGuideId {
  return WALKTHROUGH_GUIDE_MAP.has(value as WalkthroughGuideId);
}

export function getWalkthroughGuide(
  id: string | null | undefined,
): WalkthroughGuide | undefined {
  if (!id) return undefined;
  return WALKTHROUGH_GUIDE_MAP.get(id as WalkthroughGuideId);
}

export function getWalkthroughsForRoute(pathname: string): WalkthroughGuide[] {
  const matched = WALKTHROUGH_GUIDES.filter((guide) =>
    guide.routes.some(
      (route) => pathname === route || pathname.startsWith(`${route}/`),
    ),
  );
  return matched.length > 0 ? matched : [...WALKTHROUGH_GUIDES.slice(0, 3)];
}
