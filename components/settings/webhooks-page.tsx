"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  History,
  KeyRound,
  MessageSquareCheck,
  Pencil,
  Plus,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Webhook,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { listPublicTeams } from "@/services/teams";
import {
  createGovernanceWebhook,
  deleteGovernanceWebhook,
  listGovernanceWebhooks,
  rewrapGovernanceWebhooks,
  testGovernanceWebhook,
  updateGovernanceWebhook,
} from "@/services/webhooks";
import type {
  GovernanceWebhook,
  GovernanceWebhookPayloadFormat,
} from "@/types/webhook";
import { WebhookDeliveriesPanel } from "./webhook-deliveries-panel";
import { WebhookFormDialog } from "./webhook-form-dialog";

const FALLBACK_SUPPORTED_EVENTS = [
  "query_access_request.submitted",
  "query_access_request.approved",
  "query_access_request.rejected",
  "query_access_request.revoked",
  "query_execution.killed",
  "user.created",
  "user.updated",
  "user.sessions_revoked",
  "credential.rotated",
  "security_policy.updated",
  "team.membership_changed",
  "workbook_engine.updated",
  "incident.triggered",
  "incident.acknowledged",
  "incident.mitigated",
  "incident.resolved",
  "incident.escalated",
  "change.approved",
  "change.started",
  "change.completed",
  "change.freeze_override",
  "runbook.executed",
  "governance_window.created",
  "governance_window.cancelled",
  "expiry.warning",
  "expiry.critical",
  "db.remediation.executed",
] as const;

const FALLBACK_PAYLOAD_FORMATS: readonly GovernanceWebhookPayloadFormat[] = [
  "controlhub",
  "slack",
  "feishu",
  "dingtalk",
  "wecom",
];

const MIN_SECRET_BYTES = 16;
const MAX_SECRET_BYTES = 256;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Administrator Governance Webhooks management view mounted at `/settings/webhooks`.
 * Non-administrators receive a clean restricted state and never issue `/admin/webhooks` calls.
 */
