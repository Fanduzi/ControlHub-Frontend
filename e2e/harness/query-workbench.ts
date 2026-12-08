import { expect, test, type Page } from "@playwright/test";
import { checkBackendHealth } from "./backend-health";
import { loginViaUI } from "./auth";
import { resolveFixtureIdentity } from "./fixtures";
import { getAuthToken, apiFetch } from "../api.helpers";
import type { ExpectedHttpError } from "./console-guards";

export const FIXTURE_DIAGNOSTIC =
  "Run: make query-e2e-mysql-up && seed-query-dev-target";

// Provisioned per-run fixture operator used by no-leak assertions (the
// operator identity must never leak into saved-statement rows).
export const FIXTURE_ADMIN_EMAIL = resolveFixtureIdentity("admin").email;

export const PROBE_API_BASE =
  process.env.CONTROLHUB_API_PROXY_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:8081";

let readyTargetDisplayName: string | null = null;
let readyTargetResourceId: number | null = null;
let lockedTargetDisplayName: string | null = null;
let lockedTargetResourceId: number | null = null;
let fixtureAdminToken: string | null = null;

/**
 * Intentional HTTP errors consumed one-shot after the test body asserts them.
 * Never a broad allowlist — each entry removes exactly one matching network
 * error; leftovers still fail assertClean.
 */
export type ConsumableHttpExpectation = ExpectedHttpError & {
  /** Also drop one Chromium console echo for this status if present. */
  consumeConsoleStatusEcho?: boolean;
};

/**
 * Register shared Query Workbench fixture readiness probe (`beforeAll`) and
 * admin workspace isolation reset (`beforeEach`, retrying OCC conflicts).
 */
