import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';

export interface PartyReattachmentReady {
  readonly operationId: string;
  readonly actor: PartyCommandActor;
}

export abstract class PartyReattachmentReadiness {
  abstract confirm(
    authority: PartyAuthority,
    inputs: readonly PartyReattachmentReady[],
  ): Promise<readonly PromiseSettledResult<void>[]>;
}
