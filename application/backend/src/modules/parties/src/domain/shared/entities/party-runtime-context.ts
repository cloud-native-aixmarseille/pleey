import {
  type PartyRuntimeActionSubmissionContext,
  type PartyRuntimeCurrentPlayerResultContext,
  type PartyRuntimeCurrentResultContext,
  type PartyRuntimeCurrentStageContext,
  type PartyRuntimeEndedLifecycleContext,
  type PartyRuntimeLifecycleContext,
  PartyRuntimePhase,
  type PartyRuntimeResultLifecycleContext,
  type PartyRuntimeStageLifecycleContext,
} from '@pleey/domain/party';

export type { PartyRuntimeLifecycleContext } from '@pleey/domain/party';
export { PartyRuntimePhase } from '@pleey/domain/party';

interface PartyRuntimeStageContext {
  readonly actionSubmission: PartyRuntimeActionSubmissionContext | null;
  readonly current: PartyRuntimeCurrentStageContext | null;
}

interface PartyRuntimeResultContext {
  readonly current: PartyRuntimeCurrentResultContext | null;
  readonly currentPlayer: PartyRuntimeCurrentPlayerResultContext | null;
}

interface PartyRuntimeLobbyContext {
  readonly lifecycle: Extract<PartyRuntimeLifecycleContext, { phase: PartyRuntimePhase.LOBBY }>;
  readonly result?: never;
  readonly stage?: never;
}

interface PartyRuntimeStagePhaseContext {
  readonly lifecycle: PartyRuntimeStageLifecycleContext;
  readonly result?: never;
  readonly stage?: PartyRuntimeStageContext;
}

interface PartyRuntimeResultPhaseContext {
  readonly lifecycle: PartyRuntimeResultLifecycleContext;
  readonly result?: PartyRuntimeResultContext;
  readonly stage?: never;
}

interface PartyRuntimeEndedContext {
  readonly lifecycle: PartyRuntimeEndedLifecycleContext;
  readonly result?: PartyRuntimeResultContext;
  readonly stage?: never;
}

export type PartyRuntimeContext =
  | PartyRuntimeLobbyContext
  | PartyRuntimeStagePhaseContext
  | PartyRuntimeResultPhaseContext
  | PartyRuntimeEndedContext;
