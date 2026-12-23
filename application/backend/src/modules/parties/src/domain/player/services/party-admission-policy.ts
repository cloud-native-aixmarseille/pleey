import {
  PartyConnectionIntent,
  PartyParticipantStatus,
  PartyRole,
  type PartySettings,
  PartyStatus,
} from '@pleey/domain/party';

import { GuestUsernameRequiredError } from '../../errors/guest-username-required.error.js';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import { PlayerAlreadyInActivePartyError } from '../../errors/player-already-in-active-party.error.js';

export enum PartyAdmissionAction {
  INITIAL_HOST = 'initial-host',
  OBSERVE_HOST = 'observe-host',
  REATTACH_PLAYER = 'reattach-player',
  ADMIT_PLAYER = 'admit-player',
}

export class PartyAdmissionPolicy {
  challenge(facts: {
    readonly hostId: string;
    readonly userId: string;
    readonly requestedRole?: PartyRole.HOST | PartyRole.PLAYER;
    readonly isPrivate: boolean;
    readonly passwordHash: string | null;
    readonly participantStatus?: string | null;
  }) {
    const role = facts.requestedRole ?? (facts.hostId === facts.userId ? PartyRole.HOST : PartyRole.PLAYER);
    return {
      role,
      passwordHash: facts.passwordHash,
      passwordRequired: role === PartyRole.PLAYER && facts.isPrivate && !this.isAdmitted(facts.participantStatus),
    };
  }

  attachment(facts: {
    readonly role: PartyRole.HOST | PartyRole.PLAYER;
    readonly intent: PartyConnectionIntent;
    readonly user: { readonly id: string; readonly isAnonymous: boolean };
    readonly party: {
      readonly hostId: string;
      readonly hostControllerId: string | null;
      readonly hostControllerGeneration: number;
      readonly isPrivate: boolean;
      readonly passwordHash: string | null;
    };
    readonly participant?: { readonly id: string; readonly status: string; readonly controllerGeneration: number };
    readonly receipt: { readonly payloadHash: string } | undefined;
    readonly payloadHash: string;
    readonly challenge: { readonly passwordRequired: boolean; readonly passwordHash: string | null } | null;
  }) {
    if (facts.receipt && facts.receipt.payloadHash !== facts.payloadHash)
      throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
    if (facts.role === PartyRole.HOST) {
      if (facts.party.hostId !== facts.user.id || facts.user.isAnonymous)
        throw new PartyCommandNotAvailableError({ reason: 'hostRequired' });
      return facts.party.hostControllerGeneration === 0 && facts.party.hostControllerId === null
        ? { kind: PartyAdmissionAction.INITIAL_HOST as const, controllerGeneration: 1 }
        : {
            kind: PartyAdmissionAction.OBSERVE_HOST as const,
            controllerGeneration: facts.party.hostControllerGeneration,
          };
    }
    if (facts.participant && this.isAdmitted(facts.participant.status)) {
      return {
        kind: PartyAdmissionAction.REATTACH_PLAYER as const,
        participantId: facts.participant.id,
        controllerGeneration: facts.participant.controllerGeneration,
      };
    }
    if (facts.intent !== PartyConnectionIntent.JOIN || facts.receipt)
      throw new PartyCommandNotAvailableError({ reason: 'explicitAdmissionRequired' });
    if (
      facts.party.isPrivate &&
      (!facts.challenge?.passwordRequired ||
        !facts.challenge.passwordHash ||
        facts.challenge.passwordHash !== facts.party.passwordHash)
    )
      throw new PartyCommandNotAvailableError({ reason: 'admissionProtectionChanged' });
    return { kind: PartyAdmissionAction.ADMIT_PLAYER as const };
  }

  admissionValues(facts: {
    readonly user: { readonly id: string; readonly isAnonymous: boolean; readonly username: string };
    readonly requestedDisplayName?: string;
    readonly avatarSeed?: string;
    readonly connectionId: string;
    readonly previousGeneration?: number;
  }) {
    return {
      status: PartyParticipantStatus.ADMITTED,
      activePlayerClaim: true,
      controllerId: facts.connectionId,
      controllerGeneration: (facts.previousGeneration ?? 0) + 1,
      displayName: facts.user.isAnonymous ? (facts.requestedDisplayName?.trim() ?? '') : facts.user.username,
      avatarSeed: facts.avatarSeed ?? facts.user.id,
      departureReason: null,
      departedAt: null,
    };
  }

  private isAdmitted(status: string | null | undefined): boolean {
    return status === PartyParticipantStatus.ADMITTED || status === PartyParticipantStatus.FINISHED;
  }

  assertNewPlayer(facts: {
    readonly partyId: string;
    readonly partyStatus: PartyStatus;
    readonly activePartyId: string | null;
    readonly hostIsPlayer: boolean;
    readonly displayName: string;
    readonly settings: PartySettings;
    readonly passwordResetRequired: boolean;
  }): void {
    if (facts.hostIsPlayer || facts.partyStatus === PartyStatus.ENDED || facts.passwordResetRequired) {
      throw new PartyCommandNotAvailableError({ reason: 'admissionUnavailable' });
    }
    if (facts.partyStatus !== PartyStatus.WAITING && !facts.settings.allowJoiningAfterStart) {
      throw new PartyCommandNotAvailableError({ reason: 'admissionClosed' });
    }
    if (facts.activePartyId && facts.activePartyId !== facts.partyId)
      throw new PlayerAlreadyInActivePartyError({ operation: 'party-admission-policy' });
    if (!facts.displayName.trim()) throw new GuestUsernameRequiredError({ operation: 'party-admission-policy' });
  }
}
