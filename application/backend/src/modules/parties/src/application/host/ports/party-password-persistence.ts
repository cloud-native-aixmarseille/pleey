import { PartyCommandKind, PartyRole } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';

export interface PartyPasswordCommand {
  readonly authority: PartyAuthority;
  readonly actor: Extract<PartyCommandActor, { role: PartyRole.HOST }>;
  readonly commandId: string;
}
export interface PartyPasswordReceipt {
  readonly kind: PartyCommandKind.PASSWORD;
  readonly commandId: string;
  readonly revision: number;
}
export interface PartyPasswordResult {
  readonly receipt: PartyPasswordReceipt;
  readonly replayed: boolean;
}
export interface PartyPasswordPersistence {
  replace(
    command: PartyPasswordCommand,
    verifier: string,
  ): Promise<PartyPasswordResult | { readonly replayVerifier: string }>;
  /** Recheck authority and the exact receipt after password verification outside the transaction. */
  replay(command: PartyPasswordCommand, verifier: string): Promise<PartyPasswordResult>;
}
