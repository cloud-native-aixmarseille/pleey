import { PartyParticipantStatus, PartyRole, PartyStatus } from '@pleey/domain/party';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import { PartyDepartureReason } from '../../player/party-departure-reason.js';
import type { PartyCommandActor } from '../entities/party-command-actor.js';

export enum PartyCommandControl {
  CURRENT = 'current',
  TAKEOVER = 'takeover',
  DEPARTURE_REPLAY = 'departure-replay',
}

export interface PartyControllerFacts {
  readonly hostId: string;
  readonly hostControllerId: string | null;
  readonly hostControllerGeneration: number;
}

export interface ParticipantControllerFacts {
  readonly id: string;
  readonly userId: string | null;
  readonly status: string;
  readonly controllerId: string | null;
  readonly controllerGeneration: number;
  readonly departureReason?: string | null;
}

/** Current read authority survives a controller change; new effects require current control. */
export class PartyCommandPolicy {
  assertPasswordChange(role: PartyRole, status: PartyStatus, isPrivate: boolean): void {
    if (role !== PartyRole.HOST || status === PartyStatus.ENDED || !isPrivate)
      throw new PartyCommandNotAvailableError({ reason: 'passwordChangeUnavailable' });
  }

  isMember(status: string | null | undefined): boolean {
    return status === PartyParticipantStatus.ADMITTED || status === PartyParticipantStatus.FINISHED;
  }

  assertSession(currentUserId: string | undefined, expectedUserId: string): void {
    if (currentUserId !== expectedUserId) throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
  }

  scope(actor: PartyCommandActor): string {
    return actor.role === PartyRole.PLAYER ? `participant:${actor.participantId}` : `host:${actor.userId}`;
  }

  assertRead(
    actor: PartyCommandActor,
    party: PartyControllerFacts,
    participant: ParticipantControllerFacts | null | undefined,
    control: PartyCommandControl,
  ): void {
    if (this.membership(actor, party, participant)) return;
    if (
      control === PartyCommandControl.DEPARTURE_REPLAY &&
      actor.role === PartyRole.PLAYER &&
      participant?.userId === actor.userId &&
      participant.status === PartyParticipantStatus.LEFT &&
      participant.departureReason === PartyDepartureReason.EXPLICIT_LEAVE
    )
      return;
    throw new PartyCommandNotAvailableError({ reason: 'membershipRevoked' });
  }

  assertSameCommand(actual: string, expected: string): void {
    if (actual !== expected) throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
  }

  assertWrite(
    actor: PartyCommandActor,
    party: PartyControllerFacts,
    participant: ParticipantControllerFacts | null | undefined,
    control: PartyCommandControl,
  ): void {
    if (!this.membership(actor, party, participant))
      throw new PartyCommandNotAvailableError({ reason: 'membershipRevoked' });
    const current =
      actor.role === PartyRole.HOST
        ? { controllerId: party.hostControllerId, controllerGeneration: party.hostControllerGeneration }
        : participant;
    if (
      control !== PartyCommandControl.TAKEOVER &&
      (current?.controllerId !== actor.controllerId || current.controllerGeneration !== actor.controllerGeneration)
    )
      throw new PartyCommandNotAvailableError({ reason: 'controllerChanged' });
  }

  publication(
    actor: PartyCommandActor,
    party: PartyControllerFacts | undefined,
    participant: ParticipantControllerFacts | undefined,
    currentSessionUserId: string | undefined,
  ): { readonly canControl: boolean; readonly controllerGeneration: number } | null {
    if (!party || currentSessionUserId !== actor.userId || !this.membership(actor, party, participant)) return null;
    const current =
      actor.role === PartyRole.HOST
        ? { controllerId: party.hostControllerId, controllerGeneration: party.hostControllerGeneration }
        : participant;
    if (!current) return null;
    return {
      canControl:
        (actor.role === PartyRole.HOST || participant?.status === PartyParticipantStatus.ADMITTED) &&
        current.controllerId === actor.controllerId &&
        current.controllerGeneration === actor.controllerGeneration,
      controllerGeneration: current.controllerGeneration,
    };
  }

  private membership(
    actor: PartyCommandActor,
    party: PartyControllerFacts,
    participant: ParticipantControllerFacts | null | undefined,
  ): boolean {
    return actor.role === PartyRole.HOST
      ? party.hostId === actor.userId
      : participant?.userId === actor.userId && this.isMember(participant.status);
  }
}
