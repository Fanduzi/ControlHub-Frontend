"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Cpu, FileCheck2, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  ARCHIVE_WHERE_MAX_UTF8_BYTES,
  clearPendingSqlExecPlanDraft,
  readPendingSqlExecPlanDraft,
  utf8ByteLength,
  type PendingSqlExecPlanDraft,
} from "@/lib/byoa-sql-handoff";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { useSearchParams } from "@/lib/router";
import { ApiError } from "@/services/api-client";
import { listChangeSqlPrechecks } from "@/services/change-sql-prechecks";
import {
  compileChangeSQLExecutionPlan,
  listDBExecutionCredentials,
  listScopedDBExecutionCredentials,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import type { ChangeRequest, ChangeType } from "@/types/change";
import {
  getCompatibleModesForEngine,
  isDmlExecutionMode,
  SQL_EXEC_MODES,
  type ChangeSQLExecutionPlan,
  type ChangeSQLExecutionPlanCreateRequest,
  type ScopedDBExecCredential,
  type SQLExecArchiveAction,
  type SQLExecGhostOrphanTableRef,
  type SQLExecLagCheckMode,
  type SQLExecMode,
} from "@/types/sql-execution";
import { SqlExecPlanBoundsFields } from "./sql-exec-plan-bounds-fields";
import { SqlExecPlanSummary } from "./sql-exec-plan-summary";

export type SqlExecPlanCardProps = {
  change: ChangeRequest;
  plans: readonly ChangeSQLExecutionPlan[];
  plansLoading: boolean;
  canMutate: boolean;
  isAdmin: boolean;
  onPlanCompiled: (plan: ChangeSQLExecutionPlan) => void;
};

function parseOptionalInt(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function isValidSqlExecMode(value: string | null | undefined): value is SQLExecMode {
  return Boolean(
    value && (SQL_EXEC_MODES as readonly string[]).includes(value),
  );
}

type TranslatorFn = {
  (key: string, values?: Record<string, string | number>): string;
  has: (key: string) => boolean;
};

function localizePlanCompileErrorDetail(
  rawMessage: string,
  locale: string,
  t: TranslatorFn,
  tModes: TranslatorFn,
  tArchiveRejections: TranslatorFn,
  tGhostReasons: TranslatorFn,
): string | null {
  const trimmed = rawMessage.trim();
  if (!trimmed || trimmed.startsWith("API request failed")) {
    return null;
  }

  const archiveRejectedMatch = trimmed.match(
    /throttled_archive rejected \(([^)]+)\)/i,
  );
  if (archiveRejectedMatch) {
    const codes = archiveRejectedMatch[1]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const translated = codes.map((code) =>
      tArchiveRejections.has(code)
        ? tArchiveRejections(code)
        : t("rejectionDetails.unknownReason"),
    );
    return t("rejectionDetails.archiveRejected", {
      reasons:
        translated.length > 0
          ? translated.join("; ")
          : t("rejectionDetails.unknownReason"),
    });
  }

  const ghostIneligibleMatch = trimmed.match(
    /orphan table ([^\s]+) is ineligible for cleanup \(([^)]+)\)/i,
  );
  if (ghostIneligibleMatch) {
    const table = ghostIneligibleMatch[1]!;
    const code = ghostIneligibleMatch[2]!.trim();
    const reason = tGhostReasons.has(code)
      ? tGhostReasons(code)
      : t("rejectionDetails.unknownReason");
    return t("rejectionDetails.ghostOrphanIneligible", { table, reason });
  }

  const ghostNotFoundMatch = trimmed.match(
    /orphan table ([^\s]+) was not found on target MySQL instance/i,
  );
  if (ghostNotFoundMatch) {
    return t("rejectionDetails.ghostOrphanNotFound", {
      table: ghostNotFoundMatch[1]!,
    });
  }

  const ghostInvalidTableMatch = trimmed.match(
    /table "([^"]+)" is not a valid gh-ost/i,
  );
  if (ghostInvalidTableMatch) {
    return t("rejectionDetails.ghostInvalidTable", {
      table: ghostInvalidTableMatch[1]!,
    });
  }

  const dbAllowlistMatch = trimmed.match(
    /database "([^"]+)" is not in execution credential allowlist/i,
  );
  if (dbAllowlistMatch) {
    return t("rejectionDetails.databaseNotAllowed", {
      database: dbAllowlistMatch[1]!,
    });
  }

  const modeNotPermittedMatch = trimmed.match(
    /mode "([^"]+)" is not permitted by execution credential/i,
  );
  if (modeNotPermittedMatch) {
    const rawMode = modeNotPermittedMatch[1]!;
    const mode = tModes.has(rawMode) ? tModes(rawMode) : rawMode;
    return t("rejectionDetails.modeNotPermitted", { mode });
  }

  const modeEngineMatch = trimmed.match(
    /execution mode "([^"]+)" is incompatible with engine "([^"]+)"/i,
  );
  if (modeEngineMatch) {
    const rawMode = modeEngineMatch[1]!;
    const mode = tModes.has(rawMode) ? tModes(rawMode) : rawMode;
    return t("rejectionDetails.modeIncompatibleEngine", {
      mode,
      engine: modeEngineMatch[2]!,
    });
  }

  const maxRowsMatch = trimmed.match(
    /maxAffectedRows \((\d+)\) exceeds execution credential limit \((\d+)\)/i,
  );
  if (maxRowsMatch) {
    return t("rejectionDetails.maxRowsExceeded", {
      requested: Number(maxRowsMatch[1]!).toLocaleString(),
      limit: Number(maxRowsMatch[2]!).toLocaleString(),
    });
  }

  const deltaScopeMatch = trimmed.match(
    /rejected by DeltaScope audit policy \((\d+) blocker/i,
  );
  if (deltaScopeMatch) {
    return t("rejectionDetails.deltaScopeRejected", {
      blockers: Number(deltaScopeMatch[1]!),
    });
  }

  if (/sql supplied for throttled_archive must be a matching single-table DELETE/i.test(trimmed)) {
    return t("rejectionDetails.archiveSqlDeleteRequired");
  }

  if (/sql target table does not match archiveOptions\.tableName/i.test(trimmed)) {
    return t("rejectionDetails.archiveSqlTableMismatch");
  }

  if (/execution credential is disabled/i.test(trimmed)) {
    return t("rejectionDetails.credentialDisabled");
  }

  if (locale === "en") {
    return trimmed;
  }
  return null;
}

function localizeCompileErrorDetailsMap(
  details: Record<string, string> | undefined,
  locale: string,
  tArchiveRejections: TranslatorFn,
  tGhostReasons: TranslatorFn,
): Record<string, string> | null {
  if (!details || Object.keys(details).length === 0) return null;
  const out: Record<string, string> = {};
  for (const [field, value] of Object.entries(details)) {
    const trimmed = value.trim();
    if (tArchiveRejections.has(trimmed)) {
      out[field] = tArchiveRejections(trimmed);
    } else if (tGhostReasons.has(trimmed)) {
      out[field] = tGhostReasons(trimmed);
    } else if (locale === "en") {
      out[field] = trimmed;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function defaultSqlExecModeForChange(
  changeType: ChangeType,
  engine?: string | null,
  allowedModes?: readonly SQLExecMode[],
): SQLExecMode {
  const normalizedEngine = (engine ?? "").trim().toLowerCase();
  const isDdl = changeType === "database_ddl";
  const preferred: SQLExecMode = isDdl
    ? normalizedEngine === "postgresql"
      ? "pg_safe_ddl"
      : normalizedEngine === "tidb"
        ? "tidb_native_ddl"
        : "mysql_inplace"
    : "dml_single_tx";

  if (!allowedModes || allowedModes.length === 0) {
    return preferred;
  }
  if (allowedModes.includes(preferred)) {
    return preferred;
  }
  const matchingCategory = allowedModes.find((mode) =>
    isDdl ? !isDmlExecutionMode(mode) : isDmlExecutionMode(mode),
  );
  return matchingCategory ?? allowedModes[0]!;
}

export function SqlExecPlanCard({
  change,
  plans,
  plansLoading,
  canMutate,
  isAdmin,
  onPlanCompiled,
}: SqlExecPlanCardProps) {
  const t = useTranslations("sqlExecution.plan");
  const tModes = useTranslations("sqlExecution.modes");
  const tArchiveRejections = useTranslations(
    "dbDiagnostics.maintenance.archive.rejectionReasons",
  );
  const tGhostReasons = useTranslations(
    "dbDiagnostics.maintenance.ghostOrphans.reasons",
  );
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const searchParams = useSearchParams();
  const session = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(session.identity);

  const rawIntendedMode = searchParams.get("intendedMode");
  const lostDraftIntendedMode: SQLExecMode | null =
    searchParams.get("planDraftLost") === "1" &&
    isValidSqlExecMode(rawIntendedMode)
      ? rawIntendedMode
      : null;

  const isDraft = change.status === "draft";
  const latestPrecheck = change.latestSqlPrecheck ?? null;
  const latestPlan = plans[0] ?? null;

  const credsQuery = useQuery({
    queryKey: [
      ...sqlExecutionQueryKeys.scopedCredentials(change.resourceId ?? null),
      isAdmin ? "admin" : "operator",
    ],
    enabled: canMutate && isDraft,
    queryFn: async ({ signal }) => {
      if (typeof listScopedDBExecutionCredentials === "function") {
        try {
          const scoped = await listScopedDBExecutionCredentials(
            change.resourceId ?? undefined,
            { signal },
          );
          if (scoped && Array.isArray(scoped.items)) {
            return { items: scoped.items, fallback404: false };
          }
        } catch (err) {
          const is404 = err instanceof ApiError && err.status === 404;
          if (!is404) {
            throw err;
          }
          if (!isAdmin) {
            return {
              items: [] as ScopedDBExecCredential[],
              fallback404: true,
            };
          }
          if (typeof listDBExecutionCredentials === "function") {
            const adminRes = await listDBExecutionCredentials({ signal });
            return {
              items: (adminRes?.items ?? []) as ScopedDBExecCredential[],
              fallback404: false,
            };
          }
          return {
            items: [] as ScopedDBExecCredential[],
            fallback404: true,
          };
        }
      }
      if (isAdmin && typeof listDBExecutionCredentials === "function") {
        const adminRes = await listDBExecutionCredentials({ signal });
        return {
          items: (adminRes?.items ?? []) as ScopedDBExecCredential[],
          fallback404: false,
        };
      }
      return { items: [] as ScopedDBExecCredential[], fallback404: false };
    },
    retry: false,
  });

  const scopedEndpoint404 = credsQuery.data?.fallback404 ?? false;

  const matchingCredentials = useMemo(() => {
    const all = credsQuery.data?.items ?? [];
    return all.filter((cred) => {
      if (!cred.enabled) return false;
      if (change.resourceId && cred.resourceId !== change.resourceId) {
        return false;
      }
      return true;
    });
  }, [credsQuery.data?.items, change.resourceId]);

  const prechecksQuery = useQuery({
    queryKey: ["change-sql-prechecks", change.id, 1],
    enabled: canMutate && isDraft && latestPrecheck !== null,
    queryFn: ({ signal }) =>
      listChangeSqlPrechecks(change.id, { page: 1, pageSize: 20 }, { signal }),
    retry: false,
  });

  const latestFullPrecheck = useMemo(() => {
    const items = prechecksQuery.data?.items ?? [];
    if (!latestPrecheck) return null;
    return items.find((item) => item.id === latestPrecheck.id) ?? null;
  }, [prechecksQuery.data?.items, latestPrecheck]);

  const precheckDatabase = (
    latestFullPrecheck?.databaseName ||
    latestFullPrecheck?.impact?.databaseName ||
    ""
  ).trim();
  const precheckSchema = (
    latestFullPrecheck?.schemaName ||
    latestFullPrecheck?.impact?.schemaName ||
    ""
  ).trim();
  const precheckEngine =
    latestFullPrecheck?.impact?.targetEngine ??
    latestFullPrecheck?.engine ??
    latestPrecheck?.engine ??
    null;

  const [credentialId, setCredentialId] = useState("");
  const [databaseName, setDatabaseName] = useState(precheckDatabase);
  const [schemaName, setSchemaName] = useState(precheckSchema);
  const [executionMode, setExecutionMode] = useState<SQLExecMode>(
    () =>
      lostDraftIntendedMode ??
      defaultSqlExecModeForChange(change.changeType, precheckEngine),
  );
  const userTouchedDbRef = useRef(false);
  const userTouchedSchemaRef = useRef(false);
  const userTouchedModeRef = useRef(Boolean(lostDraftIntendedMode));
  const [inlineSql, setInlineSql] = useState("");
  const [maxAffectedRows, setMaxAffectedRows] = useState("1000");
  const [statementTimeoutSec, setStatementTimeoutSec] = useState("30");
  const [batchSize, setBatchSize] = useState("500");
  const [sleepMs, setSleepMs] = useState("100");
  const [maxLagMs, setMaxLagMs] = useState("2000");
  const [lagCheckMode, setLagCheckMode] =
    useState<SQLExecLagCheckMode>("auto");
  const [lockTimeoutSec, setLockTimeoutSec] = useState("5");
  const [maxLockRetries, setMaxLockRetries] = useState("3");
  const [enableLocalRollback, setEnableLocalRollback] = useState(true);
  const [rollbackTtlHours, setRollbackTtlHours] = useState("24");
  const [cutoverRequired, setCutoverRequired] = useState(true);
  const [allowOnMaster, setAllowOnMaster] = useState(false);
  const [repackTarget, setRepackTarget] = useState("");
  const [repackWaitTimeoutSec, setRepackWaitTimeoutSec] = useState("60");
  const [repackJobs, setRepackJobs] = useState("1");
  const [repackOnlyIndexes, setRepackOnlyIndexes] = useState(false);

  const [archiveAction, setArchiveAction] =
    useState<SQLExecArchiveAction>("copy_then_delete");
  const [archiveTableName, setArchiveTableName] = useState("");
  const [archiveTargetTable, setArchiveTargetTable] = useState("");
  const [archiveWherePredicate, setArchiveWherePredicate] = useState("");
  const [archiveMinBatchSize, setArchiveMinBatchSize] = useState("50");
  const [archiveMaxBatchSize, setArchiveMaxBatchSize] = useState("2000");
  const [archiveTargetLatencyMs, setArchiveTargetLatencyMs] = useState("250");
  const [archiveMaxThreadsRunning, setArchiveMaxThreadsRunning] =
    useState("40");

  const [ghostTables, setGhostTables] = useState<SQLExecGhostOrphanTableRef[]>(
    [],
  );
  const [ghostNewDb, setGhostNewDb] = useState("");
  const [ghostNewTable, setGhostNewTable] = useState("");
  const [ghostMinCooldownHours, setGhostMinCooldownHours] = useState("24");
  const [ghostDrainLargeTables, setGhostDrainLargeTables] = useState(true);
  const [ghostDrainBatchSize, setGhostDrainBatchSize] = useState("2000");
  const [ghostDrainSleepMs, setGhostDrainSleepMs] = useState("100");
  const draftCredentialIdRef = useRef<number | null>(null);
  const [activePendingDraft, setActivePendingDraft] =
    useState<PendingSqlExecPlanDraft | null>(null);
  const [draftLostWarningMode, setDraftLostWarningMode] =
    useState<SQLExecMode | null>(lostDraftIntendedMode);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<{
    summary: string;
    detail?: string | null;
    details?: Record<string, string> | null;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const compileGenRef = useRef(0);
  const compileAbortRef = useRef<AbortController | null>(null);
  const lastChangeIdRef = useRef<number>(change.id);
  const consumedPlanDraftKeyRef = useRef<string | null>(null);
  const draftDatabaseRef = useRef<string | null>(null);
  const draftRequiresExplicitDbRef = useRef(false);

  useEffect(() => {
    if (lastChangeIdRef.current !== change.id) {
      lastChangeIdRef.current = change.id;
      userTouchedDbRef.current = false;
      userTouchedSchemaRef.current = false;
      userTouchedModeRef.current = false;
      consumedPlanDraftKeyRef.current = null;
      draftDatabaseRef.current = null;
      draftRequiresExplicitDbRef.current = false;
      setCredentialId("");
      setDatabaseName(precheckDatabase);
      setSchemaName(precheckSchema);
      setExecutionMode(
        defaultSqlExecModeForChange(change.changeType, precheckEngine),
      );
      setRepackTarget("");
      setRepackWaitTimeoutSec("60");
      setRepackJobs("1");
      setRepackOnlyIndexes(false);
      setArchiveAction("copy_then_delete");
      setArchiveTableName("");
      setArchiveTargetTable("");
      setArchiveWherePredicate("");
      setArchiveMinBatchSize("50");
      setArchiveMaxBatchSize("2000");
      setArchiveTargetLatencyMs("250");
      setArchiveMaxThreadsRunning("40");
      setGhostTables([]);
      setGhostNewDb("");
      setGhostNewTable("");
      setGhostMinCooldownHours("24");
      setGhostDrainLargeTables(true);
      setGhostDrainBatchSize("2000");
      setGhostDrainSleepMs("100");
      draftCredentialIdRef.current = null;
      setActivePendingDraft(null);
      setDraftLostWarningMode(lostDraftIntendedMode);
    }
    return () => {
      compileGenRef.current += 1;
      compileAbortRef.current?.abort();
      compileAbortRef.current = null;
    };
    // Only reset draft/form state when change.id genuinely changes,
    // preserving applied one-shot drafts across React StrictMode replay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change.id]);

  const selectedCred = useMemo(
    () =>
      matchingCredentials.find((c) => String(c.id) === credentialId.trim()) ??
      null,
    [matchingCredentials, credentialId],
  );

  // Read any scoped maintenance plan draft non-destructively for this exact (change.id, operatorScope)
  // so uncompiled drafts (e.g. copy_then_delete) survive remounts/reloads until compiled or explicitly discarded.
  useEffect(() => {
    if (!isDraft || session.loading || !operatorScope) return;
    const draftKey = `${operatorScope}:${change.id}`;
    if (consumedPlanDraftKeyRef.current === draftKey) return;
    if (consumedPlanDraftKeyRef.current !== null) {
      // Actor scope changed on the same change: clear prior actor's draft state.
      userTouchedDbRef.current = false;
      userTouchedSchemaRef.current = false;
      userTouchedModeRef.current = false;
      draftDatabaseRef.current = null;
      draftRequiresExplicitDbRef.current = false;
      draftCredentialIdRef.current = null;
      setActivePendingDraft(null);
      setRepackTarget("");
      setArchiveTableName("");
      setArchiveTargetTable("");
      setArchiveWherePredicate("");
      setGhostTables([]);
    }
    consumedPlanDraftKeyRef.current = draftKey;
    const pending = readPendingSqlExecPlanDraft(change.id, operatorScope);
    if (!pending) {
      setActivePendingDraft(null);
      if (lostDraftIntendedMode) {
        setDraftLostWarningMode(lostDraftIntendedMode);
        userTouchedModeRef.current = true;
        setExecutionMode(lostDraftIntendedMode);
      }
      return;
    }
    setDraftLostWarningMode(null);
    setActivePendingDraft(pending);
    userTouchedModeRef.current = true;
    setExecutionMode(pending.executionMode);
    if (pending.repackTarget) {
      setRepackTarget(pending.repackTarget);
    }
    if (pending.archiveDraft) {
      setArchiveAction(pending.archiveDraft.archiveAction);
      setArchiveTableName(pending.archiveDraft.tableName);
      setArchiveTargetTable(pending.archiveDraft.archiveTargetTable ?? "");
      setArchiveWherePredicate(pending.archiveDraft.wherePredicate);
      if (pending.archiveDraft.recommendedBatchSize !== undefined) {
        setBatchSize(String(pending.archiveDraft.recommendedBatchSize));
      }
      if (pending.archiveDraft.recommendedSleepMs !== undefined) {
        setSleepMs(String(pending.archiveDraft.recommendedSleepMs));
      }
      if (pending.archiveDraft.execCredentialId !== undefined) {
        draftCredentialIdRef.current = pending.archiveDraft.execCredentialId;
      }
    }
    if (pending.ghostCleanupDraft) {
      setGhostTables(pending.ghostCleanupDraft.tables);
      if (pending.ghostCleanupDraft.minCooldownHours !== undefined) {
        setGhostMinCooldownHours(
          String(pending.ghostCleanupDraft.minCooldownHours),
        );
      }
      if (pending.ghostCleanupDraft.drainLargeTables !== undefined) {
        setGhostDrainLargeTables(pending.ghostCleanupDraft.drainLargeTables);
      }
      if (pending.ghostCleanupDraft.drainBatchSize !== undefined) {
        setGhostDrainBatchSize(
          String(pending.ghostCleanupDraft.drainBatchSize),
        );
      }
      if (pending.ghostCleanupDraft.drainSleepMs !== undefined) {
        setGhostDrainSleepMs(String(pending.ghostCleanupDraft.drainSleepMs));
      }
    }
    const pendingDb =
      pending.database || pending.ghostCleanupDraft?.tables[0]?.databaseName;
    if (pendingDb) {
      draftDatabaseRef.current = pendingDb;
      draftRequiresExplicitDbRef.current = false;
      if (!userTouchedDbRef.current) {
        const draftDbAllowed =
          !selectedCred ||
          selectedCred.allowedDatabases.length === 0 ||
          selectedCred.allowedDatabases.includes(pendingDb);
        if (draftDbAllowed) {
          setDatabaseName(pendingDb);
        } else {
          draftRequiresExplicitDbRef.current = true;
          setDatabaseName("");
        }
      }
    } else if (pending.executionMode === "pg_repack") {
      draftDatabaseRef.current = null;
      draftRequiresExplicitDbRef.current = true;
      if (!userTouchedDbRef.current) {
        setDatabaseName("");
      }
    }
    if (pending.schema && !userTouchedSchemaRef.current) {
      userTouchedSchemaRef.current = true;
      setSchemaName(pending.schema);
    }
    // Intentionally scoped to draft identity; selectedCred validation is also
    // enforced when credentials resolve below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDraft, session.loading, operatorScope, change.id]);

  // Hydrate database/schema/mode from the exact matching precheck while untouched.
  useEffect(() => {
    if (!isDraft) return;
    if (!userTouchedDbRef.current && latestFullPrecheck) {
      const precheckDbAllowed =
        !selectedCred ||
        selectedCred.allowedDatabases.length === 0 ||
        selectedCred.allowedDatabases.includes(precheckDatabase);
      if (precheckDatabase && precheckDbAllowed) {
        setDatabaseName(precheckDatabase);
      } else if (!precheckDatabase && !selectedCred) {
        setDatabaseName("");
      }
    }
    if (!userTouchedSchemaRef.current && latestFullPrecheck) {
      setSchemaName(precheckSchema);
    }
    if (!userTouchedModeRef.current) {
      const targetEngine = selectedCred?.engine ?? precheckEngine;
      setExecutionMode(
        defaultSqlExecModeForChange(
          change.changeType,
          targetEngine,
          selectedCred?.allowedModes,
        ),
      );
    }
  }, [
    isDraft,
    change.changeType,
    latestFullPrecheck,
    precheckDatabase,
    precheckSchema,
    precheckEngine,
    selectedCred,
  ]);

  // Auto-select first matching credential when loaded and untouched
  const waitingForPrecheckDetails =
    latestPrecheck !== null && prechecksQuery.isPending;

  useEffect(() => {
    if (!isDraft || credentialId !== "" || matchingCredentials.length === 0) {
      return;
    }
    const preferredByDraftId =
      draftCredentialIdRef.current !== null
        ? matchingCredentials.find(
            (c) => c.id === draftCredentialIdRef.current,
          )
        : undefined;
    const preferredByMode = userTouchedModeRef.current
      ? matchingCredentials.find((c) => c.allowedModes.includes(executionMode))
      : undefined;
    const first =
      preferredByDraftId ?? preferredByMode ?? matchingCredentials[0]!;
    setCredentialId(String(first.id));
    const compatible = getCompatibleModesForEngine(first.engine);
    const allowedModes = first.allowedModes.filter((m) =>
      compatible.includes(m),
    );
    const effectiveAllowed = allowedModes.length > 0 ? allowedModes : compatible;
    if (!userTouchedDbRef.current && !waitingForPrecheckDetails) {
      const draftDb = draftDatabaseRef.current;
      if (draftRequiresExplicitDbRef.current) {
        if (
          precheckDatabase &&
          (first.allowedDatabases.length === 0 ||
            first.allowedDatabases.includes(precheckDatabase))
        ) {
          setDatabaseName(precheckDatabase);
        } else {
          setDatabaseName("");
        }
      } else if (draftDb) {
        if (
          first.allowedDatabases.length === 0 ||
          first.allowedDatabases.includes(draftDb)
        ) {
          setDatabaseName(draftDb);
        } else {
          draftRequiresExplicitDbRef.current = true;
          setDatabaseName("");
        }
      } else if (
        precheckDatabase &&
        (first.allowedDatabases.length === 0 ||
          first.allowedDatabases.includes(precheckDatabase))
      ) {
        setDatabaseName(precheckDatabase);
      } else if (
        (!databaseName ||
          (first.allowedDatabases.length > 0 &&
            !first.allowedDatabases.includes(databaseName))) &&
        first.allowedDatabases.length > 0
      ) {
        setDatabaseName(first.allowedDatabases[0]!);
      }
    }
    if (!userTouchedModeRef.current || !effectiveAllowed.includes(executionMode)) {
      setExecutionMode(
        defaultSqlExecModeForChange(
          change.changeType,
          first.engine || precheckEngine,
          effectiveAllowed,
        ),
      );
    }
  }, [
    isDraft,
    credentialId,
    matchingCredentials,
    databaseName,
    executionMode,
    precheckDatabase,
    precheckEngine,
    waitingForPrecheckDetails,
    change.changeType,
  ]);

  // If credential was already auto-selected while precheck details were loading,
  // fill fallback allowedDatabases[0] once precheck finishes with no databaseName.
  useEffect(() => {
    if (
      !isDraft ||
      waitingForPrecheckDetails ||
      userTouchedDbRef.current ||
      draftRequiresExplicitDbRef.current ||
      !selectedCred ||
      databaseName !== "" ||
      precheckDatabase !== "" ||
      selectedCred.allowedDatabases.length === 0
    ) {
      return;
    }
    setDatabaseName(selectedCred.allowedDatabases[0]!);
  }, [
    isDraft,
    waitingForPrecheckDetails,
    selectedCred,
    databaseName,
    precheckDatabase,
  ]);

  const availableModes = useMemo<readonly SQLExecMode[]>(() => {
    if (selectedCred) {
      const compatible = getCompatibleModesForEngine(selectedCred.engine);
      const filtered = selectedCred.allowedModes.filter((m) =>
        compatible.includes(m),
      );
      return filtered.length > 0 ? filtered : compatible;
    }
    return SQL_EXEC_MODES;
  }, [selectedCred]);

  const effectiveExecutionMode: SQLExecMode = availableModes.includes(
    executionMode,
  )
    ? executionMode
    : defaultSqlExecModeForChange(
        change.changeType,
        selectedCred?.engine ?? precheckEngine,
        availableModes,
      );

  const activeDraftModeUnsupported = Boolean(
    activePendingDraft &&
      selectedCred &&
      !availableModes.includes(activePendingDraft.executionMode),
  );

  const lostDraftModeUnsupported = Boolean(
    draftLostWarningMode &&
      selectedCred &&
      !availableModes.includes(draftLostWarningMode),
  );

  function handleDiscardPendingDraft() {
    clearPendingSqlExecPlanDraft(change.id, operatorScope);
    setActivePendingDraft(null);
    setDraftLostWarningMode(null);
    userTouchedModeRef.current = false;
    draftCredentialIdRef.current = null;
    draftDatabaseRef.current = null;
    draftRequiresExplicitDbRef.current = false;
    setRepackTarget("");
    setArchiveTableName("");
    setArchiveTargetTable("");
    setArchiveWherePredicate("");
    setGhostTables([]);
    setFormError(null);
    setExecutionMode(
      defaultSqlExecModeForChange(
        change.changeType,
        selectedCred?.engine ?? precheckEngine,
        availableModes,
      ),
    );
  }

  const effectiveEngine =
    selectedCred?.engine ??
    precheckEngine ??
    (effectiveExecutionMode === "pg_safe_ddl" ||
    effectiveExecutionMode === "pg_repack"
      ? "postgresql"
      : effectiveExecutionMode === "tidb_native_ddl"
        ? "tidb"
        : null);
  const showSchemaField =
    effectiveEngine === "postgresql" ||
    effectiveExecutionMode === "pg_safe_ddl" ||
    effectiveExecutionMode === "pg_repack";
  const showDmlBounds = isDmlExecutionMode(effectiveExecutionMode);
  const showArchiveOptions = effectiveExecutionMode === "throttled_archive";
  const showGhostCleanupOptions =
    effectiveExecutionMode === "ghost_orphan_cleanup";
  const showThrottleBounds =
    effectiveExecutionMode === "dml_batched" ||
    effectiveExecutionMode === "mysql_ghost" ||
    showArchiveOptions;
  const showGhostOptions = effectiveExecutionMode === "mysql_ghost";
  const showPgDdlOptions = effectiveExecutionMode === "pg_safe_ddl";
  const showPgRepackOptions = effectiveExecutionMode === "pg_repack";
  const showPgRollbackOptions =
    effectiveExecutionMode === "dml_batched" &&
    (effectiveEngine === "postgresql" || effectiveEngine === null);

  async function handleCompile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canMutate || !isDraft || submitting) return;
    setFormError(null);
    setFeedback(null);

    const parsedCredId = Number(credentialId.trim());
    if (!Number.isSafeInteger(parsedCredId) || parsedCredId < 1) {
      setFormError({ summary: t("validation.credentialRequired") });
      return;
    }
    const trimmedDb = databaseName.trim();
    if (!trimmedDb) {
      setFormError({ summary: t("validation.databaseRequired") });
      return;
    }
    const trimmedInlineSql = inlineSql.trim();
    const trimmedRepackTarget = repackTarget.trim();
    const trimmedArchiveTable = archiveTableName.trim();
    const trimmedArchiveTarget = archiveTargetTable.trim();
    const trimmedArchiveWhere = archiveWherePredicate.trim();
    if (activeDraftModeUnsupported || lostDraftModeUnsupported) {
      setFormError({
        summary: t("validation.draftModeConfirmationRequired"),
      });
      return;
    }
    if (showPgRepackOptions) {
      if (!trimmedRepackTarget && !latestPrecheck && !trimmedInlineSql) {
        setFormError({ summary: t("validation.repackTargetRequired") });
        return;
      }
      const parsedWait = parseOptionalInt(repackWaitTimeoutSec);
      if (parsedWait === undefined || parsedWait < 10 || parsedWait > 300) {
        setFormError({ summary: t("validation.repackWaitTimeoutRange") });
        return;
      }
      const parsedJobs = parseOptionalInt(repackJobs);
      if (parsedJobs === undefined || parsedJobs < 1 || parsedJobs > 4) {
        setFormError({ summary: t("validation.repackJobsRange") });
        return;
      }
    } else if (showArchiveOptions) {
      if (!trimmedArchiveTable) {
        setFormError({ summary: t("validation.archiveTableRequired") });
        return;
      }
      if (!trimmedArchiveWhere) {
        setFormError({ summary: t("validation.archiveWhereRequired") });
        return;
      }
      if (utf8ByteLength(trimmedArchiveWhere) > ARCHIVE_WHERE_MAX_UTF8_BYTES) {
        setFormError({
          summary: t("validation.archiveWhereTooLong", {
            max: ARCHIVE_WHERE_MAX_UTF8_BYTES,
          }),
        });
        return;
      }
      if (archiveAction === "copy_then_delete" && !trimmedArchiveTarget) {
        setFormError({ summary: t("validation.archiveTargetRequired") });
        return;
      }
      const minB = parseOptionalInt(archiveMinBatchSize);
      const maxB = parseOptionalInt(archiveMaxBatchSize);
      const latMs = parseOptionalInt(archiveTargetLatencyMs);
      const maxThr = parseOptionalInt(archiveMaxThreadsRunning);
      if (minB === undefined || minB < 10 || minB > 5000) {
        setFormError({ summary: t("validation.archiveMinBatchRange") });
        return;
      }
      if (maxB === undefined || maxB < minB || maxB > 10000) {
        setFormError({ summary: t("validation.archiveMaxBatchRange") });
        return;
      }
      if (batchSize.trim() !== "") {
        const parsedBatch = parseOptionalInt(batchSize);
        if (
          parsedBatch === undefined ||
          parsedBatch < minB ||
          parsedBatch > maxB
        ) {
          setFormError({
            summary: t("validation.archiveBatchSizeRange", {
              min: minB,
              max: maxB,
            }),
          });
          return;
        }
      }
      if (latMs === undefined || latMs < 50 || latMs > 10000) {
        setFormError({ summary: t("validation.archiveTargetLatencyRange") });
        return;
      }
      if (maxThr === undefined || maxThr < 5 || maxThr > 500) {
        setFormError({ summary: t("validation.archiveMaxThreadsRange") });
        return;
      }
    } else if (showGhostCleanupOptions) {
      if (ghostTables.length === 0 || ghostTables.length > 20) {
        setFormError({ summary: t("validation.ghostTablesRequired") });
        return;
      }
      const orphanRe = /^_(.+)_(gho|ghc|del)$/;
      for (const tbl of ghostTables) {
        if (!tbl.databaseName.trim() || !orphanRe.test(tbl.tableName.trim())) {
          setFormError({ summary: t("validation.ghostTablePattern") });
          return;
        }
      }
      const cd = parseOptionalInt(ghostMinCooldownHours);
      if (cd === undefined || cd < 24 || cd > 720) {
        setFormError({ summary: t("validation.ghostCooldownRange") });
        return;
      }
      if (ghostDrainLargeTables) {
        const dbatch = parseOptionalInt(ghostDrainBatchSize);
        const dsleep = parseOptionalInt(ghostDrainSleepMs);
        if (dbatch === undefined || dbatch < 100 || dbatch > 10000) {
          setFormError({ summary: t("validation.ghostDrainBatchRange") });
          return;
        }
        if (dsleep === undefined || dsleep < 0 || dsleep > 5000) {
          setFormError({ summary: t("validation.ghostDrainSleepRange") });
          return;
        }
      }
    } else if (!latestPrecheck && !trimmedInlineSql) {
      setFormError({ summary: t("validation.sqlOrPrecheckRequired") });
      return;
    }

    const parsedMaxLag = parseOptionalInt(maxLagMs);
    if (
      showThrottleBounds &&
      lagCheckMode === "required" &&
      (parsedMaxLag === undefined || parsedMaxLag <= 0)
    ) {
      setFormError({ summary: t("validation.maxLagRequiredPositive") });
      return;
    }

    const isStructuredMaintenanceMode =
      showArchiveOptions || showGhostCleanupOptions;

    const effectiveInlineSql = isStructuredMaintenanceMode
      ? ""
      : trimmedInlineSql ||
        (showPgRepackOptions && trimmedRepackTarget
          ? `REPACK TABLE ${trimmedRepackTarget};`
          : "");

    const payload: ChangeSQLExecutionPlanCreateRequest = {
      execCredentialId: parsedCredId,
      databaseName: trimmedDb,
      executionMode: effectiveExecutionMode,
      ...(isStructuredMaintenanceMode
        ? {}
        : latestPrecheck
          ? { precheckId: latestPrecheck.id }
          : effectiveInlineSql
            ? { sql: effectiveInlineSql }
            : {}),
      ...(showSchemaField && schemaName.trim()
        ? { schemaName: schemaName.trim() }
        : {}),
    };

    if (!showPgRepackOptions && !showGhostCleanupOptions) {
      const parsedTimeout = parseOptionalInt(statementTimeoutSec);
      if (parsedTimeout !== undefined) {
        payload.statementTimeoutSec = parsedTimeout;
      }
    }
    if (showArchiveOptions) {
      payload.archiveOptions = {
        archiveAction,
        ...(archiveAction === "copy_then_delete"
          ? { archiveTargetTable: trimmedArchiveTarget }
          : {}),
        tableName: trimmedArchiveTable,
        wherePredicate: trimmedArchiveWhere,
        minBatchSize: parseOptionalInt(archiveMinBatchSize),
        maxBatchSize: parseOptionalInt(archiveMaxBatchSize),
        targetBatchLatencyMs: parseOptionalInt(archiveTargetLatencyMs),
        maxThreadsRunning: parseOptionalInt(archiveMaxThreadsRunning),
      };
    }
    if (showGhostCleanupOptions) {
      payload.ghostOrphanCleanupOptions = {
        tables: ghostTables.map((item) => ({
          databaseName: item.databaseName.trim(),
          tableName: item.tableName.trim(),
        })),
        minCooldownHours: parseOptionalInt(ghostMinCooldownHours) ?? 24,
        drainLargeTables: ghostDrainLargeTables,
        ...(ghostDrainLargeTables
          ? {
              drainBatchSize: parseOptionalInt(ghostDrainBatchSize) ?? 2000,
              drainSleepMs: parseOptionalInt(ghostDrainSleepMs) ?? 100,
            }
          : {}),
      };
    }
    if (showPgRepackOptions) {
      const parsedWait = parseOptionalInt(repackWaitTimeoutSec);
      const parsedJobs = parseOptionalInt(repackJobs);
      payload.pgRepackOptions = {
        ...(trimmedRepackTarget ? { targetTable: trimmedRepackTarget } : {}),
        ...(parsedWait !== undefined ? { waitTimeoutSec: parsedWait } : {}),
        ...(parsedJobs !== undefined ? { jobs: parsedJobs } : {}),
        onlyIndexes: repackOnlyIndexes,
        noKillBackend: true,
      };
    }
    if (showDmlBounds) {
      const parsedMaxRows = parseOptionalInt(maxAffectedRows);
      if (parsedMaxRows !== undefined) {
        payload.maxAffectedRows = parsedMaxRows;
      }
    }
    if (showThrottleBounds) {
      const parsedBatch = parseOptionalInt(batchSize);
      const parsedSleep = parseOptionalInt(sleepMs);
      if (parsedBatch !== undefined) payload.batchSize = parsedBatch;
      if (parsedSleep !== undefined) payload.sleepMs = parsedSleep;
      if (parsedMaxLag !== undefined) payload.maxLagMs = parsedMaxLag;
      payload.lagCheckMode = lagCheckMode;
    }
    if (showGhostOptions) {
      payload.cutoverRequired = cutoverRequired;
      payload.allowOnMaster = allowOnMaster;
    }
    if (showPgDdlOptions) {
      const parsedLockTimeout = parseOptionalInt(lockTimeoutSec);
      const parsedLockRetries = parseOptionalInt(maxLockRetries);
      if (parsedLockTimeout !== undefined) {
        payload.lockTimeoutSec = parsedLockTimeout;
      }
      if (parsedLockRetries !== undefined) {
        payload.maxLockRetries = parsedLockRetries;
      }
    }
    if (showPgRollbackOptions) {
      payload.enableLocalRollback = enableLocalRollback;
      const parsedTtl = parseOptionalInt(rollbackTtlHours);
      if (enableLocalRollback && parsedTtl !== undefined) {
        payload.rollbackTtlHours = parsedTtl;
      }
    }

    compileAbortRef.current?.abort();
    const controller = new AbortController();
    compileAbortRef.current = controller;
    const gen = ++compileGenRef.current;

    setSubmitting(true);
    try {
      const created = await compileChangeSQLExecutionPlan(change.id, payload, {
        signal: controller.signal,
      });
      if (gen !== compileGenRef.current || controller.signal.aborted) return;
      clearPendingSqlExecPlanDraft(change.id, operatorScope);
      setActivePendingDraft(null);
      setDraftLostWarningMode(null);
      setFeedback(
        t("compiledFeedback", {
          id: created.id,
          mode: tModes(created.executionMode),
        }),
      );
      onPlanCompiled(created);
    } catch (err) {
      if (gen !== compileGenRef.current || controller.signal.aborted) return;
      if (err instanceof ApiError) {
        const localized = controlledErrorCopy(tErrors, err);
        const rawMessage = err.message?.trim() || "";
        const isStructuredError =
          err.code === "sql_exec_plan_rejected" ||
          err.status === 422 ||
          err.status === 400;
        const localizedDetail =
          isStructuredError && rawMessage && rawMessage !== localized
            ? localizePlanCompileErrorDetail(
                rawMessage,
                locale,
                t,
                tModes,
                tArchiveRejections,
                tGhostReasons,
              )
            : null;
        const localizedDetailsMap = localizeCompileErrorDetailsMap(
          err.details,
          locale,
          tArchiveRejections,
          tGhostReasons,
        );
        setFormError({
          summary: localized,
          detail:
            localizedDetail && localizedDetail !== localized
              ? localizedDetail
              : null,
          details: localizedDetailsMap,
        });
      } else {
        setFormError({ summary: tErrors("unexpected") });
      }
    } finally {
      if (gen === compileGenRef.current) {
        setSubmitting(false);
      }
    }
  }

  return (
    <div
      data-testid="sql-exec-plan-card"
      className="space-y-4 rounded-lg border border-border bg-card p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <FileCheck2 className="size-4 text-primary" aria-hidden />
        <h4 className="text-sm font-semibold text-foreground">{t("title")}</h4>
      </div>

      {canMutate && isDraft ? (
        <form
          noValidate
          onSubmit={(e) => void handleCompile(e)}
          className="space-y-3 rounded-md border border-border/80 bg-muted/15 p-3"
          data-testid="sql-exec-plan-compile-form"
        >
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-foreground">
              {t("compileTitle")}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t("compileDescription")}
            </p>
          </div>

          {draftLostWarningMode ? (
            <div
              role="alert"
              data-testid="sql-exec-plan-draft-lost-alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/50 bg-amber-500/12 px-2.5 py-2 text-xs text-amber-950 dark:text-amber-200"
            >
              <span className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  {t("draftLostAlert", {
                    mode: tModes(draftLostWarningMode),
                  })}
                </span>
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="sql-exec-plan-discard-draft-btn"
                onClick={handleDiscardPendingDraft}
              >
                {t("discardDraftButton")}
              </Button>
            </div>
          ) : activePendingDraft ? (
            <div
              role="status"
              data-testid="sql-exec-plan-active-draft-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-purple-500/40 bg-purple-500/10 px-2.5 py-1.5 text-xs text-purple-950 dark:text-purple-200"
            >
              <span>
                {t("activeDraftBanner", {
                  mode: tModes(activePendingDraft.executionMode),
                })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="sql-exec-plan-discard-draft-btn"
                onClick={handleDiscardPendingDraft}
              >
                {t("discardDraftButton")}
              </Button>
            </div>
          ) : null}

          {activeDraftModeUnsupported && activePendingDraft ? (
            <div
              role="alert"
              data-testid="sql-exec-plan-draft-mode-unsupported-notice"
              className="flex items-start gap-1.5 rounded-md border border-destructive/45 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {t("draftModeUnsupportedAlert", {
                  mode: tModes(activePendingDraft.executionMode),
                })}
              </span>
            </div>
          ) : null}

          {showArchiveOptions || showGhostCleanupOptions ? (
            <div
              data-testid="sql-exec-plan-maintenance-derived-notice"
              className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs text-foreground"
            >
              {t("maintenanceServerDerivedSqlNotice")}
            </div>
          ) : latestPrecheck ? (
            <div className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs text-foreground">
              {t("usingLatestPrecheck", {
                id: latestPrecheck.id,
                sha: latestPrecheck.sqlSha256.slice(0, 12),
              })}
            </div>
          ) : (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200">
              {t("precheckRequiredNotice")}
            </p>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("credentialLabel")}
              </span>
              {matchingCredentials.length > 0 ? (
                <select
                  data-testid="sql-exec-plan-credential-select"
                  aria-label={t("credentialLabel")}
                  value={credentialId}
                  disabled={submitting}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setCredentialId(nextId);
                    const nextCred = matchingCredentials.find(
                      (c) => String(c.id) === nextId,
                    );
                    if (nextCred) {
                      const nextCompatible = getCompatibleModesForEngine(
                        nextCred.engine,
                      );
                      const nextAllowed = nextCred.allowedModes.filter((m) =>
                        nextCompatible.includes(m),
                      );
                      const nextEffectiveAllowed =
                        nextAllowed.length > 0 ? nextAllowed : nextCompatible;

                      const manualDbAllowed =
                        userTouchedDbRef.current &&
                        databaseName.trim() !== "" &&
                        (nextCred.allowedDatabases.length === 0 ||
                          nextCred.allowedDatabases.includes(
                            databaseName.trim(),
                          ));

                      if (!manualDbAllowed) {
                        const draftDb = draftDatabaseRef.current;
                        if (draftRequiresExplicitDbRef.current) {
                          setDatabaseName("");
                        } else if (draftDb) {
                          if (
                            nextCred.allowedDatabases.length === 0 ||
                            nextCred.allowedDatabases.includes(draftDb)
                          ) {
                            setDatabaseName(draftDb);
                          } else {
                            draftRequiresExplicitDbRef.current = true;
                            setDatabaseName("");
                          }
                        } else if (
                          !userTouchedDbRef.current &&
                          precheckDatabase &&
                          (nextCred.allowedDatabases.length === 0 ||
                            nextCred.allowedDatabases.includes(
                              precheckDatabase,
                            ))
                        ) {
                          setDatabaseName(precheckDatabase);
                        } else if (nextCred.allowedDatabases.length > 0) {
                          setDatabaseName(nextCred.allowedDatabases[0]!);
                        }
                      }

                      if (
                        !nextEffectiveAllowed.includes(effectiveExecutionMode)
                      ) {
                        setExecutionMode(
                          defaultSqlExecModeForChange(
                            change.changeType,
                            nextCred.engine || precheckEngine,
                            nextEffectiveAllowed,
                          ),
                        );
                      }
                    }
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("selectCredential")}</option>
                  {matchingCredentials.map((cred) => {
                    const dbSummary =
                      cred.allowedDatabases.length > 0
                        ? cred.allowedDatabases.slice(0, 3).join(", ") +
                          (cred.allowedDatabases.length > 3 ? "…" : "")
                        : "*";
                    const modeSummary = cred.allowedModes
                      .slice(0, 3)
                      .map((m) => tModes(m))
                      .join("/");
                    const endpointSuffix =
                      cred.boundHost && cred.boundPort
                        ? ` · ${cred.boundHost}:${cred.boundPort}`
                        : "";
                    return (
                      <option key={cred.id} value={String(cred.id)}>
                        {cred.name} ({cred.engine}
                        {endpointSuffix} · DB: {dbSummary} · {modeSummary})
                      </option>
                    );
                  })}
                </select>
              ) : credsQuery.isPending ? (
                <Skeleton className="h-8 w-full" />
              ) : credsQuery.isError ? (
                <div
                  role="alert"
                  data-testid="sql-exec-plan-cred-error"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive"
                >
                  <span>
                    {credsQuery.error instanceof ApiError
                      ? controlledErrorCopy(tErrors, credsQuery.error)
                      : t("credentialLoadError")}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="sql-exec-plan-cred-retry"
                    onClick={() => void credsQuery.refetch()}
                  >
                    <RefreshCw className="mr-1 size-3" aria-hidden />
                    {t("retryCredentials")}
                  </Button>
                </div>
              ) : scopedEndpoint404 && !isAdmin ? (
                <div className="space-y-1">
                  <Input
                    data-testid="sql-exec-plan-credential-input"
                    aria-label={t("credentialLabel")}
                    type="number"
                    min={1}
                    value={credentialId}
                    onChange={(e) => setCredentialId(e.target.value)}
                    placeholder={t("credentialIdPlaceholder")}
                    disabled={submitting}
                    className="h-8 text-xs"
                  />
                </div>
              ) : (
                <div
                  data-testid="sql-exec-plan-no-credentials"
                  className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200"
                >
                  {isAdmin ? (
                    <>
                      {t("noCredentialsHint")}{" "}
                      <Link
                        href="/settings/db-execution"
                        className="font-medium text-primary underline underline-offset-2"
                      >
                        {t("configureCredentialsLink")}
                      </Link>
                    </>
                  ) : (
                    <span>{t("editorNoCredentialsHint")}</span>
                  )}
                </div>
              )}
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("modeLabel")}
              </span>
              <select
                data-testid="sql-exec-plan-mode-select"
                aria-label={t("modeLabel")}
                value={effectiveExecutionMode}
                onChange={(e) => {
                  const nextMode = e.target.value as SQLExecMode;
                  userTouchedModeRef.current = true;
                  setExecutionMode(nextMode);
                  if (
                    activePendingDraft &&
                    nextMode !== activePendingDraft.executionMode
                  ) {
                    clearPendingSqlExecPlanDraft(change.id, operatorScope);
                    setActivePendingDraft(null);
                  }
                  if (draftLostWarningMode && nextMode !== draftLostWarningMode) {
                    setDraftLostWarningMode(null);
                  }
                }}
                disabled={submitting}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                {availableModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {tModes(mode)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("databaseLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-database-input"
                aria-label={t("databaseLabel")}
                list={`sql-exec-dbs-${change.id}`}
                value={databaseName}
                onChange={(e) => {
                  userTouchedDbRef.current = true;
                  draftRequiresExplicitDbRef.current = false;
                  setDatabaseName(e.target.value);
                }}
                placeholder={t("databasePlaceholder")}
                disabled={submitting}
                className="h-8 text-xs"
              />
              {selectedCred && selectedCred.allowedDatabases.length > 0 ? (
                <datalist id={`sql-exec-dbs-${change.id}`}>
                  {selectedCred.allowedDatabases.map((db) => (
                    <option key={db} value={db} />
                  ))}
                </datalist>
              ) : null}
            </label>

            {showSchemaField ? (
              <label className="space-y-1 text-xs">
                <span className="font-medium text-foreground">
                  {t("schemaLabel")}
                </span>
                <Input
                  data-testid="sql-exec-plan-schema-input"
                  aria-label={t("schemaLabel")}
                  value={schemaName}
                  onChange={(e) => {
                    userTouchedSchemaRef.current = true;
                    setSchemaName(e.target.value);
                  }}
                  placeholder={t("schemaPlaceholder")}
                  disabled={submitting}
                  className="h-8 text-xs"
                />
              </label>
            ) : null}
          </div>

          {showPgRepackOptions ? (
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("repackTargetLabel")}
              </span>
              <Input
                data-testid="sql-exec-plan-repack-target-input"
                aria-label={t("repackTargetLabel")}
                value={repackTarget}
                onChange={(e) => setRepackTarget(e.target.value)}
                placeholder={t("repackTargetPlaceholder")}
                disabled={submitting}
                className="h-8 font-mono text-xs"
              />
            </label>
          ) : null}

          {!latestPrecheck && !showArchiveOptions && !showGhostCleanupOptions ? (
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("inlineSqlLabel")}
              </span>
              <Textarea
                data-testid="sql-exec-plan-inline-sql-input"
                rows={3}
                value={inlineSql}
                onChange={(e) => setInlineSql(e.target.value)}
                placeholder={t("inlineSqlPlaceholder")}
                disabled={submitting}
                className="font-mono text-xs"
              />
            </label>
          ) : null}

          <SqlExecPlanBoundsFields
            disabled={submitting}
            showDmlBounds={showDmlBounds}
            showThrottleBounds={showThrottleBounds}
            showGhostOptions={showGhostOptions}
            showPgDdlOptions={showPgDdlOptions}
            showPgRollbackOptions={showPgRollbackOptions}
            showPgRepackOptions={showPgRepackOptions}
            showArchiveOptions={showArchiveOptions}
            showGhostCleanupOptions={showGhostCleanupOptions}
            maxAffectedRows={maxAffectedRows}
            onMaxAffectedRowsChange={setMaxAffectedRows}
            statementTimeoutSec={statementTimeoutSec}
            onStatementTimeoutSecChange={setStatementTimeoutSec}
            batchSize={batchSize}
            onBatchSizeChange={setBatchSize}
            sleepMs={sleepMs}
            onSleepMsChange={setSleepMs}
            maxLagMs={maxLagMs}
            onMaxLagMsChange={setMaxLagMs}
            lagCheckMode={lagCheckMode}
            onLagCheckModeChange={setLagCheckMode}
            lockTimeoutSec={lockTimeoutSec}
            onLockTimeoutSecChange={setLockTimeoutSec}
            maxLockRetries={maxLockRetries}
            onMaxLockRetriesChange={setMaxLockRetries}
            enableLocalRollback={enableLocalRollback}
            onEnableLocalRollbackChange={setEnableLocalRollback}
            rollbackTtlHours={rollbackTtlHours}
            onRollbackTtlHoursChange={setRollbackTtlHours}
            cutoverRequired={cutoverRequired}
            onCutoverRequiredChange={setCutoverRequired}
            allowOnMaster={allowOnMaster}
            onAllowOnMasterChange={setAllowOnMaster}
            repackWaitTimeoutSec={repackWaitTimeoutSec}
            onRepackWaitTimeoutSecChange={setRepackWaitTimeoutSec}
            repackJobs={repackJobs}
            onRepackJobsChange={setRepackJobs}
            repackOnlyIndexes={repackOnlyIndexes}
            onRepackOnlyIndexesChange={setRepackOnlyIndexes}
            archiveAction={archiveAction}
            onArchiveActionChange={setArchiveAction}
            archiveTableName={archiveTableName}
            onArchiveTableNameChange={setArchiveTableName}
            archiveTargetTable={archiveTargetTable}
            onArchiveTargetTableChange={setArchiveTargetTable}
            archiveWherePredicate={archiveWherePredicate}
            onArchiveWherePredicateChange={setArchiveWherePredicate}
            archiveMinBatchSize={archiveMinBatchSize}
            onArchiveMinBatchSizeChange={setArchiveMinBatchSize}
            archiveMaxBatchSize={archiveMaxBatchSize}
            onArchiveMaxBatchSizeChange={setArchiveMaxBatchSize}
            archiveTargetLatencyMs={archiveTargetLatencyMs}
            onArchiveTargetLatencyMsChange={setArchiveTargetLatencyMs}
            archiveMaxThreadsRunning={archiveMaxThreadsRunning}
            onArchiveMaxThreadsRunningChange={setArchiveMaxThreadsRunning}
            ghostTables={ghostTables}
            onGhostTablesChange={setGhostTables}
            ghostNewDb={ghostNewDb || databaseName}
            onGhostNewDbChange={setGhostNewDb}
            ghostNewTable={ghostNewTable}
            onGhostNewTableChange={setGhostNewTable}
            onGhostAddTable={() => {
              const db = (ghostNewDb || databaseName).trim();
              const tbl = ghostNewTable.trim();
              if (!db || !tbl) return;
              if (
                ghostTables.some(
                  (item) =>
                    item.databaseName.toLowerCase() === db.toLowerCase() &&
                    item.tableName.toLowerCase() === tbl.toLowerCase(),
                )
              ) {
                return;
              }
              if (ghostTables.length >= 20) return;
              setGhostTables((prev) => [
                ...prev,
                { databaseName: db, tableName: tbl },
              ]);
              setGhostNewTable("");
            }}
            ghostMinCooldownHours={ghostMinCooldownHours}
            onGhostMinCooldownHoursChange={setGhostMinCooldownHours}
            ghostDrainLargeTables={ghostDrainLargeTables}
            onGhostDrainLargeTablesChange={setGhostDrainLargeTables}
            ghostDrainBatchSize={ghostDrainBatchSize}
            onGhostDrainBatchSizeChange={setGhostDrainBatchSize}
            ghostDrainSleepMs={ghostDrainSleepMs}
            onGhostDrainSleepMsChange={setGhostDrainSleepMs}
          />

          {formError ? (
            <div
              role="alert"
              data-testid="sql-exec-plan-error"
              className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
            >
              <p className="font-medium">{formError.summary}</p>
              {formError.detail ? (
                <p
                  data-testid="sql-exec-plan-error-detail"
                  className="font-mono text-[11px] leading-relaxed text-destructive/90"
                >
                  {formError.detail}
                </p>
              ) : null}
              {formError.details ? (
                <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px] text-destructive/90">
                  {Object.entries(formError.details).map(([field, reason]) => (
                    <li key={field}>
                      {field}: {reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {feedback ? (
            <p
              role="status"
              data-testid="sql-exec-plan-feedback"
              className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
            >
              {feedback}
            </p>
          ) : null}

          <Button
            type="submit"
            size="sm"
            data-testid="sql-exec-plan-compile-button"
            disabled={submitting}
          >
            <Cpu className="mr-1.5 size-3.5" aria-hidden />
            <StablePendingLabel
              pending={submitting}
              idle={t("compileButton")}
              pendingLabel={t("compiling")}
            />
          </Button>
        </form>
      ) : null}

      {plansLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : latestPlan ? (
        <SqlExecPlanSummary plan={latestPlan} />
      ) : (
        <p className="text-xs text-muted-foreground">{t("emptyPlans")}</p>
      )}
    </div>
  );
}
