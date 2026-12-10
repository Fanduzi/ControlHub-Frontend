"use client";

import { type FormEvent, useState } from "react";
import { Info, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { replaceAdminTeamScopes } from "@/services/teams";
import type { Environment, Owner } from "@/types/settings";
import type { AdminTeam } from "@/types/team";

type ScopeRowDraft = {
  key: number;
  environmentId: string;
  ownerId: string;
};

export type TeamScopesDialogProps = {
  team: AdminTeam | null;
  environments: readonly Environment[];
  owners: readonly Owner[];
  onClose: () => void;
  onSaved: () => void;
};

export function TeamScopesDialog({
  team,
  environments,
  owners,
  onClose,
  onSaved,
}: TeamScopesDialogProps) {
  const t = useTranslations("teamManagement");
  const tErrors = useTranslations("errors");

  const [rows, setRows] = useState<ScopeRowDraft[]>(() =>
    (team?.scopes ?? []).map((scope, index) => ({
      key: index + 1,
      environmentId:
        scope.environmentId !== null ? String(scope.environmentId) : "",
      ownerId: scope.ownerId !== null ? String(scope.ownerId) : "",
    })),
  );
  const [nextKey, setNextKey] = useState(() => (team?.scopes.length ?? 0) + 1);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isArchived = Boolean(team?.archivedAt);

  function addRow() {
    setError(null);
    setRows((prev) => [
      ...prev,
      { key: nextKey, environmentId: "", ownerId: "" },
    ]);
    setNextKey((prev) => prev + 1);
  }

  function removeRow(key: number) {
    setError(null);
    setRows((prev) => prev.filter((row) => row.key !== key));
  }

  function updateRow(
    key: number,
    field: "environmentId" | "ownerId",
    value: string,
  ) {
    setError(null);
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!team) return;
    setError(null);

    const payload = [];
    for (const row of rows) {
      const envId =
        row.environmentId.trim().length > 0 ? Number(row.environmentId) : null;
      const ownerId =
        row.ownerId.trim().length > 0 ? Number(row.ownerId) : null;
      if (envId === null && ownerId === null) {
        setError(t("validation.scopePairRequired"));
        return;
      }
      payload.push({ environmentId: envId, ownerId });
    }

    setSaving(true);
    try {
      await replaceAdminTeamScopes(team.id, { scopes: payload });
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={team !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) onClose();
      }}
    >
      <DialogContent
        data-testid="team-scopes-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {team ? t("scopes.dialogTitle", { name: team.name }) : ""}
          </DialogTitle>
          <DialogDescription>{t("scopes.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
          <p>{t("scopes.logicHint")}</p>
        </div>

        <form
          className="space-y-4"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          {rows.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
              {t("scopes.emptyRules")}
            </p>
          ) : (
            <div className="space-y-2.5">
              {rows.map((row, idx) => (
                <div
                  key={row.key}
                  data-testid={`team-scope-row-${idx}`}
                  className="grid gap-2 rounded-md border border-border bg-muted/15 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor={`scope-env-${row.key}`}
                      className="text-xs font-medium text-foreground"
                    >
                      {t("scopes.environmentLabel")}
                    </label>
                    <select
                      id={`scope-env-${row.key}`}
                      data-testid={`team-scope-env-${idx}`}
                      value={row.environmentId}
                      disabled={saving || isArchived}
                      onChange={(e) =>
                        updateRow(row.key, "environmentId", e.target.value)
                      }
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                    >
                      <option value="">{t("scopes.anyEnvironment")}</option>
                      {environments.map((env) => (
                        <option key={env.id} value={String(env.id)}>
                          {env.name}
                          {env.tier ? ` (${env.tier})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`scope-owner-${row.key}`}
                      className="text-xs font-medium text-foreground"
                    >
                      {t("scopes.ownerLabel")}
                    </label>
                    <select
                      id={`scope-owner-${row.key}`}
                      data-testid={`team-scope-owner-${idx}`}
                      value={row.ownerId}
                      disabled={saving || isArchived}
                      onChange={(e) =>
                        updateRow(row.key, "ownerId", e.target.value)
                      }
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                    >
                      <option value="">{t("scopes.anyOwner")}</option>
                      {owners.map((owner) => (
                        <option key={owner.id} value={String(owner.id)}>
                          {owner.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`team-scope-remove-${idx}`}
                    disabled={saving || isArchived}
                    onClick={() => removeRow(row.key)}
                    className="h-9"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    <span className="sr-only">{t("scopes.removeRule")}</span>
                  </Button>
                </div>
              ))}
            </div>
          )}

          {!isArchived ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="team-scope-add-rule"
              disabled={saving}
              onClick={addRow}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("scopes.addRule")}
            </Button>
          ) : null}

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              {t("actions.cancel")}
            </Button>
            {!isArchived ? (
              <Button
                type="submit"
                data-testid="team-scopes-save"
                disabled={saving}
              >
                <StablePendingLabel
                  pending={saving}
                  idle={t("scopes.saveAction")}
                  pendingLabel={t("actions.saving")}
                />
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
