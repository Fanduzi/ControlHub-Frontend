"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";
import { Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { catalogReadinessLabel } from "@/lib/query-target-display";
import { getObjectDetails, searchSchemaCatalog } from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import type { ObjectDetailResponse, SchemaCatalogMatch, SchemaCatalogSearchResponse } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";

type Props = {
  readonly environmentId?: number;
  readonly onSelect: (target: QueryTarget, detail: ObjectDetailResponse, trigger: HTMLButtonElement | null) => void;
};

export function QueryCatalogSearch({ environmentId, onSelect }: Props) {
  const t = useTranslations("queryWorkbench.catalogSearch");
  const tWorkbench = useTranslations("queryWorkbench");
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const selected = useRef<{ target: QueryTarget; detail: ObjectDetailResponse } | null>(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [result, setResult] = useState<SchemaCatalogSearchResponse | null>(null);
  const [pending, setPending] = useState<"search" | "open" | null>(null);
  const [error, setError] = useState<"error" | "openError" | null>(null);
  const liveBody = useMemo(
    () => ({ pending, result, error }),
    [pending, result, error],
  );
  const [latchedBody, clearLatchedBody] = useLatchedValue(liveBody, open);
  const termTooLong = Array.from(term.trim()).length > 128;

  useEffect(() => () => {
    request.current?.abort();
    selected.current = null;
  }, []);

  function resetLiveState() {
    request.current?.abort();
    request.current = null;
    setPending(null);
    setResult(null);
    setError(null);
  }

  function close() {
    resetLiveState();
    setOpen(false);
  }

  function openDialog() {
    resetLiveState();
    selected.current = null;
    clearLatchedBody();
    setOpen(true);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open) return;
    const query = term.trim();
    if (!query || termTooLong) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setResult(null);
    setPending("search");
    try {
      const response = await searchSchemaCatalog(query, environmentId, controller.signal);
      if (!controller.signal.aborted) setResult(response);
    } catch {
      if (!controller.signal.aborted) setError("error");
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  }

  async function choose(match: SchemaCatalogMatch) {
    if (!open || pending !== null) return;
    request.current?.abort();
    selected.current = null;
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setPending("open");
    try {
      const { items } = await getQueryTargets({ targetId: match.targetId, environmentId }, { signal: controller.signal });
      const target = items.find((item) => item.resourceId === match.targetId);
      if (!target?.availableActions.run) throw new Error("target unavailable");
      const detail = await getObjectDetails(match.targetId, {
        database: match.database, schema: match.schema, name: match.object,
        kind: match.kind, refresh: true, signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        selected.current = { target, detail };
        close();
      }
    } catch {
      if (!controller.signal.aborted) setError("openError");
    } finally {
      if (!controller.signal.aborted) setPending(null);
    }
  }

  const visiblePending = open ? pending : (latchedBody?.pending ?? null);
  const visibleError = open ? error : (latchedBody?.error ?? null);
  const visibleResult = open ? result : (latchedBody?.result ?? null);

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => value ? openDialog() : close()}
      onOpenChangeComplete={(value) => {
        if (!value) {
          clearLatchedBody();
          if (selected.current) {
            const { target, detail } = selected.current;
            selected.current = null;
            onSelect(target, detail, trigger.current);
          }
        }
      }}
    >
      <DialogTrigger render={<Button ref={trigger} variant="ghost" size="sm" className="h-7 px-2" />} aria-label={t("title")}>
        <Search aria-hidden className="size-4" />
        <span className="hidden md:inline">{t("title")}</span>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <div className="space-y-1 pr-8">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </div>
        <form onSubmit={search} className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1.5 text-sm">
            <span>{t("label")}</span>
            <Input value={term} onChange={(event) => setTerm(event.target.value)} maxLength={256} aria-invalid={termTooLong} readOnly={pending !== null} autoFocus />
          </label>
          <Button type="submit" disabled={!open || !term.trim() || termTooLong || pending !== null}>{t("submit")}</Button>
        </form>
        {termTooLong && <p role="status" className="ch-arrival text-muted-foreground">{t("termTooLong")}</p>}
        {visiblePending && (
          <p role="status" className="ch-arrival inline-flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t(visiblePending === "search" ? "pending" : "opening")}
          </p>
        )}
        {visibleError && <p role="alert" className="ch-arrival text-destructive">{t(visibleError)}</p>}
        {visibleResult && (
          <div className="space-y-3">
            {visibleResult.truncated && <p role="status" className="tabular-nums text-muted-foreground">{t("truncated", { checked: visibleResult.targetsChecked, limit: visibleResult.targetLimit })}</p>}
            {visibleResult.items.length === 0 && <p className="text-muted-foreground">{t("noMatches")}</p>}
            <ul className="divide-y divide-border rounded-md border empty:hidden">
              {visibleResult.items.map((match) => {
                const name = [match.database, match.schema, match.object, match.column].filter(Boolean).join(".");
                return (
                  <li key={JSON.stringify([match.targetId, match.database, match.schema, match.object, match.column])}>
                    <button type="button" disabled={!open || pending !== null} onClick={() => void choose(match)} className="block w-full space-y-0.5 px-3 py-2 text-start transition-colors duration-[var(--motion-tactile)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                      <span className="block wrap-anywhere font-mono text-sm">{name}</span>
                      <span className="block text-xs text-muted-foreground">{[match.displayName, match.engine, match.environment, catalogReadinessLabel(tWorkbench, match.readiness)].join(" · ")}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {visibleResult.skipped.length > 0 && (
              <details className="text-sm text-muted-foreground">
                <summary className="cursor-pointer tabular-nums transition-colors hover:text-foreground">{t("skipped")} ({visibleResult.skipped.length})</summary>
                <ul className="mt-2 space-y-1 pl-3">
                  {visibleResult.skipped.map((item) => <li key={JSON.stringify([item.targetId, item.database])}>{[item.displayName, item.database, t(item.reason)].filter(Boolean).join(" · ")}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
