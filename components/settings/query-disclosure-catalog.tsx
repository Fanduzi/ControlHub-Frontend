"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, Sparkles } from "lucide-react";
import { useTranslations } from "use-intl";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  browseDisclosureCatalog,
  bulkUpsertDisclosurePolicies,
} from "@/services/query-disclosure";
import {
  getObjectDetails,
  getSchemaDatabases,
  getSchemaObjects,
  getSchemaSchemas,
} from "@/services/query-schema";
import type {
  DisclosureCatalog,
  DisclosurePolicy,
  DisclosurePolicyBulkResponse,
  DisclosurePolicyScope,
  ResultDisclosureMode,
} from "@/types/query-disclosure";
import type { QueryTarget } from "@/types/query-target";

const BROWSABLE_ENGINES = new Set([
  "mysql",
  "mariadb",
  "percona",
  "tidb",
  "postgresql",
]);

const MAX_BULK_ITEMS = 200;

const PII_COLUMN_PATTERN =
  /(?:^|_)(?:id_?card|id_?no|id_?num(?:ber)?|national_?id|ssn|social_?security|passport|driver_?licen[cs]e|identity(?:_?no|_?num|_?card)?|citizen_?id|resident_?id|hkid|phone|mobile|cell(?:_?phone)?|tel(?:ephone)?|email|e_?mail|password|passwd|pwd|passphrase|secret|token|api_?key|access_?key|private_?key|priv_?key|auth_?key|session_?key|credential|salt|totp|otp|pin(?:_?code)?|pem|mnemonic|seed_?phrase|bearer|cookie|jwt|key_?hash|bank_?account|bank_?card|card_?no|card_?num(?:ber)?|credit_?card|debit_?card|iban|cvv|cvc|routing(?:_?no|_?num)?|acct(?:_?no|_?num)?|account_?no|account_?num|alipay|wechat(?:_?pay|_?id)?|open_?id|union_?id|salary|income|wage|payroll|address|street|home_?addr|birth(?:day|_?date)?|dob|tax_?id|tin|ein)(?:$|_)/i;

const PII_COMMENT_PATTERN =
  /(?:密码|口令|密钥|私钥|令牌|凭证|身份证|证件号|护照|驾驶证|银行卡|卡号|手机号|电话|邮箱|住址|地址|生日|出生日期|薪资|工资|社保|税号|\b(?:password|passphrase|secret|token|credential|private\s+key|ssn|social\s+security|passport|credit\s+card|bank\s+card|bank\s+account|phone|mobile|email|address|salary|tax\s+id)\b)/i;

export function isLikelySensitiveColumn(
  columnName: string,
  comment?: string | null,
): boolean {
  if (PII_COLUMN_PATTERN.test(columnName.trim())) return true;
  if (comment && PII_COMMENT_PATTERN.test(comment.trim())) return true;
  return false;
}

function disclosureModeRank(mode?: ResultDisclosureMode): number {
  switch (mode) {
    case "blocked":
      return 3;
    case "masked_no_copy":
      return 2;
    case "raw_copy_allowed":
      return 1;
    default:
      return 0;
  }
}

function stricterDisclosureMode(
  ...modes: Array<ResultDisclosureMode | undefined>
): ResultDisclosureMode {
  let best: ResultDisclosureMode = "raw_copy_allowed";
  let bestRank = 0;
  for (const mode of modes) {
    const rank = disclosureModeRank(mode);
    if (mode && rank > bestRank) {
      best = mode;
      bestRank = rank;
    }
  }
  return best;
}

export function usesPersonalDisclosureCatalog(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  if (engine !== "mysql" && engine !== "postgresql") return false;
  if (["Development", "Staging"].includes(target.connectionContext.environment)) {
    return true;
  }
  return Boolean(
    target.connections?.some((row) => row.environmentPolicy === "non_prod_only"),
  );
}

export function canBrowseDisclosureCatalog(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  if (!BROWSABLE_ENGINES.has(engine)) return false;
  if (usesPersonalDisclosureCatalog(target)) return true;
  return target.readiness === "ready";
}

