"use client";

import { useTranslations } from "use-intl";
import { Lock, Shield, TriangleAlert } from "lucide-react";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { executeErrorCopyCode } from "@/components/query/query-result-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";
import { QueryExecuteError, isRetryableControlledErrorCode } from "@/services/query-executions";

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
}) {
  const t = useTranslations("queryWorkbench");
  const isAdmin = useAdminRole();
  const copyCode = executeErrorCopyCode(error.code);
  const showRetry = isRetryableControlledErrorCode(error.code);
  const isDisclosureBlocked = error.code === "query_result_disclosure_blocked";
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

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-rose-800 dark:text-rose-300">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {validationCopy !== null && copyCode === "validation_failed"
          ? t(validationCopy)
          : t(`error.${copyCode}`)}
      </p>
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
        {isDisclosureBlocked && isAdmin === true ? (
          <Link
            href={disclosureHref}
            data-testid="query-error-configure-disclosure"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Shield className="size-3.5 shrink-0 text-primary" aria-hidden />
            {t("error.configureDisclosurePolicies")}
          </Link>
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
