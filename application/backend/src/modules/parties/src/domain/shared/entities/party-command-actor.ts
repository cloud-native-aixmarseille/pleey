import { PartyRole } from '@pleey/domain/party';

/** Derived from current native authentication and room attachment, never public command data. */
interface PartyIdentityActor {
  readonly userId: string;
  readonly sessionId: string;
  readonly controllerId: string;
  readonly controllerGeneration: number;
}
export type PartyCommandActor =
  | (PartyIdentityActor & { readonly role: PartyRole.HOST })
  | (PartyIdentityActor & { readonly role: PartyRole.PLAYER; readonly participantId: string });
