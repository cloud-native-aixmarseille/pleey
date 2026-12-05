import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets } from '@pleey/backend-database/schema';
import { and, eq, inArray, not, sql } from 'drizzle-orm';
import { MEDIA_RETENTION, mediaDeletionDeadline } from '../domain/processing/media-retention-policy.js';
import { MediaAssetReferences } from './media-asset-references.js';
import { mediaAssetDatabaseStatus } from './media-asset-status.js';

@Injectable()
export class DrizzleMediaAssetLifecycle {
  constructor(private readonly references: MediaAssetReferences) {}
  async retire(transaction: DatabaseTransaction, assetId: string): Promise<void> {
    await transaction
      .update(mediaAssets)
      .set({ status: DatabaseMediaAssetStatus.RETIRED, deleteAfter: mediaDeletionDeadline(new Date()) })
      .where(
        and(
          eq(mediaAssets.id, assetId),
          inArray(
            mediaAssets.status,
            MEDIA_RETENTION.retireFrom.map((status) => mediaAssetDatabaseStatus[status]),
          ),
          not(this.references.exists(transaction, sql`${mediaAssets.id}`)),
        ),
      );
  }
}
