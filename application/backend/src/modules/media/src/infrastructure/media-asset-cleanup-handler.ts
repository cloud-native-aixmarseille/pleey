import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { games, mediaAssets, partyMediaAssets, questions, quizzes } from '@pleey/backend-database/schema';
import { and, asc, eq, inArray, isNull, lte, notExists } from 'drizzle-orm';
import { MediaObjectStorage } from '../domain/ports/media-object-storage.port.js';
import { MEDIA_CLEANUP_INTERVAL_MS, MEDIA_RETENTION_MS } from './media-lifecycle.js';

/** Ordinary pg-boss work. Scheduling, retries and shutdown belong to the native job runtime. */
@Injectable()
export class MediaAssetCleanupHandler {
  private readonly logger = new Logger(MediaAssetCleanupHandler.name);
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(MediaObjectStorage) private readonly storage: MediaObjectStorage,
  ) {}

  async sweep(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const notPlayed = notExists(
      this.database
        .select({ id: partyMediaAssets.partyId })
        .from(partyMediaAssets)
        .where(eq(partyMediaAssets.mediaAssetId, mediaAssets.id)),
    );
    const orphaned = and(
      eq(mediaAssets.status, 'ready'),
      notPlayed,
      notExists(
        this.database
          .select({ id: questions.id })
          .from(questions)
          .innerJoin(quizzes, eq(questions.quizId, quizzes.id))
          .innerJoin(games, eq(quizzes.gameId, games.id))
          .where(
            and(
              eq(questions.mediaAssetId, mediaAssets.id),
              isNull(questions.deletedAt),
              isNull(quizzes.deletedAt),
              isNull(games.deletedAt),
            ),
          ),
      ),
    );
    const orphans = await this.database
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(orphaned)
      .orderBy(asc(mediaAssets.id))
      .limit(100);
    if (orphans.length)
      await this.database
        .update(mediaAssets)
        .set({ status: 'retired', deleteAfter: new Date(Date.now() + MEDIA_RETENTION_MS) })
        .where(
          and(
            orphaned,
            inArray(
              mediaAssets.id,
              orphans.map(({ id }) => id),
            ),
          ),
        );

    const now = new Date();
    const expired = await this.database
      .select({ id: mediaAssets.id, objectKey: mediaAssets.objectKey, status: mediaAssets.status })
      .from(mediaAssets)
      .where(
        and(
          inArray(mediaAssets.status, ['pending', 'retired', 'deleting']),
          lte(mediaAssets.deleteAfter, now),
          notPlayed,
        ),
      )
      .orderBy(asc(mediaAssets.deleteAfter), asc(mediaAssets.id))
      .limit(100);
    for (const asset of expired) {
      signal?.throwIfAborted();
      const retryAt = new Date(Date.now() + MEDIA_CLEANUP_INTERVAL_MS);
      const [claimed] = await this.database
        .update(mediaAssets)
        .set({ status: 'deleting', deleteAfter: retryAt })
        .where(
          and(
            eq(mediaAssets.id, asset.id),
            eq(mediaAssets.status, asset.status),
            lte(mediaAssets.deleteAfter, now),
            notPlayed,
          ),
        )
        .returning({ id: mediaAssets.id });
      if (!claimed) continue;
      try {
        await this.storage.delete(asset.objectKey);
        await this.database
          .delete(mediaAssets)
          .where(
            and(
              eq(mediaAssets.id, asset.id),
              eq(mediaAssets.status, 'deleting'),
              eq(mediaAssets.deleteAfter, retryAt),
              notPlayed,
            ),
          );
      } catch {
        this.logger.warn(`Media asset deletion will retry for asset ${asset.id}`);
      }
    }
  }
}
