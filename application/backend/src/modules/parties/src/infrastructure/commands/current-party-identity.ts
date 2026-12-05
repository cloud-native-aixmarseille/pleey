import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { authSessions, identityRetirements, users } from '@pleey/backend-database/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { PartyConnectionIdentity } from '../../application/player/ports/party-admission.js';
import { PartyCommandNotAvailableError } from '../../domain/errors/party-command-not-available.error.js';

/** Call after locking this user's row, in the same transaction as the protected effect. */
export async function currentPartyIdentity(transaction: DatabaseTransaction, identity: PartyConnectionIdentity) {
  const [user] = await transaction
    .select({
      id: users.id,
      username: users.username,
      isAnonymous: users.isAnonymous,
    })
    .from(users)
    .innerJoin(authSessions, eq(authSessions.userId, users.id))
    .leftJoin(identityRetirements, eq(identityRetirements.userId, users.id))
    .where(
      and(
        eq(users.id, identity.userId),
        eq(authSessions.id, identity.sessionId),
        eq(users.banned, false),
        isNull(users.deletedAt),
        isNull(identityRetirements.userId),
        sql`${authSessions.expiresAt} > clock_timestamp()`,
      ),
    );
  if (!user) throw new PartyCommandNotAvailableError({ reason: 'sessionRevoked' });
  return user;
}
