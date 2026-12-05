import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets, partyMediaAssets } from '@pleey/backend-database/schema';
import { and, eq, notExists } from 'drizzle-orm';
import { MEDIA_RETENTION_MS } from './media-lifecycle.js';

@Injectable()
export class DrizzleMediaAssetLifecycle {
  async retire(transaction: DatabaseTransaction, assetId: string): Promise<void> {
    await transaction
      .update(mediaAssets)
      .set({ status: DatabaseMediaAssetStatus.RETIRED, deleteAfter: new Date(Date.now() + MEDIA_RETENTION_MS) })
      .where(
        and(
          eq(mediaAssets.id, assetId),
          eq(mediaAssets.status, DatabaseMediaAssetStatus.READY),
          notExists(
            transaction
              .select({ id: partyMediaAssets.partyId })
              .from(partyMediaAssets)
              .where(eq(partyMediaAssets.mediaAssetId, assetId)),
          ),
        ),
      );
  }
}
