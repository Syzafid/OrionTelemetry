import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  snapshotPathTemplate: "{testDir}/__snapshots__/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4179",
    channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || "chrome",
    headless: true,
    reducedMotion: "reduce",
  },
  webServer: {
    command: "node scripts/serve-preview-static.mjs",
    url: "http://127.0.0.1:4179/",
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
