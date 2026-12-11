"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Plus, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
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
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  deleteEscalationPolicy,
  deleteOncallSchedule,
  listEscalationPolicies,
  listOncallSchedules,
} from "@/services/oncall";
import { listPublicTeams } from "@/services/teams";
import type { EscalationPolicy, OncallSchedule } from "@/types/oncall";
import { EscalationPoliciesPanel } from "./escalation-policies-panel";
import { EscalationPolicyDialog } from "./escalation-policy-dialog";
import { OncallOverrideDialog } from "./oncall-override-dialog";
import { OncallScheduleCard } from "./oncall-schedule-card";
import { OncallScheduleDialog } from "./oncall-schedule-dialog";

export function OncallPage() {
  const t = useTranslations("oncall");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const canMutate = session.identity?.role !== "viewer";
  const [activeTab, setActiveTab] = useState<"schedules" | "policies">(
    "schedules",
  );
  const [teamFilter, setTeamFilter] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<OncallSchedule | null>(
    null,
  );
  const [deleteScheduleTarget, setDeleteScheduleTarget] =
    useState<OncallSchedule | null>(null);
  const [overrideSchedule, setOverrideSchedule] =
    useState<OncallSchedule | null>(null);

  const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<EscalationPolicy | null>(
    null,
  );
  const [deletePolicyTarget, setDeletePolicyTarget] =
    useState<EscalationPolicy | null>(null);
  const [deleting, setDeleting] = useState(false);

  const parsedTeamId = teamFilter ? Number(teamFilter) : undefined;

  const teamsQuery = useQuery({
    queryKey: ["oncall-teams"],
    queryFn: () => listPublicTeams().catch(() => ({ items: [] })),
  });

  const schedulesQuery = useQuery({
    queryKey: ["oncall-schedules", parsedTeamId ?? null],
    queryFn: ({ signal }) =>
      listOncallSchedules({ teamId: parsedTeamId, signal }),
  });

  const policiesQuery = useQuery({
    queryKey: ["escalation-policies", parsedTeamId ?? null],
    queryFn: ({ signal }) =>
      listEscalationPolicies({ teamId: parsedTeamId, signal }),
  });

  const teams = useMemo(
    () => teamsQuery.data?.items ?? [],
    [teamsQuery.data?.items],
  );
  const schedules = schedulesQuery.data?.items ?? [];
  const policies = policiesQuery.data?.items ?? [];

  async function handleConfirmDeleteSchedule() {
    if (!deleteScheduleTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const name = deleteScheduleTarget.name;
      await deleteOncallSchedule(deleteScheduleTarget.id);
      setDeleteScheduleTarget(null);
      setFeedback(t("schedules.feedback.deleted", { name }));
      await queryClient.invalidateQueries({ queryKey: ["oncall-schedules"] });
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeleteScheduleTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmDeletePolicy() {
    if (!deletePolicyTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const name = deletePolicyTarget.name;
      await deleteEscalationPolicy(deletePolicyTarget.id);
      setDeletePolicyTarget(null);
      setFeedback(t("policies.feedback.deleted", { name }));
      await queryClient.invalidateQueries({
        queryKey: ["escalation-policies"],
      });
    } catch (err) {
      setBannerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeletePolicyTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="oncall-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("teamFilterLabel")}
              data-testid="oncall-team-filter"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("allTeamsOption")}</option>
              {teams.map((team) => (
                <option key={team.id} value={String(team.id)}>
                  {team.name}
                </option>
              ))}
            </select>

            <SlidingSegmentedControl
              activeKey={activeTab}
              role="tablist"
              aria-label={t("tabs.ariaLabel")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "schedules"}
                data-segment-key="schedules"
                data-testid="oncall-tab-schedules"
                onClick={() => setActiveTab("schedules")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <CalendarClock className="size-3.5" aria-hidden />
                {t("tabs.schedules")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "policies"}
                data-segment-key="policies"
                data-testid="oncall-tab-policies"
                onClick={() => setActiveTab("policies")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <ShieldCheck className="size-3.5" aria-hidden />
                {t("tabs.policies")}
              </button>
            </SlidingSegmentedControl>

            {canMutate ? (
              activeTab === "schedules" ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="oncall-create-schedule-button"
                  onClick={() => {
                    setEditingSchedule(null);
                    setScheduleDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 size-3.5" aria-hidden />
                  {t("schedules.createButton")}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  data-testid="oncall-create-policy-button"
                  onClick={() => {
                    setEditingPolicy(null);
                    setPolicyDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 size-3.5" aria-hidden />
                  {t("policies.createButton")}
                </Button>
              )
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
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

      {activeTab === "schedules" ? (
        schedulesQuery.isPending ? (
          <div className="space-y-4">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : schedulesQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {schedulesQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, schedulesQuery.error)
              : tErrors("unexpected")}
          </p>
        ) : schedules.length === 0 ? (
          <EmptyState
            title={t("schedules.emptyTitle")}
            description={t("schedules.emptyDescription")}
          />
        ) : (
          <div className="space-y-4">
            {schedules.map((schedule) => (
              <OncallScheduleCard
                key={schedule.id}
                schedule={schedule}
                canMutate={canMutate}
                onEdit={(sched) => {
                  setEditingSchedule(sched);
                  setScheduleDialogOpen(true);
                }}
                onDelete={(sched) => setDeleteScheduleTarget(sched)}
                onAddOverride={(sched) => setOverrideSchedule(sched)}
              />
            ))}
          </div>
        )
      ) : policiesQuery.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : policiesQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {policiesQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, policiesQuery.error)
            : tErrors("unexpected")}
        </p>
      ) : (
        <EscalationPoliciesPanel
          policies={policies}
          schedules={schedules}
          canMutate={canMutate}
          onEdit={(policy) => {
            setEditingPolicy(policy);
            setPolicyDialogOpen(true);
          }}
          onDelete={(policy) => setDeletePolicyTarget(policy)}
        />
      )}

      <OncallScheduleDialog
        open={scheduleDialogOpen}
        onOpenChange={setScheduleDialogOpen}
        editing={editingSchedule}
        teams={teams}
        onSaved={(saved, isEdit) => {
          setBannerError(null);
          setFeedback(
            isEdit
              ? t("schedules.feedback.updated", { name: saved.name })
              : t("schedules.feedback.created", { name: saved.name }),
          );
          void queryClient.invalidateQueries({ queryKey: ["oncall-schedules"] });
          void queryClient.invalidateQueries({
            queryKey: ["oncall-schedule-live", saved.id],
          });
        }}
      />

      <OncallOverrideDialog
        schedule={overrideSchedule}
        onClose={() => setOverrideSchedule(null)}
        onCreated={(scheduleId) => {
          setBannerError(null);
          setFeedback(t("schedules.feedback.overrideCreated"));
          void queryClient.invalidateQueries({
            queryKey: ["oncall-schedule-live", scheduleId],
          });
        }}
      />

      <EscalationPolicyDialog
        open={policyDialogOpen}
        onOpenChange={setPolicyDialogOpen}
        editing={editingPolicy}
        teams={teams}
        schedules={schedules}
        onSaved={(saved, isEdit) => {
          setBannerError(null);
          setFeedback(
            isEdit
              ? t("policies.feedback.updated", { name: saved.name })
              : t("policies.feedback.created", { name: saved.name }),
          );
          void queryClient.invalidateQueries({
            queryKey: ["escalation-policies"],
          });
        }}
      />

      <AlertDialog
        open={deleteScheduleTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteScheduleTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("schedules.deleteDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("schedules.deleteDialog.description", {
                name: deleteScheduleTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("scheduleDialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteSchedule();
              }}
            >
              {deleting
                ? t("schedules.deleteDialog.deleting")
                : t("schedules.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deletePolicyTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeletePolicyTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("policies.deleteDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("policies.deleteDialog.description", {
                name: deletePolicyTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("policyDialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeletePolicy();
              }}
            >
              {deleting
                ? t("policies.deleteDialog.deleting")
                : t("policies.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
