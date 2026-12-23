import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';
export interface PartyPublicationGrant {
  readonly canControl: boolean;
  readonly controllerGeneration: number;
}

export interface PartyPublication {
  /**
   * Orders publication against revocation, controller changes and ownership loss.
   * The callback must encode/enqueue synchronously while authorization is protected.
   * It must not await network delivery or perform database work.
   */
  publish(
    authority: PartyAuthority,
    actors: readonly PartyCommandActor[],
    enqueue: (authorized: ReadonlyMap<PartyCommandActor, PartyPublicationGrant>) => void,
  ): Promise<void>;
}
