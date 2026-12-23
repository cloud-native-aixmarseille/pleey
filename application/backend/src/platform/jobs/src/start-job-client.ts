import type { PgBoss } from 'pg-boss';

/**
 * Queue definitions are migrated before serving traffic. Resolve their native metadata before
 * a business transaction owns a connection; lazy cache reads must not compete with it in a small pool.
 */
export async function startJobClient(client: PgBoss, requiredQueues: readonly string[]): Promise<void> {
  try {
    await client.start();
    for (const queue of requiredQueues) await client.findJobs(queue, { limit: 1 });
  } catch (error) {
    await client.stop();
    throw error;
  }
}
