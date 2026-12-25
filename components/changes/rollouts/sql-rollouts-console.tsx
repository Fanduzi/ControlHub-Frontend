"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ExternalLink,
  GitBranch,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import {
  ChangeRiskBadge,
  ChangeTypeBadge,
} from "@/components/changes/change-badges";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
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
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listAllResources } from "@/services/resources";
import {
  listDBExecutionCredentials,
  listScopedDBExecutionCredentials,
} from "@/services/sql-execution";
import { listPublicTeams } from "@/services/teams";
import {
  createSQLRollout,
  createSQLRolloutPipeline,
  deleteSQLRolloutPipeline,
  listSQLRolloutPipelines,
  listSQLRollouts,
} from "@/services/v110-gitops-rollouts";
import type { ChangeRiskLevel } from "@/types/change";
import type { Resource } from "@/types/resource";
import {
  getRolloutCompatibleModesForEngine,
  isRolloutCompatibleMode,
  isSupportedDBExecEngine,
  SQL_ROLLOUT_COMPATIBLE_MODES,
  type DBExecCredential,
  type ScopedDBExecCredential,
  type SQLExecMode,
} from "@/types/sql-execution";
import type { TeamSummary } from "@/types/team";
import type {
  SQLRolloutPipeline,
  SQLRolloutPipelineStage,
  SQLRolloutRun,
  SQLRolloutRunStatus,
  SQLRolloutStageMode,
} from "@/types/v110-gitops-rollouts";

const EXECUTION_MODES: readonly SQLExecMode[] = SQL_ROLLOUT_COMPATIBLE_MODES;

type DraftTarget = {
  targetResourceId: string;
  databaseName: string;
  schemaName: string;
  execCredentialId: string;
  executionMode: SQLExecMode;
};

type DraftStage = {
  name: string;
  stageMode: SQLRolloutStageMode;
  targets: DraftTarget[];
};

function makeEmptyTarget(): DraftTarget {
  return {
    targetResourceId: "",
    databaseName: "",
    schemaName: "",
    execCredentialId: "",
    executionMode: "mysql_inplace",
  };
}

function makeEmptyStage(ordinal: number): DraftStage {
  return {
    name: ordinal === 1 ? "staging" : `stage-${ordinal}`,
    stageMode: "sequential",
    targets: [makeEmptyTarget()],
  };
}

function runStatusVariant(
  status: SQLRolloutRunStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "completed":
      return "secondary";
    case "failed":
      return "destructive";
    case "in_progress":
      return "default";
    default:
      return "outline";
  }
}

