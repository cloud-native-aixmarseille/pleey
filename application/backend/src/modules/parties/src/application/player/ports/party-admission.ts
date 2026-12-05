import { PartyConnectionIntent, PartyRole } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../../domain/shared/entities/party-command-actor.js';

export interface PartyConnectionIdentity {
  readonly userId: string;
  readonly sessionId: string;
}
export interface PartyAttachmentInput {
  readonly identity: PartyConnectionIdentity;
  readonly connectionId: string;
  readonly role?: PartyRole.HOST | PartyRole.PLAYER;
  readonly intent: PartyConnectionIntent;
  readonly commandId: string;
  readonly displayName?: string;
  readonly avatarSeed?: string;
  readonly password?: string;
}
export interface PartyAdmissionChallenge {
  readonly role: PartyRole.HOST | PartyRole.PLAYER;
  readonly passwordHash: string | null;
  readonly passwordRequired: boolean;
}
export interface PartyAdmission {
  inspect(partyId: string, input: PartyAttachmentInput): Promise<PartyAdmissionChallenge>;
  attach(
    authority: PartyAuthority,
    input: Omit<PartyAttachmentInput, 'password' | 'role'> & { readonly role: PartyRole.HOST | PartyRole.PLAYER },
    challenge: PartyAdmissionChallenge,
  ): Promise<PartyCommandActor>;
}
