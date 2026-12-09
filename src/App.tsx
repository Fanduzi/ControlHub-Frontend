import { BrowserRouter, Navigate, Route, Routes } from "react-router";

import AuditsPage from "@/app/(console)/audits/page";
import CmdbPage from "@/app/(console)/cmdb/page";
import DatabasesPage from "@/app/(console)/databases/page";
import InvestigationDetailPage from "@/app/(console)/investigations/[id]/page";
import InvestigationsPage from "@/app/(console)/investigations/page";
import ConsoleLayout from "@/app/(console)/layout";
import OverviewPage from "@/app/(console)/overview/page";
import QueryWorkbenchPage from "@/app/(console)/query/page";
import ResourceDetailPage from "@/app/(console)/resources/[id]/page";
import ResourcesPage from "@/app/(console)/resources/page";
import MachinePrincipalsPage from "@/app/(console)/settings/machine-principals/page";
import SettingsPage from "@/app/(console)/settings/page";
import QueryApprovalsPage from "@/app/(console)/settings/query-approvals/page";
import QueryCredentialsPage from "@/app/(console)/settings/query-credentials/page";
import QueryDisclosurePoliciesPage from "@/app/(console)/settings/query-disclosure-policies/page";
import TopologyPage from "@/app/(console)/topology/page";
import LoginPage from "@/app/login/page";
import NotFound from "@/app/not-found";
import { AppProviders } from "@/components/providers/app-providers";
import { AppNavigationProvider } from "@/lib/router";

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
      <BrowserRouter useTransitions={false}>
        <AppNavigationProvider>
          <AppRoutes />
        </AppNavigationProvider>
      </BrowserRouter>
    </AppProviders>
  );
}
