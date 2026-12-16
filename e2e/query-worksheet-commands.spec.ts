import { expect, test, type Page } from "@playwright/test";

import { checkBackendHealth } from "./harness/backend-health";
import { apiFetch, getAuthToken } from "./api.helpers";
import type { QueryWorkspace } from "../types/query-workspace";
import type { QueryTargetListResponse } from "../types/query-target";
import { clearAndType, getEditor, openQueryWorkbench } from "./harness/workbench";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  takeExpectedConsoleStatusError,
  takeExpectedNetworkError,
  type ConsoleMessage,
} from "./harness/console-guards";

/**
 * #185: the palette offers exactly two worksheet commands on /query, they act on
 * the current worksheet, they move focus to the work surface, and neither one
 * submits SQL. A second target proves drafts and history stay per worksheet.
 */

const SECOND_TARGET = process.env.E2E_SECOND_TARGET_DISPLAY_NAME ?? "Local TiDB Query Dev";

function commandPalette(page: Page) {
  return page.getByRole("dialog", { name: /command palette/i });
}

function worksheetTabs(page: Page) {
  return page.locator('[id^="ws-tab-"]');
}

function runButton(page: Page) {
  return page.getByRole("button", { name: /^(run|执行)$/i });
}

/** Count Execute submissions only; history reads and workspace saves are separate. */
function trackExecuteSubmissions(page: Page) {
  const submissions: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    if (/\/query-targets\/\d+\/execute(?:[/?]|$)/.test(request.url())) {
      submissions.push(request.url());
    }
  });
  return submissions;
}

async function pickCommand(page: Page, name: RegExp) {
  await page.keyboard.press("Control+k");
  const palette = commandPalette(page);
  await expect(palette).toBeVisible({ timeout: 10_000 });
  const item = palette.getByRole("option", { name });
  await expect(item).toBeVisible({ timeout: 10_000 });
  // Keyboard only: walk the list until the command is the selected option.
  for (let step = 0; step < 40; step += 1) {
    if ((await item.getAttribute("aria-selected")) === "true") break;
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(30);
  }
  await expect(item).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden({ timeout: 10_000 });
}

async function selectTarget(page: Page, displayName: string) {
  await page.getByRole("button", { name: /^(Open connections|打开连接)/ }).click();
  const dialog = page.getByRole("dialog", { name: /^(Connections|连接)$/ });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const target = dialog.locator(`ul button[aria-label="${displayName}"]`);
  await expect(target).toHaveCount(1, { timeout: 10_000 });
  if ((await target.getAttribute("aria-current")) !== "true") {
    await target.click();
  } else {
    await page.keyboard.press("Escape");
  }
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect.poll(() => runButton(page).first().isEnabled().catch(() => false), {
    timeout: 15_000,
  }).toBe(true);
}

test.beforeAll(async () => {
  await checkBackendHealth();
});

let consoleMessages: ConsoleMessage[];
let networkErrors: string[];

const API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  "http://localhost:3100";

/** Drafts persist per operator, so every test starts from an empty workspace. */
async function resetWorkspace(token: string): Promise<void> {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const read = await fetch(`${API_BASE}/query-workspace`, { headers });
    if (!read.ok) throw new Error(`workspace probe failed: ${read.status}`);
    const workspace = (await read.json()) as { worksheets?: unknown[]; version?: number };
    if (!workspace.worksheets?.length) return;
    const write = await fetch(`${API_BASE}/query-workspace`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ expectedVersion: workspace.version, worksheets: [] }),
    });
    if (write.ok) return;
    const body = await write.text();
    if (!body.includes("query_workspace_conflict") || attempt === 2) {
      throw new Error(`workspace reset failed: ${write.status} ${body}`);
    }
  }
}

test.beforeEach(async ({ page }) => {
  await resetWorkspace(await getAuthToken());
  consoleMessages = collectConsoleMessages(page, {
    allowedErrors: [/Fast Refresh/, /HMR/, /Download the React DevTools/],
    allowedWarnings: [/was preloaded using link preload but not used/],
  });
  networkErrors = collectNetworkErrors(page);
});

test.afterEach(async () => {
  assertClean(consoleMessages, networkErrors);
});

