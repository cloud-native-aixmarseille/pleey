import { type IdentityTransferAction, IdentityTransferActionKind } from '@pleey/backend-identity/contracts';
import { IdentityTransferEffectKind } from '@pleey/domain/identity';
import { PartyParticipantStatus } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import { PartyDepartureReason } from '../party-departure-reason.js';

interface Participant {
  readonly id: string;
  readonly partyId: string;
  readonly userId: string | null;
  readonly status: string;
  readonly activePlayerClaim: boolean;
  readonly controllerGeneration: number;
}

/** Identity changes preserve scores and only change the participation's ownership and control. */
export class PartyIdentityMutationPolicy {
  /** Ending a guest identity must not fabricate a gameplay leave or delete history. */
  detachEndedHistory() {
    return { userId: null, activePlayerClaim: false, controllerId: null };
  }

  expiration(userId: string, participant: Participant | undefined) {
    if (!participant || participant.userId !== userId) return null;
    return this.detach(participant, PartyDepartureReason.IDENTITY_EXPIRED);
  }

  transfer(
    partyId: string,
    operation: IdentityTransferAction,
    source: Participant | undefined,
    targets: readonly Participant[],
  ) {
    if (!source) return this.unavailable('IDENTITY_TRANSFER_PARTICIPATION_CHANGED');
    const kind = operation.kind;
    if (kind === IdentityTransferActionKind.TRANSFER)
      return {
        participantId: source.id,
        values: {
          userId: operation.targetUserId,
          controllerId: null,
          controllerGeneration: source.controllerGeneration + 1,
        },
        departed: false,
        effect: { kind: IdentityTransferEffectKind.TRANSFERRED, participantId: source.id, partyId: source.partyId },
      };
    if (kind === IdentityTransferActionKind.KEEP_ACCOUNT)
      return {
        ...this.detach(source, PartyDepartureReason.ACCOUNT_PARTICIPATION_KEPT),
        effect: { kind: IdentityTransferEffectKind.KEPT_ACCOUNT, participantId: source.id, partyId: source.partyId },
      };
    const target = targets.find((participant) => participant.id === operation.target?.id);
    if (!target || target.partyId !== partyId) return this.unavailable('IDENTITY_TRANSFER_DECISION_CHANGED');
    return {
      participantId: target.id,
      values: {
        status: PartyParticipantStatus.LEFT,
        departureReason: PartyDepartureReason.IDENTITY_TRANSFER,
        activePlayerClaim: false,
        controllerId: null,
        controllerGeneration: target.controllerGeneration + 1,
      },
      departed: true,
      effect: { kind: IdentityTransferEffectKind.LEFT_OTHER_PARTY, participantId: target.id, partyId: target.partyId },
    };
  }

  private detach(participant: Participant, reason: PartyDepartureReason) {
    const departed = participant.status === PartyParticipantStatus.ADMITTED;
    return {
      participantId: participant.id,
      values: {
        userId: null,
        controllerId: null,
        controllerGeneration: participant.controllerGeneration + 1,
        activePlayerClaim: false,
        ...(departed ? { status: PartyParticipantStatus.LEFT, departureReason: reason } : {}),
      },
      departed,
    };
  }

  private unavailable(reason: string): never {
    throw new PartyCommandNotAvailableError({ reason });
  }
}
