"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseZap } from "lucide-react";
import { useTranslations } from "use-intl";

import { changePreflightQueryKeys } from "@/services/change-preflight";
import {
  listChangeSQLExecutionPlans,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import type { ChangeRequest } from "@/types/change";
import type { ChangeSQLExecutionPlan } from "@/types/sql-execution";
import { SqlExecLiveConsole } from "./sql-exec-live-console";
import { SqlExecPlanCard } from "./sql-exec-plan-card";

export type ChangeSqlExecutionPanelProps = {
  change: ChangeRequest;
  canMutate: boolean;
  isAdmin: boolean;
  onChangeMutated?: () => void;
};

export function ChangeSqlExecutionPanel({
  change,
  canMutate,
  isAdmin,
  onChangeMutated,
}: ChangeSqlExecutionPanelProps) {
  const t = useTranslations("sqlExecution.panel");
  const queryClient = useQueryClient();

  const plansQuery = useQuery({
    queryKey: sqlExecutionQueryKeys.plans(change.id, 1, 20),
    queryFn: ({ signal }) =>
      listChangeSQLExecutionPlans(
        change.id,
        { page: 1, pageSize: 20 },
        { signal },
      ),
    retry: false,
  });

  const {
    data: plansData,
    isPending: plansPending,
    isFetching: plansFetching,
    refetch: refetchPlans,
  } = plansQuery;

  const plans = plansData?.items ?? [];
  const latestPlan: ChangeSQLExecutionPlan | null = plans[0] ?? null;
  const approvedPlanId = change.approvedSqlExecutionPlanId ?? null;
  const approvedPlan: ChangeSQLExecutionPlan | null = approvedPlanId
    ? (plans.find((p) => p.id === approvedPlanId) ?? null)
    : null;
  const refetchedApprovedPlanKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!approvedPlanId || approvedPlan) {
      refetchedApprovedPlanKeyRef.current = null;
      return;
    }
    if (plansPending || plansFetching) {
      return;
    }
    const lookupKey = `${change.id}:${approvedPlanId}`;
    if (refetchedApprovedPlanKeyRef.current === lookupKey) {
      return;
    }
    refetchedApprovedPlanKeyRef.current = lookupKey;
    void refetchPlans();
  }, [
    approvedPlanId,
    approvedPlan,
    change.id,
    plansPending,
    plansFetching,
    refetchPlans,
  ]);

  function handlePlanCompiled(plan: ChangeSQLExecutionPlan) {
    queryClient.setQueryData(
      sqlExecutionQueryKeys.plans(change.id, 1, 20),
      (
        prev:
          | {
              items: ChangeSQLExecutionPlan[];
              pageInfo: {
                page: number;
                pageSize: number;
                totalItems: number;
                totalPages: number;
                hasNextPage: boolean;
                hasPreviousPage: boolean;
              };
            }
          | undefined,
      ) => ({
        items: [plan, ...(prev?.items.filter((p) => p.id !== plan.id) ?? [])],
        pageInfo: prev?.pageInfo ?? {
          page: 1,
          pageSize: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    );
    void queryClient.invalidateQueries({
      queryKey: sqlExecutionQueryKeys.plansAll(change.id),
    });
    void queryClient.invalidateQueries({
      queryKey: ["change-detail", change.id],
    });
    void queryClient.invalidateQueries({
      queryKey: changePreflightQueryKeys.forChange(change.id),
    });
    onChangeMutated?.();
  }

  return (
    <section
      data-testid="change-sql-execution-panel"
      className="space-y-4 rounded-xl border border-primary/30 bg-card/60 p-4"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <DatabaseZap className="size-4 text-primary" aria-hidden />
          <h3 className="text-sm font-semibold text-foreground">
            {t("title")}
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">{t("description")}</p>
      </div>

      {!canMutate ? (
        <p
          data-testid="sql-exec-viewer-notice"
          className="rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
        >
          {t("viewerReadOnlyNotice")}
        </p>
      ) : null}

      <SqlExecPlanCard
        change={change}
        plans={plans}
        plansLoading={plansQuery.isPending}
        canMutate={canMutate}
        isAdmin={isAdmin}
        onPlanCompiled={handlePlanCompiled}
      />

      {change.executionKind === "managed_sql" || latestPlan !== null ? (
        <SqlExecLiveConsole
          change={change}
          latestPlan={latestPlan}
          plans={plans}
          plansLoading={plansQuery.isPending || plansQuery.isFetching}
          onRefetchPlans={() => {
            refetchedApprovedPlanKeyRef.current = null;
            void plansQuery.refetch();
          }}
          canMutate={canMutate}
          isAdmin={isAdmin}
          onChangeMutated={() => {
            void queryClient.invalidateQueries({
              queryKey: ["change-detail", change.id],
            });
            onChangeMutated?.();
          }}
        />
      ) : null}
    </section>
  );
}

export default ChangeSqlExecutionPanel;
