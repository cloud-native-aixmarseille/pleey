import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { v7 as uuidv7 } from "uuid";
import { publicOrigin, resolveGraphqlUrl } from "../helpers/auth";
import { completeSecurityCheck } from "../helpers/captcha";
import { executeGraphql } from "../helpers/party";
import { PlayerTraffic, readPlayerLoad, recordAnswerFeedback } from "../helpers/player-network";

async function createDeliveryWorkspace(page: Page) {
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
  return { createOrganization, createProject };
}

test("preserves private play and durable scores across lost confirmations and an asset failure", async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const { createProject, createOrganization } = await createDeliveryWorkspace(page);
  await page.evaluate(
    ({ organizationId, projectId }) => {
      localStorage.setItem("pleey_current_organization_id", organizationId);
      localStorage.setItem("pleey_current_project_id", projectId);
    },
    { organizationId: createOrganization.id, projectId: createProject.id },
  );
  await page.reload();
  await page.getByRole("button", { name: "Import game", exact: true }).click();
  const importDialog = page.getByRole("dialog", { name: "Import a game from a file" });
  await importDialog.locator("#import-game-title").fill("Production quiz");
  await importDialog.locator("#import-game-type").selectOption("quiz");
  await importDialog.locator("#import-game-file").setInputFiles({
    name: "production-quiz.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Prompt: Which answer is correct?\nTime: 15\nPoints: 100\n- [x] Correct\n- [ ] Incorrect"),
  });
  const accepted = page.waitForResponse(async (response) => {
    if (response.request().method() !== "POST" || !response.url().endsWith("/graphql")) return false;
    return Boolean((await response.json()).data?.submitImport);
  });
  await importDialog.getByRole("button", { name: "Create and import", exact: true }).click();
  const receipt = await (await accepted).json();
  expect(receipt.errors).toBeUndefined();
  // Reload after durable acceptance; status and result must recover from the same browser receipt.
  await page.reload();
  await expect(importDialog.getByRole("button", { name: "Open imported game" })).toBeVisible({ timeout: 30000 });
  const { importSubmission } = await executeGraphql<{ importSubmission: { resultDefinitionId: string } }>(
    page.request,
    "query($id: ID!) { importSubmission(submissionId: $id) { resultDefinitionId } }",
    { id: receipt.data.submitImport.id },
  );
  await importDialog.getByRole("button", { name: "Open imported game" }).click();
  const { quiz: createQuiz, quizQuestions } = await executeGraphql<{
    quiz: { quizId: string; gameId: string };
    quizQuestions: { items: { id: string }[] };
  }>(
    page.request,
    "query($id: ID!) { quiz(quizId: $id) { quizId gameId } quizQuestions(quizId: $id, input: { page: 1, pageSize: 10 }) { items { id } } }",
    { id: importSubmission.resultDefinitionId },
  );
  expect(quizQuestions.items).toHaveLength(1);
  const [createQuizQuestion] = quizQuestions.items;
  const submissionId = uuidv7();
  const upload = await page.request.post(resolveGraphqlUrl(), {
    headers: { origin: publicOrigin(), "apollo-require-preflight": "true" },
    multipart: {
      operations: JSON.stringify({
        query: "mutation($input: SubmitQuestionMediaInput!) { submitQuestionMedia(input: $input) { id status } }",
        variables: { input: { submissionId, questionId: createQuizQuestion.id, file: null } },
      }),
      map: JSON.stringify({ file: ["variables.input.file"] }),
      file: {
        name: "question.png",
        mimeType: "image/png",
        buffer: readFileSync(join(__dirname, "../fixtures/question.png")),
      },
    },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  expect((await upload.json()).errors).toBeUndefined();
  let assetId: string | null = null;
  await expect
    .poll(
      async () => {
        const { mediaProcessingSubmission } = await executeGraphql<{
          mediaProcessingSubmission: { status: string; resultAssetId: string | null };
        }>(page.request, "query($id: ID!) { mediaProcessingSubmission(submissionId: $id) { status resultAssetId } }", {
          id: submissionId,
        });
        assetId = mediaProcessingSubmission.resultAssetId;
        return mediaProcessingSubmission.status;
      },
      { timeout: 30000, intervals: [250, 500, 1000] },
    )
    .toBe("SUCCEEDED");
  const applicationUrl = new URL(`/api/media/${assetId}`, publicOrigin()).href;
  const delivery = await page.request.get(applicationUrl, { maxRedirects: 0 });
  let downloaded = delivery;
  if (process.env.FILE_STORAGE_TEST_PROVIDER === "filesystem") {
    expect(delivery.status()).toBe(200);
  } else {
    expect(delivery.status()).toBe(307);
    const signedUrl = delivery.headers().location;
    downloaded = await request.get(signedUrl);
    const unsigned = new URL(signedUrl);
    unsigned.search = "";
    expect((await request.get(unsigned.href)).status()).toBe(403);
  }
  expect(downloaded.ok()).toBe(true);
  expect(downloaded.headers()["content-type"]).toBe("image/webp");
  expect(downloaded.headers()["cache-control"]).toContain("no-store");
  const mediaBytes = (await downloaded.body()).length;
  expect(mediaBytes).toBeGreaterThan(0);
  expect((await request.get(applicationUrl)).status()).toBe(401);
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
    const traffic = new PlayerTraffic();
    const incomingDelayMs = [5, 35, 10, 55];
    let connections = 0;
    let holdConfirmations = false;
    await guest.routeWebSocket(/\/realtime\//, (route) => {
      socket = route;
      connections++;
      traffic.observe(route, () => holdConfirmations, incomingDelayMs);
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
    expect(cold.scriptTransferBytes).toBeLessThanOrEqual(800 * 1024);
    expect(cold.styleTransferBytes).toBeLessThanOrEqual(64 * 1024);
    expect(warm.scriptTransferBytes).toBeLessThanOrEqual(32 * 1024);
    expect(warm.scriptTransferBytes).toBeLessThan(cold.scriptTransferBytes);

    await guest.getByLabel("Guest nickname").fill("Delivery guest");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await expect(guest.getByText("This private party requires a password.").first()).toBeVisible();
    await guest.getByLabel("Private party password").fill("Private fixture");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await expect(guest).toHaveURL(new RegExp(`/party/${createParty.partyId}`));
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    const startRequestedAt = performance.now();
    await page.getByRole("button", { name: "Start party", exact: true }).click();
    const answer = guest.getByRole("button", { name: "Correct", exact: true });
    await expect(answer).toBeEnabled();
    const startToControlsMs = performance.now() - startRequestedAt;
    await recordAnswerFeedback(answer);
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
    const realtime = traffic.report();
    await test.info().attach("player-network.json", {
      body: JSON.stringify(
        { conditions, incomingDelayMs, cold, warm, mediaBytes, startToControlsMs, feedbackMs, connections, realtime },
        null,
        2,
      ),
      contentType: "application/json",
    });
    expect(realtime.sockets.some((sample) => sample.lost > 0)).toBe(true);
    expect(realtime.delayedFrames).toBeGreaterThanOrEqual(incomingDelayMs.length);
    // Colyseus may send an empty state followed by a populated StateView patch.
    const joined = realtime.sockets.filter((sample) => sample.stateBytes.length);
    expect(joined.length).toBeGreaterThanOrEqual(2);
    for (const sample of [joined[0], joined.at(-1)!]) {
      const initialBytes = sample.stateBytes[0] + (sample.patchBytes[0] ?? 0);
      expect(initialBytes).toBeGreaterThan(1);
      expect(initialBytes).toBeLessThanOrEqual(8 * 1024);
    }
    await page.getByRole("button", { name: "Display final leaderboard", exact: true }).click();
    await expect(guest.getByText("Game over!", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible();
  } finally {
    await guest.close();
  }
});

test("retains a prediction after a guest picks the resolved outcome and the host ends play", async ({
  browser,
  page,
}) => {
  const { createProject } = await createDeliveryWorkspace(page);
  const { createPrediction } = await executeGraphql<{ createPrediction: { predictionId: string; gameId: string } }>(
    page.request,
    'mutation($project: ID!) { createPrediction(input: { projectId: $project, title: "Final winner" }) { predictionId gameId } }',
    { project: createProject.id },
  );
  await executeGraphql(
    page.request,
    "mutation($input: CreatePredictionPromptInput!) { createPredictionPrompt(input: $input) { id } }",
    {
      input: {
        predictionId: createPrediction.predictionId,
        promptText: "Which team will win?",
        points: 250,
        timeLimit: null,
        options: [
          { text: "Lions", isCorrect: true },
          { text: "Bears", isCorrect: false },
        ],
      },
    },
  );
  const { createParty } = await executeGraphql<{ createParty: { partyId: string; pin: string } }>(
    page.request,
    "mutation($game: ID!) { createParty(input: { gameId: $game, settingsOverride: { questionReadingTimeSeconds: 0 } }) { partyId pin } }",
    { game: createPrediction.gameId },
  );
  const guest = await browser.newPage();
  try {
    await page.goto(`/party/${createParty.partyId}/lobby`);
    await guest.goto(`/join/${createParty.pin}`);
    await guest.getByLabel("Guest nickname").fill("Prediction guest");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    const participant = page.getByText("Prediction guest", { exact: true }).first();
    await expect(participant).toBeVisible();
    await page.getByRole("button", { name: "Start party", exact: true }).click();
    await guest.getByRole("button", { name: "Lions", exact: true }).click();
    await expect(guest.getByText("Your prediction landed.", { exact: true })).toBeVisible();
    await expect(guest.getByText("+250", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Display final leaderboard", exact: true }).click();
    await expect(guest.getByText("Game over!", { exact: true })).toBeVisible();
    await page.reload();
    await expect(participant).toBeVisible();
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible();
  } finally {
    await guest.close();
  }
});
