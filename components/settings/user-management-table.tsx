"use client";

import { KeyRound, LogOut, Pencil, ShieldCheck, ShieldOff } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ManagedUser } from "@/types/user-admin";

function formatCreatedAt(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().slice(0, 10);
}

export type ManagedUsersTableProps = {
  users: readonly ManagedUser[];
  isSelf: (user: ManagedUser) => boolean;
  onEdit: (user: ManagedUser) => void;
  onResetPassword: (user: ManagedUser) => void;
  onResetMfa: (user: ManagedUser) => void;
  onRevokeSessions: (user: ManagedUser) => void;
};

export function ManagedUsersTable({
  users,
  isSelf,
  onEdit,
  onResetPassword,
  onResetMfa,
  onRevokeSessions,
}: ManagedUsersTableProps) {
  const t = useTranslations("userManagement");

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th className="py-2 pr-4 font-medium">{t("table.member")}</th>
            <th className="py-2 pr-4 font-medium">{t("table.role")}</th>
            <th className="py-2 pr-4 font-medium">{t("table.accessScope")}</th>
            <th className="py-2 pr-4 font-medium">{t("table.status")}</th>
            <th className="py-2 pr-4 font-medium">{t("table.created")}</th>
            <th className="py-2 text-right font-medium">{t("table.actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {users.map((user) => {
            const self = isSelf(user);
            const accessMode =
              user.role === "admin" ? "global" : (user.accessMode ?? "global");
            return (
              <tr key={user.id} data-testid={`managed-user-row-${user.id}`}>
                <td className="py-3 pr-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">
                      {user.displayName}
                    </span>
                    {self ? (
                      <Badge variant="outline" className="text-[11px]">
                        {t("badges.you")}
                      </Badge>
                    ) : null}
                    {user.mfaEnabled === true ? (
                      <Badge
                        variant="secondary"
                        data-testid={`managed-user-mfa-badge-${user.id}`}
                        className="inline-flex items-center gap-1 text-[11px]"
                      >
                        <ShieldCheck className="size-3" aria-hidden />
                        {t("badges.mfa")}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">
                    {user.email}
                  </p>
                </td>
                <td className="py-3 pr-4">
                  <Badge
                    variant={
                      user.role === "admin"
                        ? "default"
                        : user.role === "editor"
                          ? "secondary"
                          : "outline"
                    }
                  >
                    {t(`roles.${user.role}`)}
                  </Badge>
                </td>
                <td className="py-3 pr-4">
                  <Badge
                    variant={accessMode === "scoped" ? "secondary" : "outline"}
                    data-testid={`managed-user-access-mode-${user.id}`}
                  >
                    {t(`accessMode.${accessMode}`)}
                  </Badge>
                </td>
                <td className="py-3 pr-4">
                  <Badge variant={user.isActive ? "outline" : "destructive"}>
                    {user.isActive ? t("status.active") : t("status.disabled")}
                  </Badge>
                </td>
                <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                  {formatCreatedAt(user.createdAt)}
                </td>
                <td className="py-3 text-right">
                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onEdit(user)}
                    >
                      <Pencil className="size-3" aria-hidden />
                      {t("actions.edit")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={self}
                      title={
                        self ? t("selfSafeguard.useAccountSecurity") : undefined
                      }
                      onClick={() => onResetPassword(user)}
                    >
                      <KeyRound className="size-3" aria-hidden />
                      {t("actions.resetPassword")}
                    </Button>
                    {!self && user.mfaEnabled === true ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        data-testid={`reset-mfa-button-${user.id}`}
                        onClick={() => onResetMfa(user)}
                      >
                        <ShieldOff className="size-3" aria-hidden />
                        {t("actions.resetMfa")}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={self}
                      title={
                        self ? t("selfSafeguard.useAccountSecurity") : undefined
                      }
                      onClick={() => onRevokeSessions(user)}
                    >
                      <LogOut className="size-3" aria-hidden />
                      {t("actions.revokeSessions")}
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
