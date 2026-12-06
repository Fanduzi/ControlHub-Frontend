"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Activity,
  AlertCircle,
  Clock,
  Database,
  Loader2,
  RefreshCw,
  Square,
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
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import {
  killActiveQuery,
  listActiveQueries,
  MAX_KILL_REASON_LENGTH,
} from "@/services/active-queries";
import { ApiError } from "@/services/api-client";
import type { ActiveQueryItem } from "@/types/active-query";

const POLL_INTERVAL_MS = 3_000;

export function formatElapsedDuration(elapsedMs: number): string {
  const ms = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  if (ms < 10_000) return `${(ms / 1_000).toFixed(1)}s`;
  const totalSeconds = Math.floor(ms / 1_000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalMinutes < 60) {
    return `${totalMinutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function isAlreadyFinishedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 404 ||
      error.code === "not_found" ||
      error.code === "query_execution_not_found")
  );
}

export function ActiveQueriesSheet() {
  const t = useTranslations("queryWorkbench.activeQueries");
  const tErrors = useTranslations("errors");

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ActiveQueryItem[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [killingId, setKillingId] = useState<string | null>(null);
  const [killError, setKillError] = useState<{
    readonly activeId: string;
    readonly message: string;
  } | null>(null);

  const listControllerRef = useRef<AbortController | null>(null);
  const sessionRef = useRef(0);

  const runFetch = useCallback(() => {
    listControllerRef.current?.abort();
    const controller = new AbortController();
    listControllerRef.current = controller;

    void listActiveQueries({ signal: controller.signal }).then(
      (response) => {
        if (controller.signal.aborted) return;
        setItems(response.items);
        setLoadError(false);
        setRefreshing(false);
        setConfirmingId((current) =>
          current && response.items.some((item) => item.activeId === current)
            ? current
            : null,
        );
      },
      () => {
        if (controller.signal.aborted) return;
        setLoadError(true);
        setRefreshing(false);
      },
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    runFetch();
    const timer = window.setInterval(runFetch, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      listControllerRef.current?.abort();
      listControllerRef.current = null;
    };
  }, [open, runFetch]);

  useEffect(() => () => {
    sessionRef.current += 1;
    listControllerRef.current?.abort();
    listControllerRef.current = null;
  }, []);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      sessionRef.current += 1;
      listControllerRef.current?.abort();
      listControllerRef.current = null;
      setItems(null);
      setRefreshing(false);
      setLoadError(false);
      setNotice(null);
      setConfirmingId(null);
      setReason("");
      setKillingId(null);
      setKillError(null);
    }
  }

  function handleRefresh() {
    setRefreshing(true);
    setNotice(null);
    runFetch();
  }

  function handleRetry() {
    setLoadError(false);
    setRefreshing(true);
    runFetch();
  }

  function openConfirm(activeId: string) {
    setConfirmingId(activeId);
    setReason("");
    setKillError(null);
    setNotice(null);
  }

  function closeConfirm() {
    setConfirmingId(null);
    setReason("");
    setKillError(null);
  }

  async function handleConfirmKill(event: FormEvent<HTMLFormElement>, activeId: string) {
    event.preventDefault();
    if (killingId !== null) return;

    const sessionId = sessionRef.current;
    setKillingId(activeId);
    setKillError(null);
    setNotice(null);

    try {
      await killActiveQuery(activeId, reason);
      if (sessionId !== sessionRef.current) return;
      setItems((prev) =>
        prev
          ? prev.map((item) =>
              item.activeId === activeId
                ? { ...item, cancelRequested: true }
                : item,
            )
          : prev,
      );
      setConfirmingId(null);
      setReason("");
      runFetch();
    } catch (error) {
      if (sessionId !== sessionRef.current) return;
      if (isAlreadyFinishedError(error)) {
        setConfirmingId(null);
        setReason("");
        setNotice(t("alreadyFinished"));
        setItems((prev) =>
          prev ? prev.filter((item) => item.activeId !== activeId) : prev,
        );
        runFetch();
      } else {
        const message =
          error instanceof ApiError
            ? controlledErrorCopy(tErrors, error)
            : t("killError");
        setKillError({ activeId, message });
      }
    } finally {
      if (sessionId === sessionRef.current) {
        setKillingId(null);
      }
    }
  }

  function formatActorLabel(item: ActiveQueryItem): string {
    if (item.actorType === "machine") {
      return t("actorMachine", {
        name: item.actorMachinePrincipalName || t("unknownActor"),
      });
    }
    return item.actorEmail || t("unknownActor");
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        data-testid="active-queries-trigger"
        aria-label={t("trigger")}
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-xs"
          />
        }
      >
        <Activity className="size-3.5" aria-hidden />
        <span className="hidden md:inline">{t("trigger")}</span>
      </SheetTrigger>

      <SheetContent
        side="right"
        style={{ width: "min(560px, 100vw)", maxWidth: "100vw" }}
        className="gap-0 overflow-hidden border-l border-border bg-background p-0"
      >
        <SheetHeader className="border-b border-border px-5 py-4 pr-12">
          <div className="flex items-center gap-2">
            <SheetTitle>{t("title")}</SheetTitle>
            {items !== null && items.length > 0 && (
              <Badge variant="secondary" className="tabular-nums">
                {items.length}
              </Badge>
            )}
          </div>
          <SheetDescription>{t("description")}</SheetDescription>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {t("pollingHint")}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="active-queries-refresh"
              disabled={refreshing}
              onClick={handleRefresh}
            >
              <RefreshCw
                className={cn("size-3", refreshing && "animate-spin")}
                aria-hidden
              />
              {t("refresh")}
            </Button>
          </div>
        </SheetHeader>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {notice && (
            <div
              role="status"
              className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
            >
              {notice}
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" aria-hidden />
                {t("loadError")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleRetry}
              >
                {t("retry")}
              </Button>
            </div>
          )}

          {items === null && !loadError ? (
            <div className="space-y-2.5">
              <p
                role="status"
                className="inline-flex items-center gap-2 text-xs text-muted-foreground"
              >
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                {t("loading")}
              </p>
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-20 w-full rounded-lg" />
            </div>
          ) : items !== null && items.length === 0 && !loadError ? (
            <div
              role="status"
              className="rounded-lg border border-dashed border-border px-4 py-8 text-center"
            >
              <p className="text-sm font-medium text-foreground">
                {t("emptyTitle")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("emptyDescription")}
              </p>
            </div>
          ) : items !== null && items.length > 0 ? (
            <ul className="space-y-2.5">
              {items.map((item) => {
                const scopeLabel = [item.database, item.schema]
                  .filter(Boolean)
                  .join(" / ");
                const isConfirming =
                  confirmingId === item.activeId && !item.cancelRequested;
                const isKilling = killingId === item.activeId;
                const rowError =
                  killError?.activeId === item.activeId
                    ? killError.message
                    : null;

                return (
                  <li
                    key={item.activeId}
                    data-testid={`active-query-row-${item.activeId}`}
                    className="rounded-lg border border-border bg-card p-3.5 text-card-foreground"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="max-w-full truncate text-sm font-medium text-foreground"
                            title={item.targetDisplayName}
                          >
                            {item.targetDisplayName}
                          </span>
                          <Badge
                            variant="secondary"
                            className="font-mono text-[11px]"
                          >
                            {item.engine}
                          </Badge>
                          {scopeLabel && (
                            <Badge
                              variant="outline"
                              className="max-w-[200px] gap-1 truncate font-mono text-[11px]"
                              title={scopeLabel}
                            >
                              <Database className="size-3 shrink-0" aria-hidden />
                              <span className="truncate">{scopeLabel}</span>
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="break-all">
                            {formatActorLabel(item)}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 font-mono tabular-nums"
                            aria-label={`${t("elapsedLabel")}: ${formatElapsedDuration(item.elapsedMs)}`}
                          >
                            <Clock className="size-3 shrink-0" aria-hidden />
                            {formatElapsedDuration(item.elapsedMs)}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {item.cancelRequested ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            disabled
                            data-testid={`active-query-kill-${item.activeId}`}
                          >
                            <Loader2 className="size-3 animate-spin" aria-hidden />
                            {t("canceling")}
                          </Button>
                        ) : item.canKill ? (
                          <Button
                            type="button"
                            variant="destructive"
                            size="xs"
                            disabled={isConfirming || killingId !== null}
                            data-testid={`active-query-kill-${item.activeId}`}
                            onClick={() => openConfirm(item.activeId)}
                          >
                            <Square className="size-3" aria-hidden />
                            {t("kill")}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {isConfirming && (
                      <form
                        onSubmit={(event) =>
                          void handleConfirmKill(event, item.activeId)
                        }
                        className="mt-3 space-y-2 border-t border-border pt-3"
                      >
                        <p className="text-xs text-muted-foreground">
                          {t("confirmPrompt")}
                        </p>
                        <Input
                          data-testid="active-query-kill-reason"
                          aria-label={t("reasonLabel")}
                          placeholder={t("reasonPlaceholder")}
                          maxLength={MAX_KILL_REASON_LENGTH}
                          value={reason}
                          disabled={isKilling}
                          onChange={(event) => setReason(event.target.value)}
                          className="h-8 text-xs"
                        />
                        {rowError && (
                          <p
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {rowError}
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={isKilling}
                            onClick={closeConfirm}
                          >
                            {t("cancel")}
                          </Button>
                          <Button
                            type="submit"
                            variant="destructive"
                            size="xs"
                            disabled={isKilling}
                            data-testid="active-query-kill-confirm"
                          >
                            {isKilling ? (
                              <>
                                <Loader2
                                  className="size-3 animate-spin"
                                  aria-hidden
                                />
                                {t("canceling")}
                              </>
                            ) : (
                              t("confirmKill")
                            )}
                          </Button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
