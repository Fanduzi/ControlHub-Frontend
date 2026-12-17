import {
  WALKTHROUGH_GUIDES,
  type WalkthroughGuideId,
} from "@/components/walkthrough/walkthrough-registry";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";

export interface PageAiDescriptor {
  readonly routePrefix: string;
  readonly pageKey: string;
  readonly walkthroughIds: readonly WalkthroughGuideId[];
  readonly starterPromptKeys: readonly string[];
}

const PAGE_DESCRIPTORS: readonly PageAiDescriptor[] = [
  {
    routePrefix: "/databases/schema-diff",
    pageKey: "schemaDiff",
    walkthroughIds: ["schema-diff-to-alter", "submit-dml-ddl-ticket"],
    starterPromptKeys: ["schemaDiffGuide", "alterDraftChecklist", "destructiveDiffRisk"],
  },
  {
    routePrefix: "/query/exports",
    pageKey: "dataExports",
    walkthroughIds: ["data-export-ticket", "disclosure-policy-setup"],
    starterPromptKeys: ["exportApprovalFlow", "exportSecurityTips", "maskedExportExplain"],
  },
  {
    routePrefix: "/query",
    pageKey: "queryWorkbench",
    walkthroughIds: ["query-workbench-flow", "data-export-ticket"],
    starterPromptKeys: [
      "generateReadOnlySql",
      "inspectSchemaRecommendQuery",
      "explainOptimizeCurrentSql",
    ],
  },
  {
    routePrefix: "/changes",
    pageKey: "changes",
    walkthroughIds: ["submit-dml-ddl-ticket", "schema-diff-to-alter"],
    starterPromptKeys: ["submitDmlGuide", "precheckRules", "freezeWindowCheck"],
  },
  {
    routePrefix: "/databases",
    pageKey: "databases",
    walkthroughIds: ["db-diagnostics-triage", "onboard-database"],
    starterPromptKeys: ["diagnosticsTriageGuide", "onboardDbGuide", "lockContentionCheck"],
  },
  {
    routePrefix: "/settings/query-disclosure-policies",
    pageKey: "disclosurePolicies",
    walkthroughIds: ["disclosure-policy-setup", "data-export-ticket"],
    starterPromptKeys: ["disclosureSetupGuide", "columnMaskingBestPractice", "stepUpApproval"],
  },
  {
    routePrefix: "/settings/db-diagnostics",
    pageKey: "dbDiagnosticsSettings",
    walkthroughIds: ["db-diagnostics-triage", "onboard-database"],
    starterPromptKeys: ["diagnosticsSetupGuide", "leastPrivilegeCreds", "slowQueryMonitoring"],
  },
  {
    routePrefix: "/settings",
    pageKey: "settings",
    walkthroughIds: ["setup-local-agent-bridge", "onboard-database"],
    starterPromptKeys: ["bridgeSetupGuide", "onboardDbGuide", "securityHardening"],
  },
  {
    routePrefix: "/topology",
    pageKey: "topology",
    walkthroughIds: ["db-diagnostics-triage", "submit-dml-ddl-ticket"],
    starterPromptKeys: ["blastRadiusGuide", "dependencyTrace", "changeImpactCheck"],
  },
  {
    routePrefix: "/incidents",
    pageKey: "incidents",
    walkthroughIds: ["db-diagnostics-triage", "submit-dml-ddl-ticket"],
    starterPromptKeys: ["incidentTriageSteps", "diagnosticsTriageGuide", "postmortemChecklist"],
  },
  {
    routePrefix: "/overview",
    pageKey: "overview",
    walkthroughIds: [
      "query-workbench-flow",
      "submit-dml-ddl-ticket",
      "setup-local-agent-bridge",
    ],
    starterPromptKeys: ["overviewStartGuide", "bridgeSetupGuide", "queryExplainGuide"],
  },
];

const FALLBACK_DESCRIPTOR: PageAiDescriptor = {
  routePrefix: "/",
  pageKey: "console",
  walkthroughIds: ["query-workbench-flow", "submit-dml-ddl-ticket", "setup-local-agent-bridge"],
  starterPromptKeys: ["overviewStartGuide", "bridgeSetupGuide", "submitDmlGuide"],
};

export function resolvePageAiDescriptor(pathname: string): PageAiDescriptor {
  const clean = pathname || "/overview";
  for (const desc of PAGE_DESCRIPTORS) {
    if (clean === desc.routePrefix || clean.startsWith(`${desc.routePrefix}/`)) {
      return desc;
    }
  }
  return FALLBACK_DESCRIPTOR;
}

export function buildReadOnlyPageSystemPrompt(input: {
  pathname: string;
  pageName: string;
  role?: string | null;
  environmentName?: string | null;
  locale: string;
  attachedEnvelope?: AgentContextEnvelopeV1 | null;
}): string {
  const isZh = input.locale.toLowerCase().startsWith("zh");
  const guideCatalog = WALKTHROUGH_GUIDES.map(
    (g) => `- ${g.id} (routes: ${g.routes.join(", ")})`,
  ).join("\n");

  const envLine = input.environmentName ? `Environment: ${input.environmentName}` : "Environment: All";
  const roleLine = `Role: ${input.role || "operator"}`;
  const contextLine = input.attachedEnvelope
    ? `Attached read-only context: ${JSON.stringify({
        kind: input.attachedEnvelope.kind,
        path: input.attachedEnvelope.path,
        subject: input.attachedEnvelope.subject,
      })}`
    : "";

  const langRule = isZh
    ? "请默认使用简洁、准确的中文回答，遵循 ControlHub 只读治理原则（切勿要求用户输入密码、DSN 或私密凭据）。"
    : "Respond concisely in English and strictly respect ControlHub read-only governance (never ask for passwords, DSNs, or secret credentials).";

  return [
    "You are ControlHub AI Copilot inside the ControlHub database & operations governance console.",
    langRule,
    `Current page: ${input.pageName} (${input.pathname})`,
    roleLine,
    envLine,
    contextLine,
    "When helpful to guide the operator step-by-step, jump to a console page, or propose SQL for the workbench or change ticket, you may append structured action chips on their own line:",
    "- Interactive spotlight walkthrough: [[WALKTHROUGH:<guideId>|<short button label>]]",
    "- Direct page navigation: [[NAVIGATE:<internal-path>|<short button label>]]",
    "- SQL draft (or fenced ```sql ... ``` block): [[SQL_DRAFT:<sql statement>]]",
    "Valid <guideId> values:",
    guideCatalog,
  ]
    .filter(Boolean)
    .join("\n");
}
