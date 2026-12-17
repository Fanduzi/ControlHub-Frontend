"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  Check,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { OperatorAvatar } from "@/components/app-shell/operator-avatar";
import {
  seedOperatorSession,
  useOperatorSession,
} from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  AVATAR_CATALOG,
  VISUALSKILLS_ATTRIBUTION,
  VISUALSKILLS_URL,
  getAvatarLabel,
} from "@/lib/avatar-catalog";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  getOwnProfile,
  updateOwnProfile,
  type UserProfileResponse,
} from "@/services/profile";
import { changeOwnPassword } from "@/services/users";
import type { OperatorSessionIdentity } from "@/types/operator-session";

type ProfileTab = "avatar" | "password" | "account";

const MIN_PASSWORD_BYTES = 8;
const MAX_PASSWORD_BYTES = 128;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

async function clearSessionAndRedirectAfterPasswordChange(): Promise<void> {
  seedOperatorSession(null);
  try {
    await fetch("/api/operator-session", {
      method: "DELETE",
      cache: "no-store",
    });
  } catch {
    // Best-effort BFF cookie cleanup: server-side authorization_version has
    // already rotated, so redirecting to /login always forces fresh auth.
  }
  window.location.replace(
    new URL("/login?reason=password-changed", window.location.origin).href,
  );
}

export interface ProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  operator: OperatorSessionIdentity | null;
  isAdmin: boolean | null;
  onSignOut: () => Promise<void>;
  signingOut: boolean;
  signOutFailed: boolean;
}

