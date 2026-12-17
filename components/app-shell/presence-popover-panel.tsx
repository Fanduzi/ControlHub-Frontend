"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";

import { OperatorAvatar } from "@/components/app-shell/operator-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getPresence,
  type PresenceRange,
  type PresenceResponse,
} from "@/services/presence";

type PresenceTab = "online" | "duration";

function formatRelativeSeen(
  iso: string,
  t: ReturnType<typeof useTranslations<"presence">>,
): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return t("justNow");
  const diffSeconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSeconds < 45) return t("justNow");
  const minutes = Math.max(1, Math.floor(diffSeconds / 60));
  return t("minutesAgo", { minutes });
}

export interface PresencePopoverPanelProps {
  onOnlineCountChange?: (count: number) => void;
}

export function PresencePopoverPanel({
  onOnlineCountChange,
}: PresencePopoverPanelProps) {
  const t = useTranslations("presence");
  const idPrefix = useId();
  const [activeTab, setActiveTab] = useState<PresenceTab>("online");
  const [range, setRange] = useState<PresenceRange>("today");
  const [data, setData] = useState<PresenceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const activeRangeRef = useRef<PresenceRange>(range);
  activeRangeRef.current = range;

  const loadPresence = useCallback(
    async (targetRange: PresenceRange) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestIdRef.current;

      setLoading(true);
      setError(false);
      try {
        const res = await getPresence(targetRange, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || requestIdRef.current !== reqId) {
          return;
        }
        if (
          res.range !== targetRange ||
          res.durationSummary?.range !== targetRange ||
          activeRangeRef.current !== targetRange
        ) {
          return;
        }
        setData(res);
        onOnlineCountChange?.(res.onlineCount);
      } catch {
        if (controller.signal.aborted || requestIdRef.current !== reqId) {
          return;
        }
        setError(true);
      } finally {
        if (requestIdRef.current === reqId) {
          setLoading(false);
        }
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [onOnlineCountChange],
  );

  useEffect(() => {
    activeRangeRef.current = range;
    void loadPresence(range);
    return () => {
      requestIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [loadPresence, range]);

  const hasMatchingRangeData =
    data !== null &&
    data.range === range &&
    data.durationSummary.range === range;
  const onlineUsers = data?.onlineUsers ?? [];
  const onlineCount = data?.onlineCount ?? onlineUsers.length;
  const durationItems = hasMatchingRangeData ? data.durationSummary.items : [];
  const maxMinutes = Math.max(
    1,
    ...durationItems.map((item) => item.minutes),
  );

  const ranges: Array<{ id: PresenceRange; label: string }> = [
    { id: "today", label: t("ranges.today") },
    { id: "7d", label: t("ranges.7d") },
    { id: "30d", label: t("ranges.30d") },
  ];

  return (
    <div className="flex flex-col gap-2.5" data-testid="presence-popover-panel">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div
          role="tablist"
          aria-label={t("tabsAriaLabel")}
          className="inline-flex items-center gap-1 rounded-md bg-muted/60 p-0.5"
        >
          <button
            type="button"
            role="tab"
            id={`${idPrefix}-tab-online`}
            aria-selected={activeTab === "online"}
            aria-controls={
              activeTab === "online" ? `${idPrefix}-panel-online` : undefined
            }
            data-testid="presence-tab-online"
            onClick={() => setActiveTab("online")}
            className={cn(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors",
              activeTab === "online"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("tabs.online", { count: onlineCount })}
          </button>
          <button
            type="button"
            role="tab"
            id={`${idPrefix}-tab-duration`}
            aria-selected={activeTab === "duration"}
            aria-controls={
              activeTab === "duration" ? `${idPrefix}-panel-duration` : undefined
            }
            data-testid="presence-tab-duration"
            onClick={() => setActiveTab("duration")}
            className={cn(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors",
              activeTab === "duration"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("tabs.duration")}
          </button>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("refresh")}
          title={t("refresh")}
          disabled={loading}
          data-testid="presence-refresh-button"
          onClick={() => void loadPresence(range)}
        >
          <RefreshCw
            className={cn("size-3.5", loading && "animate-spin")}
            aria-hidden="true"
          />
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          data-testid="presence-error-alert"
          className="flex items-center justify-between gap-2 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-2.5 py-2 text-xs text-destructive"
        >
          <span>{t("loadError")}</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            data-testid="presence-retry-button"
            onClick={() => void loadPresence(range)}
            className="h-6 shrink-0 px-2 text-[11px]"
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden="true" />
          {t("loading")}
        </div>
      ) : error && !data ? null : activeTab === "online" ? (
        <div
          role="tabpanel"
          id={`${idPrefix}-panel-online`}
          aria-labelledby={`${idPrefix}-tab-online`}
          className="space-y-2"
        >
          {onlineUsers.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {t("noOnlineUsers")}
            </p>
          ) : (
            <ul
              data-testid="presence-online-list"
              className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5"
            >
              {onlineUsers.map((user) => (
                <li
                  key={user.userId}
                  data-testid={`presence-online-user-${user.userId}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <OperatorAvatar
                      avatarKey={user.avatarKey}
                      displayName={user.displayName}
                      size="sm"
                      online
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-foreground">
                          {user.displayName}
                        </span>
                        {user.isCurrentUser ? (
                          <Badge
                            variant="secondary"
                            data-testid="presence-me-badge"
                            className="h-4 px-1.5 text-[10px]"
                          >
                            {t("meBadge")}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {user.osLabel ? (
                          <span className="rounded bg-muted px-1 py-0.2 font-mono text-[10px]">
                            {user.osLabel}
                          </span>
                        ) : null}
                        <span>
                          {t("todayMinutes", { minutes: user.todayMinutes })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {formatRelativeSeen(user.lastSeenAt, t)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <p className="border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
            {t("onlineFooter")}
          </p>
        </div>
      ) : (
        <div
          role="tabpanel"
          id={`${idPrefix}-panel-duration`}
          aria-labelledby={`${idPrefix}-tab-duration`}
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1">
              {ranges.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`presence-range-${item.id}`}
                  aria-pressed={range === item.id}
                  onClick={() => setRange(item.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                    range === item.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {hasMatchingRangeData ? (
              <span
                data-testid="presence-duration-summary"
                className="text-[11px] font-medium tabular-nums text-muted-foreground"
              >
                {t("durationSummary", {
                  users: data.durationSummary.activeUserCount,
                  minutes: data.durationSummary.totalMinutes,
                })}
              </span>
            ) : null}
          </div>

          {loading && !hasMatchingRangeData ? (
            <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden="true" />
              {t("loading")}
            </div>
          ) : !hasMatchingRangeData ? null : durationItems.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {t("noDurationData")}
            </p>
          ) : (
            <ul
              data-testid="presence-duration-list"
              className="max-h-56 space-y-2 overflow-y-auto pr-0.5"
            >
              {durationItems.map((item) => {
                const widthPct = Math.max(
                  6,
                  Math.round((item.minutes / maxMinutes) * 100),
                );
                return (
                  <li
                    key={item.userId}
                    data-testid={`presence-duration-user-${item.userId}`}
                    className="space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <OperatorAvatar
                          avatarKey={item.avatarKey}
                          displayName={item.displayName}
                          size="xs"
                          online={item.isOnline}
                        />
                        <span className="truncate font-medium text-foreground">
                          {item.displayName}
                        </span>
                        {item.isCurrentUser ? (
                          <Badge
                            variant="secondary"
                            className="h-4 px-1.5 text-[10px]"
                          >
                            {t("meBadge")}
                          </Badge>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {t("minutesValue", { minutes: item.minutes })}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/80 transition-[width] duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
            {t("durationFooter")}
          </p>
        </div>
      )}
    </div>
  );
}
