import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const [backend, mysql, pg, environment, pgDatabase] = process.argv.slice(2);
if (new URL(backend).hostname !== "127.0.0.1" || ![mysql, pg, environment].every((part) => /^\d+$/.test(part)) || pgDatabase !== "discdb") {
  throw Error("Expected the isolated onboarding fixture");
}
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const { port } = portProbe.address();
await new Promise((resolve) => portProbe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "development", CONTROLHUB_API_BASE_URL: backend,
    CONTROLHUB_BFF_CONSOLE_ORIGIN: origin, CONTROLHUB_BFF_SESSION_KEY: randomBytes(32).toString("base64"), CONTROLHUB_BFF_SECURE_COOKIES: "false" },
});
const exited = once(next, "exit");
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
    await page.locator("#email").fill(`m4-onboarding-${role}@example.com`);
    await page.locator("#password").fill("secret123");
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/overview/);
    return page;
  }
  const admin = await login("admin");
  const unexpected = [];
  admin.on("pageerror", (err) => unexpected.push(err.message));
  admin.on("response", (res) => { if (res.status() >= 400) unexpected.push(`${res.request().method()} ${new URL(res.url()).pathname} ${res.status()}`); });
  await admin.goto(`${origin}/settings/query-credentials`);
  const cases = [
    { id: mysql, target: "MySQL Onboarding Fixture", prefix: "M4_MYSQL", status: "authentication_failed", error: "Database authentication failed", order: 401, answer: "mysql-first-read", table: "m4_fixture_query.orders" },
    { id: pg, target: "PostgreSQL Onboarding Fixture", prefix: "M4_PG", status: "database_mismatch", error: "The credential points to a different database", order: 402, answer: "pg-first-read", table: "app.m4_orders", database: pgDatabase },
  ];
  for (const item of cases) {
    await admin.getByRole("button", { name: item.target, exact: true }).click();
    const dialog = admin.getByRole("dialog", { name: new RegExp(item.target) });
    if (item.database) {
      await dialog.getByRole("textbox", { name: "Database name" }).fill(item.database);
      await dialog.getByRole("textbox", { name: "Default schema" }).fill("app");
    }
    const ref = dialog.getByRole("textbox", { name: "Server secret reference" });
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const enabled = dialog.getByRole("checkbox", { name: "Enabled", exact: true });
    const probe = dialog.getByRole("button", { name: "Test saved connection", exact: true });
    await expect(probe).toHaveCount(0);
    await ref.fill(`${item.prefix}_BAD`);
    await enabled.check();
    async function saveCurrent() {
      const [response] = await Promise.all([
        admin.waitForResponse((reply) => reply.request().method() === "PUT" && new URL(reply.url()).pathname.endsWith(`/query-targets/${item.id}/credential`)),
        save.click(),
      ]);
      expect(response.status()).toBe(200);
      expect(new URL(response.url()).searchParams.get("database")).toBe(item.database ?? null);
    }
    async function testSaved(status) {
      const [response] = await Promise.all([
        admin.waitForResponse((reply) => reply.request().method() === "POST" && new URL(reply.url()).pathname.endsWith(`/query-targets/${item.id}/credential/test`)),
        probe.click(),
      ]);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ status });
      expect(response.request().postData()).toBeNull();
    }
    await saveCurrent();
    await testSaved(item.status);
    await expect(dialog.getByRole("alert")).toContainText(item.error);
    await ref.fill(`${item.prefix}_OK`);
    await expect(probe).toBeDisabled();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await saveCurrent();
    await testSaved("connected");
    await expect(dialog.getByText("Connection verified.", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    if (item.database) {
      await admin.getByRole("button", { name: `${item.target} · ${item.database}`, exact: true }).click();
      await expect(ref).toHaveValue(`${item.prefix}_OK`);
      await expect(dialog.getByRole("textbox", { name: "Database name" })).toHaveValue(item.database);
      await expect(dialog.getByRole("textbox", { name: "Database name" })).toBeDisabled();
      await expect(dialog.getByText("Connection verified.", { exact: true })).toHaveCount(0);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
  }

  const editor = await login("editor");
  editor.on("pageerror", (err) => unexpected.push(err.message));
  editor.on("response", (res) => { if (res.status() >= 400) unexpected.push(`${res.request().method()} ${new URL(res.url()).pathname} ${res.status()}`); });
  await editor.goto(`${origin}/query?environmentId=${environment}`);
  for (const item of cases) {
    await editor.getByRole("button", { name: "Open connections", exact: true }).click();
    const navigator = editor.getByRole("dialog", { name: "Connections", exact: true });
    const target = navigator.getByRole("button", { name: item.target, exact: true });
    if (await target.getAttribute("aria-current") === "true") await editor.keyboard.press("Escape");
    else await target.click();
    await expect(navigator).toBeHidden();
    await expect(editor).toHaveURL(new RegExp(`targetId=${item.id}(&|$)`));
    if (item.database) {
      await editor.getByTestId("pg-connection-select").selectOption(item.database);
      await editor.getByTestId("pg-schema-select").selectOption("app");
    }
    const text = editor.locator(".cm-content");
    await expect(text).toBeEditable();
    await text.click();
    await text.press("ControlOrMeta+a");
    await editor.keyboard.insertText(`SELECT order_id, state FROM ${item.table} WHERE order_id = ${item.order}`);
    const [response] = await Promise.all([
      editor.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith(`/query-targets/${item.id}/execute`)),
      editor.getByRole("button", { name: "Run", exact: true }).click(),
    ]);
    expect(response.status()).toBe(200);
    const result = await response.json();
    expect(result.rows.map((row) => row.map(String))).toEqual([[String(item.order), item.answer]]);
    await expect(editor.getByRole("grid")).toContainText(item.answer);
    const query = item.database ? `?${new URLSearchParams({ database: item.database })}` : "";
    const denied = await editor.request.post(`${origin}/api/proxy/query-targets/${item.id}/credential/test${query}`, { headers: { Origin: origin } });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).error).toBe("forbidden");
    console.log(JSON.stringify({ engine: result.engine, order: item.order, executionId: result.executionId, adminProbe: "passed", editorProbe: "refused" }));
  }
  expect(unexpected).toEqual([]);
} finally {
  await browser?.close();
  next.kill("SIGTERM");
  await Promise.race([exited, delay(4000, undefined, { ref: false })]);
}
