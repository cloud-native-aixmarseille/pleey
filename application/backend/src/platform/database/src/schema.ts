import { IdentityTransferState } from '@pleey/domain/identity';
import { PartyParticipantStatus, PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { type ProcessingFailureLocation, ProcessingStatus } from '@pleey/domain/processing';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
  fromDriver: (value) => Buffer.from(value),
});

export const media = pgTable('media', {
  id: uuid().primaryKey().$defaultFn(uuidv7),
  mimeType: text('mime_type').notNull(),
  content: bytea('content').notNull(),
  createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
    .notNull()
    .$onUpdateFn(() => new Date()),
  deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
});

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    username: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text(),
    isAnonymous: boolean('is_anonymous').notNull().default(false),
    role: text().notNull().default('user'),
    banned: boolean().notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true, mode: 'date' }),
    avatarMediaId: uuid('avatar_media_id'),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    uniqueIndex('users_avatar_media_id_key').using('btree', table.avatarMediaId.asc().nullsLast()),
    uniqueIndex('users_username_key').using('btree', table.username.asc().nullsLast()),
    index('users_guest_cleanup_idx').on(table.createdAt, table.id).where(sql`${table.isAnonymous} = true`),
    foreignKey({
      columns: [table.avatarMediaId],
      foreignColumns: [media.id],
      name: 'users_avatar_media_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const scores = pgTable(
  'scores',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    partyId: uuid('party_id').notNull(),
    participantId: uuid('participant_id')
      .notNull()
      .references((): AnyPgColumn => partyParticipants.id, { onDelete: 'restrict' }),
    roundExecutionId: uuid('round_execution_id').references((): AnyPgColumn => roundExecutions.id, {
      onDelete: 'restrict',
    }),
    selectedActionId: uuid('selected_action_id'),
    outcome: text().notNull().default('unavailable'),
    scoringFacts: jsonb('scoring_facts'),
    context: jsonb(),
    points: integer().default(0).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    uniqueIndex('scores_round_participant_key').on(table.roundExecutionId, table.participantId),
    index('scores_participant_idx').on(table.participantId),
    check(
      'scores_outcome_check',
      sql`${table.outcome} IN ('correct', 'incorrect', 'unanswered', 'void', 'unavailable')`,
    ),
    foreignKey({
      columns: [table.partyId],
      foreignColumns: [parties.id],
      name: 'scores_party_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const organizationMembers = pgTable(
  'organization_members',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    organizationId: uuid('organization_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: text().default('member').notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    joinedAt: timestamp('joined_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    uniqueIndex('organization_members_organization_id_user_id_key').using(
      'btree',
      table.organizationId.asc().nullsLast(),
      table.userId.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'organization_members_organization_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'organization_members_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const quizzes = pgTable(
  'quizzes',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    gameId: uuid('game_id').notNull(),
  },
  (table) => [
    uniqueIndex('quizzes_game_id_key').using('btree', table.gameId.asc().nullsLast()),
    foreignKey({
      columns: [table.gameId],
      foreignColumns: [games.id],
      name: 'quizzes_game_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const questionAnswers = pgTable(
  'question_answers',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    questionId: uuid('question_id').notNull(),
    text: text('answer_text'),
    position: integer().default(0).notNull(),
    isCorrect: boolean('is_correct').default(false).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    uniqueIndex('question_answers_question_id_position_key').using(
      'btree',
      table.questionId.asc().nullsLast(),
      table.position.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.questionId],
      foreignColumns: [questions.id],
      name: 'question_answers_question_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const predictions = pgTable(
  'predictions',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    gameId: uuid('game_id').notNull(),
  },
  (table) => [
    uniqueIndex('predictions_game_id_key').using('btree', table.gameId.asc().nullsLast()),
    foreignKey({
      columns: [table.gameId],
      foreignColumns: [games.id],
      name: 'predictions_game_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const predictionPrompts = pgTable(
  'prediction_prompts',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    predictionId: uuid('prediction_id').notNull(),
    position: integer().notNull(),
    promptText: text('prompt_text').notNull(),
    timeLimit: integer('time_limit').default(20),
    points: integer().default(1000).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    check('prediction_prompts_time_limit_check', sql`${table.timeLimit} IS NULL OR ${table.timeLimit} >= 5`),
    check('prediction_prompts_points_check', sql`${table.points} >= 0`),
    uniqueIndex('prediction_prompts_prediction_id_position_key')
      .on(table.predictionId, table.position)
      .where(sql`${table.deletedAt} IS NULL`),
    foreignKey({
      columns: [table.predictionId],
      foreignColumns: [predictions.id],
      name: 'prediction_prompts_prediction_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const predictionOptions = pgTable(
  'prediction_options',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    promptId: uuid('prompt_id').notNull(),
    text: text('option_text'),
    position: integer().default(0).notNull(),
    isCorrect: boolean('is_correct').default(false).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    uniqueIndex('prediction_options_prompt_id_position_key').using(
      'btree',
      table.promptId.asc().nullsLast(),
      table.position.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.promptId],
      foreignColumns: [predictionPrompts.id],
      name: 'prediction_options_prompt_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const questions = pgTable(
  'questions',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    quizId: uuid('quiz_id').notNull(),
    position: integer().notNull(),
    questionText: text('question_text').notNull(),
    type: text().notNull(),
    timeLimit: integer('time_limit').default(20),
    points: integer().default(1000).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    mediaAssetId: uuid('media_asset_id'),
    mediaProcessingSubmissionId: uuid('media_processing_submission_id'),
  },
  (table) => [
    check('questions_time_limit_check', sql`${table.timeLimit} IS NULL OR ${table.timeLimit} >= 5`),
    check('questions_points_check', sql`${table.points} >= 0`),
    uniqueIndex('questions_media_asset_id_key').using('btree', table.mediaAssetId.asc().nullsLast()),
    uniqueIndex('questions_quiz_id_position_key')
      .on(table.quizId, table.position)
      .where(sql`${table.deletedAt} IS NULL`),
    foreignKey({
      columns: [table.quizId],
      foreignColumns: [quizzes.id],
      name: 'questions_quiz_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.mediaAssetId],
      foreignColumns: [mediaAssets.id],
      name: 'questions_media_asset_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const games = pgTable(
  'games',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    type: text().notNull(),
    title: text().notNull(),
    description: text(),
    projectId: uuid('project_id').notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId],
      foreignColumns: [projects.id],
      name: 'games_project_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    name: text().notNull(),
    description: text(),
    organizationId: uuid('organization_id').notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    defaultPartySettings: jsonb('default_party_settings'),
    defaultThemeId: text('default_theme_id'),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'projects_organization_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    check(
      'projects_default_theme_id_check',
      sql`(default_theme_id IS NULL) OR (default_theme_id = ANY (ARRAY['cyber-arcade'::text, 'solar-grid'::text])) OR (default_theme_id ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text)`,
    ),
  ],
);

export enum DatabaseMediaAssetStatus {
  PENDING = 'pending',
  READY = 'ready',
  RETIRED = 'retired',
  DELETING = 'deleting',
}

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    objectKey: text('object_key').notNull(),
    uri: text().notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    width: integer(),
    height: integer(),
    durationSeconds: doublePrecision('duration_seconds'),
    status: text().$type<DatabaseMediaAssetStatus>().notNull(),
    deleteAfter: timestamp('delete_after', { precision: 3, mode: 'date', withTimezone: true }),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index('media_assets_status_delete_after_id_idx').using(
      'btree',
      table.status.asc().nullsLast(),
      table.deleteAfter.asc().nullsLast(),
      table.id.asc().nullsLast(),
    ),
    unique('media_assets_object_key_key').on(table.objectKey),
    check(
      'media_assets_status_check',
      sql`status = ANY (ARRAY['pending'::text, 'ready'::text, 'retired'::text, 'deleting'::text])`,
    ),
  ],
);

export const organizations = pgTable(
  'organizations',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    name: text().notNull(),
    description: text(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    defaultPartySettings: jsonb('default_party_settings'),
    defaultThemeId: text('default_theme_id'),
  },
  () => [
    check(
      'organizations_default_theme_id_check',
      sql`(default_theme_id IS NULL) OR (default_theme_id = ANY (ARRAY['cyber-arcade'::text, 'solar-grid'::text])) OR (default_theme_id ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text)`,
    ),
  ],
);

export const themes = pgTable(
  'themes',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 80 }).notNull(),
    document: jsonb().notNull(),
    revision: integer().default(1).notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
  },
  (table) => [
    index('themes_organization_id_updated_at_id_idx').using(
      'btree',
      table.organizationId.asc().nullsLast(),
      table.updatedAt.asc().nullsLast(),
      table.id.asc().nullsLast(),
    ),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'themes_organization_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const themeAssets = pgTable(
  'theme_assets',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    organizationId: uuid('organization_id').notNull(),
    mediaAssetId: uuid('media_asset_id').references(() => mediaAssets.id, { onDelete: 'restrict' }),
    width: integer().notNull(),
    height: integer().notNull(),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index('theme_assets_organization_id_idx').using('btree', table.organizationId.asc().nullsLast()),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'theme_assets_organization_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export enum DatabasePartyStatus {
  WAITING = 'waiting',
  ACTIVE = 'active',
  PAUSED = 'paused',
  ENDED = 'ended',
}

export const parties = pgTable(
  'parties',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    gameId: uuid('game_id').notNull(),
    hostId: uuid('host_id').notNull(),
    pin: text().notNull(),
    status: text().$type<DatabasePartyStatus>().default(DatabasePartyStatus.WAITING).notNull(),
    playedContent: jsonb('played_content'),
    phase: text().$type<PartyRuntimePhase>().notNull().default(PartyRuntimePhase.LOBBY),
    currentRoundExecutionId: uuid('current_round_execution_id').references((): AnyPgColumn => roundExecutions.id, {
      onDelete: 'restrict',
    }),
    hostControllerId: text('host_controller_id'),
    hostControllerGeneration: bigint('host_controller_generation', { mode: 'number' }).notNull().default(0),
    isPrivate: boolean('is_private').notNull().default(false),
    passwordResetRequired: boolean('password_reset_required').notNull().default(false),
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'date' }),
    revision: bigint({ mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { precision: 3, mode: 'date', withTimezone: true })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3, mode: 'date', withTimezone: true })
      .notNull()
      .$onUpdateFn(() => new Date()),
    deletedAt: timestamp('deleted_at', { precision: 3, mode: 'date', withTimezone: true }),
    passwordHash: text('password_hash'),
    settings: jsonb().notNull(),
    themeDocument: jsonb('theme_document').notNull(),
  },
  (table) => [
    uniqueIndex('parties_pin_key').using('btree', table.pin.asc().nullsLast()),
    foreignKey({
      columns: [table.gameId],
      foreignColumns: [games.id],
      name: 'parties_game_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    foreignKey({
      columns: [table.hostId],
      foreignColumns: [users.id],
      name: 'parties_host_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('restrict'),
    check('parties_theme_document_check', sql`jsonb_typeof(theme_document) = 'object'::text`),
  ],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').primaryKey().$defaultFn(uuidv7),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date', precision: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date', precision: 3 })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by'),
  },
  (table) => [
    index('authSessions_userId_idx').on(table.userId),
    index('auth_sessions_user_expiry_idx').on(table.userId, table.expiresAt),
  ],
);

/** Durable media retention for immutable played content, independent of authoring edits. */
export const partyMediaAssets = pgTable(
  'party_media_assets',
  {
    partyId: uuid('party_id')
      .notNull()
      .references(() => parties.id, { onDelete: 'restrict' }),
    mediaAssetId: uuid('media_asset_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.partyId, table.mediaAssetId] }),
    index('party_media_assets_asset_idx').on(table.mediaAssetId),
  ],
);

export const authAccounts = pgTable(
  'auth_accounts',
  {
    id: uuid('id').primaryKey().$defaultFn(uuidv7),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true, mode: 'date', precision: 3 }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true, mode: 'date', precision: 3 }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date', precision: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date', precision: 3 })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('authAccounts_userId_idx').on(table.userId)],
);

