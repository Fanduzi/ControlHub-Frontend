"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { useLocale, useTranslations } from "use-intl";

import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { ResourceLink } from "@/components/blocks/resource-link";
import { DataTableShell } from "@/components/blocks/data-table-shell";
import { EmptyState } from "@/components/blocks/empty-state";
import { MultiSelectFilter, readMultiSelectValues, buildMultiSelectParams } from "@/components/blocks/multi-select-filter";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebounceCallback } from "@/hooks/use-debounce";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime, formatLabel, formatRelativeDateTime } from "@/lib/format";
import { AUDIT_RESULT_DOT, AUDIT_RESULT_BORDER } from "@/lib/severity-colors";
import { ApiError } from "@/services/api-client";
import { exportAuditEvents } from "@/services/diagnostics";
import type { PageInfo } from "@/types/resource";
import type { AuditEventViewModel } from "@/types/view-models";

type AuditTableProps = {
  events: AuditEventViewModel[];
  pageInfo: PageInfo;
  environmentId?: number | null;
  targetResourceId?: number | null;
};

const columnHelper = createColumnHelper<AuditEventViewModel>();

const KNOWN_AUDIT_EVENT_TYPES = [
  "resource.created",
  "relation.created",
  "resource.updated",
  "inventory.resource.updated",
  "inventory.resource.bulk_updated",
  "inventory.profile.updated",
  "inventory.profile.deleted",
  "inventory.relationship.created",
  "inventory.relationship.deleted",
  "inventory.override.updated",
  "inventory.override.cleared",
  "inventory.ingestion.confirmed",
  "query.executed",
  "query_execution.killed",
  "query_access_request.submitted",
  "query_access_request.approved",
  "query_access_request.rejected",
  "query_access_request.revoked",
  "query_access_request.canceled",
  "query.explain",
  "query.credential.tested",
  "query.credential.updated",
  "query.credential.deleted",
  "query.schema.databases.listed",
  "query.schema.schemas.listed",
  "query.schema.catalog.searched",
  "query.schema.objects.listed",
  "query.schema.object.read",
  "query.schema.table_definition.read",
  "query.schema.relationship_map.read",
  "related_record_navigation",
  "auth.login",
  "auth.oidc.login",
  "auth.bearer",
  "auth.authorization",
  "audit.exported",
  "user.created",
  "user.updated",
  "user.sessions_revoked",
  "webhook.created",
  "webhook.updated",
  "webhook.deleted",
  "machine_principal.created",
  "machine_credential.rotated",
  "machine_credential.revoked",
  "data_export.submitted",
  "data_export.approved",
  "data_export.rejected",
  "data_export.cancelled",
  "data_export.revoked",
  "data_export.ready",
  "data_export.failed",
  "data_export.downloaded",
  "change.created",
  "change.updated",
  "change.submitted",
  "change.withdrawn",
  "change.approved",
  "change.rejected",
  "change.started",
  "change.completed",
  "change.cancelled",
  "sql_rollout.stage.approved",
  "change.sql_precheck.attached",
  "change.sql_execution_plan.compiled",
  "change.sql_execution.admitted",
  "change.sql_execution.control",
  "change.sql_execution.cutover_approved",
  "change.sql_execution.rolled_back",
  "change.sql_execution.reconciled",
  "query.disclosure_policy.created",
  "query.disclosure_policy.updated",
  "query.disclosure_policy.deleted",
  "query.disclosure_policy.bulk_updated",
  "query.schema.diff.computed",
  "workbook_engine.config_created",
  "workbook_engine.config_updated",
  "gitops.sql_revision.adopted",
  "db_diag.credential.created",
  "db_diag.credential.updated",
  "db_diag.target.created",
  "db_exec.credential.created",
  "db_exec.credential.updated",
  "incident.created",
  "incident.acknowledged",
  "incident.resolved",
  "runbook.created",
  "runbook.published",
  "runbook.execution.created",
  "scheduled_job.created",
  "scheduled_job.triggered",
  "team.created",
  "team.updated",
  "security_policy.updated",
  "security.kms.self_test",
] as const;

const KNOWN_AUDIT_RESULTS = [
  "success",
  "succeeded",
  "submitted",
  "approved",
  "warning",
  "error",
  "failure",
  "failed",
  "rejected",
  "revoked",
  "canceled",
  "denied",
  "unsupported",
] as const;

function updateMultiSelectParams(
  pathname: string,
  router: ReturnType<typeof useRouter>,
  searchParams: URLSearchParams,
  key: string,
  values: string[],
) {
  const params = buildMultiSelectParams(searchParams, key, values);
  router.replace(`${pathname}?${params.toString()}`);
}