export function installQueryWorkbenchHooks(): void {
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
    const targets = targetsBody.items ?? [];
    const readyTarget = targets.find((t) => t.availableActions?.run === true);
    if (!readyTarget) {
      throw new Error(
        `Fixture readiness probe failed: no query target with availableActions.run === true. ${FIXTURE_DIAGNOSTIC}`,
      );
    }
    if (!readyTarget.displayName) {
      throw new Error(
        `Fixture readiness probe failed: ready query target has no displayName. ${FIXTURE_DIAGNOSTIC}`,
      );
    }
    readyTargetDisplayName = readyTarget.displayName;
    readyTargetResourceId = readyTarget.resourceId;
    const lockedTarget = targets.find(
      (target) => target.availableActions?.run !== true && target.displayName,
    );
    lockedTargetDisplayName = lockedTarget?.displayName ?? null;
    lockedTargetResourceId = lockedTarget?.resourceId ?? null;

    const schemaRes = await fetch(
      `${PROBE_API_BASE}/query-targets/${readyTarget.resourceId}/schema/databases`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!schemaRes.ok) {
      throw new Error(
        `Fixture readiness probe failed: GET /query-targets/${readyTarget.resourceId}/schema/databases returned ${schemaRes.status}. ${FIXTURE_DIAGNOSTIC}`,
      );
    }
  });

  test.beforeEach(async () => {
    if (fixtureAdminToken === null) {
      throw new Error("E2E fixture admin token is unavailable");
    }
    const token = fixtureAdminToken;
    // WHY: the previous spec's UI may still persist the workspace after this
    // GET, so a single expectedVersion PUT races into query_workspace_conflict.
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
}

export async function openQueryWorkbench(page: Page): Promise<void> {
  await page.context().addCookies([
    {
      name: "controlhub.locale",
      value: "en",
      domain: "localhost",
      path: "/",
    },
  ]);
  await loginViaUI(page);
  await page.locator('a[href="/query"]').first().click();
  await expect(page).toHaveURL(/\/query/);
}

/**
 * Build the full absolute execute URL for the currently selected ready target.
 * Derives the numeric target id after navigator selection from (in order):
 * 1) `?targetId=` on the workbench URL
 * 2) recent same-origin `/query-targets/{id}/…` resource timing (schema/history)
 * Browser API base under BFF sessions is same-origin `/api/proxy`.
 */
export async function exactExecuteUrlForActiveTarget(page: Page): Promise<string> {
  // Ready selection must expose Run before we can trust the active target.
  await expect(page.getByRole("button", { name: /^(run|执行)$/i })).toBeEnabled({
    timeout: 15_000,
  });

  let resolvedId: string | null = null;
  await expect
    .poll(
      async () => {
        const fromUrl = new URL(page.url()).searchParams.get("targetId");
        if (fromUrl && /^\d+$/.test(fromUrl)) {
          resolvedId = fromUrl;
          return fromUrl;
        }
        const fromTraffic = await page.evaluate(() => {
          const entries = performance.getEntriesByType("resource");
          for (let i = entries.length - 1; i >= 0; i -= 1) {
            const match = entries[i]!.name.match(
              /\/(?:api\/proxy\/|__api\/)?query-targets\/(\d+)(?:\/|\?|$)/,
            );
            if (match) return match[1]!;
          }
          return null;
        });
        if (fromTraffic && /^\d+$/.test(fromTraffic)) {
          resolvedId = fromTraffic;
          return fromTraffic;
        }
        return null;
      },
      { timeout: 15_000 },
    )
    .not.toBeNull();

  if (resolvedId === null || !/^\d+$/.test(resolvedId)) {
    throw new Error(
      `expected numeric target id after ready selection, page=${page.url()}`,
    );
  }
  return new URL(
    `/api/proxy/query-targets/${resolvedId}/execute`,
    new URL(page.url()).origin,
  ).href;
}

/** Get the CodeMirror editor content element. */
export function getEditor(page: Page) {
  return page.locator(".cm-content");
}

/** Get the current text content of the CodeMirror editor. */
export async function getEditorContent(page: Page): Promise<string> {
  return page.evaluate(() => {
    const cm = document.querySelector(".cm-content");
    return cm?.textContent ?? "";
  });
}

/** Clear the editor and type new content. */
export async function clearAndType(page: Page, text: string): Promise<void> {
  const editor = getEditor(page);
  await editor.click();
  const isMac = process.platform === "darwin";
  await page.keyboard.press(isMac ? "Meta+a" : "Control+a");
  await page.keyboard.type(text);
}

/** Whether the active target exposes an enabled Run control (i.e. is ready). */
export async function isRunEnabled(page: Page): Promise<boolean> {
  // EN: "Run" / ZH: "执行" (actionState.run). Do not match "Run locked" / "执行已锁定".
  const run = page.getByRole("button", { name: /^(run|执行)$/i });
  if ((await run.count()) === 0) {
    return false;
  }
  return run.first().isEnabled().catch(() => false);
}

/** Fixture setup error when the dedicated ready query target is missing. */
export function noReadyTargetFixtureError(): Error {
  return new Error(
    "E2E fixture setup error: no ready query target (availableActions.run). " +
      "Start the dedicated query MySQL fixture and seed a ready target before this suite.",
  );
}

/**
 * Connection navigator dialog/sheet title is localized (EN "Connections" /
 * ZH "连接"). Match both so ready-target selection works under zh-CN.
 */
export function getConnectionDialog(page: Page) {
  return page.getByRole("dialog", { name: /^(Connections|连接)$/ });
}

/**
 * Open-connection triggers use i18n aria-labels (EN + ZH). Match both locales.
 */
export function getConnectionOpenTriggers(page: Page) {
  const desktopTrigger = page.getByRole("button", {
    name: /^(Open connections|打开连接)$/,
  });
  const mobileTrigger = page.getByRole("button", {
    name: /^(Open connections on mobile|打开连接（移动端）)$/,
  });
  return { desktopTrigger, mobileTrigger };
}

/**
 * Select a ready query target via the connection navigator when Run is not
 * already enabled. Fails hard with a setup error when the fixture has no ready
 * target — never silently skips.
 */
export async function ensureReadyTargetSelected(page: Page): Promise<void> {
  if (await isRunEnabled(page)) {
    return;
  }
  const readyIndex = await findReadyOptionIndex(page);
  if (readyIndex === null) {
    throw noReadyTargetFixtureError();
  }
  // findReadyOptionIndex already selected the ready target and waited for Run.
  await expect(page.getByRole("button", { name: /^(run|执行)$/i })).toBeEnabled({
    timeout: 15_000,
  });
}

export function getConnectionTargetButtons(page: Page) {
  return getConnectionDialog(page).locator('ul button[aria-label]');
}

export function getInactiveConnectionTargetButtons(page: Page) {
  return getConnectionDialog(page).locator(
    'ul button[aria-label]:not([aria-current="true"])',
  );
}

export async function openConnectionNavigator(page: Page) {
  const dialog = getConnectionDialog(page);
  if (await dialog.isVisible()) {
    return dialog;
  }

  const { desktopTrigger, mobileTrigger } = getConnectionOpenTriggers(page);

  await expect(desktopTrigger.or(mobileTrigger)).toBeVisible({ timeout: 5_000 });
  const trigger = (await desktopTrigger.isVisible()) ? desktopTrigger : mobileTrigger;
  await trigger.click();
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  return dialog;
}

export async function connectionTargetCount(page: Page): Promise<number> {
  await openConnectionNavigator(page);
  const buttons = getConnectionTargetButtons(page);
  // Prefer an explicit zero-target setup error over a generic timeout on first().
  const count = await buttons.count();
  if (count === 0) {
    // Wait briefly for async list population before declaring empty fixture.
    try {
      await expect(buttons.first()).toBeVisible({ timeout: 5_000 });
    } catch {
      throw new Error(
        "E2E fixture setup error: connection navigator has zero targets. " +
          "Seed at least one query target before this suite.",
      );
    }
    return getConnectionTargetButtons(page).count();
  }
  await expect(buttons.first()).toBeVisible({ timeout: 5_000 });
  return count;
}

/**
 * Select a connection target by list index. After the dialog hides, waits for
 * the editor worksheet tabs to update (new worksheet created for a different
 * target) so we do not race the deferred worksheet-switch effect. Falls through
 * for same-target re-selection.
 */
export async function selectConnectionTarget(page: Page, index: number): Promise<void> {
  const dialog = await openConnectionNavigator(page);
  const target = getConnectionTargetButtons(page).nth(index);
  await expect(target).toBeVisible({ timeout: 5_000 });
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeEnabled({ timeout: 5_000 });
  const isCurrent = (await target.getAttribute("aria-current")) === "true";
  if (isCurrent) {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden({ timeout: 5_000 });
    return;
  }
  await target.click();
  await expect(dialog).toBeHidden({ timeout: 5_000 });
}

/**
 * After navigator selection, wait until Run reflects the committed worksheet.
 * Samples Run-enabled state repeatedly and requires consecutive stable samples
 * before classifying — so a stale ready worksheet cannot misclassify a newly
 * selected locked target as ready. Locked targets omit the exact Run control
 * (or keep it disabled) → false. Schema-intelligence tests skip when false
 * unless the fixture must provide a ready target.
 */
export async function waitForCommittedRunState(page: Page): Promise<boolean> {
  const run = page.getByRole("button", { name: /^(run|执行)$/i });
  const deadline = Date.now() + 5_000;
  let lastEnabled: boolean | null = null;
  let stableSamples = 0;
  while (Date.now() < deadline) {
    const enabled =
      (await run.count()) > 0 &&
      (await run.first().isEnabled().catch(() => false));
    if (lastEnabled === enabled) {
      stableSamples += 1;
      if (stableSamples >= 5) {
        return enabled;
      }
    } else {
      lastEnabled = enabled;
      stableSamples = 1;
    }
    await page.waitForTimeout(100);
  }
  return false;
}

export async function findReadyOptionIndex(page: Page): Promise<number | null> {
  if (readyTargetDisplayName === null || readyTargetResourceId === null) {
    throw noReadyTargetFixtureError();
  }
  const count = await connectionTargetCount(page);
  if (count === 0) {
    throw new Error(
      "E2E fixture setup error: connection navigator has zero targets. " +
        "Seed at least one query target before this suite.",
    );
  }
  const labels = await getConnectionTargetButtons(page).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")),
  );
  const readyIndex = labels.indexOf(readyTargetDisplayName);
  if (readyIndex === -1) {
    return null;
  }
  await selectConnectionTarget(page, readyIndex);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("targetId"), { timeout: 5_000 })
    .toBe(String(readyTargetResourceId));
  return (await waitForCommittedRunState(page)) ? readyIndex : null;
}

export async function findLockedOptionIndex(page: Page): Promise<number | null> {
  if (lockedTargetDisplayName === null || lockedTargetResourceId === null) {
    return null;
  }
  await connectionTargetCount(page);
  const labels = await getConnectionTargetButtons(page).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("aria-label")),
  );
  const lockedIndex = labels.indexOf(lockedTargetDisplayName);
  if (lockedIndex === -1) return null;
  await selectConnectionTarget(page, lockedIndex);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("targetId"), { timeout: 5_000 })
    .toBe(String(lockedTargetResourceId));
  return (await waitForCommittedRunState(page)) ? null : lockedIndex;
}

export async function setThemeToDark(page: Page): Promise<void> {
  let isDark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark"),
  );
  if (isDark) return;

  const toggle = page.getByRole("button", { name: /theme/i });
  for (let i = 0; i < 3; i += 1) {
    await toggle.click();
    await page.waitForTimeout(150);
    isDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    );
    if (isDark) break;
  }

  expect(isDark).toBe(true);
}

export async function getEditorHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const editor = document.querySelector(".cm-editor") as HTMLElement | null;
    if (!editor) return 0;
    return Math.round(editor.getBoundingClientRect().height);
  });
}
