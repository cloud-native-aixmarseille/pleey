import { createHash } from 'node:crypto';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, partyParticipants, users } from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyRole } from '@pleey/domain/party';
import { and, eq, isNull } from 'drizzle-orm';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { PartyCommandControl, PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';

interface PartyCommandContext {
  readonly party: Pick<
    typeof parties.$inferSelect,
    | 'id'
    | 'hostId'
    | 'status'
    | 'phase'
    | 'currentRoundExecutionId'
    | 'hostControllerId'
    | 'hostControllerGeneration'
    | 'revision'
    | 'settings'
    | 'endedAt'
  >;
  readonly participant: typeof partyParticipants.$inferSelect | null;
}

interface PartyCommandInput {
  readonly authority: PartyAuthority;
  readonly actor: PartyCommandActor;
  readonly commandId: string;
}
interface PartyCommandResult<Receipt, Projection> {
  readonly receipt: Receipt;
  readonly replayed: boolean;
  readonly projection?: Projection;
}
type PartyCommandEffect<Receipt, Projection> = (
  transaction: DatabaseTransaction,
  context: PartyCommandContext,
) => Promise<{ receipt: Receipt; projection: Projection }>;
interface ConflictingPartyCommandPayload {
  readonly conflictingPayloadHash: string;
}

/** Infrastructure helper; the application's explicit persistence operations own this transaction. */
export class DrizzlePartyCommandBoundary {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyCommandPolicy,
    private readonly sessionAccess: DrizzleSessionAccess,
  ) {}

  execute<Receipt extends { readonly revision: number }, Projection>(
    input: PartyCommandInput,
    semanticInput: readonly (string | number | boolean | null)[],
    effect: PartyCommandEffect<Receipt, Projection>,
    beforeOwnership?: (transaction: DatabaseTransaction) => Promise<void>,
    control: PartyCommandControl = PartyCommandControl.CURRENT,
  ): Promise<{ receipt: Receipt; replayed: boolean; projection?: Projection }> {
    const hash = createHash('sha256').update(JSON.stringify(semanticInput)).digest('hex');
    return this.commit(input, hash, effect, beforeOwnership, control);
  }

  /** Password verifiers are prepared through native scrypt; they must never enter the fast digest above. */
  executeWithPreparedPayload<Receipt extends { readonly revision: number }, Projection>(
    input: PartyCommandInput,
    payloadHash: string,
    effect: PartyCommandEffect<Receipt, Projection>,
  ) {
    return this.commit<Receipt, Projection, ConflictingPartyCommandPayload>(
      input,
      payloadHash,
      effect,
      undefined,
      PartyCommandControl.CURRENT,
      (conflictingPayloadHash) => ({ conflictingPayloadHash }),
    );
  }

  private async commit<Receipt extends { readonly revision: number }, Projection, Conflict = never>(
    input: PartyCommandInput,
    hash: string,
    effect: PartyCommandEffect<Receipt, Projection>,
    beforeOwnership?: (transaction: DatabaseTransaction) => Promise<void>,
    control: PartyCommandControl = PartyCommandControl.CURRENT,
    onConflict?: (payloadHash: string) => Conflict,
  ): Promise<PartyCommandResult<Receipt, Projection> | Conflict> {
    const { authority, actor, commandId } = input;
    const scope = this.policy.scope(actor);
    return this.database.transaction(async (transaction) => {
      // Same identity-first order as native session revocation, retirement and account linking.
      await transaction.select({ id: users.id }).from(users).where(eq(users.id, actor.userId)).for('share');
      await beforeOwnership?.(transaction);
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({
          id: parties.id,
          hostId: parties.hostId,
          status: parties.status,
          phase: parties.phase,
          currentRoundExecutionId: parties.currentRoundExecutionId,
          hostControllerId: parties.hostControllerId,
          hostControllerGeneration: parties.hostControllerGeneration,
          revision: parties.revision,
          settings: parties.settings,
          endedAt: parties.endedAt,
        })
        .from(parties)
        .where(and(eq(parties.id, authority.partyId), isNull(parties.deletedAt)))
        .for('update');
      if (!party) throw new PartyCommandNotAvailableError({ operation: 'drizzle-party-command-boundary' });
      const sessionAccess = await this.sessionAccess.read(transaction, [actor.sessionId]);
      if (!sessionAccess.current(actor)) throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
      const participant =
        actor.role === PartyRole.PLAYER
          ? ((
              await transaction
                .select()
                .from(partyParticipants)
                .where(
                  and(
                    eq(partyParticipants.id, actor.participantId),
                    eq(partyParticipants.partyId, party.id),
                    eq(partyParticipants.userId, actor.userId),
                  ),
                )
                .for('update')
            )[0] ?? null)
          : null;
      this.policy.assertRead(actor, party, participant, control);
      const [receipt] = await transaction
        .select()
        .from(partyCommandReceipts)
        .where(
          and(
            eq(partyCommandReceipts.partyId, party.id),
            eq(partyCommandReceipts.actorScope, scope),
            eq(partyCommandReceipts.commandId, commandId),
          ),
        );
      const checkedAt = await lockPartyAuthority(transaction, authority);
      if (!sessionAccess.current(actor, checkedAt))
        throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
      if (receipt) {
        if (receipt.payloadHash !== hash) {
          if (onConflict) return onConflict(receipt.payloadHash);
          this.policy.assertSameCommand(receipt.payloadHash, hash);
        }
        // Current read authority is required, but a completed command survives controller/round changes.
        return { receipt: receipt.outcome as Receipt, replayed: true };
      }
      this.policy.assertWrite(actor, party, participant, control);
      const result = await effect(transaction, { party, participant });
      // Explicit effects may read or lock additional records. Reject and roll
      // back their writes if authority or the session expired during that work.
      const finalizedAt = await lockPartyAuthority(transaction, authority);
      if (!sessionAccess.current(actor, finalizedAt))
        throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
      if (result.receipt.revision !== party.revision + 1) throw new OperationalError('PARTY_REVISION_INVARIANT');
      await transaction.update(parties).set({ revision: result.receipt.revision }).where(eq(parties.id, party.id));
      await transaction.insert(partyCommandReceipts).values({
        partyId: party.id,
        actorScope: scope,
        commandId,
        payloadHash: hash,
        outcome: result.receipt,
      });
      return { ...result, replayed: false };
    });
  }
}
