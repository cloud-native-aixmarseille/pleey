import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';

export abstract class PartyExecutionRetirement {
  abstract mayRetireCompleted(authority: PartyAuthority): Promise<boolean>;
}
