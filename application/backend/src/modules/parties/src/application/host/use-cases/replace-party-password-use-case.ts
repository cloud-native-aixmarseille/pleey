import type { PasswordService } from '@pleey/backend-identity/api';
import { InvalidPrivatePartyPasswordError } from '../../../domain/errors/invalid-private-party-password.error.js';
import { PartyCommandNotAvailableError } from '../../../domain/errors/party-command-not-available.error.js';
import type { PartyCommandLane } from '../../shared/ports/party-command-lane.js';
import type { PartyPasswordCommand, PartyPasswordPersistence } from '../ports/party-password-persistence.js';

export class ReplacePartyPasswordUseCase {
  constructor(
    private readonly passwords: PasswordService,
    private readonly persistence: PartyPasswordPersistence,
  ) {}
  async execute(command: PartyPasswordCommand, lane: PartyCommandLane, input: string) {
    const password = input.trim();
    if (!this.passwords.isValidPassword(password)) {
      throw new InvalidPrivatePartyPasswordError({ partyId: command.authority.partyId });
    }
    // Native password hashing must not block other party commands or hold database locks.
    const verifier = await this.passwords.hash(password);
    const result = await lane.run(() => this.persistence.replace(command, verifier));
    if (!('replayVerifier' in result)) return result;
    if (!(await this.passwords.compare(password, result.replayVerifier))) {
      throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
    }
    return lane.run(() => this.persistence.replay(command, result.replayVerifier));
  }
}
