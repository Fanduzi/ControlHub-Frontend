import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import type { AbstractIntlMessages } from "use-intl";

import ConsoleLayout from "@/app/(console)/layout";
import { AppProviders } from "@/components/providers/app-providers";
import type { AppLocale } from "@/i18n/locales";
import { AppNavigationProvider } from "@/lib/router";

const LoginPage = lazy(() => import("@/app/login/page"));
const NotFound = lazy(() => import("@/app/not-found"));
const OverviewPage = lazy(() => import("@/app/(console)/overview/page"));
const StatusPage = lazy(() => import("@/app/(console)/status/page"));
const IncidentsPage = lazy(() => import("@/app/(console)/incidents/page"));
const IncidentDetailPage = lazy(
  () => import("@/app/(console)/incidents/[id]/page"),
);
const OncallPage = lazy(() => import("@/app/(console)/oncall/page"));
const ChangesPage = lazy(() => import("@/app/(console)/changes/page"));
const SqlRolloutsPage = lazy(
  () => import("@/app/(console)/changes/rollouts/page"),
);
const SqlRolloutDetailPage = lazy(
  () => import("@/app/(console)/changes/rollouts/[id]/page"),
);
const ChangeDetailPage = lazy(
  () => import("@/app/(console)/changes/[id]/page"),
);
const RunbooksPage = lazy(() => import("@/app/(console)/runbooks/page"));
const SchedulesPage = lazy(() => import("@/app/(console)/schedules/page"));
const ExpiryRadarPage = lazy(
  () => import("@/app/(console)/expiry-radar/page"),
);
const SreDashboardPage = lazy(
  () => import("@/app/(console)/sre-dashboard/page"),
);
const CmdbPage = lazy(() => import("@/app/(console)/cmdb/page"));
const DatabasesPage = lazy(() => import("@/app/(console)/databases/page"));
const DataDictionaryPage = lazy(
  () => import("@/app/(console)/databases/dictionary/page"),
);
const SchemaDiffPage = lazy(
  () => import("@/app/(console)/databases/schema-diff/page"),
);
const DatabaseDiagnosticsPage = lazy(
  () => import("@/app/(console)/databases/[id]/diagnostics/page"),
);
const ResourcesPage = lazy(() => import("@/app/(console)/resources/page"));
const ResourceDetailPage = lazy(
  () => import("@/app/(console)/resources/[id]/page"),
);
const QueryWorkbenchPage = lazy(() => import("@/app/(console)/query/page"));
const DataExportsPage = lazy(() => import("@/app/(console)/query/exports/page"));
const TopologyPage = lazy(() => import("@/app/(console)/topology/page"));
const AuditsPage = lazy(() => import("@/app/(console)/audits/page"));
const InvestigationsPage = lazy(
  () => import("@/app/(console)/investigations/page"),
);
const InvestigationDetailPage = lazy(
  () => import("@/app/(console)/investigations/[id]/page"),
);
const SettingsPage = lazy(() => import("@/app/(console)/settings/page"));
const OnboardingSettingsPage = lazy(
  () => import("@/app/(console)/settings/onboarding/page"),
);
const SecurityPolicyPage = lazy(
  () => import("@/app/(console)/settings/security/page"),
);
const TeamsSettingsPage = lazy(
  () => import("@/app/(console)/settings/teams/page"),
);
const WorkbookEnginesSettingsPage = lazy(
  () => import("@/app/(console)/settings/workbook-engines/page"),
);
const MachinePrincipalsPage = lazy(
  () => import("@/app/(console)/settings/machine-principals/page"),
);
const QueryApprovalsPage = lazy(
  () => import("@/app/(console)/settings/query-approvals/page"),
);
const QueryCredentialsPage = lazy(
  () => import("@/app/(console)/settings/query-credentials/page"),
);
const QueryDisclosurePoliciesPage = lazy(
  () => import("@/app/(console)/settings/query-disclosure-policies/page"),
);
const UsersPage = lazy(() => import("@/app/(console)/settings/users/page"));
const WebhooksPage = lazy(
  () => import("@/app/(console)/settings/webhooks/page"),
);
const AlertIntegrationsPage = lazy(
  () => import("@/app/(console)/settings/alert-integrations/page"),
);
const ImCallbacksSettingsPage = lazy(
  () => import("@/app/(console)/settings/im-callbacks/page"),
);
const CiIntegrationsSettingsPage = lazy(
  () => import("@/app/(console)/settings/ci-integrations/page"),
);
const ComplianceSettingsPage = lazy(
  () => import("@/app/(console)/settings/compliance/page"),
);
const DBDiagnosticsSettingsPage = lazy(
  () => import("@/app/(console)/settings/db-diagnostics/page"),
);
const DBExecutionSettingsPage = lazy(
  () => import("@/app/(console)/settings/db-execution/page"),
);
const GitOpsSqlSettingsPage = lazy(
  () => import("@/app/(console)/settings/gitops-sql/page"),
);
const SqlAuditRulesSettingsPage = lazy(
  () => import("@/app/(console)/settings/sql-audit-rules/page"),
);

