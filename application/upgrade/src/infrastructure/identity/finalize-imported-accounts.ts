import { randomBytes } from 'node:crypto';
import type { Database } from '@pleey/backend-database/runtime';
import { authAccounts } from '@pleey/backend-database/schema';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, isNull } from 'drizzle-orm';

/** Migration-only initialization. No imported credential is revealed or usable by its former owner. */
export async function finalizeImportedAccounts(database: Database): Promise<void> {
  for (;;) {
    const accounts = await database
      .select({ id: authAccounts.id })
      .from(authAccounts)
      .where(and(eq(authAccounts.providerId, 'credential'), isNull(authAccounts.password)))
      .orderBy(authAccounts.id)
      .limit(100);
    if (accounts.length === 0) return;
    for (const account of accounts) {
      const password = await hashPassword(randomBytes(48).toString('base64url'));
      await database
        .update(authAccounts)
        .set({ password })
        .where(and(eq(authAccounts.id, account.id), isNull(authAccounts.password)));
    }
  }
}