export const authVerifications = pgTable(
  'auth_verifications',
  {
    id: uuid('id').primaryKey().$defaultFn(uuidv7),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date', precision: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date', precision: 3 }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date', precision: 3 })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('authVerifications_identifier_idx').on(table.identifier)],
);

export const authRateLimits = pgTable('auth_rate_limits', {
  id: uuid('id').primaryKey().$defaultFn(uuidv7),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

export const partyParticipants = pgTable(
  'party_participants',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    partyId: uuid('party_id')
      .notNull()
      .references((): AnyPgColumn => parties.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    displayName: text('display_name'),
    avatarSeed: text('avatar_seed'),
    originalIdentity: jsonb('original_identity'),
    status: text().$type<PartyParticipantStatus>().notNull().default(PartyParticipantStatus.ADMITTED),
    departureReason: text('departure_reason'),
    activePlayerClaim: boolean('active_player_claim').notNull().default(true),
    controllerId: text('controller_id'),
    controllerGeneration: bigint('controller_generation', { mode: 'number' }).notNull().default(0),
    admittedAt: timestamp('admitted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    departedAt: timestamp('departed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('party_participants_party_user_key').on(table.partyId, table.userId),
    uniqueIndex('party_participants_active_player_key').on(table.userId).where(sql`${table.activePlayerClaim} = true`),
    index('party_participants_party_idx').on(table.partyId, table.id),
    index('party_participants_user_idx').on(table.userId).where(sql`${table.userId} IS NOT NULL`),
    check('party_participants_status_check', sql`${table.status} IN ('ADMITTED', 'LEFT', 'KICKED', 'FINISHED')`),
    check(
      'party_participants_active_owner_check',
      sql`NOT ${table.activePlayerClaim} OR (${table.userId} IS NOT NULL AND ${table.status} = 'ADMITTED')`,
    ),
  ],
);

export const roundExecutions = pgTable(
  'round_executions',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    partyId: uuid('party_id')
      .notNull()
      .references((): AnyPgColumn => parties.id, { onDelete: 'restrict' }),
    stageId: uuid('stage_id').notNull(),
    stagePosition: integer('stage_position').notNull(),
    state: text().$type<PartyRoundState>().notNull(),
    readingEndsAt: timestamp('reading_ends_at', { withTimezone: true, mode: 'date' }),
    readingRemainingMs: integer('reading_remaining_ms'),
    openedAt: timestamp('opened_at', { withTimezone: true, mode: 'date' }),
    closesAt: timestamp('closes_at', { withTimezone: true, mode: 'date' }),
    remainingMs: integer('remaining_ms'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
    interruptedAt: timestamp('interrupted_at', { withTimezone: true, mode: 'date' }),
    scoringExcluded: boolean('scoring_excluded').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('round_executions_party_idx').on(table.partyId, table.createdAt, table.id),
    check('round_executions_state_check', sql`${table.state} IN ('READING', 'OPEN', 'CLOSED', 'INTERRUPTED')`),
    check('round_executions_remaining_check', sql`${table.remainingMs} IS NULL OR ${table.remainingMs} >= 0`),
    check(
      'round_executions_reading_remaining_check',
      sql`${table.readingRemainingMs} IS NULL OR ${table.readingRemainingMs} >= 0`,
    ),
  ],
);

export const partyCommandReceipts = pgTable(
  'party_command_receipts',
  {
    partyId: uuid('party_id')
      .notNull()
      .references((): AnyPgColumn => parties.id, { onDelete: 'restrict' }),
    actorScope: text('actor_scope').notNull(),
    commandId: uuid('command_id').notNull(),
    payloadHash: text('payload_hash').notNull(),
    outcome: jsonb().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.partyId, table.actorScope, table.commandId] })],
);

