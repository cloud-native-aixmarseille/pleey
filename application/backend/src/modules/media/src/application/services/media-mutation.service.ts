import { Inject, Injectable } from '@nestjs/common';
import { type Capabilities, CapabilitiesProvider } from '@pleey/backend-capabilities/contracts';
import { Capability } from '@pleey/domain/capabilities';
import type { Media } from '../../domain/entities/media.js';
import type { StoredMediaAsset } from '../../domain/entities/stored-media-asset.js';
import { MediaAssetPublisher } from '../../domain/ports/media-asset-publisher.port.js';

@Injectable()
export class MediaMutationService {
  constructor(
    @Inject(MediaAssetPublisher) private readonly publisher: MediaAssetPublisher,
    @Inject(CapabilitiesProvider) private readonly capabilities: Capabilities,
  ) {}

  async persist<T>(
    media: Media | null | undefined,
    save: (asset: StoredMediaAsset | null | undefined) => Promise<T>,
  ): Promise<T> {
    if (media) this.capabilities.require(Capability.MEDIA);
    const asset = media ? await this.publisher.publish(media) : media;
    try {
      return await save(asset);
    } catch (error) {
      // The publisher durably records cleanup before attempting object deletion.
      // Its pending lease also covers process crashes and database outages.
      if (asset) await this.publisher.discard(asset);
      throw error;
    }
  }
}
