"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Shield,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  getKmsStatus,
  rewrapAllVaultSecrets,
  runKmsSelfTest,
} from "@/services/kms-security";
import {
  VAULT_SEALED_SECRET_TABLES,
  type KmsSelfTestResponse,
  type UnifiedVaultRewrapResult,
} from "@/types/kms-security";

/**
 * Admin-only External Envelope KMS status, non-mutating wrap/unwrap self-test,
 * and unified 7-table Vault rewrap control panel mounted on `/settings/security`.
 * Never fires `/admin/security/*` requests for non-admin or MFA-pending users.
 */
export function SecurityKmsPanel() {
  const t = useTranslations("kmsSecurity");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const { mfaEnrollmentRequired } = useOperatorSession();
  const queryClient = useQueryClient();

  const [testing, setTesting] = useState(false);
  const [selfTestResult, setSelfTestResult] =
    useState<KmsSelfTestResponse | null>(null);
  const [selfTestError, setSelfTestError] = useState<string | null>(null);

  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);
  const [rewrapResult, setRewrapResult] =
    useState<UnifiedVaultRewrapResult | null>(null);
  const [rewrapError, setRewrapError] = useState<string | null>(null);

  const canQuery = isAdmin === true && !mfaEnrollmentRequired;

  const statusQuery = useQuery({
    queryKey: ["admin-kms-status"],
    queryFn: ({ signal }) => getKmsStatus({ signal }),
    enabled: canQuery,
    retry: false,
  });

  async function handleRunSelfTest() {
    setTesting(true);
    setSelfTestError(null);
    setSelfTestResult(null);
    try {
      const res = await runKmsSelfTest();
      setSelfTestResult(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setSelfTestError(controlledErrorCopy(tErrors, err));
      } else {
        setSelfTestError(tErrors("unavailable"));
      }
    } finally {
      setTesting(false);
    }
  }

  async function handleRewrapConfirm() {
    setRewrapping(true);
    setRewrapError(null);
    setRewrapResult(null);
    try {
      const res = await rewrapAllVaultSecrets();
      setRewrapOpen(false);
      setRewrapResult(res);
      await queryClient.invalidateQueries({ queryKey: ["admin-kms-status"] });
    } catch (err) {
      setRewrapOpen(false);
      if (err instanceof ApiError) {
        setRewrapError(controlledErrorCopy(tErrors, err));
      } else {
        setRewrapError(tErrors("unavailable"));
      }
    } finally {
      setRewrapping(false);
    }
  }

  const status = statusQuery.data;
  const tableCount = status?.tables.length ?? VAULT_SEALED_SECRET_TABLES.length;
  const panelTitle = t("title", { count: tableCount });
  const panelDescription = t("description", { count: tableCount });

  if (isAdmin === null) {
    return (
      <DetailPanel title={panelTitle} description={panelDescription}>
        <Skeleton className="h-32 w-full" />
      </DetailPanel>
    );
  }

  if (!isAdmin) {
    return (
      <DetailPanel title={panelTitle} description={panelDescription}>
        <div
          role="status"
          data-testid="kms-security-restricted"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("restricted", { count: tableCount })}</p>
        </div>
      </DetailPanel>
    );
  }

  if (mfaEnrollmentRequired) {
    return (
      <DetailPanel title={panelTitle} description={panelDescription}>
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("enrollFirstToManage")}</p>
        </div>
      </DetailPanel>
    );
  }

  function providerDisplayName(provider: string): string {
    const key = `providers.${provider}`;
    return t.has(key) ? t(key) : provider;
  }

  function tableDisplayName(tableName: string): string {
    const key = `inventory.tables.${tableName}`;
    return t.has(key) ? t(key) : tableName;
  }

  return (
    <div data-testid="security-kms-panel">
      <DetailPanel
        title={panelTitle}
        description={panelDescription}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="kms-status-refresh"
              disabled={statusQuery.isFetching}
              onClick={() => {
                void statusQuery.refetch();
              }}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${statusQuery.isFetching ? "animate-spin" : ""}`}
                aria-hidden
              />
              {statusQuery.isFetching ? t("refreshing") : t("refresh")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="kms-self-test-button"
              disabled={testing || rewrapping || statusQuery.isPending}
              onClick={() => {
                void handleRunSelfTest();
              }}
            >
              <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={testing}
                idle={t("actions.runSelfTest")}
                pendingLabel={t("actions.runningSelfTest")}
              />
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="kms-vault-rewrap-button"
              disabled={rewrapping || testing || statusQuery.isPending || !status}
              onClick={() => setRewrapOpen(true)}
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={rewrapping}
                idle={t("actions.rewrapAll", { count: tableCount })}
                pendingLabel={t("actions.rewrappingAll", { count: tableCount })}
              />
            </Button>
          </div>
        }
      >
        {statusQuery.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-20 w-full rounded-lg" />
              ))}
            </div>
            <Skeleton className="h-44 w-full rounded-lg" />
          </div>
        ) : statusQuery.isError || !status ? (
          <p role="alert" data-testid="kms-status-error" className="text-sm text-destructive">
            {statusQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, statusQuery.error)
              : tErrors("unavailable")}
          </p>
        ) : (
          <div className="space-y-4">
            {status.derivedFallback ? (
              <div
                role="status"
                data-testid="kms-derived-fallback-warning"
                className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className="border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                    >
                      {t("derivedFallbackBadge")}
                    </Badge>
                    <span className="font-medium">
                      {t("derivedFallbackTitle")}
                    </span>
                  </div>
                  <p>{t("derivedFallbackWarning")}</p>
                </div>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-background px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("providerLabel")}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="secondary"
                    data-testid="kms-provider-badge"
                    className="font-mono text-xs"
                  >
                    {status.provider}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {status.activeEnvelopeVersion}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {providerDisplayName(status.provider)}
                </p>
                {status.legacyProvider ? (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                    {t("legacyProviderLabel")}:{" "}
                    <span className="font-mono">{status.legacyProvider}</span>
                  </p>
                ) : null}
              </div>

              <div className="rounded-lg border border-border bg-background px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("primaryKeyIdLabel")}
                </p>
                <p
                  data-testid="kms-primary-key-id"
                  className="mt-2 break-all font-mono text-sm font-semibold text-foreground"
                >
                  {status.primaryKeyId}
                </p>
                {status.keyVersion || status.keyState ? (
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {[
                      status.keyVersion
                        ? `${t("keyVersionLabel")}: ${status.keyVersion}`
                        : null,
                      status.keyState
                        ? `${t("keyStateLabel")}: ${status.keyState}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>

              <div className="rounded-lg border border-border bg-background px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("unwrapCacheTtlLabel")}
                </p>
                <p
                  data-testid="kms-unwrap-cache-ttl"
                  className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground"
                >
                  {t("unwrapCacheTtlValue", {
                    seconds: status.unwrapCacheTtlSeconds,
                  })}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("localLegacyKeysLabel")}:{" "}
                  <span className="font-mono tabular-nums">
                    {status.localLegacyKeyCount}
                  </span>
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("healthLabel")}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge
                    variant="outline"
                    data-testid="kms-health-badge"
                    data-healthy={String(status.healthy)}
                    className={
                      status.healthy
                        ? "gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "gap-1 border-destructive/40 bg-destructive/10 text-destructive"
                    }
                  >
                    {status.healthy ? (
                      <CheckCircle2 className="size-3" aria-hidden />
                    ) : (
                      <XCircle className="size-3" aria-hidden />
                    )}
                    {status.healthy
                      ? t("healthStates.healthy")
                      : t("healthStates.unhealthy")}
                  </Badge>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {t("latencyValue", { ms: status.healthLatencyMs })}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground" title={status.healthMessage}>
                  {status.healthMessage}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {t("checkedAt", {
                    timestamp: formatDateTime(status.checkedAt, locale),
                  })}
                </p>
              </div>
            </div>

            {selfTestResult ? (
              <div
                role="status"
                data-testid="kms-self-test-result"
                data-passed={String(selfTestResult.passed)}
                className={
                  selfTestResult.passed
                    ? "space-y-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
                    : "space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                }
              >
                <div className="flex items-center gap-2 font-medium">
                  {selfTestResult.passed ? (
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <XCircle className="size-4 shrink-0" aria-hidden />
                  )}
                  <span>
                    {selfTestResult.passed
                      ? t("selfTestResult.passedTitle")
                      : t("selfTestResult.failedTitle")}
                  </span>
                </div>
                <p className="text-xs">
                  {t("selfTestResult.meta", {
                    provider: selfTestResult.provider,
                    keyId: selfTestResult.keyId,
                    ms: selfTestResult.latencyMs,
                    timestamp: formatDateTime(selfTestResult.testedAt, locale),
                  })}
                </p>
                <p className="text-xs">{t("selfTestResult.nonMutatingNote")}</p>
              </div>
            ) : null}

            {selfTestError ? (
              <div
                role="alert"
                data-testid="kms-self-test-error"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>{selfTestError}</p>
              </div>
            ) : null}

            {rewrapResult ? (
              <div
                role="status"
                data-testid="kms-vault-rewrap-result"
                className="space-y-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-4 text-emerald-800 dark:text-emerald-300"
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                  <span>
                    {t("rewrapResult.title", {
                      count: rewrapResult.tables.length || tableCount,
                    })}
                  </span>
                </div>
                <p className="text-xs">
                  {t("rewrapResult.summary", {
                    rewrapped: rewrapResult.rewrappedCount,
                    skipped: rewrapResult.skippedCount,
                    total: rewrapResult.totalCount,
                    keyId: rewrapResult.primaryKeyId,
                    envelopeVersion: rewrapResult.activeEnvelopeVersion,
                  })}
                </p>
                {rewrapResult.tables.length > 0 ? (
                  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {rewrapResult.tables.map((row) => (
                      <div
                        key={row.table}
                        data-testid={`kms-rewrap-table-${row.table}`}
                        className="rounded-md border border-emerald-500/25 bg-background/80 px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <p className="truncate font-mono text-[11px] font-medium">
                          {row.table}
                        </p>
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {t("rewrapResult.tableCount", {
                            rewrapped: row.rewrappedCount,
                            skipped: row.skippedCount,
                            total: row.totalCount,
                          })}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {rewrapError ? (
              <div
                role="alert"
                data-testid="kms-vault-rewrap-error"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>{rewrapError}</p>
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("inventory.title", { count: tableCount })}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("inventory.description", { count: tableCount })}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {t("inventory.summaryLine", {
                    total: status.totalSecrets,
                    legacy: status.totalLegacySecrets,
                  })}
                </span>
              </div>

              <div
                data-testid="kms-secret-inventory-table"
                className="overflow-x-auto rounded-lg border border-border"
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("inventory.columns.table")}</TableHead>
                      <TableHead className="text-right">
                        {t("inventory.columns.total")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("inventory.columns.primary")}
                      </TableHead>
                      <TableHead className="text-right">
                        {t("inventory.columns.legacy")}
                      </TableHead>
                      <TableHead>{t("inventory.columns.status")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {status.tables.map((row) => {
                      const displayLabel = tableDisplayName(row.table);
                      return (
                      <TableRow
                        key={row.table}
                        data-testid={`kms-table-row-${row.table}`}
                      >
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="text-xs font-medium text-foreground">
                              {displayLabel}
                            </span>
                            {displayLabel !== row.table ? (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {row.table}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {row.totalCount}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {row.primaryCount}
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono text-xs tabular-nums ${
                            row.legacyCount > 0
                              ? "font-semibold text-amber-700 dark:text-amber-300"
                              : "text-muted-foreground"
                          }`}
                        >
                          {row.legacyCount}
                        </TableCell>
                        <TableCell>
                          {row.totalCount === 0 ? (
                            <Badge variant="outline" className="text-[11px]">
                              {t("inventory.statusEmpty")}
                            </Badge>
                          ) : row.legacyCount > 0 ? (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-300"
                            >
                              {t("inventory.statusRewrapNeeded")}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-700 dark:text-emerald-300"
                            >
                              {t("inventory.statusAllPrimary")}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                      );
                    })}
                    <TableRow className="bg-muted/25 font-medium">
                      <TableCell className="text-xs text-foreground">
                        {t("inventory.totalsRowLabel", { count: tableCount })}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {status.totalSecrets}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {Math.max(0, status.totalSecrets - status.totalLegacySecrets)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {status.totalLegacySecrets}
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}
      </DetailPanel>

      <AlertDialog
        open={rewrapOpen}
        onOpenChange={(open) => {
          if (!rewrapping) setRewrapOpen(open);
        }}
      >
        <AlertDialogContent data-testid="kms-vault-rewrap-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("rewrapDialog.title", { count: tableCount })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("rewrapDialog.description", {
                count: tableCount,
                keyId: status?.primaryKeyId ?? "",
                envelopeVersion: status?.activeEnvelopeVersion ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rewrapping}>
              {t("rewrapDialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rewrapping}
              data-testid="kms-vault-rewrap-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleRewrapConfirm();
              }}
            >
              <StablePendingLabel
                pending={rewrapping}
                idle={t("rewrapDialog.confirm", { count: tableCount })}
                pendingLabel={t("rewrapDialog.rewrapping")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
