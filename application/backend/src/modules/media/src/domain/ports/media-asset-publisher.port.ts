import type { Media } from '../entities/media.js';
import type { StoredMediaAsset } from '../entities/stored-media-asset.js';

export abstract class MediaAssetPublisher {
  abstract publish(media: Media): Promise<StoredMediaAsset>;
  abstract discard(asset: StoredMediaAsset): Promise<void>;
}
