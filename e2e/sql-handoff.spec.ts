import { readFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { apiFetch, getAuthToken } from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import { resolveFixtureIdentity, type FixtureIdentity } from "./harness/fixtures";
import { assertClean, collectConsoleMessages, collectNetworkErrors, takeExpectedConsoleStatusError, takeExpectedNetworkError } from "./harness/console-guards";
import { ensureResultContractFixture } from "./harness/result-contract-fixture";
import { clearAndType, getEditor, openConnectionNavigator } from "./harness/workbench";
import type { QueryExecutionCursorPage } from "../types/query-execution";
import type { AuditEventListResponse } from "../types/audit";

const cases = [
  { engine: "mysql", name: "Local MySQL Query Dev", database: "query_e2e_aux", schema: "" },
  { engine: "postgresql", name: "Local PostgreSQL Query Dev", database: "labdb", schema: "e2e" },
] as const;
const proxy = process.env.CONTROLHUB_API_PROXY_URL ?? "http://localhost:8081";
const ids = ["101", "103"];
const csv = "101,failed\r\n103,failed";

async function operator(browser: Browser, baseURL: string, identity: FixtureIdentity) {
  const context = await browser.newContext({ baseURL, locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const messages = collectConsoleMessages(page);
  const errors = collectNetworkErrors(page);
  const executes: string[] = [];
  const statements: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && /\/query-targets\/\d+\/execute$/.test(path)) executes.push(path);
    if (req.method() === "GET" && /\/executions\/\d+\/statement$/.test(path)) statements.push(path);
  });
  await context.addCookies([{ name: "controlhub.locale", value: "en", url: baseURL }]);
  await loginViaUI(page, identity);
  const session = await page.request.get("/api/operator-session");
  expect(await session.json()).toMatchObject({ email: identity.email, role: "editor" });
  const login = await fetch(`${proxy}/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(identity), redirect: "error",
  });
  expect(login.status).toBe(200);
  const { userId, role } = await login.json() as { userId: number; role: string };
  expect(role).toBe("editor");
  expect(userId).toBeGreaterThan(0);
  return { page, context, userId, messages, errors, executes, statements };
}

async function pickWorksheetCommand(page: Page, name: RegExp) {
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: /command palette/i });
  const choice = palette.getByRole("option", { name });
  await expect(choice).toBeVisible();
  const count = await palette.getByRole("option").count();
  await page.keyboard.press("Home");
  for (let i = 0; i < count && await choice.getAttribute("aria-selected") !== "true"; i++) await page.keyboard.press("ArrowDown");
  await expect(choice).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
}

for (const fixture of cases) {
  test(`${fixture.engine}: another editor reproduces the failed paid orders from worksheet.sql`, async ({ browser, baseURL }, info) => {
    if (!baseURL || !process.env.E2E_RUN_ID || !process.env.PLAYWRIGHT_PROXY_TARGET) throw new Error("Expected an identified worksheet fixture");
    const assembly = await (await fetch(`${proxy}/e2e/assembly`)).json();
    const pin = (await readFile("e2e/backend-fixture.env", "utf8")).match(/^CONTROLHUB_BACKEND_SHA=([a-f0-9]{40})$/m)?.[1];
    expect(pin).toBeTruthy();
    expect(assembly).toMatchObject({ kind: "controlhub-e2e-pg-fixture", pgEntries: true, runId: process.env.E2E_RUN_ID, backendSha: pin });
    const health = await (await fetch(`${proxy}/__health`)).json();
    expect(health).toMatchObject({ runId: assembly.runId, target: process.env.PLAYWRIGHT_PROXY_TARGET });
    const token = await getAuthToken();
    const { items } = await apiFetch<{items: {resourceId: number; displayName: string; availableActions: {run: boolean}}[]}>("/query-targets?pageSize=100", { token });
    const target = items.find((item) => item.displayName === fixture.name);
    if (!target?.availableActions.run) throw new Error(`Expected the runnable ${fixture.engine} fixture target`);
    if (fixture.engine === "mysql") await ensureResultContractFixture(token, target.resourceId);
    const sender = resolveFixtureIdentity("editor");
    const receiver = { email: process.env.E2E_HANDOFF_EMAIL ?? "", password: process.env.E2E_HANDOFF_PASSWORD ?? "" };
    if (!receiver.email.endsWith(".invalid") || !receiver.password || receiver.email === sender.email || receiver.password === sender.password) throw new Error("Provision two independent fixture editors");
    const first = await operator(browser, baseURL, sender);
    const second = await operator(browser, baseURL, receiver);
    const pg = fixture.engine === "postgresql";
    const scope = pg ? fixture.schema : fixture.database;
    const sql = `SELECT order_id, shipment FROM ${scope}.handoff_orders WHERE payment = 'paid' AND shipment = 'failed' ORDER BY order_id`;
    const targetPath = `/query-targets/${target.resourceId}`;
    const historyPath = `/api/proxy${targetPath}/executions?pageSize=100${pg ? "&database=labdb" : ""}`;
    const auditPath = `/audit-events?targetResourceId=${target.resourceId}&eventType=query.executed&pageSize=100`;
    const audit = async () => (await apiFetch<AuditEventListResponse>(auditPath, { token })).items;
    const history = async (page: Page) => {
      const response = await page.request.get(historyPath);
      expect(response.status()).toBe(200);
      return ((await response.json()) as QueryExecutionCursorPage).items;
    };
    async function connect(page: Page) {
      await page.goto("/query");
      const dialog = await openConnectionNavigator(page);
      const item = dialog.getByRole("button", { name: fixture.name, exact: true });
      if (await item.getAttribute("aria-current") === "true") await page.keyboard.press("Escape");
      else await item.click();
      await expect(dialog).toBeHidden();
      if (pg) {
        await page.getByTestId("pg-connection-select").selectOption(fixture.database);
        await page.getByTestId("pg-schema-select").selectOption(fixture.schema);
      }
    }
    async function explicitRun(page: Page, status: number) {
      const reply = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`${targetPath}/execute`));
      await page.getByRole("button", { name: "Run", exact: true }).click();
      const response = await reply;
      expect(response.status()).toBe(status);
      expect(response.request().postDataJSON()).toMatchObject({ statement: sql, ...(pg ? { database: fixture.database, schema: fixture.schema } : {}) });
      return response;
    }
    async function checkAnswer(page: Page) {
      const rows = page.getByRole("grid").locator("tbody tr");
      await expect(rows).toHaveCount(2);
      for (const [index, id] of ids.entries()) await expect(rows.nth(index).getByRole("gridcell")).toHaveText([id, "failed"]);
    }
    try {
      const initialAudits = new Set((await audit()).map((event) => event.id));
      await connect(first.page);
      const tabs = first.page.getByRole("tablist", { name: "Worksheet", exact: true }).getByRole("tab");
      const initialTabs = await tabs.count();
      await pickWorksheetCommand(first.page, /new worksheet for this target/i);
      await expect(tabs).toHaveCount(initialTabs + 1);
      await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
      await expect(getEditor(first.page)).toBeFocused();
      if (pg) {
        await first.page.getByTestId("pg-connection-select").selectOption(fixture.database);
        await first.page.getByTestId("pg-schema-select").selectOption(fixture.schema);
      }
      const saved = first.page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/query-workspace") &&
        response.request().postDataJSON().worksheets.some((sheet: { statement: string; targetResourceId: number }) => sheet.statement === sql && sheet.targetResourceId === target.resourceId));
      await clearAndType(first.page, sql);
      await expect(getEditor(first.page)).toHaveText(sql);
      expect((await saved).status()).toBe(200);
      expect(first.executes).toHaveLength(0);
      const firstExecution = (await (await explicitRun(first.page, 200)).json()).executionId as number;
      await checkAnswer(first.page);
      const cells = first.page.getByRole("grid").getByRole("gridcell");
      await cells.first().click();
      await cells.last().click({ modifiers: ["Shift"] });
      await first.page.getByRole("button", { name: "Copy as CSV", exact: true }).click();
      await expect.poll(() => first.page.evaluate(() => navigator.clipboard.readText())).toBe(csv);
      const [download] = await Promise.all([first.page.waitForEvent("download"), first.page.getByRole("button", { name: "Download SQL draft" }).click()]);
      expect(download.suggestedFilename()).toBe("worksheet.sql");
      await mkdir(info.outputDir, { recursive: true });
      const file = join(info.outputDir, "worksheet.sql");
      await download.saveAs(file);
      const bytes = await readFile(file);
      expect(bytes.equals(Buffer.from(sql))).toBe(true);
      await pickWorksheetCommand(first.page, /open this worksheet's query history/i);
      const search = first.page.getByRole("searchbox", { name: "Search loaded history" });
      await expect(search).toBeFocused();
      await search.fill("handoff_orders");
      await first.page.locator("#section-panel-history").getByRole("button", { name: /handoff_orders/i }).first().click();
      expect(first.statements).toEqual([]);
      await first.page.getByRole("button", { name: "Open in new worksheet" }).click();
      await expect(getEditor(first.page)).toHaveText(sql);
      expect(first.statements).toEqual([`/api/proxy${targetPath}/executions/${firstExecution}/statement`]);
      expect(first.executes).toHaveLength(1);
      const firstEvents = (await audit()).filter((event) => !initialAudits.has(event.id));
      expect(firstEvents).toHaveLength(1);
      const [firstAudit] = firstEvents;
      expect(firstAudit).toMatchObject({ result: "success", targetResourceId: target.resourceId, actorUserId: first.userId, actor: { kind: "user" } });

      await connect(second.page);
      const open = second.page.waitForEvent("filechooser");
      await second.page.getByRole("button", { name: "Open SQL file", exact: true }).click();
      await (await open).setFiles(file);
      await expect(getEditor(second.page)).toHaveText(sql);
      expect(second.executes).toHaveLength(0);
      const secondExecution = (await (await explicitRun(second.page, 200)).json()).executionId as number;
      await checkAnswer(second.page);
      expect(secondExecution).not.toBe(firstExecution);
      expect(second.statements).toEqual([]);
      const auditAfterPair = (await audit()).filter((event) => !initialAudits.has(event.id));
      expect(auditAfterPair).toHaveLength(2);
      const secondAudit = auditAfterPair.find((event) => event.id !== firstAudit.id)!;
      expect(secondAudit).toMatchObject({ result: "success", targetResourceId: target.resourceId, actorUserId: second.userId, actor: { kind: "user" } });
      expect(second.userId).not.toBe(first.userId);
      for (const [actor, own, other] of [[first, firstExecution, secondExecution], [second, secondExecution, firstExecution]] as const) {
        const records = await history(actor.page);
        expect(records.find((record) => record.id === own)).toMatchObject({ status: "success", canRestore: true, rowCount: 2, engine: fixture.engine });
        expect(records.some((record) => record.id === other)).toBe(false);
        expect((await actor.page.request.get("/api/proxy/audit-events")).status()).toBe(403);
      }
      // Missing column policy refuses the same imported SQL on the next explicit Run.
      const policy = { targetResourceId: target.resourceId, databaseName: fixture.database, schemaName: fixture.schema, objectName: "handoff_orders", columnName: "shipment" };
      const params = new URLSearchParams({ ...policy, targetResourceId: String(policy.targetResourceId) });
      await apiFetch(`/query-disclosure-policies?${params}`, { token, method: "DELETE" });
      try {
        const before = new Set((await history(second.page)).map((record) => record.id));
        const priorClipboard = "receiver's saved evidence";
        await second.page.evaluate((text) => navigator.clipboard.writeText(text), priorClipboard);
        const denied = await explicitRun(second.page, 403);
        const deniedBody = await denied.json();
        expect(deniedBody.error).toBe("query_result_disclosure_blocked");
        expect(deniedBody).not.toHaveProperty("rows");
        await expect(second.page.getByText(/blocked by result disclosure policy/i).first()).toBeVisible();
        await expect(second.page.getByRole("grid")).toHaveCount(0);
        await expect(second.page.getByRole("button", { name: "Copy as CSV" })).toHaveCount(0);
        expect(await second.page.evaluate(() => navigator.clipboard.readText())).toBe(priorClipboard);
        const rejected = (await history(second.page)).filter((record) => !before.has(record.id));
        expect(rejected).toHaveLength(1);
        expect(rejected[0]).toMatchObject({ status: "rejected", canRestore: false, errorCode: "query_result_disclosure_blocked" });
        const deniedAudit = (await audit()).filter((event) => !initialAudits.has(event.id) && !auditAfterPair.some((seen) => seen.id === event.id));
        expect(deniedAudit).toHaveLength(1);
        expect(deniedAudit[0]).toMatchObject({ result: "validation_failed", actorUserId: secondAudit.actorUserId });
        expect(first.executes).toHaveLength(1);
        expect(second.executes).toHaveLength(2);
        assertClean(first.messages, first.errors);
        assertClean(takeExpectedConsoleStatusError(second.messages, 403), takeExpectedNetworkError(second.errors, { method: "POST", url: denied.url(), status: 403 }));
        console.log(JSON.stringify({ engine: fixture.engine, target: target.resourceId, answer: ids, fileSHA256: createHash("sha256").update(bytes).digest("hex"), actors: [firstAudit.actorUserId, secondAudit.actorUserId], executions: [firstExecution, secondExecution, rejected[0].id], audits: [firstAudit.id, secondAudit.id, deniedAudit[0].id], executeCounts: [first.executes.length, second.executes.length], denied: denied.status() }));
      } finally {
        await apiFetch("/query-disclosure-policies", { token, method: "POST", body: JSON.stringify({ ...policy, mode: "raw_copy_allowed" }) });
      }
    } finally {
      await first.context.close();
      await second.context.close();
    }
  });
}
