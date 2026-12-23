import { setTimeout as delay } from 'node:timers/promises';
import type { PgBoss } from '@pleey/backend-jobs/runtime';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { ReleaseUpgradeErrorCode } from '../../domain/release-upgrade-error-code.js';

// Allow pg-boss to reclaim a build interrupted during its five-minute liveness grace period.
const QUEUE_MIGRATION_TIMEOUT_MS = 10 * 60_000;

/** Serving roles run with migrate disabled. Only this process can finish pending index builds. */
export async function waitForQueueMigrations(jobs: PgBoss, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + QUEUE_MIGRATION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const migrations = await jobs.getBamStatus();
    if (migrations.every(({ status }) => status === 'completed')) return;
    // pg-boss can retry failed commands. Rejected commands require operator intervention.
    if (migrations.some(({ status }) => !['completed', 'pending', 'in_progress', 'failed'].includes(status))) break;
    await delay(1000, undefined, { signal });
  }
  throw new OperationalError(ReleaseUpgradeErrorCode.DATABASE_QUEUE_MIGRATION_INCOMPLETE);
}
