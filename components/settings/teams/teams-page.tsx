"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  Layers,
  Pencil,
  Plus,
  Shield,
  Users,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listEnvironments, listOwners } from "@/services/settings";
import { archiveAdminTeam, listAdminTeams } from "@/services/teams";
import { listManagedUsers } from "@/services/users";
import type { AdminTeam, TeamScope } from "@/types/team";
import { TeamFormDialog } from "./team-form-dialog";
import { TeamMembersDialog } from "./team-members-dialog";
import { TeamScopesDialog } from "./team-scopes-dialog";

/**
 * Administrator Teams & Scoped RBAC console mounted at `/settings/teams`.
 * Non-administrators receive a clean restricted view and never issue `/admin/teams` calls.
 */
export function TeamsPage() {
  const t = useTranslations("teamManagement");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [includeArchived, setIncludeArchived] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [editingTeam, setEditingTeam] = useState<AdminTeam | null>(null);

  const [membersTeam, setMembersTeam] = useState<AdminTeam | null>(null);
  const [scopesTeam, setScopesTeam] = useState<AdminTeam | null>(null);
  const [scopesKey, setScopesKey] = useState(0);

  const [archiveTarget, setArchiveTarget] = useState<AdminTeam | null>(null);
  const [archiving, setArchiving] = useState(false);

  const teamsQuery = useQuery({
    queryKey: ["admin-teams", includeArchived],
    queryFn: ({ signal }) => listAdminTeams({ includeArchived, signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const ownersQuery = useQuery({
    queryKey: ["settings-owners"],
    queryFn: listOwners,
    enabled: isAdmin === true,
    retry: false,
  });

  const environmentsQuery = useQuery({
    queryKey: ["settings-environments"],
    queryFn: listEnvironments,
    enabled: isAdmin === true,
    retry: false,
  });

  const usersQuery = useQuery({
    queryKey: ["admin-users", "team-picker"],
    queryFn: () => listManagedUsers({ status: "active" }),
    enabled: isAdmin === true,
    retry: false,
  });

  const owners = useMemo(() => ownersQuery.data ?? [], [ownersQuery.data]);
  const environments = useMemo(
    () => environmentsQuery.data ?? [],
    [environmentsQuery.data],
  );
  const users = useMemo(() => usersQuery.data?.items ?? [], [usersQuery.data]);
  const teams = useMemo(() => teamsQuery.data?.items ?? [], [teamsQuery.data]);

  const ownerById = useMemo(
    () => new Map(owners.map((o) => [o.id, o])),
    [owners],
  );
  const envById = useMemo(
    () => new Map(environments.map((e) => [e.id, e])),
    [environments],
  );

  function formatScopeChip(scope: TeamScope): string {
    const parts: string[] = [];
    if (scope.environmentId !== null) {
      const env = envById.get(scope.environmentId);
      parts.push(
        t("scopes.chipEnv", { name: env ? env.name : `#${scope.environmentId}` }),
      );
    }
    if (scope.ownerId !== null) {
      const owner = ownerById.get(scope.ownerId);
      parts.push(
        t("scopes.chipOwner", { name: owner ? owner.name : `#${scope.ownerId}` }),
      );
    }
    return parts.join(" & ");
  }

  async function refreshTeams() {
    await queryClient.invalidateQueries({ queryKey: ["admin-teams"] });
  }

  function openCreateDialog() {
    setEditingTeam(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  }

  function openEditDialog(team: AdminTeam) {
    setEditingTeam(team);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  }

  function openScopesDialog(team: AdminTeam) {
    setScopesTeam(team);
    setScopesKey((k) => k + 1);
  }

  async function handleConfirmArchive() {
    if (!archiveTarget) return;
    setArchiving(true);
    setFeedback(null);
    setBannerError(null);
    try {
      await archiveAdminTeam(archiveTarget.id);
      setFeedback(t("feedback.archived", { name: archiveTarget.name }));
      setArchiveTarget(null);
      await refreshTeams();
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setArchiving(false);
    }
  }

  if (isAdmin === null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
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
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
          }
        />
        <DetailPanel
          title={t("restrictedTitle")}
          description={t("restrictedDescription")}
        >
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Shield className="size-4 shrink-0" aria-hidden />
            {t("restrictedDescription")}
          </p>
        </DetailPanel>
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
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Button
              type="button"
              size="sm"
              data-testid="teams-create-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.createTeam")}
            </Button>
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          data-testid="teams-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <DetailPanel title={t("listTitle")} description={t("listDescription")}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              data-testid="teams-include-archived"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="size-3.5 accent-primary"
            />
            <span>{t("filters.includeArchived")}</span>
          </label>
          <Link
            href="/settings/users"
            className="text-xs font-medium text-primary hover:underline"
          >
            {t("links.manageUserAccessMode")}
          </Link>
        </div>

        {teamsQuery.isPending ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : teamsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {teamsQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, teamsQuery.error)
              : tErrors("unavailable")}
          </p>
        ) : teams.length === 0 ? (
          <EmptyState
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div className="divide-y divide-border">
            {teams.map((team) => {
              const linkedOwner =
                team.ownerId !== null ? ownerById.get(team.ownerId) : null;
              const isArchived = Boolean(team.archivedAt);
              return (
                <div
                  key={team.id}
                  data-testid={`admin-team-row-${team.slug}`}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Users className="size-4 text-muted-foreground" aria-hidden />
                      <span className="font-medium text-foreground">
                        {team.name}
                      </span>
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                        {team.slug}
                      </code>
                      <Badge variant="secondary" className="text-[11px]">
                        {t("badges.members", { count: team.memberCount })}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        v{team.version}
                      </Badge>
                      {isArchived ? (
                        <Badge variant="destructive" className="text-[11px]">
                          {t("badges.archived")}
                        </Badge>
                      ) : null}
                    </div>

                    {team.description ? (
                      <p className="text-xs text-muted-foreground">
                        {team.description}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        {t("meta.owner")}:{" "}
                        <span className="text-foreground">
                          {linkedOwner
                            ? linkedOwner.name
                            : team.ownerId !== null
                              ? `#${team.ownerId}`
                              : t("fields.noOwner")}
                        </span>
                      </span>
                      <span>·</span>
                      {team.scopes.length === 0 ? (
                        <span>{t("scopes.zeroScopesBadge")}</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {team.scopes.map((scope, idx) => (
                            <span
                              key={scope.id ?? idx}
                              data-testid={`team-scope-chip-${team.slug}-${idx}`}
                              className="rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-foreground"
                            >
                              {formatScopeChip(scope)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={`team-members-btn-${team.slug}`}
                      onClick={() => setMembersTeam(team)}
                    >
                      <Users className="mr-1.5 size-3.5" aria-hidden />
                      {t("actions.members")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={`team-scopes-btn-${team.slug}`}
                      onClick={() => openScopesDialog(team)}
                    >
                      <Layers className="mr-1.5 size-3.5" aria-hidden />
                      {t("actions.scopes")}
                    </Button>
                    {!isArchived ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid={`team-edit-btn-${team.slug}`}
                          onClick={() => openEditDialog(team)}
                        >
                          <Pencil className="mr-1.5 size-3.5" aria-hidden />
                          {t("actions.edit")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid={`team-archive-btn-${team.slug}`}
                          onClick={() => setArchiveTarget(team)}
                        >
                          <Archive className="mr-1.5 size-3.5" aria-hidden />
                          {t("actions.archive")}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DetailPanel>

      <TeamFormDialog
        key={`team-form-${formKey}`}
        open={formOpen}
        editing={editingTeam}
        owners={owners}
        onOpenChange={setFormOpen}
        onSaved={(saved, created) => {
          setBannerError(null);
          setFeedback(
            created
              ? t("feedback.created", { name: saved.name })
              : t("feedback.updated", { name: saved.name }),
          );
          void refreshTeams();
        }}
      />

      <TeamMembersDialog
        team={membersTeam}
        users={users}
        onClose={() => setMembersTeam(null)}
        onChanged={() => {
          void refreshTeams();
        }}
      />

      <TeamScopesDialog
        key={`team-scopes-${scopesKey}`}
        team={scopesTeam}
        environments={environments}
        owners={owners}
        onClose={() => setScopesTeam(null)}
        onSaved={() => {
          setBannerError(null);
          if (scopesTeam) {
            setFeedback(t("feedback.scopesUpdated", { name: scopesTeam.name }));
          }
          void refreshTeams();
        }}
      />

      <AlertDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open && !archiving) setArchiveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("archiveDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("archiveDialog.description", {
                name: archiveTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiving}>
              {t("actions.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              data-testid="team-archive-confirm"
              disabled={archiving}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmArchive();
              }}
            >
              {archiving
                ? t("archiveDialog.archiving")
                : t("archiveDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
