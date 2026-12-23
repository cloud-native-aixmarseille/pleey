import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
/** Workspace-owned permissions resolved under the publication transaction's locks. */
export abstract class ThemeMediaAccess {
  abstract lock(
    transaction: DatabaseTransaction,
    organizationId: string,
    userId: string,
  ): Promise<{ readonly allowed: boolean; readonly managementAllowed: boolean }>;
}
