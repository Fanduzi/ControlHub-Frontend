import { expect, test, type Page } from "@playwright/test";

import { checkBackendHealth } from "./harness/backend-health";
import { getAuthToken } from "./api.helpers";
import { getEditor, openQueryWorkbench } from "./harness/workbench";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
  type ConsoleMessage,
} from "./harness/console-guards";

/**
 * #185: the palette offers exactly two worksheet commands on /query, they act on
 * the current worksheet, they move focus to the work surface, and neither one
 * submits SQL. A second target proves drafts and history stay per worksheet.
 */

const SECOND_TARGET = process.env.E2E_SECOND_TARGET_DISPLAY_NAME ?? "Local MySQL Query Dev 2";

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
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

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

test("commands act on the current target and keep each draft", async ({ page }) => {
  const submissions = trackExecuteSubmissions(page);
  await openQueryWorkbench(page);
  await expect(runButton(page).first()).toBeEnabled({ timeout: 20_000 });

  // The target of a real Run is the ground truth for where a draft is bound.
  await runButton(page).first().click();
  await expect.poll(() => submissions.length, { timeout: 20_000 }).toBe(1);
  const [firstTarget] = /\/(\d+)\/execute/.exec(submissions[0])!.slice(1);
  submissions.length = 0;

  const editor = getEditor(page).last();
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

  await page.getByRole("button", { name: /^(Open connections|打开连接)/ }).click();
  const connections = page.getByRole("dialog", { name: /^(Connections|连接)$/ });
  await expect(connections).toBeVisible({ timeout: 10_000 });
  // The fixture decides whether a second target exists; never invent one.
  const available = await connections.locator("ul button[aria-label]").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("aria-label") ?? ""),
  );
  await page.keyboard.press("Escape");
  test.skip(
    !available.includes(SECOND_TARGET),
    `fixture exposes ${available.length} target(s) and no "${SECOND_TARGET}"`,
  );

  const editor = getEditor(page).last();
  await editor.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("select 101 as first_target_draft");
  await expect(editor).toHaveText(/first_target_draft/);
  const firstTargetId = new URL(page.url()).searchParams.get("targetId");

  // Switching target keeps the first draft and opens one for the new target.
  await selectTarget(page, SECOND_TARGET);
  await expect(worksheetTabs(page)).toHaveCount(2);
  await expect(getEditor(page).last()).not.toHaveText(/first_target_draft/);
  const secondEditor = getEditor(page).last();
  await secondEditor.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("select 202 as second_target_draft");
  await expect(secondEditor).toHaveText(/second_target_draft/);

  // The palette command must bind the new draft to the second target only.
  // The URL target parameter settles after the switch, so wait for it first.
  await expect.poll(() => new URL(page.url()).searchParams.get("targetId"), {
    timeout: 10_000,
  }).not.toBe(firstTargetId);
  const secondTargetId = new URL(page.url()).searchParams.get("targetId");
  await pickCommand(page, /new worksheet for this target/i);
  await expect(worksheetTabs(page)).toHaveCount(3);
  await expect(getEditor(page).last()).toBeFocused();
  expect(new URL(page.url()).searchParams.get("targetId")).toBe(secondTargetId);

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

  await page.keyboard.press("Control+k");
  const palette = commandPalette(page);
  await expect(palette).toBeVisible({ timeout: 10_000 });
  await expect(palette.getByRole("option", { name: /new worksheet for this target/i })).toHaveCount(0);
  await expect(palette.getByRole("option", { name: /open this worksheet's query history/i })).toHaveCount(0);
  // Existing global commands stay available.
  await expect(palette.getByRole("option", { name: /overview/i })).toBeVisible();
});
