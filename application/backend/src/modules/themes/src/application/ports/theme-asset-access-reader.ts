import type { UserId } from '@pleey/domain/identity';

interface ThemeAssetAccessFacts {
  readonly organizationMember: boolean;
  readonly partyAccess: boolean;
}
export abstract class ThemeAssetAccessReader {
  abstract read(assetId: string, userId: UserId): Promise<ThemeAssetAccessFacts | null>;
}
