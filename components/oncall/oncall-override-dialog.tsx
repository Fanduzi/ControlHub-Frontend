"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { createOncallOverride } from "@/services/oncall";
import { listAdminTeamMembers } from "@/services/teams";
import type { OncallSchedule } from "@/types/oncall";
import { parseUtcDateTimeInput, toUtcDateTimeLocalInput } from "./oncall-time";

export type OncallOverrideDialogProps = {
  schedule: OncallSchedule | null;
  onClose: () => void;
  onCreated: (scheduleId: number) => void;
};

export function OncallOverrideDialog({
  schedule,
  onClose,
  onCreated,
}: OncallOverrideDialogProps) {
  const t = useTranslations("oncall.overrideDialog");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();

  const [userId, setUserId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const membersQuery = useQuery({
    queryKey: ["oncall-override-members", schedule?.teamId ?? 0],
    enabled: Boolean(schedule) && isAdmin === true,
    queryFn: ({ signal }) => listAdminTeamMembers(schedule!.teamId, { signal }),
    retry: false,
  });

  useEffect(() => {
    if (!schedule) return;
    const now = new Date();
    const start = new Date(now.getTime() + 60 * 60 * 1000);
    const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
    setStartsAt(toUtcDateTimeLocalInput(start));
    setEndsAt(toUtcDateTimeLocalInput(end));
    setUserId(schedule.members[0] ? String(schedule.members[0].userId) : "");
    setReason("");
    setError(null);
  }, [schedule]);

  const memberOptions = (() => {
    const map = new Map<number, string>();
    for (const m of schedule?.members ?? []) {
      map.set(m.userId, m.displayName || `User #${m.userId}`);
    }
    for (const m of membersQuery.data?.items ?? []) {
      map.set(m.userId, `${m.displayName} (${m.email})`);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  })();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schedule) return;
    setError(null);

    const parsedUid = Number(userId);
    if (!Number.isSafeInteger(parsedUid) || parsedUid <= 0) {
      setError(t("validation.userRequired"));
      return;
    }
    const startIso = parseUtcDateTimeInput(startsAt);
    const endIso = parseUtcDateTimeInput(endsAt);
    if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
      setError(t("validation.windowInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      await createOncallOverride(schedule.id, {
        userId: parsedUid,
        startsAt: startIso,
        endsAt: endIso,
        reason: reason.trim() || undefined,
      });
      const sid = schedule.id;
      onClose();
      onCreated(sid);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={schedule !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        data-testid="oncall-override-dialog"
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {schedule ? t("description", { name: schedule.name }) : ""}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-1.5">
            <label
              htmlFor="override-user"
              className="text-sm font-medium text-foreground"
            >
              {t("userLabel")}
            </label>
            {memberOptions.length > 0 ? (
              <select
                id="override-user"
                data-testid="oncall-override-user-select"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("selectUserPlaceholder")}</option>
                {memberOptions.map((opt) => (
                  <option key={opt.id} value={String(opt.id)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id="override-user"
                data-testid="oncall-override-user-input"
                type="number"
                min={1}
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                disabled={submitting}
              />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="override-starts-at"
                className="text-sm font-medium text-foreground"
              >
                {t("startsAtLabel")}
              </label>
              <Input
                id="override-starts-at"
                data-testid="oncall-override-start-input"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="override-ends-at"
                className="text-sm font-medium text-foreground"
              >
                {t("endsAtLabel")}
              </label>
              <Input
                id="override-ends-at"
                data-testid="oncall-override-end-input"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="override-reason"
              className="text-sm font-medium text-foreground"
            >
              {t("reasonLabel")}
            </label>
            <Textarea
              id="override-reason"
              data-testid="oncall-override-reason-input"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              disabled={submitting}
            />
          </div>

          {error ? (
            <p
              role="alert"
              data-testid="oncall-override-error"
              className="text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="oncall-override-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("submit")}
                pendingLabel={t("submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
