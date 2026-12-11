"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Clock,
  Globe,
  Pencil,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  deleteOncallOverride,
  getOncallCurrent,
  getOncallSchedule,
  getOncallTimeline,
} from "@/services/oncall";
import type { OncallSchedule } from "@/types/oncall";
import { formatInTimeZone } from "./oncall-time";

export type OncallScheduleCardProps = {
  schedule: OncallSchedule;
  canMutate: boolean;
  onEdit: (schedule: OncallSchedule) => void;
  onDelete: (schedule: OncallSchedule) => void;
  onAddOverride: (schedule: OncallSchedule) => void;
};

export function OncallScheduleCard({
  schedule,
  canMutate,
  onEdit,
  onDelete,
  onAddOverride,
}: OncallScheduleCardProps) {
  const t = useTranslations("oncall.schedules");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [deletingOverrideId, setDeletingOverrideId] = useState<number | null>(
    null,
  );
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const liveQuery = useQuery({
    queryKey: ["oncall-schedule-live", schedule.id],
    queryFn: async ({ signal }) => {
      const [detail, current, timeline] = await Promise.all([
        getOncallSchedule(schedule.id, { signal }).catch(() => schedule),
        getOncallCurrent(schedule.id, { signal }),
        getOncallTimeline(schedule.id, { signal }),
      ]);
      return { detail, current, timeline };
    },
  });

  const detail = liveQuery.data?.detail ?? schedule;
  const current = liveQuery.data?.current;
  const timeline = liveQuery.data?.timeline;
  const overrides = detail.overrides ?? schedule.overrides ?? [];
  const members = detail.members ?? schedule.members ?? [];

  async function handleDeleteOverride(overrideId: number) {
    setDeletingOverrideId(overrideId);
    setOverrideError(null);
    try {
      await deleteOncallOverride(schedule.id, overrideId);
      await queryClient.invalidateQueries({
        queryKey: ["oncall-schedule-live", schedule.id],
      });
    } catch (err) {
      setOverrideError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setDeletingOverrideId(null);
    }
  }

  return (
    <div
      data-testid={`oncall-schedule-card-${schedule.id}`}
      className="rounded-xl border border-border bg-card p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock
              className="size-4 shrink-0 text-primary"
              aria-hidden
            />
            <h3 className="text-base font-semibold text-foreground">
              {schedule.name}
            </h3>
            <Badge variant={schedule.active ? "secondary" : "outline"}>
              {schedule.active ? t("status.active") : t("status.inactive")}
            </Badge>
            {schedule.teamName ? (
              <Badge variant="outline">{schedule.teamName}</Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Globe className="size-3.5" aria-hidden />
              <span className="font-mono">{schedule.timezone}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden />
              {t("handoffMeta", {
                time: schedule.handoffTime,
                days: schedule.shiftLengthDays,
              })}
            </span>
            <span>
              {t("rotationMembersCount", { count: members.length })}
            </span>
          </div>
        </div>

        {canMutate ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`oncall-add-override-${schedule.id}`}
              onClick={() => onAddOverride(detail)}
            >
              <UserPlus className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.addOverride")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`oncall-edit-schedule-${schedule.id}`}
              onClick={() => onEdit(detail)}
            >
              <Pencil className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.edit")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`oncall-delete-schedule-${schedule.id}`}
              onClick={() => onDelete(detail)}
            >
              <Trash2 className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.delete")}
            </Button>
          </div>
        ) : null}
      </div>

      {liveQuery.isPending ? (
        <div className="space-y-2.5">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : liveQuery.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {liveQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, liveQuery.error)
            : tErrors("unexpected")}
        </p>
      ) : (
        <>
          <div
            data-testid={`oncall-current-box-${schedule.id}`}
            className="rounded-lg border border-border bg-background px-4 py-3"
          >
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              {t("currentTitle")}
            </p>
            {current?.onCall ? (
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <UserCheck
                    className="size-4 shrink-0 text-primary"
                    aria-hidden
                  />
                  <span
                    data-testid={`oncall-current-responder-${schedule.id}`}
                    className="text-sm font-semibold text-foreground"
                  >
                    {current.onCall.displayName ||
                      t("userFallback", { id: current.onCall.userId })}
                  </span>
                  <Badge
                    variant={
                      current.onCall.source === "override"
                        ? "destructive"
                        : "secondary"
                    }
                    data-testid={`oncall-current-source-${schedule.id}`}
                  >
                    {t(`source.${current.onCall.source}`)}
                  </Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  {t("handoffWindow", {
                    end: formatInTimeZone(
                      current.nextHandoffAt ?? current.onCall.endsAt,
                      current.timezone,
                      locale,
                    ),
                    tz: current.timezone,
                  })}
                </span>
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                {t("noCurrentResponder")}
              </p>
            )}
          </div>

          <div
            data-testid={`oncall-timeline-${schedule.id}`}
            className="space-y-2"
          >
            <p className="text-xs font-medium text-foreground">
              {t("timelineTitle")}
            </p>
            {timeline && timeline.segments.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {timeline.segments.map((seg, idx) => (
                  <div
                    key={`${seg.userId}-${seg.startsAt}-${idx}`}
                    data-testid={`oncall-segment-${schedule.id}-${idx}`}
                    className={`rounded-md border px-3 py-2 text-xs ${
                      seg.source === "override"
                        ? "border-amber-500/40 bg-amber-500/10"
                        : "border-border bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-foreground">
                        {seg.displayName ||
                          t("userFallback", { id: seg.userId })}
                      </span>
                      <Badge
                        variant={
                          seg.source === "override" ? "destructive" : "outline"
                        }
                        className="text-[10px]"
                      >
                        {t(`source.${seg.source}`)}
                      </Badge>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {formatInTimeZone(seg.startsAt, timeline.timezone, locale)}
                      {" → "}
                      {formatInTimeZone(seg.endsAt, timeline.timezone, locale)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("emptyTimeline")}
              </p>
            )}
          </div>

          {overrides.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ShieldAlert className="size-3.5 text-amber-500" aria-hidden />
                {t("overridesTitle")}
              </p>
              {overrideError ? (
                <p role="alert" className="text-xs text-destructive">
                  {overrideError}
                </p>
              ) : null}
              <div className="space-y-1.5">
                {overrides.map((ov) => (
                  <div
                    key={ov.id}
                    data-testid={`oncall-override-row-${ov.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <span className="font-medium text-foreground">
                        {ov.displayName || t("userFallback", { id: ov.userId })}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                        {formatInTimeZone(ov.startsAt, schedule.timezone, locale)}
                        {" → "}
                        {formatInTimeZone(ov.endsAt, schedule.timezone, locale)}
                      </span>
                      {ov.reason ? (
                        <p className="text-muted-foreground">{ov.reason}</p>
                      ) : null}
                    </div>
                    {canMutate ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                        disabled={deletingOverrideId === ov.id}
                        data-testid={`oncall-delete-override-${ov.id}`}
                        onClick={() => void handleDeleteOverride(ov.id)}
                      >
                        <Trash2 className="mr-1 size-3" aria-hidden />
                        {t("actions.removeOverride")}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
