import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type WebSocketRoute } from "@playwright/test";
import { publicOrigin, resolveGraphqlUrl } from "../helpers/auth";
import { completeSecurityCheck } from "../helpers/captcha";
import { executeGraphql } from "../helpers/party";
import { readPlayerLoad } from "../helpers/player-network";

test("preserves private play and durable scores across lost confirmations and an asset failure", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const identity = randomUUID();
  const credentials = { email: `delivery-${identity}@example.com`, password: "DeliveryPassword123!" };
  await page.goto("/identity/register");
  await page.locator('input[name="username"]').fill(`delivery_${identity.slice(0, 8)}`);
  await page.locator('input[name="email"]').fill(credentials.email);
  await page.locator('input[name="password"]').fill(credentials.password);
  await completeSecurityCheck(page);
  await page.locator("form").getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\/dashboard/);
  const { createOrganization } = await executeGraphql<{ createOrganization: { id: string } }>(
    page.request,
    "mutation($name: String!) { createOrganization(input: { name: $name }) { id } }",
    { name: `Production delivery ${randomUUID()}` },
  );
  const { createProject } = await executeGraphql<{ createProject: { id: string } }>(
    page.request,
    'mutation($organization: ID!) { createProject(organizationId: $organization, input: { name: "Game delivery" }) { id } }',
    { organization: createOrganization.id },
  );
  const { createQuiz } = await executeGraphql<{ createQuiz: { quizId: string; gameId: string } }>(
    page.request,
    'mutation($project: ID!) { createQuiz(input: { projectId: $project, title: "Production quiz" }) { quizId gameId } }',
    { project: createProject.id },
  );
  const upload = await page.request.post(resolveGraphqlUrl(), {
    headers: { origin: publicOrigin(), "apollo-require-preflight": "true" },
    multipart: {
      operations: JSON.stringify({
        query:
          "mutation($input: CreateQuizQuestionInput!) { createQuizQuestion(input: $input) { id media { id uri mimeType } } }",
        variables: {
          input: {
            quizId: createQuiz.quizId,
            questionText: "Which answer is correct?",
            type: "Multiple",
            timeLimit: 15,
            points: 100,
            answers: [
              { text: "Correct", isCorrect: true },
              { text: "Incorrect", isCorrect: false },
            ],
            mediaFile: null,
          },
        },
      }),
      map: JSON.stringify({ file: ["variables.input.mediaFile"] }),
      file: {
        name: "question.png",
        mimeType: "image/png",
        buffer: readFileSync(join(__dirname, "../fixtures/question.png")),
      },
    },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const uploaded = await upload.json();
  expect(uploaded.errors).toBeUndefined();
  const media = uploaded.data.createQuizQuestion.media;
  expect(media.mimeType).toBe("image/webp");
  const signed = await request.get(media.uri);
  expect(signed.ok()).toBe(true);
  expect(signed.headers()["cache-control"]).toContain("no-store");
  expect((await signed.body()).length).toBeGreaterThan(0);
  const unsigned = new URL(media.uri);
  unsigned.search = "";
  expect((await request.get(unsigned.href)).status()).toBe(403);
  const { createParty } = await executeGraphql<{ createParty: { partyId: string; pin: string } }>(
    page.request,
    'mutation($game: ID!) { createParty(input: { gameId: $game, privatePartyPassword: "Private fixture", settingsOverride: { questionReadingTimeSeconds: 0 } }) { partyId pin } }',
    { game: createQuiz.gameId },
  );
  await page.goto(`/party/${createParty.partyId}/lobby`);
  await expect(page.getByRole("button", { name: "Start party", exact: true })).toBeVisible();
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    let socket: WebSocketRoute | undefined;
    let connections = 0;
    let holdConfirmations = false;
    await guest.routeWebSocket(/\/realtime\//, (route) => {
      socket = route;
      connections++;
      const server = route.connectToServer();
      // Only incoming frames are lost. The real worker still receives and commits the answer.
      server.onMessage((message) => {
        if (!holdConfirmations) route.send(message);
      });
    });
    const network = await guest.context().newCDPSession(guest);
    const conditions = { urlPattern: "", latency: 200, downloadThroughput: 200_000, uploadThroughput: 32_000 };
    await network.send("Network.enable");
    await network.send("Network.emulateNetworkConditionsByRule", { matchedNetworkConditions: [conditions] });
    await guest.goto(`/join/${createParty.pin}`);
    await expect(guest.getByLabel("Guest nickname")).toBeVisible();
    const cold = await readPlayerLoad(guest);
    await guest.reload();
    await expect(guest.getByLabel("Guest nickname")).toBeVisible();
    const warm = await readPlayerLoad(guest);
    expect(warm.scriptTransferBytes).toBeLessThan(cold.scriptTransferBytes);

    await guest.getByLabel("Guest nickname").fill("Delivery guest");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await expect(guest.getByText("This private party requires a password.").first()).toBeVisible();
    await guest.getByLabel("Private party password").fill("Private fixture");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await expect(guest).toHaveURL(new RegExp(`/party/${createParty.partyId}`));
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Start party", exact: true }).click();
    const answer = guest.getByRole("button", { name: "Correct", exact: true });
    await expect(answer).toBeEnabled();
    await answer.evaluate((button) => {
      button.addEventListener(
        "click",
        () => {
          performance.mark("answer-click");
          const observer = new MutationObserver(() => {
            if (button.getAttribute("aria-busy") !== "true" || !button.textContent?.includes("Sending...")) return;
            observer.disconnect();
            requestAnimationFrame(() => performance.measure("answer-feedback", "answer-click"));
          });
          observer.observe(button, { attributes: true, childList: true, subtree: true });
        },
        { once: true },
      );
    });
    const admittedConnections = connections;
    expect(admittedConnections).toBeGreaterThan(0);
    holdConfirmations = true;
    await answer.click();
    await expect(answer).toHaveAttribute("aria-busy", "true");
    await expect(guest.getByRole("status")).toHaveText("Sending...");
    await guest.waitForFunction(() => performance.getEntriesByName("answer-feedback").length === 1);
    const feedbackMs = await guest.evaluate(() => performance.getEntriesByName("answer-feedback")[0].duration);
    expect(feedbackMs).toBeLessThanOrEqual(100);
    await test.info().attach("pending-answer.png", { body: await guest.screenshot(), contentType: "image/png" });
    // Every player has answered, so the real worker closes the round while this browser still awaits its reply.
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(answer).toHaveAttribute("aria-busy", "true");
    // The phone layout intentionally covers the normal header during play.
    // Resize before using that navigation, retaining the same browser and pending command.
    await guest.setViewportSize({ width: 1280, height: 900 });
    // Fail an actual lazy route without unmounting the native session/room owners.
    await guest.route(/\/assets\/sign-in-screen-[^/]+\.js$/, (route) => route.abort("connectionfailed"));
    await guest.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      guest.getByText("This page could not load. Check your connection and try again. Your party connection is kept."),
    ).toBeVisible();
    await expect(guest.getByRole("button", { name: "Reload Pleey" })).toBeDisabled();
    expect(socket).toBeDefined();
    holdConfirmations = false;
    await socket!.close({ code: 4010, reason: "Synthetic transport interruption" });
    await expect.poll(() => connections).toBeGreaterThan(admittedConnections);
    await expect(guest.getByRole("button", { name: "Reload Pleey" })).toBeEnabled();
    await guest.getByRole("link", { name: "Return to party" }).click();
    await expect(guest.getByLabel("Private party password")).not.toBeVisible();
    await test.info().attach("player-network.json", {
      body: JSON.stringify({ conditions, cold, warm, feedbackMs, connections }, null, 2),
      contentType: "application/json",
    });
    await page.getByRole("button", { name: "Display final leaderboard", exact: true }).click();
    await expect(guest.getByText("Game over!", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible();
  } finally {
    await guest.close();
  }
});
