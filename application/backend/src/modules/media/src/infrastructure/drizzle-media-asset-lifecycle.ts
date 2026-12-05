import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { mediaAssets, partyMediaAssets } from '@pleey/backend-database/schema';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { and, eq, gt, notExists } from 'drizzle-orm';
import type { StoredMediaAsset } from '../domain/entities/stored-media-asset.js';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../domain/enums/media-error-code.enum.js';
import { MEDIA_RETENTION_MS } from './media-lifecycle.js';

@Injectable()
export class DrizzleMediaAssetLifecycle {
  async attach(transaction: DatabaseTransaction, asset: StoredMediaAsset): Promise<void> {
    const updated = await transaction
      .update(mediaAssets)
      .set({ status: 'ready', deleteAfter: null })
      .where(
        and(eq(mediaAssets.id, asset.id), eq(mediaAssets.status, 'pending'), gt(mediaAssets.deleteAfter, new Date())),
      )
      .returning({ id: mediaAssets.id });
    if (updated.length !== 1)
      throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], {
        assetId: asset.id,
        reason: 'assetLeaseExpired',
      });
  }

  async retire(transaction: DatabaseTransaction, assetId: string): Promise<void> {
    await transaction
      .update(mediaAssets)
      .set({ status: 'retired', deleteAfter: new Date(Date.now() + MEDIA_RETENTION_MS) })
      .where(
        and(
          eq(mediaAssets.id, assetId),
          eq(mediaAssets.status, 'ready'),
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
