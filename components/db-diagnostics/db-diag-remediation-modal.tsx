"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { executeDatabaseRemediation } from "@/services/db-diagnostics";
import {
  getRemediationActionsForEngine,
  isHardTerminationAction,
  type DBDiagEngine,
  type DBDiagSessionItem,
  type DBRemediationAction,
  type DBRemediationActionKind,
} from "@/types/db-diagnostics";
import {
  generateRemediationIdempotencyKey,
  hasValidPgSessionIdentity,
  remediationStatusToneClass,
} from "./db-diag-badges";

export type DBDiagRemediationModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: number;
  resourceName?: string | null;
  engine: DBDiagEngine;
  environmentTier: string | null;
  session: DBDiagSessionItem | null;
  initialMode: "soft" | "hard";
  isAdmin: boolean;
  onCompleted: (action: DBRemediationAction) => void;
};

type SubmitErrorState = {
  message: string;
  code?: string;
  hint?: string;
};

export function DBDiagRemediationModal({
  open,
  onOpenChange,
  resourceId,
  resourceName = null,
  engine,
  environmentTier,
  session,
  initialMode,
  isAdmin,
  onCompleted,
}: DBDiagRemediationModalProps) {
  const t = useTranslations("dbDiagnostics.remediation");
  const tErrors = useTranslations("errors");

  const actions = useMemo(
    () => getRemediationActionsForEngine(engine),
    [engine],
  );
  const stepUpRequired = !environmentTier || environmentTier === "production";

  const [actionKind, setActionKind] = useState<DBRemediationActionKind>(
    actions.soft,
  );
  const [reason, setReason] = useState("");
  const [linkedIncidentId, setLinkedIncidentId] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<SubmitErrorState | null>(null);
  const [result, setResult] = useState<DBRemediationAction | null>(null);
  const openTokenRef = useRef(0);

  const handleToken = session?.observationHandle?.trim() || null;
  const pgIdentityValid =
    engine !== "postgresql" ||
    (session !== null &&
      hasValidPgSessionIdentity(session.sessionId, session.backendStart));
  const canSubmitTarget = Boolean(handleToken) && pgIdentityValid;
  const sessionKey = session
    ? `${session.instance ?? "local"}:${session.sessionId}:${session.backendStart ?? ""}:${handleToken ?? ""}`
    : "";

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    if (!open || !session) {
      setTotpCode("");
      setErrorState(null);
      setResult(null);
      return;
    }
    setActionKind(
      initialMode === "hard" && isAdmin ? actions.hard : actions.soft,
    );
    setReason("");
    setLinkedIncidentId("");
    setTotpCode("");
    setIdempotencyKey(generateRemediationIdempotencyKey(resourceId));
    setErrorState(null);
    setResult(null);
    return () => {
      openTokenRef.current += 1;
    };
  }, [open, resourceId, sessionKey, initialMode, isAdmin, actions, session]);

  if (!session) {
    return null;
  }

  const isHard = isHardTerminationAction(actionKind);
  const trimmedReason = reason.trim();
  const isTerminalOutcome = result !== null;

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmitTarget || !handleToken || isTerminalOutcome || submitting) return;
    setErrorState(null);

    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setErrorState({ message: t("validation.reasonLength") });
      return;
    }

    const trimmedTotp = totpCode.trim();
    if (stepUpRequired && trimmedTotp.length === 0) {
      setErrorState({ message: t("validation.totpRequired") });
      return;
    }
    if (trimmedTotp.length > 0 && !/^\d{6}$/.test(trimmedTotp)) {
      setErrorState({ message: t("validation.totpFormat") });
      return;
    }

    let parsedIncidentId: number | undefined;
    if (linkedIncidentId.trim().length > 0) {
      const candidate = Number(linkedIncidentId.trim());
      if (!Number.isSafeInteger(candidate) || candidate < 1) {
        setErrorState({ message: t("validation.incidentId") });
        return;
      }
      parsedIncidentId = candidate;
    }

    const attemptToken = openTokenRef.current;
    setSubmitting(true);
    try {
      const action = await executeDatabaseRemediation(resourceId, {
        actionKind,
        observationHandle: handleToken,
        reason: trimmedReason,
        idempotencyKey,
        ...(trimmedTotp ? { totpCode: trimmedTotp } : {}),
        ...(parsedIncidentId ? { linkedIncidentId: parsedIncidentId } : {}),
      });
      if (openTokenRef.current !== attemptToken) return;
      // Immediately scrub ephemeral TOTP value from React state after submit.
      setTotpCode("");
      setResult(action);
      onCompleted(action);
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setTotpCode("");
      if (err instanceof ApiError) {
        const message = controlledErrorCopy(tErrors, err);
        let hint: string | undefined;
        if (err.code === "db_session_changed") {
          hint = t("outcomes.staleHint");
        } else if (err.code === "db_remediation_not_found") {
          hint = t("outcomes.notFoundHint");
        } else if (err.code === "db_remediation_handle_invalid") {
          hint = t("outcomes.handleInvalidHint");
        }
        setErrorState({ message, code: err.code, hint });
      } else {
        setErrorState({ message: tErrors("unexpected") });
      }
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="db-diag-remediation-modal"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>{t("modalTitle")}</DialogTitle>
          <DialogDescription>{t("modalDescription")}</DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <p className="font-medium text-foreground">{t("targetSummary")}</p>
          <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            <div><dt className="text-muted-foreground">{t("sessionId")}</dt><dd data-testid="remediation-target-session-id" className="font-mono font-semibold text-foreground">{session.sessionId}</dd></div>
            <div><dt className="text-muted-foreground">{t("dbUser")}</dt><dd className="font-mono text-foreground">{session.dbUser || "—"}</dd></div>
            <div><dt className="text-muted-foreground">{t("host")}</dt><dd className="font-mono text-foreground">{session.host || session.applicationName || "—"}</dd></div>
            <div><dt className="text-muted-foreground">{t("database")}</dt><dd data-testid="remediation-target-database" className="font-mono text-foreground">{session.dbName?.trim() || t("unknownDatabase")}</dd></div>
            <div><dt className="text-muted-foreground">{t("state")}</dt><dd className="text-foreground">{session.state || "—"}</dd></div>
            {session.backendStart ? (
              <div><dt className="text-muted-foreground">{t("backendStart")}</dt><dd data-testid="remediation-target-backend-start" className="font-mono text-foreground">{session.backendStart}</dd></div>
            ) : null}
            {resourceName?.trim() ? (
              <div><dt className="text-muted-foreground">{t("inventoryResource")}</dt><dd data-testid="remediation-target-resource" className="font-mono text-foreground">{resourceName.trim()}</dd></div>
            ) : null}
            {session.instance ? (
              <div><dt className="text-muted-foreground">{t("instance")}</dt><dd className="font-mono text-foreground">{session.instance}</dd></div>
            ) : null}
          </dl>
        </div>

        {!handleToken ? (
          <div
            role="alert"
            data-testid="remediation-handle-missing-alert"
            className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("outcomes.handleInvalidHint")}</span>
          </div>
        ) : null}

        {!pgIdentityValid ? (
          <div
            role="alert"
            data-testid="remediation-identity-invalid-alert"
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("outcomes.pgIdentityInvalidHint")}</span>
          </div>
        ) : null}

        {result ? (
          <div
            role="status"
            data-testid="remediation-outcome-panel"
            data-outcome-status={result.status}
            className={`space-y-2 rounded-lg border p-3.5 text-sm ${
              result.status === "unknown"
                ? "border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                : result.status === "failed"
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {result.status === "unknown" ? (
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                ) : result.status === "failed" ? (
                  <XCircle className="size-4 shrink-0" aria-hidden />
                ) : (
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                )}
                <span>
                  {result.status === "observed_ended"
                    ? t("outcomes.observedEndedTitle")
                    : result.status === "delivered"
                      ? t("outcomes.deliveredTitle")
                      : result.status === "unknown"
                        ? t("outcomes.unknownTitle")
                        : t("outcomes.failedTitle")}
                </span>
              </div>
              <Badge
                variant="outline"
                className={remediationStatusToneClass(result.status)}
              >
                {t(`statuses.${result.status}`)}
              </Badge>
            </div>

            {result.status === "unknown" ? (
              <p
                data-testid="remediation-unknown-warning"
                className="text-xs leading-relaxed"
              >
                {t("outcomes.unknownWarning")}
              </p>
            ) : null}

            {result.outcomeSummary ? (
              <p className="text-xs">{result.outcomeSummary}</p>
            ) : null}
            <p className="font-mono text-[11px] opacity-80">
              {result.actionKey} · {t(`actionKinds.${result.actionKind}`)}
            </p>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                {t("actionKindLabel")}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition-colors ${
                    !isHard
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background"
                  }`}
                >
                  <input
                    type="radio"
                    name="remediation-action-kind"
                    data-testid="remediation-action-soft"
                    checked={actionKind === actions.soft}
                    onChange={() => setActionKind(actions.soft)}
                    disabled={submitting}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="font-semibold text-foreground">
                      {t("softActionTitle")}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {t(`actionKinds.${actions.soft}`)}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {t("softActionHint")}
                    </p>
                  </div>
                </label>

                {isAdmin ? (
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition-colors ${
                      isHard
                        ? "border-destructive bg-destructive/5"
                        : "border-border bg-background"
                    }`}
                  >
                    <input
                      type="radio"
                      name="remediation-action-kind"
                      data-testid="remediation-action-hard"
                      checked={actionKind === actions.hard}
                      onChange={() => setActionKind(actions.hard)}
                      disabled={submitting}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="font-semibold text-destructive">
                        {t("hardActionTitle")}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {t(`actionKinds.${actions.hard}`)}
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        {t("hardActionHint")}
                      </p>
                    </div>
                  </label>
                ) : null}
              </div>

              {isHard ? (
                <div
                  data-testid="remediation-hard-warning"
                  className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{t("hardActionWarning")}</span>
                </div>
              ) : null}
            </fieldset>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="remediation-reason"
                  className="text-sm font-medium text-foreground"
                >
                  {t("reasonLabel")}
                </label>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {t("reasonCount", { count: trimmedReason.length })}
                </span>
              </div>
              <Textarea
                id="remediation-reason"
                data-testid="remediation-reason-input"
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("reasonPlaceholder")}
                disabled={submitting}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <label
                    htmlFor="remediation-totp"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("totpLabel")}
                  </label>
                  <Badge
                    variant={stepUpRequired ? "destructive" : "outline"}
                    data-testid="remediation-totp-policy-badge"
                    className="text-[10px]"
                  >
                    {stepUpRequired
                      ? t("totpRequiredBadge")
                      : t("totpOptionalBadge")}
                  </Badge>
                </div>
                <Input
                  id="remediation-totp"
                  data-testid="remediation-totp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder={t("totpPlaceholder")}
                  className="font-mono tracking-widest"
                  disabled={submitting}
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("totpHint")}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="remediation-incident-id"
                  className="text-sm font-medium text-foreground"
                >
                  {t("linkedIncidentLabel")}
                </label>
                <Input
                  id="remediation-incident-id"
                  data-testid="remediation-incident-input"
                  type="number"
                  min={1}
                  value={linkedIncidentId}
                  onChange={(e) => setLinkedIncidentId(e.target.value)}
                  placeholder={t("linkedIncidentPlaceholder")}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="rounded-md border border-border bg-muted/20 px-3 py-2 text-xs">
              <span className="font-medium text-muted-foreground">
                {t("idempotencyKeyLabel")}:
              </span>{" "}
              <code
                data-testid="remediation-idempotency-key"
                className="font-mono text-foreground"
              >
                {idempotencyKey}
              </code>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {t("idempotencyKeyHint")}
              </p>
            </div>

            {errorState ? (
              <div
                role="alert"
                data-testid="remediation-error-alert"
                data-error-code={errorState.code ?? ""}
                className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                <p className="font-medium">{errorState.message}</p>
                {errorState.hint ? (
                  <p className="text-xs">{errorState.hint}</p>
                ) : null}
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)} disabled={submitting}>
                {t("cancel")}
              </Button>
              <Button type="submit" variant={isHard ? "destructive" : "default"} data-testid="remediation-submit-button" disabled={submitting || !canSubmitTarget}>
                <StablePendingLabel pending={submitting} idle={t("submit")} pendingLabel={t("submitting")} />
              </Button>
            </DialogFooter>
          </form>
        )}

        {result ? (
          <DialogFooter>
            <Button type="button" data-testid="remediation-close-button" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
