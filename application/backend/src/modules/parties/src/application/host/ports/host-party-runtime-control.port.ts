import type { GameId } from '@pleey/domain/game';
import { type UserId } from '@pleey/domain/identity';
import type { PartyId, PartySettings, PartyStageId } from '@pleey/domain/party';
import { type PartyStatus } from '@pleey/domain/party';
import type { PartyRuntimeContext } from '../../../domain/shared/entities/party-runtime-context.js';
import type { HostPartyPlayerIdentity } from '../dto/host-party-player-control.dto.js';

export interface HostControlledPartyRuntime {
  readonly playerCount: number;
  readonly context: PartyRuntimeContext | null;
  readonly gameId: GameId;
  readonly hostUserId: UserId;
  readonly partyId: PartyId;
  readonly settings: PartySettings;
  readonly status: PartyStatus;
}

export interface SaveHostPartyRuntimeCommand {
  readonly context: PartyRuntimeContext | null;
  readonly partyId: PartyId;
  readonly resetPlayerProgress?: {
    readonly fromStageId: PartyStageId | null;
    readonly gameId: GameId;
    readonly partyId: PartyId;
    readonly settings: PartySettings;
  };
  readonly status: PartyStatus;
}

export interface RemoveHostPartyPlayerCommand {
  readonly partyId: PartyId;
  readonly playerIdentity: HostPartyPlayerIdentity;
}

export abstract class HostPartyRuntimeControlPort {
  abstract findPartyRuntimeByPartyId(partyId: PartyId): Promise<HostControlledPartyRuntime | null>;

  abstract removePartyPlayer(command: RemoveHostPartyPlayerCommand): Promise<boolean>;

  abstract savePartyRuntime(command: SaveHostPartyRuntimeCommand): Promise<void>;
}
