import { defineConfig } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["html", { open: "never" }], ["list"]],
  outputDir: "test-results",
  use: {
    baseURL,
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  globalSetup: "./e2e/globalSetup.ts",
  globalTeardown: "./e2e/globalTeardown.ts",
  webServer: [
    {
      command: "npm --prefix server run dev",
      url: "http://127.0.0.1:4000/api/health",
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: process.env.E2E_DATABASE_URL!,
        JWT_SECRET: "test-secret-that-is-at-least-thirty-two-characters",
        JWT_EXPIRES_IN: "15m",
        PORT: "4000",
        CLIENT_ORIGIN: "http://127.0.0.1:5173",
        NODE_ENV: "test",
      },
    },
    {
      command: "npm --prefix client run dev -- --host 127.0.0.1",
      url: "http://127.0.0.1:5173",
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
