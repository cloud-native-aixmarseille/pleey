import { type PartyActionId, PartyCommandKind, PartyHostAction, type PartyId } from '@pleey/domain/party';
import { useEffect, useState } from 'react';
import { PartyJourneyStatus } from '../../../../../application/game/party/shared/ports/party-journey';
import { HostPartyRuntimeCommand } from '../../../../../domains/game/party/host/ports/party-host-runtime-controls.port';
import type { PartyObservation } from '../../../../../domains/game/party/shared/entities/party-observation';
import { PartyManagementErrorCode } from '../../../../../domains/game/party/shared/errors/party-management-error-code';
import { useAuth } from '../../../../identity/contexts/auth-context';
import { usePresentationParams, usePresentationPathname } from '../../../../shared/routing/router';
import { usePresentationFeedbackChannel } from '../../../../shared/ui/feedback/use-presentation-feedback-channel';
import { useParty } from '../contexts/party-context';
import { usePartyDependencies } from '../contexts/party-dependencies-context';
import type { PartyLobbyScreenProps } from './party-lobby-screen-props';
import {
  defaultResolveDashboardRoute,
  defaultResolveHomeRoute,
  defaultResolveHostedPartyRoute,
  defaultResolvePartyLeaderboardRoute,
  defaultResolvePartyResultRoute,
  defaultResolvePartyStageRoute,
  PartyLobbyRouteKind,
  PartyScreenSection,
  resolveStageSegmentFromPathname,
} from './party-lobby-screen-route-utils';

const hostActions: Record<HostPartyRuntimeCommand, PartyHostAction> = {
  advanceStage: PartyHostAction.ADVANCE,
  endParty: PartyHostAction.END,
  pauseParty: PartyHostAction.PAUSE,
  restartStage: PartyHostAction.RESTART,
  resumeParty: PartyHostAction.RESUME,
  revealStageResult: PartyHostAction.REVEAL,
  rewindParty: PartyHostAction.REWIND_PARTY,
  rewindStage: PartyHostAction.REWIND_STAGE,
  startParty: PartyHostAction.START,
};

export interface PartyLobbyScreenState {
  readonly advanceStage: () => Promise<void>;
  readonly cancelHostRuntimeConfirmation: () => void;
  readonly clearJoinErrorMessage: () => void;
  readonly confirmHostRuntimeConfirmation: () => Promise<void>;
  readonly errorMessage: string | null;
  readonly guestAvatarPreviewUri: string | null;
  readonly guestName: string;
  readonly hostRuntimeErrorMessage: string | null;
  readonly hasInvalidPinRoute: boolean;
  readonly isAuthenticated: boolean;
  readonly isJoinSubmitting: boolean;
  readonly joinPin: string;
  readonly joinPartyRequiresPassword: boolean;
  readonly joinPartyPassword: string;
  readonly joinErrorMessage: string | null;
  readonly joinParty: () => Promise<void>;
  readonly kickPlayer: (player: NonNullable<PartyObservation['players']>[number]) => Promise<void>;
  readonly leaveParty: () => Promise<void>;
  readonly normalizedPartyId: PartyId | null;
  readonly pendingHostRuntimeConfirmationCommand: HostPartyRuntimeCommand | null;
  readonly pendingKickedPlayerKey: string | null;
  readonly pendingPlayerActionId: PartyActionId | null;
  readonly pauseParty: () => Promise<void>;
  readonly pendingHostRuntimeCommand: HostPartyRuntimeCommand | null;
  readonly party: PartyObservation | undefined;
  readonly playerActionErrorMessage: string | null;
  readonly requestEndParty: () => void;
  readonly redirectTo: string | null;
  readonly regenerateGuestAvatar: () => void;
  readonly regenerateGuestName: () => void;
  readonly restartStage: () => Promise<void>;
  readonly routeKind: PartyLobbyRouteKind;
  readonly resumeParty: () => Promise<void>;
  readonly revealStageResult: () => Promise<void>;
  readonly rewindParty: () => Promise<void>;
  readonly rewindStage: () => Promise<void>;
  readonly setGuestName: (value: string) => void;
  readonly setJoinPartyPassword: (value: string) => void;
  readonly startParty: () => Promise<void>;
  readonly submitAction: (actionId: PartyActionId) => Promise<void>;
}

