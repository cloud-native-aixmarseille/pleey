import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyProjection } from '../../../domain/shared/entities/party-projection.js';

export interface PartyProjectionReader {
  read(authority: PartyAuthority): Promise<PartyProjection>;
}
