import { DatabasePartyStatus, parties } from '@pleey/backend-database/schema';
import { PartyCommandKind, PartyRole } from '@pleey/domain/party';
import { eq } from 'drizzle-orm';
import type {
  PartyPasswordCommand,
  PartyPasswordPersistence,
  PartyPasswordReceipt,
  PartyPasswordResult,
} from '../../application/host/ports/party-password-persistence.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/index.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';

const PASSWORD_RECEIPT_PREFIX = `${PartyCommandKind.PASSWORD}:`;

export class DrizzlePartyPasswordPersistence implements PartyPasswordPersistence {
  constructor(private readonly commands: DrizzlePartyCommandBoundary) {}
  async replace(
    command: PartyPasswordCommand,
    verifier: string,
  ): Promise<PartyPasswordResult | { readonly replayVerifier: string }> {
    const result = await this.commands.executeWithPreparedPayload<PartyPasswordReceipt, undefined>(
      command,
      `${PASSWORD_RECEIPT_PREFIX}${verifier}`,
      async (transaction, { party }) => {
        if (party.status === DatabasePartyStatus.ENDED || command.actor.role !== PartyRole.HOST)
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-password-persistence' });
        const [protection] = await transaction
          .select({ private: parties.isPrivate })
          .from(parties)
          .where(eq(parties.id, party.id));
        if (!protection.private)
          throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-password-persistence' });
        await transaction
          .update(parties)
          .set({ passwordHash: verifier, passwordResetRequired: false })
          .where(eq(parties.id, party.id));
        return {
          receipt: { kind: PartyCommandKind.PASSWORD, commandId: command.commandId, revision: party.revision + 1 },
          projection: undefined,
        };
      },
    );
    if ('conflictingPayloadHash' in result) {
      if (!result.conflictingPayloadHash.startsWith(PASSWORD_RECEIPT_PREFIX)) {
        throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
      }
      return { replayVerifier: result.conflictingPayloadHash.slice(PASSWORD_RECEIPT_PREFIX.length) };
    }
    return result;
  }

  async replay(command: PartyPasswordCommand, verifier: string): Promise<PartyPasswordResult> {
    const result = await this.commands.executeWithPreparedPayload<PartyPasswordReceipt, undefined>(
      command,
      `${PASSWORD_RECEIPT_PREFIX}${verifier}`,
      async () => {
        // A purged receipt must never become a new password change.
        throw new PartyCommandNotAvailableError({ reason: 'receiptUnavailable' });
      },
    );
    if ('conflictingPayloadHash' in result) {
      throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
    }
    return result;
  }
}