export function usePartyLobbyScreenState({
  routeKind = PartyLobbyRouteKind.PIN,
  normalizePin,
  normalizePartyId,
  resolveDashboardRoute = defaultResolveDashboardRoute,
  resolveHomeRoute = defaultResolveHomeRoute,
  resolvePartyLobbyRoute = defaultResolveHostedPartyRoute,
  resolvePartyLeaderboardRoute = defaultResolvePartyLeaderboardRoute,
  resolvePartyResultRoute = defaultResolvePartyResultRoute,
  resolvePartyStageRoute = defaultResolvePartyStageRoute,
  screenSection = PartyScreenSection.LOBBY,
}: PartyLobbyScreenProps): PartyLobbyScreenState {
  const journey = useParty();
  const { user, identityBusy } = useAuth();
  const dependencies = usePartyDependencies();
  const params = usePresentationParams<'pin' | 'partyId' | 'stageId'>();
  const pathname = usePresentationPathname();
  const normalizedPin = normalizePin
    ? normalizePin(params.pin)
    : dependencies.partyPinIdentifier.parseOrNull(params.pin);
  const normalizedPartyId = normalizePartyId
    ? normalizePartyId(params.partyId)
    : dependencies.partyIdentifier.parseOrNull(params.partyId);
  const party =
    journey.party &&
    (routeKind === PartyLobbyRouteKind.PIN
      ? journey.party.pin === normalizedPin
      : journey.party.partyId === normalizedPartyId)
      ? journey.party
      : undefined;
  const [draft] = useState(() => dependencies.guestPartyEntryDraftFactory.create());
  const [guestName, setGuestName] = useState(draft.guestName);
  const [avatarSeed, setAvatarSeed] = useState(draft.avatarSeed);
  const [partyPassword, setPartyPassword] = useState('');
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [confirmation, setConfirmation] = useState<HostPartyRuntimeCommand | null>(null);
  const [leaveRedirectTo, setLeaveRedirectTo] = useState<string | null>(null);
  const feedback = usePresentationFeedbackChannel();
  useEffect(() => {
    if (
      journey.errorMessage === PartyManagementErrorCode.PARTY_PASSWORD_REQUIRED ||
      journey.errorMessage === PartyManagementErrorCode.PARTY_PASSWORD_INVALID
    )
      setPasswordRequired(true);
    if (party) setPartyPassword('');
  }, [journey.errorMessage, party?.partyId]);
  const pending = journey.pendingCommand;
  const pendingHostCommand =
    pending?.kind === PartyCommandKind.HOST
      ? ((Object.entries(hostActions).find(([, action]) => action === pending.action)?.[0] as
          | HostPartyRuntimeCommand
          | undefined) ?? null)
      : null;

  async function perform(action: () => Promise<void>) {
    feedback.clearError();
    try {
      await action();
    } catch (error) {
      feedback.handleError(error, { fallbackMessage: PartyManagementErrorCode.PARTY_COMMAND_NOT_AVAILABLE });
    }
  }
  async function host(command: HostPartyRuntimeCommand) {
    setConfirmation(null);
    if (!party) return;
    await perform(async () => {
      await journey.send({
        kind: PartyCommandKind.HOST,
        action: hostActions[command],
        roundExecutionId: party.roundExecutionId,
      });
      if (command === HostPartyRuntimeCommand.EndParty) setLeaveRedirectTo(resolveDashboardRoute());
    });
  }
  const runtimeRedirectTo = dependencies.partyLobbyRuntimeRedirectResolver.resolve({
    party,
    requestedPartyStageId: dependencies.stageIdentifier.parseOrNull(
      params.stageId ?? resolveStageSegmentFromPathname(pathname, routeKind),
    ),
    resolvePartyLeaderboardRoute,
    resolvePartyLobbyRoute,
    resolvePartyResultRoute,
    resolvePartyStageRoute,
    screenSection,
  });
  return {
    advanceStage: () => host(HostPartyRuntimeCommand.AdvanceStage),
    cancelHostRuntimeConfirmation: () => setConfirmation(null),
    clearJoinErrorMessage: feedback.clearError,
    confirmHostRuntimeConfirmation: async () => {
      if (confirmation) await host(confirmation);
    },
    errorMessage: journey.errorMessage,
    guestAvatarPreviewUri: dependencies.guestPartyEntryDraftFactory.createPreviewUrl(avatarSeed),
    guestName,
    hostRuntimeErrorMessage: party?.isObserverHost ? (journey.commandErrorMessage ?? feedback.errorMessage) : null,
    hasInvalidPinRoute: routeKind === PartyLobbyRouteKind.PIN && normalizedPin === null,
    isAuthenticated: user !== null,
    isJoinSubmitting:
      identityBusy ||
      journey.status === PartyJourneyStatus.PREPARING ||
      journey.status === PartyJourneyStatus.ATTACHING,
    joinPin: normalizedPin ?? party?.pin ?? '',
    joinPartyRequiresPassword: passwordRequired,
    joinPartyPassword: partyPassword,
    joinErrorMessage: feedback.errorMessage ?? journey.errorMessage,
    joinParty: async () => {
      if (!normalizedPin) return;
      if (!user && !guestName.trim()) {
        feedback.setErrorMessage(PartyManagementErrorCode.GUEST_NAME_REQUIRED);
        return;
      }
      feedback.clearError();
      journey.join({ pin: normalizedPin, displayName: guestName, avatarSeed, password: partyPassword || undefined });
    },
    kickPlayer: (player) =>
      perform(() => journey.send({ kind: PartyCommandKind.KICK, participantId: player.participantId })),
    leaveParty: () =>
      perform(async () => {
        await journey.send({ kind: PartyCommandKind.LEAVE });
        setLeaveRedirectTo(resolveHomeRoute());
      }),
    normalizedPartyId,
    pendingHostRuntimeConfirmationCommand: confirmation,
    pendingKickedPlayerKey: pending?.kind === PartyCommandKind.KICK ? pending.participantId : null,
    pendingPlayerActionId:
      pending?.kind === PartyCommandKind.ANSWER ? (pending.selectedActionId as PartyActionId) : null,
    pauseParty: () => host(HostPartyRuntimeCommand.PauseParty),
    pendingHostRuntimeCommand: pendingHostCommand,
    party,
    playerActionErrorMessage: !party?.isObserverHost ? (journey.commandErrorMessage ?? feedback.errorMessage) : null,
    requestEndParty: () => setConfirmation(HostPartyRuntimeCommand.EndParty),
    redirectTo:
      leaveRedirectTo ??
      (routeKind === PartyLobbyRouteKind.PIN && party ? resolvePartyLobbyRoute(party.partyId) : runtimeRedirectTo),
    regenerateGuestAvatar: () => setAvatarSeed(dependencies.guestPartyEntryDraftFactory.createAvatarSeed()),
    regenerateGuestName: () => setGuestName(dependencies.guestPartyEntryDraftFactory.createGuestName()),
    restartStage: async () => setConfirmation(HostPartyRuntimeCommand.RestartStage),
    routeKind,
    resumeParty: () => host(HostPartyRuntimeCommand.ResumeParty),
    revealStageResult: () => host(HostPartyRuntimeCommand.RevealStageResult),
    rewindParty: async () => setConfirmation(HostPartyRuntimeCommand.RewindParty),
    rewindStage: async () => setConfirmation(HostPartyRuntimeCommand.RewindStage),
    setGuestName,
    setJoinPartyPassword: setPartyPassword,
    startParty: () => host(HostPartyRuntimeCommand.StartParty),
    submitAction: async (actionId) => {
      if (party?.roundExecutionId)
        await perform(() =>
          journey.send({
            kind: PartyCommandKind.ANSWER,
            roundExecutionId: party.roundExecutionId!,
            selectedActionId: actionId,
          }),
        );
    },
  };
}