export const partyOwnership = pgTable(
  'party_ownership',
  {
    partyId: uuid('party_id')
      .primaryKey()
      .references((): AnyPgColumn => parties.id, { onDelete: 'restrict' }),
    workerInstanceId: uuid('worker_instance_id'),
    leaseToken: text('lease_token'),
    generation: bigint({ mode: 'number' }).notNull().default(0),
    recoveredGeneration: bigint('recovered_generation', { mode: 'number' }).notNull().default(0),
    transferId: uuid('transfer_id').references((): AnyPgColumn => partyTransfers.id, { onDelete: 'restrict' }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [index('party_ownership_expiry_idx').on(table.expiresAt)],
);

export const workerInstances = pgTable(
  'worker_instances',
  {
    id: uuid().primaryKey(),
    installationId: uuid('installation_id').notNull(),
    platformReference: text('platform_reference').notNull(),
    processId: text('process_id').notNull(),
    releaseId: text('release_id').notNull(),
    publicAddress: text('public_address').notNull(),
    generation: bigint({ mode: 'number' }).notNull().default(1),
    admission: text().notNull(),
    drainId: uuid('drain_id').references((): AnyPgColumn => workerDrains.id, { onDelete: 'restrict' }),
    routeReady: boolean('route_ready').notNull().default(false),
    registeredAt: timestamp('registered_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('worker_instances_installation_idx').on(table.installationId, table.id),
    index('worker_instances_reconciliation_idx')
      .on(table.installationId, table.id)
      .where(sql`${table.admission} <> 'RETIRED' OR ${table.routeReady}`),
    check(
      'worker_instances_generation_check',
      sql`${table.generation} > 0 AND ${table.generation} <= 9007199254740991`,
    ),
    check(
      'worker_instances_admission_check',
      sql`${table.admission} IN ('STARTING', 'SERVING', 'DRAINING', 'RETIRED')`,
    ),
  ],
);

export const workerDrains = pgTable(
  'worker_drains',
  {
    id: uuid().primaryKey(),
    installationId: uuid('installation_id').notNull(),
    workerInstanceId: uuid('worker_instance_id')
      .notNull()
      .references((): AnyPgColumn => workerInstances.id, { onDelete: 'restrict' }),
    generation: bigint({ mode: 'number' }).notNull(),
    state: text().notNull(),
    cancellationRequested: boolean('cancellation_requested').notNull().default(false),
    deferral: text(),
    coordinationStartedAt: timestamp('coordination_started_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('worker_drains_installation_idx').on(table.installationId, table.terminalAt),
    uniqueIndex('worker_drains_active_worker_key').on(table.workerInstanceId).where(sql`${table.terminalAt} IS NULL`),
    check(
      'worker_drains_state_check',
      sql`${table.state} IN ('REQUESTED', 'DRAINING', 'DEFERRED', 'CANCELED', 'COMPLETED')`,
    ),
  ],
);

export const partyTransfers = pgTable(
  'party_transfers',
  {
    id: uuid().primaryKey(),
    installationId: uuid('installation_id').notNull(),
    partyId: uuid('party_id')
      .notNull()
      .references((): AnyPgColumn => parties.id, { onDelete: 'restrict' }),
    drainId: uuid('drain_id').references((): AnyPgColumn => workerDrains.id, { onDelete: 'restrict' }),
    kind: text().notNull(),
    state: text().notNull(),
    sourceWorkerInstanceId: uuid('source_worker_instance_id').references((): AnyPgColumn => workerInstances.id, {
      onDelete: 'restrict',
    }),
    sourceRoomId: text('source_room_id'),
    destinationWorkerInstanceId: uuid('destination_worker_instance_id').references(
      (): AnyPgColumn => workerInstances.id,
      { onDelete: 'restrict' },
    ),
    destinationRoomId: text('destination_room_id'),
    destinationWorkerGeneration: bigint('destination_worker_generation', { mode: 'number' }),
    sourceGeneration: bigint('source_generation', { mode: 'number' }).notNull(),
    destinationGeneration: bigint('destination_generation', { mode: 'number' }),
    previouslyRunning: boolean('previously_running').notNull().default(false),
    controllers: jsonb().notNull().default([]),
    activatedAt: timestamp('activated_at', { withTimezone: true, mode: 'date' }),
    resumeAfter: timestamp('resume_after', { withTimezone: true, mode: 'date' }),
    sourceSettled: boolean('source_settled').notNull().default(false),
    coordinationStartedAt: timestamp('coordination_started_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('party_transfers_active_party_key').on(table.partyId).where(sql`${table.terminalAt} IS NULL`),
    index('party_transfers_drain_idx').on(table.drainId),
    index('party_transfers_party_generation_idx').on(table.partyId, table.destinationGeneration),
    index('party_transfers_reconciliation_idx').on(table.installationId, table.terminalAt, table.createdAt),
    check('party_transfers_kind_check', sql`${table.kind} IN ('HANDOVER', 'RECOVERY')`),
    check(
      'party_transfers_state_check',
      sql`${table.state} IN ('REQUESTED', 'PREPARED', 'FINISHING', 'TRANSFERRED', 'ACTIVE', 'COMPLETED', 'CANCELED')`,
    ),
    check(
      'party_transfers_different_workers_check',
      sql`${table.sourceWorkerInstanceId} IS NULL OR ${table.destinationWorkerInstanceId} IS NULL OR ${table.sourceWorkerInstanceId} <> ${table.destinationWorkerInstanceId}`,
    ),
  ],
);

export const identityTransfers = pgTable(
  'identity_transfers',
  {
    id: uuid().primaryKey().$defaultFn(uuidv7),
    sourceIdentityId: uuid('source_identity_id').notNull(),
    sourceUserId: uuid('source_user_id').references(() => users.id, { onDelete: 'restrict' }),
    sourceSessionId: uuid('source_session_id').notNull(),
    targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'restrict' }),
    targetSessionId: uuid('target_session_id'),
    participantId: uuid('participant_id').references((): AnyPgColumn => partyParticipants.id, { onDelete: 'restrict' }),
    state: text().$type<IdentityTransferState>().notNull().default(IdentityTransferState.PREPARED),
    generation: bigint({ mode: 'number' }).notNull().default(1),
    consent: jsonb(),
    committedEffects: jsonb('committed_effects').notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'date' }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('identity_transfers_source_idx').on(table.sourceUserId, table.state),
    index('identity_transfers_expiry_idx').on(table.expiresAt, table.state),
    uniqueIndex('identity_transfers_active_source_key')
      .on(table.sourceUserId)
      .where(sql`${table.state} IN ('PREPARED', 'VERIFIED', 'APPLYING', 'NEEDS_DECISION')`),
    check(
      'identity_transfers_state_check',
      sql`${table.state} IN ('PREPARED', 'VERIFIED', 'APPLYING', 'NEEDS_DECISION', 'COMPLETED', 'CANCELLED', 'CANCELLED_PARTIAL', 'EXPIRED', 'EXPIRED_PARTIAL', 'RESTORE_INVALIDATED', 'RESTORE_INVALIDATED_PARTIAL')`,
    ),
    check('identity_transfers_effects_check', sql`jsonb_typeof(${table.committedEffects}) = 'array'`),
    check(
      'identity_transfers_proof_check',
      sql`${table.state} NOT IN ('VERIFIED', 'APPLYING', 'NEEDS_DECISION') OR (${table.sourceUserId} IS NOT NULL AND ${table.targetUserId} IS NOT NULL AND ${table.targetSessionId} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL)`,
    ),
    check('identity_transfers_distinct_users_check', sql`${table.sourceUserId} <> ${table.targetUserId}`),
  ],
);

export const identityRetirements = pgTable('identity_retirements', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'restrict' }),
  operationId: uuid('operation_id').notNull().unique().$defaultFn(uuidv7),
  generation: bigint({ mode: 'number' }).notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const mailDeliveries = pgTable('mail_deliveries', {
  id: uuid().primaryKey().$defaultFn(uuidv7),
  verificationId: uuid('verification_id').notNull().unique(),
  userId: uuid('user_id').notNull(),
  recipient: text().notNull(),
  locale: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  deliveredAt: timestamp('delivered_at', { withTimezone: true, mode: 'date' }),
});

export const installationState = pgTable(
  'installation_state',
  {
    id: integer().primaryKey().default(1),
    dataReady: boolean('data_ready').notNull().default(false),
    administratorRevision: bigint('administrator_revision', { mode: 'number' }).notNull().default(0),
    authorityEpoch: uuid('authority_epoch').notNull().$defaultFn(uuidv7),
  },
  (table) => [check('installation_state_singleton', sql`${table.id} = 1`)],
);

// Native rate-limiter-flexible Drizzle counter contract. No account identifiers are stored in keys.
export const requestLimits = pgTable(
  'request_limits',
  {
    key: text('key').primaryKey(),
    points: integer('points').notNull(),
    expire: timestamp('expire', { withTimezone: true, mode: 'date' }),
  },
  (table) => [index('request_limits_expire_idx').on(table.expire)],
);

export enum FileStagingState {
  STAGING = 'staging',
  RETAINED = 'retained',
  DELETING = 'deleting',
  DELETED = 'deleted',
}

/** Technical upload ownership. Retained objects have no expiry while accepted work needs them. */
export const stagedFiles = pgTable(
  'staged_files',
  {
    reference: text().primaryKey(),
    state: text().$type<FileStagingState>().notNull().default(FileStagingState.STAGING),
    cleanupToken: uuid('cleanup_token'),
    size: integer(),
    sha256: text(),
    contentType: text('content_type').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('staged_files_cleanup_idx').on(table.state, table.expiresAt, table.reference),
    check('staged_files_state_check', sql`${table.state} IN ('staging', 'retained', 'deleting', 'deleted')`),
    check('staged_files_size_check', sql`${table.size} IS NULL OR ${table.size} >= 0`),
    check('staged_files_retention_check', sql`${table.state} <> 'retained' OR ${table.expiresAt} IS NULL`),
  ],
);

export const importSubmissions = pgTable(
  'import_submissions',
  {
    id: uuid().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    gameType: text('game_type').notNull(),
    title: text().notNull(),
    description: text(),
    fileName: text('file_name').notNull(),
    inputReference: text('input_reference')
      .notNull()
      .references(() => stagedFiles.reference, { onDelete: 'restrict' }),
    inputSha256: text('input_sha256').notNull(),
    semanticFingerprint: text('semantic_fingerprint').notNull(),
    status: text().$type<ProcessingStatus>().notNull().default(ProcessingStatus.QUEUED),
    resultGameId: uuid('result_game_id').references(() => games.id, { onDelete: 'restrict' }),
    resultDefinitionId: uuid('result_definition_id'),
    failureCode: text('failure_code'),
    failureDetails: jsonb('failure_details').$type<ProcessingFailureLocation>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('import_submissions_scope_idx').on(table.userId, table.projectId, table.createdAt),
    index('import_submissions_status_idx').on(table.status, table.createdAt),
    check('import_submissions_status_check', sql`${table.status} IN ('queued', 'processing', 'succeeded', 'failed')`),
    check('import_submissions_game_type_check', sql`${table.gameType} IN ('quiz', 'prediction')`),
    check(
      'import_submissions_result_check',
      sql`${table.status} <> 'succeeded' OR (${table.resultGameId} IS NOT NULL AND ${table.resultDefinitionId} IS NOT NULL)`,
    ),
  ],
);

export const mediaProcessingSubmissions = pgTable(
  'media_processing_submissions',
  {
    id: uuid().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    targetKind: text('target_kind').notNull(),
    targetId: uuid('target_id').notNull(),
    fileName: text('file_name').notNull(),
    inputReference: text('input_reference')
      .notNull()
      .references(() => stagedFiles.reference, { onDelete: 'restrict' }),
    inputSha256: text('input_sha256').notNull(),
    semanticFingerprint: text('semantic_fingerprint').notNull(),
    status: text().$type<ProcessingStatus>().notNull().default(ProcessingStatus.QUEUED),
    resultAssetId: uuid('result_asset_id'),
    failureCode: text('failure_code'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('media_processing_submissions_scope_idx').on(table.userId, table.organizationId, table.createdAt),
    index('media_processing_submissions_status_idx').on(table.status, table.createdAt),
    check(
      'media_processing_submissions_status_check',
      sql`${table.status} IN ('queued', 'processing', 'succeeded', 'failed')`,
    ),
    check(
      'media_processing_submissions_result_check',
      sql`${table.status} <> 'succeeded' OR ${table.resultAssetId} IS NOT NULL`,
    ),
  ],
);
