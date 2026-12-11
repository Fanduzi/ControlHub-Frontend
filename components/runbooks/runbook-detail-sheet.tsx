"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  CheckCircle2,
  Eye,
  FilePlus2,
  Play,
  Radar,
  ShieldBan,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  buildDefaultRunbookParams,
  RunbookParamForm,
  type RunbookParamValues,
  validateRunbookParams,
} from "@/components/ops/runbook-param-form";
import { SafeMarkdownSop } from "@/components/ops/safe-markdown-sop";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  archiveRunbook,
  createRunbookExecution,
  createRunbookVersion,
  dryRunRunbook,
  getRunbook,
  publishRunbook,
} from "@/services/runbooks";
import type { Resource } from "@/types/resource";
import type {
  RunbookDryRunResponse,
  RunbookExecution,
} from "@/types/runbook";
import type { Environment } from "@/types/settings";
import {
  RunbookActionBadge,
  RunbookStatusBadge,
  toRunbookParamSchemaFields,
} from "./runbook-helpers";
import {
  type EditableParamRow,
  fromBackendParamSchema,
  RunbookParamSchemaEditor,
  toBackendParamSchema,
} from "./runbook-param-schema-editor";

export type RunbookDetailSheetProps = {
  runbookId: number | null;
  initialIncidentId?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canMutate: boolean;
  environments: Environment[];
  resources: Resource[];
  onMutated: (message: string) => void;
  onExecutionCreated: (execution: RunbookExecution) => void;
};

