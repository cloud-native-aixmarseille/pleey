import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { parties, partyOwnership, workerInstances } from '@pleey/backend-database/schema';
import { and, eq, sql } from 'drizzle-orm';
import { PartyExecutionLookup } from '../../application/lifecycle/ports/party-execution-lookup.js';
import { PartyExecutionPolicy } from '../../domain/lifecycle/services/party-execution-policy.js';

@Injectable()
export class DrizzlePartyExecutionLookup extends PartyExecutionLookup {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly policy: PartyExecutionPolicy,
  ) {
    super();
  }
  async resolve(installationId: string, partyId: string) {
    const [row] = await this.database
      .select({
        leaseId: partyOwnership.partyId,
        processId: workerInstances.processId,
        leaseActive: sql<boolean>`${partyOwnership.leaseToken} IS NOT NULL AND ${partyOwnership.expiresAt} > clock_timestamp()`,
        ownershipOccupied: sql<boolean>`(${partyOwnership.leaseToken} IS NOT NULL OR ${partyOwnership.transferId} IS NOT NULL)
          AND ${partyOwnership.expiresAt} > clock_timestamp()`,
      })
      .from(parties)
      .leftJoin(partyOwnership, eq(partyOwnership.partyId, parties.id))
      .leftJoin(
        workerInstances,
        and(
          eq(workerInstances.id, partyOwnership.workerInstanceId),
          eq(workerInstances.installationId, installationId),
        ),
      )
      .where(and(eq(parties.id, partyId), sql`${parties.deletedAt} IS NULL`));
    return this.policy.resolve({
      exists: Boolean(row),
      leaseRecorded: Boolean(row?.leaseId),
      leaseActive: row?.leaseActive === true,
      ownershipOccupied: row?.ownershipOccupied === true,
      processId: row?.processId ?? null,
    });
  }
}
