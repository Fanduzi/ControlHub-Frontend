import { expect, test } from "@playwright/test";

import { apiFetch, getAuthToken } from "./api.helpers";
import { loginViaUI } from "./harness/auth";
import { assertClean, collectConsoleMessages, collectNetworkErrors } from "./harness/console-guards";
import { ensureResultContractFixture } from "./harness/result-contract-fixture";
import { clearAndType } from "./harness/workbench";
import type { QueryCredentialStatusResponse } from "../types/query-credential";
import type { QueryTargetListResponse } from "../types/query-target";

const names = ["Local MySQL Query Dev", "Local TiDB Query Dev", "Local PostgreSQL Query Dev"];

test("finds where to query an order and rechecks catalog access", async ({ page }) => {
  const consoleMessages = collectConsoleMessages(page);
  const networkErrors = collectNetworkErrors(page);
  const admin = await getAuthToken();
  const { items } = await apiFetch<QueryTargetListResponse>("/query-targets?pageSize=100", { token: admin });
  const targets = names.map((name) => {
    const target = items.find((item) => item.displayName === name);
    if (!target?.availableActions.run) throw new Error(`Expected runnable fixture ${name}`);
    return target;
  });
  const [mysql, , pg] = targets;
  await ensureResultContractFixture(admin, mysql.resourceId);
  const pgCredential = `/query-targets/${pg.resourceId}/credential?database=labdb`;
  const credential = await apiFetch<QueryCredentialStatusResponse>(pgCredential, { token: admin });
  const { credentialRef, environmentPolicy } = credential;
  const savePG = (enabled: boolean) => apiFetch(pgCredential, {
    token: admin, method: "PUT",
    body: JSON.stringify({ credentialRef, environmentPolicy, defaultSchema: "e2e", enabled }),
  });

  const submissions: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/query-targets\/\d+\/execute$/.test(new URL(request.url()).pathname)) {
      submissions.push(request.url());
    }
  });
  await page.context().addCookies([{ name: "controlhub.locale", value: "en", domain: "localhost", path: "/" }]);
  await loginViaUI(page, "editor");
  await page.goto("/query");

  const dialog = page.getByRole("dialog", { name: "Find tables and columns" });
  async function search() {
    await page.getByRole("button", { name: "Find tables and columns" }).click();
    await dialog.getByRole("textbox", { name: "Table or column name" }).fill("order_id");
    const reply = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/query-schema-search"));
    await dialog.getByRole("button", { name: "Search", exact: true }).click();
    expect((await reply).status()).toBe(200);
  }
  const pgMatch = dialog.getByRole("button", { name: /labdb\.e2e\.handoff_orders\.order_id.*Local PostgreSQL Query Dev/i });
  await search();
  for (const target of targets) {
    await expect(dialog.getByRole("button", { name: new RegExp(`handoff_orders\\.order_id.*${target.displayName}`) })).toBeVisible();
  }
  await pgMatch.click();
  await expect(page).toHaveURL(new RegExp(`targetId=${pg.resourceId}(&|$)`));
  const inspector = page.getByRole("dialog", { name: /handoff_orders/i });
  await expect(inspector).toBeVisible();
  await expect(inspector.getByText("order_id", { exact: true }).first()).toBeVisible();
  expect(submissions).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();
  await expect(page.getByTestId("pg-connection-select")).toHaveValue("labdb");
  await clearAndType(page, "SELECT order_id, shipment FROM e2e.handoff_orders WHERE order_id = 101");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("grid")).toContainText("failed");
  expect(submissions).toHaveLength(1);
  expect(submissions[0]).toMatch(new RegExp(`/query-targets/${pg.resourceId}/execute$`));

  await savePG(false);
  try {
    await search();
    await expect(pgMatch).toHaveCount(0);
    await dialog.getByText(/Skipped targets and connections/).click();
    await expect(dialog.getByText(/Local PostgreSQL Query Dev · labdb · Credential unavailable/)).toBeVisible();
    expect(submissions).toHaveLength(1);
  } finally {
    await savePG(true);
  }
  assertClean(consoleMessages, networkErrors);
});
