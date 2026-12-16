import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";

import { checkBackendHealth } from "./harness/backend-health";
import { apiFetch, getAuthToken } from "./api.helpers";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  type ConsoleMessage,
} from "./harness/console-guards";
import { ensureResultContractFixture } from "./harness/result-contract-fixture";
import {
  clearAndType,
  ensureReadyTargetSelected,
  openQueryWorkbench,
} from "./harness/workbench";

const FIXTURE_DIAGNOSTIC =
  "Run: make query-e2e-mysql-up && seed-query-dev-target";

const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  "http://localhost:3100";

let readyTargetDisplayName: string | null = null;
let readyTargetResourceId: number | null = null;
let fixtureAdminToken: string | null = null;

test.beforeAll(async () => {
  await checkBackendHealth();

  const token = await getAuthToken();
  fixtureAdminToken = token;

  const targetsRes = await fetch(`${PROBE_API_BASE}/query-targets`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!targetsRes.ok) {
    throw new Error(
      `Fixture readiness probe failed: GET /query-targets returned ${targetsRes.status}. ${FIXTURE_DIAGNOSTIC}`,
    );
  }
  const targetsBody = (await targetsRes.json()) as {
    items?: Array<{
      resourceId: number;
      displayName?: string;
      availableActions?: { run?: boolean };
    }>;
  };
  const readyTarget = (targetsBody.items ?? []).find(
    (target) => target.availableActions?.run === true && target.displayName,
  );
  if (!readyTarget?.displayName) {
    throw new Error(
      `Fixture readiness probe failed: no runnable query target. ${FIXTURE_DIAGNOSTIC}`,
    );
  }
  readyTargetDisplayName = readyTarget.displayName;
  readyTargetResourceId = readyTarget.resourceId;

  await ensureResultContractFixture(token, readyTarget.resourceId);
});

test.beforeEach(async () => {
  if (fixtureAdminToken === null) throw new Error("E2E fixture admin token is unavailable");
  const token = fixtureAdminToken;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const workspace = await apiFetch<{ worksheets: unknown[]; version: number }>(
      "/query-workspace",
      { token },
    );
    if (workspace.worksheets.length === 0) return;
    try {
      await apiFetch("/query-workspace", {
        method: "PUT",
        token,
        body: JSON.stringify({ expectedVersion: workspace.version, worksheets: [] }),
      });
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes("query_workspace_conflict") || attempt === 4) {
        throw err;
      }
    }
  }
});

async function openReady(page: Page): Promise<void> {
  await openQueryWorkbench(page);
  if (readyTargetDisplayName === null || readyTargetResourceId === null) {
    throw new Error(`ready fixture target unresolved. ${FIXTURE_DIAGNOSTIC}`);
  }
  await ensureReadyTargetSelected(
    page,
    readyTargetDisplayName,
    readyTargetResourceId,
  );
}

async function runSql(page: Page, sql: string): Promise<PlaywrightRequest> {
  await clearAndType(page, sql);
  const responsePromise = page.waitForResponse(
    (res) =>
      res.request().method() === "POST" &&
      /\/query-targets\/\d+\/execute$/.test(new URL(res.url()).pathname) &&
      res.ok(),
    { timeout: 15_000 },
  );
  await page.getByRole("button", { name: /^(run|执行)$/i }).click();
  const res = await responsePromise;
  const payload = (await res.json()) as { executionId?: string | number };
  if (
    (typeof payload.executionId === "string" ||
      typeof payload.executionId === "number") &&
    String(payload.executionId).length > 0
  ) {
    await expect(
      page.getByText(`Execution ${payload.executionId}`, { exact: false }),
    ).toBeVisible({
      timeout: 15_000,
    });
  }
  await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });
  return res.request();
}

