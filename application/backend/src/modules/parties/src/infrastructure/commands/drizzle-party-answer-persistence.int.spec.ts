import type { DatabaseTransaction } from '@pleey/backend-database/runtime';
import {
  DatabasePartyStatus,
  parties,
  partyCommandReceipts,
  partyParticipants,
  roundExecutions,
  scores,
} from '@pleey/backend-database/schema';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import {
  DEFAULT_PARTY_SETTINGS,
  type PartyActionId,
  PartyAnswerOutcome,
  PartyCommandKind,
  PartyRole,
  PartyRoundState,
  PartyRuntimePhase,
  type PartyStageId,
} from '@pleey/domain/party';
import { eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import type { SubmitPartyAnswer } from '../../application/player/ports/party-answer-persistence.js';
import { PartyAnswerBatch } from '../../application/player/services/party-answer-batch.js';
import { PartyAnswerPolicy } from '../../domain/player/services/party-answer-policy.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import type { PartyStageCatalogEntry } from '../../domain/types/shared/entities/party-stage-catalog-entry.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { DrizzlePartyAnswerPersistence } from './drizzle-party-answer-persistence.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
async function openRound(fixture: NativePartyFixture) {
  const { party } = await fixture.party();
  const identity = await fixture.participant(party.id);
  const stageId = uuidv7();
  const actionId = uuidv7();
  const alternativeId = uuidv7();
  const stage: PartyStageCatalogEntry = {
    id: stageId as PartyStageId,
    text: 'Immutable question',
    stagePosition: 0,
    timeLimitSeconds: 60,
    points: 1000,
    actions: [
      { id: actionId as PartyActionId, text: 'Correct', isCorrect: true },
      { id: alternativeId as PartyActionId, text: 'Incorrect', isCorrect: false },
    ],
  };
  const [round] = await fixture.database
    .insert(roundExecutions)
    .values({
      partyId: party.id,
      stageId,
      stagePosition: 0,
      state: PartyRoundState.OPEN,
      openedAt: new Date(Date.now() - 1000),
      closesAt: new Date(Date.now() + 60_000),
    })
    .returning();
  await fixture.database
    .update(parties)
    .set({
      status: DatabasePartyStatus.ACTIVE,
      phase: PartyRuntimePhase.STAGE,
      currentRoundExecutionId: round.id,
      playedContent: { version: 1, gameType: 'quiz', stages: [stage] },
    })
    .where(eq(parties.id, party.id));
  const workerInstanceId = uuidv7();
  const store = new DrizzlePartyLockStore(fixture.database, workerInstanceId);
  const leaseToken = uuidv7();
  const acquired = await store.acquire(party.id, leaseToken, 60_000);
  if (!acquired.acquired) throw new Error('Expected party ownership');
  const input: SubmitPartyAnswer = {
    authority: { partyId: party.id, workerInstanceId, leaseToken, generation: acquired.fencingToken },
    actor: {
      role: PartyRole.PLAYER,
      userId: identity.user.id,
      sessionId: identity.session.id,
      participantId: identity.participant.id,
      controllerId: identity.participant.controllerId,
      controllerGeneration: identity.participant.controllerGeneration,
    },
    commandId: uuidv7(),
    roundExecutionId: round.id,
    selectedActionId: actionId,
  };
  return { input, identity, party, round, alternativeId, stage };
}

describe('DrizzlePartyAnswerPersistence', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('reconciles retries without exposing scoring and rechecks session authority before replay', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { input, identity, alternativeId, stage } = await openRound(fixture);
        const persistence = new DrizzlePartyAnswerPersistence(
          fixture.database,
          new PartyAnswerBatch(new PartyAnswerPolicy(), new PartyCommandPolicy()),
          new DrizzleSessionAccess(),
        );
        const submit = async (request: SubmitPartyAnswer) => {
          const [result] = await persistence.acceptBatch([request], stage);
          if (result.status === 'rejected') throw result.reason;
          return result.value;
        };
        const [first, duplicate, conflict, revoked] = await persistence.acceptBatch(
          [
            input,
            input,
            { ...input, selectedActionId: alternativeId },
            { ...input, commandId: uuidv7(), actor: { ...input.actor, sessionId: uuidv7() } },
          ],
          stage,
        );
        if (first.status === 'rejected') throw first.reason;
        const accepted = first.value;
        expect(duplicate).toEqual({ status: 'fulfilled', value: { receipt: accepted.receipt, replayed: true } });
        expect(conflict.status).toBe('rejected');
        expect(revoked.status).toBe('rejected');
        expect(accepted.replayed).toBe(false);
        expect(accepted.projection).toMatchObject({ outcome: PartyAnswerOutcome.CORRECT });
        expect(accepted.receipt).toEqual({
          kind: PartyCommandKind.ANSWER,
          commandId: input.commandId,
          roundExecutionId: input.roundExecutionId,
          selectedActionId: input.selectedActionId,
          revision: 1,
        });
        expect(await submit(input)).toEqual({ receipt: accepted.receipt, replayed: true });
        await expect(submit({ ...input, selectedActionId: alternativeId })).rejects.toThrow();
        expect(await fixture.database.select().from(scores)).toHaveLength(1);
        await fixture.database
          .update(partyParticipants)
          .set({ controllerId: uuidv7(), controllerGeneration: 2 })
          .where(eq(partyParticipants.id, identity.participant.id));
        expect((await submit(input)).replayed).toBe(true);
        await expect(submit({ ...input, commandId: uuidv7() })).rejects.toThrow();
        await fixture.authentication.api.signOut({ headers: identity.headers });
        await expect(submit(input)).rejects.toThrow();
        expect((await fixture.database.select().from(partyCommandReceipts))[0].outcome).toEqual(accepted.receipt);
      } finally {
        await fixture.close();
      }
    });

    it('rolls back a failed receipt and enforces option changes, round closure and deadlines', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl, 3);
        const { input, round, party, alternativeId, stage } = await openRound(fixture);
        const persistence = new DrizzlePartyAnswerPersistence(
          fixture.database,
          new PartyAnswerBatch(new PartyAnswerPolicy(), new PartyCommandPolicy()),
          new DrizzleSessionAccess(),
        );
        const submit = async (request: SubmitPartyAnswer) => {
          const [result] = await persistence.acceptBatch([request], stage);
          if (result.status === 'rejected') throw result.reason;
          return result.value;
        };
        await fixture.database.execute(
          sql`ALTER TABLE party_command_receipts ADD CONSTRAINT forced_receipt_failure CHECK (false) NOT VALID`,
        );
        const changed = { ...input, commandId: uuidv7(), selectedActionId: alternativeId };
        await expect(persistence.acceptBatch([input, changed], stage)).rejects.toThrow();
        expect(await fixture.database.select().from(scores)).toEqual([]);
        expect((await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0].revision).toBe(0);
        await fixture.database.execute(sql`ALTER TABLE party_command_receipts DROP CONSTRAINT forced_receipt_failure`);
        const accepted = await persistence.acceptBatch([input, changed], stage);
        expect(accepted).toMatchObject([
          { status: 'fulfilled', value: { receipt: { revision: 1 }, projection: { previousActionId: null } } },
          {
            status: 'fulfilled',
            value: { receipt: { revision: 2 }, projection: { previousActionId: input.selectedActionId } },
          },
        ]);
        expect(await fixture.database.select().from(scores)).toMatchObject([
          { selectedActionId: alternativeId, points: 0, outcome: PartyAnswerOutcome.INCORRECT },
        ]);
        const startBlockedAnswer = async (change: DatabaseTransaction) => {
          const {
            rows: [connection],
          } = await change.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`);
          const pending = persistence.acceptBatch([{ ...input, commandId: uuidv7() }], stage);
          await expect.poll(() => fixture.hasConnectionBlockedBy(connection.pid), { timeout: 2000 }).toBe(true);
          return { pending };
        };
        // A concurrent party edit must supply the settings that won the lock.
        const optionChange = await fixture.database.transaction(async (change) => {
          await change
            .update(parties)
            .set({ settings: { ...DEFAULT_PARTY_SETTINGS, allowOptionChangeAfterVoting: false } })
            .where(eq(parties.id, party.id));
          return startBlockedAnswer(change);
        });
        expect(await optionChange.pending).toMatchObject([{ status: 'rejected' }]);
        await fixture.database
          .update(parties)
          .set({ settings: DEFAULT_PARTY_SETTINGS })
          .where(eq(parties.id, party.id));
        // The round is open, but the deadline falls between request arrival and lock release.
        const lateAnswer = await fixture.database.transaction(async (change) => {
          await change
            .select({ id: roundExecutions.id })
            .from(roundExecutions)
            .where(eq(roundExecutions.id, round.id))
            .for('update');
          const waiting = await startBlockedAnswer(change);
          await change
            .update(roundExecutions)
            .set({ closesAt: sql`clock_timestamp()` })
            .where(eq(roundExecutions.id, round.id));
          return waiting;
        });
        expect(await lateAnswer.pending).toMatchObject([{ status: 'rejected' }]);
        await fixture.database
          .update(roundExecutions)
          .set({ state: PartyRoundState.CLOSED, closesAt: round.closesAt, closedAt: new Date() })
          .where(eq(roundExecutions.id, round.id));
        const answerAfterClose = { ...input, commandId: uuidv7() };
        await expect(submit(answerAfterClose)).rejects.toThrow();
        expect((await submit(input)).replayed).toBe(true);

        await fixture.database.update(parties).set({ currentRoundExecutionId: null }).where(eq(parties.id, party.id));
        const answerWithoutCurrentRound = { ...input, commandId: uuidv7() };
        await expect(submit(answerWithoutCurrentRound)).rejects.toThrow();
        expect(await fixture.database.select().from(partyCommandReceipts)).toHaveLength(2);
        expect(await fixture.database.select().from(scores)).toHaveLength(1);
      } finally {
        await fixture.close();
      }
    });
  });
});
