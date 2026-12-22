import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { AccentSwitcher } from "@/components/settings/accent-switcher";
import { AccountSecuritySection } from "@/components/settings/account-security-section";
import { AlertIntegrationsEntry } from "@/components/settings/alert-integrations/alert-integrations-entry";
import { CiIntegrationsEntry } from "@/components/settings/ci-integrations/ci-integrations-entry";
import { ComplianceEntry } from "@/components/settings/compliance/compliance-entry";
import { DBDiagnosticsEntry } from "@/components/settings/db-diagnostics/db-diagnostics-entry";
import { DBExecutionEntry } from "@/components/settings/db-execution/db-execution-entry";
import { DBOnboardingHubEntry } from "@/components/settings/db-onboarding-hub-entry";
import { GitOpsSqlEntry } from "@/components/settings/gitops-sql/gitops-sql-entry";
import { GovernanceWebhooksEntry } from "@/components/settings/governance-webhooks-entry";
import { ImCallbacksEntry } from "@/components/settings/im-callbacks/im-callbacks-entry";
import { LanguageSwitcher } from "@/components/settings/language-switcher";
import { MachinePrincipalEntry } from "@/components/settings/machine-principal-entry";
import { OnboardingEntry } from "@/components/settings/onboarding/onboarding-entry";
import { OwnersSection } from "@/components/settings/owners-section";
import { QueryApprovalEntry } from "@/components/settings/query-approval-entry";
import { QueryCredentialEntry } from "@/components/settings/query-credential-entry";
import { QueryDisclosureEntry } from "@/components/settings/query-disclosure-entry";
import { SecurityPolicyEntry } from "@/components/settings/security-policy/security-policy-entry";
import { SqlAuditRulesEntry } from "@/components/settings/sql-audit-rules-entry";
import { SystemDiagnosticsSection } from "@/components/settings/system-diagnostics-section";
import { TeamsEntry } from "@/components/settings/teams/teams-entry";
import { TeamMembersEntry } from "@/components/settings/team-members-entry";
import { ThemeToggle } from "@/components/settings/theme-toggle";
import { WorkbookEnginesEntry } from "@/components/settings/workbook-engines/workbook-engines-entry";
import { Badge } from "@/components/ui/badge";
import { useAdminRole } from "@/lib/auth-role";
import { ApiError } from "@/services/api-client";
import {
  listDictionaries,
  listEnvironments,
  listOwners,
  listRoles,
} from "@/services/settings";

type Translator = ReturnType<typeof useTranslations>;

function getDictionaryDescription(
  t: Translator,
  key: string,
  fallback: string,
): string {
  const i18nKey = `pages.settings.dictionaries.${key}`;
  return t.has(i18nKey) ? t(i18nKey) : fallback;
}

function getDictionaryKeyLabel(t: Translator, key: string): string {
  const i18nKey = `pages.settings.dictionaries.${key}Label`;
  return t.has(i18nKey) ? t(i18nKey) : key;
}

function getDictionaryValueLabel(t: Translator, value: string): string {
  const i18nKey = `dictionaryValues.${value}`;
  return t.has(i18nKey) ? t(i18nKey) : value;
}

