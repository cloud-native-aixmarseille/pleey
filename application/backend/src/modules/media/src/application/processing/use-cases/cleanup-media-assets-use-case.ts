import { Inject, Injectable } from '@nestjs/common';
import { mediaDeletionDeadline } from '../../../domain/processing/media-retention-policy.js';
import { MediaAssetMaintenance } from '../media-asset-maintenance.js';

@Injectable()
export class CleanupMediaAssetsUseCase {
  constructor(@Inject(MediaAssetMaintenance) private readonly maintenance: MediaAssetMaintenance) {}

  async execute(signal?: AbortSignal): Promise<void> {
    const now = new Date();
    await this.maintenance.retireUnreferenced(mediaDeletionDeadline(now), signal);
    await this.maintenance.removeUnreferencedExpired(now, signal);
  }
}
