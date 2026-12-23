import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  createUiThemeCssVariables,
  createUiThemeTokens,
  cyberArcadeThemeSeed,
  solarGridThemeSeed,
} from "@pleey/frontend-web/testing/theme";
import { loginViaApi, publicOrigin, resolveGraphqlUrl } from "../helpers/auth";

const root = fs.existsSync("/repository/scripts") ? "/repository" : path.resolve(__dirname, "../../..");
const capture = process.env.USAGE_CAPTURE === "1";
const fixedCaptureTimestamp = Date.parse("2026-11-18T11:39:00.000Z");
const fixedCaptureTime = new Date(fixedCaptureTimestamp);
const fixedMathRandomSeed = 0x6d2b79f5;

async function stabilizeCaptureContext(context: BrowserContext, guestAvatars: Map<string, string>) {
  if (capture) {
    // Keep each guest recognizable across the preview, host and player screens without fixing session UUIDs.
    await context.route("**/api/avatars/guests/preview/*", (route) => {
      const url = new URL(route.request().url());
      const seed = guestAvatars.get(url.pathname) ?? `guide-guest-${guestAvatars.size + 1}`;
      guestAvatars.set(url.pathname, seed);
      url.pathname = `/api/avatars/guests/preview/${seed}`;
      return route.continue({ url: url.href });
    });
  }
  await context.addInitScript(
    ({ fixedNow, randomSeed }) => {
      function defineStableGlobalValue(target: object, key: string, value: unknown) {
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        if (!descriptor || descriptor.configurable) {
          Object.defineProperty(target, key, {
            configurable: true,
            value,
          });
        }
      }

      let state = randomSeed >>> 0;
      function nextDeterministicRandom() {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      }

      defineStableGlobalValue(Math, "random", () => nextDeterministicRandom());
      defineStableGlobalValue(Date, "now", () => fixedNow);
    },
    {
      fixedNow: fixedCaptureTimestamp,
      randomSeed: fixedMathRandomSeed,
    },
  );
}

async function graphql(page: Page, query: string, variables = {}) {
  const response = await page.request.post(resolveGraphqlUrl(), {
    headers: { origin: publicOrigin(), "apollo-require-preflight": "true" },
    data: { query, variables },
  });
  const payload = await response.json();
  if (payload.errors || !payload.data) throw new Error(JSON.stringify(payload.errors ?? payload));
  return payload.data;
}

