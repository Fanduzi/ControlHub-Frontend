"use client";

import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { listOwnAIExecutions } from "@/services/query-executions";
import type { PersonalExecutionPage, PersonalExecutionSummary } from "@/types/query-execution";
import { PGLockEvidence } from "./pg-lock-evidence";

export function parseAIExecutionId(value: string | null): string | undefined {
  if (value && /^[1-9][0-9]{0,19}$/.test(value) && (value.length < 20 || value <= "18446744073709551615")) {
    return value;
  }
}

type HistoryProps = {
  initialExecutionId?: string;
  activeTargetId?: number;
  canImport?: (record: PersonalExecutionSummary) => boolean;
  onImport?: (record: PersonalExecutionSummary) => void;
};

export function PersonalQueryHistory({ initialExecutionId, activeTargetId, canImport, onImport }: HistoryProps) {
  const t = useTranslations("queryWorkbench.aiHistory");
  const status = useTranslations("queryWorkbench.history.status");
  const locale = useLocale();
  const inputId = useId();
  const [open, setOpen] = useState(initialExecutionId !== undefined);
  const [text, setText] = useState(initialExecutionId ?? "");
  const [invalid, setInvalid] = useState(false);
  const [request, setRequest] = useState<{ executionId?: string; beforeId?: string }>({ executionId: initialExecutionId });
  const [loaded, setLoaded] = useState<{ request: typeof request; page: PersonalExecutionPage | null } | null>(null);
  const current = loaded?.request === request ? loaded : null;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void listOwnAIExecutions(request, controller.signal).then(
      (page) => { if (!controller.signal.aborted) setLoaded({ request, page }); },
      () => { if (!controller.signal.aborted) setLoaded({ request, page: null }); },
    );
    return () => controller.abort();
  }, [open, request]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
      }}
      onOpenChangeComplete={(value) => {
        if (!value) setLoaded(null);
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>{t("title")}</DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="pr-8">
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          const value = text.trim();
          const executionId = parseAIExecutionId(value);
          setInvalid(Boolean(value && !executionId));
          if (!value || executionId) setRequest({ executionId });
        }}>
          <div className="min-w-0 space-y-1">
            <label htmlFor={inputId} className="text-xs font-medium">{t("executionId")}</label>
            <Input id={inputId} value={text} maxLength={20} inputMode="numeric" aria-invalid={invalid || undefined}
              onChange={(event) => { setText(event.target.value); setInvalid(false); }} />
          </div>
          <Button type="submit">{t("find")}</Button>
          {(text || request.beforeId) && <Button type="button" variant="ghost" onClick={() => {
            setText("");
            setInvalid(false);
            setRequest({});
          }}>{t("recent")}</Button>}
        </form>
        {invalid && <p role="alert" className="ch-arrival text-destructive">{t("invalidId")}</p>}
        {current === null ? (
          <div className="space-y-2 py-1">
            <p role="status" className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              {t("loading")}
            </p>
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-9 w-4/5 rounded-md" />
          </div>
        ) : current.page === null ? (
          <div className="ch-arrival flex items-center gap-2">
            <p role="alert" className="text-destructive">{t("error")}</p>
            <Button variant="outline" size="sm" onClick={() => setRequest({ ...request })}>{t("retry")}</Button>
          </div>
        ) : current.page.items.length === 0 ? (
          <p role="status" className="ch-arrival py-3 text-muted-foreground">{t(request.executionId ? "notFound" : "empty")}</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    {(["executionId", "target", "principal", "state", "time", "rows"] as const).map((key) =>
                      <th key={key} scope="col" className="px-2 py-2 font-medium">{t(key)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {current.page.items.map((item) => (
                    <tr key={item.executionId} className="border-b align-top transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 last:border-0">
                      <td className="px-2 py-2 font-mono tabular-nums">
                        {request.executionId ? item.executionId : <button type="button" className="ch-interactive cursor-pointer underline underline-offset-2 hover:text-primary"
                          onClick={() => { setInvalid(false); setText(item.executionId); setRequest({ executionId: item.executionId }); }}>{item.executionId}</button>}
                      </td>
                      <td className="px-2 py-2">
                        <div className="break-words font-medium">{item.targetName || t("unavailableTarget", { id: item.targetId })}</div>
                        <div className="break-all text-xs text-muted-foreground">{[item.engine, item.database, item.schema].filter(Boolean).join(" / ")}</div>
                      </td>
                      <td className="break-words px-2 py-2">{item.principal}</td>
                      <td className="px-2 py-2">{status(item.status)}</td>
                      <td className="px-2 py-2 tabular-nums"><time dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time></td>
                      <td className="px-2 py-2 tabular-nums">{item.rowCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {request.executionId && current.page.items.filter((item) => item.engine.trim().toLowerCase() === "postgresql").map((item) =>
              <PGLockEvidence key={item.executionId} evidence={item.lockEvidence} />)}
            {request.executionId && current.page.items.map((item) => {
              if (item.status !== "success" || !["mysql", "tidb", "postgresql", "clickhouse"].includes(item.engine)) return null;
              if (onImport && canImport?.(item)) return (
                <Button key={item.executionId} type="button" className="justify-self-start" onClick={() => {
                  setOpen(false);
                  onImport(item);
                }}>{t("openSql")}</Button>
              );
              if (activeTargetId !== undefined && activeTargetId !== item.targetId) return (
                <a key={item.executionId} className="justify-self-start underline underline-offset-2"
                  href={`/query?targetId=${item.targetId}&aiExecutionId=${item.executionId}`}>{t("openTarget")}</a>
              );
              return null;
            })}
            {current.page.nextBeforeId && (
              <Button className="justify-self-start" variant="outline" size="sm"
                onClick={() => setRequest({ beforeId: current.page?.nextBeforeId })}>{t("older")}</Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
