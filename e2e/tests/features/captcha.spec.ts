import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { publicOrigin, resolveAuthenticationUrl } from "../helpers/auth";
import { completeSecurityCheck } from "../helpers/captcha";

const protectedRequests = [
  {
    name: "signup",
    path: "sign-up/email",
    input: { name: "captcha_check", email: "captcha-check@example.com", password: "CaptchaTest123!" },
  },
  { name: "password recovery", path: "request-password-reset", input: { email: "captcha-check@example.com" } },
];

for (const operation of protectedRequests) {
  for (const token of [null, "forged-token"]) {
    test(`${operation.name} rejects ${token ? "forged" : "missing"} security tokens`, async ({ request }) => {
      const response = await request.post(resolveAuthenticationUrl(operation.path), {
        headers: { origin: publicOrigin(), ...(token ? { "x-pleey-captcha": token } : {}) },
        data: operation.input,
      });
      expect(response.status()).toBe(400);
      expect(await response.json()).toMatchObject({ code: "CAPTCHA_INVALID" });
    });
  }
}

test("a signup security token cannot authorize password recovery", async ({ page, request }) => {
  await page.goto("/identity/register");
  const captchaToken = await completeSecurityCheck(page);
  const response = await request.post(resolveAuthenticationUrl("request-password-reset"), {
    headers: { origin: publicOrigin(), "x-pleey-captcha": captchaToken },
    data: { email: `captcha-${randomUUID()}@example.com` },
  });
  expect(response.status()).toBe(400);
  expect(await response.json()).toMatchObject({ code: "CAPTCHA_INVALID" });
});

test("a password recovery security token can only be submitted once", async ({ page, request }) => {
  await page.goto("/identity/forgot-password");
  const captchaToken = await completeSecurityCheck(page);
  const options = {
    headers: { origin: publicOrigin(), "x-pleey-captcha": captchaToken },
    data: { email: `captcha-${randomUUID()}@example.com` },
  };
  const first = await request.post(resolveAuthenticationUrl("request-password-reset"), options);
  const second = await request.post(resolveAuthenticationUrl("request-password-reset"), options);
  expect(first.ok()).toBe(true);
  expect(await first.json()).toMatchObject({ status: true });
  expect(second.status()).toBe(400);
  expect(await second.json()).toMatchObject({ code: "CAPTCHA_INVALID" });
});

for (const route of ["register", "forgot-password"]) {
  test(`security check fits the ${route} form at a narrow mobile width`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(`/identity/${route}`);
    const widget = page.locator("cap-widget").getByRole("group", { name: "Security check", exact: true });
    await widget.waitFor();

    const widgetBounds = await widget.boundingBox();
    const formBounds = await page.locator("form").boundingBox();

    expect(widgetBounds).not.toBeNull();
    expect(formBounds).not.toBeNull();
    expect(widgetBounds!.x).toBeGreaterThanOrEqual(formBounds!.x);
    expect(widgetBounds!.x + widgetBounds!.width).toBeLessThanOrEqual(formBounds!.x + formBounds!.width);
  });
}
