"use client";

import { type FormEvent, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { createAdminTeam, updateAdminTeam } from "@/services/teams";
import type { Owner } from "@/types/settings";
import type { AdminTeam } from "@/types/team";

const TEAM_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type TeamFormDialogProps = {
  open: boolean;
  editing: AdminTeam | null;
  owners: readonly Owner[];
  onOpenChange: (open: boolean) => void;
  onSaved: (team: AdminTeam, created: boolean) => void;
};

export function TeamFormDialog({
  open,
  editing,
  owners,
  onOpenChange,
  onSaved,
}: TeamFormDialogProps) {
  const t = useTranslations("teamManagement");
  const tErrors = useTranslations("errors");

  const [slug, setSlug] = useState(() => editing?.slug ?? "");
  const [name, setName] = useState(() => editing?.name ?? "");
  const [description, setDescription] = useState(
    () => editing?.description ?? "",
  );
  const [ownerIdText, setOwnerIdText] = useState(() =>
    editing?.ownerId !== null && editing?.ownerId !== undefined
      ? String(editing.ownerId)
      : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normalizedSlug = slug.trim().toLowerCase();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    const parsedOwnerId =
      ownerIdText.trim().length > 0 ? Number(ownerIdText.trim()) : null;

    if (!editing && !TEAM_SLUG_RE.test(normalizedSlug)) {
      setError(t("validation.slugInvalid"));
      return;
    }
    if (!trimmedName || trimmedName.length > 120) {
      setError(t("validation.nameRequired"));
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        const updated = await updateAdminTeam(editing.id, {
          name: trimmedName,
          description: trimmedDesc,
          ownerId: parsedOwnerId,
        });
        onSaved(updated, false);
      } else {
        const created = await createAdminTeam({
          slug: normalizedSlug,
          name: trimmedName,
          description: trimmedDesc,
          ownerId: parsedOwnerId,
        });
        onSaved(created, true);
      }
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(controlledErrorCopy(tErrors, err));
      } else {
        setError(tErrors("unavailable"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        data-testid="team-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("form.editTitle") : t("form.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("form.description")}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          <div className="space-y-1.5">
            <label
              htmlFor="team-slug-input"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.slug")}
            </label>
            <Input
              id="team-slug-input"
              data-testid="team-slug-input"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder={t("fields.slugPlaceholder")}
              disabled={submitting || editing !== null}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">
              {t("fields.slugImmutableHint")}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="team-name-input"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.name")}
            </label>
            <Input
              id="team-name-input"
              data-testid="team-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("fields.namePlaceholder")}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="team-description-input"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.description")}
            </label>
            <Textarea
              id="team-description-input"
              data-testid="team-description-input"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("fields.descriptionPlaceholder")}
              disabled={submitting}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="team-owner-select"
              className="text-sm font-medium text-foreground"
            >
              {t("fields.owner")}
            </label>
            <select
              id="team-owner-select"
              data-testid="team-owner-select"
              value={ownerIdText}
              onChange={(e) => setOwnerIdText(e.target.value)}
              disabled={submitting}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="">{t("fields.noOwner")}</option>
              {owners.map((owner) => (
                <option key={owner.id} value={String(owner.id)}>
                  {owner.name} ({owner.email})
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {t("fields.ownerHint")}
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("actions.cancel")}
            </Button>
            <Button
              type="submit"
              data-testid="team-form-submit"
              disabled={submitting}
            >
              <StablePendingLabel
                pending={submitting}
                idle={editing ? t("actions.saveChanges") : t("actions.create")}
                pendingLabel={t("actions.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