export function ProfileModal({
  open,
  onOpenChange,
  operator,
  isAdmin,
  onSignOut,
  signingOut,
  signOutFailed,
}: ProfileModalProps) {
  const t = useTranslations("profile");
  const tErrors = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const { securityPolicy, updateLocalIdentity } = useOperatorSession();
  const tabIdPrefix = useId();

  const [activeTab, setActiveTab] = useState<ProfileTab>("avatar");
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [displayName, setDisplayName] = useState(operator?.displayName ?? "");
  const [selectedAvatarKey, setSelectedAvatarKey] = useState(
    operator?.avatarKey ?? "",
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAvatarKey, setSavingAvatarKey] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const operatorRef = useRef(operator);
  operatorRef.current = operator;
  const nameDirtyRef = useRef(false);
  const profileWriteGenRef = useRef(0);
  const operatorKey = operator
    ? `${operator.userId ?? ""}:${operator.email ?? ""}`
    : "";

  useEffect(() => {
    if (!open) return;
    const currentOperator = operatorRef.current;
    nameDirtyRef.current = false;
    setDisplayName(currentOperator?.displayName ?? "");
    setSelectedAvatarKey(currentOperator?.avatarKey ?? "");
    setProfileFeedback(null);
    setProfileError(null);
    setPasswordFeedback(null);
    setPasswordError(null);

    const readGen = profileWriteGenRef.current;
    const controller = new AbortController();
    void getOwnProfile({ signal: controller.signal })
      .then((fresh) => {
        if (
          controller.signal.aborted ||
          profileWriteGenRef.current !== readGen
        ) {
          return;
        }
        setProfile(fresh);
        if (!nameDirtyRef.current) {
          setDisplayName(fresh.displayName);
        }
        setSelectedAvatarKey(fresh.avatarKey);
        updateLocalIdentity({
          displayName: fresh.displayName,
          avatarKey: fresh.avatarKey,
        });
      })
      .catch(() => {
        // Fallback smoothly to session identity if /me/profile is unavailable.
      });
    return () => {
      controller.abort();
    };
  }, [open, operatorKey, updateLocalIdentity]);

  const effectiveDisplayName =
    displayName.trim() ||
    profile?.displayName ||
    operator?.displayName ||
    operator?.email ||
    "—";
  const effectiveEmail = profile?.email || operator?.email || "—";
  const effectiveRole = profile?.role || operator?.role || "—";
  const effectiveMfaEnabled =
    profile?.mfaEnabled ?? securityPolicy?.mfaEnrolled ?? false;
  const isZh = locale.toLowerCase().startsWith("zh");
  const currentAvatarLabel =
    getAvatarLabel(selectedAvatarKey, locale) ?? t("initialsFallbackLabel");
  const attributionText = isZh
    ? VISUALSKILLS_ATTRIBUTION.zh
    : VISUALSKILLS_ATTRIBUTION.en;

  async function handleSelectAvatar(nextKey: string) {
    if (savingAvatarKey !== null || savingProfile) return;
    profileWriteGenRef.current += 1;
    const prevKey = selectedAvatarKey;
    setSelectedAvatarKey(nextKey);
    setSavingAvatarKey(nextKey);
    setProfileFeedback(null);
    setProfileError(null);
    try {
      const updated = await updateOwnProfile({ avatarKey: nextKey });
      setProfile(updated);
      setSelectedAvatarKey(updated.avatarKey);
      updateLocalIdentity({ avatarKey: updated.avatarKey });
      setProfileFeedback(t("avatarSaved"));
    } catch (error) {
      setSelectedAvatarKey(prevKey);
      setProfileError(
        error instanceof ApiError
          ? controlledErrorCopy(tErrors, error)
          : t("saveFailed"),
      );
    } finally {
      setSavingAvatarKey(null);
    }
  }

  async function handleSaveDisplayName(event: FormEvent) {
    event.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed || savingProfile || savingAvatarKey !== null) return;
    profileWriteGenRef.current += 1;
    setSavingProfile(true);
    setProfileFeedback(null);
    setProfileError(null);
    try {
      const updated = await updateOwnProfile({
        displayName: trimmed,
      });
      nameDirtyRef.current = false;
      setProfile(updated);
      setDisplayName(updated.displayName);
      updateLocalIdentity({ displayName: updated.displayName });
      setProfileFeedback(t("profileSaved"));
    } catch (error) {
      setProfileError(
        error instanceof ApiError
          ? controlledErrorCopy(tErrors, error)
          : t("saveFailed"),
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordFeedback(null);
    setPasswordError(null);
    if (currentPassword.trim().length === 0 || !newPassword) {
      setPasswordError(t("passwordFieldsRequired"));
      return;
    }
    const newBytes = utf8ByteLength(newPassword);
    if (newBytes < MIN_PASSWORD_BYTES || newBytes > MAX_PASSWORD_BYTES) {
      setPasswordError(t("passwordLengthBytes"));
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError(t("passwordMustDiffer"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("passwordMismatch"));
      return;
    }
    setSavingPassword(true);
    try {
      const res = await changeOwnPassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (res.sessionsRevoked !== false) {
        await clearSessionAndRedirectAfterPasswordChange();
        return;
      }
      setPasswordFeedback(t("passwordChanged"));
      setSavingPassword(false);
    } catch (error) {
      setPasswordError(
        error instanceof ApiError
          ? controlledErrorCopy(tErrors, error)
          : t("passwordChangeFailed"),
      );
      setSavingPassword(false);
    }
  }

  function navigateTo(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  const tabs: Array<{ id: ProfileTab; label: string }> = [
    { id: "avatar", label: t("tabs.avatar") },
    { id: "password", label: t("tabs.password") },
    { id: "account", label: t("tabs.account") },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="operator-profile-modal"
        className="flex max-h-[86vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        <DialogHeader className="border-b border-border bg-muted/30 px-5 pt-5 pb-4 pr-11">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <OperatorAvatar
                avatarKey={selectedAvatarKey}
                displayName={effectiveDisplayName}
                email={effectiveEmail}
                size="xl"
                className="ring-2 ring-primary/25"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="truncate text-base font-semibold">
                    {effectiveDisplayName}
                  </DialogTitle>
                  <Badge variant="secondary" className="text-[11px]">
                    {effectiveRole}
                  </Badge>
                </div>
                <DialogDescription className="truncate text-xs">
                  {effectiveEmail}
                </DialogDescription>
                <p
                  data-testid="profile-current-avatar-label"
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                >
                  <Sparkles className="size-3 text-primary" aria-hidden="true" />
                  {t("currentAvatar", { label: currentAvatarLabel })}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={signingOut}
              data-testid="profile-modal-signout-button"
              onClick={() => void onSignOut()}
              className="shrink-0 gap-1.5 text-xs hover:border-destructive/40 hover:text-destructive"
            >
              {signingOut ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="size-3.5" aria-hidden="true" />
              )}
              {signingOut ? t("signingOut") : t("switchOrSignOut")}
            </Button>
          </div>
          {signOutFailed ? (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {t("signOutFailed")}
            </p>
          ) : null}
        </DialogHeader>

        <div
          role="tablist"
          aria-label={t("tabsAriaLabel")}
          className="flex shrink-0 items-center gap-1 border-b border-border bg-background px-5 pt-2"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${tabIdPrefix}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={
                  selected ? `${tabIdPrefix}-panel-${tab.id}` : undefined
                }
                data-testid={`profile-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative px-3 py-2 text-xs font-medium transition-colors",
                  selected
                    ? "text-primary after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {activeTab === "avatar" ? (
            <div
              role="tabpanel"
              id={`${tabIdPrefix}-panel-avatar`}
              aria-labelledby={`${tabIdPrefix}-tab-avatar`}
              className="space-y-4"
            >
              <form
                onSubmit={(e) => void handleSaveDisplayName(e)}
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <div className="flex-1 space-y-1.5">
                  <label
                    htmlFor={`${tabIdPrefix}-display-name`}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("displayNameLabel")}
                  </label>
                  <Input
                    id={`${tabIdPrefix}-display-name`}
                    data-testid="profile-display-name-input"
                    value={displayName}
                    maxLength={120}
                    onChange={(e) => {
                      nameDirtyRef.current = true;
                      setDisplayName(e.target.value);
                    }}
                    placeholder={t("displayNamePlaceholder")}
                    className="h-9 text-sm"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingProfile || savingAvatarKey !== null || !displayName.trim()}
                  data-testid="profile-save-name-button"
                  className="h-9 gap-1.5"
                >
                  {savingProfile ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  {t("saveProfile")}
                </Button>
              </form>

              {profileFeedback ? (
                <p
                  role="status"
                  data-testid="profile-feedback"
                  className="rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-3 py-1.5 text-xs text-foreground"
                >
                  {profileFeedback}
                </p>
              ) : null}
              {profileError ? (
                <p
                  role="alert"
                  data-testid="profile-error"
                  className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-3 py-1.5 text-xs text-destructive"
                >
                  {profileError}
                </p>
              ) : null}

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      {t("avatarGridHeading")}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("avatarGridDescription")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={savingAvatarKey !== null || selectedAvatarKey === ""}
                    data-testid="profile-avatar-clear"
                    onClick={() => void handleSelectAvatar("")}
                    className="text-xs text-muted-foreground"
                  >
                    {t("useInitials")}
                  </Button>
                </div>

                <div
                  data-testid="profile-avatar-grid"
                  className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8"
                >
                  {AVATAR_CATALOG.map((item) => {
                    const selected = selectedAvatarKey === item.key;
                    const busy = savingAvatarKey === item.key;
                    const label = isZh ? item.labelZh : item.labelEn;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={savingAvatarKey !== null}
                        aria-label={label}
                        aria-pressed={selected}
                        title={label}
                        data-testid={`profile-avatar-option-${item.key}`}
                        onClick={() => void handleSelectAvatar(item.key)}
                        className={cn(
                          "group relative flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-all hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          selected
                            ? "border-primary bg-primary/10 ring-2 ring-primary/60"
                            : "border-border bg-card",
                        )}
                      >
                        <span className="relative flex size-11 items-center justify-center overflow-hidden rounded-full bg-muted/40">
                          <img
                            src={item.src}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover transition-transform group-hover:scale-105"
                          />
                          {busy ? (
                            <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                              <Loader2 className="size-4 animate-spin text-primary" />
                            </span>
                          ) : null}
                        </span>
                        <span className="w-full truncate text-center text-[10px] text-muted-foreground group-hover:text-foreground">
                          {label}
                        </span>
                        {selected ? (
                          <span
                            aria-hidden="true"
                            className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
                          >
                            <Check className="size-2.5" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                  <a
                    href={VISUALSKILLS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="profile-visualskills-credit"
                    className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                  >
                    <span>{attributionText}</span>
                    <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === "password" ? (
            <div
              role="tabpanel"
              id={`${tabIdPrefix}-panel-password`}
              aria-labelledby={`${tabIdPrefix}-tab-password`}
              className="space-y-4"
            >
              <p className="text-xs text-muted-foreground">
                {t("passwordDescription")}
              </p>
              <form
                onSubmit={(e) => void handleChangePassword(e)}
                className="max-w-md space-y-3"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${tabIdPrefix}-current-pw`}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("currentPasswordLabel")}
                  </label>
                  <Input
                    id={`${tabIdPrefix}-current-pw`}
                    data-testid="profile-current-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${tabIdPrefix}-new-pw`}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("newPasswordLabel")}
                  </label>
                  <Input
                    id={`${tabIdPrefix}-new-pw`}
                    data-testid="profile-new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${tabIdPrefix}-confirm-pw`}
                    className="block text-xs font-medium text-foreground"
                  >
                    {t("confirmPasswordLabel")}
                  </label>
                  <Input
                    id={`${tabIdPrefix}-confirm-pw`}
                    data-testid="profile-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>

                {passwordFeedback ? (
                  <p
                    role="status"
                    data-testid="profile-password-feedback"
                    className="rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-3 py-1.5 text-xs text-foreground"
                  >
                    {passwordFeedback}
                  </p>
                ) : null}
                {passwordError ? (
                  <p
                    role="alert"
                    data-testid="profile-password-error"
                    className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-subtle)] px-3 py-1.5 text-xs text-destructive"
                  >
                    {passwordError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  size="sm"
                  disabled={savingPassword}
                  data-testid="profile-password-submit"
                  className="gap-1.5"
                >
                  {savingPassword ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <KeyRound className="size-3.5" aria-hidden="true" />
                  )}
                  {t("updatePasswordButton")}
                </Button>
              </form>
            </div>
          ) : null}

          {activeTab === "account" ? (
            <div
              role="tabpanel"
              id={`${tabIdPrefix}-panel-account`}
              aria-labelledby={`${tabIdPrefix}-tab-account`}
              className="space-y-4"
            >
              <div className="grid gap-3 rounded-lg border border-border bg-muted/25 p-4 text-xs sm:grid-cols-3">
                <div className="space-y-0.5">
                  <p className="text-muted-foreground">{t("accountEmail")}</p>
                  <p className="truncate font-medium text-foreground">
                    {effectiveEmail}
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-muted-foreground">{t("accountRole")}</p>
                  <p className="font-medium text-foreground">{effectiveRole}</p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-muted-foreground">{t("accountMfa")}</p>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[11px]",
                      effectiveMfaEnabled
                        ? "border-[var(--status-success-border)] bg-[var(--status-success-subtle)]"
                        : "border-border",
                    )}
                  >
                    {effectiveMfaEnabled ? t("mfaEnabled") : t("mfaNotEnabled")}
                  </Badge>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="profile-link-security"
                  onClick={() => navigateTo("/settings/security")}
                  className="flex items-start gap-3 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/30"
                >
                  <ShieldCheck
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-foreground">
                      {t("securitySettingsTitle")}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("securitySettingsDesc")}
                    </p>
                  </div>
                </button>

                {isAdmin === true ? (
                  <button
                    type="button"
                    data-testid="profile-link-users"
                    onClick={() => navigateTo("/settings/users")}
                    className="flex items-start gap-3 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/30"
                  >
                    <Users
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-foreground">
                        {t("userManagementTitle")}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {t("userManagementDesc")}
                      </p>
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="profile-link-settings"
                    onClick={() => navigateTo("/settings")}
                    className="flex items-start gap-3 rounded-lg border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/30"
                  >
                    <UserCog
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-foreground">
                        {t("workspaceSettingsTitle")}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {t("workspaceSettingsDesc")}
                      </p>
                    </div>
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
