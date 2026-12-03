import { chromium, expect } from "@playwright/test";

const [origin] = process.argv.slice(2);
const base = new URL(origin);
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !base.port) {
  throw Error("Expected the isolated console on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const {
  serviceId, eventId, source, deployedAt, dependencyId, executionId, waitObservedAt, waitSessions,
  email, password, otherEmail, otherPassword,
} = JSON.parse(input);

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
  await panel.getByText(eventId, { exact: true }).click();
  await expect(panel.getByRole("link", { name: "Deployment source" })).toHaveAttribute("href", source);
  const dependency = panel.locator(`a[href="/resources/${dependencyId}"]`).first();
  await expect(dependency).toBeVisible();
  const chart = panel.getByRole("img");
  await expect(chart).toBeVisible();
  await expect(panel.locator(`time[datetime="${deployedAt}"]`).first()).toBeVisible();
  await expect(chart).toHaveAttribute("aria-label", /Request latency around the deployment/);
  const marker = chart.locator("line[stroke-dasharray]");
  await expect(marker).toHaveCount(1);
  const markerX = Number(await marker.getAttribute("x1"));
  const axis = chart.locator("line:not([stroke-dasharray])");
  const axisStart = Number(await axis.getAttribute("x1"));
  const axisEnd = Number(await axis.getAttribute("x2"));
  await expect(panel.getByText(/Peak p95 [0-9.]+s over \d+ samples/)).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Request latency" })).toBeVisible();

  // Saving stores the evidence the operator just read.
  const conclusion = `Latency samples span ${eventId}; causality unconfirmed`;
  await panel.getByLabel("Conclusion").fill(conclusion);
  await panel.getByLabel("Linked execution").fill(executionId);
  const plotted = await chart.locator("circle title").allTextContents();
  expect(plotted.length).toBeGreaterThan(1);
  const sampledAt = await panel.locator("figure time").filter({ hasText: /captured/i }).getAttribute("datetime");
  expect(Date.parse(sampledAt)).toBeGreaterThan(0);
  const savePath = `/api/proxy/resources/${serviceId}/investigations`;
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === savePath && r.request().method() === "POST"),
    panel.getByRole("button", { name: "Save investigation" }).click(),
  ]);
  expect(response.status()).toBe(200);
  const latency = response.request().postDataJSON().evidence.latency;
  expect(latency.sampledAt).toBe(sampledAt);
  expect(latency.points.map(point => `${point.at} · ${point.seconds} s`)).toEqual(plotted);
  const stored = await response.json();
  expect(stored.evidence.latency).toEqual(latency);
  expect(stored.evidence.selected.eventId).toBe(eventId);
  expect(stored.evidence.selected.deployedAt).toBe(deployedAt);
  const start = Date.parse(latency.start);
  const end = Date.parse(latency.end);
  const deployment = Date.parse(deployedAt);
  expect(markerX).toBeCloseTo(axisStart + (deployment - start) / (end - start) * (axisEnd - axisStart));
  expect(latency.points.some(point => Date.parse(point.at) < deployment)).toBe(true);
  expect(latency.points.some(point => Date.parse(point.at) > deployment + 60_000)).toBe(true);
  expect(stored.execution.executionId).toBe(executionId);
  expect(stored.execution.lockEvidence.wait).toEqual({ observedAt: waitObservedAt, blockingSessions: waitSessions });
  expect(stored.evidence.captureToken).toBeUndefined();
  const runUrl = `${origin}/investigations/${stored.id}`;
  await expect(page).toHaveURL(runUrl);
  const saved = page.locator("main");
  async function expectOriginalCapture() {
    await expect(saved.getByText(conclusion, { exact: true })).toBeVisible();
    await expect(saved.locator("time").filter({ hasText: /^Captured / })).toHaveAttribute("datetime", stored.capturedAt);
    await expect(saved.locator("figure time").filter({ hasText: /captured/i })).toHaveAttribute("datetime", sampledAt);
    await expect(saved.locator("figure circle title")).toHaveText(plotted);
    await expect(saved.getByText(`#${executionId}`, { exact: true })).toBeVisible();
    await expect(saved.locator("time").filter({ hasText: `${waitSessions} blocking session` })).toHaveAttribute("datetime", waitObservedAt);
    await expect(saved.getByRole("link", { name: "Open the database evidence" })).toHaveAttribute("href", `/resources/${dependencyId}`);
  }
  await expectOriginalCapture();

  // Reopening shows the same capture, not a fresh one.
  await page.getByRole("link", { name: "All investigations" }).click();
  const row = page.getByRole("link", { name: new RegExp(eventId) }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(runUrl);
  await expectOriginalCapture();

  // A re-run appends a new capture and leaves the earlier one untouched.
  const runId = stored.id;
  await page.getByRole("button", { name: /Re-run with current evidence/ }).click();
  await expect.poll(async () => page.url(), { timeout: 30_000 }).not.toBe(runUrl);
  await expect(page).toHaveURL(/\/investigations\/\d+$/);
  const rerunUrl = page.url();
  if (rerunUrl === runUrl) throw Error("the re-run reused the earlier investigation");
  await expect(page.getByRole("link", { name: `#${runId}` })).toBeVisible();
  await page.goto(runUrl);
  await expectOriginalCapture();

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
  console.log(JSON.stringify({ ok: true, eventId, source, deployedAt, runId, rerunUrl, capturedAt: stored.capturedAt, sampledAt, verifiedSamples: plotted.length, executionId, waitObservedAt, waitSessions, foreignApiStatus: apiStatus }, null, 2));
} finally {
  await browser.close();
}
