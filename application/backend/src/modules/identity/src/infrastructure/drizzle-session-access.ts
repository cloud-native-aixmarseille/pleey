import { Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { authSessions, identityRetirements, users } from '@pleey/backend-database/schema';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  CurrentIdentitySessions,
  type IdentitySessionFacts,
} from '../domain/value-objects/current-identity-sessions.js';

@Injectable()
export class DrizzleSessionAccess {
  /** Protected mutations hold identity-first user locks until their effects commit. */
  async read(
    database: Database | DatabaseTransaction,
    sessionIds: readonly string[],
  ): Promise<CurrentIdentitySessions> {
    if (sessionIds.length === 0) return new CurrentIdentitySessions([], 0);
    const rows = await database
      .select({
        sessionId: authSessions.id,
        expiresAt: authSessions.expiresAt,
        user: { id: users.id, username: users.username, isAnonymous: users.isAnonymous },
        banned: users.banned,
        deletedAt: users.deletedAt,
        retirementId: identityRetirements.userId,
        readAtMs: sql<number>`floor(extract(epoch from clock_timestamp()) * 1000)::bigint`,
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
      .where(inArray(authSessions.id, [...new Set(sessionIds)]));
    return new CurrentIdentitySessions(
      rows.map(({ retirementId, ...row }): IdentitySessionFacts => ({ ...row, retiring: retirementId !== null })),
      Number(rows.at(-1)?.readAtMs ?? 0),
    );
  }
}
