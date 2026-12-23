"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  Bell,
  Bot,
  ChevronsUpDown,
  Command,
  Loader2,
  Menu,
  Plus,
  Settings,
  UserCircle2,
} from "lucide-react";
import { useRouter, useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";

import { OperatorAvatar } from "@/components/app-shell/operator-avatar";
import { PresencePill } from "@/components/app-shell/presence-pill";
import {
  byoaStatusDotClass,
  useByoaCopilotStatus,
} from "@/components/byoa/byoa-copilot-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AccentSwitcher } from "@/components/settings/accent-switcher";
import { LanguageSwitcher } from "@/components/settings/language-switcher";
import { ThemeToggle } from "@/components/settings/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { useEnvironment } from "@/components/providers/environment-provider";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useOptionalPendingApprovals } from "@/components/providers/pending-approvals-provider";
import { getConsoleNavigationItem } from "@/lib/navigation";
import { useAdminRole } from "@/lib/auth-role";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import Link from "@/lib/link";
import type { OperatorSessionIdentity } from "@/types/operator-session";

const CreateResourceSheetLazy = lazy(() =>
  import("@/components/resources/create-resource-sheet").then((mod) => ({
    default: mod.CreateResourceSheet,
  })),
);

const CommandPaletteLazy = lazy(() =>
  import("@/components/app-shell/command-palette").then((mod) => ({
    default: mod.CommandPalette,
  })),
);

const ProfileModalLazy = lazy(() =>
  import("@/components/app-shell/profile-modal").then((mod) => ({
    default: mod.ProfileModal,
  })),
);

type TopbarProps = {
  pathname: string;
  onMobileMenuOpen?: () => void;
};

export function Topbar({ pathname, onMobileMenuOpen }: TopbarProps) {
  const t = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showCreate, setShowCreate] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const operatorSession = useOperatorSession();
  const [fetchedOperator, setFetchedOperator] =
    useState<OperatorSessionIdentity | null>(null);
  const operator = operatorSession.provided
    ? operatorSession.identity
    : fetchedOperator;
  const isAdmin = useAdminRole();
  const pendingApprovals = useOptionalPendingApprovals();
  const byoa = useByoaCopilotStatus();
  const byoaStreaming =
    byoa.turnStatus === "starting" || byoa.turnStatus === "streaming";
  const byoaStatus = byoa.hasPendingApprovals
    ? "approval"
    : byoaStreaming
      ? "streaming"
      : byoa.connectionStatus === "connected"
        ? "connected"
        : "idle";
  const byoaDotClass = byoaStatusDotClass(byoaStatus);

  useEffect(() => {
    if (operatorSession.provided) return;
    let active = true;
    void fetch("/api/operator-session", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        const body = (await response.json()) as {
          email?: unknown;
          displayName?: unknown;
          avatarKey?: unknown;
          role?: unknown;
        };
        if (typeof body.role !== "string" || body.role.length === 0) {
          return null;
        }
        const email = typeof body.email === "string" ? body.email : undefined;
        const displayName =
          typeof body.displayName === "string" ? body.displayName : undefined;
        const avatarKey =
          typeof body.avatarKey === "string" ? body.avatarKey : undefined;
        return email || displayName
          ? { email, displayName, avatarKey, role: body.role }
          : null;
      })
      .then((identity) => {
        if (active) setFetchedOperator(identity);
      })
      .catch(() => {
        if (active) setFetchedOperator(null);
      });

    return () => {
      active = false;
    };
  }, [operatorSession.provided, pathname]);

  useEffect(() => {
    function handleOpenCreate() {
      if (isAdmin === true) {
        setShowCreate(true);
      }
    }
    window.addEventListener("open-create-resource", handleOpenCreate);
    return () =>
      window.removeEventListener("open-create-resource", handleOpenCreate);
  }, [isAdmin]);

  useEffect(() => {
    if (paletteOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (document.querySelector('[data-byoa-modal-open="true"]')) return;
        setPaletteOpen(true);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [paletteOpen]);

  const handleSignOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailed(false);
    let bridgeTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        byoa.disconnect(),
        new Promise((resolve) => {
          bridgeTimeout = setTimeout(resolve, 1500);
        }),
      ]);
    } catch {
      // An unreachable local bridge must still allow console sign-out.
    } finally {
      clearTimeout(bridgeTimeout);
    }
    let cleared = false;
    try {
      const response = await fetch("/api/operator-session", {
        method: "DELETE",
        cache: "no-store",
      });
      cleared = response.ok;
    } catch {
      cleared = false;
    }
    if (!cleared) {
      // Fail-closed logout: the HttpOnly Operator Session cookie is still valid.
      // Never present a logged-out console while the session survives.
      setSigningOut(false);
      setSignOutFailed(true);
      return;
    }
    window.location.replace(new URL("/login", window.location.origin).href);
  }, [byoa, signingOut]);

  const section = getConsoleNavigationItem(pathname);
  const sectionId = section?.id;
  const sectionTitle = sectionId
    ? t(`navigation.${sectionId}.title`)
    : t("common.brand");
  const operatorName = operator?.displayName || operator?.email || "—";
  const operatorRole = operator?.role || "—";
  const totalNotifications = pendingApprovals?.totalActionable ?? 0;
  const supportsEnvironment =
    section?.supportsEnvironment ||
    pathname === "/settings/query-disclosure-policies";
  const { environments, currentEnvironmentId, setEnvironmentId } =
    useEnvironment();
  const urlEnvironmentSlug = searchParams.get("environment");
  const urlEnvironmentId = parsePositiveDecimalInteger(
    searchParams.get("environmentId") ?? undefined,
  );
  const selectedEnvironmentFromUrl = environments.find(
    (environment) => environment.slug === urlEnvironmentSlug,
  )?.id;
  const hasExplicitAllEnvironment =
    supportsEnvironment && urlEnvironmentSlug === "all";
  const hasUnknownEnvironmentSlug = Boolean(
    supportsEnvironment &&
      urlEnvironmentSlug &&
      !hasExplicitAllEnvironment &&
      !selectedEnvironmentFromUrl &&
      !urlEnvironmentId,
  );
  const hasExplicitEnvironmentSelection = Boolean(
    hasExplicitAllEnvironment ||
      selectedEnvironmentFromUrl !== undefined ||
      urlEnvironmentId !== undefined,
  );
  const selectedEnvironmentId = supportsEnvironment
    ? hasExplicitAllEnvironment
      ? null
      : (selectedEnvironmentFromUrl ??
        urlEnvironmentId ??
        (hasUnknownEnvironmentSlug ? null : currentEnvironmentId))
    : currentEnvironmentId;

  useEffect(() => {
    if (
      supportsEnvironment &&
      hasExplicitEnvironmentSelection &&
      !hasUnknownEnvironmentSlug &&
      selectedEnvironmentId !== currentEnvironmentId
    ) {
      setEnvironmentId(selectedEnvironmentId);
    }
  }, [
    currentEnvironmentId,
    hasExplicitEnvironmentSelection,
    hasUnknownEnvironmentSlug,
    selectedEnvironmentId,
    setEnvironmentId,
    supportsEnvironment,
  ]);

  function handleEnvironmentChange(value: string | null) {
    const nextEnvironmentId =
      value === "all" || !value
        ? null
        : (parsePositiveDecimalInteger(value) ?? null);
    const params = new URLSearchParams(searchParams.toString());
    const nextEnvironment = environments.find(
      (environment) => environment.id === nextEnvironmentId,
    );

    setEnvironmentId(nextEnvironmentId);

    params.delete("environmentId");

    if (!supportsEnvironment) {
      params.delete("environment");
      params.set("page", "1");
      const query = params.toString();

      router.replace(query ? `${pathname}?${query}` : pathname);
      return;
    }

    if (nextEnvironment?.slug) {
      params.set("environment", nextEnvironment.slug);
    } else if (nextEnvironmentId === null) {
      params.set("environment", "all");
    } else {
      params.delete("environment");
    }

    if (pathname === "/topology") {
      params.delete("page");
      params.delete("rootId");
    } else {
      params.set("page", "1");
      if (pathname === "/query") {
        // targetId/database pin a target belonging to the previous
        // environment scope; they can never resolve under the new one.
        params.delete("targetId");
        params.delete("database");
      }
    }
    router.replace(`${pathname}?${params.toString()}`);
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 min-w-0 max-w-full items-center gap-2 overflow-x-clip border-b border-border bg-background px-3 sm:h-16 sm:px-4 xl:px-5">
      {/* Mobile hamburger */}
      {onMobileMenuOpen && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 lg:hidden"
          aria-label={t("shell.openMobileMenu")}
          onClick={onMobileMenuOpen}
        >
          <Menu className="size-5" />
        </Button>
      )}

      <div className="min-w-0 flex-1">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {sectionTitle}
        </p>
        <p className="mt-0.5 hidden max-w-2xl truncate text-sm text-foreground lg:block">
          {t("shell.subtitle")}
        </p>
      </div>

      {/* Desktop utilities */}
      <div className="hidden items-center gap-2 lg:flex">
        <Select
          value={
            selectedEnvironmentId === null
              ? "all"
              : String(selectedEnvironmentId)
          }
          onValueChange={handleEnvironmentChange}
        >
          <SelectTrigger
            aria-label={t("shell.environmentPlaceholder")}
            className="h-8 min-w-28 gap-1.5 border-border text-xs"
          >
            <span className="text-[11px] font-normal text-muted-foreground">
              {t("shell.environmentPrefix")}:
            </span>
            <span>
              {hasUnknownEnvironmentSlug
                ? t("common.unknown")
                : selectedEnvironmentId !== null
                  ? (environments.find((e) => e.id === selectedEnvironmentId)
                      ?.name ?? String(selectedEnvironmentId))
                  : t("environments.all")}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("environments.all")}</SelectItem>
            {environments.map((env) => (
              <SelectItem key={env.id} value={String(env.id)}>
                {env.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <LanguageSwitcher />
        <ThemeToggle />
        <AccentSwitcher />

        {isAdmin === true && (
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => setShowCreate(true)}
          >
            <Plus className="size-4" />
            {t("shell.quickAction")}
          </Button>
        )}

        <PresencePill
          operator={operator}
          autoHeartbeat={operatorSession.liveSession}
        />
      </div>

      {/* Notifications bell — accessible on all viewports including < lg */}
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size="icon-sm"
              className="relative shrink-0"
              aria-label={t("shell.notifications")}
              data-testid="topbar-notifications-trigger"
            />
          }
        >
          <Bell className="size-4" />
          {totalNotifications > 0 ? (
            <span
              data-testid="topbar-notifications-badge"
              className="absolute -top-1 -right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[10px] font-semibold leading-4 text-white"
            >
              {totalNotifications > 99 ? "99+" : totalNotifications}
            </span>
          ) : null}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={8}
          className="w-80"
        >
          <PopoverHeader>
            <PopoverTitle>
              {pendingApprovals?.isAdmin
                ? t("shell.notificationsAdminTitle")
                : t("shell.notifications")}
            </PopoverTitle>
          </PopoverHeader>
          {totalNotifications > 0 && pendingApprovals ? (
            <div
              className="mt-2 divide-y divide-border"
              data-testid="topbar-notifications-list"
            >
              {pendingApprovals.pendingChanges > 0 ? (
                <Link
                  href="/changes?status=pending_approval"
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="text-foreground">
                    {pendingApprovals.isAdmin
                      ? t("shell.notificationPendingChanges")
                      : t("shell.notificationMyPendingChanges")}
                  </span>
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    {pendingApprovals.pendingChanges}
                  </span>
                </Link>
              ) : null}
              {pendingApprovals.pendingDataExports > 0 ? (
                <Link
                  href="/query/exports?status=pending_approval"
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="text-foreground">
                    {pendingApprovals.isAdmin
                      ? t("shell.notificationPendingExports")
                      : t("shell.notificationMyPendingExports")}
                  </span>
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    {pendingApprovals.pendingDataExports}
                  </span>
                </Link>
              ) : null}
              {!pendingApprovals.isAdmin &&
              pendingApprovals.readyDataExports > 0 ? (
                <Link
                  href="/query/exports?status=ready"
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="text-foreground">
                    {t("shell.notificationMyReadyExports")}
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {pendingApprovals.readyDataExports}
                  </span>
                </Link>
              ) : null}
              {pendingApprovals.pendingQueryAccess > 0 ? (
                <Link
                  href="/settings/query-approvals?status=pending"
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="text-foreground">
                    {pendingApprovals.isAdmin
                      ? t("shell.notificationPendingQueryAccess")
                      : t("shell.notificationMyPendingQueryAccess")}
                  </span>
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    {pendingApprovals.pendingQueryAccess}
                  </span>
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("shell.noNotifications")}
            </p>
          )}
        </PopoverContent>
      </Popover>

      {/* BYOA Copilot toggle */}
      <Button
        type="button"
        variant={byoa.open ? "secondary" : "outline"}
        size="sm"
        id="topbar-byoa-toggle"
        aria-label={`${t("byoa.topbarAriaLabel")} — ${
          byoa.connectionStatus === "pairing"
            ? t("byoa.status.pairing")
            : t(`byoa.topbarStatus.${byoaStatus}`)
        }`}
        aria-expanded={byoa.open}
        data-testid="topbar-byoa-toggle"
        data-byoa-status={byoaStatus}
        onClick={byoa.toggleOpen}
        className="h-8 shrink-0 gap-1.5 px-2 text-xs"
      >
        <span
          className={cn("size-1.5 rounded-full", byoaDotClass)}
          aria-hidden="true"
        />
        <Bot className="size-3.5 text-primary" aria-hidden="true" />
        <span className="hidden sm:inline">{t("byoa.topbarToggle")}</span>
      </Button>

      {/* Operator profile trigger + quick account menu */}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="topbar-profile-button"
          aria-label={t("shell.openProfileModal")}
          onClick={() => setProfileOpen(true)}
          className="h-9 gap-1.5 px-2 sm:gap-2 sm:px-2.5"
        >
          <OperatorAvatar
            avatarKey={operator?.avatarKey}
            displayName={operator?.displayName}
            email={operator?.email}
            size="sm"
          />
          <div className="hidden text-left sm:block">
            <p className="max-w-28 truncate text-xs font-medium text-foreground">
              {operatorName}
            </p>
            <p className="text-[11px] leading-tight text-muted-foreground">
              {operatorRole &&
              typeof t.has === "function" &&
              t.has(`shell.roles.${operatorRole}`)
                ? t(`shell.roles.${operatorRole}`)
                : operatorRole}
            </p>
          </div>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="icon-sm"
                data-testid="topbar-account-menu-trigger"
                aria-label={t("shell.accountMenu")}
                className="h-9 w-8"
              />
            }
          >
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t("shell.workspace")}</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setProfileOpen(true)}>
                <UserCircle2 className="size-4" />
                {t("shell.profileAndAvatar")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPaletteOpen(true)}>
                <Command className="size-4" />
                {t("shell.openCommandPalette")}
              </DropdownMenuItem>
              {isAdmin === true && (
                <DropdownMenuItem
                  className="lg:hidden"
                  onClick={() => setShowCreate(true)}
                >
                  <Plus className="size-4" />
                  {t("shell.quickAction")}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {/* Mobile-only settings */}
            <div className="px-2 py-1.5 lg:hidden">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                {t("shell.mobileSettings")}
              </p>
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="text-sm">{t("shell.environmentPrefix")}</span>
                <Select
                  value={
                    selectedEnvironmentId === null
                      ? "all"
                      : String(selectedEnvironmentId)
                  }
                  onValueChange={handleEnvironmentChange}
                >
                  <SelectTrigger
                    aria-label={t("shell.environmentPlaceholder")}
                    className="h-7 w-32 border-border text-xs"
                  >
                    <span>
                      {hasUnknownEnvironmentSlug
                        ? t("common.unknown")
                        : selectedEnvironmentId !== null
                          ? (environments.find(
                              (e) => e.id === selectedEnvironmentId,
                            )?.name ?? String(selectedEnvironmentId))
                          : t("environments.all")}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("environments.all")}</SelectItem>
                    {environments.map((env) => (
                      <SelectItem key={env.id} value={String(env.id)}>
                        {env.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-sm">{t("controls.theme.label")}</span>
                <ThemeToggle />
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-sm">{t("controls.language.label")}</span>
                <LanguageSwitcher />
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-sm">{t("controls.accent.label")}</span>
                <AccentSwitcher />
              </div>
            </div>
            <DropdownMenuSeparator className="lg:hidden" />
            <DropdownMenuItem onClick={() => router.push("/settings")}>
              <Settings className="size-4" />
              {t("navigation.settings.title")}
            </DropdownMenuItem>
            <DropdownMenuItem
              closeOnClick={false}
              disabled={signingOut}
              onClick={() => void handleSignOut()}
            >
              {signingOut ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  {t("shell.signingOut")}
                </>
              ) : (
                t("shell.signOut")
              )}
            </DropdownMenuItem>
            {signOutFailed ? (
              <p
                role="alert"
                className="ch-arrival px-2 py-1.5 text-xs text-destructive"
              >
                {t("shell.signOutFailed")}
              </p>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isAdmin === true && showCreate && (
        <Suspense fallback={null}>
          <CreateResourceSheetLazy
            open={showCreate}
            onOpenChange={setShowCreate}
          />
        </Suspense>
      )}

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteLazy
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
          />
        </Suspense>
      )}

      {profileOpen && (
        <Suspense fallback={null}>
          <ProfileModalLazy
            open={profileOpen}
            onOpenChange={setProfileOpen}
            operator={operator}
            isAdmin={isAdmin}
            onSignOut={handleSignOut}
            signingOut={signingOut}
            signOutFailed={signOutFailed}
          />
        </Suspense>
      )}
    </header>
  );
}
