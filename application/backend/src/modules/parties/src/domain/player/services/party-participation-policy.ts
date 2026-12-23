import { PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import type { PartyCommandActor } from '../../shared/entities/party-command-actor.js';
import type { ParticipantControllerFacts, PartyControllerFacts } from '../../shared/services/party-command-policy.js';
import { PartyDepartureReason } from '../party-departure-reason.js';

type ParticipantFacts = ParticipantControllerFacts & { readonly activePlayerClaim: boolean };

export class PartyParticipationPolicy {
  takeControl(
    actor: PartyCommandActor,
    party: PartyControllerFacts,
    participant: ParticipantFacts | null,
    expectedGeneration: number,
  ) {
    const current = actor.role === PartyRole.HOST ? party.hostControllerGeneration : participant?.controllerGeneration;
    if (
      current !== expectedGeneration ||
      expectedGeneration >= Number.MAX_SAFE_INTEGER ||
      (actor.role === PartyRole.PLAYER && !participant?.activePlayerClaim)
    )
      throw new PartyCommandNotAvailableError({ reason: 'controllerChanged' });
    const control = { controllerId: actor.controllerId, controllerGeneration: current + 1 };
    if (actor.role === PartyRole.HOST) return { role: PartyRole.HOST, ...control } as const;
    if (!participant) throw new PartyCommandNotAvailableError({ reason: 'participantMissing' });
    return { role: PartyRole.PLAYER, participantId: participant.id, ...control } as const;
  }

  leave(actor: PartyCommandActor, participant: ParticipantFacts | null) {
    if (actor.role !== PartyRole.PLAYER || !participant?.activePlayerClaim)
      throw new PartyCommandNotAvailableError({ reason: 'departureUnavailable' });
    return this.departure(participant, PartyParticipantStatus.LEFT, PartyDepartureReason.EXPLICIT_LEAVE);
  }

  kick(actor: PartyCommandActor, participant: ParticipantFacts | undefined) {
    if (actor.role !== PartyRole.HOST || participant?.status !== PartyParticipantStatus.ADMITTED)
      throw new PartyCommandNotAvailableError({ reason: 'kickUnavailable' });
    return this.departure(participant, PartyParticipantStatus.KICKED, PartyDepartureReason.HOST_KICK);
  }

  private departure(
    participant: ParticipantFacts,
    status: PartyParticipantStatus,
    departureReason: PartyDepartureReason,
  ) {
    return {
      participantId: participant.id,
      values: {
        status,
        departureReason,
        activePlayerClaim: false,
        controllerId: null,
        controllerGeneration: participant.controllerGeneration + 1,
      },
    };
  }
}
