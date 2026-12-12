import type { Database } from '@pleey/backend-database/runtime';
import { partyTransfers, workerDrains } from '@pleey/backend-database/schema';
import { and, eq, sql } from 'drizzle-orm';
import {
  CoordinationOperationKind,
  type CoordinationStart,
  PartyCoordinationDelivery,
} from '../../application/lifecycle/ports/party-coordination.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';
import { LifecycleRejection } from '../../domain/lifecycle/enums/lifecycle-rejection.js';
import { CoordinationDeliveryPolicy } from '../../domain/lifecycle/services/coordination-delivery-policy.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzleCoordinationDelivery extends PartyCoordinationDelivery {
  constructor(
    private readonly database: Database,
    private readonly policy: CoordinationDeliveryPolicy,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }

  async read(operation: CoordinationStart) {
    if (operation.kind === CoordinationOperationKind.DRAIN) {
      const [row] = await this.database
        .select()
        .from(workerDrains)
        .where(
          and(eq(workerDrains.id, operation.operationId), eq(workerDrains.installationId, operation.installationId)),
        );
      if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.DRAIN_CONFLICT });
      return {
        terminal: this.policy.terminal(this.mapper.drain(row).state),
        started: row.coordinationStartedAt !== null,
      };
    }
    const [row] = await this.database
      .select()
      .from(partyTransfers)
      .where(
        and(eq(partyTransfers.id, operation.operationId), eq(partyTransfers.installationId, operation.installationId)),
      );
    if (!row) throw new PartyCommandNotAvailableError({ reason: LifecycleRejection.TRANSFER_CHANGED });
    return {
      terminal: this.policy.terminal(this.mapper.transfer(row).state),
      started: row.coordinationStartedAt !== null,
    };
  }

  async accepted(operation: CoordinationStart) {
    if (operation.kind === CoordinationOperationKind.DRAIN) {
      await this.database
        .update(workerDrains)
        .set({ coordinationStartedAt: sql`clock_timestamp()` })
        .where(
          and(eq(workerDrains.id, operation.operationId), eq(workerDrains.installationId, operation.installationId)),
        );
    } else {
      await this.database
        .update(partyTransfers)
        .set({ coordinationStartedAt: sql`clock_timestamp()` })
        .where(
          and(
            eq(partyTransfers.id, operation.operationId),
            eq(partyTransfers.installationId, operation.installationId),
          ),
        );
    }
  }
}
