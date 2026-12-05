import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { mediaAssets } from '@pleey/backend-database/schema';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { Media } from '../domain/entities/media.js';
import type { StoredMediaAsset } from '../domain/entities/stored-media-asset.js';
import { MediaAssetPublisher } from '../domain/ports/media-asset-publisher.port.js';
import { MediaObjectStorage } from '../domain/ports/media-object-storage.port.js';
import { MediaProcessor } from '../domain/ports/media-processor.port.js';
import { MEDIA_PENDING_LIFETIME_MS } from './media-lifecycle.js';

@Injectable()
export class DrizzleMediaAssetPublisher extends MediaAssetPublisher {
  private readonly logger = new Logger(DrizzleMediaAssetPublisher.name);

  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(MediaProcessor) private readonly processor: MediaProcessor,
    @Inject(MediaObjectStorage) private readonly storage: MediaObjectStorage,
  ) {
    super();
  }

  async publish(media: Media): Promise<StoredMediaAsset> {
    const processed = await this.processor.process(media);
    const id = uuidv7();
    const objectKey = `quiz/${id}.${processed.extension}`;
    // Persist the expiring cleanup ledger before the external object write can become uncertain.
    const [asset] = await this.database
      .insert(mediaAssets)
      .values({
        id,
        objectKey,
        uri: this.storage.objectUri(objectKey),
        mimeType: processed.mimeType,
        byteSize: processed.content.length,
        width: processed.width,
        height: processed.height,
        durationSeconds: processed.durationSeconds,
        status: 'pending',
        deleteAfter: new Date(Date.now() + MEDIA_PENDING_LIFETIME_MS),
      })
      .returning();
    try {
      await this.storage.put(objectKey, processed);
      return { id: asset.id, mimeType: asset.mimeType, uri: asset.uri };
    } catch (error) {
      await this.discard(asset);
      throw error;
    }
  }

  async discard(asset: StoredMediaAsset): Promise<void> {
    try {
      // The update serializes with attachment; the ledger survives a possibly late PUT.
      const [claimed] = await this.database
        .update(mediaAssets)
        .set({ status: 'retired' })
        .where(and(eq(mediaAssets.id, asset.id), eq(mediaAssets.status, 'pending')))
        .returning({ objectKey: mediaAssets.objectKey });
      if (claimed) await this.storage.delete(claimed.objectKey);
    } catch {
      this.logger.warn(`Media cleanup will retry for asset ${asset.id}`);
    }
  }
}
