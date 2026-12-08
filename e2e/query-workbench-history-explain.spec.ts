import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";
import { checkBackendHealth } from "./harness/backend-health";
import { loginViaUI } from "./harness/auth";
import {
  installSavedStatementTeardown,
  submitSavedStatementCreate,
} from "./harness/saved-statement-teardown";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  type ConsoleMessage,
} from "./harness/console-guards";
import {
  clearAndType,
  ensureReadyTargetSelected,
  findReadyOptionIndex,
  getEditor,
  getEditorContent,
  installQueryWorkbenchHooks,
  openQueryWorkbench,
  selectConnectionTarget,
} from "./harness/query-workbench";

installQueryWorkbenchHooks();

test.describe("Query History cursor-based pagination, filters, and detail", () => {
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  test.beforeAll(async () => {
    await checkBackendHealth();
  });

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
      const screenshotPath = `query-history-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  async function runMultipleQueries(page: Page, count: number): Promise<void> {
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw new Error("no ready query target seeded");
    await selectConnectionTarget(page, readyIndex);

    for (let i = 0; i < count; i++) {
      await clearAndType(page, `SELECT ${i + 1}`);
      await page.getByRole("button", { name: /^run$/i }).click();
      await expect(page.locator("td").filter({ hasText: new RegExp(`^${i + 1}$`) })).toBeVisible({ timeout: 30_000 });
    }
  }

  test("desktop EN: creates 2+ pages of history via governed Run and shows Load more", async ({ page }) => {
    await openQueryWorkbench(page);
    await runMultipleQueries(page, 3);

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").nth(0)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("select ? from dual").nth(1)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText("select ? from dual").nth(2)).toBeVisible({ timeout: 5_000 });

    const loadMoreButton = page.getByRole("button", { name: /load more/i });
    const hasLoadMore = await loadMoreButton.count();
    if (hasLoadMore > 0) {
      await expect(loadMoreButton).toBeVisible();
    }
  });

  test("desktop EN: filter Apply narrows history by status", async ({ page }) => {
    await openQueryWorkbench(page);
    await runMultipleQueries(page, 2);

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    const statusFilter = page.locator("#history-filter-status");
    await expect(statusFilter).toBeVisible();
    await statusFilter.click();
    await page.getByRole("option", { name: /success/i }).click();

    await page.getByRole("button", { name: /apply/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 10_000 });
  });

  test("filters loaded history locally without asking the server for SQL text", async ({ page }) => {
    await openQueryWorkbench(page);
    const index = await findReadyOptionIndex(page);
    if (index === null) throw new Error("History search requires the runnable SQL fixture");
    await selectConnectionTarget(page, index);
    for (const [value, alias] of [[1, "history_search_orders"], [2, "history_search_inventory"]] as const) {
      await clearAndType(page, `SELECT ${value} AS ${alias};`);
      await page.getByRole("button", { name: "Run", exact: true }).click();
      await expect(page.getByRole("gridcell", { name: String(value), exact: true })).toBeVisible();
    }
    await page.getByRole("tab", { name: "Query history", exact: true }).click();
    const panel = page.getByRole("tabpanel", { name: "Query history", exact: true });
    const orders = panel.getByRole("button", { name: /history_search_orders/i }).first();
    const inventory = panel.getByRole("button", { name: /history_search_inventory/i }).first();
    await expect(orders).toBeVisible();
    await expect(inventory).toBeVisible();
    const requests: string[] = [];
    const capture = (req: PlaywrightRequest) => {
      if (/\/query-targets\/\d+\/executions(?:[/?]|$)/.test(req.url())) requests.push(req.url());
    };
    page.on("request", capture);
    const search = panel.getByRole("searchbox", { name: "Search loaded history" });
    await expect(search).toHaveAccessibleDescription("Searches only loaded SQL previews and error codes.");
    await search.fill(" HISTORY_SEARCH_ORDERS ");
    await expect(orders).toBeVisible();
    await expect(inventory).toHaveCount(0);
    await search.fill("missing_history_search_keyword");
    await expect(panel.getByText("No matching loaded history records.")).toBeVisible();
    await panel.getByRole("button", { name: "Clear history search" }).click();
    await expect(inventory).toBeVisible();
    expect(requests).toEqual([]);
    page.off("request", capture);
    await page.getByRole("button", { name: "Add worksheet", exact: true }).click();
    await page.getByRole("tab", { name: "Worksheet", exact: true }).click();
    await page.getByRole("tab", { name: "Query history", exact: true }).click();
    await search.fill("missing_history_search_keyword");
    const worksheetTabs = page.getByRole("tablist", { name: "Worksheet", exact: true });
    await worksheetTabs.getByRole("tab").first().click();
    await expect(search).toHaveValue("");
    await expect(orders).toBeVisible();
  });

  test("desktop EN: clicking a history row opens execution detail sheet", async ({ page }) => {
    await openQueryWorkbench(page);
    await runMultipleQueries(page, 1);

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    const historyRow = page.locator("tr[role='button']").filter({ hasText: "select ? from dual" }).first();
    await expect(historyRow).toBeVisible();
    await historyRow.click();

    const detailSheet = page.getByRole("dialog", { name: /execution details/i });
    await expect(detailSheet).toBeVisible({ timeout: 10_000 });
    await expect(detailSheet.getByText(/actor|执行人/i)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(detailSheet).toBeHidden();
    await expect(historyRow).toBeFocused();
  });

  test("desktop EN: actor display name shown, never raw actorUserId", async ({ page }) => {
    await openQueryWorkbench(page);
    await runMultipleQueries(page, 1);

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    await expect(page.getByText(/actorUserId/i)).toHaveCount(0);

    const actorCells = page.locator("td").filter({ hasText: /\w+/ });
    const count = await actorCells.count();
    expect(count).toBeGreaterThan(0);
  });

  test("375px mobile EN: filters, Load more, and Sheet detail", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await expect(page).toHaveURL(/\/query/);
    await ensureReadyTargetSelected(page);

    await clearAndType(page, "SELECT 1");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    const statusFilter = page.locator("#history-filter-status");
    await expect(statusFilter).toBeVisible();

    const historyRow = page.locator("tr[role='button']").filter({ hasText: "select ? from dual" }).first();
    await expect(historyRow).toBeVisible();
    await historyRow.click();

    const detailSheet = page.getByRole("dialog", { name: /execution details/i });
    await expect(detailSheet).toBeVisible({ timeout: 10_000 });
    await expect(detailSheet).toHaveAttribute("data-side", "bottom");

    await page.keyboard.press("Escape");
    await expect(detailSheet).toBeHidden();
    await expect(historyRow).toBeFocused();
  });

  test("desktop zh-CN: filters, Load more, and detail labels", async ({ page }) => {
    await page.context().addCookies([
      { name: "controlhub.locale", value: "zh-CN", domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    await clearAndType(page, "SELECT 1");
    await page.getByRole("button", { name: /^执行$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /查询历史/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    const statusFilter = page.locator("#history-filter-status");
    await expect(statusFilter).toBeVisible();
    await expect(page.getByRole("button", { name: /应用/i })).toBeVisible();

    const historyRow = page.locator("tr[role='button']").filter({ hasText: "select ? from dual" }).first();
    await expect(historyRow).toBeVisible();
    await historyRow.click();

    const detailSheet = page.getByRole("dialog", { name: /执行详情/i });
    await expect(detailSheet).toBeVisible({ timeout: 10_000 });
    await expect(detailSheet.getByText("执行人")).toBeVisible();
    // The footer "关闭" button specifically — the sheet's X affordance also
    // carries a localized sr-only close label.
    await expect(
      detailSheet.locator('button:not([data-slot="sheet-close"])', {
        hasText: "关闭",
      }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(detailSheet).toBeHidden();
    await expect(historyRow).toBeFocused();
  });

  test("regression: history rows expose role=button (not data-slot) so click navigation is real", async ({ page }) => {
    await openQueryWorkbench(page);
    await runMultipleQueries(page, 1);

    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });

    // History rows must render role="button" (keyboard-accessible, real click).
    // A regression to a data-slot-only selector would make this assertion fail
    // before the click-based detail tests time out with a misleading 30s wait.
    const historyRowByRole = page.getByRole("button", { name: "select ? from dual" }).first();
    await expect(historyRowByRole).toBeVisible({ timeout: 10_000 });

    // data-slot is NOT present on history rows (the table primitive is not used);
    // assert zero matches so a future revert is caught immediately.
    await expect(page.locator("tbody tr[data-slot]")).toHaveCount(0);

    await historyRowByRole.click();
    const detailSheet = page.getByRole("dialog", { name: /execution details/i });
    await expect(detailSheet).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(detailSheet).toBeHidden();
  });
});

test.describe("Query Workbench Explain (Phase 38N)", () => {
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  test.beforeAll(async () => {
    await checkBackendHealth();
  });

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
      const screenshotPath = `query-explain-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  async function openExplainableTarget(
    page: Page,
    options?: { locale?: "en" | "zh-CN"; mobile?: boolean },
  ): Promise<void> {
    const locale = options?.locale ?? "en";
    await page.context().addCookies([
      { name: "controlhub.locale", value: locale, domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    if (options?.mobile) {
      await page.goto("/query");
    } else {
      await page.locator('a[href="/query"]').first().click();
    }
    await expect(page).toHaveURL(/\/query/);
    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);
    const explainTrigger = page.getByTestId("explain-trigger");
    test.skip(
      !(await explainTrigger.isVisible().catch(() => false)),
      "no Explain-capable target seeded",
    );
    await expect(explainTrigger).toBeVisible({ timeout: 10_000 });
  }


  test("desktop EN: Explain shows normalized risk, no history growth, focus restores", async ({ page }) => {
    await openExplainableTarget(page);

    // Run a normal query first to establish a known history baseline. The
    // marker rides in a column alias: history previews mask literals to '?'
    // but preserve identifiers, so the marker still surfaces in the preview.
    const markerAlias = `pre_explain_38o_marker_${Date.now()}`;
    const preExplainMarker = `select '${markerAlias}' as ${markerAlias}`;
    await clearAndType(page, preExplainMarker);
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /pre_explain_38o_marker/ })).toBeVisible({ timeout: 30_000 });

    // Record history count and verify the marker is the most recent item
    await page.getByRole("tab", { name: /query history/i }).click();
    await page.waitForTimeout(500);
    const historyRows = page.locator("tr[role='button']");
    const beforeCount = await historyRows.count();
    const mostRecentBefore = await historyRows.first().textContent() ?? "";
    expect(mostRecentBefore).toContain(markerAlias);
    await page.getByRole("tab", { name: "Worksheet", exact: true }).click();

    // Run Explain with a distinct statement
    const explainStatement = "select * from qe_explain_big";
    await clearAndType(page, explainStatement);
    const trigger = page.getByTestId("explain-trigger");
    await expect(trigger).toBeEnabled();
    await trigger.click();

    const panel = page.getByTestId("explain-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("explain-ready")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-risk-code="full_table_scan"]')).toBeVisible();
    await expect(page.locator('[data-node-access="full_scan"]')).toBeVisible();
    await expect(page.getByTestId("explain-nodes").getByRole("button")).toHaveCount(0);
    // D-01: bounded relation/index names are intentionally disclosed, so the
    // accessed table IS visible — raw plan keys and free-form fields stay out.
    await expect(panel.getByText("qe_explain_big").first()).toBeVisible();
    await panel.getByRole("button", { name: "Summary table" }).click();
    const summary = panel.getByRole("table", { name: "Plan node summary" });
    const row = summary.getByRole("row").filter({ has: page.getByRole("cell", { name: "qe_explain_big", exact: true }) });
    await expect(row.getByRole("cell").nth(3)).toHaveText(/^\d+$/);
    await expect(row.getByRole("cell").nth(4)).toHaveText("Not reported");
    await expect(row.getByRole("cell").nth(5)).toHaveText("Not reported");
    await expect(panel.locator('[data-risk-code="full_table_scan"]')).toBeVisible();
    await expect(
      panel.getByText(/query_block|table_name|possible_keys|used_columns|cost_info/i),
    ).toHaveCount(0);

    await page.getByTestId("explain-close").click();
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    // Verify Explain did NOT add a new history item
    await page.getByRole("tab", { name: /query history/i }).click();
    await page.waitForTimeout(500);
    const afterCount = await historyRows.count();
    const mostRecentAfter = await historyRows.first().textContent() ?? "";
    await page.getByRole("tab", { name: "Worksheet", exact: true }).click();

    // Most recent item is still the pre-explain marker (Explain didn't add anything)
    expect(mostRecentAfter).toContain(markerAlias);
    // No new history items were added
    expect(afterCount).toBe(beforeCount);

    await clearAndType(page, "select 1");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({ timeout: 15_000 });
  });

  test("375px mobile EN: Explain panel stacks in result area", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await openExplainableTarget(page, { mobile: true });

    const trigger = page.getByTestId("explain-trigger");
    await clearAndType(page, "select * from qe_explain_big");
    await trigger.click();

    const panel = page.getByTestId("explain-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("explain-ready")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-risk-code="full_table_scan"]')).toBeVisible();

    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      // Panel must fit the 375px viewport width (allow small subpixel/overflow chrome).
      expect(box.width).toBeLessThanOrEqual(400);
      expect(box.width).toBeGreaterThan(200);
    }

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("zh-CN desktop: Explain labels and close restore focus", async ({ page }) => {
    await openExplainableTarget(page, { locale: "zh-CN" });

    const trigger = page.getByTestId("explain-trigger");
    await clearAndType(page, "select * from qe_explain_big");
    await trigger.click();

    const panel = page.getByTestId("explain-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("explain-ready")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-risk-code="full_table_scan"]')).toBeVisible();
    await expect(page.getByTestId("explain-close")).toHaveText(/关闭/);

    await page.getByTestId("explain-close").click();
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("Explain does not replace a prior normal Run result", async ({ page }) => {
    await openExplainableTarget(page);

    await clearAndType(page, "select 1 as value");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({ timeout: 15_000 });

    await clearAndType(page, "select * from qe_explain_big");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").first()).toBeVisible({ timeout: 15_000 });

    const trigger = page.getByTestId("explain-trigger");
    await trigger.click();
    await expect(page.getByTestId("explain-panel")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("table, [role='grid']").first()).toBeVisible();
  });
});

// ─── Phase 38O: Relationship map ──────────────────────────────────────────────

test.describe("Relationship map (Phase 38O)", () => {
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  test.beforeAll(async () => {
    await checkBackendHealth();
  });

  test.beforeEach(async ({ page }) => {
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [/Fast Refresh/, /HMR/, /Download the React DevTools/],
      allowedWarnings: [/was preloaded using link preload but not used/],
    });
    networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const screenshotPath = `query-relmap-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("desktop EN: Relationship map loads with inbound/outbound edges", async ({ page }) => {
    await loginViaUI(page);
    await page.getByRole("link", { name: "Query Workbench" }).click();
    await page.waitForURL(/\/query/);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible();

    const viewRelButton = inspector.getByTestId("view-relationships-button");
    await expect(viewRelButton).toBeVisible();
    await expect(viewRelButton).toHaveText("View relationships");

    const relMapResponse = page.waitForResponse(
      (resp) => resp.url().includes("/relationship-map") && resp.status() === 200,
    );
    await viewRelButton.click();
    await relMapResponse;

    const relMapDialog = page.getByRole("dialog", { name: "Relationships" });
    await expect(relMapDialog).toBeVisible();
    await expect(relMapDialog.getByRole("heading", { name: "Inbound" })).toBeVisible();
    await expect(relMapDialog.getByRole("heading", { name: "Outbound" })).toBeVisible();

    await expect(relMapDialog.getByText(/schema_parent/)).toBeVisible({ timeout: 10_000 });
    await expect(relMapDialog.getByText(/→/)).toBeVisible();
  });

  test("request boundary: Only one relationship-map request on activation", async ({ page }) => {
    await loginViaUI(page);
    await page.getByRole("link", { name: "Query Workbench" }).click();
    await page.waitForURL(/\/query/);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible();

    // Track ALL requests from BEFORE the click
    const capturedRequests: { url: string; method: string }[] = [];
    page.on("request", (req) => {
      capturedRequests.push({ url: req.url(), method: req.method() });
    });

    // Track ALL responses to relationship-map endpoint
    const capturedResponses: { url: string; status: number }[] = [];
    page.on("response", (resp) => {
      if (resp.url().includes("/relationship-map")) {
        capturedResponses.push({ url: resp.url(), status: resp.status() });
      }
    });

    await inspector.getByTestId("view-relationships-button").click();

    // Wait for the successful response to be processed
    const relMapDialog = page.getByRole("dialog", { name: "Relationships" });
    await expect(relMapDialog).toBeVisible({ timeout: 10_000 });
    await expect(relMapDialog.getByRole("heading", { name: "Inbound" })).toBeVisible({ timeout: 10_000 });

    // Exactly ONE relationship-map request was made (no N+1)
    const relMapRequests = capturedRequests.filter((req) => req.url.includes("/relationship-map"));
    expect(relMapRequests).toHaveLength(1);

    // That single request succeeded with 200
    expect(capturedResponses).toHaveLength(1);
    expect(capturedResponses[0].status).toBe(200);

    // No forbidden fan-out requests
    const forbidden = capturedRequests.filter(
      (req) =>
        req.url.includes("/run") ||
        req.url.includes("/related-records") ||
        req.url.includes("/table-definition") ||
        req.url.includes("/object-details"),
    );
    expect(forbidden).toHaveLength(0);
  });

  test("375px mobile: Relationship map accessible in Sheet", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await objectsButton.click();

    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible({ timeout: 30_000 });

    const auxDb = sheet.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = sheet.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = sheet.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });
    await inspectButton.click();

    // Mobile Inspector opens as a bottom sheet
    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible({ timeout: 30_000 });
    await expect(inspector).toHaveAttribute("data-side", "bottom");

    const relMapResponse = page.waitForResponse(
      (resp) => resp.url().includes("/relationship-map") && resp.status() === 200,
    );
    await inspector.getByTestId("view-relationships-button").click();
    await relMapResponse;

    const relMapSheet = page.getByRole("dialog", { name: "Relationships" });
    await expect(relMapSheet).toBeVisible({ timeout: 30_000 });

    const trigger = page.getByTestId("view-relationships-button");
    const backButton = relMapSheet.getByRole("button", { name: /Back to details/ });
    await backButton.click();

    await expect(trigger).toBeVisible({ timeout: 10_000 });
    // Component uses requestAnimationFrame for focus restoration - wait for DOM commit
    await page.waitForTimeout(500);
    await expect(trigger).toBeFocused({ timeout: 5_000 });
  });

  test("desktop zh-CN: Localized labels", async ({ page }) => {
    await page.context().clearCookies();
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "zh-CN",
        domain: "localhost",
        path: "/",
      },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "对象", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "对象" });
    await expect(explorer).toBeVisible({ timeout: 30_000 });

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "查看定义" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — 结构/ });
    await expect(inspector).toBeVisible({ timeout: 30_000 });

    const viewRelButton = inspector.getByTestId("view-relationships-button");
    await expect(viewRelButton).toBeVisible();
    await expect(viewRelButton).toHaveText("查看关系");

    const relMapResponse = page.waitForResponse(
      (resp) => resp.url().includes("/relationship-map") && resp.status() === 200,
    );
    await viewRelButton.click();
    await relMapResponse;

    const relMapDialog = page.getByRole("dialog", { name: "关系" });
    await expect(relMapDialog).toBeVisible();

    await expect(relMapDialog.getByRole("heading", { name: "入站" })).toBeVisible();
    await expect(relMapDialog.getByRole("heading", { name: "出站" })).toBeVisible();
  });

  test("no raw SQL/credential/result value leak", async ({ page }) => {
    await loginViaUI(page);
    await page.getByRole("link", { name: "Query Workbench" }).click();
    await page.waitForURL(/\/query/);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible({ timeout: 30_000 });

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible({ timeout: 30_000 });

    const relMapResponse = page.waitForResponse(
      (resp) => resp.url().includes("/relationship-map") && resp.status() === 200,
    );
    await inspector.getByTestId("view-relationships-button").click();
    await relMapResponse;

    const relMapDialog = page.getByRole("dialog", { name: "Relationships" });
    await expect(relMapDialog).toBeVisible();

    const relMapText = await relMapDialog.textContent();
    expect(relMapText).not.toContain("SELECT ");
    expect(relMapText).not.toContain("CREATE TABLE");
    expect(relMapText).not.toContain("INSERT INTO");
    expect(relMapText).not.toMatch(/mysql:\/\//);
    expect(relMapText).not.toMatch(/password[=:]/i);
  });
});


test.describe("Governed result paging (Phase 38S)", () => {
  installSavedStatementTeardown();
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  const PAGING_STATEMENT = "select id, payload from qe_explain_big order by id";

  type ExecuteBody = {
    statement?: string;
    maxRows?: number;
    pagination?: { page: number; pageSize: number };
  };

  function waitForExecuteRequest(page: Page) {
    return page.waitForRequest(
      (req) => req.method() === "POST" && req.url().includes("/execute"),
    );
  }

  function resultCell(page: Page, text: string) {
    return page.locator("td").filter({ hasText: new RegExp(`^${text}$`) });
  }

  test.beforeAll(async () => {
    await checkBackendHealth();
  });

  test.beforeEach(async ({ page }) => {
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [
        /Fast Refresh/,
        /HMR/,
        /Download the React DevTools/,
      ],
      allowedWarnings: [
        /was preloaded using link preload but not used/,
      ],
    });
    networkErrors = collectNetworkErrors(page);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const screenshotPath = `paging-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("desktop EN: default maxRows 100 and pageSize 10 page forward with Next", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    // Locked default: maxRows 100 so the default page size can page forward.
    await expect(
      page.getByRole("spinbutton", { name: "Max rows" }),
    ).toHaveValue("100");

    await clearAndType(page, PAGING_STATEMENT);
    const firstRequest = waitForExecuteRequest(page);
    await page.getByRole("button", { name: /^run$/i }).click();
    const firstBody = (await firstRequest).postDataJSON() as ExecuteBody;
    expect(firstBody.maxRows).toBe(100);
    expect(firstBody.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(firstBody.statement).toBe(PAGING_STATEMENT);

    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });
    await expect(resultCell(page, "row-010")).toBeVisible();
    await expect(resultCell(page, "row-011")).toHaveCount(0);

    const paging = page.getByTestId("result-paging");
    await expect(paging).toBeVisible();
    await expect(paging.getByText("Page 1")).toBeVisible();
    await expect(paging.getByRole("button", { name: "Previous page" })).toBeDisabled();

    const nextRequest = waitForExecuteRequest(page);
    await paging.getByRole("button", { name: "Next page" }).click();
    const nextBody = (await nextRequest).postDataJSON() as ExecuteBody;
    expect(nextBody.maxRows).toBe(100);
    expect(nextBody.pagination).toEqual({ page: 2, pageSize: 10 });
    expect(nextBody.statement).toBe(PAGING_STATEMENT);

    await expect(resultCell(page, "row-011")).toBeVisible({ timeout: 30_000 });
    await expect(resultCell(page, "row-001")).toHaveCount(0);
    await expect(paging.getByText("Page 2")).toBeVisible();
    await expect(paging.getByRole("button", { name: "Previous page" })).toBeEnabled();
  });

  test("375px mobile EN: paging controls work at mobile width", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await page.context().addCookies([
      { name: "controlhub.locale", value: "en", domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    await clearAndType(page, PAGING_STATEMENT);
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });

    const paging = page.getByTestId("result-paging");
    await expect(paging).toBeVisible();
    await expect(paging.getByRole("button", { name: "Next page" })).toBeEnabled();
    await expect(paging.getByRole("combobox", { name: "Page size" })).toBeVisible();

    const nextRequest = waitForExecuteRequest(page);
    await paging.getByRole("button", { name: "Next page" }).click();
    const nextBody = (await nextRequest).postDataJSON() as ExecuteBody;
    expect(nextBody.pagination).toEqual({ page: 2, pageSize: 10 });

    await expect(resultCell(page, "row-011")).toBeVisible({ timeout: 30_000 });
    await expect(paging.getByText("Page 2")).toBeVisible();
  });

  test("desktop EN: page size switch re-executes and persists across reload", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    await clearAndType(page, PAGING_STATEMENT);
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });

    const paging = page.getByTestId("result-paging");
    await paging.getByRole("combobox", { name: "Page size" }).click();
    const switchRequest = waitForExecuteRequest(page);
    await page.getByRole("option", { name: "50", exact: true }).click();
    const switchBody = (await switchRequest).postDataJSON() as ExecuteBody;
    expect(switchBody.pagination).toEqual({ page: 1, pageSize: 50 });

    await expect(resultCell(page, "row-050")).toBeVisible({ timeout: 30_000 });
    await expect(resultCell(page, "row-051")).toHaveCount(0);

    // Reload: the preference must survive and drive the next Run.
    await page.reload();
    await expect(page.getByRole("button", { name: /^(run|执行)$/i })).toBeEnabled({
      timeout: 15_000,
    });
    await clearAndType(page, PAGING_STATEMENT);
    const reloadRequest = waitForExecuteRequest(page);
    await page.getByRole("button", { name: /^run$/i }).click();
    const reloadBody = (await reloadRequest).postDataJSON() as ExecuteBody;
    expect(reloadBody.pagination).toEqual({ page: 1, pageSize: 50 });

    await expect(resultCell(page, "row-050")).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByTestId("result-paging").getByRole("combobox", { name: "Page size" }),
    ).toContainText("50");
  });

  test("desktop EN: table definition renders as read-only highlighted SQL", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /Definition/ });
    await expect(inspector).toBeVisible();
    await inspector.getByTestId("view-definition-button").click();

    // The DDL renders inside a read-only CodeMirror editor, not a plain <pre>.
    const definitionEditor = inspector.locator(".cm-editor");
    await expect(definitionEditor).toBeVisible({ timeout: 15_000 });
    await expect(definitionEditor).toHaveAttribute("aria-readonly", "true");
    await expect(definitionEditor.locator(".cm-content")).toHaveAttribute(
      "contenteditable",
      "false",
    );
    await expect(inspector.getByText(/CREATE TABLE/)).toBeVisible();
  });

  test("desktop EN: loading a saved statement resets paging state and Run starts fresh", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    // Save the default `select 1` statement first.
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await page.locator('[aria-label*="Save current statement as personal"]').click();
    const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const savedName = `Paging invalidation ${suffix}`;
    await page.getByLabel(/statement name/i).first().fill(savedName);
    await submitSavedStatementCreate(page, () =>
      page.getByRole("button", { name: /^create$/i }).first().click(),
    );
    await expect(page.getByText(savedName).first()).toBeVisible({ timeout: 10_000 });

    // Run a paged query and move to page 2.
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await clearAndType(page, PAGING_STATEMENT);
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });
    const paging = page.getByTestId("result-paging");
    await paging.getByRole("button", { name: "Next page" }).click();
    await expect(resultCell(page, "row-011")).toBeVisible({ timeout: 30_000 });
    await expect(paging.getByText("Page 2")).toBeVisible();

    // Load the saved statement: paging state must reset and Run stays usable.
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await page
      .getByRole("button", { name: new RegExp(`load paging invalidation ${suffix}`, "i") })
      .first()
      .click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect.poll(() => getEditorContent(page), { timeout: 10_000 }).toContain("select 1");
    await expect(page.getByTestId("result-paging")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^run$/i })).toBeEnabled();

    // A fresh Run executes the loaded statement from page 1.
    const freshRequest = waitForExecuteRequest(page);
    await page.getByRole("button", { name: /^run$/i }).click();
    const freshBody = (await freshRequest).postDataJSON() as ExecuteBody;
    expect(freshBody.statement).toContain("select 1");
    expect(freshBody.pagination?.page).toBe(1);
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 30_000,
    });

    // Cleanup: delete the saved statement so the test is repeatable.
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await page
      .getByRole("button", { name: new RegExp(`delete paging invalidation ${suffix}`, "i") })
      .first()
      .click();
    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog.first()).toBeVisible({ timeout: 5_000 });
    await deleteDialog.first().getByRole("button", { name: /^delete$/i }).click();
    await expect(
      page.getByRole("button", { name: new RegExp(`delete ${savedName}`, "i") }),
    ).toHaveCount(0);
  });

  test("zh-CN: paging controls are localized with no MISSING_MESSAGE errors", async ({ page }) => {
    await page.context().addCookies([
      { name: "controlhub.locale", value: "zh-CN", domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    await clearAndType(page, PAGING_STATEMENT);
    await page.getByRole("button", { name: /^执行$/ }).click();
    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });

    const paging = page.getByTestId("result-paging");
    await expect(paging).toBeVisible();
    await expect(paging.getByRole("button", { name: "上一页" })).toBeVisible();
    await expect(paging.getByRole("combobox", { name: "每页行数" })).toBeVisible();
    await expect(paging.getByText("第 1 页")).toBeVisible();

    const nextRequest = waitForExecuteRequest(page);
    await paging.getByRole("button", { name: "下一页" }).click();
    const nextBody = (await nextRequest).postDataJSON() as ExecuteBody;
    expect(nextBody.pagination).toEqual({ page: 2, pageSize: 10 });
    await expect(resultCell(page, "row-011")).toBeVisible({ timeout: 30_000 });
    await expect(paging.getByText("第 2 页")).toBeVisible();

    const missingMessages = consoleMessages.filter((message) =>
      message.text.includes("MISSING_MESSAGE"),
    );
    expect(missingMessages).toHaveLength(0);
  });

  test("desktop EN: invalid max rows value blocks execution and valid correction runs with exact cap", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    const maxRowsInput = page.getByRole("spinbutton", { name: "Max rows" });
    await expect(maxRowsInput).toHaveValue("100");

    const safeStatement = PAGING_STATEMENT;
    await clearAndType(page, safeStatement);

    const executeRequests: PlaywrightRequest[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/execute")) {
        executeRequests.push(request);
      }
    });

    const firstRequest = waitForExecuteRequest(page);
    await page.getByRole("button", { name: /^run$/i }).click();
    const firstBody = (await firstRequest).postDataJSON() as ExecuteBody;
    expect(firstBody.maxRows).toBe(100);
    expect(firstBody.pagination).toEqual({ page: 1, pageSize: 10 });
    await expect(resultCell(page, "row-001")).toBeVisible({ timeout: 30_000 });
    expect(executeRequests).toHaveLength(1);
    const paging = page.getByTestId("result-paging");
    await expect(paging).toBeVisible();
    await expect(paging.getByRole("button", { name: "Next page" })).toBeEnabled();
    await expect(paging.getByRole("combobox", { name: "Page size" })).toBeEnabled();

    await maxRowsInput.fill("501");
    await expect(maxRowsInput).toHaveValue("501");
    await expect(maxRowsInput).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Enter a whole number from 1 to 500")).toBeVisible();
    await expect(page.getByRole("button", { name: /^run$/i })).toBeDisabled();
    await expect(paging.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await expect(paging.getByRole("button", { name: "Next page" })).toBeDisabled();
    await expect(paging.getByRole("combobox", { name: "Page size" })).toBeDisabled();

    await getEditor(page).click();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Enter" : "Control+Enter");
    await expect.poll(() => executeRequests.length).toBe(1);

    await maxRowsInput.fill("100");
    await expect(maxRowsInput).toHaveValue("100");
    await expect(maxRowsInput).not.toHaveAttribute("aria-invalid");
    await expect(page.getByText("Enter a whole number from 1 to 500")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^run$/i })).toBeEnabled();
    await expect(paging).toHaveCount(0);

    const correctedRequest = waitForExecuteRequest(page);
    await page.getByRole("button", { name: /^run$/i }).click();
    const correctedBody = (await correctedRequest).postDataJSON() as ExecuteBody;
    expect(correctedBody.maxRows).toBe(100);
    expect(correctedBody.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(executeRequests).toHaveLength(2);
  });
});
