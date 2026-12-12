"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  Info,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listExpiryRadar } from "@/services/expiry-radar";
import { listEnvironments } from "@/services/settings";
import {
  EXPIRY_BUCKETS,
  EXPIRY_ITEM_KINDS,
  type ExpiryBucket,
  type ExpiryItemKind,
  type ExpiryRadarItem,
} from "@/types/expiry-radar";
import { TlsDetailSheet } from "./tls-detail-sheet";

const HORIZON_OPTIONS = [7, 14, 30, 60, 90] as const;
const LIVE_CLOCK_TICK_MS = 30_000;
const RADAR_REFETCH_INTERVAL_MS = 60_000;

export function formatExpiryCountdown(
  expiresAt: string,
  nowMs: number,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  const targetMs = Date.parse(expiresAt);
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) {
    return t("countdown.unknown");
  }
  const diffMs = targetMs - nowMs;
  const isPast = diffMs <= 0;
  const absMs = Math.abs(diffMs);

  if (absMs < 60_000) {
    return isPast
      ? t("countdown.expiredJustNow")
      : t("countdown.inUnderMinute");
  }
  if (absMs < 3_600_000) {
    const minutes = Math.round(absMs / 60_000);
    if (minutes < 60) {
      return isPast
        ? t("countdown.expiredMinutes", { minutes })
        : t("countdown.inMinutes", { minutes });
    }
    return isPast
      ? t("countdown.expiredHours", { hours: 1 })
      : t("countdown.inHours", { hours: 1 });
  }
  if (absMs < 86_400_000) {
    const hours = Math.floor(absMs / 3_600_000);
    return isPast
      ? t("countdown.expiredHours", { hours })
      : t("countdown.inHours", { hours });
  }
  const days = Math.floor(absMs / 86_400_000);
  return isPast
    ? t("countdown.expiredDays", { days })
    : t("countdown.inDays", { days });
}

