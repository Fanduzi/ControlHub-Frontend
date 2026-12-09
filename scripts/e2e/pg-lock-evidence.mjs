import { chromium, expect } from "@playwright/test";

const [backend] = process.argv.slice(2);
const upstream = new URL(backend);
if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" || !upstream.port) {
  throw Error("Expected an isolated PostgreSQL evidence fixture on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { database, humanStatement, evidence: [blocked, unobserved, human] } = JSON.parse(input);
const origin = upstream.origin;
let browser;
try {
  expect((await fetch(`${origin}/login`)).status).toBe(200);
  browser = await chromium.launch();
  const owner = await login("pghttp-admin@example.com");
  const other = await login("pg-lock-other@example.invalid");
  const reviewPath = (item) => `/query?targetId=${item.targetId}&aiExecutionId=${item.executionId}`;
  const endpoint = (item) => `${origin}/api/proxy/me/query-executions/${item.executionId}/lock-evidence`;
  const pointReads = [];
  owner.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/lock-evidence")) pointReads.push(request.url());
  });
  for (const item of [blocked, unobserved]) {
    await owner.goto(`${origin}${reviewPath(item)}`);
    const dialog = owner.getByRole("dialog", { name: "My AI queries" });
    await expect(dialog.getByRole("row").last().getByRole("cell").first()).toHaveText(item.executionId);
    await verifyEvidence(dialog, item);
    const readback = await owner.request.get(endpoint(item));
    expect(readback.status()).toBe(200);
    expect(await readback.json()).toEqual(item);
  }
  await owner.goto(`${origin}/query?targetId=${human.targetId}&database=${encodeURIComponent(database)}`);
  await owner.getByRole("tab", { name: "Query history", exact: true }).click();
  await owner.getByRole("button", { name: humanStatement, exact: true }).click();
  const detail = owner.getByRole("dialog", { name: "Execution details" });
  await expect(detail.getByText(human.executionId, { exact: true })).toBeVisible();
  await verifyEvidence(detail, human);
  expect(pointReads).toHaveLength(0);
  await other.goto(`${origin}${reviewPath(blocked)}`);
  const otherHistory = other.getByRole("dialog", { name: "My AI queries" });
  await expect(otherHistory.getByText("No matching execution in your AI queries.")).toBeVisible();
  expect((await other.request.get(endpoint(blocked))).status()).toBe(404);
  console.log(`PASS Chromium: precise lock and insufficient-evidence timestamps, own history details, execution ${blocked.executionId} hidden from another user`);
} finally {
  await browser?.close();
}

async function login(email) {
  const context = await browser.newContext({ locale: "en-US" });
  await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
  const page = await context.newPage();
  await page.goto(`${origin}/login`);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("secret123");
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/overview/, { timeout: 30_000 });
  return page;
}

async function verifyEvidence(dialog, evidence) {
  const panel = dialog.getByRole("region", { name: "PostgreSQL lock wait" });
  const observed = evidence.status === "lock_wait_observed";
  await expect(panel.getByText(observed ? "Lock wait observed" : "No lock-wait evidence was captured.", { exact: true })).toBeVisible();
  await expect(panel.locator("time")).toHaveAttribute("datetime", observed ? evidence.wait.observedAt : evidence.recordedAt);
  if (observed) await expect(panel.getByText("1 blocking session observed", { exact: true })).toBeVisible();
}
