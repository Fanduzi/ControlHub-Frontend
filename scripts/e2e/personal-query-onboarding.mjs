import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { chromium, expect } from "@playwright/test";

const [backend, input] = process.argv.slice(2);
const upstream = new URL(backend);
if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" || !upstream.port) throw Error("Expected isolated HTTP fixture");
const targets = JSON.parse(input);
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const { port } = portProbe.address();
await new Promise((resolve) => portProbe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
  stdio: ["ignore", process.stderr, process.stderr],
  env: { ...process.env, NODE_ENV: "development", CONTROLHUB_API_BASE_URL: backend, CONTROLHUB_BFF_CONSOLE_ORIGIN: origin,
    CONTROLHUB_BFF_SESSION_KEY: randomBytes(32).toString("base64"), CONTROLHUB_BFF_SECURE_COOKIES: "false" },
});
const exited = once(next, "exit");
const checkpoints = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function checkpoint(target, phase) {
  process.stdout.write(`${JSON.stringify({ target, phase })}\n`);
  const reply = await checkpoints.next();
  if (reply.done) throw Error("MCP fixture closed before the browser checkpoint");
  return JSON.parse(reply.value);
}
let browser;
try {
  await expect.poll(async () => {
    if (next.exitCode !== null) throw Error("Console exited");
    try { return (await fetch(`${origin}/login`)).status; } catch { return 0; }
  }, { timeout: 90_000 }).toBe(200);
  browser = await chromium.launch();
  async function login(role) {
    const context = await browser.newContext({ locale: "en-US" });
    await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
    const page = await context.newPage();
    await page.goto(`${origin}/login`);
    await page.locator("#email").fill(`m7-onboarding-${role}@example.invalid`);
    await page.locator("#password").fill("secret123");
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/overview/);
    return page;
  }
  const admin = await login("admin");
  const editor = await login("editor");
  for (const [index, target] of targets.entries()) {
    await admin.goto(`${origin}/settings/query-credentials`);
    await admin.getByRole("button", { name: target.name, exact: true }).click();
    const connection = admin.getByRole("dialog", { name: new RegExp(target.name) });
    if (target.schema) {
      await connection.getByRole("textbox", { name: "Database name" }).fill(target.database);
      await connection.getByRole("textbox", { name: "Default schema" }).fill(target.schema);
    }
    await connection.getByRole("textbox", { name: "Server secret reference" }).fill(target.ref);
    await connection.getByRole("checkbox", { name: "Enabled", exact: true }).check();
    const credential = `/api/proxy/query-targets/${target.id}/credential`;
    const [save] = await Promise.all([
      admin.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === credential),
      connection.getByRole("button", { name: "Save", exact: true }).click(),
    ]);
    expect(save.status()).toBe(200);
    const [probe] = await Promise.all([
      admin.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `${credential}/test`),
      connection.getByRole("button", { name: "Test saved connection", exact: true }).click(),
    ]);
    expect(await probe.json()).toEqual({ status: "connected" });
    await connection.getByRole("link", { name: "Configure data disclosure" }).click();
    await expect(admin).toHaveURL(/\/settings\/query-disclosure-policies\?/);
    const catalog = admin.getByRole("region", { name: "Choose fields from the connection" });
    await expect(catalog.getByText("Current order ledger: one latest row per order")).toBeVisible();
    await expect(catalog.getByText("Archived order snapshots")).toBeVisible();
    await expect(catalog.getByRole("button", { name: "column_only", exact: true })).toHaveCount(0);
    await catalog.getByRole("button", { name: "biz_doc", exact: true }).click();
    await expect(catalog.getByText("Internal note", { exact: true })).toBeVisible();
    await expect(catalog.getByText("No policy", { exact: true })).toHaveCount(4);
    await checkpoint(index, "initial");
    for (const field of ["f01", "f02", "f03"]) {
      await catalog.getByRole("button", { name: field, exact: true }).click();
      const policy = admin.getByRole("dialog", { name: "Add Policy" });
      await expect(policy.getByRole("textbox", { name: "Database", exact: true })).toHaveValue(target.database);
      if (target.schema) await expect(policy.getByRole("textbox", { name: "Schema", exact: true })).toHaveValue(target.schema);
      await policy.locator("#policy-mode").click();
      await admin.getByRole("option", { name: "Raw — copy allowed", exact: true }).click();
      const [saved] = await Promise.all([
        admin.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/proxy/query-disclosure-policies"),
        policy.getByRole("button", { name: "Add Policy", exact: true }).click(),
      ]);
      expect(saved.status()).toBe(201);
      expect(saved.request().postDataJSON()).toMatchObject({ targetResourceId: target.id, databaseName: target.database, objectName: "biz_doc", columnName: field, mode: "raw_copy_allowed" });
      expect(saved.request().postDataJSON().schemaName ?? "").toBe(target.schema);
      await expect(policy).toBeHidden();
      await expect(catalog.getByRole("row").filter({ has: admin.getByRole("button", { name: field, exact: true }) })).toContainText("Eligible for personal MCP");
    }
    await expect(catalog.getByText("No policy", { exact: true })).toHaveCount(1);
    const { review } = await checkpoint(index, "approved");
    if (!/^\/query\?targetId=\d+&aiExecutionId=\d+$/.test(review)) throw Error("Invalid fixture review path");
    await editor.goto(`${origin}${review}`);
    const history = editor.getByRole("dialog", { name: "My AI queries" });
    await expect(history.getByText(target.name, { exact: true })).toBeVisible();
    await expect(history.getByText("Success", { exact: true })).toBeVisible();
    const row = admin.getByRole("row").filter({ has: admin.getByRole("button", { name: "Delete Policy", exact: true }) }).filter({ hasText: "f03" });
    await row.getByRole("button", { name: "Delete Policy", exact: true }).click();
    const remove = admin.getByRole("dialog", { name: "Delete Policy" });
    const [deleted] = await Promise.all([
      admin.waitForResponse((r) => r.request().method() === "DELETE" && new URL(r.url()).pathname === "/api/proxy/query-disclosure-policies"),
      remove.getByRole("button", { name: "Delete", exact: true }).click(),
    ]);
    expect(deleted.status()).toBe(204);
    expect(new URL(deleted.url()).searchParams.get("schemaName") ?? "").toBe(target.schema);
    await expect(catalog.getByText("No policy", { exact: true })).toHaveCount(2);
    await checkpoint(index, "revoked");
    console.error(`PASS ${target.engine} Chromium: connected, selected live columns, reviewed personal result, withdrew shipping disclosure`);
  }
} finally {
  await checkpoints.return();
  await browser?.close();
  if (next.exitCode === null) next.kill("SIGTERM");
  await exited;
}
