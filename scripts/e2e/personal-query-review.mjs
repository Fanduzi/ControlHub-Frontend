import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { chromium, expect } from "@playwright/test";

const [backend] = process.argv.slice(2);
const upstream = new URL(backend);
if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" || !upstream.port) {
  throw Error("Expected a disposable AI review fixture on loopback");
}
let fixture = "";
for await (const chunk of process.stdin) fixture += chunk;
const { answer, region } = JSON.parse(fixture);
if (answer.engine !== "mysql" || !/^\/query\?targetId=\d+&aiExecutionId=\d+$/.test(answer.reviewPath) || !/^[a-zA-Z0-9_]+$/.test(region)) {
  throw Error("Invalid synthetic review handoff");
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
  async function login(name) {
    const context = await browser.newContext({ locale: "en-US" });
    await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
    const page = await context.newPage();
    await page.goto(`${origin}/login`);
    await page.locator("#email").fill(`m6-${name}@example.invalid`);
    await page.locator("#password").fill("secret123");
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(/\/overview/);
    return page;
  }
  const alice = await login("alice");
  const bob = await login("bob");
  const executePath = `/api/proxy/query-targets/${answer.targetId}/execute`;
  const reviewPath = "/api/proxy/me/ai-query-executions";
  const executions = [];
  const errors = [];
  alice.on("pageerror", (error) => errors.push(error.message));
  bob.on("pageerror", (error) => errors.push(error.message));
  alice.on("request", (req) => { if (req.method() === "POST" && new URL(req.url()).pathname === executePath) executions.push(req.postDataJSON()); });
  await alice.goto(`${origin}${answer.reviewPath}`);
  const review = alice.getByRole("dialog", { name: "My AI queries" });
  await expect(review.getByRole("row").filter({ hasText: "M6 Dispatch Ledger" })).toContainText(String(answer.executionId));
  const record = review.getByRole("row").filter({ hasText: "M6 Dispatch Ledger" });
  await expect(record).toContainText("mysql");
  await expect(record).toContainText("Success");
  await expect(record.getByRole("cell", { name: "2", exact: true })).toBeVisible();
  expect(await (await alice.request.get(`${origin}${reviewPath}?executionId=${answer.executionId}`)).json()).toMatchObject({ items: [{ executionId: String(answer.executionId), rowCount: 2, engine: "mysql" }] });
  const importButton = review.getByRole("button", { name: "Import SQL handoff", exact: true });
  await expect(importButton).toBeEnabled();
  const [chooser] = await Promise.all([alice.waitForEvent("filechooser"), importButton.click()]);
  await chooser.setFiles({ name: answer.sqlHandoff.filename, mimeType: "text/plain", buffer: Buffer.from(answer.sqlHandoff.statement) });
  await expect(review).toBeHidden();
  const editor = alice.locator(".cm-content[contenteditable=true]");
  const editorText = () => editor.evaluate((node) => Array.from(node.querySelectorAll(".cm-line")).map((line) => line.textContent).join("\n"));
  await expect.poll(editorText).toBe(answer.sqlHandoff.statement);
  expect(executions).toHaveLength(0);
  const updated = answer.sqlHandoff.statement.replace("\nORDER BY ", ` AND ${region} = 'east'\nORDER BY `);
  await editor.fill(updated);
  await expect.poll(editorText).toBe(updated);
  const response = alice.waitForResponse((reply) => reply.request().method() === "POST" && new URL(reply.url()).pathname === executePath);
  await alice.getByRole("button", { name: "Run", exact: true }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  expect(await result.json()).toMatchObject({ rows: [[601]], rowCount: 1 });
  await expect(alice.getByRole("grid").getByText("601", { exact: true })).toBeVisible();
  expect(executions).toHaveLength(1);
  expect(executions[0].statement).toBe(updated);

  await bob.goto(`${origin}/query`);
  await bob.getByRole("button", { name: "My AI queries", exact: true }).click();
  const foreignReview = bob.getByRole("dialog", { name: "My AI queries" });
  await foreignReview.getByLabel("Execution ID").fill(String(answer.executionId));
  const lookup = bob.waitForResponse((reply) => new URL(reply.url()).pathname === reviewPath && new URL(reply.url()).searchParams.get("executionId") === String(answer.executionId));
  await foreignReview.getByRole("button", { name: "Find execution", exact: true }).click();
  const denied = await lookup;
  expect(denied.status()).toBe(200);
  expect(await denied.json()).toEqual({ items: [] });
  await expect(foreignReview.getByText("No matching execution in your AI queries.")).toBeVisible();
  expect(errors).toEqual([]);
  console.log("PASS Chromium: owner review after revocation, exact SQL import, explicit edited rerun, and non-owner denial");
} finally {
  await browser?.close();
  if (next.exitCode === null) next.kill("SIGTERM");
  await exited;
}
