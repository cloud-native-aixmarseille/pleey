import { Injectable } from '@nestjs/common';
import { identityRetirements, identityTransfers } from '@pleey/backend-database/schema';
import { inArray, type SQL, sql } from 'drizzle-orm';
import { IdentityTransferPolicy } from '../domain/services/identity-transfer-policy.js';

/** Native query participant. Receipt encoding and deletion stay with the receipt owner. */
@Injectable()
export class DrizzleIdentityWorkRetention {
  protected(transferId: SQL, retirementId: SQL): SQL {
    return sql`EXISTS (
      SELECT 1 FROM ${identityTransfers}
      WHERE ${identityTransfers.id}::text = ${transferId}
        AND ${inArray(identityTransfers.state, IdentityTransferPolicy.protectedStates)}
    ) OR EXISTS (
      SELECT 1 FROM ${identityRetirements}
      WHERE ${identityRetirements.operationId}::text = ${retirementId}
    )`;
  }
}
