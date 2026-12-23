import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import {
  DatabaseMediaAssetStatus,
  DatabasePartyStatus,
  mediaAssets,
  parties,
  partyMediaAssets,
  partyOwnership,
  questionAnswers,
  questions,
  quizzes,
  roundExecutions,
  scores,
} from '@pleey/backend-database/schema';
import { QuizPlayableContentPolicy } from '@pleey/backend-games/domain';
import { lockGameForAuthoring } from '@pleey/backend-games/infrastructure';
import { DrizzlePlayableContentReader } from '@pleey/backend-games/persistence';
import { DrizzleSessionAccess } from '@pleey/backend-identity/persistence';
import {
  DEFAULT_PARTY_SETTINGS,
  PartyAnswerOutcome,
  PartyHostAction,
  PartyRole,
  PartyRoundState,
  PartyRuntimePhase,
  PartySettingsPolicy,
} from '@pleey/domain/party';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it } from 'vitest';
import type { PartyHostCommand } from '../../application/host/ports/party-host-persistence.js';
import { PartyAnswerBatch } from '../../application/player/services/party-answer-batch.js';
import { HostPartyCommandPolicy } from '../../domain/host/services/host-party-command-policy.js';
import { HostPartyLifecyclePolicy } from '../../domain/host/services/host-party-lifecycle-policy.js';
import { PartyAnswerPolicy } from '../../domain/player/services/party-answer-policy.js';
import { PartyTimerEvent } from '../../domain/shared/entities/party-timer-event.js';
import type { PlayedPartyContent } from '../../domain/shared/entities/played-party-content.js';
import { PartyCommandPolicy } from '../../domain/shared/services/party-command-policy.js';
import { PartyRecoveryPolicy } from '../../domain/shared/services/party-recovery-policy.js';
import { PartyTimerPolicy } from '../../domain/shared/services/party-timer-policy.js';
import { PlayedContentPolicy } from '../../domain/shared/services/played-content-policy.js';
import { NativePartyFixture } from '../../test-utils/fixtures/integration/native-party.fixture.js';
import { DrizzlePlayedContent } from '../content/drizzle-played-content.js';
import { DrizzlePartyLockStore } from '../ownership/drizzle-party-lock-store.js';
import { DrizzlePartyAnswerPersistence } from './drizzle-party-answer-persistence.js';
import { DrizzlePartyCommandBoundary } from './drizzle-party-command-boundary.js';
import { DrizzlePartyHostPersistence } from './drizzle-party-host-persistence.js';
import { DrizzlePartyTimerPersistence } from './drizzle-party-timer-persistence.js';
import { DrizzleRecoverParty } from './drizzle-recover-party.js';