test("palette commands create drafts and open history without executing SQL", async ({ page }) => {
  const submissions = trackExecuteSubmissions(page);
  await openQueryWorkbench(page);
  await expect(runButton(page).first()).toBeEnabled({ timeout: 20_000 });
  await expect(worksheetTabs(page)).toHaveCount(1);

  // Prove the counter is wired before relying on it: one real Run is observed.
  await runButton(page).first().click();
  await expect.poll(() => submissions.length, { timeout: 20_000 }).toBe(1);
  submissions.length = 0;

  await page.keyboard.press("Control+k");
  const palette = commandPalette(page);
  await expect(palette.getByRole("option", { name: /new worksheet for this target/i })).toBeVisible();
  await expect(palette.getByRole("option", { name: /open this worksheet's query history/i })).toBeVisible();
  // The palette must not offer an execution action.
  await expect(palette.getByRole("option", { name: /^run\b/i })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await pickCommand(page, /new worksheet for this target/i);
  await expect(worksheetTabs(page)).toHaveCount(2);
  await expect(worksheetTabs(page).last()).toHaveAttribute("aria-selected", "true");
  // Focus must land in the new draft's editor, not on the palette.
  await expect(getEditor(page).last()).toBeFocused();

  await pickCommand(page, /open this worksheet's query history/i);
  await expect(page.getByRole("tab", { name: /query history/i })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("history-search")).toBeFocused();

  // Re-opening an already loaded history on the same worksheet must still
  // land focus in the panel, not back on the palette trigger.
  await pickCommand(page, /open this worksheet's query history/i);
  await expect(page.getByRole("tab", { name: /query history/i })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("history-search")).toBeFocused();

  // A fresh draft plus an opened history panel must never submit SQL.
  expect(submissions).toEqual([]);
});

test("keyboard history command focuses Retry after a failed read and Search after recovery", async ({ page }) => {
  await openQueryWorkbench(page);
  await expect(runButton(page).first()).toBeEnabled();
  await pickCommand(page, /new worksheet for this target/i);
  await expect(getEditor(page)).toBeFocused();
  const submissions = trackExecuteSubmissions(page);
  const isHistory = (url: URL) => /\/query-targets\/\d+\/executions$/.test(url.pathname);
  const reads: string[] = [];
  const bodyReads: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") return;
    const url = new URL(request.url());
    if (isHistory(url)) reads.push(url.pathname);
    if (/\/executions\/\d+\/statement$/.test(url.pathname)) bodyReads.push(url.pathname);
  });

  // The backend rejects the first list request's invalid page size. Retry goes through unchanged.
  await page.route(isHistory, async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set("pageSize", "0");
    const invalid = await route.fetch({ url: url.toString() });
    await route.fulfill({ response: invalid });
  }, { times: 1 });
  const first = page.waitForResponse((r) => isHistory(new URL(r.url())));
  await pickCommand(page, /open this worksheet's query history/i);
  const refused = await first;
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({ error: "validation_failed" });
  const panel = page.getByRole("tabpanel", { name: "Query history", exact: true });
  const retry = panel.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await expect(retry).toBeFocused();
  const next = page.waitForResponse((r) => r.url() === refused.url() && r.request().method() === "GET");
  await page.keyboard.press("Enter");
  expect((await next).status()).toBe(200);
  await expect(panel.getByRole("searchbox", { name: "Search loaded history" })).toBeFocused();
  const historyPath = new URL(refused.url()).pathname;
  expect(reads).toEqual([historyPath, historyPath]);
  expect(bodyReads).toEqual([]);
  expect(submissions).toEqual([]);
  networkErrors = takeExpectedNetworkError(networkErrors, { method: "GET", url: refused.url(), status: 400 });
  consoleMessages = takeExpectedConsoleStatusError(consoleMessages, 400);
});

test("commands act on the current target and keep each draft", async ({ page }) => {
  const submissions = trackExecuteSubmissions(page);
  await openQueryWorkbench(page);
  await expect(runButton(page).first()).toBeEnabled({ timeout: 20_000 });

  // The target of a real Run is the ground truth for where a draft is bound.
  await runButton(page).first().click();
  await expect.poll(() => submissions.length, { timeout: 20_000 }).toBe(1);
  const [firstTarget] = /\/(\d+)\/execute/.exec(submissions[0])!.slice(1);
  submissions.length = 0;

  // Wait for the Run execution to finish so the editor leaves its disabled state before typing.
  const editor = getEditor(page).last();
  await expect(editor).toHaveAttribute("contenteditable", "true", { timeout: 20_000 });
  await editor.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("select 101 as first_draft");
  await expect(editor).toHaveText(/first_draft/);

  // Same-target worksheets keep their own text; the command adds to this target.
  await pickCommand(page, /new worksheet for this target/i);
  await expect(worksheetTabs(page)).toHaveCount(2);
  await expect(getEditor(page).last()).toBeFocused();
  await expect(getEditor(page).last()).not.toHaveText(/first_draft/);
  // The new draft must execute on the same target as the worksheet before it.
  await runButton(page).first().click();
  await expect.poll(() => submissions.length, { timeout: 20_000 }).toBe(1);
  const [createdTarget] = /\/(\d+)\/execute/.exec(submissions[0])!.slice(1);
  expect(createdTarget).toBe(firstTarget);
  await worksheetTabs(page).first().click();
  await expect(getEditor(page).last()).toHaveText(/first_draft/);
});

test("each target keeps its own drafts", async ({ page }) => {
  await openQueryWorkbench(page);
  await expect(runButton(page).first()).toBeEnabled({ timeout: 20_000 });

  const token = await getAuthToken();
  const { items } = await apiFetch<QueryTargetListResponse>("/query-targets?pageSize=100", { token });
  const first = items.find((item) => item.displayName === "Local MySQL Query Dev");
  const second = items.find((item) => item.displayName === SECOND_TARGET);
  if (!first || !second || first.resourceId === second.resourceId) throw new Error("Expected two distinct fixture SQL targets");
  await selectTarget(page, first.displayName);
  await clearAndType(page, "select 101 as first_target_draft");
  await expect(getEditor(page)).toHaveText("select 101 as first_target_draft");

  // Switching target keeps the first draft and opens one for the new target.
  await selectTarget(page, SECOND_TARGET);
  await expect(worksheetTabs(page)).toHaveCount(2);
  await expect(getEditor(page).last()).not.toHaveText(/first_target_draft/);
  await clearAndType(page, "select 202 as second_target_draft");
  await expect(getEditor(page)).toHaveText("select 202 as second_target_draft");

  // Verify the saved draft's binding, including the draft made by the palette on B.
  await pickCommand(page, /new worksheet for this target/i);
  await expect(worksheetTabs(page)).toHaveCount(3);
  await expect(getEditor(page)).toBeFocused();
  await clearAndType(page, "select 203 as palette_draft");
  await expect.poll(async () => {
    const { worksheets } = await apiFetch<QueryWorkspace>("/query-workspace", { token });
    return worksheets.map(({ statement, targetResourceId }) => [statement, targetResourceId]);
  }).toEqual([
    ["select 101 as first_target_draft", first.resourceId],
    ["select 202 as second_target_draft", second.resourceId],
    ["select 203 as palette_draft", second.resourceId],
  ]);

  // Returning to the first target restores its own draft, not the second.
  await selectTarget(page, "Local MySQL Query Dev");
  await expect(getEditor(page).last()).toHaveText(/first_target_draft/);
  await expect(getEditor(page).last()).not.toHaveText(/second_target_draft/);

  // The second target still holds its own draft.
  await selectTarget(page, SECOND_TARGET);
  await expect(worksheetTabs(page)).toHaveCount(3);
  await expect.poll(async () => {
    const texts = await page.locator("#worksheet-content .cm-content").allInnerTexts();
    return texts.some((text) => /second_target_draft/.test(text));
  }, { timeout: 10_000 }).toBe(true);
});

test("worksheet commands are absent outside /query", async ({ page }) => {
  await openQueryWorkbench(page);
  await page.goto("/resources");
  await expect(page).toHaveURL(/\/resources/);
  await expect(page.locator("main")).toBeVisible({ timeout: 10_000 });

  await page.keyboard.press("Control+k");
  const palette = commandPalette(page);
  await expect(palette).toBeVisible({ timeout: 10_000 });
  await expect(palette.getByRole("option", { name: /new worksheet for this target/i })).toHaveCount(0);
  await expect(palette.getByRole("option", { name: /open this worksheet's query history/i })).toHaveCount(0);
  // Existing global commands stay available.
  await expect(palette.getByRole("option", { name: /overview/i })).toBeVisible();
});
