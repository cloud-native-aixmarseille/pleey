import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import type { games } from '@pleey/backend-database/schema';

/** Infrastructure-only collaboration: composition supplies the authoring module's lock order. */
export type AuthoredGameLock = (transaction: DatabaseTransaction, gameId: string) => Promise<typeof games.$inferSelect>;
export const AuthoredGameLockProvider = Symbol('AuthoredGameLock');
