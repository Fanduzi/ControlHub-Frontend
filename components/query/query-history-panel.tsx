"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { buildQueryExecutionContext } from "@/lib/agent-context";

import { Button } from "@/components/ui/button";
import { PGLockEvidence } from "./pg-lock-evidence";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  queryExecutionRecordKey,
  type QueryExecutionClaimStatus,
  type QueryExecutionHistoryExecution,
  type QueryExecutionRecord,
  type QueryExecutionStatus,
} from "@/types/query-execution";
import { cn } from "@/lib/utils";

type HistoryPanelStatus = "idle" | "loading" | "ready" | "error";

type HistoryFilter = {
  status?: string;
  from?: string;
  to?: string;
};

type QueryHistoryPanelProps = {
  status: HistoryPanelStatus;
  items: QueryExecutionRecord[];
  error?: string;
  onRetry?: () => void;
  nextCursor: string | null;
  filter: HistoryFilter;
  isLoadingMore: boolean;
  appendError?: string;
  onApplyFilter: (filter: HistoryFilter) => void;
  onClearFilter: () => void;
  onLoadMore: () => void;
  detailExecution: QueryExecutionHistoryExecution | null;
  canInsertSqlDraft?: boolean;
  onOpenDetail: (execution: QueryExecutionRecord) => void;
  onCloseDetail: () => void;
  onRestoreStatement?: (execution: QueryExecutionRecord) => void;
  restoreError?: string | null;
  isRestoringStatement?: boolean;
  restoreBlocked?: boolean;
};

const STATUS_TONE: Record<QueryExecutionStatus | QueryExecutionClaimStatus, string> = {
  success:
    "border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/35 dark:text-emerald-300",
  rejected:
    "border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  failed:
    "border-rose-600/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
  timeout:
    "border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  cancelled:
    "border-border bg-muted/60 text-foreground/80",
  running:
    "border-sky-600/35 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
  unknown:
    "border-border bg-muted/60 text-foreground/80",
};

