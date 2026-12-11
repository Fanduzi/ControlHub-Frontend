"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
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
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { createOncallSchedule, updateOncallSchedule } from "@/services/oncall";
import { listAdminTeamMembers } from "@/services/teams";
import type { OncallSchedule } from "@/types/oncall";
import type { TeamSummary } from "@/types/team";
import { COMMON_IANA_TIMEZONES, todayIsoDate } from "./oncall-time";

export type OncallScheduleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: OncallSchedule | null;
  teams: TeamSummary[];
  onSaved: (schedule: OncallSchedule, isEdit: boolean) => void;
};

export function OncallScheduleDialog({
  open,
  onOpenChange,
  editing,
  teams,
  onSaved,
}: OncallScheduleDialogProps) {
  const t = useTranslations("oncall.scheduleDialog");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();

  const [teamId, setTeamId] = useState("");
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("Asia/Shanghai");
  const [customTimezone, setCustomTimezone] = useState("");
  const [rotationStartDate, setRotationStartDate] = useState(todayIsoDate());
  const [handoffTime, setHandoffTime] = useState("09:00");
  const [shiftLengthDays, setShiftLengthDays] = useState("7");
  const [active, setActive] = useState(true);
  const [memberUserIds, setMemberUserIds] = useState<number[]>([]);
  const [selectedAddMember, setSelectedAddMember] = useState("");
  const [manualUserIdInput, setManualUserIdInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTeamId(String(editing.teamId));
      setName(editing.name);
      const isPreset = (COMMON_IANA_TIMEZONES as readonly string[]).includes(
        editing.timezone,
      );
      setTimezone(isPreset ? editing.timezone : "__custom__");
      setCustomTimezone(isPreset ? "" : editing.timezone);
      setRotationStartDate(editing.rotationStartDate);
      setHandoffTime(editing.handoffTime);
      setShiftLengthDays(String(editing.shiftLengthDays));
      setActive(editing.active);
      setMemberUserIds(editing.members.map((m) => m.userId));
    } else {
      setTeamId(teams[0] ? String(teams[0].id) : "");
      setName("");
      setTimezone("Asia/Shanghai");
      setCustomTimezone("");
      setRotationStartDate(todayIsoDate());
      setHandoffTime("09:00");
      setShiftLengthDays("7");
      setActive(true);
      setMemberUserIds([]);
    }
    setSelectedAddMember("");
    setManualUserIdInput("");
    setError(null);
  }, [open, editing, teams]);

  const numericTeamId = Number(teamId);
  const membersQuery = useQuery({
    queryKey: ["oncall-team-members", numericTeamId],
    enabled: open && isAdmin === true && numericTeamId > 0,
    queryFn: ({ signal }) => listAdminTeamMembers(numericTeamId, { signal }),
    retry: false,
  });

  const knownMembers = membersQuery.data?.items ?? [];
  const memberLabelMap = new Map<number, string>();
  for (const m of editing?.members ?? []) {
    memberLabelMap.set(m.userId, m.displayName || `#${m.userId}`);
  }
  for (const m of knownMembers) {
    memberLabelMap.set(m.userId, `${m.displayName} (${m.email})`);
  }

  function addMemberById(uid: number) {
    if (!Number.isSafeInteger(uid) || uid <= 0) return;
    if (memberUserIds.includes(uid)) return;
    setMemberUserIds((prev) => [...prev, uid]);
  }

  function moveMember(index: number, delta: -1 | 1) {
    const next = index + delta;
    if (next < 0 || next >= memberUserIds.length) return;
    setMemberUserIds((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const effectiveTz =
      timezone === "__custom__" ? customTimezone.trim() : timezone;
    const days = Number(shiftLengthDays);

    if (!numericTeamId || numericTeamId <= 0) {
      setError(t("validation.teamRequired"));
      return;
    }
    if (!name.trim()) {
      setError(t("validation.nameRequired"));
      return;
    }
    if (!effectiveTz || effectiveTz.toLowerCase() === "local") {
      setError(t("validation.timezoneRequired"));
      return;
    }
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(handoffTime.trim())) {
      setError(t("validation.handoffFormat"));
      return;
    }
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      setError(t("validation.shiftLengthRange"));
      return;
    }
    if (memberUserIds.length === 0) {
      setError(t("validation.membersRequired"));
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        const updated = await updateOncallSchedule(editing.id, {
          name: name.trim(),
          timezone: effectiveTz,
          rotationStartDate,
          handoffTime: handoffTime.trim(),
          shiftLengthDays: days,
          active,
          memberUserIds,
        });
        onOpenChange(false);
        onSaved(updated, true);
      } else {
        const created = await createOncallSchedule({
          teamId: numericTeamId,
          name: name.trim(),
          timezone: effectiveTz,
          rotationStartDate,
          handoffTime: handoffTime.trim(),
          shiftLengthDays: days,
          active,
          memberUserIds,
        });
        onOpenChange(false);
        onSaved(created, false);
      }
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="oncall-schedule-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("editTitle") : t("createTitle")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="oncall-schedule-team"
                className="text-sm font-medium text-foreground"
              >
                {t("teamLabel")}
              </label>
              <select
                id="oncall-schedule-team"
                data-testid="oncall-schedule-team-select"
                value={teamId}
                onChange={(e) => {
                  setTeamId(e.target.value);
                  setMemberUserIds([]);
                }}
                disabled={submitting || editing !== null}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">{t("selectTeamPlaceholder")}</option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="oncall-schedule-name"
                className="text-sm font-medium text-foreground"
              >
                {t("nameLabel")}
              </label>
              <Input
                id="oncall-schedule-name"
                data-testid="oncall-schedule-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("namePlaceholder")}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="oncall-schedule-timezone"
                className="text-sm font-medium text-foreground"
              >
                {t("timezoneLabel")}
              </label>
              <select
                id="oncall-schedule-timezone"
                data-testid="oncall-schedule-timezone-select"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                {COMMON_IANA_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
                <option value="__custom__">{t("customTimezoneOption")}</option>
              </select>
            </div>

            {timezone === "__custom__" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="oncall-schedule-custom-tz"
                  className="text-sm font-medium text-foreground"
                >
                  {t("customTimezoneLabel")}
                </label>
                <Input
                  id="oncall-schedule-custom-tz"
                  value={customTimezone}
                  onChange={(e) => setCustomTimezone(e.target.value)}
                  placeholder="America/Chicago"
                  disabled={submitting}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="oncall-schedule-start-date"
                  className="text-sm font-medium text-foreground"
                >
                  {t("startDateLabel")}
                </label>
                <Input
                  id="oncall-schedule-start-date"
                  data-testid="oncall-schedule-start-date-input"
                  type="date"
                  value={rotationStartDate}
                  onChange={(e) => setRotationStartDate(e.target.value)}
                  disabled={submitting}
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {timezone === "__custom__" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="oncall-schedule-start-date-custom"
                  className="text-sm font-medium text-foreground"
                >
                  {t("startDateLabel")}
                </label>
                <Input
                  id="oncall-schedule-start-date-custom"
                  type="date"
                  value={rotationStartDate}
                  onChange={(e) => setRotationStartDate(e.target.value)}
                  disabled={submitting}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="oncall-schedule-handoff"
                className="text-sm font-medium text-foreground"
              >
                {t("handoffLabel")}
              </label>
              <Input
                id="oncall-schedule-handoff"
                data-testid="oncall-schedule-handoff-input"
                value={handoffTime}
                onChange={(e) => setHandoffTime(e.target.value)}
                placeholder="09:00"
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="oncall-schedule-shift-days"
                className="text-sm font-medium text-foreground"
              >
                {t("shiftLengthLabel")}
              </label>
              <Input
                id="oncall-schedule-shift-days"
                data-testid="oncall-schedule-shift-days-input"
                type="number"
                min={1}
                max={365}
                value={shiftLengthDays}
                onChange={(e) => setShiftLengthDays(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-xs font-medium text-foreground">
              {t("membersLabel")}
            </p>
            {knownMembers.length > 0 ? (
              <div className="flex gap-2">
                <select
                  aria-label={t("addMemberSelectLabel")}
                  data-testid="oncall-schedule-member-select"
                  value={selectedAddMember}
                  onChange={(e) => setSelectedAddMember(e.target.value)}
                  disabled={submitting}
                  className="h-8 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                >
                  <option value="">{t("addMemberPlaceholder")}</option>
                  {knownMembers
                    .filter((m) => !memberUserIds.includes(m.userId))
                    .map((m) => (
                      <option key={m.userId} value={String(m.userId)}>
                        {m.displayName} ({m.email})
                      </option>
                    ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  data-testid="oncall-schedule-member-add"
                  disabled={!selectedAddMember}
                  onClick={() => {
                    addMemberById(Number(selectedAddMember));
                    setSelectedAddMember("");
                  }}
                >
                  <Plus className="mr-1 size-3.5" aria-hidden />
                  {t("addMemberButton")}
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  type="number"
                  min={1}
                  data-testid="oncall-schedule-manual-uid-input"
                  value={manualUserIdInput}
                  onChange={(e) => setManualUserIdInput(e.target.value)}
                  placeholder={t("manualUserIdPlaceholder")}
                  className="h-8 text-xs"
                  disabled={submitting}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  data-testid="oncall-schedule-member-add"
                  onClick={() => {
                    addMemberById(Number(manualUserIdInput));
                    setManualUserIdInput("");
                  }}
                >
                  <Plus className="mr-1 size-3.5" aria-hidden />
                  {t("addMemberButton")}
                </Button>
              </div>
            )}

            {memberUserIds.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("noMembersYet")}</p>
            ) : (
              <ol className="space-y-1.5">
                {memberUserIds.map((uid, idx) => (
                  <li
                    key={uid}
                    data-testid={`oncall-rotation-member-${uid}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium text-foreground">
                      #{idx + 1} · {memberLabelMap.get(uid) ?? `User #${uid}`}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6"
                        disabled={idx === 0}
                        aria-label={t("moveUp")}
                        onClick={() => moveMember(idx, -1)}
                      >
                        <ArrowUp className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6"
                        disabled={idx === memberUserIds.length - 1}
                        aria-label={t("moveDown")}
                        onClick={() => moveMember(idx, 1)}
                      >
                        <ArrowDown className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        aria-label={t("removeMember")}
                        onClick={() =>
                          setMemberUserIds((prev) =>
                            prev.filter((id) => id !== uid),
                          )
                        }
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              disabled={submitting}
            />
            <span>{t("activeLabel")}</span>
          </label>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="oncall-schedule-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("save")}
                pendingLabel={t("saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
