import { DatabasePartyStatus, parties, partyOwnership, roundExecutions } from '@pleey/backend-database/schema';
import { PartyRoundState, PartyRuntimePhase } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { PartyTimerEvent } from '../../domain/shared/entities/party-timer-event.js';
import { PartyTimerPolicy } from '../../domain/shared/services/party-timer-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { PartyAnswerFixture } from '../../test-utils/fixtures/party-answer.fixture.js';
import { DrizzlePartyTimerPersistence } from './drizzle-party-timer-persistence.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzlePartyTimerPersistence', () => {
  it.skipIf(!serverUrl)('rejects a timer whose lease expires while waiting for the party lock', async () => {
    // Arrange: the timer begins with authority, but cannot obtain its aggregate lock yet.
    const fixture = new NativePartyFixture();
    let ticking: Promise<boolean> | undefined;
    try {
      await fixture.open(serverUrl, 3);
      const { authority } = await fixture.passwordCommand();
      const [round] = await fixture.database
        .insert(roundExecutions)
        .values({
          partyId: authority.partyId,
          stageId: new PartyAnswerFixture().stage().id,
          stagePosition: 0,
          state: PartyRoundState.OPEN,
          openedAt: new Date(0),
          closesAt: new Date(1),
        })
        .returning();
      await fixture.database
        .update(parties)
        .set({
          status: DatabasePartyStatus.ACTIVE,
          phase: PartyRuntimePhase.STAGE,
          currentRoundExecutionId: round.id,
        })
        .where(eq(parties.id, authority.partyId));
      const timers = new DrizzlePartyTimerPersistence(fixture.database, new PartyTimerPolicy());

      // Act: use PostgreSQL's actual lock wait and clock, not a mocked transaction.
      await fixture.database.transaction(async (blocking) => {
        await blocking.select().from(parties).where(eq(parties.id, authority.partyId)).for('update');
        const {
          rows: [connection],
        } = await blocking.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: sql`clock_timestamp() + interval '1 second'` })
          .where(eq(partyOwnership.partyId, authority.partyId));
        ticking = timers.advance(authority, round.id, PartyTimerEvent.CLOSE);
        void ticking.catch(() => undefined);
        await expect.poll(() => fixture.hasConnectionBlockedBy(connection.pid), { timeout: 2000 }).toBe(true);
        await expect.poll(() => fixture.hasExpiredPartyLease(authority.partyId), { timeout: 3000 }).toBe(true);
      });

      // Assert: expiry prevents the stale process from durably closing the round.
      await expect(ticking).rejects.toMatchObject({ context: { reason: 'authorityLost' } });
      expect(
        await fixture.database
          .select({ state: roundExecutions.state })
          .from(roundExecutions)
          .where(eq(roundExecutions.id, round.id)),
      ).toEqual([{ state: PartyRoundState.OPEN }]);
    } finally {
      await ticking?.catch(() => undefined);
      await fixture.close();
    }
  });
});
