import { Injectable } from '@nestjs/common';
import { type Database, type DatabaseTransaction, InjectDrizzle } from '@pleey/backend-database/runtime';
import { partyOwnership, partyTransfers, workerInstances } from '@pleey/backend-database/schema';
import { and, count, eq, gt, isNotNull, ne, or, sql } from 'drizzle-orm';
import { WorkerInstancePersistence } from '../../application/lifecycle/ports/worker-instance-persistence.js';
import type { PreparedPartyOwnership } from '../../application/shared/ports/party-ownership.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import type { WorkerInstanceIdentity } from '../../domain/lifecycle/entities/worker-instance.js';
import { LifecycleRejection } from '../../domain/lifecycle/enums/lifecycle-rejection.js';
import { WorkerAdmissionState } from '../../domain/lifecycle/enums/worker-admission-state.js';
import { WorkerInstancePolicy } from '../../domain/lifecycle/services/worker-instance-policy.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

@Injectable()
export class DrizzleWorkerInstancePersistence extends WorkerInstancePersistence {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly policy: WorkerInstancePolicy,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }

  async register(identity: WorkerInstanceIdentity) {
    return this.database.transaction(async (transaction) => {
      await transaction.insert(workerInstances).values(this.policy.register(identity, null)).onConflictDoNothing();
      const [row] = await transaction
        .select()
        .from(workerInstances)
        .where(eq(workerInstances.id, identity.id))
        .for('no key update');
      return this.policy.register(identity, this.mapper.worker(row));
    });
  }
  async read(installationId: string, workerInstanceId: string) {
    const [row] = await this.database
      .select()
      .from(workerInstances)
      .where(and(eq(workerInstances.id, workerInstanceId), eq(workerInstances.installationId, installationId)));
    return row ? this.mapper.worker(row) : null;
  }
  async listUnsettled(installationId: string) {
    return (
      await this.database
        .select()
        .from(workerInstances)
        .where(
          and(
            eq(workerInstances.installationId, installationId),
            or(ne(workerInstances.admission, WorkerAdmissionState.RETIRED), eq(workerInstances.routeReady, true)),
          ),
        )
    )
      .map((row) => this.mapper.worker(row))
      .filter((worker) => this.policy.requiresReconciliation(worker));
  }
  async retire(installationId: string, workerInstanceId: string, generation: number) {
    await this.database.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(workerInstances)
        .where(and(eq(workerInstances.id, workerInstanceId), eq(workerInstances.installationId, installationId)))
        .for('no key update');
      if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
      const decision = this.policy.retire(this.mapper.worker(row), generation);
      await transaction
        .update(workerInstances)
        .set({ admission: decision.admission, routeReady: decision.routeReady })
        .where(eq(workerInstances.id, workerInstanceId));
    });
  }
  async ownedParties(workerInstanceId: string) {
    const [row] = await this.database
      .select({ count: count() })
      .from(partyOwnership)
      .where(
        and(
          eq(partyOwnership.workerInstanceId, workerInstanceId),
          gt(partyOwnership.expiresAt, sql`clock_timestamp()`),
          or(isNotNull(partyOwnership.leaseToken), isNotNull(partyOwnership.transferId)),
        ),
      );
    return row.count;
  }
  async route(installationId: string, workerInstanceId: string, generation: number, ready: boolean) {
    return this.database.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(workerInstances)
        .where(and(eq(workerInstances.id, workerInstanceId), eq(workerInstances.installationId, installationId)))
        .for('no key update');
      if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.STALE_WORKER });
      const decision = this.policy.route(this.mapper.worker(row), generation, ready);
      await transaction
        .update(workerInstances)
        .set({ admission: decision.admission, routeReady: decision.routeReady })
        .where(eq(workerInstances.id, workerInstanceId));
      return decision;
    });
  }
  /** Joins the native lease transaction so closing admission cannot race a fresh ownership acquisition. */
  async lockForPlacement(
    transaction: DatabaseTransaction,
    workerInstanceId: string,
    partyId: string,
    preparation?: PreparedPartyOwnership,
  ): Promise<boolean> {
    const [row] = await transaction
      .select()
      .from(workerInstances)
      .where(eq(workerInstances.id, workerInstanceId))
      .for('share');
    const [lease] = await transaction
      .select({
        reserved: sql<boolean>`${partyOwnership.workerInstanceId} = ${workerInstanceId}
        AND ${partyOwnership.transferId} = ${preparation?.operationId ?? null} AND ${partyOwnership.leaseToken} IS NULL
        AND ${partyOwnership.expiresAt} > clock_timestamp()`,
      })
      .from(partyOwnership)
      .where(eq(partyOwnership.partyId, partyId))
      .for('update');
    const [transfer] = preparation
      ? await transaction
          .select()
          .from(partyTransfers)
          .where(and(eq(partyTransfers.id, preparation.operationId), eq(partyTransfers.partyId, partyId)))
          .for('share')
      : [];
    const reserved =
      lease?.reserved === true &&
      this.policy.acceptsReservation(workerInstanceId, transfer ? this.mapper.transfer(transfer) : null, preparation);
    // Recorded ownership is restored only through a durable transfer reservation.
    // Native IPC fallback must not become an independent recovery scheduler.
    return this.policy.acceptsPlacement(row ? this.mapper.worker(row) : null, Boolean(reserved), Boolean(lease));
  }
}