function ExecutionStatusIndicator({
  status,
  label,
  isClaim = false,
}: {
  status: QueryExecutionStatus | QueryExecutionClaimStatus;
  label: string;
  isClaim?: boolean;
}) {
  return (
    <span
      data-execution-status={status}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
        STATUS_TONE[status],
      )}
    >
      {isClaim && status === "running" ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current animate-pulse motion-reduce:animate-none"
        />
      ) : status === "success" ? (
        <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
      ) : status === "failed" ? (
        <XCircle className="size-3 shrink-0" aria-hidden="true" />
      ) : status === "rejected" ? (
        <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
      ) : status === "timeout" ? (
        <Clock className="size-3 shrink-0" aria-hidden="true" />
      ) : status === "cancelled" ? (
        <Ban className="size-3 shrink-0" aria-hidden="true" />
      ) : status === "running" ? (
        <Loader2 className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : (
        <HelpCircle className="size-3 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

const STATEMENT_WITHHELD = "[statement withheld]";

const STATUS_FILTER_VALUES = ["success", "rejected", "failed", "timeout", "cancelled"] as const;

function matchesLoadedHistory(record: QueryExecutionRecord, term: string): boolean {
  // Only search data already displayed by the table, never raw error messages or the withheld sentinel.
  const preview = record.statementPreview;
  return !term || !!(preview && preview !== STATEMENT_WITHHELD && preview.toLowerCase().includes(term)) ||
    !!record.errorCode?.toLowerCase().includes(term);
}

function useStatementPreviewCopy() {
  const t = useTranslations("queryWorkbench");
  return (preview: string | null | undefined): string =>
    !preview
      ? t("history.emptyStatus")
      : preview === STATEMENT_WITHHELD
        ? t("history.statementWithheld")
        : preview;
}

function useHistoryErrorCopy() {
  const t = useTranslations("queryWorkbench");
  return (code: string | null | undefined): string =>
    code && t.has(`error.${code}`) ? t(`error.${code}`) : t("error.unavailable");
}

function formatDuration(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms < 0) return "\u2014";
  if (ms < 1000) {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(ms) + " ms";
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(ms / 1000) + " s";
}

function formatRowCount(count: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(count);
}

function formatRelativeTime(iso: string, locale: string, now = Date.now()): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const deltaSec = Math.round((ts - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(deltaSec);
  if (abs < 60) return rtf.format(deltaSec, "second");
  if (abs < 3600) return rtf.format(Math.round(deltaSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(deltaSec / 3600), "hour");
  return rtf.format(Math.round(deltaSec / 86400), "day");
}

function formatAbsoluteTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" }).format(date);
}

function HistoryDetailSheet({
  open,
  execution,
  canInsertSqlDraft,
  onClose,
  onClosed,
  triggerRef,
  onRestoreStatement,
  restoreError,
  isRestoringStatement = false,
  restoreBlocked = false,
}: {
  open: boolean;
  /** Detail sheets exist only for persisted terminal rows (kind=execution). */
  execution: QueryExecutionHistoryExecution | null;
  canInsertSqlDraft?: boolean;
  onClose: () => void;
  onClosed: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  onRestoreStatement?: (execution: QueryExecutionRecord) => void;
  restoreError?: string | null;
  isRestoringStatement?: boolean;
  restoreBlocked?: boolean;
}) {
  const t = useTranslations("queryWorkbench");
  const locale = useLocale();
  const previewCopy = useStatementPreviewCopy();
  const errorCopy = useHistoryErrorCopy();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const sheetId = useId();
  const byoaHandoffRef = useRef(false);

  const finalFocus = useCallback((): HTMLElement | false => {
    if (byoaHandoffRef.current) {
      const active = document.activeElement;
      if (active instanceof Element && active !== document.body && active !== document.documentElement &&
        !document.getElementById(sheetId)?.contains(active)) return false;
      return document.getElementById("byoa-drawer-close") ?? false;
    }
    const el = triggerRef.current;
    return el?.isConnected ? el : false;
  }, [sheetId, triggerRef]);

  const initialFocus = useCallback((): HTMLElement | false | void => {
    return closeButtonRef.current ?? false;
  }, []);

  // Reset only on open: the close handoff must survive deferred exit + finalFocus.
  useEffect(() => {
    if (open) byoaHandoffRef.current = false;
  }, [open]);

  if (!execution) return null;

  const canRestore = execution.canRestore;
  const canBindSqlDraft = canInsertSqlDraft === true && execution.targetResourceId > 0 &&
    ["mysql", "postgresql", "clickhouse", "tidb"].includes(execution.engine.trim().toLowerCase());

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) onClosed();
      }}
    >
      <SheetContent
        id={sheetId}
        side="bottom"
        finalFocus={finalFocus}
        initialFocus={initialFocus}
        aria-label={t("history.detail.title")}
      >
        <SheetHeader>
          <SheetTitle>{t("history.detail.title")}</SheetTitle>
          <SheetDescription>{previewCopy(execution.statementPreview)}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3 px-4 pb-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="font-medium text-muted-foreground">{t("lockEvidence.executionId")}</dt>
            <dd className="font-mono tabular-nums">{execution.id}</dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.timestamp")}</dt>
            <dd className="tabular-nums">{formatAbsoluteTime(execution.createdAt, locale)}</dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.actor")}</dt>
            <dd>{execution.actor?.displayName || t("history.unknownActor")}</dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.engine")}</dt>
            <dd>{execution.engine}</dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.status")}</dt>
            <dd>
              <ExecutionStatusIndicator
                status={execution.status}
                label={t(`history.status.${execution.status}`)}
              />
            </dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.preview")}</dt>
            <dd><code className="break-all font-mono text-xs">{previewCopy(execution.statementPreview)}</code></dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.rowCount")}</dt>
            <dd className="tabular-nums">{formatRowCount(execution.rowCount, locale)}</dd>
            <dt className="font-medium text-muted-foreground">{t("history.detail.duration")}</dt>
            <dd className="tabular-nums">{formatDuration(execution.durationMs, locale)}</dd>
            {(execution.errorCode || execution.errorMessage) && (
              <>
                <dt className="font-medium text-muted-foreground">{t("history.detail.error")}</dt>
                <dd className="text-rose-800 dark:text-rose-300">
                  {errorCopy(execution.errorCode)}
                  {execution.errorCode ? (
                    <code className="ml-2 text-xs text-muted-foreground">{execution.errorCode}</code>
                  ) : null}
                </dd>
              </>
            )}
          </dl>
          {execution.engine.trim().toLowerCase() === "postgresql" && <PGLockEvidence evidence={execution.lockEvidence} />}
        </div>
        <div className="px-4 pb-4">
          {canRestore && onRestoreStatement ? (
            restoreBlocked ? (
              <p role="alert" className="ch-arrival mb-2 text-sm text-amber-800 dark:text-amber-300">
                {t("workspace.limitReached")}
              </p>
            ) : restoreError ? (
              <p role="alert" className="ch-arrival mb-2 text-sm text-rose-800 dark:text-rose-300">
                {restoreError === "query_execution_not_found"
                  ? t("error.query_execution_not_found")
                  : t("history.restoreFailed")}
              </p>
            ) : null
          ) : null}
          <div className="flex flex-wrap items-start gap-2">
            {canRestore && onRestoreStatement && !restoreBlocked ? (
              <Button type="button" variant="outline" disabled={isRestoringStatement} onClick={() => onRestoreStatement(execution)}>
                {isRestoringStatement ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                {t("history.restore")}
              </Button>
            ) : null}
            <CopyAgentContextButton
              locale={locale}
              contextKey={`query_execution:${execution.targetResourceId}:${execution.id}:${execution.status}`}
              buildEnvelope={() =>
                buildQueryExecutionContext({
                  targetId: execution.targetResourceId,
                  engine: execution.engine,
                  database: execution.database,
                  schema: execution.schema,
                  executionId: execution.id,
                  status: execution.status,
                  errorCode: execution.errorCode,
                  rowCount: execution.rowCount,
                  durationMs: execution.durationMs,
                })
              }
              data-testid="history-detail-copy-agent-context"
            />
            <ByoaTriggerButton
              action="query_assist"
              localQueryBinding={canBindSqlDraft ? {
                targetId: execution.targetResourceId,
                engine: execution.engine,
                database: execution.database || null,
                schema: execution.schema || null,
              } : undefined}
              buildEnvelope={() =>
                buildQueryExecutionContext({
                  targetId: execution.targetResourceId,
                  engine: execution.engine,
                  database: execution.database,
                  schema: execution.schema,
                  executionId: execution.id,
                  status: execution.status,
                  errorCode: execution.errorCode,
                  rowCount: execution.rowCount,
                  durationMs: execution.durationMs,
                })
              }
              onTriggered={() => {
                byoaHandoffRef.current = true;
                onClose();
              }}
              data-testid="history-detail-byoa-trigger"
            />
            <Button type="button" variant="outline" ref={closeButtonRef} onClick={onClose}>{t("history.detail.close")}</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function QueryHistoryPanel({
  status, items, error, onRetry, nextCursor, filter, isLoadingMore, appendError,
  onApplyFilter, onClearFilter, onLoadMore, detailExecution, canInsertSqlDraft, onOpenDetail, onCloseDetail,
  onRestoreStatement, restoreError, isRestoringStatement, restoreBlocked,
}: QueryHistoryPanelProps) {
  const t = useTranslations("queryWorkbench");
  const locale = useLocale();
  const previewCopy = useStatementPreviewCopy();
  const errorCopy = useHistoryErrorCopy();

  const statusItems = [
    { value: "all", label: t("history.filter.status.all") },
    ...STATUS_FILTER_VALUES.map((s) => ({ value: s, label: t(`history.filter.status.${s}`) })),
  ];

  // WHY: the trigger element must be captured synchronously from the click or
  // keyboard activation event, before the Sheet mounts and Base UI moves focus
  // into the dialog. A child useEffect (the prior approach) ran AFTER Base UI
  // had already focused the dialog content, so document.activeElement pointed
  // at the dialog, not the row. This ref is component-local only — never stored
  // in worksheet persistence state (only selectedRecordId: number is persisted).
  const detailTriggerRef = useRef<HTMLElement | null>(null);

  const openDetailFromEvent = useCallback((record: QueryExecutionRecord, event: React.SyntheticEvent) => {
    detailTriggerRef.current = event.currentTarget as HTMLElement;
    onOpenDetail(record);
  }, [onOpenDetail]);

  const [localStatus, setLocalStatus] = useState(filter.status ?? "");
  const [localFrom, setLocalFrom] = useState(filter.from ?? "");
  const [localTo, setLocalTo] = useState(filter.to ?? "");
  const [keyword, setKeyword] = useState("");
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);

  // Controlled filter → local draft sync on external reset (Clear, target switch)
  useEffect(() => {
    setLocalStatus(filter.status ?? "");
    setLocalFrom(filter.from ?? "");
    setLocalTo(filter.to ?? "");
  }, [filter.status, filter.from, filter.to]);

  const handleApply = useCallback(() => {
    onApplyFilter({
      ...(localStatus ? { status: localStatus } : {}),
      ...(localFrom ? { from: localFrom } : {}),
      ...(localTo ? { to: localTo } : {}),
    });
  }, [localStatus, localFrom, localTo, onApplyFilter]);

  const handleClear = useCallback(() => {
    setLocalStatus("");
    setLocalFrom("");
    setLocalTo("");
    onClearFilter();
  }, [onClearFilter]);

  const [latchedDetail, clearLatchedDetail] = useLatchedValue(
    detailExecution,
    Boolean(detailExecution),
  );

  if (status === "idle" || status === "loading") {
    return (
      <div className="space-y-2.5 p-4">
        <p className="inline-flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          {t("history.loading")}
        </p>
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-5/6 rounded-md" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="ch-arrival space-y-2 p-4" role="alert">
        <p className="text-sm text-destructive">{t("history.loadError")}</p>
        {error ? <p className="text-xs text-muted-foreground">{error}</p> : null}
        {onRetry ? <Button type="button" variant="outline" size="sm" data-history-focus-target onClick={onRetry}>{t("history.retry")}</Button> : null}
      </div>
    );
  }

  const hasActiveFilter = Boolean(filter.status || filter.from || filter.to);
  const term = keyword.trim().toLowerCase();
  const visibleItems = term ? items.filter((record) => matchesLoadedHistory(record, term)) : items;

  function changeKeyword(value: string) {
    setKeyword(value);
    if (detailExecution && !matchesLoadedHistory(detailExecution, value.trim().toLowerCase())) onCloseDetail();
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-2" role="group" aria-label={t("history.filter.status.label")}>
        <div className="flex flex-col gap-1">
          <label htmlFor="history-filter-status" className="text-xs text-muted-foreground">{t("history.filter.status.label")}</label>
          <Select
            value={localStatus || "all"}
            items={statusItems}
            onValueChange={(v) => setLocalStatus(!v || v === "all" ? "" : v)}
          >
            <SelectTrigger id="history-filter-status" className="h-8 w-[140px]" aria-label={t("history.filter.status.label")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("history.filter.status.all")}</SelectItem>
              {STATUS_FILTER_VALUES.map((s) => <SelectItem key={s} value={s}>{t(`history.filter.status.${s}`)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="history-filter-from" className="text-xs text-muted-foreground">{t("history.filter.from.label")}</label>
          <Input id="history-filter-from" type="date" className="h-8 w-[150px]" value={localFrom} onChange={(e) => setLocalFrom(e.target.value)} aria-label={t("history.filter.from.label")} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="history-filter-to" className="text-xs text-muted-foreground">{t("history.filter.to.label")}</label>
          <Input id="history-filter-to" type="date" className="h-8 w-[150px]" value={localTo} onChange={(e) => setLocalTo(e.target.value)} aria-label={t("history.filter.to.label")} />
        </div>
        <Button type="button" variant="default" size="sm" onClick={handleApply}>{t("history.filter.apply")}</Button>
        {hasActiveFilter && <Button type="button" variant="outline" size="sm" onClick={handleClear}>{t("history.filter.clear")}</Button>}
      </div>

      <div className="space-y-1">
        <label htmlFor={searchId} className="text-xs font-medium text-muted-foreground">{t("history.search.label")}</label>
        <div className="flex flex-wrap items-center gap-2">
          <Input ref={searchRef} id={searchId} data-testid="history-search" data-history-focus-target type="search" value={keyword} maxLength={128} className="h-8 w-full sm:w-64"
            aria-describedby={`${searchId}-hint`} onChange={(event) => changeKeyword(event.target.value)} />
          {keyword && <Button type="button" variant="ghost" size="sm" onClick={() => {
            changeKeyword("");
            searchRef.current?.focus();
          }}>{t("history.search.clear")}</Button>}
        </div>
        <p id={`${searchId}-hint`} className="text-xs text-muted-foreground">{t("history.search.hint")}</p>
      </div>

      {visibleItems.length === 0 ? (
        <p className="text-sm text-muted-foreground" role={term ? "status" : undefined}>{t(term ? "history.search.noMatches" : "history.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.createdAt")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.actor")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.status")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.statement")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.rowCount")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.durationMs")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("history.column.error")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((record) => {
                // Claim rows project occupancy, not terminal history: no id,
                // no detail sheet, no restore. They render claimedAt + a
                // derived running/unknown status and stay non-interactive.
                const isClaim = record.kind === "claim";
                const timestamp = record.createdAt ?? (isClaim ? record.claimedAt : undefined);
                const absolute = timestamp ? formatAbsoluteTime(timestamp, locale) : "";
                  const isSelected = Boolean(
                    detailExecution &&
                      !isClaim &&
                      queryExecutionRecordKey(record) ===
                        queryExecutionRecordKey(detailExecution),
                  );
                  return (
                  <tr
                    key={queryExecutionRecordKey(record)}
                    data-state={isSelected ? "selected" : undefined}
                    className={cn(
                      "border-b border-border/60 align-top transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)]",
                      isClaim
                        ? "opacity-75"
                        : "cursor-pointer hover:bg-muted/45 data-[state=selected]:bg-primary/[0.07] dark:data-[state=selected]:bg-primary/[0.12]",
                    )}
                    {...(isClaim
                      ? {}
                      : {
                          onClick: (e: React.SyntheticEvent) => openDetailFromEvent(record, e),
                          onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetailFromEvent(record, e); } },
                          tabIndex: 0,
                          role: "button",
                          "aria-haspopup": "dialog" as const,
                          "aria-label": previewCopy(record.statementPreview),
                        })}
                  >
                    <td className="px-3 py-2 text-xs tabular-nums text-muted-foreground">
                      {timestamp ? (
                        <time dateTime={timestamp} title={absolute} aria-label={absolute}>{formatRelativeTime(timestamp, locale)}</time>
                      ) : (
                        t("history.emptyStatus")
                      )}
                    </td>
                    <td className="px-3 py-2 text-sm text-foreground">{record.actor?.displayName || t("history.unknownActor")}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <ExecutionStatusIndicator
                          status={record.status}
                          label={t(`history.status.${record.status}`)}
                          isClaim={isClaim}
                        />
                      </span>
                      {isClaim ? (
                        <span className="ml-1 rounded border border-border px-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                          {t("history.claimBadge")}
                        </span>
                      ) : null}
                    </td>
                    <td className="max-w-[280px] px-3 py-2 sm:max-w-[360px]"><code className="break-all font-mono text-xs text-foreground line-clamp-2">{previewCopy(record.statementPreview)}</code></td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">{isClaim ? "—" : formatRowCount(record.rowCount, locale)}</td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">{isClaim ? "—" : formatDuration(record.durationMs, locale)}</td>
                    <td className="px-3 py-2">
                      {record.errorCode || record.errorMessage ? (
                        <span className="text-xs text-rose-800 dark:text-rose-300">
                          {errorCopy(record.errorCode)}
                          {record.errorCode ? (
                            <code className="ml-1 text-muted-foreground">{record.errorCode}</code>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">{t("history.emptyStatus")}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {appendError && <p className="ch-arrival text-xs text-destructive" role="alert">{t("history.appendError")}</p>}

      {nextCursor && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={onLoadMore} disabled={isLoadingMore}>
            <StablePendingLabel
              pending={Boolean(isLoadingMore)}
              idle={t("history.loadMore")}
              pendingLabel={t("history.loadingMore")}
            />
          </Button>
        </div>
      )}

      <HistoryDetailSheet
        open={Boolean(detailExecution)}
        execution={latchedDetail}
        canInsertSqlDraft={canInsertSqlDraft}
        onClose={onCloseDetail}
        onClosed={clearLatchedDetail}
        triggerRef={detailTriggerRef}
        onRestoreStatement={onRestoreStatement}
        restoreError={restoreError}
        isRestoringStatement={isRestoringStatement}
        restoreBlocked={restoreBlocked}
      />
    </div>
  );
}
