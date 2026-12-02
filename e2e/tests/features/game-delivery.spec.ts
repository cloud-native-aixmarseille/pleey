import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { loginViaApi, resolveGraphqlUrl } from "../helpers/auth";
import { completeSecurityCheck } from "../helpers/captcha";
import { executeGraphql } from "../helpers/party";

test("delivers private guest play, processed media and durable scores", async ({ browser, page, request }) => {
  test.setTimeout(60_000);
  const identity = randomUUID();
  const credentials = { email: `delivery-${identity}@example.com`, password: "DeliveryPassword123!" };
  await page.goto("/identity/register");
  await page.locator('input[name="username"]').fill(`delivery_${identity.slice(0, 8)}`);
  await page.locator('input[name="email"]').fill(credentials.email);
  await page.locator('input[name="password"]').fill(credentials.password);
  await completeSecurityCheck(page);
  await page.locator("form").getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: /account created!/i })).toBeVisible();
  const { accessToken } = await loginViaApi(page, credentials);
  const { createOrganization } = await executeGraphql<{ createOrganization: { id: string } }>(
    request,
    accessToken,
    "mutation($name: String!) { createOrganization(input: { name: $name }) { id } }",
    { name: `Production delivery ${randomUUID()}` },
  );
  const { createProject } = await executeGraphql<{ createProject: { id: string } }>(
    request,
    accessToken,
    'mutation($organization: ID!) { createProject(organizationId: $organization, input: { name: "Game delivery" }) { id } }',
    { organization: createOrganization.id },
  );
  const { createQuiz } = await executeGraphql<{ createQuiz: { quizId: string; gameId: string } }>(
    request,
    accessToken,
    'mutation($project: ID!) { createQuiz(input: { projectId: $project, title: "Production quiz" }) { quizId gameId } }',
    { project: createProject.id },
  );
  const upload = await request.post(resolveGraphqlUrl(), {
    headers: { authorization: `Bearer ${accessToken}`, "apollo-require-preflight": "true" },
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
    request,
    accessToken,
    'mutation($game: ID!) { createParty(input: { gameId: $game, privatePartyPassword: "Private fixture", settingsOverride: { questionReadingTimeSeconds: 0 } }) { partyId pin } }',
    { game: createQuiz.gameId },
  );
  await page.goto(`/party/${createParty.partyId}/lobby`);
  const guest = await browser.newPage();
  try {
    await guest.goto(`/join/${createParty.pin}`);
    await guest.getByLabel("Guest nickname").fill("Delivery guest");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await guest.getByLabel("Private party password").fill("Private fixture");
    await guest.getByRole("button", { name: "Join as guest" }).click();
    await expect(guest).toHaveURL(new RegExp(`/party/${createParty.partyId}`));
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Start party", exact: true }).click();
    await guest.getByRole("button", { name: "Correct", exact: true }).click();
    // The existing game automatically closes a round after every player answers.
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Display final leaderboard", exact: true }).click();
    await expect(guest.getByText("Game over!", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Delivery guest", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("1 / 1 correct", { exact: true }).first()).toBeVisible();
  } finally {
    await guest.close();
  }
});
