import { createHash } from 'node:crypto';
import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import { partyOwnership, partyTransfers } from '@pleey/backend-database/schema';
import { and, desc, eq, getTableColumns, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { PartyAuthority } from '../../domain/shared/entities/party-authority.js';

/** Read retained grants after the admission transaction's identity, authority and party locks. */
export async function readControllerContinuations(
  transaction: DatabaseTransaction,
  authority: PartyAuthority,
  proofs: readonly string[],
) {
  if (!proofs.length) return [];
  const current = alias(partyTransfers, 'current_transfer');
  const hashes = [...new Set(proofs.map((proof) => createHash('sha256').update(proof).digest('hex')))];
  return transaction
    .select(getTableColumns(partyTransfers))
    .from(partyTransfers)
    .innerJoin(partyOwnership, eq(partyOwnership.partyId, partyTransfers.partyId))
    .innerJoin(current, eq(current.id, partyOwnership.transferId))
    .where(
      and(
        eq(partyTransfers.partyId, authority.partyId),
        eq(partyTransfers.installationId, current.installationId),
        lte(partyTransfers.destinationGeneration, authority.generation),
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${partyTransfers.controllers}) AS controller_grant
        WHERE controller_grant ->> 'proofHash' = ANY(${sql.param(hashes)}::text[]))`,
      ),
    )
    .orderBy(desc(partyTransfers.destinationGeneration))
    .for('update', { of: partyTransfers });
}
