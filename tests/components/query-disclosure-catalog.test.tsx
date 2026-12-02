import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";

import { QueryDisclosureCatalog } from "@/components/settings/query-disclosure-catalog";
import en from "@/messages/en.json";
import { browseDisclosureCatalog } from "@/services/query-disclosure";
import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import type { DisclosureCatalog } from "@/types/query-disclosure";

vi.mock("@/services/query-disclosure", () => ({ browseDisclosureCatalog: vi.fn() }));

it("preserves bound PostgreSQL identity and ignores a delayed response from the previous connection", async () => {
  const target = buildQueryTarget({ resourceId: 41, connectionContext: { engine: "postgresql" }, connections: ["First", "Orders"].map((database) => ({
    database, defaultSchema: "Ops", enabled: true, environmentPolicy: "non_prod_only", runtime: "secret_resolved",
  })) });
  const read = vi.mocked(browseDisclosureCatalog);
  let release!: (page: DisclosureCatalog) => void;
  read.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const base = { targetId: 41, engine: "postgresql", database: "Orders", schema: "Ops", truncated: false } as const;
  read.mockResolvedValueOnce({ ...base, tables: [{ name: "LiveLedger", comment: "Current orders" }] });
  read.mockResolvedValueOnce({ ...base, tables: [{ name: "LiveLedger", columns: [{ name: "OrderCode", comment: "Order identity", dataType: "text", nullable: false }] }] });
  const select = vi.fn();
  render(<NextIntlClientProvider locale="en" messages={en}>
    <QueryDisclosureCatalog target={target} initiallyOpen initialDatabase="First" policies={[
      { id: 84, targetResourceId: 41, databaseName: "Orders", schemaName: "Other", objectName: "LiveLedger", columnName: "OrderCode", mode: "raw_copy_allowed", createdAt: "", updatedAt: "" },
    ]} onSelect={select} />
  </NextIntlClientProvider>);
  fireEvent.change(screen.getByLabelText("PostgreSQL connection"), { target: { value: "Orders" } });
  const live = await screen.findByRole("button", { name: "LiveLedger" });
  expect(read.mock.calls[0]?.[2].aborted).toBe(true);
  await act(async () => release({ ...base, database: "First", tables: [{ name: "OldLedger" }] }));
  expect(screen.queryByText("OldLedger")).not.toBeInTheDocument();
  fireEvent.click(live);
  const row = within((await screen.findByRole("button", { name: "OrderCode" })).closest("tr")!);
  expect(row.getByText("No policy")).toBeVisible();
  fireEvent.click(row.getByRole("button", { name: "OrderCode" }));
  expect(select).toHaveBeenCalledWith({ targetResourceId: 41, databaseName: "Orders", schemaName: "Ops", objectName: "LiveLedger", columnName: "OrderCode" }, undefined);
});
