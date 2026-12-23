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
    expect(response?.headers()["content-security-policy"]).toContain("manifest-src 'self'");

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

  test("serves a public, stable app identity and both icon purposes over the gateway @smoke", async ({
    page,
    request,
  }) => {
    await page.goto("/install");
    const link = page.locator('link[rel="manifest"]');
    await expect(link).toHaveAttribute("href", "/favicon/site.webmanifest");
    const response = await request.get("/favicon/site.webmanifest", { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/manifest+json");
    expect(response.headers()["cache-control"]).toContain("no-cache");
    const manifest = await response.json();
    expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", name: "Pleey", display: "standalone" });
    for (const purpose of ["any", "maskable"]) {
      for (const size of [192, 512]) {
        const icon = manifest.icons.find(
          (entry: { purpose: string; sizes: string }) => entry.purpose === purpose && entry.sizes === `${size}x${size}`,
        );
        expect(icon.src).toMatch(/^\/favicon\/[\w-]+\.png$/);
        const file = await request.get(icon.src, { maxRedirects: 0 });
        expect(file.headers()["content-type"]).toContain("image/png");
        const png = await file.body();
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
      }
    }
    expect((await request.get("/favicon/missing.png")).status()).toBe(404);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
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
    const session = await request.get("/api/auth/get-session");
    expect(session.headers()["cache-control"]).toContain("no-store");
    await page.goto("/");

    await waitForHomePageReady(page);
    await page.getByRole("button", { name: "Open preferences menu", exact: true }).click();
    await expect(page.getByText(`Version ${configuration.appVersion}`, { exact: true })).toBeVisible();
    if (configuration.feedbackUrl) {
      await expect(page.locator(`a[href="${configuration.feedbackUrl}"]`)).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "Install Pleey" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Install Pleey", level: 1 })).toBeFocused();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByRole("link", { name: "Back to the home page" }).click();
    await waitForHomePageReady(page);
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
