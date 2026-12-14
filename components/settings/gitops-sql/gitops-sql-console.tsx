"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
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
import { useAdminRole } from "@/lib/auth-role";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listPublicTeams } from "@/services/teams";
import {
  adoptGitOpsSQLRevision,
  createGitOpsSQLIntegration,
  deleteGitOpsSQLIntegration,
  getGitOpsSQLRevision,
  listGitOpsSQLIntegrations,
  listGitOpsSQLRevisions,
  listSQLRolloutPipelines,
  rejectGitOpsSQLRevision,
  rotateGitOpsSQLIntegrationSecret,
  updateGitOpsSQLIntegration,
} from "@/services/v110-gitops-rollouts";
import type { ChangeRiskLevel } from "@/types/change";
import type { TeamSummary } from "@/types/team";
import type {
  GitOpsSQLIntegration,
  GitOpsSQLProvider,
  GitOpsSQLRevision,
  GitOpsSQLRevisionStatus,
  SQLRolloutPipeline,
} from "@/types/v110-gitops-rollouts";

type OneTimeSecretModalState = {
  webhookPath: string;
  webhookSecret: string;
} | null;

export function GitOpsSqlConsole() {
  const t = useTranslations("gitopsSql");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";

  const [activeTab, setActiveTab] = useState<"revisions" | "integrations">(
    "revisions",
  );
  const [statusFilter, setStatusFilter] = useState<string>("pending_adoption");
  const [revisions, setRevisions] = useState<GitOpsSQLRevision[]>([]);
  const [integrations, setIntegrations] = useState<GitOpsSQLIntegration[]>([]);
  const [pipelines, setPipelines] = useState<SQLRolloutPipeline[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Ephemeral copy-once webhook secret modal (zero browser persistence)
  const [oneTimeSecret, setOneTimeSecret] =
    useState<OneTimeSecretModalState>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Create / Edit Integration modal
  const [integrationDialogOpen, setIntegrationDialogOpen] = useState(false);
  const [editingIntegration, setEditingIntegration] =
    useState<GitOpsSQLIntegration | null>(null);
  const [intName, setIntName] = useState("");
  const [intProvider, setIntProvider] =
    useState<GitOpsSQLProvider>("github_actions");
  const [intRepo, setIntRepo] = useState("");
  const [intPathPrefix, setIntPathPrefix] = useState("migrations/");
  const [intTeamId, setIntTeamId] = useState("");
  const [intPipelineId, setIntPipelineId] = useState("");
  const [intStatusUrl, setIntStatusUrl] = useState("");
  const [intStatusToken, setIntStatusToken] = useState("");
  const [intEnabled, setIntEnabled] = useState(true);
  const [savingIntegration, setSavingIntegration] = useState(false);
  const [intFormError, setIntFormError] = useState<string | null>(null);
  const [busyIntId, setBusyIntId] = useState<number | null>(null);

  // Inspect & Adopt revision modal
  const [inspectedRevision, setInspectedRevision] =
    useState<GitOpsSQLRevision | null>(null);
  const [adoptTarget, setAdoptTarget] = useState<GitOpsSQLRevision | null>(
    null,
  );
  const [adoptPipelineId, setAdoptPipelineId] = useState("");
  const [adoptTitle, setAdoptTitle] = useState("");
  const [adoptDesc, setAdoptDesc] = useState("");
  const [adoptChangeType, setAdoptChangeType] = useState<
    "database_ddl" | "database_dml"
  >("database_ddl");
  const [adoptRiskLevel, setAdoptRiskLevel] =
    useState<ChangeRiskLevel>("medium");
  const [adoptRollbackPlan, setAdoptRollbackPlan] = useState("");
  const [adopting, setAdopting] = useState(false);
  const [adoptError, setAdoptError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);

  const loadAttemptRef = useRef(0);
  const inspectAttemptRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadAttemptRef.current += 1;
      inspectAttemptRef.current += 1;
      setOneTimeSecret(null);
    };
  }, []);

  const fetchAll = useCallback(async () => {
    const attempt = ++loadAttemptRef.current;
    setLoading(true);
    setError(null);
    try {
      const [revRes, pipesRes, teamsRes, intRes] = await Promise.all([
        listGitOpsSQLRevisions({
          ...(statusFilter
            ? { status: statusFilter as GitOpsSQLRevisionStatus }
            : {}),
          limit: 50,
        }),
        listSQLRolloutPipelines().catch(() => ({
          items: [] as SQLRolloutPipeline[],
        })),
        listPublicTeams().catch(() => ({ items: [] as TeamSummary[] })),
        isAdmin
          ? listGitOpsSQLIntegrations()
          : Promise.resolve({ items: [] as GitOpsSQLIntegration[] }),
      ]);
      if (attempt !== loadAttemptRef.current) return;
      setRevisions(revRes.items);
      setPipelines(pipesRes.items);
      setTeams(teamsRes.items);
      setIntegrations(intRes.items);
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
  }, [isAdmin, statusFilter, tErrors]);

  useEffect(() => {
    if (isAdmin === null) return;
    void fetchAll();
  }, [fetchAll, isAdmin]);

  useEffect(() => {
    if (
      integrationDialogOpen &&
      !editingIntegration &&
      !intTeamId &&
      teams.length > 0
    ) {
      setIntTeamId(String(teams[0].id));
    }
  }, [editingIntegration, intTeamId, integrationDialogOpen, teams]);

  function openCreateIntegration() {
    setEditingIntegration(null);
    setIntFormError(null);
    setIntName("");
    setIntProvider("github_actions");
    setIntRepo("");
    setIntPathPrefix("migrations/");
    setIntTeamId(teams[0] ? String(teams[0].id) : "");
    setIntPipelineId("");
    setIntStatusUrl("");
    setIntStatusToken("");
    setIntEnabled(true);
    setIntegrationDialogOpen(true);
  }

  function openEditIntegration(item: GitOpsSQLIntegration) {
    setEditingIntegration(item);
    setIntFormError(null);
    setIntName(item.name);
    setIntProvider(item.provider);
    setIntRepo(item.repoFullName);
    setIntPathPrefix(item.sqlPathPrefix);
    setIntTeamId(String(item.defaultTeamId));
    setIntPipelineId(
      item.defaultPipelineId ? String(item.defaultPipelineId) : "",
    );
    setIntStatusUrl(item.allowedStatusApiBaseUrl ?? "");
    setIntStatusToken("");
    setIntEnabled(item.enabled);
    setIntegrationDialogOpen(true);
  }

  async function handleSaveIntegration() {
    if (
      !intName.trim() ||
      !intRepo.trim() ||
      (!editingIntegration && !intTeamId) ||
      savingIntegration
    ) {
      return;
    }
    setSavingIntegration(true);
    setIntFormError(null);
    try {
      if (editingIntegration) {
        await updateGitOpsSQLIntegration(editingIntegration.id, {
          expectedVersion: editingIntegration.version,
          name: intName.trim(),
          repoFullName: intRepo.trim(),
          sqlPathPrefix: intPathPrefix.trim(),
          ...(intPipelineId
            ? { defaultPipelineId: Number(intPipelineId) }
            : { clearDefaultPipeline: true }),
          ...(intStatusUrl.trim()
            ? { allowedStatusApiBaseUrl: intStatusUrl.trim() }
            : { clearStatusApiBaseUrl: true }),
          ...(intStatusToken.trim()
            ? { statusToken: intStatusToken.trim() }
            : {}),
          enabled: intEnabled,
        });
        setIntegrationDialogOpen(false);
        void fetchAll();
      } else {
        const issued = await createGitOpsSQLIntegration({
          name: intName.trim(),
          provider: intProvider,
          repoFullName: intRepo.trim(),
          ...(intPathPrefix.trim()
            ? { sqlPathPrefix: intPathPrefix.trim() }
            : {}),
          defaultTeamId: Number(intTeamId),
          ...(intPipelineId
            ? { defaultPipelineId: Number(intPipelineId) }
            : {}),
          ...(intStatusUrl.trim()
            ? { allowedStatusApiBaseUrl: intStatusUrl.trim() }
            : {}),
          ...(intStatusToken.trim()
            ? { statusToken: intStatusToken.trim() }
            : {}),
          enabled: intEnabled,
        });
        setIntegrationDialogOpen(false);
        setCopiedSecret(false);
        setOneTimeSecret({
          webhookPath: issued.integration.webhookPath,
          webhookSecret: issued.webhookSecret,
        });
        void fetchAll();
      }
    } catch (err: unknown) {
      setIntFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setSavingIntegration(false);
    }
  }

  async function handleRotateSecret(item: GitOpsSQLIntegration) {
    if (busyIntId !== null || !window.confirm(t("rotateConfirm"))) return;
    setBusyIntId(item.id);
    setError(null);
    try {
      const issued = await rotateGitOpsSQLIntegrationSecret(
        item.id,
        item.version,
      );
      setCopiedSecret(false);
      setOneTimeSecret({
        webhookPath: issued.integration.webhookPath,
        webhookSecret: issued.webhookSecret,
      });
      void fetchAll();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyIntId(null);
    }
  }

  async function handleDeleteIntegration(item: GitOpsSQLIntegration) {
    if (busyIntId !== null || !window.confirm(t("deleteConfirm"))) return;
    setBusyIntId(item.id);
    setError(null);
    try {
      await deleteGitOpsSQLIntegration(item.id);
      void fetchAll();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyIntId(null);
    }
  }

  async function handleInspectRevision(rev: GitOpsSQLRevision) {
    const attempt = ++inspectAttemptRef.current;
    setError(null);
    try {
      const detail = await getGitOpsSQLRevision(rev.id);
      if (!mountedRef.current || attempt !== inspectAttemptRef.current) return;
      setInspectedRevision(detail);
    } catch (err: unknown) {
      if (!mountedRef.current || attempt !== inspectAttemptRef.current) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    }
  }

  function openAdoptDialog(rev: GitOpsSQLRevision) {
    setAdoptTarget(rev);
    setAdoptError(null);
    setAdoptPipelineId(
      rev.defaultPipelineId
        ? String(rev.defaultPipelineId)
        : pipelines[0]
          ? String(pipelines[0].id)
          : "",
    );
    setAdoptTitle(
      `GitOps ${rev.gitRepo}@${rev.gitCommitSha.slice(0, 8)} ${rev.gitFilePath}`.slice(
        0,
        160,
      ),
    );
    setAdoptDesc(
      `Adopted from ${rev.gitRepo} (${rev.gitBranch}) commit ${rev.gitCommitSha}.`,
    );
    setAdoptChangeType("database_ddl");
    setAdoptRiskLevel(rev.lintSummary.criticalCount > 0 ? "high" : "medium");
    setAdoptRollbackPlan("");
  }

  async function handleAdoptRevision() {
    if (!adoptTarget || adopting) return;
    setAdopting(true);
    setAdoptError(null);
    try {
      const run = await adoptGitOpsSQLRevision(adoptTarget.id, {
        ...(adoptPipelineId ? { pipelineId: Number(adoptPipelineId) } : {}),
        ...(adoptTitle.trim() ? { title: adoptTitle.trim() } : {}),
        ...(adoptDesc.trim() ? { description: adoptDesc.trim() } : {}),
        changeType: adoptChangeType,
        riskLevel: adoptRiskLevel,
        ...(adoptRollbackPlan.trim()
          ? { rollbackPlan: adoptRollbackPlan.trim() }
          : {}),
      });
      setAdoptTarget(null);
      setFeedback(t("adoptedSuccess", { key: run.runKey }));
      void fetchAll();
    } catch (err: unknown) {
      setAdoptError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setAdopting(false);
    }
  }

  async function handleRejectRevision(rev: GitOpsSQLRevision) {
    if (rejectingId !== null) return;
    setRejectingId(rev.id);
    setError(null);
    try {
      await rejectGitOpsSQLRevision(rev.id);
      setFeedback(t("rejectedSuccess"));
      void fetchAll();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setRejectingId(null);
    }
  }

  return (
    <div className="space-y-6" data-testid="gitops-sql-console">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("backToSettings")}
          </Link>
          <Link
            href="/changes/rollouts"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            <Layers className="size-3.5" aria-hidden />
            {t("openRollouts")}
          </Link>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          data-testid="gitops-sql-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          data-testid="gitops-sql-feedback"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          {feedback}
        </div>
      ) : null}

      {oneTimeSecret ? (
        <div
          role="alert"
          data-testid="gitops-onetime-secret-panel"
          className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 space-y-3"
        >
          <div>
            <p className="font-semibold text-foreground">
              {t("secretModalTitle")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("secretModalWarning")}
            </p>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <p className="font-medium text-foreground">
                {t("webhookPathLabel")}
              </p>
              <code className="mt-1 block rounded border border-border bg-background px-2.5 py-1.5 font-mono">
                {oneTimeSecret.webhookPath}
              </code>
            </div>
            <div>
              <p className="font-medium text-foreground">
                {t("webhookSecretLabel")}
              </p>
              <code
                data-testid="gitops-onetime-secret-value"
                className="mt-1 block break-all rounded border border-border bg-background px-2.5 py-1.5 font-mono"
              >
                {oneTimeSecret.webhookSecret}
              </code>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                void copyToClipboard(oneTimeSecret.webhookSecret).then(
                  (ok) => {
                    if (ok) setCopiedSecret(true);
                  },
                )
              }
            >
              {copiedSecret ? (
                <Check className="mr-1.5 size-3.5" aria-hidden />
              ) : (
                <Copy className="mr-1.5 size-3.5" aria-hidden />
              )}
              {copiedSecret ? t("copied") : t("copySecret")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="gitops-onetime-secret-dismiss"
              onClick={() => setOneTimeSecret(null)}
            >
              {t("dismiss")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
          <button
            type="button"
            data-testid="gitops-tab-revisions"
            onClick={() => setActiveTab("revisions")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              activeTab === "revisions"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("tabRevisions")} ({revisions.length})
          </button>
          <button
            type="button"
            data-testid="gitops-tab-integrations"
            onClick={() => setActiveTab("integrations")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              activeTab === "integrations"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("tabIntegrations")} ({integrations.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "revisions" ? (
            <select
              data-testid="gitops-revision-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-input bg-background px-2.5 py-1.5 text-sm"
            >
              <option value="">{t("statusFilterAll")}</option>
              <option value="pending_adoption">{t("statusPending")}</option>
              <option value="adopted">{t("statusAdopted")}</option>
              <option value="superseded">{t("statusSuperseded")}</option>
              <option value="rejected">{t("statusRejected")}</option>
            </select>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void fetchAll()}
          >
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
            {t("refresh")}
          </Button>
          {activeTab === "integrations" && isAdmin ? (
            <Button
              type="button"
              size="sm"
              data-testid="gitops-new-integration-button"
              disabled={loading}
              onClick={openCreateIntegration}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("newIntegration")}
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
      ) : activeTab === "revisions" ? (
        revisions.length === 0 ? (
          <EmptyState title={t("noRevisions")} description={t("description")} />
        ) : (
          <div className="space-y-3" data-testid="gitops-revisions-list">
            {revisions.map((rev) => (
              <div
                key={rev.id}
                data-testid={`gitops-revision-card-${rev.id}`}
                className="rounded-xl border border-border bg-card p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary">
                        {rev.revisionKey}
                      </span>
                      <Badge
                        variant={
                          rev.status === "adopted"
                            ? "secondary"
                            : rev.status === "rejected"
                              ? "destructive"
                              : "outline"
                        }
                      >
                        {rev.status}
                      </Badge>
                      <Badge variant="outline">{rev.sqlDialect}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {t("lintSummary", {
                          statements: rev.lintSummary.statementCount,
                          critical: rev.lintSummary.criticalCount,
                          warnings: rev.lintSummary.warningCount,
                        })}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-foreground">
                      {rev.gitRepo} ({rev.gitBranch}) ·{" "}
                      {rev.gitCommitSha.slice(0, 12)} · {rev.gitFilePath}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`gitops-inspect-${rev.id}`}
                      onClick={() => void handleInspectRevision(rev)}
                    >
                      {t("inspectRevision")}
                    </Button>
                    {rev.status === "pending_adoption" && canMutate ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`gitops-adopt-${rev.id}`}
                          onClick={() => openAdoptDialog(rev)}
                        >
                          {t("adoptButton")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`gitops-reject-${rev.id}`}
                          disabled={rejectingId === rev.id}
                          onClick={() => void handleRejectRevision(rev)}
                        >
                          {rejectingId === rev.id
                            ? t("rejecting")
                            : t("rejectButton")}
                        </Button>
                      </>
                    ) : null}
                    {rev.adoptedRolloutRunId ? (
                      <Link
                        href={`/changes/rollouts/${rev.adoptedRolloutRunId}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                      >
                        {t("openRollout")}
                        <ExternalLink className="size-3" aria-hidden />
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : !isAdmin ? (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          <Shield className="size-4 shrink-0" aria-hidden />
          {t("adminOnlyNotice")}
        </div>
      ) : integrations.length === 0 ? (
        <EmptyState title={t("noIntegrations")} description={t("description")} />
      ) : (
        <div className="space-y-3" data-testid="gitops-integrations-list">
          {integrations.map((item) => (
            <div
              key={item.id}
              data-testid={`gitops-integration-card-${item.id}`}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <GitBranch className="size-4 text-primary" aria-hidden />
                  <span className="text-sm font-semibold text-foreground">
                    {item.name}
                  </span>
                  <Badge variant="outline">{item.provider}</Badge>
                  <Badge variant={item.enabled ? "secondary" : "outline"}>
                    {item.enabled ? "enabled" : "disabled"}
                  </Badge>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {item.repoFullName} · prefix: {item.sqlPathPrefix || "/"} ·{" "}
                  {item.webhookPath}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openEditIntegration(item)}
                >
                  {t("editIntegration")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid={`gitops-rotate-${item.id}`}
                  disabled={busyIntId === item.id}
                  onClick={() => void handleRotateSecret(item)}
                >
                  <KeyRound className="mr-1 size-3.5" aria-hidden />
                  {busyIntId === item.id ? t("rotating") : t("rotateSecret")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busyIntId === item.id}
                  onClick={() => void handleDeleteIntegration(item)}
                >
                  <Trash2 className="mr-1 size-3.5" aria-hidden />
                  {t("deleteIntegration")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inspect Revision SQL Dialog */}
      <Dialog
        open={inspectedRevision !== null}
        onOpenChange={(open) => {
          if (!open) {
            inspectAttemptRef.current += 1;
            setInspectedRevision(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{inspectedRevision?.revisionKey}</DialogTitle>
            <DialogDescription>
              {inspectedRevision
                ? `${inspectedRevision.gitRepo} (${inspectedRevision.gitBranch}) · ${inspectedRevision.gitFilePath}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {inspectedRevision ? (
            <div className="space-y-3">
              <p className="font-mono text-xs text-muted-foreground">
                SHA-256: {inspectedRevision.sqlSha256}
              </p>
              <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs">
                <code>{inspectedRevision.sqlText ?? ""}</code>
              </pre>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                inspectAttemptRef.current += 1;
                setInspectedRevision(null);
              }}
            >
              {t("cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Adopt Revision Dialog */}
      <Dialog
        open={adoptTarget !== null}
        onOpenChange={(open) => {
          if (!open && !adopting) setAdoptTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("adoptDialogTitle")}</DialogTitle>
            <DialogDescription>{t("adoptDialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {adoptError ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {adoptError}
              </div>
            ) : null}
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("adoptPipelineLabel")}</span>
              <select
                data-testid="gitops-adopt-pipeline"
                value={adoptPipelineId}
                onChange={(e) => setAdoptPipelineId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">{t("pipelineNone")}</option>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("adoptTitleLabel")}</span>
              <Input
                value={adoptTitle}
                onChange={(e) => setAdoptTitle(e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("adoptChangeTypeLabel")}</span>
                <select
                  value={adoptChangeType}
                  onChange={(e) =>
                    setAdoptChangeType(
                      e.target.value as "database_ddl" | "database_dml",
                    )
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="database_ddl">database_ddl</option>
                  <option value="database_dml">database_dml</option>
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("adoptRiskLabel")}</span>
                <select
                  value={adoptRiskLevel}
                  onChange={(e) =>
                    setAdoptRiskLevel(e.target.value as ChangeRiskLevel)
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="critical">critical</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("adoptRollbackLabel")}</span>
              <Input
                value={adoptRollbackPlan}
                onChange={(e) => setAdoptRollbackPlan(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={adopting}
              onClick={() => setAdoptTarget(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="gitops-adopt-submit"
              disabled={adopting}
              onClick={() => void handleAdoptRevision()}
            >
              {adopting ? t("adoptSubmitting") : t("adoptSubmit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Integration Dialog */}
      <Dialog
        open={integrationDialogOpen}
        onOpenChange={(open) => {
          if (!open && !savingIntegration) setIntegrationDialogOpen(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingIntegration ? t("editIntegration") : t("newIntegration")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {intFormError ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {intFormError}
              </div>
            ) : null}
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("integrationName")}</span>
              <Input
                data-testid="gitops-int-name"
                value={intName}
                onChange={(e) => setIntName(e.target.value)}
              />
            </label>
            {!editingIntegration ? (
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("providerLabel")}</span>
                <select
                  data-testid="gitops-int-provider"
                  value={intProvider}
                  onChange={(e) =>
                    setIntProvider(e.target.value as GitOpsSQLProvider)
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="github_actions">github_actions</option>
                  <option value="gitlab_ci">gitlab_ci</option>
                  <option value="generic">generic</option>
                </select>
              </label>
            ) : null}
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("repoLabel")}</span>
              <Input
                data-testid="gitops-int-repo"
                value={intRepo}
                onChange={(e) => setIntRepo(e.target.value)}
                placeholder="acme/orders-db"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("pathPrefixLabel")}</span>
              <Input
                data-testid="gitops-int-prefix"
                value={intPathPrefix}
                onChange={(e) => setIntPathPrefix(e.target.value)}
                placeholder="migrations/"
              />
            </label>
            {!editingIntegration ? (
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("teamLabel")}</span>
                <select
                  data-testid="gitops-int-team"
                  value={intTeamId}
                  onChange={(e) => setIntTeamId(e.target.value)}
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
            ) : null}
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("pipelineLabel")}</span>
              <select
                value={intPipelineId}
                onChange={(e) => setIntPipelineId(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">{t("pipelineNone")}</option>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("statusUrlLabel")}</span>
              <Input
                value={intStatusUrl}
                onChange={(e) => setIntStatusUrl(e.target.value)}
                placeholder="https://api.github.com"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{t("statusTokenLabel")}</span>
              <Input
                type="password"
                value={intStatusToken}
                onChange={(e) => setIntStatusToken(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={intEnabled}
                onChange={(e) => setIntEnabled(e.target.checked)}
                className="accent-primary"
              />
              <span>{t("enabledLabel")}</span>
            </label>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={savingIntegration}
              onClick={() => setIntegrationDialogOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="gitops-int-submit"
              disabled={
                savingIntegration ||
                !intName.trim() ||
                !intRepo.trim() ||
                (!editingIntegration && !intTeamId)
              }
              onClick={() => void handleSaveIntegration()}
            >
              {savingIntegration
                ? editingIntegration
                  ? t("saving")
                  : t("creating")
                : editingIntegration
                  ? t("saveButton")
                  : t("createButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
