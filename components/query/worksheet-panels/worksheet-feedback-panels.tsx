"use client";

import { useTranslations } from "use-intl";
import {
  Eye,
  GitPullRequestArrow,
  Lock,
  Shield,
  TriangleAlert,
} from "lucide-react";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  executeErrorCopyCode,
  type DisclosureRevealTarget,
} from "@/components/query/query-result-table";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { useAdminRole } from "@/lib/auth-role";
import { isChangeSqlProposal, isReadOnlySqlProposal } from "@/lib/byoa-sql-extract";
import { savePendingChangeSql } from "@/lib/byoa-sql-handoff";
import Link from "@/lib/link";
import { QueryExecuteError, isRetryableControlledErrorCode } from "@/services/query-executions";

function parseBlockedColumnRevealTarget(
  rawColumnKey: string,
  targetId: number,
  database: string | null,
  schema: string | null,
): DisclosureRevealTarget | null {
  const parts = rawColumnKey
    .split(".")
    .map((p) => p.replace(/^["`]|["`]$/g, "").trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const columnName = parts[parts.length - 1]!;
  const objectName = parts[parts.length - 2]!;
  const inferredSchema = parts.length >= 3 ? parts[parts.length - 3] : (schema ?? undefined);
  const inferredDb = parts.length >= 4 ? parts[0] : (database ?? undefined);
  return {
    targetResourceId: targetId,
    ...(inferredDb ? { databaseName: inferredDb } : {}),
    ...(inferredSchema ? { schemaName: inferredSchema } : {}),
    objectName,
    columnName,
  };
}

export function ExecuteErrorPanel({
  error,
  onRetry,
  engine,
  targetId,
  targetEngine,
  isSqlInsertTarget,
  database,
  schema,
  templateMode,
  statement,
  onRequestDisclosureReveal,
}: {
  error: QueryExecuteError;
  onRetry: () => void;
  engine?: "redis" | "mongo";
  targetId: number;
  targetEngine?: string;
  isSqlInsertTarget: boolean;
  database: string | null;
  schema: string | null;
  templateMode?: boolean;
  statement?: string;
  onRequestDisclosureReveal?: (target: DisclosureRevealTarget) => void;
}) {
  const t = useTranslations("queryWorkbench");
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(session.identity);
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canDraftChange = role === "admin" || role === "editor";
  const copyCode = executeErrorCopyCode(error.code);
  const showRetry = isRetryableControlledErrorCode(error.code);
  const isDisclosureBlocked = error.code === "query_result_disclosure_blocked";
  const normalizedSql = (statement ?? "").trim();
  const isWriteRefusalError =
    error.code === "validation_failed" || error.code === "query_not_allowed";
  const showCreateChangeCta =
    canDraftChange &&
    isSqlInsertTarget &&
    isWriteRefusalError &&
    normalizedSql.length > 0 &&
    !isReadOnlySqlProposal(normalizedSql) &&
    isChangeSqlProposal(normalizedSql);
  const disclosureHref = (() => {
    const params = new URLSearchParams({
      targetId: String(targetId),
      catalog: "1",
    });
    if (database && database.trim() !== "") {
      params.set("database", database);
    }
    return `/settings/query-disclosure-policies?${params.toString()}`;
  })();
  const validationCopy =
    engine === "redis"
      ? "editor.redisValidationFailed"
      : engine === "mongo"
        ? "editor.mongoValidationFailed"
        : null;

  const rawDetailMessage = error.message?.trim() || "";
  const safeValidationDetail = (() => {
    if (error.code !== "validation_failed" || !rawDetailMessage) return null;
    const colOnTable = rawDetailMessage.match(
      /unknown column "([^"]{1,128})" on table "([^"]{1,128})"/i,
    );
    if (colOnTable) {
      return t("error.unknownColumnOnTable", {
        column: colOnTable[1]!,
        table: colOnTable[2]!,
      });
    }
    const unknownCol = rawDetailMessage.match(
      /unknown column "([^"]{1,128})"/i,
    );
    if (unknownCol) {
      return t("error.unknownColumn", { column: unknownCol[1]! });
    }
    if (/unknown column referenced in query/i.test(rawDetailMessage)) {
      return t("error.unknownColumnGeneric");
    }
    const unknownTbl = rawDetailMessage.match(
      /unknown (?:table|relation) "([^"]{1,128})"/i,
    );
    if (unknownTbl) {
      return t("error.unknownTable", { table: unknownTbl[1]! });
    }
    const syntaxNear = rawDetailMessage.match(
      /syntax error at or near "([^"]{1,64})"/i,
    );
    if (syntaxNear) {
      return t("error.syntaxErrorNear", { token: syntaxNear[1]! });
    }
    if (/^SQL syntax error$/i.test(rawDetailMessage)) {
      return t("error.sqlSyntaxError");
    }
    const isGenericValidationMsg =
      /^(?:query )?validation failed$/i.test(rawDetailMessage) ||
      /^invalid request$/i.test(rawDetailMessage);
    if (
      (targetEngine ?? "").trim().toLowerCase() === "clickhouse" &&
      !isGenericValidationMsg
    ) {
      return rawDetailMessage;
    }
    return null;
  })();

  const blockedColumnEntries = isDisclosureBlocked && error.details
    ? Object.entries(error.details).filter(([key]) => key.trim().length > 0)
    : [];

  const firstBlockedRevealTarget =
    blockedColumnEntries.length > 0
      ? parseBlockedColumnRevealTarget(
          blockedColumnEntries[0]![0],
          targetId,
          database,
          schema,
        )
      : null;

  function handleCreateSqlChangeDraft() {
    if (!normalizedSql) return;
    savePendingChangeSql(normalizedSql, operatorScope, {
      source: "query_workbench",
      targetId,
      ...(database ? { database } : {}),
      ...(schema ? { schema } : {}),
      ...(targetEngine ? { engine: targetEngine } : {}),
      executionKind: "managed_sql",
    });
  }

  function disclosureReasonLabel(reason: string): string {
    switch (reason) {
      case "missing_policy":
        return t("error.disclosureReasonMissingPolicy");
      case "clause_requires_raw":
        return t("error.disclosureReasonClauseRequiresRaw");
      case "invalid_policy":
        return t("error.disclosureReasonInvalidPolicy");
      case "blocked_policy":
      case "blocked":
        return t("error.disclosureReasonBlocked");
      default:
        return t("error.disclosureReasonBlocked");
    }
  }

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-rose-800 dark:text-rose-300">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {validationCopy !== null && copyCode === "validation_failed"
          ? t(validationCopy)
          : safeValidationDetail && copyCode === "validation_failed"
            ? t("error.sqlValidationDiagnosticTitle")
            : t(`error.${copyCode}`)}
      </p>
      {safeValidationDetail ? (
        <p
          data-testid="query-error-detail"
          className="rounded border border-rose-500/25 bg-background/80 px-2.5 py-1.5 font-mono text-xs text-foreground"
        >
          {safeValidationDetail}
        </p>
      ) : null}
      {isDisclosureBlocked && blockedColumnEntries.length > 0 ? (
        <div
          data-testid="query-error-blocked-columns"
          className="space-y-1.5 rounded-md border border-rose-500/25 bg-background/80 p-2.5"
        >
          <p className="text-[11px] font-medium text-muted-foreground">
            {t("error.disclosureBlockedColumnsLabel")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {blockedColumnEntries.map(([column, reason]) => (
              <Badge
                key={column}
                variant="outline"
                data-testid={`query-error-blocked-col-${column}`}
                className="gap-1.5 border-rose-500/40 bg-rose-500/10 font-mono text-[11px] text-rose-900 dark:text-rose-200"
              >
                <span className="font-semibold">{column}</span>
                <span className="font-sans text-[10px] opacity-85">
                  ({disclosureReasonLabel(reason)})
                </span>
              </Badge>
            ))}
          </div>
        </div>
      ) : null}
      {isDisclosureBlocked ? (
        <p
          data-testid="query-error-disclosure-hint"
          className="text-xs leading-5 text-muted-foreground"
        >
          {isAdmin === true
            ? t("error.disclosureBlockedAdminHint")
            : t("error.disclosureBlockedNonAdminHint")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {showCreateChangeCta ? (
          <Link
            href="/changes?newChange=1"
            data-testid="query-error-create-change-sql"
            onClick={handleCreateSqlChangeDraft}
            className={buttonVariants({ size: "sm" })}
          >
            <GitPullRequestArrow className="mr-1.5 size-3.5" aria-hidden />
            {t("error.createManagedSqlChange")}
          </Link>
        ) : null}
        {isDisclosureBlocked && isAdmin === true ? (
          <Link
            href={disclosureHref}
            data-testid="query-error-configure-disclosure"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Shield className="size-3.5 shrink-0 text-primary" aria-hidden />
            {t("error.configureDisclosurePolicies")}
          </Link>
        ) : isDisclosureBlocked && isAdmin === false ? (
          firstBlockedRevealTarget && onRequestDisclosureReveal ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="query-error-request-reveal"
              onClick={() => onRequestDisclosureReveal(firstBlockedRevealTarget)}
            >
              <Eye className="mr-1.5 size-3.5" aria-hidden />
              {t("error.requestTemporaryReveal")}
            </Button>
          ) : (
            <Link
              href="/settings/query-approvals"
              data-testid="query-error-request-reveal"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Eye className="size-3.5 shrink-0 text-primary" aria-hidden />
              {t("error.requestTemporaryReveal")}
            </Link>
          )
        ) : null}
        {showRetry ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {t("error.retry")}
          </Button>
        ) : null}
        <CopyAgentContextButton
          contextKey={`query_error:${targetId}:${targetEngine ?? ""}:${database ?? ""}:${schema ?? ""}:${error.code}:${templateMode ? "1" : "0"}`}
          buildEnvelope={() =>
            buildQueryErrorContext({
              targetId,
              engine: targetEngine,
              database,
              schema,
              errorCode: error.code,
              templateMode,
            })
          }
          data-testid="query-error-copy-agent-context"
        />
        <ByoaTriggerButton
          action="query_assist"
          localQueryBinding={
            isSqlInsertTarget ? { targetId, engine: targetEngine, database, schema } : undefined
          }
          buildEnvelope={() =>
            buildQueryErrorContext({
              targetId,
              engine: targetEngine,
              database,
              schema,
              errorCode: error.code,
              templateMode,
            })
          }
          data-testid="query-error-byoa-trigger"
        />
      </div>
    </div>
  );
}

export function LockedActionBar({ blockerLabelKey }: { blockerLabelKey: string }) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      <Badge
        variant="outline"
        className="gap-1.5 border-rose-600/35 bg-rose-500/10 text-rose-800 dark:text-rose-300"
      >
        <Lock className="size-3" aria-hidden />
        {t(blockerLabelKey)}
      </Badge>
    </div>
  );
}

export function LockedResult() {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-medium text-foreground">{t("result.grid")}</span>
        <span className="text-xs text-muted-foreground">{t("result.notExecuted")}</span>
      </div>

      <div
        role="region"
        aria-label={t("result.lockTitle")}
        className="relative m-3 overflow-hidden rounded-lg border border-amber-500/40 bg-amber-500/10 p-5"
      >
        <div className="space-y-3">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
            {t("result.lockTitle")}
          </p>
          <p className="text-sm text-muted-foreground">{t("result.lockDescription")}</p>
        </div>
      </div>
    </div>
  );
}
