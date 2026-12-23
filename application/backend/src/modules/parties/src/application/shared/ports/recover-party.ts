import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
export interface RecoverParty {
  execute(authority: PartyAuthority): Promise<void>;
}
