import { DatabasePartyStatus, parties, roundExecutions } from '@pleey/backend-database/schema';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { GameType } from '@pleey/domain/game';
import { PartyRoundState, PartyRuntimePhase, PartySettingsPolicy } from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { PartyProjection } from '../../domain/shared/entities/party-projection.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { PartyAnswerFixture } from '../../test-utils/fixtures/party-answer.fixture.js';
import { DrizzlePartyProjectionReader } from './drizzle-party-projection-reader.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;

describe('DrizzlePartyProjectionReader', () => {
  it.skipIf(!serverUrl)('reads a newly committed round after waiting for its party lock', async () => {
    // Arrange: the next round is not visible when the projection starts.
    const fixture = new NativePartyFixture();
    let reading: Promise<PartyProjection> | undefined;
    try {
      await fixture.open(serverUrl, 3);
      const { authority } = await fixture.passwordCommand();
      const stage = new PartyAnswerFixture().stage();
      const projections = new DrizzlePartyProjectionReader(
        fixture.database,
        new PartySettingsPolicy(),
        new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
      );
      const round = await fixture.database.transaction(async (transition) => {
        await transition.select().from(parties).where(eq(parties.id, authority.partyId)).for('update');
        const [created] = await transition
          .insert(roundExecutions)
          .values({
            partyId: authority.partyId,
            stageId: stage.id,
            stagePosition: 0,
            state: PartyRoundState.OPEN,
            openedAt: new Date(),
            closesAt: new Date(Date.now() + 60_000),
          })
          .returning();
        await transition
          .update(parties)
          .set({
            status: DatabasePartyStatus.ACTIVE,
            phase: PartyRuntimePhase.STAGE,
            currentRoundExecutionId: created.id,
            playedContent: { version: 1, gameType: GameType.Quiz, stages: [stage] },
          })
          .where(eq(parties.id, authority.partyId));
        const {
          rows: [connection],
        } = await transition.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);

        // Act: prove the reader is waiting in PostgreSQL before committing.
        reading = projections.read(authority);
        void reading.catch(() => undefined);
        await expect.poll(() => fixture.hasConnectionBlockedBy(connection.pid), { timeout: 2000 }).toBe(true);
        return created;
      });

      // Assert: the projection includes the round created by the waited-for transition.
      await expect(reading).resolves.toMatchObject({
        round: { id: round.id, state: PartyRoundState.OPEN },
        runtime: { lifecycle: { phase: PartyRuntimePhase.STAGE, stageId: stage.id } },
      });
    } finally {
      await reading?.catch(() => undefined);
      await fixture.close();
    }
  });
});
