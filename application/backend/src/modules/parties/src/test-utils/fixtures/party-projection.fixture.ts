import { GameType } from '@pleey/domain/game';
import {
  DEFAULT_PARTY_SETTINGS,
  PartyAnswerOutcome,
  PartyParticipantStatus,
  PartyRoundState,
  PartyStatus,
} from '@pleey/domain/party';
import type { PartyProjection } from '../../domain/shared/entities/party-projection.js';
import { PartyAnswerFixture } from './party-answer.fixture.js';
import { PartyLifecycleFixture } from './party-lifecycle.fixture.js';

export class PartyProjectionFixture {
  projection(overrides: Partial<PartyProjection> = {}): PartyProjection {
    const stage = new PartyAnswerFixture().stage();
    return {
      partyId: 'party-one',
      pin: '123456',
      title: 'Party',
      hostName: 'Host',
      hostAvatarUri: '',
      gameType: GameType.Quiz,
      status: PartyStatus.ACTIVE,
      revision: 1,
      isPrivate: false,
      passwordResetRequired: false,
      settings: DEFAULT_PARTY_SETTINGS,
      themeDocument: null,
      content: { version: 1, gameType: GameType.Quiz, stages: [stage] },
      stageCount: 1,
      runtime: new PartyLifecycleFixture().resultRuntime({ stageId: stage.id }),
      databaseTimeMs: 20_000,
      round: { id: 'round-one', state: PartyRoundState.CLOSED, scoringExcluded: false },
      participants: [
        {
          id: 'participant-one',
          displayName: 'Player',
          avatarSeed: 'seed',
          avatarUri: '',
          status: PartyParticipantStatus.ADMITTED,
          totalScore: 1200,
          correctStages: 4,
        },
      ],
      answers: [
        {
          participantId: 'participant-one',
          selectedActionId: stage.actions[0].id,
          points: 900,
          outcome: PartyAnswerOutcome.CORRECT,
        },
      ],
      ...overrides,
    };
  }
}
