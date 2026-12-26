"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";
import { FolderTree, List, Loader2, Search } from "lucide-react";

import { RedisPrefixTree } from "@/components/query/redis-prefix-tree";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError, apiClient } from "@/services/api-client";

type SearchResult = { keys: string[]; truncated: boolean };
type RedisKeySearchMode = "flat" | "tree";

export function RedisKeySearch({
  targetId,
  allowedCommands,
  onOpenKey,
}: {
  targetId: number;
  allowedCommands?: readonly string[];
  onOpenKey: (key: string, command?: string) => void;
}) {
  const t = useTranslations("queryWorkbench.redisKeySearch");
  const tErrors = useTranslations("errors");
  const controller = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<RedisKeySearchMode>("flat");
  const [pattern, setPattern] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const liveBody = useMemo(
    () => ({ pending, result, error }),
    [pending, result, error],
  );
  const [latchedBody, clearLatchedBody] = useLatchedValue(liveBody, open);

  useEffect(() => () => controller.current?.abort(), []);

  function resetLiveState() {
    controller.current?.abort();
    controller.current = null;
    setPending(false);
    setResult(null);
    setError(null);
  }

  function changeOpen(next: boolean) {
    resetLiveState();
    if (next) {
      clearLatchedBody();
    }
    setOpen(next);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setResult(null);
    setError(null);
    try {
      const params = new URLSearchParams({ pattern: pattern.trim() });
      const response = await apiClient<SearchResult>(`/query-targets/${targetId}/redis/keys?${params}`, { signal: request.signal });
      if (!request.signal.aborted) setResult(response);
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err instanceof ApiError ? controlledErrorCopy(tErrors, err) : t("failure"));
      }
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  const visiblePending = open ? pending : (latchedBody?.pending ?? false);
  const visibleError = open ? error : (latchedBody?.error ?? null);
  const visibleResult = open ? result : (latchedBody?.result ?? null);

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) clearLatchedBody();
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Search className="size-4" aria-hidden />
        {t("title")}
      </DialogTrigger>
      <DialogContent className="max-h-[80dvh] overflow-y-auto sm:max-w-lg">
        <div className="space-y-1 pr-8">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </div>

        <div
          role="group"
          aria-label={t("modeLabel")}
          className="inline-flex w-fit items-center rounded-md border border-border bg-muted/30 p-0.5"
        >
          <Button
            type="button"
            size="sm"
            variant={mode === "flat" ? "secondary" : "ghost"}
            aria-pressed={mode === "flat"}
            data-testid="redis-key-search-mode-flat"
            onClick={() => setMode("flat")}
            className="h-7 gap-1.5 px-2.5 text-xs"
          >
            <List className="size-3.5" aria-hidden />
            {t("modeFlat")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "tree" ? "secondary" : "ghost"}
            aria-pressed={mode === "tree"}
            data-testid="redis-key-search-mode-tree"
            onClick={() => setMode("tree")}
            className="h-7 gap-1.5 px-2.5 text-xs"
          >
            <FolderTree className="size-3.5" aria-hidden />
            {t("modeTree")}
          </Button>
        </div>

        {mode === "tree" ? (
          <RedisPrefixTree
            targetId={targetId}
            active={open && mode === "tree"}
            allowedCommands={allowedCommands}
            onSelectLeaf={(key, command) => {
              if (!open) return;
              changeOpen(false);
              onOpenKey(key, command);
            }}
          />
        ) : (
          <>
            <form onSubmit={search} className="flex items-end gap-2">
              <label className="min-w-0 flex-1 space-y-1.5">
                <span>{t("pattern")}</span>
                <Input autoFocus value={pattern} onChange={(event) => setPattern(event.target.value)} readOnly={pending} maxLength={129} placeholder="order:*" />
              </label>
              <Button type="submit" disabled={!open || pending || !pattern.trim()}>{t("search")}</Button>
            </form>
            {visiblePending && (
              <p role="status" className="ch-arrival inline-flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {t("pending")}
              </p>
            )}
            {visibleError && <p role="alert" className="ch-arrival text-destructive">{visibleError}</p>}
            {visibleResult && (
              <div className="space-y-2">
                {visibleResult.truncated && <p role="status" className="text-muted-foreground">{t("truncated")}</p>}
                {visibleResult.keys.length === 0 && <p className="text-muted-foreground">{t("empty")}</p>}
                <ul className="divide-y rounded-md border border-border empty:hidden">
                  {visibleResult.keys.map((key) => (
                    <li key={key}>
                      <button type="button" disabled={!open} className="block w-full wrap-anywhere px-3 py-2 text-start font-mono transition-colors duration-[var(--motion-tactile)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none" aria-label={t("draft", { key })} onClick={() => { if (!open) return; changeOpen(false); onOpenKey(key); }}>
                        {key}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
