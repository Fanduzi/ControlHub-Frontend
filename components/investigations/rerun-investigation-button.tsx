"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { StatusBanner } from "@/components/motion/status-banner";
import { Button } from "@/components/ui/button";
import { rerunInvestigation } from "@/services/investigations";

type Props = {
  runId: number;
};

export function RerunInvestigationButton({ runId }: Props) {
  const t = useTranslations("pages.investigationDetail");
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRerun() {
    setSubmitting(true);
    setError(null);
    try {
      const run = await rerunInvestigation(runId);
      router.push(`/investigations/${run.id}`);
    } catch {
      setError(t("rerunFailed"));
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <Button type="button" size="sm" onClick={handleRerun} disabled={submitting} aria-busy={submitting}>
        <StablePendingLabel pending={submitting} idle={t("rerun")} pendingLabel={t("rerunning")} />
      </Button>
      <p className="text-xs text-muted-foreground">{t("rerunHint")}</p>
      {error ? <StatusBanner variant="error">{error}</StatusBanner> : null}
    </div>
  );
}