export function GovernanceWebhooksPage() {
  const t = useTranslations("webhookManagement");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [expandedDeliveriesId, setExpandedDeliveriesId] = useState<
    number | null
  >(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<GovernanceWebhook | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [signingSecret, setSigningSecret] = useState("");
  const [payloadFormat, setPayloadFormat] =
    useState<GovernanceWebhookPayloadFormat>("controlhub");
  const [teamId, setTeamId] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<GovernanceWebhook | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [rewrapOpen, setRewrapOpen] = useState(false);
  const [rewrapping, setRewrapping] = useState(false);

  const query = useQuery({
    queryKey: ["governance-webhooks"],
    queryFn: listGovernanceWebhooks,
    enabled: isAdmin === true,
    retry: false,
  });

  const teamsQuery = useQuery({
    queryKey: ["governance-webhooks-teams"],
    queryFn: async () => {
      try {
        const res = await listPublicTeams();
        return res.items;
      } catch {
        return [];
      }
    },
    enabled: isAdmin === true,
    retry: false,
  });

  const teams = useMemo(() => teamsQuery.data ?? [], [teamsQuery.data]);
  const teamNameMap = useMemo(
    () => new Map(teams.map((item) => [item.id, item.name])),
    [teams],
  );

  const supportedEvents =
    query.data?.supportedEvents && query.data.supportedEvents.length > 0
      ? query.data.supportedEvents
      : [...FALLBACK_SUPPORTED_EVENTS];

  const supportedPayloadFormats: readonly GovernanceWebhookPayloadFormat[] =
    query.data?.supportedPayloadFormats &&
    query.data.supportedPayloadFormats.length > 0
      ? query.data.supportedPayloadFormats
      : FALLBACK_PAYLOAD_FORMATS;

  function formatLabel(format?: GovernanceWebhookPayloadFormat): string {
    const key = format ?? "controlhub";
    return t.has(`payloadFormats.${key}`) ? t(`payloadFormats.${key}`) : key;
  }

  function eventLabel(eventType: string): string {
    const key = `events.${eventType.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : eventType;
  }

  function openCreateDialog() {
    setEditing(null);
    setName("");
    setUrl("");
    setSigningSecret("");
    setPayloadFormat("controlhub");
    setTeamId("");
    setSelectedEvents([supportedEvents[0] ?? "query_access_request.submitted"]);
    setIsActive(true);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEditDialog(webhook: GovernanceWebhook) {
    setEditing(webhook);
    setName(webhook.name);
    setUrl(webhook.url);
    setSigningSecret("");
    setPayloadFormat(webhook.payloadFormat ?? "controlhub");
    setTeamId(webhook.teamId ? String(webhook.teamId) : "");
    setSelectedEvents([...webhook.eventTypes]);
    setIsActive(webhook.isActive);
    setFormError(null);
    setDialogOpen(true);
  }

  function toggleEvent(eventType: string) {
    setSelectedEvents((prev) =>
      prev.includes(eventType)
        ? prev.filter((item) => item !== eventType)
        : [...prev, eventType],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);
    setBannerError(null);

    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    const trimmedSecret = signingSecret.trim();

    if (!trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    if (!trimmedUrl) {
      setFormError(t("validation.urlRequired"));
      return;
    }
    if (!editing || trimmedSecret.length > 0) {
      const secretBytes = utf8ByteLength(trimmedSecret);
      if (secretBytes < MIN_SECRET_BYTES || secretBytes > MAX_SECRET_BYTES) {
        setFormError(t("validation.secretLength"));
        return;
      }
    }
    if (selectedEvents.length === 0) {
      setFormError(t("validation.eventsRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const parsedTeamId = teamId.trim() ? Number(teamId) : null;
      if (editing) {
        const updated = await updateGovernanceWebhook(editing.id, {
          name: trimmedName,
          // Preserve the encrypted stored URL when the admin leaves the
          // redacted display URL untouched during an edit.
          ...(trimmedUrl !== editing.url ? { url: trimmedUrl } : {}),
          ...(trimmedSecret.length > 0 ? { signingSecret: trimmedSecret } : {}),
          eventTypes: selectedEvents,
          payloadFormat,
          isActive,
          ...(parsedTeamId !== (editing.teamId ?? null)
            ? { teamId: parsedTeamId }
            : {}),
        });
        setFeedback(t("feedback.updated", { name: updated.name }));
      } else {
        const created = await createGovernanceWebhook({
          name: trimmedName,
          url: trimmedUrl,
          signingSecret: trimmedSecret,
          eventTypes: selectedEvents,
          payloadFormat,
          isActive,
          ...(parsedTeamId !== null ? { teamId: parsedTeamId } : {}),
        });
        setFeedback(t("feedback.created", { name: created.name }));
      }
      setDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["governance-webhooks"] });
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(controlledErrorCopy(tErrors, err));
      } else {
        setFormError(tErrors("unexpected"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTestPing(webhook: GovernanceWebhook) {
    setTestingId(webhook.id);
    setFeedback(null);
    setBannerError(null);
    try {
      const result = await testGovernanceWebhook(webhook.id);
      if (result.delivered) {
        setFeedback(
          t("feedback.testSucceeded", {
            name: webhook.name,
            code: result.httpStatus ?? 200,
            latency: result.latencyMs,
          }),
        );
      } else {
        setBannerError(
          t("feedback.testFailed", {
            name: webhook.name,
            code: result.errorCode ?? String(result.httpStatus ?? "error"),
            latency: result.latencyMs,
          }),
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["governance-webhooks"] }),
        queryClient.invalidateQueries({
          queryKey: ["governance-webhook-deliveries", webhook.id],
        }),
      ]);
    } catch (err) {
      if (err instanceof ApiError) {
        setBannerError(controlledErrorCopy(tErrors, err));
      } else {
        setBannerError(tErrors("unexpected"));
      }
    } finally {
      setTestingId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const deletedId = deleteTarget.id;
      await deleteGovernanceWebhook(deletedId);
      setFeedback(t("feedback.deleted", { name: deleteTarget.name }));
      setDeleteTarget(null);
      setExpandedDeliveriesId((prev) => (prev === deletedId ? null : prev));
      await queryClient.invalidateQueries({ queryKey: ["governance-webhooks"] });
    } catch (err) {
      if (err instanceof ApiError) {
        setBannerError(controlledErrorCopy(tErrors, err));
      } else {
        setBannerError(tErrors("unexpected"));
      }
    } finally {
      setDeleting(false);
    }
  }

  async function handleRewrapConfirm() {
    setRewrapping(true);
    setFeedback(null);
    setBannerError(null);
    try {
      const result = await rewrapGovernanceWebhooks();
      setRewrapOpen(false);
      setFeedback(
        t("feedback.rewrapped", {
          keyId: result.primaryKeyId,
          rewrapped: result.rewrappedCount,
          skipped: result.skippedCount,
          total: result.totalCount,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: ["governance-webhooks"] });
    } catch (err) {
      setRewrapOpen(false);
      if (err instanceof ApiError) {
        setBannerError(controlledErrorCopy(tErrors, err));
      } else {
        setBannerError(tErrors("unexpected"));
      }
    } finally {
      setRewrapping(false);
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
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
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

  const items = query.data?.items ?? [];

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
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
            <Link
              href="/settings/im-callbacks"
              data-testid="webhooks-im-callbacks-link"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <MessageSquareCheck className="size-3.5" aria-hidden />
              {t("imCallbacksLink")}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="webhooks-rewrap-button"
              disabled={rewrapping}
              onClick={() => setRewrapOpen(true)}
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden />
              {t("rewrapButton")}
            </Button>
            <Button type="button" size="sm" onClick={openCreateDialog}>
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("createButton")}
            </Button>
          </div>
        }
      />

      <div
        data-testid="webhooks-vault-security-note"
        className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-foreground"
      >
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-primary"
          aria-hidden
        />
        <div>
          <p className="font-semibold">{t("vaultSecurityTitle")}</p>
          <p className="mt-0.5 text-muted-foreground">
            {t("vaultSecurityDescription")}
          </p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="webhooks-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          data-testid="webhooks-banner-error"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <DetailPanel title={t("title")} description={t("description")}>
        {query.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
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
          <div className="divide-y divide-border">
            {items.map((webhook) => {
              const deliveriesOpen = expandedDeliveriesId === webhook.id;
              return (
                <div
                  key={webhook.id}
                  className="py-4 first:pt-0 last:pb-0 space-y-3"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Webhook className="size-4 text-muted-foreground" aria-hidden />
                        <span className="font-medium text-foreground">
                          {webhook.name}
                        </span>
                        <Badge variant={webhook.isActive ? "secondary" : "outline"}>
                          {webhook.isActive ? t("status.active") : t("status.paused")}
                        </Badge>
                        <Badge
                          variant="outline"
                          data-testid={`webhook-format-badge-${webhook.id}`}
                        >
                          {formatLabel(webhook.payloadFormat)}
                        </Badge>
                        <Badge
                          variant={webhook.teamId ? "secondary" : "outline"}
                          data-testid={`webhook-team-badge-${webhook.id}`}
                        >
                          {webhook.teamId
                            ? t("teamScope.team", {
                                team:
                                  teamNameMap.get(webhook.teamId) ??
                                  `#${webhook.teamId}`,
                              })
                            : t("teamScope.global")}
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {webhook.url}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {webhook.eventTypes.map((ev) => (
                          <span
                            key={ev}
                            title={eventLabel(ev)}
                            className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                          >
                            {ev}
                          </span>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {webhook.lastDeliveryStatus === "succeeded"
                          ? t("status.deliveryOk", {
                              code: webhook.lastDeliveryCode ?? 200,
                            })
                          : webhook.lastDeliveryStatus === "failed"
                            ? t("status.deliveryFailed", {
                                detail: webhook.lastDeliveryCode
                                  ? `HTTP ${webhook.lastDeliveryCode}`
                                  : "network",
                              })
                            : t("status.neverDelivered")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant={deliveriesOpen ? "secondary" : "outline"}
                        size="sm"
                        aria-expanded={deliveriesOpen}
                        onClick={() =>
                          setExpandedDeliveriesId((prev) =>
                            prev === webhook.id ? null : webhook.id,
                          )
                        }
                      >
                        <History className="mr-1.5 size-3.5" aria-hidden />
                        {deliveriesOpen
                          ? t("actions.hideDeliveries")
                          : t("actions.deliveries")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={testingId === webhook.id}
                        onClick={() => {
                          void handleTestPing(webhook);
                        }}
                      >
                        <Send className="mr-1.5 size-3.5" aria-hidden />
                        {testingId === webhook.id
                          ? t("actions.testing")
                          : t("actions.test")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditDialog(webhook)}
                      >
                        <Pencil className="mr-1.5 size-3.5" aria-hidden />
                        {t("actions.edit")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDeleteTarget(webhook)}
                      >
                        <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                        {t("actions.delete")}
                      </Button>
                    </div>
                  </div>

                  {deliveriesOpen ? (
                    <WebhookDeliveriesPanel
                      webhook={webhook}
                      onReplayFeedback={(kind, message) => {
                        if (kind === "success") {
                          setBannerError(null);
                          setFeedback(message);
                        } else {
                          setFeedback(null);
                          setBannerError(message);
                        }
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </DetailPanel>

      <WebhookFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        name={name}
        onNameChange={setName}
        url={url}
        onUrlChange={setUrl}
        signingSecret={signingSecret}
        onSigningSecretChange={setSigningSecret}
        payloadFormat={payloadFormat}
        onPayloadFormatChange={setPayloadFormat}
        teamId={teamId}
        onTeamIdChange={setTeamId}
        teams={teams}
        selectedEvents={selectedEvents}
        onToggleEvent={toggleEvent}
        isActive={isActive}
        onIsActiveChange={setIsActive}
        supportedEvents={supportedEvents}
        supportedPayloadFormats={supportedPayloadFormats}
        formatLabel={formatLabel}
        eventLabel={eventLabel}
        formError={formError}
        submitting={submitting}
        onSubmit={(e) => void handleSubmit(e)}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDialog.description", {
                name: deleteTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteConfirm();
              }}
            >
              {deleting ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={rewrapOpen}
        onOpenChange={(open) => {
          if (!rewrapping) setRewrapOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rewrapDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("rewrapDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rewrapping}>
              {t("dialog.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rewrapping}
              data-testid="webhooks-rewrap-confirm"
              onClick={(e) => {
                e.preventDefault();
                void handleRewrapConfirm();
              }}
            >
              <StablePendingLabel
                pending={rewrapping}
                idle={t("rewrapDialog.confirm")}
                pendingLabel={t("rewrapDialog.rewrapping")}
              />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
