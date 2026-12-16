"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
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

  const inventoryQuery = useQuery({
    queryKey: ["db-onboarding-hub", "inventory"],
    enabled: canQuery,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      const [resources, queryTargets, diagCreds, execCreds] = await Promise.all([
        listAllResources({ resourceType: "database_instance", pageSize: 100 }).catch(
          () => [],
        ),
        getQueryTargets({ page: 1, pageSize: 100 }).catch(() => ({
          items: [],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        })),
        listDBDiagnosticTargets().catch(() => ({ items: [] })),
        listDBExecutionCredentials().catch(() => ({ items: [] })),
      ]);
      return {
        resources,
        queryTargets: queryTargets.items,
        diagCreds: diagCreds.items,
        execCreds: execCreds.items,
      };
    },
  });

  const resources = inventoryQuery.data?.resources ?? [];
  const effectiveResourceId =
    selectedResourceId !== null &&
    (resources.length === 0 ||
      resources.some((item) => item.id === selectedResourceId))
      ? selectedResourceId
      : (resources[0]?.id ?? initialResourceId ?? null);

  const disclosureQuery = useQuery({
    queryKey: ["db-onboarding-hub", "disclosure", effectiveResourceId],
    enabled: canQuery && effectiveResourceId !== null,
    retry: false,
    staleTime: 15_000,
    queryFn: () => listDisclosurePolicies(effectiveResourceId!),
  });

  const selectedResource = resources.find((r) => r.id === effectiveResourceId);
  const queryTarget = (inventoryQuery.data?.queryTargets ?? []).find(
    (target) => target.resourceId === effectiveResourceId,
  );
  const queryReady = queryTarget?.readiness === "ready";
  const disclosureCount = disclosureQuery.data?.items.length ?? 0;
  const diagConfigured = (inventoryQuery.data?.diagCreds ?? []).some(
    (cred) => cred.resourceId === effectiveResourceId && cred.enabled,
  );
  const execConfigured = (inventoryQuery.data?.execCreds ?? []).some(
    (cred) => cred.resourceId === effectiveResourceId && cred.enabled,
  );

  const completedSteps = [
    queryReady,
    disclosureCount > 0,
    diagConfigured,
    execConfigured,
  ].filter(Boolean).length;

  const steps = [
    {
      id: "query-credential",
      done: queryReady,
      title: t("steps.queryCredential.title"),
      description: t("steps.queryCredential.description"),
      statusText: queryReady
        ? t("status.configured")
        : t("status.notConfigured"),
      href: "/settings/query-credentials",
      cta: t("steps.queryCredential.cta"),
    },
    {
      id: "disclosure-policies",
      done: disclosureCount > 0,
      title: t("steps.disclosurePolicies.title"),
      description: t("steps.disclosurePolicies.description"),
      statusText:
        disclosureQuery.isPending && effectiveResourceId !== null
          ? t("status.checking")
          : disclosureCount > 0
            ? t("status.policyCount", { count: disclosureCount })
            : t("status.notConfigured"),
      href:
        effectiveResourceId !== null
          ? `/settings/query-disclosure-policies?targetId=${effectiveResourceId}&openCatalog=1`
          : "/settings/query-disclosure-policies",
      cta: t("steps.disclosurePolicies.cta"),
    },
    {
      id: "diagnostics",
      done: diagConfigured,
      title: t("steps.diagnostics.title"),
      description: t("steps.diagnostics.description"),
      statusText: diagConfigured
        ? t("status.configured")
        : t("status.notConfigured"),
      href: "/settings/db-diagnostics",
      cta: t("steps.diagnostics.cta"),
    },
    {
      id: "sql-execution",
      done: execConfigured,
      title: t("steps.sqlExecution.title"),
      description: t("steps.sqlExecution.description"),
      statusText: execConfigured
        ? t("status.configured")
        : t("status.notConfigured"),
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

          {inventoryQuery.isPending ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              <span>{t("loading")}</span>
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
                </select>
                {selectedResource ? (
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
                      <div className="flex items-start gap-2.5 min-w-0">
                        {step.done ? (
                          <CheckCircle2
                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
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
                        variant={step.done ? "secondary" : "outline"}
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
