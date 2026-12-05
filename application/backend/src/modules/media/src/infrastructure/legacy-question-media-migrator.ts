import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { media, parties, questions, themeAssets, users } from '@pleey/backend-database/schema';
import { and, asc, eq, notExists, sql } from 'drizzle-orm';
import { Media } from '../domain/entities/media.js';
import { MediaAssetPublisher } from '../domain/ports/media-asset-publisher.port.js';
import { DrizzleMediaAssetLifecycle } from './drizzle-media-asset-lifecycle.js';

@Injectable()
export class LegacyQuestionMediaMigrator implements OnModuleInit {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(MediaAssetPublisher) private readonly publisher: MediaAssetPublisher,
    private readonly lifecycle: DrizzleMediaAssetLifecycle,
  ) {}

  async onModuleInit(): Promise<void> {
    for (;;) {
      const records = await this.database
        .select({ id: questions.id, legacy: media })
        .from(questions)
        .innerJoin(media, eq(questions.legacyQuestionMediaId, media.id))
        .orderBy(asc(questions.id))
        .limit(10);
      if (!records.length) return;
      for (const { id, legacy } of records) {
        const asset = await this.publisher.publish(new Media(null, legacy.mimeType, Buffer.from(legacy.content)));
        try {
          const attached = await this.database.transaction(async (transaction) => {
            const [current] = await transaction
              .select({ legacyId: questions.legacyQuestionMediaId, assetId: questions.mediaAssetId })
              .from(questions)
              .where(eq(questions.id, id))
              .for('update');
            if (!current || current.legacyId !== legacy.id) return false;
            if (!current.assetId) await this.lifecycle.attach(transaction, asset);
            await transaction
              .update(questions)
              .set({ legacyQuestionMediaId: null, mediaAssetId: current.assetId ?? asset.id })
              .where(eq(questions.id, id));
            await transaction.delete(media).where(
              and(
                eq(media.id, legacy.id),
                notExists(transaction.select({ id: users.id }).from(users).where(eq(users.avatarMediaId, legacy.id))),
                notExists(
                  transaction
                    .select({ id: questions.id })
                    .from(questions)
                    .where(eq(questions.legacyQuestionMediaId, legacy.id)),
                ),
                notExists(
                  transaction
                    .select({ id: parties.id })
                    .from(parties)
                    .where(
                      sql`${parties.playedContent} @> ${JSON.stringify({ stages: [{ media: { legacyId: legacy.id } }] })}::jsonb`,
                    ),
                ),
                notExists(
                  transaction
                    .select({ id: themeAssets.id })
                    .from(themeAssets)
                    .where(eq(themeAssets.mediaId, legacy.id)),
                ),
              ),
            );
            return !current.assetId;
          });
          if (!attached) await this.publisher.discard(asset);
        } catch (error) {
          await this.publisher.discard(asset);
          throw error;
        }
      }
    }
  }
}
