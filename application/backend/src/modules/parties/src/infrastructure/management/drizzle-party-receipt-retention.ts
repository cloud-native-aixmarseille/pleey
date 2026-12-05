import { Injectable } from '@nestjs/common';
import { type Database, InjectDrizzle } from '@pleey/backend-database/runtime';
import { DatabasePartyStatus } from '@pleey/backend-database/schema';
import { DrizzleIdentityWorkRetention } from '@pleey/backend-identity/persistence';
import { sql } from 'drizzle-orm';
import type { PartyReceiptRetention } from '../../application/shared/ports/party-receipt-retention.js';

@Injectable()
export class DrizzlePartyReceiptRetention implements PartyReceiptRetention {
  constructor(
    @InjectDrizzle() private readonly database: Database,
    private readonly identityWork: DrizzleIdentityWorkRetention,
  ) {}

  async removeSettled({
    minimumAgeMs,
    limit,
  }: {
    readonly minimumAgeMs: number;
    readonly limit: number;
  }): Promise<number> {
    const protectedWork = this.identityWork.protected(
      sql`CASE WHEN receipt.actor_scope LIKE 'transfer:%:%' THEN split_part(receipt.actor_scope, ':', 2) END`,
      sql`CASE WHEN receipt.actor_scope LIKE 'retirement:%' THEN substring(receipt.actor_scope FROM length('retirement:') + 1) END`,
    );
    const result = await this.database.execute(sql`
      WITH eligible AS (
        SELECT receipt.party_id, receipt.actor_scope, receipt.command_id
        FROM party_command_receipts AS receipt
        INNER JOIN parties AS party ON party.id = receipt.party_id
        WHERE party.status = ${DatabasePartyStatus.ENDED}
          AND party.ended_at < clock_timestamp() - ${minimumAgeMs} * interval '1 millisecond'
          AND receipt.created_at < clock_timestamp() - ${minimumAgeMs} * interval '1 millisecond'
          AND NOT (${protectedWork})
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
