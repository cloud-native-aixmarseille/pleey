export enum PartyConnectionIntent {
  JOIN = "join",
  REATTACH = "reattach",
}

export enum PartyHostAction {
  START = "start",
  ADVANCE = "advance",
  RESTART = "restart",
  REWIND_STAGE = "rewind-stage",
  REWIND_PARTY = "rewind-party",
  PAUSE = "pause",
  RESUME = "resume",
  REVEAL = "reveal",
  END = "end",
}

export enum PartyCommandKind {
  ANSWER = "answer",
  HOST = "host",
  CONTROL = "control",
  LEAVE = "leave",
  KICK = "kick",
  PASSWORD = "password",
}

export enum PartyLifecycleMessage {
  READY = "handover-ready",
}

export enum PartyRoundState {
  READING = "READING",
  OPEN = "OPEN",
  CLOSED = "CLOSED",
  INTERRUPTED = "INTERRUPTED",
}

export enum PartyParticipantStatus {
  ADMITTED = "ADMITTED",
  LEFT = "LEFT",
  KICKED = "KICKED",
  FINISHED = "FINISHED",
}

export enum PartyAnswerOutcome {
  CORRECT = "correct",
  INCORRECT = "incorrect",
  UNANSWERED = "unanswered",
  VOID = "void",
  UNAVAILABLE = "unavailable",
}

export enum PartyMediaStatus {
  NONE = "none",
  AVAILABLE = "available",
  UNAVAILABLE = "unavailable",
}

/** Public realtime data. No authentication tokens, database rows or framework classes cross this boundary. */
interface PartyRealtimeOption {
  readonly id: string;
  readonly text: string;
  readonly booleanValue?: boolean;
}
export interface PartyRealtimeParticipant {
  readonly id: string;
  readonly displayName: string;
  readonly avatarSeed: string;
  readonly avatarUri: string;
  readonly status: string;
  readonly totalScore: number;
  readonly correctStages: number;
  readonly previousTotalScore: number;
  readonly previousCorrectStages: number;
}
export interface PartyRealtimeConnection {
  readonly role: string;
  readonly participantId: string;
  readonly canControl: boolean;
  readonly controllerGeneration: number;
}
export interface PartyRealtimePersonal {
  readonly selectedActionId: string;
  readonly roundExecutionId: string;
  readonly result?: { readonly points: number; readonly outcome: string; readonly excluded: boolean };
}
export interface PartyRealtimeState {
  readonly common?: {
    readonly handoverOperationId?: string;
    readonly partyId: string;
    readonly pin: string;
    readonly isPrivate: boolean;
    readonly title: string;
    readonly gameType: string;
    readonly hostName: string;
    readonly hostAvatarUri: string;
    readonly status: string;
    readonly revision: number;
    readonly phase: string;
    readonly stageId: string;
    readonly roundExecutionId: string;
    readonly roundState: string;
    readonly stagePosition: number;
    readonly totalStages: number;
    readonly question: string;
    readonly mediaId: string;
    readonly mediaStatus: string;
    readonly mediaUri: string;
    readonly mediaType: string;
    readonly mediaExpiresAtMs: number;
    readonly readingEndsAtMs: number;
    readonly readingRemainingMs: number;
    readonly endsAtMs: number;
    readonly remainingMs: number;
    readonly timeLimitSeconds: number;
    readonly serverTimeMs: number;
    readonly scoringExcluded: boolean;
    readonly settingsJson: string;
    readonly themeJson: string;
    readonly options: readonly PartyRealtimeOption[];
    readonly revealedOptions: readonly {
      readonly id: string;
      readonly correct: boolean;
      readonly points: number;
      readonly count: number;
      readonly percent: number;
    }[];
    readonly participants: ReadonlyMap<string, PartyRealtimeParticipant>;
  };
  readonly host?: {
    readonly passwordResetRequired: boolean;
    readonly submittedCount: number;
    readonly eligibleCount: number;
    readonly permissionsJson: string;
  };
  readonly personal: ReadonlyMap<string, PartyRealtimePersonal>;
  readonly connections: ReadonlyMap<string, PartyRealtimeConnection>;
}

export const PARTY_PROTOCOL_VERSION = 2;

export interface PartyConnectionRequest {
  readonly reconnectionProof?: string;
  readonly protocolVersion: number;
  readonly partyId: string;
  readonly intent: PartyConnectionIntent;
  readonly commandId: string;
  readonly displayName?: string;
  readonly avatarSeed?: string;
  readonly password?: string;
}

export type PartyRealtimeCommand = { readonly commandId: string } & (
  | { readonly kind: PartyCommandKind.ANSWER; readonly roundExecutionId: string; readonly selectedActionId: string }
  | { readonly kind: PartyCommandKind.HOST; readonly action: PartyHostAction; readonly roundExecutionId: string | null }
  | { readonly kind: PartyCommandKind.CONTROL; readonly expectedGeneration: number }
  | { readonly kind: PartyCommandKind.LEAVE }
  | { readonly kind: PartyCommandKind.KICK; readonly participantId: string }
  | { readonly kind: PartyCommandKind.PASSWORD; readonly password: string }
);
