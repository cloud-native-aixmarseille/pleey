import type { Database } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, partyTransfers, workerDrains } from '@pleey/backend-database/schema';
import { jobTransaction, type PgBoss } from '@pleey/backend-jobs/runtime';
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import {
  CoordinationOperationKind,
  type CoordinationStart,
} from '../../application/lifecycle/ports/party-coordination.js';
import { PartyLifecycleReconciliation } from '../../application/lifecycle/ports/party-lifecycle-reconciliation.js';
import { COORDINATION_START_QUEUE } from './coordination-start-queue.js';

export class DrizzlePartyLifecycleReconciliation extends PartyLifecycleReconciliation {
  constructor(
    private readonly database: Database,
    private readonly jobs: PgBoss,
  ) {
    super();
  }
  async expiredParties(after: string | null, limit: number): Promise<readonly string[]> {
    return (
      await this.database
        .select({ id: parties.id })
        .from(parties)
        .innerJoin(partyOwnership, eq(parties.id, partyOwnership.partyId))
        .where(
          and(
            isNull(parties.deletedAt),
            isNull(parties.endedAt),
            after ? gt(parties.id, after) : undefined,
            or(
              and(isNull(partyOwnership.leaseToken), isNull(partyOwnership.transferId)),
              lte(partyOwnership.expiresAt, sql`clock_timestamp()`),
            ),
          ),
        )
        .orderBy(parties.id)
        .limit(limit)
    ).map((row) => row.id);
  }
  async unfinished(installationId: string): Promise<readonly CoordinationStart[]> {
    const [drains, transfers] = await Promise.all([
      this.database
        .select({ id: workerDrains.id })
        .from(workerDrains)
        .where(and(eq(workerDrains.installationId, installationId), isNull(workerDrains.terminalAt))),
      this.database
        .select({ id: partyTransfers.id })
        .from(partyTransfers)
        .where(and(eq(partyTransfers.installationId, installationId), isNull(partyTransfers.terminalAt))),
    ]);
    return [
      ...drains.map((row) => ({
        version: 1 as const,
        installationId,
        operationId: row.id,
        kind: CoordinationOperationKind.DRAIN,
      })),
      ...transfers.map((row) => ({
        version: 1 as const,
        installationId,
        operationId: row.id,
        kind: CoordinationOperationKind.TRANSFER,
      })),
    ];
  }
  async requestDelivery(operation: CoordinationStart): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const table = operation.kind === CoordinationOperationKind.DRAIN ? workerDrains : partyTransfers;
      const [row] = await transaction
        .select({ id: table.id })
        .from(table)
        .where(
          and(
            eq(table.id, operation.operationId),
            eq(table.installationId, operation.installationId),
            isNull(table.terminalAt),
          ),
        )
        .for('share');
      if (!row) return;
      await this.jobs.send(COORDINATION_START_QUEUE, operation, {
        db: jobTransaction(transaction),
        singletonKey: `${operation.installationId}:${operation.kind}:${operation.operationId}`,
        singletonSeconds: 2,
      });
    });
  }
}
