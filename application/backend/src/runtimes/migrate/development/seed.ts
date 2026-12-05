import { AppEnvironment } from "@pleey/backend-configuration";
import { readDatabaseConfiguration } from "@pleey/backend-database/configuration";
import { createDatabase } from "@pleey/backend-database/runtime";
import * as schema from "@pleey/backend-database/schema";
import { NativePasswordService } from "@pleey/backend-identity/infrastructure";
import { CURATED_THEME_DOCUMENTS } from "@pleey/backend-themes/domain";
import { GameType, QuizQuestionKind } from "@pleey/domain/game";
import { OrganizationRole } from "@pleey/domain/organization";
import { DEFAULT_PARTY_SETTINGS } from "@pleey/domain/party";
import { DEFAULT_THEME_ID } from "@pleey/domain/theme";
import { eq } from "drizzle-orm";

type SeedAnswer = {
  text: string;
  position: number;
  isCorrect: boolean;
};

type SeedQuestion = {
  questionText: string;
  type: QuizQuestionKind;
  answers: SeedAnswer[];
  timeLimit: number;
  points: number;
};

type SeedPredictionOption = {
  text: string;
  position: number;
  isCorrect: boolean;
};

type SeedPredictionPrompt = {
  promptText: string;
  options: SeedPredictionOption[];
  timeLimit: number;
  points: number;
};

const environment = new AppEnvironment();
if (
  environment.getOptionalString("NODE_ENV") === "production" ||
  !environment.getBooleanOrDefault("PLEEY_ALLOW_DEVELOPMENT_SEED", false)
) {
  throw new Error("Development seeding requires PLEEY_ALLOW_DEVELOPMENT_SEED=true and a non-production environment.");
}
const database = createDatabase(readDatabaseConfiguration(environment));
const fixedSeedTime = new Date("2026-11-18T11:39:00.000Z");
const fixedPredictionSeedTime = new Date("2026-11-18T11:39:10.000Z");
const id = (suffix: string) => `01974c4e-3e24-7c39-ae9f-5e0b8f7b2c${suffix}`;

