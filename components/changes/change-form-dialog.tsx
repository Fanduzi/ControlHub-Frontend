"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronsUpDown,
  Database,
  Loader2,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  CHANGE_DESCRIPTION_MAX_CHARS,
  boundChangeDescriptionDraft,
} from "@/lib/byoa-sql-handoff";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { localizeResourceType } from "@/lib/resource-summary";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { createChange, patchChange } from "@/services/changes";
import { getResourceById, listResources } from "@/services/resources";
import type {
  ChangeExecutionKind,
  ChangeRequest,
  ChangeRiskLevel,
  ChangeType,
} from "@/types/change";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type { SQLExecMode } from "@/types/sql-execution";
import type { TeamSummary } from "@/types/team";
import {
  getBrowserTimeZoneLabel,
  isoToLocalDateTimeInput,
  localDateTimeInputToIso,
} from "./change-badges";

const CHANGE_TYPES: readonly ChangeType[] = [
  "deployment",
  "config",
  "database_ddl",
  "database_dml",
  "infrastructure",
  "runbook",
  "other",
];

const RISK_LEVELS: readonly ChangeRiskLevel[] = [
  "low",
  "medium",
  "high",
  "critical",
];

export type ChangeFormInitialDraft = {
  title?: string;
  description?: string;
  descriptionTruncated?: boolean;
  changeType?: ChangeType;
  executionKind?: ChangeExecutionKind;
  executionMode?: SQLExecMode;
  repackTarget?: string;
  database?: string;
  inventoryLabel?: string;
  schema?: string;
  sql?: string;
  resourceId?: number;
};

export type ChangeFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ChangeRequest | null;
  initialDraft?: ChangeFormInitialDraft | null;
  environments: Environment[];
  teams: TeamSummary[];
  resources: Resource[];
  onSaved: (
    change: ChangeRequest,
    mode: "created" | "updated",
    meta?: {
      executionKind?: ChangeExecutionKind;
      executionMode?: SQLExecMode;
      repackTarget?: string;
      database?: string;
      schema?: string;
    },
  ) => void;
};

