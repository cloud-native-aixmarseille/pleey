import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for E2E tests
 *
 * These tests follow the testing pyramid principle:
 * - Smoke tests: Quick health checks (@smoke tag)
 * - Nominal use cases: Critical happy paths
 */
const defaultBaseUrl = process.env.BASE_URL;

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./test-utils/validate-test-environment.ts",
  outputDir: "test-results/playwright",
  // User guides require the dedicated seeded stack and repository mounts.
  testIgnore: "**/usage/**",

  // Maximum time one test can run for
  timeout: 30 * 1000,

  // Test execution settings
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,

  // Reporter to use
  reporter: [
    ["html", { outputFolder: "playwright-report/html", open: "never" }],
    ["list"],
    ["junit", { outputFile: "test-results/junit.xml" }],
  ],

  // Shared settings for all projects
  use: {
    // Base URL to use in actions like `await page.goto('/')`
    baseURL: defaultBaseUrl,
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === "true",

    // Collect trace when retrying the failed test
    trace: "on-first-retry",

    // Screenshot on failure
    screenshot: "only-on-failure",

    // Video on failure
    video: "retain-on-failure",
  },

  // Configure projects for major browsers
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    // Uncomment for cross-browser testing
    // {
    //   name: 'firefox',
    //   use: { ...devices['Desktop Firefox'] },
    // },
    // {
    //   name: 'webkit',
    //   use: { ...devices['Desktop Safari'] },
    // },
  ],
});
