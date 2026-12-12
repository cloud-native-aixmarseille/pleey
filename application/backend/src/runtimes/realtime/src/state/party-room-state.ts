import { schema, t } from '@colyseus/schema';
import { PartyMediaStatus, type PartyRealtimeState } from '@pleey/domain/party';

const PartyOptionState = schema(
  { id: t.string(), text: t.string(), booleanValue: t.boolean().optional() },
  'PartyOption',
);
const PartyRevealedOptionState = schema(
  {
    id: t.string(),
    correct: t.boolean(),
    points: t.number(),
    count: t.uint32(),
    percent: t.uint8(),
  },
  'PartyRevealedOption',
);
const PartyParticipantState = schema(
  {
    id: t.string(),
    displayName: t.string(),
    avatarSeed: t.string(),
    avatarUri: t.string(),
    status: t.string(),
    totalScore: t.number(),
    correctStages: t.uint32(),
    previousTotalScore: t.number(),
    previousCorrectStages: t.uint32(),
  },
  'PartyParticipant',
);
const PartyPersonalResultState = schema(
  { points: t.uint32(), outcome: t.string(), excluded: t.boolean() },
  'PartyPersonalResult',
);
export const PartyPersonalState = schema(
  {
    selectedActionId: t.string().default(''),
    roundExecutionId: t.string().default(''),
    result: t.ref(PartyPersonalResultState).optional(),
  },
  'PartyPersonal',
);
export const PartyConnectionState = schema(
  {
    role: t.string(),
    participantId: t.string().default(''),
    canControl: t.boolean().default(false),
    controllerGeneration: t.number().default(0),
  },
  'PartyConnection',
);
const PartyCommonState = schema(
  {
    handoverOperationId: t.string().default(''),
    partyId: t.string(),
    pin: t.string(),
    isPrivate: t.boolean().default(false),
    title: t.string(),
    hostName: t.string(),
    hostAvatarUri: t.string(),
    gameType: t.string(),
    status: t.string(),
    revision: t.number().default(0),
    phase: t.string(),
    stageId: t.string().default(''),
    roundExecutionId: t.string().default(''),
    roundState: t.string().default(''),
    stagePosition: t.int32().default(-1),
    totalStages: t.uint32().default(0),
    question: t.string().default(''),
    mediaId: t.string().default(''),
    mediaStatus: t.string().default(PartyMediaStatus.NONE),
    mediaUri: t.string().default(''),
    mediaType: t.string().default(''),
    mediaExpiresAtMs: t.number().default(0),
    readingEndsAtMs: t.number().default(0),
    readingRemainingMs: t.uint32().default(0),
    endsAtMs: t.number().default(0),
    remainingMs: t.number().default(0),
    timeLimitSeconds: t.uint32().default(0),
    serverTimeMs: t.number().default(0),
    scoringExcluded: t.boolean().default(false),
    // These existing structured configuration documents are stable during a party.
    settingsJson: t.string(),
    themeJson: t.string(),
    options: t.array(PartyOptionState),
    revealedOptions: t.array(PartyRevealedOptionState),
    participants: t.map(PartyParticipantState),
  },
  'PartyCommon',
);
const PartyHostState = schema(
  {
    passwordResetRequired: t.boolean().default(false),
    submittedCount: t.uint32().default(0),
    eligibleCount: t.uint32().default(0),
    permissionsJson: t.string(),
  },
  'PartyHost',
);

/** Every root field is filtered, so a native handshake with an empty view is private. */
export const PartyRoomState = schema(
  {
    common: t.ref(PartyCommonState).view(),
    host: t.ref(PartyHostState).view(),
    personal: t.map(PartyPersonalState).view(),
    connections: t.map(PartyConnectionState).view(),
  },
  'PartyRoom',
) satisfies new () => {
  common: Omit<NonNullable<PartyRealtimeState['common']>, 'options' | 'revealedOptions' | 'participants'>;
  host: NonNullable<PartyRealtimeState['host']>;
};
export type PartyRoomState = InstanceType<typeof PartyRoomState>;
export { PartyOptionState, PartyParticipantState, PartyPersonalResultState, PartyRevealedOptionState };
