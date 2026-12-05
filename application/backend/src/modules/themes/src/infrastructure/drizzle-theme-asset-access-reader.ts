import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import {
  organizationMembers,
  organizations,
  parties,
  partyParticipants,
  themeAssets,
} from '@pleey/backend-database/schema';
import type { UserId } from '@pleey/domain/identity';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { ThemeAssetAccessReader } from '../application/ports/theme-asset-access-reader.js';

@Injectable()
export class DrizzleThemeAssetAccessReader extends ThemeAssetAccessReader {
  constructor(@InjectDrizzle() private readonly database: Database) {
    super();
  }
  async read(assetId: string, userId: UserId) {
    const [asset] = await this.database
      .select({ organizationId: themeAssets.organizationId })
      .from(themeAssets)
      .where(eq(themeAssets.id, assetId))
      .limit(1);
    if (!asset) return null;
    const themeReference = and(
      isNull(parties.deletedAt),
      or(
        sql`${parties.themeDocument} #>> '{overrides,assets,logoAssetId}' = ${assetId}`,
        sql`${parties.themeDocument} #>> '{overrides,assets,backgroundAssetId}' = ${assetId}`,
      ),
    );
    const [[member], [host], participation] = await Promise.all([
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
      this.database
        .select({ id: parties.id })
        .from(parties)
        .where(and(themeReference, eq(parties.hostId, userId)))
        .limit(1),
      this.database
        .selectDistinct({ status: partyParticipants.status })
        .from(partyParticipants)
        .innerJoin(parties, eq(parties.id, partyParticipants.partyId))
        .where(and(themeReference, eq(partyParticipants.userId, userId))),
    ]);
    return {
      organizationMember: Boolean(member),
      hostingParty: Boolean(host),
      participation: participation.map(({ status }) => status),
    };
  }
}
