import type { Database } from '@pleey/backend-database/runtime';
import { parties, workerInstances } from '@pleey/backend-database/schema';
import { eq, getTableColumns } from 'drizzle-orm';
import { PartyExecutionRetirement } from '../../application/lifecycle/ports/party-execution-retirement.js';
import { WorkerDrainPolicy } from '../../domain/lifecycle/services/worker-drain-policy.js';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';
import { lockPartyAuthority } from '../ownership/lock-party-authority.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

export class DrizzlePartyExecutionRetirement extends PartyExecutionRetirement {
  constructor(
    private readonly database: Database,
    private readonly policy: WorkerDrainPolicy,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }
  async mayRetireCompleted(authority: PartyAuthority): Promise<boolean> {
    const [candidate] = await this.database
      .select({ worker: getTableColumns(workerInstances), endedAt: parties.endedAt })
      .from(parties)
      .innerJoin(workerInstances, eq(workerInstances.id, authority.workerInstanceId))
      .where(eq(parties.id, authority.partyId));
    // Reconciliation scans live rooms too. Reject ineligible candidates without
    // acquiring ownership locks; a positive result is always rechecked below.
    if (
      !this.policy.mayRetireCompletedParty(
        candidate ? this.mapper.worker(candidate.worker) : null,
        candidate?.endedAt != null,
      )
    )
      return false;
    return this.database.transaction(async (transaction) => {
      const [worker] = await transaction
        .select()
        .from(workerInstances)
        .where(eq(workerInstances.id, authority.workerInstanceId))
        .for('share');
      await lockPartyAuthority(transaction, authority);
      const [party] = await transaction
        .select({ endedAt: parties.endedAt })
        .from(parties)
        .where(eq(parties.id, authority.partyId));
      return this.policy.mayRetireCompletedParty(worker ? this.mapper.worker(worker) : null, party?.endedAt != null);
    });
  }
}
