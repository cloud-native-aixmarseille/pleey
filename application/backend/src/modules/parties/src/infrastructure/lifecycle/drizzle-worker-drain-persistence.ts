import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, partyTransfers, workerDrains, workerInstances } from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { and, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CoordinationOperationKind } from '../../application/lifecycle/ports/party-coordination.js';
import { WorkerDrainPersistence } from '../../application/lifecycle/ports/worker-drain-persistence.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { WorkerDrain, WorkerDrainRequest } from '../../domain/lifecycle/entities/worker-drain.js';
import type {
  FleetCapacity,
  WorkerInstance,
  WorkerSettlement,
} from '../../domain/lifecycle/entities/worker-instance.js';
import { LifecycleRejection } from '../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerDrainAction, WorkerDrainState } from '../../domain/lifecycle/enums/worker-drain-state.js';
import { WorkerDrainPolicy } from '../../domain/lifecycle/services/worker-drain-policy.js';
import { COORDINATION_START_QUEUE } from './coordination-start-queue.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzleWorkerDrainPersistence extends WorkerDrainPersistence {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
    private readonly policy: WorkerDrainPolicy,
    private readonly mapper: LifecycleRecordMapper,
    private readonly maximumObservationAgeMs: number,
  ) {
    super();
  }

  async request(installationId: string, operationId: string): Promise<WorkerDrainRequest> {
    const [row] = await this.database
      .select({
        operationId: workerDrains.id,
        installationId: workerDrains.installationId,
        workerInstanceId: workerDrains.workerInstanceId,
        expectedGeneration: workerDrains.generation,
        platformReference: workerInstances.platformReference,
      })
      .from(workerDrains)
      .innerJoin(workerInstances, eq(workerInstances.id, workerDrains.workerInstanceId))
      .where(and(eq(workerDrains.installationId, installationId), eq(workerDrains.id, operationId)));
    if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DRAIN_CONFLICT });
    return row;
  }

  async read(request: WorkerDrainRequest): Promise<WorkerDrain> {
    return this.database.transaction(async (transaction) => {
      await this.lockWorker(transaction, request);
      return this.lockDrain(transaction, request);
    });
  }

  begin(request: WorkerDrainRequest, capacity: FleetCapacity): Promise<WorkerDrain> {
    return this.database.transaction(async (transaction) => {
      const worker = await this.lockWorker(transaction, request);
      const [existing] = await transaction.select().from(workerDrains).where(eq(workerDrains.id, request.operationId));
      const drain = this.policy.begin(
        this.mapper.worker(worker),
        request,
        existing ? this.mapper.drain(existing) : null,
      );
      if (existing) return drain;
      await transaction.insert(workerDrains).values(drain);
      await transaction.update(workerInstances).set({ drainId: drain.id }).where(eq(workerInstances.id, worker.id));
      await this.jobs.send(
        COORDINATION_START_QUEUE,
        {
          version: 1,
          installationId: request.installationId,
          operationId: drain.id,
          kind: CoordinationOperationKind.DRAIN,
        },
        { db: jobTransaction(transaction) },
      );
      return this.advance(transaction, request, drain, this.mapper.worker(worker), capacity, null);
    });
  }

  cancel(request: WorkerDrainRequest): Promise<WorkerDrain> {
    return this.database.transaction(async (transaction) => {
      const worker = await this.lockWorker(transaction, request);
      const drain = await this.lockDrain(transaction, request);
      if (drain.state === WorkerDrainState.CANCELED) return drain;
      this.policy.assertTarget(this.mapper.worker(worker), request);
      if (this.policy.sourceDisappeared(this.mapper.worker(worker)))
        return WorkerDrainPolicy.terminalStates.includes(drain.state) ? drain : this.abandon(transaction, drain);
      const transfers = await this.transfers(transaction, drain.id);
      const requested = { ...drain, cancellationRequested: true };
      await transaction.update(workerDrains).set({ cancellationRequested: true }).where(eq(workerDrains.id, drain.id));
      if (!this.policy.canCancel(requested, transfers)) return requested;
      return this.applyCancellation(transaction, requested);
    });
  }

  reconcile(
    request: WorkerDrainRequest,
    capacity: FleetCapacity,
    settlement: WorkerSettlement | null,
  ): Promise<WorkerDrain> {
    return this.database.transaction(async (transaction) => {
      const worker = await this.lockWorker(transaction, request);
      const drain = await this.lockDrain(transaction, request);
      if (drain.state === WorkerDrainState.CANCELED || drain.state === WorkerDrainState.COMPLETED) return drain;
      this.policy.assertTarget(this.mapper.worker(worker), request);
      return this.advance(transaction, request, drain, this.mapper.worker(worker), capacity, settlement);
    });
  }

  private async lockWorker(transaction: DatabaseTransaction, request: WorkerDrainRequest) {
    // IDs are immutable. NO KEY UPDATE still serializes state changes and
    // placement's SHARE lock, but allows a transfer's native FK KEY SHARE check.
    // FOR UPDATE here deadlocks with settlement holding the transfer row below.
    const workers = await transaction
      .select()
      .from(workerInstances)
      .where(
        and(
          eq(workerInstances.installationId, request.installationId),
          or(
            ne(workerInstances.admission, WorkerAdmissionState.RETIRED),
            eq(workerInstances.id, request.workerInstanceId),
          ),
        ),
      )
      .orderBy(workerInstances.id)
      .for('no key update');
    const worker = workers.find((row) => row.id === request.workerInstanceId);
    this.policy.assertIdentity(worker ? this.mapper.worker(worker) : null, request);
    if (!worker) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
    return worker;
  }

  private async lockDrain(transaction: DatabaseTransaction, request: WorkerDrainRequest) {
    const [row] = await transaction
      .select()
      .from(workerDrains)
      .where(
        and(
          eq(workerDrains.id, request.operationId),
          eq(workerDrains.installationId, request.installationId),
          eq(workerDrains.workerInstanceId, request.workerInstanceId),
          eq(workerDrains.generation, request.expectedGeneration),
        ),
      )
      .for('no key update');
    if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DRAIN_CONFLICT });
    return this.mapper.drain(row);
  }

  private async transfers(transaction: DatabaseTransaction, drainId: string) {
    return (
      await transaction.select().from(partyTransfers).where(eq(partyTransfers.drainId, drainId)).for('update')
    ).map((row) => this.mapper.transfer(row));
  }

  private async advance(
    transaction: DatabaseTransaction,
    request: WorkerDrainRequest,
    drain: WorkerDrain,
    worker: WorkerInstance,
    capacity: FleetCapacity,
    settlement: WorkerSettlement | null,
  ): Promise<WorkerDrain> {
    const [other] = await transaction
      .select({ id: workerDrains.id })
      .from(workerDrains)
      .where(
        and(
          eq(workerDrains.installationId, request.installationId),
          ne(workerDrains.id, drain.id),
          eq(workerDrains.state, WorkerDrainState.DRAINING),
          isNull(workerDrains.terminalAt),
        ),
      )
      .limit(1);
    const transfers = await this.transfers(transaction, drain.id);
    const unfinishedPartyOwners = (
      await transaction
        .select({ admission: workerInstances.admission, expiresAt: partyOwnership.expiresAt })
        .from(partyOwnership)
        .innerJoin(parties, eq(parties.id, partyOwnership.partyId))
        .leftJoin(workerInstances, eq(workerInstances.id, partyOwnership.workerInstanceId))
        .where(and(isNull(parties.endedAt), isNull(parties.deletedAt)))
    ).map((owner) => ({
      admission: owner.admission as WorkerAdmissionState | null,
      expiresAtMs: owner.expiresAt.getTime(),
    }));
    const competingTransfers = (
      await transaction
        .select()
        .from(partyTransfers)
        .where(
          and(
            or(
              eq(partyTransfers.destinationWorkerInstanceId, drain.workerInstanceId),
              eq(partyTransfers.sourceWorkerInstanceId, drain.workerInstanceId),
            ),
            or(isNull(partyTransfers.drainId), ne(partyTransfers.drainId, drain.id)),
            isNull(partyTransfers.terminalAt),
          ),
        )
    ).map((row) => this.mapper.transfer(row));
    const {
      rows: [clock],
    } = await transaction.execute<{ now: number }>(
      sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS now`,
    );
    const decision = this.policy.advance({
      drain,
      worker,
      transfers,
      capacity,
      settlement,
      anotherDrainActive: Boolean(other),
      unfinishedPartyOwners,
      competingTransfers,
      nowMs: Number(clock.now),
      maximumObservationAgeMs: this.maximumObservationAgeMs,
    });
    if (decision.action === WorkerDrainAction.ABANDON) return this.abandon(transaction, drain);
    if (decision.action === WorkerDrainAction.CANCEL) return this.applyCancellation(transaction, drain);
    if (decision.action === WorkerDrainAction.START) {
      await transaction
        .update(workerInstances)
        .set({ admission: WorkerAdmissionState.DRAINING })
        .where(eq(workerInstances.id, drain.workerInstanceId));
    }
    const allowance = this.policy.transferAllowance(drain, decision, transfers);
    if (allowance > 0) {
      const trackedPartyIds = transfers.map((transfer) => transfer.partyId);
      // Already tracked transfers lock ownership before their transfer row.
      // Excluding those parties avoids reversing that order during slot refill.
      const owned = await transaction
        .select({
          partyId: partyOwnership.partyId,
          generation: partyOwnership.generation,
          ended: sql<boolean>`${parties.endedAt} IS NOT NULL`,
        })
        .from(partyOwnership)
        .innerJoin(parties, eq(parties.id, partyOwnership.partyId))
        .where(
          and(
            eq(partyOwnership.workerInstanceId, drain.workerInstanceId),
            isNotNull(partyOwnership.leaseToken),
            trackedPartyIds.length ? notInArray(partyOwnership.partyId, trackedPartyIds) : undefined,
          ),
        )
        .orderBy(partyOwnership.partyId)
        .for('update', { of: partyOwnership });
      for (const authority of this.policy.selectTransfers(owned, allowance)) {
        const id = uuidv7();
        await transaction.insert(partyTransfers).values({
          id,
          installationId: request.installationId,
          partyId: authority.partyId,
          drainId: drain.id,
          kind: PartyTransferKind.HANDOVER,
          state: PartyTransferState.REQUESTED,
          sourceWorkerInstanceId: drain.workerInstanceId,
          sourceGeneration: authority.generation,
        });
        await this.jobs.send(
          COORDINATION_START_QUEUE,
          {
            version: 1,
            installationId: request.installationId,
            operationId: id,
            kind: CoordinationOperationKind.TRANSFER,
          },
          { db: jobTransaction(transaction) },
        );
      }
    }
    const state =
      decision.action === WorkerDrainAction.START
        ? WorkerDrainState.DRAINING
        : decision.action === WorkerDrainAction.COMPLETE
          ? WorkerDrainState.COMPLETED
          : decision.action === WorkerDrainAction.DEFER
            ? WorkerDrainState.DEFERRED
            : drain.state;
    const [updated] = await transaction
      .update(workerDrains)
      .set({
        state,
        deferral: decision.deferral,
        ...(decision.action === WorkerDrainAction.COMPLETE ? { terminalAt: sql`clock_timestamp()` } : {}),
      })
      .where(eq(workerDrains.id, drain.id))
      .returning();
    if (decision.action === WorkerDrainAction.COMPLETE)
      await transaction
        .update(workerInstances)
        .set({ admission: WorkerAdmissionState.RETIRED })
        .where(eq(workerInstances.id, drain.workerInstanceId));
    return this.mapper.drain(updated);
  }

  private async applyCancellation(transaction: DatabaseTransaction, drain: WorkerDrain): Promise<WorkerDrain> {
    const canceledIds = this.policy.canceledTransferIds(await this.transfers(transaction, drain.id));
    if (canceledIds.length)
      await transaction
        .update(partyTransfers)
        .set({ state: PartyTransferState.CANCELED, terminalAt: sql`clock_timestamp()` })
        .where(inArray(partyTransfers.id, canceledIds));
    const [updated] = await transaction
      .update(workerDrains)
      .set({
        state: WorkerDrainState.CANCELED,
        cancellationRequested: true,
        terminalAt: sql`clock_timestamp()`,
        deferral: null,
      })
      .where(eq(workerDrains.id, drain.id))
      .returning();
    await transaction
      .update(workerInstances)
      .set({
        admission: WorkerAdmissionState.SERVING,
        drainId: null,
        generation: sql`${workerInstances.generation} + 1`,
      })
      .where(eq(workerInstances.id, drain.workerInstanceId));
    return this.mapper.drain(updated);
  }

  private async abandon(transaction: DatabaseTransaction, drain: WorkerDrain): Promise<WorkerDrain> {
    // Recovery owns the in-flight transfers. Do not reopen this worker or cancel its party operations.
    const [updated] = await transaction
      .update(workerDrains)
      .set({ state: WorkerDrainState.CANCELED, terminalAt: sql`clock_timestamp()`, deferral: null })
      .where(eq(workerDrains.id, drain.id))
      .returning();
    return this.mapper.drain(updated);
  }
}
