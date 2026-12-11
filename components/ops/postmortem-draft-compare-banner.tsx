"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  FileDiff,
  Lock,
  Trash2,
  Upload,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type PostmortemContentFields = {
  summary?: string | null;
  rootCause?: string | null;
  actionItems?: string | null;
};

export type PersonalPostmortemDraft = PostmortemContentFields & {
  updatedAt?: string | null;
  viaMachinePrincipal?: boolean;
  machinePrincipalLabel?: string | null;
};

export type PostmortemSectionKey = "summary" | "rootCause" | "actionItems";

export type PostmortemSectionDiffStatus =
  | "added"
  | "modified"
  | "removed"
  | "unchanged";

export type PostmortemSectionDiff = {
  key: PostmortemSectionKey;
  sharedText: string;
  draftText: string;
  status: PostmortemSectionDiffStatus;
};

export type PostmortemDraftCompareBannerProps = {
  draft: PersonalPostmortemDraft;
  sharedPostmortem?: PostmortemContentFields | null;
  onPromote?: () => void | Promise<void>;
  onDiscard?: () => void | Promise<void>;
  promoting?: boolean;
  discarding?: boolean;
  canPromote?: boolean;
  defaultExpanded?: boolean;
  className?: string;
  testId?: string;
};

const SECTION_KEYS: readonly PostmortemSectionKey[] = [
  "summary",
  "rootCause",
  "actionItems",
];