export function ChangeFormDialog({
  open,
  onOpenChange,
  editing,
  initialDraft = null,
  environments,
  teams,
  resources,
  onSaved,
}: ChangeFormDialogProps) {
  const t = useTranslations("changes.form");
  const tTypes = useTranslations("changes.types");
  const tRisks = useTranslations("changes.riskLevels");
  const tErrors = useTranslations("errors");
  const tRoot = useTranslations();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [draftDescriptionTruncated, setDraftDescriptionTruncated] =
    useState(false);
  const [changeType, setChangeType] = useState<ChangeType>("deployment");
  const [executionKind, setExecutionKind] =
    useState<ChangeExecutionKind>("manual");
  const [riskLevel, setRiskLevel] = useState<ChangeRiskLevel>("medium");
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [owningTeamId, setOwningTeamId] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [selectedResourceRecord, setSelectedResourceRecord] =
    useState<Resource | null>(null);
  const [resolvingResourceId, setResolvingResourceId] = useState<string | null>(
    null,
  );
  const [unresolvedResourceId, setUnresolvedResourceId] = useState<
    string | null
  >(null);
  const [resourcePickerOpen, setResourcePickerOpen] = useState(false);
  const [resourceQuery, setResourceQuery] = useState("");
  const [remoteResources, setRemoteResources] = useState<Resource[]>([]);
  const [resourceSearching, setResourceSearching] = useState(false);
  const [linkedIncidentId, setLinkedIncidentId] = useState("");
  const [plannedStartLocal, setPlannedStartLocal] = useState("");
  const [plannedEndLocal, setPlannedEndLocal] = useState("");
  const [rollbackPlan, setRollbackPlan] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [repackDraftInvalidated, setRepackDraftInvalidated] = useState(false);
  const openTokenRef = useRef(0);
  const initialRepackDescriptionRef = useRef("");
  const userTouchedExecKindRef = useRef(false);
  const userTouchedStartRef = useRef(false);
  const userTouchedEndRef = useRef(false);
  const resourceSearchAbortRef = useRef<AbortController | null>(null);
  const resourceSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const localTzLabel = useMemo(() => getBrowserTimeZoneLabel(), []);
  const isSqlChangeType =
    changeType === "database_ddl" || changeType === "database_dml";

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    userTouchedExecKindRef.current = false;
    userTouchedStartRef.current = false;
    userTouchedEndRef.current = false;
    setResourcePickerOpen(false);
    setResourceQuery("");
    setRemoteResources([]);
    setResolvingResourceId(null);
    setUnresolvedResourceId(null);
    setDraftDescriptionTruncated(false);
    setRepackDraftInvalidated(false);
    initialRepackDescriptionRef.current = "";
    if (!open) return;
    setFormError(null);
    if (editing) {
      setTitle(editing.title);
      setDescription(editing.description);
      setChangeType(editing.changeType);
      setExecutionKind(editing.executionKind ?? "manual");
      setRiskLevel(editing.riskLevel);
      setScopeEnvironmentId(
        editing.scopeEnvironmentId ? String(editing.scopeEnvironmentId) : "",
      );
      setOwningTeamId(editing.owningTeamId ? String(editing.owningTeamId) : "");
      setResourceId(editing.resourceId ? String(editing.resourceId) : "");
      setSelectedResourceRecord(
        editing.resourceId
          ? (resources.find((r) => r.id === editing.resourceId) ?? null)
          : null,
      );
      setLinkedIncidentId(
        editing.linkedIncidentId ? String(editing.linkedIncidentId) : "",
      );
      setPlannedStartLocal(isoToLocalDateTimeInput(editing.plannedStartAt));
      setPlannedEndLocal(isoToLocalDateTimeInput(editing.plannedEndAt));
      setRollbackPlan(editing.rollbackPlan ?? "");
    } else {
      const now = new Date();
      const start = new Date(now.getTime() + 60 * 60 * 1000);
      const end = new Date(now.getTime() + 3 * 60 * 60 * 1000);
      const rawDraftDesc = initialDraft?.description ?? initialDraft?.sql ?? "";
      const boundedDesc = rawDraftDesc
        ? boundChangeDescriptionDraft(rawDraftDesc)
        : { text: "", truncated: false, originalLength: 0 };
      setTitle(initialDraft?.title ?? "");
      setDescription(boundedDesc.text);
      initialRepackDescriptionRef.current = boundedDesc.text.trim();
      setDraftDescriptionTruncated(
        Boolean(initialDraft?.descriptionTruncated || boundedDesc.truncated),
      );
      setChangeType(initialDraft?.changeType ?? "deployment");
      setExecutionKind(initialDraft?.executionKind ?? "manual");
      setRiskLevel("medium");
      setScopeEnvironmentId("");
      setOwningTeamId("");
      setResourceId(initialDraft?.resourceId ? String(initialDraft.resourceId) : "");
      setSelectedResourceRecord(
        initialDraft?.resourceId
          ? (resources.find((r) => r.id === initialDraft.resourceId) ?? null)
          : null,
      );
      setLinkedIncidentId("");
      setPlannedStartLocal(isoToLocalDateTimeInput(start.toISOString()));
      setPlannedEndLocal(isoToLocalDateTimeInput(end.toISOString()));
      setRollbackPlan("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, initialDraft, open]);

  useEffect(() => {
    return () => {
      openTokenRef.current += 1;
      resourceSearchAbortRef.current?.abort();
      if (resourceSearchTimerRef.current) {
        clearTimeout(resourceSearchTimerRef.current);
      }
    };
  }, []);

  // Optional live search supplement when searching resources inside combobox.
  function handleResourceQueryChange(nextQuery: string) {
    setResourceQuery(nextQuery);
    if (resourceSearchTimerRef.current) {
      clearTimeout(resourceSearchTimerRef.current);
    }
    resourceSearchAbortRef.current?.abort();
    const trimmed = nextQuery.trim();
    if (trimmed.length < 2) {
      setRemoteResources([]);
      setResourceSearching(false);
      return;
    }
    resourceSearchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      resourceSearchAbortRef.current = controller;
      setResourceSearching(true);
      try {
        const res = await listResources({
          q: trimmed,
          pageSize: 30,
          ...(isSqlChangeType ? { resourceType: ["database_instance"] } : {}),
          ...(scopeEnvironmentId ? { environmentId: Number(scopeEnvironmentId) } : {}),
        });
        if (!controller.signal.aborted) {
          setRemoteResources(res.items ?? []);
        }
      } catch {
        if (!controller.signal.aborted) setRemoteResources([]);
      } finally {
        if (!controller.signal.aborted) setResourceSearching(false);
      }
    }, 250);
  }

  const allCandidateResources = useMemo(() => {
    const map = new Map<number, Resource>();
    for (const r of resources ?? []) map.set(r.id, r);
    for (const r of remoteResources) map.set(r.id, r);
    if (selectedResourceRecord) map.set(selectedResourceRecord.id, selectedResourceRecord);
    const merged = Array.from(map.values());
    const envNum = scopeEnvironmentId ? Number(scopeEnvironmentId) : null;
    const scoped = envNum
      ? merged.filter((r) => r.environmentId === envNum)
      : merged;
    const base = envNum ? scoped : merged;
    const q = resourceQuery.trim().toLowerCase();
    const filtered = q
      ? base.filter((r) => {
          const haystack = `${r.displayName} ${r.name} ${r.resourceType} ${r.resourceSubtype ?? ""}`.toLowerCase();
          return haystack.includes(q);
        })
      : base;

    if (!isSqlChangeType) return filtered;

    // For database_ddl / database_dml, prioritize database_instance resources
    // (show database_instance first; keep non-DB only if user explicitly searches for them or none exist).
    const dbInstances = filtered.filter(
      (r) => r.resourceType === "database_instance",
    );
    const otherResources = filtered.filter(
      (r) => r.resourceType !== "database_instance",
    );
    if (dbInstances.length > 0 && q.length === 0) {
      return dbInstances;
    }
    return [...dbInstances, ...otherResources];
  }, [
    resources,
    remoteResources,
    selectedResourceRecord,
    scopeEnvironmentId,
    resourceQuery,
    isSqlChangeType,
  ]);

  const selectedResource = useMemo(() => {
    if (!resourceId) return null;
    const numericId = Number(resourceId);
    if (selectedResourceRecord?.id === numericId) {
      return selectedResourceRecord;
    }
    return (
      resources.find((r) => r.id === numericId) ??
      remoteResources.find((r) => r.id === numericId) ??
      null
    );
  }, [resourceId, selectedResourceRecord, resources, remoteResources]);

  // Resolve a prefilled or saved resourceId absent from the initial page of 100 resources.
  useEffect(() => {
    if (!open || !resourceId || selectedResource) {
      setResolvingResourceId(null);
      if (!resourceId || selectedResource) {
        setUnresolvedResourceId(null);
      }
      return;
    }
    const numericId = Number(resourceId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
      setResolvingResourceId(null);
      setUnresolvedResourceId(resourceId);
      return;
    }

    let cancelled = false;
    const token = openTokenRef.current;
    setResolvingResourceId(resourceId);
    setUnresolvedResourceId(null);

    void getResourceById(numericId)
      .then((detail) => {
        if (cancelled || openTokenRef.current !== token) return;
        if (detail?.resource) {
          setSelectedResourceRecord(detail.resource);
          setUnresolvedResourceId(null);
        } else {
          setUnresolvedResourceId(resourceId);
        }
      })
      .catch(() => {
        if (cancelled || openTokenRef.current !== token) return;
        setUnresolvedResourceId(resourceId);
      })
      .finally(() => {
        if (!cancelled && openTokenRef.current === token) {
          setResolvingResourceId(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, resourceId, selectedResource]);

  const isResolvingSelectedResource =
    Boolean(resourceId) &&
    !selectedResource &&
    resolvingResourceId === resourceId;
  const isUnresolvedSelectedResource =
    Boolean(resourceId) &&
    !selectedResource &&
    !isResolvingSelectedResource &&
    unresolvedResourceId === resourceId;

  const hasInitialRepackDraft =
    !editing && initialDraft?.executionMode === "pg_repack";
  const initialRepackResourceId =
    typeof initialDraft?.resourceId === "number" &&
    Number.isSafeInteger(initialDraft.resourceId) &&
    initialDraft.resourceId > 0
      ? initialDraft.resourceId
      : null;
  const isPgRepackDraftActive =
    hasInitialRepackDraft &&
    !repackDraftInvalidated &&
    executionKind === "managed_sql" &&
    changeType === "database_ddl" &&
    initialRepackResourceId !== null &&
    resourceId === String(initialRepackResourceId) &&
    Boolean(initialDraft?.repackTarget?.trim()) &&
    description.trim() === initialRepackDescriptionRef.current;

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!title.trim()) {
      setFormError(t("validation.titleRequired"));
      return;
    }
    const normalizedDescription = description.replace(/\r\n?/g, "\n").trim();
    if (!normalizedDescription) {
      setFormError(t("validation.descriptionRequired"));
      return;
    }
    if (Array.from(normalizedDescription).length > CHANGE_DESCRIPTION_MAX_CHARS) {
      setFormError(
        t("validation.descriptionTooLong", { max: CHANGE_DESCRIPTION_MAX_CHARS }),
      );
      return;
    }

    const startIso =
      editing && !userTouchedStartRef.current
        ? (editing.plannedStartAt ?? null)
        : plannedStartLocal
          ? localDateTimeInputToIso(plannedStartLocal)
          : null;
    const endIso =
      editing && !userTouchedEndRef.current
        ? (editing.plannedEndAt ?? null)
        : plannedEndLocal
          ? localDateTimeInputToIso(plannedEndLocal)
          : null;
    if (
      (!editing || userTouchedStartRef.current) &&
      plannedStartLocal &&
      !startIso
    ) {
      setFormError(t("validation.invalidSchedule"));
      return;
    }
    if (
      (!editing || userTouchedEndRef.current) &&
      plannedEndLocal &&
      !endIso
    ) {
      setFormError(t("validation.invalidSchedule"));
      return;
    }
    if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      setFormError(t("validation.endAfterStart"));
      return;
    }

    const attemptToken = openTokenRef.current;
    const submitExecutionKind = executionKind;
    setSubmitting(true);
    try {
      if (editing) {
        const updated = await patchChange(editing.id, {
          title: title.trim(),
          description: normalizedDescription,
          changeType,
          riskLevel,
          ...(startIso ? { plannedStartAt: startIso } : {}),
          ...(endIso ? { plannedEndAt: endIso } : {}),
          rollbackPlan: rollbackPlan.trim(),
        });
        if (openTokenRef.current !== attemptToken) return;
        onSaved(updated, "updated");
        onOpenChange(false);
      } else {
        const parsedIncident = linkedIncidentId.trim()
          ? Number(linkedIncidentId.trim())
          : undefined;
        const created = await createChange({
          title: title.trim(),
          description: normalizedDescription,
          changeType,
          ...(changeType === "database_dml" || changeType === "database_ddl"
            ? { executionKind: submitExecutionKind }
            : {}),
          riskLevel,
          scopeEnvironmentId: scopeEnvironmentId
            ? Number(scopeEnvironmentId)
            : null,
          owningTeamId: owningTeamId ? Number(owningTeamId) : null,
          resourceId: resourceId ? Number(resourceId) : null,
          linkedIncidentId:
            parsedIncident &&
            Number.isSafeInteger(parsedIncident) &&
            parsedIncident > 0
              ? parsedIncident
              : null,
          plannedStartAt: startIso,
          plannedEndAt: endIso,
          rollbackPlan: rollbackPlan.trim() || null,
        });
        if (openTokenRef.current !== attemptToken) return;
        const preserveRepackDraft =
          isPgRepackDraftActive &&
          created.resourceId === initialRepackResourceId;
        onSaved(created, "created", {
          executionKind: submitExecutionKind,
          ...(preserveRepackDraft
            ? {
                executionMode: "pg_repack",
                ...(initialDraft?.repackTarget
                  ? { repackTarget: initialDraft.repackTarget }
                  : {}),
                ...(initialDraft?.database
                  ? { database: initialDraft.database }
                  : {}),
                ...(initialDraft?.schema ? { schema: initialDraft.schema } : {}),
              }
            : {}),
        });
        onOpenChange(false);
      }
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="change-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("editTitle", { key: editing.changeKey }) : t("createTitle")}
          </DialogTitle>
          <DialogDescription>
            {editing ? t("editDescription") : t("createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="change-title"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.title")}
            </label>
            <Input
              id="change-title"
              data-testid="change-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("placeholders.title")}
              maxLength={240}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="change-type"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.changeType")}
              </label>
              <select
                id="change-type"
                data-testid="change-type-select"
                value={changeType}
                onChange={(e) => {
                  const nextType = e.target.value as ChangeType;
                  setChangeType(nextType);
                  if (!editing && !userTouchedExecKindRef.current) {
                    if (
                      nextType === "database_dml" ||
                      nextType === "database_ddl"
                    ) {
                      setExecutionKind("managed_sql");
                    } else {
                      setExecutionKind("manual");
                    }
                  }
                }}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {CHANGE_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {tTypes(item)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="change-risk"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.riskLevel")}
              </label>
              <select
                id="change-risk"
                data-testid="change-risk-select"
                value={riskLevel}
                onChange={(e) =>
                  setRiskLevel(e.target.value as ChangeRiskLevel)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {RISK_LEVELS.map((item) => (
                  <option key={item} value={item}>
                    {tRisks(item)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!editing ? (
            <div className="space-y-1.5">
              <label
                htmlFor="change-execution-kind"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.executionKind")}
              </label>
              <select
                id="change-execution-kind"
                data-testid="change-execution-kind-select"
                value={executionKind}
                onChange={(e) => {
                  userTouchedExecKindRef.current = true;
                  setExecutionKind(e.target.value as ChangeExecutionKind);
                }}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="manual">{t("options.executionManual")}</option>
                <option value="managed_sql">
                  {t("options.executionManagedSql")}
                </option>
              </select>
              {executionKind === "managed_sql" ? (
                <p
                  data-testid="change-managed-sql-draft-hint"
                  className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                >
                  {t("managedSqlDraftHint")}
                </p>
              ) : null}
              {isPgRepackDraftActive && initialDraft?.repackTarget ? (
                <p
                  data-testid="change-pg-repack-draft-notice"
                  className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-[11px] text-cyan-900 dark:text-cyan-200"
                >
                  {t("pgRepackDraftNotice", {
                    target: initialDraft.repackTarget,
                  })}
                </p>
              ) : hasInitialRepackDraft && executionKind === "managed_sql" ? (
                <p
                  data-testid="change-pg-repack-draft-cleared-notice"
                  className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                >
                  {t("pgRepackDraftClearedNotice")}
                </p>
              ) : null}
              {executionKind === "manual" &&
              (initialDraft?.database || initialDraft?.inventoryLabel) ? (
                <p
                  data-testid="change-manual-db-context-notice"
                  className="rounded-md border border-border bg-muted/30 px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                >
                  {initialDraft.database
                    ? initialDraft.inventoryLabel &&
                      initialDraft.inventoryLabel !== initialDraft.database
                      ? t("manualCatalogDbWithResourceNotice", {
                          database: initialDraft.database,
                          resource: initialDraft.inventoryLabel,
                        })
                      : t("manualCatalogDbNotice", {
                          database: initialDraft.database,
                        })
                    : t("manualCatalogDbUnknownNotice", {
                        resource: initialDraft.inventoryLabel ?? "",
                      })}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            {!editing && initialDraft?.sql ? (
              <p
                data-testid="change-ai-sql-draft-notice"
                className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
              >
                {t("aiSqlDraftNotice")}
              </p>
            ) : null}
            {!editing && draftDescriptionTruncated ? (
              <p
                role="status"
                data-testid="change-ai-sql-truncated-notice"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
              >
                {t("aiSqlDraftTruncatedNotice", {
                  max: CHANGE_DESCRIPTION_MAX_CHARS,
                })}
              </p>
            ) : null}
            <label
              htmlFor="change-description"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.description")}
            </label>
            <Textarea
              id="change-description"
              data-testid="change-description-input"
              value={description}
              onChange={(e) => {
                const nextDescription = e.target.value;
                setDescription(nextDescription);
                if (
                  hasInitialRepackDraft &&
                  nextDescription.trim() !== initialRepackDescriptionRef.current
                ) {
                  setRepackDraftInvalidated(true);
                }
              }}
              placeholder={t("placeholders.description")}
              rows={3}
              disabled={submitting}
            />
          </div>

          {!editing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="change-env"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.environment")}
                </label>
                <select
                  id="change-env"
                  data-testid="change-environment-select"
                  value={scopeEnvironmentId}
                  onChange={(e) => {
                    const nextEnv = e.target.value;
                    setScopeEnvironmentId(nextEnv);
                    setRemoteResources([]);
                    if (nextEnv && selectedResource) {
                      const nextEnvNum = Number(nextEnv);
                      if (
                        selectedResource.environmentId !== undefined &&
                        selectedResource.environmentId !== nextEnvNum
                      ) {
                        setResourceId("");
                        setSelectedResourceRecord(null);
                        if (hasInitialRepackDraft) {
                          setRepackDraftInvalidated(true);
                        }
                      }
                    }
                  }}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  <option value="">{t("options.unscoped")}</option>
                  {environments.map((env) => (
                    <option key={env.id} value={String(env.id)}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-team"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.team")}
                </label>
                <select
                  id="change-team"
                  data-testid="change-team-select"
                  value={owningTeamId}
                  onChange={(e) => setOwningTeamId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  <option value="">{t("options.noTeam")}</option>
                  {teams.map((team) => (
                    <option key={team.id} value={String(team.id)}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-resource"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.resource")}
                </label>
                <div className="flex items-center gap-1">
                  <Popover
                    open={resourcePickerOpen}
                    onOpenChange={setResourcePickerOpen}
                  >
                    <PopoverTrigger
                      render={
                        <Button
                          id="change-resource"
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-expanded={resourcePickerOpen}
                          data-testid="change-resource-select"
                          disabled={submitting}
                          className="h-9 w-full justify-between px-2.5 text-sm font-normal"
                        />
                      }
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        {selectedResource ? (
                          <>
                            {selectedResource.resourceType ===
                            "database_instance" ? (
                              <Database
                                className="size-3.5 shrink-0 text-primary"
                                aria-hidden
                              />
                            ) : null}
                            <span className="truncate">
                              {selectedResource.displayName ||
                                selectedResource.name}
                            </span>
                          </>
                        ) : isResolvingSelectedResource ? (
                          <span
                            data-testid="change-resource-resolving"
                            className="inline-flex items-center gap-1.5 font-mono text-foreground"
                          >
                            <Loader2
                              className="size-3 shrink-0 animate-spin text-muted-foreground"
                              aria-hidden
                            />
                            <span>#{resourceId}</span>
                          </span>
                        ) : resourceId ? (
                          <span
                            data-testid="change-resource-unresolved-label"
                            className="inline-flex items-center gap-1.5 truncate font-mono text-amber-800 dark:text-amber-300"
                          >
                            <AlertTriangle
                              className="size-3.5 shrink-0"
                              aria-hidden
                            />
                            <span className="truncate">
                              {t("unresolvedResourceLabel", { id: resourceId })}
                            </span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            {isSqlChangeType
                              ? t("placeholders.searchDatabaseResource")
                              : t("options.noResource")}
                          </span>
                        )}
                      </span>
                      <ChevronsUpDown
                        className="ml-1.5 size-3.5 shrink-0 opacity-50"
                        aria-hidden
                      />
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      sideOffset={4}
                      className="w-[320px] p-0"
                    >
                      <Command shouldFilter={false}>
                        <CommandInput
                          data-testid="change-resource-search-input"
                          placeholder={
                            isSqlChangeType
                              ? t("placeholders.searchDatabaseResource")
                              : t("placeholders.searchResource")
                          }
                          value={resourceQuery}
                          onValueChange={handleResourceQueryChange}
                        />
                        <CommandList>
                          {resourceSearching ? (
                            <div className="flex items-center gap-2 border-b border-border/50 px-3 py-1.5 text-xs text-muted-foreground">
                              <Loader2 className="size-3 animate-spin" />
                              <span>{tRoot("common.loading")}</span>
                            </div>
                          ) : null}
                          <CommandEmpty>
                            {tRoot("common.noResults")}
                          </CommandEmpty>
                          <CommandGroup>
                            <CommandItem
                              value="__none__"
                              onSelect={() => {
                                setResourceId("");
                                setSelectedResourceRecord(null);
                                if (hasInitialRepackDraft) {
                                  setRepackDraftInvalidated(true);
                                }
                                setResourcePickerOpen(false);
                              }}
                            >
                              <Check
                                className={cn(
                                  "mr-1.5 size-3.5",
                                  resourceId === ""
                                    ? "opacity-100"
                                    : "opacity-0",
                                )}
                              />
                              <span className="text-muted-foreground">
                                {t("options.noResource")}
                              </span>
                            </CommandItem>
                            {allCandidateResources.map((res) => (
                              <CommandItem
                                key={res.id}
                                value={String(res.id)}
                                data-testid={`change-resource-option-${res.id}`}
                                onSelect={() => {
                                  const nextResourceId = String(res.id);
                                  if (
                                    hasInitialRepackDraft &&
                                    nextResourceId !==
                                      String(initialRepackResourceId ?? "")
                                  ) {
                                    setRepackDraftInvalidated(true);
                                  }
                                  setResourceId(nextResourceId);
                                  setSelectedResourceRecord(res);
                                  if (!scopeEnvironmentId && res.environmentId) {
                                    setScopeEnvironmentId(
                                      String(res.environmentId),
                                    );
                                  }
                                  setResourcePickerOpen(false);
                                }}
                              >
                                <Check
                                  className={cn(
                                    "mr-1.5 size-3.5 shrink-0",
                                    resourceId === String(res.id)
                                      ? "opacity-100"
                                      : "opacity-0",
                                  )}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-medium">
                                    {res.displayName || res.name}
                                  </div>
                                  <div className="truncate text-[11px] text-muted-foreground">
                                    {localizeResourceType(
                                      res.resourceType,
                                      tRoot,
                                    )}
                                    {res.resourceSubtype
                                      ? ` · ${res.resourceSubtype}`
                                      : ""}
                                  </div>
                                </div>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  {resourceId ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("options.noResource")}
                      disabled={submitting}
                      onClick={() => {
                        setResourceId("");
                        setSelectedResourceRecord(null);
                        setResolvingResourceId(null);
                        setUnresolvedResourceId(null);
                        if (hasInitialRepackDraft) {
                          setRepackDraftInvalidated(true);
                        }
                      }}
                    >
                      <X className="size-3.5" aria-hidden />
                    </Button>
                  ) : null}
                </div>
                {isUnresolvedSelectedResource ? (
                  <p
                    role="alert"
                    data-testid="change-resource-unresolved-warning"
                    className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden
                    />
                    <span>
                      {t("unresolvedResourceWarning", { id: resourceId })}
                    </span>
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-incident"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.linkedIncidentId")}
                </label>
                <Input
                  id="change-incident"
                  data-testid="change-incident-input"
                  type="number"
                  min={1}
                  value={linkedIncidentId}
                  onChange={(e) => setLinkedIncidentId(e.target.value)}
                  placeholder={t("placeholders.linkedIncidentId")}
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="change-planned-start"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.plannedStartLocal", { tz: localTzLabel })}
                </label>
                <Input
                  id="change-planned-start"
                  data-testid="change-planned-start-input"
                  type="datetime-local"
                  value={plannedStartLocal}
                  onChange={(e) => {
                    userTouchedStartRef.current = true;
                    setPlannedStartLocal(e.target.value);
                  }}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-planned-end"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.plannedEndLocal", { tz: localTzLabel })}
                </label>
                <Input
                  id="change-planned-end"
                  data-testid="change-planned-end-input"
                  type="datetime-local"
                  value={plannedEndLocal}
                  onChange={(e) => {
                    userTouchedEndRef.current = true;
                    setPlannedEndLocal(e.target.value);
                  }}
                  disabled={submitting}
                />
              </div>
            </div>
            <p
              data-testid="change-timezone-hint"
              className="text-[11px] text-muted-foreground"
            >
              {t("localTimeHint", { tz: localTzLabel })}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="change-rollback"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.rollbackPlan")}
            </label>
            <Textarea
              id="change-rollback"
              data-testid="change-rollback-input"
              value={rollbackPlan}
              onChange={(e) => setRollbackPlan(e.target.value)}
              placeholder={t("placeholders.rollbackPlan")}
              rows={2}
              disabled={submitting}
            />
          </div>

          {formError ? (
            <p
              role="alert"
              data-testid="change-form-error"
              className="text-xs font-medium text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => handleDialogOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="change-form-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={editing ? t("saveChanges") : t("createDraft")}
                pendingLabel={t("saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