test.describe("M16 Query Workbench Daily-Driver Ergonomics", () => {
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  test.beforeEach(async ({ page }) => {
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [/Fast Refresh/, /HMR/, /Download the React DevTools/],
      allowedWarnings: [/was preloaded using link preload but not used/],
    });
    networkErrors = collectNetworkErrors(page);
    await page.context().addCookies([
      { name: "controlhub.locale", value: "en", domain: "localhost", path: "/" },
    ]);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      await page.screenshot({
        path: `query-ergonomics-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`,
        fullPage: true,
      });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("auto-fits column widths and hides only genuine all-NULL columns without altering export", async ({
    page,
  }) => {
    await openReady(page);

    // id = 7 has pad = NULL (copyable) and secret = [MASKED] (non-copyable).
    await runSql(
      page,
      "select id, pad, secret, note from query_e2e_aux.t13_cells where id = 7",
    );

    const grid = page.getByRole("grid");
    const idHeader = grid.getByRole("columnheader", { name: "id", exact: true });
    await expect(idHeader).toHaveAttribute("aria-description", "Width: 160px");
    await idHeader.getByTestId("result-column-resize").dblclick();
    await expect(idHeader).toHaveAttribute("aria-description", "Width: 104px");

    await page.getByRole("button", { name: "Visible columns" }).click();
    const hideAllNull = page.getByTestId("hide-all-null-columns");
    await expect(hideAllNull).toBeEnabled();
    await hideAllNull.click();

    await expect(grid.getByRole("columnheader", { name: "pad", exact: true })).toHaveCount(0);
    await expect(grid.getByRole("columnheader", { name: "secret", exact: true })).toBeVisible();
    await expect(grid.getByRole("columnheader", { name: "note", exact: true })).toBeVisible();

    // Clean exportable query: hiding the all-NULL column leaves whole-page JSON export intact.
    await runSql(
      page,
      "select id, pad, note from query_e2e_aux.t13_cells where id = 7",
    );
    await page.getByRole("button", { name: "Visible columns" }).click();
    await page.getByTestId("hide-all-null-columns").click();
    await expect(grid.getByRole("columnheader", { name: "pad", exact: true })).toHaveCount(0);

    const downloadPromise = page.waitForEvent("download", { timeout: 10_000 });
    await page.getByTestId("export-json").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    if (!downloadPath) throw new Error("download produced no file path");
    const fs = await import("node:fs/promises");
    const exported = JSON.parse(await fs.readFile(downloadPath, "utf8")) as {
      columns: string[];
      rows: unknown[][];
    };
    expect(exported).toEqual({
      columns: ["id", "pad", "note"],
      rows: [["7", null, "sql-null"]],
    });

    // Auto-fit widens a column containing a long JSON payload beyond the 160px default.
    await runSql(
      page,
      "select id, pad, note from query_e2e_aux.t13_cells where id = 11",
    );
    const padHeader = grid.getByRole("columnheader", { name: "pad", exact: true });
    await expect(padHeader).toHaveAttribute("aria-description", "Width: 160px");
    await page.getByRole("button", { name: "Visible columns" }).click();
    await page.getByTestId("auto-fit-columns").click();
    await expect
      .poll(async () => {
        const desc = await padHeader.getAttribute("aria-description");
        return Number(desc?.match(/Width: (\d+)px/)?.[1] ?? 0);
      })
      .toBeGreaterThan(240);
  });

  test("persists row density across reload and supports transposed view with cell viewer search and copy", async ({
    page,
  }) => {
    await openReady(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());

    const sql =
      "select id, pad, note, secret from query_e2e_aux.t13_cells where id in (2, 7, 11) order by id";
    const workspaceSaved = page.waitForResponse(
      (res) =>
        res.request().method() === "PUT" &&
        res.url().endsWith("/query-workspace") &&
        (res.request().postData() ?? "").includes("t13_cells") &&
        res.ok(),
    );
    await runSql(page, sql);
    await workspaceSaved;

    const densitySelect = page.getByTestId("result-density-select");
    await expect(densitySelect).toHaveValue("default");
    await densitySelect.selectOption("compact");
    await expect(page.locator('[data-density="compact"]')).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: /^(run|执行)$/i })).toBeEnabled({
      timeout: 15_000,
    });
    await runSql(page, sql);
    await expect(page.getByTestId("result-density-select")).toHaveValue("compact");
    await expect(page.locator('[data-density="compact"]')).toBeVisible();

    // Switch to transposed record view.
    const transposeToggle = page.getByTestId("toggle-transpose-view");
    await transposeToggle.click();
    await expect(transposeToggle).toHaveAttribute("aria-pressed", "true");
    const transposedGrid = page.getByTestId("result-transposed-grid");
    await expect(transposedGrid).toBeVisible();
    await expect(transposedGrid.getByRole("columnheader", { name: "Field", exact: true })).toBeVisible();
    await expect(transposedGrid.getByRole("columnheader", { name: "Row 3", exact: true })).toBeVisible();

    // Select the JSON payload cell in Row 3 (id = 11) and inspect/search/copy inside the viewer.
    const jsonCell = transposedGrid.getByRole("gridcell", {
      name: '{"orderNo":9007199254740993,"status":"open"}',
      exact: true,
    });
    await jsonCell.click();
    await expect(jsonCell).toHaveAttribute("aria-selected", "true");

    const viewButton = page.getByRole("button", { name: "View value", exact: true });
    await expect(viewButton).toBeEnabled();
    await viewButton.click();

    const content = page.getByTestId("result-cell-content");
    const expectedPretty = '{\n  "orderNo": 9007199254740993,\n  "status": "open"\n}';
    await expect(content).toBeVisible();
    expect(await content.textContent()).toBe(expectedPretty);

    await page.getByTestId("result-cell-search").fill("OPEN");
    await expect(page.getByTestId("result-cell-match-count")).toHaveText("1 matches");
    await expect(content.locator("mark")).toHaveCount(1);
    expect(await content.textContent()).toBe(expectedPretty);

    await page.getByTestId("result-cell-copy").click();
    await expect.poll(readClipboard).toBe(expectedPretty);

    await page.keyboard.press("Escape");
    await expect(content).toHaveCount(0);

    // Governance boundary holds in transposed mode: masked cell keeps View value disabled.
    const maskedCell = transposedGrid.getByRole("gridcell", { name: "[MASKED]", exact: true }).first();
    await maskedCell.click();
    await expect(viewButton).toBeDisabled();
  });

  test("computes live selection stats and copies JSON and SQL IN while blocking masked or truncated cells", async ({
    page,
  }) => {
    await openReady(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());

    await runSql(
      page,
      "select id, note, pad, secret from query_e2e_aux.t13_cells where id in (2, 7, 11, 13) order by id",
    );

    const grid = page.getByRole("grid");
    const rows = grid.locator("tbody tr");
    const cell = (row: number, col: number) => rows.nth(row).getByRole("gridcell").nth(col);

    // Clean single-column multi-row selection: ids 7, 11, 13 (rows 1..3, col 0).
    await cell(1, 0).click();
    await cell(3, 0).click({ modifiers: ["Shift"] });

    const stats = page.getByTestId("result-selection-stats");
    await expect(stats).toContainText("3 cells (3 × 1)");
    await expect(stats).toContainText("Non-null 3");
    await expect(stats).toContainText("Distinct 3");
    await expect(stats).toContainText("Sum 31");
    await expect(stats).toContainText("Min 7");
    await expect(stats).toContainText("Max 13");

    const copySqlIn = page.getByRole("button", { name: "Copy as SQL IN", exact: true });
    const copyJson = page.getByRole("button", { name: "Copy as JSON", exact: true });
    await expect(copySqlIn).toBeEnabled();
    await copySqlIn.click();
    await expect.poll(readClipboard).toBe("(7, 11, 13)");

    await expect(copyJson).toBeEnabled();
    await copyJson.click();
    await expect.poll(readClipboard).toBe(
      JSON.stringify([{ id: "7" }, { id: "11" }, { id: "13" }], null, 2),
    );

    // Clean 2x2 selection: Copy as SQL IN hides, Copy as JSON succeeds.
    await cell(1, 0).click();
    await cell(2, 1).click({ modifiers: ["Shift"] });
    await expect(copySqlIn).toHaveCount(0);
    await expect(copyJson).toBeEnabled();
    const expectedTwoByTwo = JSON.stringify(
      [
        { id: "7", note: "sql-null" },
        { id: "11", note: "p2" },
      ],
      null,
      2,
    );
    await copyJson.click();
    await expect.poll(readClipboard).toBe(expectedTwoByTwo);

    // Masked column selection refuses Copy as JSON and withholds summary stats.
    await cell(1, 1).click();
    await cell(2, 3).click({ modifiers: ["Shift"] });
    await expect(copyJson).toBeDisabled();
    await expect(stats).toContainText("Summary unavailable for protected or truncated values");
    await expect.poll(readClipboard).toBe(expectedTwoByTwo);

    // Truncated pad cell (row 0, col 2) also refuses Copy as SQL IN, Copy as JSON, and stats.
    await cell(0, 2).click();
    await cell(1, 2).click({ modifiers: ["Shift"] });
    await expect(copyJson).toBeDisabled();
    await expect(copySqlIn).toBeDisabled();
    await expect(stats).toContainText("Summary unavailable for protected or truncated values");
    await expect.poll(readClipboard).toBe(expectedTwoByTwo);
  });

  test("navigates multi-statement SQL drafts with Previous and Next statement controls", async ({
    page,
  }) => {
    await openReady(page);

    const executedStatements: string[] = [];
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        /\/query-targets\/\d+\/execute$/.test(new URL(req.url()).pathname)
      ) {
        const body = req.postDataJSON() as { statement?: string };
        if (typeof body.statement === "string") {
          executedStatements.push(body.statement);
        }
      }
    });

    await clearAndType(page, "SELECT 1 AS first_val;\nSELECT 2 AS second_val;");

    const counter = page.getByTestId("sql-statement-counter");
    const prevBtn = page.getByRole("button", { name: "Previous statement", exact: true });
    const nextBtn = page.getByRole("button", { name: "Next statement", exact: true });

    // Typing places the cursor at the end of statement 2.
    await expect(counter).toHaveText("2 / 2");
    await expect(prevBtn).toBeEnabled();
    await expect(nextBtn).toBeDisabled();

    await prevBtn.click();
    await expect(counter).toHaveText("1 / 2");
    await expect(prevBtn).toBeDisabled();
    await expect(nextBtn).toBeEnabled();

    const firstReq = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/query-targets\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^(run|执行)$/i }).click();
    await firstReq;
    await expect(page.getByRole("grid").getByRole("gridcell", { name: "1", exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await nextBtn.click();
    await expect(counter).toHaveText("2 / 2");
    await expect(prevBtn).toBeEnabled();
    await expect(nextBtn).toBeDisabled();

    const secondReq = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/query-targets\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^(run|执行)$/i }).click();
    await secondReq;
    await expect(page.getByRole("grid").getByRole("gridcell", { name: "2", exact: true })).toBeVisible({
      timeout: 15_000,
    });

    expect(executedStatements).toEqual([
      "SELECT 1 AS first_val;",
      "SELECT 2 AS second_val;",
    ]);
  });
});
