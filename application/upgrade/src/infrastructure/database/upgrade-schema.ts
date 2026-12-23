import { parties } from '@pleey/backend-database/schema';
import { ProcessingStatus } from '@pleey/domain/processing';
import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { LegacyMediaPurpose } from '../../domain/legacy-media-purpose.js';

export const mediaStorageMigrations = pgTable(
  'media_storage_migrations',
  {
    id: uuid().primaryKey(),
    sourceMediaId: uuid('source_media_id').notNull(),
    purpose: text().$type<LegacyMediaPurpose>().notNull(),
    status: text().$type<ProcessingStatus>().notNull().default(ProcessingStatus.QUEUED),
    sourceSha256: text('source_sha256'),
    failureCode: text('failure_code'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('media_storage_migrations_status_id_idx').on(table.status, table.id),
    check(
      'media_storage_migrations_status_check',
      sql`${table.status} IN ('queued', 'processing', 'succeeded', 'failed')`,
    ),
    check('media_storage_migrations_purpose_check', sql`${table.purpose} IN ('question', 'theme-asset')`),
  ],
);

/** Opaque prior-release facts retained outside the current party representation. */
export const archivedPartyContexts = pgTable('upgrade_party_contexts', {
  partyId: uuid('party_id')
    .primaryKey()
    .references(() => parties.id, { onDelete: 'cascade' }),
  context: jsonb().notNull(),
});
