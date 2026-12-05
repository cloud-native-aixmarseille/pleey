import { type PartySettings, PartyStatus } from '@pleey/domain/party';

import { GuestUsernameRequiredError } from '../../errors/guest-username-required.error.js';
import { PartyCommandNotAvailableError } from '../../errors/party-command-not-available.error.js';
import { PlayerAlreadyInActivePartyError } from '../../errors/player-already-in-active-party.error.js';

export class PartyAdmissionPolicy {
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