function bucketBadgeClass(bucket: ExpiryBucket): string {
  switch (bucket) {
    case "expired":
      return "border-destructive/50 bg-destructive/15 text-destructive font-semibold";
    case "1d":
    case "7d":
      return "border-red-500/45 bg-red-500/12 text-red-700 dark:text-red-300";
    case "expiring_1h":
    case "14d":
    case "30d":
      return "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300";
    case "healthy":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
}

function KindIcon({ kind }: { kind: ExpiryItemKind }) {
  switch (kind) {
    case "tls_cert":
      return <ShieldCheck className="size-3.5 shrink-0" aria-hidden />;
    case "machine_credential":
      return <KeyRound className="size-3.5 shrink-0" aria-hidden />;
    case "query_access_grant":
      return <Database className="size-3.5 shrink-0" aria-hidden />;
  }
}

export function ExpiryRadarPage() {
  const t = useTranslations("expiryRadar");
  const tTiers = useTranslations("pages.settings.environments.tiers");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const session = useOperatorSession();

  const isAdmin = session.identity?.role === "admin";

  const [itemKind, setItemKind] = useState<"" | ExpiryItemKind>("");
  const [bucket, setBucket] = useState<"" | ExpiryBucket>("");
  const [environmentId, setEnvironmentId] = useState("");
  const [horizonDays, setHorizonDays] = useState<number>(30);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [selectedTlsItem, setSelectedTlsItem] =
    useState<ExpiryRadarItem | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, LIVE_CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const envQuery = useQuery({
    queryKey: ["expiry-radar-envs"],
    queryFn: () => listEnvironments().catch(() => []),
  });

  const queryParams = useMemo(
    () => ({
      ...(itemKind ? { itemKind } : {}),
      ...(bucket ? { bucket } : {}),
      ...(environmentId ? { environmentId: Number(environmentId) } : {}),
      horizonDays,
      page,
      pageSize,
    }),
    [itemKind, bucket, environmentId, horizonDays, page],
  );

  const radarQuery = useQuery({
    queryKey: ["expiry-radar", queryParams],
    queryFn: ({ signal }) => listExpiryRadar(queryParams, { signal }),
    refetchInterval: RADAR_REFETCH_INTERVAL_MS,
  });

  const summary = radarQuery.data?.summary;
  const items = radarQuery.data?.items ?? [];
  const pageInfo = radarQuery.data?.pageInfo;

  useEffect(() => {
    if (!pageInfo) return;
    const maxPage = Math.max(1, pageInfo.totalPages);
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [page, pageInfo]);

  function formatCountdown(item: ExpiryRadarItem): string {
    return formatExpiryCountdown(item.expiresAt, nowMs, t);
  }

  return (
    <div className="space-y-6" data-testid="expiry-radar-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="expiry-radar-refresh"
            disabled={radarQuery.isFetching}
            onClick={() => void radarQuery.refetch()}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${radarQuery.isFetching ? "animate-spin" : ""}`}
              aria-hidden
            />
            {t("actions.refresh")}
          </Button>
        }
      />

      <div
        data-testid="expiry-radar-scope-notice"
        className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground"
      >
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          {isAdmin ? t("scopeNotice.admin") : t("scopeNotice.nonAdmin")}
        </span>
      </div>

      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        data-testid="expiry-radar-summary-strip"
      >
        <button
          type="button"
          data-testid="expiry-kpi-expired"
          onClick={() => {
            setBucket(bucket === "expired" ? "" : "expired");
            setPage(1);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            bucket === "expired"
              ? "border-destructive bg-destructive/10"
              : "border-border bg-card hover:bg-muted/30"
          }`}
        >
          <p className="text-xs text-muted-foreground">{t("summary.expired")}</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-destructive tabular-nums">
            {summary?.expired ?? 0}
          </p>
        </button>

        <div
          data-testid="expiry-kpi-critical"
          className="rounded-xl border border-border bg-card p-4"
        >
          <p className="text-xs text-muted-foreground">
            {t("summary.critical")}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums dark:text-red-300">
            {summary?.critical ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("summary.criticalHint")}
          </p>
        </div>

        <div
          data-testid="expiry-kpi-warning"
          className="rounded-xl border border-border bg-card p-4"
        >
          <p className="text-xs text-muted-foreground">{t("summary.warning")}</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-amber-800 tabular-nums dark:text-amber-300">
            {summary?.warning ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("summary.warningHint")}
          </p>
        </div>

        <button
          type="button"
          data-testid="expiry-kpi-healthy"
          onClick={() => {
            setBucket(bucket === "healthy" ? "" : "healthy");
            setPage(1);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            bucket === "healthy"
              ? "border-emerald-500 bg-emerald-500/10"
              : "border-border bg-card hover:bg-muted/30"
          }`}
        >
          <p className="text-xs text-muted-foreground">{t("summary.healthy")}</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
            {summary?.healthy ?? 0}
          </p>
        </button>

        <div
          data-testid="expiry-kpi-breakdown"
          className="rounded-xl border border-border bg-card p-4"
        >
          <p className="text-xs text-muted-foreground">{t("summary.byKind")}</p>
          <div className="mt-1.5 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t("kinds.tls_cert")}
              </span>
              <span className="font-mono font-medium tabular-nums">
                {summary?.tlsCerts ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t("kinds.machine_credential")}
              </span>
              <span className="font-mono font-medium tabular-nums">
                {summary?.machineCredentials ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t("kinds.query_access_grant")}
              </span>
              <span className="font-mono font-medium tabular-nums">
                {summary?.queryAccessGrants ?? 0}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <label
            htmlFor="expiry-filter-kind"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.kindLabel")}
          </label>
          <select
            id="expiry-filter-kind"
            data-testid="expiry-filter-kind"
            value={itemKind}
            onChange={(e) => {
              setItemKind(e.target.value as "" | ExpiryItemKind);
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("filters.allKinds")}</option>
            {EXPIRY_ITEM_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`kinds.${kind}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="expiry-filter-bucket"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.bucketLabel")}
          </label>
          <select
            id="expiry-filter-bucket"
            data-testid="expiry-filter-bucket"
            value={bucket}
            onChange={(e) => {
              setBucket(e.target.value as "" | ExpiryBucket);
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("filters.allBuckets")}</option>
            {EXPIRY_BUCKETS.map((b) => (
              <option key={b} value={b}>
                {t(`buckets.${b}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="expiry-filter-env"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.environmentLabel")}
          </label>
          <select
            id="expiry-filter-env"
            data-testid="expiry-filter-env"
            value={environmentId}
            onChange={(e) => {
              setEnvironmentId(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            <option value="">{t("filters.allEnvironments")}</option>
            {(envQuery.data ?? []).map((env) => (
              <option key={env.id} value={String(env.id)}>
                {env.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="expiry-filter-horizon"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.horizonLabel")}
          </label>
          <select
            id="expiry-filter-horizon"
            data-testid="expiry-filter-horizon"
            value={String(horizonDays)}
            onChange={(e) => {
              setHorizonDays(Number(e.target.value));
              setPage(1);
            }}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
          >
            {HORIZON_OPTIONS.map((days) => (
              <option key={days} value={String(days)}>
                {t("filters.horizonDays", { days })}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card">
        {radarQuery.isPending ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : radarQuery.isError ? (
          <div className="p-6">
            <p role="alert" className="text-sm text-destructive">
              {radarQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, radarQuery.error)
                : tErrors("unexpected")}
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="p-6" data-testid="expiry-radar-empty">
            <EmptyState
              title={t("empty.title")}
              description={
                itemKind || bucket || environmentId
                  ? t("empty.filteredDescription")
                  : t("empty.horizonDescription", { days: horizonDays })
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="expiry-radar-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columns.urgency")}</TableHead>
                  <TableHead>{t("columns.kind")}</TableHead>
                  <TableHead>{t("columns.asset")}</TableHead>
                  <TableHead>{t("columns.environment")}</TableHead>
                  <TableHead>{t("columns.expiry")}</TableHead>
                  <TableHead>{t("columns.details")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow
                    key={`${item.itemKind}-${item.itemId}`}
                    data-testid={`expiry-row-${item.itemKind}-${item.itemId}`}
                  >
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className={bucketBadgeClass(item.bucket)}
                      >
                        {t(`buckets.${item.bucket}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant="secondary"
                        className="inline-flex items-center gap-1"
                      >
                        <KindIcon kind={item.itemKind} />
                        {t(`kinds.${item.itemKind}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <div className="space-y-0.5">
                        {item.resourceId ? (
                          <Link
                            href={`/resources/${item.resourceId}`}
                            className="font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            {item.displayName}
                          </Link>
                        ) : (
                          <span className="font-medium text-foreground">
                            {item.displayName}
                          </span>
                        )}
                        {item.ownerName ? (
                          <p className="text-xs text-muted-foreground">
                            {item.ownerName}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {item.environmentSlug ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="font-mono text-xs">
                            {item.environmentSlug}
                          </Badge>
                          {item.environmentTier ? (
                            <Badge
                              variant={
                                item.environmentTier === "production"
                                  ? "destructive"
                                  : "secondary"
                              }
                            >
                              {tTiers.has(item.environmentTier)
                                ? tTiers(item.environmentTier)
                                : item.environmentTier}
                            </Badge>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="space-y-0.5">
                        <p className="font-mono text-xs font-medium text-foreground tabular-nums">
                          {formatCountdown(item)}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {Number.isFinite(Date.parse(item.expiresAt))
                            ? formatDateTime(item.expiresAt, locale)
                            : t("countdown.unknown")}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {item.tls ? (
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className={
                              item.tls.scanStatus === "ok" &&
                              item.tls.chainVerified
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-destructive/40 bg-destructive/10 text-destructive"
                            }
                          >
                            {item.tls.scanStatus === "error" ? (
                              <AlertTriangle
                                className="mr-1 size-3"
                                aria-hidden
                              />
                            ) : item.tls.chainVerified ? (
                              <CheckCircle2
                                className="mr-1 size-3"
                                aria-hidden
                              />
                            ) : (
                              <ShieldAlert
                                className="mr-1 size-3"
                                aria-hidden
                              />
                            )}
                            {item.tls.scanStatus === "error"
                              ? t("tlsStatus.scanError")
                              : item.tls.chainVerified
                                ? t("tlsStatus.verified")
                                : t("tlsStatus.unverified")}
                          </Badge>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`expiry-inspect-tls-${item.itemId}`}
                            onClick={() => setSelectedTlsItem(item)}
                          >
                            <Eye className="mr-1 size-3.5" aria-hidden />
                            {t("actions.inspectTls")}
                          </Button>
                        </div>
                      ) : item.credential ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge variant="outline">
                            {t(
                              `credentialKinds.${item.credential.principalKind}`,
                            )}
                          </Badge>
                          <span className="text-muted-foreground">
                            {t("credentialScopeCount", {
                              count: item.credential.scopes.length,
                            })}
                          </span>
                        </div>
                      ) : item.queryGrant ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge variant="outline">
                            {t(`grantKinds.${item.queryGrant.grantKind}`)}
                          </Badge>
                          {item.queryGrant.databaseName ? (
                            <span className="font-mono text-muted-foreground">
                              {item.queryGrant.databaseName}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {pageInfo && pageInfo.totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>
              {t("pagination.summary", {
                page: pageInfo.page,
                totalPages: pageInfo.totalPages,
                total: pageInfo.totalItems,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pageInfo.hasPreviousPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("pagination.previous")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pageInfo.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("pagination.next")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <TlsDetailSheet
        item={selectedTlsItem}
        onClose={() => setSelectedTlsItem(null)}
      />
    </div>
  );
}
