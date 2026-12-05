import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DatabasePartyStatus } from '@pleey/backend-database/schema';
import { IdentityTransferState } from '@pleey/domain/identity';
import { sql } from 'drizzle-orm';
import type { PartyReceiptRetention } from '../../application/shared/ports/party-receipt-retention.js';

@Injectable()
export class DrizzlePartyReceiptRetention implements PartyReceiptRetention {
  constructor(@InjectDrizzle() private readonly database: Database) {}

  async removeSettled({
    minimumAgeMs,
    limit,
  }: {
    readonly minimumAgeMs: number;
    readonly limit: number;
  }): Promise<number> {
    const result = await this.database.execute(sql`
      WITH eligible AS (
        SELECT receipt.party_id, receipt.actor_scope, receipt.command_id
        FROM party_command_receipts AS receipt
        INNER JOIN parties AS party ON party.id = receipt.party_id
        WHERE party.status = ${DatabasePartyStatus.ENDED}
          AND party.ended_at < clock_timestamp() - ${minimumAgeMs} * interval '1 millisecond'
          AND receipt.created_at < clock_timestamp() - ${minimumAgeMs} * interval '1 millisecond'
          AND NOT EXISTS (
            SELECT 1 FROM identity_transfers AS transfer
            WHERE receipt.actor_scope LIKE 'transfer:' || transfer.id::text || ':%'
              AND transfer.state IN (${IdentityTransferState.PREPARED}, ${IdentityTransferState.VERIFIED}, ${IdentityTransferState.APPLYING}, ${IdentityTransferState.NEEDS_DECISION})
          )
          AND NOT EXISTS (
            SELECT 1 FROM identity_retirements AS retirement
            WHERE receipt.actor_scope = 'retirement:' || retirement.operation_id::text
          )
        ORDER BY receipt.party_id, receipt.actor_scope, receipt.command_id
        LIMIT ${limit} FOR UPDATE OF receipt SKIP LOCKED
      )
      DELETE FROM party_command_receipts AS receipt USING eligible
      WHERE receipt.party_id = eligible.party_id AND receipt.actor_scope = eligible.actor_scope
        AND receipt.command_id = eligible.command_id
      RETURNING receipt.command_id
    `);
    return result.rows.length;
  }
}