export function RunbookDetailSheet({
  runbookId,
  initialIncidentId,
  open,
  onOpenChange,
  canMutate,
  environments,
  resources,
  onMutated,
  onExecutionCreated,
}: RunbookDetailSheetProps) {
  const t = useTranslations("runbooks.detail");
  const tErrors = useTranslations("errors");

  const [selectedVersionNum, setSelectedVersionNum] = useState<number | null>(
    null,
  );
  const [newVersionOpen, setNewVersionOpen] = useState(false);
  const [newSopMarkdown, setNewSopMarkdown] = useState("");
  const [newParamRows, setNewParamRows] = useState<EditableParamRow[]>([]);

  const [resourceId, setResourceId] = useState("");
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [linkedIncidentId, setLinkedIncidentId] = useState(
    initialIncidentId ? String(initialIncidentId) : "",
  );
  const [linkedChangeId, setLinkedChangeId] = useState("");
  const [paramValues, setParamValues] = useState<RunbookParamValues>({});
  const [showParamValidation, setShowParamValidation] = useState(false);

  const [dryRunResult, setDryRunResult] =
    useState<RunbookDryRunResponse | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["runbook-detail", runbookId],
    enabled: open && runbookId !== null,
    queryFn: ({ signal }) => getRunbook(runbookId!, { signal }),
  });

  const detail = query.data ?? null;
  const runbook = detail?.runbook ?? null;
  const versions = useMemo(() => detail?.versions ?? [], [detail?.versions]);

  const activeVersion = useMemo(() => {
    if (versions.length === 0) return null;
    if (selectedVersionNum !== null) {
      const exact = versions.find((v) => v.version === selectedVersionNum);
      if (exact) return exact;
    }
    if (runbook?.publishedVersion) {
      const published = versions.find(
        (v) => v.version === runbook.publishedVersion,
      );
      if (published) return published;
    }
    return versions[0];
  }, [runbook?.publishedVersion, selectedVersionNum, versions]);

  const paramSchemaFields = useMemo(
    () => toRunbookParamSchemaFields(activeVersion?.parametersSchema),
    [activeVersion?.parametersSchema],
  );

  useEffect(() => {
    if (!open) return;
    setSelectedVersionNum(null);
    setNewVersionOpen(false);
    setDryRunResult(null);
    setActionError(null);
    setShowParamValidation(false);
    setResourceId("");
    setScopeEnvironmentId("");
    setLinkedIncidentId(initialIncidentId ? String(initialIncidentId) : "");
    setLinkedChangeId("");
  }, [initialIncidentId, open, runbookId]);

  useEffect(() => {
    setParamValues(buildDefaultRunbookParams(paramSchemaFields));
    setDryRunResult(null);
    setShowParamValidation(false);
  }, [activeVersion?.id, paramSchemaFields]);

  function openNewVersionEditor() {
    if (!activeVersion) return;
    setNewSopMarkdown(activeVersion.sopMarkdown);
    setNewParamRows(fromBackendParamSchema(activeVersion.parametersSchema));
    setNewVersionOpen(true);
    setActionError(null);
  }

  async function handleSaveVersion() {
    if (!runbook || !newSopMarkdown.trim()) return;
    setActionError(null);
    setBusyAction("newVersion");
    try {
      const created = await createRunbookVersion(runbook.id, {
        sopMarkdown: newSopMarkdown,
        parametersSchema: toBackendParamSchema(newParamRows),
      });
      setNewVersionOpen(false);
      setSelectedVersionNum(created.version);
      onMutated(
        t("feedback.versionCreated", {
          name: runbook.name,
          version: created.version,
        }),
      );
      await query.refetch();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublish() {
    if (!runbook) return;
    setActionError(null);
    setBusyAction("publish");
    try {
      const versionToPublish = activeVersion?.version ?? runbook.latestVersion;
      const updated = await publishRunbook(runbook.id, {
        version: versionToPublish,
      });
      onMutated(
        t("feedback.published", {
          name: updated.name,
          version: updated.publishedVersion ?? versionToPublish,
        }),
      );
      await query.refetch();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleArchive() {
    if (!runbook) return;
    setActionError(null);
    setBusyAction("archive");
    try {
      const updated = await archiveRunbook(runbook.id);
      onMutated(t("feedback.archived", { name: updated.name }));
      await query.refetch();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDryRun() {
    if (!runbook) return;
    setActionError(null);
    const validation = validateRunbookParams(paramSchemaFields, paramValues);
    setShowParamValidation(true);
    if (!validation.valid) return;

    setBusyAction("dryRun");
    try {
      const result = await dryRunRunbook(runbook.id, {
        version: activeVersion?.version,
        resourceId: resourceId ? Number(resourceId) : null,
        scopeEnvironmentId: scopeEnvironmentId
          ? Number(scopeEnvironmentId)
          : null,
        params: validation.normalizedValues,
      });
      setDryRunResult(result);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRequestExecution() {
    if (!runbook) return;
    setActionError(null);
    const validation = validateRunbookParams(paramSchemaFields, paramValues);
    setShowParamValidation(true);
    if (!validation.valid) return;

    setBusyAction("execute");
    try {
      const parsedInc = linkedIncidentId.trim()
        ? Number(linkedIncidentId.trim())
        : null;
      const parsedChg = linkedChangeId.trim()
        ? Number(linkedChangeId.trim())
        : null;
      const execution = await createRunbookExecution(runbook.id, {
        resourceId: resourceId ? Number(resourceId) : null,
        scopeEnvironmentId: scopeEnvironmentId
          ? Number(scopeEnvironmentId)
          : null,
        linkedIncidentId:
          parsedInc && Number.isSafeInteger(parsedInc) && parsedInc > 0
            ? parsedInc
            : null,
        linkedChangeId:
          parsedChg && Number.isSafeInteger(parsedChg) && parsedChg > 0
            ? parsedChg
            : null,
        params: validation.normalizedValues,
      });
      onExecutionCreated(execution);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-testid="runbook-detail-sheet"
        className="overflow-y-auto sm:max-w-3xl"
      >
        <SheetHeader>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span>{runbook ? runbook.name : t("loadingTitle")}</span>
            {runbook ? <RunbookStatusBadge status={runbook.status} /> : null}
            {runbook ? (
              <RunbookActionBadge actionKind={runbook.actionKind} />
            ) : null}
          </SheetTitle>
          <SheetDescription>
            {runbook ? (
              <span className="font-mono text-xs">{runbook.slug}</span>
            ) : (
              t("loadingDescription")
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5 px-4 pb-6">
          {query.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : !runbook || !activeVersion ? (
            <p className="text-sm text-muted-foreground">{t("notFound")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="rb-version-select"
                    className="font-medium text-muted-foreground"
                  >
                    {t("versionLabel")}
                  </label>
                  <select
                    id="rb-version-select"
                    data-testid="runbook-version-select"
                    value={String(activeVersion.version)}
                    onChange={(e) =>
                      setSelectedVersionNum(Number(e.target.value))
                    }
                    className="h-7 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground"
                  >
                    {versions.map((ver) => (
                      <option key={ver.id} value={String(ver.version)}>
                        v{ver.version}
                        {runbook.publishedVersion === ver.version
                          ? ` (${t("publishedTag")})`
                          : ""}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    SHA: {activeVersion.specSha256.slice(0, 12)}
                  </span>
                  {runbook.targetName ? (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {runbook.targetName}
                    </Badge>
                  ) : null}
                  {runbook.ruleKey ? (
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      rule: {runbook.ruleKey}
                    </Badge>
                  ) : null}
                </div>

                {canMutate && runbook.status !== "archived" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      data-testid="runbook-new-version-toggle"
                      disabled={busyAction !== null}
                      onClick={openNewVersionEditor}
                    >
                      <FilePlus2 className="mr-1 size-3" aria-hidden />
                      {t("actions.newVersion")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      data-testid="runbook-publish-button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePublish()}
                    >
                      <CheckCircle2 className="mr-1 size-3" aria-hidden />
                      <StablePendingLabel
                        pending={busyAction === "publish"}
                        idle={t("actions.publish")}
                        pendingLabel={t("actions.publishing")}
                      />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      data-testid="runbook-archive-button"
                      disabled={busyAction !== null}
                      onClick={() => void handleArchive()}
                    >
                      <Archive className="mr-1 size-3" aria-hidden />
                      {t("actions.archive")}
                    </Button>
                  </div>
                ) : null}
              </div>

              {actionError ? (
                <div
                  role="alert"
                  data-testid="runbook-detail-error"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                >
                  {actionError}
                </div>
              ) : null}

              {newVersionOpen ? (
                <div className="space-y-3 rounded-lg border border-primary/35 bg-card p-3.5">
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("newVersionTitle")}
                  </h4>
                  <Textarea
                    data-testid="runbook-new-version-markdown"
                    value={newSopMarkdown}
                    onChange={(e) => setNewSopMarkdown(e.target.value)}
                    rows={5}
                    className="font-mono text-xs"
                    disabled={busyAction !== null}
                  />
                  <RunbookParamSchemaEditor
                    rows={newParamRows}
                    onChange={setNewParamRows}
                    disabled={busyAction !== null}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setNewVersionOpen(false)}
                    >
                      {t("actions.cancel")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      data-testid="runbook-new-version-submit"
                      disabled={busyAction !== null}
                      onClick={() => void handleSaveVersion()}
                    >
                      <StablePendingLabel
                        pending={busyAction === "newVersion"}
                        idle={t("actions.saveVersion")}
                        pendingLabel={t("actions.savingVersion")}
                      />
                    </Button>
                  </div>
                </div>
              ) : null}

              <section className="space-y-2">
                <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t("sopSectionTitle")}
                </h4>
                <div className="rounded-lg border border-border bg-card p-4">
                  <SafeMarkdownSop content={activeVersion.sopMarkdown} />
                </div>
              </section>

              <section
                data-testid="runbook-dryrun-panel"
                className="space-y-4 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">
                      {t("dryRun.title")}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      {t("dryRun.description")}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[11px]">
                    {runbook.requiresApproval
                      ? t("dryRun.approvalRequired")
                      : t("dryRun.directEligible")}
                  </Badge>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="dryrun-resource"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("dryRun.resourceLabel")}
                    </label>
                    <select
                      id="dryrun-resource"
                      data-testid="runbook-dryrun-resource-select"
                      value={resourceId}
                      onChange={(e) => setResourceId(e.target.value)}
                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">{t("dryRun.noResource")}</option>
                      {resources.map((res) => (
                        <option key={res.id} value={String(res.id)}>
                          {res.displayName || res.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="dryrun-env"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("dryRun.environmentLabel")}
                    </label>
                    <select
                      id="dryrun-env"
                      data-testid="runbook-dryrun-env-select"
                      value={scopeEnvironmentId}
                      onChange={(e) => setScopeEnvironmentId(e.target.value)}
                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">{t("dryRun.defaultEnvironment")}</option>
                      {environments.map((env) => (
                        <option key={env.id} value={String(env.id)}>
                          {env.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="dryrun-incident"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("dryRun.linkedIncidentLabel")}
                    </label>
                    <Input
                      id="dryrun-incident"
                      data-testid="runbook-dryrun-incident-input"
                      type="number"
                      min={1}
                      value={linkedIncidentId}
                      onChange={(e) => setLinkedIncidentId(e.target.value)}
                      placeholder={t("dryRun.optionalId")}
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="dryrun-change"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("dryRun.linkedChangeLabel")}
                    </label>
                    <Input
                      id="dryrun-change"
                      type="number"
                      min={1}
                      value={linkedChangeId}
                      onChange={(e) => setLinkedChangeId(e.target.value)}
                      placeholder={t("dryRun.optionalId")}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>

                <RunbookParamForm
                  schema={paramSchemaFields}
                  values={paramValues}
                  onChange={setParamValues}
                  showValidation={showParamValidation}
                  idPrefix={`rb-${runbook.id}-param`}
                />

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="runbook-dryrun-button"
                    disabled={busyAction !== null}
                    onClick={() => void handleDryRun()}
                  >
                    <Eye className="mr-1.5 size-3.5" aria-hidden />
                    <StablePendingLabel
                      pending={busyAction === "dryRun"}
                      idle={t("dryRun.previewButton")}
                      pendingLabel={t("dryRun.previewing")}
                    />
                  </Button>

                  {canMutate && runbook.actionKind !== "sop_only" ? (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="runbook-execute-request-button"
                      disabled={
                        busyAction !== null || runbook.status !== "published"
                      }
                      onClick={() => void handleRequestExecution()}
                    >
                      <Play className="mr-1.5 size-3.5" aria-hidden />
                      <StablePendingLabel
                        pending={busyAction === "execute"}
                        idle={t("dryRun.requestExecutionButton")}
                        pendingLabel={t("dryRun.requestingExecution")}
                      />
                    </Button>
                  ) : null}
                </div>

                {dryRunResult ? (
                  <div
                    data-testid="runbook-dryrun-result"
                    className="space-y-3 rounded-lg border border-border bg-muted/25 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {t("dryRun.resultTitle", {
                          version: dryRunResult.runbookVersion,
                        })}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {dryRunResult.approvalPolicy}
                        </Badge>
                        {dryRunResult.requiresProductionMfa ? (
                          <Badge variant="destructive" className="text-[10px]">
                            {t("dryRun.productionMfaRequired")}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    {dryRunResult.blockedByFreeze ? (
                      <div
                        data-testid="runbook-dryrun-freeze-banner"
                        className="space-y-1 rounded-md border border-rose-500/45 bg-rose-500/10 p-2.5 text-rose-800 dark:text-rose-200"
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          <ShieldBan className="size-4 shrink-0" aria-hidden />
                          <span>{t("dryRun.blockedByFreezeTitle")}</span>
                        </div>
                        {dryRunResult.activeBlockingFreezes.map((fw) => (
                          <p key={fw.id} className="text-[11px]">
                            • {fw.name}
                            {fw.reason ? ` — ${fw.reason}` : ""}
                          </p>
                        ))}
                        {dryRunResult.hiddenBlockingFreezeCount > 0 ? (
                          <p className="text-[11px] font-medium">
                            {t("dryRun.hiddenBlockingFreezes", {
                              count: dryRunResult.hiddenBlockingFreezeCount,
                            })}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {dryRunResult.blastRadius ? (
                      <div
                        data-testid="runbook-dryrun-blast-radius"
                        className="rounded-md border border-border bg-background p-2.5"
                      >
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Radar className="size-3.5 text-primary" aria-hidden />
                          <span>{t("dryRun.blastRadiusTitle")}</span>
                          {dryRunResult.blastRadius.hasProductionResources ? (
                            <Badge variant="destructive" className="text-[10px]">
                              {t("dryRun.productionImpact")}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                          {t("dryRun.blastRadiusCounts", {
                            hard: dryRunResult.blastRadius.hardImpactCount,
                            degraded:
                              dryRunResult.blastRadius.degradedImpactCount,
                            risk: dryRunResult.blastRadius.riskImpactCount,
                            envs: dryRunResult.blastRadius.affectedEnvironments,
                            teams: dryRunResult.blastRadius.affectedTeams,
                          })}
                        </p>
                      </div>
                    ) : null}

                    <div className="space-y-1">
                      <p className="font-medium text-muted-foreground">
                        {t("dryRun.actionPreviewLabel")} (SHA:{" "}
                        {dryRunResult.paramsSha256.slice(0, 12)})
                      </p>
                      <pre
                        data-testid="runbook-dryrun-action-preview"
                        className="max-h-48 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] text-foreground"
                      >
                        {JSON.stringify(dryRunResult.actionPreview, null, 2)}
                      </pre>
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
