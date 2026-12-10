import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";
import { checkBackendHealth } from "./harness/backend-health";
import { loginViaUI } from "./harness/auth";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  takeExpectedConsoleStatusError,
  takeExpectedNetworkError,
  type ConsoleMessage,
} from "./harness/console-guards";
import {
  clearAndType,
  connectionTargetCount,
  ensureReadyTargetSelected,
  exactExecuteUrlForActiveTarget,
  findLockedOptionIndex,
  findReadyOptionIndex,
  getConnectionDialog,
  getConnectionOpenTriggers,
  getConnectionTargetButtons,
  getEditor,
  getEditorContent,
  getEditorHeight,
  getInactiveConnectionTargetButtons,
  installQueryWorkbenchHooks,
  openConnectionNavigator,
  openQueryWorkbench,
  selectConnectionTarget,
  setThemeToDark,
  type ConsumableHttpExpectation,
} from "./harness/query-workbench";

installQueryWorkbenchHooks();

test.describe("Query Workbench shell", () => {
  let consoleMessages: ConsoleMessage[];
  let networkErrors: string[];
  /** Exact one-shot expectations set by individual tests (empty by default). */
  let consumableHttpErrors: ConsumableHttpExpectation[] = [];

  test.beforeAll(async () => {
    await checkBackendHealth();
  });

  test.beforeEach(async ({ page }) => {
    consumableHttpErrors = [];
    // Default guards: only harmless dev-tool noise. No 4xx/5xx/connection allowlist.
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

  test("loads with real backend data and inline governance controls", async ({ page }) => {
    await loginViaUI(page);
    await page.locator('a[href="/query"]').first().click();

    await expect(page).toHaveURL(/\/query/);
    await expect(
      page.getByRole("region", { name: "Governance & access" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Governance & access Details" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open connections" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Objects", exact: true }),
    ).toBeVisible();

    await expect(
      page.getByRole("complementary", { name: "Connections" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("complementary", { name: "Governance & access" }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("status")
        .getByText("Governed query execution", { exact: true }),
    ).toHaveCount(0);

    await page
      .getByRole("button", { name: "Governance & access Details" })
      .click();
    const governanceDialog = page.getByRole("dialog", {
      name: "Governance & access",
    });
    await expect(governanceDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(governanceDialog).toBeHidden();
  });

  test("connection navigator surfaces at least one database target", async ({ page }) => {
    await loginViaUI(page);
    await page.locator('a[href="/query"]').first().click();

    const connectionDialog = await openConnectionNavigator(page);
    await expect(getConnectionTargetButtons(page).first()).toBeVisible();
    expect(await connectionTargetCount(page)).toBeGreaterThan(0);

    // No degenerate ":0" from a missing_connection target — the switcher must
    // carry real backend connection context, not a raw empty host:port.
    await expect(page.getByText(":0")).toHaveCount(0);
    await expect(connectionDialog).toBeVisible();
  });

  test("connection navigator opens as a mobile bottom sheet", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await loginViaUI(page);
    await page.goto("/query");
    await expect(page).toHaveURL(/\/query/);

    await expect(
      page.getByRole("button", { name: "Open connections", exact: true }),
    ).toBeHidden();
    const mobileTrigger = page.getByRole("button", {
      name: "Open connections on mobile",
    });
    await expect(mobileTrigger).toBeVisible();
    await mobileTrigger.click();

    const connectionSheet = page.getByRole("dialog", { name: "Connections" });
    await expect(connectionSheet).toBeVisible();
    await expect(
      connectionSheet.getByRole("textbox", { name: /search by name/i }),
    ).toBeFocused();
    await expect(getConnectionTargetButtons(page).first()).toBeVisible();
    const sheetBox = await connectionSheet.boundingBox();
    expect(sheetBox).not.toBeNull();
    if (sheetBox === null) return;
    expect(sheetBox.y + sheetBox.height).toBeGreaterThanOrEqual(840);

    await page.keyboard.press("Escape");
    await expect(connectionSheet).toBeHidden();
  });

  test("opening/closing the connection drawer does not displace the page horizontally (UX-06)", async ({ page }) => {
    await loginViaUI(page);
    await page.goto("/query");
    await expect(page).toHaveURL(/\/query/);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });

      for (let cycle = 0; cycle < 2; cycle += 1) {
        const dialog = await openConnectionNavigator(page);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();

        const { mobileTrigger } = getConnectionOpenTriggers(page);
        await expect(mobileTrigger).toBeVisible();

        const geometry = await page.evaluate(() => {
          const main = document.querySelector("main");
          const header = document.querySelector("header");
          const tablist = document.querySelector('[role="tablist"]');
          return {
            mainX: main?.getBoundingClientRect().x ?? null,
            headerX: header?.getBoundingClientRect().x ?? null,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            bodyOverflow: document.body.scrollWidth - window.innerWidth,
            docScrollLeft: document.documentElement.scrollLeft,
            bodyScrollLeft: document.body.scrollLeft,
            tablistOverflowX: tablist ? getComputedStyle(tablist).overflowX : null,
          };
        });
        expect(geometry.mainX).not.toBeNull();
        expect(geometry.headerX).not.toBeNull();
        expect(Math.abs(geometry.mainX ?? 0)).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.headerX ?? 0)).toBeLessThanOrEqual(1);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        expect(geometry.bodyOverflow).toBeLessThanOrEqual(1);
        expect(geometry.docScrollLeft).toBe(0);
        expect(geometry.bodyScrollLeft).toBe(0);
        expect(geometry.tablistOverflowX).toBe("auto");
      }
    }
  });

  test("Chinese query intro keeps the read-only credential phrase on one line", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 844 });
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

    const phrase = page.getByRole("main").getByText("只读已强制", { exact: true });
    await expect(phrase).toBeVisible();
    await expect(phrase).toHaveCSS("white-space", "nowrap");
    await expect
      .poll(() => phrase.evaluate((element) => element.getClientRects().length))
      .toBe(1);
  });

  test("a locked query target hides Run and shows the blocker state", async ({ page }) => {
    await openQueryWorkbench(page);

    // Product fix: locked targets must not issue schema requests, so no 403
    // allowlist is required. Guards fail on any unexpected 4xx/5xx/connection.

    const lockedIndex = await findLockedOptionIndex(page);
    // If every seeded target happens to be ready, there is no locked target to
    // verify here — skip deterministically rather than fail.
    test.skip(lockedIndex === null, "no locked query target present (every target is ready)");
    if (lockedIndex === null) return;

    await expect(page.getByRole("button", { name: /^run$/i })).toHaveCount(0);
    await expect(page.getByText("Editor locked by policy")).toBeVisible();
    await expect(page.getByText("Result area is locked")).toBeVisible();
    // Only Grid is discoverable — no placeholder result tabs.
    await expect(page.getByText("Result grid", { exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: /^json$/i })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /^explain$/i })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /^logs$/i })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /^masking$/i })).toHaveCount(0);
    await page
      .getByRole("button", { name: "Governance & access Details" })
      .click();
    const governanceDialog = page.getByRole("dialog", {
      name: "Governance & access",
    });
    await expect(governanceDialog).toBeVisible();
    await expect(governanceDialog.getByText("Policy checklist")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(governanceDialog).toBeHidden();
  });

  test("switching the target updates the governance panel facts", async ({ page }) => {
    await openQueryWorkbench(page);

    // Switching targets must not emit unsolicited schema 403s (UI gates schema
    // fetches on availableActions.run). No network allowlist.

    const targetName = page.locator('span[title]').first();
    const before = await targetName.textContent();
    await openConnectionNavigator(page);
    const options = getInactiveConnectionTargetButtons(page);
    const optionCount = await options.count();

    test.skip(optionCount < 1, "query workbench E2E needs >= 2 seeded targets");

    await options.first().click();
    await expect(getConnectionDialog(page)).toBeHidden();

    await expect
      .poll(async () => targetName.textContent(), { timeout: 5_000 })
      .not.toBe(before);

    await expect(page.getByText(":0")).toHaveCount(0);
  });

  test("a ready target runs a guarded SELECT and shows the result", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Wait for editor to load default content with retry
    await expect.poll(() => getEditorContent(page), { timeout: 10_000 }).toContain("select 1");

    await page.getByRole("button", { name: /^run$/i }).click();

    // The backend executes `select 1` and returns a single INT cell.
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 30_000,
    });
  });

  test("Run executes the statement under the cursor and a selection runs verbatim", async ({
    page,
  }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);
    const executeUrl = await exactExecuteUrlForActiveTarget(page);

    const postedBodies: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url() === executeUrl) {
        postedBodies.push(req.postData() ?? "");
      }
    });

    // Cursor ends inside the second statement after typing — Run executes it.
    await clearAndType(page, "SELECT 1 AS a;\nSELECT 2 AS b;");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^2$/ })).toBeVisible({
      timeout: 30_000,
    });
    await expect.poll(() => postedBodies.length).toBe(1);
    expect(JSON.parse(postedBodies[0]!).statement).toBe("SELECT 2 AS b;");

    // Focus left the editor on the Run click; click into the first line and
    // select it whole — Run sends exactly the selection.
    await page.locator(".cm-line").first().click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 30_000,
    });
    await expect.poll(() => postedBodies.length).toBe(2);
    expect(JSON.parse(postedBodies[1]!).statement).toBe("SELECT 1 AS a;");
  });

  test("opens a local SQL file as a new draft and only runs it after an explicit Run", async ({ page }) => {
    await openQueryWorkbench(page);
    const readyIndex = await findReadyOptionIndex(page);
    if (readyIndex === null) throw new Error("SQL file test requires a runnable SQL fixture target");
    await selectConnectionTarget(page, readyIndex);
    const executeUrl = await exactExecuteUrlForActiveTarget(page);
    const baseline = await getEditorContent(page);
    const tabs = page.getByRole("tablist", { name: "Worksheet", exact: true });
    const original = tabs.getByRole("tab", { selected: true });
    const originalName = (await original.textContent())?.replace("×", "").trim();
    const beforeCount = await tabs.getByRole("tab").count();
    const runs: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url() === executeUrl) runs.push(req.postDataJSON().statement);
    });
    async function pick(buffer: Buffer) {
      const pending = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Open SQL file", exact: true }).click();
      await (await pending).setFiles({ name: "untrusted.sql", mimeType: "application/octet-stream", buffer });
    }
    await pick(Buffer.from([0xc3, 0x28]));
    await expect(page.getByRole("alert").filter({ hasText: /non-empty UTF-8 SQL file/ })).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveCount(beforeCount);
    await expect.poll(() => getEditorContent(page)).toBe(baseline);
    expect(runs).toEqual([]);
    const draft = "-- <strong>literal</strong>\nSELECT 42 AS imported_value;";
    const synced = page.waitForResponse((res) => res.request().method() === "PUT" &&
      res.url().endsWith("/query-workspace") && res.request().postDataJSON().worksheets.some((w: { statement: string }) => w.statement === draft));
    await pick(Buffer.from(draft));
    await expect(page.getByText("Opened in a new worksheet. Nothing was run.")).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveCount(beforeCount + 1);
    await expect.poll(async () => (await getEditorContent(page)).includes("<strong>literal</strong>")).toBe(true);
    await expect(page.locator(".cm-content strong")).toHaveCount(0);
    const workspaceSave = await synced;
    expect(workspaceSave.status()).toBe(200);
    expect(workspaceSave.request().postData()).not.toContain("untrusted.sql");
    expect(runs).toEqual([]);
    await clearAndType(page, "SELECT 43 AS imported_value;");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.getByRole("gridcell", { name: "43", exact: true })).toBeVisible();
    expect(runs).toEqual(["SELECT 43 AS imported_value;"]);
    await tabs.getByRole("tab", { name: originalName, exact: true }).click();
    await expect.poll(() => getEditorContent(page)).toBe(baseline);
  });

  test("downloads the visible SQL draft locally and reopens the exact text", async ({ page }) => {
    await openQueryWorkbench(page);
    const index = await findReadyOptionIndex(page);
    if (index === null) throw new Error("SQL file test requires a runnable SQL fixture target");
    await selectConnectionTarget(page, index);
    const statement = "-- 例 <strong>literal</strong>\nSELECT 1;\nSELECT 2;";
    const synced = page.waitForResponse((res) => res.request().method() === "PUT" &&
      res.url().endsWith("/query-workspace") && res.request().postDataJSON().worksheets.some((w: { statement: string }) => w.statement === statement));
    await clearAndType(page, statement);
    expect((await synced).status()).toBe(200);
    const httpRequests: string[] = [];
    const capture = (req: PlaywrightRequest) => {
      if (/^https?:\/\//.test(req.url())) httpRequests.push(req.url());
    };
    page.on("request", capture);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download SQL draft", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("worksheet.sql");
    const filePath = await download.path();
    if (!filePath) throw new Error("Expected a local SQL download");
    const bytes = await readFile(filePath);
    expect(bytes).toEqual(Buffer.from(statement, "utf8"));
    expect(httpRequests).toEqual([]);
    page.off("request", capture);

    const tabs = page.getByRole("tablist", { name: "Worksheet", exact: true });
    const initialTabs = await tabs.getByRole("tab").count();
    const original = tabs.getByRole("tab", { selected: true });
    const originalId = await original.getAttribute("id");
    const pending = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open SQL file", exact: true }).click();
    await (await pending).setFiles({ name: download.suggestedFilename(), mimeType: "text/plain", buffer: bytes });
    await expect(tabs.getByRole("tab")).toHaveCount(initialTabs + 1);
    await expect.poll(() => page.locator(".cm-line").allTextContents()).toEqual(statement.split("\n"));
    await clearAndType(page, "SELECT 3;");
    if (!originalId) throw new Error("Expected the original worksheet tab ID");
    await page.locator(`[id=${JSON.stringify(originalId)}]`).click();
    await expect.poll(() => page.locator(".cm-line").allTextContents()).toEqual(statement.split("\n"));
  });

  test("SHOW TABLES is blocked by disclosure policy", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Track the execute URL for consumable error.
    const expectedExecuteUrl = await exactExecuteUrlForActiveTarget(page);

    // Replace the default statement with SHOW TABLES.
    await clearAndType(page, "SHOW TABLES");

    await page.getByRole("button", { name: /^run$/i }).click();

    // Non-SELECT metadata queries are blocked by disclosure policy (fail-closed).
    // The result should show a disclosure blocked error, not a result grid.
    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/blocked by result disclosure policy/i)).toBeVisible();
    await expect(page.getByRole("grid")).not.toBeVisible();

    // The backend returns 403 for disclosure-blocked queries.
    consumableHttpErrors = [
      { method: "POST", url: expectedExecuteUrl, status: 403, consumeConsoleStatusEcho: true },
    ];
  });

  test("DESCRIBE is blocked by disclosure policy", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    const expectedExecuteUrl = await exactExecuteUrlForActiveTarget(page);

    // DESCRIBE is a non-SELECT metadata query, blocked by disclosure policy.
    await clearAndType(page, "DESCRIBE query_e2e_items");
    await page.getByRole("button", { name: /^run$/i }).click();

    // Non-SELECT metadata queries are blocked by disclosure policy (fail-closed).
    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/blocked by result disclosure policy/i)).toBeVisible();
    await expect(page.getByRole("grid")).not.toBeVisible();

    consumableHttpErrors = [
      { method: "POST", url: expectedExecuteUrl, status: 403, consumeConsoleStatusEcho: true },
    ];
  });
  test("an unsafe statement is rejected with a controlled validation message", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Exact target-specific execute URL after the ready target is selected.
    const expectedExecuteUrl = await exactExecuteUrlForActiveTarget(page);

    // One exact POST to this target's /execute → 400 only — consumed one-shot.
    // Another target's execute 400, a second 400, 403, 500, or connection failure
    // still fail the guards.
    const executePromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() === expectedExecuteUrl &&
        res.status() === 400,
    );

    await clearAndType(page, "update resources set name = 'x'");
    await page.getByRole("button", { name: /^run$/i }).click();

    const response = await executePromise;
    expect(response.status()).toBe(400);
    expect(response.request().method()).toBe("POST");
    expect(response.url()).toBe(expectedExecuteUrl);
    const body = await response.json();
    expect(body.error).toBeTruthy();

    consumableHttpErrors = [
      {
        method: "POST",
        url: expectedExecuteUrl,
        status: 400,
        consumeConsoleStatusEcho: true,
      },
    ];

    // Controlled rejection: the UI surfaces a controlled error (role=alert)
    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 15_000 });
  });

  test("query history shows the recent attempt after a run", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 15_000,
    });

    // After the run settles, the history tab refreshes and records the attempt
    // (metadata only — the statement preview surfaces, never result rows).
    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("select ? from dual").first()).toBeVisible({ timeout: 15_000 });
  });

  test("query history records SHOW TABLES blocked attempt", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    const expectedExecuteUrl = await exactExecuteUrlForActiveTarget(page);

    // WHY: a workspace/metadata alert can already be on the page. Waiting for
    // any role=alert lets the test leave the worksheet before execute returns,
    // so afterEach never sees the 403 and history can show an older SHOW TABLES.
    const executePromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() === expectedExecuteUrl &&
        res.status() === 403,
    );

    await clearAndType(page, "SHOW TABLES");
    await page.getByRole("button", { name: /^run$/i }).click();

    const response = await executePromise;
    expect(response.status()).toBe(403);

    await expect(page.getByText(/blocked by result disclosure policy/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("grid")).not.toBeVisible();

    consumableHttpErrors = [
      { method: "POST", url: expectedExecuteUrl, status: 403, consumeConsoleStatusEcho: true },
    ];

    // Switch to history tab: the blocked attempt is recorded with the
    // literal-free withheld preview and the disclosure error code.
    await page.getByRole("tab", { name: /query history/i }).click();
    await expect(page.getByText("Statement content is withheld by privacy policy.").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/query_result_disclosure_blocked/).first()).toBeVisible({ timeout: 5_000 });
    await expect(page.locator("#section-panel-history").getByText("SHOW TABLES", { exact: true })).toHaveCount(0);
  });

  test("Format button visibly formats messy SQL", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Type messy SQL into the CodeMirror editor
    await clearAndType(page, "select id,name from query_e2e_items where id=1");

    // Click Format button
    await page.getByRole("button", { name: /format/i }).click();

    // Wait for formatting to apply
    await page.waitForTimeout(500);

    // Verify formatted SQL contains uppercase keywords
    const content = await getEditorContent(page);
    expect(content).toContain("SELECT");
    expect(content).toContain("FROM");
  });

  test("Cmd/Ctrl+Enter runs the active worksheet", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Focus the CodeMirror editor and press Cmd/Ctrl+Enter
    const editor = getEditor(page);
    await editor.click();
    const isMac = process.platform === "darwin";
    await page.keyboard.press(isMac ? "Meta+Enter" : "Control+Enter");

    // Should execute the default select 1 and show the result
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("two worksheets keep separate statements and results", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 15_000,
    });

    const activeTab = page.locator('[role="tab"][aria-selected="true"]').first();
    const activeTabName = await activeTab.textContent();

    await page.getByRole("button", { name: /add worksheet/i }).click();

    const editor2 = page.locator(".cm-content");
    await expect(editor2).toBeVisible();

    await page.getByRole("tab", { name: activeTabName!, exact: true }).click();

    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible();
  });

  test("unsafe SQL remains rejected by backend", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    const expectedExecuteUrl = await exactExecuteUrlForActiveTarget(page);

    const executePromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() === expectedExecuteUrl &&
        res.status() === 400,
    );

    await clearAndType(page, "update resources set name = 'x'");
    await page.getByRole("button", { name: /^run$/i }).click();

    const response = await executePromise;
    expect(response.status()).toBe(400);
    expect(response.request().method()).toBe("POST");
    expect(response.url()).toBe(expectedExecuteUrl);
    const body = await response.json();
    expect(body.error).toBeTruthy();

    consumableHttpErrors = [
      {
        method: "POST",
        url: expectedExecuteUrl,
        status: 400,
        consumeConsoleStatusEcho: true,
      },
    ];

    await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 15_000 });
  });

  test("dark-mode editor and result table maintain readable contrast", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    await setThemeToDark(page);

    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 15_000,
    });

    const contrast = await page.evaluate(() => {
      function relativeLuminance([r, g, b]: number[]) {
        const channel = [r, g, b].map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
      }
      function contrastRatio(rgb1: number[], rgb2: number[]) {
        const l1 = relativeLuminance(rgb1) + 0.05;
        const l2 = relativeLuminance(rgb2) + 0.05;
        return Math.max(l1, l2) / Math.min(l1, l2);
      }
      function parseRgb(color: string): number[] | null {
        const rgb = color.match(/rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/);
        if (rgb) {
          return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
        }

        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return null;

        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        return [r, g, b];
      }
      function effectiveBackground(element: Element): string {
        let el: Element | null = element;
        while (el) {
          const bg = getComputedStyle(el).backgroundColor;
          if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
          el = el.parentElement;
        }
        return getComputedStyle(document.body).backgroundColor;
      }

      const editor = document.querySelector(".cm-content");
      const resultCell = document.querySelector("table tbody td");
      const resultHeader = document.querySelector("table thead th");

      const editorFg = editor ? parseRgb(getComputedStyle(editor).color) : null;
      const editorBg = editor ? parseRgb(effectiveBackground(editor)) : null;
      const cellFg = resultCell ? parseRgb(getComputedStyle(resultCell).color) : null;
      const cellBg = resultCell ? parseRgb(effectiveBackground(resultCell)) : null;
      const headerFg = resultHeader ? parseRgb(getComputedStyle(resultHeader).color) : null;
      const headerBg = resultHeader ? parseRgb(effectiveBackground(resultHeader)) : null;

      return {
        editor: editorFg && editorBg ? contrastRatio(editorFg, editorBg) : 0,
        cell: cellFg && cellBg ? contrastRatio(cellFg, cellBg) : 0,
        header: headerFg && headerBg ? contrastRatio(headerFg, headerBg) : 0,
      };
    });

    expect(contrast.editor).toBeGreaterThanOrEqual(4.5);
    expect(contrast.cell).toBeGreaterThanOrEqual(4.5);
    expect(contrast.header).toBeGreaterThanOrEqual(4.5);
  });

  test("SQL editor resize handle persists height across reload", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    const initialHeight = await getEditorHeight(page);
    expect(initialHeight).toBeGreaterThan(0);

    const handle = page.getByRole("separator", { name: "Resize SQL editor" });
    await handle.scrollIntoViewIfNeeded();
    const box = await handle.boundingBox();
    expect(box).toBeTruthy();

    const targetY = box!.y + 120;
    await page.mouse.move(box!.x + box!.width / 2, box!.y);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, targetY, { steps: 10 });
    await page.mouse.up();

    const resizedHeight = await getEditorHeight(page);
    expect(resizedHeight).toBeGreaterThan(initialHeight + 50);

    await page.reload();
    await expect(page.getByRole("button", { name: /^run$/i })).toBeVisible({ timeout: 15_000 });

    await expect
      .poll(() => getEditorHeight(page), { timeout: 15_000 })
      .toBe(resizedHeight);
  });

  test("copy cell value via the copy button and verify no backend request", async ({ page }) => {
    await openQueryWorkbench(page);

    const readyIndex = await findReadyOptionIndex(page);
    test.skip(readyIndex === null, "no ready query target seeded (dev credential seed not run)");
    if (readyIndex === null) return;
    await selectConnectionTarget(page, readyIndex);

    // Grant clipboard permissions so the copy button can write to the clipboard.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

    // Run the default select 1.
    await page.getByRole("button", { name: /^run$/i }).click();
    await expect(page.locator("td").filter({ hasText: /^1$/ })).toBeVisible({
      timeout: 15_000,
    });

    // Track network requests after the execution completes to prove copy is local.
    const requestsAfterRun: string[] = [];
    page.on("request", (request) => {
      requestsAfterRun.push(request.url());
    });

    // Select a cell by clicking it, then copy via the toolbar button.
    const table = page.getByRole("grid");
    await expect(table).toBeVisible();
    const cell = table.locator("tbody td").first();
    await expect(cell).toBeVisible();
    await cell.click();

    // The single toolbar copy button copies the selected cell.
    const copyButton = page.getByTestId("copy-selection");
    await expect(copyButton).toBeEnabled();
    await copyButton.click();

    // Verify the success feedback appears.
    await expect(page.getByRole("status")).toHaveText(/copied/i, {
      timeout: 5_000,
    });

    // Verify the clipboard contains the expected value.
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe("1");

    // Verify no unexpected backend request was made during the copy action.
    // The only requests should be from the initial page load and query execution.
    const unexpectedRequests = requestsAfterRun.filter(
      (url) => !url.includes("localhost") || url.includes("/execute"),
    );
    expect(unexpectedRequests).toHaveLength(0);
  });
});

