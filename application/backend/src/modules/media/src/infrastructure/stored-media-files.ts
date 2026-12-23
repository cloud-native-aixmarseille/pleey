import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets } from '@pleey/backend-database/schema';
import { FileReadOperation, FileReference, FileStorage } from '@pleey/backend-file-storage/contracts';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { and, eq } from 'drizzle-orm';
import { type MediaFileDelivery, MediaFiles } from '../application/delivery/media-delivery.js';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../domain/enums/media-error-code.enum.js';
import { MEDIA_ACCESS_TTL_SECONDS } from './media-config.token.js';

@Injectable()
export class StoredMediaFiles extends MediaFiles {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(FileStorage) private readonly storage: FileStorage,
    @Inject(MEDIA_ACCESS_TTL_SECONDS) private readonly lifetimeSeconds: number,
  ) {
    super();
  }
  async open(assetId: string, operation: FileReadOperation): Promise<MediaFileDelivery> {
    const [asset] = await this.database
      .select({ reference: mediaAssets.objectKey, mimeType: mediaAssets.mimeType, size: mediaAssets.byteSize })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.status, DatabaseMediaAssetStatus.READY)))
      .limit(1);
    if (!asset) throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_NOT_FOUND], { assetId });
    const reference = new FileReference(asset.reference);
    const metadata = await this.storage.stat(reference);
    if (!metadata || metadata.size !== asset.size)
      throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], { assetId });
    const grant =
      operation === FileReadOperation.METADATA
        ? null
        : await this.storage.grant(reference, operation, this.lifetimeSeconds);
    return {
      size: asset.size,
      mimeType: asset.mimeType,
      grant,
      read: (range, signal) => this.storage.read(reference, { range, signal }),
    };
  }
}
