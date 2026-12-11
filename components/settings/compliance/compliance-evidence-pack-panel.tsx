"use client";

import { type FormEvent, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileArchive,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { exportComplianceEvidencePack } from "@/services/compliance";
import {
  ALL_COMPLIANCE_ARTIFACTS,
  DEFAULT_COMPLIANCE_EXPORT_MAX_ROWS,
  MAX_COMPLIANCE_EXPORT_MAX_ROWS,
  MAX_COMPLIANCE_EXPORT_WINDOW_DAYS,
  type ComplianceArtifact,
  type ComplianceEvidenceExportListResponse,
} from "@/types/compliance";
import {
  ComplianceExportLedger,
  formatComplianceArchiveBytes,
} from "./compliance-export-ledger";

interface ComplianceEvidencePackPanelProps {
  ledger: ComplianceEvidenceExportListResponse | undefined;
  ledgerPending: boolean;
  ledgerFetching: boolean;
  ledgerError: string | null;
  page: number;
  onPageChange: (nextPage: number) => void;
  onRefreshLedger: () => void;
  onExportSuccess: () => Promise<void> | void;
}

interface ExportReceipt {
  exportKey: string;
  filename: string;
  archiveBytes: number;
  archiveSha256: string;
  manifestSha256: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toUtcDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultRange(days: number): { fromDate: string; toDate: string } {
  const now = new Date();
  const safeSpanDays = Math.max(1, days - 1);
  const from = new Date(now.getTime() - safeSpanDays * MS_PER_DAY);
  return {
    fromDate: toUtcDateInput(from),
    toDate: toUtcDateInput(now),
  };
}

function resolveDateRangeIso(
  fromDate: string,
  toDate: string,
): { fromIso: string; toIso: string } | null {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(toDate)
  ) {
    return null;
  }
  const now = new Date();
  const todayUtc = toUtcDateInput(now);
  const fromIso = `${fromDate}T00:00:00Z`;
  const toIso =
    toDate === todayUtc ? now.toISOString() : `${toDate}T23:59:59Z`;
  return { fromIso, toIso };
}

export function ComplianceEvidencePackPanel({
  ledger,
  ledgerPending,
  ledgerFetching,
  ledgerError,
  page,
  onPageChange,
  onRefreshLedger,
  onExportSuccess,
}: ComplianceEvidencePackPanelProps) {
  const t = useTranslations("complianceCenter");
  const tErrors = useTranslations("errors");

  const initial = defaultRange(30);
  const [fromDate, setFromDate] = useState(initial.fromDate);
  const [toDate, setToDate] = useState(initial.toDate);
  const [selectedArtifacts, setSelectedArtifacts] = useState<
    ComplianceArtifact[]
  >([...ALL_COMPLIANCE_ARTIFACTS]);
  const [maxRowsInput, setMaxRowsInput] = useState(
    String(DEFAULT_COMPLIANCE_EXPORT_MAX_ROWS),
  );
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportTooLarge, setExportTooLarge] = useState(false);
  const [receipt, setReceipt] = useState<ExportReceipt | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  function applyPreset(days: number) {
    const next = defaultRange(days);
    setFromDate(next.fromDate);
    setToDate(next.toDate);
    setExportError(null);
    setExportTooLarge(false);
  }

  function toggleArtifact(artifact: ComplianceArtifact) {
    setExportError(null);
    setExportTooLarge(false);
    setSelectedArtifacts((prev) => {
      if (prev.includes(artifact)) {
        return prev.filter((item) => item !== artifact);
      }
      return ALL_COMPLIANCE_ARTIFACTS.filter(
        (item) => prev.includes(item) || item === artifact,
      );
    });
  }

  async function handleCopy(key: string, value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExportError(null);
    setExportTooLarge(false);

    if (selectedArtifacts.length === 0) {
      setExportError(t("evidencePack.validation.noArtifacts"));
      return;
    }

    const parsedMaxRows = Number(maxRowsInput.trim());
    if (
      !Number.isInteger(parsedMaxRows) ||
      parsedMaxRows < 1 ||
      parsedMaxRows > MAX_COMPLIANCE_EXPORT_MAX_ROWS
    ) {
      setExportError(
        t("evidencePack.validation.invalidMaxRows", {
          maxRows: MAX_COMPLIANCE_EXPORT_MAX_ROWS,
        }),
      );
      return;
    }

    const resolved = resolveDateRangeIso(fromDate, toDate);
    if (!resolved) {
      setExportError(t("evidencePack.validation.invalidRange"));
      return;
    }
    const fromMs = Date.parse(resolved.fromIso);
    const toMs = Date.parse(resolved.toIso);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs) || fromMs >= toMs) {
      setExportError(t("evidencePack.validation.invalidRange"));
      return;
    }
    if (toMs > Date.now() + 5 * 60 * 1000) {
      setExportError(t("evidencePack.validation.futureTo"));
      return;
    }
    if (toMs - fromMs > MAX_COMPLIANCE_EXPORT_WINDOW_DAYS * MS_PER_DAY) {
      setExportError(
        t("evidencePack.validation.rangeExceedsMax", {
          days: MAX_COMPLIANCE_EXPORT_WINDOW_DAYS,
        }),
      );
      return;
    }

    setExporting(true);
    try {
      const download = await exportComplianceEvidencePack({
        from: resolved.fromIso,
        to: resolved.toIso,
        artifacts: selectedArtifacts,
        maxRowsPerArtifact: parsedMaxRows,
      });

      const objectUrl = URL.createObjectURL(download.blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = download.filename;
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(objectUrl);
      }

      setReceipt({
        exportKey: download.exportKey,
        filename: download.filename,
        archiveBytes: download.blob.size,
        archiveSha256: download.archiveSha256,
        manifestSha256: download.manifestSha256,
      });
      await onExportSuccess();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 413 || err.code === "compliance_export_too_large") {
          setExportTooLarge(true);
        }
        setExportError(controlledErrorCopy(tErrors, err));
      } else {
        setExportError(tErrors("unavailable"));
      }
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <DetailPanel
        title={t("evidencePack.title")}
        description={t("evidencePack.description")}
      >
        <form
          data-testid="compliance-export-form"
          className="space-y-5"
          onSubmit={(e) => void handleSubmit(e)}
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-2 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  {t("evidencePack.dateRangeLabel")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="compliance-preset-7d"
                    onClick={() => applyPreset(7)}
                  >
                    {t("evidencePack.preset7d")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="compliance-preset-30d"
                    onClick={() => applyPreset(30)}
                  >
                    {t("evidencePack.preset30d")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    data-testid="compliance-preset-90d"
                    onClick={() => applyPreset(90)}
                  >
                    {t("evidencePack.preset90d")}
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>{t("evidencePack.fromLabel")}</span>
                  <Input
                    type="date"
                    data-testid="compliance-export-from"
                    value={fromDate}
                    disabled={exporting}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setExportError(null);
                      setExportTooLarge(false);
                    }}
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>{t("evidencePack.toLabel")}</span>
                  <Input
                    type="date"
                    data-testid="compliance-export-to"
                    value={toDate}
                    disabled={exporting}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setExportError(null);
                      setExportTooLarge(false);
                    }}
                  />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("evidencePack.windowBoundHint", {
                  days: MAX_COMPLIANCE_EXPORT_WINDOW_DAYS,
                })}
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="compliance-max-rows"
                className="block text-sm font-medium text-foreground"
              >
                {t("evidencePack.maxRowsLabel")}
              </label>
              <Input
                id="compliance-max-rows"
                type="number"
                min={1}
                max={MAX_COMPLIANCE_EXPORT_MAX_ROWS}
                data-testid="compliance-export-max-rows"
                value={maxRowsInput}
                disabled={exporting}
                onChange={(e) => {
                  setMaxRowsInput(e.target.value);
                  setExportError(null);
                  setExportTooLarge(false);
                }}
              />
              <p className="text-xs text-muted-foreground">
                {t("evidencePack.maxRowsHint", {
                  maxRows: MAX_COMPLIANCE_EXPORT_MAX_ROWS,
                })}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {t("evidencePack.artifactsLabel")}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("evidencePack.selectedCount", {
                    selected: selectedArtifacts.length,
                    total: ALL_COMPLIANCE_ARTIFACTS.length,
                  })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={
                    exporting ||
                    selectedArtifacts.length === ALL_COMPLIANCE_ARTIFACTS.length
                  }
                  onClick={() =>
                    setSelectedArtifacts([...ALL_COMPLIANCE_ARTIFACTS])
                  }
                >
                  {t("evidencePack.selectAll")}
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ALL_COMPLIANCE_ARTIFACTS.map((artifact) => {
                const checked = selectedArtifacts.includes(artifact);
                return (
                  <label
                    key={artifact}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2 text-xs transition-colors hover:bg-muted/30"
                  >
                    <input
                      type="checkbox"
                      data-testid={`compliance-artifact-${artifact}`}
                      className="size-3.5 shrink-0 accent-primary"
                      checked={checked}
                      disabled={exporting}
                      onChange={() => toggleArtifact(artifact)}
                    />
                    <span className="min-w-0 truncate text-foreground">
                      {t(`evidencePack.artifacts.${artifact}`)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {exportError ? (
            <div
              role="alert"
              data-testid="compliance-export-error"
              className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>{exportError}</p>
              </div>
              {exportTooLarge ? (
                <p className="pl-6 text-xs">{t("evidencePack.tooLargeHint")}</p>
              ) : null}
            </div>
          ) : null}

          {receipt ? (
            <div
              role="status"
              data-testid="compliance-export-receipt"
              className="space-y-3 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <FileArchive className="size-4 shrink-0" aria-hidden />
                  <span>{t("evidencePack.receipt.title")}</span>
                </div>
                {receipt.exportKey ? (
                  <Badge variant="outline" className="font-mono text-xs">
                    {receipt.exportKey}
                  </Badge>
                ) : null}
              </div>

              <div className="grid gap-2.5 text-xs md:grid-cols-2">
                <div className="rounded-md border border-border/70 bg-background/80 px-3 py-2">
                  <p className="text-muted-foreground">
                    {t("evidencePack.receipt.filenameLabel")}
                  </p>
                  <p className="mt-0.5 font-mono text-foreground">
                    {receipt.filename} (
                    {formatComplianceArchiveBytes(receipt.archiveBytes)})
                  </p>
                </div>
                <div className="rounded-md border border-border/70 bg-background/80 px-3 py-2">
                  <p className="text-muted-foreground">
                    {t("evidencePack.receipt.exportKeyLabel")}
                  </p>
                  <p
                    data-testid="compliance-receipt-export-key"
                    className="mt-0.5 font-mono text-foreground"
                  >
                    {receipt.exportKey || "—"}
                  </p>
                </div>
                <div className="rounded-md border border-border/70 bg-background/80 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      {t("evidencePack.receipt.archiveSha256Label")}
                    </span>
                    {receipt.archiveSha256 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        data-testid="compliance-copy-archive-sha256"
                        onClick={() =>
                          void handleCopy(
                            "receipt-archive",
                            receipt.archiveSha256,
                          )
                        }
                      >
                        {copiedKey === "receipt-archive" ? (
                          <Check className="mr-1 size-3" aria-hidden />
                        ) : (
                          <Copy className="mr-1 size-3" aria-hidden />
                        )}
                        {copiedKey === "receipt-archive"
                          ? t("evidencePack.receipt.copied")
                          : t("evidencePack.receipt.copy")}
                      </Button>
                    ) : null}
                  </div>
                  <p
                    data-testid="compliance-receipt-archive-sha256"
                    className="mt-0.5 break-all font-mono text-[11px] text-foreground"
                  >
                    {receipt.archiveSha256 || "—"}
                  </p>
                </div>
                <div className="rounded-md border border-border/70 bg-background/80 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      {t("evidencePack.receipt.manifestSha256Label")}
                    </span>
                    {receipt.manifestSha256 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        data-testid="compliance-copy-manifest-sha256"
                        onClick={() =>
                          void handleCopy(
                            "receipt-manifest",
                            receipt.manifestSha256,
                          )
                        }
                      >
                        {copiedKey === "receipt-manifest" ? (
                          <Check className="mr-1 size-3" aria-hidden />
                        ) : (
                          <Copy className="mr-1 size-3" aria-hidden />
                        )}
                        {copiedKey === "receipt-manifest"
                          ? t("evidencePack.receipt.copied")
                          : t("evidencePack.receipt.copy")}
                      </Button>
                    ) : null}
                  </div>
                  <p
                    data-testid="compliance-receipt-manifest-sha256"
                    className="mt-0.5 break-all font-mono text-[11px] text-foreground"
                  >
                    {receipt.manifestSha256 || "—"}
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("evidencePack.receipt.downloadedNotice")}
              </p>
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              data-testid="compliance-export-submit"
              disabled={exporting}
            >
              <Download className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={exporting}
                idle={t("evidencePack.submit")}
                pendingLabel={t("evidencePack.submitting")}
              />
            </Button>
          </div>
        </form>
      </DetailPanel>

      <ComplianceExportLedger
        ledger={ledger}
        ledgerPending={ledgerPending}
        ledgerFetching={ledgerFetching}
        ledgerError={ledgerError}
        page={page}
        onPageChange={onPageChange}
        onRefreshLedger={onRefreshLedger}
      />
    </div>
  );
}