// Phase 38X-4 (#44): schema completion metadata keyed to one active Schema
// Metadata Identity (targetResourceId, database). The shell's completion load
// is the only caller using pageSize=100, so a request filter on that value
// isolates the shell's database-list / object requests from the lazy Objects
// explorer (pageSize 25) and the Cmd/Ctrl+P navigator (pageSize 50).
test.describe("Phase 38X-4: Schema Metadata Identity", () => {
  const RUN = /^(run|执行)$/i;

  /** Count matching same-origin API requests, resettable per load generation. */
  function requestTracker(
    page: Page,
    predicate: (url: URL, method: string) => boolean,
  ): { list: () => string[]; clear: () => void } {
    const seen: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (predicate(url, request.method())) seen.push(request.url());
    });
    return {
      list: () => seen,
      clear: () => {
        seen.length = 0;
      },
    };
  }

  test("desktop EN: one database-list request per load generation, reused on database selection", async ({ page }) => {
    // Shell database-list requests (the only pageSize=100 caller).
    const dbList = requestTracker(
      page,
      (url, method) =>
        method === "GET" &&
        url.pathname.endsWith("/schema/databases") &&
        url.searchParams.get("pageSize") === "100",
    );
    // Shell object responses (pageSize=100 caller), keyed by database.
    const shellObjectStatus: string[] = [];
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.pathname.endsWith("/schema/objects") &&
        url.searchParams.get("pageSize") === "100"
      ) {
        shellObjectStatus.push(`${response.status()}:${url.searchParams.get("database")}`);
      }
    });

    await openQueryWorkbench(page);
    await ensureReadyTargetSelected(page);
    await expect(page.getByRole("button", { name: RUN })).toBeEnabled({ timeout: 15_000 });

    // Count a fresh load generation for the already-selected ready target.
    dbList.clear();
    await page.reload();
    await expect(page).toHaveURL(/\/query/);
    await expect(page.getByRole("button", { name: RUN })).toBeEnabled({ timeout: 15_000 });

    // Exactly one database-list request supplies default selection and
    // database-name completions for this load generation.
    await expect.poll(() => dbList.list().length).toBe(1);

    // Null server default: the workbench waits for an explicit database choice
    // instead of guessing, but the target-scoped database completion is ready.
    await page.keyboard.press(process.platform === "darwin" ? "Meta+P" : "Control+P");
    const navigator = page.getByRole("dialog", { name: /quick navigator/i });
    await expect(navigator).toBeVisible();
    await navigator
      .getByRole("textbox", { name: /search databases and objects/i })
      .fill("query_e2e");
    await expect(
      navigator.getByRole("button", { name: "query_e2e", exact: true }),
    ).toBeVisible();

    // Explicit selection reuses the same database list (no duplicate request)
    // and the shell's object completion load succeeds for that database.
    await navigator.getByRole("button", { name: "query_e2e", exact: true }).click();
    await expect.poll(() => dbList.list().length).toBe(1);
    await expect
      .poll(() =>
        shellObjectStatus.some((s) => s === "200:query_e2e"),
      )
      .toBe(true);
    // Dismiss the modal navigator (its database picker does not auto-close).
    await page.keyboard.press("Escape");
    await expect(navigator).toBeHidden();
    // The metadata load did not fail, so no retry warning is shown and Run
    // remains available (keyword-only degradation is proven at the component
    // seam, not fabricated here).
    await expect(page.getByTestId("metadata-warning")).toHaveCount(0);
    await expect(page.getByRole("button", { name: RUN })).toBeEnabled();
  });

  test("375px EN: schema completion available without horizontal overflow", async ({ page }) => {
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
    await expect(page.getByRole("button", { name: RUN })).toBeEnabled({ timeout: 15_000 });

    // No horizontal scrollbar at the 375px viewport once the workbench renders
    // (measured, not a CSS-class snapshot).
    await expect
      .poll(() =>
        page.evaluate(() =>
          Math.max(
            0,
            document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ),
      )
      .toBeLessThanOrEqual(1);

    // The mobile objects trigger is accessible and opens the schema browser
    // sheet; schema metadata renders inside it without horizontal overflow.
    const objectsTrigger = page.getByRole("button", { name: "Open objects", exact: true });
    await expect(objectsTrigger).toBeVisible();
    await objectsTrigger.click();
    const sheet = page.getByRole("dialog", { name: "Schema browser" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("treeitem").first()).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Math.max(
            0,
            document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ),
      )
      .toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("desktop zh-CN: schema completion controls localized without overflow", async ({ page }) => {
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

    // Actively select a ready target under zh-CN (locale-stable EN triggers).
    await ensureReadyTargetSelected(page);
    await expect(page.getByRole("button", { name: RUN })).toBeEnabled({ timeout: 15_000 });

    // Localized quick navigator lists the target-scoped databases (completion
    // metadata is available and rendered with the zh-CN labels).
    await page.keyboard.press(process.platform === "darwin" ? "Meta+P" : "Control+P");
    const navigator = page.getByRole("dialog", { name: /快速导航/ });
    await expect(navigator).toBeVisible();
    await navigator
      .getByRole("textbox", { name: /搜索数据库和对象/ })
      .fill("query_e2e");
    await expect(
      navigator.getByRole("button", { name: "query_e2e", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(navigator).toBeHidden();

    // No horizontal overflow on desktop zh-CN with schema metadata rendered.
    await expect
      .poll(() =>
        page.evaluate(() =>
          Math.max(
            0,
            document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ),
      )
      .toBeLessThanOrEqual(1);
  });
});
