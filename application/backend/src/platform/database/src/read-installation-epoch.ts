import { eq } from 'drizzle-orm';
import type { Database } from './database.js';
import { installationState } from './schema.js';

/** Restore rotates this identity before serving processes can accept old coordination commands. */
export async function readInstallationEpoch(database: Database): Promise<string> {
  const [installation] = await database
    .select({ epoch: installationState.authorityEpoch })
    .from(installationState)
    .where(eq(installationState.id, 1));
  if (!installation) throw new Error('INSTALLATION_NOT_READY');
  return installation.epoch;
}
