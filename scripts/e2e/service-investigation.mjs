import { chromium, expect } from "@playwright/test";

const [origin] = process.argv.slice(2);
const base = new URL(origin);
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !base.port) {
  throw Error("Expected the isolated console on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { serviceId, eventId, source, dependencyId, email, password, otherEmail, otherPassword } = JSON.parse(input);

const browser = await chromium.launch();
const pageErrors = [];

async function signIn(context, address, secret) {
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${origin}/login`);
  await page.locator("#email").fill(address);
  await page.locator("#password").fill(secret);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/overview/, { timeout: 30_000 });
  return page;
}

async function operatorContext() {
  const context = await browser.newContext({ locale: "en-US" });
  await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
  return context;
}

try {
  const context = await operatorContext();
  const page = await signIn(context, email, password);

  // The investigation opens from the service's own deployment receipt.
  await page.goto(`${origin}/resources/${serviceId}`);
  const panel = page.getByRole("region", { name: "Service investigation" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/Staging/)).toBeVisible();
  await panel.getByRole("link", { name: new RegExp(eventId) }).click();
  await expect(panel.getByRole("link", { name: "Deployment source" })).toHaveAttribute("href", source);
  await expect(panel.getByRole("link", { name: "m11-browser-database" })).toHaveAttribute("href", `/resources/${dependencyId}`);
  const chart = panel.getByRole("img");
  await expect(chart).toBeVisible();
  await expect(chart).toHaveAttribute("aria-label", /Request latency around the deployment/);
  await expect(panel.getByText(/Peak p95 [0-9.]+s over \d+ samples/)).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Request latency" })).toBeVisible();

  // Saving stores the evidence the operator just read.
  const conclusion = `Latency samples span ${eventId}; causality unconfirmed`;
  await panel.getByLabel("Conclusion").fill(conclusion);
  await panel.getByRole("button", { name: "Save investigation" }).click();
  await expect(page).toHaveURL(/\/investigations\/\d+$/, { timeout: 30_000 });
  const runUrl = page.url();
  await expect(page.getByText(conclusion).first()).toBeVisible();
  const captured = await page.getByText(/^Captured /).first().innerText();
  await expect(page.locator('svg[role="img"]')).toBeVisible();

  // Reopening shows the same capture, not a fresh one.
  await page.getByRole("link", { name: "All investigations" }).click();
  const row = page.getByRole("link", { name: new RegExp(eventId) }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(runUrl);
  await expect(page.getByText(conclusion).first()).toBeVisible();
  await expect(page.getByText(captured, { exact: true }).first()).toBeVisible();

  // A re-run appends a new capture and leaves the earlier one untouched.
  const runId = Number(new URL(runUrl).pathname.split("/").pop());
  await page.getByRole("button", { name: /Re-run with current evidence/ }).click();
  await expect.poll(async () => page.url(), { timeout: 30_000 }).not.toBe(runUrl);
  await expect(page).toHaveURL(/\/investigations\/\d+$/);
  const rerunUrl = page.url();
  if (rerunUrl === runUrl) throw Error("the re-run reused the earlier investigation");
  await expect(page.getByRole("link", { name: `#${runId}` })).toBeVisible();
  await page.goto(runUrl);
  await expect(page.getByText(captured, { exact: true }).first()).toBeVisible();

  // Another operator cannot reopen somebody else's run.
  const other = await operatorContext();
  const otherPage = await signIn(other, otherEmail, otherPassword);
  await otherPage.goto(runUrl);
  // The console renders its not-found boundary for a foreign run; the page status
  // itself is 200 app-wide (see the resource route), so the API status is the proof.
  const apiStatus = await otherPage.evaluate(async (target) => (await fetch(target)).status, `/api/proxy/me/investigations/${runId}`);
  if (apiStatus !== 404) throw Error(`foreign investigation API returned ${apiStatus}`);
  await expect(otherPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(otherPage.getByText(conclusion)).toHaveCount(0);

  if (pageErrors.length > 0) throw Error(`page errors: ${pageErrors.join("; ")}`);
  console.log(JSON.stringify({ ok: true, runUrl, rerunUrl, captured, source, foreignApiStatus: apiStatus }, null, 2));
} finally {
  await browser.close();
}
