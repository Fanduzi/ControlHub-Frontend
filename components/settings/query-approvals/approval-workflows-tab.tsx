"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  GitMerge,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  approvalWorkflowQueryKeys,
  createApprovalWorkflow,
  deleteApprovalWorkflow,
  listApprovalWorkflows,
  updateApprovalWorkflow,
} from "@/services/approval-workflows";
import { listPublicTeams } from "@/services/teams";
import {
  APPROVAL_WORKFLOW_APPROVER_KINDS,
  APPROVAL_WORKFLOW_ENVIRONMENT_TIERS,
  APPROVAL_WORKFLOW_TICKET_KINDS,
  isSafeAutoApproveConfig,
  type ApprovalWorkflowApproverKind,
  type ApprovalWorkflowEnvironmentTier,
  type ApprovalWorkflowPolicy,
  type ApprovalWorkflowStageInput,
  type ApprovalWorkflowTicketKind,
} from "@/types/approval-workflow";
import type { ChangeRiskLevel, ChangeType } from "@/types/change";
import { SELECT_CLASSNAME } from "./types";

const CHANGE_RISK_LEVELS: readonly ChangeRiskLevel[] = [
  "low",
  "medium",
  "high",
  "critical",
];

const CHANGE_TYPES: readonly ChangeType[] = [
  "deployment",
  "config",
  "database_ddl",
  "database_dml",
  "infrastructure",
  "runbook",
  "other",
];

type StageDraft = {
  label: string;
  approverKind: ApprovalWorkflowApproverKind;
  approverTeamId: string;
  allowAdminFallback: boolean;
  requireDistinctApprover: boolean;
};

type PolicyFormState = {
  name: string;
  description: string;
  ticketKind: ApprovalWorkflowTicketKind;
  priority: string;
  enabled: boolean;
  environmentTier: ApprovalWorkflowEnvironmentTier | "";
  minRiskLevel: ChangeRiskLevel | "";
  changeType: ChangeType | "";
  requireCriticalSql: boolean;
  requirePii: boolean;
  autoApprove: boolean;
  stages: StageDraft[];
};

function createDefaultStage(order: number): StageDraft {
  return {
    label: order === 1 ? "Team Lead Review" : `Stage ${order} Review`,
    approverKind: order === 1 ? "team_lead" : "admin",
    approverTeamId: "",
    allowAdminFallback: true,
    requireDistinctApprover: true,
  };
}

function createEmptyFormState(
  ticketKind: ApprovalWorkflowTicketKind = "change_request",
): PolicyFormState {
  return {
    name: "",
    description: "",
    ticketKind,
    priority: "100",
    enabled: true,
    environmentTier: "",
    minRiskLevel: "",
    changeType: "",
    requireCriticalSql: false,
    requirePii: false,
    autoApprove: false,
    stages: [createDefaultStage(1)],
  };
}

function policyToFormState(policy: ApprovalWorkflowPolicy): PolicyFormState {
  const ordered = [...(policy.stages ?? [])].sort(
    (a, b) => a.stageOrder - b.stageOrder,
  );
  return {
    name: policy.name,
    description: policy.description ?? "",
    ticketKind: policy.ticketKind,
    priority: String(policy.priority),
    enabled: policy.enabled,
    environmentTier: policy.environmentTier ?? "",
    minRiskLevel: policy.minRiskLevel ?? "",
    changeType: policy.changeType ?? "",
    requireCriticalSql: policy.requireCriticalSql,
    requirePii: policy.requirePii,
    autoApprove: policy.autoApprove,
    stages: policy.autoApprove
      ? []
      : ordered.length > 0
        ? ordered.map((s) => ({
            label: s.label ?? "",
            approverKind: s.approverKind,
            approverTeamId: s.approverTeamId ? String(s.approverTeamId) : "",
            allowAdminFallback: s.allowAdminFallback,
            requireDistinctApprover: s.requireDistinctApprover,
          }))
        : [createDefaultStage(1)],
  };
}

