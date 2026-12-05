import { createHash } from 'node:crypto';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  DatabaseMediaAssetStatus,
  media,
  mediaAssets,
  parties,
  partyMediaAssets,
  questions,
  stagedFiles,
  themeAssets,
  users,
} from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { Media, MediaOutputPolicy, type MediaProcessingOutput } from '@pleey/backend-media/contracts';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { MediaDeliveryUrls } from '@pleey/domain/media';
import { ProcessingStatus } from '@pleey/domain/processing';
import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import {
  MediaStorageMigration,
  MediaStorageMigrationFailure,
  MediaUpgradeSourceKind,
} from '../../application/media/media-storage-migration.js';
import { LegacyMediaPurpose } from '../../domain/legacy-media-purpose.js';
import { MediaUpgradePolicy } from '../../domain/media-upgrade-policy.js';
import { ReleaseUpgradeErrorCode } from '../../domain/release-upgrade-error-code.js';
import { legacyQuestions, legacyThemeAssets } from '../database/legacy-schema.js';
import { mediaStorageMigrations } from '../database/upgrade-schema.js';

/** Used only while the release command holds the installation's exclusive upgrade lock. */
export class DrizzleMediaStorageMigration extends MediaStorageMigration {
  constructor(
    private readonly database: Database,
    private readonly staging: DrizzleFileStaging,
    private readonly policy: MediaOutputPolicy,
    private readonly urls: MediaDeliveryUrls,
    private readonly upgradePolicy: MediaUpgradePolicy,
  ) {
    super();
  }

  private candidates() {
    return sql`(
      SELECT question_media_id AS id, question_media_id AS source_media_id, ${LegacyMediaPurpose.QUESTION}::text AS purpose
      FROM questions WHERE question_media_id IS NOT NULL
      UNION
      SELECT (stage -> 'media' ->> 'legacyId')::uuid, (stage -> 'media' ->> 'legacyId')::uuid, ${LegacyMediaPurpose.QUESTION}::text
      FROM parties CROSS JOIN LATERAL jsonb_array_elements(COALESCE(played_content -> 'stages', '[]'::jsonb)) stage
      WHERE stage -> 'media' ->> 'legacyId' IS NOT NULL
      UNION
      SELECT id, media_id, ${LegacyMediaPurpose.THEME_ASSET}::text FROM theme_assets WHERE media_id IS NOT NULL
    ) candidate`;
  }

  async reconcile(signal: AbortSignal): Promise<void> {
    for (;;) {
      signal.throwIfAborted();
      const created = await this.database.execute(sql`
        INSERT INTO media_storage_migrations (id, source_media_id, purpose)
        SELECT candidate.* FROM ${this.candidates()}
        WHERE NOT EXISTS (SELECT 1 FROM media_storage_migrations WHERE id = candidate.id)
        ORDER BY candidate.id LIMIT 50 ON CONFLICT DO NOTHING RETURNING id`);
      if (created.rows.length < 50) break;
    }
  }

  async pending(): Promise<readonly string[]> {
    const result = await this.database.execute<{ id: string }>(sql`
      SELECT id FROM ${this.candidates()} ORDER BY id LIMIT 50`);
    return result.rows.map(({ id }) => id);
  }