type Props = {
  target: QueryTarget;
  initialDatabase?: string;
  initiallyOpen: boolean;
  policies: DisclosurePolicy[] | null;
  onSelect: (scope: DisclosurePolicyScope, policy?: DisclosurePolicy) => void;
  onBulkSaved?: (result: DisclosurePolicyBulkResponse) => void;
};

export function QueryDisclosureCatalog({
  target,
  initialDatabase,
  initiallyOpen,
  policies,
  onSelect,
  onBulkSaved,
}: Props) {
  const t = useTranslations("queryDisclosureSettings");
  const tErrors = useTranslations("errors");
  const headingId = useId();
  const connectionId = useId();
  const schemaId = useId();

  const engine = target.connectionContext.engine.toLowerCase();
  const postgres = engine === "postgresql";
  const usePersonalApi = usesPersonalDisclosureCatalog(target);
  const isProduction =
    target.connectionContext.environment.toLowerCase() === "production";

  const connections = (target.connections ?? []).filter(
    (row) => row.enabled && row.runtime === "secret_resolved",
  );
  const [open, setOpen] = useState(initiallyOpen);
  const [database, setDatabase] = useState(
    initialDatabase ?? (connections.length === 1 ? connections[0]!.database : ""),
  );
  const [availableDatabases, setAvailableDatabases] = useState<string[]>([]);
  const [schemaName, setSchemaName] = useState(() => {
    if (!postgres) return "";
    const conn = connections.find(
      (row) => row.database === (initialDatabase ?? connections[0]?.database),
    );
    return conn?.defaultSchema || "public";
  });
  const [availableSchemas, setAvailableSchemas] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [table, setTable] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: DisclosureCatalog | null;
  }>();

  // Bulk configuration state scoped to the currently open table.
  const [bulkScopeKey, setBulkScopeKey] = useState("");
  const [bulkSelection, setBulkSelection] = useState<
    Record<string, ResultDisclosureMode>
  >({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load database list for non-personal schema explorer mode (Production / TiDB / MariaDB).
  useEffect(() => {
    if (!open || usePersonalApi || postgres) return;
    const controller = new AbortController();
    void getSchemaDatabases(target.resourceId, {
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = res.items.map((item) => item.name);
        setAvailableDatabases(names);
        setDatabase((prev) =>
          prev && names.includes(prev) ? prev : (names[0] ?? prev),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvailableDatabases([]);
        }
      });
    return () => controller.abort();
  }, [open, usePersonalApi, postgres, target.resourceId, retry]);

  // Load schema list for Production PostgreSQL targets.
  useEffect(() => {
    if (!open || usePersonalApi || !postgres || !database) return;
    const controller = new AbortController();
    void getSchemaSchemas(target.resourceId, {
      database,
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = res.items.map((item) => item.name);
        setAvailableSchemas(names);
        setSchemaName((prev) => {
          if (prev && names.includes(prev)) return prev;
          const conn = connections.find((row) => row.database === database);
          if (conn?.defaultSchema && names.includes(conn.defaultSchema)) {
            return conn.defaultSchema;
          }
          return names.includes("public") ? "public" : (names[0] ?? prev);
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvailableSchemas([]);
        }
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, usePersonalApi, postgres, target.resourceId, database, retry]);

  const validConnection = usePersonalApi
    ? !postgres || connections.some((row) => row.database === database)
    : postgres
      ? connections.some((row) => row.database === database) && Boolean(schemaName)
      : Boolean(database);

  const key = JSON.stringify([
    target.resourceId,
    usePersonalApi ? "personal" : "schema",
    database,
    usePersonalApi ? null : schemaName || null,
    table ?? null,
    page,
    retry,
  ]);
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (!open || !validConnection) return;
    const controller = new AbortController();

    if (usePersonalApi) {
      void browseDisclosureCatalog(
        target.resourceId,
        {
          ...(postgres && { database }),
          ...(table === undefined ? { page } : { table }),
        },
        controller.signal,
      ).then(
        (data) => {
          if (controller.signal.aborted) return;
          if (
            data.targetId !== target.resourceId ||
            data.engine !== target.connectionContext.engine ||
            (postgres && (data.database !== database || !data.schema)) ||
            (table !== undefined &&
              (data.tables.length !== 1 || data.tables[0]?.name !== table))
          ) {
            setResult({ key, data: null });
            return;
          }
          setResult({ key, data });
        },
        () => {
          if (!controller.signal.aborted) setResult({ key, data: null });
        },
      );
      return () => controller.abort();
    }

    // Production / TiDB / MariaDB / Percona schema browsing via governed schema endpoints.
    if (table === undefined) {
      void getSchemaObjects(target.resourceId, {
        database,
        ...(postgres && schemaName ? { schema: schemaName } : {}),
        kind: "table",
        page,
        pageSize: 50,
        signal: controller.signal,
      }).then(
        (res) => {
          if (controller.signal.aborted) return;
          const catalog: DisclosureCatalog = {
            targetId: target.resourceId,
            engine: postgres ? "postgresql" : "mysql",
            database,
            ...(postgres && schemaName ? { schema: schemaName } : {}),
            truncated: res.pageInfo.hasNextPage,
            ...(res.pageInfo.hasNextPage ? { nextPage: page + 1 } : {}),
            tables: res.items.map((item) => ({
              name: item.name,
            })),
          };
          setResult({ key, data: catalog });
        },
        () => {
          if (!controller.signal.aborted) setResult({ key, data: null });
        },
      );
      return () => controller.abort();
    }

    void getObjectDetails(target.resourceId, {
      database,
      ...(postgres && schemaName ? { schema: schemaName } : {}),
      name: table,
      kind: "table",
      signal: controller.signal,
    }).then(
      (detailRes) => {
        if (controller.signal.aborted) return;
        const catalog: DisclosureCatalog = {
          targetId: target.resourceId,
          engine: postgres ? "postgresql" : "mysql",
          database,
          ...(postgres && schemaName ? { schema: schemaName } : {}),
          truncated: Boolean(detailRes.truncated?.columns),
          tables: [
            {
              name: detailRes.name,
              columns: detailRes.columns.map((col) => ({
                name: col.name,
                dataType: col.databaseType,
                nullable: col.nullable,
              })),
            },
          ],
        };
        setResult({ key, data: catalog });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key, data: null });
      },
    );
    return () => controller.abort();
  }, [
    open,
    validConnection,
    usePersonalApi,
    postgres,
    database,
    schemaName,
    table,
    page,
    key,
    target.resourceId,
    target.connectionContext.engine,
  ]);

  const data = current?.data;
  const detail = table !== undefined ? data?.tables[0] : undefined;
  const activeScopeKey =
    data && detail
      ? `${data.targetId}::${data.database}::${data.schema ?? ""}::${detail.name}`
      : "";

  if (activeScopeKey !== bulkScopeKey) {
    setBulkScopeKey(activeScopeKey);
    setBulkSelection({});
    setBulkError(null);
  }

  const policyByColumn = new Map(
    (policies ?? [])
      .filter(
        (p) =>
          p.targetResourceId === target.resourceId &&
          p.databaseName === data?.database &&
          (p.schemaName ?? "") === (data?.schema ?? "") &&
          p.objectName === table,
      )
      .map((p) => [p.columnName, p]),
  );

  const columns = detail?.columns ?? [];
  const selectedColumnNames = Object.keys(bulkSelection);
  const maxSelectableCount = Math.min(columns.length, MAX_BULK_ITEMS);
  const exceedsBulkLimit = columns.length > MAX_BULK_ITEMS;
  const allSelected =
    maxSelectableCount > 0 && selectedColumnNames.length >= maxSelectableCount;

  function defaultModeForColumn(
    columnName: string,
    comment?: string | null,
  ): ResultDisclosureMode {
    const existing = policyByColumn.get(columnName)?.mode;
    if (existing) return existing;
    return isLikelySensitiveColumn(columnName, comment)
      ? "masked_no_copy"
      : "raw_copy_allowed";
  }

  function toggleBulkColumn(columnName: string, comment?: string | null) {
    setBulkError(null);
    setBulkSelection((prev) => {
      const next = { ...prev };
      if (columnName in next) {
        delete next[columnName];
      } else {
        if (Object.keys(next).length >= MAX_BULK_ITEMS) return prev;
        next[columnName] = defaultModeForColumn(columnName, comment);
      }
      return next;
    });
  }

  function toggleSelectAll() {
    setBulkError(null);
    if (allSelected) {
      setBulkSelection({});
      return;
    }
    const next: Record<string, ResultDisclosureMode> = {};
    for (const col of columns.slice(0, MAX_BULK_ITEMS)) {
      next[col.name] =
        bulkSelection[col.name] ?? defaultModeForColumn(col.name, col.comment);
    }
    setBulkSelection(next);
  }

  function applyPiiPreset() {
    setBulkError(null);
    const next: Record<string, ResultDisclosureMode> = {};
    for (const col of columns.slice(0, MAX_BULK_ITEMS)) {
      const presetMode: ResultDisclosureMode = isLikelySensitiveColumn(
        col.name,
        col.comment,
      )
        ? "masked_no_copy"
        : "raw_copy_allowed";
      const existingServerMode = policyByColumn.get(col.name)?.mode;
      const existingDraftMode = bulkSelection[col.name];
      // Preset must NEVER loosen an already-restricted policy or stricter draft choice.
      next[col.name] = stricterDisclosureMode(
        presetMode,
        existingServerMode,
        existingDraftMode,
      );
    }
    setBulkSelection(next);
  }

  function changeBulkColumnMode(columnName: string, mode: ResultDisclosureMode) {
    setBulkError(null);
    setBulkSelection((prev) => {
      if (!(columnName in prev) && Object.keys(prev).length >= MAX_BULK_ITEMS) {
        return prev;
      }
      return { ...prev, [columnName]: mode };
    });
  }

  async function handleBulkSave() {
    if (!data || !detail || selectedColumnNames.length === 0 || bulkSaving) {
      return;
    }
    setBulkSaving(true);
    setBulkError(null);
    try {
      const response = await bulkUpsertDisclosurePolicies({
        targetResourceId: data.targetId,
        databaseName: data.database,
        ...(data.schema ? { schemaName: data.schema } : {}),
        items: selectedColumnNames.slice(0, MAX_BULK_ITEMS).map((colName) => ({
          objectName: detail.name,
          columnName: colName,
          mode: bulkSelection[colName]!,
        })),
      });
      if (!mountedRef.current) return;
      setBulkSelection({});
      onBulkSaved?.(response);
    } catch (err) {
      if (!mountedRef.current) return;
      setBulkError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : t("operationError"),
      );
    } finally {
      if (mountedRef.current) {
        setBulkSaving(false);
      }
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-sm font-semibold">
              {t("catalog.title")}
            </h2>
            {isProduction ? (
              <Badge
                variant="outline"
                data-testid="disclosure-catalog-prod-warning"
                className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200"
              >
                <AlertTriangle className="size-3" aria-hidden />
                {t("catalog.productionWarningBadge")}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {t("catalog.description")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => {
            if (!open) {
              setResult(undefined);
              setRetry((value) => value + 1);
            }
            setOpen(!open);
          }}
        >
          {t(open ? "catalog.hide" : "catalog.browse")}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "ml-1 size-3.5 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </Button>
      </div>
      <CollapsibleMotion open={open} innerClassName="space-y-3 pt-1">
        {postgres ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={connectionId} className="text-sm">
                {t("catalog.connection")}
              </label>
              <select
                id={connectionId}
                value={
                  connections.some((row) => row.database === database)
                    ? database
                    : ""
                }
                onChange={(event) => {
                  const nextDb = event.target.value;
                  setDatabase(nextDb);
                  const conn = connections.find((row) => row.database === nextDb);
                  if (conn?.defaultSchema) {
                    setSchemaName(conn.defaultSchema);
                  }
                  setTable(undefined);
                  setPage(1);
                }}
                className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
              >
                <option value="">{t("catalog.chooseConnection")}</option>
                {connections.map((row) => (
                  <option key={row.database} value={row.database}>
                    {row.database} / {row.defaultSchema}
                  </option>
                ))}
              </select>
            </div>
            {!usePersonalApi && availableSchemas.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={schemaId} className="text-sm">
                  {t("schemaLabel")}
                </label>
                <select
                  id={schemaId}
                  value={schemaName}
                  onChange={(event) => {
                    setSchemaName(event.target.value);
                    setTable(undefined);
                    setPage(1);
                  }}
                  className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
                >
                  {availableSchemas.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        ) : !usePersonalApi ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={connectionId} className="text-sm">
              {t("databaseLabel")}
            </label>
            <select
              id={connectionId}
              value={database}
              onChange={(event) => {
                setDatabase(event.target.value);
                setTable(undefined);
                setPage(1);
              }}
              className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
            >
              <option value="">{t("catalog.chooseDatabase")}</option>
              {availableDatabases.map((dbName) => (
                <option key={dbName} value={dbName}>
                  {dbName}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {!validConnection ? (
          <p role="status" className="text-sm text-muted-foreground">
            {postgres ? t("catalog.chooseConnection") : t("catalog.chooseDatabase")}
          </p>
        ) : current === null ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("catalog.loading")}
          </p>
        ) : data === null ? (
          <div className="ch-arrival flex items-center gap-2">
            <p role="alert" className="text-sm text-destructive">
              {t("catalog.unavailable")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRetry((value) => value + 1)}
            >
              {t("catalog.retry")}
            </Button>
            {table !== undefined && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTable(undefined)}
              >
                {t("catalog.back")}
              </Button>
            )}
          </div>
        ) : (
          data && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {detail && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setTable(undefined)}
                  >
                    {t("catalog.back")}
                  </Button>
                )}
                <span className="break-all font-mono">
                  {[data.database, data.schema, table].filter(Boolean).join(" / ")}
                </span>
              </div>
              {detail ? (
                <>
                  {detail.comment && (
                    <p className="break-words text-sm text-muted-foreground">
                      {detail.comment}
                    </p>
                  )}

                  {columns.length > 0 && policies !== null ? (
                    <div
                      data-testid="disclosure-bulk-toolbar"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground">
                          <input
                            type="checkbox"
                            data-testid="disclosure-bulk-select-all"
                            checked={allSelected}
                            disabled={bulkSaving}
                            onChange={toggleSelectAll}
                            className="accent-primary"
                          />
                          <span>{t("catalog.bulkSelectAll")}</span>
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid="disclosure-bulk-preset-pii"
                          disabled={bulkSaving}
                          onClick={applyPiiPreset}
                          className="h-7 gap-1.5 text-xs"
                        >
                          <Sparkles className="size-3.5 text-primary" aria-hidden />
                          {t("catalog.bulkPresetPii")}
                        </Button>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        data-testid="disclosure-bulk-save-button"
                        disabled={selectedColumnNames.length === 0 || bulkSaving}
                        onClick={() => void handleBulkSave()}
                        className="h-7 gap-1.5 text-xs"
                      >
                        {bulkSaving ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden />
                        ) : null}
                        {bulkSaving
                          ? t("catalog.bulkSaving")
                          : t("catalog.bulkSaveButton", {
                              count: selectedColumnNames.length,
                            })}
                      </Button>
                    </div>
                  ) : null}

                  {exceedsBulkLimit ? (
                    <p
                      data-testid="disclosure-bulk-cap-notice"
                      className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200"
                    >
                      {t("catalog.bulkCapNotice", {
                        cap: MAX_BULK_ITEMS,
                        total: columns.length,
                      })}
                    </p>
                  ) : null}

                  {bulkError ? (
                    <p
                      role="alert"
                      data-testid="disclosure-bulk-error"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {bulkError}
                    </p>
                  ) : null}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[36rem] text-left text-sm">
                      <thead className="border-b text-xs text-muted-foreground">
                        <tr>
                          <th scope="col" className="w-8 px-2 py-2">
                            <span className="sr-only">
                              {t("catalog.bulkSelectColumn")}
                            </span>
                          </th>
                          <th scope="col" className="px-2 py-2">
                            {t("columnLabel")}
                          </th>
                          <th scope="col" className="px-2 py-2">
                            {t("catalog.comment")}
                          </th>
                          <th scope="col" className="px-2 py-2">
                            {t("catalog.disclosure")}
                          </th>
                          <th scope="col" className="px-2 py-2">
                            {t("catalog.bulkModeColumn")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {columns.map((col) => {
                          const policy = policyByColumn.get(col.name);
                          const mode = policy?.mode;
                          const checked = col.name in bulkSelection;
                          const selectedMode =
                            bulkSelection[col.name] ??
                            mode ??
                            defaultModeForColumn(col.name, col.comment);
                          const likelyPii = isLikelySensitiveColumn(
                            col.name,
                            col.comment,
                          );
                          return (
                            <tr
                              key={col.name}
                              className="border-b align-top transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 last:border-0"
                            >
                              <td className="px-2 py-2.5">
                                <input
                                  type="checkbox"
                                  aria-label={col.name}
                                  data-testid={`disclosure-bulk-check-${col.name}`}
                                  checked={checked}
                                  disabled={policies === null || bulkSaving}
                                  onChange={() =>
                                    toggleBulkColumn(col.name, col.comment)
                                  }
                                  className="accent-primary"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    className="h-auto max-w-full whitespace-normal break-all p-0 font-mono"
                                    disabled={policies === null}
                                    onClick={() =>
                                      onSelect(
                                        {
                                          targetResourceId: data.targetId,
                                          databaseName: data.database,
                                          ...(data.schema !== undefined && {
                                            schemaName: data.schema,
                                          }),
                                          objectName: detail.name,
                                          columnName: col.name,
                                        },
                                        policy,
                                      )
                                    }
                                  >
                                    {col.name}
                                  </Button>
                                  {likelyPii ? (
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/40 bg-amber-500/10 px-1 py-0 text-[10px] text-amber-700 dark:text-amber-300"
                                    >
                                      PII
                                    </Badge>
                                  ) : null}
                                </div>
                                <div className="font-mono text-xs text-muted-foreground">
                                  {col.dataType}
                                </div>
                              </td>
                              <td className="max-w-md break-words px-2 py-2 text-muted-foreground">
                                {col.comment}
                              </td>
                              <td className="px-2 py-2">
                                {t(
                                  policies === null
                                    ? "catalog.policyUnavailable"
                                    : mode === "raw_copy_allowed"
                                      ? "catalog.mcpEligible"
                                      : mode === "masked_no_copy"
                                        ? "modeMaskedNoCopy"
                                        : "catalog.noPolicy",
                                )}
                              </td>
                              <td className="px-2 py-2">
                                <select
                                  aria-label={`${col.name} ${t("catalog.bulkModeColumn")}`}
                                  data-testid={`disclosure-bulk-mode-${col.name}`}
                                  disabled={policies === null || bulkSaving}
                                  value={selectedMode}
                                  onChange={(e) =>
                                    changeBulkColumnMode(
                                      col.name,
                                      e.target.value as ResultDisclosureMode,
                                    )
                                  }
                                  className="rounded border border-input bg-background px-2 py-1 text-xs"
                                >
                                  <option value="raw_copy_allowed">
                                    {t("modeRawCopyAllowed")}
                                  </option>
                                  <option value="masked_no_copy">
                                    {t("modeMaskedNoCopy")}
                                  </option>
                                  <option value="blocked">
                                    {t("catalog.bulkModeBlocked")}
                                  </option>
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {data.truncated && (
                    <p className="text-xs text-muted-foreground">
                      {t("catalog.columnLimit")}
                    </p>
                  )}
                </>
              ) : (
                <>
                  {data.tables.length ? (
                    <ul className="divide-y">
                      {data.tables.map((item) => (
                        <li
                          key={item.name}
                          className="grid gap-1 px-1 py-2 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 sm:grid-cols-[minmax(8rem,1fr)_2fr]"
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="link"
                            className="h-auto justify-self-start whitespace-normal break-all p-0 font-mono"
                            onClick={() => setTable(item.name)}
                          >
                            {item.name}
                          </Button>
                          {item.comment && (
                            <span className="break-words text-sm text-muted-foreground">
                              {item.comment}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p role="status" className="text-sm text-muted-foreground">
                      {t("catalog.empty")}
                    </p>
                  )}
                  {(page > 1 || data.nextPage) && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page === 1}
                        onClick={() => setPage((value) => value - 1)}
                      >
                        {t("catalog.previous")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!data.nextPage}
                        onClick={() => {
                          if (data.nextPage) setPage(data.nextPage);
                        }}
                      >
                        {t("catalog.next")}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </>
          )
        )}
      </CollapsibleMotion>
    </section>
  );
}
