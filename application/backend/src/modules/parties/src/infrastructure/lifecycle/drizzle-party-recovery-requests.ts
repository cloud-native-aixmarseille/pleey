import { type Database } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, partyTransfers, workerInstances } from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CoordinationOperationKind } from '../../application/lifecycle/ports/party-coordination.js';
import { PartyRecoveryRequests } from '../../application/lifecycle/ports/party-recovery-requests.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { LifecycleRejection } from '../../domain/lifecycle/enums/lifecycle-rejection.js';
import { PartyTransferPolicy } from '../../domain/lifecycle/services/party-transfer-policy.js';
import { COORDINATION_START_QUEUE } from './coordination-start-queue.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzlePartyRecoveryRequests extends PartyRecoveryRequests {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
    private readonly policy: PartyTransferPolicy,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }

  async request(installationId: string, partyId: string) {
    // A reconnect storm can observe one committed operation without competing
    // with destination preparation for the fleet locks. Never mutate from this snapshot.
    const [observed] = await this.database
      .select({ transfer: getTableColumns(partyTransfers), generation: partyOwnership.generation })
      .from(partyTransfers)
      .innerJoin(partyOwnership, eq(partyOwnership.partyId, partyTransfers.partyId))
      .innerJoin(parties, eq(parties.id, partyTransfers.partyId))
      .where(
        and(
          eq(partyTransfers.installationId, installationId),
          eq(partyTransfers.partyId, partyId),
          isNull(partyTransfers.terminalAt),
          isNull(parties.deletedAt),
        ),
      );
    if (observed) {
      const current = this.mapper.transfer(observed.transfer);
      if (this.policy.canReuseRecovery(current, observed.generation)) return current;
    }

    return this.database.transaction(async (transaction) => {
      const workers = await transaction
        .select()
        .from(workerInstances)
        .where(eq(workerInstances.installationId, installationId))
        .orderBy(workerInstances.id)
        .for('no key update');
      const [party] = await transaction
        .select({ id: parties.id })
        .from(parties)
        .where(and(eq(parties.id, partyId), isNull(parties.deletedAt)));
      if (!party) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.SOURCE_CHANGED });
      await transaction
        .insert(partyOwnership)
        .values({
          partyId,
          generation: 0,
          expiresAt: sql`clock_timestamp()`,
        })
        .onConflictDoNothing();
      const [ownership] = await transaction
        .select({
          workerInstanceId: partyOwnership.workerInstanceId,
          generation: partyOwnership.generation,
          occupied: sql<boolean>`(${partyOwnership.leaseToken} IS NOT NULL OR ${partyOwnership.transferId} IS NOT NULL)
          AND ${partyOwnership.expiresAt} > clock_timestamp()`,
        })
        .from(partyOwnership)
        .where(eq(partyOwnership.partyId, partyId))
        .for('update');
      const [row] = await transaction
        .select()
        .from(partyTransfers)
        .where(
          and(
            eq(partyTransfers.installationId, installationId),
            eq(partyTransfers.partyId, partyId),
            isNull(partyTransfers.terminalAt),
          ),
        )
        .for('update');
      const previous = row ? this.mapper.transfer(row) : null;
      const decision = this.policy.recoveryRequest({
        operationId: uuidv7(),
        installationId,
        partyId,
        ownership,
        previous,
        managedSource: workers.some((worker) => worker.id === ownership.workerInstanceId),
      });
      if (!decision || decision === previous) return decision;
      const { activatedAtMs: _activated, resumeAfterMs: _resume, ...record } = decision;
      if (previous)
        await transaction
          .update(partyTransfers)
          .set({
            ...record,
            activatedAt: null,
            resumeAfter: null,
            coordinationStartedAt: null,
          })
          .where(eq(partyTransfers.id, decision.id));
      else await transaction.insert(partyTransfers).values(record);
      await this.jobs.send(
        COORDINATION_START_QUEUE,
        {
          version: 1,
          installationId,
          operationId: decision.id,
          kind: CoordinationOperationKind.TRANSFER,
        },
        { db: jobTransaction(transaction) },
      );
      return decision;
    });
  }
}
