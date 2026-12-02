import { Inject, Injectable } from '@nestjs/common';
import { type UserId } from '@pleey/domain/identity';
import type { PartyId, PartyPlayerIdentity } from '@pleey/domain/party';
import { PartyPlayerKind } from '@pleey/domain/party';
import { PartyNotFoundError } from '../../../domain/errors/index.js';
import type { HostPartyObservation } from '../../../domain/host/entities/host-party-observation.js';
import {
  PartyPlayerSessionRegistry,
  PartyPlayerSessionRegistryProvider,
} from '../../../domain/player/services/party-player-session-registry.js';
import { PartyObservationPolicy } from '../../../domain/shared/services/party-observation-policy.js';

export interface PartyObservationActor {
  readonly userId?: UserId;
  readonly participant?: {
    readonly partyId: PartyId;
    readonly identity: PartyPlayerIdentity;
    readonly sessionId: string;
  };
}

@Injectable()
export class PartyObservationAccessService {
  constructor(
    @Inject(PartyPlayerSessionRegistryProvider) private readonly sessions: PartyPlayerSessionRegistry,
    @Inject(PartyObservationPolicy) private readonly policy: PartyObservationPolicy,
  ) {}

  canObserve(observation: HostPartyObservation, actor: PartyObservationActor): boolean {
    const isVerifiedParticipant =
      observation.players.some(
        ({ identity }) =>
          identity.kind === PartyPlayerKind.USER && actor.userId !== undefined && identity.userId === actor.userId,
      ) || this.verifiedPlayerIdentity(observation, actor) !== null;
    return this.policy.decide({
      isPrivate: observation.isPrivate,
      isHost: actor.userId !== undefined && actor.userId === observation.host.userId,
      isVerifiedParticipant,
    }).allowed;
  }

  verifiedPlayerIdentity(observation: HostPartyObservation, actor: PartyObservationActor): PartyPlayerIdentity | null {
    const participant = actor.participant;
    if (
      participant?.partyId !== observation.partyId ||
      !this.sessions.isCurrentSession(observation.partyId, participant.identity, participant.sessionId)
    )
      return null;
    return (
      observation.players.find(({ identity }) => {
        if (identity.kind === PartyPlayerKind.USER)
          return (
            actor.userId !== undefined &&
            identity.userId === actor.userId &&
            participant.identity.kind === PartyPlayerKind.USER &&
            participant.identity.userId === identity.userId
          );
        return participant.identity.kind === PartyPlayerKind.GUEST && participant.identity.guestId === identity.guestId;
      })?.identity ?? null
    );
  }

  assertCanObserve(observation: HostPartyObservation, actor: PartyObservationActor): void {
    if (!this.canObserve(observation, actor)) throw new PartyNotFoundError({ partyId: observation.partyId });
  }
}
