"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Database,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";
import { listDBDiagnosticTargets } from "@/services/db-diagnostics";
import { listDisclosurePolicies } from "@/services/query-disclosure";
import { getQueryTargets } from "@/services/query-targets";
import { listAllResources } from "@/services/resources";
import { listDBExecutionCredentials } from "@/services/sql-execution";

export type DBOnboardingHubDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialResourceId?: number;
};

type StepState = "configured" | "not_configured" | "checking" | "unavailable";

export function DBOnboardingHubDrawer({
  open,
  onOpenChange,
  initialResourceId,
}: DBOnboardingHubDrawerProps) {
  const t = useTranslations("dbOnboardingHub");
  const isAdmin = useAdminRole();
  const [selectedResourceId, setSelectedResourceId] = useState<number | null>(
    initialResourceId ?? null,
  );

  useEffect(() => {
    if (open && initialResourceId !== undefined) {
      setSelectedResourceId(initialResourceId);
    }
  }, [open, initialResourceId]);

  const canQuery = open && isAdmin === true;

  const resourcesQuery = useQuery({
    queryKey: ["db-onboarding-hub", "resources"],
    enabled: canQuery,
    retry: false,
    staleTime: 30_000,
    queryFn: () =>
      listAllResources({ resourceType: "database_instance", pageSize: 100 }),
  });

  const diagCredsQuery = useQuery({
    queryKey: ["db-onboarding-hub", "diag-creds"],
    enabled: canQuery,
    retry: false,
    staleTime: 30_000,
    queryFn: () => listDBDiagnosticTargets(),
  });

  const execCredsQuery = useQuery({
    queryKey: ["db-onboarding-hub", "exec-creds"],
    enabled: canQuery,
    retry: false,
    staleTime: 30_000,
    queryFn: () => listDBExecutionCredentials(),
  });

  const resources = resourcesQuery.data ?? [];
  const effectiveResourceId =
    selectedResourceId !== null &&
    (resources.length === 0 ||
      resources.some((item) => item.id === selectedResourceId))
      ? selectedResourceId
      : (resources[0]?.id ?? initialResourceId ?? null);

  // Query exact target by resourceId so databases beyond page 1 (100+) are
  // resolved accurately and lookup errors are never misreported as unconfigured.
  const queryTargetQuery = useQuery({
    queryKey: ["db-onboarding-hub", "query-target", effectiveResourceId],
    enabled: canQuery && effectiveResourceId !== null,
    retry: false,
    staleTime: 15_000,
    queryFn: () => getQueryTargets({ targetId: effectiveResourceId! }),
  });

  const disclosureQuery = useQuery({
    queryKey: ["db-onboarding-hub", "disclosure", effectiveResourceId],
    enabled: canQuery && effectiveResourceId !== null,
    retry: false,
    staleTime: 15_000,
    queryFn: () => listDisclosurePolicies(effectiveResourceId!),
  });

  const selectedResource = resources.find((r) => r.id === effectiveResourceId);
  const queryTarget = (queryTargetQuery.data?.items ?? []).find(
    (target) => target.resourceId === effectiveResourceId,
  );

  const queryStepState: StepState =
    effectiveResourceId === null
      ? "not_configured"
      : queryTargetQuery.isPending
        ? "checking"
        : queryTargetQuery.isError
          ? "unavailable"
          : queryTarget?.readiness === "ready"
            ? "configured"
            : "not_configured";

  const disclosureCount = disclosureQuery.data?.items.length ?? 0;
  const disclosureStepState: StepState =
    effectiveResourceId === null
      ? "not_configured"
      : disclosureQuery.isPending
        ? "checking"
        : disclosureQuery.isError
          ? "unavailable"
          : disclosureCount > 0
            ? "configured"
            : "not_configured";

  const diagStepState: StepState =
    diagCredsQuery.isPending
      ? "checking"
      : diagCredsQuery.isError
        ? "unavailable"
        : (diagCredsQuery.data?.items ?? []).some(
              (cred) => cred.resourceId === effectiveResourceId && cred.enabled,
            )
          ? "configured"
          : "not_configured";

  const execStepState: StepState =
    execCredsQuery.isPending
      ? "checking"
      : execCredsQuery.isError
        ? "unavailable"
        : (execCredsQuery.data?.items ?? []).some(
              (cred) => cred.resourceId === effectiveResourceId && cred.enabled,
            )
          ? "configured"
          : "not_configured";

  const completedSteps = [
    queryStepState === "configured",
    disclosureStepState === "configured",
    diagStepState === "configured",
    execStepState === "configured",
  ].filter(Boolean).length;

  function statusLabel(state: StepState, configuredText?: string): string {
    switch (state) {
      case "checking":
        return t("status.checking");
      case "unavailable":
        return t("status.unavailable");
      case "configured":
        return configuredText ?? t("status.configured");
      default:
        return t("status.notConfigured");
    }
  }

  const steps = [
    {
      id: "query-credential",
      state: queryStepState,
      title: t("steps.queryCredential.title"),
      description: t("steps.queryCredential.description"),
      statusText: statusLabel(queryStepState),
      href: "/settings/query-credentials",
      cta: t("steps.queryCredential.cta"),
    },
    {
      id: "disclosure-policies",
      state: disclosureStepState,
      title: t("steps.disclosurePolicies.title"),
      description: t("steps.disclosurePolicies.description"),
      statusText: statusLabel(
        disclosureStepState,
        t("status.policyCount", { count: disclosureCount }),
      ),
      href:
        effectiveResourceId !== null
          ? `/settings/query-disclosure-policies?targetId=${effectiveResourceId}&catalog=1`
          : "/settings/query-disclosure-policies",
      cta: t("steps.disclosurePolicies.cta"),
    },
    {
      id: "diagnostics",
      state: diagStepState,
      title: t("steps.diagnostics.title"),
      description: t("steps.diagnostics.description"),
      statusText: statusLabel(diagStepState),
      href: "/settings/db-diagnostics",
      cta: t("steps.diagnostics.cta"),
    },
    {
      id: "sql-execution",
      state: execStepState,
      title: t("steps.sqlExecution.title"),
      description: t("steps.sqlExecution.description"),
      statusText: statusLabel(execStepState),
      href: "/settings/db-execution",
      cta: t("steps.sqlExecution.cta"),
    },
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        data-testid="db-onboarding-hub-drawer"
        className="w-full overflow-y-auto sm:max-w-lg"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Database className="size-4 text-primary" aria-hidden />
            {t("title")}
          </SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>

        <div className="mt-5 space-y-5 px-4 pb-6">
          <div className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2.5 text-xs text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-primary"
              aria-hidden
            />
            <span>{t("isolationNote")}</span>
          </div>

          {resourcesQuery.isPending ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              <span>{t("loading")}</span>
            </div>
          ) : resourcesQuery.isError && effectiveResourceId === null ? (
            <div
              role="alert"
              data-testid="db-onboarding-resources-error"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-center text-sm text-destructive"
            >
              {t("status.unavailable")}
            </div>
          ) : resources.length === 0 && effectiveResourceId === null ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              {t("emptyResources")}
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="db-onboarding-resource-select"
                  className="text-xs font-medium text-foreground"
                >
                  {t("selectDatabaseLabel")}
                </label>
                <select
                  id="db-onboarding-resource-select"
                  data-testid="db-onboarding-resource-select"
                  value={effectiveResourceId ?? ""}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setSelectedResourceId(
                      Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                    );
                  }}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  {resources.map((res) => (
                    <option key={res.id} value={res.id}>
                      {res.displayName || res.name} (#{res.id})
                    </option>
                  ))}
                  {effectiveResourceId !== null &&
                  !resources.some((res) => res.id === effectiveResourceId) ? (
                    <option value={effectiveResourceId}>
                      #{effectiveResourceId}
                    </option>
                  ) : null}
                </select>
                {selectedResource || effectiveResourceId !== null ? (
                  <p className="text-xs text-muted-foreground">
                    {t("progressSummary", {
                      completed: completedSteps,
                      total: steps.length,
                    })}
                  </p>
                ) : null}
              </div>

              <ol className="space-y-3" data-testid="db-onboarding-steps">
                {steps.map((step, index) => (
                  <li
                    key={step.id}
                    data-testid={`db-onboarding-step-${step.id}`}
                    className="rounded-lg border border-border bg-card p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {step.state === "configured" ? (
                          <CheckCircle2
                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden
                          />
                        ) : step.state === "unavailable" ? (
                          <AlertTriangle
                            className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                            aria-hidden
                          />
                        ) : (
                          <CircleDashed
                            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {index + 1}. {step.title}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {step.description}
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant={
                          step.state === "configured" ? "secondary" : "outline"
                        }
                        className="shrink-0 text-[11px]"
                      >
                        {step.statusText}
                      </Badge>
                    </div>
                    <div className="mt-3 flex justify-end">
                      <Link
                        href={step.href}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
                      >
                        {step.cta}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    </div>
                  </li>
                ))}
              </ol>

              {effectiveResourceId !== null ? (
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenChange(false)}
                  >
                    {t("close")}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
