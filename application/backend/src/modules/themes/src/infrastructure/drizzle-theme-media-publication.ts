import { Inject, Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { themeAssets } from '@pleey/backend-database/schema';
import type { LockedMediaPublication, MediaPublication } from '@pleey/backend-media/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ThemeMediaTarget } from '@pleey/domain/theme';
import { ThemeMediaPolicy } from '../domain/services/theme-media-policy.js';
import { ThemeMediaAccess } from './theme-media-access.js';
@Injectable()
export class DrizzleThemeMediaPublication implements MediaPublication {
  readonly kind = ThemeMediaTarget.ASSET;
  constructor(
    @Inject(ThemeMediaAccess) private readonly access: ThemeMediaAccess,
    private readonly policy: ThemeMediaPolicy,
  ) {}
  get profile() {
    return this.policy.profile;
  }
  async lock(
    transaction: DatabaseTransaction,
    organizationId: string,
    userId: string,
    expectedOrganization = organizationId,
  ): Promise<LockedMediaPublication> {
    const access = await this.access.lock(transaction, expectedOrganization, userId);
    this.policy.assertAccess(access.managementAllowed, organizationId, expectedOrganization);
    return {
      organizationId,
      profile: this.policy.profile,
      reserve: async () => null,
      assertCurrent: () => undefined,
      publish: async (_submissionId, assetId, output) => {
        if (output.width === null || output.height === null)
          throw new OperationalError('MEDIA_OUTPUT_DIMENSIONS_MISSING');
        await transaction
          .insert(themeAssets)
          .values({ id: assetId, organizationId, mediaAssetId: assetId, width: output.width, height: output.height });
        return [];
      },
    };
  }
}
