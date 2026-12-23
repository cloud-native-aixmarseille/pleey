import { Inject, Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { organizationMembers, organizations, themeAssets } from '@pleey/backend-database/schema';
import type { UserId } from '@pleey/domain/identity';
import { and, eq, isNull } from 'drizzle-orm';
import { ThemeAssetAccessReader } from '../application/ports/theme-asset-access-reader.js';
import { ThemePartyAssetAccess } from '../application/ports/theme-party-asset-access.js';

@Injectable()
export class DrizzleThemeAssetAccessReader extends ThemeAssetAccessReader {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    @Inject(ThemePartyAssetAccess) private readonly parties: ThemePartyAssetAccess,
  ) {
    super();
  }
  async read(assetId: string, userId: UserId) {
    const [asset] = await this.database
      .select({ organizationId: themeAssets.organizationId })
      .from(themeAssets)
      .where(eq(themeAssets.id, assetId))
      .limit(1);
    if (!asset) return null;
    const [[member], partyAccess] = await Promise.all([
      this.database
        .select({ id: organizationMembers.id })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
        .where(
          and(
            eq(organizationMembers.organizationId, asset.organizationId),
            eq(organizationMembers.userId, userId),
            isNull(organizationMembers.deletedAt),
            isNull(organizations.deletedAt),
          ),
        )
        .limit(1),
      this.parties.allowed(assetId, userId),
    ]);
    return {
      organizationMember: Boolean(member),
      partyAccess,
    };
  }
}
