import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";
import { checkBackendHealth } from "./harness/backend-health";
import { loginViaUI } from "./harness/auth";
import { getAuthToken, apiFetch } from "./api.helpers";
import {
  installSavedStatementTeardown,
  submitSavedStatementCreate,
  trackSavedStatement,
  teardownSavedStatements,
} from "./harness/saved-statement-teardown";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  takeExpectedConsoleStatusError,
  takeExpectedNetworkError,
  takeOptionalNetworkError,
  type ConsoleMessage,
} from "./harness/console-guards";
import {
  FIXTURE_ADMIN_EMAIL,
  FIXTURE_DIAGNOSTIC,
  PROBE_API_BASE,
  clearAndType,
  exactExecuteUrlForActiveTarget,
  findReadyOptionIndex,
  getEditorContent,
  installQueryWorkbenchHooks,
  noReadyTargetFixtureError,
  openQueryWorkbench,
  selectConnectionTarget,
  type ConsumableHttpExpectation,
} from "./harness/query-workbench";

installQueryWorkbenchHooks();

// ─── Phase 38R: Governed saved statements ───────────────────────────────────

test.describe("Saved statements (Phase 38R)", () => {
  installSavedStatementTeardown();
  let consumableHttpErrors: ConsumableHttpExpectation[] = [];
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];
  // Generate a unique suffix per-test (not per-describe) for --repeat-each safety.
  function uniqueSuffix(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  test.beforeEach(async ({ page }) => {
    consumableHttpErrors = [];
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [
        /Fast Refresh/,
        /HMR/,
        /Download the React DevTools/,
        /favicon/,
        /Failed to load resource/,
        /500/,
        /Internal Server Error/,
        /hydrat/i,
      ],
      allowedWarnings: [/was preloaded using link preload but not used/],
    });
    networkErrors = collectNetworkErrors(page);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const screenshotPath = `saved-stmts-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    let remainingNetwork = networkErrors;
    let remainingConsole = consoleMessages;
    for (const expected of consumableHttpErrors) {
      remainingNetwork = takeExpectedNetworkError(remainingNetwork, {
        method: expected.method,
        url: expected.url,
        status: expected.status,
      });
      if (expected.consumeConsoleStatusEcho) {
        remainingConsole = takeExpectedConsoleStatusError(
          remainingConsole,
          expected.status,
        );
      }
    }
    assertClean(remainingConsole, remainingNetwork);
  });

  test("personal save, list, load, and delete flow (desktop EN)", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    // Switch to Saved sheets tab
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(/no saved queries yet|loading/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // Click "Save personal" to open the create dialog
    await page.locator('[aria-label*="Save current statement as personal"]').click();

    // The create dialog title should appear
    await expect(
      page.getByText("Save as personal query").first(),
    ).toBeVisible({ timeout: 5_000 });

    // Fill in a name using the visible input
    const nameInput = page.getByLabel(/statement name/i).first();
    const testSuffix = uniqueSuffix();
    const testName = `E2E test ${testSuffix}`;
    await nameInput.fill(testName);

    // Statement textarea should be pre-filled (scoped to the dialog: the
    // worksheet CodeMirror editor shares the "SQL statement" label).
    const stmtTextarea = page
      .getByRole("dialog", { name: /save as personal query|保存为个人查询/i })
      .getByLabel(/sql statement|SQL 语句/i);
    const stmtValue = await stmtTextarea.inputValue();
    expect(stmtValue.length).toBeGreaterThan(0);

    // Submit — record the 201 id before later assertions so afterEach can
    // DELETE even if load/run/delete UI assertions fail.
    await submitSavedStatementCreate(page, () =>
      page.getByRole("button", { name: /^create$/i }).first().click(),
    );

    // The saved statement should appear in the list
    await expect(page.getByText(testName).first()).toBeVisible({
      timeout: 10_000,
    });

    // Load the saved statement — must be side-effect-free (no execute, explain,
    // schema, history, or related-record requests).
    const requestsDuringLoad: string[] = [];
    const onRequest = (req: { url: () => string }) => requestsDuringLoad.push(req.url());
    page.on("request", onRequest);
    await page
      .getByRole("button", { name: new RegExp(`load e2e test ${testSuffix}`, "i") })
      .first()
      .click();

    // Switch to Worksheet tab to verify the loaded statement
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect
      .poll(() => getEditorContent(page), { timeout: 10_000 })
      .toContain("select");

    // Assert Load was side-effect-free: no execute, explain, schema, history,
    // or related-record requests were fired.
    page.off("request", onRequest);
    const sideEffectUrls = requestsDuringLoad.filter(
      (u) =>
        u.includes("/execute") ||
        u.includes("/explain") ||
        u.includes("/schema/") ||
        /\/query-targets\/[^/]+\/executions/.test(u) ||
        u.includes("/related-record"),
    );
    expect(
      sideEffectUrls,
      `Load must not fire side-effect requests, but got: ${sideEffectUrls.join(", ")}`,
    ).toHaveLength(0);

    // Verify Run after Load still uses governed execution chain:
    // Click Run, intercept the execute request, and verify it hits the governed
    // endpoint with a valid response (disclosure applied, no raw leak).
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    const runBtn = page.getByRole("button", { name: /run|执行/i }).first();
    await expect(runBtn).toBeEnabled({ timeout: 5_000 });
    const executeUrl = await exactExecuteUrlForActiveTarget(page);
    expect(executeUrl, "execute URL must target governed endpoint").toContain("/execute");

    // Actually click Run and verify the governed execution response.
    const execResponsePromise = page.waitForResponse(
      (resp) => resp.url().includes("/execute") && resp.request().method() === "POST",
    );
    await runBtn.click();
    const execResponse = await execResponsePromise;
    expect(execResponse.status(), "governed execute must return 200").toBe(200);
    const execBody = await execResponse.json();
    // The governed response must include columns and rows (disclosure applied),
    // never raw server-side fields.
    expect(execBody).toHaveProperty("columns");
    expect(Array.isArray(execBody.columns)).toBe(true);
    expect(execBody.columns.length).toBeGreaterThan(0);

    // Switch back to Saved sheets tab to delete
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(testName).first()).toBeVisible({
      timeout: 10_000,
    });
    await page
      .getByRole("button", { name: new RegExp(`delete e2e test ${testSuffix}`, "i") })
      .first()
      .click();

    // Confirm deletion
    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog.first()).toBeVisible({ timeout: 5_000 });
    await deleteDialog.first().getByRole("button", { name: /^delete$/i }).click();

    // Statement should be removed from the list. The polite announcement still
    // contains the name, so assert the row control is gone rather than the text.
    await expect(page.getByRole("button", { name: new RegExp(`delete ${testName}`, "i") })).toHaveCount(0);
  });

  test("saved statements create dialog opens at 375px mobile", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    await page.setViewportSize({ width: 375, height: 812 });
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    // Switch to Saved sheets tab
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(/no saved queries yet|loading/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    // Click Save personal
    await page.locator('[aria-label*="Save current statement as personal"]').click();

    // The create form should appear (Sheet at mobile viewport)
    await expect(
      page.getByText("Save as personal query").first(),
    ).toBeVisible({ timeout: 5_000 });

    // Fill in name
    const nameInput = page.getByLabel(/statement name/i).first();
    const mobileTestName = `Mobile test ${Date.now().toString(36)}`;
    await nameInput.fill(mobileTestName);

    await submitSavedStatementCreate(page, () =>
      page.getByRole("button", { name: /^create$/i }).first().click(),
    );

    // The saved statement should appear in the list
    await expect(page.getByText(mobileTestName)).toBeVisible({
      timeout: 10_000,
    });

    // Clean up — wait for the DELETE API response before asserting removal.
    const deleteResponse = page.waitForResponse(
      (resp) => resp.request().method() === "DELETE" && resp.url().includes("/saved-statements/"),
    );
    await page
      .getByRole("button", { name: new RegExp(`delete ${mobileTestName}`, "i") })
      .first()
      .click();
    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog.first()).toBeVisible({ timeout: 5_000 });
    await deleteDialog.first().getByRole("button", { name: /^delete$/i }).click();
    await deleteResponse;
    await expect(page.getByRole("button", { name: new RegExp(`delete ${mobileTestName}`, "i") })).toHaveCount(0);
  });

  test("saved statements panel shows zh-CN translations", async ({ page }) => {
    // Set zh-CN locale cookie before navigation
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "zh-CN",
        domain: "localhost",
        path: "/",
      },
    ]);
    await loginViaUI(page);
    await page.locator('a[href="/query"]').first().click();
    await expect(page).toHaveURL(/\/query/);

    // Wait for the workbench to load with zh-CN locale
    await expect(
      page.getByRole("button", { name: /执行/i }),
    ).toBeVisible({ timeout: 15_000 });

    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    // The tab should show zh-CN label
    await expect(
      page.getByRole("tab", { name: /已保存脚本/i }),
    ).toBeVisible({ timeout: 10_000 });

    // Click the tab
    await page.getByRole("tab", { name: /已保存脚本/i }).click();

    // The save button should show zh-CN text
    await expect(
      page.getByRole("button", { name: /保存为个人/i }),
    ).toBeVisible({ timeout: 10_000 });
  });

  test("desktop EN: parameterized personal template loads typed form", async ({ page }) => {
    await exerciseParameterizedTemplateLoad(page, { locale: "en" });
  });

  test("375px EN: parameterized personal template loads typed form", async ({ page }) => {
    await exerciseParameterizedTemplateLoad(page, {
      locale: "en",
      viewport: { width: 375, height: 812 },
    });
  });

  test("desktop zh-CN: parameterized personal template loads typed form", async ({ page }) => {
    await exerciseParameterizedTemplateLoad(page, { locale: "zh-CN" });
  });

  // ─── Phase 38X-4C: terminal delete state machine (Issue #43) ─────────

  /**
   * Create a saved statement through the real UI and return its id + target
   * from the real create API response. No mocks, no route bypass.
   */
  async function createSavedStatementViaUi(
    page: Page,
    locale: "en" | "zh-CN",
    name: string,
  ): Promise<{ id: number; targetResourceId: number }> {
    await page
      .getByRole("button", {
        name:
          locale === "en"
            ? /Save current statement as personal/i
            : /将当前语句保存为个人查询/,
      })
      .first()
      .click();
    await fillSaveDialog(page, name, "SELECT 1");
    const created = await submitSavedStatementCreate(page, () =>
      page
        .getByRole("button", { name: locale === "en" ? /^create$/i : /^创建$/ })
        .first()
        .click(),
    );
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 10_000 });
    return created;
  }

  test("desktop EN: deleting an already-removed saved statement closes the dialog, refreshes, and announces absence", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByRole("textbox", { name: /search saved statements/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const name = `Gone ${suffix}`;
    const { id, targetResourceId } = await createSavedStatementViaUi(page, "en", name);
    const token = await getAuthToken("admin");
    // Remove it through the real API so the next UI delete hits 404.
    await apiFetch(`/query-targets/${targetResourceId}/saved-statements/${id}`, {
      method: "DELETE",
      token,
    });

    // The stale row is still shown; its delete must now resolve to 404.
    consumableHttpErrors.push({
      method: "DELETE",
      url: `http://localhost:3100/api/proxy/query-targets/${targetResourceId}/saved-statements/${id}`,
      status: 404,
    });
    await page.getByRole("button", { name: `Delete ${name}` }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toBeVisible({ timeout: 5_000 });
    await dialog.first().getByRole("button", { name: /^delete$/i }).click();

    // Dialog closes, list refreshes, row is gone, and the announcement is
    // absence (never a success claim).
    await expect(dialog.first()).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: `Delete ${name}` })).toHaveCount(0);
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: /is no longer available/i }).first(),
    ).toBeAttached();
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: `${name} deleted.` }),
    ).toHaveCount(0);
  });

  test("375px EN: deleting an already-removed saved statement announces absence without success", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    await page.setViewportSize({ width: 375, height: 812 });
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByRole("textbox", { name: /search saved statements/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const name = `Gone ${suffix}`;
    const { id, targetResourceId } = await createSavedStatementViaUi(page, "en", name);
    const token = await getAuthToken("admin");
    await apiFetch(`/query-targets/${targetResourceId}/saved-statements/${id}`, {
      method: "DELETE",
      token,
    });

    consumableHttpErrors.push({
      method: "DELETE",
      url: `http://localhost:3100/api/proxy/query-targets/${targetResourceId}/saved-statements/${id}`,
      status: 404,
    });
    await page.getByRole("button", { name: `Delete ${name}` }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toBeVisible({ timeout: 5_000 });
    await dialog.first().getByRole("button", { name: /^delete$/i }).click();

    await expect(dialog.first()).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: `Delete ${name}` })).toHaveCount(0);
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: /is no longer available/i }).first(),
    ).toBeAttached();
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: `${name} deleted.` }),
    ).toHaveCount(0);
  });

  test("desktop zh-CN: deleting an already-removed saved statement announces absence in Chinese", async ({
    page,
  }) => {
    await page.context().addCookies([
      { name: "controlhub.locale", value: "zh-CN", domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    await page.getByRole("tab", { name: /已保存脚本/i }).click();
    await expect(
      page.getByRole("textbox", { name: /搜索已保存的语句/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const name = `已删 ${suffix}`;
    const { id, targetResourceId } = await createSavedStatementViaUi(page, "zh-CN", name);
    const token = await getAuthToken("admin");
    await apiFetch(`/query-targets/${targetResourceId}/saved-statements/${id}`, {
      method: "DELETE",
      token,
    });

    consumableHttpErrors.push({
      method: "DELETE",
      url: `http://localhost:3100/api/proxy/query-targets/${targetResourceId}/saved-statements/${id}`,
      status: 404,
    });
    await page.getByRole("button", { name: `删除 ${name}` }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toBeVisible({ timeout: 5_000 });
    await dialog.first().getByRole("button", { name: /^删除$/i }).click();

    await expect(dialog.first()).toBeHidden({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: `删除 ${name}` })).toHaveCount(0);
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: /已不可用/ }).first(),
    ).toBeAttached();
    await expect(
      page.locator('[aria-live="polite"]').filter({ hasText: `${name} 已删除。` }),
    ).toHaveCount(0);
  });

  test("375px EN: saved sheets search occupies its own row with no horizontal overflow", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    await page.setViewportSize({ width: 375, height: 812 });
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByRole("textbox", { name: /search saved statements/i }).first(),
    ).toBeVisible({ timeout: 10_000 });

    const search = page.getByRole("textbox", { name: /search saved statements/i }).first();
    const create = page
      .getByRole("button", { name: /Save current statement as personal/i })
      .first();
    const searchBox = await search.boundingBox();
    const createBox = await create.boundingBox();
    expect(searchBox).not.toBeNull();
    expect(createBox).not.toBeNull();
    // Search occupies its own row: the create action sits fully below it.
    expect(createBox!.y).toBeGreaterThanOrEqual(
      (searchBox!.y ?? 0) + (searchBox!.height ?? 0) - 1,
    );
    // No horizontal overflow on the page at 375px.
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

/**
 * Fill both save-dialog fields (name + statement) and verify the values
 * committed. Guards a load-induced controlled-input race observed under
 * full-suite runs where a fill could land in the wrong field or be lost;
 * refills once, then fails loudly with the actual field values.
 */
async function fillSaveDialog(
  page: Page,
  name: string,
  statement: string,
): Promise<void> {
  const saveDialog = page.getByRole("dialog", { name: /save as personal query|保存为个人查询/i });
  const nameField = saveDialog.getByLabel(/statement name|语句名称/i);
  const stmtField = saveDialog.getByLabel(/SQL statement|SQL 语句/i);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await nameField.fill(name);
    await stmtField.fill(statement);
    const nameOk = (await nameField.inputValue()) === name;
    const stmtOk = (await stmtField.inputValue()) === statement;
    if (nameOk && stmtOk) return;
  }
  throw new Error(
    `save dialog fields did not commit: name="${await nameField.inputValue()}" statement="${await stmtField.inputValue()}"`,
  );
}

async function exerciseParameterizedTemplateLoad(
  page: Page,
  options: {
    locale: "en" | "zh-CN";
    viewport?: { width: number; height: number };
  },
): Promise<void> {
  if (options.locale === "en") {
    await openQueryWorkbench(page);
  } else {
    await page.context().addCookies([
      { name: "controlhub.locale", value: options.locale, domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
  }
  if (options.viewport) await page.setViewportSize(options.viewport);

  const readyIndex = await findReadyOptionIndex(page);
  if (readyIndex === null) throw noReadyTargetFixtureError();
  await selectConnectionTarget(page, readyIndex);
  await page.getByRole("tab", { name: options.locale === "en" ? /saved sheets/i : /已保存脚本/i }).click();

  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const savedName = `Parameterized ${suffix}`;
  await page
    .getByRole("button", {
      name: options.locale === "en" ? /Save current statement as personal/i : /将当前语句保存为个人查询/,
    })
    .click();
  await fillSaveDialog(page, savedName, "SELECT :status AS status");
  await page.getByRole("button", { name: options.locale === "en" ? /add parameter/i : /添加参数/i }).first().click();
  await page.getByTestId("parameter-row-0").locator("input").fill("status");

  const createRequest = page.waitForRequest(
    (request) => request.method() === "POST" && /saved-statements$/.test(request.url()),
  );
  await submitSavedStatementCreate(page, () =>
    page.getByRole("button", { name: options.locale === "en" ? /^create$/i : /^创建$/ }).first().click(),
  );
  expect((await createRequest).postDataJSON()).toMatchObject({
    name: savedName,
    statement: "SELECT :status AS status",
    parameters: [{ name: "status", type: "string" }],
  });
  await expect(page.getByText(savedName).first()).toBeVisible({ timeout: 10_000 });

  const requestsDuringLoad: string[] = [];
  const onRequest = (request: { url: () => string }) => requestsDuringLoad.push(request.url());
  page.on("request", onRequest);
  await page
    .getByRole("button", {
      name: new RegExp(`${options.locale === "en" ? "load" : "加载"} ${savedName}`, "i"),
    })
    .first()
    .click();
  await page
    .getByRole("tab", { name: options.locale === "en" ? /^worksheet$/i : /^工作表$/ })
    .first()
    .click();
  await expect(
    page.getByLabel(options.locale === "en" ? "status value" : "status 参数值"),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(options.locale === "en" ? "Parameters" : "参数").first()).toBeVisible();
  page.off("request", onRequest);
  expect(
    requestsDuringLoad.filter((url) =>
      /\/execute|\/explain|\/schema\/|\/query-targets\/[^/]+\/executions|\/related-record|\/disclosure/.test(url),
    ),
  ).toHaveLength(0);

  await page.getByRole("tab", { name: options.locale === "en" ? /saved sheets/i : /已保存脚本/i }).click();
  await page
    .getByRole("button", {
      name: new RegExp(`${options.locale === "en" ? "delete" : "删除"} ${savedName}`, "i"),
    })
    .first()
    .click();
  const deleteDialog = page.getByRole("alertdialog");
  await expect(deleteDialog.first()).toBeVisible({ timeout: 5_000 });
  await deleteDialog.first().getByRole("button", { name: options.locale === "en" ? /^delete$/i : /^删除$/ }).click();
  await expect(
    page.getByRole("button", {
      name: new RegExp(`${options.locale === "en" ? "delete" : "删除"} ${savedName}`, "i"),
    }),
  ).toHaveCount(0);
}

// ─── Phase 38W-3: Governed template execution ───────────────────────────────

test.describe("Phase 38W-3: governed template execution", () => {
  installSavedStatementTeardown();
  let consumableHttpErrors: ConsumableHttpExpectation[] = [];
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];

  function uniqueSuffix(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  const TEMPLATE_STATEMENT =
    "SELECT id, payload FROM qe_explain_big WHERE id > :minimum_id ORDER BY id";

  test.beforeEach(async ({ page }) => {
    consumableHttpErrors = [];
    // Precise base guard only; expected 400/403 echoes are consumed one-shot
    // via consumableHttpErrors, never a broad allowlist.
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [
        /Fast Refresh/,
        /HMR/,
        /Download the React DevTools/,
      ],
      allowedWarnings: [/was preloaded using link preload but not used/],
    });
    networkErrors = collectNetworkErrors(page);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const screenshotPath = `tpl-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    let remainingNetwork = networkErrors;
    let remainingConsole = consoleMessages;
    for (const expected of consumableHttpErrors) {
      remainingNetwork = takeExpectedNetworkError(remainingNetwork, {
        method: expected.method,
        url: expected.url,
        status: expected.status,
      });
      if (expected.consumeConsoleStatusEcho) {
        remainingConsole = takeExpectedConsoleStatusError(
          remainingConsole,
          expected.status,
        );
      }
    }
    assertClean(remainingConsole, remainingNetwork);
  });

  async function openReadyWorksheet(page: Page): Promise<string> {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    const targetId = new URL(page.url()).searchParams.get("targetId");
    if (!targetId || !/^\d+$/.test(targetId)) throw noReadyTargetFixtureError();
    return targetId;
  }

  async function createPersonalTemplate(
    page: Page,
    options: { name: string; statement: string; paramName: string; paramType: "string" | "integer" },
  ): Promise<void> {
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await page.locator('[aria-label*="Save current statement as personal"]').click();
    await expect(page.getByText("Save as personal query").first()).toBeVisible({ timeout: 5_000 });
    await fillSaveDialog(page, options.name, options.statement);
    await page.getByRole("button", { name: /add parameter/i }).first().click();
    const row = page.getByTestId("parameter-row-0");
    await row.locator("input").fill(options.paramName);
    if (options.paramType !== "string") {
      await row.getByLabel(/type/i).selectOption(options.paramType);
    }
    await submitSavedStatementCreate(page, () =>
      page.getByRole("button", { name: /^create$/i }).first().click(),
    );
    await expect(page.getByText(options.name).first()).toBeVisible({ timeout: 10_000 });
  }

  async function loadTemplate(page: Page, name: string): Promise<void> {
    await page.getByRole("button", { name: new RegExp(`load ${name}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByLabel("minimum_id value")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Template mode").first()).toBeVisible();
  }

  async function deleteTemplate(page: Page, name: string): Promise<void> {
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await page.getByRole("button", { name: new RegExp(`delete ${name}`, "i") }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toBeVisible({ timeout: 5_000 });
    await dialog.first().getByRole("button", { name: /^delete$/i }).click();
    await expect(page.getByRole("button", { name: new RegExp(`delete ${name}`, "i") })).toHaveCount(0);
  }

  /** Fill the template form and wait for the template-execute request. */
  async function runTemplate(
    page: Page,
    value: string,
  ): Promise<PlaywrightRequest> {
    await page.getByLabel("minimum_id value").fill(value);
    const request = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    return request;
  }

  test("successful typed template execution uses the saved-statement execute route", async ({ page }) => {
    const targetId = await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template exec ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    const requestsDuringRun: string[] = [];
    const onRequest = (req: PlaywrightRequest) => requestsDuringRun.push(req.url());
    page.on("request", onRequest);
    const request = await runTemplate(page, "0");
    page.off("request", onRequest);
    const runUrl = new URL(request.url());
    expect(runUrl.pathname).toMatch(/\/query-targets\/\d+\/saved-statements\/\d+\/execute$/);
    expect(runUrl.searchParams.get("targetId")).toBeNull();

    const body = request.postDataJSON() as {
      values?: Record<string, unknown>;
      maxRows?: number;
      pagination?: { page: number; pageSize: number };
      statement?: string;
      parameters?: unknown;
    };
    expect(body.values).toEqual({ minimum_id: 0 });
    expect(body.maxRows).toBeGreaterThan(0);
    expect(body.pagination).toEqual({ page: 1, pageSize: 10 });
    expect(body.statement).toBeUndefined();
    expect(body.parameters).toBeUndefined();

    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("row-001").first()).toBeVisible();
    // The ordinary execute route must never be used while in template mode.
    expect(
      requestsDuringRun.filter((url) =>
        /\/query-targets\/\d+\/execute$/.test(new URL(url).pathname),
      ),
    ).toHaveLength(0);

    await deleteTemplate(page, name);
    expect(targetId).toMatch(/^\d+$/);
  });

  test("controlled field validation shows a localized error without leaking the value", async ({ page }) => {
    await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template invalid ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    // A non-integer number passes client conversion but must be rejected by the
    // server's typed-value validation.
    await page.getByLabel("minimum_id value").fill("1.5");
    const request = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    const invalidRequest = await request;
    const body = invalidRequest.postDataJSON() as { values?: Record<string, unknown> };
    expect(body.values).toEqual({ minimum_id: 1.5 });
    consumableHttpErrors = [
      { method: "POST", url: invalidRequest.url(), status: 400, consumeConsoleStatusEcho: true },
    ];

    await expect(page.getByText("Value does not match the expected type").first()).toBeVisible({
      timeout: 10_000,
    });
    // The controlled error never echoes the supplied value or SQL; the value
    // stays only in the input (retained for repair).
    await expect(page.getByLabel("minimum_id value")).toHaveValue("1.5");
    const errorArea = page.locator('[role="alert"]').filter({ hasText: "Value does not match" });
    await expect(errorArea).not.toContainText("1.5");
    await expect(errorArea).not.toContainText("qe_explain_big");
    await expect(page.getByRole("grid")).not.toBeVisible();

    await deleteTemplate(page, name);
  });

  test("template load is inert: no execute/explain/schema/history/related/disclosure requests", async ({ page }) => {
    await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template inert ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });

    const requestsDuringLoad: string[] = [];
    const onRequest = (request: PlaywrightRequest) => requestsDuringLoad.push(request.url());
    page.on("request", onRequest);
    await loadTemplate(page, name);
    page.off("request", onRequest);

    expect(
      requestsDuringLoad.filter((url) =>
        /\/execute|\/explain|\/schema\/|\/query-targets\/[^/]+\/executions|\/related-record|\/disclosure/.test(url),
      ),
    ).toHaveLength(0);

    await deleteTemplate(page, name);
  });

  test("template pagination stays on the template-execute route for every page", async ({ page }) => {
    await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template pages ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    await runTemplate(page, "0");
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: /next page/i })).toBeEnabled({ timeout: 10_000 });

    const nextRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    const requestsDuringNext: string[] = [];
    const onRequest = (req: PlaywrightRequest) => requestsDuringNext.push(req.url());
    page.on("request", onRequest);
    await page.getByRole("button", { name: /next page/i }).click();
    const body = (await nextRequest).postDataJSON() as {
      values?: Record<string, unknown>;
      pagination?: { page: number; pageSize: number };
    };
    page.off("request", onRequest);
    expect(body.values).toEqual({ minimum_id: 0 });
    expect(body.pagination).toEqual({ page: 2, pageSize: 10 });

    await expect(page.getByText("Page 2").first()).toBeVisible({ timeout: 10_000 });
    // Template paging never falls back to the ordinary execute route.
    expect(
      requestsDuringNext.filter((url) =>
        /\/query-targets\/\d+\/execute$/.test(new URL(url).pathname),
      ),
    ).toHaveLength(0);

    await deleteTemplate(page, name);
  });

  test("a later disclosure-policy change blocks a subsequent template page", async ({ page }) => {
    const targetId = await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template disclosure ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    const firstRequest = await runTemplate(page, "0");
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });
    const templateUrl = firstRequest.url();

    const token = await getAuthToken();
    const apiBase = process.env.CONTROLHUB_API_PROXY_URL ?? "http://localhost:3100";
    const policyUrl = `${apiBase}/query-disclosure-policies?targetResourceId=${targetId}&databaseName=query_e2e&objectName=qe_explain_big&columnName=payload`;
    try {
      const remove = await fetch(policyUrl, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(remove.status).toBe(204);

      consumableHttpErrors = [
        { method: "POST", url: templateUrl, status: 403, consumeConsoleStatusEcho: true },
      ];
      await page.getByRole("button", { name: /next page/i }).click();
      await expect(page.getByText(/blocked by result disclosure policy/i).first()).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByRole("grid")).not.toBeVisible();
    } finally {
      const restore = await fetch(`${apiBase}/query-disclosure-policies`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetResourceId: Number(targetId),
          databaseName: "query_e2e",
          objectName: "qe_explain_big",
          columnName: "payload",
          mode: "raw_copy_allowed",
        }),
      });
      expect(restore.status).toBe(201);
    }

    await deleteTemplate(page, name);
  });

  test("editing the SQL exits template mode and restores the ordinary run route", async ({ page }) => {
    await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template edit ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);
    await expect(page.getByText("Template mode").first()).toBeVisible();

    await clearAndType(page, "SELECT id, payload FROM qe_explain_big ORDER BY id LIMIT 5");
    await expect(page.getByText("Template mode")).toHaveCount(0);

    const ordinaryRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/query-targets\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    const body = (await ordinaryRequest).postDataJSON() as { statement?: string };
    expect(body.statement).toContain("qe_explain_big");
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });

    await deleteTemplate(page, name);
  });

  test("editing SQL suppresses a stale template result and refresh discards values", async ({ page }) => {
    await openReadyWorksheet(page);
    const suffix = uniqueSuffix();
    const name = `Template stale ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    await runTemplate(page, "0");
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("row-001").first()).toBeVisible();

    // Editing the SQL exits template mode and invalidates the stale result.
    await clearAndType(page, "SELECT id FROM qe_explain_big ORDER BY id LIMIT 3");
    await expect(page.getByText("Template mode")).toHaveCount(0);
    await expect(page.getByRole("grid")).not.toBeVisible();
    await expect(page.getByText("row-001")).toHaveCount(0);

    // Values live only in worksheet memory: a reload restores an empty form.
    await page.reload();
    await expect(page.getByRole("tab", { name: /saved sheets/i })).toBeVisible({ timeout: 10_000 });
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode")).toHaveCount(0);

    await deleteTemplate(page, name);
  });

  test("template form and execution remain operable at 375px (desktop EN)", async ({ page }) => {
    const targetId = await openReadyWorksheet(page);
    // The /query sidebar link is desktop-only; shrink the viewport after the
    // workbench is open so the template form and paging remain operable.
    await page.setViewportSize({ width: 375, height: 812 });
    const suffix = uniqueSuffix();
    const name = `Template mobile ${suffix}`;
    await createPersonalTemplate(page, {
      name,
      statement: TEMPLATE_STATEMENT,
      paramName: "minimum_id",
      paramType: "integer",
    });
    await loadTemplate(page, name);

    const request = await runTemplate(page, "0");
    expect(new URL(request.url()).pathname).toMatch(/\/saved-statements\/\d+\/execute$/);
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });

    await deleteTemplate(page, name);
    expect(targetId).toMatch(/^\d+$/);
  });

  test("template execution and localized validation render in zh-CN", async ({ page }) => {
    await page.context().addCookies([
      { name: "controlhub.locale", value: "zh-CN", domain: "localhost", path: "/" },
    ]);
    await loginViaUI(page);
    await page.goto("/query");
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /已保存脚本/i }).click();
    const suffix = uniqueSuffix();
    const name = `模板执行 ${suffix}`;
    await page.locator('[aria-label*="将当前语句保存为个人查询"]').click();
    await expect(page.getByText("保存为个人查询").first()).toBeVisible({ timeout: 5_000 });
    await fillSaveDialog(page, name, TEMPLATE_STATEMENT);
    await page.getByRole("button", { name: /添加参数/i }).first().click();
    const row = page.getByTestId("parameter-row-0");
    await row.locator("input").fill("minimum_id");
    await row.getByLabel(/类型/i).selectOption("integer");
    await submitSavedStatementCreate(page, () =>
      page.getByRole("button", { name: /^创建$/i }).first().click(),
    );
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: new RegExp(`加载 ${name}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^工作表$/ }).first().click();
    await expect(page.getByLabel("minimum_id 参数值")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("模板模式").first()).toBeVisible();

    await page.getByLabel("minimum_id 参数值").fill("1.5");
    const request = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^执行$/i }).click();
    const invalidRequest = await request;
    consumableHttpErrors = [
      { method: "POST", url: invalidRequest.url(), status: 400, consumeConsoleStatusEcho: true },
    ];
    await expect(page.getByText("值与预期类型不匹配").first()).toBeVisible({ timeout: 10_000 });

    await page.getByLabel("minimum_id 参数值").fill("0");
    await page.getByRole("button", { name: /^执行$/i }).click();
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 10_000 });

    await page.getByRole("tab", { name: /已保存脚本/i }).click();
    await page.getByRole("button", { name: new RegExp(`删除 ${name}`, "i") }).first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toBeVisible({ timeout: 5_000 });
    await dialog.first().getByRole("button", { name: /^删除$/ }).click();
    await expect(page.getByRole("button", { name: new RegExp(`删除 ${name}`) })).toHaveCount(0);
  });
});

