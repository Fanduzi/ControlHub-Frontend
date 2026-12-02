import { chromium, expect } from "@playwright/test";

const [origin] = process.argv.slice(2);
const base = new URL(origin);
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !base.port) {
  throw Error("Expected the isolated deployment console on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { database, targetId, statement, investigation } = JSON.parse(input);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "en-US" });
  await context.addCookies([{ name: "controlhub.locale", value: "en", url: origin }]);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${origin}/login`);
  await page.locator("#email").fill("m10-investigator@example.invalid");
  await page.locator("#password").fill("secret123");
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/overview/, { timeout: 30_000 });
  await page.goto(`${origin}/query?targetId=${targetId}&database=${encodeURIComponent(database)}`);
  await page.getByRole("tab", { name: "Query history", exact: true }).click();
  await page.getByRole("button", { name: statement, exact: true }).click();
  const details = page.getByRole("dialog", { name: "Execution details" });
  const wait = details.getByRole("region", { name: "PostgreSQL lock wait" });
  await expect(wait.getByText("Lock wait observed", { exact: true })).toBeVisible();
  await expect(wait.locator("time")).toHaveAttribute("datetime", investigation.symptomAt);
  await wait.getByRole("link", { name: "Open database details" }).click();
  await expect(page).toHaveURL(new RegExp(`/resources/${targetId}\\?symptomAt=`));
  expect(new URL(page.url()).searchParams.get("symptomAt")).toBe(investigation.symptomAt);

  const deployments = page.getByRole("region", { name: "Deployment investigation" });
  await expect(deployments.getByText("Potentially affected services. Causality is unconfirmed.")).toBeVisible();
  await expect(deployments.getByText(/Staging.*current inventory covers recorded dependencies up to two hops/i)).toBeVisible();
  await expect(deployments.locator("time").nth(1)).toHaveAttribute("datetime", investigation.symptomAt);
  await expect(deployments.getByText("Declared team ControlHub maintainers")).toBeVisible();
  await expect(deployments.getByText(/Inventory owner Platform Team/)).toHaveCount(2);
  await expect(deployments.getByText("Stale dependency evidence", { exact: true })).toBeVisible();
  const sources = deployments.getByRole("link", { name: "Deployment source", exact: true });
  await expect(sources).toHaveCount(2);
  for (const [i, service] of investigation.services.entries()) {
    await expect(deployments.getByRole("link", { name: service.name, exact: true })).toHaveAttribute("href", `/resources/${service.serviceId}`);
    await expect(sources.nth(i)).toHaveAttribute("href", service.deployments[0].sourceUrl);
  }
  await expect(deployments.getByText("Unrelated downstream service")).toHaveCount(0);
  await expect(deployments.getByText("Other environment service")).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  console.log(`PASS Chromium from observed PostgreSQL lock to two same-environment deployments at ${investigation.symptomAt}; stale evidence, limited coverage and unconfirmed causality visible`);
} finally {
  await browser.close();
}