function formatAuditValue(value: unknown) {
  if (value === undefined) return "—";
  if (typeof value === "string") return value === "" ? '""' : value;
  if (value === null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function AuditTable({
  events,
  pageInfo,
  environmentId,
  targetResourceId,
}: AuditTableProps) {
  const t = useTranslations();
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const [exportingFormat, setExportingFormat] = useState<"csv" | "json" | null>(
    null,
  );
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedEventTypes = readMultiSelectValues(searchParams, "eventType");
  const selectedResults = readMultiSelectValues(searchParams, "result");
  const urlSearch = searchParams.get("q") ?? "";
  const [search, setSearch] = useState(urlSearch);
  const expectedSearch = useRef<string | null>(null);
  const searchGeneration = useRef(0);

  useEffect(() => {
    if (expectedSearch.current !== null && urlSearch !== expectedSearch.current) return;
    expectedSearch.current = null;
    setSearch(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const acceptBrowserNavigation = () => {
      searchGeneration.current += 1;
      expectedSearch.current = null;
      setSearch(new URLSearchParams(window.location.search).get("q") ?? "");
    };
    window.addEventListener("popstate", acceptBrowserNavigation);
    return () => window.removeEventListener("popstate", acceptBrowserNavigation);
  }, []);

  const syncSearchToUrl = useDebounceCallback((value: string, generation: number) => {
    if (generation !== searchGeneration.current) return;
    const params = new URLSearchParams(searchParams.toString());
    if (value.trim()) {
      params.set("q", value);
    } else {
      params.delete("q");
    }
    params.set("page", "1");
    router.replace(`${pathname}?${params.toString()}`);
  }, 300);

  function getEventTypeLabel(eventType: string) {
    const key = eventType.replaceAll(".", "_");
    return t.has(`activityTimeline.eventTypes.${key}`)
      ? t(`activityTimeline.eventTypes.${key}`)
      : formatLabel(eventType);
  }

  function getResultLabel(result: string) {
    return t.has(`activityTimeline.results.${result}`)
      ? t(`activityTimeline.results.${result}`)
      : formatLabel(result);
  }

  function getOperationLabel(operation: "add" | "update" | "remove") {
    return t(`tables.audits.operations.${operation}`);
  }

  const eventTypes = Array.from(
    new Set([
      ...KNOWN_AUDIT_EVENT_TYPES,
      ...events.map((event) => event.eventType),
    ]),
  ).sort();

  const results = Array.from(
    new Set([...KNOWN_AUDIT_RESULTS, ...events.map((event) => event.result)]),
  ).sort();

  const eventTypeOptions = eventTypes.map((v) => ({
    value: v,
    label: getEventTypeLabel(v),
  }));

  const resultOptions = results.map((v) => ({
    value: v,
    label: getResultLabel(v),
  }));

  const columns = [
    columnHelper.accessor("eventType", {
      header: t("common.fields.action"),
      cell: (info) => {
        const result = info.row.original.result;
        const dotColor = AUDIT_RESULT_DOT[result] ?? "bg-muted-foreground";
        return (
          <span className="inline-flex items-center gap-2">
            <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
            {getEventTypeLabel(info.getValue())}
          </span>
        );
      },
    }),
    columnHelper.accessor("targetResourceName", {
      header: t("common.fields.resource"),
      cell: (info) =>
        info.row.original.targetResourceId ? (
          <ResourceLink href={`/resources/${info.row.original.targetResourceId}`}>
            {info.getValue()}
          </ResourceLink>
        ) : (
          <span className="text-sm text-foreground">{info.getValue()}</span>
        ),
    }),
    columnHelper.accessor("actorLabel", {
      header: t("common.fields.actor"),
      cell: (info) => {
        const row = info.row.original;
        const primary = info.getValue();
        const isSystem =
          (row.actor === null ||
            (row.actor === undefined && row.actorUserId === null)) &&
          !row.actorEmail &&
          (!primary || primary === "—");
        if (isSystem) {
          return (
            <span
              data-testid={`audit-actor-system-${row.id}`}
              className="text-sm italic text-muted-foreground"
            >
              {t("tables.audits.systemWorker")}
            </span>
          );
        }
        const email = row.actorEmail?.trim() || "";
        const showSecondaryEmail =
          email.length > 0 &&
          email.toLowerCase() !== primary.trim().toLowerCase();
        return (
          <div className="min-w-0">
            <span className="block truncate text-sm text-muted-foreground">
              {primary}
            </span>
            {showSecondaryEmail ? (
              <span
                data-testid={`audit-actor-email-${row.id}`}
                className="block truncate font-mono text-[11px] text-muted-foreground/80"
              >
                {email}
              </span>
            ) : null}
          </div>
        );
      },
    }),
    columnHelper.accessor("environmentLabel", {
      header: t("common.fields.environment"),
      cell: (info) => (
        <span className="text-sm text-muted-foreground">{info.getValue()}</span>
      ),
    }),
    columnHelper.display({
      id: "changes",
      header: t("common.fields.changeSummary"),
      cell: (info) => {
        const changes = info.row.original.changes ?? [];
        if (changes.length === 0) {
          return <span className="text-sm text-muted-foreground">—</span>;
        }
        return (
          <details className="group min-w-64 max-w-md text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 tabular-nums text-muted-foreground transition-colors duration-[var(--motion-tactile)] hover:text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] group-open:rotate-90 motion-reduce:transition-none"
              />
              <span>{t("tables.audits.changeCount", { count: changes.length })}</span>
            </summary>
            <ul className="mt-2 space-y-2 whitespace-normal break-words">
              {changes.map((change, index) => (
                <li key={`${change.field}-${index}`} className="grid gap-0.5">
                  <span className="font-medium text-foreground">
                    <code>{change.field}</code>
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {getOperationLabel(change.operation)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    <code className="break-all">{formatAuditValue(change.before)}</code>
                    <span aria-hidden="true"> → </span>
                    <code className="break-all">{formatAuditValue(change.after)}</code>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        );
      },
    }),
    columnHelper.accessor("createdAt", {
      header: t("common.fields.timestamp"),
      cell: (info) => (
        <span
          className="whitespace-nowrap text-sm tabular-nums text-muted-foreground"
          title={formatDateTime(info.getValue(), locale)}
        >
          {formatRelativeDateTime(info.getValue(), locale)}
        </span>
      ),
    }),
  ];

  const table = useReactTable({
    data: events,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  async function handleExport(format: "csv" | "json") {
    setExportingFormat(format);
    setExportNotice(null);
    setExportError(null);
    try {
      const result = await exportAuditEvents({
        format,
        q: search.trim() || undefined,
        eventTypes: selectedEventTypes,
        results: selectedResults,
        environmentId,
        targetResourceId,
      });

      const objectUrl = URL.createObjectURL(result.blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = result.filename;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }

      if (result.truncated) {
        setExportNotice(
          t("tables.audits.export.truncated", {
            count: result.exportedCount,
            total: result.totalMatched,
          }),
        );
      } else {
        setExportNotice(
          t("tables.audits.export.succeeded", {
            count: result.exportedCount,
            format: format.toUpperCase(),
          }),
        );
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setExportError(controlledErrorCopy(tErrors, err));
      } else {
        setExportError(t("tables.audits.export.failed"));
      }
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <DataTableShell
      title={t("tables.audits.title")}
      description={t("tables.audits.description")}
      controls={
        <>
          <Input
            value={search}
            onChange={(event) => {
              const value = event.target.value;
              const generation = searchGeneration.current + 1;
              searchGeneration.current = generation;
              expectedSearch.current = value.trim() ? value : "";
              setSearch(value);
              syncSearchToUrl(value, generation);
            }}
            placeholder={t("tables.audits.searchPlaceholder")}
            className="h-9 w-full sm:w-[240px] border-border bg-background py-2"
          />
          <MultiSelectFilter
            label={t("tables.audits.filterEventType")}
            options={eventTypeOptions}
            selectedValues={selectedEventTypes}
            onValuesChange={(values) =>
              updateMultiSelectParams(pathname, router, searchParams, "eventType", values)
            }
            className="w-full sm:w-[200px]"
          />
          <MultiSelectFilter
            label={t("tables.audits.filterResult")}
            options={resultOptions}
            selectedValues={selectedResults}
            onValuesChange={(values) =>
              updateMultiSelectParams(pathname, router, searchParams, "result", values)
            }
            className="w-full sm:w-[180px]"
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => {
                void handleExport("csv");
              }}
            >
              <Download className="mr-1.5 size-3.5" aria-hidden />
              {exportingFormat === "csv"
                ? t("tables.audits.export.exporting")
                : t("tables.audits.export.csvButton")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => {
                void handleExport("json");
              }}
            >
              <Download className="mr-1.5 size-3.5" aria-hidden />
              {exportingFormat === "json"
                ? t("tables.audits.export.exporting")
                : t("tables.audits.export.jsonButton")}
            </Button>
          </div>
        </>
      }
      pagination={<PaginationControls pageInfo={pageInfo} />}
    >
      {exportNotice ? (
        <p
          role="status"
          className="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
        >
          {exportNotice}
        </p>
      ) : null}
      {exportError ? (
        <p
          role="alert"
          className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {exportError}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="bg-muted/20 hover:bg-muted/20"
              >
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-6">
                  <EmptyState
                    title={t("tables.audits.emptyTitle")}
                    description={t("tables.audits.emptyDescription")}
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={`transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 ${AUDIT_RESULT_BORDER[row.original.result] ?? ""}`}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </DataTableShell>
  );
}