// ─── Issue #5: shared-template mutation affordance ──────────────────────────

test.describe("Saved statements shared template affordance (Issue #5)", () => {
  installSavedStatementTeardown();
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];
  let consumableHttpErrors: Array<{
    method: string;
    url: string;
    status: number;
    consumeConsoleStatusEcho?: boolean;
  }> = [];

  const SHARED_TEMPLATE_NAME = "E2E shared template";
  const SHARED_TEMPLATE_STATEMENT = "SELECT 1";
  const SHARED_PARAM_TEMPLATE_NAME = "E2E shared param template";
  const SHARED_PARAM_TEMPLATE_STATEMENT =
    "SELECT id, payload FROM qe_explain_big WHERE id > :minimum_id ORDER BY id";
  const SHARED_PARAM_DECLARATIONS = [{ name: "minimum_id", type: "integer" }] as const;

  // beforeAll-created shared templates are still Saved Statements: track them
  // so afterAll can delete them even when tests fail (AC1 of issue #50).
  const sharedTemplateFixtures: Array<{ id: number; targetResourceId: number }> = [];

  function fixtureSetupError(detail: string): Error {
    return new Error(`E2E fixture setup error: ${detail}. ${FIXTURE_DIAGNOSTIC}`);
  }

  function parametersMatch(
    actual: Array<{ name?: string; type?: string }> | undefined,
    expected: ReadonlyArray<{ name: string; type: string }>,
  ): boolean {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    return expected.every((exp, index) => {
      const got = actual[index];
      return got?.name === exp.name && got?.type === exp.type;
    });
  }

  async function ensureSharedTemplate(
    token: string,
    targetId: number,
    spec: {
      name: string;
      statement: string;
      parameters: ReadonlyArray<{ name: string; type: string }>;
    },
  ): Promise<void> {
    const listRes = await fetch(
      `${PROBE_API_BASE}/query-targets/${targetId}/saved-statements?pageSize=100`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) },
    );
    if (!listRes.ok) {
      throw fixtureSetupError(
        `list saved-statements for target ${targetId} returned ${listRes.status}`,
      );
    }
    const listBody = (await listRes.json()) as {
      items?: Array<{
        id: number;
        name: string;
        scope: string;
        statement?: string;
        parameters?: Array<{ name?: string; type?: string }>;
      }>;
    };
    if (!Array.isArray(listBody.items)) {
      throw fixtureSetupError(
        `list saved-statements for target ${targetId} returned unexpected body (missing items[])`,
      );
    }
    const existing = listBody.items.find(
      (s) => s.name === spec.name && s.scope === "shared_template",
    );
    if (existing) {
      if (existing.statement !== spec.statement) {
        throw fixtureSetupError(
          `shared template "${spec.name}" exists with unexpected statement ` +
            `(got ${JSON.stringify(existing.statement)}; want ${JSON.stringify(spec.statement)})`,
        );
      }
      if (!parametersMatch(existing.parameters, spec.parameters)) {
        throw fixtureSetupError(
          `shared template "${spec.name}" exists with unexpected parameters ` +
            `(got ${JSON.stringify(existing.parameters)}; want ${JSON.stringify(spec.parameters)})`,
        );
      }
      return;
    }

    const createRes = await fetch(
      `${PROBE_API_BASE}/query-targets/${targetId}/saved-statements`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: spec.name,
          statement: spec.statement,
          scope: "shared_template",
          parameters: spec.parameters,
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!createRes.ok) {
      throw fixtureSetupError(
        `create shared template "${spec.name}" returned ${createRes.status}: ${await createRes.text()}`,
      );
    }
    const created = (await createRes.json()) as {
      id?: number;
      name?: string;
      scope?: string;
      statement?: string;
      parameters?: Array<{ name?: string; type?: string }>;
    };
    if (
      typeof created.id !== "number" ||
      !Number.isInteger(created.id) ||
      created.id <= 0
    ) {
      throw fixtureSetupError(
        `create shared template "${spec.name}" returned no deletable id: ${JSON.stringify(created)}`,
      );
    }
    // Track before validating the rest of the body: once the row exists it
    // must be deletable even when the response contract check fails.
    sharedTemplateFixtures.push({ id: created.id, targetResourceId: targetId });
    if (
      created.name !== spec.name ||
      created.scope !== "shared_template" ||
      created.statement !== spec.statement ||
      !parametersMatch(created.parameters, spec.parameters)
    ) {
      throw fixtureSetupError(
        `create shared template "${spec.name}" returned unexpected body: ${JSON.stringify(created)}`,
      );
    }
  }

  test.beforeAll(async () => {
    await checkBackendHealth();

    const token = await getAuthToken();
    const targetsRes = await fetch(`${PROBE_API_BASE}/query-targets`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!targetsRes.ok) {
      throw fixtureSetupError(`GET /query-targets returned ${targetsRes.status}`);
    }
    const targetsBody = (await targetsRes.json()) as {
      items?: Array<{ resourceId: number; availableActions?: { run?: boolean } }>;
    };
    if (!Array.isArray(targetsBody.items)) {
      throw fixtureSetupError("GET /query-targets returned unexpected body (missing items[])");
    }
    const readyTarget = targetsBody.items.find(
      (t) => t.availableActions?.run === true,
    );
    if (!readyTarget) {
      throw noReadyTargetFixtureError();
    }

    // Ensure each shared fixture independently — never skip the parameterized
    // template because the static one already exists (or vice versa).
    await ensureSharedTemplate(token, readyTarget.resourceId, {
      name: SHARED_TEMPLATE_NAME,
      statement: SHARED_TEMPLATE_STATEMENT,
      parameters: [],
    });
    await ensureSharedTemplate(token, readyTarget.resourceId, {
      name: SHARED_PARAM_TEMPLATE_NAME,
      statement: SHARED_PARAM_TEMPLATE_STATEMENT,
      parameters: SHARED_PARAM_DECLARATIONS,
    });
  });

  test.afterAll(async () => {
    const identities = sharedTemplateFixtures.splice(0);
    if (identities.length === 0) return;
    await teardownSavedStatements(identities, {
      apiBase: PROBE_API_BASE,
      token: await getAuthToken(),
    });
  });

  test.beforeEach(async ({ page }) => {
    consumableHttpErrors = [];
    consoleMessages = collectConsoleMessages(page, {
      allowedErrors: [
        /Fast Refresh/,
        /HMR/,
        /Download the React DevTools/,
      ],
      allowedWarnings: [/was preloaded using link preload but not used/],
    });
    networkErrors = collectNetworkErrors(page);
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus) {
      const screenshotPath = `shared-tpl-${testInfo.titlePath.join("--").replace(/\s+/g, "-").toLowerCase()}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: true });
    }
    let remainingNetwork = networkErrors;
    let remainingConsole = consoleMessages;
    for (const expected of consumableHttpErrors) {
      remainingNetwork = takeExpectedNetworkError(remainingNetwork, {
        method: expected.method,
        url: expected.url,
        status: expected.status,
      });
      if (expected.consumeConsoleStatusEcho) {
        remainingConsole = takeExpectedConsoleStatusError(
          remainingConsole,
          expected.status,
        );
      }
    }
    assertClean(remainingConsole, remainingNetwork);
  });

  test("desktop EN: authorized manager sees Load, Edit, Delete for shared_template", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(SHARED_TEMPLATE_NAME).first(),
    ).toBeVisible({ timeout: 10_000 });

    await expect(
      page.getByRole("button", { name: new RegExp(`load ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`edit ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`delete ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
  });

  test("375px mobile EN: authorized manager sees Load, Edit, Delete for shared_template", async ({
    page,
  }) => {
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
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(SHARED_TEMPLATE_NAME).first(),
    ).toBeVisible({ timeout: 10_000 });

    await expect(
      page.getByRole("button", { name: new RegExp(`load ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`edit ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`delete ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
  });

  test("desktop zh-CN: authorized manager sees localized Load, Edit, Delete for shared_template", async ({
    page,
  }) => {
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
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /已保存脚本/i }).click();
    await expect(
      page.getByText(SHARED_TEMPLATE_NAME).first(),
    ).toBeVisible({ timeout: 10_000 });

    await expect(
      page.getByRole("button", { name: new RegExp(`加载 ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`编辑 ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`删除 ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
  });

  test("375px EN: load shared param template, controlled validation, focus, and execute", async ({
    page,
  }) => {
    // Open on desktop first (sidebar link), then shrink — matches personal-template mobile pattern.
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);
    await page.setViewportSize({ width: 375, height: 844 });

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: new RegExp(`load ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();

    await expect(page.getByText("Template mode").first()).toBeVisible();
    const valueField = page.getByLabel("minimum_id value");
    await expect(valueField).toBeVisible();
    await valueField.focus();
    await expect(valueField).toBeFocused();

    await valueField.fill("1.5");
    const invalidRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    const invalidReq = await invalidRequest;
    consumableHttpErrors = [
      { method: "POST", url: invalidReq.url(), status: 400, consumeConsoleStatusEcho: true },
    ];
    await expect(page.getByText("Value does not match the expected type").first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(valueField).toHaveValue("1.5");
    await expect(valueField).toHaveAttribute("aria-invalid", "true");

    await valueField.fill("0");
    const okRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/query-targets\/\d+\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    const okReq = await okRequest;
    expect(okReq.postDataJSON()).toMatchObject({
      values: { minimum_id: 0 },
      pagination: { page: 1 },
    });
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });
  });

  test("desktop zh-CN: load shared param template, controlled validation, and execute", async ({
    page,
  }) => {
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
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /已保存脚本/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: new RegExp(`加载 ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^工作表$/ }).first().click();

    await expect(page.getByText("模板模式").first()).toBeVisible();
    const valueField = page.getByLabel("minimum_id 参数值");
    await expect(valueField).toBeVisible();
    await valueField.focus();
    await expect(valueField).toBeFocused();

    await valueField.fill("1.5");
    const invalidRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^执行$/i }).click();
    const invalidReq = await invalidRequest;
    consumableHttpErrors = [
      { method: "POST", url: invalidReq.url(), status: 400, consumeConsoleStatusEcho: true },
    ];
    await expect(page.getByText("值与预期类型不匹配").first()).toBeVisible({ timeout: 10_000 });
    await expect(valueField).toHaveValue("1.5");
    await expect(valueField).toHaveAttribute("aria-invalid", "true");

    await valueField.fill("0");
    const okRequest = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        /\/query-targets\/\d+\/saved-statements\/\d+\/execute$/.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^执行$/i }).click();
    const okReq = await okRequest;
    expect(okReq.postDataJSON()).toMatchObject({
      values: { minimum_id: 0 },
      pagination: { page: 1 },
    });
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });
  });

  test("non-manager editor: Load visible, Edit/Delete absent for shared_template", async ({
    page,
  }) => {
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto("/login");
    await loginViaUI(page, "editor");

    await page.locator('a[href="/query"]').first().click();
    await expect(page).toHaveURL(/\/query/);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(SHARED_TEMPLATE_NAME).first(),
    ).toBeVisible({ timeout: 10_000 });

    await expect(
      page.getByRole("button", { name: new RegExp(`load ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: new RegExp(`edit ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: new RegExp(`delete ${SHARED_TEMPLATE_NAME}`, "i") }),
    ).toHaveCount(0);
  });

  test("non-admin editor: Load shared template, fill minimum_id, execute, assert body values, capture ID, verify Next page", async ({
    page,
  }) => {
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);
    await page.goto("/login");
    await loginViaUI(page, "editor");

    await page.locator('a[href="/query"]').first().click();
    await expect(page).toHaveURL(/\/query/);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: new RegExp(`load ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode").first()).toBeVisible();
    await expect(page.getByLabel("minimum_id value")).toBeVisible();
    await expect(
      page.getByText(/Run executes the saved template\. Editing the SQL exits template mode\./i),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /close template session/i })).toHaveCount(0);

    await page.getByLabel("minimum_id value").fill("0");

    const templateExecuteRe = /\/query-targets\/(\d+)\/saved-statements\/(\d+)\/execute$/;
    const ordinaryExecuteRe = /\/query-targets\/\d+\/execute$/;

    const ordinaryRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() !== "POST") return;
      const pathname = new URL(req.url()).pathname;
      if (ordinaryExecuteRe.test(pathname) && !templateExecuteRe.test(pathname)) {
        ordinaryRequests.push(req.url());
      }
    });

    const firstExecuteRequest = page.waitForRequest(
      (req) => req.method() === "POST" && templateExecuteRe.test(new URL(req.url()).pathname),
    );
    await page.getByRole("button", { name: /^run$/i }).click();
    const firstReq = await firstExecuteRequest;
    const firstUrl = new URL(firstReq.url());
    expect(firstUrl.pathname).toMatch(templateExecuteRe);
    const firstMatch = firstUrl.pathname.match(templateExecuteRe)!;
    const targetId = firstMatch[1];
    const savedStmtId = firstMatch[2];
    expect(targetId).toMatch(/^\d+$/);
    expect(savedStmtId).toMatch(/^\d+$/);
    const firstBody = firstReq.postDataJSON() as { values?: Record<string, unknown>; pagination?: { page: number } };
    expect(firstBody.values).toEqual({ minimum_id: 0 });
    expect(firstBody.pagination?.page).toBe(1);
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 15_000 });

    const nextPage = page.getByRole("button", { name: /next page/i });
    await expect(nextPage).toBeEnabled();

    const secondExecuteRequest = page.waitForRequest(
      (req) => req.method() === "POST" && templateExecuteRe.test(new URL(req.url()).pathname),
    );
    await nextPage.click();
    const secondReq = await secondExecuteRequest;
    const secondUrl = new URL(secondReq.url());
    expect(secondUrl.pathname).toMatch(templateExecuteRe);
    const secondMatch = secondUrl.pathname.match(templateExecuteRe)!;
    expect(secondMatch[1]).toBe(targetId);
    expect(secondMatch[2]).toBe(savedStmtId);
    const secondBody = secondReq.postDataJSON() as { values?: Record<string, unknown>; pagination?: { page: number } };
    expect(secondBody.values).toEqual({ minimum_id: 0 });
    expect(secondBody.pagination?.page).toBe(2);

    await expect.poll(() => ordinaryRequests.length).toBe(0);
  });

  test("no owner, author, or value leakage in saved statement rows", async ({
    page,
  }) => {
    const SENTINEL = "987654321";

    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: new RegExp(`load ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode").first()).toBeVisible();

    await page.getByLabel("minimum_id value").fill(SENTINEL);
    await expect(page.getByLabel("minimum_id value")).toHaveValue(SENTINEL);

    const listResponse = page.waitForResponse(
      (resp) => resp.url().includes("/saved-statements") && !resp.url().includes("/execute") && resp.ok(),
      { timeout: 10_000 },
    );
    await page.getByRole("tab", { name: /saved sheets/i }).click();
    const resp = await listResponse;
    const parsed = await resp.json() as Record<string, unknown>;

    function containsKey(obj: unknown, key: string): boolean {
      if (obj === null || obj === undefined || typeof obj !== "object") return false;
      if (Array.isArray(obj)) return obj.some((item) => containsKey(item, key));
      return Object.keys(obj as Record<string, unknown>).some((k) => k.toLowerCase().includes(key.toLowerCase())) ||
        Object.values(obj as Record<string, unknown>).some((v) => containsKey(v, key));
    }

    function containsValue(obj: unknown, val: string): boolean {
      if (obj === null || obj === undefined) return false;
      if (typeof obj === "string") return obj.includes(val);
      if (typeof obj !== "object") return false;
      if (Array.isArray(obj)) return obj.some((item) => containsValue(item, val));
      return Object.values(obj as Record<string, unknown>).some((v) => containsValue(v, val));
    }

    expect(containsKey(parsed, "ownerUserId")).toBe(false);
    expect(containsKey(parsed, "owner_user_id")).toBe(false);
    expect(containsKey(parsed, "actorUserId")).toBe(false);
    expect(containsKey(parsed, "actor_user_id")).toBe(false);
    expect(containsValue(parsed, SENTINEL)).toBe(false);
    expect(containsValue(parsed, "Chen Hao")).toBe(false);
    expect(containsValue(parsed, FIXTURE_ADMIN_EMAIL)).toBe(false);

    const panel = page.getByRole("tabpanel", { name: /saved sheets/i });
    const panelText = await panel.textContent();
    expect(panelText).not.toContain(SENTINEL);
    expect(panelText).not.toMatch(/Chen Hao/);
    expect(panelText).not.toContain(FIXTURE_ADMIN_EMAIL);
    expect(panelText).not.toMatch(/ownerUserId|actorUserId/i);
  });

  test("refresh while template values are present discards values on reload", async ({
    page,
  }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: new RegExp(`load ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode").first()).toBeVisible();

    await page.getByLabel("minimum_id value").fill("42");
    await expect(page.getByLabel("minimum_id value")).toHaveValue("42");

    await page.reload();
    await expect(page.getByRole("tab", { name: /saved sheets/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode")).toHaveCount(0);
    await expect(page.getByLabel("minimum_id value")).toHaveCount(0);
  });

  test("sign-out and re-login discards template values", async ({ page }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(page.getByText(SHARED_PARAM_TEMPLATE_NAME).first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: new RegExp(`load ${SHARED_PARAM_TEMPLATE_NAME}`, "i") }).first().click();
    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode").first()).toBeVisible();

    await page.getByLabel("minimum_id value").fill("99");
    await expect(page.getByLabel("minimum_id value")).toHaveValue("99");

    await page.locator('header [data-slot="dropdown-menu-trigger"]').click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
    // Logout clears the Operator Session cookie before navigation finishes.
    // In-flight schema-catalog / identity / workspace-persist BFF calls then
    // fail closed 401. Consume one console echo and at most one workspace PUT
    // so the logout race is not treated as an unexpected failure.
    consoleMessages = takeExpectedConsoleStatusError(consoleMessages, 401);
    networkErrors = takeOptionalNetworkError(networkErrors, {
      method: "PUT",
      url: new URL("/api/proxy/query-workspace", page.url()).href,
      status: 401,
    });

    await loginViaUI(page);

    await page.goto("/query");
    await expect(page).toHaveURL(/\/query/);
    const readyIdx = await findReadyOptionIndex(page);
    if (readyIdx === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIdx);

    await page.getByRole("tab", { name: /^worksheet$/i }).first().click();
    await expect(page.getByText("Template mode")).toHaveCount(0);
    await expect(page.getByLabel("minimum_id value")).toHaveCount(0);
  });

  test("shared statement list pagination navigates pages and shows correct items", async ({
    page,
  }) => {
    const token = await getAuthToken();
    const targetsRes = await fetch(`${PROBE_API_BASE}/query-targets`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!targetsRes.ok) {
      throw fixtureSetupError(`GET /query-targets returned ${targetsRes.status}`);
    }
    const targetsBody = (await targetsRes.json()) as {
      items?: Array<{ resourceId: number; availableActions?: { run?: boolean } }>;
    };
    const readyTarget = (targetsBody.items ?? []).find(
      (t) => t.availableActions?.run === true,
    );
    if (!readyTarget) throw noReadyTargetFixtureError();
    const targetId = readyTarget.resourceId;

    const SEED_PREFIX = "Pagination seed";

    // Track each seed as soon as it exists so afterEach DELETE still runs
    // when a later assertion or the test timeout fires.
    for (let i = 0; i < 25; i++) {
      const res = await fetch(
        `${PROBE_API_BASE}/query-targets/${targetId}/saved-statements`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            name: `${SEED_PREFIX} ${String(i).padStart(2, "0")}`,
            statement: "SELECT 1",
            scope: "shared_template",
            parameters: [],
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!res.ok) {
        throw fixtureSetupError(
          `create pagination seed "${SEED_PREFIX} ${String(i).padStart(2, "0")}" returned ${res.status}: ${await res.text()}`,
        );
      }
      const body = (await res.json()) as { id?: number };
      if (typeof body.id !== "number") {
        throw fixtureSetupError(
          `create pagination seed returned unexpected body: ${JSON.stringify(body)}`,
        );
      }
      trackSavedStatement({ id: body.id, targetResourceId: targetId });
    }

    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw noReadyTargetFixtureError();
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("tab", { name: /saved sheets/i }).click();
    await expect(
      page.getByText(/E2E shared|Pagination|loading/i).first(),
    ).toBeVisible({ timeout: 10_000 });

    const nextBtn = page.getByRole("button", { name: /^next$/i });
    const prevBtn = page.getByRole("button", { name: /^previous$/i });
    const pageIndicator = page.getByText(/Page \d+ of \d+/);

    await expect(nextBtn).toBeEnabled();
    await expect(pageIndicator).toBeVisible();
    const page1Text = await pageIndicator.textContent();

    const listRequest = page.waitForResponse(
      (resp) => resp.url().includes("/saved-statements") && resp.url().includes("page=2") && resp.ok(),
      { timeout: 10_000 },
    );
    await nextBtn.click();
    await listRequest;

    await expect(pageIndicator).not.toHaveText(page1Text!, { timeout: 5_000 });
    await expect(prevBtn).toBeEnabled();

    const prevRequest = page.waitForResponse(
      (resp) => resp.url().includes("/saved-statements") && resp.url().includes("page=1") && resp.ok(),
      { timeout: 10_000 },
    );
    await prevBtn.click();
    await prevRequest;

    await expect(pageIndicator).toHaveText(page1Text!, { timeout: 5_000 });
  });
});
