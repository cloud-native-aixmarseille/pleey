import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets, stagedFiles } from '@pleey/backend-database/schema';
import { FileReference } from '@pleey/backend-file-storage/contracts';
import { DrizzleFileStaging } from '@pleey/backend-file-storage/infrastructure';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, eq, inArray, lte, not, sql } from 'drizzle-orm';
import { MediaAssetMaintenance } from '../application/processing/media-asset-maintenance.js';
import { MEDIA_RETENTION } from '../domain/processing/media-retention-policy.js';
import { MediaAssetReferences } from './media-asset-references.js';
import { mediaAssetDatabaseStatus } from './media-asset-status.js';

@Injectable()
export class DrizzleMediaAssetMaintenance extends MediaAssetMaintenance {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly staging: DrizzleFileStaging,
    private readonly references: MediaAssetReferences,
  ) {
    super();
  }
  private unreferenced() {
    return not(this.references.exists(this.database, sql`${mediaAssets.id}`));
  }

  async retireUnreferenced(deleteAfter: Date, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const unreferenced = this.unreferenced();
    await this.database.transaction(async (transaction) => {
      const orphans = await transaction
        .select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(
          and(
            inArray(
              mediaAssets.status,
              MEDIA_RETENTION.retireFrom.map((status) => mediaAssetDatabaseStatus[status]),
            ),
            unreferenced,
          ),
        )
        .orderBy(mediaAssets.id)
        .limit(100)
        .for('update', { skipLocked: true });
      if (orphans.length)
        await transaction
          .update(mediaAssets)
          .set({ status: DatabaseMediaAssetStatus.RETIRED, deleteAfter })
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
  }

  async removeUnreferencedExpired(before: Date, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const unreferenced = this.unreferenced();
    await this.database.transaction(async (transaction) => {
      const expired = await transaction
        .select({ id: mediaAssets.id, objectKey: mediaAssets.objectKey })
        .from(mediaAssets)
        .where(
          and(
            inArray(
              mediaAssets.status,
              MEDIA_RETENTION.removeFrom.map((status) => mediaAssetDatabaseStatus[status]),
            ),
            lte(mediaAssets.deleteAfter, before),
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