function normalizeFieldText(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

/**
 * Computes structured section-level diffs between the current shared
 * postmortem and a user's private personal/BYOA postmortem draft.
 */
export function computePostmortemSectionDiffs(
  draft: PostmortemContentFields,
  shared?: PostmortemContentFields | null,
): PostmortemSectionDiff[] {
  return SECTION_KEYS.map((key) => {
    const sharedText = normalizeFieldText(shared?.[key]);
    const draftText = normalizeFieldText(draft[key]);

    let status: PostmortemSectionDiffStatus;
    if (sharedText === draftText) {
      status = "unchanged";
    } else if (sharedText.length === 0 && draftText.length > 0) {
      status = "added";
    } else if (sharedText.length > 0 && draftText.length === 0) {
      status = "removed";
    } else {
      status = "modified";
    }

    return {
      key,
      sharedText,
      draftText,
      status,
    };
  });
}

function formatSafeUpdatedAt(
  updatedAt: string | null | undefined,
  locale: AppLocale,
): string | null {
  if (!updatedAt || !Number.isFinite(Date.parse(updatedAt))) {
    return null;
  }
  try {
    return formatDateTime(updatedAt, locale);
  } catch {
    return updatedAt;
  }
}

const DIFF_STATUS_STYLES: Record<PostmortemSectionDiffStatus, string> = {
  added:
    "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  modified:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  removed:
    "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300",
  unchanged: "border-border bg-muted text-muted-foreground",
};

/**
 * Collapsible side-by-side comparison banner for a private BYOA / Personal
 * Postmortem Draft against the shared Incident Postmortem.
 * Renders all draft and shared fields strictly as escaped React text nodes
 * (never injecting raw HTML) with explicit human-confirmed Promote / Discard
 * controls using `StablePendingLabel`.
 */
export function PostmortemDraftCompareBanner({
  draft,
  sharedPostmortem,
  onPromote,
  onDiscard,
  promoting = false,
  discarding = false,
  canPromote = true,
  defaultExpanded = true,
  className,
  testId = "postmortem-draft-compare-banner",
}: PostmortemDraftCompareBannerProps) {
  const t = useTranslations("ops.postmortemDraft");
  const localeValue = useLocale();
  const locale: AppLocale = isAppLocale(localeValue)
    ? localeValue
    : DEFAULT_LOCALE;
  const diffPanelId = useId();

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [internalPromoting, setInternalPromoting] = useState(false);
  const [internalDiscarding, setInternalDiscarding] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const diffs = useMemo(
    () => computePostmortemSectionDiffs(draft, sharedPostmortem),
    [draft, sharedPostmortem],
  );
  const changedCount = useMemo(
    () => diffs.filter((item) => item.status !== "unchanged").length,
    [diffs],
  );
  const formattedUpdatedAt = useMemo(
    () => formatSafeUpdatedAt(draft.updatedAt, locale),
    [draft.updatedAt, locale],
  );

  const isPromoting = promoting || internalPromoting;
  const isDiscarding = discarding || internalDiscarding;
  const isBusy = isPromoting || isDiscarding;

  async function handlePromote() {
    if (isBusy || !canPromote || !onPromote) return;
    setInternalPromoting(true);
    try {
      await onPromote();
    } catch {
      // Caller owns error presentation.
    } finally {
      if (mountedRef.current) {
        setInternalPromoting(false);
      }
    }
  }

  async function handleDiscard() {
    if (isBusy || !onDiscard) return;
    setInternalDiscarding(true);
    try {
      await onDiscard();
    } catch {
      // Caller owns error presentation.
    } finally {
      if (mountedRef.current) {
        setInternalDiscarding(false);
      }
    }
  }

  const machineLabel = draft.machinePrincipalLabel?.trim();

  return (
    <section
      data-testid={testId}
      data-expanded={expanded ? "true" : "false"}
      aria-label={t("title")}
      className={cn(
        "space-y-3 rounded-xl border border-amber-500/35 border-l-2 border-l-amber-500 bg-card p-4 text-card-foreground shadow-2xs",
        className,
      )}
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FileDiff
              className="size-4 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <h3 className="text-sm font-semibold text-foreground">
              {t("title")}
            </h3>

            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Lock className="size-3 shrink-0" aria-hidden="true" />
              {t("privateBadge")}
            </span>

            {draft.viaMachinePrincipal ? (
              <span
                data-testid="postmortem-draft-machine-badge"
                className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary"
              >
                <Bot className="size-3 shrink-0" aria-hidden="true" />
                {machineLabel
                  ? t("viaMachinePrincipalNamed", { principal: machineLabel })
                  : t("viaMachinePrincipal")}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span data-testid="postmortem-draft-change-summary">
              {changedCount > 0
                ? t("changedSummary", {
                    changed: changedCount,
                    total: diffs.length,
                  })
                : t("noChangesSummary")}
            </span>
            {formattedUpdatedAt ? (
              <span
                data-testid="postmortem-draft-updated-at"
                className="font-mono text-[11px]"
              >
                {t("updatedAt", { time: formattedUpdatedAt })}
              </span>
            ) : null}
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          aria-controls={diffPanelId}
          data-testid="postmortem-draft-toggle-diff"
          onClick={() => setExpanded((prev) => !prev)}
          className="w-fit shrink-0 text-muted-foreground hover:text-foreground"
        >
          {expanded ? (
            <>
              <ChevronUp className="size-3.5" aria-hidden="true" />
              <span>{t("hideComparison")}</span>
            </>
          ) : (
            <>
              <ChevronDown className="size-3.5" aria-hidden="true" />
              <span>{t("showComparison")}</span>
            </>
          )}
        </Button>
      </div>

      {expanded ? (
        <div
          id={diffPanelId}
          data-testid="postmortem-draft-diff-panel"
          className="space-y-3"
        >
          {diffs.map((section) => {
            const isChanged = section.status !== "unchanged";
            return (
              <div
                key={section.key}
                data-testid={`postmortem-diff-section-${section.key}`}
                data-diff-status={section.status}
                className="overflow-hidden rounded-lg border border-border bg-background/60"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3 py-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {t(`sections.${section.key}`)}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium",
                      DIFF_STATUS_STYLES[section.status],
                    )}
                  >
                    {t(`diffStatus.${section.status}`)}
                  </span>
                </div>

                <div className="grid grid-cols-1 divide-y divide-border/70 md:grid-cols-2 md:divide-x md:divide-y-0">
                  <div
                    data-testid={`postmortem-diff-shared-${section.key}`}
                    className="space-y-1 p-3"
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {t("sharedColumn")}
                    </p>
                    {section.sharedText ? (
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
                        {section.sharedText}
                      </p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        {t("emptyValue")}
                      </p>
                    )}
                  </div>

                  <div
                    data-testid={`postmortem-diff-draft-${section.key}`}
                    className={cn(
                      "space-y-1 p-3",
                      isChanged && "bg-amber-500/[0.04]",
                    )}
                  >
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {t("draftColumn")}
                    </p>
                    {section.draftText ? (
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground">
                        {section.draftText}
                      </p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        {t("emptyValue")}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="flex flex-col gap-2 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {t("humanActionNotice")}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy || !onDiscard}
            data-testid="postmortem-draft-discard"
            onClick={() => void handleDiscard()}
          >
            <StablePendingLabel
              pending={isDiscarding}
              idle={
                <>
                  <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("discardButton")}</span>
                </>
              }
              pendingLabel={t("discarding")}
            />
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={isBusy || !canPromote || !onPromote}
            data-testid="postmortem-draft-promote"
            onClick={() => void handlePromote()}
          >
            <StablePendingLabel
              pending={isPromoting}
              idle={
                <>
                  <Upload className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("promoteButton")}</span>
                </>
              }
              pendingLabel={t("promoting")}
            />
          </Button>
        </div>
      </div>
    </section>
  );
}