export function SqlRolloutsConsole() {
  const t = useTranslations("sqlRollouts");
  const tChanges = useTranslations("changes");
  const tSqlModes = useTranslations("sqlExecution.modes");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();
  const invalidatePendingApprovals = useInvalidatePendingApprovals();
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";
  const isAdmin = role === "admin";

  const [activeTab, setActiveTab] = useState<"runs" | "pipelines">("runs");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [runs, setRuns] = useState<SQLRolloutRun[]>([]);
  const [pipelines, setPipelines] = useState<SQLRolloutPipeline[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [dbResources, setDbResources] = useState<Resource[]>([]);
  const [execCredentials, setExecCredentials] = useState<
    Array<DBExecCredential | ScopedDBExecCredential>
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Rollout Run dialog
  const [createRunOpen, setCreateRunOpen] = useState(false);
  const [runPipelineId, setRunPipelineId] = useState<string>("");
  const [runTitle, setRunTitle] = useState("");
  const [runDescription, setRunDescription] = useState("");
  const [runChangeType, setRunChangeType] = useState<
    "database_ddl" | "database_dml"
  >("database_ddl");
  const [runRiskLevel, setRunRiskLevel] = useState<ChangeRiskLevel>("medium");
  const [runRollbackPlan, setRunRollbackPlan] = useState("");
  const [runSql, setRunSql] = useState("");
  const [creatingRun, setCreatingRun] = useState(false);
  const [runFormError, setRunFormError] = useState<string | null>(null);

  // Create Pipeline dialog
  const [createPipelineOpen, setCreatePipelineOpen] = useState(false);
  const [pipelineName, setPipelineName] = useState("");
  const [pipelineDesc, setPipelineDesc] = useState("");
  const [pipelineTeamId, setPipelineTeamId] = useState("");
  const [draftStages, setDraftStages] = useState<DraftStage[]>([
    makeEmptyStage(1),
  ]);
  const [creatingPipeline, setCreatingPipeline] = useState(false);
  const [pipelineFormError, setPipelineFormError] = useState<string | null>(
    null,
  );
  const [deletingPipelineId, setDeletingPipelineId] = useState<number | null>(
    null,
  );

  const loadAttemptRef = useRef(0);

  const fetchAll = useCallback(
    async (statusOverride?: string) => {
      const attempt = ++loadAttemptRef.current;
      setLoading(true);
      setError(null);
      const effectiveStatus = statusOverride ?? statusFilter;
      try {
        const [runsRes, pipelinesRes, teamsRes, resourcesRes, credsRes] =
          await Promise.all([
            listSQLRollouts({
              ...(effectiveStatus
                ? { status: effectiveStatus as SQLRolloutRunStatus }
                : {}),
              limit: 50,
            }),
            listSQLRolloutPipelines(),
            listPublicTeams().catch(() => ({
              items: [] as TeamSummary[],
            })),
            listAllResources({
              resourceType: "database_instance",
              pageSize: 100,
            }).catch(() => [] as Resource[]),
            isAdmin
              ? listDBExecutionCredentials().catch(() => ({
                  items: [] as Array<DBExecCredential | ScopedDBExecCredential>,
                }))
              : canMutate
                ? listScopedDBExecutionCredentials().catch(() => ({
                    items: [] as Array<DBExecCredential | ScopedDBExecCredential>,
                  }))
                : Promise.resolve({
                    items: [] as Array<DBExecCredential | ScopedDBExecCredential>,
                  }),
          ]);
        if (attempt !== loadAttemptRef.current) return;
        setRuns(runsRes.items);
        setPipelines(pipelinesRes.items);
        setTeams(teamsRes.items);
        setDbResources(resourcesRes);
        setExecCredentials(credsRes.items);
      } catch (err: unknown) {
        if (attempt !== loadAttemptRef.current) return;
        setError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unavailable"),
        );
      } finally {
        if (attempt === loadAttemptRef.current) {
          setLoading(false);
        }
      }
    },
    [canMutate, isAdmin, statusFilter, tErrors],
  );

  const resourceNameMap = useMemo(() => {
    const map = new Map<number, Resource>();
    for (const r of dbResources) map.set(r.id, r);
    return map;
  }, [dbResources]);

  const localizeMode = (mode: string) =>
    tSqlModes.has(mode) ? tSqlModes(mode) : mode;

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  function openCreateRunDialog() {
    setRunFormError(null);
    setRunPipelineId(pipelines[0] ? String(pipelines[0].id) : "");
    setRunTitle("");
    setRunDescription("");
    setRunChangeType("database_ddl");
    setRunRiskLevel("medium");
    setRunRollbackPlan("");
    setRunSql("");
    setCreateRunOpen(true);
  }

  async function handleCreateRun() {
    if (
      !runPipelineId ||
      !runTitle.trim() ||
      !runSql.trim() ||
      creatingRun
    ) {
      return;
    }
    setCreatingRun(true);
    setRunFormError(null);
    try {
      const created = await createSQLRollout({
        pipelineId: Number(runPipelineId),
        title: runTitle.trim(),
        ...(runDescription.trim()
          ? { description: runDescription.trim() }
          : {}),
        changeType: runChangeType,
        riskLevel: runRiskLevel,
        ...(runRollbackPlan.trim()
          ? { rollbackPlan: runRollbackPlan.trim() }
          : {}),
        sql: runSql.trim(),
      });
      setCreateRunOpen(false);
      setFeedback(created.runKey);
      invalidatePendingApprovals();
      void fetchAll();
    } catch (err: unknown) {
      setRunFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setCreatingRun(false);
    }
  }

  function openCreatePipelineDialog() {
    setPipelineFormError(null);
    setPipelineName("");
    setPipelineDesc("");
    setPipelineTeamId(teams[0] ? String(teams[0].id) : "");
    setDraftStages([makeEmptyStage(1)]);
    setCreatePipelineOpen(true);
  }

  async function handleCreatePipeline() {
    if (creatingPipeline) return;
    if (!pipelineName.trim()) {
      setPipelineFormError(t("validation.pipelineNameRequired"));
      return;
    }
    if (!pipelineTeamId) {
      setPipelineFormError(t("validation.pipelineTeamRequired"));
      return;
    }
    const stagesPayload: SQLRolloutPipelineStage[] = [];
    for (let i = 0; i < draftStages.length; i += 1) {
      const st = draftStages[i];
      if (!st.name.trim()) {
        setPipelineFormError(t("validation.stageNameRequired", { index: i + 1 }));
        return;
      }
      if (st.targets.length === 0) {
        setPipelineFormError(t("validation.stageTargetsRequired", { index: i + 1 }));
        return;
      }
      const targets = st.targets.map((tg, idx) => ({
        targetOrdinal: idx + 1,
        targetResourceId: Number(tg.targetResourceId),
        databaseName: tg.databaseName.trim(),
        ...(tg.schemaName.trim() ? { schemaName: tg.schemaName.trim() } : {}),
        execCredentialId: Number(tg.execCredentialId),
        executionMode: tg.executionMode,
      }));
      if (
        targets.some(
          (tg) =>
            !Number.isInteger(tg.targetResourceId) ||
            tg.targetResourceId < 1 ||
            !tg.databaseName ||
            !Number.isInteger(tg.execCredentialId) ||
            tg.execCredentialId < 1 ||
            !isRolloutCompatibleMode(tg.executionMode),
        )
      ) {
        setPipelineFormError(t("validation.targetFieldsRequired", { index: i + 1 }));
        return;
      }
      stagesPayload.push({
        stageOrdinal: i + 1,
        name: st.name.trim(),
        stageMode: st.stageMode,
        targets,
      });
    }
    setCreatingPipeline(true);
    setPipelineFormError(null);
    try {
      await createSQLRolloutPipeline({
        name: pipelineName.trim(),
        ...(pipelineDesc.trim() ? { description: pipelineDesc.trim() } : {}),
        owningTeamId: Number(pipelineTeamId),
        enabled: true,
        stages: stagesPayload,
      });
      setCreatePipelineOpen(false);
      void fetchAll();
    } catch (err: unknown) {
      setPipelineFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setCreatingPipeline(false);
    }
  }

  async function handleDeletePipeline(pipeline: SQLRolloutPipeline) {
    if (deletingPipelineId !== null || !window.confirm(t("deletePipelineConfirm"))) {
      return;
    }
    setDeletingPipelineId(pipeline.id);
    setError(null);
    try {
      await deleteSQLRolloutPipeline(pipeline.id);
      void fetchAll();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setDeletingPipelineId(null);
    }
  }

  function statusLabel(status: SQLRolloutRunStatus): string {
    switch (status) {
      case "draft":
        return t("statusDraft");
      case "in_progress":
        return t("statusInProgress");
      case "paused":
        return t("statusPaused");
      case "completed":
        return t("statusCompleted");
      case "failed":
        return t("statusFailed");
      case "cancelled":
        return t("statusCancelled");
    }
  }

  return (
    <div className="space-y-6" data-testid="sql-rollouts-console">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/changes"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("backToChanges")}
          </Link>
          <Link
            href="/settings/gitops-sql"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            <GitBranch className="size-3.5" aria-hidden />
            {t("openGitops")}
          </Link>
        </div>
      </div>

      {!canMutate && role !== null ? (
        <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          {t("viewerReadOnly")}
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {feedback}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
          <button
            type="button"
            data-testid="rollouts-tab-runs"
            onClick={() => setActiveTab("runs")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              activeTab === "runs"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("tabRuns")} ({runs.length})
          </button>
          <button
            type="button"
            data-testid="rollouts-tab-pipelines"
            onClick={() => setActiveTab("pipelines")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              activeTab === "pipelines"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("tabPipelines")} ({pipelines.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "runs" ? (
            <select
              data-testid="rollouts-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
            >
              <option value="">{t("statusAll")}</option>
              <option value="draft">{t("statusDraft")}</option>
              <option value="in_progress">{t("statusInProgress")}</option>
              <option value="paused">{t("statusPaused")}</option>
              <option value="completed">{t("statusCompleted")}</option>
              <option value="failed">{t("statusFailed")}</option>
              <option value="cancelled">{t("statusCancelled")}</option>
            </select>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchAll()}
          >
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
            {t("refresh")}
          </Button>
          {canMutate && activeTab === "runs" ? (
            <span
              className="inline-flex"
              title={
                pipelines.length === 0 ? t("newRunNoPipelineHint") : undefined
              }
            >
              <Button
                type="button"
                size="sm"
                data-testid="rollouts-new-run-button"
                disabled={pipelines.length === 0}
                onClick={openCreateRunDialog}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("newRun")}
              </Button>
            </span>
          ) : null}
          {canMutate && activeTab === "pipelines" ? (
            <Button
              type="button"
              size="sm"
              data-testid="rollouts-new-pipeline-button"
              onClick={openCreatePipelineDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("newPipeline")}
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-hidden
          />
        </div>
      ) : activeTab === "runs" ? (
        runs.length === 0 ? (
          <EmptyState
            title={t("noRuns")}
            description={
              pipelines.length === 0
                ? t("newRunNoPipelineHint")
                : t("description")
            }
          />
        ) : (
          <div className="space-y-3" data-testid="rollouts-runs-list">
            {runs.map((run) => (
              <div
                key={run.id}
                data-testid={`rollout-run-card-${run.id}`}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">
                      {run.runKey}
                    </span>
                    <Badge variant={runStatusVariant(run.status)}>
                      {statusLabel(run.status)}
                    </Badge>
                    <Badge variant="outline">
                      {run.sourceKind === "gitops_pr"
                        ? t("sourceGitops")
                        : t("sourceManual")}
                    </Badge>
                    <ChangeTypeBadge changeType={run.changeType} />
                    {run.riskLevel === "low" ||
                    run.riskLevel === "medium" ||
                    run.riskLevel === "high" ||
                    run.riskLevel === "critical" ? (
                      <ChangeRiskBadge riskLevel={run.riskLevel} />
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {t("currentStageLabel", {
                        current: run.currentStageOrdinal,
                        total: run.stageCount,
                      })}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-foreground truncate">
                    {run.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {run.pipelineName ? <span>{run.pipelineName}</span> : null}
                    {run.createdByDisplayName ? (
                      <span>
                        {t("requesterLabel")}: {run.createdByDisplayName}
                      </span>
                    ) : null}
                  </div>
                  {run.gitRepo ? (
                    <p className="font-mono text-xs text-muted-foreground">
                      {run.gitRepo}@{run.gitCommitSha?.slice(0, 10)} ·{" "}
                      {run.gitFilePath}
                    </p>
                  ) : null}
                </div>
                <Link
                  href={`/changes/rollouts/${run.id}`}
                  data-testid={`rollout-run-open-${run.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
                >
                  {t("openRun")}
                  <ExternalLink className="size-3.5" aria-hidden />
                </Link>
              </div>
            ))}
          </div>
        )
      ) : pipelines.length === 0 ? (
        <EmptyState
          title={t("noPipelines")}
          description={t("description")}
          action={
            canMutate ? (
              <Button
                type="button"
                size="sm"
                onClick={openCreatePipelineDialog}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("newPipelineButton")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3" data-testid="rollouts-pipelines-list">
          {pipelines.map((pipeline) => (
            <div
              key={pipeline.id}
              data-testid={`rollout-pipeline-card-${pipeline.id}`}
              className="rounded-xl border border-border bg-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Layers className="size-4 text-primary" aria-hidden />
                    <span className="text-sm font-semibold text-foreground">
                      {pipeline.name}
                    </span>
                    <Badge variant="secondary">
                      {t("stageCountLabel", { count: pipeline.stages.length })}
                    </Badge>
                  </div>
                  {pipeline.description ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pipeline.description}
                    </p>
                  ) : null}
                </div>
                {canMutate ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={deletingPipelineId === pipeline.id}
                    onClick={() => void handleDeletePipeline(pipeline)}
                  >
                    <Trash2 className="mr-1 size-3.5" aria-hidden />
                    {t("deletePipeline")}
                  </Button>
                ) : null}
              </div>
              <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                {pipeline.stages.map((stage, idx) => (
                  <div
                    key={stage.id ?? idx}
                    className="rounded-lg border border-border bg-background p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        #{stage.stageOrdinal ?? idx + 1} {stage.name}
                      </span>
                      <Badge variant="outline">
                        {stage.stageMode === "canary_then_rest"
                          ? t("modeCanary")
                          : t("modeSequential")}
                      </Badge>
                    </div>
                    <ul className="space-y-1 text-[11px] text-muted-foreground">
                      {stage.targets.map((tg, tIdx) => {
                        const res = resourceNameMap.get(tg.targetResourceId);
                        const displayName =
                          tg.targetDisplayName ||
                          res?.displayName ||
                          res?.name ||
                          `#${tg.targetResourceId}`;
                        return (
                          <li key={tg.id ?? tIdx}>
                            <span className="font-medium text-foreground">
                              {displayName}
                            </span>{" "}
                            · <span className="font-mono">{tg.databaseName}</span>{" "}
                            ({localizeMode(tg.executionMode)})
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Rollout Run Dialog */}
      <Dialog
        open={createRunOpen}
        onOpenChange={(open) => {
          if (!open && !creatingRun) setCreateRunOpen(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("createRunTitle")}</DialogTitle>
            <DialogDescription>{t("createRunDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {runFormError ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {runFormError}
              </div>
            ) : null}
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("pipelineSelectLabel")}</span>
              <select
                data-testid="rollout-create-pipeline"
                value={runPipelineId}
                onChange={(e) => setRunPipelineId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.stages.length} stages)
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("runTitleLabel")}</span>
              <Input
                data-testid="rollout-create-title"
                value={runTitle}
                onChange={(e) => setRunTitle(e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("changeTypeLabel")}</span>
                <select
                  value={runChangeType}
                  onChange={(e) =>
                    setRunChangeType(
                      e.target.value as "database_ddl" | "database_dml",
                    )
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="database_ddl">
                    {tChanges("types.database_ddl")}
                  </option>
                  <option value="database_dml">
                    {tChanges("types.database_dml")}
                  </option>
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("riskLevelLabel")}</span>
                <select
                  value={runRiskLevel}
                  onChange={(e) =>
                    setRunRiskLevel(e.target.value as ChangeRiskLevel)
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="low">{tChanges("riskLevels.low")}</option>
                  <option value="medium">{tChanges("riskLevels.medium")}</option>
                  <option value="high">{tChanges("riskLevels.high")}</option>
                  <option value="critical">
                    {tChanges("riskLevels.critical")}
                  </option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("sqlLabel")}</span>
              <Textarea
                rows={4}
                data-testid="rollout-create-sql"
                value={runSql}
                onChange={(e) => setRunSql(e.target.value)}
                placeholder={t("sqlPlaceholder")}
                className="font-mono text-xs"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("rollbackPlanLabel")}</span>
              <Input
                value={runRollbackPlan}
                onChange={(e) => setRunRollbackPlan(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={creatingRun}
              onClick={() => setCreateRunOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="rollout-create-submit"
              disabled={
                creatingRun ||
                !runPipelineId ||
                !runTitle.trim() ||
                !runSql.trim()
              }
              onClick={() => void handleCreateRun()}
            >
              {creatingRun ? t("creatingRun") : t("createRunSubmit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Pipeline Template Dialog */}
      <Dialog
        open={createPipelineOpen}
        onOpenChange={(open) => {
          if (!open && !creatingPipeline) setCreatePipelineOpen(false);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("createPipelineTitle")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {pipelineFormError ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {pipelineFormError}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("pipelineNameLabel")}</span>
                <Input
                  data-testid="pipeline-create-name"
                  value={pipelineName}
                  onChange={(e) => setPipelineName(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("pipelineTeamLabel")}</span>
                <select
                  data-testid="pipeline-create-team"
                  value={pipelineTeamId}
                  onChange={(e) => setPipelineTeamId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">—</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("pipelineDescLabel")}</span>
              <Input
                value={pipelineDesc}
                onChange={(e) => setPipelineDesc(e.target.value)}
              />
            </label>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">
                  {t("stagesHeading")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setDraftStages((prev) => [
                      ...prev,
                      makeEmptyStage(prev.length + 1),
                    ])
                  }
                >
                  <Plus className="mr-1 size-3.5" aria-hidden />
                  {t("addStage")}
                </Button>
              </div>
              {draftStages.map((stage, sIdx) => (
                <div
                  key={sIdx}
                  className="rounded-lg border border-border bg-muted/20 p-3 space-y-3"
                >
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div className="grid flex-1 gap-2 sm:grid-cols-2">
                      <label className="block space-y-1 text-xs font-medium">
                        <span>{t("stageNameLabel")}</span>
                        <Input
                          value={stage.name}
                          onChange={(e) =>
                            setDraftStages((prev) =>
                              prev.map((s, i) =>
                                i === sIdx ? { ...s, name: e.target.value } : s,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="block space-y-1 text-xs font-medium">
                        <span>{t("stageModeLabel")}</span>
                        <select
                          value={stage.stageMode}
                          onChange={(e) =>
                            setDraftStages((prev) =>
                              prev.map((s, i) =>
                                i === sIdx
                                  ? {
                                      ...s,
                                      stageMode: e.target
                                        .value as SQLRolloutStageMode,
                                    }
                                  : s,
                              ),
                            )
                          }
                          className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                        >
                          <option value="sequential">
                            {t("modeSequential")}
                          </option>
                          <option value="canary_then_rest">
                            {t("modeCanary")}
                          </option>
                        </select>
                      </label>
                    </div>
                    {draftStages.length > 1 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDraftStages((prev) =>
                            prev.filter((_, i) => i !== sIdx),
                          )
                        }
                      >
                        {t("removeStage")}
                      </Button>
                    ) : null}
                  </div>

                  {stage.targets.map((tg, tIdx) => {
                    const selectedResNum = Number(tg.targetResourceId);
                    const hasRolloutModes = (
                      c: DBExecCredential | ScopedDBExecCredential,
                    ) =>
                      c.allowedModes.length === 0 ||
                      c.allowedModes.some(isRolloutCompatibleMode);
                    const filteredCreds =
                      Number.isInteger(selectedResNum) && selectedResNum > 0
                        ? execCredentials.filter(
                            (c) =>
                              c.enabled &&
                              c.resourceId === selectedResNum &&
                              hasRolloutModes(c),
                          )
                        : execCredentials.filter(
                            (c) => c.enabled && hasRolloutModes(c),
                          );
                    const selectedCred = filteredCreds.find(
                      (c) => String(c.id) === tg.execCredentialId,
                    );
                    const selectedRes = Number.isInteger(selectedResNum)
                      ? resourceNameMap.get(selectedResNum)
                      : undefined;
                    const resEngine = (selectedRes?.resourceSubtype ?? "")
                      .trim()
                      .toLowerCase();
                    const credRolloutModes = selectedCred?.allowedModes?.filter(
                      isRolloutCompatibleMode,
                    );
                    const allowedModes: readonly SQLExecMode[] =
                      credRolloutModes?.length
                        ? credRolloutModes
                        : isSupportedDBExecEngine(resEngine)
                          ? getRolloutCompatibleModesForEngine(resEngine)
                          : EXECUTION_MODES;

                    return (
                      <div
                        key={tIdx}
                        className="relative grid gap-2 rounded-md border border-border bg-background p-2.5 sm:grid-cols-5"
                      >
                        <label className="block space-y-1 text-[11px] font-medium">
                          <span>{t("targetResourceLabel")}</span>
                          {dbResources.length > 0 ? (
                            <select
                              value={tg.targetResourceId}
                              onChange={(e) => {
                                const nextResId = e.target.value;
                                const nextResNum = Number(nextResId);
                                const matchingCreds = execCredentials.filter(
                                  (c) =>
                                    c.enabled &&
                                    c.resourceId === nextResNum &&
                                    hasRolloutModes(c),
                                );
                                const nextCred = matchingCreds[0];
                                const nextCredModes = (
                                  nextCred?.allowedModes ?? []
                                ).filter(isRolloutCompatibleMode);
                                const nextRes = Number.isInteger(nextResNum)
                                  ? resourceNameMap.get(nextResNum)
                                  : undefined;
                                const nextResEngine = (
                                  nextRes?.resourceSubtype ?? ""
                                )
                                  .trim()
                                  .toLowerCase();
                                const nextMode =
                                  nextCredModes[0] ??
                                  (isSupportedDBExecEngine(nextResEngine)
                                    ? getRolloutCompatibleModesForEngine(
                                        nextResEngine,
                                      )[0]
                                    : undefined) ??
                                  (isRolloutCompatibleMode(tg.executionMode)
                                    ? tg.executionMode
                                    : EXECUTION_MODES[0]!);
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.map((tItem, ti) =>
                                            ti === tIdx
                                              ? {
                                                  ...tItem,
                                                  targetResourceId: nextResId,
                                                  execCredentialId: nextCred
                                                    ? String(nextCred.id)
                                                    : "",
                                                  executionMode: nextMode,
                                                }
                                              : tItem,
                                          ),
                                        }
                                      : s,
                                  ),
                                );
                              }}
                              className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs"
                            >
                              <option value="">—</option>
                              {dbResources.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.displayName || r.name} (#{r.id})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <Input
                              value={tg.targetResourceId}
                              onChange={(e) =>
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.map((tItem, ti) =>
                                            ti === tIdx
                                              ? {
                                                  ...tItem,
                                                  targetResourceId:
                                                    e.target.value,
                                                }
                                              : tItem,
                                          ),
                                        }
                                      : s,
                                  ),
                                )
                              }
                              placeholder="ID"
                            />
                          )}
                        </label>
                        <label className="block space-y-1 text-[11px] font-medium">
                          <span>{t("targetDbLabel")}</span>
                          <Input
                            value={tg.databaseName}
                            onChange={(e) =>
                              setDraftStages((prev) =>
                                prev.map((s, i) =>
                                  i === sIdx
                                    ? {
                                        ...s,
                                        targets: s.targets.map((tItem, ti) =>
                                          ti === tIdx
                                            ? {
                                                ...tItem,
                                                databaseName: e.target.value,
                                              }
                                            : tItem,
                                        ),
                                      }
                                    : s,
                                ),
                              )
                            }
                            placeholder="app_db"
                          />
                        </label>
                        <label className="block space-y-1 text-[11px] font-medium">
                          <span>{t("targetSchemaLabel")}</span>
                          <Input
                            value={tg.schemaName}
                            onChange={(e) =>
                              setDraftStages((prev) =>
                                prev.map((s, i) =>
                                  i === sIdx
                                    ? {
                                        ...s,
                                        targets: s.targets.map((tItem, ti) =>
                                          ti === tIdx
                                            ? {
                                                ...tItem,
                                                schemaName: e.target.value,
                                              }
                                            : tItem,
                                        ),
                                      }
                                    : s,
                                ),
                              )
                            }
                            placeholder="public"
                          />
                        </label>
                        <label className="block space-y-1 text-[11px] font-medium">
                          <span>{t("targetCredLabel")}</span>
                          {filteredCreds.length > 0 ? (
                            <select
                              value={tg.execCredentialId}
                              onChange={(e) => {
                                const nextCredId = e.target.value;
                                const picked = filteredCreds.find(
                                  (c) => String(c.id) === nextCredId,
                                );
                                const pickedModes = (
                                  picked?.allowedModes ?? []
                                ).filter(isRolloutCompatibleMode);
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.map((tItem, ti) =>
                                            ti === tIdx
                                              ? {
                                                  ...tItem,
                                                  execCredentialId: nextCredId,
                                                  executionMode:
                                                    pickedModes.length > 0 &&
                                                    !pickedModes.includes(
                                                      tItem.executionMode,
                                                    )
                                                      ? pickedModes[0]!
                                                      : isRolloutCompatibleMode(
                                                            tItem.executionMode,
                                                          )
                                                        ? tItem.executionMode
                                                        : (pickedModes[0] ??
                                                          EXECUTION_MODES[0]!),
                                                }
                                              : tItem,
                                          ),
                                        }
                                      : s,
                                  ),
                                );
                              }}
                              className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs"
                            >
                              <option value="">—</option>
                              {filteredCreds.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} (#{c.id})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <Input
                              value={tg.execCredentialId}
                              onChange={(e) =>
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.map((tItem, ti) =>
                                            ti === tIdx
                                              ? {
                                                  ...tItem,
                                                  execCredentialId:
                                                    e.target.value,
                                                }
                                              : tItem,
                                          ),
                                        }
                                      : s,
                                  ),
                                )
                              }
                              placeholder="Cred ID"
                            />
                          )}
                        </label>
                        <div className="flex items-end gap-1">
                          <label className="block min-w-0 flex-1 space-y-1 text-[11px] font-medium">
                            <span>{t("targetModeLabel")}</span>
                            <select
                              value={
                                allowedModes.includes(tg.executionMode)
                                  ? tg.executionMode
                                  : allowedModes[0]!
                              }
                              onChange={(e) =>
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.map((tItem, ti) =>
                                            ti === tIdx
                                              ? {
                                                  ...tItem,
                                                  executionMode: e.target
                                                    .value as SQLExecMode,
                                                }
                                              : tItem,
                                          ),
                                        }
                                      : s,
                                  ),
                                )
                              }
                              className="w-full rounded border border-input bg-background px-2 py-1.5 text-xs"
                            >
                              {allowedModes.map((m) => (
                                <option key={m} value={m}>
                                  {localizeMode(m)}
                                </option>
                              ))}
                            </select>
                          </label>
                          {stage.targets.length > 1 ? (
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              data-testid={`pipeline-remove-target-${sIdx}-${tIdx}`}
                              aria-label={t("removeTarget")}
                              title={t("removeTarget")}
                              className="shrink-0 text-muted-foreground hover:text-destructive"
                              onClick={() =>
                                setDraftStages((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          targets: s.targets.filter(
                                            (_, ti) => ti !== tIdx,
                                          ),
                                        }
                                      : s,
                                  ),
                                )
                              }
                            >
                              <X className="size-3.5" aria-hidden />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDraftStages((prev) =>
                        prev.map((s, i) =>
                          i === sIdx
                            ? { ...s, targets: [...s.targets, makeEmptyTarget()] }
                            : s,
                        ),
                      )
                    }
                  >
                    <Plus className="mr-1 size-3" aria-hidden />
                    {t("addTarget")}
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={creatingPipeline}
              onClick={() => setCreatePipelineOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="pipeline-create-submit"
              disabled={
                creatingPipeline || !pipelineName.trim() || !pipelineTeamId
              }
              onClick={() => void handleCreatePipeline()}
            >
              {creatingPipeline
                ? t("creatingPipeline")
                : t("createPipelineSubmit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
