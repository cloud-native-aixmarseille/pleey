import type { Snapshot } from '@colyseus/react';
import {
  HOST_PARTY_PERMISSION_ACTIONS,
  PartyAnswerOutcome,
  PartyMediaStatus,
  PartyParticipantStatus,
  type PartyRealtimeState,
  PartyRole,
  PartyRuntimePhase,
  type PartySettings,
  PartyStatus,
} from '@pleey/domain/party';
import { decodeActionPermission } from '@pleey/domain/permissions';
import { inject, injectable } from 'inversify';
import { PartyActionIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-action-identifier';
import { PartyIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-identifier';
import { PartyPinIdentifier } from '../../../../application/game/party/shared/services/identifiers/party-pin-identifier';
import { StageIdentifier } from '../../../../application/game/party/shared/services/identifiers/stage-identifier';
import { GameTypeParser } from '../../../../application/game/types/shared/services/game-type-parser';
import {
  HostPartyDisabledReason,
  type HostPartyPermissions,
  unavailableHostPermissions,
} from '../../../../domains/game/party/host/value-objects/host-party-permissions';
import type { PartyObservation } from '../../../../domains/game/party/shared/entities/party-observation';
import type { PartyRuntimeContext } from '../../../../domains/game/party/shared/entities/party-runtime-context';
import { ThemeDocumentNormalizer } from '../../../../domains/theme/services/theme-document-normalizer';

/** A pure transport-to-view mapping of native readonly snapshots. It owns no gameplay state. */
@injectable()
export class ColyseusPartyProjection {
  constructor(
    @inject(PartyIdentifier) private readonly parties: PartyIdentifier,
    @inject(PartyPinIdentifier) private readonly pins: PartyPinIdentifier,
    @inject(PartyActionIdentifier) private readonly actions: PartyActionIdentifier,
    @inject(StageIdentifier) private readonly stages: StageIdentifier,
    @inject(GameTypeParser) private readonly gameTypes: GameTypeParser,
    @inject(ThemeDocumentNormalizer) private readonly themes: ThemeDocumentNormalizer,
  ) {}

  read(
    state: Snapshot<PartyRealtimeState> | undefined,
    connectionId: string | undefined,
    clockOffsetMs: number,
    ready: boolean,
  ): PartyObservation | null {
    const common = state?.common;
    const connection = connectionId ? state?.connections?.[connectionId] : undefined;
    if (!state || !common?.partyId || !connection) return null;
    const personal = state?.personal?.[connection.participantId];
    const stageId = common.stageId ? this.stages.parse(common.stageId) : null;
    const canControl = ready && connection.canControl;
    const permissionInput = state.host?.permissionsJson ? JSON.parse(state.host.permissionsJson) : {};
    const permissions =
      canControl && connection.role === PartyRole.HOST
        ? (Object.fromEntries(
            HOST_PARTY_PERMISSION_ACTIONS.map((action) => [
              action,
              decodeActionPermission(permissionInput[action], HostPartyDisabledReason),
            ]),
          ) as HostPartyPermissions)
        : unavailableHostPermissions();
    const media =
      common.mediaStatus === PartyMediaStatus.AVAILABLE && common.mediaUri
        ? {
            id: common.mediaId,
            partyId: common.partyId,
            uri: common.mediaUri,
            mimeType: common.mediaType,
            expiresAt: new Date(common.mediaExpiresAtMs).toISOString(),
          }
        : null;
    const actions = common.options.map((option) => ({ ...option, id: this.actions.parse(option.id) }));
    const lifecycle = {
      reading: {
        endsAtEpochMs: common.readingEndsAtMs ? common.readingEndsAtMs + clockOffsetMs : null,
        remainingDurationMs: common.readingRemainingMs,
      },
      stageEndsAtEpochMs: common.endsAtMs ? common.endsAtMs + clockOffsetMs : null,
      stageRemainingDurationMs: common.remainingMs || null,
      stageTimeLimitSeconds: common.timeLimitSeconds || null,
      totalStages: common.totalStages,
    };
    const result = {
      current: {
        text: common.question,
        media,
        actions: actions.map((action) => {
          const revealed = common.revealedOptions.find((option) => option.id === action.id);
          return {
            ...action,
            isCorrect: revealed?.correct ?? false,
            earnedPoints: revealed?.points ?? 0,
            actionCount: revealed?.count ?? 0,
            actionPercent: revealed?.percent ?? 0,
          };
        }),
      },
      currentPlayer:
        personal?.result && personal.selectedActionId
          ? {
              selectedActionId: this.actions.parse(personal.selectedActionId),
              earnedPoints: personal.result.points,
              isCorrect: !personal.result.excluded && personal.result.outcome === PartyAnswerOutcome.CORRECT,
            }
          : null,
    };
    let context: PartyRuntimeContext;
    if (common.phase === PartyRuntimePhase.STAGE && stageId) {
      context = {
        lifecycle: { ...lifecycle, phase: PartyRuntimePhase.STAGE, stageId, stagePosition: common.stagePosition },
        stage: {
          current: { text: common.question, actions, media },
          actionSubmission: {
            currentPlayer: personal?.selectedActionId
              ? { selectedActionId: this.actions.parse(personal.selectedActionId), status: 'acknowledged' }
              : null,
            submittedPlayerCount: state.host?.submittedCount ?? 0,
            totalEligiblePlayerCount: state.host?.eligibleCount ?? 0,
          },
        },
      };
    } else if (common.phase === PartyRuntimePhase.RESULT && stageId) {
      context = {
        lifecycle: { ...lifecycle, phase: PartyRuntimePhase.RESULT, stageId, stagePosition: common.stagePosition },
        result,
      };
    } else if (common.phase === PartyRuntimePhase.ENDED) {
      context = {
        lifecycle: {
          ...lifecycle,
          phase: PartyRuntimePhase.ENDED,
          stageId,
          stagePosition: stageId ? common.stagePosition : null,
        },
        ...(stageId ? { result } : {}),
      };
    } else
      context = { lifecycle: { ...lifecycle, phase: PartyRuntimePhase.LOBBY, stageId: null, stagePosition: null } };
    return {
      partyId: this.parties.parse(common.partyId),
      pin: this.pins.parse(common.pin),
      gameType: this.gameTypes.parse(common.gameType),
      status: common.status as PartyStatus,
      settings: JSON.parse(common.settingsJson) as PartySettings,
      themeDocument: this.themes.normalize(JSON.parse(common.themeJson)),
      context,
      permissions,
      roundExecutionId: common.roundExecutionId || null,
      roundState: common.roundState,
      canControl,
      mediaUnavailable: common.mediaStatus === PartyMediaStatus.UNAVAILABLE,
      scoringExcluded: common.scoringExcluded,
      passwordResetRequired: state.host?.passwordResetRequired ?? false,
      isObserverHost: connection.role === PartyRole.HOST,
      host: { username: common.hostName, avatarUri: common.hostAvatarUri || null },
      players: Object.values(common.participants).map((participant) => ({
        participantId: participant.id,
        username: participant.displayName,
        avatarUri: participant.avatarUri || null,
        isCurrentPlayer: participant.id === connection.participantId,
        isLive: participant.status === PartyParticipantStatus.ADMITTED,
        totalScore: participant.totalScore,
        correctStages: participant.correctStages,
        previousTotalScore: participant.previousTotalScore,
        previousCorrectStages: participant.previousCorrectStages,
      })),
    };
  }
}
