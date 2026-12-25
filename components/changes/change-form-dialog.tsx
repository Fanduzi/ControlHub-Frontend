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
  type ChangeDraftSource,
  type PendingArchivePlanDraft,
  type PendingGhostCleanupPlanDraft,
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
import {
  MAX_SQL_PRECHECK_BYTES,
  type SQLPrecheckEngine,
} from "@/types/change-sql-precheck";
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

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function derivePrecheckEngine(
  resource: Resource | null | undefined,
  hint?: string | null,
): SQLPrecheckEngine {
  const candidates = [resource?.resourceSubtype, hint];
  for (const raw of candidates) {
    const normalized = (raw ?? "").trim().toLowerCase();
    if (!normalized) continue;
    if (normalized.includes("postgres") || normalized === "pg") {
      return "postgresql";
    }
    if (normalized.includes("tidb")) {
      return "tidb";
    }
    if (
      normalized.includes("mysql") ||
      normalized.includes("mariadb") ||
      normalized.includes("percona")
    ) {
      return "mysql";
    }
  }
  return "mysql";
}

export type ChangeFormInitialDraft = {
  title?: string;
  description?: string;
  descriptionTruncated?: boolean;
  source?: ChangeDraftSource;
  engine?: string;
  changeType?: ChangeType;
  executionKind?: ChangeExecutionKind;
  executionMode?: SQLExecMode;
  repackTarget?: string;
  archiveDraft?: PendingArchivePlanDraft;
  ghostCleanupDraft?: PendingGhostCleanupPlanDraft;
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
      archiveDraft?: PendingArchivePlanDraft;
      ghostCleanupDraft?: PendingGhostCleanupPlanDraft;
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
  const [sqlEngine, setSqlEngine] = useState<SQLPrecheckEngine>("mysql");
  const [sqlScript, setSqlScript] = useState("");
  const [sqlDatabase, setSqlDatabase] = useState("");
  const [sqlSchema, setSqlSchema] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [repackDraftInvalidated, setRepackDraftInvalidated] = useState(false);
  const [archiveDraftInvalidated, setArchiveDraftInvalidated] = useState(false);
  const [ghostCleanupDraftInvalidated, setGhostCleanupDraftInvalidated] =
    useState(false);
  const openTokenRef = useRef(0);
  const initialRepackSqlRef = useRef("");
  const initialDraftDatabaseRef = useRef("");
  const initialDraftSchemaRef = useRef("");
  const initialDraftEngineRef = useRef<SQLPrecheckEngine | null>(null);
  const userTouchedExecKindRef = useRef(false);
  const userTouchedSqlEngineRef = useRef(false);
  const userTouchedEnvRef = useRef(false);
  const userTouchedStartRef = useRef(false);
  const userTouchedEndRef = useRef(false);
  const resourceSearchAbortRef = useRef<AbortController | null>(null);
  const resourceSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const localTzLabel = useMemo(() => getBrowserTimeZoneLabel(), []);
  const isSqlChangeType =
    changeType === "database_ddl" || changeType === "database_dml";
  const hasCompiledPlans = Boolean(
    editing &&
      (editing.latestSqlExecutionPlan || editing.approvedSqlExecutionPlanId),
  );
  const isChangeTypeLockedToSql = Boolean(
    editing &&
      hasCompiledPlans &&
      (editing.executionKind ?? "manual") === "managed_sql",
  );
  const sqlByteCount = useMemo(() => utf8ByteLength(sqlScript), [sqlScript]);
  const sqlBytesExceeded = sqlByteCount > MAX_SQL_PRECHECK_BYTES;

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    userTouchedExecKindRef.current = false;
    userTouchedSqlEngineRef.current = false;
    userTouchedEnvRef.current = false;
    userTouchedStartRef.current = false;
    userTouchedEndRef.current = false;
    setResourcePickerOpen(false);
    setResourceQuery("");
    setRemoteResources([]);
    setResolvingResourceId(null);
    setUnresolvedResourceId(null);
    setDraftDescriptionTruncated(false);
    setRepackDraftInvalidated(false);
    setArchiveDraftInvalidated(false);
    setGhostCleanupDraftInvalidated(false);
    initialRepackSqlRef.current = "";
    initialDraftDatabaseRef.current = "";
    initialDraftSchemaRef.current = "";
    initialDraftEngineRef.current = null;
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
      setSqlEngine("mysql");
      setSqlScript("");
      setSqlDatabase("");
      setSqlSchema("");
    } else {
      const now = new Date();
      const start = new Date(now.getTime() + 60 * 60 * 1000);
      const end = new Date(now.getTime() + 3 * 60 * 60 * 1000);
      const initialSql = (
        initialDraft?.sql ??
        (initialDraft?.executionMode === "pg_repack"
          ? initialDraft?.description
          : "") ??
        ""
      )
        .replace(/\r\n?/g, "\n")
        .trim();
      const initialResource = initialDraft?.resourceId
        ? (resources.find((r) => r.id === initialDraft.resourceId) ?? null)
        : null;
      const rawDraftDesc =
        initialDraft?.description ??
        (initialSql
          ? initialDraft?.title?.trim() ||
            (initialDraft?.source === "pg_advisor"
              ? t("defaultDescriptionPgAdvisor")
              : initialDraft?.source === "query_workbench"
                ? t("defaultDescriptionWorkbench")
                : initialDraft?.source === "health_profile"
                  ? t("defaultDescriptionHealthProfile")
                  : t("defaultDescriptionAi"))
          : "");
      const boundedDesc = rawDraftDesc
        ? boundChangeDescriptionDraft(rawDraftDesc)
        : { text: "", truncated: false, originalLength: 0 };
      setTitle(initialDraft?.title ?? "");
      setDescription(boundedDesc.text);
      initialRepackSqlRef.current = initialSql;
      setDraftDescriptionTruncated(
        Boolean(initialDraft?.descriptionTruncated || boundedDesc.truncated),
      );
      setChangeType(initialDraft?.changeType ?? "deployment");
      setExecutionKind(initialDraft?.executionKind ?? "manual");
      setRiskLevel("medium");
      setScopeEnvironmentId(
        initialResource?.environmentId
          ? String(initialResource.environmentId)
          : "",
      );
      setOwningTeamId("");
      setResourceId(initialDraft?.resourceId ? String(initialDraft.resourceId) : "");
      setSelectedResourceRecord(initialResource);
      setLinkedIncidentId("");
      setPlannedStartLocal(isoToLocalDateTimeInput(start.toISOString()));
      setPlannedEndLocal(isoToLocalDateTimeInput(end.toISOString()));
      setRollbackPlan("");
      setSqlScript(initialSql);
      const resolvedInitialEngine = derivePrecheckEngine(
        initialResource,
        initialDraft?.engine ??
          (initialDraft?.source === "pg_advisor" ||
          initialDraft?.executionMode === "pg_repack"
            ? "postgresql"
            : null),
      );
      setSqlEngine(resolvedInitialEngine);
      const initialDb = (initialDraft?.database ?? "").trim();
      const initialSc = (initialDraft?.schema ?? "").trim();
      initialDraftDatabaseRef.current = initialDb;
      initialDraftSchemaRef.current = initialSc;
      initialDraftEngineRef.current = initialDraft?.engine
        ? resolvedInitialEngine
        : null;
      setSqlDatabase(initialDraft?.database ?? "");
      setSqlSchema(initialDraft?.schema ?? "");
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

  // Auto-sync scopeEnvironmentId & sqlEngine from resolved selectedResource when unset/untouched.
  useEffect(() => {
    if (!open || editing || !selectedResource) return;
    if (
      !scopeEnvironmentId &&
      !userTouchedEnvRef.current &&
      selectedResource.environmentId
    ) {
      setScopeEnvironmentId(String(selectedResource.environmentId));
    }
    if (!userTouchedSqlEngineRef.current && selectedResource.resourceSubtype) {
      setSqlEngine(derivePrecheckEngine(selectedResource, initialDraft?.engine));
    }
  }, [open, editing, selectedResource, scopeEnvironmentId, initialDraft?.engine]);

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
  const hasInitialArchiveDraft =
    !editing &&
    initialDraft?.executionMode === "throttled_archive" &&
    Boolean(initialDraft?.archiveDraft);
  const hasInitialGhostCleanupDraft =
    !editing &&
    initialDraft?.executionMode === "ghost_orphan_cleanup" &&
    Boolean(initialDraft?.ghostCleanupDraft);
  const initialRepackResourceId =
    typeof initialDraft?.resourceId === "number" &&
    Number.isSafeInteger(initialDraft.resourceId) &&
    initialDraft.resourceId > 0
      ? initialDraft.resourceId
      : null;
  const normalizedCurrentSql = sqlScript.replace(/\r\n?/g, "\n").trim();
  const isPgRepackDraftActive =
    hasInitialRepackDraft &&
    !repackDraftInvalidated &&
    executionKind === "managed_sql" &&
    changeType === "database_ddl" &&
    initialRepackResourceId !== null &&
    resourceId === String(initialRepackResourceId) &&
    Boolean(initialDraft?.repackTarget?.trim()) &&
    (initialRepackSqlRef.current === "" ||
      normalizedCurrentSql === initialRepackSqlRef.current);

  const isArchiveDraftActive =
    hasInitialArchiveDraft &&
    !archiveDraftInvalidated &&
    executionKind === "managed_sql" &&
    changeType === "database_dml" &&
    initialRepackResourceId !== null &&
    resourceId === String(initialRepackResourceId) &&
    (initialRepackSqlRef.current === "" ||
      normalizedCurrentSql === initialRepackSqlRef.current) &&
    (initialDraftDatabaseRef.current === "" ||
      sqlDatabase.trim() === initialDraftDatabaseRef.current) &&
    (sqlEngine !== "postgresql" ||
      initialDraftSchemaRef.current === "" ||
      sqlSchema.trim() === initialDraftSchemaRef.current) &&
    (initialDraftEngineRef.current === null ||
      sqlEngine === initialDraftEngineRef.current);

  const isGhostCleanupDraftActive =
    hasInitialGhostCleanupDraft &&
    !ghostCleanupDraftInvalidated &&
    executionKind === "managed_sql" &&
    changeType === "database_ddl" &&
    sqlEngine === "mysql" &&
    initialRepackResourceId !== null &&
    resourceId === String(initialRepackResourceId) &&
    (initialRepackSqlRef.current === "" ||
      normalizedCurrentSql === initialRepackSqlRef.current) &&
    (initialDraftDatabaseRef.current === "" ||
      sqlDatabase.trim() === initialDraftDatabaseRef.current);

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
    const normalizedSql = sqlScript.replace(/\r\n?/g, "\n").trim();
    if (!editing && isSqlChangeType && normalizedSql && sqlBytesExceeded) {
      setFormError(t("validation.sqlTooLarge"));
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
        const parsedResId = resourceId ? Number(resourceId) : null;
        const prevResId = editing.resourceId ?? null;
        const resourceChanged = parsedResId !== prevResId;
        const prevExecKind = editing.executionKind ?? "manual";
        const effectiveExecutionKind: ChangeExecutionKind = isSqlChangeType
          ? submitExecutionKind
          : "manual";
        const execKindChanged = effectiveExecutionKind !== prevExecKind;
        const updated = await patchChange(editing.id, {
          title: title.trim(),
          description: normalizedDescription,
          changeType,
          riskLevel,
          ...(!hasCompiledPlans && execKindChanged
            ? { executionKind: effectiveExecutionKind }
            : {}),
          ...(!hasCompiledPlans && resourceChanged
            ? parsedResId
              ? { resourceId: parsedResId }
              : { clearResourceId: true }
            : {}),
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
        const parsedResourceId = resourceId ? Number(resourceId) : null;
        const trimmedSqlDatabase = sqlDatabase.trim();
        const shouldAttachExplicitPrecheckTarget =
          Boolean(parsedResourceId) &&
          !(sqlEngine === "postgresql" && !trimmedSqlDatabase);
        const created = await createChange({
          title: title.trim(),
          description: normalizedDescription,
          changeType,
          ...(isSqlChangeType ? { executionKind: submitExecutionKind } : {}),
          riskLevel,
          scopeEnvironmentId: scopeEnvironmentId
            ? Number(scopeEnvironmentId)
            : null,
          owningTeamId: owningTeamId ? Number(owningTeamId) : null,
          resourceId: parsedResourceId,
          linkedIncidentId:
            parsedIncident &&
            Number.isSafeInteger(parsedIncident) &&
            parsedIncident > 0
              ? parsedIncident
              : null,
          plannedStartAt: startIso,
          plannedEndAt: endIso,
          rollbackPlan: rollbackPlan.trim() || null,
          ...(isSqlChangeType && normalizedSql
            ? {
                sqlPrecheck: {
                  engine: sqlEngine,
                  sql: normalizedSql,
                  ...(shouldAttachExplicitPrecheckTarget && parsedResourceId
                    ? { targetResourceId: parsedResourceId }
                    : {}),
                  ...(trimmedSqlDatabase
                    ? { database: trimmedSqlDatabase }
                    : {}),
                  ...(sqlEngine === "postgresql" && sqlSchema.trim()
                    ? { schema: sqlSchema.trim() }
                    : {}),
                },
              }
            : {}),
        });
        if (openTokenRef.current !== attemptToken) return;
        const preserveRepackDraft =
          isPgRepackDraftActive &&
          created.resourceId === initialRepackResourceId;
        const preserveArchiveDraft =
          isArchiveDraftActive &&
          created.resourceId === initialRepackResourceId &&
          Boolean(initialDraft?.archiveDraft);
        const preserveGhostCleanupDraft =
          isGhostCleanupDraftActive &&
          created.resourceId === initialRepackResourceId &&
          Boolean(initialDraft?.ghostCleanupDraft);
        onSaved(created, "created", {
          executionKind: submitExecutionKind,
          ...(preserveRepackDraft
            ? {
                executionMode: "pg_repack",
                ...(initialDraft?.repackTarget
                  ? { repackTarget: initialDraft.repackTarget }
                  : {}),
                ...(sqlDatabase.trim() || initialDraft?.database
                  ? { database: sqlDatabase.trim() || initialDraft?.database }
                  : {}),
                ...(sqlSchema.trim() || initialDraft?.schema
                  ? { schema: sqlSchema.trim() || initialDraft?.schema }
                  : {}),
              }
            : preserveArchiveDraft && initialDraft?.archiveDraft
              ? {
                  executionMode: "throttled_archive",
                  archiveDraft: initialDraft.archiveDraft,
                  ...(sqlDatabase.trim() || initialDraft?.database
                    ? { database: sqlDatabase.trim() || initialDraft?.database }
                    : {}),
                  ...(sqlSchema.trim() || initialDraft?.schema
                    ? { schema: sqlSchema.trim() || initialDraft?.schema }
                    : {}),
                }
              : preserveGhostCleanupDraft && initialDraft?.ghostCleanupDraft
                ? {
                    executionMode: "ghost_orphan_cleanup",
                    ghostCleanupDraft: initialDraft.ghostCleanupDraft,
                    ...(sqlDatabase.trim() || initialDraft?.database
                      ? {
                          database:
                            sqlDatabase.trim() || initialDraft?.database,
                        }
                      : {}),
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
                  const nextIsSql =
                    nextType === "database_dml" || nextType === "database_ddl";
                  if (isChangeTypeLockedToSql && !nextIsSql) {
                    return;
                  }
                  setChangeType(nextType);
                  if (!nextIsSql) {
                    setExecutionKind("manual");
                  } else if (!editing && !userTouchedExecKindRef.current) {
                    setExecutionKind("managed_sql");
                  }
                }}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {CHANGE_TYPES.map((item) => {
                  const lockedOut =
                    isChangeTypeLockedToSql &&
                    item !== "database_ddl" &&
                    item !== "database_dml";
                  return (
                    <option key={item} value={item} disabled={lockedOut}>
                      {tTypes(item)}
                    </option>
                  );
                })}
              </select>
              {isChangeTypeLockedToSql ? (
                <p
                  data-testid="change-type-compiled-plan-lock-hint"
                  className="text-[11px] text-muted-foreground"
                >
                  {t("changeTypeLockedByPlanHint")}
                </p>
              ) : null}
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

          {!editing || isSqlChangeType ? (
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
                disabled={submitting || hasCompiledPlans}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                <option value="manual">{t("options.executionManual")}</option>
                <option value="managed_sql">
                  {t("options.executionManagedSql")}
                </option>
              </select>
              {editing && hasCompiledPlans ? (
                <p className="text-[11px] text-muted-foreground">
                  {t("compiledPlanLockHint")}
                </p>
              ) : null}
              {!editing ? (
                isPgRepackDraftActive && initialDraft?.repackTarget ? (
                  <p
                    data-testid="change-pg-repack-draft-notice"
                    className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-[11px] text-cyan-900 dark:text-cyan-200"
                  >
                    {t("pgRepackDraftNotice", {
                      target: initialDraft.repackTarget,
                    })}
                  </p>
                ) : isArchiveDraftActive && initialDraft?.archiveDraft ? (
                  <p
                    data-testid="change-archive-draft-notice"
                    className="rounded-md border border-purple-500/40 bg-purple-500/10 px-2.5 py-1.5 font-mono text-[11px] text-purple-900 dark:text-purple-200"
                  >
                    {t("maintenanceArchiveDraftNotice", {
                      table: initialDraft.archiveDraft.tableName,
                    })}
                  </p>
                ) : isGhostCleanupDraftActive &&
                  initialDraft?.ghostCleanupDraft ? (
                  <p
                    data-testid="change-ghost-cleanup-draft-notice"
                    className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-900 dark:text-rose-200"
                  >
                    {t("maintenanceGhostCleanupDraftNotice", {
                      count: initialDraft.ghostCleanupDraft.tables.length,
                    })}
                  </p>
                ) : hasInitialRepackDraft && executionKind === "managed_sql" ? (
                  <p
                    data-testid="change-pg-repack-draft-cleared-notice"
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                  >
                    {t("pgRepackDraftClearedNotice")}
                  </p>
                ) : hasInitialArchiveDraft && executionKind === "managed_sql" ? (
                  <p
                    data-testid="change-archive-draft-cleared-notice"
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                  >
                    {t("maintenanceArchiveDraftClearedNotice")}
                  </p>
                ) : hasInitialGhostCleanupDraft &&
                  executionKind === "managed_sql" ? (
                  <p
                    data-testid="change-ghost-cleanup-draft-cleared-notice"
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                  >
                    {t("maintenanceGhostCleanupDraftClearedNotice")}
                  </p>
                ) : executionKind === "manual" &&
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
                ) : initialDraft?.sql ? (
                  initialDraft.source === "pg_advisor" ? (
                    <p
                      data-testid="change-pg-advisor-draft-notice"
                      className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-900 dark:text-cyan-200"
                    >
                      {t("pgAdvisorDraftNotice")}
                    </p>
                  ) : initialDraft.source === "query_workbench" ? (
                    <p
                      data-testid="change-workbench-sql-draft-notice"
                      className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                    >
                      {t("workbenchSqlDraftNotice")}
                    </p>
                  ) : initialDraft.source === "health_profile" ? (
                    <p
                      data-testid="change-health-profile-draft-notice"
                      className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                    >
                      {t("healthProfileDraftNotice")}
                    </p>
                  ) : (
                    <p
                      data-testid="change-ai-sql-draft-notice"
                      className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                    >
                      {t("aiSqlDraftNotice")}
                    </p>
                  )
                ) : executionKind === "managed_sql" ? (
                  <p
                    data-testid="change-managed-sql-draft-hint"
                    className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                  >
                    {t("managedSqlDraftHint")}
                  </p>
                ) : null
              ) : null}
            </div>
          ) : null}

          {!editing && isSqlChangeType ? (
            <div
              data-testid="change-sql-authoring-section"
              className="space-y-3 rounded-lg border border-border bg-muted/20 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">
                  {t("sqlSectionTitle")}
                </p>
                <span className="text-[11px] text-muted-foreground">
                  {t("sqlSectionHint")}
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="change-sql-engine"
                    className="text-[11px] font-medium text-foreground"
                  >
                    {t("fields.sqlEngine")}
                  </label>
                  <select
                    id="change-sql-engine"
                    data-testid="change-sql-engine-select"
                    value={sqlEngine}
                    onChange={(e) => {
                      userTouchedSqlEngineRef.current = true;
                      const next = e.target.value as SQLPrecheckEngine;
                      setSqlEngine(next);
                      if (next !== "postgresql") setSqlSchema("");
                      if (
                        hasInitialArchiveDraft &&
                        initialDraftEngineRef.current !== null &&
                        next !== initialDraftEngineRef.current
                      ) {
                        setArchiveDraftInvalidated(true);
                      }
                      if (hasInitialGhostCleanupDraft && next !== "mysql") {
                        setGhostCleanupDraftInvalidated(true);
                      }
                    }}
                    disabled={submitting}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="mysql">MySQL</option>
                    <option value="tidb">TiDB</option>
                    <option value="postgresql">PostgreSQL</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="change-sql-database"
                    className="text-[11px] font-medium text-foreground"
                  >
                    {t("fields.sqlDatabase")}
                  </label>
                  <Input
                    id="change-sql-database"
                    data-testid="change-sql-database-input"
                    value={sqlDatabase}
                    onChange={(e) => {
                      const nextDb = e.target.value;
                      setSqlDatabase(nextDb);
                      if (
                        hasInitialArchiveDraft &&
                        initialDraftDatabaseRef.current &&
                        nextDb.trim() !== initialDraftDatabaseRef.current
                      ) {
                        setArchiveDraftInvalidated(true);
                      }
                      if (
                        hasInitialGhostCleanupDraft &&
                        initialDraftDatabaseRef.current &&
                        nextDb.trim() !== initialDraftDatabaseRef.current
                      ) {
                        setGhostCleanupDraftInvalidated(true);
                      }
                    }}
                    placeholder={t("placeholders.sqlDatabase")}
                    className="h-8 text-xs"
                    disabled={submitting}
                  />
                </div>
                {sqlEngine === "postgresql" ? (
                  <div className="space-y-1">
                    <label
                      htmlFor="change-sql-schema"
                      className="text-[11px] font-medium text-foreground"
                    >
                      {t("fields.sqlSchema")}
                    </label>
                    <Input
                      id="change-sql-schema"
                      data-testid="change-sql-schema-input"
                      value={sqlSchema}
                      onChange={(e) => {
                        const nextSchema = e.target.value;
                        setSqlSchema(nextSchema);
                        if (
                          hasInitialArchiveDraft &&
                          initialDraftSchemaRef.current &&
                          nextSchema.trim() !== initialDraftSchemaRef.current
                        ) {
                          setArchiveDraftInvalidated(true);
                        }
                      }}
                      placeholder={t("placeholders.sqlSchema")}
                      className="h-8 text-xs"
                      disabled={submitting}
                    />
                  </div>
                ) : null}
              </div>
              {sqlEngine === "postgresql" &&
              Boolean(resourceId) &&
              !sqlDatabase.trim() ? (
                <p
                  data-testid="change-sql-pg-static-only-hint"
                  className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                >
                  {t("pgStaticPrecheckHint")}
                </p>
              ) : null}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="change-sql-script"
                    className="font-medium text-foreground"
                  >
                    {t("fields.sqlScript")}
                  </label>
                  <span
                    className={
                      sqlBytesExceeded
                        ? "font-medium tabular-nums text-destructive"
                        : "tabular-nums text-muted-foreground"
                    }
                  >
                    {sqlByteCount.toLocaleString()} /{" "}
                    {MAX_SQL_PRECHECK_BYTES.toLocaleString()} B
                  </span>
                </div>
                <Textarea
                  id="change-sql-script"
                  data-testid="change-sql-input"
                  value={sqlScript}
                  onChange={(e) => {
                    const nextSql = e.target.value;
                    setSqlScript(nextSql);
                    const normalizedNext = nextSql
                      .replace(/\r\n?/g, "\n")
                      .trim();
                    if (
                      initialRepackSqlRef.current &&
                      normalizedNext !== initialRepackSqlRef.current
                    ) {
                      if (hasInitialRepackDraft) {
                        setRepackDraftInvalidated(true);
                      }
                      if (hasInitialArchiveDraft) {
                        setArchiveDraftInvalidated(true);
                      }
                      if (hasInitialGhostCleanupDraft) {
                        setGhostCleanupDraftInvalidated(true);
                      }
                    }
                  }}
                  placeholder={t("placeholders.sqlScript")}
                  rows={4}
                  className="font-mono text-xs"
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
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
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("placeholders.description")}
              rows={3}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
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
                  userTouchedEnvRef.current = true;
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
                      if (hasInitialArchiveDraft) {
                        setArchiveDraftInvalidated(true);
                      }
                      if (hasInitialGhostCleanupDraft) {
                        setGhostCleanupDraftInvalidated(true);
                      }
                    }
                  }
                }}
                disabled={submitting || Boolean(editing)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">{t("options.unscoped")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 space-y-1.5">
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
                disabled={submitting || Boolean(editing)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">{t("options.noTeam")}</option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor="change-resource"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.resource")}
              </label>
              <div className="flex w-full min-w-0 items-center gap-1">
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
                        disabled={submitting || hasCompiledPlans}
                        className="h-9 min-w-0 flex-1 justify-between px-2.5 text-sm font-normal"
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
                                if (hasInitialArchiveDraft) {
                                  setArchiveDraftInvalidated(true);
                                }
                                if (hasInitialGhostCleanupDraft) {
                                  setGhostCleanupDraftInvalidated(true);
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
                                    nextResourceId !==
                                    String(initialRepackResourceId ?? "")
                                  ) {
                                    if (hasInitialRepackDraft) {
                                      setRepackDraftInvalidated(true);
                                    }
                                    if (hasInitialArchiveDraft) {
                                      setArchiveDraftInvalidated(true);
                                    }
                                    if (hasInitialGhostCleanupDraft) {
                                      setGhostCleanupDraftInvalidated(true);
                                    }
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
                      data-testid="change-resource-clear"
                      className="shrink-0"
                      aria-label={t("options.noResource")}
                      disabled={submitting || hasCompiledPlans}
                      onClick={() => {
                        setResourceId("");
                        setSelectedResourceRecord(null);
                        setResolvingResourceId(null);
                        setUnresolvedResourceId(null);
                        if (hasInitialRepackDraft) {
                          setRepackDraftInvalidated(true);
                        }
                        if (hasInitialArchiveDraft) {
                          setArchiveDraftInvalidated(true);
                        }
                        if (hasInitialGhostCleanupDraft) {
                          setGhostCleanupDraftInvalidated(true);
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

              <div className="min-w-0 space-y-1.5">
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
                  disabled={submitting || Boolean(editing)}
                />
              </div>
            </div>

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
