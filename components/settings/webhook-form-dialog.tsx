"use client";

import { type FormEvent } from "react";
import { useTranslations } from "use-intl";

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
import type { TeamSummary } from "@/types/team";
import {
  DIGEST_WEBHOOK_EVENTS,
  IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS,
  type GovernanceWebhook,
  type GovernanceWebhookPayloadFormat,
} from "@/types/webhook";

export type WebhookFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: GovernanceWebhook | null;
  name: string;
  onNameChange: (value: string) => void;
  url: string;
  onUrlChange: (value: string) => void;
  signingSecret: string;
  onSigningSecretChange: (value: string) => void;
  payloadFormat: GovernanceWebhookPayloadFormat;
  onPayloadFormatChange: (value: GovernanceWebhookPayloadFormat) => void;
  teamId: string;
  onTeamIdChange: (value: string) => void;
  teams: readonly TeamSummary[];
  selectedEvents: readonly string[];
  onToggleEvent: (eventType: string) => void;
  onSelectEvents?: (events: string[]) => void;
  isActive: boolean;
  onIsActiveChange: (value: boolean) => void;
  supportedEvents: readonly string[];
  supportedPayloadFormats: readonly GovernanceWebhookPayloadFormat[];
  formatLabel: (format?: GovernanceWebhookPayloadFormat) => string;
  eventLabel: (eventType: string) => string;
  formError: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function WebhookFormDialog({
  open,
  onOpenChange,
  editing,
  name,
  onNameChange,
  url,
  onUrlChange,
  signingSecret,
  onSigningSecretChange,
  payloadFormat,
  onPayloadFormatChange,
  teamId,
  onTeamIdChange,
  teams,
  selectedEvents,
  onToggleEvent,
  onSelectEvents,
  isActive,
  onIsActiveChange,
  supportedEvents,
  supportedPayloadFormats,
  formatLabel,
  eventLabel,
  formError,
  submitting,
  onSubmit,
}: WebhookFormDialogProps) {
  const t = useTranslations("webhookManagement");
  const isWeCom = payloadFormat === "wecom";
  const imApprovalEventsSet = new Set<string>(
    IM_INTERACTIVE_APPROVAL_WEBHOOK_EVENTS,
  );
  const digestEventsSet = new Set<string>(DIGEST_WEBHOOK_EVENTS);
  const availableImApprovalEvents = supportedEvents.filter((ev) =>
    imApprovalEventsSet.has(ev),
  );
  const availableDigestEvents = supportedEvents.filter((ev) =>
    digestEventsSet.has(ev),
  );
  const allImApprovalsSelected =
    availableImApprovalEvents.length > 0 &&
    availableImApprovalEvents.every((ev) => selectedEvents.includes(ev));
  const allDigestSelected =
    availableDigestEvents.length > 0 &&
    availableDigestEvents.every((ev) => selectedEvents.includes(ev));

  function eventDescription(eventType: string): string | null {
    const key = `eventDescriptions.${eventType.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : null;
  }

  function handleQuickToggleGroup(groupEvents: readonly string[]) {
    if (groupEvents.length === 0) return;
    const allSelected = groupEvents.every((ev) => selectedEvents.includes(ev));
    if (onSelectEvents) {
      if (allSelected) {
        const removeSet = new Set(groupEvents);
        onSelectEvents(selectedEvents.filter((ev) => !removeSet.has(ev)));
      } else {
        const next = new Set(selectedEvents);
        for (const ev of groupEvents) {
          next.add(ev);
        }
        onSelectEvents(Array.from(next));
      }
      return;
    }
    for (const ev of groupEvents) {
      const currentlySelected = selectedEvents.includes(ev);
      if (allSelected && currentlySelected) {
        onToggleEvent(ev);
      } else if (!allSelected && !currentlySelected) {
        onToggleEvent(ev);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={onSubmit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="webhook-name"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="webhook-name"
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                placeholder={t("dialog.namePlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="webhook-payload-format"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.payloadFormatLabel")}
              </label>
              <select
                id="webhook-payload-format"
                value={payloadFormat}
                onChange={(e) =>
                  onPayloadFormatChange(
                    e.target.value as GovernanceWebhookPayloadFormat,
                  )
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                {supportedPayloadFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {formatLabel(fmt)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="webhook-url"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.urlLabel")}
            </label>
            <Input
              id="webhook-url"
              type="url"
              value={url}
              onChange={(e) => onUrlChange(e.target.value)}
              placeholder={
                isWeCom
                  ? t("dialog.wecomUrlPlaceholder")
                  : t("dialog.urlPlaceholder")
              }
            />
            {isWeCom ? (
              <p
                data-testid="webhook-wecom-url-hint"
                className="text-xs text-muted-foreground"
              >
                {t("dialog.wecomUrlHint")}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("dialog.urlRedactionHint")}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="webhook-secret"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.secretLabel")}
            </label>
            <Input
              id="webhook-secret"
              type="password"
              value={signingSecret}
              onChange={(e) => onSigningSecretChange(e.target.value)}
              placeholder={
                editing
                  ? t("dialog.secretRotatePlaceholder")
                  : t("dialog.secretPlaceholder")
              }
            />
            {isWeCom ? (
              <p
                data-testid="webhook-wecom-secret-hint"
                className="text-xs text-muted-foreground"
              >
                {t("dialog.wecomSecretHint")}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="webhook-team-scope"
              className="text-sm font-medium text-foreground"
            >
              {t("dialog.teamScopeLabel")}
            </label>
            <select
              id="webhook-team-scope"
              data-testid="webhook-team-scope-select"
              value={teamId}
              onChange={(e) => onTeamIdChange(e.target.value)}
              disabled={submitting}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="">{t("teamScope.global")}</option>
              {teams.map((team) => (
                <option key={team.id} value={String(team.id)}>
                  {team.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {t("dialog.teamScopeHint")}
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">
                {t("dialog.eventsLabel")}
              </p>
              {availableImApprovalEvents.length > 0 ||
              availableDigestEvents.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {availableImApprovalEvents.length > 0 ? (
                    <Button
                      type="button"
                      variant={allImApprovalsSelected ? "secondary" : "outline"}
                      size="xs"
                      data-testid="webhook-quick-im-approvals"
                      disabled={submitting}
                      onClick={() =>
                        handleQuickToggleGroup(availableImApprovalEvents)
                      }
                    >
                      {t("dialog.quickEnableImApprovals")}
                    </Button>
                  ) : null}
                  {availableDigestEvents.length > 0 ? (
                    <Button
                      type="button"
                      variant={allDigestSelected ? "secondary" : "outline"}
                      size="xs"
                      data-testid="webhook-quick-db-digest"
                      disabled={submitting}
                      onClick={() =>
                        handleQuickToggleGroup(availableDigestEvents)
                      }
                    >
                      {t("dialog.quickEnableDbDigest")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {supportedEvents.map((ev) => {
                const desc = eventDescription(ev);
                const isImApproval = imApprovalEventsSet.has(ev);
                const isDigest = digestEventsSet.has(ev);
                return (
                  <label
                    key={ev}
                    data-testid={`webhook-event-option-${ev}`}
                    className="flex items-start gap-2 rounded-md border border-border px-2.5 py-2 text-xs text-foreground"
                  >
                    <input
                      type="checkbox"
                      data-testid={`webhook-event-checkbox-${ev}`}
                      className="mt-0.5 shrink-0"
                      checked={selectedEvents.includes(ev)}
                      onChange={() => onToggleEvent(ev)}
                    />
                    <span className="min-w-0 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-1">
                        <span className="font-medium leading-snug">
                          {eventLabel(ev)}
                        </span>
                        {isImApproval ? (
                          <Badge
                            variant="outline"
                            className="border-primary/35 bg-primary/5 px-1.5 py-0 text-[10px] font-medium text-primary"
                          >
                            {t("dialog.imApprovalBadge")}
                          </Badge>
                        ) : null}
                        {isDigest ? (
                          <Badge
                            variant="outline"
                            className="border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0 text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                          >
                            {t("dialog.digestBadge")}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">
                        {ev}
                      </span>
                      {desc ? (
                        <span className="block text-[11px] leading-snug text-muted-foreground">
                          {desc}
                        </span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => onIsActiveChange(e.target.checked)}
            />
            <span>{t("dialog.activeLabel")}</span>
          </label>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("dialog.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              <StablePendingLabel
                pending={submitting}
                idle={t("dialog.save")}
                pendingLabel={t("dialog.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
