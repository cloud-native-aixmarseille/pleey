import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, partyTransfers, workerInstances } from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CoordinationOperationKind } from '../../application/lifecycle/ports/party-coordination.js';
import { WorkerPressurePersistence } from '../../application/lifecycle/ports/worker-pressure-persistence.js';
import type { FleetCapacity } from '../../domain/lifecycle/entities/worker-instance.js';
import { PartyTransferKind, PartyTransferState } from '../../domain/lifecycle/enums/party-transfer-state.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerPressurePolicy } from '../../domain/lifecycle/services/worker-pressure-policy.js';
import { COORDINATION_START_QUEUE } from './coordination-start-queue.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzleWorkerPressurePersistence extends WorkerPressurePersistence {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
    private readonly policy: WorkerPressurePolicy,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }

  async request(installationId: string, fleet: FleetCapacity, sourceWorkerIds: readonly string[]) {
    return this.database.transaction(async (transaction) => {
      const workers = await transaction
        .select()
        .from(workerInstances)
        .where(
          and(
            eq(workerInstances.installationId, installationId),
            ne(workerInstances.admission, WorkerAdmissionState.RETIRED),
          ),
        )
        .orderBy(workerInstances.id)
        .for('no key update');
      const {
        rows: [history],
      } = await transaction.execute<{
        pending: boolean;
        lastTransferAtMs: string | null;
        nowMs: string;
      }>(sql`SELECT
        EXISTS(SELECT 1 FROM ${partyTransfers} WHERE installation_id = ${installationId} AND terminal_at IS NULL) AS pending,
        (SELECT floor(extract(epoch from max(terminal_at)) * 1000)::bigint FROM ${partyTransfers}
          WHERE installation_id = ${installationId}) AS "lastTransferAtMs",
        floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS "nowMs"`);
      const ownership = await transaction
        .select({
          workerInstanceId: partyOwnership.workerInstanceId,
          expiresAt: partyOwnership.expiresAt,
        })
        .from(partyOwnership)
        .innerJoin(parties, eq(parties.id, partyOwnership.partyId))
        .where(and(isNull(parties.endedAt), isNull(parties.deletedAt)));
      const selected = this.policy.select({
        fleet,
        sources: sourceWorkerIds,
        workers: workers.map((worker) => this.mapper.worker(worker)),
        transferPending: history.pending,
        ownership: ownership.map((owner) => ({
          workerInstanceId: owner.workerInstanceId,
          expiresAtMs: owner.expiresAt.getTime(),
        })),
        lastTransferAtMs: history.lastTransferAtMs === null ? null : Number(history.lastTransferAtMs),
        nowMs: Number(history.nowMs),
      });
      if (!selected) return null;
      const [owner] = await transaction
        .select()
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, selected.room.partyId))
        .for('update');
      const [party] = await transaction
        .select({ endedAt: parties.endedAt, deletedAt: parties.deletedAt })
        .from(parties)
        .where(eq(parties.id, selected.room.partyId))
        .for('share');
      const {
        rows: [clock],
      } = await transaction.execute<{ nowMs: string }>(
        sql`SELECT floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS "nowMs"`,
      );
      if (
        !this.policy.ownsCandidate(
          selected.source.workerInstanceId,
          owner,
          party,
          Number(clock.nowMs),
          fleet.observedAtMs,
        )
      )
        return null;
      const id = uuidv7();
      const [record] = await transaction
        .insert(partyTransfers)
        .values({
          id,
          installationId,
          partyId: selected.room.partyId,
          kind: PartyTransferKind.HANDOVER,
          state: PartyTransferState.REQUESTED,
          sourceWorkerInstanceId: selected.source.workerInstanceId,
          sourceRoomId: selected.room.roomId,
          sourceGeneration: owner.generation,
        })
        .returning();
      await this.jobs.send(
        COORDINATION_START_QUEUE,
        {
          version: 1,
          installationId,
          operationId: id,
          kind: CoordinationOperationKind.TRANSFER,
        },
        { db: jobTransaction(transaction) },
      );
      return this.mapper.transfer(record);
    });
  }
}
