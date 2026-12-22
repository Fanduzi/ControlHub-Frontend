import { chromium, expect } from "@playwright/test";

const [origin] = process.argv.slice(2);
const base = new URL(origin);
if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || !base.port) {
  throw Error("Expected the isolated console on loopback");
}
let input = "";
for await (const chunk of process.stdin) input += chunk;
const {
  serviceId, eventId, source, deployedAt, pgDependencyId, cacheDependencyId, executionId,
  aliceEmail, alicePassword, bobEmail, bobPassword,
} = JSON.parse(input);

const browser = await chromium.launch();
const pageErrors = [];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
  const aliceCtx = await operatorContext();
  const alicePage = await signIn(aliceCtx, aliceEmail, alicePassword);

  // 1. Alice starts from the database M10 deployment-investigation panel and follows the deep link into M11.
  await alicePage.goto(`${origin}/resources/${pgDependencyId}`);
  const m10Panel = alicePage.getByRole("region", { name: "Deployment investigation" });
  await expect(m10Panel).toBeVisible();
  const deepLink = m10Panel.getByRole("link", { name: "Open investigation" }).first();
  await expect(deepLink).toHaveAttribute(
    "href",
    `/resources/${serviceId}?deployment=${encodeURIComponent(eventId)}#service-investigation`,
  );
  await deepLink.click();
  await expect(alicePage).toHaveURL(
    new RegExp(`/resources/${serviceId}\\?deployment=${escapeRegex(encodeURIComponent(eventId))}(#service-investigation)?$`),
    { timeout: 30_000 },
  );

  // 2. Service detail shows multi-dependency Git service catalog links and dual-signal service investigation charts.
  const catalogSection = alicePage.locator("section, div").filter({ has: alicePage.getByRole("heading", { name: "Git service catalog" }) }).first();
  await expect(catalogSection).toBeVisible();
  await expect(catalogSection.locator(`a[href="/resources/${pgDependencyId}"]`).first()).toBeVisible();
  await expect(catalogSection.locator(`a[href="/resources/${cacheDependencyId}"]`).first()).toBeVisible();

  const panel = alicePage.getByRole("region", { name: "Service investigation" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: "Deployment source" })).toHaveAttribute("href", source);
  await expect(panel.locator(`a[href="/resources/${pgDependencyId}"]`).first()).toBeVisible();
  await expect(panel.locator(`a[href="/resources/${cacheDependencyId}"]`).first()).toBeVisible();

  const latencyChart = panel.getByRole("img", { name: /Request latency around the deployment/ });
  const errorRateChart = panel.getByRole("img", { name: /Request error rate around the deployment/ });
  await expect(latencyChart).toBeVisible();
  await expect(errorRateChart).toBeVisible();
  const latencyPoints = await latencyChart.locator("circle title").allTextContents();
  const errorRatePoints = await errorRateChart.locator("circle title").allTextContents();
  expect(latencyPoints.length).toBeGreaterThan(1);
  expect(errorRatePoints.length).toBeGreaterThan(1);

  // 3. Alice saves a shared investigation citing her PostgreSQL lock-wait execution.
  const sharedConclusion = `Shared handoff for ${eventId}: latency and error rate observed across both dependencies`;
  await panel.getByLabel("Conclusion").fill(sharedConclusion);
  await panel.getByLabel("Visibility").selectOption("shared");
  await panel.getByLabel("Linked execution").fill(executionId);

  const savePath = `/api/proxy/resources/${serviceId}/investigations`;
  const [sharedSaveResp] = await Promise.all([
    alicePage.waitForResponse((r) => new URL(r.url()).pathname === savePath && r.request().method() === "POST"),
    panel.getByRole("button", { name: "Save investigation" }).click(),
  ]);
  expect(sharedSaveResp.status()).toBe(200);
  const sharedRun = await sharedSaveResp.json();
  expect(sharedRun.visibility).toBe("shared");
  expect(sharedRun.ownedByCaller).toBe(true);
  expect(sharedRun.execution?.executionId).toBe(executionId);
  expect(sharedRun.execution?.summary?.targetId).toBe(pgDependencyId);
  expect(sharedRun.evidence?.latency?.state).toBe("available");
  expect(sharedRun.evidence?.errorRate?.state).toBe("available");
  const sharedRunUrl = `${origin}/investigations/${sharedRun.id}`;
  await expect(alicePage).toHaveURL(sharedRunUrl);

  const aliceMain = alicePage.locator("main");
  await expect(aliceMain.getByText(sharedConclusion, { exact: true })).toBeVisible();
  await expect(aliceMain.getByText(`#${executionId}`, { exact: true })).toBeVisible();
  await expect(aliceMain.getByText(/blocking session/)).toBeVisible();
  await expect(aliceMain.getByRole("img", { name: /Request latency around the deployment/ })).toBeVisible();
  await expect(aliceMain.getByRole("img", { name: /Request error rate around the deployment/ })).toBeVisible();

  // 4. Alice also saves a personal investigation on the same deployment (default visibility = personal).
  await alicePage.goto(`${origin}/resources/${serviceId}?deployment=${encodeURIComponent(eventId)}#service-investigation`);
  const personalPanel = alicePage.getByRole("region", { name: "Service investigation" });
  const personalConclusion = `Private notes for ${eventId}: do not share`;
  await personalPanel.getByLabel("Conclusion").fill(personalConclusion);
  const [personalSaveResp] = await Promise.all([
    alicePage.waitForResponse((r) => new URL(r.url()).pathname === savePath && r.request().method() === "POST"),
    personalPanel.getByRole("button", { name: "Save investigation" }).click(),
  ]);
  expect(personalSaveResp.status()).toBe(200);
  const personalRun = await personalSaveResp.json();
  expect(personalRun.visibility).toBe("personal");
  const personalRunUrl = `${origin}/investigations/${personalRun.id}`;
  await expect(alicePage).toHaveURL(personalRunUrl);

  // 5. Bob opens the top-level sidebar Investigations entry, filters Shared, and inspects Alice's shared run.
  const bobCtx = await operatorContext();
  const bobPage = await signIn(bobCtx, bobEmail, bobPassword);
  await bobPage.locator('aside button[data-workspace-tab="sre"]').click();
  await bobPage.getByRole("link", { name: "Investigations", exact: true }).first().click();
  await expect(bobPage).toHaveURL(/\/investigations$/);
  await expect(bobPage.getByText(personalConclusion)).toHaveCount(0);

  await bobPage.getByRole("link", { name: "Personal", exact: true }).click();
  await expect(bobPage).toHaveURL(/\/investigations\?scope=personal$/);
  await expect(bobPage.getByRole("link", { name: "Personal", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(bobPage.getByText(sharedConclusion)).toHaveCount(0);
  await expect(bobPage.getByText(personalConclusion)).toHaveCount(0);

  await bobPage.getByRole("link", { name: "Shared", exact: true }).click();
  await expect(bobPage).toHaveURL(/\/investigations\?scope=shared$/);
  await expect(bobPage.getByRole("link", { name: "Shared", exact: true })).toHaveAttribute("aria-current", "page");

  const sharedRow = bobPage.getByRole("link", { name: new RegExp(escapeRegex(eventId)) }).first();
  await expect(sharedRow).toBeVisible();
  await sharedRow.click();
  await expect(bobPage).toHaveURL(sharedRunUrl);

  const bobMain = bobPage.locator("main");
  await expect(bobMain.getByText(sharedConclusion, { exact: true })).toBeVisible();
  await expect(bobMain.getByText("Shared", { exact: true })).toBeVisible();
  await expect(bobMain.getByText(/^By /)).toBeVisible();
  await expect(bobMain.getByText("Execution ID and lock details are visible only to the author.")).toBeVisible();
  await expect(bobMain.locator(`a[href="/resources/${pgDependencyId}"]`).first()).toBeVisible();
  await expect(bobMain.locator(`a[href="/resources/${cacheDependencyId}"]`).first()).toBeVisible();
  await expect(bobMain.getByRole("img", { name: /Request latency around the deployment/ })).toBeVisible();
  await expect(bobMain.getByRole("img", { name: /Request error rate around the deployment/ })).toBeVisible();
  // Owner-only private execution ID and lock details must never leak to Bob, while safe summary renders inside the execution card.
  const bobExecCard = bobMain.locator("div.rounded-md").filter({ has: bobPage.getByRole("heading", { name: "Linked execution" }) });
  await expect(bobExecCard).toHaveCount(1);
  await expect(bobExecCard.locator(`a[href="/resources/${pgDependencyId}"]`)).toBeVisible();
  await expect(bobExecCard.getByText(/postgresql · timeout · 0 row\(s\)/)).toBeVisible();
  await expect(bobExecCard.getByText(`#${executionId}`, { exact: true })).toHaveCount(0);
  await expect(bobExecCard.getByText(/blocking session/)).toHaveCount(0);

  const bobSharedApi = await bobPage.evaluate(async (id) => {
    const res = await fetch(`/api/proxy/investigations/${id}`);
    return { status: res.status, body: await res.json() };
  }, sharedRun.id);
  expect(bobSharedApi.status).toBe(200);
  expect(bobSharedApi.body.ownedByCaller).toBe(false);
  expect(bobSharedApi.body.execution?.ownerOnlyRedacted).toBe(true);
  expect(bobSharedApi.body.execution?.executionId).toBeUndefined();
  expect(bobSharedApi.body.execution?.lockEvidence).toBeUndefined();
  expect(bobSharedApi.body.execution?.summary?.targetId).toBe(pgDependencyId);

  // 6. Bob re-runs Alice's shared investigation; his child run cites #sharedRun.id without inheriting Alice's execution.
  await bobPage.getByRole("button", { name: /Re-run with current evidence/ }).click();
  await expect.poll(async () => bobPage.url(), { timeout: 30_000 }).not.toBe(sharedRunUrl);
  await expect(bobPage).toHaveURL(/\/investigations\/\d+$/);
  const bobRerunUrl = bobPage.url();
  const bobRerunId = Number(bobRerunUrl.split("/").pop());
  await expect(bobPage.getByRole("link", { name: `#${sharedRun.id}` })).toBeVisible();
  await expect(bobPage.locator("main").getByRole("heading", { name: "Linked execution" })).toHaveCount(0);
  await expect(bobPage.locator("main").getByText(/blocking session/)).toHaveCount(0);

  // 7. Bob still receives 404 on Alice's personal run on both shared and legacy /me routes.
  await bobPage.goto(personalRunUrl);
  const sharedRouteStatus = await bobPage.evaluate(async (id) => (await fetch(`/api/proxy/investigations/${id}`)).status, personalRun.id);
  const legacyRouteStatus = await bobPage.evaluate(async (id) => (await fetch(`/api/proxy/me/investigations/${id}`)).status, personalRun.id);
  if (sharedRouteStatus !== 404 || legacyRouteStatus !== 404) {
    throw Error(`foreign personal investigation returned shared=${sharedRouteStatus}, legacy=${legacyRouteStatus}`);
  }
  await expect(bobPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(bobPage.getByText(personalConclusion)).toHaveCount(0);

  if (pageErrors.length > 0) throw Error(`page errors: ${pageErrors.join("; ")}`);
  console.log(JSON.stringify({
    ok: true,
    eventId,
    deployedAt,
    sharedRunId: sharedRun.id,
    personalRunId: personalRun.id,
    bobRerunId,
    latencySamples: latencyPoints.length,
    errorRateSamples: errorRatePoints.length,
    foreignPersonalStatuses: { shared: sharedRouteStatus, legacy: legacyRouteStatus },
  }, null, 2));
} finally {
  await browser.close();
}
