import { Module } from '@nestjs/common';
import { AccountAccessPolicy } from '../domain/services/account-access-policy.js';
import { DrizzleAccountAccess } from '../infrastructure/drizzle-account-access.js';
import { DrizzleSessionAccess } from '../infrastructure/drizzle-session-access.js';
@Module({
  providers: [AccountAccessPolicy, DrizzleAccountAccess, DrizzleSessionAccess],
  exports: [AccountAccessPolicy, DrizzleAccountAccess, DrizzleSessionAccess],
})
export class IdentityAccessModule {}
