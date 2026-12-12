import type { MediaAccessIssuer } from '@pleey/backend-media/contracts';
import type {
  AttachPartyConnectionUseCase,
  PartyAnswerPersistence,
  PartyCommandLaneFactory,
  PartyHostPersistence,
  PartyIdentityMutations,
  PartyOwnership,
  PartyParticipationPersistence,
  PartyProjectionReader,
  PartyTimerPersistence,
  RecoverParty,
  RefreshPartyProjectionUseCase,
  ReplacePartyPasswordUseCase,
} from '@pleey/backend-parties/application';
import type { PartyTimerPolicy } from '@pleey/backend-parties/domain';
import type { RealtimeSessionAuthentication } from '../authentication/realtime-session-authentication.js';
import type { SessionWebSocketTransport } from '../authentication/session-web-socket-transport.js';
import type { NativePartyActivation } from '../infrastructure/native-party-activation.js';
import type { DistributedRoomContext } from '../lifecycle/distributed-room-context.js';
import type { NativePartyPublication } from '../publication/native-party-publication.js';
import type { PartyStateProjector } from '../state/party-state-projector.js';

export interface PartyRoomDependencies {
  readonly distributed?: DistributedRoomContext;
  readonly activation: NativePartyActivation;
  readonly ownership: PartyOwnership;
  readonly lanes: PartyCommandLaneFactory;
  readonly attachment: AttachPartyConnectionUseCase;
  readonly answers: PartyAnswerPersistence;
  readonly host: PartyHostPersistence;
  readonly passwords: ReplacePartyPasswordUseCase;
  readonly participation: PartyParticipationPersistence;
  readonly timers: PartyTimerPersistence;
  readonly timerPolicy: PartyTimerPolicy;
  readonly identities: PartyIdentityMutations;
  readonly recovery: RecoverParty;
  readonly reader: PartyProjectionReader;
  readonly refresh: RefreshPartyProjectionUseCase;
  readonly publication: NativePartyPublication;
  readonly projector: PartyStateProjector;
  readonly media: MediaAccessIssuer | null;
  readonly transport: SessionWebSocketTransport;
  readonly sessions: RealtimeSessionAuthentication;
  readonly origins: readonly string[];
  readonly patchIntervalMs: number;
  readonly reconnectionSeconds: number;
  readonly maxConnectionsPerParty: number;
  readonly maxMessagesPerSecond: number;
  readonly reportFailure: () => void;
  readonly reportMediaUnavailable: () => void;
}
