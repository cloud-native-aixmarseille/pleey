import {
  DatabasePartyStatus,
  identityRetirements,
  identityTransfers,
  parties,
  partyCommandReceipts,
  scores,
} from '@pleey/backend-database/schema';
import { DrizzleIdentityWorkRetention } from '@pleey/backend-identity/persistence';
import { IdentityTransferState } from '@pleey/domain/identity';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyReceiptRetention } from './drizzle-party-receipt-retention.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('DrizzlePartyReceiptRetention', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('purges bounded settled receipts without deleting active work or historical results', async () => {
      // Arrange
      // A real transaction is needed to verify locks, retention predicates and foreign-key safety together.
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        // Arrange
        await fixture.open(serverUrl);
        const ended = await fixture.party();
        const active = await fixture.party();
        const player = await fixture.participant(ended.party.id);
        const source = await fixture.user(true);
        const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
        await fixture.database
          .update(parties)
          .set({ status: DatabasePartyStatus.ENDED, endedAt: old })
          .where(eq(parties.id, ended.party.id));
        const [transfer] = await fixture.database
          .insert(identityTransfers)
          .values({
            sourceIdentityId: source.user.id,
            sourceUserId: source.user.id,
            sourceSessionId: source.session.id,
            expiresAt: new Date(Date.now() + 60_000),
          })
          .returning();
        const [retirement] = await fixture.database
          .insert(identityRetirements)
          .values({ userId: player.user.id })
          .returning();
        const ordinary = {
          partyId: ended.party.id,
          actorScope: 'host:qualification',
          payloadHash: 'synthetic',
          outcome: {},
          createdAt: old,
        };
        await fixture.database.insert(partyCommandReceipts).values([
          { ...ordinary, commandId: uuidv7() },
          { ...ordinary, commandId: uuidv7(), partyId: active.party.id },
          { ...ordinary, commandId: uuidv7(), createdAt: new Date() },
          { ...ordinary, commandId: uuidv7(), actorScope: `transfer:${transfer.id}:TRANSFER` },
          { ...ordinary, commandId: uuidv7(), actorScope: `retirement:${retirement.operationId}` },
        ]);
        const [score] = await fixture.database
          .insert(scores)
          .values({ partyId: ended.party.id, participantId: player.participant.id, points: 400 })
          .returning();
        const retention = new DrizzlePartyReceiptRetention(fixture.database, new DrizzleIdentityWorkRetention());
        const input = { minimumAgeMs: 24 * 60 * 60 * 1000, limit: 1 };
        // Act
        const counts = await Promise.all([retention.removeSettled(input), retention.removeSettled(input)]);
        // Assert
        expect(counts.reduce((sum, total) => sum + total, 0)).toBe(1);
        expect(await fixture.database.select().from(partyCommandReceipts)).toHaveLength(4);
        expect(await fixture.database.select().from(scores)).toEqual([score]);
        // Settled identity work no longer extends technical response retention.
        await fixture.database
          .update(identityTransfers)
          .set({ state: IdentityTransferState.CANCELLED, terminalAt: new Date() })
          .where(eq(identityTransfers.id, transfer.id));
        await fixture.database.delete(identityRetirements).where(eq(identityRetirements.userId, player.user.id));
        expect(await retention.removeSettled(input)).toBe(1);
        expect(await retention.removeSettled(input)).toBe(1);
        expect(await retention.removeSettled(input)).toBe(0);
        expect(await fixture.database.select().from(partyCommandReceipts)).toHaveLength(2);
      } finally {
        await fixture.close();
      }
    });
  });
});
