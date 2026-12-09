"use client";

import { useRef, useState } from "react";
import { useRouter } from "@/lib/router";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveInvestigation } from "@/services/investigations";
import type { InvestigationVisibility, SaveInvestigationRequest } from "@/types/investigation";

type Props = {
  resourceId: number;
  reviewed: SaveInvestigationRequest["evidence"];
  deployment: string;
  captureToken: string;
};

export function SaveInvestigationForm({ resourceId, reviewed, deployment, captureToken }: Props) {
  const t = useTranslations("pages.resourceDetail.serviceInvestigation.save");
  const session = useOperatorSession();
  const isViewer = session.identity?.role === "viewer";
  const router = useRouter();
  const conclusionRef = useRef<HTMLTextAreaElement>(null);
  const [conclusion, setConclusion] = useState("");
  const [visibility, setVisibility] = useState<InvestigationVisibility>("personal");
  const [executionId, setExecutionId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const conclusionInvalid = Boolean(error && conclusion.trim() === "");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (conclusion.trim() === "") {
      setError(t("conclusionRequired"));
      conclusionRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const run = await saveInvestigation(resourceId, {
        deployment,
        conclusion,
        visibility,
        evidence: reviewed,
        captureToken,
        ...(executionId.trim() === "" ? {} : { executionId: executionId.trim() }),
      });
      router.push(`/investigations/${run.id}`);
    } catch {
      setError(t("failed"));
      setSubmitting(false);
    }
  }

  if (isViewer) {
    return (
      <div
        role="status"
        data-testid="save-investigation-viewer-readonly"
        className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
      >
        {t("viewerReadOnly")}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2 rounded-md border border-border p-3">
      <h3 className="font-semibold">{t("title")}</h3>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
      <label className="block text-sm" htmlFor="investigation-conclusion">
        {t("conclusion")}
      </label>
      <textarea
        ref={conclusionRef}
        id="investigation-conclusion"
        value={conclusion}
        onChange={(event) => {
          setConclusion(event.target.value);
          if (error) {
            setError(null);
          }
        }}
        disabled={submitting}
        aria-invalid={conclusionInvalid || undefined}
        maxLength={2000}
        rows={3}
        className="w-full rounded-md border border-border bg-background p-2 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] ease-[var(--ease-tactile)] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20"
        placeholder={t("conclusionPlaceholder")}
      />
      <label className="block text-sm" htmlFor="investigation-visibility">
        {t("visibility")}
      </label>
      <select
        id="investigation-visibility"
        value={visibility}
        onChange={(event) => setVisibility(event.target.value as InvestigationVisibility)}
        disabled={submitting}
        className="h-9 rounded-md border border-border bg-background px-2 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] ease-[var(--ease-tactile)] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20"
      >
        <option value="personal">{t("visibilityOptions.personal")}</option>
        <option value="shared">{t("visibilityOptions.shared")}</option>
      </select>
      <label className="block text-sm" htmlFor="investigation-execution">
        {t("execution")}
      </label>
      <Input
        id="investigation-execution"
        value={executionId}
        onChange={(event) => setExecutionId(event.target.value)}
        disabled={submitting}
        inputMode="numeric"
        maxLength={20}
        placeholder={t("executionPlaceholder")}
        className="max-w-xs"
      />
      {error ? <p role="alert" className="ch-arrival text-sm text-destructive">{error}</p> : null}
      <Button type="submit" size="sm" disabled={submitting} aria-busy={submitting}>
        <StablePendingLabel pending={submitting} idle={t("submit")} pendingLabel={t("saving")} />
      </Button>
    </form>
  );
}
