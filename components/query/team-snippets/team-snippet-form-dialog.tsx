"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus, RefreshCw, X } from "lucide-react";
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
import {
  createTeamSqlSnippet,
  getTeamSqlSnippet,
  updateTeamSqlSnippet,
} from "@/services/team-sql-snippets";
import type { TeamSummary } from "@/types/team";
import {
  MAX_TEAM_SNIPPET_BYTES,
  MAX_TEAM_SNIPPET_TAGS,
  TEAM_SNIPPET_ENGINES,
  TEAM_SNIPPET_TAG_PATTERN,
  type TeamSQLSnippet,
  type TeamSQLSnippetEngine,
} from "@/types/team-sql-snippet";

export type TeamSnippetFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSnippet: TeamSQLSnippet | null;
  defaultEngine?: TeamSQLSnippetEngine;
  defaultStatement?: string;
  teams: readonly TeamSummary[];
  canManageGlobal: boolean;
  onSaved: (snippet: TeamSQLSnippet) => void;
};

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Create / Edit dialog for Governed Team SQL Snippets.
 * Mount keyed on `editingSnippet?.id ?? "new"` so form state always resets cleanly
 * when switching records. Strictly enforces Global Admin gating for `isGlobal`
 * and optimistic `expectedVersion` conflict recovery on edit.
 */
