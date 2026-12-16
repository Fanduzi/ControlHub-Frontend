import { statSync } from "node:fs";
import { expect, test } from "@playwright/test";

import { loginViaUI } from "./harness/auth";
import { checkBackendHealth } from "./harness/backend-health";
import {
  assertClean,
  collectConsoleMessages,
  collectNetworkErrors,
} from "./harness/console-guards";

test.use({ trace: "off", screenshot: "off", video: "off" });

const VALID_CONTROL_STATUSES = new Set([
  "pass",
  "warn",
  "fail",
  "insufficient_data",
]);

const EXPECTED_VAULT_TABLES = [
  "query_credential_secrets",
  "governance_webhooks",
  "user_mfa_totp",
  "alert_integrations",
  "runbook_targets",
  "im_callback_configs",
  "ci_integrations",
] as const;

test.describe("v1.5.0 Compliance Audit Center & External KMS Security UI", () => {
  test("restricts non-admin operators from /settings/compliance and admin KMS actions without spurious API errors", async ({
    page,
  }) => {
    await checkBackendHealth();

    const consoleMessages = collectConsoleMessages(page);
    const networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);

    await loginViaUI(page, "editor");

    // Settings hub collapses admin cards for non-admin and hides Compliance link
    await page.goto("/settings");
    const adminCollapsed = page.getByTestId("settings-admin-collapsed-section");
    await expect(adminCollapsed).toBeVisible({ timeout: 15_000 });
    await adminCollapsed.locator("summary").click();
    await expect(
      page.getByTestId("settings-compliance-non-admin"),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("settings-compliance-link")).toHaveCount(0);

    // Direct navigation to /settings/compliance renders restricted state cleanly
    await page.goto("/settings/compliance");
    await expect(
      page.getByTestId("compliance-center-restricted"),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("compliance-export-submit")).toHaveCount(0);

    // /settings/security keeps KMS controls strictly restricted for non-admin
    await page.goto("/settings/security");
    await expect(page.getByTestId("kms-security-restricted")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("kms-self-test-button")).toHaveCount(0);
    await expect(page.getByTestId("kms-vault-rewrap-button")).toHaveCount(0);

    assertClean(consoleMessages, networkErrors);
  });

  test("admin inspects honest SOC2/ISO27001 posture, exports verified SHA-256 ZIP & ledger row, and runs KMS self-test + unified 7-table Vault rewrap in en and zh-CN", async ({
    page,
  }) => {
    await checkBackendHealth();

    const consoleMessages = collectConsoleMessages(page);
    const networkErrors = collectNetworkErrors(page);

    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "en",
        domain: "localhost",
        path: "/",
      },
    ]);

    await loginViaUI(page, "admin");

    // 1. Navigate from /settings to /settings/compliance via admin card
    await page.goto("/settings");
    const complianceLink = page.getByTestId("settings-compliance-link");
    await expect(complianceLink).toBeVisible({ timeout: 15_000 });
    await complianceLink.click();
    await expect(page).toHaveURL(/\/settings\/compliance$/, {
      timeout: 15_000,
    });

    await expect(page.getByTestId("compliance-center-page")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByTestId("compliance-attestation-banner"),
    ).toBeVisible();

    // Verify all 10 honest controls render with closed statuses and zero fake "100% compliant" text
    const matrix = page.getByTestId("compliance-controls-matrix");
    await expect(matrix).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("compliance-summary-total")).toHaveText("10");

    const controlCards = matrix.locator('[data-testid^="compliance-control-"]');
    const statusValues = await matrix
      .locator("[data-status]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-status")));
    expect(statusValues.length).toBe(10);
    for (const status of statusValues) {
      expect(status && VALID_CONTROL_STATUSES.has(status)).toBe(true);
    }
    expect(await controlCards.count()).toBeGreaterThanOrEqual(10);
    const matrixText = await matrix.innerText();
    expect(matrixText.toLowerCase()).not.toContain("100% compliant");

    // Switch posture window to 7d and confirm API responds 200
    const posture7dPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes("/api/proxy/admin/compliance/posture") &&
        res.url().includes("window=7d"),
    );
    await page.getByTestId("compliance-window-7d").click();
    expect((await posture7dPromise).status()).toBe(200);

    // 2. Export deterministic SHA-256 Evidence Pack ZIP -> verify download, headers, SHA-256 UI, and ledger row
    const exportRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/compliance/evidence-packs"),
    );
    const downloadPromise = page.waitForEvent("download");
    const ledgerRefreshPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().includes("/api/proxy/admin/compliance/evidence-packs"),
    );

    await page.getByTestId("compliance-export-submit").click();

    const [exportResp, download] = await Promise.all([
      exportRespPromise,
      downloadPromise,
    ]);
    expect(exportResp.status()).toBe(200);
    expect(exportResp.headers()["content-type"]).toContain("application/zip");

    const exportKey = exportResp.headers()["x-controlhub-evidence-export-key"];
    const archiveSha =
      exportResp.headers()["x-controlhub-evidence-archive-sha256"];
    const manifestSha =
      exportResp.headers()["x-controlhub-evidence-manifest-sha256"];
    expect(exportKey).toMatch(/^CEP-/);
    expect(archiveSha).toMatch(/^[0-9a-f]{64}$/);
    expect(manifestSha).toMatch(/^[0-9a-f]{64}$/);

    expect(download.suggestedFilename()).toBe(
      `controlhub-compliance-${exportKey}.zip`,
    );
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    expect(statSync(downloadedPath!).size).toBeGreaterThan(100);

    await expect(page.getByTestId("compliance-export-receipt")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByTestId("compliance-receipt-export-key"),
    ).toHaveText(exportKey);
    await expect(
      page.getByTestId("compliance-receipt-archive-sha256"),
    ).toHaveText(archiveSha);
    await expect(
      page.getByTestId("compliance-receipt-manifest-sha256"),
    ).toHaveText(manifestSha);

    expect((await ledgerRefreshPromise).status()).toBe(200);
    const ledgerRow = page.getByTestId(`compliance-ledger-row-${exportKey}`);
    await expect(ledgerRow).toBeVisible({ timeout: 15_000 });

    // 3. Open /settings/security -> verify External KMS status card & all 7 secret tables
    await page.goto("/settings/security");
    const kmsPanel = page.getByTestId("security-kms-panel");
    await expect(kmsPanel).toBeVisible({ timeout: 15_000 });
    await expect(kmsPanel.getByTestId("kms-provider-badge")).toBeVisible({
      timeout: 15_000,
    });
    await expect(kmsPanel.getByTestId("kms-primary-key-id")).toBeVisible();
    await expect(kmsPanel.getByTestId("kms-unwrap-cache-ttl")).toBeVisible();
    await expect(kmsPanel.getByTestId("kms-health-badge")).toHaveAttribute(
      "data-healthy",
      "true",
    );

    const inventoryTable = kmsPanel.getByTestId("kms-secret-inventory-table");
    await expect(inventoryTable).toBeVisible();
    for (const tableName of EXPECTED_VAULT_TABLES) {
      await expect(
        inventoryTable.getByTestId(`kms-table-row-${tableName}`),
      ).toBeVisible();
    }

    // Run KMS Self-Test (non-mutating pass)
    const selfTestRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/security/kms-test"),
    );
    await kmsPanel.getByTestId("kms-self-test-button").click();
    const selfTestResp = await selfTestRespPromise;
    expect(selfTestResp.status()).toBe(200);
    const selfTestBanner = kmsPanel.getByTestId("kms-self-test-result");
    await expect(selfTestBanner).toBeVisible({ timeout: 15_000 });
    await expect(selfTestBanner).toHaveAttribute("data-passed", "true");
    await expect(selfTestBanner).toContainText("Non-mutating verification");

    // Rewrap All 7 Secret Tables -> confirm dialog -> verify per-table summary + status refresh
    await kmsPanel.getByTestId("kms-vault-rewrap-button").click();
    const rewrapDialog = page.getByTestId("kms-vault-rewrap-dialog");
    await expect(rewrapDialog).toBeVisible();

    const rewrapRespPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().endsWith("/api/proxy/admin/security/vault/rewrap"),
    );
    const kmsRefreshPromise = page.waitForResponse(
      (res) =>
        res.request().method() === "GET" &&
        res.url().endsWith("/api/proxy/admin/security/kms-status"),
    );
    await rewrapDialog.getByTestId("kms-vault-rewrap-confirm").click();
    expect((await rewrapRespPromise).status()).toBe(200);
    expect((await kmsRefreshPromise).status()).toBe(200);

    const rewrapResult = kmsPanel.getByTestId("kms-vault-rewrap-result");
    await expect(rewrapResult).toBeVisible({ timeout: 15_000 });
    for (const tableName of EXPECTED_VAULT_TABLES) {
      await expect(
        rewrapResult.getByTestId(`kms-rewrap-table-${tableName}`),
      ).toBeVisible();
    }

    // 4. Bilingual zh-CN verification across both v1.5.0 surfaces
    await page.context().addCookies([
      {
        name: "controlhub.locale",
        value: "zh-CN",
        domain: "localhost",
        path: "/",
      },
    ]);

    await page.goto("/settings/compliance");
    await expect(
      page.getByRole("heading", { name: "合规审计中心", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    await page.goto("/settings/security");
    await expect(page.getByTestId("security-kms-panel")).toContainText(
      /外部信封 KMS 与 \d+ 张密钥表重加密/,
      { timeout: 15_000 },
    );

    assertClean(consoleMessages, networkErrors);
  });
});
