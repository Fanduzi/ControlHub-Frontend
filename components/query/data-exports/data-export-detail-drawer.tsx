"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  approveDataExport,
  cancelDataExport,
  downloadDataExport,
  rejectDataExport,
  revokeDataExport,
} from "@/services/data-exports";
import type { DataExportStatus, DataExportTicket } from "@/types/data-export";

export function statusBadgeVariant(
  status: DataExportStatus,
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "ready":
      return "default";
    case "failed":
    case "rejected":
    case "revoked":
      return "destructive";
    case "pending_approval":
    case "approved":
    case "running":
      return "secondary";
    default:
      return "outline";
  }
}

export function formatByteSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatTimestamp(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function isPurgedTerminalStatus(status: DataExportStatus): boolean {
  return (
    status === "consumed" || status === "revoked" || status === "expired"
  );
}

type DataExportDetailDrawerProps = {
  open: boolean;
  ticket: DataExportTicket | null;
  detailReady: boolean;
  loading: boolean;
  loadError: string | null;
  isAdmin: boolean;
  onOpenChange: (open: boolean) => void;
  onRefresh: (ticketId: number) => void;
  onMutated: (updated: DataExportTicket) => void;
};

export function DataExportDetailDrawer({
  open,
  ticket,
  detailReady,
  loading,
  loadError,
  isAdmin,
  onOpenChange,
  onRefresh,
  onMutated,
}: DataExportDetailDrawerProps) {
  const t = useTranslations("dataExports");
  const tErrors = useTranslations("errors");

  const [decisionNote, setDecisionNote] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [stepUpPrompted, setStepUpPrompted] = useState(false);
  const [actionPending, setActionPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const activeTicketIdRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevStatusRef = useRef<DataExportStatus | null>(null);

  const ticketId = ticket?.id ?? null;
  const ticketStatus = ticket?.status ?? null;

  useEffect(() => {
    activeTicketIdRef.current = open ? ticketId : null;
    prevStatusRef.current = ticketStatus;
    setDecisionNote("");
    setTotpCode("");
    setStepUpPrompted(false);
    setActionPending(null);
    setActionError(null);
    setActionFeedback(null);
    setCopiedSha(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticketId]);

  // Clear stale green approval/queue banner once background polling advances the
  // ticket into a settled state (`ready` or `failed`).
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = ticketStatus;
    if (
      prev !== null &&
      prev !== ticketStatus &&
      (prev === "approved" || prev === "running") &&
      (ticketStatus === "ready" || ticketStatus === "failed")
    ) {
      setActionFeedback(null);
    }
  }, [ticketStatus]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const showReviewSection =
    ticket !== null && ticket.status === "pending_approval" && isAdmin;
  const fullStatementLoaded =
    detailReady &&
    ticket !== null &&
    typeof ticket.statement === "string" &&
    ticket.statement.length > 0;
  // Backend forbids self-review (both approve AND reject) and requires full SQL inspection.
  const canReviewNow = Boolean(fullStatementLoaded && ticket?.canApprove);
  const needsStepUpTotp = Boolean(ticket?.requiresStepUpTotp || stepUpPrompted);
  const canCancel = Boolean(ticket?.canCancel);
  const canDownload = Boolean(ticket?.canDownload);
  const canRevoke = Boolean(ticket?.canRevoke);

  async function handleCopySpecSha() {
    if (!ticket || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(ticket.specSha256);
      setCopiedSha(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      // Clipboard blocked in non-secure context; ignore gracefully.
    }
  }

  async function runAction(
    kind: "approve" | "reject" | "cancel" | "revoke",
    fn: () => Promise<DataExportTicket>,
    successMsg: (updated: DataExportTicket) => string,
  ) {
    if (!ticket || actionPending) return;
    if ((kind === "approve" || kind === "reject") && !canReviewNow) {
      return;
    }
    if (kind === "approve" && needsStepUpTotp) {
      if (!/^\d{6}$/.test(totpCode.trim())) {
        setActionError(t("detail.validationTotpRequired"));
        return;
      }
    }
    const actingId = ticket.id;
    setActionPending(kind);
    setActionError(null);
    setActionFeedback(null);
    try {
      const updated = await fn();
      onMutated(updated);
      if (activeTicketIdRef.current === actingId) {
        setDecisionNote("");
        setTotpCode("");
        setStepUpPrompted(false);
        setActionFeedback(successMsg(updated));
      }
    } catch (err) {
      if (activeTicketIdRef.current === actingId) {
        if (
          err instanceof ApiError &&
          (err.code === "data_export_step_up_required" ||
            err.code === "mfa_step_up_required" ||
            err.code === "invalid_mfa_code")
        ) {
          setStepUpPrompted(true);
        }
        setActionError(
          controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
        );
      }
    } finally {
      if (activeTicketIdRef.current === actingId) {
        setActionPending(null);
      }
    }
  }

  async function handleDownload() {
    if (!ticket || actionPending) return;
    const actingId = ticket.id;
    setActionPending("download");
    setActionError(null);
    setActionFeedback(null);
    try {
      const { blob, filename } = await downloadDataExport(actingId);
      if (
        typeof window !== "undefined" &&
        typeof URL.createObjectURL === "function"
      ) {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }
      if (activeTicketIdRef.current === actingId) {
        setActionFeedback(t("detail.downloadedSuccess", { filename }));
      }
      onRefresh(actingId);
    } catch (err) {
      if (activeTicketIdRef.current === actingId) {
        setActionError(
          controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
        );
      }
    } finally {
      if (activeTicketIdRef.current === actingId) {
        setActionPending(null);
      }
    }
  }

  const databaseScope = ticket
    ? ticket.schemaName
      ? `${ticket.databaseName}.${ticket.schemaName}`
      : ticket.databaseName
    : "";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto">
        <SheetHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <SheetTitle>
              {ticket
                ? t("detail.title", { id: ticket.id })
                : t("detail.loading")}
            </SheetTitle>
            {ticket ? (
              <Badge variant={statusBadgeVariant(ticket.status)}>
                {t(`status.${ticket.status}`)}
              </Badge>
            ) : null}
          </div>
          <SheetDescription>
            {ticket
              ? t("detail.subtitle", {
                  target:
                    ticket.targetDisplayName || `#${ticket.targetResourceId}`,
                  engine: ticket.engine.toUpperCase(),
                  database: databaseScope,
                })
              : t("detail.loading")}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 p-6">
          {loadError ? (
            <div
              role="alert"
              data-testid="detail-load-error"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
            >
              <span>{loadError}</span>
              {ticket ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onRefresh(ticket.id)}
                  disabled={loading}
                >
                  {t("detail.retryLoad")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {actionError ? (
            <div
              role="alert"
              data-testid="detail-export-error"
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
            >
              {actionError}
            </div>
          ) : null}

          {actionFeedback ? (
            <div
              role="status"
              data-testid="detail-export-feedback"
              className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200"
            >
              {actionFeedback}
            </div>
          ) : null}

          {loading && !ticket ? (
            <p className="text-sm text-muted-foreground">{t("detail.loading")}</p>
          ) : ticket ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline">{ticket.targetEnvironment}</Badge>
                  <Badge variant="outline">{ticket.format.toUpperCase()}</Badge>
                  {ticket.truncated ? (
                    <Badge variant="secondary">
                      {t("table.truncatedBadge")}
                    </Badge>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleCopySpecSha()}
                  >
                    {copiedSha ? (
                      <Check className="mr-1.5 size-3.5" aria-hidden />
                    ) : (
                      <Copy className="mr-1.5 size-3.5" aria-hidden />
                    )}
                    {copiedSha
                      ? t("actions.copied")
                      : t("actions.copySpecSha")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onRefresh(ticket.id)}
                    disabled={loading || actionPending !== null}
                  >
                    <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                    {t("actions.refresh")}
                  </Button>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/20 p-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.requester")}
                  </dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {ticket.requesterEmail || `#${ticket.requesterUserId}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.reviewer")}
                  </dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {ticket.reviewerEmail ||
                      (ticket.reviewerUserId
                        ? `#${ticket.reviewerUserId}`
                        : "—")}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.downloadsUsed")}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                    {t("table.downloadsRatio", {
                      used: ticket.downloadCount,
                      max: ticket.maxDownloads,
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.exportedRows")}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                    {t("table.rowsExported", {
                      rows: ticket.rowCount.toLocaleString(),
                      cap: ticket.maxRows.toLocaleString(),
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.ttlHours")}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                    {t("detail.ttlHoursValue", { hours: ticket.ttlHours })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {t("detail.artifactSize")}
                  </dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                    {ticket.artifactBytes > 0
                      ? formatByteSize(ticket.artifactBytes)
                      : "—"}
                  </dd>
                </div>
                {ticket.expiresAt ? (
                  <div>
                    <dt className="text-muted-foreground">
                      {t("detail.expiresAt")}
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-foreground">
                      {formatTimestamp(ticket.expiresAt)}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("detail.reason")}
                </h3>
                <p className="rounded-md border border-border bg-background p-3 text-sm text-foreground">
                  {ticket.reason}
                </p>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("detail.statementTitle")}
                </h3>
                {fullStatementLoaded ? (
                  <pre
                    data-testid="detail-full-statement"
                    className="max-h-56 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs text-foreground"
                  >
                    {ticket.statement}
                  </pre>
                ) : (
                  <div
                    role="status"
                    data-testid="detail-statement-loading"
                    className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground"
                  >
                    {loadError ? loadError : t("detail.previewLoadingNotice")}
                  </div>
                )}
              </div>

              <div className="rounded-md border border-border bg-muted/20 p-3 text-xs">
                <span className="font-semibold text-foreground">
                  {t("detail.specPinTitle")}:{" "}
                </span>
                <code className="break-all font-mono text-muted-foreground">
                  {ticket.specSha256}
                </code>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-md border border-border p-3">
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("detail.projectedColumns")}
                  </h4>
                  <div className="flex flex-wrap gap-1">
                    {ticket.projectedColumns.length > 0 ? (
                      ticket.projectedColumns.map((col, idx) => (
                        <Badge
                          key={`${col}-${idx}`}
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {col}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
                <div className="space-y-1.5 rounded-md border border-border p-3">
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("detail.maskedColumns")}
                  </h4>
                  <div className="flex flex-wrap gap-1">
                    {ticket.maskedColumns.length > 0 ? (
                      ticket.maskedColumns.map((col, idx) => (
                        <Badge
                          key={`${col}-${idx}`}
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          {col}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {t("detail.noneMasked")}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {ticket.artifactSha256 ? (
                <div className="space-y-1 rounded-md border border-border bg-muted/20 p-3 text-xs">
                  <div className="font-semibold text-foreground">
                    {t("detail.artifactTitle")}
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("detail.artifactSha")}:{" "}
                    </span>
                    <code className="break-all font-mono text-foreground">
                      {ticket.artifactSha256}
                    </code>
                  </div>
                </div>
              ) : null}

              {isPurgedTerminalStatus(ticket.status) ? (
                <p className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                  {t("detail.purgedNotice")}
                </p>
              ) : null}

              {ticket.decisionNote ? (
                <div className="rounded-md border border-border bg-muted/20 p-3 text-xs">
                  <span className="font-semibold text-foreground">
                    {t("detail.decisionNote")}:{" "}
                  </span>
                  <span className="text-muted-foreground">
                    {ticket.decisionNote}
                  </span>
                </div>
              ) : null}

              {ticket.errorCode ? (
                <div
                  role="alert"
                  className="rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200"
                >
                  <span className="font-semibold">
                    {t("detail.failureTitle")}:{" "}
                  </span>
                  <span className="font-mono">{ticket.errorCode}</span>
                  {ticket.errorMessage ? ` — ${ticket.errorMessage}` : ""}
                </div>
              ) : null}

              {showReviewSection ? (
                <div className="space-y-3 rounded-lg border border-border bg-muted/15 p-4">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      {t("detail.reviewSectionTitle")}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {t("detail.reviewSectionHint")}
                    </p>
                  </div>

                  {!ticket.canApprove ? (
                    <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                      <ShieldAlert
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden
                      />
                      <span>{t("detail.reviewSectionHint")}</span>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="data-export-decision-note"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("detail.noteLabel")}
                    </label>
                    <Textarea
                      id="data-export-decision-note"
                      rows={2}
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder={t("detail.notePlaceholder")}
                      disabled={!canReviewNow || actionPending !== null}
                    />
                  </div>

                  {needsStepUpTotp && ticket.canApprove ? (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="data-export-totp-code"
                        className="text-xs font-medium text-foreground"
                      >
                        {t("detail.totpLabel")}
                      </label>
                      <Input
                        id="data-export-totp-code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder={t("detail.totpPlaceholder")}
                        disabled={!canReviewNow || actionPending !== null}
                        className="max-w-48 font-mono tabular-nums"
                      />
                      <p className="text-xs text-muted-foreground">
                        {t("detail.totpRequiredHint")}
                      </p>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!canReviewNow || actionPending !== null}
                      aria-busy={actionPending === "approve"}
                      data-testid="approve-data-export"
                      onClick={() =>
                        void runAction(
                          "approve",
                          () =>
                            approveDataExport(ticket.id, {
                              expectedSpecSha256: ticket.specSha256,
                              ...(decisionNote.trim()
                                ? { note: decisionNote.trim() }
                                : {}),
                              ...(totpCode.trim()
                                ? { totpCode: totpCode.trim() }
                                : {}),
                            }),
                          (updated) =>
                            t("detail.approvedSuccess", { id: updated.id }),
                        )
                      }
                    >
                      <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden />
                      {actionPending === "approve"
                        ? t("actions.approving")
                        : t("actions.approve")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={!canReviewNow || actionPending !== null}
                      aria-busy={actionPending === "reject"}
                      data-testid="reject-data-export"
                      onClick={() =>
                        void runAction(
                          "reject",
                          () =>
                            rejectDataExport(
                              ticket.id,
                              decisionNote.trim()
                                ? { note: decisionNote.trim() }
                                : {},
                            ),
                          (updated) =>
                            t("detail.rejectedSuccess", { id: updated.id }),
                        )
                      }
                    >
                      <XCircle className="mr-1.5 size-3.5" aria-hidden />
                      {actionPending === "reject"
                        ? t("actions.rejecting")
                        : t("actions.reject")}
                    </Button>
                  </div>
                </div>
              ) : null}

              {ticket.status === "ready" ? (
                <div className="space-y-2 rounded-lg border border-border bg-muted/15 p-4">
                  {canDownload ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={actionPending !== null}
                        aria-busy={actionPending === "download"}
                        data-testid="download-data-export"
                        onClick={() => void handleDownload()}
                      >
                        <Download className="mr-1.5 size-3.5" aria-hidden />
                        {actionPending === "download"
                          ? t("actions.downloading")
                          : t("actions.downloadZip")}
                      </Button>
                      {canRevoke ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actionPending !== null}
                          aria-busy={actionPending === "revoke"}
                          data-testid="revoke-data-export"
                          onClick={() =>
                            void runAction(
                              "revoke",
                              () => revokeDataExport(ticket.id),
                              (updated) =>
                                t("detail.revokedSuccess", { id: updated.id }),
                            )
                          }
                        >
                          <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                          {actionPending === "revoke"
                            ? t("actions.revoking")
                            : t("actions.revoke")}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">
                        {t("detail.requesterOnlyDownloadHint")}
                      </p>
                      {canRevoke ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={actionPending !== null}
                          aria-busy={actionPending === "revoke"}
                          data-testid="revoke-data-export"
                          onClick={() =>
                            void runAction(
                              "revoke",
                              () => revokeDataExport(ticket.id),
                              (updated) =>
                                t("detail.revokedSuccess", { id: updated.id }),
                            )
                          }
                        >
                          <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                          {actionPending === "revoke"
                            ? t("actions.revoking")
                            : t("actions.revoke")}
                        </Button>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}

              {canCancel ? (
                <div className="flex items-center justify-end border-t border-border pt-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={actionPending !== null}
                    aria-busy={actionPending === "cancel"}
                    data-testid="cancel-data-export"
                    onClick={() =>
                      void runAction(
                        "cancel",
                        () => cancelDataExport(ticket.id),
                        (updated) =>
                          t("detail.cancelledSuccess", { id: updated.id }),
                      )
                    }
                  >
                    {actionPending === "cancel"
                      ? t("actions.cancelling")
                      : t("actions.cancel")}
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
