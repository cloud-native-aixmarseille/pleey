import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  DatabaseMediaAssetStatus,
  mediaAssets,
  partyMediaAssets,
  questions,
  stagedFiles,
  themeAssets,
} from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, inArray, lte, notExists } from 'drizzle-orm';
import { MEDIA_RETENTION_MS } from './media-lifecycle.js';

@Injectable()
export class MediaAssetCleanupHandler {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly staging: DrizzleFileStaging,
  ) {}
  async sweep(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const unreferenced = and(
      notExists(
        this.database.select({ id: questions.id }).from(questions).where(eq(questions.mediaAssetId, mediaAssets.id)),
      ),
      notExists(
        this.database
          .select({ id: themeAssets.id })
          .from(themeAssets)
          .where(eq(themeAssets.mediaAssetId, mediaAssets.id)),
      ),
      notExists(
        this.database
          .select({ id: partyMediaAssets.partyId })
          .from(partyMediaAssets)
          .where(eq(partyMediaAssets.mediaAssetId, mediaAssets.id)),
      ),
    );
    await this.database.transaction(async (transaction) => {
      const orphans = await transaction
        .select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.status, DatabaseMediaAssetStatus.READY), unreferenced))
        .orderBy(mediaAssets.id)
        .limit(100)
        .for('update', { skipLocked: true });
      if (orphans.length)
        await transaction
          .update(mediaAssets)
          .set({ status: DatabaseMediaAssetStatus.RETIRED, deleteAfter: new Date(Date.now() + MEDIA_RETENTION_MS) })
          .where(
            and(
              inArray(
                mediaAssets.id,
                orphans.map(({ id }) => id),
              ),
              unreferenced,
            ),
          );
    });
    await this.database.transaction(async (transaction) => {
      const expired = await transaction
        .select({ id: mediaAssets.id, objectKey: mediaAssets.objectKey })
        .from(mediaAssets)
        .where(
          and(
            inArray(mediaAssets.status, [
              DatabaseMediaAssetStatus.PENDING,
              DatabaseMediaAssetStatus.RETIRED,
              DatabaseMediaAssetStatus.DELETING,
            ]),
            lte(mediaAssets.deleteAfter, new Date()),
            unreferenced,
          ),
        )
        .orderBy(mediaAssets.deleteAfter, mediaAssets.id)
        .limit(100)
        .for('update', { skipLocked: true });
      for (const asset of expired) {
        signal?.throwIfAborted();
        const [file] = await transaction
          .select({ reference: stagedFiles.reference })
          .from(stagedFiles)
          .where(eq(stagedFiles.reference, asset.objectKey));
        if (!file) throw new OperationalError('MEDIA_STORAGE_LEDGER_MISSING');
        const removed = await transaction
          .delete(mediaAssets)
          .where(and(eq(mediaAssets.id, asset.id), unreferenced))
          .returning({ id: mediaAssets.id });
        if (removed.length) await this.staging.release(transaction, new FileReference(asset.objectKey));
      }
    });
  }
}
