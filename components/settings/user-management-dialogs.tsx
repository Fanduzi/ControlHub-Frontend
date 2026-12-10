"use client";

import { type FormEvent } from "react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import type {
  ManagedUser,
  ManagedUserRole,
  UserAccessMode,
} from "@/types/user-admin";

export interface CreateUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
  onEmailChange: (value: string) => void;
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  role: ManagedUserRole;
  onRoleChange: (value: ManagedUserRole) => void;
  accessMode: UserAccessMode;
  onAccessModeChange: (value: UserAccessMode) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function CreateUserDialog({
  open,
  onOpenChange,
  email,
  onEmailChange,
  displayName,
  onDisplayNameChange,
  role,
  onRoleChange,
  accessMode,
  onAccessModeChange,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  error,
  submitting,
  onSubmit,
}: CreateUserDialogProps) {
  const t = useTranslations("userManagement");
  const isAdminRole = role === "admin";
  const effectiveAccessMode: UserAccessMode = isAdminRole
    ? "global"
    : accessMode;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-email"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.email")}
            </label>
            <Input
              id="create-user-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-name"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.displayName")}
            </label>
            <Input
              id="create-user-name"
              type="text"
              value={displayName}
              onChange={(e) => onDisplayNameChange(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-role"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.role")}
            </label>
            <select
              id="create-user-role"
              value={role}
              onChange={(e) => {
                const nextRole = e.target.value as ManagedUserRole;
                onRoleChange(nextRole);
                if (nextRole === "admin") {
                  onAccessModeChange("global");
                }
              }}
              disabled={submitting}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="editor">{t("roles.editor")}</option>
              <option value="viewer">{t("roles.viewer")}</option>
              <option value="admin">{t("roles.admin")}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-access-mode"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.accessMode")}
            </label>
            <select
              id="create-user-access-mode"
              data-testid="create-user-access-mode"
              value={effectiveAccessMode}
              onChange={(e) =>
                onAccessModeChange(e.target.value as UserAccessMode)
              }
              disabled={submitting || isAdminRole}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
            >
              <option value="global">{t("accessMode.global")}</option>
              <option value="scoped">{t("accessMode.scoped")}</option>
            </select>
            {isAdminRole ? (
              <p className="text-xs text-muted-foreground">
                {t("accessMode.adminLockedHint")}
              </p>
            ) : effectiveAccessMode === "scoped" ? (
              <p
                data-testid="create-user-scoped-hint"
                className="text-xs text-amber-700 dark:text-amber-300"
              >
                {t("accessMode.scopedFailClosedHint")}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("accessMode.globalHint")}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-password"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.initialPassword")}
            </label>
            <Input
              id="create-user-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="create-user-confirm"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.confirmPassword")}
            </label>
            <Input
              id="create-user-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => onConfirmPasswordChange(e.target.value)}
              disabled={submitting}
            />
          </div>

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
              {t("actions.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              <StablePendingLabel
                pending={submitting}
                idle={t("create.submit")}
                pendingLabel={t("create.submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface EditUserDialogProps {
  target: ManagedUser | null;
  isSelf: boolean;
  onClose: () => void;
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  role: ManagedUserRole;
  onRoleChange: (value: ManagedUserRole) => void;
  accessMode: UserAccessMode;
  onAccessModeChange: (value: UserAccessMode) => void;
  isActive: boolean;
  onIsActiveChange: (value: boolean) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function EditUserDialog({
  target,
  isSelf,
  onClose,
  displayName,
  onDisplayNameChange,
  role,
  onRoleChange,
  accessMode,
  onAccessModeChange,
  isActive,
  onIsActiveChange,
  error,
  submitting,
  onSubmit,
}: EditUserDialogProps) {
  const t = useTranslations("userManagement");
  const isAdminRole = role === "admin";
  const effectiveAccessMode: UserAccessMode = isAdminRole
    ? "global"
    : accessMode;

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
          <DialogDescription>{target ? target.email : ""}</DialogDescription>
        </DialogHeader>
        {target ? (
          <form className="space-y-4" onSubmit={onSubmit} noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="edit-user-name"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.displayName")}
              </label>
              <Input
                id="edit-user-name"
                type="text"
                value={displayName}
                onChange={(e) => onDisplayNameChange(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-user-role"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.role")}
              </label>
              <select
                id="edit-user-role"
                value={role}
                onChange={(e) => {
                  const nextRole = e.target.value as ManagedUserRole;
                  onRoleChange(nextRole);
                  if (nextRole === "admin") {
                    onAccessModeChange("global");
                  }
                }}
                disabled={submitting || isSelf}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                <option value="editor">{t("roles.editor")}</option>
                <option value="viewer">{t("roles.viewer")}</option>
                <option value="admin">{t("roles.admin")}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-user-access-mode"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.accessMode")}
              </label>
              <select
                id="edit-user-access-mode"
                data-testid="edit-user-access-mode"
                value={effectiveAccessMode}
                onChange={(e) =>
                  onAccessModeChange(e.target.value as UserAccessMode)
                }
                disabled={submitting || isSelf || isAdminRole}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                <option value="global">{t("accessMode.global")}</option>
                <option value="scoped">{t("accessMode.scoped")}</option>
              </select>
              {isAdminRole ? (
                <p className="text-xs text-muted-foreground">
                  {t("accessMode.adminLockedHint")}
                </p>
              ) : effectiveAccessMode === "scoped" ? (
                <p
                  data-testid="edit-user-scoped-hint"
                  className="text-xs text-amber-700 dark:text-amber-300"
                >
                  {t("accessMode.scopedFailClosedHint")}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("accessMode.globalHint")}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-user-status"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.status")}
              </label>
              <select
                id="edit-user-status"
                value={isActive ? "active" : "disabled"}
                onChange={(e) => onIsActiveChange(e.target.value === "active")}
                disabled={submitting || isSelf}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                <option value="active">{t("status.active")}</option>
                <option value="disabled">{t("status.disabled")}</option>
              </select>
            </div>

            {isSelf ? (
              <p className="text-xs text-muted-foreground">
                {t("selfSafeguard.roleAndStatusLocked")}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("edit.sessionInvalidationHint")}
              </p>
            )}

            {error ? (
              <p role="alert" className="text-sm text-destructive">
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
                {t("actions.cancel")}
              </Button>
              <Button type="submit" disabled={submitting}>
                <StablePendingLabel
                  pending={submitting}
                  idle={t("edit.submit")}
                  pendingLabel={t("edit.submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export interface ResetPasswordDialogProps {
  target: ManagedUser | null;
  onClose: () => void;
  password: string;
  onPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function ResetPasswordDialog({
  target,
  onClose,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  error,
  submitting,
  onSubmit,
}: ResetPasswordDialogProps) {
  const t = useTranslations("userManagement");

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("resetPassword.title")}</DialogTitle>
          <DialogDescription>
            {target
              ? t("resetPassword.description", { email: target.email })
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="reset-user-password"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.newPassword")}
            </label>
            <Input
              id="reset-user-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="reset-user-confirm"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.confirmPassword")}
            </label>
            <Input
              id="reset-user-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => onConfirmPasswordChange(e.target.value)}
              disabled={submitting}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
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
              {t("actions.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              <StablePendingLabel
                pending={submitting}
                idle={t("resetPassword.submit")}
                pendingLabel={t("resetPassword.submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface ConfirmUserActionDialogProps {
  target: ManagedUser | null;
  onClose: () => void;
  title: string;
  description: string;
  submitLabel: string;
  submittingLabel: string;
  submitting: boolean;
  confirmTestId?: string;
  onConfirm: () => void;
}

export function ConfirmUserActionDialog({
  target,
  onClose,
  title,
  description,
  submitLabel,
  submittingLabel,
  submitting,
  confirmTestId,
  onConfirm,
}: ConfirmUserActionDialogProps) {
  const t = useTranslations("userManagement");

  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>
            {t("actions.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={submitting}
            data-testid={confirmTestId}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            <StablePendingLabel
              pending={submitting}
              idle={submitLabel}
              pendingLabel={submittingLabel}
            />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
