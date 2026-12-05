import type { Database } from '@pleey/backend-database/runtime';
import { parties } from '@pleey/backend-database/schema';
import { OperationalError } from '@pleey/backend-primitives/errors';
import { and, gt, isNull } from 'drizzle-orm';
import type { PartyActivationCatalog } from '../../application/shared/ports/party-runtime-operations.js';

export class DrizzlePartyActivationCatalog implements PartyActivationCatalog {
  constructor(private readonly database: Database) {}
  async pending(afterId: string | null, limit: number): Promise<readonly string[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
      throw new OperationalError('INVALID_PARTY_RECOVERY_BATCH');
    const rows = await this.database
      .select({ id: parties.id })
      .from(parties)
      .where(and(isNull(parties.deletedAt), isNull(parties.endedAt), afterId ? gt(parties.id, afterId) : undefined))
      .orderBy(parties.id)
      .limit(limit);
    return rows.map((row) => row.id);
  }
}
