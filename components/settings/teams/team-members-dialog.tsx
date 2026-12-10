"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  listAdminTeamMembers,
  removeAdminTeamMember,
  upsertAdminTeamMember,
} from "@/services/teams";
import type { AdminTeam, TeamMember, TeamMemberRole } from "@/types/team";
import type { ManagedUser } from "@/types/user-admin";

export type TeamMembersDialogProps = {
  team: AdminTeam | null;
  users: readonly ManagedUser[];
  onClose: () => void;
  onChanged: () => void;
};

export function TeamMembersDialog({
  team,
  users,
  onClose,
  onChanged,
}: TeamMembersDialogProps) {
  const t = useTranslations("teamManagement");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRole, setSelectedRole] = useState<TeamMemberRole>("member");
  const [submitting, setSubmitting] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ["admin-team-members", team?.id],
    queryFn: ({ signal }) => listAdminTeamMembers(team!.id, { signal }),
    enabled: team !== null,
    retry: false,
  });

  const members = useMemo(
    () => membersQuery.data?.items ?? [],
    [membersQuery.data],
  );
  const memberIds = useMemo(
    () => new Set(members.map((m) => m.userId)),
    [members],
  );
  const availableUsers = useMemo(
    () => users.filter((u) => !memberIds.has(u.id)),
    [users, memberIds],
  );

  const isArchived = Boolean(team?.archivedAt);

  async function refreshMembers() {
    if (!team) return;
    await queryClient.invalidateQueries({
      queryKey: ["admin-team-members", team.id],
    });
    onChanged();
  }

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!team) return;
    setError(null);

    const userId = Number(selectedUserId);
    if (!Number.isSafeInteger(userId) || userId < 1) {
      setError(t("validation.memberRequired"));
      return;
    }

    setSubmitting(true);
    try {
      await upsertAdminTeamMember(team.id, userId, { role: selectedRole });
      setSelectedUserId("");
      setSelectedRole("member");
      await refreshMembers();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(member: TeamMember, nextRole: TeamMemberRole) {
    if (!team || member.role === nextRole) return;
    setError(null);
    setBusyUserId(member.userId);
    try {
      await upsertAdminTeamMember(team.id, member.userId, { role: nextRole });
      await refreshMembers();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRemoveMember(member: TeamMember) {
    if (!team) return;
    setError(null);
    setBusyUserId(member.userId);
    try {
      await removeAdminTeamMember(team.id, member.userId);
      await refreshMembers();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <Dialog
      open={team !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submitting && busyUserId === null) {
          onClose();
        }
      }}
    >
      <DialogContent
        data-testid="team-members-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {team ? t("members.dialogTitle", { name: team.name }) : ""}
          </DialogTitle>
          <DialogDescription>{t("members.dialogDescription")}</DialogDescription>
        </DialogHeader>

        {!isArchived ? (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(e) => void handleAddMember(e)}
          >
            <div className="flex-1 space-y-1">
              <label
                htmlFor="team-add-member-user"
                className="text-xs font-medium text-foreground"
              >
                {t("members.selectUser")}
              </label>
              <select
                id="team-add-member-user"
                data-testid="team-member-user-select"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("members.selectUserPlaceholder")}</option>
                {availableUsers.map((user) => (
                  <option key={user.id} value={String(user.id)}>
                    {user.displayName} ({user.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-32 space-y-1">
              <label
                htmlFor="team-add-member-role"
                className="text-xs font-medium text-foreground"
              >
                {t("members.roleLabel")}
              </label>
              <select
                id="team-add-member-role"
                data-testid="team-member-role-select"
                value={selectedRole}
                onChange={(e) =>
                  setSelectedRole(e.target.value as TeamMemberRole)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="member">{t("members.roles.member")}</option>
                <option value="lead">{t("members.roles.lead")}</option>
              </select>
            </div>

            <Button
              type="submit"
              size="sm"
              data-testid="team-member-add-submit"
              disabled={submitting || !selectedUserId}
              className="h-9 shrink-0"
            >
              <UserPlus className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={submitting}
                idle={t("members.addAction")}
                pendingLabel={t("members.adding")}
              />
            </Button>
          </form>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {membersQuery.isPending ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : membersQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {membersQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, membersQuery.error)
              : tErrors("unavailable")}
          </p>
        ) : members.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            {t("members.empty")}
          </p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {members.map((member) => (
              <div
                key={member.userId}
                data-testid={`team-member-row-${member.userId}`}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-sm text-foreground">
                      {member.displayName}
                    </span>
                    <Badge
                      variant={member.source === "oidc" ? "secondary" : "outline"}
                      data-testid={`team-member-source-${member.userId}`}
                      className="text-[11px]"
                    >
                      {t(`members.sources.${member.source}`)}
                    </Badge>
                    <Badge variant="outline" className="text-[11px]">
                      {member.userRole}
                    </Badge>
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {member.email}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label={t("members.roleLabel")}
                    data-testid={`team-member-role-${member.userId}`}
                    value={member.role}
                    disabled={isArchived || busyUserId === member.userId}
                    onChange={(e) =>
                      void handleRoleChange(
                        member,
                        e.target.value as TeamMemberRole,
                      )
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="member">{t("members.roles.member")}</option>
                    <option value="lead">{t("members.roles.lead")}</option>
                  </select>
                  {!isArchived ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      data-testid={`team-member-remove-${member.userId}`}
                      disabled={busyUserId === member.userId}
                      onClick={() => void handleRemoveMember(member)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      <span className="sr-only">{t("members.removeAction")}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
