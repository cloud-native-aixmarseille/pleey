import { Injectable } from '@nestjs/common';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { users } from '@pleey/backend-database/schema';
import { eq } from 'drizzle-orm';
import { AccountAccessPolicy } from '../domain/services/account-access-policy.js';
@Injectable()
export class DrizzleAccountAccess {
  constructor(private readonly policy: AccountAccessPolicy) {}
  async registered(transaction: DatabaseTransaction, userId: string): Promise<boolean> {
    const [account] = await transaction
      .select({ deletedAt: users.deletedAt, banned: users.banned, isAnonymous: users.isAnonymous })
      .from(users)
      .where(eq(users.id, userId))
      .for('share');
    return this.policy.isRegistered(account);
  }
}