async function main() {
  // Deterministic development identities. Reruns preserve credentials, sessions and played data.
  const passwords = new NativePasswordService();
  const accounts = [
    { id: id("30"), username: "admin", email: "admin@pleey.com", role: "admin", password: "admin123" },
    { id: id("31"), username: "player1", email: "player@pleey.com", role: "user", password: "player123" },
  ];
  const hashes = await Promise.all(accounts.map((account) => passwords.hash(account.password)));
  const predictionPromptsData: SeedPredictionPrompt[] = [
    {
      promptText: "Which team will win the opening match?",
      options: [
        { text: "North City FC", position: 0, isCorrect: true },
        { text: "South United", position: 1, isCorrect: false },
        { text: "Draw after penalties", position: 2, isCorrect: false },
      ],
      timeLimit: 20,
      points: 900,
    },
    {
      promptText: "How many goals will be scored in total?",
      options: [
        { text: "0-1 goals", position: 0, isCorrect: false },
        { text: "2-3 goals", position: 1, isCorrect: true },
        { text: "4+ goals", position: 2, isCorrect: false },
      ],
      timeLimit: 20,
      points: 1200,
    },
  ];

  const questionsData: SeedQuestion[] = [
    {
      questionText: "What is the capital of France?",
      type: QuizQuestionKind.Multiple,
      answers: [
        { text: "Paris", position: 0, isCorrect: true },
        { text: "Berlin", position: 1, isCorrect: false },
        { text: "Madrid", position: 2, isCorrect: false },
        { text: "Rome", position: 3, isCorrect: false },
      ],
      timeLimit: 20,
      points: 1000,
    },
    {
      questionText: "The earth is flat.",
      type: QuizQuestionKind.TrueFalse,
      answers: [
        { text: "True", position: 0, isCorrect: false },
        { text: "False", position: 1, isCorrect: true },
      ],
      timeLimit: 10,
      points: 500,
    },
  ];

  await database.transaction(async (transaction) => {
    for (const [index, account] of accounts.entries()) {
      const existing = await transaction.query.users.findFirst({ where: eq(schema.users.email, account.email) });
      if (existing && existing.id !== account.id) throw new Error("DEVELOPMENT_SEED_IDENTITY_CONFLICT");
      const [created] = await transaction
        .insert(schema.users)
        .values({
          id: account.id,
          username: account.username,
          email: account.email,
          role: account.role,
          createdAt: fixedSeedTime,
        })
        .onConflictDoNothing()
        .returning();
      if (created)
        await transaction
          .insert(schema.authAccounts)
          .values({ userId: account.id, accountId: account.id, providerId: "credential", password: hashes[index] });
    }
    await transaction
      .insert(schema.organizations)
      .values({
        id: id("32"),
        name: "Arcade Labs",
        description: "Default organization for local development",
        createdAt: fixedSeedTime,
      })
      .onConflictDoNothing();
    await transaction
      .insert(schema.organizationMembers)
      .values(
        accounts.map((account, index) => ({
          organizationId: id("32"),
          userId: account.id,
          role: index === 0 ? OrganizationRole.OWNER : OrganizationRole.MEMBER,
        })),
      )
      .onConflictDoNothing();
    await transaction
      .insert(schema.projects)
      .values({
        id: id("33"),
        organizationId: id("32"),
        name: "Default",
        description: "Default project for local development",
        createdAt: fixedSeedTime,
      })
      .onConflictDoNothing();
    await transaction
      .insert(schema.games)
      .values([
        {
          id: id("34"),
          projectId: id("33"),
          type: GameType.Quiz,
          title: "General Knowledge - Sample",
          description: "A short sample quiz for local development",
          createdAt: fixedSeedTime,
        },
        {
          id: id("36"),
          projectId: id("33"),
          type: GameType.Prediction,
          title: "Event Predictions - Sample",
          description: "Sample prediction game for local development",
          createdAt: fixedPredictionSeedTime,
        },
      ])
      .onConflictDoNothing();
    await transaction
      .insert(schema.quizzes)
      .values({ id: id("35"), gameId: id("34"), createdAt: fixedSeedTime })
      .onConflictDoNothing();
    await transaction
      .insert(schema.predictions)
      .values({ id: id("37"), gameId: id("36"), createdAt: fixedPredictionSeedTime })
      .onConflictDoNothing();
    for (const [position, question] of questionsData.entries()) {
      const questionId = id(position === 0 ? "40" : "41");
      await transaction
        .insert(schema.questions)
        .values({
          id: questionId,
          quizId: id("35"),
          position,
          questionText: question.questionText,
          type: question.type,
          timeLimit: question.timeLimit,
          points: question.points,
          createdAt: new Date(fixedSeedTime.getTime() + position * 1000),
        })
        .onConflictDoNothing();
      await transaction
        .insert(schema.questionAnswers)
        .values(
          question.answers.map((answer) => ({
            id: id(String((position === 0 ? 42 : 46) + answer.position)),
            questionId,
            ...answer,
          })),
        )
        .onConflictDoNothing();
    }
    const optionIds = ["3a", "3b", "3c", "3d", "3e", "3f"];
    for (const [position, prompt] of predictionPromptsData.entries()) {
      const promptId = id(position === 0 ? "38" : "39");
      await transaction
        .insert(schema.predictionPrompts)
        .values({
          id: promptId,
          predictionId: id("37"),
          position,
          promptText: prompt.promptText,
          timeLimit: prompt.timeLimit,
          points: prompt.points,
          createdAt: new Date(fixedPredictionSeedTime.getTime() + position * 1000),
        })
        .onConflictDoNothing();
      await transaction
        .insert(schema.predictionOptions)
        .values(
          prompt.options.map((option) => ({
            id: id(optionIds[position * 3 + option.position]),
            promptId,
            ...option,
          })),
        )
        .onConflictDoNothing();
    }
    await transaction
      .insert(schema.parties)
      .values({
        id: id("48"),
        gameId: id("34"),
        hostId: id("30"),
        pin: "123456",
        status: schema.DatabasePartyStatus.WAITING,
        settings: DEFAULT_PARTY_SETTINGS,
        themeDocument: CURATED_THEME_DOCUMENTS[DEFAULT_THEME_ID],
        createdAt: fixedSeedTime,
      })
      .onConflictDoNothing();
  });
  process.stdout.write("Development fixtures are ready. Existing credentials and party progress were preserved.\n");
}

main()
  .catch(() => {
    process.stderr.write("Development seed failed; no fixture transaction was committed.\n");
    process.exitCode = 1;
  })
  .finally(() => database.$client.end());
