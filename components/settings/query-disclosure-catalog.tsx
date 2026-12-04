"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { browseDisclosureCatalog } from "@/services/query-disclosure";
import type { DisclosureCatalog, DisclosurePolicy, DisclosurePolicyScope } from "@/types/query-disclosure";
import type { QueryTarget } from "@/types/query-target";

type Props = {
  target: QueryTarget;
  initialDatabase?: string;
  initiallyOpen: boolean;
  policies: DisclosurePolicy[] | null;
  onSelect: (scope: DisclosurePolicyScope, policy?: DisclosurePolicy) => void;
};

export function canBrowseDisclosureCatalog(target: QueryTarget): boolean {
  return ["mysql", "postgresql"].includes(target.connectionContext.engine) &&
    ["Development", "Staging"].includes(target.connectionContext.environment);
}

export function QueryDisclosureCatalog({ target, initialDatabase, initiallyOpen, policies, onSelect }: Props) {
  const t = useTranslations("queryDisclosureSettings");
  const headingId = useId();
  const connectionId = useId();
  const postgres = target.connectionContext.engine === "postgresql";
  const connections = (target.connections ?? []).filter((row) => row.enabled && row.runtime === "secret_resolved");
  const [open, setOpen] = useState(initiallyOpen);
  const [database, setDatabase] = useState(initialDatabase ?? (connections.length === 1 ? connections[0]!.database : ""));
  const [page, setPage] = useState(1);
  const [table, setTable] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data: DisclosureCatalog | null }>();
  const validConnection = !postgres || connections.some((row) => row.database === database);
  const key = JSON.stringify([target.resourceId, database, table ?? null, page, retry]);
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (!open || !validConnection) return;
    const controller = new AbortController();
    void browseDisclosureCatalog(target.resourceId, {
      ...(postgres && { database }), ...(table === undefined ? { page } : { table }),
    }, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (data.targetId !== target.resourceId || data.engine !== target.connectionContext.engine ||
        (postgres && (data.database !== database || !data.schema)) ||
        (table !== undefined && (data.tables.length !== 1 || data.tables[0]?.name !== table))) {
        setResult({ key, data: null });
        return;
      }
      setResult({ key, data });
    }, () => { if (!controller.signal.aborted) setResult({ key, data: null }); });
    return () => controller.abort();
  }, [open, validConnection, postgres, database, table, page, key, target.resourceId, target.connectionContext.engine]);

  const data = current?.data;
  const detail = table !== undefined ? data?.tables[0] : undefined;
  const policyByColumn = new Map(
    (policies ?? []).filter((p) => p.targetResourceId === target.resourceId && p.databaseName === data?.database &&
      (p.schemaName ?? "") === (data?.schema ?? "") && p.objectName === table).map((p) => [p.columnName, p]),
  );
  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 id={headingId} className="text-sm font-semibold">{t("catalog.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("catalog.description")}</p>
        </div>
        <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => {
          if (!open) {
            setResult(undefined);
            setRetry((value) => value + 1);
          }
          setOpen(!open);
        }}>
          {t(open ? "catalog.hide" : "catalog.browse")}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "ml-1 size-3.5 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </Button>
      </div>
      <CollapsibleMotion open={open} innerClassName="space-y-3 pt-1">
        {postgres && <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={connectionId} className="text-sm">{t("catalog.connection")}</label>
          <select id={connectionId} value={validConnection ? database : ""} onChange={(event) => {
            setDatabase(event.target.value);
            setTable(undefined);
            setPage(1);
          }} className="max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm">
            <option value="">{t("catalog.chooseConnection")}</option>
            {connections.map((row) => <option key={row.database} value={row.database}>{row.database} / {row.defaultSchema}</option>)}
          </select>
        </div>}
        {!validConnection ? <p role="status" className="text-sm text-muted-foreground">{t("catalog.chooseConnection")}</p>
          : current === null ? <p role="status" className="text-sm text-muted-foreground">{t("catalog.loading")}</p>
          : data === null ? <div className="ch-arrival flex items-center gap-2">
            <p role="alert" className="text-sm text-destructive">{t("catalog.unavailable")}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>{t("catalog.retry")}</Button>
            {table !== undefined && <Button type="button" variant="ghost" size="sm" onClick={() => setTable(undefined)}>{t("catalog.back")}</Button>}
          </div> : data && <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {detail && <Button type="button" size="sm" variant="ghost" onClick={() => setTable(undefined)}>{t("catalog.back")}</Button>}
              <span className="break-all font-mono">{[data.database, data.schema, table].filter(Boolean).join(" / ")}</span>
            </div>
            {detail ? <>
              {detail.comment && <p className="break-words text-sm text-muted-foreground">{detail.comment}</p>}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[30rem] text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground"><tr>
                    <th scope="col" className="px-2 py-2">{t("columnLabel")}</th>
                    <th scope="col" className="px-2 py-2">{t("catalog.comment")}</th>
                    <th scope="col" className="px-2 py-2">{t("catalog.disclosure")}</th>
                  </tr></thead>
                  <tbody>
                    {detail.columns?.map((col) => {
                      const policy = policyByColumn.get(col.name);
                      const mode = policy?.mode;
                      return <tr key={col.name} className="border-b align-top transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 last:border-0">
                        <td className="px-2 py-2"><Button type="button" variant="link" size="sm" className="h-auto max-w-full whitespace-normal break-all p-0 font-mono"
                          disabled={policies === null} onClick={() => onSelect({ targetResourceId: data.targetId, databaseName: data.database,
                            ...(data.schema !== undefined && { schemaName: data.schema }), objectName: detail.name, columnName: col.name }, policy)}>{col.name}</Button>
                          <div className="font-mono text-xs text-muted-foreground">{col.dataType}</div>
                        </td>
                        <td className="max-w-md break-words px-2 py-2 text-muted-foreground">{col.comment}</td>
                        <td className="px-2 py-2">{t(policies === null ? "catalog.policyUnavailable" : mode === "raw_copy_allowed" ? "catalog.mcpEligible" : mode === "masked_no_copy" ? "modeMaskedNoCopy" : "catalog.noPolicy")}</td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              {data.truncated && <p className="text-xs text-muted-foreground">{t("catalog.columnLimit")}</p>}
            </> : <>
              {data.tables.length ? <ul className="divide-y">
                {data.tables.map((item) => <li key={item.name} className="grid gap-1 px-1 py-2 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 sm:grid-cols-[minmax(8rem,1fr)_2fr]">
                  <Button type="button" size="sm" variant="link" className="h-auto justify-self-start whitespace-normal break-all p-0 font-mono" onClick={() => setTable(item.name)}>{item.name}</Button>
                  {item.comment && <span className="break-words text-sm text-muted-foreground">{item.comment}</span>}
                </li>)}
              </ul> : <p role="status" className="text-sm text-muted-foreground">{t("catalog.empty")}</p>}
              {(page > 1 || data.nextPage) && <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>{t("catalog.previous")}</Button>
                <Button type="button" variant="outline" size="sm" disabled={!data.nextPage} onClick={() => { if (data.nextPage) setPage(data.nextPage); }}>{t("catalog.next")}</Button>
              </div>}
            </>}
          </>}
      </CollapsibleMotion>
    </section>
  );
}
