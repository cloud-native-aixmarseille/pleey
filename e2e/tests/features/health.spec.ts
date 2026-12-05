import { expect, type Page, test } from "@playwright/test";

const LIVENESS_ENDPOINT = process.env.LIVENESS_ENDPOINT ?? "http://backend-http:3000/healthz";
const READINESS_ENDPOINT = process.env.READINESS_ENDPOINT ?? "http://backend-http:3000/ready";

async function waitForHomePageReady(page: Page) {
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("link", { name: /create your first game/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /get started/i })).toBeVisible();
}

/**
 * Smoke tests - Basic health checks
 * These are the fastest e2e tests that verify the application is running
 *
 * Following the testing pyramid:
 * - Quick execution (< 5s per test)
 * - Basic availability checks
 * - Run before detailed tests
 */

test.describe("Smoke Tests", () => {
  test("should load the frontend application @smoke", async ({ page }) => {
    // Navigate to the home page
    const response = await page.goto("/");
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["x-content-type-options"]).toBe("nosniff");

    // Verify the page loads
    await expect(page).toHaveTitle(/Pleey|Quiz/i);

    // Verify basic UI elements are present
    await expect(page.locator("body")).toBeVisible();
  });

  test("should have backend liveness probe responding @smoke", async ({ request }) => {
    // Check liveness probe
    const response = await request.get(LIVENESS_ENDPOINT);

    expect(response.ok()).toBeTruthy();
    expect(response.status()).toBe(200);
  });

  test("should have backend readiness probe responding @smoke", async ({ request }) => {
    // Check readiness probe
    const response = await request.get(READINESS_ENDPOINT);

    expect(response.ok()).toBeTruthy();
    expect(response.status()).toBe(200);
  });

  test("should render home actions and installation settings @smoke", async ({ page, request }) => {
    const response = await request.get("/api/runtime-config");
    expect(response.ok()).toBe(true);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const configuration = await response.json();
    expect(Object.keys(configuration).sort()).toEqual(["appVersion", "capabilities", "contractVersion", "feedbackUrl"]);
    expect(configuration.contractVersion).toBe(1);
    await page.goto("/");

    await waitForHomePageReady(page);
    await page.getByRole("button", { name: "Open preferences menu", exact: true }).click();
    await expect(page.getByText(`Version ${configuration.appVersion}`, { exact: true })).toBeVisible();
    if (configuration.feedbackUrl) {
      await expect(page.locator(`a[href="${configuration.feedbackUrl}"]`)).toBeVisible();
    }
  });

  test("distinguishes bootstrap recovery from a required client update", async ({ page }) => {
    let responseKind = "unavailable";
    await page.route("**/api/runtime-config", async (route) => {
      if (responseKind === "unavailable") await route.fulfill({ status: 503, body: "Unavailable" });
      else if (responseKind === "malformed") await route.fulfill({ json: { contractVersion: 1 } });
      else if (responseKind === "incompatible") await route.fulfill({ json: { contractVersion: 999 } });
      else await route.continue();
    });
    await page.goto("/");
    const unavailable = page.getByRole("alert");
    await expect(unavailable).toHaveText("Pleey could not load. Check your connection and try again.");
    responseKind = "malformed";
    const invalidResponse = page.waitForResponse("**/api/runtime-config");
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await invalidResponse;
    await expect(unavailable).toHaveText("Pleey could not load. Check your connection and try again.");
    responseKind = "incompatible";
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(unavailable).toHaveText("This version of Pleey needs an update. Reload when it is safe to continue.");
    responseKind = "valid";
    await page.getByRole("button", { name: "Reload Pleey", exact: true }).click();
    await waitForHomePageReady(page);
  });

  test("should have working navigation @smoke", async ({ page }) => {
    await page.goto("/");
    await waitForHomePageReady(page);

    // Verify page is interactive
    const interactiveElements = await page.locator("button, a, input").count();
    expect(interactiveElements).toBeGreaterThan(0);
  });

  test("should load with no console errors @smoke", async ({ page }) => {
    const errors: string[] = [];
    const failedRequests: Array<{ url: string; errorText: string }> = [];

    // Listen for console errors
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        errors.push(msg.text());
      }
    });

    page.on("requestfailed", (request) => {
      const failure = request.failure();
      failedRequests.push({
        url: request.url(),
        errorText: failure?.errorText ?? "unknown",
      });
    });

    await page.goto("/");
    await waitForHomePageReady(page);

    const refusedRequests = failedRequests.filter((entry) => entry.errorText.includes("net::ERR_CONNECTION_REFUSED"));
    expect(refusedRequests, `Requests refused: ${JSON.stringify(refusedRequests, null, 2)}`).toHaveLength(0);

    // Allow some warnings but no critical errors
    const criticalErrors = errors.filter(
      (e) => !e.includes("favicon") && !e.includes("sourcemap") && !e.includes("DevTools"),
    );

    expect(criticalErrors, `Console errors detected: ${JSON.stringify(criticalErrors, null, 2)}`).toHaveLength(0);
  });
});
