import { relations } from 'drizzle-orm/relations';
import {
  authAccounts,
  authSessions,
  games,
  media,
  mediaAssets,
  organizationMembers,
  organizations,
  parties,
  partyParticipants,
  predictionOptions,
  predictionPrompts,
  predictions,
  projects,
  questionAnswers,
  questions,
  quizzes,
  roundExecutions,
  scores,
  themeAssets,
  themes,
  users,
} from './schema.js';

export const usersRelations = relations(users, ({ one, many }) => ({
  media: one(media, {
    fields: [users.avatarMediaId],
    references: [media.id],
  }),
  organizationMembers: many(organizationMembers),
  participants: many(partyParticipants),
  authAccounts: many(authAccounts),
  authSessions: many(authSessions),
  parties: many(parties),
}));

export const mediaRelations = relations(media, ({ many }) => ({
  users: many(users),
  questions: many(questions),
  themeAssets: many(themeAssets),
}));

export const scoresRelations = relations(scores, ({ one }) => ({
  participant: one(partyParticipants, { fields: [scores.participantId], references: [partyParticipants.id] }),
  roundExecution: one(roundExecutions, { fields: [scores.roundExecutionId], references: [roundExecutions.id] }),
  party: one(parties, {
    fields: [scores.partyId],
    references: [parties.id],
  }),
}));

export const partiesRelations = relations(parties, ({ one, many }) => ({
  participants: many(partyParticipants),
  scores: many(scores),
  game: one(games, {
    fields: [parties.gameId],
    references: [games.id],
  }),
  user: one(users, {
    fields: [parties.hostId],
    references: [users.id],
  }),
}));

export const organizationMembersRelations = relations(organizationMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationMembers.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [organizationMembers.userId],
    references: [users.id],
  }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  organizationMembers: many(organizationMembers),
  projects: many(projects),
  themes: many(themes),
  themeAssets: many(themeAssets),
}));

export const quizzesRelations = relations(quizzes, ({ one, many }) => ({
  game: one(games, {
    fields: [quizzes.gameId],
    references: [games.id],
  }),
  questions: many(questions),
}));

export const gamesRelations = relations(games, ({ one, many }) => ({
  quizzes: many(quizzes),
  predictions: many(predictions),
  project: one(projects, {
    fields: [games.projectId],
    references: [projects.id],
  }),
  parties: many(parties),
}));

export const questionAnswersRelations = relations(questionAnswers, ({ one }) => ({
  question: one(questions, {
    fields: [questionAnswers.questionId],
    references: [questions.id],
  }),
}));

export const questionsRelations = relations(questions, ({ one, many }) => ({
  questionAnswers: many(questionAnswers),
  quiz: one(quizzes, {
    fields: [questions.quizId],
    references: [quizzes.id],
  }),
  media: one(media, {
    fields: [questions.legacyQuestionMediaId],
    references: [media.id],
  }),
  mediaAsset: one(mediaAssets, {
    fields: [questions.mediaAssetId],
    references: [mediaAssets.id],
  }),
}));

export const predictionsRelations = relations(predictions, ({ one, many }) => ({
  game: one(games, {
    fields: [predictions.gameId],
    references: [games.id],
  }),
  predictionPrompts: many(predictionPrompts),
}));

export const predictionPromptsRelations = relations(predictionPrompts, ({ one, many }) => ({
  prediction: one(predictions, {
    fields: [predictionPrompts.predictionId],
    references: [predictions.id],
  }),
  predictionOptions: many(predictionOptions),
}));

export const predictionOptionsRelations = relations(predictionOptions, ({ one }) => ({
  predictionPrompt: one(predictionPrompts, {
    fields: [predictionOptions.promptId],
    references: [predictionPrompts.id],
  }),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ many }) => ({
  questions: many(questions),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  games: many(games),
  organization: one(organizations, {
    fields: [projects.organizationId],
    references: [organizations.id],
  }),
}));

export const themesRelations = relations(themes, ({ one }) => ({
  organization: one(organizations, {
    fields: [themes.organizationId],
    references: [organizations.id],
  }),
}));

export const themeAssetsRelations = relations(themeAssets, ({ one }) => ({
  organization: one(organizations, {
    fields: [themeAssets.organizationId],
    references: [organizations.id],
  }),
  media: one(media, {
    fields: [themeAssets.mediaId],
    references: [media.id],
  }),
}));

export const partyParticipantsRelations = relations(partyParticipants, ({ one, many }) => ({
  party: one(parties, { fields: [partyParticipants.partyId], references: [parties.id] }),
  user: one(users, { fields: [partyParticipants.userId], references: [users.id] }),
  scores: many(scores),
}));
export const roundExecutionsRelations = relations(roundExecutions, ({ many }) => ({ scores: many(scores) }));
export const authSessionsRelations = relations(authSessions, ({ one }) => ({
  user: one(users, { fields: [authSessions.userId], references: [users.id] }),
}));
export const authAccountsRelations = relations(authAccounts, ({ one }) => ({
  user: one(users, { fields: [authAccounts.userId], references: [users.id] }),
}));
