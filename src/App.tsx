import { lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";

import ConsoleLayout from "@/app/(console)/layout";
import OverviewPage from "@/app/(console)/overview/page";
import LoginPage from "@/app/login/page";
import NotFound from "@/app/not-found";
import { AppProviders } from "@/components/providers/app-providers";
import { AppNavigationProvider } from "@/lib/router";

const AuditsPage = lazy(() => import("@/app/(console)/audits/page"));
const CmdbPage = lazy(() => import("@/app/(console)/cmdb/page"));
const DatabasesPage = lazy(() => import("@/app/(console)/databases/page"));
const InvestigationsPage = lazy(
  () => import("@/app/(console)/investigations/page"),
);
const InvestigationDetailPage = lazy(
  () => import("@/app/(console)/investigations/[id]/page"),
);
const QueryWorkbenchPage = lazy(() => import("@/app/(console)/query/page"));
const ResourcesPage = lazy(() => import("@/app/(console)/resources/page"));
const ResourceDetailPage = lazy(
  () => import("@/app/(console)/resources/[id]/page"),
);
const SettingsPage = lazy(() => import("@/app/(console)/settings/page"));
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
const TopologyPage = lazy(() => import("@/app/(console)/topology/page"));

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ConsoleLayout />}>
        <Route path="/" element={<Navigate to="/overview" replace />} />
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/cmdb" element={<CmdbPage />} />
        <Route path="/databases" element={<DatabasesPage />} />
        <Route path="/resources" element={<ResourcesPage />} />
        <Route path="/resources/:id" element={<ResourceDetailPage />} />
        <Route path="/query" element={<QueryWorkbenchPage />} />
        <Route path="/topology" element={<TopologyPage />} />
        <Route path="/audits" element={<AuditsPage />} />
        <Route path="/investigations" element={<InvestigationsPage />} />
        <Route
          path="/investigations/:id"
          element={<InvestigationDetailPage />}
        />
        <Route path="/settings" element={<SettingsPage />} />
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
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <AppNavigationProvider>
          <AppRoutes />
        </AppNavigationProvider>
      </BrowserRouter>
    </AppProviders>
  );
}
