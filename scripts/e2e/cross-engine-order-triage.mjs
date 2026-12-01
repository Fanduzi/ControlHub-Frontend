import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

const [backend, environment, pg, redis, mongo, database] = process.argv.slice(2);
const fixtureControl = process.env.CONTROLHUB_ORDER_TRIAGE_FIXTURE_CONTROL;
if (!fixtureControl || new URL(backend).hostname !== "127.0.0.1" || ![environment, pg, redis, mongo].every((part) => /^\d+$/.test(part)) || database !== "discdb") {
  throw Error("Expected the isolated order-triage backend");
}
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const { port } = portProbe.address();
await new Promise((resolve) => portProbe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "development",
    CONTROLHUB_API_BASE_URL: backend,
    CONTROLHUB_BFF_CONSOLE_ORIGIN: origin,
    CONTROLHUB_BFF_SESSION_KEY: randomBytes(32).toString("base64"),
    CONTROLHUB_BFF_SECURE_COOKIES: "false",
    CONTROLHUB_ORDER_TRIAGE_FIXTURE_CONTROL: "",
  },
});
const exited = once(next, "exit");
let browser;
try {
  await expect.poll(async () => {
    if (next.exitCode !== null) throw Error("Console exited");
    try { return (await fetch(`${origin}/login`)).status; } catch { return 0; }
  }, { timeout: 90_000 }).toBe(200);
  browser = await chromium.launch();
  async function login(context, page, email) {
    await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
    await page.goto(`${origin}/login`);
    await page.locator("#email").fill(email);
    await page.locator("#password").fill("secret123");
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/overview/);
  }
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  const requests = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && /\/query-targets\/\d+\/execute$/.test(new URL(req.url()).pathname)) requests.push(req);
  });
  await login(context, page, "order-triage-editor@example.com");
  await page.goto(`${origin}/query?environmentId=${environment}`);

  const editor = page.locator(".cm-content");
  const grid = page.getByRole("grid");
  async function type(statement) {
    await expect(editor).toBeEditable();
    await editor.click();
    await editor.press("ControlOrMeta+a");
    await page.keyboard.insertText(statement);
    await expect(editor).toHaveText(statement);
  }
  async function execute(target, action) {
    const [response] = await Promise.all([
      page.waitForResponse((reply) => reply.request().method() === "POST" && new URL(reply.url()).pathname.endsWith(`/query-targets/${target}/execute`)),
      action(),
    ]);
    expect(response.status()).toBe(200);
    return { request: response.request().postDataJSON(), result: await response.json() };
  }
  function run() { return page.getByRole("button", { name: "Run", exact: true }).click(); }
  async function selectTarget(name, id) {
    await page.getByRole("button", { name: "Open connections", exact: true }).click();
    const navigator = page.getByRole("dialog", { name: "Connections", exact: true });
    await navigator.getByRole("button", { name, exact: true }).click();
    await expect(navigator).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`targetId=${id}(&|$)`));
  }

  await page.getByRole("button", { name: "Find tables and columns" }).click();
  const catalog = page.getByRole("dialog", { name: "Find tables and columns" });
  await catalog.getByRole("textbox", { name: "Table or column name" }).fill("order_id");
  await catalog.getByRole("button", { name: "Search", exact: true }).click();
  await expect(catalog.getByRole("button", { name: /triage_archive\.order_id.*Fixture Order Archive/ })).toBeVisible();
  await catalog.getByRole("button", { name: /triage_orders\.order_id.*00-m3-order-sql/ }).click();
  const inspector = page.getByRole("dialog", { name: /triage_orders/ });
  await expect(inspector.getByText("order_id", { exact: true }).first()).toBeVisible();
  await inspector.getByRole("button", { name: "Close definition" }).click();
  await expect(page.getByTestId("pg-connection-select")).toHaveValue(database);
  expect(requests).toHaveLength(0);
  await type("SELECT order_id, payment, shipment FROM app.triage_orders WHERE order_id = 101");
  const { result: sqlResult } = await execute(pg, run);
  expect(sqlResult.rows.map((row) => row.map(String))).toEqual([["101", "paid", "failed"]]);
  await expect(grid).toContainText("failed");

  await selectTarget("Fixture Order Retry", redis);
  await page.getByRole("button", { name: "Find Redis keys" }).click();
  const keySearch = page.getByRole("dialog", { name: "Find Redis keys" });
  await keySearch.getByRole("textbox", { name: "Key pattern" }).fill("demo:order:retry:101*");
  await keySearch.getByRole("button", { name: "Search", exact: true }).click();
  await keySearch.getByRole("button", { name: "Open GET draft for demo:order:retry:101" }).click();
  await expect(editor).toHaveText("GET demo:order:retry:101");
  expect(requests).toHaveLength(1);
  const { result: redisResult } = await execute(redis, run);
  expect(redisResult.rows).toEqual([["retrying"]]);
  await expect(grid).toContainText("retrying");

  await selectTarget("Fixture Shipment Events", mongo);
  await page.getByRole("checkbox", { name: "Read MongoDB results in snapshot pages" }).check();
  const query = 'db.shipment_events.find({"orderNo":101},{"_id":1,"error.code":1}).sort({"_id":1})';
  await type(query);
  const { result: first } = await execute(mongo, run);
  expect(first.rows.map((row) => row[0])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await expect(grid).not.toContainText("carrier_timeout");
  const { request, result: second } = await execute(mongo, () => page.getByRole("button", { name: "Next page", exact: true }).click());
  expect(request).toMatchObject({ statement: query, mongoSnapshot: first.mongoSnapshot, pagination: { page: 2, pageSize: 10 } });
  expect(second.rows).toEqual([[11, "carrier_timeout"], [12, "retrying"]]);
  await expect(grid).toContainText("carrier_timeout");
  await expect(grid).not.toContainText("protected");
  expect(requests).toHaveLength(4);
  console.log(JSON.stringify({ order: 101, payment: "paid", shipment: "failed", redis: "retrying", cause: "carrier_timeout", executions: [sqlResult.executionId, redisResult.executionId, first.executionId, second.executionId] }));

  await type(query.replace("error.code", "error.private"));
  const [fieldDenied] = await Promise.all([
    page.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith(`/query-targets/${mongo}/execute`)),
    run(),
  ]);
  expect(fieldDenied.status()).toBe(403);
  expect(await fieldDenied.json()).toEqual(expect.objectContaining({ error: "query_result_disclosure_blocked" }));
  await expect(page.getByRole("alert").filter({ hasText: /disclosure/i })).toBeVisible();
  await expect(grid).toHaveCount(0);

  const disabled = await fetch(`${backend}/order-triage-fixture/disable-sql`, { method: "POST", headers: { "X-Fixture-Control": fixtureControl } });
  expect(disabled.status).toBe(204);
  const deniedContext = await browser.newContext({ locale: "en-US" });
  const denied = await deniedContext.newPage();
  await login(deniedContext, denied, "order-triage-other@example.com");
  await denied.goto(`${origin}/query?environmentId=${environment}`);
  await denied.getByRole("button", { name: "Find tables and columns" }).click();
  const deniedCatalog = denied.getByRole("dialog", { name: "Find tables and columns" });
  await deniedCatalog.getByRole("textbox", { name: "Table or column name" }).fill("order_id");
  await deniedCatalog.getByRole("button", { name: "Search", exact: true }).click();
  await expect(deniedCatalog.getByRole("button", { name: /Fixture Order Archive/ })).toBeVisible();
  await expect(deniedCatalog.getByRole("button", { name: /triage_orders/ })).toHaveCount(0);
  await deniedCatalog.getByText(/Skipped targets and connections/).click();
  await expect(deniedCatalog.getByText(/00-m3-order-sql.*Credential unavailable/)).toBeVisible();
  await denied.keyboard.press("Escape");
  await expect(deniedCatalog).toBeHidden();
  await denied.goto(`${origin}/query?targetId=${redis}&environmentId=${environment}`);
  await expect(denied.getByRole("main").getByTestId("query-workbench-grid")).toBeVisible();
  await expect(denied.getByRole("button", { name: "Find Redis keys" })).toHaveCount(0);
  const keyDenied = await denied.request.get(`${origin}/api/proxy/query-targets/${redis}/redis/keys?pattern=demo%3Aorder%3Aretry%3A%2A`);
  expect(keyDenied.status()).toBe(403);
  expect(await keyDenied.json()).toMatchObject({ error: "query_not_allowed" });
  expect((await keyDenied.json()).keys).toBeUndefined();
  await denied.goto(`${origin}/query?targetId=${mongo}&environmentId=${environment}`);
  await expect(denied.getByRole("main").getByTestId("query-workbench-grid")).toBeVisible();
  await expect(denied.getByRole("checkbox", { name: "Read MongoDB results in snapshot pages" })).toHaveCount(0);
  const mongoDenied = await denied.request.post(`${origin}/api/proxy/query-targets/${mongo}/execute`, { headers: { Origin: origin }, data: { statement: query } });
  expect(mongoDenied.status()).toBe(403);
  expect(await mongoDenied.json()).toMatchObject({ error: "query_not_allowed" });
  expect((await mongoDenied.json()).rows).toBeUndefined();
  await expect(denied.getByRole("grid")).toHaveCount(0);
  console.log("PASS second browser identity: SQL metadata skip, no Redis keys and no MongoDB results");
} finally {
  await browser?.close();
  next.kill("SIGTERM");
  await Promise.race([exited, delay(4000, undefined, { ref: false })]);
}
