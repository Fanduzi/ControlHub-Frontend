import { chromium, expect } from "@playwright/test";

const [origin] = process.argv.slice(2);
const base = new URL(origin);
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !base.port) {
  throw Error("Expected the isolated deployment console on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const {
  database, targetId, statement, catalogServiceId, catalogRevision, investigation,
  backendServiceId, backendEventId, backendSource, executionId, waitObservedAt, waitSessions,
} = JSON.parse(input);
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
  await page.goto(`${origin}/resources/${catalogServiceId}`);
  const catalog = page.locator("section").filter({ has: page.getByRole("heading", { name: "Git service catalog", exact: true }) });
  await expect(catalog.getByRole("link", { name: catalogRevision, exact: true })).toHaveAttribute(
    "href", `https://github.com/Fanduzi/ControlHub-Backend/commit/${catalogRevision}`,
  );
  await expect(catalog.getByText("ControlHub maintainers", { exact: true })).toBeVisible();
  const dependency = catalog.locator('a[href^="/resources/"]');
  await expect(dependency).toHaveAttribute("href", `/resources/${targetId}`);
  const targetName = await dependency.innerText();
  await dependency.click();
  await expect(page).toHaveURL(`${origin}/resources/${targetId}`);
  await page.locator('aside button[data-workspace-tab="database"]').click();
  await page.getByRole("link", { name: "Query Workbench", exact: true }).click();
  await page.getByRole("button", { name: "Open connections", exact: true }).click();
  const navigator = page.getByRole("dialog", { name: "Connections", exact: true });
  const target = navigator.getByRole("button", { name: targetName, exact: true });
  await expect(target).toBeVisible();
  if (await target.getAttribute("aria-current") === "true") await page.keyboard.press("Escape");
  else await target.click();
  await expect(navigator).toBeHidden();
  await expect.poll(() => new URL(page.url()).searchParams.get("targetId")).toBe(String(targetId));
  const connection = page.getByTestId("pg-connection-select");
  await connection.selectOption(database);
  await expect(connection).toHaveValue(database);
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
  await expect(deployments.getByText("Stale dependency evidence", { exact: true })).toBeVisible();
  const coverage = deployments.getByText("Topology coverage is incomplete. Only part of the recorded graph is shown.", { exact: true });
  if (investigation.topologyTruncated) await expect(coverage).toBeVisible();
  else await expect(coverage).toHaveCount(0);

  const sources = deployments.getByRole("link", { name: "Deployment source", exact: true });
  await expect(sources).toHaveCount(2);
  const deployedServices = investigation.services.filter((service) => service.deployments.length > 0);
  expect(deployedServices).toHaveLength(2);
  for (const service of deployedServices) {
    const link = page.getByRole("link", { name: service.name, exact: true });
    const row = deployments.getByRole("listitem").filter({ has: link });
    await expect(row.getByRole("link", { name: service.name, exact: true })).toHaveAttribute("href", `/resources/${service.serviceId}`);
    await expect(row.getByText(/Inventory owner Platform Team/)).toBeVisible();
    await expect(row.getByRole("link", { name: "Deployment source", exact: true })).toHaveAttribute("href", service.deployments[0].sourceUrl);
  }
  await expect(deployments.getByText("Unrelated downstream service")).toHaveCount(0);
  await expect(deployments.getByText("Other environment service")).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  // Read the coverage copy before the save flow navigates away from this page.
  const coverageText = investigation.topologyTruncated ? await coverage.innerText() : "";
  // Save the same service investigation with the sampled PostgreSQL lock evidence.
  await page.goto(`${origin}/resources/${backendServiceId}`);
  const review = page.getByRole("region", { name: "Service investigation" });
  await expect(review).toBeVisible();
  await review.getByRole("link", { name: new RegExp(backendEventId) }).click();
  await expect(review.getByRole("link", { name: "Deployment source" })).toHaveAttribute("href", backendSource);
  await review.getByLabel("Conclusion").fill(`PostgreSQL wait at ${waitObservedAt}; causality unconfirmed`);
  await review.getByLabel("Linked execution").fill(executionId);
  await review.getByRole("button", { name: "Save investigation" }).click();
  await expect(page).toHaveURL(/\/investigations\/\d+$/, { timeout: 30_000 });
  const savedUrl = page.url();
  const saved = page.locator("main");
  await expect(saved.getByText(/PostgreSQL reported a lock wait at/)).toBeVisible();
  await expect(saved.getByText(new RegExp(`${waitSessions} blocking session`))).toBeVisible();
  await expect(saved.getByRole("link", { name: "Open the database evidence" })).toHaveAttribute("href", `/resources/${targetId}`);
  await page.reload();
  await expect(saved.getByText(/PostgreSQL reported a lock wait at/)).toBeVisible();
  await expect(saved.getByRole("link", { name: "Open the database evidence" })).toHaveAttribute("href", `/resources/${targetId}`);
  if (investigation.topologyTruncated) {
    console.log(`PASS Chromium at lock ${investigation.symptomAt}: ${coverageText} Both original deployments are visible; saved ${savedUrl} with execution ${executionId} reporting ${waitSessions} blocking session(s) at ${waitObservedAt}`);
  } else {
    console.log(`PASS Chromium from Git catalog ${catalogRevision} through service ${catalogServiceId} and PostgreSQL target ${targetId} to the observed lock at ${investigation.symptomAt} and two same-environment deployments; saved ${savedUrl} with execution ${executionId} reporting ${waitSessions} blocking session(s) at ${waitObservedAt}`);
  }
} finally {
  await browser.close();
}
