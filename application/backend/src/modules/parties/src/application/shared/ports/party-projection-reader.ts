import type { GameType } from '@pleey/domain/game';
import type { PartyParticipantStatus, PartyRoundState, PartySettings, PartyStatus } from '@pleey/domain/party';
import type { PartyAuthority } from '../../../domain/shared/entities/party-authority.js';
import type { PartyRuntimeContext } from '../../../domain/shared/entities/party-runtime-context.js';
import type { PlayedPartyContent } from '../../../domain/shared/entities/played-party-content.js';

/** Server-only reconstruction facts. Transport projections decide which fields each audience receives. */
export interface PartyProjection {
  readonly partyId: string;
  readonly pin: string;
  readonly title: string;
  readonly hostName: string;
  readonly hostAvatarUri: string;
  readonly gameType: GameType;
  readonly status: PartyStatus;
  readonly revision: number;
  readonly isPrivate: boolean;
  readonly passwordResetRequired: boolean;
  readonly settings: PartySettings;
  readonly themeDocument: unknown;
  readonly content: PlayedPartyContent | null;
  readonly stageCount: number;
  readonly runtime: PartyRuntimeContext;
  readonly databaseTimeMs: number;
  readonly round: {
    readonly id: string;
    readonly state: PartyRoundState;
    readonly scoringExcluded: boolean;
  } | null;
  readonly participants: readonly {
    readonly id: string;
    readonly displayName: string;
    readonly avatarSeed: string;
    readonly avatarUri: string;
    readonly status: PartyParticipantStatus;
    readonly totalScore: number;
    readonly correctStages: number;
  }[];
  readonly answers: readonly {
    readonly participantId: string;
    readonly selectedActionId: string | null;
    readonly points: number;
    readonly outcome: string;
  }[];
}
export interface PartyProjectionReader {
  read(authority: PartyAuthority): Promise<PartyProjection>;
}
