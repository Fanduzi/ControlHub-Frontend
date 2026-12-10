"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  KeyRound,
  LogOut,
  Pencil,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  UserPlus,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  ConfirmUserActionDialog,
  CreateUserDialog,
  EditUserDialog,
  ResetPasswordDialog,
} from "@/components/settings/user-management-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  createManagedUser,
  listManagedUsers,
  resetManagedUserMfa,
  revokeManagedUserSessions,
  updateManagedUser,
} from "@/services/users";
import type {
  ManagedUser,
  ManagedUserRole,
  ManagedUserStatusFilter,
} from "@/types/user-admin";

const MIN_PASSWORD_BYTES = 8;
const MAX_PASSWORD_BYTES = 128;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function formatCreatedAt(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Administrator Team Members management view mounted at `/settings/users`.
 * Non-administrators receive a clean restricted state and never issue
 * `/admin/users` requests.
 */
export function UserManagementPage() {
  const t = useTranslations("userManagement");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | ManagedUserRole>("all");
  const [statusFilter, setStatusFilter] =
    useState<ManagedUserStatusFilter>("all");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState("");
  const [createDisplayName, setCreateDisplayName] = useState("");
  const [createRole, setCreateRole] = useState<ManagedUserRole>("editor");
  const [createPassword, setCreatePassword] = useState("");
  const [createConfirm, setCreateConfirm] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Edit dialog
  const [editTarget, setEditTarget] = useState<ManagedUser | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRole, setEditRole] = useState<ManagedUserRole>("editor");
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Reset password dialog
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  // Revoke sessions dialog
  const [revokeTarget, setRevokeTarget] = useState<ManagedUser | null>(null);
  const [revokeSubmitting, setRevokeSubmitting] = useState(false);

  // Reset MFA dialog
  const [resetMfaTarget, setResetMfaTarget] = useState<ManagedUser | null>(
    null,
  );
  const [resetMfaSubmitting, setResetMfaSubmitting] = useState(false);

  const usersQuery = useQuery({
    queryKey: ["admin-users", searchQuery.trim(), roleFilter, statusFilter],
    queryFn: () =>
      listManagedUsers({
        ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
        ...(roleFilter !== "all" ? { role: roleFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
    enabled: isAdmin === true,
  });

  const currentEmail = session.identity?.email?.trim().toLowerCase() ?? "";

  const users = useMemo(() => usersQuery.data?.items ?? [], [usersQuery.data]);
  const summary = useMemo(() => {
    let active = 0;
    let disabled = 0;
    let admins = 0;
    for (const user of users) {
      if (user.isActive) active += 1;
      else disabled += 1;
      if (user.role === "admin" && user.isActive) admins += 1;
    }
    return { total: users.length, active, disabled, activeAdmins: admins };
  }, [users]);

  function isSelf(user: ManagedUser): boolean {
    return currentEmail.length > 0 && user.email.toLowerCase() === currentEmail;
  }

  function formatApiError(err: unknown): string {
    if (err instanceof ApiError) {
      return controlledErrorCopy(tErrors, err);
    }
    return tErrors("unavailable");
  }

  function resetCreateForm() {
    setCreateEmail("");
    setCreateDisplayName("");
    setCreateRole("editor");
    setCreatePassword("");
    setCreateConfirm("");
    setCreateError(null);
  }

  function openEditDialog(user: ManagedUser) {
    setEditTarget(user);
    setEditDisplayName(user.displayName);
    setEditRole(user.role);
    setEditActive(user.isActive);
    setEditError(null);
  }

  function openResetDialog(user: ManagedUser) {
    setResetTarget(user);
    setResetPassword("");
    setResetConfirm("");
    setResetError(null);
  }

  async function refreshUsers() {
    await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const email = createEmail.trim();
    const displayName = createDisplayName.trim();
    if (!email || !email.includes("@")) {
      setCreateError(t("validation.emailInvalid"));
      return;
    }
    if (!displayName) {
      setCreateError(t("validation.displayNameRequired"));
      return;
    }
    const pwBytes = utf8ByteLength(createPassword);
    if (pwBytes < MIN_PASSWORD_BYTES || pwBytes > MAX_PASSWORD_BYTES) {
      setCreateError(t("validation.passwordLength"));
      return;
    }
    if (createPassword !== createConfirm) {
      setCreateError(t("validation.passwordMismatch"));
      return;
    }

    setCreateSubmitting(true);
    try {
      const created = await createManagedUser({
        email,
        displayName,
        role: createRole,
        password: createPassword,
      });
      setCreateOpen(false);
      resetCreateForm();
      setBannerError(null);
      setFeedback(t("feedback.created", { email: created.email }));
      await refreshUsers();
    } catch (err) {
      setCreateError(formatApiError(err));
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTarget) return;
    setEditError(null);

    const displayName = editDisplayName.trim();
    if (!displayName) {
      setEditError(t("validation.displayNameRequired"));
      return;
    }

    const patch: {
      displayName?: string;
      role?: ManagedUserRole;
      isActive?: boolean;
    } = {};
    if (displayName !== editTarget.displayName) {
      patch.displayName = displayName;
    }
    if (!isSelf(editTarget)) {
      if (editRole !== editTarget.role) {
        patch.role = editRole;
      }
      if (editActive !== editTarget.isActive) {
        patch.isActive = editActive;
      }
    }

    if (
      patch.displayName === undefined &&
      patch.role === undefined &&
      patch.isActive === undefined
    ) {
      setEditTarget(null);
      return;
    }

    setEditSubmitting(true);
    try {
      const updated = await updateManagedUser(editTarget.id, patch);
      setEditTarget(null);
      setBannerError(null);
      setFeedback(t("feedback.updated", { email: updated.email }));
      await refreshUsers();
    } catch (err) {
      setEditError(formatApiError(err));
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleResetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    const pwBytes = utf8ByteLength(resetPassword);
    if (pwBytes < MIN_PASSWORD_BYTES || pwBytes > MAX_PASSWORD_BYTES) {
      setResetError(t("validation.passwordLength"));
      return;
    }
    if (resetPassword !== resetConfirm) {
      setResetError(t("validation.passwordMismatch"));
      return;
    }

    setResetSubmitting(true);
    try {
      await updateManagedUser(resetTarget.id, { password: resetPassword });
      const email = resetTarget.email;
      setResetTarget(null);
      setResetPassword("");
      setResetConfirm("");
      setBannerError(null);
      setFeedback(t("feedback.passwordReset", { email }));
      await refreshUsers();
    } catch (err) {
      setResetError(formatApiError(err));
    } finally {
      setResetSubmitting(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setRevokeSubmitting(true);
    try {
      await revokeManagedUserSessions(revokeTarget.id);
      const email = revokeTarget.email;
      setRevokeTarget(null);
      setBannerError(null);
      setFeedback(t("feedback.sessionsRevoked", { email }));
    } catch (err) {
      setRevokeTarget(null);
      setBannerError(formatApiError(err));
    } finally {
      setRevokeSubmitting(false);
    }
  }

  async function handleConfirmResetMfa() {
    if (!resetMfaTarget) return;
    setResetMfaSubmitting(true);
    try {
      await resetManagedUserMfa(resetMfaTarget.id);
      const email = resetMfaTarget.email;
      setResetMfaTarget(null);
      setBannerError(null);
      setFeedback(t("feedback.mfaReset", { email }));
      await refreshUsers();
    } catch (err) {
      setResetMfaTarget(null);
      setBannerError(formatApiError(err));
    } finally {
      setResetMfaSubmitting(false);
    }
  }

  if (isAdmin === null) {
    return (
      <div
        aria-busy="true"
        className="space-y-4 rounded-lg border border-border bg-background p-6"
      >
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-64" />
        <div className="space-y-2.5 pt-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
          }
        />
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 px-4 py-4 text-sm text-muted-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("restricted")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                resetCreateForm();
                setCreateOpen(true);
              }}
            >
              <UserPlus className="size-4" aria-hidden />
              {t("actions.addMember")}
            </Button>
          </div>
        }
      />

      {feedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-foreground"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            {t("actions.dismiss")}
          </button>
        </div>
      ) : null}

      {bannerError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-xs underline"
          >
            {t("actions.dismiss")}
          </button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">{t("summary.total")}</p>
          <p className="mt-1 font-mono text-xl font-semibold text-foreground">
            {summary.total}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">{t("summary.active")}</p>
          <p className="mt-1 font-mono text-xl font-semibold text-foreground">
            {summary.active}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">
            {t("summary.disabled")}
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-foreground">
            {summary.disabled}
          </p>
        </div>
      </div>

      <DetailPanel
        title={t("list.title")}
        description={t("list.description")}
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label={t("filters.searchLabel")}
              placeholder={t("filters.searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="users-role-filter">
              {t("filters.roleLabel")}
            </label>
            <select
              id="users-role-filter"
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(e.target.value as "all" | ManagedUserRole)
              }
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="all">{t("filters.roleAll")}</option>
              <option value="admin">{t("roles.admin")}</option>
              <option value="editor">{t("roles.editor")}</option>
              <option value="viewer">{t("roles.viewer")}</option>
            </select>

            <label className="sr-only" htmlFor="users-status-filter">
              {t("filters.statusLabel")}
            </label>
            <select
              id="users-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ManagedUserStatusFilter)
              }
              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="all">{t("filters.statusAll")}</option>
              <option value="active">{t("status.active")}</option>
              <option value="disabled">{t("status.disabled")}</option>
            </select>
          </div>
        </div>

        {usersQuery.isPending ? (
          <div className="space-y-2.5" aria-busy="true">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : usersQuery.isError ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {formatApiError(usersQuery.error)}
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            title={t("empty.title")}
            description={t("empty.description")}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">
                    {t("table.member")}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t("table.role")}</th>
                  <th className="py-2 pr-4 font-medium">{t("table.status")}</th>
                  <th className="py-2 pr-4 font-medium">
                    {t("table.created")}
                  </th>
                  <th className="py-2 text-right font-medium">
                    {t("table.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((user) => {
                  const self = isSelf(user);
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
                          variant={user.isActive ? "outline" : "destructive"}
                        >
                          {user.isActive
                            ? t("status.active")
                            : t("status.disabled")}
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
                            onClick={() => openEditDialog(user)}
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
                            onClick={() => openResetDialog(user)}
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
                              onClick={() => setResetMfaTarget(user)}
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
                            onClick={() => setRevokeTarget(user)}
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
        )}
      </DetailPanel>

      <CreateUserDialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!createSubmitting) {
            setCreateOpen(open);
            if (!open) resetCreateForm();
          }
        }}
        email={createEmail}
        onEmailChange={setCreateEmail}
        displayName={createDisplayName}
        onDisplayNameChange={setCreateDisplayName}
        role={createRole}
        onRoleChange={setCreateRole}
        password={createPassword}
        onPasswordChange={setCreatePassword}
        confirmPassword={createConfirm}
        onConfirmPasswordChange={setCreateConfirm}
        error={createError}
        submitting={createSubmitting}
        onSubmit={handleCreateSubmit}
      />

      <EditUserDialog
        target={editTarget}
        isSelf={editTarget ? isSelf(editTarget) : false}
        onClose={() => {
          setEditTarget(null);
          setEditError(null);
        }}
        displayName={editDisplayName}
        onDisplayNameChange={setEditDisplayName}
        role={editRole}
        onRoleChange={setEditRole}
        isActive={editActive}
        onIsActiveChange={setEditActive}
        error={editError}
        submitting={editSubmitting}
        onSubmit={handleEditSubmit}
      />

      <ResetPasswordDialog
        target={resetTarget}
        onClose={() => {
          setResetTarget(null);
          setResetPassword("");
          setResetConfirm("");
          setResetError(null);
        }}
        password={resetPassword}
        onPasswordChange={setResetPassword}
        confirmPassword={resetConfirm}
        onConfirmPasswordChange={setResetConfirm}
        error={resetError}
        submitting={resetSubmitting}
        onSubmit={handleResetSubmit}
      />

      <ConfirmUserActionDialog
        target={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        title={t("revokeSessions.title")}
        description={
          revokeTarget
            ? t("revokeSessions.description", { email: revokeTarget.email })
            : ""
        }
        submitLabel={t("revokeSessions.submit")}
        submittingLabel={t("revokeSessions.submitting")}
        submitting={revokeSubmitting}
        onConfirm={() => void handleConfirmRevoke()}
      />

      <ConfirmUserActionDialog
        target={resetMfaTarget}
        onClose={() => setResetMfaTarget(null)}
        title={t("resetMfa.title")}
        description={
          resetMfaTarget
            ? t("resetMfa.description", { email: resetMfaTarget.email })
            : ""
        }
        submitLabel={t("resetMfa.submit")}
        submittingLabel={t("resetMfa.submitting")}
        submitting={resetMfaSubmitting}
        confirmTestId="confirm-reset-mfa-button"
        onConfirm={() => void handleConfirmResetMfa()}
      />
    </div>
  );
}