const serverUrl = process.env.PLEEY_TEST_DATABASE_URL;
describe('PostgreSQL authoritative party lifecycle', () => {
  describe.skipIf(!serverUrl)('PostgreSQL', () => {
    it('captures all content once, preserves reading time and recovers open rounds once without rewriting answers', async () => {
      // Arrange
      const fixture = new NativePartyFixture();
      // Act + Assert
      try {
        await fixture.open(serverUrl);
        const { party, host } = await fixture.party();
        assert(party.hostControllerId);
        const player = await fixture.participant(party.id);
        const absent = await fixture.participant(party.id);
        const [quiz] = await fixture.database.insert(quizzes).values({ gameId: party.gameId }).returning();
        const [asset] = await fixture.database
          .insert(mediaAssets)
          .values({
            objectKey: 'played-image',
            uri: '/media/played-image',
            mimeType: 'image/png',
            status: DatabaseMediaAssetStatus.READY,
            byteSize: 1,
          })
          .returning();
        const stages = await fixture.database
          .insert(questions)
          .values([
            { quizId: quiz.id, questionText: 'First played text', type: 'multiple', position: 0 },
            {
              quizId: quiz.id,
              questionText: 'Unplayed but captured',
              type: 'truefalse',
              position: 1,
              mediaAssetId: asset.id,
            },
          ])
          .returning();
        for (const stage of stages) {
          await fixture.database.insert(questionAnswers).values([
            { questionId: stage.id, position: 0, text: 'Correct', isCorrect: true },
            { questionId: stage.id, position: 1, text: 'Incorrect', isCorrect: false },
          ]);
        }
        await fixture.database
          .update(parties)
          .set({
            settings: { ...DEFAULT_PARTY_SETTINGS, randomizeOptionOrder: true, allowOptionChangeAfterVoting: false },
          })
          .where(eq(parties.id, party.id));
        const workerInstanceId = uuidv7();
        const leaseToken = uuidv7();
        const store = new DrizzlePartyLockStore(fixture.database, workerInstanceId);
        const acquired = await store.acquire(party.id, leaseToken, 60_000);
        if (!acquired.acquired) throw new Error('Expected owner');
        const authority = { partyId: party.id, workerInstanceId, leaseToken, generation: acquired.fencingToken };
        const hostCommands = new DrizzlePartyHostPersistence(
          new DrizzlePartyCommandBoundary(fixture.database, new PartyCommandPolicy(), new DrizzleSessionAccess()),
          new HostPartyCommandPolicy(new HostPartyLifecyclePolicy()),
          new DrizzlePlayedContent(
            lockGameForAuthoring,
            new PlayedContentPolicy(randomInt),
            new DrizzlePlayableContentReader(new QuizPlayableContentPolicy()),
          ),
          new PartySettingsPolicy(),
        );
        const timers = new DrizzlePartyTimerPersistence(fixture.database, new PartyTimerPolicy());
        const recovery = new DrizzleRecoverParty(fixture.database, new PartyRecoveryPolicy());
        await recovery.execute(authority);
        const startInput: PartyHostCommand = {
          authority,
          actor: {
            role: PartyRole.HOST,
            userId: host.user.id,
            sessionId: host.session.id,
            controllerId: party.hostControllerId,
            controllerGeneration: party.hostControllerGeneration,
          },
          commandId: uuidv7(),
          action: PartyHostAction.START,
          roundExecutionId: null,
        };
        const started = await hostCommands.execute(startInput);
        expect((await hostCommands.execute(startInput)).replayed).toBe(true);
        const firstExecution = started.receipt.roundExecutionId;
        assert(firstExecution);
        let current = (await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0];
        const played = current.playedContent as PlayedPartyContent;
        expect(played.stages.map((stage) => stage.text)).toEqual(['First played text', 'Unplayed but captured']);
        expect(played.stages[1].actions.map((action) => action.booleanValue)).toEqual([true, false]);
        expect(await fixture.database.select().from(partyMediaAssets)).toEqual([
          { partyId: party.id, mediaAssetId: asset.id },
        ]);
        await fixture.database
          .update(questions)
          .set({ questionText: 'Edited later', deletedAt: new Date(), mediaAssetId: null })
          .where(eq(questions.id, stages[1].id));
        await hostCommands.execute({
          ...startInput,
          action: PartyHostAction.PAUSE,
          commandId: uuidv7(),
          roundExecutionId: firstExecution,
        });
        let round = (
          await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, firstExecution))
        )[0];
        expect(round.readingEndsAt).toBeNull();
        expect(round.readingRemainingMs).toBeGreaterThan(0);
        expect(round.readingRemainingMs).toBeLessThanOrEqual(3000);
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.OPEN)).toBe(false);
        await hostCommands.execute({
          ...startInput,
          action: PartyHostAction.RESUME,
          commandId: uuidv7(),
          roundExecutionId: firstExecution,
        });
        // Move only the database deadline; no wall-clock sleeps or fake PostgreSQL timers.
        await fixture.database
          .update(roundExecutions)
          .set({ readingEndsAt: new Date(Date.now() - 10) })
          .where(eq(roundExecutions.id, firstExecution));
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.OPEN)).toBe(true);
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.OPEN)).toBe(false);
        const answers = new DrizzlePartyAnswerPersistence(
          fixture.database,
          new PartyAnswerBatch(new PartyAnswerPolicy(), new PartyCommandPolicy()),
          new DrizzleSessionAccess(),
        );
        const selected = played.stages[0].actions.find((action) => action.isCorrect);
        assert(selected);
        expect(
          await answers.acceptBatch(
            [
              {
                authority,
                commandId: uuidv7(),
                roundExecutionId: firstExecution,
                selectedActionId: selected.id,
                actor: {
                  role: PartyRole.PLAYER,
                  userId: player.user.id,
                  sessionId: player.session.id,
                  participantId: player.participant.id,
                  controllerId: player.participant.controllerId,
                  controllerGeneration: player.participant.controllerGeneration,
                },
              },
            ],
            played.stages[0],
          ),
        ).toMatchObject([{ status: 'fulfilled' }]);
        // A stale completion request must recheck the still-unanswered admitted participant.
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.COMPLETE)).toBe(false);
        await fixture.database
          .update(roundExecutions)
          .set({ closesAt: new Date(0) })
          .where(eq(roundExecutions.id, firstExecution));
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.CLOSE)).toBe(true);
        expect(await timers.advance(authority, firstExecution, PartyTimerEvent.CLOSE)).toBe(false);
        const firstScores = await fixture.database
          .select()
          .from(scores)
          .where(eq(scores.roundExecutionId, firstExecution))
          .orderBy(scores.participantId);
        expect(firstScores).toHaveLength(2);
        expect(firstScores.find((score) => score.participantId === absent.participant.id)?.outcome).toBe(
          PartyAnswerOutcome.UNANSWERED,
        );
        const advanced = await hostCommands.execute({
          ...startInput,
          commandId: uuidv7(),
          action: PartyHostAction.ADVANCE,
          roundExecutionId: firstExecution,
        });
        const secondExecution = advanced.receipt.roundExecutionId;
        assert(secondExecution);
        expect(secondExecution).not.toBe(firstExecution);
        await fixture.database
          .update(roundExecutions)
          .set({ readingEndsAt: new Date(0) })
          .where(eq(roundExecutions.id, secondExecution));
        await timers.advance(authority, secondExecution, PartyTimerEvent.OPEN);
        const secondAction = played.stages[1].actions.find((action) => action.isCorrect);
        assert(secondAction);
        expect(
          await answers.acceptBatch(
            [
              {
                authority,
                commandId: uuidv7(),
                roundExecutionId: secondExecution,
                selectedActionId: secondAction.id,
                actor: {
                  role: PartyRole.PLAYER,
                  userId: player.user.id,
                  sessionId: player.session.id,
                  participantId: player.participant.id,
                  controllerId: player.participant.controllerId,
                  controllerGeneration: player.participant.controllerGeneration,
                },
              },
            ],
            played.stages[1],
          ),
        ).toMatchObject([{ status: 'fulfilled' }]);
        const accepted = (
          await fixture.database
            .select()
            .from(scores)
            .where(and(eq(scores.roundExecutionId, secondExecution), eq(scores.participantId, player.participant.id)))
        )[0];
        await fixture.database
          .update(partyOwnership)
          .set({ expiresAt: new Date(0) })
          .where(eq(partyOwnership.partyId, party.id));
        const nextWorker = uuidv7();
        const successorStore = new DrizzlePartyLockStore(fixture.database, nextWorker);
        const successor = await successorStore.acquire(party.id, 'successor', 60_000);
        if (!successor.acquired) throw new Error('Expected successor');
        const nextAuthority = {
          partyId: party.id,
          workerInstanceId: nextWorker,
          leaseToken: 'successor',
          generation: successor.fencingToken,
        };
        await fixture.database
          .update(roundExecutions)
          .set({ closesAt: new Date(0) })
          .where(eq(roundExecutions.id, secondExecution));
        await Promise.all([recovery.execute(nextAuthority), recovery.execute(nextAuthority)]);
        current = (await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0];
        expect(current).toMatchObject({ status: DatabasePartyStatus.PAUSED, phase: PartyRuntimePhase.RESULT });
        expect(current.playedContent).toEqual(played);
        round = (
          await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, secondExecution))
        )[0];
        expect(round).toMatchObject({ state: PartyRoundState.INTERRUPTED, scoringExcluded: true });
        expect((await fixture.database.select().from(scores).where(eq(scores.id, accepted.id)))[0]).toEqual(accepted);
        expect(
          await fixture.database
            .select()
            .from(scores)
            .where(eq(scores.roundExecutionId, firstExecution))
            .orderBy(scores.participantId),
        ).toEqual(firstScores);
        await expect(timers.advance(authority, secondExecution, PartyTimerEvent.CLOSE)).rejects.toThrow();
        const resumed = await hostCommands.execute({
          ...startInput,
          authority: nextAuthority,
          action: PartyHostAction.RESUME,
          commandId: uuidv7(),
          roundExecutionId: secondExecution,
        });
        await recovery.execute(nextAuthority);
        expect((await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0]).toMatchObject({
          status: DatabasePartyStatus.ACTIVE,
          revision: resumed.receipt.revision,
        });
        const restarted = await hostCommands.execute({
          ...startInput,
          authority: nextAuthority,
          action: PartyHostAction.RESTART,
          commandId: uuidv7(),
          roundExecutionId: secondExecution,
        });
        expect(restarted.receipt.roundExecutionId).not.toBe(secondExecution);
        expect(
          (await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0].playedContent,
        ).toEqual(played);
        const rewound = await hostCommands.execute({
          ...startInput,
          authority: nextAuthority,
          action: PartyHostAction.REWIND_STAGE,
          commandId: uuidv7(),
          roundExecutionId: restarted.receipt.roundExecutionId,
        });
        assert(rewound.receipt.roundExecutionId);
        const rewindRound = (
          await fixture.database
            .select()
            .from(roundExecutions)
            .where(eq(roundExecutions.id, rewound.receipt.roundExecutionId))
        )[0];
        expect(rewindRound).toMatchObject({ stagePosition: 0, scoringExcluded: false });
        expect(
          (await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.id, firstExecution)))[0]
            .scoringExcluded,
        ).toBe(true);
        const lobby = await hostCommands.execute({
          ...startInput,
          authority: nextAuthority,
          action: PartyHostAction.REWIND_PARTY,
          commandId: uuidv7(),
          roundExecutionId: rewindRound.id,
        });
        expect(lobby.receipt.roundExecutionId).toBeNull();
        expect((await fixture.database.select().from(parties).where(eq(parties.id, party.id)))[0]).toMatchObject({
          status: DatabasePartyStatus.WAITING,
          phase: PartyRuntimePhase.LOBBY,
          playedContent: played,
        });
        expect(
          (await fixture.database.select().from(roundExecutions).where(eq(roundExecutions.partyId, party.id))).every(
            (execution) => execution.scoringExcluded,
          ),
        ).toBe(true);
        expect(
          await fixture.database
            .select()
            .from(scores)
            .where(eq(scores.roundExecutionId, firstExecution))
            .orderBy(scores.participantId),
        ).toEqual(firstScores);
        expect((await fixture.database.select().from(scores).where(eq(scores.id, accepted.id)))[0]).toEqual(accepted);
      } finally {
        await fixture.close();
      }
    });
  });
});