export default function SettingsPage() {
  const t = useTranslations();
  const isAdmin = useAdminRole();

  const query = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const [environments, owners, roles, dictionaries] = await Promise.all([
        listEnvironments(),
        listOwners(),
        listRoles(),
        listDictionaries(),
      ]);
      return { environments, owners, roles, dictionaries };
    },
  });

  if (query.isError) {
    if (
      query.error instanceof ApiError &&
      query.error.code === "mfa_enrollment_required"
    ) {
      return (
        <div className="space-y-6">
          <PageHeader
            eyebrow={t("pages.settings.eyebrow")}
            title={t("pages.settings.title")}
            description={t("pages.settings.description")}
          />
          <AccountSecuritySection />
        </div>
      );
    }
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  const { environments, owners, roles, dictionaries } = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("pages.settings.eyebrow")}
        title={t("pages.settings.title")}
        description={t("pages.settings.description")}
      />

      <DetailPanel
        title={t("pages.settings.appearance.title")}
        description={t("pages.settings.appearance.description")}
      >
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-background px-4 py-4">
            <p className="font-medium text-foreground">
              {t("pages.settings.appearance.languageTitle")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("pages.settings.appearance.languageDescription")}
            </p>
            <div className="mt-4">
              <LanguageSwitcher />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background px-4 py-4">
            <p className="font-medium text-foreground">
              {t("pages.settings.appearance.themeTitle")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("pages.settings.appearance.themeDescription")}
            </p>
            <div className="mt-4">
              <ThemeToggle />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background px-4 py-4">
            <p className="font-medium text-foreground">
              {t("pages.settings.appearance.accentTitle")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("pages.settings.appearance.accentDescription")}
            </p>
            <div className="mt-4">
              <AccentSwitcher variant="inline" />
            </div>
          </div>
        </div>
      </DetailPanel>

      <AccountSecuritySection />

      {isAdmin === false ? (
        <>
          <DetailPanel
            title={t("pages.settings.sections.personalAccess.title")}
            description={t("pages.settings.sections.personalAccess.description")}
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <MachinePrincipalEntry />
              <QueryApprovalEntry />
            </div>
          </DetailPanel>

          <details
            data-testid="settings-admin-collapsed-section"
            className="group rounded-xl border border-border bg-card px-5 py-4"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 transition-[rotate] duration-[var(--motion-micro)] group-open:rotate-90"
                />
                {t("pages.settings.sections.adminCollapsedSummary")}
              </span>
              <Badge variant="outline" className="text-[11px]">
                {t("pages.settings.sections.adminOnlyBadge")}
              </Badge>
            </summary>
            <div className="mt-4 space-y-6">
              <DetailPanel
                title={t("pages.settings.sections.databaseGovernance.title")}
                description={t("pages.settings.sections.databaseGovernance.description")}
              >
                <div className="grid gap-3 lg:grid-cols-2">
                  <DBOnboardingHubEntry />
                  <QueryCredentialEntry />
                  <QueryDisclosureEntry />
                  <DBDiagnosticsEntry />
                  <DBExecutionEntry />
                  <WorkbookEnginesEntry />
                  <GitOpsSqlEntry />
                  <SqlAuditRulesEntry />
                </div>
              </DetailPanel>

              <DetailPanel
                title={t("pages.settings.sections.identityAndSecurity.title")}
                description={t("pages.settings.sections.identityAndSecurity.description")}
              >
                <div className="grid gap-3 lg:grid-cols-2">
                  <SecurityPolicyEntry />
                  <ComplianceEntry />
                  <TeamMembersEntry />
                  <TeamsEntry />
                </div>
              </DetailPanel>

              <DetailPanel
                title={t("pages.settings.sections.integrationsAndSystem.title")}
                description={t("pages.settings.sections.integrationsAndSystem.description")}
              >
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="lg:col-span-2">
                    <OnboardingEntry />
                  </div>
                  <AlertIntegrationsEntry />
                  <GovernanceWebhooksEntry />
                  <ImCallbacksEntry />
                  <CiIntegrationsEntry />
                </div>
              </DetailPanel>
            </div>
          </details>
        </>
      ) : (
        <>
          <OnboardingEntry />

          <DetailPanel
            title={t("pages.settings.sections.accountAndSecurity.title")}
            description={t("pages.settings.sections.accountAndSecurity.description")}
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <SecurityPolicyEntry />
              <ComplianceEntry />
            </div>
          </DetailPanel>

          <DetailPanel
            title={t("pages.settings.sections.databaseGovernance.title")}
            description={t("pages.settings.sections.databaseGovernance.description")}
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <DBOnboardingHubEntry />
              <QueryCredentialEntry />
              <QueryDisclosureEntry />
              <QueryApprovalEntry />
              <DBDiagnosticsEntry />
              <DBExecutionEntry />
              <WorkbookEnginesEntry />
              <GitOpsSqlEntry />
              <SqlAuditRulesEntry />
            </div>
          </DetailPanel>

          <DetailPanel
            title={t("pages.settings.sections.identityAndAccess.title")}
            description={t("pages.settings.sections.identityAndAccess.description")}
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <TeamMembersEntry />
              <TeamsEntry />
              <MachinePrincipalEntry />
            </div>
          </DetailPanel>

          <DetailPanel
            title={t("pages.settings.sections.integrationsAndSystem.title")}
            description={t("pages.settings.sections.integrationsAndSystem.description")}
          >
            <div className="grid gap-3 lg:grid-cols-2">
              <AlertIntegrationsEntry />
              <GovernanceWebhooksEntry />
              <ImCallbacksEntry />
              <CiIntegrationsEntry />
            </div>
          </DetailPanel>
        </>
      )}

      <SystemDiagnosticsSection />

      <div className="grid gap-4 xl:grid-cols-3">
        <DetailPanel
          title={t("pages.settings.environments.title")}
          description={t("pages.settings.environments.description")}
        >
          {environments.length === 0 ? (
            <EmptyState
              title={t("pages.settings.environments.emptyTitle")}
              description={t("pages.settings.environments.emptyDescription")}
            />
          ) : (
            <div className="max-h-80 divide-y divide-border overflow-y-auto">
              {environments.map((environment) => (
                <div
                  key={environment.id}
                  className="flex items-baseline justify-between gap-2 px-1 py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium text-foreground">
                      {environment.name}
                    </span>
                    {environment.tier ? (
                      <Badge
                        variant={
                          environment.tier === "production"
                            ? "destructive"
                            : "outline"
                        }
                        className="text-[10px]"
                      >
                        {t.has(`pages.settings.environments.tiers.${environment.tier}`)
                          ? t(`pages.settings.environments.tiers.${environment.tier}`)
                          : environment.tier}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    {environment.slug} · {environment.description}
                  </span>
                </div>
              ))}
            </div>
          )}
        </DetailPanel>

        <OwnersSection owners={owners} />

        <DetailPanel
          title={t("pages.settings.roles.title")}
          description={t("pages.settings.roles.description")}
        >
          {roles.length === 0 ? (
            <EmptyState
              title={t("pages.settings.roles.emptyTitle")}
              description={t("pages.settings.roles.emptyDescription")}
            />
          ) : (
            <div className="max-h-80 divide-y divide-border overflow-y-auto">
              {roles.map((role) => (
                <div
                  key={role.id}
                  className="flex items-baseline justify-between gap-2 px-1 py-2 first:pt-0 last:pb-0"
                >
                  <span className="text-sm font-medium text-foreground">
                    {role.name}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {role.description}
                  </span>
                </div>
              ))}
            </div>
          )}
        </DetailPanel>
      </div>

      <DetailPanel
        title={t("pages.settings.dictionaries.title")}
        description={t("pages.settings.dictionaries.description")}
      >
        <div className="grid gap-3 md:grid-cols-3">
          {dictionaries.map((dictionary) => (
            <div
              key={dictionary.key}
              className="rounded-lg border border-border bg-background px-4 py-4"
            >
              <p className="font-medium text-foreground">
                {getDictionaryKeyLabel(t, dictionary.key)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {getDictionaryDescription(
                  t,
                  dictionary.key,
                  dictionary.description,
                )}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {dictionary.values.map((value) => (
                  <span
                    key={value}
                    className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
                  >
                    {getDictionaryValueLabel(t, value)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DetailPanel>
    </div>
  );
}
