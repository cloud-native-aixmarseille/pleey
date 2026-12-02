import { type UserId } from '@pleey/domain/identity';
import type { PartyId } from '@pleey/domain/party';

export interface HostPartyControlDto {
  readonly hostUserId: UserId;
  readonly partyId: PartyId;
}
