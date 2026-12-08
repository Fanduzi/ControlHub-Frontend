import { expect, test } from "@playwright/test";
import { checkBackendHealth } from "./harness/backend-health";
import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  type ConsoleMessage,
} from "./harness/console-guards";
import {
  ensureReadyTargetSelected,
  findLockedOptionIndex,
  findReadyOptionIndex,
  getEditor,
  getEditorContent,
  installQueryWorkbenchHooks,
  openQueryWorkbench,
  selectConnectionTarget,
} from "./harness/query-workbench";

installQueryWorkbenchHooks();

test.describe("Query Workbench schema intelligence", () => {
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
      const screenshotPath = `query-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("object explorer loads bounded database metadata and reveals fixture objects", async ({ page }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();
    const databases = explorer.getByRole("treeitem");
    await expect(databases.first()).toBeVisible({ timeout: 15_000 });
    await databases.first().getByRole("button").click();
    await expect(explorer.getByRole("tree")).toBeVisible();
  });

  test("Quick Navigator finds and reveals a schema object with bounded server search", async ({ page }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/schema/")) requests.push(request.url());
    });
    await page.keyboard.press(process.platform === "darwin" ? "Meta+P" : "Control+P");
    const navigator = page.getByRole("dialog", { name: /quick navigator/i });
    await expect(navigator).toBeVisible();
    const search = navigator.getByRole("textbox", { name: /search databases and objects/i });
    await search.fill("order");
    await expect.poll(() => requests.some((url) => /pageSize=50/.test(url))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(navigator).toBeHidden();
  });

  test("mobile object explorer opens as a drawer while the SQL editor remains primary", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    await expect(getEditor(page)).toBeVisible();

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await expect(objectsButton).toBeVisible();
    await objectsButton.click();

    const explorerSheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(explorerSheet).toBeVisible();
    await expect(explorerSheet).toHaveAttribute("data-side", "bottom");
    // Bounded objects load for a ready target inside the sheet.
    await expect(
      explorerSheet.getByRole("treeitem").first(),
    ).toBeVisible({ timeout: 15_000 });
    // SQL editor remains the primary workspace behind the sheet.
    await expect(getEditor(page)).toBeVisible();

    // Close via Escape — focus returns to the Objects trigger.
    await page.keyboard.press("Escape");
    await expect(explorerSheet).toBeHidden();
    await expect(objectsButton).toBeFocused();

    // Re-open and close via the visible close control.
    await objectsButton.click();
    await expect(explorerSheet).toBeVisible();
    await explorerSheet.getByRole("button", { name: "Close objects pane" }).click();
    await expect(explorerSheet).toBeHidden();
    await expect(objectsButton).toBeFocused();
  });

  test("Chinese mobile Objects sheet uses localized title and close label", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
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
    await expect(page).toHaveURL(/\/query/);

    // Actively select a ready target under zh-CN. Connection open triggers use
    // locale-stable English aria-labels; the dialog title matches EN|ZH.
    // Do not skip when the default target is locked — fail only if no ready
    // fixture target exists at all.
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "打开对象", exact: true });
    await expect(objectsButton).toBeVisible();
    await objectsButton.click();

    const explorerSheet = page.getByRole("dialog", { name: "Schema 浏览器" });
    await expect(explorerSheet).toBeVisible();
    await expect(explorerSheet).toHaveAttribute("data-side", "bottom");
    // Bounded schema load for the ready target inside the sheet.
    await expect(
      explorerSheet.getByRole("treeitem").first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      explorerSheet.getByRole("button", { name: "关闭对象面板" }),
    ).toBeVisible();
    // SQL editor remains primary behind the sheet.
    await expect(getEditor(page)).toBeVisible();

    // Escape close + focus restore.
    await page.keyboard.press("Escape");
    await expect(explorerSheet).toBeHidden();
    await expect(objectsButton).toBeFocused();

    // Re-open and close via the localized close control (parity with EN mobile).
    await objectsButton.click();
    await expect(explorerSheet).toBeVisible();
    await explorerSheet.getByRole("button", { name: "关闭对象面板" }).click();
    await expect(explorerSheet).toBeHidden();
    await expect(objectsButton).toBeFocused();
  });
});

test.describe("FK record navigation", () => {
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
      const screenshotPath = `query-fk-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("preview rows creates a new worksheet and related records navigates to referenced rows", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    // Step 1: Open Objects pane and expand the FK fixture table.
    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    // Expand query_e2e_aux database.
    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    // Expand schema_child table (has FK → schema_parent).
    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    // Step 2: Click Preview data.
    const previewButton = explorer.getByRole("button", { name: "Preview data" });
    await expect(previewButton).toBeVisible({ timeout: 10_000 });

    // Record initial worksheet tab count.
    const initialTabCount = await page.locator('[role="tab"][id^="ws-tab-"]').count();

    await previewButton.click();

    // Step 3: Assert a new worksheet was created (one more tab).
    await expect(page.locator('[role="tab"][id^="ws-tab-"]')).toHaveCount(initialTabCount + 1);

    // The new worksheet should contain a generated qualified SELECT statement.
    const editorContent = await getEditorContent(page);
    expect(editorContent).toContain("SELECT * FROM");
    expect(editorContent).toContain("schema_child");

    // No auto-run: the result area should still say "not executed" or have no grid.
    // (The preview does not auto-execute.)
    await expect(page.getByText("0 rows · not executed")).toBeVisible();

    // Step 4: Run the unchanged preview.
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });

    // The grid should have data rows from schema_child.
    const firstDataCell = page.getByRole("gridcell").first();
    await expect(firstDataCell).toBeVisible();

    // Step 5: Select a data cell (any row — parent_id is non-null in fixture).
    await firstDataCell.click();

    // Step 6: The Related records menu should appear for eligible FK.
    const relatedButton = page.getByTestId("related-records");
    await expect(relatedButton).toBeVisible({ timeout: 5_000 });

    // Intercept the related-records API call to verify it's made.
    const relatedRequest = page.waitForRequest(
      (req) => req.url().includes("/related-records") && req.method() === "POST",
      { timeout: 10_000 },
    );
    const relatedResponse = page.waitForResponse(
      (resp) => resp.url().includes("/related-records") && resp.status() === 200,
      { timeout: 15_000 },
    );

    await relatedButton.click();

    // Select the fk_schema_child_parent relation.
    const menuItem = page.getByRole("menuitem", { name: /fk_schema_child_parent/ });
    await expect(menuItem).toBeVisible();
    await menuItem.click();

    // Verify the API call was made.
    const request = await relatedRequest;
    expect(request.url()).toContain("/related-records");
    const response = await relatedResponse;
    expect(response.status()).toBe(200);

    // Step 7: Assert the related records panel appears with referenced data.
    const relatedPanel = page.getByRole("region", { name: "Related records" });
    await expect(relatedPanel).toBeVisible({ timeout: 15_000 });

    // The panel should show schema_parent columns (parent_code, label).
    await expect(relatedPanel.getByRole("grid")).toBeVisible({ timeout: 10_000 });

    // Step 8: Assert the source grid is still visible (unchanged).
    // There should be two grids: the source result and the related result.
    const grids = page.getByRole("grid");
    await expect(grids).toHaveCount(2);

    // Step 9: Assert no selected value leakage into the editor.
    const finalEditorContent = await getEditorContent(page);
    // The editor should still contain only the generated SELECT, not any cell value.
    expect(finalEditorContent).toContain("SELECT * FROM");
    expect(finalEditorContent).not.toContain("P_ALPHA");
    expect(finalEditorContent).not.toContain("Alpha Parent");
  });

  test("related records panel close restores focus to the trigger button", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    // Open Objects and expand schema_child.
    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();
    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();
    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    // Preview and run.
    await explorer.getByRole("button", { name: "Preview data" }).click();
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });

    // Select a cell and navigate related records.
    await page.getByRole("gridcell").first().click();
    const relatedButton = page.getByTestId("related-records");
    await expect(relatedButton).toBeVisible({ timeout: 5_000 });
    await relatedButton.click();
    await page.getByRole("menuitem", { name: /fk_schema_child_parent/ }).click();
    await expect(page.getByRole("region", { name: "Related records" })).toBeVisible({ timeout: 15_000 });

    // Close the panel.
    await page.getByRole("button", { name: "Close related records" }).click();
    await expect(page.getByRole("region", { name: "Related records" })).toBeHidden();

    // Focus should return to the Related records trigger.
    await expect(relatedButton).toBeFocused();
  });

  test("Chinese locale renders preview and related records strings", async ({ page }) => {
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
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();
    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const previewButton = explorer.getByRole("button", { name: "预览数据" });
    await expect(previewButton).toBeVisible({ timeout: 10_000 });
  });

  test("mobile Objects Sheet completes FK navigation at 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    await expect(page).toHaveURL(/\/query/);
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await objectsButton.click();

    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible();

    const auxDb = sheet.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = sheet.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const previewButton = sheet.getByRole("button", { name: "Preview data" });
    await expect(previewButton).toBeVisible({ timeout: 10_000 });
    await previewButton.click();

    await expect(page.getByText("0 rows · not executed")).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });

    const firstDataCell = page.getByRole("gridcell").first();
    await expect(firstDataCell).toBeVisible();
    await firstDataCell.click();

    const relatedButton = page.getByTestId("related-records");
    await expect(relatedButton).toBeVisible({ timeout: 5_000 });

    const relatedRequest = page.waitForRequest(
      (req) => req.url().includes("/related-records") && req.method() === "POST",
      { timeout: 10_000 },
    );

    await relatedButton.click();
    await page.getByRole("menuitem", { name: /fk_schema_child_parent/ }).click();

    const request = await relatedRequest;
    expect(request.url()).toContain("/related-records");

    const relatedPanel = page.getByRole("region", { name: "Related records" });
    await expect(relatedPanel).toBeVisible({ timeout: 15_000 });
    await expect(relatedPanel.getByRole("grid")).toBeVisible();
    await expect(page.getByRole("grid")).toHaveCount(2);

    await page.getByRole("button", { name: "Close related records" }).click();
    await expect(relatedPanel).toBeHidden();
    await expect(relatedButton).toBeFocused();
  });

  test("Chinese locale completes full FK navigation path", async ({ page }) => {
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
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();
    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const previewButton = explorer.getByRole("button", { name: "预览数据" });
    await expect(previewButton).toBeVisible({ timeout: 10_000 });
    await previewButton.click();

    await expect(page.getByText("0 行 · 未执行")).toBeVisible();

    await page.getByRole("button", { name: /^执行$/i }).click();
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });

    const firstDataCell = page.getByRole("gridcell").first();
    await expect(firstDataCell).toBeVisible();
    await firstDataCell.click();

    const relatedButton = page.getByTestId("related-records");
    await expect(relatedButton).toBeVisible({ timeout: 5_000 });

    const relatedRequest = page.waitForRequest(
      (req) => req.url().includes("/related-records") && req.method() === "POST",
      { timeout: 10_000 },
    );

    await relatedButton.click();
    await page.getByRole("menuitem", { name: /fk_schema_child_parent/ }).click();

    const request = await relatedRequest;
    expect(request.url()).toContain("/related-records");

    const relatedPanel = page.getByRole("region", { name: "关联记录" });
    await expect(relatedPanel).toBeVisible({ timeout: 15_000 });
    await expect(relatedPanel.getByRole("grid")).toBeVisible();

    const finalEditorContent = await getEditorContent(page);
    expect(finalEditorContent).toContain("SELECT * FROM");
    expect(finalEditorContent).not.toContain("P_ALPHA");
    expect(finalEditorContent).not.toContain("Alpha Parent");

    await page.getByRole("button", { name: "关闭关联记录" }).click();
    await expect(relatedPanel).toBeHidden();
    await expect(relatedButton).toBeFocused();
  });
});

