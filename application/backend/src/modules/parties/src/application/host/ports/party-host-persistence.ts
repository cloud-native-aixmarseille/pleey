import { PartyCommandKind, type PartyHostAction, PartyRole } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';

export interface PartyHostCommand {
  readonly authority: PartyAuthority;
  readonly actor: Extract<PartyCommandActor, { role: PartyRole.HOST }>;
  readonly commandId: string;
  readonly action: PartyHostAction;
  readonly roundExecutionId: string | null;
}
interface PartyHostReceipt {
  readonly kind: PartyCommandKind.HOST;
  readonly commandId: string;
  readonly roundExecutionId: string | null;
  readonly revision: number;
}
export interface PartyHostPersistence {
  execute(input: PartyHostCommand): Promise<{ receipt: PartyHostReceipt; replayed: boolean }>;
}
