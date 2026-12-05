import type { UserId } from '@pleey/domain/identity';
import type { PartyParticipantStatus } from '@pleey/domain/party';

interface ThemeAssetAccessFacts {
  readonly organizationMember: boolean;
  readonly hostingParty: boolean;
  readonly participation: readonly PartyParticipantStatus[];
}
export abstract class ThemeAssetAccessReader {
  abstract read(assetId: string, userId: UserId): Promise<ThemeAssetAccessFacts | null>;
}
