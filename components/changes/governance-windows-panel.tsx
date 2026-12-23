"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldBan, StopCircle } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  cancelGovernanceWindow,
  createGovernanceWindow,
  listGovernanceWindows,
} from "@/services/changes";
import type {
  GovernanceWindow,
  GovernanceWindowKind,
} from "@/types/change";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";
import {
  getBrowserTimeZoneLabel,
  getGovernanceWindowState,
  GovernanceWindowKindBadge,
  isoToLocalDateTimeInput,
  localDateTimeInputToIso,
} from "./change-badges";

const DURATION_PRESETS_HOURS = [2, 8, 24, 72] as const;

export type GovernanceWindowsPanelProps = {
  canMutate: boolean;
  environments: Environment[];
  teams: TeamSummary[];
  resources: Resource[];
  onMutated?: () => void;
};

export function GovernanceWindowsPanel({
  canMutate,
  environments,
  teams,
  resources,
  onMutated,
}: GovernanceWindowsPanelProps) {
  const t = useTranslations("changes.windows");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [kindFilter, setKindFilter] = useState<"" | GovernanceWindowKind>("");
  const [activeOnly, setActiveOnly] = useState(false);
  const [envFilter, setEnvFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [windowKind, setWindowKind] =
    useState<GovernanceWindowKind>("change_freeze");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [suppressAlerts, setSuppressAlerts] = useState(false);
  const [blockChanges, setBlockChanges] = useState(true);
  const [allowEmergencyOverride, setAllowEmergencyOverride] = useState(true);
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [endsAtLocal, setEndsAtLocal] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [cancelConfirmTarget, setCancelConfirmTarget] =
    useState<GovernanceWindow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: [
      "governance-windows",
      kindFilter,
      activeOnly,
      envFilter,
      teamFilter,
    ],
    queryFn: ({ signal }) =>
      listGovernanceWindows(
        {
          ...(kindFilter ? { windowKind: kindFilter } : {}),
          ...(activeOnly ? { activeOnly: true } : {}),
          ...(envFilter ? { environmentId: Number(envFilter) } : {}),
          ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
        },
        { signal },
      ),
  });

  const envMap = useMemo(
    () => new Map(environments.map((e) => [e.id, e.name])),
    [environments],
  );
  const teamMap = useMemo(
    () => new Map(teams.map((tm) => [tm.id, tm.name])),
    [teams],
  );
  const resMap = useMemo(
    () => new Map(resources.map((r) => [r.id, r.displayName || r.name])),
    [resources],
  );

  function applyDurationPreset(hours: number) {
    const now = new Date();
    const start = new Date(now.getTime() - 60 * 1000);
    const end = new Date(now.getTime() + hours * 60 * 60 * 1000);
    setStartsAtLocal(isoToLocalDateTimeInput(start.toISOString()));
    setEndsAtLocal(isoToLocalDateTimeInput(end.toISOString()));
  }

  function openCreateDialog() {
    setWindowKind("change_freeze");
    setName("");
    setReason("");
    setSuppressAlerts(false);
    setBlockChanges(true);
    setAllowEmergencyOverride(true);
    setScopeEnvironmentId("");
    setTeamId("");
    setResourceId("");
    applyDurationPreset(8);
    setFormError(null);
    setDialogOpen(true);
  }

  function handleKindChange(nextKind: GovernanceWindowKind) {
    setWindowKind(nextKind);
    if (nextKind === "change_freeze") {
      setBlockChanges(true);
      setSuppressAlerts(false);
    } else {
      setSuppressAlerts(true);
      setBlockChanges(false);
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    const startIso = localDateTimeInputToIso(startsAtLocal);
    const endIso = localDateTimeInputToIso(endsAtLocal);
    if (!startIso || !endIso || Date.parse(endIso) <= Date.parse(startIso)) {
      setFormError(t("validation.invalidRange"));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createGovernanceWindow({
        windowKind,
        name: name.trim(),
        reason: reason.trim() || undefined,
        suppressAlerts:
          windowKind === "change_freeze" ? false : suppressAlerts,
        blockChanges: windowKind === "change_freeze" ? true : blockChanges,
        allowEmergencyOverride,
        scopeEnvironmentId: scopeEnvironmentId
          ? Number(scopeEnvironmentId)
          : null,
        teamId: teamId ? Number(teamId) : null,
        resourceId: resourceId ? Number(resourceId) : null,
        startsAt: startIso,
        endsAt: endIso,
      });
      setDialogOpen(false);
      setBannerError(null);
      setFeedback(t("feedback.created", { name: created.name }));
      await queryClient.invalidateQueries({ queryKey: ["governance-windows"] });
      onMutated?.();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(win: GovernanceWindow) {
    setCancellingId(win.id);
    setFeedback(null);
    setBannerError(null);
    try {
      await cancelGovernanceWindow(win.id);
      setCancelConfirmTarget(null);
      setFeedback(t("feedback.cancelled", { name: win.name }));
      await queryClient.invalidateQueries({ queryKey: ["governance-windows"] });
      onMutated?.();
    } catch (err) {
      setCancelConfirmTarget(null);
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setCancellingId(null);
    }
  }

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-4" data-testid="governance-windows-panel">
      <DetailPanel title={t("title")} description={t("description")}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t("filters.kind")}
                data-testid="windows-kind-filter"
                value={kindFilter}
                onChange={(e) =>
                  setKindFilter(e.target.value as "" | GovernanceWindowKind)
                }
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              >
                <option value="">{t("filters.allKinds")}</option>
                <option value="change_freeze">{t("kinds.change_freeze")}</option>
                <option value="maintenance_window">
                  {t("kinds.maintenance_window")}
                </option>
              </select>

              <select
                aria-label={t("filters.environment")}
                value={envFilter}
                onChange={(e) => setEnvFilter(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              >
                <option value="">{t("filters.allEnvironments")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>

              <select
                aria-label={t("filters.team")}
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              >
                <option value="">{t("filters.allTeams")}</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={String(tm.id)}>
                    {tm.name}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  data-testid="windows-active-only"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                />
                <span>{t("filters.activeOnly")}</span>
              </label>
            </div>

            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="governance-window-create-button"
                onClick={openCreateDialog}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("createButton")}
              </Button>
            ) : null}
          </div>

          {feedback ? (
            <p
              role="status"
              data-testid="governance-windows-feedback"
              className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
            >
              {feedback}
            </p>
          ) : null}

          {bannerError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {bannerError}
            </p>
          ) : null}

          {query.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : query.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {query.error instanceof ApiError
                ? controlledErrorCopy(tErrors, query.error)
                : tErrors("unexpected")}
            </p>
          ) : items.length === 0 ? (
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <div className="overflow-x-auto">
              <Table data-testid="governance-windows-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("columns.window")}</TableHead>
                    <TableHead>{t("columns.kind")}</TableHead>
                    <TableHead>{t("columns.scope")}</TableHead>
                    <TableHead>{t("columns.policy")}</TableHead>
                    <TableHead>{t("columns.schedule")}</TableHead>
                    <TableHead>{t("columns.state")}</TableHead>
                    <TableHead className="text-right">
                      {t("columns.actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((win) => {
                    const state = getGovernanceWindowState(win);
                    const scopeParts = [
                      win.environmentName ||
                        (win.scopeEnvironmentId
                          ? envMap.get(win.scopeEnvironmentId) ??
                            `Env #${win.scopeEnvironmentId}`
                          : null),
                      win.teamName ||
                        (win.teamId
                          ? teamMap.get(win.teamId) ?? `Team #${win.teamId}`
                          : null),
                      win.resourceId
                        ? resMap.get(win.resourceId) ?? `CI #${win.resourceId}`
                        : null,
                    ].filter(Boolean);

                    return (
                      <TableRow
                        key={win.id}
                        data-testid={`governance-window-row-${win.id}`}
                      >
                        <TableCell className="max-w-xs">
                          <p className="font-medium text-foreground">
                            {win.name}
                          </p>
                          {win.reason ? (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {win.reason}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <GovernanceWindowKindBadge
                            windowKind={win.windowKind}
                          />
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {scopeParts.length > 0
                            ? scopeParts.join(" · ")
                            : t("globalScope")}
                        </TableCell>
                        <TableCell className="space-x-1 text-xs">
                          {win.blockChanges ? (
                            <Badge variant="outline" className="text-[10px]">
                              {t("flags.blockChanges")}
                            </Badge>
                          ) : null}
                          {win.suppressAlerts ? (
                            <Badge variant="outline" className="text-[10px]">
                              {t("flags.suppressAlerts")}
                            </Badge>
                          ) : null}
                          {win.allowEmergencyOverride ? (
                            <Badge variant="secondary" className="text-[10px]">
                              {t("flags.overrideAllowed")}
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                          <div>{formatDateTime(win.startsAt, locale)}</div>
                          <div>{formatDateTime(win.endsAt, locale)}</div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              state === "active"
                                ? "default"
                                : state === "cancelled"
                                  ? "outline"
                                  : "secondary"
                            }
                            className="text-[10px]"
                          >
                            {t(`states.${state}`)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {canMutate && !win.cancelledAt && state !== "ended" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              data-testid={`governance-window-cancel-${win.id}`}
                              disabled={cancellingId === win.id}
                              onClick={() => {
                                if (
                                  state === "active" &&
                                  win.windowKind === "change_freeze"
                                ) {
                                  setCancelConfirmTarget(win);
                                } else {
                                  void handleCancel(win);
                                }
                              }}
                            >
                              <StopCircle
                                className="mr-1 size-3"
                                aria-hidden
                              />
                              <StablePendingLabel
                                pending={cancellingId === win.id}
                                idle={t("cancelWindow")}
                                pendingLabel={t("cancelling")}
                              />
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DetailPanel>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          data-testid="create-governance-window-dialog"
          className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>{t("dialog.title")}</DialogTitle>
            <DialogDescription>{t("dialog.description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="gw-kind"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.kind")}
              </label>
              <select
                id="gw-kind"
                data-testid="gw-kind-select"
                value={windowKind}
                onChange={(e) =>
                  handleKindChange(e.target.value as GovernanceWindowKind)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="change_freeze">
                  {t("kinds.change_freeze")}
                </option>
                <option value="maintenance_window">
                  {t("kinds.maintenance_window")}
                </option>
              </select>
            </div>

            {windowKind === "change_freeze" ? (
              <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-800 dark:text-rose-200">
                <ShieldBan className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{t("dialog.freezeInvariant")}</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-4 rounded-md border border-border bg-muted/25 p-2.5 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="gw-suppress-alerts"
                    checked={suppressAlerts}
                    onChange={(e) => setSuppressAlerts(e.target.checked)}
                    disabled={submitting}
                  />
                  <span>{t("flags.suppressAlerts")}</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="gw-block-changes"
                    checked={blockChanges}
                    onChange={(e) => setBlockChanges(e.target.checked)}
                    disabled={submitting}
                  />
                  <span>{t("flags.blockChanges")}</span>
                </label>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                data-testid="gw-allow-override"
                checked={allowEmergencyOverride}
                onChange={(e) => setAllowEmergencyOverride(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("dialog.allowEmergencyOverride")}</span>
            </label>

            <div className="space-y-1.5">
              <label
                htmlFor="gw-name"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.name")}
              </label>
              <Input
                id="gw-name"
                data-testid="gw-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("dialog.namePlaceholder")}
                maxLength={128}
                disabled={submitting}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="gw-env"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.environment")}
                </label>
                <select
                  id="gw-env"
                  data-testid="gw-env-select"
                  value={scopeEnvironmentId}
                  onChange={(e) => setScopeEnvironmentId(e.target.value)}
                  disabled={submitting}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("globalScope")}</option>
                  {environments.map((env) => (
                    <option key={env.id} value={String(env.id)}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="gw-team"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.team")}
                </label>
                <select
                  id="gw-team"
                  data-testid="gw-team-select"
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  disabled={submitting}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("dialog.anyTeam")}</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={String(tm.id)}>
                      {tm.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="gw-resource"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.resource")}
                </label>
                <select
                  id="gw-resource"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                  disabled={submitting}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("dialog.anyResource")}</option>
                  {resources.map((res) => (
                    <option key={res.id} value={String(res.id)}>
                      {res.displayName || res.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  {t("dialog.windowLocal", { tz: getBrowserTimeZoneLabel() })}
                </span>
                <div className="flex items-center gap-1">
                  {DURATION_PRESETS_HOURS.map((hours) => (
                    <Button
                      key={hours}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => applyDurationPreset(hours)}
                    >
                      +{hours}h
                    </Button>
                  ))}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  aria-label={t("dialog.startsAtLocal")}
                  data-testid="gw-starts-at-input"
                  type="datetime-local"
                  value={startsAtLocal}
                  onChange={(e) => setStartsAtLocal(e.target.value)}
                  disabled={submitting}
                />
                <Input
                  aria-label={t("dialog.endsAtLocal")}
                  data-testid="gw-ends-at-input"
                  type="datetime-local"
                  value={endsAtLocal}
                  onChange={(e) => setEndsAtLocal(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="gw-reason"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.reason")}
              </label>
              <Textarea
                id="gw-reason"
                data-testid="gw-reason-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("dialog.reasonPlaceholder")}
                rows={2}
                disabled={submitting}
              />
            </div>

            {formError ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setDialogOpen(false)}
              >
                {t("dialog.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                data-testid="gw-create-submit"
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={t("dialog.submit")}
                  pendingLabel={t("dialog.submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={cancelConfirmTarget !== null}
        onOpenChange={(open) => {
          if (!open && cancellingId === null) setCancelConfirmTarget(null);
        }}
      >
        <DialogContent
          data-testid="gw-cancel-confirm-dialog"
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{t("cancelConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("cancelConfirmDescription", {
                name: cancelConfirmTarget?.name ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={cancellingId !== null}
              onClick={() => setCancelConfirmTarget(null)}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="gw-cancel-confirm-submit"
              disabled={cancellingId !== null || !cancelConfirmTarget}
              onClick={() => {
                if (cancelConfirmTarget) {
                  void handleCancel(cancelConfirmTarget);
                }
              }}
            >
              <StablePendingLabel
                pending={cancellingId !== null}
                idle={t("cancelConfirmSubmit")}
                pendingLabel={t("cancelling")}
              />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