export function ApprovalWorkflowsTab() {
  const t = useTranslations("approvalWorkflows");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [kindFilter, setKindFilter] = useState<
    "all" | ApprovalWorkflowTicketKind
  >("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] =
    useState<ApprovalWorkflowPolicy | null>(null);
  const [formState, setFormState] = useState<PolicyFormState>(() =>
    createEmptyFormState(),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingPolicy, setDeletingPolicy] =
    useState<ApprovalWorkflowPolicy | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const workflowsQuery = useQuery({
    queryKey: approvalWorkflowQueryKeys.list(kindFilter),
    queryFn: ({ signal }) =>
      listApprovalWorkflows(
        kindFilter === "all" ? undefined : { ticketKind: kindFilter },
        { signal },
      ),
    retry: false,
  });

  const teamsQuery = useQuery({
    queryKey: ["teams", "public"],
    queryFn: ({ signal }) => listPublicTeams({ signal }),
    retry: false,
  });

  const teams = useMemo(
    () => teamsQuery.data?.items ?? [],
    [teamsQuery.data?.items],
  );
  const teamNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const team of teams) {
      map.set(team.id, team.name);
    }
    return map;
  }, [teams]);

  const policies = workflowsQuery.data?.items ?? [];

  const autoApproveSafe = isSafeAutoApproveConfig({
    ticketKind: formState.ticketKind,
    environmentTier: formState.environmentTier || null,
    minRiskLevel:
      formState.ticketKind === "change_request"
        ? formState.minRiskLevel || null
        : null,
    requireCriticalSql:
      formState.ticketKind === "change_request"
        ? formState.requireCriticalSql
        : false,
    requirePii:
      formState.ticketKind !== "change_request" ? formState.requirePii : false,
  });

  function updateForm(updater: (prev: PolicyFormState) => PolicyFormState) {
    setFormState((prev) => {
      const next = updater(prev);
      const nextSafe = isSafeAutoApproveConfig({
        ticketKind: next.ticketKind,
        environmentTier: next.environmentTier || null,
        minRiskLevel:
          next.ticketKind === "change_request"
            ? next.minRiskLevel || null
            : null,
        requireCriticalSql:
          next.ticketKind === "change_request"
            ? next.requireCriticalSql
            : false,
        requirePii:
          next.ticketKind !== "change_request" ? next.requirePii : false,
      });
      if (!nextSafe && next.autoApprove) {
        return {
          ...next,
          autoApprove: false,
          stages:
            next.stages.length > 0 ? next.stages : [createDefaultStage(1)],
        };
      }
      if (!next.autoApprove && next.stages.length === 0) {
        return {
          ...next,
          stages: [createDefaultStage(1)],
        };
      }
      return next;
    });
  }

  function openCreateDialog() {
    setEditingPolicy(null);
    setFormState(
      createEmptyFormState(kindFilter === "all" ? "change_request" : kindFilter),
    );
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(policy: ApprovalWorkflowPolicy) {
    setEditingPolicy(policy);
    setFormState(policyToFormState(policy));
    setFormError(null);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);

    const trimmedName = formState.name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 120) {
      setFormError(t("validation.nameRequired"));
      return;
    }

    const parsedPriority = Number.parseInt(formState.priority.trim(), 10);
    if (
      !Number.isInteger(parsedPriority) ||
      parsedPriority < 1 ||
      parsedPriority > 10000
    ) {
      setFormError(t("validation.priorityInvalid"));
      return;
    }

    const effectiveAutoApprove = autoApproveSafe && formState.autoApprove;
    const stagesPayload: ApprovalWorkflowStageInput[] = [];
    if (!effectiveAutoApprove) {
      if (formState.stages.length < 1 || formState.stages.length > 3) {
        setFormError(t("validation.stagesRange"));
        return;
      }

      for (let i = 0; i < formState.stages.length; i++) {
        const stage = formState.stages[i]!;
        const label = (stage.label ?? "").trim();
        if (!label || label.length > 120) {
          setFormError(t("validation.stageLabelRequired", { order: i + 1 }));
          return;
        }
        const parsedTeamId = stage.approverTeamId
          ? Number.parseInt(stage.approverTeamId, 10)
          : null;
        if (
          stage.approverKind === "team_member" &&
          (!parsedTeamId ||
            !Number.isSafeInteger(parsedTeamId) ||
            parsedTeamId <= 0)
        ) {
          setFormError(t("validation.teamRequired", { order: i + 1 }));
          return;
        }
        stagesPayload.push({
          stageOrder: i + 1,
          label,
          approverKind: stage.approverKind,
          approverTeamId:
            stage.approverKind === "admin"
              ? null
              : parsedTeamId && parsedTeamId > 0
                ? parsedTeamId
                : null,
          allowAdminFallback:
            stage.approverKind === "admin" ? true : stage.allowAdminFallback,
          requireDistinctApprover: stage.requireDistinctApprover,
        });
      }
    }

    const payload = {
      name: trimmedName,
      description: formState.description.trim(),
      ticketKind: formState.ticketKind,
      enabled: formState.enabled,
      priority: parsedPriority,
      environmentTier: formState.environmentTier || null,
      minRiskLevel:
        formState.ticketKind === "change_request"
          ? formState.minRiskLevel || null
          : null,
      requireCriticalSql:
        formState.ticketKind === "change_request"
          ? formState.requireCriticalSql
          : false,
      requirePii:
        formState.ticketKind !== "change_request" ? formState.requirePii : false,
      changeType:
        formState.ticketKind === "change_request"
          ? formState.changeType || null
          : null,
      autoApprove: effectiveAutoApprove,
      stages: stagesPayload,
      ...(editingPolicy ? { expectedVersion: editingPolicy.version } : {}),
    };

    setSaving(true);
    try {
      if (editingPolicy) {
        await updateApprovalWorkflow(editingPolicy.id, payload);
        setNotice(t("notices.updated"));
      } else {
        await createApprovalWorkflow(payload);
        setNotice(t("notices.created"));
      }
      setActionError(null);
      await queryClient.invalidateQueries({
        queryKey: approvalWorkflowQueryKeys.all,
      });
      setDialogOpen(false);
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingPolicy || deleting) return;
    setDeleting(true);
    setActionError(null);
    setNotice(null);
    try {
      await deleteApprovalWorkflow(deletingPolicy.id);
      await queryClient.invalidateQueries({
        queryKey: approvalWorkflowQueryKeys.all,
      });
      setNotice(t("notices.deleted"));
      setDeletingPolicy(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeletingPolicy(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="approval-workflows-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          aria-label={t("form.ticketKindLabel")}
          data-testid="approval-workflow-kind-filter"
          value={kindFilter}
          onChange={(e) =>
            setKindFilter(e.target.value as "all" | ApprovalWorkflowTicketKind)
          }
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
        >
          <option value="all">{t("tab.filterAll")}</option>
          {APPROVAL_WORKFLOW_TICKET_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`ticketKinds.${kind}`)}
            </option>
          ))}
        </select>

        <Button
          type="button"
          size="sm"
          data-testid="approval-workflow-create-btn"
          onClick={openCreateDialog}
        >
          <Plus className="mr-1.5 size-3.5" aria-hidden />
          {t("tab.newPolicy")}
        </Button>
      </div>

      {notice ? (
        <div
          role="status"
          data-testid="approval-workflow-notice"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          <span>{notice}</span>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          data-testid="approval-workflow-error"
          className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" aria-hidden />
          <span>{actionError}</span>
        </div>
      ) : null}

      <DetailPanel title={t("tab.title")} description={t("tab.description")}>
        {workflowsQuery.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : workflowsQuery.isError ? (
          <div
            role="alert"
            data-testid="approval-workflow-list-error"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            <span>
              {workflowsQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, workflowsQuery.error)
                : tErrors("unavailable")}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="approval-workflow-list-retry"
              onClick={() => void workflowsQuery.refetch()}
            >
              {t("tab.retryButton")}
            </Button>
          </div>
        ) : policies.length === 0 ? (
          <EmptyState
            title={t("tab.emptyTitle")}
            description={t("tab.emptyDescription")}
          />
        ) : (
          <ul className="divide-y divide-border">
            {policies.map((policy) => {
              const orderedStages = [...policy.stages].sort(
                (a, b) => a.stageOrder - b.stageOrder,
              );
              return (
                <li
                  key={policy.id}
                  data-testid={`approval-workflow-row-${policy.id}`}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <GitMerge
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden
                      />
                      <span className="font-semibold text-foreground">
                        {policy.name}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {t(`ticketKinds.${policy.ticketKind}`)}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="font-mono text-xs tabular-nums"
                      >
                        {t("tab.priorityBadge", { priority: policy.priority })}
                      </Badge>
                      <Badge
                        variant={policy.enabled ? "outline" : "secondary"}
                        className={
                          policy.enabled
                            ? "border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-300"
                            : "text-xs text-muted-foreground"
                        }
                      >
                        {policy.enabled
                          ? t("tab.enabledBadge")
                          : t("tab.disabledBadge")}
                      </Badge>
                      {policy.autoApprove ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-emerald-500/45 bg-emerald-500/12 text-xs text-emerald-800 dark:text-emerald-300"
                        >
                          <Sparkles className="size-3" aria-hidden />
                          {t("tab.autoApproveBadge")}
                        </Badge>
                      ) : null}
                    </div>

                    {policy.description ? (
                      <p className="text-xs text-muted-foreground">
                        {policy.description}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Badge variant="outline" className="text-[11px]">
                        {policy.environmentTier
                          ? t(`tiers.${policy.environmentTier}`)
                          : t("tab.anyEnv")}
                      </Badge>
                      {policy.ticketKind === "change_request" ? (
                        <>
                          <Badge variant="outline" className="text-[11px]">
                            {policy.minRiskLevel
                              ? t(`riskLevels.${policy.minRiskLevel}`)
                              : t("tab.anyRisk")}
                          </Badge>
                          {policy.changeType ? (
                            <Badge variant="outline" className="text-[11px]">
                              {t(`changeTypes.${policy.changeType}`)}
                            </Badge>
                          ) : null}
                          {policy.requireCriticalSql ? (
                            <Badge
                              variant="destructive"
                              className="text-[11px]"
                            >
                              {t("tab.criticalSqlBadge")}
                            </Badge>
                          ) : null}
                        </>
                      ) : null}
                      {policy.ticketKind !== "change_request" &&
                      policy.requirePii ? (
                        <Badge
                          variant="outline"
                          className="border-amber-500/45 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200"
                        >
                          {t("tab.piiBadge")}
                        </Badge>
                      ) : null}
                    </div>

                    {orderedStages.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {orderedStages.map((stage) => {
                          const resolvedTeam =
                            stage.approverTeamName ||
                            (stage.approverTeamId
                              ? teamNameById.get(stage.approverTeamId) ||
                                `#${stage.approverTeamId}`
                              : null);
                          return (
                            <span
                              key={`${policy.id}-stage-${stage.stageOrder}`}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5 text-[11px]"
                            >
                              <span className="font-mono font-semibold text-foreground">
                                {stage.stageOrder}.
                              </span>
                              <span className="font-medium text-foreground">
                                {stage.label}
                              </span>
                              <span className="text-muted-foreground">
                                ({t(`stepper.approverKinds.${stage.approverKind}`)}
                                {stage.approverKind !== "admin"
                                  ? ` · ${resolvedTeam ?? t("tab.owningTeamLabel")}`
                                  : ""}
                                )
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`approval-workflow-edit-${policy.id}`}
                      onClick={() => openEditDialog(policy)}
                    >
                      <Pencil className="mr-1 size-3.5" aria-hidden />
                      {t("tab.editButton")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`approval-workflow-delete-${policy.id}`}
                      onClick={() => setDeletingPolicy(policy)}
                    >
                      <Trash2 className="mr-1 size-3.5 text-destructive" aria-hidden />
                      {t("tab.deleteButton")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DetailPanel>

      <Dialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && saving) return;
          setDialogOpen(nextOpen);
        }}
      >
        <DialogContent
          data-testid="approval-workflow-dialog"
          className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle>
              {editingPolicy ? t("form.editTitle") : t("form.createTitle")}
            </DialogTitle>
            <DialogDescription>{t("form.description")}</DialogDescription>
          </DialogHeader>

          <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="workflow-policy-name"
                  className="text-xs font-medium text-foreground"
                >
                  {t("form.nameLabel")}
                </label>
                <Input
                  id="workflow-policy-name"
                  data-testid="approval-workflow-name-input"
                  maxLength={120}
                  value={formState.name}
                  onChange={(e) =>
                    updateForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={t("form.namePlaceholder")}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="workflow-policy-description"
                  className="text-xs font-medium text-foreground"
                >
                  {t("form.descLabel")}
                </label>
                <Textarea
                  id="workflow-policy-description"
                  data-testid="approval-workflow-description-input"
                  rows={2}
                  maxLength={500}
                  value={formState.description}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder={t("form.descPlaceholder")}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="workflow-policy-kind"
                  className="text-xs font-medium text-foreground"
                >
                  {t("form.ticketKindLabel")}
                </label>
                <select
                  id="workflow-policy-kind"
                  data-testid="approval-workflow-ticket-kind-select"
                  value={formState.ticketKind}
                  onChange={(e) => {
                    const nextKind = e.target
                      .value as ApprovalWorkflowTicketKind;
                    updateForm((prev) => ({
                      ...prev,
                      ticketKind: nextKind,
                      ...(nextKind !== "change_request"
                        ? {
                            minRiskLevel: "",
                            changeType: "",
                            requireCriticalSql: false,
                          }
                        : { requirePii: false }),
                    }));
                  }}
                  disabled={saving || Boolean(editingPolicy)}
                  className={SELECT_CLASSNAME}
                >
                  {APPROVAL_WORKFLOW_TICKET_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`ticketKinds.${kind}`)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="workflow-policy-priority"
                  className="text-xs font-medium text-foreground"
                >
                  {t("form.priorityLabel")}
                </label>
                <Input
                  id="workflow-policy-priority"
                  data-testid="approval-workflow-priority-input"
                  type="number"
                  min={1}
                  max={10000}
                  value={formState.priority}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      priority: e.target.value,
                    }))
                  }
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="workflow-policy-env-tier"
                  className="text-xs font-medium text-foreground"
                >
                  {t("form.envTierLabel")}
                </label>
                <select
                  id="workflow-policy-env-tier"
                  data-testid="approval-workflow-env-tier-select"
                  value={formState.environmentTier}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      environmentTier: e.target
                        .value as ApprovalWorkflowEnvironmentTier | "",
                    }))
                  }
                  disabled={saving}
                  className={SELECT_CLASSNAME}
                >
                  <option value="">{t("form.envTierAny")}</option>
                  {APPROVAL_WORKFLOW_ENVIRONMENT_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {t(`tiers.${tier}`)}
                    </option>
                  ))}
                </select>
              </div>

              {formState.ticketKind === "change_request" ? (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="workflow-policy-min-risk"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("form.minRiskLabel")}
                    </label>
                    <select
                      id="workflow-policy-min-risk"
                      data-testid="approval-workflow-min-risk-select"
                      value={formState.minRiskLevel}
                      onChange={(e) =>
                        updateForm((prev) => ({
                          ...prev,
                          minRiskLevel: e.target.value as ChangeRiskLevel | "",
                        }))
                      }
                      disabled={saving}
                      className={SELECT_CLASSNAME}
                    >
                      <option value="">{t("form.minRiskAny")}</option>
                      {CHANGE_RISK_LEVELS.map((risk) => (
                        <option key={risk} value={risk}>
                          {t(`riskLevels.${risk}`)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="workflow-policy-change-type"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("form.changeTypeLabel")}
                    </label>
                    <select
                      id="workflow-policy-change-type"
                      data-testid="approval-workflow-change-type-select"
                      value={formState.changeType}
                      onChange={(e) =>
                        updateForm((prev) => ({
                          ...prev,
                          changeType: e.target.value as ChangeType | "",
                        }))
                      }
                      disabled={saving}
                      className={SELECT_CLASSNAME}
                    >
                      <option value="">{t("form.changeTypeAny")}</option>
                      {CHANGE_TYPES.map((ct) => (
                        <option key={ct} value={ct}>
                          {t(`changeTypes.${ct}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : null}
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
              <label className="flex items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  data-testid="approval-workflow-enabled-toggle"
                  checked={formState.enabled}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      enabled: e.target.checked,
                    }))
                  }
                  disabled={saving}
                />
                <span>{t("form.enabledLabel")}</span>
              </label>

              {formState.ticketKind === "change_request" ? (
                <label className="flex items-center gap-2 font-medium text-foreground">
                  <input
                    type="checkbox"
                    data-testid="approval-workflow-critical-sql-toggle"
                    checked={formState.requireCriticalSql}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        requireCriticalSql: e.target.checked,
                      }))
                    }
                    disabled={saving}
                  />
                  <span>{t("form.requireCriticalSqlLabel")}</span>
                </label>
              ) : (
                <label className="flex items-center gap-2 font-medium text-foreground">
                  <input
                    type="checkbox"
                    data-testid="approval-workflow-pii-toggle"
                    checked={formState.requirePii}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        requirePii: e.target.checked,
                      }))
                    }
                    disabled={saving}
                  />
                  <span>{t("form.requirePiiLabel")}</span>
                </label>
              )}

              <div className="space-y-1.5 border-t border-border pt-2">
                <label
                  className={
                    autoApproveSafe
                      ? "flex items-center gap-2 font-medium text-foreground"
                      : "flex items-center gap-2 font-medium text-muted-foreground"
                  }
                >
                  <input
                    type="checkbox"
                    data-testid="approval-workflow-auto-approve-toggle"
                    checked={autoApproveSafe && formState.autoApprove}
                    disabled={saving || !autoApproveSafe}
                    onChange={(e) =>
                      updateForm((prev) => ({
                        ...prev,
                        autoApprove: e.target.checked,
                      }))
                    }
                  />
                  <span>{t("form.autoApproveLabel")}</span>
                </label>
                {!autoApproveSafe ? (
                  <p
                    data-testid="approval-workflow-auto-approve-guard"
                    className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300"
                  >
                    <ShieldAlert
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden
                    />
                    <span>{t("form.autoApproveDisabledReason")}</span>
                  </p>
                ) : (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {t("form.autoApproveEnabledHint")}
                  </p>
                )}
              </div>
            </div>

            {autoApproveSafe && formState.autoApprove ? (
              <div
                data-testid="approval-workflow-auto-stages-notice"
                className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/8 p-3 text-xs text-emerald-900 dark:text-emerald-200"
              >
                <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{t("form.autoApproveZeroStagesNotice")}</span>
              </div>
            ) : (
            <div
              data-testid="approval-workflow-stages-builder"
              className="space-y-3 rounded-lg border border-border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("form.stagesTitle")}
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    {t("form.stagesHint")}
                  </p>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="approval-workflow-add-stage"
                  disabled={saving || formState.stages.length >= 3}
                  onClick={() =>
                    updateForm((prev) => ({
                      ...prev,
                      stages: [
                        ...prev.stages,
                        createDefaultStage(prev.stages.length + 1),
                      ],
                    }))
                  }
                >
                  <Plus className="mr-1 size-3" aria-hidden />
                  {t("form.addStage")}
                </Button>
              </div>

              {teamsQuery.isError ? (
                <div
                  role="alert"
                  data-testid="approval-workflow-teams-error"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
                >
                  <span>{t("form.teamsLoadError")}</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="approval-workflow-teams-retry"
                    onClick={() => void teamsQuery.refetch()}
                  >
                    {t("tab.retryButton")}
                  </Button>
                </div>
              ) : null}

              <div className="space-y-3">
                {formState.stages.map((stage, idx) => (
                  <div
                    key={`stage-editor-${idx}`}
                    data-testid={`approval-workflow-stage-editor-${idx}`}
                    className="space-y-2.5 rounded-md border border-border bg-muted/15 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {t("form.stageOrderTitle", { order: idx + 1 })}
                      </span>
                      {formState.stages.length > 1 ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-testid={`approval-workflow-remove-stage-${idx}`}
                          disabled={saving}
                          onClick={() =>
                            updateForm((prev) => ({
                              ...prev,
                              stages: prev.stages.filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          <Trash2 className="mr-1 size-3" aria-hidden />
                          {t("form.removeStage")}
                        </Button>
                      ) : null}
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor={`workflow-stage-label-${idx}`}
                          className="text-[11px] font-medium text-foreground"
                        >
                          {t("form.stageLabelField")}
                        </label>
                        <Input
                          id={`workflow-stage-label-${idx}`}
                          data-testid={`approval-workflow-stage-label-${idx}`}
                          maxLength={120}
                          value={stage.label}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              stages: prev.stages.map((s, i) =>
                                i === idx
                                  ? { ...s, label: e.target.value }
                                  : s,
                              ),
                            }))
                          }
                          placeholder={t("form.stageLabelPlaceholder")}
                          disabled={saving}
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`workflow-stage-kind-${idx}`}
                          className="text-[11px] font-medium text-foreground"
                        >
                          {t("form.approverKindField")}
                        </label>
                        <select
                          id={`workflow-stage-kind-${idx}`}
                          data-testid={`approval-workflow-stage-kind-${idx}`}
                          value={stage.approverKind}
                          onChange={(e) => {
                            const nextKind = e.target
                              .value as ApprovalWorkflowApproverKind;
                            updateForm((prev) => ({
                              ...prev,
                              stages: prev.stages.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      approverKind: nextKind,
                                      ...(nextKind === "admin"
                                        ? {
                                            approverTeamId: "",
                                            allowAdminFallback: true,
                                          }
                                        : {}),
                                    }
                                  : s,
                              ),
                            }));
                          }}
                          disabled={saving}
                          className={SELECT_CLASSNAME}
                        >
                          {APPROVAL_WORKFLOW_APPROVER_KINDS.map((ak) => (
                            <option key={ak} value={ak}>
                              {t(`stepper.approverKinds.${ak}`)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {stage.approverKind !== "admin" ? (
                        <div className="space-y-1 sm:col-span-2">
                          <label
                            htmlFor={`workflow-stage-team-${idx}`}
                            className="text-[11px] font-medium text-foreground"
                          >
                            {t("form.approverTeamField")}
                          </label>
                          <select
                            id={`workflow-stage-team-${idx}`}
                            data-testid={`approval-workflow-stage-team-${idx}`}
                            value={stage.approverTeamId}
                            onChange={(e) =>
                              updateForm((prev) => ({
                                ...prev,
                                stages: prev.stages.map((s, i) =>
                                  i === idx
                                    ? { ...s, approverTeamId: e.target.value }
                                    : s,
                                ),
                              }))
                            }
                            disabled={saving}
                            className={SELECT_CLASSNAME}
                          >
                            <option value="">
                              {stage.approverKind === "team_member"
                                ? t("form.teamSelectRequired")
                                : t("form.teamOwningDefault")}
                            </option>
                            {teams.map((team) => (
                              <option key={team.id} value={String(team.id)}>
                                {team.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      {stage.approverKind !== "admin" ? (
                        <label className="flex items-center gap-1.5 text-[11px] text-foreground">
                          <input
                            type="checkbox"
                            data-testid={`approval-workflow-stage-fallback-${idx}`}
                            checked={stage.allowAdminFallback}
                            onChange={(e) =>
                              updateForm((prev) => ({
                                ...prev,
                                stages: prev.stages.map((s, i) =>
                                  i === idx
                                    ? {
                                        ...s,
                                        allowAdminFallback: e.target.checked,
                                      }
                                    : s,
                                ),
                              }))
                            }
                            disabled={saving}
                          />
                          <span>{t("form.allowAdminFallbackField")}</span>
                        </label>
                      ) : null}

                      <label className="flex items-center gap-1.5 text-[11px] text-foreground">
                        <input
                          type="checkbox"
                          data-testid={`approval-workflow-stage-distinct-${idx}`}
                          checked={stage.requireDistinctApprover}
                          onChange={(e) =>
                            updateForm((prev) => ({
                              ...prev,
                              stages: prev.stages.map((s, i) =>
                                i === idx
                                  ? {
                                      ...s,
                                      requireDistinctApprover: e.target.checked,
                                    }
                                  : s,
                              ),
                            }))
                          }
                          disabled={saving}
                        />
                        <span>{t("form.requireDistinctApproverField")}</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            )}

            {formError ? (
              <div
                role="alert"
                data-testid="approval-workflow-form-error"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{formError}</span>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                {t("form.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="approval-workflow-submit"
                disabled={saving}
              >
                {saving ? (
                  <>
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                    {t("form.saving")}
                  </>
                ) : editingPolicy ? (
                  t("form.submitUpdate")
                ) : (
                  t("form.submitCreate")
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingPolicy !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeletingPolicy(null);
        }}
      >
        <AlertDialogContent data-testid="approval-workflow-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("tab.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingPolicy
                ? t("tab.deleteConfirmDescription", {
                    name: deletingPolicy.name,
                  })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("tab.cancelButton")}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="approval-workflow-delete-confirm"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("tab.deleteButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default ApprovalWorkflowsTab;
