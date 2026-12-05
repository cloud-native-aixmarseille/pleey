import type { identityTransfers } from '@pleey/backend-database/schema';
import type { IdentityTransferView } from '@pleey/backend-identity/api';

/** Decode the identity-owned record without importing its adapter implementation. */
export type IdentityTransferRecordReader = (record: typeof identityTransfers.$inferSelect) => IdentityTransferView;
