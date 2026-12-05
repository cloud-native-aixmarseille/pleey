import { createHash } from 'node:crypto';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyCommandReceipts, partyParticipants, users } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { PartyParticipantStatus, PartyRole } from '@pleey/domain/party';
import { and, eq, isNull } from 'drizzle-orm';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { PartyDepartureReason } from '../../domain/player/party-departure-reason.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PartyCommandActor } from '../../domain/shared/entities/party-command-actor.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { currentPartyIdentity } from './current-party-identity.js';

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

export enum PartyCommandControl {
  CURRENT = 'current',
  TAKEOVER = 'takeover',
  DEPARTURE_REPLAY = 'departure-replay',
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
  constructor(private readonly database: Database) {}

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
    const scope = actor.role === PartyRole.PLAYER ? `participant:${actor.participantId}` : `host:${actor.userId}`;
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
      await currentPartyIdentity(transaction, actor);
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
      const membershipValid =
        actor.role === PartyRole.HOST
          ? party.hostId === actor.userId
          : participant !== null &&
            [PartyParticipantStatus.ADMITTED, PartyParticipantStatus.FINISHED].includes(participant.status);
      const ownDeparture =
        control === PartyCommandControl.DEPARTURE_REPLAY &&
        participant?.status === PartyParticipantStatus.LEFT &&
        participant.departureReason === PartyDepartureReason.EXPLICIT_LEAVE;
      if (!membershipValid && !ownDeparture) {
        throw new PartyCommandNotAvailableError({ reason: 'membershipRevoked' });
      }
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
      if (receipt) {
        if (receipt.payloadHash !== hash) {
          if (onConflict) return onConflict(receipt.payloadHash);
          throw new PartyCommandNotAvailableError({ reason: 'commandIdConflict' });
        }
        // Current read authority is required, but a completed command survives controller/round changes.
        return { receipt: receipt.outcome as Receipt, replayed: true };
      }
      if (!membershipValid) throw new PartyCommandNotAvailableError({ reason: 'membershipRevoked' });
      const controllerId = actor.role === PartyRole.HOST ? party.hostControllerId : participant?.controllerId;
      const controllerGeneration =
        actor.role === PartyRole.HOST ? party.hostControllerGeneration : participant?.controllerGeneration;
      if (
        control !== PartyCommandControl.TAKEOVER &&
        (controllerId !== actor.controllerId || controllerGeneration !== actor.controllerGeneration)
      ) {
        throw new PartyCommandNotAvailableError({ reason: 'controllerChanged' });
      }
      const result = await effect(transaction, { party, participant });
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
