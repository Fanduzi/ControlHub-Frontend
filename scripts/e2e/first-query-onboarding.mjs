import { chromium, expect } from "@playwright/test";

const [backend, mysql, pg, environment, pgDatabase] = process.argv.slice(2);
const upstream = new URL(backend);
if (upstream.hostname !== "127.0.0.1" || ![mysql, pg, environment].every((part) => /^\d+$/.test(part)) || pgDatabase !== "discdb") {
  throw Error("Expected the isolated onboarding fixture");
}
const origin = upstream.origin;
let browser;
try {
  expect((await fetch(`${origin}/login`)).status).toBe(200);
  browser = await chromium.launch();
  async function login(role) {
    const context = await browser.newContext({ locale: "en-US" });
    await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
    const page = await context.newPage();
    const loginDiag = [];
    page.on("pageerror", (err) => loginDiag.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") loginDiag.push(`console.error: ${msg.text()}`);
    });
    page.on("requestfailed", (req) => loginDiag.push(`requestfailed: ${req.method()} ${req.url()} (${req.failure()?.errorText ?? "unknown"})`));
    page.on("response", (res) => {
      if (res.status() >= 400) loginDiag.push(`http ${res.status()}: ${res.request().method()} ${res.url()}`);
    });
    let navResponse;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      loginDiag.length = 0;
      navResponse = await page.goto(`${origin}/login`);
      // On Linux CI runners, newly started Testcontainers Docker veth
      // interfaces finish IPv6 DAD ~1s after container start, causing Chromium's
      // NetworkChangeNotifierLinux to abort in-flight loopback module fetches
      // with net::ERR_NETWORK_CHANGED. Retry once strictly for that host-level
      // network-change abort; all application errors fail immediately.
      if (attempt === 1 && loginDiag.some((entry) => entry.includes("net::ERR_NETWORK_CHANGED"))) {
        continue;
      }
      break;
    }
    try {
      await page.locator("#email").fill(`m4-onboarding-${role}@example.com`);
    } catch (err) {
      const rootHtml = await page.evaluate(() => document.getElementById("root")?.innerHTML?.slice(0, 600) ?? "<no #root>").catch(() => "<eval failed>");
      const docTitle = await page.title().catch(() => "<title failed>");
      console.error(`[first-query-onboarding] login(${role}) failed: navStatus=${navResponse?.status()} url=${page.url()} title=${JSON.stringify(docTitle)} rootHtml=${JSON.stringify(rootHtml)} diag=${JSON.stringify(loginDiag)}`);
      throw err;
    }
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
}