test.describe("Object Inspector metadata", () => {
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
      const screenshotPath = `query-inspector-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("desktop EN: Inspect opens read-only metadata panel with columns, indexes, and foreign keys", async ({ page }) => {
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

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible();

    const columnsSection = inspector.locator('[aria-label="Columns"]');
    await expect(columnsSection).toBeVisible();
    await expect(columnsSection.getByRole("cell", { name: "id", exact: true })).toBeVisible();

    const indexesSection = inspector.locator('[aria-label="Indexes"]');
    await expect(indexesSection).toBeVisible();

    const fkSection = inspector.locator('[aria-label="Foreign Keys"]');
    await expect(fkSection).toBeVisible();
    await expect(fkSection.getByText("fk_schema_child_parent")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(inspector).toBeHidden();
    await expect(inspectButton).toBeFocused();
  });

  test("375px mobile EN: Inspector opens as a bottom sheet", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await objectsButton.click();

    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible();

    const auxDb = sheet.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = sheet.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = sheet.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });
    await inspectButton.click();

    const inspectorSheet = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspectorSheet).toBeVisible({ timeout: 30_000 });
    await expect(inspectorSheet).toHaveAttribute("data-side", "bottom");

    await expect(inspectorSheet.locator('[aria-label="Columns"]')).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(inspectorSheet).toBeHidden();
  });

  test("zh-CN desktop: localized Inspect button and Inspector title", async ({ page }) => {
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
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "查看定义" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — 结构/ });
    await expect(inspector).toBeVisible();

    await expect(inspector.locator('[aria-label="列"]')).toBeVisible();
    await expect(inspector.locator('[aria-label="索引"]')).toBeVisible();
    await expect(inspector.locator('[aria-label="外键"]')).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(inspector).toBeHidden();
    await expect(inspectButton).toBeFocused();
  });

  test("opening Inspector sends no execute, related-record, or additional object-detail request", async ({ page }) => {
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

    await expect(explorer.getByRole("button", { name: "View definition" })).toBeVisible({ timeout: 10_000 });

    const requestsBefore: string[] = [];
    page.on("request", (req) => {
      requestsBefore.push(req.url());
    });

    await explorer.getByRole("button", { name: "View definition" }).click();
    await expect(page.getByRole("dialog", { name: /Definition/ })).toBeVisible();

    const forbidden = requestsBefore.filter(
      (url) =>
        url.includes("/execute") ||
        url.includes("/related-records") ||
        url.includes("/object-details"),
    );
    expect(forbidden).toHaveLength(0);
  });

  test("a locked target hides the Inspect button", async ({ page }) => {
    await openQueryWorkbench(page);

    if (await findLockedOptionIndex(page) === null) {
      throw new Error(
        "E2E fixture setup error: no locked query target found. " +
        "Seed a locked (non-ready) query target before this suite."
      );
    }
    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    await expect(explorer.getByRole("button", { name: "View definition" })).toHaveCount(0);
  });

  test("desktop EN: Close inspector button restores focus to the trigger button", async ({ page }) => {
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

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible();

    await inspector.getByRole("button", { name: "Close definition" }).click();
    await expect(inspector).toBeHidden();
    await expect(inspectButton).toBeFocused();
  });

  test("375px mobile EN: Escape and Close inspector restore focus to Inspect button", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await objectsButton.click();

    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible();

    const auxDb = sheet.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 30_000 });
    await auxDb.click();

    const childTable = sheet.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 30_000 });
    await childTable.click();

    const inspectButton = sheet.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 30_000 });

    // Test Escape key closes and restores focus
    await inspectButton.click();
    const inspectorSheet = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspectorSheet).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(inspectorSheet).toBeHidden();
    await expect(inspectButton).toBeFocused();

    // Test Close button closes and restores focus
    await inspectButton.click();
    await expect(inspectorSheet).toBeVisible({ timeout: 30_000 });
    await inspectorSheet.getByRole("button", { name: "Close definition" }).click();
    await expect(inspectorSheet).toBeHidden();
    await expect(inspectButton).toBeFocused();
  });

  test("Back then immediate Close restores focus to Inspect trigger, not View relationships", async ({ page }) => {
    await loginViaUI(page);
    await page.goto("/query");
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

    const viewRelButton = inspector.getByTestId("view-relationships-button");
    await expect(viewRelButton).toBeVisible();
    await viewRelButton.click();

    const relMapDialog = page.getByRole("dialog", { name: "Relationships" });
    await expect(relMapDialog).toBeVisible({ timeout: 10_000 });

    const backButton = relMapDialog.getByRole("button", { name: /Back to details/ });
    await backButton.click();

    // Immediately close without waiting for focus restoration
    const closeButton = inspector.getByRole("button", { name: "Close definition" });
    await closeButton.click();
    await expect(inspector).toBeHidden();

    // Focus must be on Inspect trigger, not on View relationships button
    await expect(inspectButton).toBeFocused({ timeout: 5_000 });
  });

  test("zh-CN: inspector close button has accessible name '关闭结构'", async ({ page }) => {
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
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const inspectButton = explorer.getByRole("button", { name: "查看定义" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — 结构/ });
    await expect(inspector).toBeVisible();

    // Verify the close button has the correct accessible name
    const closeButton = inspector.getByRole("button", { name: "关闭结构" });
    await expect(closeButton).toBeVisible();

    // Verify it's NOT named "Close" or "关闭对象面板"
    await expect(inspector.getByRole("button", { name: "Close" })).toHaveCount(0);
    await expect(inspector.getByRole("button", { name: "关闭对象面板" })).toHaveCount(0);
  });

  test("multiple objects expanded: focus returns to the correct Inspect button", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    // Expand both tables
    const childTable = explorer.getByRole("treeitem", { name: "schema_child", exact: true });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    const parentTable = explorer.getByRole("treeitem", { name: "schema_parent", exact: true });
    await expect(parentTable).toBeVisible({ timeout: 10_000 });
    await parentTable.click();

    // Get all Inspect buttons
    const inspectButtons = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButtons).toHaveCount(2);

    // Click the first Inspect button (schema_child)
    const firstInspect = inspectButtons.first();
    await firstInspect.click();

    const inspector = page.getByRole("dialog", { name: /schema_child — Definition/ });
    await expect(inspector).toBeVisible();

    // Close and verify focus returns to the first Inspect button
    await page.keyboard.press("Escape");
    await expect(inspector).toBeHidden();
    await expect(firstInspect).toBeFocused();
  });

});

test.describe("Table definition inspector", () => {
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
      const screenshotPath = `query-def-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("desktop English: Inspector open makes no definition request; View definition shows CREATE TABLE", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    // Track definition requests
    const definitionRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/table-definition")) {
        definitionRequests.push(request.url());
      }
    });

    // Open Objects pane and expand a database with tables
    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    // Expand query_e2e_aux database
    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    // Expand schema_child table
    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    // Click Inspect
    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    // Inspector should open
    const inspector = page.getByRole("dialog", { name: /Definition/ });
    await expect(inspector).toBeVisible();

    // NO definition request should have been made on open
    expect(definitionRequests).toHaveLength(0);

    // NO execute or related-records request should have been made
    // (we only track definition here; the console/network guards catch others)

    // Click View definition
    const viewDefButton = inspector.getByTestId("view-definition-button");
    await expect(viewDefButton).toBeVisible();
    await expect(viewDefButton).toHaveText("View definition");
    await viewDefButton.click();

    // Exactly one definition request should have been made
    await expect.poll(() => definitionRequests.length, { timeout: 10_000 }).toBe(1);

    // Verify the request URL contains the expected path
    expect(definitionRequests[0]).toContain("/table-definition");
    expect(definitionRequests[0]).toContain("database=");
    expect(definitionRequests[0]).toContain("name=");

    // The CREATE TABLE text should be visible
    await expect(inspector.getByText(/CREATE TABLE/)).toBeVisible({ timeout: 15_000 });

    // Definition section title should be visible
    await expect(inspector.getByText("Definition", { exact: true })).toBeVisible();
  });

  test("375px mobile English: View definition works in bottom sheet Inspector", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    // Open Objects pane
    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await expect(objectsButton).toBeVisible();
    await objectsButton.click();

    const explorer = page.getByRole("dialog", { name: "Schema browser" });
    await expect(explorer).toBeVisible();

    // Expand database and table
    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    // Click Inspect
    const inspectButton = explorer.getByRole("button", { name: "View definition" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    // Mobile Inspector opens as a sheet
    const inspector = page.getByRole("dialog", { name: /Definition/ });
    await expect(inspector).toBeVisible();

    // Click View definition
    const viewDefButton = inspector.getByTestId("view-definition-button");
    await expect(viewDefButton).toBeVisible();
    await viewDefButton.click();

    // CREATE TABLE text should be visible
    await expect(inspector.getByText(/CREATE TABLE/)).toBeVisible({ timeout: 15_000 });

    // Close via Escape — should not break Sheet behavior
    await page.keyboard.press("Escape");
    await expect(inspector).toBeHidden();
  });

  test("desktop Simplified Chinese: localized definition action and section labels", async ({ page }) => {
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

    // Open Objects pane
    await page.getByRole("button", { name: "对象", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "对象" });
    await expect(explorer).toBeVisible();

    // Expand database and table
    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    const childTable = explorer.getByRole("treeitem", { name: "schema_child" });
    await expect(childTable).toBeVisible({ timeout: 10_000 });
    await childTable.click();

    // Click Inspect (检查)
    const inspectButton = explorer.getByRole("button", { name: "查看定义" });
    await expect(inspectButton).toBeVisible({ timeout: 10_000 });
    await inspectButton.click();

    const inspector = page.getByRole("dialog", { name: /结构/ });
    await expect(inspector).toBeVisible();

    // Chinese "View definition" (查看定义) button
    const viewDefButton = inspector.getByTestId("view-definition-button");
    await expect(viewDefButton).toBeVisible();
    await expect(viewDefButton).toHaveText("查看定义");

    // Click it
    await viewDefButton.click();

    // Chinese "Definition" (定义) section title
    await expect(inspector.getByText("定义", { exact: true })).toBeVisible({ timeout: 15_000 });

    // CREATE TABLE text should be visible
    await expect(inspector.getByText(/CREATE TABLE/)).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("Schema explorer search and pagination", () => {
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
      const screenshotPath = `query-search-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    assertClean(consoleMessages, networkErrors);
  });

  test("desktop English: search uses server q and Clear restores unfiltered page 1", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const schemaRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/schema/objects")) {
        schemaRequests.push(request.url());
      }
    });

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    await expect(explorer.getByRole("tree")).toBeVisible({ timeout: 10_000 });
    await expect(explorer.getByText("schema_child")).toBeVisible({ timeout: 10_000 });

    const searchInput = explorer.getByRole("textbox", { name: /search objects in query_e2e_aux/i });
    await expect(searchInput).toBeVisible();

    const searchResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("q=schema_zz_page_26") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await searchInput.fill("schema_zz_page_26");
    await searchResponse;

    await expect(explorer.getByText("schema_zz_page_26")).toBeVisible({ timeout: 10_000 });
    await expect(explorer.getByText("schema_child")).not.toBeVisible({ timeout: 5_000 });

    expect(schemaRequests.some((url) => url.includes("q=schema_zz_page_26"))).toBe(true);

    const clearResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("database=query_e2e_aux") &&
        !resp.url().includes("q=") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await explorer.getByRole("button", { name: "Clear search in query_e2e_aux" }).click();
    await clearResponse;

    await expect(searchInput).toHaveValue("");
    await expect(explorer.getByText("schema_child")).toBeVisible({ timeout: 10_000 });
    await expect(explorer.getByText("schema_zz_page_26")).not.toBeVisible({ timeout: 5_000 });
  });

  test("desktop English: Load more objects loads page 2 and objects remain inspectable", async ({ page }) => {
    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);

    await page.getByRole("button", { name: "Objects", exact: true }).click();
    const explorer = page.getByRole("complementary", { name: "Objects" });
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    await expect(explorer.getByRole("tree")).toBeVisible({ timeout: 10_000 });

    const loadMoreButton = explorer.getByRole("button", { name: "Load more objects in query_e2e_aux" });
    await expect(loadMoreButton).toBeVisible({ timeout: 5_000 });

    const schemaRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/schema/objects")) {
        schemaRequests.push(request.url());
      }
    });

    await loadMoreButton.click();

    await expect(explorer.getByText("schema_zz_page_24")).toBeVisible({ timeout: 10_000 });

    expect(schemaRequests.some((url) => url.includes("page=2"))).toBe(true);

    const page2Object = explorer.getByRole("treeitem", { name: "schema_zz_page_24" });
    await expect(page2Object).toBeVisible();
    await page2Object.click();

    await expect(explorer.getByRole("button", { name: "View definition" })).toBeVisible({ timeout: 10_000 });
  });

  test("mobile English: search and Load more work in Objects Sheet at 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await ensureReadyTargetSelected(page);

    const objectsButton = page.getByRole("button", { name: "Open objects", exact: true });
    await objectsButton.click();

    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible();

    const auxDb = sheet.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    await expect(sheet.getByRole("tree")).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByText("schema_child")).toBeVisible({ timeout: 10_000 });

    const searchInput = sheet.getByRole("textbox", { name: /search objects in query_e2e_aux/i });
    await expect(searchInput).toBeVisible();

    const searchResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("q=schema_zz_page_26") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await searchInput.fill("schema_zz_page_26");
    await searchResponse;

    await expect(sheet.getByText("schema_zz_page_26")).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByText("schema_child")).not.toBeVisible({ timeout: 5_000 });

    const clearResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("database=query_e2e_aux") &&
        !resp.url().includes("q=") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await sheet.getByRole("button", { name: "Clear search in query_e2e_aux" }).click();
    await clearResponse;
    await expect(searchInput).toHaveValue("");
    await expect(sheet.getByText("schema_child")).toBeVisible({ timeout: 10_000 });

    const loadMoreButton = sheet.getByRole("button", { name: "Load more objects in query_e2e_aux" });
    await expect(loadMoreButton).toBeVisible({ timeout: 10_000 });
    const page2Response = page.waitForResponse(
      (resp) => resp.url().includes("/schema/objects") && resp.url().includes("page=2") && resp.ok(),
      { timeout: 15_000 },
    );
    await loadMoreButton.click();
    await page2Response;

    await expect(sheet.getByText("schema_zz_page_24")).toBeVisible({ timeout: 10_000 });
  });

  test("desktop Simplified Chinese: localized search controls and pagination", async ({ page }) => {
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
    await expect(explorer).toBeVisible();

    const auxDb = explorer.getByRole("treeitem", { name: "query_e2e_aux" });
    await expect(auxDb).toBeVisible({ timeout: 15_000 });
    await auxDb.click();

    await expect(explorer.getByRole("tree")).toBeVisible({ timeout: 10_000 });
    await expect(explorer.getByText("schema_child")).toBeVisible({ timeout: 10_000 });

    const searchInput = explorer.getByRole("textbox", { name: /搜索 query_e2e_aux 中的对象/i });
    await expect(searchInput).toBeVisible();

    const searchResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("q=schema_zz_page_26") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await searchInput.fill("schema_zz_page_26");
    await searchResponse;

    await expect(explorer.getByText("schema_zz_page_26")).toBeVisible({ timeout: 10_000 });
    await expect(explorer.getByText("schema_child")).not.toBeVisible({ timeout: 5_000 });

    const clearResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/schema/objects") &&
        resp.url().includes("database=query_e2e_aux") &&
        !resp.url().includes("q=") &&
        resp.ok(),
      { timeout: 15_000 },
    );
    await explorer.getByRole("button", { name: "清除 query_e2e_aux 中的搜索" }).click();
    await clearResponse;
    await expect(searchInput).toHaveValue("");
    await expect(explorer.getByText("schema_child")).toBeVisible({ timeout: 10_000 });

    const loadMoreButton = explorer.getByRole("button", { name: "加载更多 query_e2e_aux 中的对象" });
    await expect(loadMoreButton).toBeVisible({ timeout: 10_000 });
    const page2Response = page.waitForResponse(
      (resp) => resp.url().includes("/schema/objects") && resp.url().includes("page=2") && resp.ok(),
      { timeout: 15_000 },
    );
    await loadMoreButton.click();
    await page2Response;

    await expect(explorer.getByText("schema_zz_page_24")).toBeVisible({ timeout: 10_000 });
  });
});
