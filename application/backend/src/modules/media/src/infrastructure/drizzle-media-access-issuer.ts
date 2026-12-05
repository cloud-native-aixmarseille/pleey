import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DatabaseMediaAssetStatus, mediaAssets } from '@pleey/backend-database/schema';
import { createDomainError } from '@pleey/backend-primitives/errors';
import { type MediaAccessGrant, MediaDeliveryUrls } from '@pleey/domain/media';
import { and, eq } from 'drizzle-orm';
import { MEDIA_ERROR_DEFINITIONS, MediaErrorCode } from '../domain/enums/media-error-code.enum.js';
import { MediaAccessIssuer } from '../domain/ports/media-access-issuer.port.js';
import { MEDIA_ACCESS_TTL_SECONDS } from './media-config.token.js';

/** Caller use cases authorize the specific authoring or played-content reference before issuing a grant. */
@Injectable()
export class DrizzleMediaAccessIssuer extends MediaAccessIssuer {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(MEDIA_ACCESS_TTL_SECONDS) private readonly lifetimeSeconds: number,
    private readonly urls: MediaDeliveryUrls,
  ) {
    super();
  }

  async issue(assetId: string, partyId?: string): Promise<MediaAccessGrant> {
    const [asset] = await this.database
      .select({ id: mediaAssets.id, mimeType: mediaAssets.mimeType, objectKey: mediaAssets.objectKey })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.status, DatabaseMediaAssetStatus.READY)))
      .limit(1);
    if (!asset) throw createDomainError(MEDIA_ERROR_DEFINITIONS[MediaErrorCode.MEDIA_UNAVAILABLE], { assetId });
    return {
      id: asset.id,
      mimeType: asset.mimeType,
      uri: this.urls.asset(asset.id, partyId),
      expiresAt: new Date(Date.now() + this.lifetimeSeconds * 1000).toISOString(),
    };
  }
}
