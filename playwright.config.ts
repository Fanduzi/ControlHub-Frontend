import { defineConfig } from "@playwright/test";

const consoleUrl = process.env.E2E_BACKEND_URL ?? "http://localhost:3100";

function parsePlaywrightShard(
  raw: string | undefined,
): { current: number; total: number } | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const match = /^(\d+)\/(\d+)$/.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid PLAYWRIGHT_SHARD=${JSON.stringify(raw)} (expected "<current>/<total>", e.g. "1/3")`,
    );
  }
  const current = Number(match[1]);
  const total = Number(match[2]);
  if (
    !Number.isInteger(current) ||
    !Number.isInteger(total) ||
    total < 1 ||
    current < 1 ||
    current > total
  ) {
    throw new Error(
      `Invalid PLAYWRIGHT_SHARD=${JSON.stringify(raw)} (requires 1 <= current <= total)`,
    );
  }
  return { current, total };
}

const shard = parsePlaywrightShard(process.env.PLAYWRIGHT_SHARD);

export default defineConfig({
  testDir: "./e2e",
  ...(shard ? { shard } : {}),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: consoleUrl,
    headless: true,
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
