"use client";

import { useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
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
import { copyToClipboard } from "@/lib/clipboard";
import { formatDateTime } from "@/lib/format";
import type { ComplianceEvidenceExportListResponse } from "@/types/compliance";

interface ComplianceExportLedgerProps {
  ledger: ComplianceEvidenceExportListResponse | undefined;
  ledgerPending: boolean;
  ledgerFetching: boolean;
  ledgerError: string | null;
  page: number;
  onPageChange: (nextPage: number) => void;
  onRefreshLedger: () => void;
}

export function formatComplianceArchiveBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function shortDigest(hash: string): string {
  if (hash.length <= 18) return hash;
  return `${hash.slice(0, 12)}…${hash.slice(-6)}`;
}

export function ComplianceExportLedger({
  ledger,
  ledgerPending,
  ledgerFetching,
  ledgerError,
  page,
  onPageChange,
  onRefreshLedger,
}: ComplianceExportLedgerProps) {
  const t = useTranslations("complianceCenter.ledger");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function handleCopy(key: string, value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    }
  }

  const items = ledger?.items ?? [];
  const totalPages = Math.max(1, ledger?.pageInfo.totalPages ?? 1);
  const totalExports = ledger?.pageInfo.totalItems ?? 0;

  return (
    <DetailPanel
      title={t("title")}
      description={t("description")}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="compliance-ledger-refresh"
          disabled={ledgerFetching}
          onClick={onRefreshLedger}
        >
          <RefreshCw
            className={`mr-1.5 size-3.5 ${ledgerFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          {ledgerFetching ? t("refreshing") : t("refresh")}
        </Button>
      }
    >
      {ledgerPending ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : ledgerError ? (
        <p role="alert" className="text-sm text-destructive">
          {ledgerError}
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <div className="space-y-3" data-testid="compliance-export-ledger">
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columns.exportKey")}</TableHead>
                  <TableHead>{t("columns.window")}</TableHead>
                  <TableHead>{t("columns.artifacts")}</TableHead>
                  <TableHead className="text-right">
                    {t("columns.rows")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("columns.size")}
                  </TableHead>
                  <TableHead>{t("columns.archiveSha256")}</TableHead>
                  <TableHead>{t("columns.manifestSha256")}</TableHead>
                  <TableHead>{t("columns.createdAt")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((row) => (
                  <TableRow
                    key={row.id}
                    data-testid={`compliance-ledger-row-${row.exportKey}`}
                  >
                    <TableCell className="font-mono text-xs font-medium">
                      {row.exportKey}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {row.windowFrom.slice(0, 10)} → {row.windowTo.slice(0, 10)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <span title={row.artifacts.join(", ")}>
                        {t("artifactsCount", {
                          count: row.artifacts.length,
                        })}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      <div className="inline-flex items-center gap-1.5">
                        <span>{row.totalRows}</span>
                        {row.truncated ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("truncatedBadge")}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs tabular-nums">
                      {formatComplianceArchiveBytes(row.archiveBytes)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      <div className="flex items-center gap-1">
                        <span title={row.archiveSha256}>
                          {shortDigest(row.archiveSha256)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("copy")}
                          onClick={() =>
                            void handleCopy(
                              `ledger-archive-${row.id}`,
                              row.archiveSha256,
                            )
                          }
                        >
                          {copiedKey === `ledger-archive-${row.id}` ? (
                            <Check className="size-3" aria-hidden />
                          ) : (
                            <Copy className="size-3" aria-hidden />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      <div className="flex items-center gap-1">
                        <span title={row.manifestSha256}>
                          {shortDigest(row.manifestSha256)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t("copy")}
                          onClick={() =>
                            void handleCopy(
                              `ledger-manifest-${row.id}`,
                              row.manifestSha256,
                            )
                          }
                        >
                          {copiedKey === `ledger-manifest-${row.id}` ? (
                            <Check className="size-3" aria-hidden />
                          ) : (
                            <Copy className="size-3" aria-hidden />
                          )}
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(row.createdAt, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {t("pageSummary", {
                  page,
                  totalPages,
                  total: totalExports,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                >
                  {t("previous")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                >
                  {t("next")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </DetailPanel>
  );
}
