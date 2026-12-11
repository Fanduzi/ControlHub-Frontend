"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  SloBudgetGauge,
  type SloBudgetStatus,
} from "@/components/ops/slo-budget-gauge";
import { formatSreDurationSeconds } from "@/components/ops/sre-formatters";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { listResources } from "@/services/resources";
import {
  createServiceSLO,
  deleteServiceSLO,
  listServiceSLOs,
  updateServiceSLO,
} from "@/services/sre";
import type { Environment } from "@/types/settings";
import type {
  ServiceSLO,
  ServiceSLOBudgetStatus,
  ServiceSLOSLIKind,
  ServiceSLOWithEvaluation,
} from "@/types/sre";
import {
  INITIAL_SLO_FORM,
  SLO_SLI_KINDS,
  ServiceSloFormDialog,
  type ServiceSLOFormState,
} from "./service-slo-form-dialog";

function mapBudgetStatusToGauge(status: ServiceSLOBudgetStatus): SloBudgetStatus {
  switch (status) {
    case "healthy":
      return "healthy";
    case "warning":
    case "critical":
      return "warning";
    case "exhausted":
      return "exhausted";
    case "insufficient_data":
    default:
      return "no_data";
  }
}

export type ServiceSlosPanelProps = {
  environmentId?: number;
  environments?: readonly Environment[];
};

