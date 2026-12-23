import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
export interface GuestParticipationRetirement {
  detachEndedHistory(transaction: DatabaseTransaction, userId: string): Promise<void>;
}