export function AppRoutes() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ConsoleLayout />}>
          <Route path="/" element={<Navigate to="/overview" replace />} />
          <Route path="/overview" element={<OverviewPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/incidents" element={<IncidentsPage />} />
          <Route path="/incidents/:id" element={<IncidentDetailPage />} />
          <Route path="/oncall" element={<OncallPage />} />
          <Route path="/changes" element={<ChangesPage />} />
          <Route path="/changes/rollouts" element={<SqlRolloutsPage />} />
          <Route
            path="/changes/rollouts/:id"
            element={<SqlRolloutDetailPage />}
          />
          <Route path="/changes/:id" element={<ChangeDetailPage />} />
          <Route path="/runbooks" element={<RunbooksPage />} />
          <Route path="/schedules" element={<SchedulesPage />} />
          <Route path="/expiry-radar" element={<ExpiryRadarPage />} />
          <Route path="/sre-dashboard" element={<SreDashboardPage />} />
          <Route path="/cmdb" element={<CmdbPage />} />
          <Route path="/databases" element={<DatabasesPage />} />
          <Route
            path="/databases/dictionary"
            element={<DataDictionaryPage />}
          />
          <Route path="/databases/schema-diff" element={<SchemaDiffPage />} />
          <Route
            path="/databases/:id/diagnostics"
            element={<DatabaseDiagnosticsPage />}
          />
          <Route path="/resources" element={<ResourcesPage />} />
          <Route path="/resources/:id" element={<ResourceDetailPage />} />
          <Route path="/query" element={<QueryWorkbenchPage />} />
          <Route path="/query/exports" element={<DataExportsPage />} />
          <Route
            path="/query-access"
            element={<Navigate to="/settings/query-approvals" replace />}
          />
          <Route path="/topology" element={<TopologyPage />} />
          <Route path="/audits" element={<AuditsPage />} />
          <Route path="/investigations" element={<InvestigationsPage />} />
          <Route
            path="/investigations/:id"
            element={<InvestigationDetailPage />}
          />
          <Route path="/settings" element={<SettingsPage />} />
          <Route
            path="/settings/onboarding"
            element={<OnboardingSettingsPage />}
          />
          <Route path="/settings/security" element={<SecurityPolicyPage />} />
          <Route path="/settings/teams" element={<TeamsSettingsPage />} />
          <Route
            path="/settings/workbook-engines"
            element={<WorkbookEnginesSettingsPage />}
          />
          <Route
            path="/settings/machine-principals"
            element={<MachinePrincipalsPage />}
          />
          <Route
            path="/settings/query-approvals"
            element={<QueryApprovalsPage />}
          />
          <Route
            path="/settings/query-credentials"
            element={<QueryCredentialsPage />}
          />
          <Route
            path="/settings/query-disclosure-policies"
            element={<QueryDisclosurePoliciesPage />}
          />
          <Route path="/settings/users" element={<UsersPage />} />
          <Route path="/settings/webhooks" element={<WebhooksPage />} />
          <Route
            path="/settings/alert-integrations"
            element={<AlertIntegrationsPage />}
          />
          <Route
            path="/settings/im-callbacks"
            element={<ImCallbacksSettingsPage />}
          />
          <Route
            path="/settings/ci-integrations"
            element={<CiIntegrationsSettingsPage />}
          />
          <Route
            path="/settings/compliance"
            element={<ComplianceSettingsPage />}
          />
          <Route
            path="/settings/db-diagnostics"
            element={<DBDiagnosticsSettingsPage />}
          />
          <Route
            path="/settings/db-execution"
            element={<DBExecutionSettingsPage />}
          />
          <Route
            path="/settings/gitops-sql"
            element={<GitOpsSqlSettingsPage />}
          />
          <Route
            path="/settings/sql-audit-rules"
            element={<SqlAuditRulesSettingsPage />}
          />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

export function App({
  initialLocale,
  initialMessages,
}: {
  initialLocale?: AppLocale;
  initialMessages?: AbstractIntlMessages;
} = {}) {
  return (
    <AppProviders locale={initialLocale} messages={initialMessages}>
      <BrowserRouter useTransitions={false}>
        <AppNavigationProvider>
          <AppRoutes />
        </AppNavigationProvider>
      </BrowserRouter>
    </AppProviders>
  );
}