export function ServiceSlosPanel({
  environmentId,
  environments = [],
}: ServiceSlosPanelProps) {
  const t = useTranslations("sreDashboard.slos");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();
  const queryClient = useQueryClient();
  const canMutate = session.identity?.role !== "viewer";

  const [sliFilter, setSliFilter] = useState<"" | ServiceSLOSLIKind>("");
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "paused">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceSLO | null>(null);
  const [form, setForm] = useState<ServiceSLOFormState>(INITIAL_SLO_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ServiceSLO | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const slosQuery = useQuery({
    queryKey: [
      "sre-slos",
      environmentId ?? null,
      sliFilter,
      activeFilter,
    ],
    queryFn: ({ signal }) =>
      listServiceSLOs(
        {
          ...(environmentId ? { environmentId } : {}),
          ...(sliFilter ? { sliKind: sliFilter } : {}),
          ...(activeFilter === "active"
            ? { isActive: true }
            : activeFilter === "paused"
              ? { isActive: false }
              : {}),
          page: 1,
          pageSize: 50,
        },
        { signal },
      ),
  });

  const servicesQuery = useQuery({
    queryKey: ["sre-slo-services"],
    enabled: canMutate,
    queryFn: async () => {
      const res = await listResources({
        resourceType: "service",
        pageSize: 100,
      });
      return res.items;
    },
  });

  const items = useMemo(() => slosQuery.data?.items ?? [], [slosQuery.data?.items]);
  const services = useMemo(
    () => servicesQuery.data ?? [],
    [servicesQuery.data],
  );

  const summaryCounts = useMemo(() => {
    const counts = { healthy: 0, warning: 0, exhausted: 0, noData: 0 };
    for (const item of items) {
      const mapped = mapBudgetStatusToGauge(item.evaluation.budgetStatus);
      if (mapped === "healthy") counts.healthy += 1;
      else if (mapped === "warning") counts.warning += 1;
      else if (mapped === "exhausted") counts.exhausted += 1;
      else counts.noData += 1;
    }
    return counts;
  }, [items]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...INITIAL_SLO_FORM,
      resourceId: services[0] ? String(services[0].id) : "",
    });
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(slo: ServiceSLOWithEvaluation) {
    setEditing(slo);
    setForm({
      resourceId: String(slo.resourceId),
      name: slo.name,
      description: slo.description ?? "",
      sliKind: slo.sliKind,
      targetValue: String(slo.targetValue),
      windowDays: slo.windowDays,
      severityFilter: slo.severityFilter,
      burnRateFastThreshold: String(slo.burnRateFastThreshold),
      burnRateSlowThreshold: String(slo.burnRateSlowThreshold),
      isActive: slo.isActive,
    });
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);
    setBannerError(null);

    const resourceId = Number(form.resourceId);
    if (!editing && (!Number.isSafeInteger(resourceId) || resourceId <= 0)) {
      setFormError(t("validation.serviceRequired"));
      return;
    }
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    const targetVal = Number(form.targetValue);
    if (!Number.isFinite(targetVal)) {
      setFormError(t("validation.targetInvalid"));
      return;
    }
    if (form.sliKind === "incident_mttr") {
      if (targetVal <= 0 || targetVal > 604800) {
        setFormError(t("validation.targetSecondsRange"));
        return;
      }
    } else if (targetVal <= 0 || targetVal >= 100) {
      setFormError(t("validation.targetPercentRange"));
      return;
    }

    const fast = Number(form.burnRateFastThreshold);
    const slow = Number(form.burnRateSlowThreshold);
    if (
      form.sliKind !== "incident_mttr" &&
      (!Number.isFinite(fast) ||
        !Number.isFinite(slow) ||
        fast <= 0 ||
        fast > 100 ||
        slow <= 0 ||
        slow > 100 ||
        fast < slow)
    ) {
      setFormError(t("validation.burnRateInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        const updated = await updateServiceSLO(editing.id, {
          name: trimmedName,
          description: form.description.trim(),
          targetValue: targetVal,
          ...(form.sliKind === "incident_availability" ||
          form.sliKind === "incident_mttr"
            ? { severityFilter: form.severityFilter }
            : {}),
          ...(form.sliKind !== "incident_mttr"
            ? {
                burnRateFastThreshold: fast,
                burnRateSlowThreshold: slow,
              }
            : {}),
          isActive: form.isActive,
        });
        setFeedback(t("feedback.updated", { name: updated.name }));
      } else {
        const created = await createServiceSLO({
          resourceId,
          name: trimmedName,
          description: form.description.trim(),
          sliKind: form.sliKind,
          targetValue: targetVal,
          windowDays: form.windowDays,
          ...(form.sliKind === "incident_availability" ||
          form.sliKind === "incident_mttr"
            ? { severityFilter: form.severityFilter }
            : {}),
          ...(form.sliKind !== "incident_mttr"
            ? {
                burnRateFastThreshold: fast,
                burnRateSlowThreshold: slow,
              }
            : {}),
          isActive: form.isActive,
        });
        setFeedback(t("feedback.created", { name: created.name }));
      }
      setDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["sre-slos"] });
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const deletedName = deleteTarget.name;
      await deleteServiceSLO(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(t("feedback.deleted", { name: deletedName }));
      await queryClient.invalidateQueries({ queryKey: ["sre-slos"] });
    } catch (err) {
      setDeleteTarget(null);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-4" data-testid="sre-slos-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("filters.sliKind")}
              data-testid="slo-sli-filter"
              value={sliFilter}
              onChange={(e) =>
                setSliFilter(e.target.value as "" | ServiceSLOSLIKind)
              }
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allSliKinds")}</option>
              {SLO_SLI_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`sliKinds.${kind}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.status")}
              data-testid="slo-active-filter"
              value={activeFilter}
              onChange={(e) =>
                setActiveFilter(e.target.value as "all" | "active" | "paused")
              }
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="all">{t("filters.allStates")}</option>
              <option value="active">{t("filters.activeOnly")}</option>
              <option value="paused">{t("filters.pausedOnly")}</option>
            </select>

            {items.length > 0 ? (
              <div
                data-testid="sre-slos-summary"
                className="flex flex-wrap items-center gap-1.5 text-[11px]"
              >
                <Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  {t("summary.healthy", { count: summaryCounts.healthy })}
                </Badge>
                <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
                  {t("summary.warning", { count: summaryCounts.warning })}
                </Badge>
                <Badge variant="outline" className="border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300">
                  {t("summary.exhausted", { count: summaryCounts.exhausted })}
                </Badge>
                <Badge variant="outline">
                  {t("summary.noData", { count: summaryCounts.noData })}
                </Badge>
              </div>
            ) : null}
          </div>

          {canMutate ? (
            <Button
              type="button"
              size="sm"
              className="h-8"
              data-testid="sre-slo-create-button"
              onClick={openCreate}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          ) : null}
        </div>

        {feedback ? (
          <p
            role="status"
            data-testid="sre-slos-feedback"
            className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
          >
            {feedback}
          </p>
        ) : null}

        {bannerError ? (
          <p
            role="alert"
            data-testid="sre-slos-error"
            className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {bannerError}
          </p>
        ) : null}

        {slosQuery.isPending ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-64 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : slosQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {slosQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, slosQuery.error)
              : tErrors("unexpected")}
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div
            data-testid="sre-slos-grid"
            className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            {items.map((item) => {
              const ev = item.evaluation;
              const isMttr = item.sliKind === "incident_mttr";
              const isInsufficient = ev.dataStatus !== "ok";
              const currentValue = isInsufficient
                ? null
                : isMttr
                  ? ev.actualSeconds
                  : ev.actualPercent;
              const budgetRemainingPct = isInsufficient
                ? null
                : isMttr
                  ? ev.attainmentPercent
                  : ev.budgetRemainingPercent;

              return (
                <div
                  key={item.id}
                  data-testid={`sre-slo-card-${item.id}`}
                  className="flex flex-col gap-2"
                >
                  <SloBudgetGauge
                    testId={`sre-slo-gauge-${item.id}`}
                    name={item.name}
                    serviceName={
                      item.resourceDisplayName || item.resourceName
                    }
                    sliKind={item.sliKind}
                    windowDays={item.windowDays}
                    currentValue={currentValue}
                    targetValue={item.targetValue}
                    budgetRemainingPct={budgetRemainingPct}
                    status={mapBudgetStatusToGauge(ev.budgetStatus)}
                    valueFormat={isMttr ? "duration_seconds" : "percent"}
                    burnRate1h={
                      item.sliKind === "probe_availability"
                        ? ev.burnRate1h
                        : undefined
                    }
                    burnRate6h={
                      item.sliKind === "probe_availability"
                        ? ev.burnRate6h
                        : undefined
                    }
                    className="flex-1"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">
                        {t(`sliKinds.${item.sliKind}`)}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {item.environmentName || item.environmentSlug}
                      </Badge>
                      {!item.isActive ? (
                        <Badge variant="outline" className="text-[10px]">
                          {t("pausedBadge")}
                        </Badge>
                      ) : null}
                      {isMttr && ev.p95Seconds !== null ? (
                        <span className="font-mono">
                          P95 {formatSreDurationSeconds(ev.p95Seconds)}
                        </span>
                      ) : ev.totalCount > 0 ? (
                        <span className="font-mono">
                          {ev.goodCount}/{ev.totalCount}
                        </span>
                      ) : null}
                    </div>

                    {canMutate ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          data-testid={`sre-slo-edit-${item.id}`}
                          aria-label={t("actions.editAria", { name: item.name })}
                          onClick={() => openEdit(item)}
                        >
                          <Pencil className="size-3" aria-hidden />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          data-testid={`sre-slo-delete-${item.id}`}
                          aria-label={t("actions.deleteAria", { name: item.name })}
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="size-3 text-destructive" aria-hidden />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ServiceSloFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        form={form}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        services={services}
        environments={environments}
        formError={formError}
        submitting={submitting}
        onSubmit={(e) => void handleSubmit(e)}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description", {
                name: deleteTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              data-testid="sre-slo-delete-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              <StablePendingLabel
                pending={deleting}
                idle={t("deleteDialog.confirm")}
                pendingLabel={t("deleteDialog.deleting")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DetailPanel>
  );
}
