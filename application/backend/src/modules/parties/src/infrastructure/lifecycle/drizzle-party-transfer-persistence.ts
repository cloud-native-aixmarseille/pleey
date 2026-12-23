import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  DatabasePartyStatus,
  parties,
  partyOwnership,
  partyParticipants,
  partyTransfers,
  roundExecutions,
  workerInstances,
} from '@pleey/backend-database/schema';
import { PartySettingsPolicy, PartyStatus } from '@pleey/domain/party';
import { and, eq, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import {
  PartyTransferPersistence,
  type PreparedPartyDestination,
} from '../../application/lifecycle/ports/party-transfer-persistence.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { HostRoundChangeKind } from '../../domain/host/services/host-party-command-policy.js';
import type { PartySourceSettlement } from '../../domain/lifecycle/entities/party-source-settlement.js';
import type { PartyTransfer, TransferController } from '../../domain/lifecycle/entities/party-transfer.js';
import { LifecycleRejection } from '../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { PartyTransferPolicy } from '../../domain/lifecycle/services/party-transfer-policy.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { persistedPartyLifecycle } from '../runtime/persisted-party-lifecycle.js';
import { persistedRoundTiming } from '../runtime/persisted-round-timing.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzlePartyTransferPersistence extends PartyTransferPersistence {
  constructor(
    private readonly database: Database,
    private readonly policy: PartyTransferPolicy,
    private readonly mapper: LifecycleRecordMapper,
    private readonly settings: PartySettingsPolicy,
    private readonly reservationMs: number,
    private readonly reattachmentMs: number,
  ) {
    super();
  }

  async read(operationId: string): Promise<PartyTransfer | null> {
    const [row] = await this.database.select().from(partyTransfers).where(eq(partyTransfers.id, operationId));
    return row ? this.mapper.transfer(row) : null;
  }

  async prepare(input: PreparedPartyDestination): Promise<PartyTransfer> {
    return this.transaction(
      input.operationId,
      async (transaction, transfer, workers) => {
        const destination = workers.find((worker) => worker.id === input.workerInstanceId);
        if (
          !this.policy.prepare(
            transfer,
            destination ? this.mapper.worker(destination) : null,
            input.workerGeneration,
            input.roomId,
          )
        )
          return transfer;
        return this.update(transaction, transfer.id, {
          state: PartyTransferState.PREPARED,
          destinationWorkerInstanceId: input.workerInstanceId,
          destinationRoomId: input.roomId,
          destinationWorkerGeneration: input.workerGeneration,
          sourceRoomId: input.sourceRoomId,
        });
      },
      true,
    );
  }

  async finishEnded(operationId: string): Promise<PartyTransfer> {
    return this.transaction(operationId, async (transaction, transfer) => {
      const [party] = await transaction
        .select({ endedAt: parties.endedAt })
        .from(parties)
        .where(eq(parties.id, transfer.partyId));
      return this.policy.finishEnded(transfer, party?.endedAt != null)
        ? this.update(transaction, transfer.id, {
            state: PartyTransferState.FINISHING,
            previouslyRunning: false,
            resumeAfter: null,
          })
        : transfer;
    });
  }

  async reconcilePreparation(operationId: string): Promise<void> {
    await this.transaction(
      operationId,
      async (transaction, transfer, workers) => {
        const source = workers.find((worker) => worker.id === transfer.sourceWorkerInstanceId);
        if (this.policy.cancelSelectivePreparation(transfer, source ? this.mapper.worker(source) : null)) {
          await this.update(transaction, transfer.id, {
            state: PartyTransferState.CANCELED,
            terminalAt: sql`clock_timestamp()`,
          });
          return;
        }
        const destination = workers.find((worker) => worker.id === transfer.destinationWorkerInstanceId);
        if (this.policy.resetPreparation(transfer, destination ? this.mapper.worker(destination) : null))
          await this.update(transaction, transfer.id, {
            state: PartyTransferState.REQUESTED,
            destinationWorkerInstanceId: null,
            destinationRoomId: null,
            destinationWorkerGeneration: null,
          });
      },
      true,
    );
  }

  async mayDiscardPreparation(operationId: string, workerInstanceId: string, roomId: string): Promise<boolean> {
    return this.policy.discardPreparation(await this.read(operationId), workerInstanceId, roomId);
  }

  async recover(operationId: string): Promise<PartyTransfer> {
    return this.transaction(
      operationId,
      async (transaction, transfer, workers) => {
        const [ownership] = await transaction
          .select({
            workerInstanceId: partyOwnership.workerInstanceId,
            generation: partyOwnership.generation,
            occupied: sql<boolean>`(${partyOwnership.leaseToken} IS NOT NULL OR ${partyOwnership.transferId} IS NOT NULL)
          AND ${partyOwnership.expiresAt} > clock_timestamp()`,
          })
          .from(partyOwnership)
          .where(eq(partyOwnership.partyId, transfer.partyId));
        if (!ownership) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
        if (!this.policy.recover(transfer, ownership)) return transfer;
        const destination = workers.find((worker) => worker.id === transfer.destinationWorkerInstanceId);
        this.policy.prepare(
          transfer,
          destination ? this.mapper.worker(destination) : null,
          transfer.destinationWorkerGeneration ?? 0,
          transfer.destinationRoomId ?? '',
        );
        const generation = ownership.generation + 1;
        if (!Number.isSafeInteger(generation))
          throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
        await transaction
          .update(partyOwnership)
          .set({
            workerInstanceId: transfer.destinationWorkerInstanceId,
            leaseToken: null,
            generation,
            transferId: transfer.id,
            expiresAt: sql`clock_timestamp() + ${this.reservationMs} * interval '1 millisecond'`,
          })
          .where(eq(partyOwnership.partyId, transfer.partyId));
        // Unlike planned cutover, recoveredGeneration is untouched: the normal recovery use case
        // must apply the interrupted-round policy exactly once under the successor's native lease.
        return this.update(transaction, transfer.id, {
          state: PartyTransferState.TRANSFERRED,
          destinationGeneration: generation,
          previouslyRunning: false,
          controllers: [],
          resumeAfter: null,
        });
      },
      true,
    );
  }

  async content(operationId: string): Promise<PlayedPartyContent | null> {
    const [row] = await this.database
      .select({ content: parties.playedContent })
      .from(partyTransfers)
      .innerJoin(parties, eq(parties.id, partyTransfers.partyId))
      .where(eq(partyTransfers.id, operationId));
    if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
    return row.content as PlayedPartyContent | null;
  }

  async cutover(
    operationId: string,
    authority: PartyAuthority,
    controllers: readonly TransferController[],
  ): Promise<PartyTransfer> {
    return this.transaction(
      operationId,
      async (transaction, transfer, workers) => {
        if (!this.policy.cutover(transfer, authority)) return transfer;
        const destination = workers.find((worker) => worker.id === transfer.destinationWorkerInstanceId);
        this.policy.prepare(
          transfer,
          destination ? this.mapper.worker(destination) : null,
          transfer.destinationWorkerGeneration ?? 0,
          transfer.destinationRoomId ?? '',
        );
        const facts = await this.partyFacts(transaction, authority);
        if (this.policy.finishEnded(transfer, facts.party.endedAt !== null))
          return this.update(transaction, transfer.id, {
            state: PartyTransferState.FINISHING,
            previouslyRunning: false,
            resumeAfter: null,
          });
        const decision = this.policy.freeze(facts.state, facts.round?.state ?? null);
        await this.applyTiming(transaction, facts, decision);
        const generation = authority.generation + 1;
        if (!Number.isSafeInteger(generation))
          throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
        // One committed boundary freezes time and fences the source. The native lock store
        // may consume this reservation only for the selected destination incarnation.
        await transaction
          .update(partyOwnership)
          .set({
            workerInstanceId: transfer.destinationWorkerInstanceId,
            leaseToken: null,
            generation,
            recoveredGeneration: generation,
            transferId: transfer.id,
            expiresAt: sql`clock_timestamp() + ${this.reservationMs} * interval '1 millisecond'`,
          })
          .where(eq(partyOwnership.partyId, transfer.partyId));
        return this.update(transaction, transfer.id, {
          state: PartyTransferState.TRANSFERRED,
          destinationGeneration: generation,
          previouslyRunning: facts.state.status === PartyStatus.ACTIVE,
          controllers: this.policy.captureControllers(controllers, facts.party, facts.participants),
        });
      },
      true,
    );
  }

  async activate(operationId: string, authority: PartyAuthority): Promise<PartyTransfer> {
    return this.transaction(operationId, async (transaction, transfer) => {
      const now = await lockPartyAuthority(transaction, authority, 'update');
      if (!this.policy.activate(transfer, authority)) return transfer;
      return this.finish(
        transaction,
        await this.update(transaction, transfer.id, {
          state: PartyTransferState.ACTIVE,
          activatedAt: new Date(now),
          resumeAfter: transfer.previouslyRunning ? new Date(now + this.reattachmentMs) : null,
        }),
      );
    });
  }

  async resume(operationId: string, authority: PartyAuthority): Promise<PartyTransfer> {
    return this.transaction(operationId, async (transaction, transfer) => {
      this.policy.assertDestination(transfer, authority);
      this.policy.assertState(transfer, PartyTransferState.ACTIVE, PartyTransferState.COMPLETED);
      const facts = await this.partyFacts(transaction, authority);
      const controllers = facts.participants.map((participant) => ({
        participantId: participant.id,
        controllerGeneration: participant.controllerGeneration,
        status: participant.status,
        ready: transfer.controllers.some(
          (controller) =>
            controller.participantId === participant.id &&
            controller.attachedControllerId === participant.controllerId &&
            controller.ready === true,
        ),
      }));
      if (this.policy.mayResume(transfer, controllers, facts.state.nowEpochMs)) {
        await this.applyTiming(transaction, facts, this.policy.resume(facts.state, facts.round?.state ?? null));
        transfer = await this.update(transaction, transfer.id, { resumeAfter: null });
      }
      return this.finish(transaction, transfer);
    });
  }

  async authorizeSourceDisposal(input: Omit<PartySourceSettlement, 'settled'>): Promise<void> {
    await this.transaction(input.operationId, async (_transaction, transfer) => {
      this.policy.authorizeSourceDisposal(transfer, input);
    });
  }

  async observeSourceSettlement(input: PartySourceSettlement): Promise<PartyTransfer> {
    return this.transaction(input.operationId, async (transaction, transfer) => {
      if (this.policy.observeSourceSettlement(transfer, input))
        transfer = await this.update(transaction, transfer.id, { sourceSettled: true });
      return this.finish(transaction, transfer);
    });
  }

  async retainSource(operationId: string, authority: PartyAuthority): Promise<void> {
    await this.transaction(operationId, async (transaction, transfer) => {
      await lockPartyAuthority(transaction, authority);
      this.policy.retainSource(transfer, authority);
    });
  }

  private async finish(transaction: DatabaseTransaction, transfer: PartyTransfer) {
    return this.policy.complete(transfer)
      ? this.update(transaction, transfer.id, {
          state: PartyTransferState.COMPLETED,
          terminalAt: sql`clock_timestamp()`,
        })
      : transfer;
  }

  private async partyFacts(transaction: DatabaseTransaction, authority: PartyAuthority) {
    const partyId = authority.partyId;
    const [party] = await transaction.select().from(parties).where(eq(parties.id, partyId)).for('update');
    if (!party) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
    const participants = await transaction
      .select()
      .from(partyParticipants)
      .where(eq(partyParticipants.partyId, partyId))
      .for('update');
    const round = party.currentRoundExecutionId
      ? ((
          await transaction
            .select()
            .from(roundExecutions)
            .where(eq(roundExecutions.id, party.currentRoundExecutionId))
            .for('update')
        )[0] ?? null)
      : null;
    const content = party.playedContent as PlayedPartyContent | null;
    // transaction() already holds ownership before these aggregate locks. Validate
    // its lease and sample remaining time after the reads, including any lock wait.
    const nowEpochMs = await lockPartyAuthority(transaction, authority, 'update');
    return {
      party,
      round,
      participants,
      state: {
        status: PartyStatus[party.status.toUpperCase() as keyof typeof PartyStatus],
        runtime: persistedPartyLifecycle(party, round, content),
        playerCount: participants.filter((participant) => participant.activePlayerClaim).length,
        questionReadingTimeSeconds: this.settings.normalize(party.settings).questionReadingTimeSeconds,
        nowEpochMs,
      },
    };
  }

  private async applyTiming(
    transaction: DatabaseTransaction,
    facts: Awaited<ReturnType<DrizzlePartyTransferPersistence['partyFacts']>>,
    decision: ReturnType<PartyTransferPolicy['freeze']>,
  ) {
    if (!decision) return;
    if (facts.round && decision.round.kind === HostRoundChangeKind.RETIME)
      await transaction
        .update(roundExecutions)
        .set(persistedRoundTiming(decision.round.timing))
        .where(eq(roundExecutions.id, facts.round.id));
    await transaction
      .update(parties)
      .set({
        status: DatabasePartyStatus[decision.status],
        phase: decision.phase,
        revision: facts.party.revision + 1,
      })
      .where(eq(parties.id, facts.party.id));
  }

  private async update(
    transaction: DatabaseTransaction,
    operationId: string,
    values: PgUpdateSetSource<typeof partyTransfers>,
  ) {
    const [row] = await transaction
      .update(partyTransfers)
      .set(values)
      .where(eq(partyTransfers.id, operationId))
      .returning();
    return this.mapper.transfer(row);
  }

  private async transaction<T>(
    operationId: string,
    effect: (
      transaction: DatabaseTransaction,
      transfer: PartyTransfer,
      workers: readonly (typeof workerInstances.$inferSelect)[],
    ) => Promise<T>,
    lockWorkerInventory = false,
  ): Promise<T> {
    const known = await this.read(operationId);
    if (!known) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
    return this.database.transaction(async (transaction) => {
      // Only destination selection and authority transfer need the fleet lock used by drains.
      // NO KEY UPDATE protects immutable worker identities without blocking
      // foreign-key checks from party-local settlement transactions.
      // Both paths retain the same ownership -> transfer lock order.
      const workers = lockWorkerInventory
        ? await transaction
            .select()
            .from(workerInstances)
            .where(eq(workerInstances.installationId, known.installationId))
            .orderBy(workerInstances.id)
            .for('no key update')
        : [];
      await transaction.select().from(partyOwnership).where(eq(partyOwnership.partyId, known.partyId)).for('update');
      const [row] = await transaction
        .select()
        .from(partyTransfers)
        .where(and(eq(partyTransfers.id, operationId), eq(partyTransfers.partyId, known.partyId)))
        .for('update');
      if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
      return effect(transaction, this.mapper.transfer(row), workers);
    });
  }
}
