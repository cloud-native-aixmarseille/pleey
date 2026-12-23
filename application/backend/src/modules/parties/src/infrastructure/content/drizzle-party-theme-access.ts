import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { parties, partyParticipants } from '@pleey/backend-database/schema';
import { ThemePartyAssetAccess } from '@pleey/backend-themes/api';
import type { UserId } from '@pleey/domain/identity';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { PartyVisibilityPolicy } from '../../domain/shared/services/party-visibility-policy.js';
@Injectable()
export class DrizzlePartyThemeAccess extends ThemePartyAssetAccess {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly policy: PartyVisibilityPolicy,
  ) {
    super();
  }
  async allowed(assetId: string, userId: UserId): Promise<boolean> {
    const reference = and(
      isNull(parties.deletedAt),
      or(
        sql`${parties.themeDocument} #>> '{overrides,assets,logoAssetId}' = ${assetId}`,
        sql`${parties.themeDocument} #>> '{overrides,assets,backgroundAssetId}' = ${assetId}`,
      ),
    );
    const [[host], participation] = await Promise.all([
      this.database
        .select({ id: parties.id })
        .from(parties)
        .where(and(reference, eq(parties.hostId, userId)))
        .limit(1),
      this.database
        .selectDistinct({ status: partyParticipants.status })
        .from(partyParticipants)
        .innerJoin(parties, eq(parties.id, partyParticipants.partyId))
        .where(and(reference, eq(partyParticipants.userId, userId))),
    ]);
    return this.policy.allowsCapturedAsset(
      Boolean(host),
      participation.map(({ status }) => status),
    );
  }
}
