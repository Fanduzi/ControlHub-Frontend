"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError, apiClient } from "@/services/api-client";

type SearchResult = { keys: string[]; truncated: boolean };

export function RedisKeySearch({ targetId, onOpenKey }: { targetId: number; onOpenKey: (key: string) => void }) {
  const t = useTranslations("queryWorkbench.redisKeySearch");
  const tErrors = useTranslations("errors");
  const controller = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [pattern, setPattern] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  function changeOpen(next: boolean) {
    if (!next) {
      controller.current?.abort();
    }
    setOpen(next);
  }

  function resetDialogState() {
    setPending(false);
    setResult(null);
    setError(null);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) resetDialogState();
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
        <form onSubmit={search} className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1.5">
            <span>{t("pattern")}</span>
            <Input autoFocus value={pattern} onChange={(event) => setPattern(event.target.value)} readOnly={pending} maxLength={129} placeholder="order:*" />
          </label>
          <Button type="submit" disabled={pending || !pattern.trim()}>{t("search")}</Button>
        </form>
        {pending && (
          <p role="status" className="ch-arrival inline-flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t("pending")}
          </p>
        )}
        {error && <p role="alert" className="ch-arrival text-destructive">{error}</p>}
        {result && (
          <div className="space-y-2">
            {result.truncated && <p role="status" className="text-muted-foreground">{t("truncated")}</p>}
            {result.keys.length === 0 && <p className="text-muted-foreground">{t("empty")}</p>}
            <ul className="divide-y rounded-md border border-border empty:hidden">
              {result.keys.map((key) => (
                <li key={key}>
                  <button type="button" className="block w-full wrap-anywhere px-3 py-2 text-start font-mono transition-colors duration-[var(--motion-tactile)] hover:bg-muted focus-visible:bg-muted focus-visible:outline-none" aria-label={t("draft", { key })} onClick={() => { changeOpen(false); onOpenKey(key); }}>
                    {key}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
