import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import { assertClean, collectConsoleMessages, collectNetworkErrors } from "./harness/console-guards";
import { resolveFixtureIdentity } from "./harness/fixtures";

test.use({ trace: "off", screenshot: "off", video: "off" });

function fixtureSQL(statement: string) {
  const dsn = process.env.E2E_FIXTURE_DATABASE_DSN ?? "";
  const match = /^([\w]+):([^@/\s]*)@tcp\(127\.0\.0\.1:(\d{1,5})\)\/(controlhub_[a-z0-9_]*e2e)\?[^\s]+$/.exec(dsn);
  if (process.env.CONTROLHUB_E2E_FIXTURE_MODE !== "1" || !match || Number(match[3]) < 1 || Number(match[3]) > 65535) {
    throw new Error("Token lifecycle test requires the disposable loopback metadata database");
  }
  const [, user, password, port, database] = match;
  const result = spawnSync("mysql", ["--no-defaults", "--protocol=TCP", "--host=127.0.0.1", `--port=${port}`, `--user=${user}`, "--batch", "--skip-column-names", database], {
    env: { NODE_ENV: "test", PATH: process.env.PATH, MYSQL_PWD: password },
    input: `${statement}; SELECT ROW_COUNT();`,
    encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], timeout: 10_000,
  });
  if (result.status !== 0 || result.stdout.trim() !== "1") throw new Error("Expected to change one fixture editor");
}

async function issueToken(page: Page, name: string) {
  const panel = page.getByRole("region", { name: "My AI query tokens" });
  await panel.getByLabel("Token name").fill(name);
  const issued = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/me/machine-principals"));
  await panel.getByRole("button", { name: "Issue token" }).click();
  const response = await issued;
  expect(response.status()).toBe(201);
  const { credential, secret } = await response.json();
  expect(await panel.getByRole("alert").locator("code").textContent() === secret).toBe(true);
  await panel.getByRole("button", { name: "Dismiss secret" }).click();
  const row = panel.locator("li").filter({ has: page.getByText(name, { exact: true }) });
  await expect(row.getByText(`#${credential.id}`, { exact: true })).toBeVisible();
  return { row, secret: secret as string };
}

test("a reactivated editor sees the old token invalidated and can query with a new token", async ({ page }) => {
  const consoleMessages = collectConsoleMessages(page);
  const networkErrors = collectNetworkErrors(page);
  const origin = process.env.PLAYWRIGHT_PROXY_TARGET ?? "";
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)) throw new Error("Expected a loopback fixture listener");
  const assembly = await (await fetch(`${origin}/e2e/assembly`, { redirect: "error" })).json();
  const pin = readFileSync("e2e/backend-fixture.env", "utf8").match(/^CONTROLHUB_BACKEND_SHA=([a-f0-9]{40})$/m)?.[1];
  expect(assembly.kind).toBe("controlhub-e2e-pg-fixture");
  expect(assembly.runId).toBeTruthy();
  expect(assembly.runId).toBe(process.env.E2E_RUN_ID);
  expect(pin).toBeTruthy();
  expect(assembly.backendSha).toBe(pin);

  const seed = resolveFixtureIdentity("editor");
  const email = `token-cycle-${randomUUID()}@controlhub-e2e.invalid`;
  const seedEmailHex = Buffer.from(seed.email).toString("hex");
  fixtureSQL(`INSERT INTO users(email,password_hash,display_name,role_id) SELECT '${email}',u.password_hash,'Token lifecycle fixture',u.role_id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.email=CONVERT(UNHEX('${seedEmailHex}') USING utf8mb4) AND u.is_active=1 AND r.name='editor'`);
  const setActive = (active: boolean) => fixtureSQL(`UPDATE users SET is_active=${active ? 1 : 0},authorization_version=authorization_version+1 WHERE email='${email}'`);
  try {
    await page.context().addCookies([{ name: "controlhub.locale", value: "en", domain: "localhost", path: "/" }]);
    const signIn = async () => {
      await loginViaUI(page, { email, password: seed.password });
      await page.goto("/settings/machine-principals");
    };
    await signIn();
    const old = await issueToken(page, "Before reactivation");
    await expect(old.row.getByText("Active", { exact: true })).toBeVisible();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
    const listed = await fetch(`${origin}/query-targets?q=Local%20MySQL%20Query%20Dev`, { headers: auth(old.secret), redirect: "error" });
    expect(listed.status).toBe(200);
    const { items } = await listed.json();
    expect(items).toHaveLength(1);
    const execute = (token: string) => fetch(`${origin}/query-targets/${items[0].resourceId}/execute`, {
      method: "POST", headers: auth(token), redirect: "error", body: JSON.stringify({ statement: "SELECT id FROM query_e2e_items ORDER BY id LIMIT 1", maxRows: 1 }),
    });
    const initial = await execute(old.secret);
    expect(initial.status).toBe(200);
    const { rows } = await initial.json();
    expect(rows).toHaveLength(1);
    setActive(false);
    expect((await execute(old.secret)).status).toBe(401);
    setActive(true);
    expect((await execute(old.secret)).status).toBe(401);
    await page.context().clearCookies({ name: "controlhub.operator-session" });
    await signIn();
    await expect(old.row.getByText("Invalidated by account change", { exact: true })).toBeVisible();
    const fresh = await issueToken(page, "After reactivation");
    await page.reload();
    await expect(fresh.row.getByText("Active", { exact: true })).toBeVisible();
    await expect(old.row.getByText("Invalidated by account change", { exact: true })).toBeVisible();
    const replacement = await execute(fresh.secret);
    expect(replacement.status).toBe(200);
    expect((await replacement.json()).rows).toEqual(rows);
    assertClean(consoleMessages, networkErrors);
  } finally {
    setActive(false);
  }
});