export function TeamSnippetFormDialog({
  open,
  onOpenChange,
  editingSnippet,
  defaultEngine = "mysql",
  defaultStatement = "",
  teams,
  canManageGlobal,
  onSaved,
}: TeamSnippetFormDialogProps) {
  const t = useTranslations("queryWorkbench.teamSnippets.form");
  const tErrors = useTranslations("errors");

  const isEdit = editingSnippet !== null;

  const [name, setName] = useState(editingSnippet?.name ?? "");
  const [description, setDescription] = useState(
    editingSnippet?.description ?? "",
  );
  const [engineType, setEngineType] = useState<TeamSQLSnippetEngine>(
    editingSnippet?.engineType ?? defaultEngine,
  );
  const [statement, setStatement] = useState(
    editingSnippet?.statement ?? defaultStatement,
  );
  const [tags, setTags] = useState<string[]>(editingSnippet?.tags ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [isGlobal, setIsGlobal] = useState(
    canManageGlobal && editingSnippet?.isGlobal === true,
  );
  const [owningTeamId, setOwningTeamId] = useState<string>(
    editingSnippet?.owningTeamId
      ? String(editingSnippet.owningTeamId)
      : teams[0]
        ? String(teams[0].id)
        : "",
  );
  const [expectedVersion, setExpectedVersion] = useState<number>(
    editingSnippet?.version ?? 1,
  );
  const [submitting, setSubmitting] = useState(false);
  const [reloadingLatest, setReloadingLatest] = useState(false);
  const [conflictDetected, setConflictDetected] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const reqGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      reqGenRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    if (!isEdit && !owningTeamId && teams[0]) {
      setOwningTeamId(String(teams[0].id));
    }
  }, [open, isEdit, owningTeamId, teams]);

  useEffect(() => {
    return () => {
      reqGenRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  const effectiveIsGlobal = canManageGlobal && isGlobal;
  const byteCount = useMemo(() => utf8Bytes(statement), [statement]);
  const bytesExceeded = byteCount > MAX_TEAM_SNIPPET_BYTES;

  const canSubmit =
    !submitting &&
    !reloadingLatest &&
    name.trim().length > 0 &&
    statement.trim().length > 0 &&
    !bytesExceeded &&
    (isEdit || effectiveIsGlobal || owningTeamId !== "");

  function addTagFromDraft() {
    const normalized = tagDraft.trim().toLowerCase();
    if (!normalized) return;
    if (
      tags.length >= MAX_TEAM_SNIPPET_TAGS ||
      !TEAM_SNIPPET_TAG_PATTERN.test(normalized)
    ) {
      setTagError(t("tagInvalidError"));
      return;
    }
    if (!tags.includes(normalized)) {
      setTags((prev) => [...prev, normalized]);
    }
    setTagDraft("");
    setTagError(null);
  }

  function removeTag(tagToRemove: string) {
    setTags((prev) => prev.filter((item) => item !== tagToRemove));
    setTagError(null);
  }

  async function handleReloadLatest() {
    if (!editingSnippet) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++reqGenRef.current;
    setReloadingLatest(true);
    setFormError(null);
    try {
      const fresh = await getTeamSqlSnippet(editingSnippet.id, {
        signal: controller.signal,
      });
      if (gen !== reqGenRef.current || controller.signal.aborted) return;
      if (!fresh) {
        setFormError(
          controlledErrorCopy(tErrors, {
            status: 404,
            code: "team_snippet_not_found",
          }),
        );
        return;
      }
      setName(fresh.name);
      setDescription(fresh.description);
      setEngineType(fresh.engineType);
      setStatement(fresh.statement);
      setTags(fresh.tags);
      setExpectedVersion(fresh.version);
      setConflictDetected(false);
    } catch (err) {
      if (gen !== reqGenRef.current || controller.signal.aborted) return;
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (gen === reqGenRef.current) {
        setReloadingLatest(false);
      }
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++reqGenRef.current;

    setSubmitting(true);
    setFormError(null);
    setConflictDetected(false);

    try {
      let saved: TeamSQLSnippet;
      if (isEdit && editingSnippet) {
        saved = await updateTeamSqlSnippet(
          editingSnippet.id,
          {
            expectedVersion,
            name: name.trim(),
            description: description.trim(),
            engineType,
            statement: statement.trim(),
            tags,
          },
          { signal: controller.signal },
        );
      } else {
        const parsedTeamId = effectiveIsGlobal
          ? undefined
          : Number.parseInt(owningTeamId, 10);
        saved = await createTeamSqlSnippet(
          {
            name: name.trim(),
            description: description.trim() || undefined,
            engineType,
            statement: statement.trim(),
            tags,
            // Strictly fail-closed: only global admins can ever send isGlobal: true.
            isGlobal: effectiveIsGlobal,
            ...(!effectiveIsGlobal && parsedTeamId && Number.isInteger(parsedTeamId)
              ? { owningTeamId: parsedTeamId }
              : {}),
          },
          { signal: controller.signal },
        );
      }
      if (gen !== reqGenRef.current || controller.signal.aborted) return;
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      if (gen !== reqGenRef.current || controller.signal.aborted) return;
      if (err instanceof ApiError) {
        if (isEdit && err.code === "team_snippet_conflict") {
          setConflictDetected(true);
        }
        setFormError(controlledErrorCopy(tErrors, err));
      } else {
        setFormError(tErrors("unexpected"));
      }
    } finally {
      if (gen === reqGenRef.current) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="team-snippet-form-dialog"
        className="max-h-[88dvh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("editTitle") : t("createTitle")}
          </DialogTitle>
          <DialogDescription>{t("statementHint")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {conflictDetected ? (
            <div
              role="alert"
              data-testid="team-snippet-conflict-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                {t("conflictBanner")}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="team-snippet-reload-latest"
                disabled={reloadingLatest}
                onClick={() => void handleReloadLatest()}
                className="h-7 px-2 text-xs"
              >
                <RefreshCw className="mr-1 size-3" aria-hidden />
                {t("reloadLatest")}
              </Button>
            </div>
          ) : null}

          {formError ? (
            <div
              role="alert"
              data-testid="team-snippet-form-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {formError}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("nameLabel")}
              </span>
              <Input
                data-testid="team-snippet-name-input"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("namePlaceholder")}
                required
                className="h-8 text-xs"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("engineLabel")}
              </span>
              <select
                data-testid="team-snippet-engine-select"
                aria-label={t("engineLabel")}
                value={engineType}
                onChange={(e) =>
                  setEngineType(e.target.value as TeamSQLSnippetEngine)
                }
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                {TEAM_SNIPPET_ENGINES.map((eng) => (
                  <option key={eng} value={eng}>
                    {eng}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-foreground">
              {t("descriptionLabel")}
            </span>
            <Input
              data-testid="team-snippet-description-input"
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("descriptionPlaceholder")}
              className="h-8 text-xs"
            />
          </label>

          {!isEdit && canManageGlobal ? (
            <div className="space-y-1 rounded-md border border-border bg-muted/20 p-2.5 text-xs">
              <label className="flex items-center gap-2 font-medium text-foreground">
                <input
                  type="checkbox"
                  data-testid="team-snippet-global-toggle"
                  checked={isGlobal}
                  onChange={(e) => setIsGlobal(e.target.checked)}
                />
                <span>{t("isGlobalLabel")}</span>
              </label>
              <p className="text-[11px] text-muted-foreground">
                {t("isGlobalHint")}
              </p>
            </div>
          ) : null}

          {!isEdit && !effectiveIsGlobal ? (
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-foreground">
                {t("teamLabel")}
              </span>
              <select
                data-testid="team-snippet-team-select"
                aria-label={t("teamLabel")}
                value={owningTeamId}
                onChange={(e) => setOwningTeamId(e.target.value)}
                required
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="" disabled>
                  {t("teamPlaceholder")}
                </option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <div className="space-y-1.5 text-xs">
            <span className="font-medium text-foreground">{t("tagsLabel")}</span>
            <div className="flex gap-1.5">
              <Input
                data-testid="team-snippet-tag-input"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTagFromDraft();
                  }
                }}
                placeholder={t("tagInputPlaceholder")}
                className="h-8 flex-1 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="team-snippet-add-tag"
                onClick={addTagFromDraft}
                disabled={tags.length >= MAX_TEAM_SNIPPET_TAGS}
              >
                <Plus className="mr-1 size-3" aria-hidden />
                {t("addTag")}
              </Button>
            </div>
            {tagError ? (
              <p role="alert" className="text-[11px] text-destructive">
                {tagError}
              </p>
            ) : null}
            {tags.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {tags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="secondary"
                    className="gap-1 font-mono text-[10px]"
                  >
                    #{tag}
                    <button
                      type="button"
                      aria-label={t("removeTagAria", { tag })}
                      onClick={() => removeTag(tag)}
                      className="rounded hover:text-destructive"
                    >
                      <X className="size-2.5" aria-hidden />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <label
                htmlFor="team-snippet-sql-textarea"
                className="font-medium text-foreground"
              >
                {t("statementLabel")}
              </label>
              <span
                data-testid="team-snippet-byte-counter"
                className={
                  bytesExceeded
                    ? "font-medium tabular-nums text-destructive"
                    : "tabular-nums text-muted-foreground"
                }
              >
                {t("byteCounter", {
                  bytes: byteCount.toLocaleString(),
                  max: MAX_TEAM_SNIPPET_BYTES.toLocaleString(),
                })}
              </span>
            </div>
            <Textarea
              id="team-snippet-sql-textarea"
              data-testid="team-snippet-statement-input"
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder={t("statementPlaceholder")}
              rows={6}
              required
              className="font-mono text-xs"
            />
            {bytesExceeded ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {t("byteLimitExceeded")}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              data-testid="team-snippet-submit-button"
              disabled={!canSubmit}
            >
              <StablePendingLabel
                pending={submitting}
                idle={isEdit ? t("saveUpdate") : t("saveCreate")}
                pendingLabel={t("saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
