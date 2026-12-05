import type { UserId } from '@pleey/domain/identity';
/** The party owner decides whether its captured asset is visible to this identity. */
export abstract class ThemePartyAssetAccess {
  abstract allowed(assetId: string, userId: UserId): Promise<boolean>;
}
