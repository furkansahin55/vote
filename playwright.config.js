import { defineConfig, devices } from "@playwright/test";

// All tests share one local chain, so they must run one at a time.
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 30_000,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5173",
    actionTimeout: 10_000,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "npm run chain", port: 8545, reuseExistingServer: false },
    {
      command: "npm run deploy && npm run frontend",
      url: "http://localhost:5173",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
