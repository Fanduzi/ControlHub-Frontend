"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, RotateCcw } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  listWebhookDeliveries,
  replayWebhookDelivery,
} from "@/services/webhooks";
import type {
  GovernanceWebhook,
  GovernanceWebhookDelivery,
} from "@/types/webhook";

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().replace("T", " ").slice(0, 19) + "Z";
}

function prettyPayload(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function WebhookDeliveriesPanel({
  webhook,
  onReplayFeedback,
}: {
  webhook: GovernanceWebhook;
  onReplayFeedback: (kind: "success" | "error", message: string) => void;
}) {
  const t = useTranslations("webhookManagement");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();
  const [replayingId, setReplayingId] = useState<number | null>(null);

  const deliveriesQuery = useQuery({
    queryKey: ["governance-webhook-deliveries", webhook.id],
    queryFn: () => listWebhookDeliveries(webhook.id, 50),
    retry: false,
  });

  async function handleReplay(delivery: GovernanceWebhookDelivery) {
    setReplayingId(delivery.id);
    try {
      const replayed = await replayWebhookDelivery(webhook.id, delivery.id);
      if (replayed.status === "succeeded") {
        onReplayFeedback(
          "success",
          t("feedback.replaySucceeded", {
            id: delivery.id,
            name: webhook.name,
            code: replayed.httpStatus ?? 200,
          }),
        );
      } else {
        onReplayFeedback(
          "error",
          t("feedback.replayFailed", {
            id: delivery.id,
            name: webhook.name,
            detail: replayed.httpStatus
              ? `HTTP ${replayed.httpStatus}`
              : replayed.errorSummary || "network",
          }),
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["governance-webhook-deliveries", webhook.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["governance-webhooks"] }),
      ]);
    } catch (err) {
      onReplayFeedback(
        "error",
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setReplayingId(null);
    }
  }

  const deliveries = deliveriesQuery.data?.items ?? [];

  return (
    <div
      data-testid={`webhook-deliveries-panel-${webhook.id}`}
      className="rounded-lg border border-border bg-muted/20 p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {t("deliveries.title")}
        </h3>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={deliveriesQuery.isFetching}
          onClick={() => void deliveriesQuery.refetch()}
        >
          <RefreshCw className="mr-1 size-3" aria-hidden />
          {t("deliveries.refresh")}
        </Button>
      </div>

      {deliveriesQuery.isPending ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : deliveriesQuery.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {deliveriesQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, deliveriesQuery.error)
            : t("deliveries.loadError")}
        </p>
      ) : deliveries.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("deliveries.empty")}</p>
      ) : (
        <div className="divide-y divide-border rounded-md border border-border bg-background">
          {deliveries.map((delivery) => {
            const eventKey = `events.${delivery.eventType.replaceAll(".", "_")}`;
            const eventLabel = t.has(eventKey)
              ? t(eventKey)
              : delivery.eventType;
            const formatLabel = t.has(`payloadFormats.${delivery.payloadFormat}`)
              ? t(`payloadFormats.${delivery.payloadFormat}`)
              : delivery.payloadFormat;
            const formatChanged =
              Boolean(webhook.payloadFormat) &&
              delivery.payloadFormat !== webhook.payloadFormat;
            const isSucceeded = delivery.status === "succeeded";

            return (
              <div
                key={delivery.id}
                data-testid={`webhook-delivery-row-${delivery.id}`}
                className="p-3 space-y-2"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[11px]",
                        isSucceeded
                          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                      )}
                    >
                      {isSucceeded
                        ? t("deliveries.statusSucceeded")
                        : t("deliveries.statusFailed")}
                    </Badge>
                    <span className="font-medium text-foreground">
                      {eventLabel}
                    </span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {delivery.eventType}
                    </span>
                    <Badge variant="outline" className="text-[11px]">
                      {formatLabel}
                    </Badge>
                    {formatChanged ? (
                      <Badge
                        variant="outline"
                        data-testid={`delivery-format-changed-${delivery.id}`}
                        className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200"
                      >
                        {t("deliveries.formatChangedBadge")}
                      </Badge>
                    ) : null}
                    <span className="font-mono text-muted-foreground">
                      {delivery.httpStatus !== null
                        ? t("deliveries.httpStatus", {
                            code: delivery.httpStatus,
                          })
                        : t("deliveries.networkError")}
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-muted-foreground tabular-nums">
                      {t("deliveries.attempts", { count: delivery.attempts })}
                    </span>
                    {delivery.replayedFromId !== null ? (
                      <Badge
                        variant="secondary"
                        data-testid={`delivery-replayed-from-${delivery.replayedFromId}`}
                        className="text-[11px]"
                      >
                        {t("deliveries.replayedFrom", {
                          id: delivery.replayedFromId,
                        })}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatTimestamp(
                        delivery.completedAt || delivery.createdAt,
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={replayingId === delivery.id}
                      onClick={() => void handleReplay(delivery)}
                    >
                      <RotateCcw className="mr-1 size-3" aria-hidden />
                      {replayingId === delivery.id
                        ? t("deliveries.replaying")
                        : t("deliveries.replay")}
                    </Button>
                  </div>
                </div>

                {delivery.errorSummary ? (
                  <p className="font-mono text-xs text-rose-700 dark:text-rose-300">
                    {delivery.errorSummary}
                  </p>
                ) : null}

                {delivery.payloadJson ? (
                  <details className="text-xs">
                    <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
                      {t("deliveries.showPayload")}
                    </summary>
                    <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px] text-foreground">
                      <code>{prettyPayload(delivery.payloadJson)}</code>
                    </pre>
                  </details>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
