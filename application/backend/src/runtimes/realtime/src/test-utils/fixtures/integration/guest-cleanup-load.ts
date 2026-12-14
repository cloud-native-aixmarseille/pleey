import assert from 'node:assert/strict';
import type { Database } from '@pleey/backend-database/runtime';
import { users } from '@pleey/backend-database/schema';
import { type GuestRetirementOperation, RetireGuestUseCase } from '@pleey/backend-identity/application';
import { GuestRetirementPolicy } from '@pleey/backend-identity/domain';
import {
  DrizzleGuestRetirement,
  GUEST_RETIREMENT_QUEUE,
  identityJobQueues,
} from '@pleey/backend-identity/infrastructure';
import { createJobClient, JobClientMode, type PgBoss } from '@pleey/backend-jobs/runtime';
import { PartyIdentityMutationPolicy } from '@pleey/backend-parties/domain';
import { PgBossPartyIdentityDelivery } from '@pleey/backend-parties/infrastructure';
import { DrizzleGuestParticipationRetirement } from '@pleey/backend-parties/persistence';
import { v7 as uuidv7 } from 'uuid';

/** Real ordinary work sharing the serving process's bounded pool, as in the bundle image. */
export class GuestCleanupLoad {
  private jobs?: PgBoss;
  private retirement?: RetireGuestUseCase;
  completed = 0;
  readonly failures: Error[] = [];

  async prepare(database: Database, persistQueueStats = false): Promise<void> {
    const migrator = createJobClient(database, { mode: JobClientMode.MIGRATION, instanceName: 'load-migration' });
    migrator.on('error', (error) => {
      this.failures.push(error);
    });
    try {
      await migrator.start();
      const queue = identityJobQueues.find((queue) => queue.name === GUEST_RETIREMENT_QUEUE);
      assert(queue);
      await migrator.createQueue(queue.name, queue.options);
    } finally {
      await migrator.stop();
    }
    this.jobs = createJobClient(database, {
      mode: JobClientMode.WORKER,
      instanceName: 'load-cleanup',
      persistQueueStats,
    });
    this.jobs.on('error', (error) => {
      this.failures.push(error);
    });
    await this.jobs.start();
    const retirement = new DrizzleGuestRetirement(
      database,
      this.jobs,
      new GuestRetirementPolicy(),
      new DrizzleGuestParticipationRetirement(new PartyIdentityMutationPolicy()),
    );
    const delivery = new PgBossPartyIdentityDelivery(this.jobs);
    this.retirement = new RetireGuestUseCase(retirement, {
      execute: (operation, signal) => delivery.expire(operation, signal),
    });
    await database.insert(users).values(
      Array.from({ length: 400 }, () => {
        const id = uuidv7();
        return {
          id,
          username: `expired-${id}`,
          email: `${id}@anonymous.test`,
          isAnonymous: true,
          createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        };
      }),
    );
    for (let batch = 0; batch < 4; batch++) await retirement.acceptCandidates(100);
  }

  async start(): Promise<void> {
    const { jobs, retirement } = this;
    assert(jobs && retirement);
    await jobs.work<GuestRetirementOperation>(
      GUEST_RETIREMENT_QUEUE,
      { batchSize: 1, localConcurrency: 2 },
      async ([job]) => {
        try {
          await retirement.execute(job.data, job.signal);
          this.completed++;
        } catch (error) {
          this.failures.push(error instanceof Error ? error : new Error('LOAD_CLEANUP_FAILED'));
          throw error;
        }
      },
    );
  }

  async close(): Promise<void> {
    await this.jobs?.stop();
  }
}
