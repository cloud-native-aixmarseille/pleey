import { Injectable } from '@nestjs/common';
import type { Database, DatabaseTransaction } from '@pleey/backend-database/runtime';
import { authSessions, identityRetirements, users } from '@pleey/backend-database/schema';
import { sql } from 'drizzle-orm';
import {
  CurrentIdentitySessions,
  type IdentitySessionFacts,
} from '../domain/value-objects/current-identity-sessions.js';

type SessionRow = Omit<IdentitySessionFacts, 'user' | 'expiresAt' | 'deletedAt'> &
  Pick<IdentitySessionFacts['user'], 'id' | 'username' | 'isAnonymous'> & {
    readonly expiresAt: string;
    readonly deletedAt: string | null;
    readonly readAtMs: string;
  };

@Injectable()
export class DrizzleSessionAccess {
  /** Protected mutations hold identity-first user locks until their effects commit. */
  async read(
    database: Database | DatabaseTransaction,
    sessionIds: readonly string[],
  ): Promise<CurrentIdentitySessions> {
    if (sessionIds.length === 0) return new CurrentIdentitySessions([], 0);
    const { rows } = await database.execute<SessionRow>(sql`
      SELECT s.id AS "sessionId", s.expires_at AS "expiresAt",
        u.id, u.username, u.is_anonymous AS "isAnonymous", u.banned, u.deleted_at AS "deletedAt",
        r.user_id IS NOT NULL AS retiring,
        floor(extract(epoch from clock_timestamp()) * 1000)::bigint AS "readAtMs"
      FROM ${authSessions} s INNER JOIN ${users} u ON u.id = s.user_id
      LEFT JOIN ${identityRetirements} r ON r.user_id = u.id
      WHERE s.id = ANY(${sql.param([...new Set(sessionIds)])}::uuid[])`);
    return new CurrentIdentitySessions(
      rows.map(
        ({ id, username, isAnonymous, expiresAt, deletedAt, readAtMs: _readAtMs, ...row }): IdentitySessionFacts => ({
          ...row,
          user: { id, username, isAnonymous },
          expiresAt: new Date(expiresAt),
          deletedAt: deletedAt === null ? null : new Date(deletedAt),
        }),
      ),
      Number(rows.at(-1)?.readAtMs ?? 0),
    );
  }
}
