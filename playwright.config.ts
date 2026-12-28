import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "on-first-retry",
    // Run browser tests as returning users with a clean store: the onboarding
    // seed gate skips demo seeding unless the recorded choice is "demo", so no
    // kill-switch env var is needed. Specs that exercise first-run onboarding
    // opt out via `test.use({ storageState: { cookies: [], origins: [] } })`.
    storageState: "./tests/browser/storage-state.json",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["iPhone 13"], browserName: "chromium" } },
    // A real self-hosted server (production build, Unix socket, identity proxy)
    // with an editor and a viewer context. Runs once, on Chromium.
    {
      name: "self-hosted-build",
      testDir: "./tests/self-hosted",
      testMatch: /build\.setup\.ts/,
    },
    {
      name: "self-hosted",
      testDir: "./tests/self-hosted",
      dependencies: ["self-hosted-build"],
      timeout: 120_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // Opt-in WebKit leg for local runs: `PLAYWRIGHT_WEBKIT=1 pnpm test:browser
    // --project=webkit`. Kept behind a flag (instead of always-on) because the
    // CI browser job installs only the Chromium binary; promoting this to a
    // CI leg needs a matching `playwright install webkit` step first.
    ...(process.env.PLAYWRIGHT_WEBKIT === "1"
      ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }]
      : []),
  ],
  webServer: {
    command: "pnpm dev --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
