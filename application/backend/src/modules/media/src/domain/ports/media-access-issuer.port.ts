import type { MediaAccessGrant } from '@pleey/domain/media';

// Callers must authorize their audience before requesting a delivery grant.
export abstract class MediaAccessIssuer {
  abstract issue(assetId: string, partyId?: string): Promise<MediaAccessGrant>;
}
