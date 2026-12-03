"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api-client";
import { saveInvestigation } from "@/services/investigations";

type Props = {
  resourceId: number;
  deployment: string;
};

export function SaveInvestigationForm({ resourceId, deployment }: Props) {
  const t = useTranslations("pages.resourceDetail.serviceInvestigation.save");
  const router = useRouter();
  const [conclusion, setConclusion] = useState("");
  const [executionId, setExecutionId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (conclusion.trim() === "") {
      setError(t("conclusionRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const run = await saveInvestigation(resourceId, {
        deployment,
        conclusion,
        ...(executionId.trim() === "" ? {} : { executionId: executionId.trim() }),
      });
      router.push(`/investigations/${run.id}`);
    } catch (cause) {
      setError(cause instanceof ApiError ? t("failed") : t("failed"));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2 rounded-md border border-border p-3">
      <h3 className="font-semibold">{t("title")}</h3>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
      <label className="block text-sm" htmlFor="investigation-conclusion">
        {t("conclusion")}
      </label>
      <textarea
        id="investigation-conclusion"
        value={conclusion}
        onChange={(event) => setConclusion(event.target.value)}
        maxLength={2000}
        rows={3}
        className="w-full rounded-md border border-border bg-background p-2 text-sm"
        placeholder={t("conclusionPlaceholder")}
      />
      <label className="block text-sm" htmlFor="investigation-execution">
        {t("execution")}
      </label>
      <Input
        id="investigation-execution"
        value={executionId}
        onChange={(event) => setExecutionId(event.target.value)}
        inputMode="numeric"
        placeholder={t("executionPlaceholder")}
        className="max-w-xs"
      />
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" size="sm" disabled={submitting}>
        {submitting ? t("saving") : t("submit")}
      </Button>
    </form>
  );
}
