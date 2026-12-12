import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { partyTransfers, workerDrains, workerInstances } from '@pleey/backend-database/schema';
import { and, eq } from 'drizzle-orm';
import { WorkerLifecycleInspection } from '../../application/lifecycle/ports/worker-lifecycle-inspection.js';
import { LifecycleRecordMapper } from './lifecycle-record.mapper.js';

@Injectable()
export class DrizzleWorkerLifecycleInspection extends WorkerLifecycleInspection {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly mapper: LifecycleRecordMapper,
  ) {
    super();
  }
  async read(installationId: string, workerInstanceId: string) {
    return this.database.transaction(async (transaction) => {
      const [worker] = await transaction
        .select()
        .from(workerInstances)
        .where(and(eq(workerInstances.installationId, installationId), eq(workerInstances.id, workerInstanceId)))
        .for('share');
      if (!worker) return null;
      const [drain] = worker.drainId
        ? await transaction.select().from(workerDrains).where(eq(workerDrains.id, worker.drainId))
        : [];
      const transfers = drain
        ? await transaction.select().from(partyTransfers).where(eq(partyTransfers.drainId, drain.id))
        : [];
      return {
        worker: this.mapper.worker(worker),
        drain: drain ? this.mapper.drain(drain) : null,
        transfers: transfers.map((transfer) => this.mapper.transfer(transfer)),
      };
    });
  }
}
