import { PartyCommandKind } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';

export interface PartyParticipationCommand {
  readonly authority: PartyAuthority;
  readonly actor: PartyCommandActor;
  readonly commandId: string;
}
export interface PartyParticipationReceipt {
  readonly kind: PartyCommandKind.CONTROL | PartyCommandKind.LEAVE | PartyCommandKind.KICK;
  readonly commandId: string;
  readonly revision: number;
  readonly controllerGeneration?: number;
}
export interface PartyParticipationPersistence {
  takeControl(
    input: PartyParticipationCommand,
    expectedGeneration: number,
  ): Promise<{ receipt: PartyParticipationReceipt; replayed: boolean }>;
  leave(input: PartyParticipationCommand): Promise<{ receipt: PartyParticipationReceipt; replayed: boolean }>;
  kick(
    input: PartyParticipationCommand,
    participantId: string,
  ): Promise<{ receipt: PartyParticipationReceipt; replayed: boolean }>;
}