  async begin(id: string) {
    return this.database.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(mediaStorageMigrations)
        .where(eq(mediaStorageMigrations.id, id))
        .for('update');
      if (!row) throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_RECEIPT_MISSING);
      if (row.status === ProcessingStatus.SUCCEEDED) {
        const [published] = await transaction
          .select({ asset: mediaAssets, staged: stagedFiles })
          .from(mediaAssets)
          .innerJoin(stagedFiles, eq(stagedFiles.reference, mediaAssets.objectKey))
          .where(and(eq(mediaAssets.id, id), eq(mediaAssets.status, DatabaseMediaAssetStatus.READY)));
        if (!row.sourceSha256 || !published?.staged.sha256 || published.staged.size !== published.asset.byteSize)
          throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_OUTPUT_MISSING);
        const output: MediaProcessingOutput = {
          reference: new FileReference(published.asset.objectKey),
          sha256: published.staged.sha256,
          size: published.asset.byteSize,
          contentType: published.asset.mimeType,
          width: published.asset.width,
          height: published.asset.height,
          durationSeconds: published.asset.durationSeconds,
        };
        return {
          profile: this.upgradePolicy.profile(row.purpose),
          sourceSha256: row.sourceSha256,
          source: { kind: MediaUpgradeSourceKind.PUBLISHED as const, output },
        };
      }
      const source = await this.source(transaction, row.sourceMediaId, row.purpose);
      const sourceSha256 = createHash('sha256').update(source.content).digest('hex');
      await transaction
        .update(mediaStorageMigrations)
        .set({ status: ProcessingStatus.PROCESSING, sourceSha256, failureCode: null, completedAt: null })
        .where(eq(mediaStorageMigrations.id, id));
      return {
        profile: this.upgradePolicy.profile(row.purpose),
        sourceSha256,
        source: {
          kind: MediaUpgradeSourceKind.ORIGINAL as const,
          media: new Media(null, source.mimeType, Buffer.from(source.content)),
        },
      };
    });
  }

  async publish(id: string, sourceSha256: string, output: MediaProcessingOutput): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(mediaStorageMigrations)
        .where(eq(mediaStorageMigrations.id, id))
        .for('update');
      if (!row) throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_RECEIPT_MISSING);
      if (row.status !== ProcessingStatus.SUCCEEDED) {
        const source = await this.source(transaction, row.sourceMediaId, row.purpose);
        if (
          row.sourceSha256 !== sourceSha256 ||
          createHash('sha256').update(source.content).digest('hex') !== sourceSha256
        )
          throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_SOURCE_CHANGED);
        this.policy.assert(this.upgradePolicy.profile(row.purpose), output);
        await this.staging.retain(transaction, output);
        await transaction.insert(mediaAssets).values({
          id,
          objectKey: output.reference.value,
          uri: this.urls.asset(id),
          mimeType: output.contentType,
          byteSize: output.size,
          width: output.width,
          height: output.height,
          durationSeconds: output.durationSeconds,
          status: DatabaseMediaAssetStatus.READY,
        });
      }
      const [asset] = await transaction.select().from(mediaAssets).where(eq(mediaAssets.id, id));
      if (!asset || asset.status !== DatabaseMediaAssetStatus.READY)
        throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_OUTPUT_MISSING);
      if (row.purpose === LegacyMediaPurpose.QUESTION) {
        // Preserve the last usable media while a replacement is pending; never overwrite a ready replacement.
        await transaction
          .update(questions)
          .set({ mediaAssetId: id })
          .where(and(eq(legacyQuestions.mediaId, row.sourceMediaId), isNull(questions.mediaAssetId)));
        await transaction
          .update(legacyQuestions)
          .set({ mediaId: null })
          .where(eq(legacyQuestions.mediaId, row.sourceMediaId));
        const played = await transaction
          .select({ id: parties.id })
          .from(parties)
          .where(
            sql`${parties.playedContent} @> ${JSON.stringify({ stages: [{ media: { legacyId: row.sourceMediaId } }] })}::jsonb`,
          );
        if (played.length) {
          await transaction
            .insert(partyMediaAssets)
            .values(played.map((party) => ({ partyId: party.id, mediaAssetId: id })))
            .onConflictDoNothing();
          // Change only storage representation. Stage ordering, content, answers and scoring facts remain intact.
          await transaction.execute(sql`UPDATE parties SET played_content = jsonb_set(played_content, '{stages}', (
            SELECT jsonb_agg(CASE WHEN stage -> 'media' ->> 'legacyId' = ${row.sourceMediaId}
              THEN jsonb_set(stage, '{media}', ((stage -> 'media') - 'legacyId') || jsonb_build_object('id', ${id}::text, 'mimeType', ${asset.mimeType}::text, 'uri', ${asset.uri}::text))
              ELSE stage END ORDER BY ordinal)
            FROM jsonb_array_elements(played_content -> 'stages') WITH ORDINALITY AS entry(stage, ordinal)))
            WHERE id IN (${sql.join(
              played.map((party) => sql`${party.id}::uuid`),
              sql`, `,
            )})`);
        }
      } else {
        await transaction
          .update(themeAssets)
          .set({ mediaAssetId: id, width: asset.width ?? 0, height: asset.height ?? 0 })
          .where(
            and(
              eq(themeAssets.id, id),
              eq(legacyThemeAssets.mediaId, row.sourceMediaId),
              isNull(themeAssets.mediaAssetId),
            ),
          );
        await transaction
          .update(legacyThemeAssets)
          .set({ mediaId: null })
          .where(and(eq(legacyThemeAssets.id, id), eq(legacyThemeAssets.mediaId, row.sourceMediaId)));
      }
      await transaction
        .update(mediaStorageMigrations)
        .set({ status: ProcessingStatus.SUCCEEDED, failureCode: null, completedAt: new Date() })
        .where(eq(mediaStorageMigrations.id, id));
    });
    await this.removeCopiedOriginals();
  }

  async fail(id: string, reason: MediaStorageMigrationFailure): Promise<void> {
    await this.database
      .update(mediaStorageMigrations)
      .set({ status: ProcessingStatus.FAILED, failureCode: reason, completedAt: new Date() })
      .where(
        and(
          eq(mediaStorageMigrations.id, id),
          inArray(mediaStorageMigrations.status, [ProcessingStatus.QUEUED, ProcessingStatus.PROCESSING]),
        ),
      );
  }

  private async source(transaction: DatabaseTransaction, sourceId: string, purpose: LegacyMediaPurpose) {
    const [metadata] = await transaction
      .select({ size: sql<number>`octet_length(${media.content})`, mimeType: media.mimeType })
      .from(media)
      .where(eq(media.id, sourceId))
      .for('share');
    this.policy.assertSource(this.upgradePolicy.profile(purpose), metadata?.mimeType ?? '', metadata?.size ?? 0);
    const [source] = await transaction
      .select({ content: media.content, mimeType: media.mimeType })
      .from(media)
      .where(eq(media.id, sourceId));
    if (!source) throw new OperationalError(ReleaseUpgradeErrorCode.MEDIA_MIGRATION_SOURCE_MISSING);
    return source;
  }

  private async removeCopiedOriginals(): Promise<void> {
    const unused = and(
      notExists(this.database.select({ id: users.id }).from(users).where(eq(users.avatarMediaId, media.id))),
      notExists(
        this.database
          .select({ id: legacyQuestions.id })
          .from(legacyQuestions)
          .where(eq(legacyQuestions.mediaId, media.id)),
      ),
      notExists(
        this.database
          .select({ id: legacyThemeAssets.id })
          .from(legacyThemeAssets)
          .where(eq(legacyThemeAssets.mediaId, media.id)),
      ),
      notExists(
        this.database
          .select({ id: parties.id })
          .from(parties)
          .where(
            sql`${parties.playedContent} @> jsonb_build_object('stages', jsonb_build_array(jsonb_build_object('media', jsonb_build_object('legacyId', ${media.id}::text))))`,
          ),
      ),
      notExists(
        this.database
          .select({ id: mediaStorageMigrations.id })
          .from(mediaStorageMigrations)
          .where(
            and(
              eq(mediaStorageMigrations.sourceMediaId, media.id),
              inArray(mediaStorageMigrations.status, [
                ProcessingStatus.QUEUED,
                ProcessingStatus.PROCESSING,
                ProcessingStatus.FAILED,
              ]),
            ),
          ),
      ),
    );
    const copied = await this.database
      .select({ sourceId: mediaStorageMigrations.sourceMediaId })
      .from(mediaStorageMigrations)
      .innerJoin(media, eq(media.id, mediaStorageMigrations.sourceMediaId))
      .where(and(eq(mediaStorageMigrations.status, ProcessingStatus.SUCCEEDED), unused))
      .orderBy(mediaStorageMigrations.id)
      .limit(50);
    if (copied.length)
      await this.database.delete(media).where(
        and(
          inArray(
            media.id,
            copied.map(({ sourceId }) => sourceId),
          ),
          unused,
        ),
      );
  }
}
