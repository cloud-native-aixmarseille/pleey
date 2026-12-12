import type { PasswordService } from '@pleey/backend-identity/api';
import { PartyConnectionIntent } from '@pleey/domain/party';
import { InvalidPartyPasswordError } from '../../../domain/errors/invalid-party-password.error.js';
import { MissingPartyPasswordError } from '../../../domain/errors/missing-party-password.error.js';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandLane } from '../../shared/ports/party-command-lane.js';
import type { PartyAdmission, PartyAttachmentInput, PartyAttachmentRequest } from '../ports/party-admission.js';

export class AttachPartyConnectionUseCase {
  private readonly attach = (requests: readonly PartyAttachmentRequest[]) => this.admission.attachBatch(requests);
  constructor(
    private readonly admission: PartyAdmission,
    private readonly passwords: Pick<PasswordService, 'compare'>,
  ) {}

  async execute(authority: PartyAuthority, lane: PartyCommandLane, input: PartyAttachmentInput) {
    // Reattachment cannot create membership. Its role and continued access are
    // resolved from the batch's locked facts, without a per-connection preflight.
    const challenge =
      input.intent === PartyConnectionIntent.JOIN ? await this.admission.inspect(authority.partyId, input) : null;
    if (challenge?.passwordRequired) {
      if (!input.password) throw new MissingPartyPasswordError({ operation: 'attach-party-connection-use-case' });
      if (!challenge.passwordHash || !(await this.passwords.compare(input.password, challenge.passwordHash))) {
        throw new InvalidPartyPasswordError({ operation: 'attach-party-connection-use-case' });
      }
    }
    const { password: _password, ...attachment } = input;
    // Hash verification never holds the party lane or database locks.
    // The transaction checks that this exact verifier still protects admission.
    return lane.runBatched({ authority, input: attachment, challenge }, this.attach);
  }
}