test("all user guides resolve real routes, localized copy and targets, with accessible tours", async ({ browser }) => {
  test.setTimeout(120_000);
  const { readUsageModel, translate } = await import(path.join(root, "scripts/usage-reference-model.mjs"));
  const model = readUsageModel(root);
  const { guides, resources } = model;
  const { usageScreenshotSourceHash, checkUsageScreenshots } = await import(
    path.join(root, "scripts/check-usage-screenshots.mjs")
  );
  if (!capture) checkUsageScreenshots(root, model);
  const guestAvatars = new Map<string, string>();
  const snapshots: Record<string, string> = {};
  for (const locale of ["en", "fr"]) {
    const context = await browser.newContext({
      baseURL: process.env.BASE_URL,
      ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === "true",
      viewport: { width: 1280, height: 900 },
      locale,
      reducedMotion: "reduce",
      timezoneId: "UTC",
      colorScheme: "light",
      deviceScaleFactor: 1,
    });
    await stabilizeCaptureContext(context, guestAvatars);
    const page = await context.newPage();
    await page.clock.setFixedTime(fixedCaptureTime);
    await page.addStyleTag({ content: "textarea, input { caret-color: transparent !important; }" });
    await loginViaApi(page, {
      email: process.env.E2E_ADMIN_EMAIL ?? "admin@pleey.com",
      password: process.env.E2E_ADMIN_PASSWORD ?? "admin123",
    });
    const { myOrganizations } = await graphql(page, "query { myOrganizations { items { id name } } }");
    const organizationId = myOrganizations.items.find((item: { name: string }) => item.name === "Arcade Labs")?.id;
    if (!organizationId) throw new Error("Documentation checks require the isolated seeded stack.");
    const { organizationProjects } = await graphql(
      page,
      "query($id: ID!) { organizationProjects(input: { organizationId: $id }) { items { id } } }",
      { id: organizationId },
    );
    const projectId = organizationProjects.items[0].id;
    const { projectGames } = await graphql(
      page,
      "query($id: ID!) { projectGames(input: { projectId: $id }) { items { gameId type gameTypeId } } }",
      { id: projectId },
    );
    const { listParties } = await graphql(page, "query { listParties { items { partyId pin } } }");
    const party = listParties.items.find((item: { pin: string }) => item.pin === "123456");
    const parameters: Record<string, string> = {
      organizationId,
      partyId: party.partyId,
      pin: party.pin,
      quizId: projectGames.items.find((item: { type: string }) => item.type.toLowerCase() === "quiz").gameTypeId,
      predictionId: projectGames.items.find((item: { type: string }) => item.type.toLowerCase() === "prediction")
        .gameTypeId,
    };
    await page.evaluate(
      ({ locale, organizationId, projectId }) => {
        localStorage.setItem("pleey_language", locale);
        localStorage.setItem("pleey_current_organization_id", organizationId);
        localStorage.setItem("pleey_current_project_id", projectId);
      },
      { locale, organizationId, projectId },
    );
    let playerPage: Page | undefined;
    for (const guide of guides) {
      console.log(`Guide ${guide.id} (${locale})`);
      let targetPage = page;
      if (guide.id.startsWith("player-")) {
        if (!playerPage) {
          const playerContext = await browser.newContext({
            baseURL: process.env.BASE_URL,
            ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === "true",
            viewport: { width: 1280, height: 900 },
            locale,
            reducedMotion: "reduce",
            timezoneId: "UTC",
            colorScheme: "light",
            deviceScaleFactor: 1,
          });
          await stabilizeCaptureContext(playerContext, guestAvatars);
          playerPage = await playerContext.newPage();
          await playerPage.clock.setFixedTime(fixedCaptureTime);
          await playerPage.addStyleTag({ content: "textarea, input { caret-color: transparent !important; }" });
          await playerPage.goto("/");
          await playerPage.evaluate((locale) => localStorage.setItem("pleey_language", locale), locale);
        }
        targetPage = playerPage;
      }
      const route = guide.steps[0].route.replace(/:([a-zA-Z]+)/g, (_: string, key: string) => parameters[key]);
      if (guide.id === "player-play") {
        await targetPage.locator('[data-tour="join-submit"]').click();
        await expect(targetPage).toHaveURL(new RegExp(`${route}$`));
      } else {
        await targetPage.goto(route);
      }
      if (guide.id === "player-join") await targetPage.locator("#party-join-guest-name").fill("Alex");
      const launch = targetPage.locator(`[data-guide="${guide.id}"]`);
      await expect(launch).toBeVisible();
      await expect(launch).toHaveAccessibleName(translate(resources, locale, "shared.guide.start"));
      const launchBox = await launch.boundingBox();
      expect(launchBox?.width).toBeGreaterThanOrEqual(44);
      expect(launchBox?.width).toBeLessThanOrEqual(48);
      expect(launchBox?.height).toBeGreaterThanOrEqual(44);
      for (const step of guide.steps) {
        if (step.anchor === "authoring-editor") {
          if (guide.id === "quiz-authoring")
            await targetPage.getByText("What is the capital of France?", { exact: true }).first().click();
          if (guide.id === "prediction-authoring")
            await targetPage.getByText("Which team will win the opening match?", { exact: true }).first().click();
        }
        if (guide.id === "dashboard-home" && ["workspace", "create-party", "launch"].includes(step.anchor))
          await targetPage.getByText("General Knowledge - Sample").first().click();
        const target = targetPage.locator(`[data-tour="${step.anchor}"]`);
        await expect(target).toHaveCount(1);
        await expect(target).toBeVisible();
        if (!capture) continue;
        await target.scrollIntoViewIfNeeded();
        await targetPage.mouse.move(0, 0);
        await targetPage.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        await targetPage.evaluate(() => document.fonts.ready);
        await target
          .locator("img:visible")
          .evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
        const file = `${guide.id}-${step.anchor}-${locale}.png`;
        const image = await target.screenshot({
          animations: "disabled",
          style: "[data-app-shell-header] { visibility: hidden !important; }",
        });
        // Allow sparse glyph-edge noise (at most one pixel in 20,000), even on large targets.
        expect(image).toMatchSnapshot(file, { threshold: 0.02, maxDiffPixelRatio: 0.00005 });
        snapshots[file] = createHash("sha256")
          .update(fs.readFileSync(test.info().snapshotPath(file)))
          .digest("hex");
      }
      await launch.click();
      for (const step of guide.steps) {
        await expect(targetPage.locator(".driver-popover-description")).toContainText(
          translate(resources, locale, step.i18nKey),
        );
        await expect(targetPage.locator(".pleey-guide-reference")).toHaveAttribute(
          "href",
          new RegExp(`${guide.docPath}#${step.docAnchor}$`),
        );
        const accessibility = await new AxeBuilder({ page: targetPage })
          .include(".driver-popover")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(accessibility.violations).toEqual([]);
        await targetPage.locator(".driver-popover-next-btn").click();
      }
      await expect(launch).toHaveAccessibleName(translate(resources, locale, "shared.guide.replay"));
      await launch.click();
      await expect(targetPage.locator(".driver-popover-next-btn")).toBeFocused();
      await targetPage.keyboard.press("Escape");
      await expect(targetPage.locator(".driver-popover")).toHaveCount(0);
      await expect(launch).toBeFocused();
      if (guide.id === "dashboard-home") {
        await targetPage.goto(`${route}?guide=${guide.id}`);
        await expect(targetPage.locator(".driver-popover")).toBeVisible();
        await expect(targetPage.locator(".driver-popover-next-btn")).toBeFocused();
        await targetPage.keyboard.press("Escape");
        await expect(launch).toHaveAccessibleName(translate(resources, locale, "shared.guide.replay"));
      }
    }
    if (locale === "en") {
      // Exercise the overlay's token contract without creating or changing saved themes.
      for (const seed of [cyberArcadeThemeSeed, solarGridThemeSeed]) {
        const theme = seed.id;
        for (const scheme of ["dark", "light"] as const) {
          await test.step(`${theme}, ${scheme}, ${scheme === "light" ? "phone" : "desktop"}`, async () => {
            const viewport = { width: scheme === "light" ? 320 : 1280, height: scheme === "light" ? 740 : 900 };
            await page.setViewportSize(viewport);
            const variables = {
              ...createUiThemeCssVariables(createUiThemeTokens(seed, scheme), true),
              ...Object.fromEntries(
                seed.colorScales.accent.map((color, index) => [`--mantine-color-brand-${index}`, color]),
              ),
            };
            await page.evaluate(
              ({ variables, scheme }) => {
                for (const element of [
                  document.documentElement,
                  document.querySelector<HTMLElement>("[data-ui-theme]")!,
                ]) {
                  for (const [key, value] of Object.entries(variables)) element.style.setProperty(key, String(value));
                  element.style.colorScheme = scheme;
                  element.setAttribute("data-mantine-color-scheme", scheme);
                }
              },
              { variables, scheme },
            );
            await page.locator('[data-guide="dashboard-home"]').click();
            const popover = page.locator(".driver-popover");
            await expect(popover).toBeVisible();
            const bounds = await popover.boundingBox();
            expect(bounds!.x).toBeGreaterThanOrEqual(0);
            expect(bounds!.y).toBeGreaterThanOrEqual(0);
            expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
            expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
            await expect(popover).toHaveCSS("background-color", /^rgb\(/);
            const accessibility = await new AxeBuilder({ page })
              .include(".driver-popover")
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze();
            expect(accessibility.violations).toEqual([]);
            const screenshot = test.info().outputPath(`guide-${theme}-${scheme}.png`);
            await page.screenshot({ path: screenshot, animations: "disabled" });
            await test.info().attach(`Guide: ${theme} ${scheme}`, { path: screenshot, contentType: "image/png" });
            await page.keyboard.press("Escape");
          });
        }
      }
    }
    if (playerPage) await playerPage.context().close();
    await context.close();
  }
  if (capture)
    fs.writeFileSync(
      test.info().snapshotPath("manifest.json"),
      JSON.stringify({ sourceHash: usageScreenshotSourceHash(root, model), screenshots: snapshots }, null, 2) + "\n",
    );
});
